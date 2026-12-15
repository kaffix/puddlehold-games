// Maze moved to /zaun/ (Zaunwacht). This takes the place of the old Maze service worker: it deletes its caches,
// unregisters itself and reloads open Maze tabs, which then land on the redirect page.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys()
    // only the old Maze caches (workbox names carry the scope); Zaunwacht's offline copy under /zaun/ stays
    .then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf('/maze/') >= 0; }).map(function (k) { return caches.delete(k); })); })
    .then(function () { return self.registration.unregister(); })
    .then(function () { return self.clients.matchAll({ type: 'window' }); })
    .then(function (cs) { cs.forEach(function (c) { c.navigate(c.url); }); }));
});
