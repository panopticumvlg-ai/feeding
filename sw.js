/* Service worker: офлайн-оболочка приложения */
const VERSION = "v1.2.0";   // редактор графика: новый кэш после обновления
const CACHE = "feeding-" + VERSION;

const SHELL = [
  "./",
  "./index.html",
  "./app.js",
  "./fonts.css",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./fonts/manrope-cyrillic-normal-400.woff2",
  "./fonts/manrope-cyrillic-normal-600.woff2",
  "./fonts/manrope-cyrillic-normal-700.woff2",
  "./fonts/manrope-latin-normal-400.woff2",
  "./fonts/manrope-latin-normal-600.woff2",
  "./fonts/manrope-latin-normal-700.woff2",
  "./fonts/lora-cyrillic-normal-400.woff2",
  "./fonts/lora-cyrillic-normal-500.woff2",
  "./fonts/lora-cyrillic-normal-600.woff2",
  "./fonts/lora-latin-normal-500.woff2"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      // не падаем целиком, если один файл не отдался
      Promise.all(SHELL.map((u) => cache.add(new Request(u, { cache: "reload" })).catch(() => null)))
    )
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // навигация: сеть → кэш → index.html
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put("./index.html", copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match("./index.html").then((r) => r || caches.match("./")))
    );
    return;
  }

  // статика: кэш → сеть (с обновлением кэша)
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) {
        fetch(req).then((res) => {
          if (res && res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone())).catch(() => {});
        }).catch(() => {});
        return cached;
      }
      return fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match("./index.html"));
    })
  );
});
