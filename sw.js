/* ==========================================================================
   BiBi AI Companion — Service Worker (App Shell Cache)
   ========================================================================== */

const CACHE_NAME = 'bibi-ai-shell-v4';

const SHELL_ASSETS = [
  './',
  './index.html',
  './css/pixel-ui.css',
  './manifest.json',
  './js/widgets.js',
  './js/voice.js',
  './js/api-client.js',
  './js/modules.js',
  './js/app.js',
  './assets/stickers/black-cat-phone.png',
  './assets/stickers/black-cat-happy.png',
  './assets/stickers/black-cat-boba.png',
  './assets/stickers/black-cat-hearts.png'
];

const BYPASS_HOSTS = [
  'open-meteo.com',
  'api.open-meteo.com',
  'script.google.com',
  'script.googleusercontent.com',
  'generativelanguage.googleapis.com'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        SHELL_ASSETS.map((asset) =>
          cache.add(asset).catch(() => null)
        )
      )
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') {
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch (err) {
    return;
  }

  // Only handle http(s) requests
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return;
  }

  // Bypass external API requests (Open-Meteo, Google Apps Script Proxy, Gemini)
  const isBypassedHost = BYPASS_HOSTS.some(
    (host) => url.hostname === host || url.hostname.endsWith(`.${host}`)
  );
  if (isBypassedHost || url.origin !== self.location.origin) {
    return;
  }

  // Network-first strategy for same-origin static shell files with cache fallback
  event.respondWith(
    fetch(request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.ok) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(request, responseClone).catch(() => {});
          });
        }
        return networkResponse;
      })
      .catch(() =>
        caches.match(request).then((cached) => {
          if (cached) {
            return cached;
          }
          if (request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return Response.error();
        })
      )
  );
});
