import assert from 'node:assert/strict'
import test from 'node:test'
import { dictionary, topics } from '../src/dictionary'
import { blockSize } from '../lexicon/data'
import { foldSearch, vocabulary } from '../src/catalog'
import {
  displayed,
  extendedListing,
  extraExamples,
  listings,
  releaseDetails,
  searchValues,
} from '../src/lexicon'
import { candidates, clearCache } from '../src/engine'
import { initialState, levels } from '../src/types'

const extended = dictionary.filter((e) => e.extended)

test('the packaged dictionary provides 10,000 distinct offline bilingual senses with credited examples', () => {
  assert.ok(extended.length >= 10_000)
  const ids = new Set<string>()
  const aliases = { en: new Set<string>(), zh: new Set<string>() }
  for (const e of dictionary) {
    if (e.extended) {
      assert.ok(!ids.has(e.id))
      assert.match(e.id, /^jm-\d+-\d+$/)
      assert.ok(topics.includes(e.topic))
      assert.ok(e.level === 'Unrated' || levels.includes(e.level))
      assert.ok(e.ja && e.kana && e.example)
      assert.match(e.exampleCredit ?? '', /^Tatoeba #\d+/)
    }
    ids.add(e.id)
    for (const lang of ['en', 'zh'] as const) {
      assert.ok(e.note[lang] && e.meaning[lang] && e.source[lang].length)
      for (const phrase of e.source[lang]) {
        const alias = phrase.toLowerCase()
        if (e.extended) assert.ok(alias && !aliases[lang].has(alias), `Duplicate alias: ${alias}`)
        aliases[lang].add(alias)
      }
    }
  }
})

test('both languages find the same sense, pronunciation and learning history', () => {
  for (const [en, zh, ja, kana] of [
    ['hospital', '醫院', '病院', 'びょういん'],
    ['library', '圖書館', '図書館', 'としょかん'],
    ['umbrella', '雨傘', '傘', 'かさ'],
    ['to swim', '游泳', '泳ぐ', 'およぐ'],
  ]) {
    const [a] = candidates(en, 'en', initialState.prefs, initialState)
    const [b] = candidates(zh, 'zh', initialState.prefs, initialState)
    assert.equal(a.entry, b.entry)
    assert.equal(a.entry.ja, ja)
    assert.equal(a.entry.kana, kana)
    const known = { ...initialState, easy: { [a.entry.id]: { ja, date: 1 } } }
    assert.deepEqual(candidates(zh, 'zh', initialState.prefs, known), [])
    if (ja === '泳ぐ') assert.ok(a.entry.note.zh.includes('泳ぎます'))
  }
})

test('known, excluded and unrated words stay compact until they can be matched', () => {
  clearCache()
  const prefs = initialState.prefs
  const word = 'supermarket'
  const index = extended.findIndex((entry) => entry.source.en.includes(word))
  const { id, ja } = extended[index]
  const known = { ...initialState, easy: { [id]: { ja, date: 1 } } }
  assert.deepEqual(candidates(word, 'en', prefs, known), [])
  assert.deepEqual(candidates(word, 'en', { ...prefs, kinds: ['clause'] }, initialState), [])
  assert.deepEqual(candidates(word, 'en', { ...prefs, max: 'N2' }, initialState), [])
  assert.ok('index' in extendedListing(index))
  const [match] = candidates(word, 'en', prefs, initialState)
  assert.equal(extendedListing(index), match.entry)
  assert.equal(match.entry.level, 'Unrated')
  assert.deepEqual(candidates(word, 'en', { ...prefs, max: 'N2' }, initialState), [])
})

test('example text and credits survive copying and releasing the dictionary under an open card', () => {
  for (const word of [extended[0], extended[blockSize - 1], extended[blockSize], extended.at(-1)!]) {
    const { example, exampleCredit } = word
    assert.ok(example && exampleCredit)
    clearCache()
    const copy = structuredClone(word)
    assert.equal(copy.example, example)
    assert.equal(copy.exampleCredit, exampleCredit)
    releaseDetails()
    assert.deepEqual({ ...word }, copy)
    assert.deepEqual(JSON.parse(JSON.stringify(word)), copy)
  }
})

test('every indexed word and lesson finds the same example IDs in the same order as a full search', () => {
  // Search plain text in groups unrelated to the packaged block boundaries.
  const groups: { words: typeof extended; text: string }[] = []
  for (let i = 0; i < extended.length; i += 100) {
    const words = extended.slice(i, i + 100)
    groups.push({ words, text: words.map((e) => e.example).join('\0') })
  }
  clearCache()
  for (const word of dictionary) {
    if (word.ja.length < 2) continue
    const found = groups
      .filter((group) => group.text.includes(word.ja))
      .flatMap((group) => group.words.filter((e) => e.example.includes(word.ja)))
    assert.deepEqual(
      [...extraExamples(word)].map((e) => e.id),
      found.map((e) => e.id),
      word.ja,
    )
  }
  releaseDetails()
})

test('compact listings preserve every level, filter and normalized search term before and after lookup', () => {
  clearCache()
  const entries = [...listings()]
  assert.equal(entries.length, extended.length)
  assert.ok(entries.every((word) => 'index' in word))
  const { headwords, hasForm } = vocabulary()
  for (const [i, item] of entries.entries()) {
    assert.deepEqual(headwords.listing(item.id), item)
    assert.ok(hasForm(item.id, extended[i].ja))
    assert.equal(hasForm(item.id, 'not a dictionary form'), false)
  }
  assert.equal([...listings()].filter((word) => 'index' in word).length, extended.length)
  for (const [i, item] of entries.entries()) {
    const original = extended[i]
    assert.equal(item.id, original.id)
    assert.equal(item.level, original.level)
    assert.equal(item.kind, original.kind)
    const aliases = new Set(searchValues(original).map(foldSearch))
    assert.deepEqual(new Set(searchValues(item).map(foldSearch)), aliases, item.id)
    const word = displayed(item)
    assert.deepEqual(word, original)
    if (i % blockSize === 0) releaseDetails()
    assert.equal(headwords.get(item.id), word)
    assert.deepEqual(new Set(searchValues(item).map(foldSearch)), aliases)
  }
  releaseDetails()
  for (const term of ['電車', '便利', '大丈夫', '動画']) {
    assert.deepEqual(
      [...extraExamples(term)],
      extended.filter((entry) => entry.example.includes(term)),
    )
  }
})
