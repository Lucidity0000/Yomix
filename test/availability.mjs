// Serve releases on loopback with failing optional files and a simulated
// expired session. No account data, platform login or external requests.
import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { once } from 'node:events'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const root = resolve('dist')
const html = readFileSync(root + '/index.html', 'utf8')
const worker = readFileSync(root + '/sw.js', 'utf8')
const resources = JSON.parse(worker.split('\n')[2].replace('const revisions = ', ''))
const requests = []
let revision = ''
let interrupted = false
const script = html.match(/src="(\.\/assets\/[^"]+\.js)"/)[1]
assert.doesNotMatch(
  readFileSync(resolve(root, script), 'utf8'),
  /\(\?<([=!])/u,
  'Old mobile Safari rejects lookbehind at parse time',
)
let signedIn = true
let unavailable = 0
let extensionRequests = 0
let recovered = false
let englishDownloads = 0
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
}
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  if (!signedIn) return res.writeHead(401, { 'Content-Type': 'text/html' }).end('<h1>Sign in required</h1>')
  if (path === '/yomu-extension.zip') {
    extensionRequests++
    return res.writeHead(503).end()
  }
  if (revision && path === '/sw.js') {
    return res
      .writeHead(200, { 'Content-Type': 'text/javascript' })
      .end(worker.replace(/yomu-[0-9a-f]{15}/, revision))
  }
  if (revision && Object.hasOwn(resources, '.' + path)) {
    requests.push(path)
    if (interrupted) {
      if (path === '/ocr/pdf.worker.js')
        return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end('/* stale worker */')
      return res.writeHead(503).end()
    }
  }
  if (path === '/ocr/eng.bin') englishDownloads++
  if (path === '/ocr/chi_tra.bin' && !recovered) {
    unavailable++
    return res.writeHead(503).end()
  }
  if (path === '/ocr/pdf.worker.js' && !recovered)
    return res.writeHead(200, { 'Content-Type': 'text/html' }).end(html)
  const file = resolve(root, path === '/' ? 'index.html' : path.slice(1))
  if (!file.startsWith(root + sep) || !existsSync(file)) return res.writeHead(404).end()
  res
    .writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' })
    .end(readFileSync(file))
})
async function update(page, name) {
  requests.length = 0
  revision = name
  await page.evaluate(async () => {
    const sw = navigator.serviceWorker
    const registration = await sw.ready
    const activated = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Offline update timed out')), 65000)
      sw.addEventListener(
        'controllerchange',
        () => {
          const next = sw.controller
          function check() {
            if (next.state === 'activated') {
              clearTimeout(timer)
              resolve()
            }
          }
          next.addEventListener('statechange', check)
          check()
        },
        { once: true },
      )
    })
    await registration.update()
    await activated
  })
  assert.ok(await page.evaluate((key) => caches.has(key), name))
}

const pdfUnavailable = (page) =>
  page.evaluate(() =>
    fetch('./ocr/pdf.worker.js').then(
      () => false,
      () => true,
    ),
  )
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/'
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  })
  page.setDefaultTimeout(12000)
  await page.goto(url)
  const word = page.locator('.word').first()
  await word.waitFor()
  await page.getByText(/Text reading is ready offline/).waitFor()
  assert.equal(extensionRequests, 0)
  assert.ok(unavailable > 0)
  assert.equal(englishDownloads, 1)
  await page.context().setOffline(true)
  await page.goto(url + '?refresh=1')
  await word.waitFor()
  await page.getByText(/Text reading is ready offline/).waitFor()
  assert.ok(await pdfUnavailable(page))
  await page.context().setOffline(false)
  recovered = true
  await page.getByRole('button', { name: 'Retry download' }).click()
  await page.getByText('Ready for offline reading', { exact: true }).waitFor()
  assert.equal(englishDownloads, 1)
  assert.equal(extensionRequests, 0)
  await page.context().setOffline(true)
  await page.reload()
  await page.getByText('Ready for offline reading', { exact: true }).waitFor()
  assert.ok(await page.evaluate(async () => (await fetch('./ocr/chi_tra.bin')).ok))
  assert.equal(
    await page.evaluate(async () => (await fetch('./ocr/pdf.worker.js')).headers.get('content-type')),
    'text/javascript',
  )
  await page.context().setOffline(false)
  signedIn = false
  assert.equal((await page.goto(url)).status(), 401)
  await page.getByText('Sign in required').waitFor()
  signedIn = true
  await page.goto(url)
  await word.waitFor()
  console.log(
    'PASS — no extension precache, offline status, selective retry, mobile link and expired session recovery',
  )

  // Put the actual release files in the previous layout, except for one
  // obsolete PDF worker. The next server cannot provide any usable extras.
  await page.evaluate(async () => {
    const bucket = 'yomix-files:' + (await navigator.serviceWorker.ready).scope
    const current = await caches.open(bucket)
    const previous = await caches.open('yomu-000000000000000')
    for (const request of await current.keys())
      await previous.put(new URL(request.url).pathname, await current.match(request))
    await previous.put('./ocr/pdf.worker.js', new Response('/* older worker */'))
    await caches.delete(bucket)
  })
  interrupted = true
  await update(page, 'yomu-000000000000001')
  assert.deepEqual(requests, ['/ocr/pdf.worker.js'])
  await page.context().setOffline(true)
  await page.reload()
  await page.getByText(/Text reading is ready offline/).waitFor()
  await word.waitFor()
  assert.ok(await pdfUnavailable(page))
  for (const name of ['./ocr/eng.bin', './ocr/chi_tra.bin', './ocr/read.js', './wasm/wllama.wasm']) {
    const digest = await page.evaluate(async (path) => {
      const bytes = await (await fetch(path)).arrayBuffer()
      const hash = await crypto.subtle.digest('SHA-256', bytes)
      return btoa(String.fromCharCode(...new Uint8Array(hash)))
    }, name)
    assert.equal(digest, resources[name])
  }
  await page.context().setOffline(false)
  interrupted = false
  await page.getByRole('button', { name: 'Retry download' }).click()
  await page.getByText('Ready for offline reading', { exact: true }).waitFor()
  assert.deepEqual(requests, ['/ocr/pdf.worker.js', '/ocr/pdf.worker.js'])
  // A second reader-only upgrade needs no support file downloads.
  interrupted = true
  await update(page, 'yomu-000000000000002')
  assert.deepEqual(requests, [])
  await page.context().setOffline(true)
  await page.reload()
  await page.getByText('Ready for offline reading', { exact: true }).waitFor()
  assert.equal(await pdfUnavailable(page), false)
  assert.equal(extensionRequests, 0)
  console.log(
    'PASS — offline upgrades reuse verified files, reject stale code and retry only the missing file',
  )
} finally {
  await browser.close()
  server.close()
}
