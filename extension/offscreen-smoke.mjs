import assert from 'node:assert/strict'
import { join } from 'node:path'

// Run the packaged offscreen document's message handler against a controlled
// voice inventory. An OS voice or extension installation is not required.
export async function checkOffscreen(browser, dir) {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const modules = []
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (url === 'https://yomu.test/')
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
    modules.push(url)
    if (url === 'https://yomu.test/inference.js')
      return route.fulfill({ contentType: 'text/javascript', path: join(dir, 'inference.js') })
    return route.abort()
  })
  try {
    await page.goto('https://yomu.test/')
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
      const getURL = (file) => 'https://yomu.test/' + file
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
    await page.evaluate(async () => {
      await deliver({ type: 'release', id: '' })
      await deliver({ type: 'local', id: 'untrusted', model: 'qwen' }, true)
    })
    assert.deepEqual(modules, [])
    const cancelled = await page.evaluate(async () => {
      const pending = deliver({ type: 'local', id: 'first', model: 'qwen', ctx: {} })
      await deliver({ type: 'stop', id: 'first' })
      return pending
    })
    assert.equal(cancelled, null)
    assert.deepEqual(modules, ['https://yomu.test/inference.js'])
    assert.deepEqual(errors, [])
    console.log('PASS — offscreen voice selection, interruption, stale cancellation and sender checks')
  } finally {
    await page.close()
  }
}

// Reuse a verified model already imported in a temporary portable-reader
// context. This checks the packaged MV3 scripts and CSP without a site grant.
export async function checkOffscreenModel(context, dir, origin) {
  const page = await context.newPage()
  const files = new Set([
    'offscreen.html',
    'offscreen.js',
    'inference.js',
    'wllama-worker.js',
    'wasm/wllama.wasm',
  ])
  const loaded = new Set()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const serve = (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname.slice(1)
    if (url.origin !== origin || !files.has(path)) {
      errors.push(url.origin + url.pathname)
      return route.abort()
    }
    loaded.add(path)
    return route.fulfill({ path: join(dir, path) })
  }
  await context.route('**/*', serve)
  try {
    await page.addInitScript(() => {
      window.chrome ??= {}
      const getURL = (file) => new URL(file, location.href).href
      chrome.runtime = {
        id: 'fixture',
        getURL,
        onMessage: {
          addListener(handler) {
            const sender = { id: 'fixture', url: getURL('worker.js') }
            window.deliver = (q) =>
              new Promise((resolve) => {
                if (handler(q, sender, resolve) !== true) resolve()
              })
          },
        },
      }
    })
    await page.goto(origin + '/offscreen.html')
    assert.ok(!loaded.has('inference.js'))
    const text = await page.evaluate(() =>
      deliver({
        type: 'local',
        model: 'qwen',
        id: 'test',
        ctx: {
          lang: 'en',
          register: 'neutral',
          source: 'hospital',
          sentence: 'The hospital',
          target: { id: 'hospital', kind: 'word', ja: '病院' },
        },
      }),
    )
    assert.equal(text?.trim().replace(/[。！]$/u, ''), '病院')
    assert.deepEqual(loaded, files)
    assert.equal(page.workers().length, 1)
    await page.evaluate(() => deliver({ type: 'release', id: '' }))
    for (let i = 0; i < 100 && page.workers().length; i++) await page.waitForTimeout(50)
    assert.equal(page.workers().length, 0)
    assert.deepEqual(errors, [])
    console.log(
      'PASS — packaged offscreen CSP, local Qwen inference and worker release with simulated messaging',
    )
  } finally {
    await context.unroute('**/*', serve)
    await page.close()
  }
}
