// Exercise both exact documents from the APK at the origin used by Android.
// Native intent dispatch, window placement and service grants require a device.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { chromium } from 'playwright'

const files = unzipSync(readFileSync('artifacts/Yomu-debug.apk'))
const html = strFromU8(files['assets/index.html'])
const executablePath =
  process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
const browser = await chromium.launch({ executablePath })
const origin = 'https://appassets.androidplatform.net/'
const mime = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.html': 'text/html',
  '.wasm': 'application/wasm',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.bin': 'application/octet-stream',
}
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 860 },
    isMobile: true,
    hasTouch: true,
  })
  const errors = []
  const listen = (page) => {
    page.setDefaultTimeout(10000)
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (entry) => {
      if (entry.type() === 'error') {
        console.log(entry.text().slice(0, 300))
        errors.push(entry.text())
      }
    })
  }
  let document = html
  await context.route('**/*', (request) => {
    const url = request.request().url()
    if (url === origin) return request.fulfill({ contentType: 'text/html; charset=utf-8', body: document })
    const path = url.slice(origin.length).split('?')[0]
    const entry = files['assets/' + path]
    if (
      !url.startsWith(origin) ||
      !entry ||
      !(path === 'overlay.html' || /^(?:assets\/|ocr\/|wasm\/|icon|kamakura[.]webp)/.test(path))
    ) {
      errors.push('Unexpected request: ' + url)
      return request.abort()
    }
    return request.fulfill({ contentType: mime[path.slice(path.lastIndexOf('.'))], body: Buffer.from(entry) })
  })
  const page = await context.newPage()
  listen(page)
  await page.goto(origin)
  await page.locator('h1').first().waitFor()
  await page.waitForFunction(() => [...document.images].every((img) => img.naturalWidth > 0))
  // User-initiated file input, OCR workers and language data use APK resources only.
  await page.getByRole('button', { name: 'New text' }).click()
  const image = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 850
    c.height = 110
    const ctx = c.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.fillStyle = 'black'
    ctx.font = '44px sans-serif'
    ctx.fillText('The train left the station.', 30, 70)
    return c.toDataURL().split(',')[1]
  })
  await page
    .getByLabel('Image for text recognition')
    .setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') })
  await page.getByLabel('Recognized text').waitFor()
  assert.match(await page.getByLabel('Recognized text').inputValue(), /station/)
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Apps & sites', exact: true }).click()
  assert.equal(
    await page.getByRole('link', { name: 'Manage apps' }).getAttribute('href'),
    origin + 'overlays',
  )

  const plain = '趕上了！</template><script>window.unexpected = true</script>'
  const encoded = plain.replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  document = html.replace('<body>', '<body><template id="shared">' + encoded + '</template>')
  await page.reload()
  await page.getByText('Shared text', { exact: true }).first().waitFor()
  await page.getByText('間に合った', { exact: true }).first().waitFor()
  await page.setViewportSize({ width: 860, height: 390 })
  assert.equal(await page.evaluate(() => !!window.unexpected), false)
  assert.equal(await page.evaluate(() => window.document.querySelector('#shared')), null)
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('unexpected')), false)
  assert.deepEqual(errors, [])
  console.log('PASS — APK policy, assets, image OCR, settings link, escaped shares, resize, offline')

  const engine = await context.newPage()
  listen(engine)
  await engine.goto(origin + 'overlay.html')
  const run = (op, more = {}) =>
    engine.evaluate((input) => window.yomuOverlay(input), { app: 'org.wikipedia', op, ...more })
  const rows = [{ id: 'new-1', text: 'I made it in time!' }]
  const localized = await run('plan', {
    rows: [{ id: 'zh', text: '我一路跑到月台。趕上了！上車後才發現，方向反了。' }],
    profile: { language: 'Traditional Chinese', register: 'Neutral', density: '30%', kinds: 'Expressions' },
  })
  assert.ok(localized.matches.some((m) => m.ja === '間に合った' && m.meaning.includes('趕上')))
  const wordsOnly = await run('plan', { rows, profile: { kinds: 'Words' } })
  assert.ok(!wordsOnly.matches.some((m) => m.ja === '間に合った'))
  const first = await run('plan', { rows })
  assert.ok(first.ok)
  assert.equal(first.matches.length, 1)
  const { token, ja, kana } = first.matches[0]
  assert.equal(ja, '間に合った')
  assert.equal(kana, 'まにあった')
  await run('displayed', { visible: [token] })
  const failed = await engine.evaluate((token) => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = () => {
      throw new Error('quota')
    }
    try {
      return window.yomuOverlay({ op: 'master', app: 'org.wikipedia', token })
    } finally {
      Storage.prototype.setItem = set
    }
  }, token)
  assert.equal(failed.storageError, true)
  assert.equal((await run('toggle', { token })).original, true)
  assert.equal((await run('toggle', { token })).original, false)
  assert.equal(
    await engine.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1') ?? '{}')?.history?.['in-time']),
    undefined,
  )
  assert.equal((await run('explain', { token })).count, 1)
  assert.equal((await run('explain', { token })).count, 1)
  assert.equal((await run('master', { token })).ok, true)
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1')))
  // Chromium delivers storage changes asynchronously to a second renderer.
  // Check the writing document immediately, then wait for the reader to see it.
  assert.equal(
    await engine.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1')).easy['in-time'].ja),
    ja,
  )
  await page.waitForFunction(() => !!JSON.parse(localStorage.getItem('yomu-v1'))?.easy?.['in-time'])
  assert.equal((await state()).easy['in-time'].ja, ja)
  assert.equal((await state()).history['in-time'].posts, 1)
  assert.equal((await run('undo')).ok, true)
  await page.waitForFunction(() => !JSON.parse(localStorage.getItem('yomu-v1'))?.easy?.['in-time'])
  assert.deepEqual((await state()).easy, {})
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('yomu-v1'))
    s.reverse = true
    s.history['in-time'].due = 0
    localStorage.setItem('yomu-v1', JSON.stringify(s))
  })
  await engine.waitForFunction(() => window.yomuOverlay({ op: 'status', app: 'org.wikipedia' }).dirty)
  const due = await run('plan', { rows: [{ ...rows[0], id: 'due' }] })
  assert.equal(due.matches[0].original, true)
  const repeated = await run('plan', { rows })
  assert.notEqual(token, repeated.matches[0].token)
  assert.equal((await run('master', { token })).ok, false)
  assert.ok((await run('reject', { token: repeated.matches[0].token, text: rows[0].text })).ok)
  assert.equal((await run('plan', { rows })).matches.length, 0)
  assert.equal((await run('plan', { rows: [{ ...rows[0], id: 'another' }] })).matches.length, 0)
  assert.equal((await run('plan', { rows: [{ ...rows[0], id: 'due' }] })).matches.length, 0)
  assert.ok(!JSON.stringify(await state()).includes(rows[0].text))
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('yomu-v1'))
    localStorage.setItem('yomu-v1', JSON.stringify({ ...s, paused: true }))
  })
  await engine.waitForFunction(() => JSON.parse(localStorage.getItem('yomu-v1'))?.paused)
  assert.equal((await run('status')).ok, false)
  assert.equal((await run('plan', { rows })).ok, false)
  assert.deepEqual(errors, [])
  console.log(
    'PASS — overlay profiles, matching, stale revision, lookups, toggles, mastery, undo, correction, shared storage and pause',
  )
} finally {
  await browser.close()
}
