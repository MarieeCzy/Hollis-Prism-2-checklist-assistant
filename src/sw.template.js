const CORE = __CORE__;
const OCR = __OCR__;
const SCOPE = new URL(self.registration.scope).pathname;
const CORE_CACHE = `prism2:${SCOPE}:core:__CORE_V__`;
const OCR_CACHE = `prism2:${SCOPE}:ocr:__OCR_V__`;

async function fill(name, list) {
  const cache = await caches.open(name);
  const have = await Promise.all(list.map((u) => cache.match(u)));
  await cache.addAll(list.filter((_, i) => !have[i]).map((u) => new Request(u, { cache: 'reload' })));
}
self.addEventListener('install', (e) => {
  // Lista musi działać offline, więc jej brak przerywa instalację. OCR (ok. 7 MB) nie blokuje listy.
  e.waitUntil(fill(CORE_CACHE, CORE).then(() => fill(OCR_CACHE, OCR).catch(() => {})));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys())
      if (k.startsWith(`prism2:${SCOPE}:`) && k !== CORE_CACHE && k !== OCR_CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('message', (e) => {
  if (e.data === 'update') self.skipWaiting();
  if (e.data === 'ocr') e.waitUntil(fill(OCR_CACHE, OCR).catch(() => {}));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith(SCOPE)) return;
  e.respondWith((async () => {
    const key = e.request.mode === 'navigate' ? './' : e.request;
    for (const name of [CORE_CACHE, OCR_CACHE]) {
      const hit = await (await caches.open(name)).match(key, { ignoreSearch: true });
      if (hit) return hit;
    }
    return fetch(e.request);
  })());
});
