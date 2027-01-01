import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'

const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const errors = []
const open = async (mobile = false) => {
  const context = await browser.newContext(
    mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {},
  )
  const p = await context.newPage()
  p.setDefaultTimeout(6500)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(process.env.TEST_URL || 'http://localhost:3000/')
  await p.locator('.word').first().waitFor()
  return p
}
const btn = (p, name) => p.getByRole('button', { name, exact: true })
const raw = (p) => p.evaluate(() => localStorage.getItem('yomu-v1'))
const layer = (p, n) => p.waitForFunction((level) => (history.state?.yomixPanel ?? 0) === level, n)
try {
  const m = await open(true)
  const home = m.url()
  const word = m.locator('.word').first()
  await m.locator('.word').nth(1).tap()
  await btn(m, 'Explain').tap()
  const other = await m.locator('.word').evaluateAll((ws) =>
    ws.findIndex((w, i) => {
      const r = w.getBoundingClientRect()
      return i !== 1 && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === w
    }),
  )
  assert.ok(other >= 0)
  const target = m.locator('.word').nth(other)
  await target.tap()
  await btn(m, 'Explain').waitFor()
  await layer(m, 1)
  await m.goBack()
  await m.locator('.popup').waitFor({ state: 'hidden' })
  assert.equal(await target.evaluate((el) => document.activeElement === el), true)
  await btn(m, 'New text').tap()
  await m.getByRole('dialog').waitFor()
  await layer(m, 1)
  await m.goBack()
  await m.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(m.url(), home)
  await btn(m, 'Open file').tap()
  await btn(m, 'Book mode').tap()
  await btn(m, 'Text size').tap()
  await layer(m, 2)
  await m.goBack()
  await layer(m, 1)
  await btn(m, 'Close Book mode').waitFor()
  await m.goBack()
  await word.waitFor()
  assert.equal(m.url(), home)
  await m.close()
  console.log(
    'PASS — touch card handoff, focus recovery, dialog Back and nested media Back without navigating away',
  )

  const p = await open()
  const bad = {
    collections: { trip: { name: 'Travel', ids: null }, daily: { name: 'Daily', ids: ['in-time', 'other'] } },
    saved: { 'in-time': 0 },
    forms: { 'in-time': 12 },
    history: { train: null },
  }
  await p.evaluate((s) => localStorage.setItem('yomu-v1', JSON.stringify(s)), bad)
  await p.reload()
  await btn(p, 'Vocabulary').click()
  await p.getByText('間に合う', { exact: true }).waitFor()
  await p.getByLabel('Filter by collection').selectOption({ label: 'Daily (1)' })
  assert.equal(await p.locator('.collection-row').count(), 1)
  assert.deepEqual(JSON.parse(await raw(p)), bad)
  await btn(p, 'Dark mode').click()
  await btn(p, 'Light mode').waitFor()
  const cleaned = JSON.parse(await raw(p))
  assert.deepEqual(cleaned.collections, { daily: { name: 'Daily', ids: ['in-time'] } })
  assert.deepEqual(cleaned.saved, { 'in-time': 0 })
  await p.evaluate(() => localStorage.setItem('yomu-v1', '{unreadable'))
  await p.reload()
  p.once('dialog', (d) => d.dismiss())
  await btn(p, 'Reset…').click()
  assert.equal(await raw(p), '{unreadable')
  await p.reload()
  p.once('dialog', (d) => d.accept())
  await Promise.all([p.waitForEvent('load'), btn(p, 'Reset…').click()])
  assert.equal(await raw(p), null)
  console.log(
    'PASS — damaged records, zero timestamps, valid collection preservation and explicit unreadable-store recovery',
  )

  // A failed Save must never toggle a newer save from another tab off.
  const context = p.context()
  const peer = await context.newPage()
  await peer.goto(p.url())
  const saveTrain = async (page) => btn(page, 'Save 電車').first().click()
  const failNextWrite = () =>
    p.evaluate(() => {
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, v) {
        if (key === 'yomu-v1') {
          Storage.prototype.setItem = set
          throw new DOMException('Quota', 'QuotaExceededError')
        }
        return set.call(this, key, v)
      }
    })
  await failNextWrite()
  await saveTrain(p)
  await btn(p, 'Retry').waitFor()
  await saveTrain(peer)
  await btn(p, 'Unsave 電車').first().waitFor()
  await btn(p, 'Retry').click()
  await p.getByText('Saved to vocabulary', { exact: true }).waitFor()
  assert.ok(JSON.parse(await raw(p)).saved.train)
  console.log('PASS — saved form survives simultaneous changes from another profile tab and storage retry')

  for (const tab of [p, peer]) {
    await btn(tab, 'Vocabulary').click()
    await btn(tab, 'Wishlist').click()
  }
  await p.getByLabel('Wishlist terms').fill('電車,駅')
  await btn(p, 'Add to wishlist').click()
  await btn(peer, 'Remove 駅').waitFor()
  await failNextWrite()
  await btn(p, 'Remove 電車').click()
  await btn(p, 'Retry').waitFor()
  await peer.getByLabel('Wishlist terms').fill('山')
  await btn(peer, 'Add to wishlist').click()
  await btn(p, 'Remove 山').waitFor()
  await btn(p, 'Retry').click()
  await btn(p, 'Remove 電車').waitFor({ state: 'hidden' })
  assert.deepEqual(JSON.parse(await raw(p)).wishlist, ['駅', '山'])
  console.log('PASS — retrying a wishlist removal preserves a concurrent addition')

  // A local edit (for example a desktop bridge update) sends no storage event
  // to the writing document. Equal length and record count do not imply equality.
  await peer.close()
  const original = await raw(p)
  const edit = JSON.stringify({ ...JSON.parse(original), wishlist: ['駅', '川'] })
  assert.equal(edit.length, original.length)
  await p.evaluate((text) => localStorage.setItem('yomu-v1', text), edit)
  await btn(p, 'Remove 駅').click()
  await btn(p, 'Remove 川').waitFor()
  const kept = await raw(p)
  assert.deepEqual(JSON.parse(kept).wishlist, ['川'])
  await failNextWrite()
  await btn(p, 'Remove 川').click()
  await btn(p, 'Retry').waitFor()
  assert.equal(await raw(p), kept)
  assert.ok(await btn(p, 'Remove 川').isVisible())
  const erased = JSON.stringify({ eraseRevision: JSON.parse(kept).eraseRevision + 1 })
  await p.evaluate((text) => localStorage.setItem('yomu-v1', text), erased)
  await btn(p, 'Retry').click()
  await btn(p, 'Remove 川').waitFor({ state: 'hidden' })
  assert.equal(await raw(p), erased)
  assert.deepEqual(errors, [])
  console.log('PASS — same-document edits and erasure win over stale snapshots and retries')
} finally {
  await browser.close()
}
