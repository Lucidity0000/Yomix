const version = 'yomu-__VERSION__'
const assets = __FILES__
const base = self.registration.scope
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version)
      await cache.addAll(assets)
      await self.skipWaiting()
    })(),
  ),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      await Promise.all(
        (await caches.keys())
          .filter((k) => k.startsWith('yomu-') && k !== version)
          .map((k) => caches.delete(k)),
      )
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  if (event.request.url === base + 'share' && event.request.method === 'POST') {
    // Transmit explicitly shared text only to the newly opened reader. No disk or URL storage.
    event.respondWith(
      (async () => {
        const form = await event.request.formData()
        const text = form.get('text') || form.get('title') || ''
        const page = await (await caches.open(version)).match('./index.html')
        const body = await page.text()
        const escaped = String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
        return new Response(
          body.replace('<body>', () => '<body><template id="shared">' + escaped + '</template>'),
          {
            headers: { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-store' },
          },
        )
      })(),
    )
  } else if (event.request.method === 'GET' && event.request.url.startsWith(base)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(version)
        const hit = await cache.match(
          event.request.mode === 'navigate' && event.request.url === base
            ? './index.html'
            : event.request.url,
        )
        return hit || fetch(event.request)
      })(),
    )
  }
})
