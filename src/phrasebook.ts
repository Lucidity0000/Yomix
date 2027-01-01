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

// A reader button refers to the displayed inflection. Collections belong to the
// sense, so removing a form must leave them intact until the last form goes.
export function removeBookmark(s: Learning, entry: Pick<Entry, 'id' | 'ja'>, wholeSense = false) {
  if (!hasBookmark(s, entry, wholeSense)) return
  const { id, ja } = entry
  const date = s.saved[id]
  const before = s.forms?.[id]
  const remaining = wholeSense ? [] : before?.filter((form) => form !== ja)
  if (remaining?.length) {
    return {
      patch: { forms: { ...s.forms, [id]: remaining } },
      undo(now: Learning) {
        // Respect a subsequent deletion or a new bookmark, including in another tab.
        if (now.saved[id] !== date) return {}
        const forms = now.forms?.[id] ?? []
        if (forms.includes(ja)) return {}
        const restored = [...forms]
        restored.splice(before!.indexOf(ja), 0, ja)
        return { forms: { ...now.forms, [id]: restored } }
      },
    }
  }
  // Old backups can have a bookmark without any per-form details.
  const groups = Object.keys(s.collections ?? {}).filter((key) => s.collections![key].ids.includes(id))
  return {
    patch: unsave(s, id),
    undo(now: Learning) {
      if (Object.hasOwn(now.saved, id)) return {}
      const collections = { ...now.collections }
      for (const key of groups) {
        const group = collections[key]
        if (group && !group.ids.includes(id)) collections[key] = { ...group, ids: [...group.ids, id] }
      }
      return {
        saved: { ...now.saved, [id]: date },
        ...(before && { forms: { ...now.forms, [id]: before } }),
        collections,
      }
    },
  }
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
