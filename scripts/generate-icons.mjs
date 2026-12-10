// Regenerates the PNG app icons from public/icons/icon.svg.
// Run with: node scripts/generate-icons.mjs
import { readFile } from "node:fs/promises";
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
console.log("icons written");
