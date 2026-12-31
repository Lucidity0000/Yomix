import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  decodeBackup,
  encodeBackup,
  importForDevice,
  mergeBackup,
  transferLimit,
} from '../src/vocabularyTransfer'
import { initialState, type Learning } from '../src/types'
import { parseLesson, reviewLater } from '../src/learning'
import { lookup } from '../src/lookup'
import { dictionary } from '../src/dictionary'

const fresh = (): Learning => ({ history: {}, easy: {}, saved: {}, wishlist: [] })
const history = lookup(lookup(undefined, true, 1200), false, 1500)
const payload: Learning = {
  history: { 'in-time': reviewLater(history, history.due + 1) },
  saved: { train: 1284 },
  easy: { 'in-time': { ja: '間に合わなかった', date: 1830 } },
  wishlist: parseLesson('駅,〜わけではない,"a,b","two\nlines",🚆'),
}
const modified = (fields: Record<string, unknown>) =>
  JSON.stringify({ format: 'yomu-vocabulary-1', ...payload, ...fields })

test('backup round trip includes reviewed history, independent lookups and native sense forms', () => {
  assert.deepEqual(decodeBackup(encodeBackup(fresh())), fresh())
  assert.deepEqual(decodeBackup('\ufeff' + encodeBackup(payload) + '\r\n'), payload)
  for (const entry of dictionary.filter((e) => e.id === 'in-time')) {
    const native = { ...payload, easy: { [entry.id]: { ja: entry.ja, date: 1234 } } }
    assert.deepEqual(decodeBackup(encodeBackup(native)), native)
  }
  // Reopening a word in the same unit does not necessarily move its due date.
  const overdue = lookup(history, false, history.due + 1)
  assert.ok(overdue.due < overdue.last)
  assert.deepEqual(
    decodeBackup(encodeBackup({ ...payload, history: { train: overdue } })).history.train,
    overdue,
  )
})
test('export and import project only the allowed learning fields', () => {
  const extras = {
    ...initialState,
    ...payload,
    sites: { 'private.test': { status: 'enabled' } },
    language: 'zh',
    apiKey: 'session-key',
    overlayModel: 'qwen',
    overlayCacheRevision: 54,
    eraseRevision: 43,
    paused: true,
    history: { 'in-time': { ...payload.history['in-time'], text: 'private article', author: 'Person' } },
    easy: { 'in-time': { ...payload.easy['in-time'], url: 'https://private.test/secret' } },
  }
  const text = encodeBackup(extras)
  assert.doesNotMatch(text, /private|Person|session-key|sites|paused|qwen|Revision/)
  assert.deepEqual(decodeBackup(text), payload)
  assert.deepEqual(decodeBackup(modified(extras)), payload)
  const patch = importForDevice(initialState, decodeBackup(modified(extras)))
  assert.deepEqual(Object.keys(patch).sort(), ['easy', 'history', 'saved', 'wishlist'])
  const merged = mergeBackup(initialState, payload)
  assert.ok(merged.importedHistory)
  assert.deepEqual(decodeBackup(encodeBackup(merged)), payload)
  assert.deepEqual(decodeBackup(modified({ importedHistory: merged.importedHistory })), payload)
})
test('merging snapshots is repeatable, preserves every local term and never accumulates duplicate counts', () => {
  const local: Learning = {
    saved: { train: 1999, station: 2001 },
    easy: { 'in-time': { ja: '間に合った', date: 2100 }, train: { ja: '電車', date: 1700 } },
    history: { 'in-time': { count: 5, posts: 4, last: 1000, due: 2000 }, train: history },
    wishlist: ['station', '駅'],
  }
  const original = structuredClone(local)
  const before = structuredClone(payload)
  const result = mergeBackup(local, payload)
  assert.deepEqual(result.history['in-time'], { ...payload.history['in-time'], count: 5, posts: 4 })
  assert.deepEqual(result.history.train, history)
  assert.deepEqual(result.easy, local.easy)
  assert.deepEqual(result.saved, local.saved)
  assert.deepEqual(result.wishlist, ['station', ...payload.wishlist])
  assert.deepEqual(mergeBackup(result, payload), result)
  assert.deepEqual(mergeBackup(result, local), result)
  assert.deepEqual(local, original)
  assert.deepEqual(payload, before)
  const copied = mergeBackup(fresh(), payload)
  assert.notEqual(copied.history['in-time'], payload.history['in-time'])
  assert.notEqual(copied.easy['in-time'], payload.easy['in-time'])
})
test('schedule resolution uses lookup time, review count and then latest due time', () => {
  const make = (last: number, reviews: number, due: number) => ({
    ...fresh(),
    history: { train: { ...history, last, reviews, due } },
  })
  const first = make(2, 2, 30)
  const next = make(2, 2, 40)
  const moreReviews = make(2, 3, 35)
  const newest = make(3, 1, 20)
  assert.deepEqual(mergeBackup(first, next), next)
  assert.deepEqual(mergeBackup(next, first), next)
  const { importedHistory, ...updated } = mergeBackup(next, moreReviews)
  assert.deepEqual(updated, moreReviews)
  assert.deepEqual(importedHistory, {
    train: [
      [
        [2, 1, 2],
        [2, 1, 3],
      ],
    ],
  })
  assert.deepEqual(mergeBackup(moreReviews, newest).history.train, { ...newest.history.train, reviews: 3 })
})
test('wishlist transfer trims and deduplicates terms, including multiple complete lessons', () => {
  const terms = Array.from({ length: 5001 }, (_, i) => 'word ' + i)
  const data = decodeBackup(modified({ wishlist: [' 駅 ', '駅', ...terms, 'x'.repeat(96)] }))
  assert.deepEqual(data.wishlist, ['駅', ...terms, 'x'.repeat(96)])
  assert.deepEqual(decodeBackup(encodeBackup(data)), data)
})
test('malformed, incompatible and spoofed records fail as a whole', () => {
  for (const text of ['', 'null', '{', '[]', '42', '{}', '"hello"', JSON.stringify(payload)]) {
    assert.throws(() => decodeBackup(text))
  }
  for (const fields of [
    { format: 'other' },
    { saved: undefined },
    { easy: null },
    { history: [] },
    { wishlist: 'x' },
    { saved: { unknown: 123 } },
    { history: { constructor: history } },
    { saved: { ['__proto__']: 123 } },
    { easy: { train: { date: 2000, ja: '駅' } } },
    { easy: { train: { date: -1, ja: '電車' } } },
    { easy: { train: { date: 2000, ja: '電車<script>' } } },
    { saved: { train: 8640000000000001 } },
    { saved: { train: '1234' } },
    { saved: { train: 1.2 } },
    { history: { train: null } },
    ...[
      { count: 1, posts: 2 },
      { count: 0, posts: 0 },
      { count: Number.MAX_SAFE_INTEGER + 1 },
      { reviews: -1 },
      { last: 1.2 },
      { due: null },
    ].map((invalid) => ({ history: { train: { ...history, ...invalid } } })),
    ...[true, null, 123, ' ', '\ud800', 'x'.repeat(97), {}].map((bad) => ({ wishlist: ['word', bad] })),
  ])
    assert.throws(() => decodeBackup(modified(fields)))
  assert.equal(Object.getPrototypeOf(fresh().saved), Object.prototype)
})
test('limit is measured in UTF-8 bytes and consistently enforced for both directions', () => {
  const text = encodeBackup(payload)
  const padded = text + ' '.repeat(transferLimit - Buffer.byteLength(text))
  assert.deepEqual(decodeBackup(padded), payload)
  assert.throws(() => decodeBackup(padded + ' '), /4 MiB/)
  assert.throws(() => decodeBackup('x'.repeat(transferLimit + 1)), /4 MiB/)
  const oversized = { ...fresh(), wishlist: Array.from({ length: 16000 }, (_, i) => 'あ'.repeat(90) + i) }
  assert.throws(() => encodeBackup(oversized), /4 MiB/)
})
