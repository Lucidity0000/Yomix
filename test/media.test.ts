import test from 'node:test'
import assert from 'node:assert/strict'
import {
  advanceCaption,
  captionReader,
  captionText,
  chapterAt,
  cueEnds,
  cueWindow,
  parseCaptions,
  partAt,
  type Caption,
} from '../src/media/captions'
import { enclosed, rotateBox } from '../src/media/bubbles'
import { captionLanguages, cleanScan, ocrCodes } from '../src/media/source'
import { resolveLanguage } from '../src/language'
import { initialState } from '../src/types'
import { ReadingSession } from '../src/media/units'
import { dictionary } from '../src/dictionary'

test('auto uses both local OCR packs and keeps English spaces in mixed scans', () => {
  assert.deepEqual(ocrCodes('en', true), ['eng', 'chi_tra'])
  assert.deepEqual(ocrCodes('zh', true), ['eng', 'chi_tra'])
  assert.deepEqual(ocrCodes('en', false), ['eng'])
  assert.deepEqual(ocrCodes('zh', false), ['chi_tra', 'eng'])
  const scan = cleanScan('  趕 上 了 ！\n我 在 車 站 。\nThe train.\n')
  assert.equal(cleanScan('車 !'), '車!')
  assert.equal(scan, '趕上了！\n我在車站。\nThe train.')
  assert.equal(resolveLanguage(scan, { language: 'en', autoLanguage: true }), 'zh')
  assert.equal(resolveLanguage(scan, { language: 'en', autoLanguage: false }), 'en')
})

test('subtitles follow the dialogue language with a track fallback and manual override', () => {
  const cues = parseCaptions(
    'WEBVTT\n\n00:00.000 --> 00:01.000\n<v John Smith>好！\n\n00:01.000 --> 00:02.000\n小明：Go!\n\n00:02.000 --> 00:03.000\n趕上了！\n\n00:03.000 --> 00:04.000\n♪ 123 ♪',
  )
  const auto = captionLanguages(cues, 'en', true)
  assert.equal(auto.track, 'zh')
  assert.deepEqual(cues.map(auto.forCue), ['zh', 'en', 'zh', 'zh'])
  assert.equal(cues[0].text, 'John Smith: 好！')
  assert.deepEqual(cues.map(captionLanguages(cues, 'en', false).forCue), ['en', 'en', 'en', 'en'])
  assert.deepEqual(cues.map(captionLanguages(cues, 'zh', false).forCue), ['zh', 'zh', 'zh', 'zh'])
})

test('switching media language preserves highlights and shared sentence counts', () => {
  const session = new ReadingSession()
  const match = { start: 0, end: 5, sentence: 0, entry: dictionary[0] }
  const english = session.run('Train 火車', 'en', 'bubble-1', 'manga')
  english.revealed.add(0)
  english.sections.explain(match)
  const chinese = session.run(english.text, 'zh', 'bubble-1', 'manga')
  assert.equal(chinese.count, 1)
  assert.equal(chinese.sections.explain(match), false)
  assert.equal(chinese.count, 1)
  assert.equal(session.run(english.text, 'en', 'bubble-1', 'manga'), english)
  assert.equal(english.revealed.has(0), true)
  session.run('Edited', 'en', 'bubble-1', 'manga')
  assert.notEqual(session.run(english.text, 'zh', 'bubble-1', 'manga'), chinese)

  // A long track evicts old units but keeps each language's decisions
  // and the shared chapter counter. An edit invalidates both variants.
  const first = session.run('Train 火車', 'en', 'first', 'chapter')
  first.appeared.add(0)
  first.revealed.add(0)
  first.revealed.add(6)
  first.recall.add(0)
  first.rejected.add('0:5:train')
  first.hidden.add('6:8:train')
  first.sections.explain(match)
  const second = session.run(first.text, 'zh', 'first', 'chapter')
  second.appeared.add(6)
  const turn = () => {
    for (let i = 0; i < 100; i++) session.run('Cue ' + i, 'en', 'cue-' + i, 'chapter')
  }
  turn()
  const back = session.run(first.text, 'en', 'first', 'chapter')
  assert.notEqual(back, first)
  assert.equal(back.count, 1)
  assert.equal(back.sections.atLimit(match, 1), true)
  assert.equal(back.sections.explain(match), false)
  assert.deepEqual([...back.appeared], [0])
  assert.deepEqual([...back.revealed], [0, 6])
  assert.deepEqual([...back.recall], [0])
  assert.deepEqual([...back.rejected], ['0:5:train'])
  first.hidden.clear()
  assert.equal(back.hidden.size, 0)
  turn()
  assert.deepEqual([...session.run(first.text, 'zh', 'first', 'chapter').appeared], [6])
  turn()
  assert.equal(session.run('Edited', 'zh', 'first', 'chapter').appeared.size, 0)
  assert.equal(session.run('Edited', 'en', 'first', 'chapter').revealed.size, 0)

  const revisit = () => session.run('The train at the station.', 'en', 'revisit', 'chapter')
  const start = revisit()
  const [selected] = start.getMatches(initialState)
  assert.equal(selected.entry.id, 'train')
  start.appeared.add(selected.start)
  start.recall.add(selected.start)
  turn()
  const changed = { ...initialState, history: { station: { count: 5, posts: 2, last: 42, due: 1 } } }
  assert.notEqual(revisit(), start)
  assert.deepEqual(revisit().getMatches(changed), [selected])
  assert.ok(revisit().recall.has(selected.start))
  assert.equal(revisit().getMatches({ ...changed, wishlist: ['station'] })[0].entry.id, 'station')
  assert.deepEqual(revisit().getMatches({ ...changed, prefs: { ...changed.prefs, kinds: ['clause'] } }), [])
})

test('SRT and WebVTT preserve speaker text, timing and breaks', () => {
  const cues = parseCaptions(
    'WEBVTT\r\n\r\nNOTE credits\r\n\r\nname\r\n00:01.100 --> 00:03.600 align:start\r\n<v Nora>Hello!\r\n<i>Friends</i> &amp; family.\r\n\r\n',
  )
  assert.deepEqual(cues, [{ start: 1.1, end: 3.6, text: 'Nora: Hello!\nFriends & family.' }])
  assert.deepEqual(parseCaptions('1\n00:01:10,851 --> 00:01:13,203\n趕上了！\n'), [
    { start: 70.851, end: 73.203, text: '趕上了！' },
  ])
  assert.throws(() => parseCaptions('00:12.100 --> 00:01.500\nBackwards'))
  assert.equal(captionText('One &lt; two'), 'One < two')
})
test('continued cues inherit the sentence and section of the opening phrase', () => {
  const first = advanceCaption({ start: 299, end: 300, text: 'Nora: I made it in time' })
  const second = advanceCaption({ start: 300, end: 301, text: 'for the train. I sat down.' }, first)
  assert.equal(second.parts[0].sentence, first.parts[0].sentence)
  assert.equal(second.parts[0].unit, 'segment-0')
  assert.equal(partAt(second, 17).unit, 'segment-1')
  assert.notEqual(partAt(second, 17).sentence, first.parts[0].sentence)
  const third = advanceCaption({ start: 301, end: 302, text: 'Look!' }, second)
  assert.notEqual(third.parts[0].sentence, partAt(second, 17).sentence)
  const other = advanceCaption({ start: 300, end: 301, text: 'Otto: Good.' }, first)
  assert.notEqual(other.parts[0].sentence, first.parts[0].sentence)
})
test('caption chapters override five-minute boundaries even in Chinese', () => {
  const chapters = [{ start: 50, end: 602, text: '開場' }]
  const a = advanceCaption({ start: 299, end: 300, text: '我一路跑到' }, undefined, chapters)
  const b = advanceCaption({ start: 300, end: 301, text: '月台。趕上了！' }, a, chapters)
  assert.equal(a.parts[0].unit, 'chapter-50')
  assert.equal(a.parts[0].sentence, b.parts[0].sentence)
  assert.equal(a.parts[0].unit, b.parts[1].unit)
  assert.notEqual(a.parts[0].sentence, b.parts[1].sentence)
})
test('bubble detection ignores the exterior, empty spaces and preserves geometry', () => {
  const width = 240,
    height = 100,
    dark = new Uint8Array(width * height)
  for (const start of [10, 90, 170]) {
    for (let x = start; x < start + 60; x++)
      for (let y = 10; y < 90; y++)
        if (
          x === start ||
          x === start + 59 ||
          y === 10 ||
          y === 89 ||
          ((y === 48 || y === 50) && x > start + 18 && x < start + 41 && start < 170)
        )
          dark[y * width + x] = 1
  }
  const boxes = enclosed(dark, width, height)
  assert.equal(boxes.length, 2)
  for (const b of boxes) {
    const rotated = rotateBox(b, 1)
    assert.equal(rotated.w, b.h)
    const restored = rotateBox(rotated, -1)
    assert.ok(Math.abs(restored.x - b.x) < 1e-8 && Math.abs(restored.y - b.y) < 1e-8)
  }
})

test('one on-screen sentence per simultaneous cue, even at identical timestamps', () => {
  const cue = { start: 100, end: 102, text: 'Train.' }
  const first = advanceCaption(cue, undefined, [], 0)
  const next = advanceCaption(cue, first, [], 1)
  assert.notEqual(first.parts[0].sentence, next.parts[0].sentence)
  assert.equal(first.parts[0].unit, next.parts[0].unit)
  const quote = advanceCaption({ ...cue, text: 'He said “I made it in time.”' })
  assert.equal(quote.continues, false)
})
test('subtitle navigation respects active cues, gaps and millisecond timings', () => {
  const rows = [
    { cue: { start: 1, end: 2, text: 'One' } },
    { cue: { start: 2.003, end: 4, text: 'Two' } },
    { cue: { start: 2.004, end: 4, text: 'Three' } },
    { cue: { start: 4, end: 5, text: 'Four' } },
  ]
  assert.equal(cueWindow(rows, 1.5).before, undefined)
  assert.equal(cueWindow(rows, 2).before, rows[0])
  assert.equal(cueWindow(rows, 2.003).next, rows[2])
  assert.deepEqual(cueWindow(rows, 3), { before: rows[0], active: [rows[1], rows[2]], next: rows[3] })
  assert.deepEqual(cueWindow(rows, 4), { before: rows[2], active: [rows[3]], next: undefined })
})
test('indexed lookups preserve long overlaps, gaps, chapters and split sentences after seeking', () => {
  const cues = Array.from({ length: 5023 }, (_, i) => ({
    start: i,
    end: i === 3 ? 5021.5 : i + 0.9,
    text: i % 37 ? 'a phrase' : 'the end.',
  }))
  const rows = cues.map((cue) => ({ cue }))
  const ends = cueEnds(cues)
  const chapters = [
    { start: 1, end: 370, text: 'First' },
    { start: 371, end: 5020, text: 'Second' },
  ]
  const reference: Caption[] = []
  cues.forEach((cue, i) => reference.push(advanceCaption(cue, reference[i - 1], chapters, i)))
  const read = captionReader(cues, chapters)
  for (const i of [0, 1, 5022, 5021, 4352, 128, 127, 2351, 128, 129, 4999, 0, 370, 371]) {
    assert.deepEqual(read(i), reference[i])
    for (const time of [i, i + 0.9, i + 0.95]) {
      assert.deepEqual(cueWindow(rows, time, ends), cueWindow(rows, time))
      const chapter = chapters.findIndex((c) => c.start <= time && c.end > time)
      assert.equal(chapterAt(chapters, time), chapter === -1 ? undefined : chapter)
    }
  }
})
test('reject corrupt tracks before constructing browser cue nodes', () => {
  assert.throws(() => parseCaptions('00:00.000 --> 00:01.000\n' + 'word'.repeat(5000)), /oversized subtitle/)
  assert.throws(() => parseCaptions('00:00.000 --> 00:01.000\nCaption\n\n'.repeat(17)), /simultaneous/)
  assert.throws(
    () => parseCaptions('00:00.000 --> ' + '9'.repeat(20) + ':00:00.000\nCaption'),
    /No timed cues/,
  )
})
