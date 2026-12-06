const CACHE_NAME = "ascoville-youth-shell-v136";
const LEGACY_COMMUNITY_IMAGE_CACHE = "ascoville-youth-community-images-v1";
const APP_SHELL = [
  "./",
  "./index.html",
  "./attendance.html",
  "./cleaners.html",
  "./events.html",
  "./officers.html",
  "./manifest.webmanifest?v=202611161930",
  "./styles.css?v=202611231229",
  "./loading.css?v=202611162038",
  "./loading.js?v=202611172130",
  "./attendance.css?v=202612050417",
  "./cleaners.css?v=202611180039",
  "./events.css?v=202611172345",
  "./officers.css?v=202611172345",
  "./navigation.js?v=202611181900",
  "./pwa-refresh.js",
  "./attendance-config.js",
  "./data-cache.js",
  "./attendance.js",
  "./cleaners.js",
  "./events.js",
  "./officers.js",
  "./images/officers/aljon.jpg",
  "./images/officers/dave.jpg",
  "./images/officers/exur.jpg",
  "./images/officers/careline.jpg",
  "./images/officers/celestina.jpg",
  "./images/officers/florwyn.jpg",
  "./images/officers/angelica.jpg",
  "./images/officers/hyacinth.jpg",
  "./images/officers/earl-john.jpg",
  "./images/officers/madel.jpg",
  "./images/officers/jaira.jpg",
  "./app.js?v=202611161700",
  "./community-feed.js?v=202611231229",
  "./officers.js?v=202611172205",
  "./icons/icon-180.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-512-maskable.png",
  "./icons/icon-32.png"
];

self.addEventListener("message", event => {
  if (event.data && event.data.type === "ACTIVATE_UPDATE") {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(names
        .filter(name =>
          name === LEGACY_COMMUNITY_IMAGE_CACHE ||
          name.startsWith("ascoville-youth-shell-") && name !== CACHE_NAME
        )
        .map(name => caches.delete(name))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET") return;

  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      }).catch(async () => {
        const appRoot = new URL(self.registration.scope).pathname;
        if (url.pathname === appRoot) {
          const attendance = await caches.match("./attendance.html");
          if (attendance) return attendance;
        }
        const cached = await caches.match(request, { ignoreSearch: true });
        if (cached) return cached;
        const home = await caches.match("./index.html");
        return home || Response.error();
      })
    );
    return;
  }

  if (/\.(css|js|webmanifest|png|jpe?g|webp|svg|ico)$/i.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(cache => cache.match(request).then(cached => cached || fetch(request).then(response => {
        if (response.ok) cache.put(request, response.clone());
        return response;
      })))
    );
  }
});
