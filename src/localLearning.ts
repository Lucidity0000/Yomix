import type { Learning } from './types'
import { collectionName, validName } from './phrasebook'

const object = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v)
const number = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0
const date = (n: unknown) => number(n) && Number(n) <= 8640000000000000

// Older installations may lack forms or collections. A damaged row in local
// storage must not blank the rest of Vocabulary. Imports and sync still go
// through their stricter, all-or-nothing dictionary validation.
export function normalizeLearning(s: Learning) {
  let repaired = false
  function rows<T>(input: Record<string, T>, valid: (v: T, id: string) => boolean) {
    if (!object(input)) {
      repaired = true
      return {}
    }
    let result = input
    for (const id in input) {
      if (!Object.hasOwn(input, id)) continue
      if (id && !(id in Object.prototype) && valid(input[id], id)) continue
      if (result === input) result = { ...input }
      delete result[id]
      repaired = true
    }
    return result
  }
  s.history = rows(
    s.history,
    (h) =>
      object(h) &&
      number(h.count) &&
      number(h.posts) &&
      h.posts > 0 &&
      h.posts <= h.count &&
      date(h.last) &&
      date(h.due) &&
      (h.reviews === undefined || number(h.reviews)),
  )
  s.saved = rows(s.saved, date)
  s.easy = rows(s.easy, (v) => object(v) && date(v.date) && typeof v.ja === 'string' && !!v.ja)
  const saved = (id: unknown) => typeof id === 'string' && Object.hasOwn(s.saved, id)
  if (s.forms !== undefined)
    s.forms = rows(
      s.forms,
      (value, id) =>
        saved(id) &&
        Array.isArray(value) &&
        value.length > 0 &&
        value.every((ja) => typeof ja === 'string' && ja.length > 0),
    )
  if (s.collections !== undefined) {
    const groups = rows(
      s.collections,
      (g, key) =>
        /^[a-z0-9_-]{1,80}$/i.test(key) &&
        object(g) &&
        typeof g.name === 'string' &&
        validName(collectionName(g.name)) &&
        Array.isArray(g.ids),
    )
    s.collections = groups
    for (const [key, group] of Object.entries(groups)) {
      const ids = [...new Set(group.ids.filter(saved))]
      if (ids.length !== group.ids.length) {
        if (groups === s.collections) s.collections = { ...groups }
        s.collections[key] = { name: group.name, ids }
        repaired = true
      }
    }
  }
  const wishlist = Array.isArray(s.wishlist)
    ? s.wishlist.filter(
        (t) => typeof t === 'string' && t.trim().length && t.length <= 96 && !/[\ud800-\udfff]/u.test(t),
      )
    : []
  if (!Array.isArray(s.wishlist) || s.wishlist.length !== wishlist.length) repaired = true
  s.wishlist = wishlist
  return repaired
}
