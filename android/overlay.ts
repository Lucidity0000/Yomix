import { contrast } from '../src/extras'
import { resolveLanguage } from '../src/language'
import { saveForm } from '../src/phrasebook'
import { readSpeed, setSpeed } from '../src/speech'
// The service imports only the local runner. It has no remote provider, token,
// automatic download or dependency on a cloud session in the reader.
import { OverlayChecks, overlayModel } from '../src/ai/overlay'
import { runOverlay } from '../src/ai/local'
import { release } from '../src/ai/models'
import { sample, rejectionKey, lookup, validLimit, wishlistKey, clearCache } from '../src/engine'
import { topics } from '../src/dictionary'
import { recallOpportunities, rememberRejection, resetCorrections, wasRejected } from '../src/learning'
import { normalizeState, levels, type State, type Match, type Preferences, type Lang } from '../src/types'

type Counter = { seen: Set<string>; explained: Map<string, Set<string>> }
type Row = {
  candidates: Match[]
  hidden: Set<string>
  visible: Set<string>
  flipped: Set<string>
  plan: string
  paragraphs?: Map<number, Counter>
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
    | 'save'
    | 'speed'
    | 'master'
    | 'undo'
    | 'clear'
  app: string
  text?: string
  rows?: { id: string; unit?: string; text: string }[]
  profile?: Partial<Record<string, string>>
  auto?: boolean
  low?: boolean
  hot?: boolean
  confirmed?: string[]
  purge?: boolean
  speed?: number
  token?: number
  visible?: number[]
}

// The service can outlive many different articles. Keep recent revisions
// across rescans and app switches, without retaining every row ever visited.
// Eviction never changes the persistent vocabulary or lookup history.
const recentLimit = 512
function remember<T>(entries: Map<string, T>, id: string, value: T) {
  entries.delete(id)
  entries.set(id, value)
  if (entries.size > recentLimit) entries.delete(entries.keys().next().value!)
  return value
}
function newCounter(): Counter {
  return { seen: new Set(), explained: new Map() }
}
const rows = new Map<string, Row>()
const groups = new Map<string, Counter>()
const sections = new Map<string, string>()
let current: RecordRef[] = []
let activeApp = ''
let handle = 0
let undo:
  { id: string; date: number; expires: number; sets: Set<string>[]; affected: RecordRef[] } | undefined
let dirty = false
let modelReady = false
let cacheRevision: number | undefined
const checks = new OverlayChecks(runOverlay, () => {
  // A result can only request a new scan. It never paints a label directly.
  modelReady = true
})
function cancel(purge: boolean) {
  if (purge) {
    checks.clear()
    void release().catch(() => {})
  } else checks.retain(new Set())
  modelReady = false
}
const key = 'yomu-v1'
// A second WebView can update storage before its storage event is delivered.
// Never apply an old card action against a different reading profile.
let plannedState: string | undefined
function saved(raw: string | null) {
  const value = JSON.parse(raw ?? 'null')
  if (value != null && (typeof value !== 'object' || Array.isArray(value))) throw new SyntaxError()
  return normalizeState(value)
}
let eraseRevision: number | undefined

function clearSession() {
  cancel(true)
  clearCache()
  current = []
  rows.clear()
  groups.clear()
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
    else {
      try {
        const state = normalizeState(JSON.parse(e.newValue))
        if (cacheRevision !== (state.overlayCacheRevision ?? 0)) clearCache()
        if (eraseRevision !== undefined && eraseRevision !== (state.eraseRevision ?? 0)) clearSession()
        else cancel(true)
        eraseRevision = state.eraseRevision ?? 0
        cacheRevision = state.overlayCacheRevision ?? 0
      } catch {
        clearSession()
      }
      current = []
    }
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

function language(choice?: string): Lang | undefined {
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
  const override = language(profile.language)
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
  return { p, override, explain } as const
}
function count(counter: Counter) {
  return Array.from(counter.explained.values()).filter((set) => set.size).length
}
function run(r: Request) {
  try {
    if (r.op === 'clear') {
      cancel(r.purge !== false)
      current = []
      activeApp = ''
      undo = undefined
      return { ok: true, pending: checks.pending }
    }
    if (r.op === 'sync') return { ok: true, dirty, modelReady, pending: checks.pending }
    const raw = localStorage.getItem(key)
    const s = saved(raw)
    if (eraseRevision !== undefined && eraseRevision !== (s.eraseRevision ?? 0)) clearSession()
    eraseRevision = s.eraseRevision ?? 0
    if (cacheRevision !== (s.overlayCacheRevision ?? 0)) {
      if (cacheRevision !== undefined) {
        clearCache()
        cancel(true)
      }
      cacheRevision = s.overlayCacheRevision ?? 0
    }
    const profile = s.sites['android:' + r.app]
    if (s.paused || (profile && profile.status !== 'enabled')) {
      cancel(true)
      current = []
      return { ok: false }
    }
    const write = () => {
      const next = JSON.stringify(s)
      if (localStorage.getItem(key) !== raw) throw new Error('Reading state changed')
      localStorage.setItem(key, next)
      plannedState = fingerprint(next)
    }
    if (undo && Date.now() > undo.expires) undo = undefined
    const appearance = { theme: s.theme, size: s.size }
    if (r.op === 'status') {
      const status = { ok: true, dirty, language: s.language, battery: s.battery, ...appearance }
      dirty = false
      return status
    }
    if (r.op === 'plan' && r.rows) {
      plannedState = fingerprint(raw ?? '')
      dirty = false
      current = []
      modelReady = false
      if (activeApp !== r.app) {
        if (activeApp) cancel(true)
        undo = undefined
      }
      activeApp = r.app
      const { p, override, explain } = preferences(s, r.app, r.profile)
      const battery = r.hot || s.battery === 'on' || (s.battery === 'auto' && r.low === true)
      const model = r.auto && !r.hot ? overlayModel(s, r.low === true) : undefined
      const probes = []
      const scopes = new Set<string>()
      const confirmed = r.confirmed && new Set(r.confirmed.slice(0, 8))
      // Limits and appearance never reshuffle a sampled post.
      const settings = JSON.stringify([
        p.min,
        p.max,
        p.kinds,
        p.density,
        p.topics,
        p.register,
        s.reverse,
        wishlistKey(s.wishlist),
        r.auto,
        battery,
      ])
      const result = []
      const occurrences = new Map<string, number>()
      for (const [index, source] of r.rows.entries()) {
        // Neighboring posts in the same viewport can use different languages.
        const lang = override ?? resolveLanguage(source.text, s)
        const meaning = explain === 'source' ? lang : explain
        const sig = lang + settings
        const revision = fingerprint(source.text)
        const address = r.app + '/' + fingerprint(source.id) + '/' + revision
        // A heading can slide out of the accessibility tree while its content
        // remains visible. Retain that association until a new section is supplied.
        const group = source.unit ? r.app + '/group/' + fingerprint(source.unit) : sections.get(address)
        if (group && (!source.unit || source.unit.startsWith('heading/'))) remember(sections, address, group)
        else if (source.unit) sections.delete(address)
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
          }
        }
        remember(rows, id, row)
        if (row.plan !== sig) {
          row.candidates = sample(source.text, lang, p, s, { seed: id, automatic: r.auto, battery })
          row.plan = sig
          row.flipped.clear()
          if (s.reverse) {
            const recall = recallOpportunities(row.candidates, s, id)
            for (const m of row.candidates) if (recall.has(m.start)) row.flipped.add(rejectionKey(m))
          }
        }
        // A post's rows share one counter. Standalone paragraphs live and
        // expire with their row, including posts split by blank lines.
        const shared = group && remember(groups, group, groups.get(group) ?? newCounter())
        const breaks = group ? [] : Array.from(source.text.matchAll(/\r?\n[ \t]*\r?\n+/g), (m) => m.index!)
        let paragraph = 0
        for (const match of row.candidates) {
          const k = rejectionKey(match)
          const e = match.entry
          if (s.easy[e.id]) row.hidden.add(k)
          if (wasRejected(source.text, match, lang) || row.hidden.has(k)) continue
          while (paragraph < breaks.length && breaks[paragraph] < match.start) paragraph++
          let counter = shared || row.paragraphs?.get(paragraph)
          if (!counter) {
            counter = newCounter()
            row.paragraphs ??= new Map()
            row.paragraphs.set(paragraph, counter)
          }
          if (p.limit !== null && count(counter) >= p.limit && !row.visible.has(k)) continue
          if (model) {
            const scope = id + '/' + k
            if (!confirmed) {
              // Android measures glyph boxes and rejects overlapping, offscreen
              // or unplaceable candidates before any inference begins.
              scopes.add(scope)
              probes.push({ index, start: match.start, end: match.end, ja: e.ja, scope })
              continue
            }
            if (!confirmed.has(scope)) continue
            scopes.add(scope)
            if (!checks.check(scope, model, source.text, match, lang, p)) continue
          }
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
            comparison: contrast(
              e,
              meaning,
              source.text.slice(Math.max(0, match.start - 70), match.end + 30),
            ),
            original: row.flipped.has(k),
          })
        }
      }
      checks.retain(scopes)
      return {
        ok: true,
        matches: result,
        battery,
        ...appearance,
        probes: model && !confirmed ? probes : undefined,
        pending: checks.pending,
      }
    }
    if (r.op === 'pause') {
      s.paused = true
      write()
      cancel(true)
      current = []
      undo = undefined
      return { ok: true }
    }
    if (dirty || activeApp !== r.app || plannedState !== fingerprint(raw ?? '')) return { ok: false }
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
        return { ok: true, original: row.flipped.has(k), speed: readSpeed() }
      }
      case 'reject':
        if (!r.text || fingerprint(r.text) !== ref.revision) return { ok: false }
        rememberRejection(r.text, match, ref.lang)
        row.hidden.add(k)
        break
      case 'speed':
        if (!r.speed || ![0.75, 1, 1.25].includes(r.speed)) return { ok: false }
        setSpeed(r.speed)
        return { ok: true }
      case 'save':
        Object.assign(s, saveForm(s, match.entry))
        write()
        return { ok: true }
      case 'explain': {
        s.history[id] = lookup(s.history[id], !counter.seen.has(id))
        write()
        const ids = counter.explained.get(sentence) ?? new Set<string>()
        ids.add(id)
        counter.explained.set(sentence, ids)
        counter.seen.add(id)
        return { ok: true, count: count(counter), limit: ref.limit, speed: readSpeed() }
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
    cancel(false)
    return { ok: false, storageError: true }
  }
}
Object.defineProperty(window, 'yomuOverlay', { value: run })
