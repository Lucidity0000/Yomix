// Integration checks for the real packaged bridge. A test WebView channel
// stands in for WPF. The optional Qwen test uses the complete reader as well.
import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { optionalFiles } from '../scripts/reader-assets.mjs'

export function verifyAssets() {
  const root = 'artifacts/windows/'
  const manifest = JSON.parse(readFileSync(root + 'reader.sha256.json', 'utf8'))
  assert.equal(manifest.version, '4.0.2')
  const required = ['bridge.js', 'index.html', 'yomu-extension.zip', ...optionalFiles]
  assert.deepEqual(Object.keys(manifest.files).sort(), required.sort())
  const native = readFileSync('windows/Reader.cs', 'utf8')
  for (const file of required)
    assert(native.includes('"' + file + '"'), 'Missing startup integrity check for ' + file)
  assert(!readFileSync(root + 'reader/index.html', 'utf8').includes('id="pack-'))
  for (const [file, hash] of Object.entries(manifest.files)) {
    const actual = createHash('sha256')
      .update(readFileSync(root + 'reader/' + file))
      .digest('hex')
    assert.equal(actual, hash, file)
  }
}
// Mirror the fixed WebView2 virtual host. Only allow verified packaged
// resources. A normal reading session must not preload the optional tools.
export async function openDesktop(page, errors) {
  verifyAssets()
  const origin = 'https://yomu.local/'
  const allowed = new Set(['index.html', 'bridge.js', ...optionalFiles])
  const requested = new Set()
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
    if (!address.startsWith(origin) || !allowed.has(file)) {
      errors.push(address)
      return route.abort()
    }
    requested.add(file)
    return route.fulfill({ path: 'artifacts/windows/reader/' + file })
  })
  await page.goto(origin + 'index.html')
  await page.waitForFunction(() => window.requests.some((q) => q.type === 'status' && !q.paused))
  assert.deepEqual(requested, new Set(['index.html', 'bridge.js']))
  return requested
}

const profile = { min: 'N5', max: 'N5', density: 30, kinds: ['word'], limit: 1 }
const text = 'A bus. '.repeat(12)
const request = (page, unit) => ({ type: 'analyze', page, unit, text, profile })
const view = (p, page, units = []) =>
  p.evaluate((data) => window.deliver(data), { type: 'viewport', page, units })
const completed = (p, page) =>
  p.waitForFunction((n) => window.requests.some((m) => m.type === 'checks' && m.page === n), page, {
    timeout: 100000,
  })
// Simulate the UIA pass separately from WPF's later "shown" acknowledgement.
const confirm = (wire, q, draft, keys) =>
  wire({
    type: 'placeable',
    page: q.page,
    placements: [{ unit: q.unit, analysis: draft.request, keys }],
  })
async function scan(wire, q) {
  const draft = await wire(q)
  if (!draft.candidates) return draft
  assert.deepEqual(draft.words, [])
  const result = await confirm(
    wire,
    q,
    draft,
    draft.candidates.map((w) => w.key),
  )
  const keys = new Set(result.approved.filter((item) => item.unit === q.unit).map((item) => item.key))
  return { ...draft, words: draft.candidates.filter((w) => keys.has(w.key)), pending: result.pending }
}

export async function verifyQwen(p, wire, button) {
  const ask = (q) => scan(wire, q)
  const file = process.env.YOMU_QWEN_FILE
  if (!file) {
    console.log('SKIP real model — supply YOMU_QWEN_FILE to exercise local Qwen inference.')
    return
  }
  // Invoke the same production importer for a tester-supplied local file.
  // Never press a download or terms button. Verify activation via the UI.
  const bundle = await build({
    entryPoints: ['src/ai/models.ts'],
    bundle: true,
    write: false,
    globalName: 'installer',
    minify: true,
  })
  await p.addScriptTag({ content: bundle.outputFiles[0].text })
  await p.evaluate(() => {
    const input = document.createElement('input')
    input.id = 'model-fixture'
    input.type = 'file'
    input.hidden = true
    document.body.appendChild(input)
  })
  await p.locator('#model-fixture').setInputFiles(resolve(file))
  await p.evaluate(async () => {
    const file = document.querySelector('#model-fixture').files[0]
    if (!(file instanceof File)) throw new Error('Missing Qwen GGUF file')
    await window.installer.install('qwen', file, AbortSignal.timeout(180000), () => {})
  })
  const model = 'Qwen 2.5 0.5B Instruct'
  const open = async () => {
    await p.reload()
    await button('Settings').click()
    await button('Translation & tutor').click()
    await button(model).waitFor()
  }
  await open()
  assert.equal(await button(model).getAttribute('aria-pressed'), 'false')
  await button(model).click()
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('yomu-v1')).overlayModel === 'qwen')
  await open()
  assert.equal(await button(model).getAttribute('aria-pressed'), 'true')
  const q = request(50, '71:28:qwen')
  await view(p, q.page, [q.unit])
  const before = await ask(q)
  assert.deepEqual(before.words, [])
  assert.equal(before.pending, 1)
  await completed(p, q.page)
  const after = await ask(q)
  assert.equal(after.pending, 0)
  assert(after.words.every((w) => w.ja === 'バス'))
  // Automated rejection is safe. Demand actual generated text even when
  // Qwen returns an alternate translation that the aligner cannot verify.
  if (!after.words.length) {
    const raw = await p.evaluate(() =>
      window.yomuLocalCheck(
        'qwen',
        { source: 'bus', sentence: 'A bus', register: 'neutral', target: { kind: 'word' } },
        AbortSignal.timeout(95000),
      ),
    )
    assert.match(raw, /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u)
    console.log('Qwen left this occurrence unchanged. A separate inference returned', JSON.stringify(raw))
  }
  await p
    .locator('.model')
    .filter({ hasText: model })
    .getByRole('button', { name: /Remove/ })
    .click()
  await button('Remove model').click()
  await button(model).waitFor({ state: 'hidden', timeout: 30000 })
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1')).overlayModel), null)
  console.log(
    'PASS — real offline Qwen import, opt-in, restart, checks, removal.',
    after.words.length,
    'approved markers',
  )
}

export async function verifyJobs(p, wire, change, acknowledge) {
  const ask = (q) => scan(wire, q)
  await p.evaluate(() => localStorage.clear())
  const tools = await build({
    entryPoints: ['src/desktop.ts'],
    bundle: true,
    write: false,
    globalName: 'yomuDesktopTools',
  })
  await p.route('https://yomu.local/tools.js', (route) =>
    route.fulfill({ contentType: 'text/javascript;charset=utf-8', body: tools.outputFiles[0].text }),
  )
  // Control timing and results without modifying the app's installed runner.
  await p.route('https://yomu.local/index.html', (route) =>
    route.fulfill({
      contentType: 'text/html;charset=utf-8',
      body: '<!doctype html><script defer src="./tools.js"></script><script defer src="./bridge.js"></script>',
    }),
  )
  await p.addInitScript(() => {
    window.calls = []
    window.yomuLocalCheck = (model, ctx, signal) =>
      new Promise((resolve) => {
        window.calls.push({ model, ctx, signal, resolve })
      })
  })
  await p.reload()
  await p.waitForFunction(() => window.requests.some((q) => q.type === 'status'))
  const settingsRead = await p.evaluate(
    ({ profile, text }) => {
      const key = 'yomu-v1'
      const history = Object.fromEntries(
        Array.from({ length: 5000 }, (_, i) => ['fixture-' + i, { count: 1, posts: 1, last: 1, due: 2 }]),
      )
      const raw = JSON.stringify({ history })
      const parse = JSON.parse
      let parses = 0
      try {
        localStorage.setItem(key, raw)
        JSON.parse = function (input, ...args) {
          if (input === raw) parses++
          return parse(input, ...args)
        }
        const units = ['one', 'two', 'three']
        window.deliver({ type: 'viewport', page: 0, units })
        for (const [i, unit] of units.entries()) {
          // Another writer may pause before the storage event has arrived.
          if (i === 2) localStorage.setItem(key, JSON.stringify({ paused: true }))
          window.deliver({ type: 'analyze', page: 0, request: -10 - i, unit, profile, text })
        }
        return {
          parses,
          counts: units.map((_, i) => window.requests.find((q) => q.request === -10 - i).words.length),
        }
      } finally {
        JSON.parse = parse
        localStorage.removeItem(key)
        window.dispatchEvent(new StorageEvent('storage', { key }))
      }
    },
    { profile, text },
  )
  assert.equal(settingsRead.parses, 1)
  assert.ok(settingsRead.counts[0] > 0 && settingsRead.counts[1] > 0)
  assert.equal(settingsRead.counts[2], 0)
  const protectedState = await p.evaluate(() => {
    const key = 'yomu-v1'
    const statuses = []
    for (const raw of ['[]', 'false', '']) {
      localStorage.setItem(key, raw)
      window.dispatchEvent(new StorageEvent('storage', { key }))
      statuses.push(window.requests.filter((q) => q.type === 'status').at(-1).paused)
    }
    localStorage.removeItem(key)
    window.dispatchEvent(new StorageEvent('storage', { key }))
    return statuses
  })
  assert.deepEqual(protectedState, [true, true, true])
  const unit = '42:11:first',
    twin = '42:11:second'
  const q = request(1, unit)
  const calls = () => p.evaluate(() => window.calls.length)
  const wait = (n) => p.waitForFunction((n) => !!window.calls[n], n)
  const finish = (n, answer) => p.evaluate(([n, answer]) => window.calls[n].resolve(answer), [n, answer])
  await view(p, 1, [unit, twin])
  assert((await ask(q)).words.length > 0)
  assert.equal(await calls(), 0)
  await change({ overlayModel: 'qwen' })
  assert.deepEqual((await ask({ ...q, page: 0 })).words, [])
  assert.deepEqual((await ask({ ...q, unit: 'not-in-view' })).words, [])
  assert.deepEqual((await ask(q)).words, [])
  assert.equal((await ask({ ...q, unit: twin })).pending, 1)
  await wait(0)
  assert.equal(await calls(), 1)
  assert.equal(await p.evaluate(() => window.calls[0].model), 'qwen')
  await view(p, 1, [unit])
  assert.equal(await p.evaluate(() => window.calls[0].signal.aborted), false)
  await finish(0, 'バス')
  await completed(p, 1)
  const approved = await ask(q)
  assert(approved.words.length > 0 && approved.words.every((w) => w.ja === 'バス'))
  await acknowledge(unit, approved)
  assert.equal(await calls(), 1)
  await change({ overlayCacheRevision: 1 })
  await view(p, 2, [unit])
  assert.equal((await ask(request(2, unit))).pending, 1)
  await wait(1)
  await finish(1, '電車')
  await completed(p, 2)
  const rejected = await ask(request(2, unit))
  assert.deepEqual(rejected.words, [])
  assert.equal(rejected.pending, 0)
  const low = await ask({ ...request(2, unit), battery: true })
  assert(low.words.length > 0 && low.pending === 0)
  assert.equal(await calls(), 2)
  assert.deepEqual(
    (await ask({ ...request(2, unit), profile: { ...profile, min: 'N1', max: 'N1' } })).words,
    [],
  )

  for (const [i, cancel] of [
    (n) => view(p, n + 1),
    () => change({ paused: true }),
    () => change({ overlayModel: null }),
    () => change({ overlayCacheRevision: 50 }),
    () => change({ eraseRevision: 1 }),
    () => change({ battery: 'on' }),
    () => p.evaluate(() => window.deliver({ type: 'discard', revoked: ['42:11:'] })),
  ].entries()) {
    const n = 10 + i * 2
    await change({ paused: false, battery: 'auto', overlayModel: 'qwen', overlayCacheRevision: n })
    await view(p, n, [unit])
    const index = await calls()
    const pending = await ask(request(n, unit))
    assert.equal(pending.pending, 1)
    await wait(index)
    await cancel(n)
    assert(await p.evaluate((i) => window.calls[i].signal.aborted, index))
    await finish(index, 'バス')
    assert(!(await p.evaluate((n) => window.requests.some((m) => m.type === 'checks' && m.page === n), n)))
  }

  // A late completion cannot override mastery, paragraph limits or revocation.
  await change({ paused: false, battery: 'auto', overlayModel: 'plamo', overlayCacheRevision: 90 })
  await view(p, 90, [unit])
  const sentence = {
    ...request(90, unit),
    text: Array.from({ length: 12 }, (_, i) => 'A bus near stop ' + i + '.').join(' '),
  }
  const index = await calls()
  assert((await ask(sentence)).pending > 1)
  await wait(index)
  assert.equal(await p.evaluate((i) => window.calls[i].model, index), 'plamo')
  await finish(index, 'バス')
  await completed(p, 90)
  const placed = await ask(sentence)
  assert.equal(placed.words.length, 1)
  await acknowledge(unit, placed)
  await wait(index + 1)
  assert.equal(
    (await ask({ type: 'action', page: 90, unit, key: placed.words[0].key, command: 'explain' })).error,
    undefined,
  )
  assert(await p.evaluate((i) => window.calls[i].signal.aborted, index + 1))
  assert.deepEqual((await ask(sentence)).words, placed.words)
  await change({ easy: { bus: { date: Date.now(), ja: 'バス' } } })
  assert.deepEqual((await ask(sentence)).words, [])
  // More than twelve different contexts are proposed. Only a single target
  // after all of them fits a verified UIA rectangle. The rest must never
  // consume the queue or become interactive, even if an old reply arrives.
  await change({ overlayCacheRevision: 99, overlayModel: 'qwen', easy: {} })
  const many = {
    ...request(99, '42:11:clip'),
    text: Array.from({ length: 70 }, (_, i) => 'A bus near stop ' + i + '.').join(' '),
  }
  await view(p, many.page, [many.unit])
  const baseline = await calls()
  const old = await wire(many)
  assert(old.candidates.length > 12 && old.pending === 0)
  await p.waitForTimeout(350)
  assert.equal(await calls(), baseline)
  const fresh = await wire(many)
  const target = fresh.candidates.at(-1)
  assert.equal((await confirm(wire, many, old, [target.key])).pending, 0)
  await acknowledge(many.unit, fresh, [target])
  assert(
    (await wire({ type: 'action', page: 99, unit: many.unit, key: target.key, command: 'explain' })).error,
  )
  const first = await confirm(wire, many, fresh, [target.key])
  assert.equal(first.pending, 1)
  assert.deepEqual(first.approved, [])
  await wait(baseline)
  const context = await p.evaluate((n) => window.calls[n].ctx.sentence, baseline)
  assert.equal(context, many.text.slice(target.start - 2).split('.')[0])
  const clipped = await wire(many)
  assert.equal((await confirm(wire, many, clipped, [])).pending, 0)
  assert(await p.evaluate((n) => window.calls[n].signal.aborted, baseline))
  await finish(baseline, 'バス')
  assert.equal(await calls(), baseline + 1)
  assert(!JSON.stringify(await p.evaluate(() => localStorage.getItem('yomu-v1'))).includes('A bus'))
  // Navigate through more than the recent paragraph budget. A still-visible
  // paragraph retains its actions, while a stale card cannot record a lookup.
  await change({ overlayModel: null })
  const live = request(100, 'live')
  const stale = request(100, 'stale')
  await view(p, 100, [live.unit, stale.unit])
  const one = await ask(live)
  const two = await ask(stale)
  await acknowledge(live.unit, one)
  await acknowledge(stale.unit, two)
  await p.evaluate(
    ({ profile, text }) => {
      for (let i = 0; i < 520; i++) {
        const page = 101 + i
        const unit = 'passage-' + i
        window.deliver({ type: 'viewport', page, units: ['live', unit] })
        window.deliver({ type: 'analyze', page, unit, text, profile, request: -page })
      }
    },
    { profile, text },
  )
  const action = (unit, key) => wire({ type: 'action', unit, key, command: 'explain' })
  assert.match((await action(stale.unit, two.words[0].key)).error, /changed/)
  assert.equal((await action(live.unit, one.words[0].key)).error, undefined)
  console.log(
    'PASS — UIA preflight, clipped and stale candidates, opt-in, shared checks, revalidation, rejection, limits, battery, cancellation, erase, cache clearing and revocation',
  )
}
