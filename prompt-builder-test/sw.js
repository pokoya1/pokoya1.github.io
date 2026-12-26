/* キャラクター画像生成プロンプトビルダー Service Worker
   - キャッシュは自アプリ固有プレフィックス（prompt-builder-）のみを管理する
   - fetch は自アプリ scope 内の同一オリジン GET に限定する
   - prompts.json は Network First（オフライン時はキャッシュフォールバック）
   - 欠損した JS / JSON / CSS を HTML で返さない */
const CACHE = 'prompt-builder-v15';
const PREFIX = 'prompt-builder-';
const STATIC_ASSETS = ['./', './index.html', './style.css', './app.js', './manifest.json'];
const SCOPE_PATH = new URL(self.registration.scope).pathname;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(STATIC_ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(SCOPE_PATH)) return;

  if (url.pathname.endsWith('prompts.json')) {
    // Network First: まず最新を取りに行き、失敗したらキャッシュ
    event.respondWith(
      fetch(event.request).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(event.request, copy));
        }
        return res;
      }).catch(() => caches.match(event.request))
    );
    return;
  }
  // Stale-While-Revalidate（ただし JS/JSON/CSS に HTML が返ってきた場合は採用しない）
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const network = fetch(event.request).then((res) => {
        const isAsset = /\.(js|json|css)$/.test(url.pathname);
        const ctype = res && res.headers ? (res.headers.get('content-type') || '') : '';
        if (isAsset && ctype.indexOf('text/html') !== -1) {
          return cached || new Response('Not Found', { status: 404, statusText: 'Not Found' });
        }
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(event.request, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
