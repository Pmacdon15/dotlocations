"use client";

import { useMap } from "@vis.gl/react-google-maps";
import { useEffect } from "react";
import type { HeatPoint } from "@/lib/history";

/**
 * Single-hue sequential ramp (light → dark red, the site's sighting colour):
 * faint spots fade to transparent, busy spots turn deep red.
 */
const RAMP_STOPS: [number, string][] = [
  [0, "rgba(254, 202, 202, 0)"],
  [0.25, "rgba(252, 165, 165, 1)"], // red-300
  [0.5, "rgba(239, 68, 68, 1)"], // red-500
  [0.75, "rgba(185, 28, 28, 1)"], // red-700
  [1, "rgba(127, 29, 29, 1)"], // red-900
];

/** CSS gradient matching the ramp, for the legend. */
export const HEAT_LEGEND_GRADIENT = `linear-gradient(to right, ${RAMP_STOPS.map(([at, c]) => `${c} ${at * 100}%`).join(", ")})`;

/** Highest alpha a heat pixel reaches, so the roads underneath stay readable. */
const MAX_ALPHA = 0.85;

function buildPalette(): Uint8ClampedArray {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 1;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new Uint8ClampedArray(256 * 4);
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  for (const [at, color] of RAMP_STOPS) grad.addColorStop(at, color);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 1);
  return ctx.getImageData(0, 0, 256, 1).data;
}

function buildBrush(radius: number): HTMLCanvasElement {
  const brush = document.createElement("canvas");
  const size = radius * 2;
  brush.width = size;
  brush.height = size;
  const ctx = brush.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(radius, radius, 0, radius, radius, radius);
    grad.addColorStop(0, "rgba(0,0,0,1)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  return brush;
}

/** Brush radius in screen pixels: wide at province zoom, tighter when zoomed in. */
function radiusForZoom(zoom: number): number {
  return Math.round(Math.min(48, Math.max(14, 14 + (zoom - 6) * 5)));
}

/**
 * Draws weighted points as a heat map on a canvas laid over the map. Not
 * clickable, so map clicks and markers behave as before.
 */
export function HeatmapOverlay({ points }: { points: readonly HeatPoint[] }) {
  const map = useMap();

  useEffect(() => {
    // The Maps library can be missing if its script failed to load; draw nothing then.
    if (!map || points.length === 0 || typeof google === "undefined" || !google.maps?.OverlayView) return;
    let removed = false;

    const palette = buildPalette();
    const maxWeight = points.reduce((m, p) => Math.max(m, p.weight), 1);
    const brushes = new Map<number, HTMLCanvasElement>();
    const latLngs = points.map((p) => ({ at: new google.maps.LatLng(p.lat, p.lng), weight: p.weight }));

    class Overlay extends google.maps.OverlayView {
      canvas = document.createElement("canvas");

      onAdd() {
        this.canvas.style.position = "absolute";
        this.canvas.style.pointerEvents = "none";
        this.getPanes()?.overlayLayer.appendChild(this.canvas);
      }

      onRemove() {
        this.canvas.remove();
      }

      draw() {
        // Google can call draw() from a frame it queued before teardown; by then the canvas is gone.
        if (removed) return;
        try {
          this.paint();
        } catch (error) {
          // A failed paint only loses the heat layer for this frame; the map itself keeps working.
          console.warn("Heatmap overlay failed to draw", error);
        }
      }

      paint() {
        const projection = this.getProjection();
        const center = map?.getCenter();
        if (!projection || !center || !map) return;

        // Cover the visible map with some margin so panning doesn't show an edge
        // before the next redraw (and rotated maps stay covered).
        const div = map.getDiv();
        const pad = Math.ceil(Math.hypot(div.clientWidth, div.clientHeight) / 2);
        const width = Math.max(1, div.clientWidth + pad * 2);
        const height = Math.max(1, div.clientHeight + pad * 2);
        const centerPx = projection.fromLatLngToDivPixel(center);
        if (!centerPx) return;
        const left = Math.round(centerPx.x - width / 2);
        const top = Math.round(centerPx.y - height / 2);

        const canvas = this.canvas;
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        canvas.style.left = `${left}px`;
        canvas.style.top = `${top}px`;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;

        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;
        ctx.clearRect(0, 0, width, height);

        const radius = radiusForZoom(map.getZoom() ?? 6);
        let brush = brushes.get(radius);
        if (!brush) {
          brush = buildBrush(radius);
          brushes.set(radius, brush);
        }

        let drew = false;
        for (const p of latLngs) {
          const px = projection.fromLatLngToDivPixel(p.at);
          if (!px) continue;
          const x = px.x - left;
          const y = px.y - top;
          if (x < -radius || y < -radius || x > width + radius || y > height + radius) continue;
          // Square root so one very busy spot doesn't wash out every other one.
          ctx.globalAlpha = Math.min(1, Math.max(0.12, Math.sqrt(p.weight / maxWeight)));
          ctx.drawImage(brush, x - radius, y - radius);
          drew = true;
        }
        ctx.globalAlpha = 1;
        if (!drew) return;

        const image = ctx.getImageData(0, 0, width, height);
        const px = image.data;
        for (let i = 3; i < px.length; i += 4) {
          const a = px[i];
          if (a === 0) continue;
          const o = a * 4;
          px[i - 3] = palette[o];
          px[i - 2] = palette[o + 1];
          px[i - 1] = palette[o + 2];
          px[i] = Math.round(palette[o + 3] * MAX_ALPHA);
        }
        ctx.putImageData(image, 0, 0);
      }
    }

    const overlay = new Overlay();
    overlay.setMap(map);
    const idle = map.addListener("idle", () => overlay.draw());
    return () => {
      removed = true;
      idle.remove();
      overlay.setMap(null);
    };
  }, [map, points]);

  return null;
}
