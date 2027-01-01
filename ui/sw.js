/* PDF Studio Pro: keeps the app usable offline. The version and file list are filled in when the site is built. */
'use strict';
const CACHE = 'pdfstudio-app-__VERSION__';
const LARGE = 'pdfstudio-large-__LARGE__';
const FILES = __FILES__;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES.map(file => new Request(file, {cache: 'no-cache'})))));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('pdfstudio-') && name !== CACHE && name !== LARGE) await caches.delete(name);
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => { if (event.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', event => {
  const {request} = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith(new URL('./', location).pathname)) return;
  // Signature request links must always reach the current page.
  if (/\/(?:sign\.html|cloud\.json)$/.test(url.pathname)) return;
  // The landing page is its own site, not part of the offline app.
  if (url.pathname.startsWith(new URL('./landing/', location).pathname)) return;
  event.respondWith((async () => {
    const client = event.clientId && await self.clients.get(event.clientId);
    if (client && /\/sign\.html/.test(client.url)) return fetch(request);
    const app = await caches.open(CACHE);
    // The front page comes from the network, and without one the app opens in its place.
    if (request.mode === 'navigate' && url.pathname.endsWith('/')) return fetch(request).catch(() => app.match('app.html'));
    const hit = await app.match(request, {ignoreSearch: true});
    if (hit) return hit;
    // OCR models, character maps and other big files are kept once they have been used.
    const large = /\/vendor\//.test(url.pathname) ? await caches.open(LARGE) : null;
    const saved = await large?.match(request);
    if (saved) return saved;
    const response = await fetch(request);
    if (large && response.status === 200) event.waitUntil(large.put(request, response.clone()).catch(() => {}));
    return response;
  })());
});
