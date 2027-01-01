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
import { resolveLanguage } from '../src/language'
import { saveForm } from '../src/phrasebook'
import { readSpeed, setSpeed, speak, stopSpeech } from '../src/speech'
import { recallOpportunities, rememberRejection, resetCorrections, wasRejected } from '../src/learning'
import type { OverlayRunner } from '../src/ai/overlay'
import type * as DesktopTools from '../src/desktop'

const tools = (window as Window & { yomuDesktopTools?: typeof DesktopTools }).yomuDesktopTools
if (!tools) throw new Error('Missing packaged reader')
const { contrast, sample, lookup, rejectionKey, wishlistKey, OverlayChecks, overlayModel } = tools

type Request = {
  type: 'analyze' | 'action' | 'selection' | 'discard' | 'shown' | 'viewport' | 'placeable' | 'silence'
  page?: number
  units?: string[]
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
  placements?: { unit: string; analysis: number; keys: string[] }[]
  revoked?: string[]
  unit: string
  text: string
  battery: boolean
  key: string
  command:
    'explain' | 'master' | 'undo' | 'reject' | 'listen' | 'example' | 'save' | 'slow' | 'normal' | 'fast'
}
type Session = {
  revision: number
  limit: number | null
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
// Only the packaged reader supplies this local runner. Never pass automatic
// overlay text to a tutor, network provider, connector or download path.
const checks = new OverlayChecks(
  async (model, ctx, signal) => {
    const run = (window as Window & { yomuLocalCheck?: OverlayRunner }).yomuLocalCheck
    if (!run) throw new Error('Local inference unavailable')
    return run(model, ctx, signal)
  },
  () => {
    // Completion is a hint to re-inspect the source. Native code never paints
    // from this message and never receives model output.
    if (units.size) desktop.postMessage({ type: 'checks', page, pending: checks.pending })
  },
)
let page = 0,
  revision = 0
let units = new Set<string>()
const scopes = new Map<string, Set<string>>()
// A single in-flight UIA scan owns these candidates. Keep the paragraph only
// until native hit testing returns, or cancel it on the next viewport change.
const proposals = new Map<
  string,
  {
    text: string
    keys: Set<string>
    model: NonNullable<State['overlayModel']>
    prefs: Preferences
    battery: boolean
  }
>()
function retain() {
  const active = new Set<string>()
  for (const [unit, keys] of scopes) {
    if (!units.has(unit)) scopes.delete(unit)
    else for (const key of keys) active.add(key)
  }
  checks.retain(active)
}
// Silence does not require a live grant. An interrupted playback request
// must not start after the marker or its explanation has disappeared.
let voiceEpoch = 0
function silence() {
  voiceEpoch++
  stopSpeech()
}
function stop(clear = false) {
  endScan()
  silence()
  proposals.clear()
  scopes.clear()
  if (clear) checks.clear()
  else checks.retain(new Set())
}
function viewport(q: Request) {
  if (q.page === undefined || !Number.isSafeInteger(q.page) || q.page < page) return
  endScan()
  if (q.page !== page) stop()
  proposals.clear()
  page = q.page
  units = new Set(q.units)
  trimSessions()
  retain()
}
const store = 'yomu-v1'
let lifecycle = ''
// WPF asks about each visible paragraph separately. Recheck storage before
// each one, but parse a large history only once per unchanged viewport.
// Actions and placement checks always read a fresh, independent state.
let scan: { raw: string | null; state: State; remaining: number; timer: number } | undefined
function endScan() {
  clearTimeout(scan?.timer)
  scan = undefined
}
function scanSettings() {
  if (units.size <= 1) return read()
  const raw = localStorage.getItem(store)
  if (!scan || raw !== scan.raw) {
    endScan()
    const state = read(raw)
    // Native scans expire after 1.2 seconds, including abandoned scans.
    scan = { raw, state, remaining: units.size, timer: window.setTimeout(endScan, 1200) }
  }
  const state = scan.state
  if (--scan.remaining <= 0) endScan()
  return state
}
function read(raw = localStorage.getItem(store)): State {
  const value = JSON.parse(raw ?? 'null')
  if (value != null && (typeof value !== 'object' || Array.isArray(value))) throw new SyntaxError()
  const s = normalizeState(value)
  const lifecycleKey = JSON.stringify([
    s.eraseRevision,
    s.overlayCacheRevision,
    s.overlayModel,
    s.paused,
    s.battery,
  ])
  if (lifecycleKey !== lifecycle) {
    stop(true)
    lifecycle = lifecycleKey
  }
  if (epoch !== s.eraseRevision) {
    epoch = s.eraseRevision
    sessions.clear()
    resetCorrections()
    undo = undefined
  }
  return s
}
const sessions = new Map<string, Session>()
// A UI Automation session can visit thousands of distinct paragraphs.
// Keep recent progress, and never invalidate an action on the live viewport.
function trimSessions() {
  if (sessions.size <= 512) return
  for (const id of sessions.keys()) {
    if (units.has(id)) continue
    sessions.delete(id)
    proposals.delete(id)
    scopes.delete(id)
    if (undo?.unit === id) undo = undefined
    if (sessions.size <= 512) break
  }
}
let undo: { unit: string; key: string; date: number; sentences: number[]; keys: string[] } | undefined
let signature = ''
let epoch: number | undefined
function config(s: State) {
  return JSON.stringify([
    s.autoLanguage,
    s.language,
    s.prefs,
    wishlistKey(s.wishlist),
    s.reverse,
    s.explainLang,
    s.theme,
    s.battery,
    s.size,
    s.eraseRevision,
    s.overlayModel,
    s.overlayCacheRevision,
  ])
}
function status() {
  try {
    const s = read()
    const dark =
      s.theme === 'dark' || (s.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
    const next = config(s) + JSON.stringify([s.paused, s.easy, s.shortcut, dark])
    if (next === signature) return
    stop()
    signature = next
    desktop.postMessage({
      type: 'status',
      paused: s.paused,
      model: s.overlayModel ?? null,
      size: s.size,
      epoch: s.eraseRevision ?? 0,
      shortcut: s.shortcut,
      language: s.language,
      battery: s.battery,
      theme: dark ? 'dark' : 'light',
    })
  } catch {
    signature = ''
    stop(true)
    desktop.postMessage({
      type: 'status',
      paused: true,
      error: 'Reading disabled because local settings could not be loaded.',
    })
  }
}
function analyze(q: Request, s: State) {
  if (
    !q.text ||
    q.text.length > 8192 ||
    s.paused ||
    (q.page !== undefined && (page !== q.page || !units.has(q.unit)))
  )
    return { words: [] }
  const model = overlayModel(s, q.battery)
  // Only a live, explicitly declared viewport may initiate a local check.
  if (model && q.page === undefined) return { words: [] }
  const source = q.profile?.language ?? resolveLanguage(q.text, s)
  const lang = s.explainLang === 'source' ? source : s.explainLang
  const u: Session = sessions.get(q.unit) ?? {
    revision: 0,
    limit: null,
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
  sessions.delete(q.unit)
  sessions.set(q.unit, u)
  trimSessions()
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
    wishlistKey(s.wishlist),
    s.reverse,
    q.battery,
  ])
  if (u.tag !== tag) {
    u.revision = ++revision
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
  u.limit = prefs.limit
  const reached =
    prefs.limit !== null && [...u.sentences.values()].filter((v) => v.size > 0).length >= prefs.limit
  const words = []
  for (const [key, m] of u.matches) {
    const e = m.entry
    if (s.easy[e.id]) u.hidden.add(key)
    if (wasRejected(q.text, m, source)) u.rejected.add(key)
    if (u.rejected.has(key) || u.hidden.has(key) || (reached && !u.shown.has(key))) continue
    if (!model) u.eligible.add(key)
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
      contrast: contrast(e, lang, q.text),
      speed: readSpeed(),
      saved: !!s.saved[e.id] && !!s.forms?.[e.id]?.includes(e.ja),
      original: u.originals.has(m.start),
    })
    if (words.length >= (model ? 32 : 16)) break
  }
  if (model) {
    proposals.set(q.unit, {
      text: q.text,
      keys: new Set(words.map((w) => w.key)),
      model,
      prefs,
      battery: q.battery,
    })
    return { words: [], candidates: words, pending: checks.pending }
  }
  proposals.delete(q.unit)
  scopes.delete(q.unit)
  retain()
  return { words, pending: checks.pending }
}
// Submit only exact ranges that passed UIA clipping, width, overlap, offset
// and hit-testing checks. A proposal by itself never schedules inference.
function placeable(q: Request, s: State) {
  const approved: { unit: string; key: string }[] = []
  if (q.page !== page || s.paused) return { approved, pending: checks.pending }
  const ready: Array<() => void> = []
  for (const { unit, analysis, keys } of q.placements ?? []) {
    const u = sessions.get(unit)
    const plan = proposals.get(unit)
    if (!units.has(unit) || !plan || !u || analysis !== u.analysis) continue
    proposals.delete(unit)
    const active = new Set<string>()
    scopes.set(unit, active)
    if (plan.model !== overlayModel(s, plan.battery)) continue
    const reached = u.limit !== null && [...u.sentences.values()].filter((v) => v.size).length >= u.limit
    for (const key of new Set(keys)) {
      const m = u.matches.get(key)
      if (
        !m ||
        !plan.keys.has(key) ||
        s.easy[m.entry.id] ||
        u.hidden.has(key) ||
        u.rejected.has(key) ||
        (reached && !u.shown.has(key)) ||
        wasRejected(plan.text, m, u.source)
      )
        continue
      const scope = [page, u.revision, key].join('/')
      active.add(scope)
      ready.push(() => {
        if (!checks.check(scope, plan.model, plan.text, m, u.source, plan.prefs)) return
        u.eligible.add(key)
        approved.push({ unit, key })
      })
    }
  }
  // Release formerly placeable terms before allocating the bounded queue.
  retain()
  for (const run of ready) run()
  return { approved, pending: checks.pending }
}
// A match can be rejected by UIA, clipped or outside the allowed screen area.
// Count only successful WPF placements from the same analysis revision.
function acknowledge(q: Request) {
  const s = read()
  if (s.paused || (q.page !== undefined && q.page !== page)) return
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
  const requested = voiceEpoch
  const task = () => {
    const s = read()
    if (
      s.paused ||
      (q.page !== undefined && q.page !== page) ||
      sessions.get(q.unit) !== u ||
      u.matches.get(q.key) !== m ||
      !u.shown.has(q.key)
    )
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
    if (q.command === 'save') {
      Object.assign(s, saveForm(s, m.entry))
      save()
      return { notice: base + ' saved to vocabulary' }
    }
    if (q.command === 'slow' || q.command === 'normal' || q.command === 'fast') {
      setSpeed({ slow: 0.75, normal: 1, fast: 1.25 }[q.command])
      return { speed: readSpeed() }
    }
    if (q.command === 'listen' || q.command === 'example') {
      if (requested !== voiceEpoch) return { error: 'This explanation has closed.' }
      // Do not accept arbitrary speech text from the native message. The
      // user-facing WPF overlay can be active while WebView2 is minimized.
      const item = q.command === 'listen' ? m.entry.kana : m.entry.example
      const failed = () => desktop.postMessage({ type: 'voice-error', page, unit: q.unit, key: q.key })
      if (!speak(item, readSpeed(), () => {}, failed, true))
        return { error: 'Install a Japanese voice in Windows Settings → Time & language → Speech.' }
      return {}
    }
    if (q.command === 'explain') {
      s.history[id] = lookup(s.history[id], !u.lookedUp.has(id))
      save()
      u.lookedUp.add(id)
      if (!u.sentences.has(m.sentence)) u.sentences.set(m.sentence, new Set())
      u.sentences.get(m.sentence)!.add(id)
      if (u.limit !== null && [...u.sentences.values()].filter((v) => v.size).length >= u.limit) {
        scopes.delete(q.unit)
        retain()
      }
      return { pending: checks.pending }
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
    if (q.type === 'silence') {
      silence()
      return
    }
    if (q.type === 'viewport') {
      viewport(q)
      return
    }
    if (q.type === 'shown') {
      endScan()
      acknowledge(q)
      return
    }
    if (q.type === 'discard') {
      endScan()
      silence()
      if (q.revoked) {
        const expired = (unit: string) => q.revoked!.some((prefix) => unit.startsWith(prefix))
        for (const unit of proposals.keys()) if (expired(unit)) proposals.delete(unit)
        for (const unit of units) if (expired(unit)) units.delete(unit)
        if (!units.size) stop(true)
        else retain()
        for (const unit of sessions.keys()) if (expired(unit)) sessions.delete(unit)
        if (undo && expired(undo.unit)) undo = undefined
      } else {
        units.clear()
        stop(true)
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
    const result =
      q.type === 'analyze'
        ? analyze(q, scanSettings())
        : q.type === 'placeable'
          ? placeable(q, read())
          : await action(q)
    desktop.postMessage({ type: 'response', request: q.request, ...result })
  } catch {
    status()
    desktop.postMessage({ type: 'response', request: q.request, error: 'Could not save changes. Try again.' })
  }
})
status()
window.addEventListener('storage', (e) => {
  if (e.key === null || e.key === store) status()
})
window.addEventListener('pagehide', () => stop(true))
// Native storage events cover other documents. The reader also signals a
// successful same-document write, including a pause or a change of model.
window.addEventListener('yomu-settings-changed', status)
window.addEventListener('pageshow', status)
window.addEventListener('focus', status)
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', status)
