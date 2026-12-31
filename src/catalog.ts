import { getDictionary } from './dictionary'
import type { Entry } from './types'

// Reading a passage needs neither a vocabulary list nor a backup allowlist.
// Share one lazy lookup table, allocating extra arrays only for inflections.
function buildCatalog() {
  const headwords = new Map<string, Entry>()
  const forms = new Map<string, Entry[]>()
  for (const entry of getDictionary()) {
    const previous = headwords.get(entry.id)
    if (previous) {
      const group = forms.get(entry.id)
      if (group) group.push(entry)
      else forms.set(entry.id, [previous, entry])
    }
    if (!previous || (entry.ja === entry.base && !entry.register)) headwords.set(entry.id, entry)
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
