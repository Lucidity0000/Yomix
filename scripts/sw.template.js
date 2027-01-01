import { sha256 } from '@noble/hashes/sha2.js'

// The packager supplies version, assets and revisions. A reader update must
// not evict unchanged offline files when a download is slow or unavailable.
const base = self.registration.scope
const index = new URL('./index.html', base).href
const files = new Set(assets.map((name) => new URL(name, base).href))
const shell = assets.filter((name) => /^\.\/assets\/.*\.(js|css)$/.test(name))
const resources = 'yomix-files:' + base
const streaming =
  typeof TransformStream === 'function' &&
  typeof ReadableStream === 'function' &&
  typeof ReadableStream.prototype.pipeThrough === 'function'
const optional = Object.keys(revisions)
const keys = new Map(
  optional.map((name) => {
    const url = new URL(name, base).href
    return [url, url + '?sha256=' + encodeURIComponent(revisions[name])]
  }),
)
const resourceKey = (name) => keys.get(new URL(name, base).href)

async function missingFiles(cache) {
  const present = new Set((await cache.keys()).map((request) => request.url))
  return optional.filter((name) => !present.has(resourceKey(name)))
}

// Cache.put commits only after a successful stream. Verify the bytes as the
// browser stores them. Cloning a large response here can buffer its whole body.
async function save(cache, name, response) {
  if (!response) return
  if (!response.ok || /^text\/html\b/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel()
    return
  }
  if (!streaming) {
    // Only a fresh response with browser-enforced integrity can reach this branch.
    await cache.put(resourceKey(name), response)
    return
  }
  const hash = sha256.create()
  const body = response.body.pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        hash.update(chunk)
        controller.enqueue(chunk)
      },
      flush() {
        if (btoa(String.fromCharCode(...hash.digest())) !== revisions[name])
          throw new Error('Offline resource changed')
      },
    }),
  )
  const headers = new Headers(response.headers)
  // Fetch already decoded compressed responses.
  headers.delete('Content-Encoding')
  headers.delete('Content-Length')
  await cache.put(resourceKey(name), new Response(body, { headers }))
}

async function previousVersions() {
  return (await caches.keys()).filter((k) => /^yomu-[a-f0-9]{15}$/.test(k) && k !== version)
}

// Older releases stored support files beside the reader. Only carry over
// byte-identical responses. A changed worker must come from the new build.
async function migrate(cache) {
  if (!streaming) return
  let missing = await missingFiles(cache)
  for (const key of (await previousVersions()).reverse()) {
    if (!missing.length) break
    const old = await caches.open(key)
    for (const name of missing) {
      try {
        await save(cache, name, await old.match(name))
      } catch {
        // The new copy may differ or storage may have changed. Try the network.
      }
    }
    missing = await missingFiles(cache)
  }
}

// Limit a stalled optional request on the first visit. The installed reader
// can retry just the missing assets without replacing a working shell.
async function extras(cache, names, timeout) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    // Bound simultaneous responses on phones. One failed file must not
    // prevent the remaining downloads or a later selective retry.
    const pending = names.values()
    async function download() {
      for (const name of pending) {
        if (controller.signal.aborted) return
        try {
          const options = { signal: controller.signal, redirect: 'error' }
          if (!streaming) options.integrity = 'sha256-' + revisions[name]
          await save(cache, name, await fetch(name, options))
        } catch {
          // Missing files are reported by offline-status.
        }
      }
    }
    await Promise.all([download(), download(), download()])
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
      try {
        const support = await caches.open(resources)
        await migrate(support)
        await extras(support, await missingFiles(support), 12000)
      } catch {
        // A readable, complete text shell can still activate on limited storage.
      }
      await self.skipWaiting()
    })(),
  ),
)
async function pruneResources() {
  // Keep the preceding reader's resources until the new shell is active.
  const support = await caches.open(resources)
  const current = new Set(keys.values())
  const stale = (await support.keys()).filter((request) => !current.has(request.url))
  await Promise.allSettled(stale.map((request) => support.delete(request)))
}

self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      await self.clients.claim()
      const old = await previousVersions()
      // A failed optional cleanup must not prevent text reading.
      await Promise.allSettled([pruneResources(), ...old.map((k) => caches.delete(k))])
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
        const present = new Set((await cache.keys()).map((request) => request.url))
        if (present.has(index) && shell.every((name) => present.has(new URL(name, base).href))) {
          const support = await caches.open(resources)
          const missing = await missingFiles(support)
          if (event.data === 'offline-retry') {
            await extras(support, missing, 60000)
            status = (await missingFiles(support)).length ? 'partial' : 'ready'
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
    const key = keys.get(url)
    if (key) return await (await caches.open(resources)).match(key)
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
