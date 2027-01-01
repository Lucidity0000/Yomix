// Run against the production preview after installing Playwright WebKit and Firefox.
import { webkit, firefox } from 'playwright'
import assert from 'node:assert/strict'
import { epub } from './epub-fixture.mjs'

const url = process.env.TEST_URL || 'http://127.0.0.1:3000/'
for (const engine of [webkit, firefox]) {
  const mobile = engine === webkit
  const browser = await engine.launch({
    executablePath: mobile ? process.env.WEBKIT_PATH : process.env.FIREFOX_PATH,
    timeout: 90000,
  })
  try {
    const context = await browser.newContext(
      mobile
        ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
        : { viewport: { width: 1200, height: 850 } },
    )
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('request', (request) => {
      if (request.url().includes('untrusted.invalid')) errors.push(request.url())
    })
    page.setDefaultTimeout(18000)
    page.setDefaultNavigationTimeout(60000)
    const button = (name) => page.getByRole('button', { name, exact: true })
    const first = page.locator('.prose .word').first()
    const click = (el) => (mobile ? el.tap() : el.click())
    await page.goto(url)
    await first.waitFor()
    assert.equal(await first.textContent(), '電車')
    const english = await first.getAttribute('data-source')
    await click(first)
    assert.equal(await first.textContent(), english)
    await click(button('Explain'))
    await click(button('Study with tutor'))
    await page.getByLabel('Ask tutor', { exact: true }).fill('What is the reading?')
    await click(button('Send question'))
    await page.getByText(/Dictionary reading · 電車（でんしゃ）/).waitFor()
    const tutor = page.getByRole('dialog', { name: 'Study with tutor' })
    await click(tutor.getByRole('button', { name: 'Close', exact: true }))
    await page.keyboard.press('Escape')
    await click(button(/^Reading languages/))
    await click(button('Traditional Chinese'))
    await click(button('Sample texts'))
    await click(page.getByText('搭錯車了', { exact: true }))
    assert.equal(await first.textContent(), '間に合った')
    await click(first)
    await click(button('Explain'))
    await page.locator('.popup').getByText('まにあった').waitFor()
    await page.keyboard.press('Escape')
    await click(button('Save 間に合った').first())
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('yomu-v1'))?.saved['in-time'])

    // A fresh install may still be caching its optional files after the
    // first lookup. Use the reader's own readiness signal and startup budget.
    await page.getByText('Ready for offline reading', { exact: true }).waitFor({ timeout: 65000 })
    await context.setOffline(true)
    await page.reload()
    await first.waitFor()
    await click(button('Vocabulary'))
    await page.getByText('間に合う', { exact: true }).first().waitFor()
    await click(button('Dictionary'))
    await page.getByLabel('Search words and phrases').fill('まにあった')
    await page.locator('.collection-row').first().waitFor()
    await click(button('Reader'))
    await first.waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await click(button('Open file'))
    await click(button('Book mode'))
    await page.getByLabel('Open book', { exact: true }).setInputFiles({
      name: 'test.epub',
      mimeType: 'application/epub+zip',
      buffer: epub,
    })
    await page.locator('.book-page').waitFor()
    await click(button('Next page'))
    await page.waitForFunction(() => document.querySelector('input[aria-label="Page number"]')?.value === '2')
    await click(button('Close Book mode'))
    await page.locator('.book-page').waitFor({ state: 'detached' })
    assert.deepEqual(errors, [])
    console.log(
      'PASS',
      engine.name(),
      browser.version(),
      'English and Chinese, tutor, offline reload, vocabulary and EPUB',
    )
  } finally {
    await browser.close()
  }
}
