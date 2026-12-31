// Run from the checkout being measured. This also works when comparing an
// older revision with a copy of this script. Use the same Node version for both.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

assert.ok(global.gc, 'Run with node --expose-gc --import tsx scripts/session-memory.mjs')
const source = (file) => pathToFileURL(resolve('src', file)).href
globalThis.location = new URL('https://yomu.test/')
const { initialState } = await import(source('types.ts'))
const { samples } = await import(source('stories.ts'))
const { sample, clearCache } = await import(source('engine.ts'))
const { ReadingSession } = await import(source('media/units.ts'))

function memory() {
  global.gc()
  global.gc()
  const { heapUsed, arrayBuffers } = process.memoryUsage()
  return (heapUsed + arrayBuffers) / 1048576
}

for (const story of [...samples.en, ...samples.zh])
  sample(story.text, story.lang, initialState.prefs, initialState)
const session = new ReadingSession()
const before = memory()
const read = (i) =>
  session.run(
    'I made it in time for the train. I will go to the station. ' + i,
    'en',
    'cue-' + i,
    'group-' + Math.floor(i / 100),
  )
let shown = 0
for (let i = 0; i < 5000; i++) {
  const unit = read(i)
  for (const m of unit.getMatches(initialState)) {
    unit.appeared.add(m.start)
    shown++
  }
}
const after = memory()
clearCache()
const cleared = memory()
// Exercise the session after measuring so the runtime must keep it alive.
assert.ok(read(0).appeared.size > 0)
assert.ok(read(4999).appeared.size > 0)
console.log('Node', process.version, '· heap + ArrayBuffers after GC')
console.log('5,000 passages with', shown, 'highlights added', (after - before).toFixed(2), 'MiB')
console.log('Clearing both matching indexes freed', (after - cleared).toFixed(2), 'MiB')
