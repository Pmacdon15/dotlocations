/**
 * Photos on a sighting: links to images on the social sites' own CDNs, as
 * ScrapeCreators returned them. Nothing is copied or stored but the link, so
 * a photo shows only while its link still works.
 */
export type SightingImage = {
  url: string;
  /** When the CDN link stops working (read from the link itself), or null when it doesn't say. */
  expiresAt: string | null;
  /** From a comment on the post rather than the post itself. */
  fromComment: boolean;
  /** Whether Claude judged it a photo of the roadside scene; null until judged. */
  scene: boolean | null;
};

/** How many photos a sighting shows at most. */
export const MAX_SIGHTING_IMAGES = 12;

/**
 * When a social CDN link expires, from the link itself:
 * - Facebook / Instagram / Threads (fbcdn.net, cdninstagram.com): `oe`, Unix seconds in hex.
 * - TikTok: `x-expires`, Unix seconds.
 * - Signed links in general: `expires` / `Expires`, Unix seconds.
 * Returns null when the link has none of these, or it can't be read.
 */
export function imageExpiry(rawUrl: string): Date | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const params = url.searchParams;
  const oe = params.get("oe");
  if (oe && /^[0-9a-f]{1,12}$/i.test(oe)) return secondsToDate(Number.parseInt(oe, 16));
  for (const key of ["x-expires", "expires", "Expires"]) {
    const value = params.get(key);
    if (value && /^\d{9,11}$/.test(value)) return secondsToDate(Number(value));
  }
  return null;
}

function secondsToDate(seconds: number): Date | null {
  // Anything before 2020 or after 2100 isn't a real expiry.
  if (!Number.isFinite(seconds) || seconds < 1_577_836_800 || seconds > 4_102_444_800) return null;
  return new Date(seconds * 1000);
}

/** Whether a photo's link is still good at `now`. Links with no expiry are kept. */
export function isImageLive(image: Pick<SightingImage, "expiresAt">, now: number = Date.now()): boolean {
  if (!image.expiresAt) return true;
  const ms = new Date(image.expiresAt).getTime();
  return !Number.isFinite(ms) || ms > now;
}

/**
 * Orders photos for showing: ones Claude judged to show the roadside scene
 * first, then those not judged yet, then the rest (memes, selfies, screenshots).
 * Within each group the post's own photos come before comment photos, and the
 * original order is kept.
 */
export function orderImages<T extends Pick<SightingImage, "scene" | "fromComment">>(images: readonly T[]): T[] {
  const rank = (img: T) => (img.scene === true ? 0 : img.scene === null ? 1 : 2) * 2 + (img.fromComment ? 1 : 0);
  return images
    .map((img, i) => ({ img, i }))
    .sort((a, b) => rank(a.img) - rank(b.img) || a.i - b.i)
    .map(({ img }) => img);
}

/** The photos to show at `now`: live links only, scene photos first, at most MAX_SIGHTING_IMAGES. */
export function visibleImages<T extends SightingImage>(
  images: readonly T[] | undefined,
  now: number = Date.now(),
): T[] {
  if (!images?.length) return [];
  return orderImages(images.filter((img) => isImageLive(img, now))).slice(0, MAX_SIGHTING_IMAGES);
}
