// Run from the project root with node --import tsx scripts/benchmark.ts.
// Samples the same fixed stories and settings locally without saving any text.
import { performance } from 'node:perf_hooks'
import { cpus } from 'node:os'
import assert from 'node:assert/strict'
import { initialState } from '../src/types'
import { samples, type Story } from '../src/stories'

const stories = [...samples.en, ...samples.zh]
const runs = 500
const started = performance.now()
const { sample, candidates } = await import('../src/engine')
const loaded = performance.now()
function read(story: Story) {
  return sample(story.text, story.lang, initialState.prefs, initialState, { seed: story.title, now: 0 })
}
const expected = stories.map(read)
const firstPass = performance.now()

// Warm both language indexes and let the JS runtime optimize hot functions.
for (let i = 0; i < 25; i++) stories.forEach(read)
const timings = stories.map(() => [] as number[])
for (let i = 0; i < runs; i++) {
  for (let j = 0; j < stories.length; j++) {
    const begin = performance.now()
    const actual = read(stories[j])
    timings[j].push(performance.now() - begin)
    assert.deepEqual(actual, expected[j])
  }
}

function stats(times: number[]) {
  times.sort((a, b) => a - b)
  const quantile = (q: number) => times[Math.ceil(times.length * q) - 1].toFixed(4)
  return { runs: times.length, p50_ms: quantile(0.5), p95_ms: quantile(0.95) }
}

const report = stories.map((story, i) => ({
  story: story.lang + '/' + story.id,
  units_utf16: story.text.length,
  eligible: candidates(story.text, story.lang, initialState.prefs, initialState).length,
  shown: expected[i].length,
  ...stats(timings[i]),
}))
console.log(process.version, process.platform, process.arch, cpus()[0]?.model)
console.log('Engine import including TypeScript loader (ms)', (loaded - started).toFixed(3))
console.log(
  'First pass through all stories, including both index builds (ms)',
  (firstPass - loaded).toFixed(3),
)
console.table(report)
console.log('Combined warm timings', stats(timings.flat()))
console.log(
  'Peak process RSS, including Node and test runner (MiB)',
  (process.resourceUsage().maxRSS / 1024).toFixed(1),
)
console.log(
  'Dictionary matching and sampling only. Excludes browser rendering, devices, models and power use.',
)
