// Regenerates the PNG app icons and favicon.ico from public/icons/icon.svg.
// Run with: node scripts/generate-icons.mjs
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const root = new URL("../", import.meta.url);
const svg = await readFile(new URL("public/icons/icon.svg", root));

// The SVG is full-bleed with all detail inside the maskable safe zone,
// so the same art works for "any" and "maskable" purposes.
const square = (size) => sharp(svg, { density: 384 }).resize(size, size).png();

// "any" icons get rounded corners so they look right where the OS doesn't mask.
async function rounded(size) {
  const r = Math.round(size * 0.22);
  const mask = Buffer.from(
    `<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${r}" fill="#fff"/></svg>`,
  );
  const base = await square(size).toBuffer();
  return sharp(base)
    .composite([{ input: mask, blend: "dest-in" }])
    .png();
}

const out = (p) => new URL(p, root).pathname;

await (await rounded(192)).toFile(out("public/icons/icon-192.png"));
await (await rounded(512)).toFile(out("public/icons/icon-512.png"));
await square(192).toFile(out("public/icons/maskable-192.png"));
await square(512).toFile(out("public/icons/maskable-512.png"));
// iOS rounds the corners itself and dislikes transparency.
await square(180).toFile(out("src/app/apple-icon.png"));
// src/app/icon.svg is a copy of public/icons/icon.svg (Next picks it up as the favicon).

// /favicon.ico is what the Vercel dashboard, search engines and older browsers
// fetch directly, so it must carry the same art as icon.svg (it was the
// create-next-app template icon). Classic BMP entries decode everywhere.
await writeFile(out("src/app/favicon.ico"), await favicon([16, 32, 48]));

console.log("icons written");

async function favicon(sizes) {
  const images = await Promise.all(
    sizes.map(async (size) => ({
      size,
      bmp: icoBitmap(size, await (await rounded(size)).ensureAlpha().raw().toBuffer()),
    })),
  );
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, bmp }, i) => {
    const entry = 6 + 16 * i;
    header.writeUInt8(size, entry); // width
    header.writeUInt8(size, entry + 1); // height
    header.writeUInt16LE(1, entry + 4); // colour planes
    header.writeUInt16LE(32, entry + 6); // bits per pixel
    header.writeUInt32LE(bmp.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += bmp.length;
  });
  return Buffer.concat([header, ...images.map(({ bmp }) => bmp)]);
}

// One ICO entry: BITMAPINFOHEADER, bottom-up BGRA pixels, then a 1-bit AND
// mask (all zero, since the alpha channel already carries transparency).
function icoBitmap(size, rgba) {
  const info = Buffer.alloc(40);
  info.writeUInt32LE(40, 0);
  info.writeInt32LE(size, 4);
  info.writeInt32LE(size * 2, 8); // XOR bitmap + AND mask
  info.writeUInt16LE(1, 12);
  info.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const src = (y * size + x) * 4;
      const dst = ((size - 1 - y) * size + x) * 4;
      pixels[dst] = rgba[src + 2];
      pixels[dst + 1] = rgba[src + 1];
      pixels[dst + 2] = rgba[src];
      pixels[dst + 3] = rgba[src + 3];
    }
  }
  const mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size);
  return Buffer.concat([info, pixels, mask]);
}
