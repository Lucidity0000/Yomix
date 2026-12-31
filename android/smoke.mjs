// Exercise both exact documents from the APK at the origin used by Android.
// Native intent dispatch, window placement and service grants require a device.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { chromium } from 'playwright'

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
async function fixture(network) {
  const flavor = process.argv.includes('--release') ? 'release' : 'debug'
  const apk = join(
    process.env.YOMU_ANDROID_OUTPUT ?? 'artifacts',
    (network ? 'Yomu-network-' : 'Yomu-') + flavor + '.apk',
  )
  const modelFile = !network && process.env.YOMU_ANDROID_TEST_QWEN
  let wasmRequests = 0
  const files = unzipSync(readFileSync(apk))
  const html = strFromU8(files['assets/index.html'])
  const offline = strFromU8(files['assets/overlay.html'])
  assert.equal(html.includes('<meta name="yomu-network" content="opt-in">'), network)
  assert.equal(html.includes("connect-src 'self' blob: data: https:;"), network)
  assert.match(offline, /default-src 'none'; script-src 'self'/)
  assert.match(offline, /worker-src 'self' blob:; connect-src 'self' blob:;/)
  assert.match(offline, /'wasm-unsafe-eval'/)
  assert.doesNotMatch(offline, /yomu-network|https?:/)
  assert.ok(files['assets/wasm/wllama.wasm'].length > 100000)
  console.log('Testing ' + apk)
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
    if (path === 'wasm/wllama.wasm') wasmRequests++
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

  await page.getByRole('button', { name: 'Translation & tutor', exact: true }).click()
  const downloads = page.getByRole('button', { name: 'Download', exact: true })
  const setup = page.getByRole('button', { name: 'Set up', exact: true })
  const supported = [
    'PLaMo 3 Translate 0.8B',
    'PLaMo 3 Translate 2B',
    'Hy-MT3 1.8B',
    'Qwen 2.5 0.5B Instruct',
  ]
  assert.deepEqual(await page.locator('.model b').allTextContents(), supported)
  assert.equal(await downloads.count(), network ? supported.length : 0)
  assert.equal(await setup.count(), network ? 1 : 0)
  assert.equal(await page.getByRole('button', { name: 'Import GGUF' }).count(), supported.length)
  assert.equal(await page.getByText('Local server', { exact: true }).count(), 0)
  const dictionary = page.getByRole('button', { name: 'Dictionary only', exact: true })
  assert.equal(await dictionary.getAttribute('aria-pressed'), 'true')
  if (modelFile) {
    await page.locator('.model').filter({ hasText: 'Qwen' }).getByText('Import GGUF').click()
    await page.getByRole('checkbox').check()
    await page.getByLabel('Local GGUF file').setInputFiles(modelFile)
    const select = page.getByRole('button', { name: /^Qwen 2.5/ })
    await select.waitFor({ timeout: 120000 })
    assert.equal(await select.getAttribute('aria-pressed'), 'false')
    await select.click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('yomu-v1'))?.overlayModel === 'qwen')
  }
  if (network) {
    await downloads.first().click()
    const agree = page.getByRole('checkbox')
    const begin = page.getByRole('button', { name: /from Hugging Face/ })
    assert.equal(await begin.isEnabled(), false)
    await agree.check()
    assert.equal(await begin.isEnabled(), true)
    await page.keyboard.press('Escape')
    await setup.click()
    await page.getByLabel('API base URL').fill('http://provider.example/v1')
    await page.getByLabel('Model name').fill('test-model')
    const enable = page.getByRole('button', { name: 'Enable for this session' })
    assert.equal(await enable.isEnabled(), false)
    await agree.check()
    await enable.click()
    await page
      .getByText(/cloud service requires HTTPS/i)
      .first()
      .waitFor()
    await page.getByLabel('API base URL').fill('https://provider.example/v1')
    await page.getByLabel('Session API key').fill('session-only-secret')
    await enable.click()
    await page.getByText('test-model', { exact: true }).first().waitFor()
    assert.equal(
      await page.evaluate(() => JSON.stringify(localStorage).includes('session-only-secret')),
      false,
    )
  }
  console.log('PASS — import, download and cloud consent gates, no remote startup requests')
  const plain =
    '我一路跑到月台。趕上了！上車後才發現，方向反了。</template><script>window.unexpected = true</script>'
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
  const mixed = [
    { id: 'en-post', text: rows[0].text },
    { id: 'zh-post', text: '趕上了！' },
  ]
  const detected = await run('plan', { rows: mixed })
  assert.deepEqual(
    detected.matches.map((m) => [m.index, m.meaning]),
    [
      [0, 'Made it in time'],
      [1, '趕上了、趕得上'],
    ],
  )
  const forced = await run('plan', { rows: mixed, profile: { language: 'English' } })
  assert.deepEqual(
    forced.matches.map((m) => m.index),
    [0],
  )
  const localized = await run('plan', {
    rows: [{ id: 'zh', text: '我一路跑到月台。趕上了！上車後才發現，方向反了。' }],
    profile: { language: 'Traditional Chinese', register: 'Neutral', density: '30%', kinds: 'Expressions' },
  })
  assert.ok(localized.matches.some((m) => m.ja === '間に合った' && m.meaning.includes('趕上')))
  const station = localized.matches.find((m) => m.ja === '間に合った')
  assert.match(station.comparison.clue, /月台/)
  assert.equal(station.comparison.forms[1].meaning, '追上了前面的人')
  // Simulate another document changing the profile immediately before
  // the storage event would invalidate the card.
  const guarded = await engine.evaluate((token) => {
    const key = 'yomu-v1'
    const raw = localStorage.getItem(key)
    const save = () => window.yomuOverlay({ op: 'save', app: 'org.wikipedia', token })
    try {
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(raw ?? '{}'), size: 27 }))
      const stale = save()
      localStorage.setItem(key, '[]')
      const invalid = save()
      return [stale.ok, invalid.storageError, localStorage.getItem(key)]
    } finally {
      if (raw === null) localStorage.removeItem(key)
      else localStorage.setItem(key, raw)
    }
  }, station.token)
  assert.deepEqual(guarded, [false, true, '[]'])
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
  assert.equal((await run('save', { token })).ok, true)
  assert.deepEqual(
    await engine.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1')).forms['in-time']),
    ['間に合った'],
  )
  assert.equal((await run('speed', { token, speed: 5 })).ok, false)
  assert.equal((await run('speed', { token, speed: 0.75 })).ok, true)
  // The first strip gets the pronunciation speed without opening Explain.
  assert.equal((await run('toggle', { token })).speed, 0.75)
  assert.equal((await run('toggle', { token })).original, false)
  assert.equal(
    await engine.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1') ?? '{}')?.history?.['in-time']),
    undefined,
  )
  const explained = await run('explain', { token })
  assert.equal(explained.count, 1)
  assert.equal(explained.speed, 0.75)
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
  const change = async (patch) => {
    await page.evaluate((patch) => {
      const state = JSON.parse(localStorage.getItem('yomu-v1'))
      localStorage.setItem('yomu-v1', JSON.stringify({ ...state, ...patch }))
    }, patch)
    await engine.waitForFunction(() => window.yomuOverlay({ op: 'sync', app: 'org.wikipedia' }).dirty)
  }
  await change({ autoLanguage: false, language: 'en' })
  assert.deepEqual(
    (await run('plan', { rows: mixed })).matches.map((m) => m.index),
    [0],
  )
  const chineseOnly = await run('plan', { rows: mixed, profile: { language: 'Traditional Chinese' } })
  assert.deepEqual(
    chineseOnly.matches.map((m) => m.index),
    [1],
  )
  await change({ theme: 'dark', size: 31, autoLanguage: true })
  const profiled = await run('plan', {
    rows,
    profile: {
      min: 'N4',
      max: 'N4',
      explain: 'Traditional Chinese',
      limit: '25',
      kinds: 'Expressions and clauses',
    },
  })
  assert.equal(profiled.size, 31)
  assert.equal(profiled.theme, 'dark')
  assert.match(profiled.matches[0].meaning, /趕上/)
  assert.equal((await run('explain', { token: profiled.matches[0].token })).limit, 25)
  assert.equal((await state()).prefs.limit, 2)
  assert.equal((await state()).language, 'en')
  for (const min of [5, 4, 3, 2, 1])
    for (let max = min; max >= 1; max--) {
      const filtered = await run('plan', {
        rows,
        profile: { min: 'N' + min, max: 'N' + max, kinds: 'Expressions' },
      })
      assert.equal(
        filtered.matches.some((x) => x.id === 'in-time'),
        min >= 4 && max <= 4,
      )
    }
  const labeled = [...rows, { id: 'new-2', text: rows[0].text }]
  const twins = await run('plan', { rows: labeled })
  const [one, two] = twins.matches
  assert.ok((await run('toggle', { token: one.token })).original)
  assert.equal((await run('explain', { token: two.token })).count, 1)
  assert.equal((await run('explain', { token: one.token })).count, 1)
  const posts = async () =>
    engine.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1')).history['in-time'].posts)
  assert.equal(await posts(), 2)
  assert.equal((await run('toggle', { app: 'org.readera', token: two.token })).ok, false)
  const reversed = await run('plan', { rows: [...labeled].reverse() })
  assert.deepEqual(
    reversed.matches.map((x) => x.original),
    [false, true],
  )
  await run('toggle', { token: reversed.matches[1].token })
  const duplicates = await run('plan', { rows: [rows[0], rows[0]] })
  for (const item of duplicates.matches) await run('explain', { token: item.token })
  assert.equal(await posts(), 3)
  await engine.evaluate((text) => {
    for (let i = 0; i < 160; i++)
      window.yomuOverlay({ app: 'org.wikipedia', op: 'plan', rows: [{ id: 'scroll-' + i, text }] })
  }, rows[0].text)
  const again = await run('plan', { rows: labeled })
  await run('explain', { token: again.matches[1].token })
  assert.equal(await posts(), 3)
  const post = (id, unit = 'post-A', limit = '1') =>
    run('plan', { rows: [{ id, unit, text: rows[0].text }], profile: { limit } })
  const visible = await post('line-1')
  await run('displayed', { visible: [visible.matches[0].token] })
  const count = await run('explain', { token: visible.matches[0].token })
  assert.equal(count.limit, 1)
  assert.equal(count.count, 1)
  assert.equal((await post('line-2')).matches.length, 0)
  assert.equal((await post('line-1')).matches.length, 1)
  assert.equal((await post('line-2', 'post-B')).matches.length, 1)
  const resumed = await post('line-3', 'post-A', 'No limit')
  const result = await run('explain', { token: resumed.matches[0].token })
  assert.equal(result.count, 2)
  assert.equal(result.limit, null)
  assert.equal((await post('line-3', 'post-A', '2')).matches.length, 0)
  assert.equal((await post('line-4', 'post-A', '3')).matches.length, 1)
  const multi = (id, text, unit) =>
    run('plan', {
      rows: [{ id, text, unit }],
      profile: { density: '30%', limit: '1', kinds: 'Words', topics: 'Travel,Daily life' },
    })
  const paragraph = await multi('paragraph', 'A bus, car and bicycle.\n\nA hotel, ticket and airport.')
  assert.equal(paragraph.matches.length, 2)
  for (const m of paragraph.matches) assert.equal((await run('explain', { token: m.token })).count, 1)
  const combo = await multi('sentence', 'A bus, car, bicycle, hotel, ticket and airport.', 'heading/1')
  assert.equal(combo.matches.length, 2)
  const [a, b] = combo.matches
  const upcoming = () => multi('other-line', 'The train!', 'heading/1')
  await run('displayed', { visible: [a.token, b.token] })
  for (const m of [a, b]) assert.equal((await run('explain', { token: m.token })).count, 1)
  assert.equal((await run('master', { token: a.token })).ok, true)
  assert.equal((await upcoming()).matches.length, 0)
  const rerendered = await multi('sentence', 'A bus, car, bicycle, hotel, ticket and airport.')
  assert.deepEqual(
    rerendered.matches.map((m) => m.id),
    [b.id],
  )
  assert.equal((await run('master', { token: rerendered.matches[0].token })).ok, true)
  assert.equal((await upcoming()).matches.length, 1)
  assert.equal((await run('undo')).ok, true)
  assert.equal((await upcoming()).matches.length, 0)
  const changed = await run('plan', { rows: [{ id: 'new-1', text: 'The train!' }] })
  assert.equal(changed.matches[0].id, 'train')
  assert.equal((await run('reject', { token: changed.matches[0].token, text: rows[0].text })).ok, false)
  assert.ok((await run('reject', { token: changed.matches[0].token, text: 'The train!' })).ok)
  assert.equal((await state()).history.train, undefined)
  assert.equal((await run('plan', { rows: [{ id: 'new-1', text: 'The train!' }] })).matches.length, 0)
  await change({ eraseRevision: 1, history: {}, easy: {} })
  assert.equal((await run('plan', { rows: [{ id: 'new-1', text: 'The train!' }] })).matches.length, 1)
  const restarted = await post('line-2')
  assert.equal(restarted.matches.length, 1)
  await run('explain', { token: restarted.matches[0].token })
  assert.equal(await posts(), 1)
  console.log(
    'PASS — 15 profile ranges, appearance, distinct rows, 160 scrolls, post limits, revisions, correction without lookup and erase',
  )
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('yomu-v1'))
    s.reverse = true
    s.history['in-time'].due = 0
    localStorage.setItem('yomu-v1', JSON.stringify(s))
  })
  await engine.waitForFunction(() => window.yomuOverlay({ op: 'sync', app: 'org.wikipedia' }).dirty)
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
  // The first pass requests native geometry only. The host may refuse every span.
  if (modelFile) assert.equal((await state()).overlayModel, 'qwen')
  await change({ overlayModel: 'qwen', battery: 'auto', reverse: false, history: {}, easy: {} })
  const batch = {
    rows: Array.from({ length: 24 }, (_, n) => ({ id: 'hospital-' + n, text: 'The hospital.' })),
    auto: true,
    profile: { min: 'N5', max: 'N5', density: '30%', kinds: 'Words' },
  }
  const probes = await run('plan', batch)
  assert.ok(probes.probes.length > 0)
  assert.equal(probes.matches.length, 0)
  assert.equal(probes.pending, 0)
  const measured = { ...batch, confirmed: [probes.probes[0].scope] }
  assert.equal((await run('plan', { ...batch, confirmed: [] })).pending, 0)
  assert.equal((await run('plan', { ...batch, auto: false })).probes, undefined)
  assert.equal((await run('plan', { ...batch, low: true })).probes, undefined)
  const cancel = await engine.evaluate((batch) => {
    const run = (op, options = {}) => window.yomuOverlay({ app: 'org.wikipedia', op, ...options })
    const stale = { ...batch, rows: batch.rows.map((row) => ({ ...row, text: 'The train!' })) }
    return [
      run('plan', batch).pending,
      run('plan', stale).pending,
      run('plan', batch).pending,
      run('clear', { purge: false }).pending,
      run('plan', batch).pending,
      run('clear').pending,
      run('plan', batch).pending,
      run('plan', { ...batch, app: 'org.readera' }).pending,
    ]
  }, measured)
  assert.deepEqual(cancel, [1, 0, 1, 0, 1, 0, 1, 0])
  assert.equal((await run('plan', measured)).pending, 1)
  await change({ overlayCacheRevision: 9, battery: 'off' })
  assert.equal((await run('sync')).pending, 0)
  const hot = await run('plan', { ...batch, hot: true })
  assert.equal(hot.probes, undefined)
  assert.equal(hot.battery, true)
  assert.equal(hot.pending, 0)
  assert.equal((await run('plan', measured)).pending, 1)
  await change({ paused: true })
  assert.equal((await run('sync')).pending, 0)
  assert.equal((await run('plan', batch)).ok, false)
  await change({ paused: false, battery: 'auto' })
  await engine.waitForFunction(() => !JSON.parse(localStorage.getItem('yomu-v1')).paused)
  assert.equal((await run('plan', measured)).pending, 1)
  await change({ eraseRevision: 2, history: {} })
  assert.equal((await run('sync')).pending, 0)
  assert.equal(wasmRequests, 0)
  const pending = await run('plan', measured)
  assert.equal(pending.pending, 1)
  assert.equal(pending.matches.length, 0)
  await engine.waitForFunction(
    () => {
      const s = window.yomuOverlay({ op: 'sync', app: 'org.wikipedia' })
      return s.modelReady && s.pending === 0
    },
    undefined,
    { timeout: 100000 },
  )
  const checked = await run('plan', measured)
  assert.equal(checked.pending, 0)
  if (modelFile) {
    assert.ok(wasmRequests > 0)
    assert.deepEqual(
      checked.matches.map((m) => m.ja),
      ['病院'],
    )
    assert.equal(checked.matches[0].index, probes.probes[0].index)
    console.log(
      'PASS — verified Qwen GGUF import, restart, offline worker, N5 context confirmation and cached result',
    )
  } else {
    assert.equal(wasmRequests, 0)
    assert.deepEqual(checked.matches, [])
  }
  assert.deepEqual((await state()).history, {})
  console.log(
    'PASS — measured spans only, app switch, revision, pause, cache clear, scrolling, erase and thermal fallback',
  )
  assert.equal((await run('pause')).ok, true)
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('yomu-v1'))?.paused)
  assert.equal((await run('status')).ok, false)
  assert.equal((await run('plan', { rows })).ok, false)
  assert.deepEqual(errors, [])
  console.log(
    'PASS — overlay profiles, matching, stale revision, lookups, toggles, mastery, undo, correction, shared storage and pause',
  )
  await context.close()
}
try {
  await fixture(false)
  await fixture(true)
} finally {
  await browser.close()
}
