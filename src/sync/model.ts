import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { Learning, HistoryItem } from '../types'
import { encodeBackup, decodeBackup, totals, type ImportedHistory } from '../vocabularyTransfer'

// Keep the marker for interrupted writes in the same transaction as the
// learning snapshot. A relay acknowledgement can be lost after a successful CAS.
export interface Pair {
  relay: string
  code: string
  token: string
  device: string
  peer?: string
  side: 0 | 1
  stage: 'creating' | 'joining' | 'invite' | 'waiting' | 'active' | 'ended'
  quarantined?: boolean
  initial?: Learning
  importedHistory?: ImportedHistory
  revision: number
  base?: Learning
  pending?: { id: string; local: Learning; seen?: number }
  last?: number
}

export type Decisions = Record<string, 'local' | 'remote'>
export type Conflict = {
  overlap?: boolean
  imported?: boolean
  key: string
  label: string
  local: string
  remote: string
}

export const empty: Learning = { history: {}, saved: {}, easy: {}, wishlist: [], forms: {}, collections: {} }
// The backup codec is the single allowlist for fields, IDs, forms and limits.
// Never serialize a State, even inside the encrypted payload.
export const snapshot = (data: Learning) => ({ ...empty, ...decodeBackup(encodeBackup(data)) })
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
function keys(...maps: (object | undefined)[]) {
  return new Set(maps.flatMap((m) => Object.keys(m ?? {})))
}

export function pendingCount(data: Learning, base = empty) {
  let count = 0
  for (const key of ['saved', 'history', 'easy', 'forms', 'collections'] as const)
    for (const id of keys(data[key], base[key])) if (!same(data[key]?.[id], base[key]?.[id])) count++
  const a = new Set(data.wishlist)
  const b = new Set(base.wishlist)
  for (const s of a) if (!b.has(s)) count++
  for (const s of b) if (!a.has(s)) count++
  return count
}

// A set member can only be present or absent. If one side differs from
// the last joint version, that edit wins over the unchanged copy.
function members(before: string[] = [], here: string[] = [], there: string[] = []) {
  const old = new Set(before)
  const local = new Set(here)
  const remote = new Set(there)
  return [...new Set([...there, ...here])].filter((id) =>
    local.has(id) === old.has(id) ? remote.has(id) : local.has(id),
  )
}

// A whole-list comparison recognizes identical backups without including
// deleted names, terms or individual term hashes in the encrypted metadata.
function digest(value: unknown) {
  return bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(value))))
}
export type StartingRecords = Pick<Learning, 'history' | 'easy' | 'saved'> & {
  groups: string[]
  wishlistHash?: string
  phrasebookHash?: string
}
export function startingRecords(data: Learning): StartingRecords {
  return {
    history: data.history,
    easy: data.easy,
    saved: data.saved,
    groups: Object.keys(data.collections ?? {}),
    wishlistHash: digest([...data.wishlist].sort()),
    phrasebookHash: digest([data.forms, data.collections]),
  }
}
export function checkedRecords(input: StartingRecords): StartingRecords {
  if (
    [input.wishlistHash, input.phrasebookHash].some(
      (value) => value !== undefined && (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)),
    ) ||
    !Array.isArray(input.groups) ||
    input.groups.some(
      (id) => typeof id !== 'string' || !/^[a-z0-9_-]{1,80}$/i.test(id) || id in Object.prototype,
    )
  )
    throw Error('Invalid starting collection.')
  const { history, saved, easy } = snapshot({
    ...empty,
    history: input.history,
    saved: input.saved,
    easy: input.easy,
  })
  return {
    history,
    saved,
    easy,
    groups: input.groups,
    wishlistHash: input.wishlistHash,
    phrasebookHash: input.phrasebookHash,
  }
}

// If a reader removed something between pairing and first sync, use the
// shared starting identity to distinguish a removal from a new item.
export function startingBase(local: Learning, peer: StartingRecords, here: Learning, there: Learning) {
  const shared: Learning = { ...empty, easy: {}, saved: {}, collections: {} }
  const start = startingRecords(local)
  if (start.wishlistHash === peer.wishlistHash) shared.wishlist = local.wishlist
  const sameBook = start.phrasebookHash === peer.phrasebookHash
  if (sameBook) shared.forms = local.forms
  for (const [id, mark] of Object.entries(local.easy)) if (same(mark, peer.easy[id])) shared.easy[id] = mark
  for (const [id, date] of Object.entries(local.saved)) if (date === peer.saved[id]) shared.saved[id] = date
  for (const id of peer.groups) {
    const prior = local.collections?.[id]
    if (prior && (sameBook || !here.collections?.[id] || !there.collections?.[id]))
      shared.collections![id] = prior
  }
  return shared
}

// Identical records already on both devices at pairing are a shared baseline.
// Never infer overlap from later timestamps or equality of current counts.
// Different pre-pair aggregates have no event IDs, so ask for their provenance.
export function startingHistory(
  local: Learning['history'],
  remote: Learning['history'],
  key: string,
  choices: Decisions,
) {
  const common: Learning['history'] = {}
  let ambiguous = 0
  for (const [id, a] of Object.entries(local)) {
    const b = remote[id]
    if (!b) continue
    if (same(a, b)) {
      common[id] = a
      continue
    }
    ambiguous++
    if (choices[key] === 'local') {
      common[id] = {
        ...a,
        count: Math.min(a.count, b.count),
        posts: Math.min(a.posts, b.posts),
        reviews: Math.min(a.reviews ?? 0, b.reviews ?? 0),
      }
    }
  }
  const conflict: Conflict | undefined =
    ambiguous && !choices[key]
      ? {
          overlap: true,
          key,
          label: 'Earlier history overlaps for ' + ambiguous + (ambiguous === 1 ? ' item' : ' items'),
          local: 'Shared backup · Keep higher totals',
          remote: 'Separate histories · Add both totals',
        }
      : undefined
  return { common, conflict }
}

export function checkHistory(before: Learning['history'], current: Learning['history']) {
  for (const [id, h] of Object.entries(before)) {
    const next = current[id]
    if (!next || next.count < h.count || next.posts < h.posts || (next.reviews ?? 0) < (h.reviews ?? 0))
      throw Error('History is incomplete. Check each device before pairing again.')
  }
}

// A backup can copy an event before its originating device has uploaded it.
// Removing just the imported increments preserves local activity on either
// side of the import, including independent events with identical timestamps.
export function resolveImports(
  imports: ImportedHistory,
  baseline: Learning,
  here: Learning,
  there: Learning,
  version: string,
  decisions: Decisions,
): { base: Learning; conflict?: Conflict } {
  const history = { ...baseline.history }
  const key = 'import:' + version + ':' + digest(imports)
  let affected = 0
  for (const [id, ranges] of Object.entries(imports)) {
    const previous = totals(baseline.history[id])
    const current = totals(here.history[id])
    const other = totals(there.history[id])
    const added = totals()
    for (const [from, to] of ranges) {
      for (let i = 0; i < added.length; i++) {
        if (to[i] > current[i])
          throw Error('Imported history is incomplete. Check this device before syncing.')
        const start = Math.max(previous[i], from[i])
        if (to[i] <= start) continue
        if (decisions[key] === 'local' && other[i] < to[i])
          throw Error(
            'Sync the device that made the backup first, then retry here. Your records are unchanged.',
          )
        added[i] += to[i] - start
      }
    }
    if (!added.some(Boolean)) continue
    affected++
    if (decisions[key] !== 'local') continue
    // This is a subtraction term for the additive merge, never a saved row.
    history[id] = {
      ...here.history[id],
      count: previous[0] + added[0],
      posts: previous[1] + added[1],
      reviews: previous[2] + added[2] || undefined,
    }
  }
  if (affected && !decisions[key])
    return {
      base: baseline,
      conflict: {
        imported: true,
        key,
        label: 'Imported activity for ' + affected + (affected === 1 ? ' item' : ' items'),
        local: 'Paired device · Count the imported activity once',
        remote: 'Separate history · Add the imported activity',
      },
    }
  return { base: { ...baseline, history } }
}

function history(
  before: HistoryItem | undefined,
  here: HistoryItem | undefined,
  there: HistoryItem | undefined,
) {
  if (!here || !there) return here || there
  if (same(here, before)) return there
  if (same(there, before)) return here
  // Independent lookups and reviews on both devices are additive. A lookup
  // never cancels a review performed while the other device was offline.
  const reviews = (here.reviews ?? 0) + (there.reviews ?? 0) - (before?.reviews ?? 0)
  const newer =
    (here.reviews ?? 0) !== (there.reviews ?? 0)
      ? (here.reviews ?? 0) > (there.reviews ?? 0)
        ? here
        : there
      : here.last > there.last || (here.last === there.last && here.due > there.due)
        ? here
        : there
  return {
    count: here.count + there.count - (before?.count ?? 0),
    posts: here.posts + there.posts - (before?.posts ?? 0),
    last: Math.max(here.last, there.last),
    due: newer.due,
    ...(reviews ? { reviews } : {}),
  }
}

// A bookmark's timestamp stays fixed when another form or membership is
// added. Include those edits in both conflict detection and the choice key.
function bookmarkIndex(data: Learning) {
  const groups = new Map<string, string[]>()
  for (const group of Object.keys(data.collections ?? {}).sort())
    for (const id of data.collections![group].ids) {
      if (!groups.has(id)) groups.set(id, [])
      groups.get(id)!.push(group)
    }
  return (id: string) =>
    data.saved[id] == null
      ? undefined
      : {
          date: data.saved[id],
          forms: data.forms?.[id] ?? [],
          groups: groups.get(id) ?? [],
        }
}

export function mergeChanges(base: Learning, here: Learning, there: Learning, decisions: Decisions = {}) {
  checkHistory(base.history, here.history)
  checkHistory(base.history, there.history)
  const out: Learning = {
    saved: {},
    easy: {},
    history: {},
    wishlist: members(base.wishlist, here.wishlist, there.wishlist),
  }
  const conflicts: Conflict[] = []
  function choose<T>(
    id: string,
    label: string,
    before: T,
    local: T,
    remote: T,
    describe: (item: T) => string,
  ) {
    if (same(local, before) || same(local, remote)) return remote
    if (same(remote, before)) return local
    // Include both values so a stale choice cannot resolve a newer conflict.
    const key = JSON.stringify([id, before, local, remote])
    if (!decisions[key]) conflicts.push({ key, label, local: describe(local), remote: describe(remote) })
    return decisions[key] === 'local' ? local : remote
  }
  for (const id of keys(here.history, there.history, base.history)) {
    const h = history(base.history[id], here.history[id], there.history[id])
    if (h) out.history[id] = h
  }
  for (const id of keys(here.easy, there.easy)) {
    const a = here.easy[id],
      b = there.easy[id],
      prior = base.easy[id]
    const item =
      a && b
        ? a.date > b.date
          ? a
          : b
        : choose('mark:' + id, (a ?? b).ja, prior, a, b, (x) => (x ? 'Too easy' : 'Restore'))
    if (item) out.easy[id] = item
  }
  out.forms = {}
  const original = bookmarkIndex(base)
  const local = bookmarkIndex(here)
  const remote = bookmarkIndex(there)
  const kept = new Set<string>()
  for (const id of keys(here.saved, there.saved)) {
    const a = local(id),
      b = remote(id),
      prior = original(id)
    const label = 'Bookmark · ' + (prior?.forms[0] ?? a?.forms[0] ?? b?.forms[0] ?? id)
    if (!a || !b) {
      const saved = choose('bookmark:' + id, label, prior, a, b, (x) => {
        if (!x) return 'Remove'
        const names = x.groups.map((group) => (a ? here : there).collections![group].name)
        return 'Keep ' + (x.forms.join(' · ') || id) + (names.length ? ' in ' + names.join(', ') : '')
      })
      if (saved) {
        out.saved[id] = saved.date
        if (saved.forms.length) out.forms[id] = saved.forms
        kept.add(id)
      }
      continue
    }
    out.saved[id] = Math.max(a.date, b.date)
    let forms = members(prior?.forms, a.forms, b.forms)
    if (!forms.length && a.forms.length && b.forms.length) {
      // Removing different forms on each device could otherwise leave an
      // unintended legacy bookmark with no recorded inflections.
      forms = choose(
        'forms:' + id,
        label,
        prior?.forms ?? [],
        a.forms,
        b.forms,
        (x) => 'Keep ' + x.join(' · '),
      )
    }
    if (forms.length) out.forms[id] = forms
  }
  out.collections = {}
  for (const id of keys(here.collections, there.collections)) {
    const prior = base.collections?.[id],
      a = here.collections?.[id],
      b = there.collections?.[id]
    const label = 'Collection “' + (prior ?? a ?? b)!.name + '”'
    const item =
      a && b
        ? {
            name: choose('name:' + id, label, prior?.name, a.name, b.name, String)!,
            // Keeping the edited bookmark also keeps its original memberships.
            ids: members(
              prior?.ids.filter((word) => !kept.has(word)),
              a.ids,
              b.ids,
            ),
          }
        : choose('collection:' + id, label, prior, a, b, (x) =>
            x ? x.name + ' (' + x.ids.length + ')' : 'Delete',
          )
    if (item)
      out.collections[id] = { name: item.name, ids: item.ids.filter((i) => Object.hasOwn(out.saved, i)) }
  }
  return { data: snapshot(out), conflicts }
}
