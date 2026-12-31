// Exercise failure and cancellation while trained data is still loading.
// The actual English and Traditional Chinese engines run in features.mjs.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'

const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
try {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const terminated = []
  page.on('worker', (worker) => terminated.push(worker.waitForEvent('close', { timeout: 15000 })))
  let fail = true
  await page.route('**/ocr/read.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `self.onmessage = ({data: {action,workerId,jobId}}) => {
      const reply = (status,data) => postMessage({workerId, jobId, action, status, data})
      if(action !== 'loadLanguage') return reply('resolve',true)
      if(${fail}) return reply('reject','bad language data')
      reply('progress',{status:'recognizing text', progress:0.08})
    }`,
    }),
  )
  await page.goto(process.env.TEST_URL ?? 'http://localhost:3000/')
  await page.getByRole('button', { name: 'New text', exact: true }).click()
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  const scan = () =>
    page.getByLabel('Image for text recognition').setInputFiles({
      name: 'test.png',
      mimeType: 'image/png',
      buffer: Buffer.from(png, 'base64'),
    })
  await scan()
  await page.getByText(/Couldn’t read this image/).waitFor({ timeout: 10000 })
  await terminated[0]
  assert.equal(page.workers().length, 0)
  fail = false
  await scan()
  await page.getByRole('button', { name: /Scanning 8%/ }).click({ timeout: 10000 })
  await terminated[1]
  assert.equal(terminated.length, 2)
  assert.equal(page.workers().length, 0)
  assert.equal(await page.getByRole('alert').count(), 0)
  assert.equal(await page.locator('#article').inputValue(), '')
  assert.deepEqual(errors, [])
  console.log('PASS — failed OCR startup and cancellation release the worker and permit retry')
} finally {
  await browser.close()
}
