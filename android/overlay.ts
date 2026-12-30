// This document runs only in the Android accessibility service. It imports the
// offline matcher, never the reader's OCR tools, model runtime or network UI.
import { sample, rejectionKey, lookup, validLimit } from '../src/engine'
import { topics } from '../src/dictionary'
import { recallOpportunities, rememberRejection, resetCorrections, wasRejected } from '../src/learning'
import {
  initialState,
  normalizeState,
  levels,
  type State,
  type Match,
  type Preferences,
  type Lang,
} from '../src/types'

type Counter = { seen: Set<string>; explained: Map<string, Set<string>> }
type Row = {
  candidates: Match[]
  hidden: Set<string>
  visible: Set<string>
  flipped: Set<string>
  plan: string
  group?: string
}
type RecordRef = {
  row: Row
  revision: string
  counter: Counter
  sentence: string
  limit: number | null
  match: Match
  key: string
  lang: Lang
}
type Request = {
  op:
    | 'pause'
    | 'sync'
    | 'status'
    | 'plan'
    | 'displayed'
    | 'toggle'
    | 'reject'
    | 'explain'
    | 'master'
    | 'undo'
    | 'clear'
  app: string
  text?: string
  rows?: { id: string; unit?: string; text: string }[]
  profile?: Partial<Record<string, string>>
  auto?: boolean
  low?: boolean
  token?: number
  visible?: number[]
}

// Only fingerprints, dictionary references, offsets and learning metadata live
// beyond one scan. No text, view labels, screen positions or URLs are retained.
const rows = new Map<string, Row>()
const counters = new Map<string, Counter>()
const sections = new Map<string, string>()
let current: RecordRef[] = []
let activeApp = ''
let handle = 0
let undo:
  { id: string; date: number; expires: number; sets: Set<string>[]; affected: RecordRef[] } | undefined
let dirty = false
const key = 'yomu-v1'
const saved = () =>
  normalizeState({ ...structuredClone(initialState), ...JSON.parse(localStorage.getItem(key) ?? 'null') })
let eraseRevision: number | undefined

function clearSession() {
  current = []
  rows.clear()
  counters.clear()
  sections.clear()
  resetCorrections()
  undo = undefined
  dirty = true
}
window.addEventListener('storage', (e) => {
  if (e.key === null || e.key === key) {
    dirty = true
    undo = undefined
    if (!e.newValue) clearSession()
  }
})

function fingerprint(text: string) {
  let a = 2166136261,
    b = 5381
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619)
    b = Math.imul(b, 33) ^ text.charCodeAt(i)
  }
  return [text.length, a >>> 0, b >>> 0].join('-')
}

function language(choice?: string) {
  if (choice === 'English') return 'en'
  if (choice === 'Traditional Chinese') return 'zh'
}
const kinds: Record<string, Preferences['kinds']> = {
  Words: ['word'],
  Expressions: ['expression'],
  Clauses: ['clause'],
  'Words and expressions': ['word', 'expression'],
  'Words and clauses': ['word', 'clause'],
  'Expressions and clauses': ['expression', 'clause'],
  'All lengths': ['word', 'expression', 'clause'],
}

function preferences(s: State, app: string, profile: Request['profile'] = {}) {
  const p = { ...s.prefs, ...s.sites['android:' + app]?.profile }
  const lang = language(profile.language) ?? s.language
  const explain =
    language(profile.explain) ?? (profile.explain === 'Source language' ? 'source' : s.explainLang)
  const register = profile.register?.toLowerCase()
  if (register === 'casual' || register === 'neutral' || register === 'polite' || register === 'formal')
    p.register = register
  const density = parseInt(profile.density ?? '', 10)
  if (density >= 5 && density <= 30) p.density = density
  if (profile.kinds && Object.hasOwn(kinds, profile.kinds)) p.kinds = kinds[profile.kinds]
  const min = levels.find((level) => level === profile.min)
  const max = levels.find((level) => level === profile.max)
  if (min) p.min = min
  if (max) p.max = max
  if (levels.indexOf(p.min) > levels.indexOf(p.max)) {
    if (max && !min) p.min = p.max
    else p.max = p.min
  }
  if (profile.limit === 'No limit') p.limit = null
  else if (profile.limit) p.limit = validLimit(profile.limit) ?? p.limit
  if (profile.topics) {
    const selected = profile.topics.split(',')
    p.topics = topics.filter((topic) => selected.includes(topic))
  }
  return { p, lang, meaning: explain === 'source' ? lang : explain }
}
function count(counter: Counter) {
  return Array.from(counter.explained.values()).filter((set) => set.size).length
}
function run(r: Request) {
  try {
    if (r.op === 'sync') return { ok: true, dirty }
    const s = saved()
    if (eraseRevision !== undefined && eraseRevision !== (s.eraseRevision ?? 0)) clearSession()
    eraseRevision = s.eraseRevision ?? 0
    const profile = s.sites['android:' + r.app]
    if (s.paused || (profile && profile.status !== 'enabled')) return { ok: false }
    const write = () => localStorage.setItem(key, JSON.stringify(s))
    if (undo && Date.now() > undo.expires) undo = undefined
    const appearance = { theme: s.theme, size: s.size }
    if (r.op === 'status') {
      const status = { ok: true, dirty, language: s.language, battery: s.battery, ...appearance }
      dirty = false
      return status
    }
    if (r.op === 'clear') {
      current = []
      undo = undefined
      return { ok: true }
    }
    if (r.op === 'plan' && r.rows) {
      dirty = false
      current = []
      if (activeApp !== r.app) undo = undefined
      activeApp = r.app
      const { p, lang, meaning } = preferences(s, r.app, r.profile)
      const battery = s.battery === 'on' || (s.battery === 'auto' && r.low === true)
      // Limits and appearance never reshuffle a sampled post.
      const sig = JSON.stringify([
        lang,
        p.min,
        p.max,
        p.kinds,
        p.density,
        p.topics,
        p.register,
        s.reverse,
        s.wishlist,
        r.auto,
        battery,
      ])
      const result = []
      const occurrences = new Map<string, number>()
      for (const [index, source] of r.rows.entries()) {
        const revision = fingerprint(source.text)
        const address = r.app + '/' + fingerprint(source.id) + '/' + revision
        // A heading can slide out of the accessibility tree while its content
        // remains visible. Retain that association until a new section is supplied.
        const group = source.unit ? r.app + '/group/' + fingerprint(source.unit) : sections.get(address)
        if (group && source.unit?.startsWith('heading/')) sections.set(address, group)
        const identity = address + '/' + (group ?? '')
        // Also disambiguate providers that repeat a source identifier within one screen.
        const ordinal = occurrences.get(identity) ?? 0
        occurrences.set(identity, ordinal + 1)
        const id = identity + '/' + ordinal
        let row = rows.get(id)
        if (!row) {
          row = {
            candidates: [],
            hidden: new Set(),
            visible: new Set(),
            flipped: new Set(),
            plan: '',
            group,
          }
          rows.set(id, row)
        }
        if (row.plan !== sig) {
          row.candidates = sample(source.text, lang, p, s, { seed: id, automatic: r.auto, battery })
          row.plan = sig
          row.flipped.clear()
          if (s.reverse) {
            const recall = recallOpportunities(row.candidates, s, id)
            for (const m of row.candidates) if (recall.has(m.start)) row.flipped.add(rejectionKey(m))
          }
        }
        const breaks = row.group
          ? []
          : Array.from(source.text.matchAll(/\r?\n[ \t]*\r?\n+/g), (m) => m.index!)
        let paragraph = 0
        for (const match of row.candidates) {
          const k = rejectionKey(match)
          const e = match.entry
          if (s.easy[e.id]) row.hidden.add(k)
          if (wasRejected(source.text, match, lang) || row.hidden.has(k)) continue
          while (paragraph < breaks.length && breaks[paragraph] < match.start) paragraph++
          const unit = row.group ?? id + '/p' + paragraph
          let counter = counters.get(unit)
          if (!counter) {
            counter = { seen: new Set(), explained: new Map() }
            counters.set(unit, counter)
          }
          if (p.limit !== null && count(counter) >= p.limit && !row.visible.has(k)) continue
          const token = ++handle
          current.push({
            row,
            revision,
            counter,
            sentence: id + '/' + match.sentence,
            limit: p.limit,
            match,
            key: k,
            lang,
          })
          result.push({
            index,
            token,
            start: match.start,
            end: match.end,
            id: e.id,
            ja: e.ja,
            base: e.base,
            kana: e.kana,
            level: e.level,
            meaning: e.meaning[meaning],
            note: e.note[meaning],
            example: e.example,
            credit: e.exampleCredit,
            original: row.flipped.has(k),
          })
        }
      }
      return { ok: true, matches: result, battery, ...appearance }
    }
    if (dirty || activeApp !== r.app) return { ok: false }
    if (r.op === 'pause') {
      s.paused = true
      write()
      current = []
      undo = undefined
      return { ok: true }
    }
    if (r.op === 'undo' && undo && s.easy[undo.id]?.date === undo.date) {
      delete s.easy[undo.id]
      write()
      for (const set of undo.sets) set.add(undo.id)
      for (const ref of undo.affected) ref.row.hidden.delete(ref.key)
      undo = undefined
      return { ok: true }
    }
    const refFor = (token: number) => current[token - (handle - current.length + 1)]
    if (r.op === 'displayed') {
      for (const token of r.visible ?? []) {
        const x = refFor(token)
        if (x) x.row.visible.add(x.key)
      }
      return { ok: true }
    }
    if (!r.token) return { ok: false }
    const ref = refFor(r.token)
    if (!ref) return { ok: false }
    const { row, counter, sentence, match, key: k } = ref
    const { id, ja } = match.entry
    if (s.easy[id] || row.hidden.has(k)) return { ok: false }
    switch (r.op) {
      case 'toggle': {
        if (row.flipped.has(k)) row.flipped.delete(k)
        else row.flipped.add(k)
        return { ok: true, original: row.flipped.has(k) }
      }
      case 'reject':
        if (!r.text || fingerprint(r.text) !== ref.revision) return { ok: false }
        rememberRejection(r.text, match, ref.lang)
        row.hidden.add(k)
        break
      case 'explain': {
        s.history[id] = lookup(s.history[id], !counter.seen.has(id))
        write()
        const ids = counter.explained.get(sentence) ?? new Set<string>()
        ids.add(id)
        counter.explained.set(sentence, ids)
        counter.seen.add(id)
        return { ok: true, count: count(counter), limit: ref.limit }
      }
      case 'master': {
        const date = Date.now()
        s.easy[id] = { date, ja }
        write()
        const affected = current.filter((x) => x.match.entry.id === id && !x.row.hidden.has(x.key))
        const sets = []
        for (const session of new Set(affected.map((x) => x.counter))) {
          for (const set of session.explained.values()) if (set.delete(id)) sets.push(set)
        }
        for (const ref of affected) ref.row.hidden.add(ref.key)
        undo = { date, id, sets, affected, expires: date + 8000 }
        break
      }
      default:
        return { ok: false }
    }
    return { ok: true }
  } catch {
    return { ok: false, storageError: true }
  }
}
Object.defineProperty(window, 'yomuOverlay', { value: run })
