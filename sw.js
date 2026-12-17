/* Offline support: keep the app and its libraries cached after the first visit. OCR data is cached the first time OCR is used. */
const V = 'pdf-desk-v2';
const CORE = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/lib.js', 'js/tools/organize.js', 'js/tools/optimize.js', 'js/tools/convert-to.js', 'js/tools/convert-from.js', 'js/tools/edit.js', 'js/tools/security.js', 'js/tools/smart.js', 'js/tools/docs.js', 'js/tools/workflow.js', 'vendor/pdf-lib.min.js', 'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs', 'vendor/xlsx.full.min.js', 'icons/icon.svg', 'manifest.webmanifest'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && (k === 'hub-v1' || k.startsWith('pdf-desk-'))).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (e.request.mode === 'navigate') { e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(V).then(x => x.put('./', c)); return r; }).catch(() => caches.match('./'))); return; }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); } return r; })));
});
