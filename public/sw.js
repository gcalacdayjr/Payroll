importScripts('version.js');
const CACHE = 'payroll-' + self.APP_VERSION;
const FILES = ['./', 'index.html', 'app.js', 'time.js', 'account.js', 'files.js', 'menu.js', 'toast.js', 'forms.js', 'payrun.js', 'home.js', 'reports.js', 'thirteenth.js', 'items.js', 'payslips.js', 'leave.js', 'approvals.js', 'gas/mailer.gs', 'gas/storage.gs', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'style.css', 'version.js', 'manifest.webmanifest'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  e.respondWith(caches.open(CACHE)
    .then(c => c.match(e.request, { ignoreSearch: true }))
    .then(hit => hit || fetch(e.request)));
});
