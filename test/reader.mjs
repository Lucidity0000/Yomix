// Run with the production preview on port 3000. Each test context is temporary.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dictionary } from '../src/dictionary.ts'
import { samples } from '../src/stories.ts'
const url = process.env.TEST_URL ?? 'http://localhost:3000/'
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
mkdirSync('artifacts', { recursive: true })
const errors = []
function listen(p) {
  p.on('pageerror', (e) => errors.push(String(e)))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  p.setDefaultTimeout(3500)
  // A cold production load and the 15 MB portable fixture can take longer
  // on shared CI machines. Keep the tighter timeout for reader interactions.
  p.setDefaultNavigationTimeout(20000)
}
const text = (p, txt) => p.getByText(txt, { exact: true })
const btn = (p, name) => p.getByRole('button', { name, exact: true })
const state = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1') || '{}'))
const capture = (p, n) => p.screenshot({ path: 'artifacts/' + n + '.png' })
const idle = (p) => p.waitForTimeout(120)
async function visit(p) {
  listen(p)
  await p.goto(url)
  await p.locator('.word').first().waitFor({ timeout: 20000 })
  await p.evaluate(() => navigator.serviceWorker.ready)
  await p.waitForFunction(() => !!navigator.serviceWorker.controller)
}
async function tab(p, t) {
  await btn(p.locator('nav'), t).click()
}
async function vocabularyForms() {
  // Seed every sense for which the dictionary has no standalone headword.
  // A row must never attach its inflected gloss to a different base form.
  const headwords = new Set(dictionary.filter((e) => e.ja === e.base).map((e) => e.id))
  const entries = new Map()
  for (const e of dictionary) if (!headwords.has(e.id) && !entries.has(e.id)) entries.set(e.id, e)
  const forms = [...entries.values()]
  assert.ok(forms.some((e) => e.ja === '悪くない'))
  assert.ok(forms.some((e) => e.ja === '気にしないで'))
  const history = Object.fromEntries(
    forms.map(({ id }, i) => [id, { count: 1, posts: 1, last: i + 1, due: i + 2 }]),
  )
  const saved = Object.fromEntries(forms.map(({ id }, i) => [id, i + 1]))
  const p = await browser.newPage()
  await visit(p)
  for (const explainLang of ['en', 'zh']) {
    await p.evaluate((seed) => localStorage.setItem('yomu-v1', JSON.stringify(seed)), {
      history,
      saved,
      explainLang,
    })
    await p.reload()
    await p.locator('.prose .word').first().waitFor({ timeout: 20000 })
    await tab(p, 'Vocabulary')
    for (const view of ['Saved', 'History']) {
      await btn(p.locator('.tabs'), view).click()
      while (await p.locator('.more-words').count()) await p.locator('.more-words').click()
      const rows = await p
        .locator('.collection-row .item')
        .evaluateAll((items) =>
          items.map((item) => [
            item.querySelector('.jp-row b').textContent,
            item.querySelector('.jp-row span[lang="ja"]').textContent,
            item.children[1].textContent,
            item.querySelector('small span[lang="ja"]')?.textContent,
          ]),
        )
      const expected = forms.map((e) => [
        e.ja,
        e.kana,
        e.meaning[explainLang],
        e.base + '（' + e.reading + '）',
      ])
      assert.deepEqual(rows, expected.reverse(), view + ' in ' + explainLang)
    }
  }
  await p.close()
  console.log(
    '✓ Matched Japanese, kana, glosses and dictionary forms in Saved and History for both languages',
    forms.length,
  )
}
async function copyArticle(p, article) {
  await article.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const s = getSelection()
    s.removeAllRanges()
    s.addRange(range)
    document.execCommand('copy')
    s.removeAllRanges()
  })
  return p.evaluate(() => navigator.clipboard.readText())
}
async function desktop() {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 840 },
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  const p = await ctx.newPage()
  await p.clock.install()
  await visit(p)
  const article = p.locator('.prose'),
    words = article.locator('.word')
  const old = await article.textContent()
  const first = words.first()
  const firstJa = await first.textContent()
  const firstEn = await first.getAttribute('data-source')
  assert.equal(firstJa, '電車')
  const original = samples.en[0].text
  await first.click()
  assert.equal(await first.textContent(), firstEn)
  await capture(p, 'strip')
  const mix = await article.textContent()
  await p.keyboard.down('Alt')
  assert.equal(await article.textContent(), original)
  await p.keyboard.up('Alt')
  assert.equal(await article.textContent(), mix)
  await first.press('Enter')
  assert.equal(await article.textContent(), old)
  await p.keyboard.press('Escape')
  await p.mouse.move(1, 1)
  assert.equal((await state(p)).history, undefined)
  assert.equal(await copyArticle(p, article), original)
  console.log('✓ toggle, keyboard, reveal mix and original copy')
  // Measure browser time independently of Playwright polling and CPU load.
  await p.clock.pauseAt(new Date((await p.evaluate(() => Date.now())) + 500))
  await first.hover()
  await p.clock.runFor(219)
  assert.equal(await p.locator('.gloss-title').count(), 0)
  await p.clock.runFor(1)
  await p.locator('.gloss-title').waitFor()
  await p.clock.runFor(990)
  await p.mouse.move(1, 1)
  await p.clock.runFor(220)
  assert.equal((await state(p)).history, undefined)
  await first.hover()
  await p.clock.runFor(220)
  await p.locator('.gloss-title').waitFor()
  await p.clock.runFor(999)
  assert.equal((await state(p)).history, undefined)
  await p.clock.runFor(1)
  await p.clock.resume()
  await p.waitForFunction(() => !!JSON.parse(localStorage.getItem('yomu-v1'))?.history?.train)
  assert.equal((await state(p)).history.train.count, 1)
  await capture(p, 'hover')
  await btn(p, 'Explain').click()
  await btn(p, 'Study with tutor').waitFor()
  await p.keyboard.press('Escape')
  await p.mouse.move(1, 1)
  await idle(p)
  assert.equal((await state(p)).history.train.count, 1)
  await first.click()
  await p.keyboard.press('Tab')
  assert.equal(await p.evaluate(() => document.activeElement.textContent), 'Explain')
  await p.keyboard.press('Enter')
  await text(p, 'でんしゃ').first().waitFor()
  await idle(p)
  await capture(p, 'explanation')
  assert.equal((await state(p)).history.train.count, 2)
  assert.equal((await state(p)).history.train.posts, 1)
  await btn(p, 'Too easy').click()
  await btn(p, 'Undo').waitFor()
  assert.ok((await state(p)).easy.train)
  assert.equal(await p.locator('.count').count(), 0)
  await btn(p, 'Undo').click()
  await first.waitFor()
  await p.locator('.count').waitFor()
  assert.equal(await first.textContent(), firstEn)
  await first.click()
  await p.keyboard.press('Escape')
  console.log('✓ hover timing, explicit explain, lookup history, mark and undo')
  const limit = p.getByLabel('Unfamiliar sentences per text')
  await limit.fill('1')
  await idle(p)
  const before = await words.count()
  assert.ok(before > 0 && before < 8)
  await p.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await idle(p)
  assert.equal(await words.count(), before)
  await text(p, 'No limit').click()
  await idle(p)
  assert.equal(await words.count(), 8)
  await text(p, 'No limit').click()
  await idle(p)
  assert.equal(await limit.inputValue(), '1')
  await limit.fill('25')
  await idle(p)
  for (const invalid of ['', '-1', '1.5', '0']) {
    await limit.fill(invalid)
    assert.equal(await limit.getAttribute('aria-invalid'), 'true')
    assert.equal((await state(p)).prefs.limit, 25)
  }
  await limit.fill('2')
  await idle(p)
  console.log('✓ sentence limits, No limit, resume and invalid values')
  await btn(p, /^Reading languages/).click()
  await btn(p, 'Traditional Chinese').click()
  await btn(p, 'Sample texts').click()
  await text(p, '搭錯車了').click()
  assert.equal(await article.textContent(), '我一路跑到月台。間に合った！上車後才發現，方向反了。')
  await first.click()
  assert.equal(await article.textContent(), samples.zh[1].text)
  await btn(p, 'Explain').click()
  await p.locator('.popup').getByText('まにあった').waitFor()
  await capture(p, 'chinese')
  await btn(p, 'Too easy').click()
  await btn(p, 'Undo').waitFor()
  await ctx.setOffline(true)
  await p.reload()
  await tab(p, 'Settings')
  await btn(p, 'Learning').click()
  await p.getByLabel('Search words and phrases').fill('まにあう')
  await text(p, '間に合う').waitFor()
  await capture(p, 'restore')
  await btn(p, 'Restore').click()
  await p.locator('.toast').filter({ hasText: 'Restored' }).waitFor()
  await btn(p, 'Undo').click()
  await btn(p, 'Restore').waitFor()
  await p.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Test', 'QuotaExceededError')
    }
  })
  await btn(p, 'Restore').click()
  await btn(p, 'Retry').waitFor()
  assert.equal(await btn(p, 'Restore').count(), 1)
  await p.reload()
  assert.equal((await state(p)).easy['in-time'].ja, '間に合った')
  await tab(p, 'Settings')
  await btn(p, 'Learning').click()
  await btn(p, 'Restore').click()
  await p.locator('.toast').filter({ hasText: 'Restored' }).waitFor()
  await tab(p, 'Reader')
  await btn(p, /^Reading languages/).click()
  await btn(p, 'English').click()
  await btn(p, 'Sample texts').click()
  await text(p, 'The Wrong Direction').click()
  assert.equal(await first.textContent(), '間に合った')
  console.log('✓ Chinese example, offline relaunch, restore, undo, write failure, cross-language eligibility')
  await btn(p, 'New text').click()
  await p.locator('textarea').fill('Yesterday I made it in time!')
  await btn(p, 'Start reading').click()
  assert.equal(await article.textContent(), 'Yesterday I 間に合った!')
  assert.ok(!JSON.stringify(await state(p)).includes('Yesterday'))
  await btn(p, 'Save 間に合った').click()
  await tab(p, 'Vocabulary')
  await text(p, '間に合う').waitFor()
  await capture(p, 'vocabulary')
  await tab(p, 'Settings')
  await capture(p, 'settings')
  await btn(p, 'Data & privacy').click()
  await btn(p, 'Clear translation cache').click()
  assert.ok((await state(p)).saved['in-time'])
  await btn(p, 'Dark mode').click()
  await tab(p, 'Reader')
  await btn(p, 'Sample texts').click()
  await text(p, 'A Day in Kamakura').click()
  await capture(p, 'dark')
  console.log('✓ offline pasted text, bookmark, clear cache and dark theme')
  const long = Array.from(
    { length: 135 },
    (_, i) => '🎫 ' + i + '. I made it in time for the train. My friend is a doctor at the hospital.',
  ).join('\n\n')
  await btn(p, 'New text').click()
  await p.locator('#article').fill(long)
  await btn(p, 'Start reading').click()
  const last = words.last()
  assert.ok(Number(await last.getAttribute('data-at')) > 8192)
  const initial = await article.textContent()
  const lastSource = await last.getAttribute('data-source')
  await last.press('Enter')
  assert.equal(await last.textContent(), lastSource)
  const flipped = await article.textContent()
  assert.notEqual(flipped, initial)
  await p.keyboard.down('Alt')
  assert.equal(await article.textContent(), long)
  await p.keyboard.up('Alt')
  assert.equal(await article.textContent(), flipped)
  await last.press('Enter')
  assert.equal(await article.textContent(), initial)
  await p.keyboard.press('Escape')
  assert.equal(await copyArticle(p, article), long)
  await first.press('ArrowDown')
  await p.locator('.gloss-title').waitFor()
  assert.equal(await first.getAttribute('aria-expanded'), 'true')
  assert.equal(await last.getAttribute('aria-expanded'), 'false')
  await p.keyboard.press('Escape')
  console.log('✓ long article keyboard controls, reveal, focus and original copy across paragraph breaks')

  const diverse = new Set(
    dictionary.map((entry) => entry.source.en[0]).filter((word) => /^[a-z][a-z -]{1,20}$/.test(word)),
  )
  const passage = [...diverse].slice(0, 1200).join('. ') + '.'
  await btn(p, 'New text').click()
  await p.locator('#article').fill(passage)
  await btn(p, 'Start reading').click()
  const total = Number(await p.locator('.words-card .pill').textContent())
  assert.ok(total > 80)
  const rows = p.locator('.word-list .vocab-line')
  const visible = await words.allTextContents()
  assert.ok(visible.length >= total)
  for (let n = 40; n < total; n += 40) {
    assert.equal(await rows.count(), n)
    await btn(p, 'Show more · ' + (total - n) + ' left').press('Enter')
    assert.ok(
      await rows
        .nth(n)
        .locator('.vocab')
        .evaluate((el) => el === document.activeElement),
    )
  }
  assert.equal(await rows.count(), total)
  assert.equal(await p.locator('.word-list .more-words').count(), 0)
  assert.deepEqual(await words.allTextContents(), visible)
  await rows.last().locator('.vocab').click()
  await p.locator('.gloss-title').waitFor()
  await p.keyboard.press('Escape')
  assert.equal(await copyArticle(p, article), passage)
  // The phone layout has fixed navigation. The list must be tall enough
  // to restore the last visible word when returning from another page.
  await p.setViewportSize({ width: 390, height: 800 })
  await rows.last().scrollIntoViewIfNeeded()
  const previous = await p.evaluate(() => scrollY)
  assert.ok(previous > 3000)
  await tab(p, 'Vocabulary')
  await tab(p, 'Reader')
  assert.equal(await rows.count(), total)
  await p.waitForFunction((top) => Math.abs(scrollY - top) < 30, previous)
  await btn(p, 'New text').click()
  await p.locator('#article').fill(passage)
  await btn(p, 'Start reading').click()
  assert.equal(await rows.count(), 40)
  await ctx.close()
  console.log('✓ vocabulary panel keeps all highlights and keyboard focus while showing more words')
}
async function portable() {
  const ctx = await browser.newContext({ offline: true })
  const p = await ctx.newPage()
  listen(p)
  const requests = []
  p.on('request', (r) => {
    if (r.url().startsWith('http')) requests.push(r.url())
  })
  // Serve only the HTML bytes. The test computer blocks file:// navigation.
  const bundled = readFileSync(new URL('../artifacts/Yomu.html', import.meta.url))
  const fixture = 'http://localhost/Yomu.html'
  await p.route(fixture, (r) => r.fulfill({ contentType: 'text/html;charset=utf-8', body: bundled }))
  await p.goto(fixture)
  await p.locator('.word').first().click()
  await btn(p, 'Explain').click()
  await idle(p)
  await p.reload()
  await p.locator('.word').first().waitFor()
  assert.equal((await state(p)).history.train.count, 1)
  assert.ok(await p.locator('.cover').evaluate((el) => el.naturalWidth > 100))
  assert.deepEqual(requests, [fixture, fixture])
  await ctx.close()
  console.log('✓ portable file, no network, history survives reload')
}
async function session() {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 820 } })
  const p = await ctx.newPage()
  await visit(p)
  const site = new URL(url)
  const words = p.locator('.prose .word')
  const original = await p.locator('.prose').textContent()
  const mainSwitch = p.getByRole('switch', { name: 'Japanese overlay' })
  await mainSwitch.click()
  await idle(p)
  assert.equal(await words.count(), 0)
  assert.equal(await p.locator('.prose').textContent(), samples.en[0].text)
  await mainSwitch.click()
  await idle(p)
  assert.equal(await p.locator('.prose').textContent(), original)
  const range = p.getByLabel('Replacement density')
  await range.press('End')
  await idle(p)
  assert.equal((await state(p)).prefs.density, 30)
  await btn(p, 'New text').click()
  await p
    .locator('textarea')
    .fill('The train, the coffee, the sea, the station, the morning, the beach and the sunset.')
  await btn(p, 'Start reading').click()
  assert.equal(await words.count(), 2)
  for (let n = 0; n < 2; n++) {
    await words.nth(n).click()
    await btn(p, 'Explain').click()
    await btn(p, 'Close explanation').click()
    assert.equal(await p.locator('.count').textContent(), '1 sentence explained')
  }
  for (let n = 0; n < 2; n++) {
    await words.first().click()
    await btn(p, 'Too easy').click()
    await idle(p)
    assert.equal(await p.locator('.count').count(), 1 - n)
  }
  await btn(p, 'Undo').click()
  await idle(p)
  assert.equal(await p.locator('.count').textContent(), '1 sentence explained')
  await words.first().click()
  await btn(p, 'Too easy').click()
  await idle(p)
  await tab(p, 'Settings')
  await btn(p, 'Learning').click()
  await p.getByLabel('Search words and phrases').fill('coffee')
  await btn(p, 'Restore all').click()
  await btn(p, 'Restore 1').click()
  await idle(p)
  assert.deepEqual(Object.keys((await state(p)).easy), ['morning'])
  await btn(p, 'Data & privacy').click()
  await btn(p, 'Erase learning data').click()
  await btn(p, 'Erase all data').click()
  await idle(p)
  assert.deepEqual((await state(p)).easy, {})
  assert.deepEqual((await state(p)).history, {})
  assert.equal((await state(p)).prefs.density, 30)
  console.log('✓ pause, density, A + B in one sentence, undo B, filtered restore, separate erase')
  await ctx.setOffline(true)
  await p.evaluate(() => {
    const form = document.createElement('form')
    form.method = 'POST'
    form.action = './share'
    form.enctype = 'multipart/form-data'
    const item = document.createElement('input')
    item.name = 'text'
    item.value = 'We made it in time! <script>invalid</script> & 1 < 2.'
    form.append(item)
    document.body.append(form)
    form.submit()
  })
  await text(p, 'Shared text').waitFor()
  assert.equal(p.url(), site.href)
  assert.equal(await p.locator('.prose').textContent(), 'We 間に合った! <script>invalid</script> & 1 < 2.')
  assert.ok(!JSON.stringify(await state(p)).includes('invalid'))
  console.log('✓ offline Web Share target, plain text and no body in storage or URL')
  await ctx.close()
}

async function mobile() {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  const p = await ctx.newPage()
  await visit(p)
  const w = p.locator('.word').first()
  const eye = btn(p, 'Hold to show originals')
  const box = await eye.boundingBox()
  const touch = await ctx.newCDPSession(p)
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  for (const end of ['touchEnd', 'touchCancel']) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    await p.waitForFunction(() => document.querySelector('.prose .word')?.textContent === 'train')
    assert.equal(await eye.getAttribute('aria-pressed'), 'true')
    await touch.send('Input.dispatchTouchEvent', { type: end, touchPoints: [] })
    await p.waitForFunction(() => document.querySelector('.prose .word')?.textContent === '電車')
    assert.equal(await eye.getAttribute('aria-pressed'), 'false')
  }
  await touch.detach()
  await w.tap()
  const orig = await w.getAttribute('data-source')
  assert.equal(await w.textContent(), orig)
  await btn(p, 'Explain').tap()
  await p.locator('.gloss-title').waitFor()
  await capture(p, 'phone-card')
  await p.goBack()
  await p.locator('.popup').waitFor({ state: 'hidden' })
  await w.tap()
  assert.equal(await w.textContent(), '電車')
  await p.touchscreen.tap(16, 67)
  await p.locator('.word').nth(1).tap()
  await btn(p, 'Explain').tap()
  await capture(p, 'switch-word')
  const other = await p.locator('.word').evaluateAll((ws) =>
    ws.findIndex((w, i) => {
      const r = w.getBoundingClientRect()
      return i !== 1 && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === w
    }),
  )
  assert.notEqual(other, -1)
  await p.locator('.word').nth(other).tap()
  await idle(p)
  await btn(p, 'Explain').waitFor()
  await p.touchscreen.tap(16, 67)
  await btn(p, 'Overlay settings').tap()
  await capture(p, 'phone-prefs')
  await p.locator('dialog').getByText('N3', { exact: true }).click()
  await idle(p)
  assert.equal((await state(p)).prefs.min, 'N3')
  assert.equal((await state(p)).prefs.max, 'N3')
  await p.locator('dialog').getByText('N1', { exact: true }).click()
  await idle(p)
  assert.equal((await state(p)).prefs.min, 'N3')
  assert.equal((await state(p)).prefs.max, 'N1')
  await btn(p, 'Close').click()
  for (const width of [320, 390, 540, 680, 681, 760, 800, 820, 1024]) {
    await p.setViewportSize({ width, height: 768 })
    for (const name of ['Reader', 'Vocabulary', 'Settings']) {
      await tab(p, name)
      assert.ok(
        await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        name + ' at ' + width,
      )
      const visible = name === 'Reader' && width <= 800
      assert.equal(await eye.isVisible(), visible)
      if (name === 'Reader' && [320, 390, 680, 681, 820].includes(width)) {
        for (const label of [/^Reading languages/, 'Sample texts', 'Open file', 'Reading appearance']) {
          await btn(p, label).tap()
          const menu = p.locator('.dropdown')
          await menu.waitFor()
          assert.ok(
            await menu.evaluate((panel) =>
              [panel, ...panel.querySelectorAll('button')].every((el) => {
                const rect = el.getBoundingClientRect()
                return rect.left >= 0 && rect.right <= innerWidth && el.scrollWidth <= el.clientWidth + 1
              }),
            ),
            String(label) + ' must fit the screen at ' + width,
          )
          await p.keyboard.press('Escape')
          await menu.waitFor({ state: 'hidden' })
        }
      }
      if (visible)
        assert.ok(
          await eye.evaluate((button) => {
            const rect = button.getBoundingClientRect()
            const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
            if (!button.contains(hit) || rect.width < 44 || rect.height < 44) return false
            const nav = document.querySelector('nav')
            if (getComputedStyle(nav).position === 'fixed')
              return (
                rect.top >= nav.getBoundingClientRect().top &&
                [...nav.querySelectorAll('button')].every((b) => b.getBoundingClientRect().right <= rect.left)
              )
            return rect.left >= document.querySelector('.prose').getBoundingClientRect().right
          }),
          'Reveal must be reachable without covering text or navigation at ' + width,
        )
    }
  }
  await capture(p, 'tablet-settings')
  console.log('✓ touch reveal, release, cancellation, Back, levels and 27 viewport checks')
  await ctx.close()
}

try {
  await portable()
  await session()
  await desktop()
  await mobile()
  await vocabularyForms()
  assert.deepEqual(errors, [])
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
}
