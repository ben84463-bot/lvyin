// 離線快取：只快取本 App 自己的檔案；不攔截、不記錄任何對外查詢
const CACHE = 'lvyin-v1.11.0';
const SHELL = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'js/app.js', 'js/db.js', 'js/geo.js', 'js/photos.js', 'js/video.js', 'js/cards.js', 'js/family.js', 'js/plaza.js', 'js/alt.js', 'js/sync.js', 'data/whs_zh.json',
  'vendor/leaflet.js', 'vendor/leaflet.css', 'vendor/topojson-client.min.js', 'vendor/exifr.js', 'vendor/mp4-muxer.js', 'vendor/sign.woff2',
  'data/whs.json', 'data/curated.json', 'data/countries.json', 'data/num2a2.json', 'data/regions.json', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).then(res => {
    if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); }
    return res;
  })).catch(() => caches.match('index.html')));
});
