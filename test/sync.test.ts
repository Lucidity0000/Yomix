import assert from 'node:assert/strict'
import test from 'node:test'
import { initialState, type Learning } from '../src/types'
import {
  empty,
  snapshot,
  pendingCount,
  startingRecords,
  checkedRecords,
  type Pair,
  type Decisions,
} from '../src/sync/model'
import { enroll, pairing, startPair, synchronize, validPair, type Post } from '../src/sync/client'
import { lookup } from '../src/lookup'
import { decodeBackup, encodeBackup, mergeBackup, importForDevice } from '../src/vocabularyTransfer'
import { saveForm, unsave } from '../src/phrasebook'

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
async function pairDevices(post: Post, left = structuredClone(empty), right = structuredClone(empty)) {
  const first = await startPair(post, address, undefined, left)
  const second = await startPair(post, address, first.code, right)
  const request = await pairing(post, first, 'check')
  assert.equal(request?.peer, second.device)
  assert.equal(second.peer, first.device)
  const paired = await pairing(post, request!, 'confirm')
  return [new Device(paired!, post, left), new Device(second, post, right)] as const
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

test('Identical backups count once, even if both readers add events before their first sync', async (t) => {
  const { post } = fixture(t)
  const before = learning()
  before.history[key].reviews = 2
  const [a, b] = await pairDevices(post, structuredClone(before), structuredClone(before))
  a.explain(7890)
  b.explain(7890)
  a.data.history[key].reviews!++
  b.data.history[key].reviews!++
  await a.sync()
  a.explain(7988)
  await a.sync()
  await b.sync()
  await a.sync()
  assert.deepEqual(a.data, b.data)
  assert.equal(a.data.history[key].count, 4)
  assert.equal(a.data.history[key].posts, 4)
  assert.equal(a.data.history[key].reviews, 4)
  assert.equal(a.pair.initial, undefined)
  assert.equal(b.pair.initial, undefined)
})

test('Ambiguous earlier history waits for a choice and keeps both devices’ new events', async (t) => {
  const { post } = fixture(t)
  for (const choice of ['local', 'remote'] as const) {
    const copy = learning()
    copy.history[key] = lookup(copy.history[key], true, 2000)
    const [a, b] = await pairDevices(post, learning(), copy)
    a.explain(3000)
    b.explain(4000)
    await a.sync()
    const before = structuredClone(b.data)
    const [decision] = await b.sync()
    assert.ok(decision.overlap)
    assert.deepEqual(before, b.data)
    assert.equal(b.pair.last, undefined)
    a.explain(5000)
    await a.sync()
    const [fresh] = await b.sync(post, { [decision.key]: choice })
    assert.notEqual(decision.key, fresh.key)
    assert.deepEqual(await b.sync(post, { [fresh.key]: choice }), [])
    await a.sync()
    assert.deepEqual(a.data, b.data)
    assert.equal(a.data.history[key].count, choice === 'local' ? 5 : 6)
  }
})

test('A lost first-merge reply never reapplies shared history or a later local lookup', async (t) => {
  const { post } = fixture(t)
  const [a, b] = await pairDevices(post, learning(), learning())
  a.explain(2000)
  b.explain(3000)
  await a.sync()
  await assert.rejects(
    b.sync(async (url, body) => {
      const result = await post(url, body)
      if (body.op === 'write') throw Error('Lost after merging')
      return result
    }),
    /Lost after merging/,
  )
  b.explain(4000)
  await assert.rejects(
    b.sync(async (url, body) => {
      if (body.op === 'write') throw Error('Lost before sending')
      return post(url, body)
    }),
    /Lost before sending/,
  )
  await b.sync()
  await a.sync()
  assert.equal(a.data.history[key].count, 4)
  assert.deepEqual(a.data, b.data)
})

test('A failed local pairing checkpoint makes no request, and lost registration replies can be retried', async (t) => {
  const { post, messages } = fixture(t)
  await assert.rejects(
    startPair(post, address, undefined, learning(), async () => {
      throw Error('Quota exceeded')
    }),
    /Quota/,
  )
  assert.equal(messages.length, 0)
  const enrollAfterLoss = async (code?: string) => {
    let saved: Pair | undefined
    await assert.rejects(
      startPair(
        async (url, body) => {
          await post(url, body)
          throw Error('Enrollment interrupted')
        },
        address,
        code,
        learning(),
        async (pair) => {
          saved = structuredClone(pair)
        },
      ),
      /interrupted/,
    )
    return enroll(post, saved!)
  }
  const owner = await enrollAfterLoss()
  const guest = await enrollAfterLoss(owner.code)
  assert.equal(guest.peer, owner.device)
  assert.equal((await pairing(post, owner, 'check'))?.peer, guest.device)
  assert.equal(messages.filter((m) => m.op === 'write').length, 0)
})

test('Invalid stored pairing fields and quarantined records block every sync request', async (t) => {
  const { post, messages } = fixture(t)
  const [a] = await pairDevices(post)
  const count = messages.length
  for (const bad of [
    { stage: 'unknown' },
    { side: 7 },
    { peer: 8 },
    { device: [] },
    { code: 'wrong' },
    { token: { text: 'source' } },
    { relay: 'http://relay.example.org' },
    { base: { history: null } },
    { initial: { unknown: {} } },
    { importedHistory: null },
    { importedHistory: { unknown: [] } },
    {
      importedHistory: {
        train: [
          [
            [2, 1, 0],
            [1, 1, 0],
          ],
        ],
      },
    },
    { pending: null },
    { revision: -1 },
    { revision: 7, base: undefined },
    { last: 'January' },
    { quarantined: true },
  ]) {
    const damaged = { ...a.pair, ...bad } as Pair
    assert.equal(validPair(damaged), false, JSON.stringify(bad))
    await assert.rejects(synchronize(post, damaged, a.data, async () => assert.fail()))
    await assert.rejects(pairing(post, damaged, 'erase'))
  }
  assert.equal(messages.length, count)
})

test('Disconnect never implicitly erases a retained snapshot or lets retired pairing requests recreate it', async (t) => {
  const { post, messages } = fixture(t)
  const [a, b] = await pairDevices(post)
  const create = messages[0]
  a.data = learning()
  await a.sync()
  await pairing(post, b.pair, 'disconnect')
  await assert.rejects(pairing(post, a.pair, 'disconnect'), { cause: 423 })
  await pairing(post, a.pair, 'erase')
  await assert.rejects(post(address + '/yomix/sync', create), { cause: 410 })
})

test('Removing shared marks or collections before the first sync wins in either sync order', async (t) => {
  const { post } = fixture(t)
  for (const first of [0, 1]) {
    const [a, b] = await pairDevices(post, learning(), learning())
    delete a.data.easy[key]
    delete a.data.collections!.trip
    const order = first ? [a, b] : [b, a]
    await order[0].sync()
    await order[1].sync()
    await order[0].sync()
    assert.deepEqual(a.data, b.data)
    assert.deepEqual(a.data.easy, {})
    assert.deepEqual(a.data.collections, {})
    assert.deepEqual(a.data.history, learning().history)
  }
})

test('An empty first update can still carry a restoration without reviving old data', async (t) => {
  const { post } = fixture(t)
  const original = { ...empty, easy: { [key]: mark } }
  const [a, b] = await pairDevices(post, structuredClone(original), structuredClone(original))
  delete a.data.easy[key]
  await a.sync()
  await b.sync()
  assert.deepEqual(b.data.easy, {})
})

test('An older relay snapshot is rejected even after a failed first upload', async (t) => {
  const { post } = fixture(t)
  const [a, b] = await pairDevices(post)
  a.explain(111)
  await a.sync()
  b.explain(112)
  await assert.rejects(
    b.sync(async (url, body) => {
      if (body.op === 'write') throw Error('Upload failed')
      return post(url, body)
    }),
    /Upload failed/,
  )
  await assert.rejects(
    b.sync(async (url, body) => ({ ...(await post(url, body)), revision: 0, payload: null })),
    /older/,
  )
  await b.sync()
  assert.equal(b.data.history[key].count, 2)
})

test('Removing a bookmark conflicts with new memberships or forms in either sync order', async (t) => {
  const { post } = fixture(t)
  for (const first of ['remove', 'edit']) {
    for (const keep of [false, true]) {
      const original = learning()
      original.collections!.daily = { name: 'Daily', ids: [] }
      const [a, b] = await pairDevices(post, original, structuredClone(original))
      await a.sync()
      await b.sync()
      Object.assign(a.data, unsave(a.data, key))
      // Only the membership changes, followed by a new form while the
      // question is visible. The old answer cannot resolve the new edit.
      Object.assign(b.data, saveForm(b.data, { id: key, ja: mark.ja }, 'daily'))
      const [writer, reader] = first === 'remove' ? [a, b] : [b, a]
      assert.deepEqual(await writer.sync(), [])
      const [stale] = await reader.sync()
      assert.match(stale.local + stale.remote, /Daily/)
      Object.assign(b.data, saveForm(b.data, { id: key, ja: '間に合う' }))
      if (writer === b) await b.sync()
      const [fresh] = await reader.sync(post, { [stale.key]: 'remote' })
      assert.notEqual(fresh.key, stale.key)
      assert.match(fresh.local + fresh.remote, /間に合う/)
      const choice = keep === (reader === b) ? 'local' : 'remote'
      assert.deepEqual(await reader.sync(post, { [fresh.key]: choice }), [])
      assert.deepEqual(await writer.sync(), [])
      assert.deepEqual(a.data, b.data)
      assert.deepEqual(a.data.forms?.[key], keep ? [mark.ja, '間に合う'] : undefined)
      for (const group of Object.values(a.data.collections!)) assert.deepEqual(group.ids, keep ? [key] : [])
    }
  }
})

test('A form-only edit and disjoint form removals cannot silently lose all saved forms', async (t) => {
  const { post } = fixture(t)
  const [a, b] = await pairDevices(post, learning(), learning())
  await a.sync()
  await b.sync()
  Object.assign(a.data, unsave(a.data, key))
  Object.assign(b.data, saveForm(b.data, { id: key, ja: '間に合う' }))
  await a.sync()
  const [conflict] = await b.sync()
  assert.equal(conflict.remote, 'Remove')
  await b.sync(post, { [conflict.key]: 'local' })
  await a.sync()
  assert.deepEqual(a.data.forms?.[key], [mark.ja, '間に合う'])
  assert.deepEqual(a.data.collections!.trip.ids, [key])
  a.data.forms![key] = [mark.ja]
  b.data.forms![key] = ['間に合う']
  await a.sync()
  const [forms] = await b.sync()
  await b.sync(post, { [forms.key]: 'remote' })
  assert.deepEqual(b.data.forms?.[key], [mark.ja])
})

test('An imported lookup requires a choice even before the source device uploads', async (t) => {
  const { post } = fixture(t)
  const [a, b] = await pairDevices(post, learning(), learning())
  await a.sync()
  await b.sync()
  a.explain(2000)
  b.data = mergeBackup(b.data, decodeBackup(encodeBackup(a.data)))
  const [early] = await b.sync()
  assert.ok(early.imported)
  await assert.rejects(b.sync(post, { [early.key]: 'local' }), /Sync the device/)
  await a.sync()
  const [fresh] = await b.sync(post, { [early.key]: 'local' })
  assert.notEqual(fresh.key, early.key)
  assert.deepEqual(await b.sync(post, { [fresh.key]: 'local' }), [])
  await a.sync()
  assert.deepEqual(a.data, b.data)
  assert.equal(a.data.history[key].count, 2)
})

test('Paired import tracks only imported increases, survives reload and a lost acknowledgement', async (t) => {
  const { post } = fixture(t)
  for (const choice of ['local', 'remote'] as const) {
    const [a, b] = await pairDevices(post, learning(), learning())
    await a.sync()
    await b.sync()
    a.explain(2000)
    a.explain(3000)
    a.data.history[key].reviews = 1
    b.explain(2000)
    const patch = importForDevice({ ...initialState, ...b.data, sync: b.pair }, a.data)
    b.pair = JSON.parse(JSON.stringify(patch.sync))
    b.data = snapshot({ ...b.data, ...patch })
    assert.ok(b.pair.importedHistory)
    assert.ok(!encodeBackup({ ...b.data, ...patch }).includes('importedHistory'))
    b.explain(4000)
    await a.sync()
    const [conflict] = await b.sync()
    assert.ok(conflict.imported)
    await assert.rejects(
      b.sync(
        async (url, body) => {
          const result = await post(url, body)
          if (body.op === 'write') throw Error('Reply lost')
          return result
        },
        { [conflict.key]: choice },
      ),
      /Reply lost/,
    )
    b.explain(5000)
    assert.deepEqual(await b.sync(), [])
    assert.equal(b.pair.importedHistory, undefined)
    await a.sync()
    assert.deepEqual(a.data, b.data)
    assert.equal(a.data.history[key].count, choice === 'local' ? 6 : 7)
    assert.equal(a.data.history[key].reviews, choice === 'local' ? 1 : 2)
  }
})

test('Removing a shared wishlist term before first sync works without sending the deleted text', async (t) => {
  const { post } = fixture(t)
  const start = { ...empty, wishlist: ['deleted term'] }
  assert.ok(!JSON.stringify(startingRecords(start)).includes('deleted term'))
  assert.equal(checkedRecords({ history: {}, saved: {}, easy: {}, groups: [] }).wishlistHash, undefined)
  for (const first of [0, 1]) {
    const [a, b] = await pairDevices(post, structuredClone(start), structuredClone(start))
    a.data.wishlist = []
    b.data.wishlist.push('new term')
    const [one, two] = first ? [a, b] : [b, a]
    await one.sync()
    await two.sync()
    await one.sync()
    assert.deepEqual(a.data.wishlist, ['new term'])
    assert.deepEqual(a.data, b.data)
  }
})
