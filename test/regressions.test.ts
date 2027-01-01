import test from 'node:test'
import assert from 'node:assert/strict'
import { candidates, lookup, sample, wishlistKey } from '../src/engine'
import { dictionary } from '../src/dictionary'
import { normalizeState, initialState as s } from '../src/types'
import { align, contextFor } from '../src/ai/context'
import { tutor } from '../src/ai/service'
import { Sections } from '../src/sections'
import { Unit } from '../src/session'
import { reviewLater } from '../src/learning'

const p = s.prefs
test('fresh native learning records do not share mutable maps with empty installations', () => {
  const fresh = normalizeState(null)
  fresh.easy.train = { date: 123, ja: '電車' }
  fresh.saved.train = 123
  fresh.history.train = lookup(undefined, true)
  const next = normalizeState(s)
  assert.deepEqual(next.history, {})
  assert.deepEqual(next.easy, {})
  assert.deepEqual(next.saved, {})
})

test('the lesson revision follows both edits and newly loaded arrays', () => {
  const wishlist = ['train']
  const before = wishlistKey(wishlist)
  assert.equal(before, wishlistKey([...wishlist]))
  const pick = () => sample('The train at the station.', 'en', p, { ...s, wishlist })[0].entry.id
  assert.equal(pick(), 'train')
  wishlist[0] = 'station'
  assert.notEqual(before, wishlistKey(wishlist))
  assert.equal(pick(), 'station')
})
test('recover incompatible saved levels without broadening the learner’s range', () => {
  const state = normalizeState({
    ...s,
    prefs: { ...p, min: 'N1', max: 'N2', limit: null, finite: 25 },
    sites: { 'example.test': { status: 'enabled', profile: { min: 'N3', max: 'N5' } } },
  })
  assert.equal(state.prefs.min, 'N1')
  assert.equal(state.prefs.max, 'N1')
  assert.deepEqual(state.sites['example.test'].profile, { min: 'N3', max: 'N3' })
  assert.equal(state.sites.reader.status, 'enabled')
  assert.equal(state.prefs.limit, null)
  assert.equal(state.prefs.finite, 25)
  assert.equal(normalizeState(state).prefs.finite, 25)
  assert.deepEqual(normalizeState({ prefs: { ...p, limit: -4, kinds: [], density: 400 } }).prefs, {
    ...p,
    density: 30,
  })
})
test('review progress and due date survive another explanation in the same post', () => {
  const reviewed = reviewLater(lookup(undefined, true, 1), 90_000_000)
  const opened = lookup(reviewed, false, 90_000_010)
  assert.equal(opened.reviews, 1)
  assert.equal(opened.due, reviewed.due)
  assert.equal(lookup(opened, true).reviews, 1)
})
test('paragraphs are independent and reflow leaves source offsets and progress intact', () => {
  const text = 'A train. A book.\r\n\r\nA train. A ticket.'
  const [first, book, second, ticket] = candidates(text, 'en', p, s)
  const progress = new Sections(text, true)
  assert.equal(progress.explain(first), true)
  assert.equal(progress.explain(first), false)
  assert.equal(progress.atLimit(book, 1), true)
  assert.equal(progress.atLimit(second, 1), false)
  assert.equal(progress.explain(second), true)
  assert.equal(progress.partNumber, 2)
  assert.equal(progress.count, 1)
  assert.equal(progress.atLimit(ticket, null), false)
  const undo = progress.remove(first.entry.id)
  assert.ok(!progress.atLimit(book, 1) && !progress.atLimit(ticket, 1))
  undo()
  assert.ok(progress.atLimit(book, 1) && progress.atLimit(ticket, 1))
})
test('a manual selection stays one unit and undo preserves other contributions in one sentence', () => {
  const text = 'A train and a ticket.\nA book.'
  const [train, ticket, book] = candidates(text, 'en', p, s)
  const selection = new Sections(text, false)
  selection.explain(train)
  selection.explain(ticket)
  const undo = selection.remove(train.entry.id)
  assert.equal(selection.count, 1)
  assert.ok(selection.atLimit(book, 1))
  undo()
  assert.equal(selection.count, 1)
  assert.equal(selection.partNumber, null)
})
test('section headings override paragraph breaks in both languages', () => {
  for (const [a, b] of [
    ['# Coast', '## Return'],
    ['Chapter 1', 'Chapter 2'],
    ['第一章', '第二章'],
  ]) {
    const text = a + '\nA train.\n\nA book.\n' + b + '\nA ticket.'
    const matches = candidates(text, 'en', p, s)
    const progress = new Sections(text, true)
    progress.explain(matches.find((m) => m.entry.id === 'train')!)
    assert.ok(
      progress.atLimit(
        matches.find((m) => m.entry.id === 'book')!,
        1,
      ),
    )
    assert.equal(
      progress.atLimit(
        matches.find((m) => m.entry.id === 'ticket')!,
        1,
      ),
      false,
    )
  }
})
test('Taiwanese phrases use the intended meanings, tense and polite wording', () => {
  for (const [text, ja] of [
    ['你吃飯了嗎？', 'ご飯を食べた'],
    ['我很喜歡你。', '好き'],
    ['來吃飯。', 'ご飯を食べる'],
    ['他來幫忙。', '手伝う'],
    ['這樣不錯。', '悪くない'],
    ['好無聊。', 'つまらない'],
  ])
    assert.ok(
      candidates(text, 'zh', p, s).some((m) => m.entry.ja === ja),
      text,
    )
  const meal = sample('你吃飯了嗎？', 'zh', { ...p, register: 'polite' }, s)[0]
  assert.equal(meal.entry.ja, 'ご飯を食べました')
  assert.equal(meal.entry.id, candidates('had a meal', 'en', p, s)[0].entry.id)
  assert.equal(
    candidates('我靠寫作吃飯', 'zh', p, s).some((m) => m.entry.id === 'eat-meal'),
    false,
  )
  assert.equal(
    candidates('It looks like a train.', 'en', p, s).some((m) => m.entry.ja === '好き'),
    false,
  )
  assert.ok(candidates('I like tea.', 'en', p, s).some((m) => m.entry.ja === '好き'))
})
test('single-gloss Chinese alignments stay searchable but never replace source text', () => {
  const weak = dictionary.filter((e) => e.uncertainChinese)
  assert.ok(weak.length > 3000)
  for (const e of weak) assert.ok(!candidates(e.source.zh[0], 'zh', p, s).some((m) => m.entry.id === e.id))
})
test('a positive wording check must match the displayed form and the current register', () => {
  const text = 'I made it in time.'
  const prefs = { ...p, register: 'polite' as const }
  const [m] = candidates(text, 'en', prefs, s)
  const ctx = contextFor(text, m, 'en', 'polite')
  assert.equal(align(ctx, '間に合った', prefs, {}), undefined)
  assert.equal(align(ctx, '間に合いました', p, {}), undefined)
  assert.equal(align(ctx, '間に合いました。', prefs, {}), m.entry)
})
test('a model may choose only a vetted sense, subject to the current filters', () => {
  const text = 'The company made an investment.'
  const [m] = candidates(text, 'en', p, s, { contextual: true })
  const choice = m.alternatives![0]
  assert.equal(choice.ja, '企業')
  const ctx = { ...contextFor(text, m, 'en', p.register), target: choice }
  assert.deepEqual(ctx.alternativeForms, ['企業'])
  assert.equal(align(ctx, '企業', p, {}), choice)
  assert.equal(align(ctx, '企業', p, { [choice.id]: true }), undefined)
  assert.equal(align(ctx, '企業', { ...p, max: 'N5' }, {}), undefined)
  assert.equal(align(ctx, '企業ではない', p, {}), undefined)
  const primary = m.entry
  const unit = new Unit(text, 'en', 'company')
  assert.ok(unit.resolve(m, choice))
  assert.deepEqual(m.alternatives, [primary])
  assert.equal(unit.resolve(m, { ...choice, ja: '別' }), false)
  assert.ok(unit.resolve(m, primary))
  assert.equal(m.entry, primary)
  assert.deepEqual(m.alternatives, [choice])
  assert.equal(candidates(text, 'en', p, s)[0].alternatives, undefined)
  assert.ok(candidates('A river bank.', 'en', p, s, { contextual: true }).some((x) => x.entry.ja === '川岸'))
  assert.ok(
    !candidates('A river bank.', 'en', { ...p, max: 'N3' }, s, { contextual: true }).some(
      (x) => x.entry.ja === '川岸',
    ),
  )
})
test('the offline tutor gives correct transport particles and character glosses in both languages', async () => {
  const text = 'A train.'
  const ctx = contextFor(text, candidates(text, 'en', p, s)[0], 'en', p.register)
  const ask = (content: string, lang: 'en' | 'zh' = 'en') =>
    tutor(ctx, lang, [{ role: 'user', content }], new AbortController().signal)
  assert.match(
    await ask('What particle marks the means of transport in Japanese?'),
    /Use で.*電車で学校に行きます/,
  )
  assert.match(await ask('交通工具要用哪個助詞？', 'zh'), /用「で」/)
  assert.match(await ask('Which particle indicates a destination?'), /Use に/)
  assert.match(await ask('What do these kanji mean?'), /電 · electricity.*車 · vehicle/)
  assert.match(await ask('漢字的意思？', 'zh'), /電 · 電力.*車 · 車輛/)
})
