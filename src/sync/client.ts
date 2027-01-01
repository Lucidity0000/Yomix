import type { Learning } from '../types'
import { validImports, type LocalLearning } from '../vocabularyTransfer'
import {
  empty,
  mergeChanges,
  pendingCount,
  snapshot,
  startingBase,
  startingRecords,
  checkedRecords,
  type StartingRecords,
  startingHistory,
  resolveImports,
  checkHistory,
  type Decisions,
  type Pair,
} from './model'

const text = new TextEncoder()
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))
const identifier = (s: unknown): s is string => typeof s === 'string' && /^[\w-]{43}$/.test(s)
function encode(bytes: Uint8Array) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 16384) s += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}
function decode(s: string) {
  return Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
}
async function keys(code: string) {
  if (!identifier(code) || encode(decode(code)) !== code)
    throw Error('Enter the complete pairing code from the first device.')
  const secret = await crypto.subtle.importKey('raw', decode(code), 'HKDF', false, ['deriveBits'])
  const derive = (label: string) =>
    crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: text.encode('Yomix sync v1'),
        info: text.encode(label),
      },
      secret,
      256,
    )
  return {
    room: encode(new Uint8Array(await derive('room'))),
    gate: encode(new Uint8Array(await derive('join'))),
    key: await crypto.subtle.importKey('raw', await derive('data'), 'AES-GCM', false, ['encrypt', 'decrypt']),
  }
}
function cipher(iv: Uint8Array<ArrayBuffer>, room: string, revision: number) {
  return { name: 'AES-GCM', iv, additionalData: text.encode(room + '/' + revision) }
}
type Wire = { applied: [string, string]; data: Learning; initial?: StartingRecords }
async function seal(key: CryptoKey, room: string, rev: number, wire: Wire) {
  const iv = random(12)
  const bytes = await crypto.subtle.encrypt(cipher(iv, room, rev), key, text.encode(JSON.stringify(wire)))
  const result = new Uint8Array(bytes.byteLength + iv.length)
  result.set(iv)
  result.set(new Uint8Array(bytes), iv.length)
  return encode(result)
}
async function open(key: CryptoKey, room: string, rev: number, payload: unknown): Promise<Wire> {
  if (!rev && payload === null) return { applied: ['', ''], data: empty }
  try {
    if (!rev || typeof payload !== 'string' || payload.length > 6 * 1024 * 1024) throw Error()
    const bytes = decode(payload)
    const clear = await crypto.subtle.decrypt(
      cipher(bytes.subarray(0, 12), room, rev),
      key,
      bytes.subarray(12),
    )
    const { data, applied, initial } = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(clear))
    if (
      !Array.isArray(applied) ||
      applied.length !== 2 ||
      !applied.every((id) => id === '' || identifier(id))
    )
      throw Error()
    if (!applied[0] && !applied[1]) throw Error()
    const learning = snapshot(data)
    const prior = initial === undefined ? undefined : checkedRecords(initial)
    if (prior) checkHistory(prior.history, learning.history)
    return { applied: [applied[0], applied[1]], data: learning, initial: prior }
  } catch {
    throw Error('Couldn’t verify the shared records. Your local learning data is unchanged.')
  }
}

function endpoint(address: string) {
  try {
    const u = new URL(address)
    if (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      (u.pathname === '/' || u.pathname === '/yomix/sync')
    )
      return u.origin + '/yomix/sync'
  } catch {
    /* Show the same guidance for malformed addresses. */
  }
  throw Error('Enter the HTTPS origin of your Yomix relay.')
}

const canonical = (value: unknown) => identifier(value) && encode(decode(value)) === value
const deviceId = async (token: string) =>
  encode(new Uint8Array(await crypto.subtle.digest('SHA-256', text.encode(token))))

// Treat installation data as untrusted, including records read from an older
// app version. Never use unknown objects as identifiers in a relay request.
export function validPair(pair: Pair): boolean {
  try {
    if (
      !pair ||
      pair.quarantined ||
      typeof pair.relay !== 'string' ||
      endpoint(pair.relay) !== pair.relay ||
      !canonical(pair.token) ||
      !canonical(pair.code) ||
      !canonical(pair.device) ||
      (pair.peer !== undefined && (!canonical(pair.peer) || pair.peer === pair.device)) ||
      !(pair.side === 0 || pair.side === 1) ||
      !Number.isSafeInteger(pair.revision) ||
      pair.revision < 0 ||
      (pair.last !== undefined &&
        (!Number.isSafeInteger(pair.last) || pair.last < 0 || pair.last > 8640000000000000))
    )
      return false
    if (
      pair.side === 0
        ? !['creating', 'invite', 'active', 'ended'].includes(pair.stage)
        : !['joining', 'waiting', 'active', 'ended'].includes(pair.stage)
    )
      return false
    if (['waiting', 'active', 'ended'].includes(pair.stage) && !pair.peer) return false
    if (['creating', 'joining'].includes(pair.stage) && pair.peer) return false
    if ((pair.revision || pair.last !== undefined) && !pair.base) return false
    if (pair.base !== undefined) snapshot(pair.base)
    if (pair.initial !== undefined) snapshot(pair.initial)
    if (pair.importedHistory !== undefined && !validImports(pair.importedHistory)) return false
    if (pair.pending !== undefined) {
      const { id, local, seen } = pair.pending
      if (!canonical(id) || (seen !== undefined && (!Number.isSafeInteger(seen) || seen < pair.revision)))
        return false
      snapshot(local)
    }
    return true
  } catch {
    return false
  }
}
async function checkedKeys(pair: Pair) {
  if (!validPair(pair) || pair.device !== (await deviceId(pair.token)))
    throw Error('This pairing is damaged. Forget it on this device and pair again.')
  return keys(pair.code)
}

type Reply = { ticket?: string; peer?: string; revision?: number; payload?: string | null }
export type Post = (url: string, body: Record<string, unknown>) => Promise<Reply>
export class ExpiredPair extends Error {}
export class EndedPair extends Error {}
export function transport(signal?: AbortSignal): Post {
  return async (url, body) => {
    const timeout = AbortSignal.timeout(25000)
    const response = await fetch(url, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    })
    if (response.status === 410) throw new ExpiredPair('This code or pairing has expired or been revoked.')
    if (response.status === 423) throw new EndedPair('The other device disconnected.')
    if (response.status === 425) throw Error('Confirm pairing on the first device before syncing.')
    if (response.status === 409) throw Error('The other device made a change. Retry to include it.')
    if (!response.ok)
      throw Error('The relay couldn’t complete your request. Check its address and permissions.')
    if (Number(response.headers.get('Content-Length')) > 6 * 1024 * 1024)
      throw Error('Relay reply is too large.')
    return response.json()
  }
}

// Checkpoint enrollment locally before contacting the relay. A lost reply must
// be retried with the same credentials, even after a reload.
export async function startPair(
  post: Post,
  address: string,
  invitation?: string,
  local: Learning = empty,
  checkpoint?: (pair: Pair) => Promise<void>,
): Promise<Pair> {
  const relay = endpoint(address)
  const join = invitation !== undefined
  const code = join ? invitation.trim() : encode(random(32))
  if (!canonical(code)) throw Error('Enter the complete pairing code from the first device.')
  const token = encode(random(32))
  const pair: Pair = {
    relay,
    token,
    code,
    device: await deviceId(token),
    side: join ? 1 : 0,
    revision: 0,
    stage: join ? 'joining' : 'creating',
    initial: snapshot(local),
  }
  await checkpoint?.(pair)
  return enroll(post, pair)
}

export async function enroll(post: Post, pair: Pair): Promise<Pair> {
  if (pair.stage !== 'joining' && pair.stage !== 'creating') throw Error('Start pairing again.')
  const join = pair.stage === 'joining'
  const { room, gate } = await checkedKeys(pair)
  const { peer } = await post(pair.relay, { op: join ? 'join' : 'create', room, gate, token: pair.token })
  if (join && (!canonical(peer) || peer === pair.device)) throw Error('No pairing request found.')
  return { ...pair, peer: join ? peer : undefined, stage: join ? 'waiting' : 'invite' }
}

export async function pairing(
  post: Post,
  pair: Pair,
  op: 'check' | 'confirm' | 'disconnect' | 'erase' | 'revoke',
) {
  if (op === 'confirm' && (pair.stage !== 'invite' || !pair.peer || pair.side !== 0))
    throw Error('Check the device before confirming.')
  if ((op === 'check' && pair.stage !== 'invite') || (op === 'revoke' && pair.stage !== 'active'))
    throw Error('The pairing has changed.')
  const { room } = await checkedKeys(pair)
  const { peer } = await post(endpoint(pair.relay), { op, room, token: pair.token, peer: pair.peer })
  if (op === 'check') {
    if (!canonical(peer) || peer === pair.device)
      throw Error('Waiting for the second device to enter the code.')
    return { ...pair, peer }
  }
  if (op === 'confirm') return { ...pair, stage: 'active' as const }
  if (op === 'revoke') return { ...pair, stage: 'ended' as const, pending: undefined }
  return undefined
}

type Commit = (next: Pair, merged?: Learning) => Promise<void>
export async function synchronize(
  post: Post,
  pair: Pair,
  local: LocalLearning,
  commit: Commit,
  choices: Decisions = {},
) {
  if (!pair.peer || (pair.stage !== 'waiting' && pair.stage !== 'active'))
    throw Error('Pair both devices first.')
  const { room, key } = await checkedKeys(pair)
  const imports = pair.importedHistory ?? local.importedHistory
  if (imports && !validImports(imports)) throw Error('Imported history is damaged.')
  const here = snapshot(local)
  const initial = pair.initial === undefined ? undefined : snapshot(pair.initial)
  if (initial) checkHistory(initial.history, here.history)
  if (pair.base) checkHistory(pair.base.history, here.history)
  const address = endpoint(pair.relay)
  const auth = { room, token: pair.token }
  // Always check the grant and revision before sending any queued changes.
  const { revision, payload, ticket } = await post(address, { op: 'read', ...auth })
  if (
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < (pair.pending?.seen ?? pair.revision) ||
    revision < 0 ||
    !identifier(ticket)
  )
    throw Error('The relay returned an older or invalid version.')
  const remote = await open(key, room, revision, payload)
  const acknowledged = pair.pending && remote.applied[pair.side] === pair.pending.id
  const base = acknowledged ? pair.pending!.local : (pair.base ?? empty)
  const peerHasWritten = !!remote.applied[1 - pair.side]
  let mergeBase = base
  if (pair.last === undefined && !acknowledged && peerHasWritten) {
    const { common, conflict } = startingHistory(
      initial?.history ?? here.history,
      remote.initial?.history ?? remote.data.history,
      'history:' + pair.device + ':' + revision,
      choices,
    )
    if (conflict) return [conflict]
    const shared =
      initial && remote.initial && !pendingCount(base)
        ? startingBase(initial, remote.initial, here, remote.data)
        : base
    mergeBase = { ...shared, history: { ...base.history, ...common } }
  }
  if (imports) {
    const resolved = resolveImports(
      imports,
      mergeBase,
      here,
      remote.data,
      pair.device + ':' + revision,
      choices,
    )
    if (resolved.conflict) return [resolved.conflict]
    mergeBase = resolved.base
  }
  const { data, conflicts } = mergeChanges(mergeBase, here, remote.data, choices)
  if (conflicts.length) return conflicts
  let next = revision
  const removedAtStart =
    initial &&
    (initial.wishlist.length ||
      Object.keys(initial.saved).length ||
      Object.keys(initial.easy).length ||
      Object.keys(initial.collections ?? {}).length)
  if (pendingCount(data, remote.data) || (!revision && removedAtStart)) {
    const id = encode(random(32))
    remote.applied[pair.side] = id
    // Retain the first writer's starting counts until the peer contributes.
    // Updated counts alone cannot distinguish a shared backup from new edits.
    const starting = peerHasWritten ? undefined : (remote.initial ?? startingRecords(initial ?? empty))
    const payload = await seal(key, room, revision + 1, { applied: remote.applied, data, initial: starting })
    if (payload.length > 6 * 1024 * 1024 - 512) throw Error('The shared records exceed the relay limit.')
    // Write-ahead marker first. If the relay commits but its reply is lost,
    // the next read sees this ID and adds only subsequent local increments.
    await commit({
      ...pair,
      base,
      pending: { id, local: here, seen: revision },
      ...(acknowledged ? { initial: empty } : {}),
    })
    const response = await post(address, { op: 'write', ...auth, revision, payload, ticket })
    next++
    if (response.revision !== next) throw Error('The relay did not acknowledge this version.')
  }
  await commit(
    {
      ...pair,
      base: data,
      stage: 'active',
      revision: next,
      pending: undefined,
      initial: undefined,
      importedHistory: undefined,
      last: Date.now(),
    },
    data,
  )
  return []
}
