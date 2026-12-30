import { dictionary } from './dictionary'
import type { Learning, HistoryItem } from './types'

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
function validated(data: Pick<Record<string, unknown>, keyof Learning>): Learning {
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
  return { history, easy, saved, wishlist: [...wishlist] }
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
  const { history, easy, saved, wishlist } = data
  return validated({ history, easy, saved, wishlist })
}
export function mergeBackup(existing: Learning, backup: Learning): Learning {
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
  return { history, saved, easy, wishlist: [...new Set([...existing.wishlist, ...backup.wishlist])] }
}
