// Generate with node --import tsx scripts/review.ts before running this test.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const executablePath =
  process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
const browser = await chromium.launch({ executablePath })
try {
  const p = await browser.newPage({ offline: true })
  p.setDefaultTimeout(3000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const file = 'artifacts/Yomu-language-review.html'
  const url = process.env.REVIEW_FILE
    ? pathToFileURL(file).href
    : 'http://127.0.0.1/Yomu-language-review.html'
  if (!process.env.REVIEW_FILE) await p.route(url, (route) => route.fulfill({ path: file }))
  p.on('request', (req) => {
    if (req.url() !== url) errors.push(req.url())
  })
  await p.goto(url)
  const $ = (selector) => p.locator(selector)
  const deck = JSON.parse(await $('#deck').textContent())
  assert.equal(deck.length, 125)
  assert.equal(new Set(deck.map((r) => r.id)).size, 125)
  assert.ok(deck.every((r) => !('expected' in r) && !('blocked' in r)))
  assert.equal(deck.filter((r) => /^S[0-9]/.test(r.id) && r.marks.length).length, 16)
  assert.equal(await $('#result mark').textContent(), '間に合った')
  assert.equal(await $('.gloss span').textContent(), 'まにあった')
  assert.equal(await $('input[type=text],textarea,[contenteditable],form').count(), 0)
  assert.ok(await $('#export').isDisabled())
  await $('summary').click()
  assert.ok(await $('details p').last().isVisible())
  await $('[value=useful]').check()
  await $('#advance').click()
  await $('[value=meaning]').check()
  await $('[value=reading]').check()
  await $('[value=phrasing]').check()
  await $('[value=skip]').check()
  assert.equal(await $('#count-issues').textContent(), '1')
  await $('#ui').click()
  assert.equal(await $('html').getAttribute('lang'), 'zh-Hant')
  assert.equal(await $('#flags input:checked').count(), 4)
  await $('#clear').click()
  await $('[value=unsure]').check()
  await $('[data-lang=en]').click()
  assert.equal(await $('#pick option').count(), 62)
  const en = deck.filter((r) => r.lang === 'en')
  const unchanged = en.findIndex((p) => !p.marks.length)
  await $('#pick').selectOption({ index: unchanged })
  assert.equal(await $('#result').textContent(), en[unchanged].text)
  assert.equal(await $('#flags input').count(), 1)
  await $('[value=keep]').check()
  await $('[value=missed]').check()
  assert.ok(!(await $('[value=keep]').isChecked()))
  await $('[data-lang=zh]').click()
  assert.equal(await $('#pick option').count(), 63)
  await $('[value=reading]').check()
  await $('[value=meaning]').check()
  const download = p.waitForEvent('download')
  await $('#export').click()
  const ratings = JSON.parse(readFileSync(await (await download).path(), 'utf8'))
  assert.equal(ratings.counts.all.rated, 4)
  assert.equal(ratings.counts.en.rated, 2)
  assert.equal(ratings.counts.zh.rated, 2)
  assert.deepEqual(
    [ratings.counts.all.meaning, ratings.counts.all.reading, ratings.counts.all.missed],
    [1, 1, 1],
  )
  assert.ok(ratings.ratings.every((r) => Object.keys(r).sort().join(',') === 'id,issues,lang,verdict'))
  assert.ok(!ratings.ratings.some((r) => r.text || r.name || r.note))
  await p.setViewportSize({ width: 360, height: 720 })
  await p.reload()
  assert.ok(await $('#export').isDisabled())
  assert.equal(await $('#count-useful').textContent(), '0')
  assert.ok(await p.evaluate(() => localStorage.length === 0 && sessionStorage.length === 0))
  for (let i = 0; i < deck.length; i++) {
    await $('#pick').selectOption({ index: i })
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS — 125 offline prompts, language filters, mixed issue ratings, anonymous export, reset and mobile layout',
  )
} finally {
  await browser.close()
}
