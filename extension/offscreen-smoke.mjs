import assert from 'node:assert/strict'
import { join } from 'node:path'

// Run the packaged offscreen document's message handler against a controlled
// voice inventory. An OS voice or extension installation is not required.
export async function checkOffscreen(browser, dir) {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/*', (route) => route.abort())
  try {
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true })
      const synth = new EventTarget()
      Object.defineProperty(window, 'speechSynthesis', { value: synth })
      window.SpeechSynthesisUtterance = class {
        constructor(text) {
          this.text = text
        }
      }
      window.spoken = []
      window.voices = []
      window.cancelled = 0
      synth.speak = (utterance) => spoken.push(utterance)
      synth.cancel = () => cancelled++
      synth.getVoices = () => voices
      const getURL = (file) => 'chrome-extension://test/' + file
      window.chrome ??= {}
      chrome.runtime = {
        id: 'test',
        getURL,
        onMessage: {
          addListener(handler) {
            window.deliver = (message, fromTab = false) =>
              new Promise((resolve) => {
                const sender = { id: 'test', url: getURL('worker.js') }
                if (fromTab) sender.tab = { id: 3 }
                if (handler(message, sender, resolve) !== true) resolve(false)
              })
          },
        },
      }
      window.play = (id, fromTab) =>
        deliver({ type: 'localVoice', id, text: 'まにあった', speed: 0.75 }, fromTab)
      window.stopVoice = (id) => deliver({ type: 'localQuiet', id })
    })
    await page.addScriptTag({ path: join(dir, 'offscreen.js') })
    const results = await page.evaluate(async () => {
      const pending = play('one')
      await stopVoice('one')
      voices.push({ lang: 'ja-JP', localService: false })
      speechSynthesis.dispatchEvent(new Event('voiceschanged'))
      const remote = await play('remote')
      voices.push({ lang: 'ja-JP', localService: true })
      const fromTab = await play('untrusted', true)
      const first = play('two')
      const second = play('three')
      await stopVoice('two') // stale cancellation
      spoken.at(-1)?.onend()
      return {
        results: await Promise.all([pending, remote, fromTab, first, second]),
        cancelled,
        played: spoken.map((item) => [item.voice.localService, item.text, item.rate]),
      }
    })
    assert.deepEqual(results.results, [false, false, false, false, true])
    assert.equal(results.cancelled, 1)
    assert.deepEqual(results.played, [
      [true, 'まにあった', 0.75],
      [true, 'まにあった', 0.75],
    ])
    assert.deepEqual(errors, [])
    console.log('PASS — offscreen voice selection, interruption, stale cancellation and sender checks')
  } finally {
    await page.close()
  }
}
