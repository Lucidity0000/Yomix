// Exercise both generated bundles with an in-memory Chrome messaging/storage
// fixture. No extensions are installed and no network traffic is required.
import { chromium } from 'playwright'
import { checkOffscreen } from './offscreen-smoke.mjs'
import { checkCards, checkLanguages } from './cards-smoke.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { existsSync } from 'node:fs'

const dir = process.argv[2] || 'dist-extension'
const chromiumPath =
  process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
const browser = await chromium.launch({ executablePath: chromiumPath })
try {
  await checkOffscreen(browser, dir)
  const page = await browser.newPage()
  page.setDefaultTimeout(2500)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  const original = 'The train left the station after coffee. I made it in time. '.repeat(6)
  await page.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body:
        '<!doctype html><meta charset="utf-8"><style>p{font:22px/1.8 system-ui;width:700px}</style>' +
        '<article><p>' +
        original +
        '</p><p contenteditable>' +
        original +
        '</p><p hidden>' +
        original +
        '</p></article>' +
        '<p id="zh">趕上了</p>',
    }),
  )
  await page.addInitScript(() => {
    // Expose the fixture shadow root for assertions in this document only.
    const attach = Element.prototype.attachShadow
    Element.prototype.attachShadow = function () {
      return attach.call(this, { mode: 'open' })
    }
    const messages = [],
      changes = []
    const local = {}
    const noop = { addListener() {} }
    window.granted = true
    window.modelRequests = []
    window.voiceRequests = []
    window.stopped = []
    window.modelHost = null
    window.supply = Object.assign(new EventTarget(), { charging: true, level: 0.1 })
    Object.defineProperty(navigator, 'getBattery', { value: async () => supply })
    Object.assign(window.chrome, {
      runtime: {
        id: 'test',
        getURL: (path) => 'chrome-extension://test/' + path,
        onMessage: {
          addListener(listener) {
            messages.push(listener)
          },
        },
        onInstalled: noop,
        onStartup: noop,
        sendMessage: async (data) => {
          if (data.type === 'localVoice' || data.type === 'localQuiet') {
            voiceRequests.push(data)
            return false
          }
          if (data.type === 'local') return new Promise((resolve) => modelRequests.push({ data, resolve }))
          if (data.type === 'stop') {
            stopped.push(data.id)
            return
          }
          if (data.type === 'release') return
          return new Promise((resolve) =>
            messages[0](
              data,
              {
                id: 'test',
                url: location.href,
                frameId: 0,
                documentId: 'document-1',
                tab: { id: 1, incognito: false },
              },
              resolve,
            ),
          )
        },
      },
      offscreen: {
        hasDocument: async () => !!modelHost,
        createDocument: async (config) => {
          if (modelHost) throw new Error('Offscreen document already exists')
          window.modelHost = config
        },
      },
      extension: { inIncognitoContext: false },
      permissions: {
        getAll: async () => ({ origins: granted ? ['http://localhost/*'] : [] }),
        onAdded: noop,
        onRemoved: {
          addListener(fn) {
            window.permissionRemoved = fn
          },
        },
      },
      tabs: {
        query: async ({ active }) => (active ? [{ id: 1 }] : []),
        sendMessage: async (_id, message) => requestOverlay(message),
      },
      scripting: {
        getRegisteredContentScripts: async () => window.scripts || [],
        registerContentScripts: async (scripts) => {
          window.scripts = scripts
        },
        updateContentScripts: async (scripts) => {
          window.scripts = scripts
        },
        unregisterContentScripts: async () => {
          window.scripts = []
        },
      },
      storage: {
        onChanged: {
          addListener(fn) {
            changes.push(fn)
          },
        },
        local: {
          get: async () => structuredClone(local),
          async set(values) {
            if (window.fullStore && values.grantChanged) throw new Error('Storage quota exceeded')
            const delta = {}
            for (const [key, value] of Object.entries(values)) {
              delta[key] = { oldValue: local[key], newValue: value }
              local[key] = structuredClone(value)
            }
            for (const fn of changes) fn(structuredClone(delta), 'local')
          },
        },
      },
    })
    window.settings = (data) =>
      new Promise((resolve) =>
        messages[0](data, { id: 'test', url: 'chrome-extension://test/popup.html' }, resolve),
      )
    window.requestOverlay = (request) =>
      new Promise((resolve) => messages[1](request, { id: 'test' }, resolve))
    window.readSelection = (selector) => {
      const selection = getSelection()
      selection.selectAllChildren(document.querySelector(selector))
      return new Promise((resolve) => messages[1]({ manual: true }, { id: 'test' }, resolve))
    }
    window.state = () => structuredClone(local['yomu-v1'])
  })
  async function freshDocument() {
    await page.goto('http://localhost/reading')
    await page.addScriptTag({ path: join(dir, 'worker.js') })
    await page.addScriptTag({ path: join(dir, 'content.js') })
    assert.ok((await page.evaluate(() => readSelection('[contenteditable]'))).error)
    await page.evaluate(() => settings({ type: 'language', lang: 'zh' }))
  }
  await freshDocument()
  await page.evaluate(async () => {
    const counter = document.createElement('div')
    counter.style.whiteSpace = 'pre'
    counter.id = 'counter'
    counter.textContent = '0'
    document.body.prepend(counter)
    await settings({ type: 'language', lang: 'en' })
    await settings({ type: 'site', host: 'localhost', status: 'enabled', auto: true })
  })
  const marker = page.locator('.marker').first()
  await marker.waitFor()
  await marker.press('Enter')
  await page.getByRole('button', { name: 'Explain', exact: true }).click()
  const pinned = await page.locator('.card').elementHandle()
  await page.evaluate(async () => {
    const clock = document.createElement('span')
    clock.id = 'ticker'
    clock.hidden = true
    document.querySelector('article p').append(clock)
    for (let i = 0; i < 6; i++) {
      clock.textContent = String(i)
      document.querySelector('#counter').textContent = String(i)
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
  })
  assert.equal(await pinned.evaluate((card) => card.isConnected), true)
  assert.ok(await marker.isVisible())
  // An otherwise unrelated text change that moves the article must tear
  // down the card. A rescan should preserve this occurrence's toggle.
  await page.evaluate(() => {
    document.querySelector('#counter').textContent = 'one\ntwo'
  })
  assert.equal(await pinned.evaluate((card) => card.isConnected), false)
  await marker.waitFor()
  assert.equal(await marker.innerText(), await marker.getAttribute('data-source'))
  await marker.press('Enter')
  await page.locator('.card').waitFor()
  // Hidden fields can still signal a sensitive page. A hidden timer must
  // never hide a permission or protection change from the observer.
  await page.evaluate(() => {
    const field = document.createElement('input')
    field.type = 'password'
    document.querySelector('#ticker').append(field)
  })
  await marker.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.card').count(), 0)
  await page.evaluate(() => document.querySelector('#ticker').remove())
  await marker.waitFor()
  await page.evaluate((text) => {
    document.querySelector('article p').textContent = 'In 2024, ' + text
  }, original)
  await marker.waitFor()
  assert.deepEqual(await page.evaluate(() => readSelection('article p')), {})
  await page.locator('.reader').waitFor()
  await page.keyboard.press('Escape')
  await page.evaluate((text) => {
    document.querySelector('article p').textContent = 'PIN: 2024. ' + text
  }, original)
  await marker.waitFor({ state: 'hidden' })
  assert.match((await page.evaluate(() => readSelection('article p'))).error, /Skipped for privacy/)
  console.log('PASS — hidden ticker stability, protected fields, prose years and PINs')
  await freshDocument()
  await page.evaluate(() => {
    window.visibility = (hidden) => {
      Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    }
    const send = chrome.runtime.sendMessage
    window.hiddenRequests = 0
    chrome.runtime.sendMessage = (request) => {
      if (document.hidden && request.type === 'grant') window.hiddenRequests++
      return send(request)
    }
  })
  assert.deepEqual(await page.evaluate(() => readSelection('#zh')), {})
  const selected = page.locator('.token').first()
  await selected.click()
  assert.equal(await selected.innerText(), '趕上了')
  await page.evaluate(async () => {
    visibility(true)
    const profile = state()
    profile.history.train = { count: 1, posts: 1, last: 1, due: 2 }
    await chrome.storage.local.set({ 'yomu-v1': profile })
  })
  assert.equal(await selected.count(), 0)
  await page.evaluate(() => visibility(false))
  await selected.waitFor()
  assert.equal(await selected.innerText(), '趕上了')
  await page.evaluate(async () => {
    visibility(true)
    await chrome.storage.local.set({ 'yomu-v1': { ...state(), eraseRevision: 1, history: {} } })
    visibility(false)
    await requestOverlay({})
  })
  assert.equal(await page.locator('.reader').count(), 0)
  await page.evaluate(async () => {
    getSelection().removeAllRanges()
    await settings({ type: 'language', lang: 'en' })
    await settings({ type: 'site', host: 'localhost', status: 'enabled', auto: true })
  })
  await marker.waitFor()
  await page.evaluate(async () => {
    visibility(true)
    await settings({ type: 'pause', paused: true })
    visibility(false)
    await requestOverlay({})
  })
  assert.equal(await marker.count(), 0)
  await page.evaluate(() => settings({ type: 'pause', paused: false }))
  await marker.waitFor()
  await page.evaluate(async () => {
    visibility(true)
    granted = false
    await chrome.storage.local.set({ grantChanged: 1 })
    visibility(false)
    await requestOverlay({})
  })
  assert.equal(await marker.count(), 0)
  assert.equal(await page.evaluate(() => hiddenRequests), 0)
  console.log('PASS — hidden tabs preserve toggles and recheck erasure, pause and site access on return')
  await freshDocument()
  await checkLanguages(page)
  await freshDocument()
  await checkCards(page)
  await freshDocument()
  assert.deepEqual(await page.evaluate(() => readSelection('#zh')), {})
  const term = page.locator('.token').first()
  await term.waitFor()
  assert.equal(await term.innerText(), '間に合った')
  await term.click()
  assert.equal(await term.innerText(), '趕上了')
  await term.click()
  assert.equal(await term.innerText(), '間に合った')
  assert.deepEqual(await page.evaluate(() => state().history), {})
  await page.getByRole('button', { name: 'Explain' }).click()
  assert.match(await page.locator('.card').innerText(), /まにあった/)
  if (process.argv.includes('--capture')) await page.screenshot({ path: 'artifacts/selection.png' })
  assert.match(await page.locator('.reader small').innerText(), /^1 /)
  await page.getByRole('button', { name: 'Too easy' }).click()
  await page.getByRole('button', { name: 'Undo' }).waitFor()
  await term.waitFor({ state: 'hidden' })
  assert.ok(await page.evaluate(() => state().easy['in-time']))
  await page.getByRole('button', { name: 'Undo' }).click()
  await term.waitFor()
  assert.match(await page.locator('.reader small').innerText(), /^1 /)
  assert.deepEqual(await page.evaluate(() => state().easy), {})
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    getSelection().removeAllRanges()
    await settings({ type: 'language', lang: 'en' })
    await settings({ type: 'site', host: 'localhost', status: 'enabled', auto: true })
  })
  await page.locator('.marker').first().waitFor()
  assert.deepEqual(await page.evaluate(() => scripts[0].matches), ['http://localhost/*'])
  assert.equal(await page.locator('article p').first().innerText(), original.trim())
  if (process.argv.includes('--capture')) await page.screenshot({ path: 'artifacts/markers.png' })
  const mark = page.locator('.marker').first()
  const box = await mark.boundingBox()
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  const source = await mark.getAttribute('data-source')
  await page.mouse.click(x, y)
  assert.equal(await mark.innerText(), source)
  await page.keyboard.press('Escape')
  await page.mouse.click(x, y)
  await page.keyboard.press('Escape')
  assert.notEqual(await mark.innerText(), source)
  await page.keyboard.down('Alt')
  assert.equal(await mark.innerText(), source)
  await page.keyboard.up('Alt')
  assert.notEqual(await mark.innerText(), source)
  await page.mouse.move(1, 1)
  await page.mouse.move(x, y)
  // Playwright's waitFor uses a growing polling interval which can add
  // hundreds of ms to a 900 ms hover. Synchronize to the first painted frame.
  await mark.evaluate(
    (el) =>
      new Promise((resolve) => {
        const painted = () =>
          el.getRootNode().querySelector('.card') ? resolve() : requestAnimationFrame(painted)
        painted()
      }),
  )
  await page.waitForTimeout(900)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(200)
  assert.equal(await page.evaluate(() => Object.keys(state().history).length), 1)
  await page.mouse.move(x, y)
  await page.locator('.card').waitFor()
  await page.waitForFunction(() => Object.keys(state().history).length > 1)
  await page.evaluate(() => {
    document.querySelector('article p').textContent = 'No matches.'
  })
  await mark.waitFor({ state: 'hidden' })
  await page.waitForTimeout(250)
  assert.equal(await page.locator('.marker').count(), 0)
  await page.evaluate((text) => {
    document.querySelector('article p').innerHTML = text.replace('station', '<em>station</em>')
  }, original)
  await mark.waitFor()
  await page.evaluate(() => {
    const secret = document.createElement('input')
    secret.type = 'password'
    document.body.append(secret)
  })
  await mark.waitFor({ state: 'hidden' })
  assert.ok((await page.evaluate(() => readSelection('#zh'))).error)
  await page.evaluate(() => document.querySelector('input').remove())
  await mark.waitFor()
  await page.evaluate(() => settings({ type: 'pause', paused: true }))
  await mark.waitFor({ state: 'hidden' })
  await page.evaluate(() => settings({ type: 'pause', paused: false }))
  await mark.waitFor()
  await page.evaluate(async () => {
    const value = state()
    value.prefs.limit = 1
    value.prefs.density = 30
    await chrome.storage.local.set({ 'yomu-v1': value })
    const long = document.createElement('div')
    long.id = 'long'
    long.textContent = 'The train reached the station after coffee. '.repeat(90)
    document.body.append(long)
  })
  assert.deepEqual(await page.evaluate(() => readSelection('#long')), {})
  await page.locator('.reader .token').first().waitFor()
  const shown = await page.locator('.reader .token').count()
  await page.locator('.reader .token').first().focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  assert.match(await page.locator('.reader small').innerText(), /^1 \/ 1/)
  await page.locator('.reader p').evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await page.waitForTimeout(150)
  assert.equal(await page.locator('.reader .token').count(), shown)
  await page.evaluate(async () => {
    const value = state()
    value.prefs.limit = null
    await chrome.storage.local.set({ 'yomu-v1': value })
  })
  await page.locator('.reader .token').first().waitFor()
  assert.ok(await page.locator('.reader p').evaluate((p) => p.scrollTop > 0))
  // A reader running in another tab can erase learning while an explanation
  // or Undo offer is open. The active post should start over immediately.
  await page.evaluate(async () => {
    window.update = async (edit) => {
      const value = structuredClone(state())
      edit(value)
      await chrome.storage.local.set({ 'yomu-v1': value })
    }
    window.erase = () =>
      update((value) => {
        value.eraseRevision = (value.eraseRevision || 0) + 1
        value.history = {}
        value.easy = {}
      })
    await erase()
  })
  await page.getByText(/^0 \/ ∞ unfamiliar sentences/).waitFor()
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    getSelection().removeAllRanges()
    await settings({ type: 'language', lang: 'zh' })
    await update((s) => {
      s.reverse = true
      s.history = { 'in-time': { count: 1, due: 0, posts: 1, last: 1 } }
    })
  })
  assert.deepEqual(await page.evaluate(() => readSelection('#zh')), {})
  await term.waitFor()
  assert.equal(await term.innerText(), '趕上了')
  await term.hover()
  await page.waitForTimeout(1350)
  assert.equal(await page.locator('.card').count(), 0)
  await term.click()
  assert.equal(await term.innerText(), '間に合った')
  await page.getByRole('button', { name: 'Doesn’t fit here' }).click()
  await term.waitFor({ state: 'hidden' })
  assert.equal(await page.evaluate(() => state().history['in-time'].count), 1)
  await page.evaluate(() => erase())
  await term.waitFor()
  assert.equal(await term.innerText(), '間に合った')
  await term.click()
  await page.getByRole('button', { name: 'Too easy' }).click()
  await page.getByRole('button', { name: 'Undo' }).waitFor()
  await page.evaluate(() => erase())
  await page.getByRole('button', { name: 'Undo' }).waitFor({ state: 'hidden' })
  await term.waitFor()
  await page.keyboard.press('Escape')

  // A clipped first fragment must not reroll the remaining expression marks
  // or reset a source toggle. A repeated explanation stays in the same post.
  await page.evaluate(async () => {
    getSelection().removeAllRanges()
    document.querySelector('#long').remove()
    document.body.style.minHeight = '2500px'
    const start = document.createElement('span'),
      tail = document.createElement('span')
    start.textContent = 'The train left the station after coffee. A book and a tree.'
    tail.textContent =
      'A bus. A ticket. A coffee. A train. A station. A coffee. A bus. A cat. A school. A friend. A house. A tree. A bicycle. A cup. A dog.'
    start.style.display = tail.style.display = 'block'
    document.querySelector('article p').replaceChildren(start, tail)
    await update((s) => {
      s.prefs.limit = 2
      s.reverse = false
    })
    await settings({ type: 'language', lang: 'en' })
  })
  const markers = page.locator('.marker')
  const dump = () =>
    markers.evaluateAll((ms) =>
      ms.map((m) => [m.dataset.source, m.textContent, m.getBoundingClientRect().top + scrollY]),
    )
  const toggleLast = async () => {
    const rect = await markers.last().boundingBox()
    await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2)
  }
  const explainLast = async () => {
    await page.getByRole('button', { name: 'Explain' }).click()
    await page.keyboard.press('Escape')
    await page.mouse.move(1, 1)
  }
  const scroll = async (y) => {
    await page.evaluate((y) => scrollTo(0, y), y)
    await page.waitForTimeout(550)
  }
  await mark.waitFor()
  await page.waitForTimeout(350)
  const originalMarks = await dump()
  await toggleLast()
  await explainLast()
  const revealed = await dump()
  assert.notDeepEqual(originalMarks, revealed)
  const [partial, tailTop] = await page.evaluate(() =>
    Array.from(document.querySelectorAll('article p span'), (el, i) => el.offsetTop + (i ? 0 : 15)),
  )
  await scroll(partial)
  const tailMarks = revealed.filter(([, , y]) => y >= tailTop)
  assert.ok(tailMarks.length)
  assert.deepEqual(await dump(), tailMarks)
  await scroll(0)
  assert.deepEqual(await dump(), revealed)
  await scroll(partial)
  await toggleLast()
  await explainLast()
  await page.waitForFunction(() => Object.values(state().history)[0]?.count === 2)
  assert.equal(await page.evaluate(() => Object.values(state().history)[0].posts), 1)
  // A second paragraph in this article still has a slot, because the two
  // lookups refer to one sentence. Lowering the cap prevents new placements.
  await page.evaluate(() => {
    const extra = document.createElement('p')
    extra.style.marginTop = '850px'
    extra.textContent = 'The train reached the station after coffee. '.repeat(6)
    document.querySelector('article').append(extra)
  })
  await scroll(850)
  await mark.waitFor()
  const visible = await dump()
  await page.evaluate(() =>
    update((s) => {
      s.prefs.limit = 1
    }),
  )
  await mark.waitFor()
  assert.deepEqual(await dump(), visible)
  await page.evaluate(() => {
    const extra = document.createElement('p')
    extra.textContent = 'The train reached the station after coffee. '.repeat(6)
    document.querySelector('article').append(extra)
  })
  await page.waitForTimeout(500)
  assert.deepEqual(await dump(), visible)

  // Measure first, then retrieve only visible characters, even if the node
  // is several screens tall. Track direct reads on the external page node.
  await page.evaluate(async () => {
    scrollTo(0, 0)
    const p = document.querySelector('article p')
    p.textContent = 'The train reached the station after coffee. '.repeat(100)
    const node = p.firstChild
    window.reads = []
    const native = node.substringData
    node.substringData = function (start, count) {
      reads.push([start, count, node.length])
      return native.call(this, start, count)
    }
    for (const property of ['data', 'textContent', 'nodeValue'])
      Object.defineProperty(node, property, {
        get() {
          throw new Error('Attempted full node read')
        },
      })
    await update((s) => {
      s.prefs.limit = null
    })
  })
  await mark.waitFor()
  await page.waitForTimeout(400)
  assert.ok(
    await page.evaluate(
      () => reads.length > 0 && reads.every(([start, count, size]) => start === 0 && count < size),
    ),
  )
  await toggleLast()
  await page.keyboard.press('Escape')
  await page.mouse.move(1, 1)
  const tall = await dump()
  await page.evaluate(() => {
    reads.length = 0
  })
  await scroll(800)
  await mark.waitFor()
  assert.ok(
    await page.evaluate(
      () => reads.length > 0 && reads.every(([start, count, size]) => start > 0 && count < size),
    ),
  )
  await scroll(0)
  assert.deepEqual(await dump(), tall)
  await page.evaluate(() => document.querySelector('article').setAttribute('data-private', 'true'))
  await mark.waitFor({ state: 'hidden' })
  await page.waitForTimeout(550)
  assert.equal(await markers.count(), 0)
  await page.evaluate(() => document.querySelector('article').removeAttribute('data-private'))
  await mark.waitFor()
  assert.deepEqual(await dump(), tall)
  // Lower the sampling rate for new text, retaining existing highlights.
  await page.evaluate(() => {
    supply.charging = false
    supply.dispatchEvent(new Event('chargingchange'))
  })
  await page.waitForTimeout(550)
  assert.deepEqual(await dump(), tall)
  await page.evaluate(() => {
    document.querySelector('article p').textContent = 'The train reached the station after coffee. '.repeat(
      100,
    )
  })
  await page.waitForTimeout(550)
  const reduced = await dump()
  assert.ok(reduced.length > 0 && reduced.length < tall.length)
  await page.evaluate(() => {
    supply.charging = true
    supply.dispatchEvent(new Event('chargingchange'))
  })
  await page.waitForTimeout(350)
  assert.deepEqual(await dump(), reduced)
  await page.evaluate(async () => {
    granted = false
    await chrome.storage.local.set({ grantChanged: 1 })
  })
  await mark.waitFor({ state: 'hidden' })
  await page.evaluate(async () => {
    granted = true
    await chrome.storage.local.set({ grantChanged: 2 })
  })
  await mark.waitFor()
  await page.evaluate(() => history.pushState({}, '', '/messages/42'))
  await mark.waitFor({ state: 'hidden' })
  assert.ok((await page.evaluate(() => readSelection('article p'))).error)
  await page.evaluate(() => history.pushState({}, '', '/reading'))
  await mark.waitFor()
  await page.evaluate(() => document.querySelector('article').setAttribute('data-sensitive', ''))
  await mark.waitFor({ state: 'hidden' })
  await page.evaluate(() => document.querySelector('article').removeAttribute('data-sensitive'))
  await mark.waitFor()
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })))
  await mark.waitFor({ state: 'hidden' })
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
  await mark.waitFor()
  // Explicit sections share a counter. A long article without sections
  // falls back to one counter per paragraph.
  for (const sectioned of [true, false]) {
    await page.evaluate(async (sectioned) => {
      getSelection().removeAllRanges()
      scrollTo(0, 0)
      const article = document.createElement('article')
      article.style.minHeight = '1800px'
      const first = document.createElement('p'),
        second = document.createElement('p')
      first.textContent = second.textContent = 'The train reached the station after coffee. '.repeat(6)
      second.style.marginTop = '850px'
      const group = sectioned ? article.appendChild(document.createElement('section')) : article
      group.append(first, second)
      document.querySelector('article').replaceWith(article)
      await update((s) => {
        s.prefs.limit = 1
      })
    }, sectioned)
    await mark.waitFor()
    await page.waitForTimeout(250)
    await toggleLast()
    await explainLast()
    await scroll(900)
    assert.equal((await dump()).length === 0, sectioned)
  }
  // The offscreen relay is opt-in. It receives one sentence at most, shares
  // identical requests, and cannot apply an old result to a changed screen.
  assert.equal(await page.evaluate(() => modelRequests.length), 0)
  await page.evaluate(async () => {
    scrollTo(0, 0)
    const p = document.createElement('p')
    p.textContent = 'I have a cat. '.repeat(24)
    document.querySelector('article').replaceChildren(p)
    window.clearCache = () =>
      update((s) => {
        s.overlayCacheRevision = (s.overlayCacheRevision || 0) + 1
      })
    await update((s) => {
      s.overlayModel = 'qwen'
      s.prefs.limit = null
    })
  })
  const request = async (n) => {
    await page.waitForFunction((n) => modelRequests.length === n, n)
    assert.equal(await markers.count(), 0)
  }
  const cancelled = async (i) => {
    await page.waitForFunction((i) => stopped.includes(modelRequests[i].data.id), i)
    await page.evaluate((i) => modelRequests[i].resolve('猫'), i) // maliciously late completion
  }
  await request(1)
  const sent = await page.evaluate(() => modelRequests[0].data)
  assert.equal(await page.evaluate(() => modelHost.url), 'offscreen.html')
  assert.equal(sent.ctx.source, 'cat')
  assert.equal(sent.ctx.sentence, 'I have a cat')
  assert.equal(sent.model, 'qwen')
  assert.equal(JSON.stringify(sent).includes('localhost'), false)
  await page.evaluate(() => modelRequests[0].resolve('猫'))
  await mark.waitFor()
  assert.ok((await markers.count()) > 1)
  assert.equal(await page.evaluate(() => modelRequests.length), 1)
  await page.evaluate(() => {
    chrome.offscreen.hasDocument = undefined
    chrome.runtime.getContexts = async ({ contextTypes, documentUrls }) => {
      if (
        contextTypes.includes('OFFSCREEN_DOCUMENT') &&
        documentUrls.includes(chrome.runtime.getURL(modelHost.url))
      )
        return [{}]
      return []
    }
    return clearCache()
  })
  await request(2)
  await page.evaluate(() => modelRequests[1].resolve('犬'))
  await page.waitForTimeout(450)
  assert.equal(await markers.count(), 0)
  await page.evaluate(() => {
    chrome.runtime.getContexts = undefined
    window.clients = {
      matchAll: async () => [
        { url: chrome.runtime.getURL('index.html') },
        { url: chrome.runtime.getURL(modelHost.url) },
      ],
    }
    return clearCache()
  })
  await request(3)
  await scroll(900)
  await cancelled(2)
  assert.equal(await markers.count(), 0)
  await scroll(0)
  await request(4)
  await page.evaluate(() => erase())
  await cancelled(3)
  await request(5)
  await page.evaluate(() => settings({ type: 'pause', paused: true }))
  await cancelled(4)
  assert.equal(await markers.count(), 0)
  await page.evaluate(() => settings({ type: 'pause', paused: false }))
  await request(6)
  await page.evaluate(() =>
    update((s) => {
      s.battery = 'on'
    }),
  )
  await cancelled(5)
  await mark.waitFor()
  assert.equal(await page.evaluate(() => modelRequests.length), 6)
  await page.evaluate(() =>
    update((s) => {
      s.battery = 'off'
    }),
  )
  await request(7)
  await page.evaluate(async () => {
    granted = false
    await chrome.storage.local.set({ grantChanged: 3 })
  })
  await cancelled(6)
  await page.waitForTimeout(350)
  assert.equal(await markers.count(), 0)
  assert.deepEqual(await page.evaluate(() => state().history), {})
  assert.equal(await page.evaluate(() => JSON.stringify(state()).includes('I have a cat')), false)
  await page.evaluate(async () => {
    granted = true
    await chrome.storage.local.set({ grantChanged: 4 })
  })
  await request(8)
  await page.evaluate(() => (document.querySelector('article p').textContent = 'No matches.'))
  await cancelled(7)
  await page.waitForTimeout(350)
  assert.equal(await markers.count(), 0)
  await page.evaluate(() =>
    update((s) => {
      s.overlayModel = null
    }),
  )
  await page.evaluate(() => settings({ type: 'site', host: 'localhost', status: 'excluded' }))
  assert.ok((await page.evaluate(() => readSelection('#zh'))).error)
  assert.deepEqual(await page.evaluate(() => scripts), [])
  assert.ok(!(await page.evaluate(() => JSON.stringify(state()))).includes('The train left'))
  const popup = await browser.newPage({ viewport: { width: 334, height: 454 } })
  popup.setDefaultTimeout(2500)
  popup.on('pageerror', (error) => errors.push(error.message))
  // Use the same worker paths from the content fixture for popup mutations.
  await popup.exposeFunction('changeSettings', (data) => page.evaluate((data) => settings(data), data))
  await popup.exposeFunction('readSettings', () => page.evaluate(() => state()))
  await popup.addInitScript(() => {
    Object.assign(window.chrome, {
      tabs: {
        query: async () => [{ id: 1, url: 'https://example.com/post' }],
        sendMessage: async () => ({ error: 'Fixture selection' }),
      },
      scripting: { executeScript: async () => {} },
      runtime: { sendMessage: window.changeSettings },
      storage: { local: { get: async () => ({ 'yomu-v1': await window.readSettings() }) } },
      permissions: {
        getAll: async () => ({ origins: [] }),
        request: async () => false,
      },
    })
  })
  await popup.route('**/*', (route) => {
    const file = new URL(route.request().url()).pathname.slice(1)
    if (!['popup.html', 'popup.css', 'popup.js', 'icon-192.png'].includes(file)) return route.abort()
    return route.fulfill({ path: join(dir, file) })
  })
  await popup.goto('http://localhost/popup.html')
  await popup.getByText('example.com').waitFor()
  if (process.argv.includes('--capture')) await popup.screenshot({ path: 'artifacts/popup.png' })
  await popup.locator('#language').selectOption('auto')
  await page.waitForFunction(() => state().autoLanguage)
  await popup.locator('#language').selectOption('zh')
  await page.waitForFunction(() => !state().autoLanguage && state().language === 'zh')
  await popup.getByText('Read selection').click()
  await popup.getByText('Fixture selection').waitFor()
  await popup.getByText('Enable automatic reading').click()
  await popup.getByText(/Permission declined/).waitFor()
  await popup.getByText('Pause here').click()
  await popup.getByText('Resume here').waitFor()
  assert.ok(await popup.locator('#read').isDisabled())
  await popup.getByText('Exclude site').click()
  await popup.getByText('Allow site').waitFor()
  assert.equal(await page.evaluate(() => state().sites['example.com'].status), 'excluded')
  assert.deepEqual(errors, [])
  console.log(
    'PASS — extension manual reading, automatic overlays, timing, undo, stable scrolling, visibility, limits, reverse prompts, correction, erase, battery, lifecycle, local model relay, cancellation, grants and site exclusions',
  )
} finally {
  await browser.close()
}
