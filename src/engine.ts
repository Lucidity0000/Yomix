import { fingerprint, nextStep, wasRejected } from './learning'
import { entryById, releaseDictionary, visitDictionary } from './dictionary'
import { displayed, extendedEntry, extendedListing, type Listing } from './lexicon'
import { levels } from './types'
import type { Entry, Lang, Learning, Match, Preferences, Register } from './types'

export { lookup } from './lookup'

export interface SampleOptions {
  /** Stable for the lifetime of the reading unit. */
  seed?: string
  /** Local to one revision of one unit. */
  rejected?: Set<string>
  /** UTF-16 offsets into the original text, end exclusive. */
  range?: [number, number]
  now?: number
  contextual?: boolean
  automatic?: boolean
  battery?: boolean
}

export function validLimit(raw: string): number | null {
  const value = Number(raw)
  return /^\d+$/.test(raw.trim()) && Number.isSafeInteger(value) && value > 0 ? value : null
}

export function rejectionKey(match: Match): string {
  return `${match.start}:${match.end}:${match.entry.id}`
}

// Only fold one-code-unit characters so offsets always refer to the original.
function fold(text: string): string {
  return text.replace(/[A-Z]/g, (c) => c.toLowerCase()).replace(/’/g, "'")
}

// Most spellings have a single entry. Only allocate a list for actual
// collisions (e.g. register variants), never for intermediate prefixes.
type Forms = number | Entry | Entry[]
const resolveEntry = (ref: Entry | number) => (typeof ref === 'number' ? extendedEntry(ref) : ref)
type Index = { words: Map<string, Forms>; lengths: Map<string, number[]> }
const indexes: Partial<Record<Lang, Index>> = {}
let segmenter: Intl.Segmenter | undefined
const wordChar = /[\p{Script=Latin}\p{Mark}\d_]/u

function singleCharacterWords(text: string) {
  segmenter ??= new Intl.Segmenter('zh-TW', { granularity: 'word' })
  const words = segmenter.segment(text)
  if (text.length < 4096) return (at: number) => words.containing(at)?.segment.length === 1
  // Sparse random access can repeatedly scan a long unpunctuated stretch
  // of Han text. Matches arrive in order, so retain just the current word.
  const cursor = words[Symbol.iterator]()
  let word = cursor.next()
  return (at: number) => {
    while (!word.done && word.value.index + word.value.segment.length <= at) word = cursor.next()
    return !word.done && word.value.index === at && word.value.segment.length === 1
  }
}

// English can only end at a word boundary. In Chinese any character can
// start the next word. Store lengths only for phrases beyond that prefix.
function prefixEnd(text: string, start: number, lang: Lang) {
  let end = start + 1
  if (lang === 'en') while (end < text.length && wordChar.test(text[end])) end++
  return end
}

/** Discard only reusable matching data. No source text or learning state is cached here. */
export function clearCache(): void {
  delete indexes.en
  delete indexes.zh
  alternateEntries.clear()
  segmenter = undefined
  releaseDictionary()
}

function index(lang: Lang): Index {
  const existing = indexes[lang]
  if (existing) return existing
  const words = new Map<string, Forms>()
  const lengths = new Map<string, number[]>()
  visitDictionary(lang, (source, entry) => {
    const key = fold(source)
    const forms = words.get(key)
    if (Array.isArray(forms)) forms.push(resolveEntry(entry))
    else if (forms !== undefined) words.set(key, [resolveEntry(forms), resolveEntry(entry)])
    else words.set(key, entry)
    const end = prefixEnd(key, 0, lang)
    if (key.length === end) return
    const prefix = key.slice(0, end)
    const sizes = lengths.get(prefix)
    if (!sizes) lengths.set(prefix, [key.length])
    else if (!sizes.includes(key.length)) sizes.push(key.length)
  })
  for (const sizes of lengths.values()) sizes.sort((a, b) => b - a)
  return (indexes[lang] = { words, lengths })
}

function variant(entries: Forms, register: Register): Listing | undefined {
  if (typeof entries === 'number') return extendedListing(entries)
  if (!Array.isArray(entries))
    return !entries.register ||
      entries.register === 'neutral' ||
      entries.register === register ||
      (register === 'formal' && entries.register === 'polite')
      ? entries
      : undefined
  return (
    entries.find((e) => e.register === register) ??
    (register === 'formal' ? entries.find((e) => e.register === 'polite') : undefined) ??
    entries.find((e) => !e.register || e.register === 'neutral')
  )
}

const terminal = /[。！？!?….\r\n]/
const abbreviation = /\b(?:mr|ms|mrs|dr|prof|st|e\.g|i\.e|[a-z])$/i
const verbContext = /\b(?:to|i|you|we|they|he|she|can|will|must|should|would|could|please|'ll)\s+$/
const nounSense =
  /^(?:train|book|park|shop|spot|place|fish|wind|work|plan|report|e-?mail|project|schedule|team)$/
const nonRailStation =
  /\b(?:gas|petrol|filling|police|radio|bus|space|power|weather|charging|television|tv)\s+$/

function sentenceBreak(text: string, at: number): boolean {
  if (text[at] !== '.') return true
  if (wordChar.test(text[at + 1] ?? '')) return false
  return !abbreviation.test(text.slice(Math.max(0, at - 6), at))
}

// Narrow checks for frequent ambiguous senses in this dictionary. If the
// context is weak, skip it even if we fall short of the density target.
function usableEnglish(
  source: string,
  before: string,
  after: string,
  capitalized: boolean,
  alternative = false,
): boolean {
  if (capitalized && /\b(?:(?:dr|mr|mrs|ms|prof)\.?|miss|sir|uncle|aunt|called|named|met)\s+$/.test(before))
    return false
  if (/(?:\b(?:no|never|not)|n't)\s+(?:(?:really|very|quite)\s+)?$/.test(before)) return false
  if (
    nounSense.test(source) &&
    (verbContext.test(before) || /^\s+(?:me|him|her|us|them|a|an|your|our|their|my|the)\b/.test(after))
  )
    return false

  if (alternative) return true
  switch (source) {
    case 'like':
    case 'likes':
      return (
        /\b(?:i|we|you|they|he|she|who|would|do|does|really|also|both|still)\s+$/.test(before) &&
        !/\b(?:would|look|looks|seem|seems|feel|feels|sound|sounds|taste|tastes)\s+(?:really\s+)?$/.test(
          before,
        )
      )
    case 'a cold':
      return !/^\s+[\p{L}]/u.test(after)
    case 'running':
      return (
        /\b(?:motor|engine|machinery|operation|plant|vehicle)\b/.test(inSentence(before, after)) &&
        !/\s+(?:late|out|away|water|shoes|time|costs?)\b/.test(after)
      )
    case 'please':
      return /^(?:\s*[,!.?]|\s*$)/.test(after)
    case 'green':
      return /^\s+(?:tea|apple|trees?|plants?|leaves|garden|grass|light|fields?|hills?|mountains?|onions?|vegetables?)\b/.test(
        after,
      )
    case 'park':
      return !capitalized || !/\w\s+$/.test(before)
    case 'bank':
      if (/^\s+of\s+(?:clouds?|snow|fog|lights?|switches|computers?|monitors?)\b/.test(after)) return false
      return !/\b(?:river|canal|water|lake|snow|blood|food|data|cloud|power|sand|stream|fishing|pond)\b/.test(
        inSentence(before, after),
      )
    case 'record':
      return !/\b(?:vinyl|turntable|album|lp|player|song|music|label)\b/.test(inSentence(before, after))
    case 'row':
      // 口論 is limited to arguments.
      if (/^\s+of\b/.test(after) || /\bin a\s+$/.test(before)) return false
      return (
        /\b(?:had|have|has|having|started|caused|sparked)\s+an?\s+(?:(?:big|huge|heated|angry|bitter|terrible)\s+)?$/.test(
          before,
        ) || /^\s+(?:broke out|erupted|escalated)\b/.test(after)
      )
    case 'bow':
      // 船首 requires evidence that the source is part of a vessel.
      return (
        /\b(?:ship|boat|yacht|ferry|canoe|vessel|sailboat)(?:'s)?\s+$/.test(before) ||
        /^\s+of\s+(?:the|a|our|my|their|this)\s+(?:ship|boat|yacht|ferry|canoe|vessel|sailboat)\b/.test(
          after,
        ) ||
        /^\s+and stern\b/.test(after)
      )
    case 'bat':
      return /\b(?:mammal|cave|flew|flying|wings|nocturnal|fruit|bats|upside down)\b/.test(
        inSentence(before, after),
      )
    case 'fan':
      return (
        /\b(?:huge|big|massive|of|sports|soccer|baseball|football|music|anime|movie|club)\b/.test(
          inSentence(before, after),
        ) && !/\b(?:ceiling|switch|electric|blade|motor|desk|air)\b/.test(inSentence(before, after))
      )
    case 'key':
      return !/\b(?:success|keyboard|factors?|points?|role|music|major|minor|answer|issues?|feature|findings?)\b/.test(
        inSentence(before, after),
      )
    case 'train':
      return !/^\s+of\s+thought\b/.test(after)
    case 'station':
    case 'stations':
      return !nonRailStation.test(before)
    case 'platform':
      return /\b(?:train|railway|rail|tracks|subway|metro)\b/.test(inSentence(before, after))
    case 'local':
      return !/^\s+(?:train|storage|time|disk|network)\b/.test(after)
    case 'old':
      return (
        !/\b(?:years?|months?|days?|weeks?|hours?)\s+$/.test(before) &&
        !/^\s+(?:man|woman|people|friend|friends|lady|person|boy|girl)\b/.test(after)
      )
    case 'quiet':
    case 'peaceful':
      return !/\b(?:is|was|be|were|are|feel|felt|seemed|keep)\s+(?:very\s+)?$/.test(before)
    case 'little':
      // 小さい describes size. A standalone "a little" usually describes degree.
      return (
        /^\s+[\p{L}]/u.test(after) &&
        !/^\s+(?:bit|less|more|time|money|sand|salt|sugar|rice|water|food|rain|later|earlier|too|longer|further|better|worse|of)\b/.test(
          after,
        )
      )
    case 'wooden':
      return /^\s+(?:houses?|buildings?|cabins?|temples?|shrines?|bridges?|shops?|homes?)\b/.test(after)
    case 'owner':
      return /\b(?:shop|store|restaurant|cafe|café|bar|bakery)(?!\w)/.test(before + ' ' + after)
    case 'cool':
      return /\b(?:weather|air|breeze|day|night|morning|evening|temperature|wind)\b/.test(
        inSentence(before, after),
      )
    case 'clear':
    case 'crystal clear':
      return (
        !verbContext.test(before) &&
        /\b(?:sky|air|water|light|blue|voice|river|sea)\b/.test(inSentence(before, after))
      )
    case 'apple':
      return !capitalized && !/^\s+(?:watch|store|music|inc|silicon|tv|pay)\b/.test(after)
    case 'ordered':
      return !/^(?:\s+\w+)?\s+to\b/.test(after)
    case 'hot':
      return /\b(?:coffee|tea|food|drink|water|soup|broth|ramen|rice|milk|sandwich|meal|noodles|chocolate)\b/.test(
        inSentence(before, after),
      )
    case 'meeting':
      return !/\b(?:am|was|are|were|is|'m|'re|'s)\s+$/.test(before)
    case 'company':
      return !/\b(?:some|enjoy|keep|kept|him|her|me|us|them|your|good)\s+$/.test(before)
    case 'repair':
      return !/\b(?:a|the|my|your|our)\s+$/.test(before)
    default:
      return true
  }
}

function inSentence(before: string, after: string) {
  return before.split(terminal).pop() + ' ' + after.split(terminal)[0]
}

function usableChinese(source: string, before: string, after: string): boolean {
  if (
    /(?:不|沒|沒有|別|無|未|並非|不要|不能|不會|不想|不用|不太|不是很|不怎麼|沒辦法|沒在|沒有在|不可以|不敢|沒能|還沒|不應該)\s*$/.test(
      before,
    )
  )
    return false
  if (/[ぁ-ヿ]$/.test(before) || /^[ぁ-ヿ]/.test(after)) return false
  if (source === '麻煩' && (!before || /^(?:你|您|幫|請|給|讓|一下|各位|大家|了)/.test(after))) return false
  if (
    /^(?:好熱|很熱)$/.test(source) &&
    (/^[情鬧門心愛衷]/.test(after) ||
      /(?:飯|湯|茶|水|麵|咖啡|食物|鍋|菜|牛奶)(?:還是|真的|還)?$/.test(before))
  )
    return false
  // 粉絲 can be glass noodles. Require a clue that it means an admirer.
  if (source === '粉絲') {
    if (/^(?:湯|煲|鍋|沙拉)/.test(after) || /(?:吃|煮|炒|燙|蒸|泡)[^。！？\n]{0,5}的$/.test(before))
      return false
    return (
      /(?:偶像|明星|歌手|球隊|支持|忠實|超級|頭號|鐵桿|的|位|名)$/.test(before) ||
      /^(?:們|團|專頁|見面會|俱樂部|數量|人數)/.test(after)
    )
  }
  if (source === '便宜' && /^(?:行事|之計)/.test(after)) return false
  if (source === '關門' && /^(?:大吉|時間|了)/.test(after)) return false
  if (source === '下雨' && (/^(?:了|過)/.test(after) || /(?:昨晚|昨天|前天|上週|那天)$/.test(before)))
    return false
  if ((source === '去上班' || source === '搭火車') && /^了/.test(after)) return false
  if (
    /^(?:吃飯|吃過飯|吃了飯)/.test(source) &&
    (/(?:靠|指望|憑)[^。！？\n]{0,12}$/.test(before) || after.startsWith('的傢伙'))
  )
    return false
  if (source === '改變' && !/^(?:自己|現狀|想法|主意|世界|計畫|計劃|方向|習慣)/.test(after)) return false
  if (source === '真的' && /^嗎/.test(after)) return false
  if (source === '朋友' && /[小男女]$/.test(before)) return false
  if (source === '蘋果' && /^(?:公司|電腦|手機|商店|專賣店|日報|手錶)/.test(after)) return false
  if (source === '點了' && /^(?:頭|點頭|讚|個讚|火|燈|開|進|選|連結|按鈕)/.test(after)) return false
  if (source === '開門' && /^(?:見山|做生意|時間|營業)/.test(after)) return false
  return true
}

function safeContext(
  text: string,
  original: string,
  lang: Lang,
  start: number,
  end: number,
  entry: Entry,
  alternative = false,
): boolean {
  const before = text.slice(Math.max(0, start - 70), start)
  const after = text.slice(end, end + 70)
  const source = text.slice(start, end)
  if (lang === 'zh' && entry.uncertainChinese) return false
  if (entry.extended && lang === 'en' && entry.noun) {
    // Be conservative about English noun/verb homographs and proper names.
    if (/\b(?:i|you|we|they|he|she|can|will|must|should|would|could|please|'ll)\s+$/.test(before))
      return false
    if (
      /\bto\s+$/.test(before) &&
      !/\b(?:go|went|walk|walked|come|came|return|returned|next)\s+to\s+$/.test(before)
    )
      return false
    if (/^[A-Z]/.test(original[start]) && /[^.!?\n]\s+$/.test(original.slice(Math.max(0, start - 5), start)))
      return false
    if (/^\s+(?:me|him|her|us|them|a|an|your|our|their|my|the)\b/.test(after)) return false
  }
  // A clause may be embedded in a sentence, but never translate a whole
  // sentence as a clause. Standalone lexical expressions such as 趕上了！ work.
  if (entry.kind === 'clause') {
    const left = text.slice(0, start).trimEnd()
    const right = text.slice(end).trimStart()
    if ((!left || terminal.test(left[left.length - 1])) && (!right || terminal.test(right[0]))) return false
  }
  return lang === 'zh'
    ? usableChinese(source, before, after)
    : usableEnglish(source, before, after, /[A-Z]/.test(original[start]), alternative)
}

// Only a context check may introduce these alternate readings. A model must
// independently produce the exact Japanese form. Never insert free-form text.
const alternateIds = new Map<string, [string, RegExp]>([
  ['bank', ['jm-1390060-1', /\b(?:river|stream|creek|fishing|canoe|rowing|current)\b/]],
  [
    'fan',
    ['jm-1390760-1', /\b(?:motor|oscillating|desk|plug|plugged|speed|cool|cooling|airflow|switched)\b/],
  ],
  ['hot', ['jm-1343460-1', /\b(?:summer|outside|temperature|day|heat|humid|afternoon)\b/]],
  [
    'company',
    ['jm-1218190-1', /\b(?:business|industry|enterprise|corporate|company|investment|stock|management)\b/],
  ],
  ['公司', ['jm-1218190-1', /經營|投資|上市|創業|企業|產業/]],
  ['汽車', ['jm-1318400-1', /工廠|產業|生產|製造|發明|引擎|電動/]],
])
const alternateEntries = new Map<string, Entry>()
function contextualEntry(text: string, lang: Lang, start: number, end: number) {
  const source = text.slice(start, end)
  const choice = alternateIds.get(source)
  if (
    !choice ||
    !choice[1].test(inSentence(text.slice(Math.max(0, start - 65), start), text.slice(end, end + 65)))
  )
    return
  if (!alternateEntries.has(source)) {
    const entry = entryById(choice[0])
    if (!entry) return
    alternateEntries.set(source, {
      ...entry,
      source: { ...entry.source, [lang]: [...entry.source[lang], source] },
    })
  }
  return alternateEntries.get(source)
}

/** Greedy longest matches, before sampling. No input text is retained. */
export function candidates(
  text: string,
  lang: Lang,
  prefs: Preferences,
  learning: Learning,
  options: SampleOptions = {},
): Match[] {
  const min = levels.indexOf(prefs.min)
  const max = levels.indexOf(prefs.max)
  if (min < 0 || max < min || !prefs.kinds.length) return []

  const [from, to] = options.range ?? [0, text.length]
  const normalized = fold(text)
  const root = index(lang)
  const matches: Match[] = []
  let single: ReturnType<typeof singleCharacterWords> | undefined
  // Avoid turning names in links, emails and handles into dictionary words.
  const excluded = /\b(?:https?:\/\/|www\.)[^\s<>"。！？]+|[\w.+-]{1,64}@[\w.-]+|[@#][\p{L}\p{N}_]+/gu
  let skip = excluded.exec(normalized)
  let sentence = 0
  let pendingBreak = false
  for (let start = 0; start < Math.min(to, text.length); start++) {
    if (skip && start === skip.index) {
      start += skip[0].length - 1
      skip = excluded.exec(normalized)
      continue
    }
    const char = normalized[start]
    if (terminal.test(char)) {
      if (sentenceBreak(normalized, start)) pendingBreak = true
      continue
    }
    if (/\s/.test(char)) continue
    if (pendingBreak) {
      sentence++
      pendingBreak = false
    }
    if (start < from || (lang === 'en' && wordChar.test(normalized[start - 1] ?? ''))) continue

    const limit = Math.min(to, skip?.index ?? text.length)
    let end = prefixEnd(normalized, start, lang)
    if (end > limit) continue
    const prefix = normalized.slice(start, end)
    const sizes = root.lengths.get(prefix)
    let entries: Forms | undefined
    if (sizes) {
      for (const size of sizes) {
        const i = start + size
        if (i > limit || (lang === 'en' && wordChar.test(normalized[i] ?? ''))) continue
        entries = root.words.get(normalized.slice(start, i))
        if (entries !== undefined) {
          end = i
          break
        }
      }
    }
    entries ??= root.words.get(prefix)
    if (entries === undefined) continue
    const primary = variant(entries, prefs.register)
    const extra = options.contextual ? contextualEntry(normalized, lang, start, end) : undefined
    let chosen: Match | undefined
    // Do not split a recognized phrase into weaker, possibly misleading,
    // individual pieces when the phrase itself has been excluded.
    for (const item of extra ? [primary, extra] : [primary]) {
      // Discard excluded words before unpacking their readings and notes.
      if (!item || learning.easy[item.id] || !prefs.kinds.includes(item.kind)) continue
      const level = item.level === 'Unrated' ? -1 : levels.indexOf(item.level)
      if (level < 0 ? min !== 0 || max !== 4 : level < min || level > max) continue
      // One-character words carry a high risk of splitting unrelated words,
      // e.g. 熊貓 (panda) or 熱狗 (hot dog). Skip them without a word segmenter.
      if (lang === 'zh' && end === start + 1) {
        if (typeof Intl.Segmenter !== 'function') continue
        single ??= singleCharacterWords(text)
        if (!single(start)) continue
      }
      const entry = displayed(item)
      const match = { start, end, sentence, entry }
      if (
        !options.rejected?.has(rejectionKey(match)) &&
        !wasRejected(text, match, lang) &&
        safeContext(normalized, text, lang, start, end, entry, entry === extra)
      ) {
        if (chosen) chosen.alternatives = [entry]
        else chosen = match
      }
    }
    if (chosen) matches.push(chosen)
    start = end - 1
  }
  return matches
}

// Deterministic jitter for sampling and breaking ties, never persisted.
function fraction(value: string): number {
  let n = 2166136261
  for (let i = 0; i < value.length; i++) n = Math.imul(n ^ value.charCodeAt(i), 16777619)
  return (n >>> 0) / 4294967296
}

function wanted(entry: Entry, wishlist: Set<string>): boolean {
  return (
    wishlist.size > 0 &&
    [entry.id, entry.ja, entry.base, entry.kana, entry.reading, ...entry.source.en, ...entry.source.zh].some(
      (word) => wishlist.has(fold(word)),
    )
  )
}

// The store replaces its arrays on edits. Reuse normalized terms within one
// snapshot and keep a short revision in each paragraph instead of the lesson.
const lessons = new WeakMap<string[], { key: string; source: string[]; terms?: Set<string> }>()
function lesson(words: string[]) {
  let value = lessons.get(words)
  if (!value || value.source.length !== words.length || value.source.some((w, i) => w !== words[i])) {
    value = {
      key: fingerprint(JSON.stringify(words)),
      source: words.slice(),
    }
    lessons.set(words, value)
  }
  return value
}
export function wishlistKey(words: string[]) {
  return lesson(words).key
}

export function sample(
  text: string,
  lang: Lang,
  prefs: Preferences,
  learning: Learning,
  options: SampleOptions = {},
): Match[] {
  return sampleCandidates(candidates(text, lang, prefs, learning, options), text, prefs, learning, options)
}

// Visible-page overlays already need all matches to preserve per-node
// decisions. Reuse that exact set instead of segmenting the paragraph twice.
export function sampleCandidates(
  eligible: Match[],
  text: string,
  prefs: Preferences,
  learning: Learning,
  options: Pick<SampleOptions, 'seed' | 'automatic' | 'battery' | 'now'> = {},
): Match[] {
  if (!eligible.length) return []
  const seed = String(fraction((options.seed ?? '') + text))
  const density = Math.min(30, Math.max(5, prefs.density))
  const target = ((eligible.length * density) / 100) * (options.automatic && options.battery ? 0.5 : 1)
  // A short manual selection should still be useful. Automatic mode instead
  // rounds stochastically across posts to maintain the session-wide target.
  const count = options.automatic ? Math.floor(target + fraction(seed)) : Math.max(1, Math.round(target))
  const now = options.now ?? Date.now()
  const current = lesson(learning.wishlist)
  const wishlist = (current.terms ??= new Set(
    current.source.map((s) => fold(s.trim().replace(/^[~〜～]\s*/, ''))),
  ))
  const selected: Match[] = []
  const seen = new Set<string>()

  function rank(match: Match) {
    const { entry } = match
    const history = learning.history[entry.id]
    let score = (entry.priority ?? 1) + fraction(seed + rejectionKey(match))
    if (prefs.topics.includes(entry.topic)) score += 10
    if (nextStep(entry.id, learning)) score += 7
    if (wanted(entry, wishlist)) score += 15
    if (history && history.due <= now) score += 12 + Math.min(4, history.posts)
    if (seen.has(entry.id)) score -= 12
    return score
  }

  // Spread the opportunities over the post rather than front-loading it.
  for (let i = 0; i < count; i++) {
    const from = Math.floor((i * eligible.length) / count)
    const to = Math.floor(((i + 1) * eligible.length) / count)
    let best = eligible[from]
    let score = rank(best)
    for (let j = from + 1; j < to; j++) {
      const candidate = rank(eligible[j])
      if (candidate > score) {
        best = eligible[j]
        score = candidate
      }
    }
    selected.push(best)
    seen.add(best.entry.id)
  }
  return selected
}
