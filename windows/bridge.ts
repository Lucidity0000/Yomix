// Runs only in the trusted local WebView. Native code calls this bridge after
// checking an app's live identity, permission and read-only text. No HTTP.
import {
  normalizeState,
  levels,
  type Kind,
  type Level,
  type Match,
  type State,
  type Preferences,
  type Register,
  type Lang,
} from '../src/types'
import { sample, lookup, rejectionKey } from '../src/engine'
import { recallOpportunities, rememberRejection, resetCorrections, wasRejected } from '../src/learning'

type Request = {
  type: 'analyze' | 'action' | 'selection' | 'discard' | 'shown'
  request: number
  profile?: {
    language?: Lang
    register?: Register
    density?: number
    kinds?: Kind[]
    topics?: string[]
    min?: Level
    max?: Level
    limit?: number
  }
  visible?: { unit: string; key: string; analysis: number }[]
  revoked?: string[]
  unit: string
  text: string
  battery: boolean
  key: string
  command: 'explain' | 'master' | 'undo' | 'reject'
}
type Session = {
  analysis: number
  eligible: Set<string>
  displayed: Set<string>
  tag: string
  source: Lang
  matches: Map<string, Match>
  shown: Set<string>
  hidden: Set<string>
  rejected: Set<string>
  sentences: Map<number, Set<string>>
  lookedUp: Set<string>
  originals: Set<number>
}
const desktop = (
  window as unknown as {
    chrome: {
      webview: {
        addEventListener(type: 'message', f: (e: { data: Request }) => void): void
        postMessage(m: unknown): void
      }
    }
  }
).chrome.webview
const store = 'yomu-v1'
function read(): State {
  const s = normalizeState(JSON.parse(localStorage.getItem(store) || 'null'))
  if (epoch !== s.eraseRevision) {
    epoch = s.eraseRevision
    sessions.clear()
    resetCorrections()
    undo = undefined
  }
  return s
}
const sessions = new Map<string, Session>()
let undo: { unit: string; key: string; date: number; sentences: number[]; keys: string[] } | undefined
let signature = ''
let epoch: number | undefined
function config(s: State) {
  return JSON.stringify([
    s.language,
    s.prefs,
    s.wishlist,
    s.reverse,
    s.explainLang,
    s.theme,
    s.battery,
    s.size,
    s.eraseRevision,
  ])
}
function status() {
  try {
    const s = read()
    const dark =
      s.theme === 'dark' || (s.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
    const next = config(s) + JSON.stringify([s.paused, s.easy, s.shortcut, dark])
    if (next === signature) return
    signature = next
    desktop.postMessage({
      type: 'status',
      paused: s.paused,
      size: s.size,
      epoch: s.eraseRevision ?? 0,
      shortcut: s.shortcut,
      language: s.language,
      battery: s.battery,
      theme: dark ? 'dark' : 'light',
    })
  } catch {
    signature = ''
    desktop.postMessage({
      type: 'status',
      paused: true,
      error: 'Reading disabled because local settings could not be loaded.',
    })
  }
}
function analyze(q: Request, s: State) {
  if (!q.text || q.text.length > 8192 || s.paused) return { words: [] }
  const source = q.profile?.language ?? s.language
  const lang = s.explainLang === 'source' ? source : s.explainLang
  const u: Session = sessions.get(q.unit) ?? {
    analysis: q.request,
    eligible: new Set(),
    displayed: new Set(),
    tag: '',
    source,
    matches: new Map(),
    shown: new Set(),
    hidden: new Set(),
    rejected: new Set(),
    sentences: new Map(),
    lookedUp: new Set(),
    originals: new Set(),
  }
  sessions.set(q.unit, u)
  u.analysis = q.request
  u.eligible.clear()
  u.displayed.clear()
  const prefs: Preferences = { ...s.prefs }
  const p = q.profile
  if (p?.register) prefs.register = p.register
  if (p?.density) prefs.density = p.density
  if (p?.topics) prefs.topics = p.topics
  if (p?.kinds) prefs.kinds = p.kinds
  if (
    p?.min &&
    p.max &&
    levels.includes(p.min) &&
    levels.includes(p.max) &&
    levels.indexOf(p.min) <= levels.indexOf(p.max)
  ) {
    prefs.min = p.min
    prefs.max = p.max
  }
  // Native null = inherit, zero = explicitly unlimited.
  if (p?.limit === 0) prefs.limit = null
  else if (p?.limit && Number.isSafeInteger(p.limit) && p.limit > 0) prefs.limit = p.limit
  // Raising the sentence cap, changing theme, and new lookups do not reshuffle this paragraph.
  const tag = JSON.stringify([
    source,
    prefs.min,
    prefs.max,
    prefs.kinds,
    prefs.density,
    prefs.register,
    prefs.topics,
    s.wishlist,
    s.reverse,
    q.battery,
  ])
  if (u.tag !== tag) {
    u.matches.clear()
    u.source = source
    const selected = sample(q.text, source, prefs, s, {
      seed: q.unit,
      automatic: true,
      battery: q.battery,
      rejected: u.rejected,
    })
    u.originals = recallOpportunities(selected, s, q.unit)
    for (const m of selected) u.matches.set(rejectionKey(m), m)
    u.tag = tag
  }
  const reached =
    prefs.limit !== null && [...u.sentences.values()].filter((v) => v.size > 0).length >= prefs.limit
  const words = []
  for (const [key, m] of u.matches) {
    const e = m.entry
    if (s.easy[e.id]) u.hidden.add(key)
    if (wasRejected(q.text, m, source)) u.rejected.add(key)
    if (u.rejected.has(key) || u.hidden.has(key) || (reached && !u.shown.has(key))) continue
    u.eligible.add(key)
    words.push({
      key,
      start: m.start,
      end: m.end,
      ja: e.ja,
      kana: e.kana,
      level: e.level,
      meaning: e.meaning[lang],
      note: e.note[lang],
      example: e.example,
      credit: e.exampleCredit,
      original: u.originals.has(m.start),
    })
    if (words.length >= 16) break
  }
  return { words }
}
// A match can be rejected by UIA, clipped or outside the allowed screen area.
// Count only successful WPF placements from the same analysis revision.
function acknowledge(q: Request) {
  const s = read()
  if (s.paused) return
  for (const item of q.visible ?? []) {
    const u = sessions.get(item.unit)
    const m = u?.matches.get(item.key)
    if (!m || !u || u.analysis !== item.analysis || !u.eligible.has(item.key)) continue
    if (!s.easy[m.entry.id] && !u.hidden.has(item.key) && !u.rejected.has(item.key)) {
      u.shown.add(item.key)
      u.displayed.add(item.key)
    }
  }
}
async function action(q: Request) {
  const u = sessions.get(q.unit)
  const m = u?.matches.get(q.key)
  if (!m || !u) return { error: 'This passage has changed.' }
  const { id, ja, base } = m.entry
  const task = () => {
    const s = read()
    if (s.paused || sessions.get(q.unit) !== u || u.matches.get(q.key) !== m || !u.shown.has(q.key))
      return { error: 'This passage has changed.' }
    const save = () => {
      localStorage.setItem(store, JSON.stringify(s))
      window.dispatchEvent(new StorageEvent('storage', { key: store }))
    }
    if (q.command === 'undo') {
      const prev = undo
      if (!prev || q.unit !== prev.unit || prev.key !== q.key || s.easy[id]?.date !== prev.date)
        return { error: 'This mark changed.' }
      delete s.easy[id]
      save()
      for (const number of prev.sentences) u.sentences.get(number)?.add(id)
      for (const key of prev.keys) u.hidden.delete(key)
      undo = undefined
      return { notice: 'Restored' }
    }
    if (!u.displayed.has(q.key) || s.easy[id] || u.hidden.has(q.key) || u.rejected.has(q.key))
      return { error: 'Expression no longer active.' }
    if (q.command === 'explain') {
      s.history[id] = lookup(s.history[id], !u.lookedUp.has(id))
      save()
      u.lookedUp.add(id)
      if (!u.sentences.has(m.sentence)) u.sentences.set(m.sentence, new Set())
      u.sentences.get(m.sentence)!.add(id)
      return {}
    }
    if (q.command === 'reject') {
      if (q.text && q.text.length <= 8192) rememberRejection(q.text, m, u.source)
      u.rejected.add(q.key)
      return { notice: 'Original restored here' }
    }
    if (q.command === 'master') {
      const date = Date.now()
      s.easy[id] = { ja, date }
      save()
      const sentences: number[] = [],
        keys: string[] = []
      for (const [index, ids] of u.sentences) if (ids.delete(id)) sentences.push(index)
      for (const [key, match] of u.matches)
        if (match.entry.id === id && !u.hidden.has(key)) {
          u.hidden.add(key)
          keys.push(key)
        }
      undo = { unit: q.unit, key: q.key, date, sentences, keys }
      return { notice: base + ' marked Too easy', undo: true }
    }
    return {}
  }
  return navigator.locks ? await navigator.locks.request(store, task) : task()
}
desktop.addEventListener('message', async ({ data: q }) => {
  try {
    if (q.type === 'shown') {
      acknowledge(q)
      return
    }
    if (q.type === 'discard') {
      if (q.revoked) {
        const expired = (unit: string) => q.revoked!.some((prefix) => unit.startsWith(prefix))
        for (const unit of sessions.keys()) if (expired(unit)) sessions.delete(unit)
        if (undo && expired(undo.unit)) undo = undefined
      } else {
        sessions.clear()
        resetCorrections()
        undo = undefined
      }
      return
    }
    if (q.type === 'selection') {
      if (q.text && q.text.length <= 30000 && !read().paused)
        window.dispatchEvent(new CustomEvent('yomu-selection', { detail: q.text }))
      return
    }
    const result = q.type === 'analyze' ? analyze(q, read()) : await action(q)
    desktop.postMessage({ type: 'response', request: q.request, ...result })
    status()
  } catch {
    desktop.postMessage({ type: 'response', request: q.request, error: 'Could not save changes. Try again.' })
  }
})
status()
setInterval(status, 400)
