// Optional integration test using the public Apache 2.0 Qwen release.
import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const p = await browser.newPage()
const btn = (name) => p.getByRole('button', { name, exact: true })
p.setDefaultTimeout(20000)
p.on('pageerror', (e) => console.log('Error', e.message.slice(0, 300)))
p.on('console', (e) => {
  if (['error', 'warning'].includes(e.type())) console.log(e.text().slice(0, 240))
})
const settings = async () => {
  await btn('Settings').click()
  await btn('Translation & tutor').click()
}
const model = p.locator('.model').filter({ hasText: 'Qwen' })
try {
  const portable = process.argv.includes('--portable')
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
  console.time('Install')
  await p.getByLabel('Local GGUF file').setInputFiles(process.env.MODEL_FILE || 'artifacts/models/qwen.gguf')
  await model.getByText('Use model').or(p.locator('[role="alert"]')).first().waitFor({ timeout: 120000 })
  if (await p.locator('[role="alert"]').count())
    throw new Error(await p.locator('[role="alert"]').first().textContent())
  console.timeEnd('Install')
  const legacy = process.argv.includes('--legacy')
  // Simulate an existing 2.0 install. Only this disposable profile is modified.
  if (legacy)
    await p.evaluate(async () => {
      const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('yomu-models')
      const [sha] = await Array.fromAsync(directory.keys())
      const file = await (await directory.getFileHandle(sha)).getFile()
      const copy = new Blob([await file.arrayBuffer()])
      await new Promise((resolve, reject) => {
        const req = indexedDB.open('yomu-models-v1', 1)
        req.onsuccess = () => {
          const tx = req.result.transaction('files', 'readwrite')
          tx.objectStore('files').put(copy, sha)
          tx.oncomplete = () => {
            req.result.close()
            resolve()
          }
          tx.onabort = () => reject(tx.error)
        }
        req.onerror = () => reject(req.error)
      })
      await directory.removeEntry(sha)
      // A real pre-upgrade blob owns its bytes independently of the newer file.
    })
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
  await p.getByText(/Checking visible phrases/).waitFor({ state: 'hidden', timeout: 95000 })
  const n5 = await p.locator('.prose').textContent()
  assert.equal(n5, 'The 病院.')
  console.log('N5-only verification:', n5)
  if (legacy)
    assert.equal(
      await p.evaluate(async () => {
        const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('yomu-models')
        return (await Array.fromAsync(directory.keys())).length
      }),
      1,
    )
  await passage('The coffee.')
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
  assert.equal(
    await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('yomu-v1')).history).length),
    1,
  )
  console.log('Verified offline install, restart, generation, removal and retention of history.')
} finally {
  await browser.close()
}
