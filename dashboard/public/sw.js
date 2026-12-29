// Only fingerprinted public assets are eligible for offline storage.
const cacheName = 'sakura-public-v1'
self.addEventListener('install', e => e.waitUntil(self.skipWaiting()))
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', e => {
    const u = new URL(e.request.url)
    if (e.request.method !== 'GET' || u.origin !== self.location.origin || !u.pathname.startsWith('/assets/')) return
    e.respondWith(
        (async () => {
            const cache = await caches.open(cacheName)
            const hit = await cache.match(e.request)
            if (hit) return hit
            const result = await fetch(e.request)
            if (result.ok && !result.headers.get('content-type')?.includes('text/html'))
                await cache.put(e.request, result.clone())
            return result
        })()
    )
})
