import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'

const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(6500)
const button = (name) => page.getByRole('button', { name, exact: true })
const tap = (name) => button(name).tap()
const word = page.locator('.word').first()
const lang = page.getByLabel('Source language', { exact: true })
const article = page.locator('#article')
const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1') || '{}'))
const voice = () => page.evaluate(() => window.spoken)
const done = () => page.evaluate(() => window.current.onend())
const close = async () => {
  await page.keyboard.press('Escape')
  await page.locator('.popup').waitFor({ state: 'hidden' })
}
try {
  await page.addInitScript(() => {
    window.spoken = []
    window.installed = true
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class {
        constructor(text) {
          this.text = text
        }
      },
    })
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices() {
          return [
            { lang: 'ja-JP', localService: false },
            { lang: 'en-US', localService: true },
            ...(window.installed ? [{ lang: 'ja-JP', localService: true }] : []),
          ]
        },
        speak(u) {
          window.current = u
          window.spoken.push([u.text, u.lang, u.voice.localService, u.rate])
        },
        cancel() {
          window.spoken.push('cancel')
        },
      },
    })
  })
  await page.goto(process.env.TEST_URL ?? 'http://localhost:3000/')
  await word.waitFor()
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await page.context().setOffline(true)
  await button(/^Reading languages, Auto English/).waitFor()
  await tap('Listen to replacements')
  await page.locator('.speaking').waitFor()
  assert.deepEqual(await voice(), [['でんしゃ', 'ja-JP', true, 1]])
  const second = await page.locator('.word').nth(1).getAttribute('data-at')
  await done()
  await page.waitForFunction(() => window.spoken.length === 2)
  assert.equal(await page.locator('.speaking').getAttribute('data-at'), second)
  await tap('Stop pronunciation')
  assert.equal((await voice()).at(-1), 'cancel')
  await tap('Listen to replacements')
  await done()
  await tap('Stop pronunciation')
  const halted = await voice()
  await page.waitForTimeout(600)
  assert.deepEqual(await voice(), halted)
  assert.equal((await data()).history, undefined)
  await word.tap()
  await button('Pronounce 電車').waitFor()
  await page.screenshot({ path: 'artifacts/phone-pronunciation.png' })
  await tap('Pronounce 電車')
  await close()
  assert.deepEqual((await voice()).slice(-2), [['でんしゃ', 'ja-JP', true, 1], 'cancel'])
  await tap('Listen to 電車')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  assert.equal((await voice()).at(-1), 'cancel')
  await tap('New text')
  assert.equal(await lang.inputValue(), 'auto')
  await article.fill('I made it in time for the train to 東京. 趕上了！')
  assert.match(await lang.locator('option:checked').innerText(), /English/)
  await article.evaluate((e) => {
    e.focus()
    e.setSelectionRange(e.value.indexOf('趕'), e.value.length)
    e.dispatchEvent(new Event('select', { bubbles: true }))
  })
  await button('Read selection').waitFor()
  assert.match(await lang.locator('option:checked').innerText(), /繁體中文/)
  await tap('Read selection')
  await button(/^Reading languages, Auto 繁體中文/).waitFor()
  assert.equal(await word.textContent(), '間に合った')
  await word.tap()
  await page.evaluate(() => localStorage.setItem('yomix-speech-speed', '0.75'))
  await tap('Pronounce 間に合った')
  assert.deepEqual((await voice()).at(-1), ['まにあった', 'ja-JP', true, 0.75])
  await done()
  await tap('Try this sentence')
  await page.locator('.sentence-word').tap()
  await tap('Pronounce 間に合った！')
  assert.deepEqual((await voice()).at(-1), ['間に合った！', 'ja-JP', true, 0.75])
  await done()
  await tap('Return to mixed')
  assert.deepEqual((await data()).history, {})
  await tap('New text')
  await article.fill('I made it in time for the train.')
  await lang.selectOption('zh')
  await tap('Start reading')
  await page.locator('.prose[lang="zh-TW"]').waitFor()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('yomu-v1')).autoLanguage === false)
  await tap(/^Reading languages/)
  await tap('Auto-detect')
  await page.locator('.prose[lang="en"]').waitFor()
  await page.evaluate(() => {
    window.installed = false
  })
  const before = await voice()
  await word.tap()
  await tap('Pronounce 間に合った')
  await page.getByText(/No offline Japanese voice/).waitFor()
  await page.getByText('まにあった', { exact: true }).first().waitFor()
  assert.deepEqual(await voice(), before)
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 740 })
    await page.waitForTimeout(80)
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.querySelector('.popup').scrollWidth <= document.querySelector('.popup').clientWidth,
      ),
      'Overflow at ' + width,
    )
  }
  await close()
  await tap('Settings')
  assert.equal(await lang.inputValue(), 'auto')
  await lang.selectOption('zh')
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('yomu-v1')).autoLanguage === false)
  await page.reload()
  await button(/^Reading languages, 繁體中文/).waitFor()
  await tap(/^Reading languages/)
  await tap('Auto-detect')
  await button(/^Reading languages, Auto 繁體中文/).waitFor()
  assert.deepEqual((await data()).history, {})
  assert.deepEqual(errors, [])
  console.log(
    'PASS — offline mobile playback, inflections, sentence and list, cancellation, missing voice, auto/override and selection',
  )
} catch (e) {
  console.error(
    errors,
    await page
      .locator('body')
      .innerText()
      .then((t) => t.slice(0, 430)),
  )
  await page.screenshot({ path: 'artifacts/pronunciation-error.png' })
  throw e
} finally {
  await browser.close()
}
