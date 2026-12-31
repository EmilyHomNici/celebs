// Lets the app open offline. Bump VERSION whenever the app's files change.
const VERSION = 'app-2', PHOTOS = 'photos-1', MAX_PHOTOS = 400;
const FILES = ['./', 'index.html', 'style.css', 'core.js', 'wiki.js', 'app.js', 'lib/ts-fsrs.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== PHOTOS).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (/^(upload|thumb)\.wikimedia\.org$/.test(u.hostname)) e.respondWith(photo(e.request));
  else if (u.origin === location.origin) e.respondWith(caches.match(e.request, { cacheName: VERSION, ignoreSearch: true }).then(r => r || fetch(e.request)));
});
self.addEventListener('push', e => e.waitUntil(self.registration.showNotification('Who’s that?', { body: 'Got five minutes? Your people are waiting.', icon: 'icons/icon-192.png', tag: 'daily' })));
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then(w => w.length ? w[0].focus() : self.clients.openWindow('./'))); });
async function photo(req) {
  const c = await caches.open(PHOTOS), hit = await c.match(req.url);
  if (hit) return hit;
  let r;
  try { r = await fetch(req.url, { mode: 'cors', credentials: 'omit' }); } catch (e) { return fetch(req); } // shown but not saved, if saving isn't allowed
  if (r.ok && r.type === 'cors') {
    c.put(req.url, r.clone()).then(async () => { const ks = await c.keys(); for (const k of ks.slice(0, Math.max(0, ks.length - MAX_PHOTOS))) c.delete(k); }).catch(() => {});
  }
  return r;
}
