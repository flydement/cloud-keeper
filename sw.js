/* 守云人 · 离线缓存：先用网络，失败再用缓存，更新后不会卡在旧版本 */
const CACHE = 'shouyunren-v6';
const FILES = ['./', './index.html', './styles.css', './manifest.webmanifest', './assets/favicon.svg',
  './js/config.js', './js/util.js', './js/weather.js', './js/observe.js', './js/forecast.js', './js/game.js', './js/extras.js',
  './js/scene.js', './js/ui.js', './js/audio.js', './js/main.js'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then((res) => {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match(e.request)));
});
