import test from 'node:test'
import assert from 'node:assert/strict'
import { initialState as s, type Learning } from '../src/types'
import { manualMatches, contrast } from '../src/extras'
import { saveForm, membership, removeBookmark, unsave } from '../src/phrasebook'
import { encodeBackup, decodeBackup, mergeBackup } from '../src/vocabularyTransfer'
import { Immersion } from '../src/immersion'
import { Unit } from '../src/session'
import { Sections } from '../src/sections'
import { sample } from '../src/engine'
const past = manualMatches('趕上了', 'zh')[0]
const base = manualMatches('make it in time', 'en')[0]

test('offline manual senses are exact, inflected and independent of automatic preferences', () => {
  assert.deepEqual(
    manualMatches('  BANK ', 'en')
      .map((e) => e.ja)
      .sort(),
    ['川岸', '銀行'].sort(),
  )
  assert.equal(manualMatches('開冷氣', 'zh')[0].ja, 'エアコンをつける')
  assert.deepEqual(manualMatches('nonsensicaltext', 'en'), [])
  assert.equal(past.id, base.id)
  const en = contrast(past, 'en', 'I ran all the way to the platform.')!
  const zh = contrast(past, 'zh', '我一路跑到月台。')!
  assert.match(en.clue, /before the train left/)
  assert.match(zh.clue, /月台/)
  assert.equal(zh.forms[1].meaning, '追上了前面的人')
  assert.deepEqual(
    en.forms.map((f) => f.example),
    zh.forms.map((f) => f.example),
  )
  assert.equal(manualMatches('沒趕上', 'zh')[0].id, past.id)
  assert.equal(contrast(base, 'en'), undefined)
  assert.equal(contrast({ ...past, id: 'different' }, 'en'), undefined)
})

test('phrasebook preserves distinct forms, validates memberships and merges old backups idempotently', () => {
  const original: Learning = {
    ...s,
    collections: { a: { name: 'Travel', ids: [] }, b: { name: 'Daily', ids: [] } },
    easy: { [past.id]: { date: 20, ja: past.ja } },
  }
  const first = { ...original, ...saveForm(original, past, 'a') }
  const second = { ...first, ...saveForm(first, base, 'b') }
  const saved = decodeBackup(encodeBackup(second))
  assert.deepEqual(saved.forms?.[past.id], ['間に合った', '間に合う'])
  assert.deepEqual(Object.keys(saved.saved), [past.id])
  assert.deepEqual(mergeBackup(saved, saved), saved)
  assert.deepEqual(mergeBackup(saved, decodeBackup(encodeBackup(s))), saved)
  const remove = membership(saved, past, 'a')
  assert.deepEqual(remove.collections?.a.ids, [])
  assert.deepEqual(remove.collections?.b.ids, [past.id])
  const clear = unsave(saved, past.id)
  assert.deepEqual(clear.forms, {})
  assert.deepEqual(clear.collections.b.ids, [])
  assert.deepEqual(saved.easy, original.easy)
  for (const patch of [
    { forms: { [past.id]: ['untrusted text'] } },
    { collections: { a: { name: 'Travel', ids: ['unknown'] } } },
    { collections: { constructor: { name: 'bad', ids: [] } } },
  ])
    assert.throws(() => decodeBackup(JSON.stringify({ ...JSON.parse(encodeBackup(saved)), ...patch })))
})

test('removing one saved form preserves other forms, memberships and later edits on undo', () => {
  const original = { ...s, collections: { a: { name: 'Travel', ids: [] as string[] } } }
  const first = { ...original, ...saveForm(original, past, 'a') }
  const both = { ...first, ...saveForm(first, base) }
  const removal = removeBookmark(both, base)!
  const remaining = { ...both, ...removal.patch }
  assert.deepEqual(decodeBackup(encodeBackup(remaining)), decodeBackup(encodeBackup(first)))
  assert.equal(removeBookmark(remaining, base), undefined)
  const other = { ...remaining, ...saveForm(remaining, manualMatches('沒趕上', 'zh')[0]) }
  const restored = { ...other, ...removal.undo(other) }
  assert.deepEqual(restored.forms?.[past.id], [past.ja, base.ja, manualMatches('沒趕上', 'zh')[0].ja])
  const last = removeBookmark(remaining, past)!
  const cleared = { ...remaining, ...last.patch }
  assert.deepEqual(cleared.saved, {})
  assert.deepEqual(cleared.collections?.a.ids, [])
  assert.deepEqual(removal.undo(cleared), {})
  assert.deepEqual({ ...cleared, ...last.undo(cleared) }, remaining)
  const whole = removeBookmark(both, past, true)!
  const renamed = { ...both, ...whole.patch, collections: { a: { name: 'Trips', ids: ['train'] } } }
  const undone = { ...renamed, ...whole.undo(renamed) }
  assert.deepEqual(undone.forms, both.forms)
  assert.deepEqual(undone.collections?.a, { name: 'Trips', ids: ['train', past.id] })
  assert.deepEqual(whole.undo(both), {})
  const legacy = { ...first, forms: undefined }
  assert.deepEqual({ ...legacy, ...removeBookmark(legacy, base)?.patch }.saved, {})
})

test('immersion requires a complete verified sentence with a permitted target and exact polarity', () => {
  const text = 'I made it in time for the train.'
  const plan = new Immersion(text, 'en')
  const eligible = plan.eligible(s, new Set())
  assert.equal(eligible.length, 1)
  assert.equal(eligible[0].full, '電車に間に合った。')
  const mixed = sample(text, 'en', s.prefs, s)
  const progress = new Sections(text, false)
  const show = () => plan.apply(mixed, eligible, progress, new Set(), 1)
  assert.deepEqual(show(), mixed)
  plan.trial = 0
  assert.equal(show()[0].full, eligible[0].full)
  progress.explain(show()[0])
  progress.explain(mixed[0])
  assert.equal(progress.count, 1)
  assert.deepEqual(show(), mixed)
  plan.setFrequency(0)
  assert.deepEqual(show(), mixed)
  assert.equal(
    new Immersion('I did not make it in time for the train.', 'en').eligible(s, new Set()).length,
    0,
  )
  assert.equal(plan.eligible({ ...s, prefs: { ...s.prefs, min: 'N5', max: 'N5' } }, new Set()).length, 0)
  assert.equal(plan.eligible({ ...s, paused: true }, new Set()).length, 0)
  assert.equal(plan.eligible({ ...s, easy: { [past.id]: { date: 1, ja: past.ja } } }, new Set()).length, 0)
  assert.equal(plan.eligible(s, new Set()).length, 0)
  assert.equal(new Immersion('我趕上了電車。', 'zh').eligible(s, new Set())[0].full, eligible[0].full)
})

test('unpunctuated long lines stay separate from eligible sentences and preserve UTF-16 offsets', () => {
  for (const [lang, sentence] of [
    ['en', 'I made it in time for the train.'],
    ['zh', '我趕上了電車。'],
  ] as const) {
    const notes = '🎫 abc 火車 '.repeat(4000)
    const before = notes + '\r\n  ' + sentence + '?!\n  '
    const text = before + sentence + '\r' + sentence.slice(0, -1) + '\n' + notes
    const plans = new Immersion(text, lang).eligible(s, new Set())
    assert.equal(plans.length, 1)
    assert.equal(plans[0].start, before.length)
    assert.equal(plans[0].end, before.length + sentence.length)
    assert.equal(plans[0].full, '電車に間に合った。')
  }
})

test('sharing a passage scan preserves sentence targets, language and undo', () => {
  for (const [language, text] of [
    ['en', 'I made it in time for the train. I woke up early.'],
    ['zh', '我趕上了電車。我一路跑到月台。'],
  ] as const) {
    const full = new Immersion(text, language).eligible(s, new Set())
    assert.equal(full.length, 2)
    for (const contextual of [false, true]) {
      const passage = new Unit(text, language, 'story', true)
      const mixed = passage.getMatches(s, contextual, true)
      assert.deepEqual(mixed, sample(text, language, s.prefs, s, { seed: 'story', contextual }))
      assert.deepEqual(passage.immersion.eligible(s, passage.rejected), full)
    }
    const suppressed = new Unit(text, language, 'alternate', true)
    const e = full[0].entry
    const mastered = { ...s, easy: { [e.id]: { date: 2, ja: e.ja } } }
    suppressed.getMatches(mastered, false, true)
    assert.deepEqual(suppressed.immersion.eligible(mastered, suppressed.rejected), full.slice(1))
    suppressed.immersion.restore('', e.id, 2)
    assert.deepEqual(suppressed.immersion.eligible(s, suppressed.rejected), full)
  }
})

test('sentence frequency is independent from density and only changes upcoming choices', () => {
  const text = 'I made it in time for the train. '.repeat(20)
  const plan = new Immersion(text, 'en')
  const eligible = plan.eligible(s, new Set())
  const progress = new Sections(text, false)
  const show = () => plan.apply([], eligible, progress, new Set(), null)
  for (const [rate, n] of [
    [10, 2],
    [25, 5],
    [50, 10],
  ] as const) {
    plan.setFrequency(rate)
    assert.equal(show().length, n)
  }
  plan.visit(eligible[2].start, true)
  plan.visit(eligible[4].start, false)
  plan.setFrequency(25)
  assert.ok(show().includes(eligible[2]))
  assert.ok(!show().includes(eligible[4]))
})
