const CACHE_NAME = "springatlas-mobile-v2.12";
const TILE_CACHE = "springatlas-tiles-v1";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./seed.js",
  "./zip.js",
  "./app.js",
  "./manifest.webmanifest",
  "./icon.svg",
  "./vendor/maplibre-gl.mjs",
  "./vendor/maplibre-gl-worker.mjs",
  "./vendor/maplibre-gl.css",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME && k !== TILE_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = event.request.url;

  if (
    url.includes("tile.openstreetmap.org") ||
    url.includes("tile.opentopomap.org") ||
    url.includes("arcgisonline.com")
  ) {
    event.respondWith(
      caches.open(TILE_CACHE).then((cache) =>
        cache.match(event.request).then((hit) => {
          if (hit) return hit;
          return fetch(event.request)
            .then((resp) => {
              if (resp.ok) cache.put(event.request, resp.clone());
              return resp;
            })
            .catch(() => new Response("", { status: 504 }));
        })
      )
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).catch(() => caches.match("./index.html"));
    })
  );
});
