// Field Ledger — service worker (v3: new app icon)
// Opens the app instantly from the phone's cache, then quietly checks GitHub
// for a newer index.html in the background. If one is found it is saved for
// next time and the app shows a "New version downloaded — tap to reload" toast.
// Your logged data is NOT stored here (that lives in IndexedDB/localStorage),
// and cloud-sync / email requests to other sites always go straight to the network.

const CACHE_NAME = 'field-ledger-v3';
const CORE = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.all(CORE.map(url => cache.add(url).catch(() => {})))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function versionTag(res) {
  if (!res) return '';
  return res.headers.get('etag') || res.headers.get('last-modified') || res.headers.get('content-length') || '';
}

async function notifyClients() {
  const all = await self.clients.matchAll({ type: 'window' });
  all.forEach(c => c.postMessage('fl-updated'));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // GitHub API, EmailJS etc. — untouched

  const isPage = req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('.html');

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = isPage
      ? (await cache.match(req, { ignoreSearch: true })) || (await cache.match('./index.html')) || (await cache.match('./'))
      : await cache.match(req, { ignoreSearch: true });

    const network = fetch(req, { cache: 'no-cache' }).then(async (res) => {
      if (res && res.ok) {
        const oldTag = versionTag(cached);
        await cache.put(isPage ? './index.html' : req, res.clone());
        if (isPage) await cache.put('./', res.clone());
        if (isPage && cached && oldTag && versionTag(res) && oldTag !== versionTag(res)) notifyClients();
      }
      return res;
    }).catch(() => null);

    if (cached) {
      event.waitUntil(network);
      return cached;
    }
    const res = await network;
    return res || new Response('Offline', { status: 503, statusText: 'Offline' });
  })());
});
