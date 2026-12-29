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
  await p.goto(process.env.TEST_URL || 'http://localhost:3000/')
  await p.locator('.prose').waitFor()
  await p.evaluate(() => navigator.serviceWorker.ready)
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
  console.time('Tutor inference')
  await btn('Send question').click()
  const followup = await p.locator('.assistant,[role="alert"]').nth(1).textContent({ timeout: 140000 })
  console.timeEnd('Tutor inference')
  console.log('Tutor response:', followup.slice(0, 225))
  assert.ok(followup.trim() && (await p.locator('.assistant').count()) === 2)
  await p.keyboard.press('Escape')
  await settings()
  await p.getByRole('switch', { name: 'Check context while reading' }).click()
  await btn('Reader').click()
  const original = 'The supermarket.'
  async function passage() {
    await btn('New text').click()
    await p.locator('#article').fill(original)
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
