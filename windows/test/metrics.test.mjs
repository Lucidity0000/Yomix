import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarize } from './metrics.mjs'

const frame = (ms, ...rows) => ({
  ms,
  rows: rows.map(([id, ram, cpuMs]) => ({ id, working: ram * 1048576, cpuMs })),
})
test('sum simultaneous working sets and CPU deltas, tolerate sampling jitter', () => {
  const data = summarize(
    [
      frame(0, [1, 80, 500], [2, 30, 300]),
      frame(1200, [1, 65, 1100], [2, 85, 1500]),
      frame(2100, [1, 100, 1400], [2, 30, 1800]),
    ],
    2,
  )
  assert.equal(data.peak_ram_mib, 150)
  assert.equal(data.median_working_set_mib, 130)
  assert.equal(data.p95_working_set_mib, 150)
  assert.deepEqual(
    data.samples.map((v) => v.cpu_pct_one_core),
    [null, 150, 66.67],
  )
  assert.equal(data.mean_cpu_pct_one_core, 114.29)
  assert.equal(data.observed_cpu_ms, 2400)
  assert.equal(data.intervals_with_process_changes, 0)
  assert.doesNotMatch(JSON.stringify(data), /"(?:rows|id|cpuMs|working)"/)
})
test('exited and newly observed workers never contribute phantom CPU', () => {
  const data = summarize([frame(0, [1, 60, 100], [2, 90, 5000]), frame(1000, [1, 65, 200], [3, 40, 9000])], 1)
  assert.equal(data.mean_cpu_pct_one_core, 10)
  assert.equal(data.intervals_with_process_changes, 1)
})
test('reject partial samples, restarted reader, timer and counter resets', () => {
  const start = frame(0, [1, 60, 900])
  for (const invalid of [
    frame(0, [1, 60, 901]),
    frame(999, [1, 60, 901]),
    frame(1000, [2, 60, 901]),
    frame(1000, [1, 60, 899]),
    frame(1000, [1, 60, 901], [1, 60, 901]),
  ])
    assert.throws(() => summarize([start, invalid], 1))
})
