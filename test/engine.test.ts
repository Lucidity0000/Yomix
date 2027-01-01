import assert from 'node:assert/strict'
import test from 'node:test'
import { candidates, clearCache, lookup, rejectionKey, sample, validLimit } from '../src/engine'
import { dictionary } from '../src/dictionary'
import { initialState as state, levels } from '../src/types'
import type { Preferences } from '../src/types'

const prefs = state.prefs
test('long Chinese passages preserve word boundaries, UTF-16 positions and range checks', () => {
  const phrase = '🎫 我買了一本書。我看書。這是書。熊貓。學校。熱狗。貓。這是貓。今天很熱。我乘車去學校。狗。車。家。電車。'
  const repeats = 140
  const text = phrase.repeat(repeats)
  const short = candidates(phrase, 'zh', prefs, state)
  assert.ok(short.some((m) => m.entry.ja === '猫'))
  const expected = Array.from({ length: repeats }, (_, i) =>
    short.map((m) => [m.start + i * phrase.length, m.end + i * phrase.length, m.entry.id]),
  ).flat()
  const from = 100 * phrase.length
  for (const offset of [0, from]) {
    const found = candidates(text, 'zh', prefs, state, { range: [offset, text.length] })
    assert.deepEqual(
      found.map((m) => [m.start, m.end, m.entry.id]),
      expected.filter(([at]) => Number(at) >= offset),
    )
  }
})

const allLevels = {
  en: 'The train. I made it in time! A destination. A detour. An itinerary.',
  zh: '火車。趕上了！目的地。繞路。行程表。',
}

for (let i = 0; i < levels.length; i++) {
  for (let j = i; j < levels.length; j++) {
    const range = { ...prefs, min: levels[i], max: levels[j] }
    test(`only ${range.min}–${range.max} are eligible in both languages`, () => {
      for (const lang of ['en', 'zh'] as const) {
        const found = candidates(allLevels[lang], lang, range, state)
        assert.deepEqual(
          found.map((m) => m.entry.level),
          levels.slice(i, j + 1),
        )
      }
    })
  }
}

test('sparse text does not widen a restricted range or admit weak matches', () => {
  assert.deepEqual(sample('My train.', 'en', { ...prefs, min: 'N1' }, state), [])
  const uncertain = 'I’ll train a dog. I never train. My gas station is on this platform.'
  assert.ok(
    !candidates(uncertain, 'en', prefs, state).some((m) =>
      ['train', 'station', 'platform'].includes(m.entry.id),
    ),
  )
  assert.deepEqual(
    candidates(
      'training retrain hôtel 1train www.example.com/train @train #train train@example.com',
      'en',
      prefs,
      state,
    ),
    [],
  )
  assert.deepEqual(candidates('不開車', 'zh', prefs, state), [])
})

test('exact original offsets survive mixed scripts, emoji, case, apostrophes and punctuation', () => {
  const source = '🎫 Dr. Lin MADE IT IN TIME! I didn’t make it in time. 駅'
  const matches = candidates(source, 'en', prefs, state)
  assert.deepEqual(
    matches.map((m) => [source.slice(m.start, m.end), m.entry.ja, m.sentence]),
    [
      ['MADE IT IN TIME', '間に合った', 0],
      ['didn’t make it in time', '間に合わなかった', 1],
    ],
  )
  const start = source.indexOf('didn')
  const end = source.indexOf('. 駅')
  assert.deepEqual(candidates(source, 'en', prefs, state, { range: [start, end] }), [matches[1]])
  assert.deepEqual(candidates('station', 'en', prefs, state, { range: [0, 6] }), [])
})

test('Taiwanese train post keeps full stops, exclamation marks and source sentence IDs', () => {
  const source = '我一路跑到月台。趕上了！上車後才發現，方向反了。'
  const [match] = sample(source, 'zh', prefs, state)
  assert.equal(match.sentence, 1)
  assert.equal(
    source.slice(0, match.start) + match.entry.ja + source.slice(match.end),
    '我一路跑到月台。間に合った！上車後才發現，方向反了。',
  )
  const many = candidates('月台、火車？！\n趕上了！', 'zh', prefs, state)
  assert.deepEqual(
    many.map((m) => m.sentence),
    [0, 0, 1],
  )
})

test('longest coherent spans, word/expression/clause switches and whole-sentence guard', () => {
  const source = 'The train station. I made it in time! But I was going the wrong way.'
  for (const [kind, expected] of [
    ['word', '駅'],
    ['expression', '間に合った'],
    ['clause', '方向が逆だった'],
  ] as const) {
    const config: Preferences = { ...prefs, kinds: [kind] }
    const matches = candidates(source, 'en', config, state)
    assert.deepEqual(
      matches.map((m) => m.entry.ja),
      [expected],
    )
  }
  assert.deepEqual(sample('I was going the wrong way.', 'en', { ...prefs, kinds: ['clause'] }, state), [])
})

test('difficulty, allowed lengths and density are independent and stable over re-rendering', () => {
  const source = 'A station. A ticket. A train. A bus. A car. '.repeat(20)
  for (const density of [5, 10, 12, 30]) {
    const config: Preferences = { ...prefs, max: 'N5', kinds: ['word'], density }
    assert.equal(candidates(source, 'en', config, state).length, 100)
    const result = sample(source, 'en', config, state)
    assert.equal(result.length, density)
    assert.deepEqual(sample(source, 'en', config, state), result)
    assert.ok(result.every((m) => m.entry.kind === 'word' && m.entry.level === 'N5'))
    assert.ok(result.every((m, i) => !i || m.start >= result[i - 1].end))
  }
})

test('short automatic posts sample near the target across a session; battery saver spares manual selections', () => {
  let count = 0
  let saver = 0
  for (let i = 0; i < 1000; i++) {
    const source = 'The train ' + i
    count += sample(source, 'en', prefs, state, { automatic: true }).length
    saver += sample(source, 'en', prefs, state, { automatic: true, battery: true }).length
  }
  assert.ok(count > 70 && count < 130, `Expected around 100, got ${count}`)
  assert.ok(saver < count && saver > 25)
  assert.equal(sample('A train', 'en', prefs, state, { battery: true }).length, 1)
})

test('Too easy shares conjugations across languages, without suppressing a new learning target', () => {
  const [found] = sample('趕上了！', 'zh', prefs, state)
  const learned = {
    ...state,
    easy: { [found.entry.id]: { date: 123, ja: found.entry.ja } },
    wishlist: ['間に合う', 'made it in time'],
  }
  assert.deepEqual(sample('I made it in time. I will make it in time.', 'en', prefs, learned), [])
  assert.deepEqual(sample('趕得上！趕上了！', 'zh', prefs, learned), [])
  assert.equal(sample('I barely made it in time.', 'en', prefs, learned)[0].entry.ja, 'ぎりぎり間に合った')
  const restored = { ...learned, easy: {} }
  assert.equal(sample('I made it in time.', 'en', prefs, restored)[0].entry.id, found.entry.id)
  assert.deepEqual(sample('I made it in time.', 'en', { ...prefs, max: 'N5' }, restored), [])
})

test('reject only the active mapping in this unit', () => {
  const text = 'The train. The train.'
  const [first, second] = candidates(text, 'en', prefs, state)
  assert.deepEqual(candidates(text, 'en', prefs, state, { rejected: new Set([rejectionKey(first)]) }), [
    second,
  ])
})

test('excluding a phrase does not suppress its component in other contexts', () => {
  const [phrase] = sample('勉強趕上了！', 'zh', prefs, state)
  const learned = { ...state, easy: { [phrase.entry.id]: { date: 123, ja: phrase.entry.ja } } }
  assert.deepEqual(sample('I barely made it in time.', 'en', prefs, learned), [])
  assert.equal(sample('I made it in time.', 'en', prefs, learned)[0].entry.ja, '間に合った')
})

test('every dictionary entry supports offline explanation in both source languages', () => {
  for (const e of dictionary) {
    assert.ok(
      (e.extended && e.level === 'Unrated') || (e.level !== 'Unrated' && levels.includes(e.level)),
      e.id,
    )
    for (const lang of ['en', 'zh'] as const) {
      assert.ok(e.source[lang].length > 0, e.id)
      const fields = [
        e.id,
        e.base,
        e.reading,
        e.ja,
        e.kana,
        e.example,
        e.meaning[lang],
        e.note[lang],
        ...e.source[lang],
      ]
      assert.ok(
        fields.every((field) => field.trim().length > 0),
        e.id,
      )
    }
  }
})

test('wishlist, topics and due items outrank an otherwise stronger match', () => {
  const text = 'My train. A ticket.'
  assert.equal(sample(text, 'en', prefs, state)[0].entry.id, 'train')
  for (const key of ['切符', 'きっぷ', 'ticket', '車票']) {
    assert.equal(sample(text, 'en', prefs, { ...state, wishlist: [key] })[0].entry.id, 'ticket')
  }
  const review = { ...state, history: { ticket: lookup(undefined, true, 0) } }
  assert.equal(sample(text, 'en', prefs, review, { now: 1 })[0].entry.id, 'train')
  assert.equal(sample(text, 'en', prefs, review, { now: 86_400_000 })[0].entry.id, 'ticket')
})

test('only a positive safe integer is a finite sentence limit', () => {
  for (const num of ['1', '2', '25', '1067']) assert.equal(validLimit(num), Number(num))
  for (const invalid of ['', ' ', '0', '-1', '1.1', '1.0', '1e1', 'NaN', '0x10', '999999999999999999']) {
    assert.equal(validLimit(invalid), null)
  }
})

test('reopening does not postpone review or increment posts; new posts use 1, 3 and 7 day intervals', () => {
  const day = 86_400_000
  const first = lookup(undefined, true, 100)
  assert.deepEqual(first, { count: 1, posts: 1, last: 100, due: 100 + day })
  const again = lookup(first, false, 500)
  assert.deepEqual(again, { count: 2, posts: 1, last: 500, due: 100 + day })
  const next = lookup(again, true, first.due)
  assert.equal(next.due, first.due + 3 * day)
  assert.equal(lookup(next, true, next.due).due, next.due + 7 * day)
})

test('context guards preserve names, uncertain senses, age and explicit negation', () => {
  const source =
    'I met Sakura. Apple released a device. I am 25 years old. He ordered me to leave. I will clear my desk. I shop and I fish. The weather is hot. The sky is not clear.'
  const blocked = ['sakura', 'apple', 'old', 'ordered', 'clear', 'shop', 'fish', 'hot']
  assert.deepEqual(
    candidates(source, 'en', prefs, state).filter((m) => blocked.includes(m.entry.id)),
    [],
  )
  const affirmative = 'I ordered soup. The soup was hot. I saw a fish. A clear sky. An old house. An apple.'
  const ids = candidates(affirmative, 'en', prefs, state).map((m) => m.entry.id)
  for (const id of ['ordered', 'hot', 'fish', 'clear', 'old', 'apple']) assert.ok(ids.includes(id), id)
})

test('ambiguous substitutions require the right sense, even for wishlisted words', () => {
  for (const [lang, wrong, right, ja] of [
    ['en', 'I sat in the front row.', 'They had a heated row over money.', '口論'],
    ['en', 'They had a row of chairs.', 'A row broke out between them.', '口論'],
    ['en', 'She took a bow.', 'We stood at the bow of the ship.', '船首'],
    ['en', 'She tied a bow on the boat.', 'The boat’s bow was damaged.', '船首'],
    ['en', 'Could you turn down the music a little?', 'We found a little café.', '小さい'],
    ['en', 'Wait a little longer.', 'A little green train arrived.', '小さい'],
    ['zh', '我想吃粉絲。', '我是她的忠實粉絲。', 'ファン'],
    ['zh', '我想吃熱的粉絲湯。', '粉絲們在排隊。', 'ファン'],
    ['zh', '這是我煮的粉絲。', '他是我的粉絲。', 'ファン'],
    ['zh', '他好熱心！', '今天好熱！', '暑い'],
    ['zh', '這裡很熱鬧。', '天氣很熱。', '暑い'],
  ] as const) {
    const contains = (text: string) =>
      candidates(text, lang, prefs, { ...state, wishlist: [ja] }).some((m) => m.entry.ja === ja)
    assert.equal(contains(wrong), false, wrong)
    assert.equal(contains(right), true, right)
  }
})

test('avoid Chinese compounds, proper nouns, Japanese text and false friends', () => {
  const text = '熊貓、熱狗、上海、北海道、蘋果公司、開門見山、點了頭、今日は電車です。'
  const blocked = ['cat', 'dog', 'sea', 'apple', 'open-door', 'ordered', 'train']
  assert.deepEqual(
    candidates(text, 'zh', prefs, state).filter((m) => blocked.includes(m.entry.id)),
    [],
  )
  assert.deepEqual(
    candidates('先開門，再開車，然後開冷氣。', 'zh', prefs, state)
      .filter((m) => ['open-door', 'drive', 'air-conditioning'].includes(m.entry.id))
      .map((m) => m.entry.ja),
    ['ドアを開ける', '運転する', 'エアコンをつける'],
  )
})

test('interests affect priority only within permitted levels and kinds', () => {
  const text = 'A train. A dog.'
  const selected = { ...prefs, topics: ['Daily life'] }
  assert.equal(sample(text, 'en', prefs, state)[0].entry.id, 'train')
  assert.equal(sample(text, 'en', selected, state)[0].entry.id, 'dog')
  assert.deepEqual(sample(text, 'en', { ...selected, min: 'N4' }, state), [])
  assert.deepEqual(sample(text, 'en', { ...selected, kinds: ['clause'] }, state), [])
})

test('identical Japanese spelling with distinct meanings keeps separate override scopes', () => {
  const [repair] = sample('I can repair it.', 'en', prefs, state)
  const [correct] = sample('我要修正錯誤。', 'zh', prefs, state)
  assert.equal(repair.entry.base, '直す')
  assert.equal(correct.entry.base, repair.entry.base)
  assert.notEqual(repair.entry.id, correct.entry.id)
  const updated = { ...state, easy: { [repair.entry.id]: { date: 1, ja: repair.entry.ja } } }
  assert.deepEqual(sample('我要修理。', 'zh', prefs, updated), [])
  assert.equal(sample('I can correct a mistake.', 'en', prefs, updated)[0].entry.id, correct.entry.id)
})

test('avoid noun translations of work verbs', () => {
  const text = 'I work here. I plan to email them. Please report the error. We are meeting soon.'
  const blocked = ['work', 'plan', 'email', 'report', 'meeting']
  assert.deepEqual(
    candidates(text, 'en', prefs, state).filter((m) => blocked.includes(m.entry.id)),
    [],
  )
  const nouns = 'At work, the plan was in the email. The meeting and the report.'
  const ids = candidates(nouns, 'en', prefs, state).map((m) => m.entry.id)
  for (const id of blocked) assert.ok(ids.includes(id))
})

test('slang and politeness follow the active register and stay within the selected range', () => {
  for (const [lang, slang, thanks] of [
    ['zh', '笑死！', '謝謝你！'],
    ['en', 'LOL!', 'Thank you!'],
  ] as const) {
    assert.equal(sample(slang, lang, prefs, state)[0].entry.ja, '笑った')
    assert.equal(sample(slang, lang, { ...prefs, register: 'casual' }, state)[0].entry.ja, '草')
    assert.deepEqual(sample(slang, lang, { ...prefs, register: 'casual', max: 'N5' }, state), [])
    assert.equal(
      sample(thanks, lang, { ...prefs, register: 'polite' }, state)[0].entry.ja,
      'ありがとうございます',
    )
    assert.equal(sample(thanks, lang, { ...prefs, register: 'formal' }, state)[0].entry.ja, '感謝いたします')
  }
})

test('wishlist grammar prefixes and cache clearing leave overrides and history intact', () => {
  const text = 'The train. It doesn’t mean that I understand.'
  const study = { ...state, wishlist: ['〜わけではない'], history: { train: lookup(undefined, true, 0) } }
  const options = { now: 1 }
  const [grammar] = sample(text, 'en', prefs, study, options)
  assert.equal(grammar.entry.ja, 'わけではない')
  const learned = { ...study, easy: { [grammar.entry.id]: { date: 1, ja: grammar.entry.ja } } }
  const original = structuredClone(learned)
  const before = sample(text, 'en', prefs, learned, options)
  assert.equal(before[0].entry.ja, '電車')
  clearCache()
  assert.deepEqual(sample(text, 'en', prefs, learned, options), before)
  assert.deepEqual(sample('不代表', 'zh', prefs, learned, options), [])
  assert.deepEqual(learned, original)
})
