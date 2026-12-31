import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'

const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const errors = []
page.setDefaultTimeout(5500)
page.on('pageerror', (e) => errors.push(e.message))
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1') || '{}'))
const popup = page.locator('.popup')
const prose = page.locator('.prose')
const word = page.locator('.word').first()
const close = () => page.keyboard.press('Escape')
const paste = async (text) => {
  await click('New text')
  await page.locator('#article').fill(text)
  await click('Start reading')
  await prose.waitFor()
}
async function select(text) {
  await prose.evaluate((el, text) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let n
    while ((n = walk.nextNode())) {
      const i = n.textContent.indexOf(text)
      if (i < 0) continue
      const range = new Range()
      range.setStart(n, i)
      range.setEnd(n, i + text.length)
      const selection = getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      return
    }
    throw Error('Phrase missing ' + text)
  }, text)
  await click('Translate')
}
try {
  // A remote voice must never be chosen, even if it is first in the list.
  await page.addInitScript(() => {
    window.plays = []
    window.available = true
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
            ...(window.available ? [{ lang: 'ja-JP', localService: true }] : []),
          ]
        },
        speak(u) {
          window.current = u
          window.plays.push([u.text, u.rate, u.voice.localService])
        },
        cancel() {
          window.plays.push('cancel')
        },
      },
    })
  })
  await page.goto(process.env.TEST_URL ?? 'http://localhost:3000/')
  await word.waitFor()
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await page.context().setOffline(true)
  await page.screenshot({ path: 'artifacts/reader.png' })
  await click(/^Reading languages/)
  await click('Traditional Chinese')
  await click('Sample texts')
  await page.getByText('搭錯車了', { exact: true }).click()
  await word.click()
  await click('Explain')
  await page.getByLabel('Playback speed').selectOption('0.75')
  await click('Listen')
  await click('Play example')
  await page.evaluate(() => window.current.onend())
  await click('Replay')
  await click('Stop')
  const sentence = 'ホームまで走って、電車に間に合った。'
  assert.deepEqual(await page.evaluate(() => window.plays), [
    ['まにあった', 0.75, true],
    'cancel',
    [sentence, 0.75, true],
    [sentence, 0.75, true],
    'cancel',
  ])
  for (let i = 0; i < 2; i++) {
    await popup.getByText('Why this word?').click()
    await popup.getByText('追上了前面的人').waitFor()
    await popup.getByText('Why this word?').click()
  }
  await popup.getByText('Collections', { exact: true }).click()
  await click('New collection')
  await page.getByLabel('Collection name').fill('Travel')
  await click('Create')
  await popup.getByLabel('Travel').waitFor()
  assert.equal((await data()).history['in-time'].count, 1)
  assert.deepEqual((await data()).forms['in-time'], ['間に合った'])
  await close()
  await click(/^Reading languages/)
  await click('Auto-detect')
  await paste('I hope we can make it in time.')
  await word.click()
  await popup.getByRole('button', { name: 'Save 間に合う', exact: true }).click()
  await popup.getByRole('button', { name: 'Unsave 間に合う', exact: true }).waitFor()
  assert.deepEqual((await data()).forms['in-time'], ['間に合った', '間に合う'])
  await popup.getByRole('button', { name: 'Unsave 間に合う', exact: true }).click()
  await popup.getByRole('button', { name: 'Save 間に合う', exact: true }).waitFor()
  assert.deepEqual((await data()).forms['in-time'], ['間に合った'])
  assert.deepEqual(Object.values((await data()).collections)[0].ids, ['in-time'])
  await close()
  await click('Undo')
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('yomu-v1')).forms['in-time'].length === 2)
  await page.reload()
  await click('Vocabulary')
  await click('Unsave all forms of 間に合う')
  await click('Undo')
  await button('Unsave all forms of 間に合う').waitFor()
  assert.deepEqual((await data()).forms['in-time'], ['間に合った', '間に合う'])
  assert.deepEqual(Object.values((await data()).collections)[0].ids, ['in-time'])
  for (const q of ['まにあった', '間に合う', '趕上']) {
    await page.getByLabel('Search words and phrases').fill(q)
    assert.equal(await page.locator('.collection-row').count(), 1)
  }
  await page.locator('.collection-row .item').click()
  await page.locator('dialog').getByText('Collections', { exact: true }).click()
  await page.locator('dialog').getByText('New collection').click()
  await page.getByLabel('Collection name').fill('On the train')
  await click('Create')
  await page.locator('dialog').getByLabel('On the train').waitFor()
  await click('Done')
  await page.getByLabel('Filter by collection').selectOption({ label: 'Travel (1)' })
  await click('Rename collection')
  await page.getByLabel('Collection name').fill('Trips')
  await click('Rename')
  await click('Delete collection')
  await click('Delete')
  await page.getByLabel('Filter by collection').selectOption({ label: 'On the train (1)' })
  assert.equal(await page.locator('.collection-row').count(), 1)
  assert.equal((await data()).history['in-time'].count, 1)
  console.log('✓ Local voice selection, interruption, comparison and offline phrasebook membership')
  await click('Reader')
  await page.evaluate(() => {
    window.available = false
  })
  await paste('I made it in time for the train. I opened the door. The bank was closed. Unknownword.')
  await word.click()
  await click('Try this sentence')
  assert.match(await prose.textContent(), /^電車に間に合った。 I opened the door\./)
  await word.click()
  assert.match(await prose.textContent(), /^I made it in time for the train\./)
  await click('Explain')
  assert.equal(await page.getByLabel('Playback speed').inputValue(), '0.75')
  await click('Listen')
  await popup.getByText(/No offline Japanese voice/).waitFor()
  assert.equal(await page.evaluate(() => window.plays.length), 0)
  await click('Return to mixed')
  assert.equal(await page.locator('.sentence-word').count(), 0)
  await page.getByLabel('Immersion', { exact: true }).selectOption('occasional')
  await click('25%')
  await page.getByLabel('Immersion', { exact: true }).selectOption('mixed')
  await page.getByLabel('Unfamiliar sentences per text').fill('1')
  const before = await prose.textContent()
  await select('bank')
  await popup.getByText('銀行', { exact: true }).waitFor()
  await popup.getByText('川岸', { exact: true }).waitFor()
  await select('Unknownword')
  await popup.getByText(/No reliable/).waitFor()
  assert.equal(await popup.getByText('銀行', { exact: true }).count(), 0)
  await close()
  assert.equal(await prose.textContent(), before)
  assert.equal(Object.keys((await data()).history).length, 1)
  await paste('我一路跑到月台。趕上了！回家後想開冷氣。')
  await word.press('ArrowDown')
  await close()
  await select('開冷氣')
  await popup.getByText('エアコンをつける', { exact: true }).waitFor()
  assert.equal((await data()).history['air-conditioning'], undefined)
  await click('Explain')
  await page.waitForFunction(() => !!JSON.parse(localStorage.getItem('yomu-v1')).history['air-conditioning'])
  assert.equal((await data()).history['air-conditioning'].count, 1)
  assert.match(await page.locator('.count').textContent(), /1 sentence explained/)
  await close()
  console.log(
    '✓ Exact trial, sentence recovery, voice fallback, stale selections, ambiguity and manual counters at limit',
  )
  assert.deepEqual(errors, [])
} catch (e) {
  console.error(errors)
  await page.screenshot({ path: 'artifacts/additions-error.png' })
  throw e
} finally {
  await browser.close()
}
