// Caches the app's own files so it opens offline. Never caches Supabase data.
const CACHE = "together-tasks-v1";
const SHELL = [
  "./", "style.css", "config.js", "app.js", "language.js", "voice.js", "pwa.js",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png"
];
const shellUrls = new Set(SHELL.map(path => new URL(path, self.location).href));

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(SHELL.map(path => new Request(path, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(key => key.startsWith("together-tasks-") && key !== CACHE)
        .map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function save(key, response) {
  const cache = await caches.open(CACHE);
  await cache.put(key, response);
}

// Fresh files when online, saved files when offline.
async function networkFirst(event, key) {
  try {
    const response = await fetch(event.request);
    if (response.ok) event.waitUntil(save(key, response.clone()));
    return response;
  } catch (error) {
    const cached = await caches.match(key);
    if (cached) return cached;
    throw error;
  }
}

// The Supabase library URL is pinned to a version, so a saved copy stays valid.
async function cacheFirst(event) {
  const cached = await caches.match(event.request);
  if (cached) return cached;
  const response = await fetch(event.request);
  if (response.ok) event.waitUntil(save(event.request, response.clone()));
  return response;
}

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const home = new URL("./", self.location);

  if (request.mode === "navigate" && url.origin === home.origin && url.pathname === home.pathname) {
    // Same page for "/", "/?local" and sign-in returns. The query is never stored.
    event.respondWith(networkFirst(event, home.href));
  } else if (shellUrls.has(url.href)) {
    event.respondWith(networkFirst(event, url.href));
  } else if (url.origin === "https://esm.sh") {
    event.respondWith(cacheFirst(event));
  }
});
