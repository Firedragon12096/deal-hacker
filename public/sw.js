// Deal Hacker service worker — caches static assets so the site is
// installable and opens fast. The HTML page itself is NETWORK-FIRST so
// site updates always reach visitors; API calls are never cached
// (live leaderboard).
const CACHE = 'deal-hacker-v2';
const SHELL = ['/', '/index.html', '/manifest.json', '/icon-192.png', '/icon-512.png', '/icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.pathname.startsWith('/api/')) return; // always live
  const isPage = e.request.mode === 'navigate' || u.pathname === '/' || u.pathname === '/index.html';
  if (isPage) {
    // Network-first: fresh HTML whenever we're online, cache only as offline fallback.
    e.respondWith(
      fetch(e.request).then(resp => {
        const copy = resp.clone();
        caches.open(CACHE).then(c => c.put('/index.html', copy)).catch(() => {});
        return resp;
      }).catch(() => caches.match('/index.html'))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request).then(resp => {
      const copy = resp.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
      return resp;
    }).catch(() => caches.match('/index.html')))
  );
});
