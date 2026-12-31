// Test the unmodified unpacked MV3 build in a fresh, disposable Chromium profile.
// No other extensions, personal profile, host files or external sites are needed.
import { chromium } from 'playwright'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { cp, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'

const dir = resolve(process.argv[2] || 'dist-extension')
const executablePath =
  process.env.CHROMIUM_PATH ||
  (existsSync(chromium.executablePath()) ? chromium.executablePath() : '/usr/bin/chromium')
const pregrant = process.env.TEST_LOOPBACK_HOST === '1'
const headed = process.env.HEADED === '1'
const origin = 'http://127.0.0.1/*'
const address = 'http://127.0.0.1/reading'
const text = 'The train reached the station after coffee. The bus left the school. '.repeat(10)

async function until(check, description, attempts = 60) {
  for (let i = 0; i < attempts; i++) {
    const value = await check()
    if (value) return value
    await delay(100)
  }
  assert.fail('Timed out waiting for ' + description)
}

test('unpacked MV3 extension and persistent reader settings', async (t) => {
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
  let path = dir
  t.after(async () => {
    await context.close()
    if (path !== dir) await rm(path, { recursive: true, force: true })
  })
  if (pregrant) {
    // CI-only staging. The distributed manifest keeps every website optional.
    assert.ok(!manifest.host_permissions)
    path = await mkdtemp(join(tmpdir(), 'yomu-mv3-loopback-'))
    await cp(dir, path, { recursive: true })
    await writeFile(join(path, 'manifest.json'), JSON.stringify({ ...manifest, host_permissions: [origin] }))
  }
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
    ;({ id } = await cdp.send('Extensions.loadUnpacked', { path }))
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

  // Runs even if headless Chromium cannot display the site-grant dialog.
  // Import through the real options page, use the actual MV3 offscreen origin,
  // and invoke the same bounded model path with a synthetic one-word context.
  let approved
  const controls = [
    ['train', 'The train will arrive soon', '電車'],
    ['cat', 'I have a cat', '猫'],
    ['dog', 'I have a dog', '犬'],
    ['book', 'I have a book', '本'],
    ['water', 'I drink water', '水'],
  ]
  if (process.env.MODEL_FILE)
    await t.test('offline Qwen in the installed extension', async () => {
      await options.getByRole('button', { name: 'Translation & tutor', exact: true }).click()
      const model = options.locator('.model').filter({ hasText: 'Qwen' })
      await model.getByText('Import GGUF').click()
      await options.getByRole('checkbox').check()
      await options.getByLabel('Local GGUF file').setInputFiles(process.env.MODEL_FILE)
      await model.getByText('Use model').waitFor({ timeout: 120000 })
      await options.getByRole('button', { name: /^Qwen 2.5/ }).click()
      await until(async () => (await state()).overlayModel === 'qwen', 'persisted automatic model')
      const worker = await until(
        () =>
          context
            .serviceWorkers()
            .find((worker) => worker.url() === 'chrome-extension://' + id + '/worker.js'),
        'MV3 background worker',
      )
      const result = await worker.evaluate(async (controls) => {
        await chrome.offscreen.createDocument({
          url: 'offscreen.html',
          reasons: Object.hasOwn(chrome.offscreen.Reason ?? {}, 'WORKERS') ? ['WORKERS', 'BLOBS'] : ['BLOBS'],
          justification: 'Test the installed offline model.',
        })
        try {
          const output = []
          for (const [source, sentence] of controls)
            output.push(
              await chrome.runtime.sendMessage({
                type: 'local',
                id: source,
                model: 'qwen',
                ctx: {
                  lang: 'en',
                  register: 'neutral',
                  source,
                  sentence,
                  target: { id: source, kind: 'word' },
                },
              }),
            )
          return output
        } finally {
          await chrome.offscreen.closeDocument()
        }
      }, controls)
      for (const word of result) assert.ok(typeof word === 'string' && word.trim())
      approved = controls.findLast(
        ([, , expected], i) => result[i].trim().replace(/[。！]$/, '') === expected,
      )
      t.diagnostic('Synthetic Qwen check results ' + JSON.stringify(result))
      assert.ok(approved, 'Expected at least one exact dictionary agreement')
      await options
        .locator('.row.vertical')
        .filter({ hasText: 'Automatic overlays' })
        .getByRole('button', { name: 'Dictionary only' })
        .click()
      await until(async () => !(await state()).overlayModel, 'returning to dictionary mode')
    })

  if (approved)
    await t.test('packaged reader uses the same offline model', async () => {
      const button = (name) => options.getByRole('button', { name, exact: true })
      await options.locator('.model').filter({ hasText: 'Qwen' }).getByText('Use model').click()
      await options.getByRole('switch', { name: 'Check context while reading' }).click()
      await button('Reader').click()
      const [source, sentence, expected] = approved
      await button('New text').click()
      await options.locator('#article').fill(sentence + '.')
      await button('Start reading').click()
      await options.getByText(/Checking visible phrases/).waitFor()
      await options.getByText(/Checking visible phrases/).waitFor({ state: 'hidden', timeout: 100000 })
      assert.equal(await options.locator('.prose').textContent(), sentence.replace(source, expected) + '.')
      await options.reload()
      await button('Settings').first().click()
      await button('Translation & tutor').click()
    })

  await t.test(
    pregrant
      ? 'staged loopback host permission, automatic reading, corrections and exclusion'
      : 'real site grant, registration, automatic correction and revocation',
    async (t) => {
      const granted = () =>
        options.evaluate((origin) => chrome.permissions.contains({ origins: [origin] }), origin)
      if (!pregrant) {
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
      }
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
      await page.keyboard.press('Tab') // Pronounce
      await page.keyboard.press('Tab') // Save
      await page.keyboard.press('Enter')
      await until(async () => Object.keys((await state()).saved).length === 1, 'saved form in reader storage')
      assert.equal(Object.keys((await state()).forms).length, 1)
      assert.deepEqual((await state()).history, {})
      // Saving disables the focused button, so restart from its marker.
      await page.keyboard.press('Escape')
      await page.keyboard.press('Enter')
      await page.keyboard.press('Tab') // Explain
      await page.keyboard.press('Tab') // Pronounce
      await page.keyboard.press('Tab') // Doesn’t fit here, past disabled Saved
      await page.keyboard.press('Enter')
      await until(
        async () => (await markers()) < count && (await buttons()).includes('Hold for originals'),
        'restored source',
      )
      assert.deepEqual((await state()).history, {})
      assert.equal(await page.locator('article p').textContent(), text)
      if (approved) {
        const [, sentence, expected] = approved
        await page.evaluate((sentence) => {
          document.querySelector('article p').textContent = (sentence + '. ').repeat(24)
        }, sentence)
        await until(markers, 'dictionary markers')
        await options.getByRole('button', { name: /^Qwen 2.5/ }).click()
        await until(async () => (await state()).overlayModel === 'qwen', 'automatic model change')
        await page.bringToFront()
        await until(async () => !(await markers()), 'originals while checks are pending')
        await until(
          async () => (await buttons()).some((name) => name.startsWith(expected + ' · Toggle')),
          'verified automatic replacement',
          1000,
        )
        assert.deepEqual((await state()).history, {})
      }
      if (pregrant) {
        await options.evaluate(() =>
          chrome.runtime.sendMessage({ type: 'site', host: '127.0.0.1', status: 'excluded' }),
        )
      } else {
        assert.equal(
          await options.evaluate((origin) => chrome.permissions.remove({ origins: [origin] }), origin),
          true,
        )
      }
      await until(async () => !(await registered()), 'script removal after reading disabled')
      await until(async () => !(await markers()), 'overlay removal after permission revocation')
      assert.equal(await granted(), pregrant)
      assert.equal(JSON.stringify(await state()).includes('The train reached'), false)
    },
  )
})
