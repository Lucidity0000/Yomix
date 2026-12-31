import type { HistoryItem, Lang, Learning, Match, Preferences, State } from './types'
import { levels } from './types'

export const paths = [
  ['in-time', 'barely-in-time', 'unlikely-in-time', 'thought-too-late'],
  ['train', 'boarded', 'after-boarding'],
  ['ate', 'try-eating', 'too-much-food', 'shouldnt-have-eaten'],
  ['wake', 'early-rise', 'overslept', 'wish-early'],
  ['open-door', 'door-please', 'door-could'],
  ['walk', 'walk-while', 'walk-habit'],
  ['decision', 'decided-to-go', 'decided-against'],
  ['thanks', 'thanks-polite', 'thanks-formal'],
  ['maybe', 'possibly'],
  ['deadline', 'meet-deadline'],
  ['work', 'after-work', 'overtime'],
]
const previous = new Map(paths.flatMap((p) => p.slice(1).map((id, i) => [id, p[i]] as const)))
export function nextStep(id: string, s: Learning) {
  const prev = previous.get(id)
  return !!(prev && !s.history[id] && (s.easy[prev] || s.history[prev]))
}
export function fingerprint(text: string) {
  let a = 2166136261,
    b = 5381
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619)
    b = Math.imul(b, 33) ^ text.charCodeAt(i)
  }
  return (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36)
}
// Bound to this session. No stored posts, URLs, offsets or review penalties.
const rejected = new Set<string>()
function contextId(text: string, m: Match, lang: Lang) {
  const left = text
    .slice(Math.max(0, m.start - 72), m.start)
    .split(/[。.!?！？\n]/)
    .at(-1)!
  const right = text.slice(m.end, m.end + 72).split(/[。.!?！？\n]/)[0]
  const fold = (s: string) => s.replace(/\s+/gu, ' ').trim().toLowerCase()
  return (
    lang +
    ':' +
    m.entry.id +
    ':' +
    fingerprint([left, text.slice(m.start, m.end), right].map(fold).join('\n'))
  )
}
export function rememberRejection(text: string, m: Match, lang: Lang) {
  if (rejected.size >= 256) rejected.delete(rejected.values().next().value!)
  rejected.add(contextId(text, m, lang))
}
export const wasRejected = (text: string, m: Match, lang: Lang) =>
  rejected.size > 0 && rejected.has(contextId(text, m, lang))
export function resetCorrections() {
  rejected.clear()
}

export function recallOpportunities(matches: Match[], s: State, seed: string, now = Date.now()) {
  const prompts = new Set<number>()
  if (!s.reverse) return prompts
  const seen = new Set<string>()
  const ranked = matches
    .filter((m) => {
      const id = m.entry.id
      if (!s.history[id] || s.easy[id] || seen.has(id)) return false
      seen.add(id)
      return true
    })
    .map((m) => ({
      m,
      due: s.history[m.entry.id].due <= now,
      tie: parseInt(fingerprint(seed + m.entry.id + m.start).split('-')[0], 36),
    }))
  ranked.sort((a, b) => Number(b.due) - Number(a.due) || a.tie - b.tie)
  for (const r of ranked) {
    if (prompts.size >= Math.ceil(matches.length / 4)) break
    if (r.due || r.tie % 4 === 0) prompts.add(r.m.start)
  }
  return prompts
}
export function reviewLater(h: HistoryItem, now = Date.now()): HistoryItem {
  if (h.due > now) return h
  const reviews = (h.reviews || 0) + 1
  return { ...h, reviews, due: now + [1, 3, 7][Math.min(2, reviews)] * 86400000 }
}
export function suggestion(s: State, explained: number, id: string): Partial<Preferences> | undefined {
  if (!s.adaptive || (explained < 3 && (s.history[id]?.posts ?? 0) < 2)) return
  const p = s.prefs
  if (p.density > 5) return { density: Math.max(5, p.density - 5) }
  if (p.kinds.length > 1 && p.kinds.some((k) => k !== 'word'))
    return { kinds: p.kinds.filter((k) => k !== (p.kinds.includes('clause') ? 'clause' : 'expression')) }
  if (levels.indexOf(p.max) > levels.indexOf(p.min)) return { max: levels[levels.indexOf(p.max) - 1] }
}

export function parseLesson(text: string) {
  const terms = new Set<string>()
  let field = '',
    quoted = false
  const flush = () => {
    const term = field.trim()
    if (term && term.length <= 96) terms.add(term)
    field = ''
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"'
        i++
      } else quoted = !quoted
    } else if (!quoted && /[,、，\t\r\n]/.test(ch)) flush()
    else field += ch
  }
  if (quoted) throw new Error('A quoted field is unfinished.')
  flush()
  if (terms.size > 5000) throw new Error('Import up to 5,000 terms at a time.')
  if (!terms.size)
    throw new Error('Use UTF-8 text with one word or expression per field, up to 96 characters each.')
  return [...terms]
}

export function readingQuestion(q: string) {
  return /^(?:what(?:’s|'s| is) (?:its |the )?(?:kana|pronunciation|reading)|how (?:do (?:I|you)|to) (?:read|pronounce) (?:this|it|this word)|read(?:ing)?|kana|pronunciation|(?:這個詞|這個字|這個單字)?(?:怎麼讀|怎麼唸|怎麼念|讀音|假名|發音))[?？.！!。 ]*$/iu.test(
    q.trim(),
  )
}
