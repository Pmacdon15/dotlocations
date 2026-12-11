// Dotlocations service worker.
//
// Sighting data is live, so this worker never caches pages, API responses,
// RSC payloads or the KML feed: those always go to the network. It only
// caches content-hashed build assets and app icons (which never change under
// the same URL), and shows a small offline page when a navigation fails.

const VERSION = "v3";
const STATIC_CACHE = `dotlocations-static-${VERSION}`;
const OFFLINE_URL = "/offline.html";
const PRECACHE = [
  OFFLINE_URL,
  "/icons/icon-192.png",
  "/icons/maskable-192.png",
  "/icons/icon.svg",
  "/icons/badge-96.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("dotlocations-") && key !== STATIC_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isImmutableAsset(url) {
  return url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/");
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Page loads: always network. Only if the network is down, show the offline page.
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL).then((res) => res || Response.error())));
    return;
  }

  // Hashed build assets and icons: cache first, they never change in place.
  if (isImmutableAsset(url)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then((cache) =>
        cache.match(request).then(
          (hit) =>
            hit ||
            fetch(request).then((res) => {
              if (res.ok) cache.put(request, res.clone());
              return res;
            }),
        ),
      ),
    );
  }

  // Everything else (data, RSC, API, KML) falls through to the network untouched.
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "AB DOT Watch",
    body: "A DOT sighting was reported in your alert area.",
    url: "/",
    tag: "dotlocations-alert",
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        payload = {
          title: typeof parsed.title === "string" && parsed.title ? parsed.title : payload.title,
          body: typeof parsed.body === "string" ? parsed.body : payload.body,
          url: typeof parsed.url === "string" && parsed.url.startsWith("/") ? parsed.url : "/",
          tag: typeof parsed.tag === "string" && parsed.tag ? parsed.tag : payload.tag,
          icon: typeof parsed.icon === "string" && parsed.icon.startsWith("/") ? parsed.icon : payload.icon,
          badge: typeof parsed.badge === "string" && parsed.badge.startsWith("/") ? parsed.badge : payload.badge,
        };
      }
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon,
      badge: payload.badge,
      tag: payload.tag,
      renotify: false,
      data: { url: payload.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl =
    event.notification.data && typeof event.notification.data.url === "string" ? event.notification.data.url : "/";
  const targetUrl = new URL(rawUrl, self.location.origin);
  const safeHref = targetUrl.origin === self.location.origin ? targetUrl.href : `${self.location.origin}/`;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          return client.focus().then((focused) => {
            if (focused && "navigate" in focused && focused.url !== safeHref) {
              return focused.navigate(safeHref);
            }
            return focused;
          });
        }
      }
      return self.clients.openWindow(safeHref);
    }),
  );
});
