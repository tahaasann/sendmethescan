// Keeps the app usable without internet. Raise VERSION with every release.
const VERSION = "v4", SHELL = "smts-shell-" + VERSION, READER = "smts-reader-1";
const FILES = ["./", "css/app.css", "js/app.js", "js/ui.js", "js/i18n.js", "js/store.js", "js/trace.js", "js/pictures.js", "js/vision.js", "js/vision-worker.js", "js/camera.js", "js/crop.js", "js/ocr.js", "js/report.js", "js/send.js", "js/pdf.js", "js/office.js", "js/fields.js", "js/request.js", "fonts/archivo.woff2", "fonts/archivo-ext.woff2", "icons/icon.svg", "icons/icon-192.png", "manifest.webmanifest"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))))));
self.addEventListener("message", (e) => { if (e.data === "now") self.skipWaiting(); });
self.addEventListener("activate", (e) => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith("smts-") && k !== SHELL && k !== READER) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  // The text reader is large; it is stored the first time it is used.
  if (url.pathname.includes("/vendor/")) { e.respondWith(caches.open(READER).then(async (c) => (await c.match(e.request)) || fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; }))); return; }
  e.respondWith(caches.open(SHELL).then(async (c) => (await c.match(e.request.mode === "navigate" ? "./" : e.request, { ignoreSearch: true })) || fetch(e.request)));
});
