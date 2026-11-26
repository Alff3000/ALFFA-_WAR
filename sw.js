/* Service worker do app Alffa War (PWA).
 * - Guarda o jogo no aparelho: abre rápido e o modo offline funciona sem internet.
 * - Sempre tenta a versão nova primeiro (rede) e usa a cópia guardada se estiver sem internet.
 * - Nunca intercepta a conexão online (/ws) nem as verificações do servidor. */
const CACHE = 'alffa-war-5691e903a3';
const CORE = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png', '/icons/apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('alffa-war-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url); if (url.origin !== location.origin) return;
  if (url.pathname === '/ws' || url.pathname === '/healthz' || url.pathname === '/status') return; // sempre ao vivo
  const isPage = req.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html' || url.pathname.startsWith('/sala/');
  if (isPage) {
    e.respondWith(fetch(req).then(r => { if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put('/', cp)); } return r; })
      .catch(() => caches.match('/').then(r => r || caches.match(req))));
    return;
  }
  e.respondWith(caches.match(req).then(r => r || fetch(req).then(n => { if (n.ok) { const cp = n.clone(); caches.open(CACHE).then(c => c.put(req, cp)); } return n; })));
});
