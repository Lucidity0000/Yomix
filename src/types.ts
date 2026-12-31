import { isModel, type ModelId } from './ai/registry'
import { normalizeLearning } from './localLearning'
export type Lang = 'en' | 'zh'
export type Level = 'N5' | 'N4' | 'N3' | 'N2' | 'N1'
export const levels: Level[] = ['N5', 'N4', 'N3', 'N2', 'N1']
export type Kind = 'word' | 'expression' | 'clause'
export type Register = 'neutral' | 'casual' | 'polite' | 'formal'
export interface Entry {
  id: string // stable shared sense ID
  ja: string // shown
  kana: string // inflected
  base: string
  reading: string // base
  level: Level | 'Unrated'
  extended?: boolean
  uncertainChinese?: boolean
  noun?: boolean
  kind: Kind
  source: Record<Lang, string[]> // exact source strings, en case insensitive
  meaning: Record<Lang, string>
  note: Record<Lang, string>
  example: string
  exampleCredit?: string
  topic: string
  priority?: number // 1-10, default 1
  register?: Register
}
export interface Preferences {
  min: Level
  max: Level
  density: number
  kinds: Kind[]
  limit: number | null
  finite: number
  register: Register
  topics: string[]
}
export interface HistoryItem {
  count: number
  reviews?: number
  posts: number
  last: number // unix ms
  due: number // unix ms
}
export type Collections = Record<string, { name: string; ids: string[] }>
export interface Learning {
  collections?: Collections
  forms?: Record<string, string[]>
  history: Record<string, HistoryItem>
  easy: Record<string, { date: number; ja: string }>
  saved: Record<string, number> // bookmarks
  wishlist: string[]
}
export type Match = {
  full?: string
  target?: Match
  start: number
  end: number
  sentence: number
  alternatives?: Entry[]
  entry: Entry
}
export interface Site {
  status: 'enabled' | 'paused' | 'excluded'
  profile?: Partial<Preferences>
}
export interface State extends Learning {
  sync?: import('./sync/model').Pair
  overlayModel?: ModelId | null
  overlayCacheRevision?: number
  eraseRevision?: number
  prefs: Preferences
  autoLanguage: boolean
  language: Lang
  explainLang: Lang | 'source'
  mode: 'selection' | 'automatic'
  battery: 'auto' | 'on' | 'off'
  paused: boolean
  sites: Record<string, Site> // hostname, or 'reader' for in-app reader
  shortcut: string // event.key, default Alt
  reverse: boolean
  adaptive: boolean
  theme: 'light' | 'dark' | 'system'
  size: number
}
export const initialState: State = {
  prefs: {
    min: 'N5',
    max: 'N1',
    density: 10,
    kinds: ['word', 'expression'],
    limit: 2,
    finite: 2,
    register: 'neutral',
    topics: [],
  },
  autoLanguage: true,
  language: 'en',
  explainLang: 'source',
  mode: 'selection',
  battery: 'auto',
  paused: false,
  sites: { reader: { status: 'enabled' } },
  shortcut: 'Alt',
  reverse: false,
  adaptive: true,
  theme: 'light',
  size: 19,
  history: {},
  easy: {},
  saved: {},
  wishlist: [],
}

function positive(n: unknown): n is number {
  return Number.isSafeInteger(n) && Number(n) > 0
}
function record(value: unknown) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function strings(list: unknown): string[] {
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []
}
function preferences(value: Partial<Preferences> | undefined, defaults: Preferences): Preferences {
  const min = value?.min && levels.includes(value.min) ? value.min : defaults.min
  const max = value?.max && levels.includes(value.max) ? value.max : defaults.max
  const kinds = strings(value?.kinds).filter((k): k is Kind => ['word', 'expression', 'clause'].includes(k))
  const limit = value?.limit === null || positive(value?.limit) ? value.limit : defaults.limit
  return {
    min,
    max: levels.indexOf(max) < levels.indexOf(min) ? min : max,
    kinds: kinds.length ? [...new Set(kinds)] : defaults.kinds,
    limit,
    finite: limit ?? (positive(value?.finite) ? value.finite : defaults.finite),
    density:
      typeof value?.density === 'number' && Number.isFinite(value.density)
        ? Math.max(5, Math.min(30, Math.round(value.density)))
        : defaults.density,
    register:
      value?.register && ['neutral', 'casual', 'polite', 'formal'].includes(value.register)
        ? value.register
        : defaults.register,
    topics: Array.isArray(value?.topics) ? strings(value.topics) : defaults.topics,
  }
}
// Normalize old or partial records at each storage boundary. Never widen an
// inverted range left by an earlier adaptive suggestion.
export function normalizeState(value?: Partial<State> | null, onRepair?: () => void): State {
  const s = { ...initialState, ...value }
  // Native actions edit a freshly read record in place before saving.
  // An empty installation must never write into the shared defaults.
  if (s.history === initialState.history) s.history = {}
  if (s.easy === initialState.easy) s.easy = {}
  if (s.saved === initialState.saved) s.saved = {}
  if (s.overlayModel && !isModel(s.overlayModel)) s.overlayModel = null
  s.overlayCacheRevision = positive(s.overlayCacheRevision) ? s.overlayCacheRevision : 0
  s.eraseRevision = positive(s.eraseRevision) ? s.eraseRevision : 0
  s.prefs = preferences(s.prefs, initialState.prefs)
  s.sites = { ...initialState.sites }
  if (value?.sites && record(value.sites))
    for (const [host, site] of Object.entries(value.sites)) {
      if (!record(site) || host === '__proto__') continue
      const status = ['enabled', 'paused', 'excluded'].includes(site.status) ? site.status : 'paused'
      const profile = site.profile
      if (!profile || !record(profile)) {
        s.sites[host] = { status }
        continue
      }
      const normalized = preferences(profile, s.prefs)
      // Preserve inheritance of global fields when a site overrides only some.
      const partial = Object.fromEntries(
        Object.entries(normalized).filter(([k]) => Object.hasOwn(profile, k)),
      )
      if (profile.min || profile.max) {
        if (normalized.max !== (profile.max ?? s.prefs.max)) partial.max = normalized.max
      }
      s.sites[host] = { status, profile: partial }
    }
  if (normalizeLearning(s)) {
    if (s.sync) s.sync = { ...s.sync, quarantined: true }
    onRepair?.()
  }
  if (!['zh', 'en'].includes(s.language)) s.language = initialState.language
  if (typeof s.autoLanguage !== 'boolean') s.autoLanguage = initialState.autoLanguage
  if (!['zh', 'en', 'source'].includes(s.explainLang)) s.explainLang = initialState.explainLang
  if (typeof s.shortcut !== 'string' || !s.shortcut) s.shortcut = initialState.shortcut
  if (!Number.isFinite(s.size) || s.size < 15 || s.size > 31) s.size = initialState.size
  return s
}
