// Exercise both generated bundles with an in-memory Chrome messaging/storage
// fixture. No extensions are installed and no network traffic is required.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { existsSync } from 'node:fs'

const dir = process.argv[2] || 'dist-extension'
const chromiumPath =
  process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
const browser = await chromium.launch({ executablePath: chromiumPath })
try {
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
  await page.goto('http://localhost/reading')
  await page.evaluate(() => {
    // Expose the fixture shadow root for assertions in this document only.
    const attach = Element.prototype.attachShadow
    Element.prototype.attachShadow = function () {
      return attach.call(this, { mode: 'open' })
    }
    const messages = [],
      changes = []
    const local = {}
    const noop = { addListener() {} }
    Object.assign(window.chrome, {
      runtime: {
        id: 'test',
        onMessage: {
          addListener(listener) {
            messages.push(listener)
          },
        },
        onInstalled: noop,
        onStartup: noop,
        sendMessage: async (data) =>
          new Promise((resolve) => messages[0](data, { id: 'test', url: location.href }, resolve)),
      },
      extension: { inIncognitoContext: false },
      permissions: {
        getAll: async () => ({ origins: ['http://localhost/*'] }),
        onAdded: noop,
        onRemoved: noop,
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
    window.readSelection = (selector) => {
      const selection = getSelection()
      selection.selectAllChildren(document.querySelector(selector))
      return new Promise((resolve) => messages[1]({ manual: true }, { id: 'test' }, resolve))
    }
    window.state = () => local['yomu-v1']
  })
  await page.addScriptTag({ path: join(dir, 'worker.js') })
  await page.addScriptTag({ path: join(dir, 'content.js') })
  assert.ok((await page.evaluate(() => readSelection('[contenteditable]'))).error)
  await page.evaluate(() => settings({ type: 'language', lang: 'zh' }))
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
    'PASS — extension manual reading, automatic overlays, timing, undo, stale text, site exclusions',
  )
} finally {
  await browser.close()
}
