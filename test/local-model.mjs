// Optional integration test using the public Apache 2.0 Qwen release.
import { chromium } from 'playwright'
import { copyFileSync, existsSync, mkdtempSync, rmSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { checkOffscreenModel } from '../extension/offscreen-smoke.mjs'
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const context = await browser.newContext()
const p = await context.newPage()
await p.addInitScript(() => {
  // Keep only URLs and sizes, never retain the actual model or worker blob.
  const create = URL.createObjectURL.bind(URL)
  const revoke = URL.revokeObjectURL.bind(URL)
  const blobs = new Map()
  URL.createObjectURL = (blob) => {
    const url = create(blob)
    blobs.set(url, [blob.type, blob.size])
    return url
  }
  URL.revokeObjectURL = (url) => {
    blobs.delete(url)
    revoke(url)
  }
  window.liveModelAssets = () => [...blobs.values()]
})
const btn = (name) => p.getByRole('button', { name, exact: true })
p.setDefaultTimeout(20000)
const errors = []
p.on('pageerror', (e) => errors.push(e.message.slice(0, 300)))
p.on('console', (e) => {
  if (['error', 'warning'].includes(e.type())) console.log(e.text().slice(0, 240))
})
const settings = async () => {
  await btn('Settings').click()
  await btn('Translation & tutor').click()
}
const model = p.locator('.model').filter({ hasText: 'Qwen' })
let scratch
try {
  const offscreen = process.argv.includes('--offscreen')
  const portable = offscreen || process.argv.includes('--portable')
  if (portable) {
    await p.context().setOffline(true)
    await p.route('https://yomu.test/Yomu.html', (route) =>
      route.fulfill({ path: 'artifacts/Yomu.html', contentType: 'text/html;charset=utf-8' }),
    )
  }
  await p.goto(portable ? 'https://yomu.test/Yomu.html' : process.env.TEST_URL || 'http://localhost:3000/')
  await p.locator('.prose').waitFor()
  if (!portable) await p.evaluate(() => navigator.serviceWorker.ready)
  await p.context().setOffline(true)
  await settings()
  await model.getByText('Import GGUF').click()
  await p.getByRole('checkbox').check()
  const legacy = process.argv.includes('--legacy')
  // Exercise the real IndexedDB fallback in this profile. Reloading restores
  // OPFS, so the first inference also exercises streaming migration.
  if (legacy)
    await p.evaluate(() => {
      Object.defineProperty(navigator.storage, 'getDirectory', { value: undefined })
    })
  const legacyFiles = () =>
    p.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open('yomu-models-v1', 1)
          req.onsuccess = () => {
            const tx = req.result.transaction('files')
            const count = tx.objectStore('files').count()
            tx.oncomplete = () => {
              req.result.close()
              resolve(count.result)
            }
            tx.onabort = () => reject(tx.error)
          }
          req.onerror = () => reject(req.error)
        }),
    )
  console.time('Install')
  const modelPath = process.env.MODEL_FILE || 'artifacts/models/qwen.gguf'
  if (legacy) {
    scratch = mkdtempSync(join(tmpdir(), 'yomix-import-'))
    copyFileSync(modelPath, join(scratch, 'copy.gguf'))
  }
  await p.getByLabel('Local GGUF file').setInputFiles(scratch ? join(scratch, 'copy.gguf') : modelPath)
  await model.getByText('Use model').or(p.locator('[role="alert"]')).first().waitFor({ timeout: 120000 })
  if (await p.locator('[role="alert"]').count())
    throw new Error(await p.locator('[role="alert"]').first().textContent())
  console.timeEnd('Install')
  if (offscreen) await checkOffscreenModel(p.context(), 'dist-extension', new URL(p.url()).origin)
  if (legacy) {
    assert.equal(await legacyFiles(), 1, 'Unavailable OPFS falls back to IndexedDB')
    // Private browsing can keep a File slice linked to its original path.
    // Only remove the temporary test copy. Restart and infer without it.
    unlinkSync(join(scratch, 'copy.gguf'))
  }
  await p.reload()
  await settings()
  await model.getByText('Use model').click()
  await btn('Reader').click()
  await p.locator('.word').first().click()
  await btn('Explain').click()
  await btn('Study with tutor').click()
  await p
    .getByLabel('Ask tutor', { exact: true })
    .fill('Give one short example with 電車 and its English meaning.')
  console.time('Example')
  await btn('Send question').click()
  const reply = await p.locator('.assistant,[role="alert"]').first().textContent({ timeout: 140000 })
  console.timeEnd('Example')
  console.log('Study example:', reply.slice(0, 250))
  assert.ok(reply.includes('電車') && reply.length > 0 && (await p.locator('.assistant').count()) === 1)
  assert.match(reply, /caught the train/)
  await p
    .getByLabel('Ask tutor', { exact: true })
    .fill('What particle marks the means of transport in Japanese?')
  console.time('Particle reference')
  await btn('Send question').click()
  const followup = await p.locator('.assistant,[role="alert"]').nth(1).textContent({ timeout: 140000 })
  console.timeEnd('Particle reference')
  console.log('Tutor response:', followup.slice(0, 225))
  assert.match(followup, /Use で for the means of transport/)
  assert.ok(followup.includes('電車で学校に行きます'))
  await p
    .getByLabel('Ask tutor', { exact: true })
    .fill('Explain in English why 電車 is written with two kanji. Keep it brief.')
  await btn('Send question').click()
  const kanji = await p.locator('.assistant').nth(2).textContent()
  assert.match(kanji, /電 · electricity.*車 · vehicle/)
  console.log('Kanji reference:', kanji)
  await p
    .getByLabel('Ask tutor', { exact: true })
    .fill(
      'Write one short mnemonic in English to help me remember this word. Mention electricity and a vehicle.',
    )
  const draft = await p.getByLabel('Ask tutor', { exact: true }).inputValue()
  const starting = p.waitForEvent('worker', { timeout: 140000 })
  await btn('Send question').click()
  const cold = await starting
  const stopped = cold.waitForEvent('close')
  await btn('Cancel').click()
  await stopped
  await p.waitForFunction(() => window.liveModelAssets().length === 0)
  assert.equal(p.workers().length, 0, 'cancelling a cold start releases its worker')
  assert.equal(await p.getByLabel('Ask tutor', { exact: true }).inputValue(), draft)
  assert.equal(await p.locator('.assistant').count(), 3)
  console.log('✓ Cancelled cold start, released worker and URLs, and restored the draft')
  console.time('Open-ended tutor inference')
  await btn('Send question').click()
  const openReply = await p.locator('.assistant,[role="alert"]').nth(3).textContent({ timeout: 140000 })
  console.timeEnd('Open-ended tutor inference')
  console.log('Tutor memory aid after generation:', openReply.slice(0, 180))
  for (const key of ['electricity', 'vehicle', 'train']) assert.ok(openReply.toLowerCase().includes(key))
  assert.ok(openReply.trim() && (await p.locator('.assistant').count()) === 4)
  assert.equal(await p.locator('[role="alert"]').count(), 0)
  await p.keyboard.press('Escape')
  await settings()
  await p.getByRole('switch', { name: 'Check context while reading' }).click()
  await btn('Reader').click()
  const original = 'The supermarket.'
  async function passage(text = original) {
    await btn('New text').click()
    await p.locator('#article').fill(text)
    await btn('Start reading').click()
  }
  await passage()
  await p.locator('[data-check]').waitFor()
  await p.getByText(/Checking visible phrases/).waitFor()
  await p.waitForTimeout(500)
  // Simulate a pause from another reader during local inference.
  await p.evaluate(() => {
    const current = JSON.parse(localStorage.getItem('yomu-v1'))
    localStorage.setItem('yomu-v1', JSON.stringify({ ...current, paused: true }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'yomu-v1' }))
  })
  await p.getByText(/Checking visible phrases/).waitFor({ state: 'hidden' })
  await p.waitForTimeout(400)
  assert.equal(await p.locator('.prose').textContent(), original)
  await p.evaluate(() => {
    const current = JSON.parse(localStorage.getItem('yomu-v1'))
    localStorage.setItem('yomu-v1', JSON.stringify({ ...current, paused: false }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'yomu-v1' }))
  })
  await p.getByText(/Checking visible phrases/).waitFor()
  await p.getByText(/Checking visible phrases/).waitFor({ state: 'hidden', timeout: 95000 })
  const final = await p.locator('.prose').textContent()
  console.log('Local wording check:', final)
  assert.ok([original, 'The スーパーマーケット.'].includes(final))
  await p.evaluate(() => {
    const current = JSON.parse(localStorage.getItem('yomu-v1'))
    current.prefs.min = current.prefs.max = 'N5'
    localStorage.setItem('yomu-v1', JSON.stringify(current))
    window.dispatchEvent(new StorageEvent('storage', { key: 'yomu-v1' }))
  })
  await passage('The hospital.')
  await p.locator('[data-check]').waitFor()
  await p.getByText(/Checking visible phrases/).waitFor()
  await p.waitForTimeout(475)
  // Scrolling a little while the phrase is still visible must not unload
  // the model or discard an expensive in-progress prompt.
  const [worker] = p.workers()
  assert.ok(worker)
  await p.evaluate(() => window.dispatchEvent(new Event('scroll')))
  await p.getByText(/Checking visible phrases/).waitFor({ state: 'hidden', timeout: 95000 })
  assert.equal(p.workers()[0], worker, 'the active model survived a small scroll')
  const n5 = await p.locator('.prose').textContent()
  assert.equal(n5, 'The 病院.')
  console.log('N5-only verification:', n5)
  await passage('The hospital. '.repeat(20))
  await p.waitForFunction(() => document.querySelectorAll('.prose .word').length === 2)
  assert.equal(await p.locator('[data-check]').count(), 0)
  assert.equal((await p.locator('.prose').textContent()).match(/病院/g)?.length, 2)
  console.log('Repeated visible checks reuse the verified phrase.')
  if (legacy) {
    assert.equal(await legacyFiles(), 0, 'Migration removes the old database copy')
    assert.equal(
      await p.evaluate(async () => {
        const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('yomu-models')
        return (await Array.fromAsync(directory.keys())).length
      }),
      1,
    )
    console.log('Verified IndexedDB fallback and migration to one private file.')
  }
  assert.ok(p.workers().includes(worker))
  const closed = worker.waitForEvent('close')
  await btn('Settings').click()
  await btn('Data & privacy').click()
  await btn('Clear translation cache').click()
  await closed
  await p.waitForFunction(() => window.liveModelAssets().length === 0)
  assert.equal(p.workers().length, 0)
  assert.deepEqual(await p.evaluate(() => window.liveModelAssets()), [])
  await btn('Reader').click()
  await p.waitForFunction(() => document.querySelectorAll('.prose .word').length === 2, undefined, {
    timeout: 95000,
  })
  assert.equal((await p.locator('.prose').textContent()).match(/病院/g)?.length, 2)
  assert.equal(p.workers().length, 1)
  assert.notEqual(p.workers()[0], worker)
  console.log('Clearing translations released the worker and rechecked the passage from the installed file.')
  await passage('The coffee.')
  await p.getByText(/Checking visible phrases/).waitFor()
  await p.waitForTimeout(420)
  // Actually leave the viewport, then re-enter while the first inference
  // is stopping. The phrase must be eligible for a fresh check.
  await p.evaluate(() => {
    document.body.style.paddingBottom = '200vh'
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' })
  })
  await p.getByText(/Checking visible phrases/).waitFor({ state: 'hidden' })
  assert.equal(await p.locator('.prose').textContent(), 'The coffee.')
  await p.evaluate(() => {
    document.body.style.paddingBottom = ''
    window.scrollTo({ top: 0, behavior: 'instant' })
  })
  await p.getByText(/Checking visible phrases/).waitFor()
  await p.waitForTimeout(420)
  await p.evaluate(() => {
    const current = JSON.parse(localStorage.getItem('yomu-v1'))
    current.easy.coffee = { date: Date.now(), ja: 'コーヒー' }
    localStorage.setItem('yomu-v1', JSON.stringify(current))
    dispatchEvent(new StorageEvent('storage', { key: 'yomu-v1' }))
  })
  await p.getByText(/Checking visible phrases/).waitFor({ state: 'hidden' })
  await p.waitForTimeout(1500)
  assert.equal(await p.locator('.prose').textContent(), 'The coffee.')
  assert.equal(await p.locator('.word,[data-check]').count(), 0)
  console.log('Mastery overrides in-flight verification.')

  await settings()
  await model.getByRole('button', { name: /Remove/ }).click()
  await btn('Remove model').click()
  await model.getByText('Import GGUF').waitFor()
  assert.equal(p.workers().length, 0, 'Removing a model releases its worker')
  assert.deepEqual(await p.evaluate(() => window.liveModelAssets()), [], 'Worker and WASM URLs released')
  assert.equal(
    await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('yomu-v1')).history).length),
    1,
  )
  assert.deepEqual(errors, [])
  console.log('Verified offline install, restart, generation, removal and retention of history.')
} finally {
  await browser.close()
  if (scratch) rmSync(scratch, { recursive: true, force: true })
}
