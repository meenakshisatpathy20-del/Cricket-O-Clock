// Lets the app open without internet and shows wicket alerts. The score itself is kept in localStorage.
const CACHE = 'coc-v2';
// Saves the page and every file it needs, so one visit is enough to open it offline later.
async function savePage() {
  const cache = await caches.open(CACHE), page = await fetch('/');
  const files = new Set((await page.clone().text()).match(/\/_next\/static\/[^"'\\ )]+/g) || []);
  await Promise.all([cache.put('/', page), cache.addAll(['/icon.svg', '/icon-192.png', ...['au', 'bd', 'gb-eng', 'in', 'lk', 'nz', 'pk', 'za'].map((f) => `/flags/${f}.svg`)]), ...[...files].map((f) => cache.add(f).catch(() => {}))]);
}
self.addEventListener('install', (e) => e.waitUntil(savePage().then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const keep = (res) => { if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); } return res; };
  // Files with a hash in their name never change, so the saved copy is always right.
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/flags/')) { e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then(keep))); return; }
  // Pages: newest first, saved copy when offline.
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).then(keep).catch(async () => (await caches.match(e.request)) || caches.match('/')));
});

self.addEventListener('push', (e) => {
  const d = e.data ? e.data.json() : { title: 'Wicket!', body: '', url: '/' };
  // The same tag means a new wicket replaces the last alert instead of piling up.
  e.waitUntil(self.registration.showNotification(d.title, { body: d.body, icon: '/icon-192.png', badge: '/icon-192.png', tag: 'wicket', renotify: true, data: d.url }));
});
self.addEventListener('notificationclick', (e) => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then((open) => (open[0] ? open[0].focus() : self.clients.openWindow(e.notification.data)))); });
