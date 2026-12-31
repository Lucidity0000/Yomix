// Runs the packaged desktop page in a clean browser context with WebView2's
// message channel replaced by an in-memory fixture. No native UIA claims.
import { chromium } from 'playwright'
import { readFileSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { verifyAssets, verifyJobs, verifyQwen } from './checks.mjs'

verifyAssets()
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const origin = 'https://yomu.local/'
const errors = []
try {
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' })
  page.setDefaultTimeout(5000)
  // Route fulfillment transfers the entire embedded reader over the test pipe.
  page.setDefaultNavigationTimeout(20000)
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
  const pause = page.getByRole('switch', { name: 'Pause everywhere' })
  for (const paused of [true, false]) {
    await pause.click()
    await page.waitForFunction(
      (value) => window.requests.filter((r) => r.type === 'status').at(-1).paused === value,
      paused,
    )
  }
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
  const acknowledge = (unit, result, placed = result.words) =>
    page.evaluate(
      (visible) => window.deliver({ type: 'shown', visible }),
      placed.map(({ key }) => ({ unit, key, analysis: result.request })),
    )
  const words = async () => {
    const result = await ask({ type: 'analyze', text: source })
    await acknowledge(unit, result)
    return result.words
  }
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

  // A UIA proposal may be clipped or stale. Only successful placements in
  // the latest snapshot can be clicked or survive a paragraph's sentence cap.
  await change({ eraseRevision: Date.now(), history: {}, easy: {} })
  const paragraph = {
    type: 'analyze',
    unit: '42:501:doc:0',
    text: 'The train arrived. I took the bus. A train. A bus. '.repeat(8),
    profile: { density: 30, min: 'N5', max: 'N5', kinds: ['word'], topics: ['Travel', 'Culture'], limit: 1 },
  }
  const stale = await ask(paragraph)
  const plan = await ask(paragraph)
  assert(plan.words.length > 1 && plan.words.every((w) => w.level === 'N5'))
  await acknowledge(paragraph.unit, stale)
  const explain = { type: 'action', unit: paragraph.unit, key: plan.words[0].key, command: 'explain' }
  assert((await ask(explain)).error)
  const placed = plan.words.slice(0, 1)
  await acknowledge(paragraph.unit, plan, placed)
  assert((await ask({ ...explain, key: plan.words[1].key })).error)
  assert.equal((await ask(explain)).error, undefined)
  assert.deepEqual((await ask(paragraph)).words, placed)
  // Identical text at another ordinal has an independent counter.
  const twin = { ...paragraph, unit: '42:501:doc:1' }
  assert((await ask(twin)).words.length > 1)
  const override = (profile) => ask({ ...paragraph, profile: { ...paragraph.profile, ...profile } })
  assert.deepEqual((await override({ limit: 0 })).words, plan.words)
  assert.deepEqual((await override({ limit: 25 })).words, plan.words)
  assert.deepEqual((await override({ kinds: ['clause'] })).words, [])
  assert.deepEqual((await override({ min: 'N1', max: 'N1' })).words, [])
  assert.deepEqual((await ask(paragraph)).words, placed)
  const discard = (revoked) =>
    page.evaluate((revoked) => window.deliver({ type: 'discard', revoked }), revoked)
  await discard(['8:901:'])
  assert.deepEqual((await ask(paragraph)).words, placed)
  await discard(['42:501:'])
  const reopened = await ask(paragraph)
  assert(reopened.words.length > 1)
  await acknowledge(paragraph.unit, reopened)
  // The first strip's correction must never log a lookup.
  const beforeCorrection = await state()
  assert.equal((await ask({ ...explain, command: 'reject', text: paragraph.text })).error, undefined)
  assert.deepEqual(await state(), beforeCorrection)
  assert(!(await ask(paragraph)).words.some((w) => w.key === explain.key))
  await change({ eraseRevision: Date.now(), history: {}, easy: {} })
  assert((await ask(explain)).error)
  assert.deepEqual((await ask(paragraph)).words, plan.words)
  assert.deepEqual((await state()).history, {})

  const chinese = {
    type: 'analyze',
    unit: 'profile-1',
    text: '趕上了！'.repeat(12),
    profile: { density: 30 },
  }
  const detected = await ask(chinese)
  assert(detected.words.some((w) => w.ja === '間に合った' && w.meaning.includes('趕上')))
  const forced = await ask({ ...chinese, profile: { ...chinese.profile, language: 'en' } })
  assert.deepEqual(forced.words, [])
  await change({ autoLanguage: false })
  assert.deepEqual((await ask(chinese)).words, [])
  const zh = await ask({ ...chinese, profile: { ...chinese.profile, language: 'zh' } })
  assert(zh.words.some((w) => w.ja === '間に合った'))
  assert.equal((await state()).language, 'en')
  const timing = zh.words.find((w) => w.ja === '間に合った')
  assert.equal(timing.contrast.forms.length, 3)
  assert.equal(timing.contrast.forms[1].meaning, '追上了前面的人')
  const tool = (command) =>
    ask({ type: 'action', unit: 'profile-1', key: timing.key, command, text: 'Never speak this source.' })
  assert.ok((await tool('save')).error)
  assert.ok((await tool('listen')).error)
  await acknowledge('profile-1', zh)
  const originalCount = (await state()).history
  await page.evaluate(() => {
    const local = { lang: 'ja-JP', localService: true }
    const cloud = { lang: 'ja-JP', localService: false }
    const calls = (window.audio = [])
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => (window.offlineVoice ? [cloud, local] : [cloud]),
        speak(item) {
          calls.push([item.text, item.rate, item.voice === local])
        },
        cancel() {
          calls.push('stop')
        },
      },
    })
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class {
        constructor(text) {
          this.text = text
        }
      },
    })
  })
  assert.match((await tool('listen')).error, /Japanese voice/)
  await page.evaluate(() => {
    window.offlineVoice = true
  })
  assert.equal((await tool('slow')).speed, 0.75)
  await tool('listen')
  assert.deepEqual((await state()).history, originalCount)
  await tool('example')
  await page.evaluate(() => window.deliver({ type: 'silence' }))
  assert.deepEqual(await page.evaluate(() => window.audio), [
    ['まにあった', 0.75, true],
    'stop',
    [timing.example, 0.75, true],
    'stop',
  ])
  await tool('save')
  await tool('save')
  assert.deepEqual((await state()).forms['in-time'], ['間に合った'])
  assert.deepEqual((await state()).history, originalCount)
  const saved = await state()
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('quota')
    }
  })
  const failure = await ask({ type: 'action', unit: 'profile-1', key: zh.words[0].key, command: 'master' })
  assert.match(failure.error, /Could not save/)
  assert.deepEqual(await state(), saved)
  await page.reload()
  await page.waitForFunction(() => window.requests.some((q) => q.type === 'status' && !q.paused))
  await change({ paused: true })
  assert.deepEqual(await words(), [])
  await change({ paused: false })
  assert((await words()).length > 0)
  assert.ok(!JSON.stringify(await state()).includes('My friend took'))
  await verifyQwen(page, ask, button)
  await verifyJobs(page, ask, change, acknowledge)
  assert.deepEqual(errors, [])
  console.log(
    'PASS — desktop bridge, app picker, Chinese selection, local speech, comparisons, saved forms, profiles, stale placements, per-paragraph caps, undo, correction, erasure, revocation, pause, resume and offline behavior',
  )
} finally {
  await browser.close()
}
