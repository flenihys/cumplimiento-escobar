// Service worker: guarda la app en el teléfono para que abra sin señal.
const VERSION = 'cumpl-v2.5.0';
const SHELL = ['./', './index.html', './config.js', './manifest.json', './icon-192.png', './icon-512.png'];
const OPCIONAL = ['./pdfjs/pdf.min.js', './pdfjs/pdf.worker.min.js'];   // si faltan, la app instala igual
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c =>
    c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))
      .then(() => Promise.all(OPCIONAL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {}))))
  ).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET') return;                                   // el servidor (POST) nunca pasa por acá
  const propio = u.origin === location.origin, fuente = /fonts\.(googleapis|gstatic)\.com$|cdnjs\.cloudflare\.com$/.test(u.hostname);
  if (!propio && !fuente) return;
  e.respondWith(caches.open(VERSION).then(async c => {
    const hit = await c.match(r, { ignoreSearch: propio });
    const red = fetch(r).then(res => { if (res && (res.ok || res.type === 'opaque')) c.put(r, res.clone()); return res; }).catch(() => hit);
    return hit || red;
  }));
});
