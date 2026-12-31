import test from 'node:test'
import assert from 'node:assert/strict'
import { advanceCaption, captionText, cueWindow, parseCaptions, partAt } from '../src/media/captions'
import { enclosed, rotateBox } from '../src/media/bubbles'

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
test('reject corrupt tracks before constructing browser cue nodes', () => {
  assert.throws(() => parseCaptions('00:00.000 --> 00:01.000\n' + 'word'.repeat(5000)), /oversized subtitle/)
  assert.throws(() => parseCaptions('00:00.000 --> 00:01.000\nCaption\n\n'.repeat(17)), /simultaneous/)
  assert.throws(
    () => parseCaptions('00:00.000 --> ' + '9'.repeat(20) + ':00:00.000\nCaption'),
    /No timed cues/,
  )
})
