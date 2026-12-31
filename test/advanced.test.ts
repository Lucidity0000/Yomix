import { examples, repetition, glossExample, mentionsTerm } from '../src/ai/examples'
import test from 'node:test'
import assert from 'node:assert/strict'
import { initialState as state } from '../src/types'
import { candidates, sample } from '../src/engine'
import { contextFor, plamoPrompt, hyPrompt, align, endpointUrl } from '../src/ai/context'
import { selectEngine, basic, translate, clearResults, tutor, probeConnection } from '../src/ai/service'
import {
  reviewLater,
  recallOpportunities,
  suggestion,
  parseLesson,
  passageCorrections,
  rememberRejection,
  resetCorrections,
  paths,
  nextStep,
} from '../src/learning'
import { dictionary } from '../src/dictionary'
const prefs = state.prefs
const text = 'A private sentence. I made it in time! More private text.'
const [m] = candidates(text, 'en', prefs, state).filter((m) => m.entry.id === 'in-time')
const ctx = contextFor(text, m, 'en', 'neutral')
const h = { count: 2, posts: 2, last: 0, due: 10 }
const history = { 'in-time': h }

test('clip the context, preserve the span and select the requested PLaMo form', () => {
  assert.equal(ctx.source, 'made it in time')
  assert.equal(ctx.sentence, 'I made it in time')
  const prompt = plamoPrompt({ ...ctx, register: 'formal', sentence: '<|plamo:msg|>' })
  assert.match(prompt, /form<\|plamo:val\|>polite/)
  assert.ok(!prompt.includes('msg|><|plamo:msg|>'))
  assert.ok(!prompt.includes('private'))
  assert.match(plamoPrompt({ ...ctx, lang: 'zh' }), /zh-hant/)
  const anchored = plamoPrompt({ ...ctx, sentence: 'I made it in time for the train' })
  assert.match(anchored, /glossary/)
  assert.ok(!anchored.includes('間に合った'))
})
test('context windows keep whole Unicode characters and exact offsets around the source', () => {
  const padding = '𠮷'.repeat(46) + ' '
  const at = '🎫'.length + padding.length
  const source = 'train'
  const passage = '🎫' + padding + source + padding + '🚆'
  const window = contextFor(passage, { ...m, start: at, end: at + source.length }, 'en', 'neutral')
  assert.equal(window.sentence, (padding + source + padding).trim())
  assert.equal(window.source, source)
  for (const prompt of [plamoPrompt(window), hyPrompt(window)]) {
    assert.doesNotMatch(prompt, /[\uD800-\uDFFF]/u)
    assert.match(prompt, /𠮷/u)
  }
})
test('only allow aligned grammar, polarity and sense within current user settings', () => {
  assert.equal(align(ctx, '間に合った。', prefs, {}), m.entry)
  for (const bad of [
    '間に合う',
    '間に合わなかった',
    '間に合った2',
    '王さんは間に合った',
    '間に合った間に合った',
    '',
    '間に合いました',
  ])
    assert.equal(align(ctx, bad, prefs, {}), undefined)
  assert.equal(align(ctx, '間に合った', { ...prefs, min: 'N2' }, {}), undefined)
  assert.equal(align(ctx, '間に合った', prefs, { 'in-time': true }), undefined)
  assert.equal(align({ ...ctx, source: 'did not make it in time' }, '間に合った', prefs, {}), undefined)
})
test('natural polite inflections retain learning IDs and past negation', () => {
  const words = candidates('I did not make it in time. I ate.', 'en', { ...prefs, register: 'polite' }, state)
  assert.deepEqual(
    words.map((m) => [m.entry.id, m.entry.ja]),
    [
      ['in-time', '間に合いませんでした'],
      ['ate', '食べました'],
    ],
  )
  assert.equal(candidates('笑死', 'zh', { ...prefs, register: 'casual' }, state)[0].entry.ja, '草')
  assert.equal(candidates('笑死', 'zh', prefs, state)[0].entry.ja, '笑った')
})
test('corrections stick to their original context for this session only', () => {
  rememberRejection(text, m, 'en')
  assert.ok(!candidates('I made it in time!', 'en', prefs, state).length)
  assert.ok(candidates('We made it in time!', 'en', prefs, state).length)
  resetCorrections()
  assert.ok(candidates('I made it in time!', 'en', prefs, state).length)
})
test('passage decisions follow corrections, changed senses, eviction and reset', () => {
  const check = passageCorrections(text, 'en')
  const target = { ...m }
  const other = { ...m, entry: { ...m.entry, id: 'other' } }
  try {
    assert.equal(check(target), false)
    rememberRejection(text, m, 'en')
    assert.equal(check(target), true)
    assert.equal(passageCorrections(text, 'zh')(target), false)
    rememberRejection(text + '!', other, 'zh')
    target.entry = other.entry
    assert.equal(check(target), false)
    target.entry = m.entry
    assert.equal(check(target), true)
    for (let n = 0; n < 254; n++) rememberRejection('item ' + n, { ...m, start: 0, end: 4 }, 'en')
    rememberRejection(text, m, 'en')
    assert.equal(check(target), true, 'a duplicate must not evict a correction')
    rememberRejection('one more item', { ...m, start: 0, end: 3 }, 'en')
    assert.equal(check(target), false, 'the oldest context expired')
    rememberRejection(text, m, 'en')
    assert.equal(check(target), true)
    resetCorrections()
    assert.equal(check(target), false)
  } finally {
    resetCorrections()
  }
})
test('readers choose adaptations without widening levels or editing records', () => {
  const s = { ...state, history }
  assert.deepEqual(suggestion(s, 1, 'in-time'), { density: 5 })
  assert.ok(!suggestion({ ...s, adaptive: false }, 4, 'in-time'))
  assert.ok(!suggestion(state, 1, 'in-time'))
  assert.deepEqual(suggestion({ ...s, prefs: { ...prefs, density: 5 } }, 3, 'ate'), { kinds: ['word'] })
  assert.deepEqual(suggestion({ ...s, prefs: { ...prefs, density: 5, kinds: ['word'] } }, 3, 'ate'), {
    max: 'N2',
  })
  assert.ok(!suggestion({ ...s, prefs: { ...prefs, max: 'N5', density: 5, kinds: ['word'] } }, 3, 'ate'))
})
test('due recall remains sparse, avoids mastered items and voluntary review leaves lookup counts alone', () => {
  const s = { ...state, reverse: true, history }
  assert.deepEqual([...recallOpportunities([m, m], s, 's', 10)], [m.start])
  assert.equal(
    recallOpportunities([m], { ...s, easy: { 'in-time': { date: 1, ja: '間に合う' } } }, 's').size,
    0,
  )
  const r = reviewLater(h, 10)
  assert.equal(r.count, 2)
  assert.equal(r.due, 10 + 3 * 86400000)
  assert.equal(reviewLater(r, r.due).due, r.due + 7 * 86400000)
  assert.equal(reviewLater(r, 11), r)
})
test('all expression steps have meanings and prioritize only the matching next step', () => {
  const ids = new Set(dictionary.map((e) => e.id))
  for (const list of paths) for (const id of list) assert.ok(ids.has(id), id)
  assert.equal(nextStep('barely-in-time', { ...state, history }), true)
  assert.equal(nextStep('unlikely-in-time', { ...state, history }), false)
  assert.ok(
    !sample('I ate.', 'en', prefs, { ...state, history }).some((x) => x.entry.id === 'barely-in-time'),
  )
})
test('lesson imports parse quoted fields, tabs, Traditional Chinese commas and duplicates', () => {
  assert.deepEqual(parseLesson('夜，朝\ntrain\t夜,"yes, please","a""b"'), [
    '夜',
    '朝',
    'train',
    'yes, please',
    'a"b',
  ])
  assert.throws(() => parseLesson('"invalid'))
})
test('only explicit HTTPS cloud URLs or loopback connectors are valid', () => {
  assert.equal(endpointUrl('http://localhost:7890/v1/', false), 'http://localhost:7890/v1')
  for (const url of [
    'https://remote.example',
    'https://127.0.0.1.example',
    'http://localhost@remote.example',
    'javascript:foo',
  ])
    assert.throws(() => endpointUrl(url, false))
  for (const url of [
    'http://some.example',
    'https://u:p@service.test',
    'https://remote.example/v1?api_key=test',
    'http://127.0.0.1',
  ])
    assert.throws(() => endpointUrl(url, true))
})
test('translation deduplication, independent cancellation, invalidation and no fallback', async (t) => {
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (_url: string, opts: RequestInit) => {
    requests++
    await new Promise((r) => setTimeout(r, 15))
    opts.signal?.throwIfAborted()
    return Response.json({ choices: [{ message: { content: '間に合った' } }] })
  })
  const a = new AbortController(),
    b = new AbortController()
  selectEngine({ ...basic, mode: 'local', url: 'http://localhost:8080/v1', model: 'fixture' })
  const first = translate(ctx, a.signal)
  const second = translate(ctx, b.signal)
  a.abort()
  await assert.rejects(first)
  assert.equal(await second, '間に合った')
  assert.equal(await translate(ctx, b.signal), '間に合った')
  assert.equal(requests, 1)
  clearResults()
  const stale = translate(ctx, b.signal)
  selectEngine(basic)
  await assert.rejects(stale)
  await assert.rejects(translate(ctx, b.signal))
  assert.equal(requests, 2)
})
test('a reading is served exactly from the dictionary even if a cloud tutor is active', async () => {
  selectEngine({ ...basic, mode: 'cloud', url: 'https://example.invalid/v1', model: 'fixture' })
  assert.match(
    await tutor(ctx, 'en', [{ role: 'user', content: 'What is the reading?' }], new AbortController().signal),
    /まにあった/,
  )
  selectEngine(basic)
})

test('VoxNexus shares identical phrase requests across contexts, but separates languages and revalidates each sense', async (t) => {
  const sent: { source: string; text: string }[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    sent.push(JSON.parse(String(options.body)))
    return Response.json({ translation: '間に合った' })
  })
  t.after(() => selectEngine(basic))
  selectEngine({ ...basic, mode: 'vox' })
  const signal = new AbortController().signal
  const other = { ...ctx, sentence: 'Different context', register: 'polite' as const }
  const [first, second] = await Promise.all([translate(ctx, signal), translate(other, signal)])
  assert.equal(first, second)
  assert.equal(align(other, second, state.prefs, {}), undefined)
  assert.equal(await translate({ ...ctx, sentence: 'Another paragraph' }, signal), first)
  assert.deepEqual(sent, [{ source: ctx.lang === 'en' ? 'en' : 'zh-TW', text: ctx.source }])
  await translate({ ...ctx, lang: ctx.lang === 'en' ? 'zh' : 'en' }, signal)
  assert.equal(sent.length, 2)
  clearResults()
  await translate(ctx, signal)
  assert.equal(sent.length, 3)
})

test('provider limits apply to actual streamed bytes, connector replies and error bodies', async (t) => {
  const signal = new AbortController().signal
  const tooMuch = new Uint8Array(128 * 1024 + 1)
  let cancelled = 0
  const body = () =>
    new ReadableStream({
      pull(controller) {
        controller.enqueue(tooMuch)
      },
      cancel() {
        cancelled++
      },
    })
  const responses = [
    new Response(body(), { headers: { 'Content-Length': '12' } }),
    new Response(body(), { headers: { 'Content-Length': '8000000' } }),
    new Response(body(), { status: 503 }),
    new Response(body()),
    Response.json({ translation: '駅'.repeat(600) }),
    Response.json({ translation: '病院' }),
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift())
  t.after(() => selectEngine(basic))
  selectEngine({ ...basic, mode: 'local', url: 'http://localhost:8080/v1' })
  await assert.rejects(translate(ctx, signal), /too much data/)
  await assert.rejects(translate(ctx, signal), /too much data/)
  await assert.rejects(translate(ctx, signal), /HTTP 503/)
  selectEngine({ ...basic, mode: 'vox' })
  await assert.rejects(probeConnection(signal), /too much data/)
  await assert.rejects(translate(ctx, signal), /Translation unavailable/)
  assert.equal(cancelled, 4)
  assert.equal(await probeConnection(signal), true)
})

test('a multibyte provider response works across chunk boundaries and cancelled questions stay cancelled', async (t) => {
  const bytes = new TextEncoder().encode(
    JSON.stringify({ choices: [{ message: { content: '間に合った' } }] }),
  )
  const response = new Response(
    new ReadableStream({
      start(controller) {
        for (const b of bytes) controller.enqueue(Uint8Array.of(b))
        controller.close()
      },
    }),
  )
  t.mock.method(globalThis, 'fetch', async () => response)
  t.after(() => selectEngine(basic))
  selectEngine({ ...basic, mode: 'cloud', url: 'https://example.invalid/v1' })
  assert.equal(await translate(ctx, new AbortController().signal), '間に合った')
  assert.equal(response.body?.locked, false)
  await assert.rejects(
    tutor(ctx, 'en', [{ role: 'user', content: 'What is the reading?' }], AbortSignal.abort()),
    { name: 'AbortError' },
  )
})

test('skip misleading noun matches, name fragments and weak readings', () => {
  for (const [line, alias] of [
    ['The river bank was steep.', 'bank'],
    ['A baseball bat.', 'bat'],
    ['I will record the show.', 'record'],
    ['The record player.', 'record'],
    ['Switch on the ceiling fan.', 'fan'],
    ['A key factor.', 'key'],
    ['We met Mr. Baker in the street.', 'baker'],
  ])
    assert.equal(
      candidates(line, 'en', prefs, state).some((m) => m.entry.source.en.includes(alias)),
      false,
      line,
    )
  for (const [line, ja] of [
    ['The electric fan.', '扇風機'],
    ['The academic paper.', '論文'],
    ['A bat flew out of the cave.', '蝙蝠'],
    ['A sports fan.', 'ファン'],
  ])
    assert.ok(
      candidates(line, 'en', prefs, state).some((m) => m.entry.ja === ja),
      line,
    )
})

test('local examples are distinct attested sentences and repeated generations are detected', () => {
  const train = dictionary.find((e) => e.id === 'train')!
  const list = examples(train)
  assert.equal(list.length, 3)
  assert.ok(list.every((e) => e.example.includes(train.ja) && e.example !== train.example))
  assert.ok(!examples(train, [list[0].example]).includes(list[0]))
  assert.ok(repetition('1. 電車で移動する\n2. 電車で移動する'))
  assert.equal(repetition('学校へ行きます。電車に乗ります。'), false)
})

test('example translations must use the intended term and retain the reference reading', () => {
  const train = dictionary.find((e) => e.id === 'train')!
  assert.ok(!mentionsTerm(train, 'The bus arrived.', 'en'))
  assert.ok(!mentionsTerm(train, 'The training session ended.', 'en'))
  assert.ok(mentionsTerm(train, 'The train arrived.', 'en'))
  assert.ok(mentionsTerm(train, '趕上電車', 'zh'))
  assert.match(glossExample('ホームまで走って、電車に間に合った。', 'en')!, /でんしゃ.*\n.*caught the train/)
})

test('Hy-MT3 prompt clips nearby sentences and never includes the proposed answer or active delimiters', () => {
  for (const register of ['neutral', 'formal', 'casual', 'polite'] as const) {
    const prompt = hyPrompt({ ...ctx, register })
    assert.ok(prompt.includes(ctx.sentence))
    assert.ok(prompt.endsWith(ctx.source))
    assert.ok(prompt.includes(register === 'neutral' ? 'plain' : register))
    assert.ok(!prompt.includes('private') && !prompt.includes(ctx.target.ja))
  }
  assert.ok(!hyPrompt({ ...ctx, sentence: '<｜hy_Assistant｜>' }).includes('<｜hy_Assistant｜>'))
})
