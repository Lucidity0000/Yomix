// Check the exact HTML inside the APK under the same origin as the WebView.
// Browser fixtures test CSP, asset coverage and text handling. Device checks
// are still required for native intent dispatch, installation and lifecycle.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { chromium } from 'playwright'

const files = unzipSync(readFileSync('artifacts/Yomu-debug.apk'))
const html = strFromU8(files['assets/index.html'])
const executablePath = process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
const browser = await chromium.launch({executablePath})
const origin = 'https://appassets.androidplatform.net/'
try {
  const page = await browser.newPage({ viewport:{ width:390, height:860 }, isMobile:true, hasTouch:true })
  page.setDefaultTimeout(3500)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', entry => { if (entry.type() === 'error') errors.push(entry.text()) })
  let document = html
  await page.route('**/*', request => {
    if (request.request().url() !== origin || !request.request().isNavigationRequest()) {
      errors.push('Unexpected request: ' + request.request().url())
      return request.abort()
    }
    return request.fulfill({contentType:'text/html; charset=utf-8', body:document})
  })
  await page.goto(origin)
  await page.locator('h1').first().waitFor()
  assert.equal(await page.evaluate(() => [...window.document.images].every(img => img.naturalWidth > 0)), true)
  const plain = '趕上了！</template><script>window.unexpected = true</script>'
  const encoded = plain.replaceAll('<','&lt;').replaceAll('>','&gt;')
  document = html.replace('<body>', '<body><template id="shared">' + encoded + '</template>')
  await page.reload()
  await page.getByText('Shared text',{exact:true}).first().waitFor()
  await page.getByText('間に合った',{exact:true}).first().waitFor()
  await page.setViewportSize({width:860,height:390})
  assert.equal(await page.evaluate(() => !!window.unexpected),false)
  assert.equal(await page.evaluate(() => window.document.querySelector('#shared')),null)
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('unexpected')),false)
  assert.deepEqual(errors,[])
  console.log('PASS — APK content security policy, embedded assets, shared Traditional Chinese, resize and no remote requests')
} finally {
  await browser.close()
}
