// Serve the release on loopback with one failing optional file and a simulated
// expired session. No account data, platform login or external requests.
import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { once } from 'node:events'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const root = resolve('dist')
const html = readFileSync(root + '/index.html', 'utf8')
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
  assert.equal(await page.evaluate(async () => !!(await caches.match('./ocr/pdf.worker.js'))), false)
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
} finally {
  await browser.close()
  server.close()
}
