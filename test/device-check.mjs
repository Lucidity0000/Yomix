// Isolated portable reader, no network, credentials or private history.
import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browserOptions = {
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
}
const hy = process.argv.includes('--hymt3')
const model = hy || process.argv.includes('--model')
const full = process.argv.includes('--full')
const context = await chromium.launchPersistentContext('', {
  ...browserOptions,
  offline: true,
  viewport: { width: 390, height: 840 },
  serviceWorkers: 'block',
})
const p = await context.newPage()
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
const url = 'https://yomu.test/Yomu.html'
await context.route('**/*', (r) => {
  if (r.request().url() === url)
    return r.fulfill({ path: 'artifacts/Yomu.html', contentType: 'text/html;charset=utf-8' })
  errors.push('unexpected request ' + r.request().url().split('/').slice(0, 3).join('/'))
  return r.abort()
})
const btn = (name) => p.getByRole('button', { name, exact: true })
try {
  await p.goto(url)
  await btn('Settings').click()
  if (model) {
    await btn('Translation & tutor').click()
    const row = p.locator('.model').filter({ hasText: hy ? 'Hy-MT3' : 'Qwen' })
    await row.getByText('Import GGUF').click()
    await p.getByRole('checkbox').check()
    await p
      .getByLabel('Local GGUF file')
      .setInputFiles(
        hy
          ? process.env.HY_MT3_FILE || 'artifacts/models/hy-mt3-q4.gguf'
          : process.env.MODEL_FILE || 'artifacts/models/qwen.gguf',
      )
    await row.getByText('Use model').click({ timeout: hy ? 300000 : 120000 })
  }
  await btn('Data & privacy').click()
  const stored = await p.evaluate(() => localStorage.getItem('yomu-v1'))
  await btn('Check device').click()
  const dialog = p.getByRole('dialog')
  await btn('Run check').click()
  await btn('Stop check').click()
  await p.getByText(/Check stopped/).waitFor()
  for (const mode of model ? [hy ? 'hymt3' : 'qwen'] : ['original', 'dictionary']) {
    await dialog
      .getByRole('button', {
        name:
          mode === 'hymt3'
            ? /Hy-MT3/
            : mode === 'qwen'
              ? /Qwen/
              : mode === 'original'
                ? 'Originals'
                : 'Dictionary',
      })
      .click()
    if (full && model) await dialog.getByRole('checkbox').check()
    await btn('Run check').click()
    await dialog
      .getByText('Check complete')
      .or(dialog.getByRole('alert'))
      .first()
      .waitFor({ timeout: model ? (full ? 3600000 : 1800000) : 40000 })
    if (await dialog.getByRole('alert').count()) throw Error(await dialog.getByRole('alert').innerText())
    await p.screenshot({ path: 'artifacts/device-check-' + mode + '.png' })
    assert.equal(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth), true)
    await dialog.locator('summary').click()
    const result = JSON.parse(await p.getByLabel('Device results').inputValue())
    await writeFile('artifacts/Yomu-check-' + mode + '.json', JSON.stringify(result, null, 2))
    assert.equal(result.mode, mode)
    assert.equal(result.rows.length, model && !full ? 20 : 200)
    for (const pass of [result.first, result.repeat]) {
      assert.equal(pass.incorrect, 0)
      assert.equal(pass.errors, 0)
      if (mode === 'dictionary') assert.equal(pass.matches, 100)
    }
    if (model) {
      assert.equal(result.first.lookups, full ? 100 : 10)
      assert.equal(result.first.cacheHits, 0)
      assert.ok(result.first.matches > 0)
      assert.equal(result.repeat.matches, result.first.matches)
      assert.equal(result.repeat.cacheHits, result.repeat.lookups)
    }
    const { rows, ...details } = result
    console.log(JSON.stringify(details))
  }
  assert.equal(await p.evaluate(() => localStorage.getItem('yomu-v1')), stored)
  assert.deepEqual(errors, [])
  console.log('PASS — local device checks, cancellation and unchanged learning data')
} finally {
  await context.close()
}
