import type { Entry } from '../types'
import { handwritten } from '../dictionary'
import { extraExamples } from '../lexicon'

function* containing(term: string) {
  for (const entry of handwritten) if (entry.example.includes(term)) yield entry
  yield* extraExamples(term)
}

// Examples illustrate written forms and can use a different sense.
// Keep their source credits with each sentence.
export function examples(e: Entry, skip: string[] = []) {
  if (e.ja.length < 2) return []
  const found: Entry[] = []
  const seen = new Set([e.example])
  for (const item of containing(e.ja)) {
    const text = item.example
    if (seen.has(text) || skip.some((s) => s.includes(text))) continue
    seen.add(text)
    found.push(item)
    if (found.length === 3) break
  }
  return found
}

export function repetition(text: string) {
  const lines = text
    .split(/[\n。！？]+/)
    .map((s) => s.trim().replace(/^\d+[).、]\s*/, ''))
    .filter((s) => s.length >= 4)
  const seen = new Set<string>()
  for (const line of lines) {
    if (seen.has(line)) return true
    seen.add(line)
  }
  return /(.{8,60})\1\1/u.test(text)
}

// Handwritten translations for common examples from the original lessons.
const references = new Map<string, [string, string, string]>([
  [
    'ホームまで走って、電車に間に合った。',
    [
      'ほーむまではしって、でんしゃにまにあった。',
      'I ran to the platform and caught the train in time.',
      '我跑到月台，及時趕上了電車。',
    ],
  ],
  [
    '毎朝、電車で学校に行きます。',
    [
      'まいあさ、でんしゃでがっこうにいきます。',
      'I take the train to school every morning.',
      '我每天早上搭電車上學。',
    ],
  ],
  [
    'ホームで次の電車を待ちます。',
    [
      'ほーむでつぎのでんしゃをまちます。',
      'I wait on the platform for the next train.',
      '我在月台等下一班電車。',
    ],
  ],
  [
    '始発電車で海を見に行った。',
    [
      'しはつでんしゃでうみをみにいった。',
      'I took the first train to see the ocean.',
      '我搭第一班電車去看海。',
    ],
  ],
  [
    '大雪で電車に遅延が発生した。',
    ['おおゆきででんしゃにちえんがはっせいした。', 'Heavy snow delayed the train.', '電車因大雪而誤點了。'],
  ],
  [
    '切符を買って、電車に乗った。',
    [
      'きっぷをかって、でんしゃにのった。',
      'I bought a ticket and got on the train.',
      '我買了車票，搭上電車。',
    ],
  ],
  ['やっと電車が来た。', ['やっとでんしゃがきた。', 'The train finally arrived.', '電車終於來了。']],
  [
    '電車に乗ってから間違いに気づいた。',
    [
      'でんしゃにのってからまちがいにきづいた。',
      'I noticed the mistake after boarding the train.',
      '我上了電車才發現弄錯了。',
    ],
  ],
  [
    '電車の中で音楽を聴いた。',
    ['でんしゃのなかでおんがくをきいた。', 'I listened to music on the train.', '我在電車上聽音樂。'],
  ],
  [
    '緑の電車が海沿いを走る。',
    [
      'みどりのでんしゃがうみぞいをはしる。',
      'A green train runs along the coast.',
      '一列綠色電車沿著海岸行駛。',
    ],
  ],
  [
    '今出れば、ぎりぎり間に合う。',
    ['いまでれば、ぎりぎりまにあう。', 'If we leave now, we’ll just make it.', '現在出發的話，勉強趕得上。'],
  ],
  ['朝、パンを食べました。', ['あさ、ぱんをたべました。', 'I ate bread this morning.', '我早上吃了麵包。']],
  [
    '会議に間に合いました。',
    ['かいぎにまにあいました。', 'I made it to the meeting on time.', '我及時趕上會議了。'],
  ],
  [
    '今ならまだ間に合います。',
    ['いまならまだまにあいます。', 'There’s still time if we go now.', '現在去還來得及。'],
  ],
  [
    '最終電車に間に合いませんでした。',
    ['さいしゅうでんしゃにまにあいませんでした。', 'I missed the last train.', '我沒趕上末班電車。'],
  ],
])
export function glossExample(text: string, lang: 'en' | 'zh') {
  const entry = references.get(text)
  if (entry) return entry[0] + '\n' + entry[lang === 'en' ? 1 : 2]
}
export function mentionsTerm(e: Entry, result: string, lang: 'en' | 'zh') {
  const translated = result.toLowerCase()
  return e.source[lang].some((alias) => {
    const term = alias.toLowerCase()
    if (lang === 'zh') return translated.includes(term)
    return (' ' + translated.replace(/[^a-z]+/g, ' ') + ' ').includes(' ' + term + ' ')
  })
}
