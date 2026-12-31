import type { Entry, Match, Lang, Preferences } from '../types'
import { candidates } from '../engine'
import { levels, initialState } from '../types'

export interface Context {
  source: string
  sentence: string
  lang: Lang
  target: Entry
  alternativeForms?: string[]
  register: Preferences['register']
}
// UTF-16 offsets can cut a supplementary kanji or emoji in half. Native
// model workers reject unpaired surrogates even when JSON escapes them.
export function promptSlice(text: string, start: number, end: number) {
  return text
    .slice(start, end)
    .replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/gu, '')
    .replace(/[\uD800-\uDFFF]/gu, '\uFFFD')
}
export function contextFor(text: string, m: Match, lang: Lang, register: Preferences['register']): Context {
  const source = text.slice(m.start, m.end)
  const before = promptSlice(text, Math.max(m.start - 94, 0), m.start)
    .split(/[.!?。！？\r\n]/)
    .pop()!
  const after = promptSlice(text, m.end, m.end + 94).split(/[.!?。！？\r\n]/)[0]
  const ctx: Context = { source, sentence: (before + source + after).trim(), lang, target: m.entry, register }
  if (m.alternatives?.length) ctx.alternativeForms = m.alternatives.map((e) => e.ja)
  return ctx
}
export const escapeChatMarkers = (s: string) => s.replaceAll('<|', '＜|').replaceAll('|>', '|＞')
export function plamoPrompt(c: Context) {
  const style = c.register === 'polite' || c.register === 'formal' ? 'polite' : 'plain'
  const lang = c.lang === 'zh' ? 'zh-hant' : 'en'
  // Supply at most two curated nearby expressions as anchors. Never supply the
  // target translation to the model checking it, or another occurrence of it.
  const hints = new Set<string>()
  const prefs = { ...initialState.prefs, register: c.register }
  for (const { entry: e, start, end } of candidates(c.sentence, c.lang, prefs, initialState)) {
    if (e.extended || e.id === c.target.id || e.base === c.target.base) continue
    const alias = c.sentence.slice(start, end)
    if (
      alias.length <= 1 ||
      c.source.toLowerCase().includes(alias.toLowerCase()) ||
      alias.toLowerCase().includes(c.source.toLowerCase())
    )
      continue
    hints.add('<|plamo:index|>' + escapeChatMarkers(alias) + '<|plamo:item|>' + escapeChatMarkers(e.ja))
    if (hints.size === 2) break
  }
  const glossary = hints.size ? '<|plamo:tag|>glossary' + [...hints].join('') : ''
  return (
    '<|plamo:tag|>dataset<|plamo:msg|>translation' +
    '<|plamo:tag|>context<|plamo:msg|>' +
    escapeChatMarkers(c.sentence) +
    glossary +
    '<|plamo:tag|>input<|plamo:key|>lang<|plamo:val|>' +
    lang +
    '<|plamo:msg|>' +
    escapeChatMarkers(c.source) +
    '<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>ja<|plamo:key|>form<|plamo:val|>' +
    style +
    '<|plamo:msg|>'
  )
}
// Hy-MT3 uses a user turn without a system prompt. Do not include the
// dictionary answer. A translated fragment still has to pass alignment.
export function hyPrompt(c: Context) {
  const clean = (text: string) => text.replaceAll('<', '＜').replaceAll('>', '＞')
  const style = c.register === 'neutral' ? 'plain' : c.register
  return (
    '[Background Information]\n' +
    clean(c.sentence) +
    '\n\nPlease translate the following text into Japanese, taking the provided background information into consideration. Use ' +
    style +
    ' Japanese. Output only the translated fragment.\n\n[Source Text]\n' +
    clean(c.source)
  )
}
export function endpointUrl(value: string, cloud: boolean) {
  const url = new URL(value)
  if (url.username || url.password || url.search || url.hash)
    throw new Error('Use a base URL without credentials, query or fragment.')
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (cloud ? url.protocol !== 'https:' || local : !local || !['http:', 'https:'].includes(url.protocol))
    throw new Error(
      cloud ? 'The cloud service requires HTTPS.' : 'Only a loopback address is allowed in local mode.',
    )
  return url.href.replace(/\/+$/, '')
}

export function align(
  c: Context,
  output: string,
  prefs: Preferences,
  easy: Record<string, unknown>,
): Entry | undefined {
  const ja = output.trim().replace(/[。！]$/u, '')
  if (!ja || ja.length > 32 || /[\r\n<>]/.test(ja)) return
  // Verification is deliberately closed-vocabulary. Match the identical source
  // span, same dictionary sense and polarity, including the inflected form.
  if (ja === c.source || easy[c.target.id] || !prefs.kinds.includes(c.target.kind)) return
  const acceptable = (e: Entry) => {
    if (e.id !== c.target.id || e.ja !== ja || e.kind !== c.target.kind) return false
    if (
      e.register &&
      e.register !== prefs.register &&
      !(prefs.register === 'formal' && e.register === 'polite')
    )
      return false
    const level = e.level === 'Unrated' ? -1 : levels.indexOf(e.level)
    if (
      level === -1
        ? prefs.min !== 'N5' || prefs.max !== 'N1'
        : level < levels.indexOf(prefs.min) || level > levels.indexOf(prefs.max)
    )
      return false
    return e.source[c.lang].some(
      (w) => w.toLowerCase().replaceAll('’', "'") === c.source.toLowerCase().replaceAll('’', "'"),
    )
  }
  return c.register === prefs.register && acceptable(c.target) ? c.target : undefined
}
