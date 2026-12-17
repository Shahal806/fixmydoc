/* FixMyDoc offline support: cache the studio shell, tools, Unicode fonts, and core libraries after first visit. */
const V = 'fixmydoc-v1';
const CORE = [
  './',
  'index.html',
  'css/app.css',
  'js/app.js',
  'js/lib.js',
  'js/boot.js',
  'js/tools/organize.js',
  'js/tools/optimize.js',
  'js/tools/convert-to.js',
  'js/tools/convert-from.js',
  'js/tools/edit.js',
  'js/tools/security.js',
  'js/tools/smart.js',
  'js/tools/docs.js',
  'js/tools/workflow.js',
  'vendor/pdf-lib.min.js',
  'vendor/pdf.min.mjs',
  'vendor/pdf.worker.min.mjs',
  'vendor/xlsx.full.min.js',
  'vendor/jszip.min.js',
  'vendor/marked.min.js',
  'vendor/js-yaml.min.js',
  'vendor/mammoth.browser.min.js',
  'vendor/docx.iife.js',
  'vendor/fontkit.umd.min.js',
  'vendor/fonts/DejaVuSans.ttf',
  'vendor/fonts/DejaVuSans-Bold.ttf',
  'icons/icon.svg',
  'icons/icon-192.png',
  'manifest.webmanifest'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(V)
      .then(c => c.addAll(CORE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const scope = new URL(self.registration.scope);
const entryPath = new URL('index.html', scope).pathname;

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== scope.origin || !u.pathname.startsWith(scope.pathname)) return;
  if (e.request.mode === 'navigate') {
    if (u.pathname !== scope.pathname && u.pathname !== entryPath) return;
    e.respondWith(
      fetch(e.request).then(async response => {
        const final = new URL(response.url || u.href);
        if (response.ok && final.origin === scope.origin &&
            (final.pathname === scope.pathname || final.pathname === entryPath)) {
          try { await (await caches.open(V)).put(scope.href, response.clone()); } catch (_) {}
        }
        return response;
      }, async () => {
        const cache = await caches.open(V);
        return (await cache.match(scope.href)) || (await cache.match(entryPath)) || Response.error();
      })
    );
    return;
  }
  e.respondWith((async () => {
    const cache = await caches.open(V);
    const hit = await cache.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    const response = await fetch(e.request);
    if (response.ok) {
      try { await cache.put(e.request, response.clone()); } catch (_) {}
    }
    return response;
  })());
});
