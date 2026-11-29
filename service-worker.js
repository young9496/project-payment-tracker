// Offline cache. Bump CACHE_VERSION on every deploy so clients refresh.
const CACHE_VERSION = "ppt-v2";
const APP_SHELL = [
  "./", "./index.html", "./app.js", "./logic.js", "./statements.js", "./drive.js", "./config.js",
  "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon.png",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE_VERSION).then(c => c.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Never cache Google APIs / sign-in — always go to the network.
  if (/googleapis\.com|accounts\.google\.com|gstatic\.com/.test(url.host)) return;
  // config.js: network-first so access + sync changes take effect immediately
  // (fall back to the cached copy only when offline). Prevents a stale lock.
  if (url.origin === location.origin && url.pathname.endsWith("config.js")) {
    e.respondWith(fetch(req).then(res => {
      const copy = res.clone(); caches.open(CACHE_VERSION).then(c => c.put(req, copy)); return res;
    }).catch(() => caches.match(req)));
    return;
  }
  // Same-origin app files: cache-first, fall back to network and cache it.
  if (url.origin === location.origin) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      const copy = res.clone(); caches.open(CACHE_VERSION).then(c => c.put(req, copy)); return res;
    }).catch(() => caches.match("./index.html"))));
    return;
  }
  // CDN libs (SheetJS, pdf.js, fonts): stale-while-revalidate.
  e.respondWith(caches.match(req).then(hit => {
    const net = fetch(req).then(res => { const copy = res.clone(); caches.open(CACHE_VERSION).then(c => c.put(req, copy)); return res; }).catch(() => hit);
    return hit || net;
  }));
});
