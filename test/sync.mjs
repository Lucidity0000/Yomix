// Two independent profiles. Route all relay requests to the real, in-memory
// SQLite handler, so no service or external traffic is needed.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { createRelay } from '../scripts/sync-relay.mjs'

const html = readFileSync(process.env.SYNC_HTML ?? 'artifacts/Yomu.html', 'utf8')
const relay = createRelay()
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const origin = 'https://sync.example.org'
const network = []
let interruptJoin = true
const errors = []
const button = (p, name) => p.getByRole('button', { name, exact: true })
const state = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1')))
const dialog = (p) => p.getByRole('dialog')
const settings = async (p) => {
  await button(p, 'Settings').click()
  await button(p, 'Data & privacy').click()
  await button(p, 'Back up').waitFor()
}
async function launch(kind) {
  const android = kind !== 'desktop'
  const page = await browser.newPage({
    viewport: android ? { width: 360, height: 720 } : { width: 1080, height: 840 },
    hasTouch: android,
    isMobile: android,
    colorScheme: android ? 'dark' : 'light',
  })
  page.setDefaultTimeout(10000)
  // Replaying the full portable document is slower than a control interaction.
  page.setDefaultNavigationTimeout(20000)
  page.on('pageerror', (e) => errors.push(e.message))
  const url = android ? 'https://appassets.androidplatform.net/index.html' : 'https://yomu.local/index.html'
  const source =
    kind === 'online' ? html.replace('<head>', '<head><meta name="yomu-network" content="opt-in">') : html
  await page.route('**/*', (route) => {
    const request = route.request()
    if (request.url() === url) return route.fulfill({ contentType: 'text/html;charset=utf-8', body: source })
    if (request.url() === origin + '/yomix/sync') {
      const headers = {
        'Access-Control-Allow-Origin': new URL(url).origin,
        'Access-Control-Allow-Headers': 'Content-Type',
      }
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      const data = request.postDataJSON()
      network.push(data)
      try {
        const result = relay.request(data)
        if (interruptJoin && data.op === 'join') {
          interruptJoin = false
          return route.fulfill({ status: 503, headers })
        }
        return route.fulfill({ json: result, headers })
      } catch (e) {
        return route.fulfill({ status: e.cause || 400, headers })
      }
    }
    return route.abort()
  })
  await page.goto(url)
  if (kind === 'online') {
    await page.evaluate(() =>
      localStorage.setItem(
        'yomu-v1',
        JSON.stringify({
          history: { 'in-time': { count: 1, posts: 1, last: 1, due: 10 } },
        }),
      ),
    )
    await page.reload()
  }
  if (!android) {
    await page.evaluate(() =>
      localStorage.setItem(
        'yomu-v1',
        JSON.stringify({
          saved: { 'in-time': 77 },
          forms: { 'in-time': ['間に合った'] },
          collections: { trip: { name: 'Travel', ids: ['in-time'] } },
          easy: { 'in-time': { ja: '間に合った', date: 88 } },
          history: { 'in-time': { count: 1, posts: 1, last: 1, due: 10 } },
        }),
      ),
    )
    await page.reload()
  }
  await settings(page)
  return page
}
async function fits(page) {
  assert.ok(
    await dialog(page).evaluate(
      (d) => d.scrollWidth <= d.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  )
}
async function sync(page) {
  await button(page, 'Sync now').click()
  await page.waitForFunction(() => !!JSON.parse(localStorage.getItem('yomu-v1')).sync?.last)
  await dialog(page).waitFor({ state: 'hidden' })
}

try {
  const offline = await launch('offline')
  assert.equal(await button(offline, 'Pair device').count(), 0)
  await offline.close()
  const desktop = await launch('desktop')
  const mobile = await launch('online')
  for (const p of [desktop, mobile]) {
    await button(p, 'Pair device').click()
    await p.getByLabel('HTTPS relay').fill(origin)
    await fits(p)
  }
  assert.equal(network.length, 0)
  await button(desktop, 'Get pairing code').click()
  const code = await desktop.getByLabel('Pairing code').inputValue()
  await button(mobile, 'Enter code').click()
  await mobile.getByLabel('Pairing code').fill(code)
  await button(mobile, 'Confirm pairing').click()
  await button(mobile, 'Retry').waitFor()
  const staged = (await state(mobile)).sync.device
  await mobile.reload()
  await settings(mobile)
  await button(mobile, 'Manage sync').click()
  await button(mobile, 'Retry pairing').click()
  await button(mobile, 'Sync now').waitFor()
  assert.equal((await state(mobile)).sync.device, staged)
  await fits(mobile)
  await button(desktop, 'Check for device').click()
  await button(desktop, 'Confirm pairing').click()
  await button(dialog(desktop), 'Sync now').waitFor()
  assert.equal(network.filter((m) => m.op === 'write').length, 0)
  await desktop.keyboard.press('Escape')
  await sync(desktop)
  await sync(mobile)
  assert.equal((await state(mobile)).history['in-time'].count, 1)
  assert.deepEqual((await state(mobile)).collections, { trip: { name: 'Travel', ids: ['in-time'] } })
  assert.ok(!JSON.stringify(network).includes(code))

  // Copy a new lookup to the paired device before either side has synced it.
  await button(desktop.locator('nav'), 'Reader').click()
  await desktop.locator('.prose .word[data-source="train"]').first().press('ArrowDown')
  await desktop.waitForFunction(() => JSON.parse(localStorage.getItem('yomu-v1')).history.train?.count === 1)
  await desktop.keyboard.press('Escape')
  await settings(desktop)
  await button(desktop, 'Back up').click()
  const backup = await desktop.getByLabel('Vocabulary backup', { exact: true }).inputValue()
  await desktop.keyboard.press('Escape')
  await button(mobile, 'Import backup').click()
  await mobile.getByLabel('Paste backup').fill(backup)
  await button(mobile, 'Review backup').click()
  await button(mobile, 'Merge vocabulary').click()
  await dialog(mobile).waitFor({ state: 'hidden' })
  assert.equal((await state(mobile)).history.train.count, 1)
  await sync(desktop)

  // The import decision must survive a restart and prevent an automatic write.
  await mobile.reload()
  await settings(mobile)
  const writes = network.filter((m) => m.op === 'write').length
  await button(mobile, 'Sync now').click()
  const apply = button(mobile, 'Apply choices and sync')
  await apply.waitFor()
  assert.ok(await apply.isDisabled())
  assert.equal(network.filter((m) => m.op === 'write').length, writes)
  await button(mobile, 'Paired device · Count the imported activity once').click()
  await apply.click()
  await dialog(mobile).waitFor({ state: 'hidden' })
  await sync(desktop)
  await sync(mobile)
  for (const page of [desktop, mobile]) {
    const data = await state(page)
    assert.equal(data.history.train.count, 1)
    assert.equal(data.history.train.posts, 1)
    assert.equal(data.sync.importedHistory, undefined)
  }
  console.log('PASS — Paired backup import survives restart and counts the copied lookup once')

  await button(mobile, 'Manage sync').click()
  await fits(mobile)
  await button(mobile, 'Erase shared learning data').click()
  await button(dialog(mobile), 'Cancel').click()
  assert.equal(network.filter((m) => m.op === 'erase').length, 0)
  await button(mobile, 'Erase shared learning data').click()
  await button(mobile, 'Erase shared learning data').click()
  await button(mobile, 'Pair device').waitFor()
  await button(desktop, 'Sync now').click()
  await button(desktop, 'Pair device').waitFor()
  assert.equal(network.at(-1).op, 'read')
  assert.equal((await state(desktop)).history['in-time'].count, 1)
  const beforeDamage = network.length
  await mobile.evaluate(() => {
    const key = 'yomu-v1'
    localStorage.setItem(
      key,
      JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), sync: { stage: 'active', peer: 42 } }),
    )
  })
  await mobile.reload()
  await settings(mobile)
  await button(mobile, 'Manage sync').click()
  await button(mobile, 'Forget pairing').click()
  await button(mobile, 'Forget pairing').click()
  await button(mobile, 'Pair device').waitFor()
  assert.equal(network.length, beforeDamage)
  assert.equal((await state(mobile)).history['in-time'].count, 1)
  assert.deepEqual(errors, [])
  console.log(
    'PASS — Pairing consent, offline build isolation, encrypted sync, persisted collections and shared erase',
  )
} finally {
  relay.close()
  await browser.close()
}
