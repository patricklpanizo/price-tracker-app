// Keeps the app itself available offline. Price data is not cached here
// (the "cigar-photos" cache, for all My Collection photos, belongs to collection.js)
// (it comes from api.github.com and is kept by the app in localStorage).
const CACHE = "flights-v19";
const SHELL = ["./", "index.html", "style.css", "charts.js", "collection.js", "cigars.js",
               "whisky-taste.js", "whisky-map.js", "whiskies.js", "app.js", "manifest.webmanifest",
               "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== "cigar-photos").map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Network first (so updates show up), cached copy when offline.
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request).then(r => r || caches.match("index.html")))
  );
});
