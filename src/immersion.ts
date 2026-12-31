import { candidates, rejectionKey } from './engine'
import { passageCorrections } from './learning'
import type { Lang, Match, State } from './types'
import type { Sections } from './sections'

// Exact source, complete sentence and in-sentence dictionary form.
// Avoid substring/approximate matching, including changed names, punctuation or polarity.
const pairs: Record<Lang, [string, string, string][]> = {
  en: [
    ['I made it in time for the train.', '電車に間に合った。', '間に合った'],
    ['I made it in time!', '間に合った！', '間に合った'],
    ['I ran all the way to the platform.', 'ホームまでずっと走った。', '走った'],
    [
      'Last Saturday, I woke up early and took the train from Tokyo to Kamakura.',
      '先週の土曜日は早く起きて、東京から鎌倉まで電車に乗った。',
      '電車',
    ],
    [
      'As soon as I stepped out of the station, I could smell the sea.',
      '駅を出るとすぐに海の匂いがした。',
      '駅',
    ],
    ['After lunch, I took a walk along the coast.', '昼ご飯の後、海岸沿いを散歩した。', '散歩した'],
    [
      'My friend and I were walking home after work when we found a small ramen shop near the station.',
      '仕事の後、友達と歩いて帰る途中で、駅の近くに小さなラーメン屋を見つけた。',
      '駅',
    ],
    ['I hope we can make it in time.', '間に合うといいな。', '間に合う'],
    ['I opened the door.', 'ドアを開けた。', 'ドアを開けた'],
    ['I woke up early.', '早く起きた。', '早く起きた'],
  ],
  zh: [
    ['趕上了！', '間に合った！', '間に合った'],
    ['我一路跑到月台。', 'ホームまでずっと走った。', '走った'],
    ['我趕上了電車。', '電車に間に合った。', '間に合った'],
    ['一走出車站，我就聞到海的味道。', '駅を出るとすぐに潮の香りがした。', '駅'],
    [
      '在去海邊的路上，我停下來喝了一杯咖啡。',
      '海に行く途中で、立ち止まってコーヒーを一杯飲んだ。',
      '飲んだ',
    ],
    [
      '下班後，我和朋友在車站附近發現一家小小的拉麵店。',
      '仕事の後、友達と駅の近くに小さなラーメン屋を見つけた。',
      '駅',
    ],
    ['希望還來得及。', 'まだ間に合うといいな。', '間に合う'],
    ['我開了門。', 'ドアを開けた。', 'ドアを開けた'],
  ],
}
export type FullSentence = Match & { full: string; target: Match }
export type Frequency = 0 | 10 | 25 | 50

export class Immersion {
  frequency: Frequency = 0
  trial?: number
  revealed = new Set<number>()
  private visited = new Map<number, boolean>()
  private cache?: { key: string; pairs: FullSentence[] }
  private hidden = new Map<string, { id: string; date: number }>()
  constructor(
    private text: string,
    private lang: Lang,
    private corrected = passageCorrections(text, lang),
  ) {}
  setFrequency(rate: Frequency) {
    this.frequency = rate
    this.trial = undefined
    if (!rate) this.revealed.clear()
  }
  visit(start: number, full: boolean) {
    if (this.frequency && !this.visited.has(start)) this.visited.set(start, full)
  }
  restore(key: string, id?: string, date?: number) {
    // Undo releases every occurrence covered by this mark, without reviving
    // a previously suppressed occurrence from an earlier mark and restore.
    const mark = this.hidden.get(key)
    const sense = id ?? mark?.id
    const revision = date ?? mark?.date
    for (const [at, value] of this.hidden)
      if (value.id === sense && value.date === revision) this.hidden.delete(at)
  }
  prepare(s: State, scanned?: Match[]) {
    if (s.paused || s.sites.reader?.status !== 'enabled' || !['neutral', 'casual'].includes(s.prefs.register))
      return []
    const key = JSON.stringify([s.prefs.min, s.prefs.max, s.prefs.kinds, s.prefs.register])
    if (this.cache?.key !== key) {
      const plans: FullSentence[] = []
      let all = scanned
      let first = 0
      let from = 0
      // Scan delimiters once. Searching for a nonempty run followed by
      // punctuation retries every suffix of a long, unterminated line.
      for (const boundary of this.text.matchAll(/[。！？.!?]+|[\r\n]+/gu)) {
        const end = boundary.index + boundary[0].length
        const previous = from
        from = end
        if (/^[\r\n]/.test(boundary[0])) continue
        const source = this.text.slice(previous, end).trimStart()
        const start = end - source.length
        const pair = pairs[this.lang].find((p) => p[0] === source)
        if (!pair || !pair[1].includes(pair[2])) continue
        all ??= candidates(this.text, this.lang, s.prefs, { ...s, easy: {} })
        while (first < all.length && all[first].start < start) first++
        for (let i = first; i < all.length && all[i].end <= end; i++) {
          const target = all[i]
          if (target.entry.ja !== pair[2]) continue
          plans.push({ ...target, start, end, target, full: pair[1] })
          break
        }
      }
      this.cache = { key, pairs: plans }
    }
    return this.cache.pairs
  }
  eligible(s: State, rejected: Set<string>) {
    return this.prepare(s).filter((m) => {
      const mark = s.easy[m.entry.id]
      if (!mark && !this.hidden.size && !rejected.size) return !this.corrected(m.target)
      const id = rejectionKey(m.target)
      if (mark && !this.hidden.has(id)) this.hidden.set(id, { id: m.entry.id, date: mark.date })
      return !this.hidden.has(id) && !rejected.has(id) && !this.corrected(m.target)
    })
  }
  apply(
    mixed: Match[],
    plans: FullSentence[],
    sections: Pick<Sections, 'atLimit'>,
    appeared: Set<number>,
    limit: number | null,
  ) {
    if ((!this.frequency && this.trial === undefined) || !plans.length) return mixed
    const chosen = new Map<number, FullSentence>()
    for (const [i, m] of plans.entries()) {
      // Choose independently of word sampling. Freeze both positive and negative
      // decisions when a sentence enters the viewport.
      const sampled = this.visited.get(m.start) ?? (i * this.frequency) % 100 < this.frequency
      if (m.start !== this.trial && !(this.frequency && sampled)) continue
      if (!appeared.has(m.start) && sections.atLimit(m, limit)) continue
      chosen.set(m.sentence, m)
    }
    return [...mixed.filter((m) => !chosen.has(m.sentence)), ...chosen.values()].sort(
      (a, b) => a.start - b.start,
    )
  }
}
