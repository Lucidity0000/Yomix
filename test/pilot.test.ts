import test from 'node:test'
import assert from 'node:assert/strict'
import { initialState as state } from '../src/types'
import { sample, candidates } from '../src/engine'
import { trials, skipCases } from '../src/pilot'
import { percentile, summary } from '../src/bench'
const p = state.prefs
for (const lang of ['en', 'zh'] as const) {
  test(lang + ' — 50 everyday examples preserve the target reading, script and exact span', () => {
    const examples = trials.filter((t) => t.lang === lang)
    assert.equal(examples.length, 50)
    assert.equal(new Set(examples.map((t) => t.text)).size, 50)
    for (const t of examples) {
      const matched = sample(t.text, lang, p, state, { seed: t.id, now: 0 })
      assert.equal(matched.length, 1, t.id)
      const [m] = matched
      assert.equal(m.entry.ja, t.expected, t.text)
      assert.ok(m.entry.kana.length && m.entry.note[lang] && m.entry.meaning[lang])
      assert.ok(
        m.entry.source[lang].some(
          (s) =>
            s.toLowerCase().replaceAll('’', "'") ===
            t.text.slice(m.start, m.end).toLowerCase().replaceAll('’', "'"),
        ),
      )
      const easy = { [m.entry.id]: { date: 1, ja: t.expected } }
      assert.ok(
        !sample(t.text, lang, p, { ...state, easy }, { seed: t.id }).some((x) => x.entry.id === m.entry.id),
      )
    }
  })
  test(lang + ' — blocked senses remain ineligible despite a wishlist match', () => {
    const checks = skipCases.filter(([l]) => l === lang)
    assert.equal(checks.length, 12)
    for (const [, text, blocked] of checks) {
      assert.ok(
        !candidates(text, lang, p, { ...state, wishlist: [blocked] }).some((m) => m.entry.ja === blocked),
        text,
      )
    }
  })
}
test('the benchmark separates errors, skipped translations and cache usage from latency', () => {
  assert.equal(percentile([], 0.95), null)
  assert.equal(percentile([1, 3, 4, 2], 0.5), 2)
  const stats = summary(
    [1, 2, 3, 1000].map((ms, i) => ({
      trial: 't',
      language: 'zh',
      ms,
      pass: 'repeat',
      outcome: i === 3 ? 'error' : i === 2 ? 'unverified' : 'matched',
      cacheHit: i === 2,
    })),
  )
  assert.deepEqual(stats, {
    trials: 4,
    errors: 1,
    p50: 2,
    p95: 3,
    matches: 2,
    unverified: 1,
    incorrect: 0,
    lookups: 4,
    cacheHits: 1,
  })
})
