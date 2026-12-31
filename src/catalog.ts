import { handwritten } from './dictionary'
import { extendedEntry, extendedIndex, listings } from './lexicon'
import type { Entry } from './types'

export const foldSearch = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 96))

// Only the hand-written lessons have inflections of the same sense.
// Keep the extended lexicon compact for short saved lists and backups.
function buildCatalog() {
  const words = new Map<string, Entry>()
  const forms = new Map<string, Entry[]>()
  for (const entry of handwritten) {
    const previous = words.get(entry.id)
    if (previous) {
      const group = forms.get(entry.id)
      if (group) group.push(entry)
      else forms.set(entry.id, [previous, entry])
    }
    if (!previous || (entry.ja === entry.base && !entry.register)) words.set(entry.id, entry)
  }
  const headwords = {
    get(id: string) {
      const i = extendedIndex(id)
      return i === undefined ? words.get(id) : extendedEntry(i)
    },
    has(id: string) {
      return words.has(id) || extendedIndex(id) !== undefined
    },
    *values() {
      yield* words.values()
      yield* listings()
    },
  }
  return {
    headwords,
    forms,
    hasForm(id: string, ja: string) {
      return headwords.get(id)?.ja === ja || !!forms.get(id)?.some((entry) => entry.ja === ja)
    },
  }
}

let catalog: ReturnType<typeof buildCatalog> | undefined
export function vocabulary() {
  return (catalog ??= buildCatalog())
}
