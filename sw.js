// 配信するファイルを変えたら VERSION も変える。変えないと、利用者の端末は古い版のまま更新されない
const VERSION = '1';
const CACHE = 'kakeibo-v' + VERSION;
const FILES = [
  './', './index.html', './app.css', './app.js', './core.js', './store.js', './manifest.webmanifest',
  './img/funi_douzo.png',
  './img/funi_happy.png',
  './img/funi_sad.png',
  './img/funi_shy.png',
  './img/funi_sleep.png',
  './img/futari_room.jpg',
  './img/icon-180.png',
  './img/icon-192.png',
  './img/icon-512.png',
  './img/yoha_hello.png',
  './img/yoha_hitoyasumi.png',
  './img/yoha_pekori.png',
  './img/yoha_yatta.png',
];

self.addEventListener('install', e => {
  // HTTP キャッシュに残る古いファイルが混ざらないよう、必ず取り直す
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, {cache: 'reload'})))));
});

self.addEventListener('activate', e => {
  // 同じオリジンのほかのサイトのキャッシュは消さない
  e.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(k => k.startsWith('kakeibo-v') && k !== CACHE).map(k => caches.delete(k)))));
});

self.addEventListener('message', e => { if (e.data === 'activate') self.skipWaiting(); });

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(CACHE)
    .then(c => c.match(e.request, {ignoreSearch: true}))
    .then(hit => hit || fetch(e.request)));
});
