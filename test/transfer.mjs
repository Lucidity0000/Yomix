// Exercise the portable HTML in isolated profiles. Intercept its only allowed
// request locally so the test does not require an HTTP server or a clipboard.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright'
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const errors = []
const learned = {
  history: { 'in-time': { count: 4, posts: 2, last: 1773000000000, due: 1773200000000, reviews: 2 } },
  easy: { 'in-time': { ja: '間に合った', date: 1773100000000 } },
  saved: { train: 1773200000000, station: 1773300000000 },
  wishlist: ['駅', '〜わけではない', 'train'],
}
const button = (page, name) => page.getByRole('button', { name, exact: true })
const state = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1')))
const section = async (page) => {
  await button(page, 'Settings').click()
  await button(page, 'Data & privacy').click()
  await button(page, 'Back up').waitFor()
}
async function launch({ mobile = false, android = false, seed } = {}) {
  const context = await browser.newContext({
    acceptDownloads: true,
    isMobile: mobile,
    hasTouch: mobile,
    viewport: mobile ? { width: 360, height: 780 } : { width: 1280, height: 820 },
  })
  const url = android ? 'https://appassets.androidplatform.net/' : 'https://yomu-transfer.test/Yomu.html'
  await context.setOffline(true)
  await context.route('**/*', (route) => {
    if (route.request().url() === url)
      return route.fulfill({ path: 'artifacts/Yomu.html', contentType: 'text/html; charset=utf-8' })
    errors.push('Unexpected request ' + route.request().url())
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(url)
  if (seed) {
    await page.evaluate((value) => localStorage.setItem('yomu-v1', JSON.stringify(value)), seed)
    await page.reload()
  }
  await section(page)
  return page
}
async function fits(page) {
  const dimensions = await page.getByRole('dialog').evaluate((el) => ({
    width: el.clientWidth,
    content: el.scrollWidth,
    screen: innerWidth,
    page: document.documentElement.scrollWidth,
  }))
  assert.ok(dimensions.content <= dimensions.width + 1, JSON.stringify(dimensions))
  assert.ok(dimensions.page <= dimensions.screen + 1, JSON.stringify(dimensions))
}
try {
  const source = await launch({
    seed: {
      ...learned,
      sites: { 'private.example': { status: 'enabled' } },
      overlayModel: 'qwen',
      paused: true,
      language: 'zh',
      account: 'never-export',
    },
  })
  await button(source, 'Back up').click()
  await fits(source)
  const text = await source.getByLabel('Vocabulary backup', { exact: true }).inputValue()
  const [download] = await Promise.all([source.waitForEvent('download'), button(source, 'Save file').click()])
  assert.match(download.suggestedFilename(), /^Yomu-vocabulary-\d{4}-\d{2}-\d{2}\.txt$/)
  const buffer = readFileSync(await download.path())
  assert.equal(buffer.toString('utf8'), text)
  assert.deepEqual(JSON.parse(text), { format: 'yomu-vocabulary-1', ...learned })
  assert.doesNotMatch(text, /private\.example|qwen|never-export/)
  const file = { name: download.suggestedFilename(), mimeType: 'text/plain', buffer }
  await source.context().close()
  console.log('PASS — real vocabulary download excludes app approvals, model settings and account details')

  const receiver = await launch({ mobile: true })
  const initial = await state(receiver)
  const pick = receiver.getByLabel('Choose backup file')
  const paste = receiver.getByLabel('Paste backup')
  const review = button(receiver, 'Review backup')
  const merge = button(receiver, 'Merge vocabulary')
  const alert = receiver.getByRole('dialog').getByRole('alert')
  await button(receiver, 'Import backup').click()
  await fits(receiver)
  await paste.fill('{"format":"not-a-backup"}')
  await review.click()
  assert.match(await alert.innerText(), /valid Yomu vocabulary/)
  assert.equal(await merge.count(), 0)
  await pick.setInputFiles({ ...file, buffer: Buffer.from([0xff, 0xfe]) })
  assert.match(await alert.innerText(), /UTF-8/)
  await pick.setInputFiles({ ...file, buffer: Buffer.alloc(4 * 1024 * 1024 + 1) })
  assert.match(await alert.innerText(), /4 MiB/)
  assert.deepEqual(await state(receiver), initial)
  // Simulate slow storage and a user cancelling the first import. Reading its
  // contents later must never replace a newer preview or make it mergeable.
  await receiver.evaluate(() => {
    const read = File.prototype.arrayBuffer
    File.prototype.arrayBuffer = function () {
      if (this.name !== 'delayed.txt') return read.call(this)
      return new Promise((resolve) => {
        window.finishRead = async () => resolve(await read.call(this))
      })
    }
  })
  await pick.setInputFiles({ ...file, name: 'delayed.txt' })
  await receiver.getByText('Reading backup…').waitFor()
  await receiver.keyboard.press('Escape')
  await button(receiver, 'Import backup').click()
  await paste.fill('unrelated paste')
  await receiver.evaluate(() => window.finishRead())
  await review.click()
  assert.equal(await merge.count(), 0)
  await pick.setInputFiles({ ...file, name: 'delayed.txt' })
  await receiver.getByText('Reading backup…').waitFor()
  await paste.fill('stale file must lose')
  await receiver.evaluate(() => window.finishRead())
  await review.click()
  assert.equal(await merge.count(), 0)
  await pick.setInputFiles(file)
  await merge.waitFor()
  await fits(receiver)
  assert.match(
    await receiver.getByRole('dialog').innerText(),
    /2 bookmarks.+1 studied item.+1 Too easy mark.+3 wishlist entr/,
  )
  await button(receiver, 'Cancel').click()
  assert.deepEqual(await state(receiver), initial)
  console.log(
    'PASS — invalid paste, malformed UTF-8, oversized files, cancelled and superseded reads, preview only',
  )

  await button(receiver, 'Import backup').click()
  await pick.setInputFiles(file)
  await merge.waitFor()
  await receiver.evaluate(() => {
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
      if (k !== 'yomu-v1') return setItem.call(this, k, v)
      Storage.prototype.setItem = setItem
      throw new DOMException('Fixture quota', 'QuotaExceededError')
    }
  })
  await merge.click()
  assert.match(await alert.innerText(), /not merged/)
  assert.deepEqual(await state(receiver), initial)
  await merge.click()
  await receiver.getByText('Vocabulary merged', { exact: true }).waitFor()
  const merged = await state(receiver)
  for (const key of Object.keys(learned)) assert.deepEqual(merged[key], learned[key])
  assert.equal(merged.paused, false)
  assert.equal(merged.language, 'en')
  assert.equal(merged.sites['private.example'], undefined)
  assert.ok(!merged.overlayModel)
  await receiver.reload()
  await section(receiver)
  await button(receiver, 'Import backup').click()
  await paste.fill(text)
  await review.click()
  await merge.click()
  await receiver.getByText('Vocabulary merged', { exact: true }).waitFor()
  assert.deepEqual(await state(receiver), merged)
  await receiver.context().close()
  console.log('PASS — mobile quota failure, success, reload and repeat paste are atomic and idempotent')

  const android = await launch({ mobile: true, android: true, seed: learned })
  await button(android, 'Back up').click()
  assert.equal(await button(android, 'Save file').count(), 0)
  assert.equal(await android.getByLabel('Vocabulary backup', { exact: true }).inputValue(), text)
  await android.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }),
  )
  await button(android, 'Copy backup').click()
  await android.getByText(/Select the text above/).waitFor()
  await fits(android)
  assert.deepEqual(errors, [])
  console.log('PASS — Android origin copy fallback, no unintended requests or uncaught page errors')
} finally {
  await browser.close()
}
