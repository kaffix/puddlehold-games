// Zaunwacht had a service worker of its own at /zaun/ until 20.11.2026. Browsers that still run it
// fetch this file on their next visit: it deletes the old Zaunwacht cache, removes itself and
// reloads the open pages, which then fall under the site's /sw.js (offline copy from the menu).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('workbox-') && k.includes('/zaun/')) await caches.delete(k);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url);
})()));
