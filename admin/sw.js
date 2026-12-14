// Service worker panel admin Mihrab.
// Hanya menyimpan tampilan dasar (HTML/CSS/JS/ikon) agar aplikasi di layar utama HP
// terbuka cepat dan menampilkan pesan jelas saat PC/Wi-Fi tidak terjangkau.
// Data (/api/...) tidak pernah disimpan: selalu diambil langsung dari PC.
var CACHE = 'mihrab-admin-v1';
var SHELL = ['./', 'index.html', 'admin.css', 'admin.js', 'i18n.js', 'logo.png', 'icon-512.png', 'manifest.webmanifest'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  var url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.indexOf('/api/') === 0) return;
  // Jaringan dulu (tampilan selalu versi terbaru dari PC), cadangan dari cache saat offline.
  e.respondWith(fetch(req).then(function (res) {
    if (res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () {
    return caches.match(req).then(function (hit) { return hit || (req.mode === 'navigate' ? caches.match('index.html') : undefined); });
  }));
});
