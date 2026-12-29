// This document runs only in the isolated Android accessibility service. It imports
// the offline matcher, never the reader's OCR tools, model runtime or network UI.
import { sample, rejectionKey, lookup } from '../src/engine'
import { recallOpportunities, rememberRejection, resetCorrections, wasRejected } from '../src/learning'
import { initialState, type State, type Match } from '../src/types'

type Unit = {
  seen: Set<string>
  explained: Map<number, Set<string>>
  candidates: Match[]
  hidden: Set<string>
  visible: Set<string>
  flipped: Set<string>
  plan: string
}
type RecordRef = { unit: Unit; match: Match; key: string; lang: State['language'] }
type Request = {
  op: 'status' | 'plan' | 'displayed' | 'toggle' | 'reject' | 'explain' | 'master' | 'undo' | 'clear'
  app: string
  text?: string
  rows?: { id: string; text: string }[]
  profile?: { language: string; register: string; density: string; kinds: string }
  auto?: boolean
  low?: boolean
  token?: number
  visible?: number[]
}
const units = new Map<string, Unit>()
let current: RecordRef[] = []
let handle = 0
let undo:
  { id: string; date: number; expires: number; sets: Set<string>[]; affected: RecordRef[] } | undefined
let dirty = false
const key = 'yomu-v1'
const saved = () =>
  ({ ...structuredClone(initialState), ...JSON.parse(localStorage.getItem(key) ?? 'null') }) as State
window.addEventListener('storage', (e) => {
  if (e.key === null || e.key === key) {
    dirty = true
    undo = undefined
    // Forget all ephemeral counters after a deliberate learning-data erase.
    if (!Object.keys(saved().history).length) {
      units.clear()
      resetCorrections()
    }
  }
})

function run(r: Request) {
  try {
    const s = saved()
    const profile = s.sites['android:' + r.app]
    if (s.paused || (profile && profile.status !== 'enabled')) return { ok: false }
    const p = { ...s.prefs, ...profile?.profile }
    const write = () => localStorage.setItem(key, JSON.stringify(s))
    if (undo && Date.now() > undo.expires) undo = undefined
    if (r.op === 'status') return { ok: true, dirty, language: s.language, battery: s.battery }
    if (r.op === 'clear') {
      current = []
      undo = undefined
      return { ok: true }
    }
    if (r.op === 'plan' && r.rows) {
      dirty = false
      current = []
      if (r.profile) {
        const profile = r.profile
        if (profile.language === 'English') s.language = 'en'
        if (profile.language === 'Traditional Chinese') s.language = 'zh'
        const register = profile.register?.toLowerCase()
        if (register === 'casual' || register === 'neutral' || register === 'polite' || register === 'formal')
          p.register = register
        const density = parseInt(profile.density, 10)
        if (density >= 5 && density <= 30) p.density = density
        if (profile.kinds === 'Words') p.kinds = ['word']
        if (profile.kinds === 'Expressions') p.kinds = ['expression']
        if (profile.kinds === 'Words and expressions') p.kinds = ['word', 'expression']
        if (profile.kinds === 'All lengths') p.kinds = ['word', 'expression', 'clause']
      }
      const lang = s.explainLang === 'source' ? s.language : s.explainLang
      const battery = s.battery === 'on' || (s.battery === 'auto' && r.low === true)
      const sig = JSON.stringify([
        s.language,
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
      for (const [index, row] of r.rows.entries()) {
        const id = r.app + '/' + row.id
        let unit = units.get(id)
        if (!unit) {
          unit = {
            seen: new Set(),
            explained: new Map(),
            candidates: [],
            hidden: new Set(),
            visible: new Set(),
            flipped: new Set(),
            plan: '',
          }
          units.set(id, unit)
          if (units.size > 128) units.delete(units.keys().next().value!)
        }
        if (unit.plan !== sig) {
          unit.candidates = sample(row.text, s.language, p, s, { seed: id, automatic: r.auto, battery })
          unit.plan = sig
          unit.flipped.clear()
          if (s.reverse) {
            const recall = recallOpportunities(unit.candidates, s, id)
            for (const m of unit.candidates) if (recall.has(m.start)) unit.flipped.add(rejectionKey(m))
          }
        }
        const count = Array.from(unit.explained.values()).filter((set) => set.size).length
        for (const match of unit.candidates) {
          const k = rejectionKey(match)
          const e = match.entry
          if (s.easy[e.id]) unit.hidden.add(k)
          if (
            wasRejected(row.text, match, s.language) ||
            unit.hidden.has(k) ||
            (p.limit !== null && count >= p.limit && !unit.visible.has(k))
          )
            continue
          const token = ++handle
          current.push({ unit, match, key: k, lang: s.language })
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
            meaning: e.meaning[lang],
            note: e.note[lang],
            example: e.example,
            credit: e.exampleCredit,
            original: unit.flipped.has(k),
          })
        }
      }
      return { ok: true, matches: result, battery, size: s.size }
    }
    if (dirty) return { ok: false }
    if (r.op === 'undo' && undo && s.easy[undo.id]?.date === undo.date) {
      delete s.easy[undo.id]
      write()
      for (const set of undo.sets) set.add(undo.id)
      for (const ref of undo.affected) ref.unit.hidden.delete(ref.key)
      undo = undefined
      return { ok: true }
    }
    const refFor = (token: number) => current[token - (handle - current.length + 1)]
    if (r.op === 'displayed') {
      for (const token of r.visible ?? []) {
        const x = refFor(token)
        if (x) x.unit.visible.add(x.key)
      }
      return { ok: true }
    }
    if (!r.token) return { ok: false }
    const ref = refFor(r.token)
    if (!ref) return { ok: false }
    const { unit, match, key: k } = ref
    const { id, ja } = match.entry
    if (s.easy[id] || unit.hidden.has(k)) return { ok: false }
    switch (r.op) {
      case 'toggle': {
        if (unit.flipped.has(k)) unit.flipped.delete(k)
        else unit.flipped.add(k)
        return { ok: true, original: unit.flipped.has(k) }
      }
      case 'reject':
        if (r.text) rememberRejection(r.text, match, ref.lang)
        unit.hidden.add(k)
        break
      case 'explain': {
        s.history[id] = lookup(s.history[id], !unit.seen.has(id))
        write()
        const ids = unit.explained.get(match.sentence) ?? new Set<string>()
        ids.add(id)
        unit.explained.set(match.sentence, ids)
        unit.seen.add(id)
        const count = Array.from(unit.explained.values()).filter((set) => set.size).length
        return { ok: true, count, limit: p.limit }
      }
      case 'master': {
        const date = Date.now()
        s.easy[id] = { date, ja }
        write()
        const sets = Array.from(unit.explained.values()).filter((set) => set.delete(id))
        const affected = current.filter((x) => x.match.entry.id === id && !x.unit.hidden.has(x.key))
        for (const ref of affected) ref.unit.hidden.add(ref.key)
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
