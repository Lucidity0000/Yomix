// Optional, local-only translator integration. See TRANSLATORS.md before use.
import assert from 'node:assert/strict'
import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

const inputs = [
  ['plamo', 'PLAMO_08B_FILE'],
  ['plamo2', 'PLAMO_2B_FILE'],
  ['hymt3', 'HY_MT3_FILE'],
]
const preflight = process.argv.includes('--preflight')
const selected = inputs.filter(([, name]) => {
  if (preflight || process.env[name]) return true
  console.log('SKIP', name, 'is unset. No import or inference attempted.')
  return false
})
if (!selected.length) process.exit(0)
const { chromium } = await import('playwright')
const { build } = await import('esbuild')
const reader = resolve('artifacts/Yomu.html')
assert(existsSync(reader), 'Build Yomu before running this test.')
const origin = 'https://yomu.test/Yomu.html'
const passages = [
  { lang: 'en', text: 'The train. I made it in time!', word: 'train', phrase: 'made it in time' },
  { lang: 'zh', text: '火車來了。我趕上了！', word: '火車', phrase: '趕上了' },
]
// Use the app's actual importer for already authorized files. No interaction
// with the consent checkbox, no download code path and no IndexedDB seeding.
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      export { models, install, installed, release, infer } from './src/ai/models'
      export { basic, selectEngine, translate } from './src/ai/service'
      export { hyPrompt, plamoPrompt, contextFor, align } from './src/ai/context'
      export { candidates } from './src/engine'
      export { initialState } from './src/types'
    `,
  },
  define: { 'process.env.NODE_ENV': '"production"' },
  bundle: true,
  write: false,
  globalName: 'testAPI',
  minify: true,
  target: 'chrome111',
})
const browserOptions = {
  executablePath:
    process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
}
// A disposable, disk-backed profile avoids the lower in-memory storage
// limits imposed on large models in Chromium incognito sessions.
async function run(id, env) {
  const context = await chromium.launchPersistentContext('', {
    ...browserOptions,
    offline: true,
    serviceWorkers: 'block',
  })
  const blocked = [],
    errors = []
  try {
    await context.route('**/*', (route) => {
      const request = route.request()
      if (request.url() === origin && request.isNavigationRequest() && request.method() === 'GET')
        return route.fulfill({ path: reader, contentType: 'text/html;charset=utf-8' })
      blocked.push(request.url())
      return route.abort()
    })
    const p = await context.newPage()
    p.setDefaultTimeout(15000)
    p.on('pageerror', (e) => errors.push(e.message))
    const btn = (name) => p.getByRole('button', { name, exact: true })
    const settings = async () => {
      await btn('Settings').click()
      await btn('Translation & tutor').click()
    }
    const article = async (text) => {
      await btn('New text').click()
      await p.locator('#article').fill(text)
      await btn('Start reading').click()
      await p.locator('#article').waitFor({ state: 'hidden' })
    }
    const level = (value, register = 'neutral') =>
      p.evaluate(
        ({ value, register }) => {
          const key = 'yomu-v1'
          const s = JSON.parse(localStorage.getItem(key) || '{}')
          const prefs = { ...s.prefs, min: value, max: value, register }
          localStorage.setItem(key, JSON.stringify({ ...s, prefs, battery: 'off', adaptive: false }))
          dispatchEvent(new StorageEvent('storage', { key }))
        },
        { value, register },
      )
    await p.goto(origin)
    await p.locator('.prose').waitFor()
    assert.equal(await p.evaluate(() => navigator.onLine), false)
    await p.addScriptTag({ content: bundle.outputFiles[0].text })
    const model = await p.evaluate((id) => window.testAPI.models[id], id)
    const row = p.locator('.model').filter({ hasText: model.name })
    await settings()
    await row.getByText('Import GGUF').click()
    assert.equal(await p.getByLabel('Local GGUF file').isDisabled(), true)
    assert.equal(await p.getByRole('checkbox').isChecked(), false)
    await p.keyboard.press('Escape')
    await p.evaluate(() => {
      const input = document.createElement('input')
      input.type = 'file'
      input.id = 'fixture'
      input.hidden = true
      document.body.appendChild(input)
    })
    const input = p.locator('#fixture')
    if (preflight) {
      await input.setInputFiles({
        name: 'invalid.gguf',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('GGUF'),
      })
    } else {
      const file = resolve(process.env[env])
      const stat = statSync(file)
      assert(stat.isFile() && stat.size === model.size, env + ' must identify the exact ' + model.file)
      await input.setInputFiles(file)
    }
    const start = performance.now()
    const result = await p.evaluate(async (id) => {
      const api = window.testAPI
      const file = document.querySelector('#fixture').files[0]
      if (!(file instanceof File)) throw new Error('Missing local GGUF')
      let progress = 0,
        error
      try {
        await api.install(id, file, AbortSignal.timeout(300000), (n) => {
          progress = n
        })
      } catch (e) {
        error = e.message
      }
      return { progress, error, installed: await api.installed() }
    }, id)
    if (preflight) {
      assert.match(result.error, /Choose the exact/)
      assert.deepEqual(result.installed, [])
    } else {
      assert.equal(result.error, undefined, result.error && result.progress + '% imported. ' + result.error)
      assert.equal(result.progress, 100)
      assert.deepEqual(result.installed, [id])
      console.log(model.name, 'verified and imported in', Math.round(performance.now() - start), 'ms')
    }
    // Observe raw completions separately from the UI's accept/reject status.
    // An unverified translation must be rejected even if it looks plausible.
    for (const passage of passages)
      for (const register of ['neutral', 'polite']) {
        const check = await p.evaluate(
          async ({ passage, register, id, preflight }) => {
            const api = window.testAPI
            const { lang, text } = passage
            const prefs = { ...api.initialState.prefs, register, min: 'N4', max: 'N4' }
            const matches = api.candidates(text, lang, prefs, api.initialState)
            if (matches.length !== 1) throw new Error('Expected one N4 fixture expression')
            const ctx = api.contextFor(text, matches[0], lang, register)
            const prompt = id === 'hymt3' ? api.hyPrompt(ctx) : api.plamoPrompt(ctx)
            const data = { prompt, source: ctx.source, expected: ctx.target.ja }
            if (preflight) return data
            api.selectEngine({ ...api.basic, mode: id })
            const before = performance.now()
            const input = id === 'hymt3' ? [{ role: 'user', content: prompt }] : prompt
            const raw = await api.infer(id, input, AbortSignal.timeout(95000), 36)
            const ms = Math.round(performance.now() - before)
            const accepted = !!api.align(ctx, raw, prefs, {})
            const outside = !!api.align(ctx, raw, { ...prefs, min: 'N5', max: 'N5' }, {})
            const checked = await api.translate(ctx, AbortSignal.timeout(95000))
            const verified = !!api.align(ctx, checked, prefs, {})
            return { ...data, raw, accepted, outside, ms, checked, verified }
          },
          { passage, register, id, preflight },
        )
        const style = register === 'neutral' ? 'plain' : 'polite'
        assert.equal(check.source, passage.phrase)
        assert.equal(check.expected, style === 'plain' ? '間に合った' : '間に合いました')
        if (id === 'hymt3') {
          assert(check.prompt.endsWith('[Source Text]\n' + passage.phrase))
          assert(check.prompt.includes('Use ' + style + ' Japanese'))
          assert(!check.prompt.includes(check.expected))
        } else {
          assert(
            check.prompt.includes(
              '<|plamo:val|>' + (passage.lang === 'zh' ? 'zh-hant' : 'en') + '<|plamo:msg|>' + passage.phrase,
            ),
          )
          assert(check.prompt.endsWith('<|plamo:val|>' + style + '<|plamo:msg|>'))
        }
        if (preflight) continue
        console.log(
          model.name,
          passage.lang,
          style,
          JSON.stringify(check.raw),
          check.accepted ? 'verified' : 'rejected',
          check.ms,
          'ms',
        )
        assert.match(check.raw, /[\p{Script=Hiragana}\p{Script=Katakana}]/u)
        assert.doesNotMatch(check.raw, /<\|plamo:/)
        assert.notEqual(check.raw, check.source)
        assert.equal(check.accepted, check.raw.trim().replace(/[。！]$/u, '') === check.expected)
        assert.equal(check.verified, check.checked.trim().replace(/[。！]$/u, '') === check.expected)
        if (check.checked) assert.ok(check.expected.startsWith(check.checked) || check.verified)
        assert.equal(check.outside, false)
      }
    await p.evaluate(() => window.testAPI.release())
    await p.reload()
    await p.locator('.prose').waitFor()
    if (!preflight) {
      await settings()
      await row.getByText('Use model').click()
      await row.getByText('Active').waitFor()
      await btn('Reader').click()
    }
    await level('N4')
    await article(passages[0].text)
    const word = p.locator('.prose .word')
    assert.equal(await word.textContent(), '間に合った')
    if (!preflight) {
      await word.click()
      await btn('Explain').click()
      await btn('Study with tutor').click()
      await btn('Check wording').click()
      await p
        .locator('.tutor')
        .getByText(/Working with (PLaMo|Hy-MT3)/)
        .waitFor()
      await btn('Cancel').click()
      assert.equal(await p.locator('.tutor [role=status]').count(), 0)
      await btn('Check wording').click()
      const done = p.locator('.tutor .source-line[role=status], .tutor [role=alert]')
      const status = await done.innerText({ timeout: 105000 })
      assert.match(status, /matches this dictionary form|Couldn’t verify this wording/)
      console.log(model.name, 'cancelled, retried and completed', status)
      await p.keyboard.press('Escape')
      await settings()
      await p.getByRole('switch', { name: 'Check context while reading' }).click()
      await level('N1')
      await btn('Reader').click()
    }
    const busy = p.getByText(/Checking visible phrases/)
    for (const passage of passages) {
      await level('N1')
      await article(passage.text)
      assert.equal(await p.locator('.prose').textContent(), passage.text)
      assert.equal(await p.locator('.prose [data-check],.prose .word').count(), 0)
      await level('N5', 'polite')
      if (preflight) {
        assert.equal(await word.getAttribute('data-source'), passage.word)
        continue
      }
      await busy.waitFor()
      assert.deepEqual(await p.locator('.prose [data-check]').allTextContents(), [passage.word])
      await busy.waitFor({ state: 'hidden', timeout: 105000 })
      const final = await p.locator('.prose').textContent()
      assert([passage.text, passage.text.replace(passage.word, '電車')].includes(final))
      console.log(model.name, passage.lang, 'N5 automatic result', final)
    }
    if (!preflight) {
      const history = () => p.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1')).history)
      const before = await history()
      assert(Object.keys(before).length > 0)
      await settings()
      await row.getByRole('button', { name: /Remove/ }).click()
      await btn('Remove model').click()
      await row.getByText('Import GGUF').waitFor()
      assert.deepEqual(await history(), before)
    }
    assert.deepEqual(errors, [])
    assert.deepEqual(blocked, [])
    console.log(
      preflight ? 'PREFLIGHT ONLY — no weights or inference' : 'PASS — offline import and inference',
      model.name,
    )
  } finally {
    await context.close()
  }
}
const failed = []
for (const [id, env] of selected) {
  try {
    await run(id, env)
  } catch (cause) {
    failed.push(new Error(env + ' test failed', { cause }))
  }
}
if (failed.length) throw new AggregateError(failed, 'Translator verification failed')
