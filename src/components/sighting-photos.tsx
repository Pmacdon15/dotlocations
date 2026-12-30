"use client";

/* eslint-disable @next/next/no-img-element -- links to social CDNs, shown as they are; nothing is copied or resized */
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { type SightingImage, visibleImages } from "@/lib/images";

let clock = Date.now();

function subscribeClock(onChange: () => void): () => void {
  clock = Date.now();
  const id = setInterval(() => {
    clock = Date.now();
    onChange();
  }, 60_000);
  return () => clearInterval(id);
}

/**
 * The real current time, refreshed each minute, or null while hydrating: link
 * expiry is about now (also on History), and waiting for the browser keeps a
 * cached server render from disagreeing with it.
 */
function useClientNow(): number | null {
  return useSyncExternalStore(
    subscribeClock,
    () => clock,
    () => null,
  );
}

/**
 * Thumbnails of a sighting's photos: scene photos first, only while their
 * links still work, and any that fail to load are hidden. Tapping one opens
 * it full size.
 */
export function SightingPhotos({
  images,
  size = "md",
  className = "",
}: {
  images: readonly SightingImage[] | undefined;
  size?: "sm" | "md";
  className?: string;
}) {
  const now = useClientNow();
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set());
  const [openUrl, setOpenUrl] = useState<string | null>(null);
  const shown =
    now === null ? [] : visibleImages(images as SightingImage[] | undefined, now).filter((img) => !broken.has(img.url));

  const markBroken = (url: string) =>
    setBroken((prev) => {
      const next = new Set(prev);
      next.add(url);
      return next;
    });

  if (!shown.length && !openUrl) return null;
  const thumb = size === "sm" ? "h-14 w-14" : "h-16 w-16";

  return (
    <>
      {shown.length ? (
        <ul className={`flex gap-1.5 overflow-x-auto pb-1 ${className}`} aria-label="Photos from the posts">
          {shown.map((img, i) => (
            <li key={img.url} className="shrink-0">
              <button
                type="button"
                onClick={() => setOpenUrl(img.url)}
                className={`block overflow-hidden rounded-md border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800 ${thumb}`}
                title={img.fromComment ? "Photo from a comment" : "Photo from the post"}
              >
                {/* biome-ignore lint/performance/noImgElement: links to social CDNs, shown as they are */}
                <img
                  src={img.url}
                  alt={`${img.fromComment ? "From a comment" : "From the post"} (${i + 1} of ${shown.length})`}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                  onError={() => markBroken(img.url)}
                />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {openUrl ? <PhotoViewer url={openUrl} onClose={() => setOpenUrl(null)} onError={markBroken} /> : null}
    </>
  );
}

function PhotoViewer({ url, onClose, onError }: { url: string; onClose: () => void; onError: (url: string) => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // On document.body: inside the map's popup a fixed overlay would be clipped to the popup.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Photo"
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/85 p-4"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") onClose();
      }}
    >
      {/* biome-ignore lint/performance/noImgElement: links to social CDNs, shown as they are */}
      <img
        src={url}
        alt="Full size"
        referrerPolicy="no-referrer"
        className="max-h-full max-w-full rounded object-contain"
        onError={() => {
          onError(url);
          onClose();
        }}
      />
      <button
        type="button"
        onClick={onClose}
        className="absolute top-3 right-3 rounded-full bg-white/90 px-3 py-1 text-sm font-medium text-slate-900"
      >
        Close
      </button>
    </div>,
    document.body,
  );
}
