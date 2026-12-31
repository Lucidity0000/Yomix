import assert from 'node:assert/strict'
import test from 'node:test'
import { initialState, type Learning } from '../src/types'
import { empty, snapshot, pendingCount, type Pair, type Decisions } from '../src/sync/model'
import { pairing, startPair, synchronize, type Post } from '../src/sync/client'
import { lookup } from '../src/lookup'
import { encodeBackup } from '../src/vocabularyTransfer'

const relayModule = '../scripts/sync-relay.mjs'
const { createRelay } = await import(relayModule)
const address = 'https://relay.example.org'
const key = 'in-time'
const mark = { date: 1234, ja: '間に合った' }
const learning = (): Learning => ({
  saved: { [key]: 1234 },
  history: { [key]: lookup(undefined, true, 1234) },
  wishlist: ['旅する'],
  easy: { [key]: mark },
  collections: { trip: { name: 'Travel', ids: [key] } },
  forms: { [key]: [mark.ja] },
})
class Device {
  constructor(
    public pair: Pair,
    public post: Post,
    public data = structuredClone(empty),
  ) {}
  async sync(request = this.post, choices?: Decisions) {
    return synchronize(
      request,
      this.pair,
      this.data,
      async (next, received) => {
        // Model an actual storage boundary. Mutating local learning must never
        // inadvertently mutate the stored merge base.
        this.pair = structuredClone(next)
        if (received) this.data = structuredClone(received)
      },
      choices,
    )
  }
  explain(at: number) {
    this.data.history[key] = lookup(this.data.history[key], true, at)
  }
}
function fixture(t: { after: (fn: () => void) => void }) {
  const server = createRelay()
  t.after(() => server.close())
  const messages: Record<string, unknown>[] = []
  const post: Post = async (url, body) => {
    assert.equal(url, address + '/yomix/sync')
    messages.push(body)
    return server.request(body)
  }
  return { post, messages }
}
async function pairDevices(post: Post) {
  const first = await startPair(post, address)
  const second = await startPair(post, address, first.code)
  const request = await pairing(post, first, 'check')
  assert.equal(request?.peer, second.device)
  assert.equal(second.peer, first.device)
  const paired = await pairing(post, request!, 'confirm')
  return [new Device(paired!, post), new Device(second, post)] as const
}

test('No upload until both devices confirm and explicitly sync. Secrets and device data stay local.', async (t) => {
  const { messages, post } = fixture(t)
  await assert.rejects(() => startPair(post, 'http://example.org'))
  await assert.rejects(() => startPair(post, 'https://name:pwd@example.org/'))
  await assert.rejects(() => startPair(post, address, 'bad code'))
  assert.equal(messages.length, 0)
  const owner = await startPair(post, address)
  const guest = new Device(await startPair(post, address, owner.code), post, learning())
  await assert.rejects(guest.sync(), { cause: 425 })
  await assert.rejects(startPair(post, address, owner.code), { cause: 410 })
  const ready = await pairing(post, owner, 'check')
  await pairing(post, ready!, 'confirm')
  assert.ok(!messages.some((m) => 'payload' in m))
  const data = {
    ...initialState,
    ...guest.data,
    site: 'https://example.org/article',
    book: 'private page',
    credentials: 'provider key',
    sync: owner,
  }
  assert.deepEqual(snapshot(data), learning())
  assert.ok(!encodeBackup(data).includes(owner.code))
  guest.data = data
  await guest.sync()
  const last = messages.at(-1)!
  assert.deepEqual(Object.keys(last).sort(), ['op', 'payload', 'revision', 'room', 'ticket', 'token'])
  for (const privateValue of [
    'Travel',
    '旅する',
    mark.ja,
    data.site,
    data.book,
    data.credentials,
    owner.code,
  ])
    assert.ok(!JSON.stringify(messages).includes(privateValue))
})

test('Restore, membership deletion and independent offline lookups converge across repeat syncs', async (t) => {
  const { post } = fixture(t)
  const [windows, android] = await pairDevices(post)
  windows.data = learning()
  await windows.sync()
  await android.sync()
  assert.deepEqual(android.data, learning())
  delete android.data.easy[key]
  delete android.data.collections!.trip
  android.explain(2000)
  windows.explain(2500)
  await android.sync()
  await windows.sync()
  await android.sync()
  await windows.sync()
  assert.deepEqual(windows.data, android.data)
  assert.deepEqual(windows.data.easy, {})
  assert.deepEqual(windows.data.collections, {})
  assert.equal(windows.data.history[key].count, 3)
  assert.equal(windows.data.history[key].posts, 3)
  assert.equal(windows.data.history[key].last, 2500)
  assert.deepEqual(windows.data.forms, { [key]: [mark.ja] })
  assert.equal(pendingCount(windows.data, windows.pair.base), 0)
  assert.equal(windows.pair.revision, 3)
})

test('Lost write acknowledgements, later edits and another writer preserve exactly one event per lookup', async (t) => {
  const { post } = fixture(t)
  const [a, b] = await pairDevices(post)
  a.explain(101)
  await assert.rejects(
    a.sync(async (url, body) => {
      const response = await post(url, body)
      if (body.op === 'write') throw Error('Reply lost')
      return response
    }),
    /Reply lost/,
  )
  assert.ok(a.pair.pending)
  b.explain(102)
  await b.sync()
  a.explain(103)
  await a.sync()
  await b.sync()
  assert.equal(b.data.history[key].count, 3)
  assert.equal(a.pair.pending, undefined)
  assert.deepEqual(a.data, b.data)
})

test('Concurrent writes require retry. Integrity and revision checks prevent partial merges.', async (t) => {
  const { post } = fixture(t)
  const [a, b] = await pairDevices(post)
  a.explain(1001)
  b.explain(1002)
  await assert.rejects(
    a.sync(async (url, body) => {
      if (body.op === 'write') await b.sync()
      return post(url, body)
    }),
    { cause: 409 },
  )
  assert.equal(a.data.history[key].count, 1)
  await a.sync()
  assert.equal(a.data.history[key].count, 2)
  const old = structuredClone(b.data)
  await assert.rejects(
    b.sync(async (url, body) => ({ ...(await post(url, body)), payload: 'corrupt' })),
    /verify/,
  )
  await assert.rejects(
    b.sync(async () => ({ revision: 0, payload: null })),
    /older/,
  )
  assert.deepEqual(b.data, old)
  await b.sync()
  assert.deepEqual(a.data, b.data)
})

test('Incompatible renames need explicit resolution. Concurrent independent additions survive.', async (t) => {
  const { post } = fixture(t)
  const [a, b] = await pairDevices(post)
  a.data = learning()
  await a.sync()
  await b.sync()
  a.data.collections!.trip.name = 'Trips'
  b.data.collections!.trip.name = 'Japan'
  b.data.forms![key].push('間に合う')
  a.data.wishlist.push('電車')
  b.data.wishlist.push('友達')
  await a.sync()
  const prior = structuredClone(b.data)
  const [conflict] = await b.sync()
  assert.equal(conflict.local, 'Japan')
  assert.equal(conflict.remote, 'Trips')
  assert.deepEqual(b.data, prior)
  await b.sync(post, { [conflict.key]: 'local' })
  await a.sync()
  assert.equal(a.data.collections!.trip.name, 'Japan')
  assert.deepEqual(a.data.wishlist, ['旅する', '電車', '友達'])
  assert.deepEqual(a.data.forms![key], ['間に合った', '間に合う'])
})

test('Revocation and disconnect invalidate access. Erasure rejects stale writes and old offline queues.', async (t) => {
  const { post, messages } = fixture(t)
  const [a, b] = await pairDevices(post)
  a.data = learning()
  await a.sync()
  const write = messages.at(-1)!
  b.explain(2000)
  await pairing(post, a.pair, 'erase')
  await assert.rejects(b.sync(), { cause: 410 })
  assert.equal(messages.at(-1)?.op, 'read')
  await assert.rejects(post(address + '/yomix/sync', write), { cause: 410 })
  assert.deepEqual(a.data, learning())
  assert.equal(b.data.history[key].count, 1)
  const [c, d] = await pairDevices(post)
  await pairing(post, c.pair, 'revoke')
  await assert.rejects(d.sync(), { cause: 410 })
  await pairing(post, c.pair, 'erase')
  const [e, f] = await pairDevices(post)
  await pairing(post, f.pair, 'disconnect')
  await assert.rejects(f.sync(), { cause: 410 })
  await assert.rejects(e.sync(), { cause: 423 })
  await pairing(post, e.pair, 'erase')
})

test('Failed local writes preserve learning data before and after a relay acknowledgement', async (t) => {
  const { post, messages } = fixture(t)
  const [a, b] = await pairDevices(post)
  a.explain(111)
  b.explain(222)
  await b.sync()
  const local = structuredClone(a.data)
  await assert.rejects(
    synchronize(post, a.pair, a.data, async () => {
      throw Error('No space')
    }),
    /No space/,
  )
  assert.equal(messages.at(-1)?.op, 'read')
  assert.deepEqual(a.data, local)
  await assert.rejects(
    synchronize(post, a.pair, a.data, async (next, records) => {
      if (records) throw Error('No space after upload')
      a.pair = next
    }),
    /No space after upload/,
  )
  assert.deepEqual(a.data, local)
  await a.sync()
  assert.equal(a.data.history[key].count, 2)
  await b.sync()
  assert.deepEqual(a.data, b.data)
})

test('Collection deletion and a concurrent edit show both choices. Replayed decisions are scoped to the values.', async (t) => {
  const { post } = fixture(t)
  const [a, b] = await pairDevices(post)
  a.data = learning()
  await a.sync()
  await b.sync()
  delete a.data.collections!.trip
  b.data.collections!.trip.name = 'Holiday'
  await a.sync()
  const [conflict] = await b.sync()
  assert.equal(conflict.remote, 'Delete')
  b.data.collections!.trip.name = 'Vacation'
  const [newConflict] = await b.sync(post, { [conflict.key]: 'remote' })
  assert.notEqual(conflict.key, newConflict.key)
  assert.deepEqual(b.data.collections!.trip.ids, [key])
  await b.sync(post, { [newConflict.key]: 'remote' })
  assert.deepEqual(b.data.collections, {})
  assert.deepEqual(b.data.history, learning().history)
  assert.deepEqual(b.data.saved, learning().saved)
})

test('A timed-out upload cannot arrive after a retry has replaced its local marker', async (t) => {
  const { post } = fixture(t)
  const [a, b] = await pairDevices(post)
  a.explain(1000)
  let delayed: Record<string, unknown> | undefined
  await assert.rejects(
    a.sync(async (url, body) => {
      if (body.op === 'write') {
        delayed = body
        throw Error('Timeout')
      }
      return post(url, body)
    }),
    /Timeout/,
  )
  a.explain(1001)
  await a.sync(async (url, body) => {
    if (body.op === 'write') await assert.rejects(post(url, delayed!), { cause: 409 })
    return post(url, body)
  })
  await b.sync()
  assert.equal(b.data.history[key].count, 2)
})
