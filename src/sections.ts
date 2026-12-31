import type { Match } from './types'

/** Offset based boundaries keep copy, reveal and sampling on the exact source. */
function boundaries(text: string) {
  const paragraphs = [0]
  let chapters: number[] | undefined
  let first = true
  for (const line of text.matchAll(/[^\r\n]+/gu)) {
    const label = line[0].trim()
    if (!label) continue
    // Store offsets only. Once a heading appears it defines the sections
    // and the other paragraph boundaries are no longer needed.
    if (
      /^(?:#{1,6}\s+|(?:chapter|part|section)\s+(?:\d+|[ivxlcdm]+|one|two|three)\b|第[〇零一二三四五六七八九十百千兩\d０-９]+[章節篇部])/iu.test(
        label,
      )
    ) {
      chapters ??= [0]
      if (!first) chapters.push(line.index)
    } else if (!first && !chapters) paragraphs.push(line.index)
    first = false
  }
  return chapters ?? paragraphs
}
class Progress {
  studied = new Set<string>()
  sentences = new Map<number, Set<string>>()
  count = 0
}
export class Sections {
  private starts: number[]
  private parts = new Map<number, Progress>()
  private current = 0
  constructor(text: string, article: boolean) {
    this.starts = article ? boundaries(text) : [0]
  }
  private index(offset: number) {
    let lo = 0,
      hi = this.starts.length
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1
      if (this.starts[mid] <= offset) lo = mid
      else hi = mid
    }
    return lo
  }
  get partNumber() {
    return this.starts.length > 1 ? this.current + 1 : null
  }
  get count() {
    return this.parts.get(this.current)?.count ?? 0
  }
  atLimit(m: Match, limit: number | null) {
    return limit !== null && (this.parts.get(this.index(m.start))?.count ?? 0) >= limit
  }
  explain(m: Match) {
    this.current = this.index(m.start)
    const part = this.parts.get(this.current) ?? new Progress()
    this.parts.set(this.current, part)
    const ids = part.sentences.get(m.sentence) ?? new Set<string>()
    const id = m.entry.id
    if (!ids.size) part.count++
    ids.add(id)
    part.sentences.set(m.sentence, ids)
    const first = !part.studied.has(id)
    part.studied.add(id)
    return first
  }
  remove(id: string) {
    const removed: Array<() => void> = []
    for (const part of this.parts.values())
      for (const ids of part.sentences.values()) {
        if (!ids.delete(id)) continue
        if (!ids.size) part.count--
        removed.push(() => {
          if (!ids.size) part.count++
          ids.add(id)
        })
      }
    return () => removed.forEach((undo) => undo())
  }
}
