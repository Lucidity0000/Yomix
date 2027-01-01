import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush, setTimeout as wait } from 'node:timers/promises'
import { OverlayChecks, overlayModel } from '../src/ai/overlay'
import { initialState as s, normalizeState } from '../src/types'
import { candidates } from '../src/engine'
const prefs = { ...s.prefs, min: 'N5' as const, max: 'N5' as const }
const text = 'Not shared. The hospital. Another sentence.'
const hospital = candidates(text, 'en', prefs, s).find((m) => m.entry.ja === '病院')!
const confirm = (checks: OverlayChecks, scope = 'one') =>
  checks.check(scope, 'qwen', text, hospital, 'en', prefs)

test('cross-app inference requires a local model, permission, and sufficient battery', () => {
  const state = normalizeState({ ...s, overlayModel: 'qwen' })
  assert.equal(overlayModel(s, false), undefined)
  for (const model of ['hymt3', 'plamo', 'plamo2', 'qwen'] as const) {
    assert.equal(overlayModel(normalizeState({ ...s, overlayModel: model }), false), model)
  }
  assert.equal(overlayModel(state, false), 'qwen')
  assert.equal(overlayModel(state, true), undefined)
  assert.equal(overlayModel({ ...state, battery: 'off' }, true), 'qwen')
  assert.equal(overlayModel({ ...state, battery: 'on' }, false), undefined)
  assert.equal(overlayModel({ ...state, paused: true }, false), undefined)
  for (const mode of ['vox', 'cloud', 'local', 'file://', '__proto__'])
    assert.equal(overlayModel({ ...state, overlayModel: mode as never }, false), undefined)
})
test('duplicates coalesce, use one sentence and cache only the exact model, language, scope and form', async () => {
  const requests: string[] = []
  let changed = 0
  const checks = new OverlayChecks(
    async (model, ctx) => {
      requests.push(model + ' ' + ctx.sentence)
      return '病院'
    },
    () => changed++,
    0,
  )
  assert.equal(confirm(checks), false)
  assert.equal(confirm(checks, 'two'), false)
  assert.equal(checks.pending, 1)
  checks.retain(new Set(['two']))
  await wait(15)
  assert.deepEqual(requests, ['qwen The hospital'])
  assert.equal(changed, 1)
  assert.equal(checks.pending, 0)
  assert.equal(confirm(checks, 'three'), true)
  assert.equal(checks.check('three', 'plamo', text, hospital, 'en', prefs), false)
  assert.equal(checks.check('four', 'qwen', text, hospital, 'en', { ...prefs, register: 'polite' }), false)
  assert.equal(checks.pending, 2)
  checks.clear()
  assert.equal(confirm(checks), false)
  checks.clear()
})
test('unsettled scroll and offscreen items are dropped before inference', async () => {
  let calls = 0
  const checks = new OverlayChecks(
    async () => {
      calls++
      return '病院'
    },
    () => assert.fail('should be cancelled'),
    10,
  )
  confirm(checks)
  checks.retain(new Set())
  await wait(25)
  assert.equal(calls, 0)
  assert.equal(checks.pending, 0)
  assert.equal(checks.check('no', 'qwen', text, hospital, 'en', { ...prefs, min: 'N1', max: 'N1' }), false)
  assert.equal(checks.pending, 0)
  assert.equal(checks.check('no', undefined, text, hospital, 'en', prefs), true)
})
test('a late model response cannot revive a revoked, scrolled or erased overlay', async () => {
  for (const mode of ['revoke', 'clear', 'power']) {
    let signal: AbortSignal | undefined
    let complete: (result: string) => void = () => {}
    let changes = 0
    const checks = new OverlayChecks(
      (_model, _ctx, abort) => {
        signal = abort
        return new Promise((done) => {
          complete = done
        })
      },
      () => changes++,
      0,
    )
    confirm(checks)
    await wait(10)
    assert.ok(signal && !signal.aborted)
    if (mode === 'revoke') checks.retain(new Set())
    else if (mode === 'clear') checks.clear()
    else checks.check('one', undefined, text, hospital, 'en', prefs)
    assert.ok(signal.aborted)
    complete('病院')
    await wait(5)
    assert.equal(changes, 0)
    assert.equal(checks.pending, 0)
    assert.equal(confirm(checks), false)
    checks.clear()
  }
})
test('an incorrect or unavailable translator leaves the source visible and never loops', async () => {
  let calls = 0
  const checks = new OverlayChecks(
    async () => {
      if (++calls === 1) return '病院ではない'
      throw Error('offline')
    },
    () => {},
    0,
  )
  confirm(checks)
  await wait(10)
  assert.equal(confirm(checks), false)
  assert.equal(checks.pending, 0)
  checks.clear()
  confirm(checks)
  await wait(10)
  assert.equal(confirm(checks), false)
  assert.equal(checks.pending, 0)
  assert.equal(calls, 2)
})
test('the queue is bounded and changing a snippet invalidates its existing check', () => {
  const checks = new OverlayChecks(
    async () => '病院',
    () => {},
  )
  for (let i = 0; i < 100; i++)
    checks.check(String(i), 'qwen', text.replace('hospital.', 'hospital ' + i + '.'), hospital, 'en', prefs)
  assert.equal(checks.pending, 12)
  checks.retain(new Set(['1']))
  assert.equal(checks.pending, 1)
  confirm(checks, '1')
  assert.equal(checks.pending, 1)
  checks.clear()
})
test('a rejected identical spelling never counts as a cached inference', () => {
  const checks = new OverlayChecks(
    async () => assert.fail(),
    () => assert.fail(),
  )
  for (const word of ['夜市', '公園']) {
    const m = candidates(word, 'zh', s.prefs, s).find((m) => m.entry.ja === word)!
    assert.equal(checks.check(word, 'qwen', word, m, 'zh', s.prefs), false)
  }
  assert.equal(checks.pending, 0)
  assert.equal(checks.cacheHits, 0)
})
test('a stalled runner cannot hold the overlay queue indefinitely', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let signal: AbortSignal | undefined
  const checks = new OverlayChecks(
    async (_model, _ctx, abort) => {
      signal = abort
      return new Promise(() => {})
    },
    () => {},
    0,
    5,
  )
  confirm(checks)
  // Start the runner before advancing its deadline. On a busy event loop a
  // single wall-clock sleep can expire before the runner even starts.
  t.mock.timers.tick(0)
  t.mock.timers.tick(4)
  assert.equal(signal?.aborted, false)
  assert.equal(checks.pending, 1)
  t.mock.timers.tick(1)
  await flush()
  assert.equal(signal?.aborted, true)
  assert.equal(checks.pending, 0)
  assert.equal(confirm(checks), false)
  assert.equal(checks.cacheHits, 1)
})
