import assert from 'node:assert/strict'
import test from 'node:test'
import { Immersion } from '../src/immersion'
import { initialState, normalizeState, type State } from '../src/types'
import { encodeBackup, decodeBackup } from '../src/vocabularyTransfer'
import { hasBookmark, membership } from '../src/phrasebook'
import { manualMatches } from '../src/extras'

test('partial local damage preserves valid siblings and keeps damaged data out of sync', () => {
  const good = { count: 1, posts: 1, last: 0, due: 100 }
  const local = {
    history: { train: good, other: null, broken: { ...good, posts: 5 } },
    saved: { train: 0, invalid: -1 },
    forms: { train: ['電車'], other: 'wrong type' },
    easy: { train: { date: 5, ja: '電車' }, broken: null },
    collections: {
      trip: { name: 'Travel', ids: ['train', 'train', null, 'unknown'] },
      bad: { ids: null },
      extra: null,
    },
    sync: { stage: 'active' },
    wishlist: ['駅', {}, ''],
  } as unknown as State
  const original = structuredClone(local)
  let repaired = 0
  const state = normalizeState(local, () => repaired++)
  assert.equal(repaired, 1)
  assert.equal(state.sync?.quarantined, true)
  assert.deepEqual(local, original)
  assert.deepEqual(decodeBackup(encodeBackup(state)), {
    history: { train: good },
    saved: { train: 0 },
    forms: { train: ['電車'] },
    easy: { train: { date: 5, ja: '電車' } },
    collections: { trip: { name: 'Travel', ids: ['train'] } },
    wishlist: ['駅'],
  })
  assert.deepEqual(
    normalizeState(state, () => repaired++),
    state,
  )
  assert.equal(repaired, 1)
  assert.ok(hasBookmark(state, { id: 'train', ja: '電車' }))
  assert.doesNotThrow(() =>
    normalizeState({ forms: null, collections: null, saved: null, history: null } as unknown as State),
  )
})
test('replaying an explicit membership update cannot remove a concurrently added entry', () => {
  const item = manualMatches('趕上了', 'zh')[0]
  const s = { ...initialState, collections: { trip: { name: 'Trip', ids: [] } } }
  const next = { ...s, ...membership(s, item, 'trip', true) }
  assert.deepEqual(next.collections.trip.ids, [item.id])
  assert.deepEqual(membership(next, item, 'trip', true), {})
  assert.deepEqual(membership(s, item, 'trip', false), {})
  assert.deepEqual(membership(initialState, item, 'trip', true), {})
})
test('undo restores all eligible occurrences of one marked sense, never a different mark', () => {
  const text = 'I made it in time for the train. I made it in time! I woke up early.'
  const mode = new Immersion(text, 'en')
  const eligible = () => mode.eligible(initialState, new Set())
  const all = eligible()
  assert.equal(all.length, 3)
  const easy = Object.fromEntries(all.map((p) => [p.entry.id, { ja: p.entry.ja, date: 1 }]))
  assert.equal(mode.eligible({ ...initialState, easy }, new Set()).length, 0)
  assert.equal(eligible().length, 0)
  mode.restore('', all[0].entry.id, 2)
  assert.equal(eligible().length, 0)
  mode.restore('', all[0].entry.id, 1)
  assert.deepEqual(eligible(), all.slice(0, 2))
})
