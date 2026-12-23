// GR Simulator service worker: makes the site installable and lets it open with no connection.
// Network first (so a deploy shows at once), with the last copy kept for offline use.
// Files carry ?v= stamps, so there is never a stale mix of old and new.
const CACHE = 'grsim-shell-v2';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    // each page is kept under its own address, without the ?tour=1 and the like
    const page = new URL(req.url);
    page.search = '';
    page.hash = '';
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(page.href, copy));
          }
          return res;
        })
        .catch(() => caches.match(page.href).then((hit) => hit || caches.match(new URL('./', location.href).href)).then((hit) => hit || Response.error())),
    );
    return;
  }
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          const url = new URL(req.url);
          caches.open(CACHE).then(async (c) => {
            await c.put(req, copy);
            // Drop copies of this file from older versions.
            for (const old of await c.keys()) {
              const o = new URL(old.url);
              if (o.pathname === url.pathname && o.search !== url.search) await c.delete(old);
            }
          });
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || Response.error())),
  );
});
