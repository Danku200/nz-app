const CACHE_NAME = 'nz-senior-app-v18';
const AUDIO_CACHE_NAME = 'nz-senior-audio-v1';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME && key !== AUDIO_CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

async function serveAudioWithRangeSupport(req) {
  const audioCache = await caches.open(AUDIO_CACHE_NAME);
  const cachedRes = await audioCache.match(req.url, { ignoreSearch: true });
  if (!cachedRes) {
    return fetch(req);
  }

  const rangeHeader = req.headers.get('range');
  if (!rangeHeader) {
    return cachedRes;
  }

  const buf = await cachedRes.arrayBuffer();
  const total = buf.byteLength;
  const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);
  if (!match) {
    return cachedRes;
  }

  const start = Math.min(parseInt(match[1], 10), Math.max(0, total - 1));
  const end = match[2] ? Math.min(parseInt(match[2], 10), total - 1) : total - 1;
  const sliced = buf.slice(start, end + 1);

  return new Response(sliced, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': 'audio/mpeg',
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(sliced.byteLength)
    }
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  // Audio Guide MP3: serve from offline audio cache with HTTP 206 Range support (for iOS Safari & Android Chrome)
  const reqPath = new URL(req.url).pathname.toLowerCase();
  if (reqPath.endsWith('.mp3')) {
    event.respondWith(serveAudioWithRangeSupport(req));
    return;
  }

  // Network-first for HTML navigation so updates always appear immediately
  if (req.mode === 'navigate' || req.url.endsWith('index.html') || req.url.endsWith('/')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  // Runtime cache for scenic images & static assets
  event.respondWith(
    caches.match(req).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }
      return fetch(req).then((res) => {
        if (res && (res.status === 200 || res.type === 'opaque') && (req.destination === 'image' || req.url.includes('wikimedia.org'))) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => {});
    })
  );
});
