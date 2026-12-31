const version = 'yomu-__VERSION__'
const assets = __FILES__
const base = self.registration.scope
const index = new URL('./index.html', base).href
const files = new Set(assets.map((name) => new URL(name, base).href))
const shell = assets.filter((name) => /^\.\/assets\/.*\.(js|css)$/.test(name))
const optional = assets.filter((name) => name !== './index.html' && !shell.includes(name))

// Limit a stalled optional request on the first visit. The installed reader
// can retry just the missing assets without replacing a working shell.
async function extras(cache, names, timeout) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    await Promise.allSettled(
      names.map(async (name) => {
        const response = await fetch(name, { signal: controller.signal, redirect: 'error' })
        // A host can serve its sign-in page or SPA fallback with a 200 status.
        if (response.ok && !/^text\/html\b/i.test(response.headers.get('content-type') ?? ''))
          await cache.put(name, response)
      }),
    )
  } finally {
    clearTimeout(timer)
  }
}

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
      await extras(cache, optional, 12000)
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

self.addEventListener('message', (event) => {
  if (event.data !== 'offline-status' && event.data !== 'offline-retry') return
  event.waitUntil(
    (async () => {
      let status = 'unavailable'
      try {
        const cache = await caches.open(version)
        const keys = new Set((await cache.keys()).map((request) => request.url))
        const missing = optional.filter((name) => !keys.has(new URL(name, base).href))
        if (keys.has(index) && shell.every((name) => keys.has(new URL(name, base).href))) {
          if (event.data === 'offline-retry') {
            await extras(cache, missing, 60000)
            const updated = new Set((await cache.keys()).map((request) => request.url))
            status = missing.every((name) => updated.has(new URL(name, base).href)) ? 'ready' : 'partial'
          } else status = missing.length ? 'partial' : 'ready'
        }
      } finally {
        event.source?.postMessage({ type: 'offline-status', status })
      }
    })(),
  )
})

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
