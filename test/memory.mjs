// Production reader and packaged extension. Run with node --import tsx test/memory.mjs after npm run build.
// CDP reports the main realm's live JS heap after collection, not total device RAM.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { dictionary } from '../src/dictionary.ts'

const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const runs = 3
const samples = new Map()
const root = resolve(process.env.YOMU_DIST || 'dist')
const stamp = (n) => new Date(n * 1000).toISOString().slice(11, 23)
const subtitles = Buffer.from(
  'WEBVTT\n\n' +
    Array.from(
      { length: 5000 },
      (_, i) => stamp(i) + ' --> ' + stamp(i + 1) + '\nCue ' + i + '. I made it in time for the train.',
    ).join('\n\n'),
)
const savedWords = dictionary.filter((entry) => entry.extended).slice(0, 5000)
const profile = JSON.stringify({
  saved: Object.fromEntries(savedWords.map(({ id }, i) => [id, i + 1])),
  forms: Object.fromEntries(savedWords.map(({ id, ja }) => [id, [ja]])),
  history: Object.fromEntries(
    savedWords.map(({ id }, i) => [id, { count: 2, posts: 1, last: i + 1, due: i + 2 }]),
  ),
})
async function collector(page) {
  const cdp = await page.context().newCDPSession(page)
  return async function collect(stage) {
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    await cdp.send('HeapProfiler.collectGarbage')
    const usage = await cdp.send('Runtime.getHeapUsage')
    const mib = (usage.usedSize + (usage.backingStorageSize ?? 0)) / 1048576
    const values = samples.get(stage) ?? []
    values.push(mib)
    samples.set(stage, values)
  }
}

const hide = (page, value) =>
  page.evaluate((hidden) => {
    Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  }, value)

// Use a fresh page for the content script, with only the Chrome APIs needed
// to grant and withdraw access. No extension install or external requests.
async function contentScript(context) {
  const tab = await context.newPage()
  const errors = []
  tab.on('pageerror', (e) => errors.push(e.message))
  const collect = await collector(tab)
  await tab.clock.install()
  await tab.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body:
        '<!doctype html><meta charset="utf-8"><article><p>' +
        'I made it in time for the train. '.repeat(16) +
        '</p></article>',
    }),
  )
  await tab.goto('https://yomu.test/reading')
  await tab.evaluate(() => {
    const attach = Element.prototype.attachShadow
    Element.prototype.attachShadow = function () {
      return attach.call(this, { mode: 'open' })
    }
    const stored = { mode: 'automatic', sites: { 'yomu.test': { status: 'enabled' } } }
    window.granted = false
    Object.assign(window.chrome, {
      extension: { inIncognitoContext: false },
      storage: {
        local: {
          get: async () => {
            const learning = window.learningProfile ? JSON.parse(await window.learningProfile()) : {}
            return { 'yomu-v1': { ...structuredClone(stored), ...learning } }
          },
        },
        onChanged: {
          addListener(fn) {
            window.refresh = () => fn({ grantChanged: {} }, 'local')
          },
        },
      },
      runtime: { id: 'test', sendMessage: async () => window.granted, onMessage: { addListener() {} } },
    })
  })
  await tab.addScriptTag({ path: resolve(process.env.YOMU_EXTENSION_DIST || 'dist-extension', 'content.js') })
  const marker = tab.locator('.marker').first()
  await collect('Extension without grant')
  assert.equal(await marker.count(), 0)
  await tab.evaluate(() => {
    window.granted = true
    window.refresh()
  })
  await marker.waitFor({ timeout: 10000 })
  const before = await tab.locator('.marker').allTextContents()
  await collect('Extension reading')
  await hide(tab, true)
  await marker.waitFor({ state: 'detached' })
  await tab.clock.fastForward(61_000)
  await collect('Extension hidden 61 s')
  await hide(tab, false)
  await marker.waitFor({ timeout: 10000 })
  assert.deepEqual(await tab.locator('.marker').allTextContents(), before)

  // Supply a fresh copy from outside the tab like chrome.storage. The fake
  // backing store itself must not count against the content script's heap.
  await tab.exposeFunction('learningProfile', () => profile)
  await tab.evaluate(() => window.refresh())
  await marker.waitFor({ timeout: 10000 })
  const learned = await tab.locator('.marker').allTextContents()
  await collect('Extension with 5,000 saved words')
  await hide(tab, true)
  await marker.waitFor({ state: 'detached' })
  await tab.clock.fastForward(61_000)
  await collect('Extension with 5,000 words hidden 61 s')
  await hide(tab, false)
  await marker.waitFor({ timeout: 10000 })
  assert.deepEqual(await tab.locator('.marker').allTextContents(), learned)
  await tab.evaluate(() => {
    window.granted = false
    window.refresh()
  })
  await marker.waitFor({ state: 'detached' })
  await collect('Extension after withdrawing access')
  assert.deepEqual(errors, [])
  await tab.close()
}

async function measure() {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 960, height: 800 } })
  await contentScript(context)
  if (process.argv.includes('--extension-only')) return context.close()
  const page = await context.newPage()
  const collect = await collector(page)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  // Serve the same built assets every run with no HTTP server, user profile or network.
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== 'https://yomu.test') return route.abort()
    const path = resolve(root, url.pathname.slice(1) || 'index.html')
    if (!path.startsWith(root + sep)) return route.abort()
    await route.fulfill({ path })
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto('https://yomu.test/')
  await page.locator('.word').first().waitFor()
  await collect('English reader')
  await button(/^Reading languages/).click()
  await button('Traditional Chinese').click()
  await page.locator('.prose[lang=zh-TW] .word').first().waitFor()
  await collect('Both languages')
  await button('Vocabulary').click()
  await button('Dictionary').click()
  await page.getByLabel('Search words and phrases').fill('まにあった')
  await page.locator('.collection-row').first().waitFor()
  await collect('Dictionary search')
  await button('Reader').click()
  await page.locator('.word').first().waitFor()
  await collect('Back to reading')
  await button('Open file').click()
  await button('Video subtitles').click()
  await page.getByLabel('Open subtitles', { exact: true }).setInputFiles({
    name: 'test.vtt',
    mimeType: 'text/vtt',
    buffer: subtitles,
  })
  await page.getByText(/5000 cues/).waitFor()
  const range = page.getByLabel('Subtitle range', { exact: true })
  if (await range.count()) await range.selectOption('4750')
  await page.getByLabel('Subtitle', { exact: true }).selectOption('4999')
  await page
    .locator('.media-cues')
    .getByText(/4999\./)
    .waitFor()
  await collect('5,000-cue track')
  await button('Close Video subtitles').click()
  await page.locator('.word').first().waitFor()
  await collect('After closing video')
  // One long pasted document. Include full-sentence candidates, mixed
  // highlights and paragraph boundaries, then replace it in the same tab.
  await button(/^Reading languages/).click()
  await button('English').click()
  await page.locator('.prose[lang=en] .word').first().waitFor()
  const article = Array.from(
    { length: 900 },
    (_, i) =>
      'I made it in time for the train. My friend is a doctor in the hospital. At ' +
      (8 + (i % 2)) +
      ' we took a walk in the park.',
  ).join('\n\n')
  async function paste(text) {
    await button('New text').click()
    await page.locator('#article').evaluate((field, value) => {
      field.setRangeText(value)
      field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }))
    }, text)
    await button('Start reading').click()
    await page.locator('.word').first().waitFor()
  }
  await paste(article)
  const words = page.locator('.prose .word')
  assert.ok((await words.count()) > 500)
  await words.last().scrollIntoViewIfNeeded()
  await page.keyboard.down('Alt')
  assert.equal(await page.locator('.prose').textContent(), article)
  await page.keyboard.up('Alt')
  await collect('900-paragraph article')
  await paste('The train.')
  assert.equal(await words.count(), 1)
  await collect('After replacing article')
  const before = await words.allTextContents()
  await hide(page, true)
  await page.clock.fastForward(61_000)
  await collect('Reader hidden 61 s')
  await hide(page, false)
  assert.deepEqual(await words.allTextContents(), before)
  await paste('The supermarket.')
  assert.match(await words.first().textContent(), /スーパーマーケット/)

  // Start a new document in this profile. Exercise beyond the initial 40
  // entries and keep learning data in local storage for the return trip.
  await page.evaluate((data) => localStorage.setItem('yomu-v1', data), profile)
  await page.reload()
  await words.first().waitFor()
  await collect('Reader with 5,000 saved words')
  await button('Vocabulary').click()
  const rows = page.locator('.collection-row .item')
  const search = page.getByLabel('Search words and phrases')
  const needle = savedWords[1732]
  for (const view of ['Saved', 'History', 'Review']) {
    await page.locator('.tabs').getByRole('button', { name: view, exact: true }).click()
    await rows.first().waitFor()
    assert.equal(await rows.count(), 40)
    assert.match(await page.locator('.more-words').textContent(), /4960 left/)
    if (view === 'Saved') await collect('5,000 saved words')
    await search.fill(needle.ja)
    const label = view === 'Review' ? needle.meaning.en : needle.ja
    await rows.getByText(label, { exact: true }).first().waitFor()
    if (view === 'History') {
      await collect('5,000-word history search')
      await rows.getByText(label, { exact: true }).first().click()
      const card = page.getByRole('dialog', { name: 'Word details' })
      await card.getByText(needle.example, { exact: true }).waitFor()
      await card.getByText(needle.exampleCredit, { exact: true }).waitFor()
      await collect('History word card')
      await page.keyboard.press('Escape')
      await card.waitFor({ state: 'detached' })
    }
    await search.fill('')
  }
  await button('Reader').click()
  await words.first().waitFor()
  assert.equal(await page.evaluate(() => localStorage.getItem('yomu-v1')), profile)
  await collect('After vocabulary')
  assert.deepEqual(errors, [])
  await context.close()
}
try {
  for (let i = 0; i < runs; i++) await measure()
  console.log('Chromium', browser.version(), '· main JS heap + backing storage in MiB after GC')
  for (const [stage, values] of samples) {
    values.sort((a, b) => a - b)
    console.log(stage, 'median', values[1].toFixed(2), '· runs', values.map((n) => n.toFixed(2)).join(', '))
  }
} finally {
  await browser.close()
}
