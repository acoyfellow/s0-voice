// s0-voice service worker: the whole page, voice included, is one cached file.
// Cache first, so it opens at once on a bad signal; a new version is picked up on the next visit.
const CACHE = "s0-voice-__VERSION__";
const FILES = ["/", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/favicon.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("s0-voice-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || !FILES.includes(url.pathname)) return;
  // ignoreSearch: "/?text=..." (shared from another app) is still the same page
  e.respondWith(caches.open(CACHE).then((c) => c.match(url.pathname, { ignoreSearch: true })).then((hit) => hit || fetch(e.request)));
});
