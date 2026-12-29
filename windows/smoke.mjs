// Runs the packaged desktop page in a clean browser context with WebView2's
// message channel replaced by an in-memory fixture. No native UIA claims.
import { chromium } from 'playwright'
import { readFileSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'

const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const origin = 'https://yomu.local/'
const errors = []
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  await page.addInitScript(() => {
    const channel = new EventTarget()
    window.requests = []
    channel.postMessage = (data) => window.requests.push(data)
    Object.assign(window.chrome, { webview: channel })
    window.deliver = (data) => channel.dispatchEvent(new MessageEvent('message', { data }))
  })
  await page.route('**/*', (route) => {
    const address = route.request().url()
    const file = address.slice(origin.length)
    if (!address.startsWith(origin) || !['index.html', 'bridge.js'].includes(file)) {
      errors.push(address)
      return route.abort()
    }
    return route.fulfill({
      contentType: file.endsWith('.html') ? 'text/html;charset=utf-8' : 'text/javascript;charset=utf-8',
      body: readFileSync('artifacts/windows/reader/' + file),
    })
  })
  await page.goto(origin + 'index.html')
  await page.waitForFunction(() => window.requests.some((q) => q.type === 'status' && !q.paused))
  const button = (name) => page.getByRole('button', { name, exact: true })
  await button('Settings').click()
  await button('Apps & sites').click()
  await button('Manage apps').click()
  assert.ok(await page.evaluate(() => window.requests.some((q) => q.type === 'configure')))
  await page.evaluate(() =>
    window.deliver({ type: 'selection', text: '我一路跑到月台。趕上了！上車後才發現，方向反了。' }),
  )
  await page.locator('h1').getByText('Selected text', { exact: true }).waitFor()
  await page.locator('.word').first().waitFor()
  assert.ok((await page.locator('.prose').textContent()).includes('間に合った'))
  const change = async (data) =>
    page.evaluate((d) => {
      const key = 'yomu-v1'
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key) || '{}'), ...d }))
      dispatchEvent(new StorageEvent('storage', { key }))
    }, data)
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1')))
  await change({ language: 'en' })
  let request = 0
  const unit = '98:12:203:7FD3'
  const source = 'My friend took the train from the station. I made it in time for lunch. '.repeat(7)
  const ask = async (req) => {
    const id = ++request
    await page.evaluate((q) => window.deliver(q), { request: id, unit, ...req })
    await page.waitForFunction(
      (n) => window.requests.some((q) => q.type === 'response' && q.request === n),
      id,
    )
    return page.evaluate((n) => window.requests.find((q) => q.type === 'response' && q.request === n), id)
  }
  const words = async () => (await ask({ type: 'analyze', text: source })).words
  const first = await words()
  assert(first.length > 0)
  assert.deepEqual(await words(), first)
  const { key, ja } = first[0]
  const action = (command) => ask({ type: 'action', key, command, text: command === 'reject' ? source : '' })
  await action('explain')
  assert.equal(Object.values((await state()).history)[0].count, 1)
  assert.equal((await action('master')).undo, true)
  assert(!(await words()).some((w) => w.ja === ja))
  assert.ok(Object.keys((await state()).easy).length)
  await action('undo')
  assert.deepEqual(await words(), first)
  const history = (await state()).history
  Object.values(history)[0].due = 0
  await change({ history, reverse: true })
  const due = await ask({ type: 'analyze', unit: 'review', text: source, profile: { density: 30 } })
  assert(due.words.some((w) => w.ja === ja && w.original))
  await change({ reverse: false })
  await action('reject')
  const after = await words()
  assert(!after.some((w) => w.key === key))
  assert.deepEqual(
    after,
    first.filter((w) => w.ja !== ja),
  )
  const repeat = await ask({ type: 'analyze', unit: 'reflow', text: source, profile: { density: 30 } })
  assert(!repeat.words.some((w) => w.ja === ja))
  const zh = await ask({
    type: 'analyze',
    unit: 'profile-1',
    text: '趕上了！'.repeat(12),
    profile: { language: 'zh', density: 30 },
  })
  assert(zh.words.some((w) => w.ja === '間に合った'))
  assert.equal((await state()).language, 'en')
  const saved = await state()
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('quota')
    }
  })
  const failure = await ask({ type: 'action', unit: 'profile-1', key: zh.words[0].key, command: 'master' })
  assert(failure.error)
  assert.deepEqual(await state(), saved)
  await page.reload()
  await page.waitForFunction(() => window.requests.some((q) => q.type === 'status' && !q.paused))
  await change({ paused: true })
  assert.deepEqual(await words(), [])
  assert.ok(!JSON.stringify(await state()).includes('My friend took'))
  assert.deepEqual(errors, [])
  console.log(
    'PASS — desktop bridge, app picker signal, Chinese selection, persistent learning, undo, correction, pause and offline behavior',
  )
} finally {
  await browser.close()
}
