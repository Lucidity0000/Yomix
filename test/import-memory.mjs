// Linux only. Run with a local MODEL_FILE and matching MODEL_ID (default Qwen).
// YOMU_BASELINE can point at another checkout with dependencies installed.
// --legacy disables OPFS. --private uses a memory-backed browser context.
// --tabs also checks idle worker release while alternating between two readers.
import { chromium } from 'playwright'
import { build } from 'esbuild'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
const modelFile = resolve(process.env.MODEL_FILE ?? 'artifacts/models/qwen.gguf')
const id = process.env.MODEL_ID || 'qwen'
const fallback = process.argv.includes('--legacy')
const privateWindow = process.argv.includes('--private')
const twoTabs = process.argv.includes('--tabs')
if (twoTabs && id !== 'qwen') throw Error('The two-tab translation fixture uses Qwen.')
const before = process.env.YOMU_BASELINE
if (process.platform !== 'linux') throw Error('PSS measurement requires Linux /proc')
if (!existsSync(modelFile)) throw Error('Provide MODEL_FILE for an already authorized local model.')
async function bundle(root) {
  const result = await build({
    entryPoints: [resolve(root, 'src/ai/models.ts')],
    bundle: true,
    globalName: 'imports',
    write: false,
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
    target: 'chrome111',
  })
  return result.outputFiles[0].text
}
const versions = { current: await bundle('.') }
if (before) versions.before = await bundle(before)
const options = {
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
}
const ephemeral = { offline: true, serviceWorkers: 'block' }
const measure = async (name) => {
  const privateBrowser = privateWindow ? await chromium.launch(options) : undefined
  const context = privateWindow
    ? await privateBrowser.newContext(ephemeral)
    : await chromium.launchPersistentContext('', { ...options, ...ephemeral })
  try {
    const browser = privateBrowser ?? context.browser()
    const sys = await browser.newBrowserCDPSession()
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    const origin = 'https://reader.test/'
    const unexpected = []
    await context.route('**/*', (r) => {
      if (r.request().url() === origin)
        return r.fulfill({ contentType: 'text/html', body: '<!doctype html><input type="file">' })
      if (twoTabs && r.request().url() === origin + 'wasm/wllama.wasm')
        return r.fulfill({ contentType: 'application/wasm', path: 'public/wasm/wllama.wasm' })
      unexpected.push(r.request().url())
      return r.abort()
    })
    if (fallback)
      await context.addInitScript(() =>
        Object.defineProperty(navigator.storage, 'getDirectory', { value: undefined }),
      )
    await page.goto(origin)
    await page.addScriptTag({ content: versions[name] })
    await page.locator('input').setInputFiles(modelFile)
    await cdp.send('HeapProfiler.collectGarbage')
    // Sample the same processes each time. A model import uses the existing
    // reader and browser processes and should never start an inference worker.
    const { processInfo } = await sys.send('SystemInfo.getProcessInfo')
    function sample(processes = processInfo) {
      let renderer = 0,
        total = 0
      for (const { id, type } of processes) {
        try {
          const content = readFileSync('/proc/' + id + '/smaps_rollup', 'utf8')
          const kib = Number(content.match(/^Pss:\s+(\d+)/m)[1])
          total += kib
          if (type === 'renderer') renderer += kib
        } catch (e) {
          if (e.code !== 'ENOENT' && e.code !== 'ESRCH') throw e
        }
      }
      return { renderer, total }
    }
    const start = sample()
    assert.ok(start.renderer)
    const peak = { ...start }
    const update = () => {
      const reading = sample()
      for (const key of Object.keys(peak)) peak[key] = Math.max(peak[key], reading[key])
    }
    const timer = setInterval(update, 100)
    const t0 = performance.now()
    try {
      const installed = await page.evaluate(async (id) => {
        await imports.install(
          id,
          document.querySelector('input').files[0],
          AbortSignal.timeout(300000),
          () => {},
        )
        return imports.installed()
      }, id)
      assert.deepEqual(installed, [id])
      assert.equal(page.workers().length, 0)
      update()
    } finally {
      clearInterval(timer)
    }
    const ms = Math.round(performance.now() - t0)
    await page.reload()
    await page.addScriptTag({ content: versions[name] })
    const tabs = {}
    if (twoTabs) {
      const other = await context.newPage()
      await other.goto(origin)
      await other.addScriptTag({ content: versions[name] })
      const readers = [page, other]
      for (const [step, selected] of [
        ['first', page],
        ['second', other],
        ['return', page],
      ]) {
        await selected.bringToFront()
        // Headless Chromium can report both tabs visible. Simulate visibility
        // only. The file storage, messages and model workers are real.
        for (const tab of readers)
          await tab.evaluate((hidden) => {
            Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
          }, tab !== selected)
        const text = await selected.evaluate(() =>
          imports.infer(
            'qwen',
            [
              {
                role: 'system',
                content:
                  'You are a Japanese translator. Give only one Japanese word, without any extra text.',
              },
              { role: 'user', content: 'Context: The hospital\nTranslate into Japanese: hospital' },
            ],
            AbortSignal.timeout(90000),
            36,
            ['病院'],
          ),
        )
        assert.equal(text, '病院')
        await selected.waitForTimeout(1250)
        assert.equal(selected.workers().length, 1)
        const workers = readers.flatMap((tab) => tab.workers()).length
        if (name === 'current') assert.equal(workers, 1)
        // The second tab can have a separate renderer. Resample the live set.
        const live = await sys.send('SystemInfo.getProcessInfo')
        tabs[step] = Math.round(sample(live.processInfo).renderer / 1024)
        console.log(name, step, 'renderer PSS MiB', tabs[step], 'workers', workers)
      }
      await Promise.all(readers.map((tab) => tab.evaluate(() => imports.release())))
    }
    const ok = await page.evaluate(async (id) => {
      const data = await imports.readModel(id)
      const valid = data.size === imports.models[id].size && (await data.slice(0, 4).text()) === 'GGUF'
      const backend = data instanceof File ? 'OPFS' : 'IndexedDB'
      await imports.remove(id)
      return { valid, backend, remaining: await imports.installed() }
    }, id)
    assert.deepEqual(ok, { valid: true, backend: fallback ? 'IndexedDB' : 'OPFS', remaining: [] })
    assert.deepEqual(unexpected, [])
    const row = {
      name,
      ms,
      renderer: Math.round((peak.renderer - start.renderer) / 1024),
      group: Math.round((peak.total - start.total) / 1024),
      ...tabs,
    }
    console.log(row)
    return row
  } finally {
    await context.close()
    await privateBrowser?.close()
  }
}
console.log(
  'Model',
  id,
  fallback ? 'IndexedDB' : 'OPFS',
  privateWindow ? 'private' : 'persistent',
  'PSS increase in MiB',
)
const rows = []
for (let i = 0; i < 3; i++) {
  const order = Object.keys(versions)
  if (i % 2 === 0) order.reverse()
  for (const name of order) rows.push(await measure(name))
}
for (const name of Object.keys(versions)) {
  const trials = rows.filter((row) => row.name === name)
  console.log(
    name,
    'median',
    Object.fromEntries(
      Object.keys(trials[0])
        .filter((key) => key !== 'name')
        .map((key) => [key, trials.map((t) => t[key]).sort((a, b) => a - b)[1]]),
    ),
  )
}
