/*
 * CivicTrace service worker (Phase 7).
 *
 * Strategy:
 * - App shell (HTML) precached at install; navigation is network-first with
 *   cached shell / offline page fallback.
 * - Same-origin static assets are cached at runtime (cache-first) so a
 *   previously visited screen can reopen on a weak connection.
 * - /api/ requests and cross-origin requests (map tiles, fonts) are never
 *   intercepted or cached, protecting account data on shared devices.
 */

const CACHE_NAME = 'civictrace-shell-v1';
const SHELL_URLS = ['/index.html', '/manifest.webmanifest', '/offline.html'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(SHELL_URLS.map((url) => cache.add(new Request(url, { cache: 'reload' }))))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key.startsWith('civictrace-') && key !== CACHE_NAME).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isCacheableAsset(request, url) {
  if (request.method !== 'GET') return false;
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith('/api/')) return false;
  const destination = request.destination;
  if (['style', 'script', 'font', 'image'].includes(destination)) return true;
  return (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/manifest.webmanifest'
  );
}

async function networkFirstNavigation(request) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put('/index.html', response.clone()).catch(() => {});
    }
    return response;
  } catch {
    const cache = await caches.open(CACHE_NAME);
    const cachedShell = await cache.match('/index.html');
    if (cachedShell) return cachedShell;
    const offline = await cache.match('/offline.html');
    if (offline) return offline;
    return new Response(
      '<!doctype html><title>CivicTrace offline</title><h1>CivicTrace is offline</h1><p>Reconnect to load this page.</p>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

async function cacheFirstAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    return cached || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Never intercept API calls, auth flows, or cross-origin traffic.
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (isCacheableAsset(request, url)) {
    event.respondWith(cacheFirstAsset(request));
  }
});
