/**
 * Bhakti Mala — Offline-First Service Worker
 * Precaches all local app assets; skips interception on Android WebViewAssetLoader host.
 */

const CACHE_NAME = 'bhakti-mala-v0.3.1';

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/app.js',
  './js/mantras.js',
  './js/i18n.js',
  './js/state.js',
  './js/bridge.js',
  './js/mala-canvas.js',
  './js/audio-engine.js',
  './js/analytics.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './audio/credits.json',
  './audio/bell_tap.mp3',
  './audio/bell_quarter.mp3',
  './audio/bell_mala.mp3',
  './audio/bell_bg.mp3',
  './audio/om_tap.mp3',
  './audio/om_bg.mp3',
  './audio/bg_shiva_vocal.mp3',
  './audio/bg_gayatri.mp3',
  './audio/bg_mahamrityunjaya.mp3',
  './audio/bg_guru_stotram.mp3',
  './audio/bg_samaveda.mp3',
  './audio/bg_singing_bowl.mp3',
  './audio/bowl_tap.mp3',
];

function isAndroidAssetHost(url) {
  return url.hostname === 'appassets.androidplatform.net';
}

self.addEventListener('install', (event) => {
  if (isAndroidAssetHost(self.location)) {
    self.skipWaiting();
    return;
  }
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        PRECACHE_URLS.map((assetUrl) => cache.add(new Request(assetUrl, { cache: 'reload' })))
      );
      await self.skipWaiting();
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((oldKey) => caches.delete(oldKey))
      );
      await self.clients.claim();
    })
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (isAndroidAssetHost(url)) return;
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => {
          if (request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return new Response('', { status: 503, statusText: 'Offline' });
        });
    })
  );
});
