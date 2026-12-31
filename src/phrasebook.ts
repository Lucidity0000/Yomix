import type { Collections, Entry, Learning } from './types'

export const collectionName = (value: string) => value.trim().normalize('NFC')
export function validName(value: string) {
  return value.length > 0 && value.length <= 60 && !/[\p{Cc}\p{Cs}]/u.test(value)
}

// A word in the reader can add a new inflection to an existing bookmark.
// The library shows one row per sense, including bookmarks from older backups.
export function hasBookmark(s: Learning, { id, ja }: Pick<Entry, 'id' | 'ja'>, wholeSense = false) {
  const forms = s.forms?.[id]
  return Object.hasOwn(s.saved, id) && (wholeSense || !forms?.length || forms.includes(ja))
}

export function saveForm(s: Learning, entry: Pick<Entry, 'id' | 'ja'>, collection?: string) {
  const { id, ja } = entry
  const saved = { ...s.saved, [id]: s.saved[id] ?? Date.now() }
  const forms = { ...s.forms, [id]: [...new Set([...(s.forms?.[id] ?? []), ja])] }
  const group = collection && s.collections?.[collection]
  if (!collection || !group) return { saved, forms }
  return {
    saved,
    forms,
    collections: { ...s.collections, [collection]: { ...group, ids: [...new Set([...group.ids, id])] } },
  }
}
export function unsave(s: Learning, id: string) {
  const saved = { ...s.saved }
  const forms = { ...s.forms }
  delete saved[id]
  delete forms[id]
  const collections: Collections = {}
  for (const [key, group] of Object.entries(s.collections ?? {}))
    collections[key] = { ...group, ids: group.ids.filter((item) => item !== id) }
  return { saved, forms, collections }
}

/** A missing group represents a deleted collection, never a request to recreate it. */
export function membership(s: Learning, entry: Entry, key: string, include?: boolean) {
  const group = s.collections?.[key]
  if (!group) return {}
  const present = group.ids.includes(entry.id)
  if (include === present) return {}
  if (!present) return saveForm(s, entry, key)
  return {
    collections: { ...s.collections, [key]: { ...group, ids: group.ids.filter((id) => id !== entry.id) } },
  }
}
