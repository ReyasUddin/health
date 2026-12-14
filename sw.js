// Family Health Record: keeps the app itself on this phone, so it opens at once, even without internet.
// Health records are never stored here. The app keeps its own copy in the phone's storage (removed when you lock the phone),
// and reading or saving always goes straight to your Google Sheet through your private link.
const VERSION = 'fhr-10';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== 'fhr-fonts').map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;                       // reads and saves (POST to Google) are never touched
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (!/\/(index\.html|manifest\.webmanifest|icon-[\w-]+\.png)?$/.test(url.pathname)) return;   // docs and code: always from GitHub
    // the app: from the phone at once; a newer copy is fetched in the background and used the next time it opens
    e.respondWith(caches.open(VERSION).then(async c => {
      const key = req.mode === 'navigate' ? 'index.html' : req;
      const hit = await c.match(key, { ignoreSearch: true });
      const net = fetch(req).then(r => { if (r && r.ok) c.put(key, r.clone()); return r; }).catch(() => null);
      if (hit) { e.waitUntil(net); return hit; }
      return (await net) || new Response('Offline, and the app is not saved on this phone yet. Open it once with internet.', { status: 503 });
    }));
    return;
  }
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    // the app's fonts, kept after the first time
    e.respondWith(caches.open('fhr-fonts').then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      try { const r = await fetch(req); if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()); return r; }
      catch (x) { return new Response('', { status: 503 }); }
    }));
  }
});
