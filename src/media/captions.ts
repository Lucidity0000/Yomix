export type Cue = { start: number; end: number; text: string }

function time(value: string) {
  const match = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/.exec(value)
  return match
    ? Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000
    : NaN
}

// Never insert subtitle markup into the DOM. Keep a WebVTT voice annotation
// visible as a speaker label and preserve line breaks inside a cue.
const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  nbsp: '\u00a0',
  lrm: '\u200e',
  rlm: '\u200f',
}
export function captionText(text: string) {
  return text
    .replace(/<v(?:\.[^\s>]+)*\s+([^>]+)>/gi, '$1: ')
    .replace(/<\/?(?:v|b|i|u|c|ruby|rt|lang|font)(?:[.\s][^>]*)?>|<[\d:.]+>/gi, '')
    .replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (_, name) => entities[name])
}

export function parseCaptions(source: string): Cue[] {
  const cues: Cue[] = []
  const blocks = source
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split(/\n[\t ]*\n+/)
  for (const block of blocks) {
    const lines = block.replace(/^\n+/, '').split('\n')
    if (/^(NOTE|STYLE|REGION)(\s|$)/.test(lines[0])) continue
    const index = lines[0].includes('-->') ? 0 : 1
    const match = /^\s*(\S+)\s+-->\s+(\S+)/.exec(lines[index] ?? '')
    if (!match) continue
    const start = time(match[1]),
      end = time(match[2])
    if (!(start >= 0 && end > start && Number.isSafeInteger(Math.round(end * 1000)))) continue
    const payload = lines
      .slice(index + 1)
      .join('\n')
      .replace(/\n$/, '')
    // Guard the layout engine against a corrupt or unsegmented track.
    if (payload.length > 16384 || cues.length >= 50000)
      throw new Error('This track contains too many cues or an oversized subtitle.')
    const text = captionText(payload)
    if (text.trim()) cues.push({ start, end, text })
  }
  if (!cues.length) throw new Error('No timed cues found. Choose a UTF-8 SRT or WebVTT file.')
  cues.sort((a, b) => a.start - b.start)
  let active: number[] = []
  for (const cue of cues) {
    active = active.filter((end) => end > cue.start)
    if (active.length >= 16) throw new Error('Too many simultaneous subtitles. Check this track’s timing.')
    active.push(cue.end)
  }
  return cues
}

// Starts are sorted but ends are not. A cue can span many shorter ones.
// Track the latest end in each block so seeking skips expired groups.
export const cueBlock = 128
export function cueEnds(cues: Cue[]) {
  const ends = new Float64Array(Math.ceil(cues.length / cueBlock))
  cues.forEach(({ end }, i) => {
    const block = Math.floor(i / cueBlock)
    ends[block] = Math.max(ends[block], end)
  })
  return ends
}

// A timestamp can fall in the middle of an existing cue or in a gap.
// Previous always navigates to an earlier start, never back to the cue
// the viewer already has on screen.
export function cueWindow<T extends { cue: Cue }>(rows: T[], time: number, ends?: Float64Array) {
  const active: T[] = []
  let before: T | undefined, next: T | undefined
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (row.cue.start > time) {
      next = row
      break
    }
    if (ends && i % cueBlock === 0 && ends[i / cueBlock] <= time) {
      i = Math.min(i + cueBlock, rows.length) - 1
      if (!active.length) before = rows[i]
    } else if (row.cue.end > time) active.push(row)
    else if (!active.length) before = row
  }
  return { active, before, next }
}

type Part = { start: number; end: number; sentence: string; unit: string }
export type Caption = { parts: Part[]; end: number; continues: boolean; speaker: string }

export function partAt(caption: Caption, offset: number) {
  return caption.parts.find((part) => part.end > offset) ?? caption.parts[caption.parts.length - 1]
}

// A sentence can continue across several cues or blocks. Retain just the
// predecessor at each visited block boundary and a small working set.
export function captionReader(cues: Cue[], chapters: Cue[] = []) {
  const boundaries = new Map<number, Caption>()
  const recent = new Map<number, Caption>()
  return (index: number) => {
    const hit = recent.get(index)
    if (hit) return hit
    let from = index
    while (from > 0 && !recent.has(from - 1) && !boundaries.has(from)) from--
    let previous = recent.get(from - 1) ?? boundaries.get(from)
    for (let i = from; i <= index; i++) {
      previous = advanceCaption(cues[i], previous, chapters, i)
      if ((i + 1) % cueBlock === 0) boundaries.set(i + 1, previous)
      if (i > index - cueBlock) recent.set(i, previous)
    }
    while (recent.size > cueBlock) recent.delete(recent.keys().next().value!)
    return previous!
  }
}

export function chapterAt(chapters: Cue[], time: number) {
  let low = 0,
    high = chapters.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (chapters[mid].start <= time) low = mid + 1
    else high = mid
  }
  return low && time < chapters[low - 1].end ? low - 1 : undefined
}

export function advanceCaption(cue: Cue, previous?: Caption, chapters: Cue[] = [], ordinal = 0): Caption {
  const { text, start, end } = cue
  const speaker = text.match(/^\s*(?:[-–—]\s*)?([^\n:：]{1,40})[:：]/)?.[1] ?? ''
  const continued =
    previous?.continues &&
    start >= previous.end - 0.05 &&
    start - previous.end <= 3 &&
    !/^\s*[-–—]\s/.test(text) &&
    (!speaker || speaker === previous.speaker)
  const last = continued && previous.parts[previous.parts.length - 1]
  const index = chapterAt(chapters, start)
  const chapter = index === undefined ? undefined : chapters[index]
  const section = chapter ? 'chapter-' + chapter.start : 'segment-' + Math.floor(start / 300)
  const parts: Part[] = []
  let from = 0
  function add(to: number) {
    const inherited = !from && last
    parts.push({
      start: from,
      end: to,
      sentence: inherited ? inherited.sentence : start + '/' + ordinal + '/' + from,
      unit: inherited ? inherited.unit : section,
    })
    from = to
  }
  for (const mark of text.matchAll(
    /[。！？!?…]+|\.+(?=[\s"’”')\]]|$)|\n(?=[ \t]*(?:[-–—]\s|[^\n:：]{1,40}[:：]))/gu,
  )) {
    if (mark[0] === '.' && /\b(?:mr|mrs|ms|dr|prof|e\.g|i\.e|[a-z])$/i.test(text.slice(0, mark.index)))
      continue
    add(mark.index + mark[0].length)
  }
  const continues = !!text.slice(from).replace(/["'”’」』）\s]/gu, '')
  if (!parts.length || continues) add(text.length)
  else parts[parts.length - 1].end = text.length
  return { parts, end, continues, speaker: speaker || (continued ? previous.speaker : '') }
}
