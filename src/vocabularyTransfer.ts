import { validName, collectionName } from './phrasebook'
import { dictionary } from './dictionary'
import type { Learning, HistoryItem, State } from './types'

// The only portable information is normalized learning data. Device permissions,
// source preferences, model choices and API details are intentionally omitted.
const known = new Map<string, Set<string>>()
for (const e of dictionary) {
  const forms = known.get(e.id) ?? new Set<string>()
  forms.add(e.ja)
  known.set(e.id, forms)
}
export const transferLimit = 4 * 1024 * 1024
const version = 'yomu-vocabulary-1'
const invalid = () => {
  throw Error('This is not a valid Yomu vocabulary backup. No data was changed.')
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  return value as Record<string, unknown>
}
function integer(n: unknown, max = Number.MAX_SAFE_INTEGER) {
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0 || n > max) return invalid()
  return n
}
function timestamp(value: unknown) {
  return integer(value, 8640000000000000)
}
function records<T>(value: unknown, decode: (id: string, item: unknown) => T) {
  const result: Record<string, T> = {}
  for (const [id, item] of Object.entries(object(value))) {
    if (!known.has(id))
      throw Error('This backup contains an unknown vocabulary item. Update Yomu before importing it.')
    result[id] = decode(id, item)
  }
  return result
}
function validated(data: Partial<Record<keyof Learning, unknown>>): Learning {
  const history = records<HistoryItem>(data.history, (_, value) => {
    const h = object(value)
    const posts = integer(h.posts)
    const count = integer(h.count)
    if (posts === 0 || count < posts) return invalid()
    return {
      count,
      posts,
      last: timestamp(h.last),
      due: timestamp(h.due),
      ...(h.reviews === undefined ? {} : { reviews: integer(h.reviews) }),
    }
  })
  const saved = records(data.saved, (_, v) => timestamp(v))
  const easy = records(data.easy, (id, value) => {
    const item = object(value)
    if (typeof item.ja !== 'string' || !known.get(id)?.has(item.ja)) return invalid()
    return { date: timestamp(item.date), ja: item.ja }
  })
  if (!Array.isArray(data.wishlist)) return invalid()
  // A backup may contain several lessons. Match parseLesson's per-term policy
  // while preserving quoted commas, internal spaces and newlines.
  const wishlist = new Set<string>()
  for (const raw of data.wishlist) {
    if (typeof raw !== 'string') return invalid()
    const term = raw.trim()
    if (!term || term.length > 96 || /[\ud800-\udfff]/u.test(term)) return invalid()
    wishlist.add(term)
  }
  const out: Learning = { history, easy, saved, wishlist: [...wishlist] }
  if (data.forms !== undefined)
    out.forms = records<string[]>(data.forms, (id, forms) => {
      if (
        !Object.hasOwn(saved, id) ||
        !Array.isArray(forms) ||
        !forms.length ||
        forms.some((f) => typeof f !== 'string' || !known.get(id)?.has(f))
      )
        return invalid()
      return [...new Set(forms)]
    })
  if (data.collections !== undefined) {
    out.collections = {}
    for (const [key, value] of Object.entries(object(data.collections))) {
      if (!/^[a-z0-9_-]{1,80}$/i.test(key) || key in Object.prototype) return invalid()
      const { name, ids } = object(value)
      if (
        typeof name !== 'string' ||
        !validName(collectionName(name)) ||
        !Array.isArray(ids) ||
        ids.some((id) => typeof id !== 'string' || !Object.hasOwn(saved, id))
      )
        return invalid()
      out.collections[key] = { name: collectionName(name), ids: [...new Set(ids)] }
    }
  }
  return out
}
export function encodeBackup(data: Learning) {
  const text = JSON.stringify({ format: version, ...validated(data) })
  if (new Blob([text]).size > transferLimit) throw Error('This backup exceeds the 4 MiB import limit.')
  return text
}
export function decodeBackup(text: string) {
  if (text.length > transferLimit || new Blob([text]).size > transferLimit)
    throw Error('Choose a backup up to 4 MiB.')
  let parsed: unknown
  try {
    parsed = JSON.parse(text.trim())
  } catch {
    return invalid()
  }
  const data = object(parsed)
  if (data.format !== version) return invalid()
  return validated(data)
}
// Only the part added by an import can overlap the other device's edits.
// Ranges let a retry ignore increases already acknowledged by the relay.
type Totals = [lookups: number, posts: number, reviews: number]
export type ImportedHistory = Record<string, [from: Totals, to: Totals][]>
export type LocalLearning = Learning & { importedHistory?: ImportedHistory }
export function totals(h?: HistoryItem): Totals {
  return [h?.count ?? 0, h?.posts ?? 0, h?.reviews ?? 0]
}
export function validImports(value: ImportedHistory) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return Object.entries(value).every(([id, ranges]) => {
    if (!known.has(id) || !Array.isArray(ranges)) return false
    let previous = totals()
    for (const range of ranges) {
      if (!Array.isArray(range) || range.length !== 2) return false
      for (const row of range) {
        if (
          !Array.isArray(row) ||
          row.length !== 3 ||
          row.some((n, i) => !Number.isSafeInteger(n) || n < previous[i])
        )
          return false
        previous = row
      }
    }
    return true
  })
}
export function mergeBackup(existing: LocalLearning, backup: Learning): LocalLearning {
  const saved = { ...existing.saved }
  for (const [id, date] of Object.entries(backup.saved)) saved[id] = Math.max(date, saved[id] ?? 0)
  const easy = { ...existing.easy }
  for (const [id, item] of Object.entries(backup.easy))
    if (!easy[id] || item.date > easy[id].date) easy[id] = { ...item }
  const history = { ...existing.history }
  for (const [id, item] of Object.entries(backup.history)) {
    const old = history[id]
    if (!old) {
      history[id] = { ...item }
      continue
    }
    // Merging more than once is safe. Never double-count the same snapshot.
    const reviews = Math.max(old.reviews ?? 0, item.reviews ?? 0)
    // Review rescheduling changes due and reviews without changing last. If
    // both devices have the same number of reviews, keep the later schedule.
    const byReview = (item.reviews ?? 0) - (old.reviews ?? 0)
    const newer =
      item.last > old.last ||
      (item.last === old.last && (byReview > 0 || (byReview === 0 && item.due > old.due)))
        ? item
        : old
    history[id] = {
      ...newer,
      count: Math.max(old.count, item.count),
      posts: Math.max(old.posts, item.posts),
      ...(reviews ? { reviews } : {}),
    }
  }
  const result: Learning = {
    history,
    saved,
    easy,
    wishlist: [...new Set([...existing.wishlist, ...backup.wishlist])],
  }
  if (existing.forms || backup.forms) {
    result.forms = { ...existing.forms }
    for (const [id, forms] of Object.entries(backup.forms ?? {}))
      result.forms[id] = [...new Set([...(existing.forms?.[id] ?? []), ...forms])]
  }
  if (existing.collections || backup.collections) {
    result.collections = { ...existing.collections }
    for (const [key, group] of Object.entries(backup.collections ?? {})) {
      const prev = result.collections[key]
      result.collections[key] = {
        name: prev?.name ?? group.name,
        ids: [...new Set([...(prev?.ids ?? []), ...group.ids])],
      }
    }
  }
  const importedHistory = { ...existing.importedHistory }
  for (const id of Object.keys(backup.history)) {
    const from = totals(existing.history[id])
    const to = totals(history[id])
    if (to.some((n, i) => n > from[i])) importedHistory[id] = [...(importedHistory[id] ?? []), [from, to]]
  }
  return Object.keys(importedHistory).length ? { ...result, importedHistory } : result
}

// Keep provenance local to this pairing. The backup codec never transfers it.
export function importForDevice(state: State, backup: Learning): Partial<State> {
  const { importedHistory, ...learning } = mergeBackup(
    { ...state, importedHistory: state.sync?.importedHistory },
    backup,
  )
  return state.sync && importedHistory ? { ...learning, sync: { ...state.sync, importedHistory } } : learning
}
