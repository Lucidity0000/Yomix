// Linux only. Run with a local MODEL_FILE and matching MODEL_ID (default Qwen).
// YOMU_BASELINE can point at another checkout with dependencies installed.
// --legacy disables OPFS. --private uses a memory-backed browser context.
import { chromium } from 'playwright'
import { build } from 'esbuild'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
const modelFile = resolve(process.env.MODEL_FILE ?? 'artifacts/models/qwen.gguf')
const id = process.env.MODEL_ID || 'qwen'
const fallback = process.argv.includes('--legacy')
const privateWindow = process.argv.includes('--private')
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
    await page.route('**/*', (r) => {
      if (r.request().url() === origin)
        return r.fulfill({ contentType: 'text/html', body: '<!doctype html><input type="file">' })
      unexpected.push(r.request().url())
      return r.abort()
    })
    if (fallback)
      await page.addInitScript(() =>
        Object.defineProperty(navigator.storage, 'getDirectory', { value: undefined }),
      )
    await page.goto(origin)
    await page.addScriptTag({ content: versions[name] })
    await page.locator('input').setInputFiles(modelFile)
    await cdp.send('HeapProfiler.collectGarbage')
    // Sample the same processes each time. A model import uses the existing
    // reader and browser processes and should never start an inference worker.
    const { processInfo } = await sys.send('SystemInfo.getProcessInfo')
    function sample() {
      let renderer = 0,
        total = 0
      for (const { id, type } of processInfo) {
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
      ['ms', 'renderer', 'group'].map((key) => [key, trials.map((t) => t[key]).sort((a, b) => a - b)[1]]),
    ),
  )
}
