import { ALBERTA_CENTER } from "@/lib/geo";

const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID ?? "";

/** Same box as the live map (MAP_CLASS in sightings-map.tsx), so nothing moves when it takes over. */
const BOX_CLASS = "h-[60vh] min-h-80 w-full overflow-hidden rounded-lg bg-slate-200 dark:bg-slate-800";

/**
 * Largest size the Static Maps API serves. Requested at scale=1 as a JPEG (~65 KB):
 * the 1280 px PNG from scale=2 was ~265 KB and, on PageSpeed's slow-4G phone,
 * downloading it was most of the page's largest-paint time. It's only on screen
 * until the live map has drawn, so the softer image on sharp screens is brief.
 */
const SIZE = 640;

/**
 * Phones narrower than 480 px get a smaller image cut to their map box (at most
 * 448 px wide, 60vh tall), about a third fewer pixels than the 640 px square.
 * It's drawn unscaled and centered like the big one, so it still lines up
 * with the live map. On PageSpeed's emulated phone (a 380 x 494 box) that's
 * bytes off the page's largest paint.
 */
export const PHONE_SIZE = { width: 448, height: 600 } as const;
const PHONE_MEDIA = "(max-width: 479px)";

export type PreviewSize = { width: number; height: number };
const FULL_SIZE: PreviewSize = { width: SIZE, height: SIZE };

/** The live map's default view (see sightings-map.tsx). */
export const DEFAULT_PREVIEW_VIEW = { lat: ALBERTA_CENTER[0], lng: ALBERTA_CENTER[1], zoom: 6 };

export type MapPreviewView = { lat: number; lng: number; zoom: number };

/**
 * Google's night style, close to the live map's dark color scheme. The Static
 * Maps API can't combine `style` with `map_id`, so the dark image never uses the map ID.
 */
const DARK_STYLES = [
  "element:geometry|color:0x242f3e",
  "element:labels.text.stroke|color:0x242f3e",
  "element:labels.text.fill|color:0x746855",
  "feature:administrative.locality|element:labels.text.fill|color:0xd59563",
  "feature:poi|visibility:off",
  "feature:road|element:geometry|color:0x38414e",
  "feature:road|element:geometry.stroke|color:0x212a37",
  "feature:road|element:labels.text.fill|color:0x9ca5b3",
  "feature:road.highway|element:geometry|color:0x746855",
  "feature:road.highway|element:geometry.stroke|color:0x1f2835",
  "feature:road.highway|element:labels.text.fill|color:0xf3d19c",
  "feature:transit|visibility:off",
  "feature:water|element:geometry|color:0x17263c",
  "feature:water|element:labels.text.fill|color:0x515c6d",
];

export function staticMapUrl(
  view: MapPreviewView,
  scheme: "light" | "dark",
  key = API_KEY,
  mapId = MAP_ID,
  size: PreviewSize = FULL_SIZE,
): string {
  const params = new URLSearchParams({
    center: `${view.lat},${view.lng}`,
    zoom: String(view.zoom),
    size: `${size.width}x${size.height}`,
    scale: "1",
    format: "jpg",
    key,
  });
  if (scheme === "dark") {
    for (const style of DARK_STYLES) params.append("style", style);
  } else if (mapId && mapId !== "DEMO_MAP_ID") {
    params.set("map_id", mapId);
  }
  return `https://maps.googleapis.com/maps/api/staticmap?${params}`;
}

/**
 * A still Google map of the live map's starting view, shown in the map's box
 * until the interactive map has loaded. It's in the server-rendered HTML, so
 * on phones it paints long before the Maps JavaScript runs, and it becomes
 * the page's largest paint (LCP) instead of the live map's first tile.
 *
 * At phone widths the image is drawn at its natural size, centered, so
 * it lines up with the live map at the same zoom; wider boxes stretch it to cover.
 *
 * With `overlay`, it covers the live map (which sits in a `relative` box) until
 * the map's first tiles have drawn, so the box never goes blank in between.
 */
export function MapPreview({
  view = DEFAULT_PREVIEW_VIEW,
  overlay = false,
}: {
  view?: MapPreviewView;
  overlay?: boolean;
}) {
  if (!API_KEY) return overlay ? null : <div className={`${BOX_CLASS} animate-pulse`} />;

  const light = staticMapUrl(view, "light");
  const dark = staticMapUrl(view, "dark");
  const lightPhone = staticMapUrl(view, "light", API_KEY, MAP_ID, PHONE_SIZE);
  const darkPhone = staticMapUrl(view, "dark", API_KEY, MAP_ID, PHONE_SIZE);

  return (
    <div
      className={
        overlay
          ? "pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-lg bg-slate-200 dark:bg-slate-800"
          : BOX_CLASS
      }
      aria-hidden={overlay || undefined}
    >
      <picture>
        {/* The first matching source wins, so the phone ones go first. */}
        <source media={`(prefers-color-scheme: dark) and ${PHONE_MEDIA}`} srcSet={darkPhone} />
        <source media="(prefers-color-scheme: dark)" srcSet={dark} />
        <source media={PHONE_MEDIA} srcSet={lightPhone} />
        <img
          src={light}
          alt=""
          width={SIZE}
          height={SIZE}
          fetchPriority="high"
          className="h-full w-full object-none sm:object-cover"
        />
      </picture>
    </div>
  );
}
