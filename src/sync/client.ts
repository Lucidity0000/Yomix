import type { Learning } from '../types'
import { empty, mergeChanges, pendingCount, snapshot, type Decisions, type Pair } from './model'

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
type Wire = { applied: [string, string]; data: Learning }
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
    const { data, applied } = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(clear))
    if (
      !Array.isArray(applied) ||
      applied.length !== 2 ||
      !applied.every((id) => id === '' || identifier(id))
    )
      throw Error()
    return { applied: [applied[0], applied[1]], data: snapshot(data) }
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

// Neither onboarding operation has access to learning records. Authentication
// tokens are distinct from the code and sent only to the chosen HTTPS origin.
export async function startPair(post: Post, address: string, invitation?: string): Promise<Pair> {
  const relay = endpoint(address)
  const join = invitation !== undefined
  const code = join ? invitation.trim() : encode(random(32))
  const { room, gate } = await keys(code)
  const token = encode(random(32))
  const device = encode(new Uint8Array(await crypto.subtle.digest('SHA-256', text.encode(token))))
  const { peer } = await post(relay, { op: join ? 'join' : 'create', room, gate, token })
  if (join && !identifier(peer)) throw Error('No pairing request found.')
  return {
    relay,
    token,
    device,
    code,
    side: join ? 1 : 0,
    peer: join ? peer : undefined,
    revision: 0,
    stage: join ? 'waiting' : 'invite',
  }
}

export async function pairing(
  post: Post,
  pair: Pair,
  op: 'check' | 'confirm' | 'disconnect' | 'erase' | 'revoke',
) {
  if (op === 'confirm' && (pair.stage !== 'invite' || !pair.peer || pair.side !== 0))
    throw Error('Check the device before confirming.')
  const { room } = await keys(pair.code)
  const { peer } = await post(endpoint(pair.relay), { op, room, token: pair.token, peer: pair.peer })
  if (op === 'check') {
    if (!identifier(peer)) throw Error('Waiting for the second device to enter the code.')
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
  local: Learning,
  commit: Commit,
  choices: Decisions = {},
) {
  if (!pair.peer || (pair.stage !== 'waiting' && pair.stage !== 'active'))
    throw Error('Pair both devices first.')
  const { room, key } = await keys(pair.code)
  const address = endpoint(pair.relay)
  const auth = { room, token: pair.token }
  // Always check the grant and revision before sending any queued changes.
  const { revision, payload, ticket } = await post(address, { op: 'read', ...auth })
  if (
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < pair.revision ||
    revision < 0 ||
    !identifier(ticket)
  )
    throw Error('The relay returned an older or invalid version.')
  const remote = await open(key, room, revision, payload)
  const base =
    pair.pending && remote.applied[pair.side] === pair.pending.id ? pair.pending.local : (pair.base ?? empty)
  const here = snapshot(local)
  const { data, conflicts } = mergeChanges(base, here, remote.data, choices)
  if (conflicts.length) return conflicts
  let next = revision
  if (pendingCount(data, remote.data)) {
    const id = encode(random(32))
    remote.applied[pair.side] = id
    const payload = await seal(key, room, revision + 1, { applied: remote.applied, data })
    // Write-ahead marker first. If the relay commits but its reply is lost,
    // the next read sees this ID and adds only subsequent local increments.
    await commit({ ...pair, base, pending: { id, local: here } })
    const response = await post(address, { op: 'write', ...auth, revision, payload, ticket })
    next++
    if (response.revision !== next) throw Error('The relay did not acknowledge this version.')
  }
  await commit(
    { ...pair, base: data, stage: 'active', revision: next, pending: undefined, last: Date.now() },
    data,
  )
  return []
}
