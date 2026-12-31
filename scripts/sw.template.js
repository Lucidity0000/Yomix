const version = 'yomu-__VERSION__'
const assets = __FILES__
const base = self.registration.scope
const index = new URL('./index.html', base).href
const files = new Set(assets.map((name) => new URL(name, base).href))
const shell = assets.filter((name) => /^\.\/assets\/.*\.(js|css)$/.test(name))

self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version)
      // Never install a sign-in page, stale HTML, or an incomplete reader.
      const page = await fetch(base, { cache: 'reload' })
      if (!page.ok || page.redirected) throw new Error('Reader unavailable')
      const html = await page.clone().text()
      if (!shell.every((name) => html.includes(name))) throw new Error('Reader version changed')
      await cache.addAll(shell)
      await cache.put(index, page)
      // OCR, local models and the extension are independent downloads.
      // Failure to store any of them should not strand the previous reader.
      await Promise.allSettled(
        assets
          .filter((name) => name !== './index.html' && !shell.includes(name))
          .map((name) => cache.add(name)),
      )
      await self.skipWaiting()
    })(),
  ),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      await self.clients.claim()
      const old = (await caches.keys()).filter((k) => k.startsWith('yomu-') && k !== version)
      await Promise.allSettled(old.map((k) => caches.delete(k)))
    })(),
  ),
)

async function cached(url) {
  try {
    return await (await caches.open(version)).match(url)
  } catch {
    // Storage can disappear while the reader is open.
    return undefined
  }
}
async function navigate(request) {
  try {
    // Let the host handle login and access changes. Only a network failure
    // falls back to the local app. Never cache query strings or responses.
    return await fetch(request)
  } catch (error) {
    const offline = await cached(index)
    if (offline) return offline
    throw error
  }
}
self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.url === base + 'share' && request.method === 'POST') {
    // Transmit explicitly shared text only to the newly opened reader. No disk or URL storage.
    event.respondWith(
      (async () => {
        const form = await request.formData()
        const text = form.get('text') || form.get('title') || ''
        const page = await cached(index)
        if (!page) return new Response('Open Yomix online once, then share again.', { status: 503 })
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
  } else if (request.method === 'GET' && request.url.startsWith(base)) {
    const path = request.url.split('?')[0]
    if (request.mode === 'navigate' && (path === base || path === index)) {
      event.respondWith(navigate(request))
    } else if (files.has(request.url) && request.url !== index) {
      event.respondWith(cached(request.url).then((hit) => hit || fetch(request)))
    }
  }
})
