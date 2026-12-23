// Service worker: lets the app install to a phone and show something useful
// with no signal. Pages always come from the network when possible, so people
// never see stale ratings; the last copy is shown only when offline.
const CACHE = "phrf-v4";
const OFFLINE = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll([OFFLINE, "/icons/icon.svg", "/manifest.webmanifest"])));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Signing out also clears the saved list: a committee member's copy names boat owners.
  if (req.method === "POST" && url.origin === self.location.origin && url.pathname === "/auth/signout") {
    event.waitUntil(caches.open(CACHE).then((c) => c.keys().then((keys) =>
      Promise.all(keys.filter((k) => new URL(k.url).pathname === "/").map((k) => c.delete(k))))));
    return;
  }
  if (req.method !== "GET") return;
  if (url.origin !== self.location.origin) return;

  // Static build files never change name, so cache them forever.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
      return res;
    })));
    return;
  }

  // Pages: network first. Only the Boats & ratings list (with the pursuit start
  // times) is kept for offline use (handy on the water with no signal).
  if (req.mode === "navigate") {
    const keep = url.pathname === "/";
    event.respondWith(
      fetch(req).then((res) => {
        if (keep && res.ok) {
          const copy = res.clone();
          const plain = res.clone();
          caches.open(CACHE).then((c) => { c.put(req.url, copy); c.put(url.pathname, plain); });
        }
        return res;
      }).catch(() => caches.match(req.url)
        .then((hit) => hit || (keep ? caches.match(url.pathname) : undefined))
        .then((hit) => hit || caches.match(OFFLINE))),
    );
  }
});
