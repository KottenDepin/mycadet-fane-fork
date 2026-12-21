// Keeps the app's own files on the phone so it opens without a connection.
// Task data is not handled here: the app keeps it in IndexedDB.
const CACHE = "fane-tasks-phone-v27";
const SHELL = ["/", "/app.css", "/app.js", "/search.js", "/manifest.webmanifest", "/icon.svg", "/icon-180.png", "/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Saved copy first, refreshed in the background: an update shows on the next open.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin) return;
  const key = url.pathname === "/index.html" ? "/" : url.pathname;
  if (!SHELL.includes(key)) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(key);
      const fresh = fetch(event.request)
        .then((res) => {
          if (res.ok) cache.put(key, res.clone());
          return res;
        })
        .catch(() => hit);
      event.waitUntil(fresh);
      return hit ?? fresh;
    }),
  );
});
