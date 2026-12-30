// Test the unmodified unpacked MV3 build in a fresh, disposable Chromium profile.
// No other extensions, personal profile, host files or external sites are needed.
import { chromium } from 'playwright'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const dir = resolve(process.argv[2] || 'dist-extension')
const executablePath =
  process.env.CHROMIUM_PATH ||
  (existsSync(chromium.executablePath()) ? chromium.executablePath() : '/usr/bin/chromium')
const headed = process.env.HEADED === '1'
const origin = 'http://127.0.0.1/*'
const address = 'http://127.0.0.1/reading'
const text = 'The train reached the station after coffee. The bus left the school. '.repeat(10)

async function until(check, description) {
  for (let i = 0; i < 60; i++) {
    const value = await check()
    if (value) return value
    await delay(100)
  }
  assert.fail('Timed out waiting for ' + description)
}

test('installed MV3 extension, persistent settings, automatic reading, correction and grant removal', async (t) => {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
  assert.equal(manifest.manifest_version, 3)
  // An empty user-data path asks Playwright to create and clean up a brand-new
  // profile. The extension installation API is available only over its CDP pipe.
  const context = await chromium.launchPersistentContext('', {
    executablePath,
    channel: 'chromium',
    headless: !headed,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging', '--disable-background-networking'],
  })
  t.after(() => context.close())
  context.setDefaultTimeout(6000)
  await context.route(/^https?:/i, (route) =>
    route.request().url() === address
      ? route.fulfill({
          contentType: 'text/html',
          body:
            '<!doctype html><meta charset="utf-8"><style>p{font:22px/1.8 system-ui;width:700px}</style><article><p>' +
            text +
            '</p></article>',
        })
      : route.abort(),
  )
  const cdp = await context.browser().newBrowserCDPSession()
  let id
  try {
    ;({ id } = await cdp.send('Extensions.loadUnpacked', { path: dir }))
  } catch (error) {
    if (/disabled by the administrator|Extensions.loadUnpacked.*wasn.t found/i.test(error.message))
      return t.skip('This Chromium cannot install unpacked extensions. ' + error.message)
    throw error
  }
  const options = await context.newPage()
  await options.goto('chrome-extension://' + id + '/' + manifest.options_page)
  assert.equal(await options.evaluate(() => chrome.runtime.getManifest().version), manifest.version)
  await options.getByRole('button', { name: 'Settings', exact: true }).first().click()
  await options.getByLabel('Replacement density').press('End')
  const state = () => options.evaluate(async () => (await chrome.storage.local.get('yomu-v1'))['yomu-v1'])
  await until(async () => (await state())?.prefs.density === 30, 'extension storage write')
  await options.reload()
  await options.getByRole('button', { name: 'Settings', exact: true }).first().click()
  assert.equal(await options.getByLabel('Replacement density').inputValue(), '30')
  await options.getByRole('button', { name: 'Apps & sites' }).click()
  await options.getByText('Browser content', { exact: true }).waitFor()

  const granted = () =>
    options.evaluate((origin) => chrome.permissions.contains({ origins: [origin] }), origin)
  assert.equal(await granted(), false)
  if (headed) t.diagnostic('Approve the temporary 127.0.0.1 permission in Chromium when prompted.')
  const accepted = await options.evaluate(
    ([origin, timeout]) =>
      Promise.race([
        chrome.permissions.request({ origins: [origin] }),
        new Promise((resolve) => setTimeout(() => resolve(null), timeout)),
      ]),
    [origin, headed ? 60000 : 4000],
  )
  if (!headed && accepted !== true)
    return t.skip(
      'Chromium needs an interactive site grant. Run HEADED=1 node extension/installed.mjs on a desktop and approve 127.0.0.1.',
    )
  assert.equal(accepted, true, 'Expected an approved loopback-only site grant')
  assert.equal(await granted(), true)

  const page = await context.newPage()
  const protocol = await context.newCDPSession(page)
  await protocol.send('Accessibility.enable')
  // The real content script has a closed shadow root. Observe its accessibility
  // tree and use keyboard controls without patching the host or the extension.
  const buttons = async () =>
    (await protocol.send('Accessibility.getFullAXTree')).nodes
      .filter((node) => node.role?.value === 'button')
      .map((node) => node.name?.value ?? '')
  const markers = async () =>
    (await buttons()).filter((name) => name.includes('Toggle and show actions')).length
  await page.goto(address)
  assert.equal(await markers(), 0)
  const response = await options.evaluate(() =>
    chrome.runtime.sendMessage({
      type: 'site',
      host: '127.0.0.1',
      status: 'enabled',
      auto: true,
    }),
  )
  assert.equal(response.state.mode, 'automatic')
  const registered = () =>
    options.evaluate(
      async (origin) =>
        (await chrome.scripting.getRegisteredContentScripts()).some((script) =>
          script.matches.includes(origin),
        ),
      origin,
    )
  await until(registered, 'MV3 dynamic content-script registration')
  await page.bringToFront()
  await page.reload()
  const count = await until(markers, 'automatic markers on loopback')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await until(async () => (await buttons()).includes('Doesn’t fit here'), 'first-action correction')
  await page.keyboard.press('Tab') // Explain
  await page.keyboard.press('Tab') // Doesn’t fit here
  await page.keyboard.press('Enter')
  await until(
    async () => (await markers()) < count && (await buttons()).includes('Hold for originals'),
    'restored source',
  )
  assert.deepEqual((await state()).history, {})
  assert.equal(await page.locator('article p').textContent(), text)
  assert.equal(
    await options.evaluate((origin) => chrome.permissions.remove({ origins: [origin] }), origin),
    true,
  )
  await until(async () => !(await registered()), 'script removal after permission revocation')
  await until(async () => !(await markers()), 'overlay removal after permission revocation')
  assert.equal(await granted(), false)
  assert.equal(JSON.stringify(await state()).includes('The train reached'), false)
})
