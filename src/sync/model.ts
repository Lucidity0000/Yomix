import type { Learning, HistoryItem } from '../types'
import { encodeBackup, decodeBackup } from '../vocabularyTransfer'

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
  revision: number
  base?: Learning
  pending?: { id: string; local: Learning; seen?: number }
  last?: number
}

export type Decisions = Record<string, 'local' | 'remote'>
export type Conflict = { overlap?: boolean; key: string; label: string; local: string; remote: string }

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

// Keep only the identity of pre-existing collections. Deleted names and
// wishlist terms don't belong in the first writer's encrypted metadata.
export type StartingRecords = Pick<Learning, 'history' | 'easy' | 'saved'> & { groups: string[] }
export function startingRecords(data: Learning): StartingRecords {
  return {
    history: data.history,
    easy: data.easy,
    saved: data.saved,
    groups: Object.keys(data.collections ?? {}),
  }
}
export function checkedRecords(input: StartingRecords): StartingRecords {
  if (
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
  return { history, saved, easy, groups: input.groups }
}

// If a reader removed something between pairing and first sync, use the
// shared starting identity to distinguish a removal from a new item.
export function startingBase(local: Learning, peer: StartingRecords, here: Learning, there: Learning) {
  const shared: Learning = { ...empty, easy: {}, saved: {}, collections: {} }
  for (const [id, mark] of Object.entries(local.easy)) if (same(mark, peer.easy[id])) shared.easy[id] = mark
  for (const [id, date] of Object.entries(local.saved)) if (date === peer.saved[id]) shared.saved[id] = date
  for (const id of peer.groups) {
    const prior = local.collections?.[id]
    if (prior && (!here.collections?.[id] || !there.collections?.[id])) shared.collections![id] = prior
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
  for (const id of keys(here.saved, there.saved)) {
    const a = here.saved[id],
      b = there.saved[id]
    const date =
      a != null && b != null
        ? Math.max(a, b)
        : choose('bookmark:' + id, id, base.saved[id], a, b, (x) => (x != null ? 'Saved' : 'Remove'))
    if (date == null) continue
    out.saved[id] = date
    const forms = members(base.forms?.[id], here.forms?.[id], there.forms?.[id])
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
            ids: members(prior?.ids, a.ids, b.ids),
          }
        : choose('collection:' + id, label, prior, a, b, (x) =>
            x ? x.name + ' (' + x.ids.length + ')' : 'Delete',
          )
    if (item)
      out.collections[id] = { name: item.name, ids: item.ids.filter((i) => Object.hasOwn(out.saved, i)) }
  }
  return { data: snapshot(out), conflicts }
}
