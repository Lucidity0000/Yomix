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
export interface Learning {
  history: Record<string, HistoryItem>
  easy: Record<string, { date: number; ja: string }>
  saved: Record<string, number> // bookmarks
  wishlist: string[]
}
export type Match = {
  start: number
  end: number
  sentence: number
  entry: Entry
}
export interface Site {
  status: 'enabled' | 'paused' | 'excluded'
  profile?: Partial<Preferences>
}
export interface State extends Learning {
  prefs: Preferences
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
