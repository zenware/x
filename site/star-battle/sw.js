/* Offline cache for Star Battle. Bump the version when shipping app changes. */
const CACHE = "star-battle-v13";
const ASSETS = [
  "./",
  "./index.html",
  "./app.js",
  "./core.js",
  "./deduction.js",
  "./worker.js",
  "./manifest.webmanifest",
  "./icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const oldCaches = keys.filter((key) => key.startsWith("star-battle-") && key !== CACHE);
      await Promise.all(oldCaches.map((key) => caches.delete(key)));
      await self.clients.claim();
      if (oldCaches.length) {
        // A deployment replaced a previous build. Refresh controlled tabs so
        // nobody keeps playing a stale cached UI after an update.
        const clients = await self.clients.matchAll({ type: "window" });
        await Promise.allSettled(clients.map((client) => client.navigate(client.url)));
      }
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      try {
        // Always prefer the network while online so a deployment is picked up
        // on the next load. The cache is only for offline play.
        const response = await fetch(request, { cache: "reload" });
        if (response && response.ok) cache.put(request, response.clone());
        return response;
      } catch (err) {
        const cached = await cache.match(request, { ignoreSearch: true });
        if (cached) return cached;
        if (request.mode === "navigate") {
          const fallback = await caches.match("./index.html");
          if (fallback) return fallback;
        }
        return Response.error();
      }
    })
  );
});
