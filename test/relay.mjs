// Exercise the same HTTP endpoint as the optional private deployment. Only the
// local transport adapter uses HTTP. Clients must still validate an HTTPS origin.
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRelay, httpRelay } from '../scripts/sync-relay.mjs'
import { pairing, startPair, synchronize } from '../src/sync/client.ts'
import { empty } from '../src/sync/model.ts'
import { lookup } from '../src/lookup.ts'

const desktop = 'https://yomu.local'
const phone = 'https://appassets.androidplatform.net'
const address = 'https://relay.example.org'
const path = '/yomix/sync'
const temp = await mkdtemp(join(tmpdir(), 'yomix-relay-'))
const database = join(temp, 'local.sqlite')
let relay, server, endpoint
async function stop() {
  if (server?.listening) {
    const closed = once(server, 'close')
    server.close()
    await closed
  }
  relay?.close()
  relay = undefined
}
async function restart() {
  await stop()
  relay = createRelay(database)
  server = httpRelay(relay, [desktop, phone])
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  endpoint = 'http://127.0.0.1:' + server.address().port + path
}
const post = (origin) => async (url, body) => {
  assert.equal(url, address + path)
  const data = JSON.stringify(body)
  assert.ok(!data.includes('"Travel"') && !data.includes('"train"'))
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: data,
  })
  assert.equal(response.headers.get('access-control-allow-origin'), origin)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  if (!response.ok) throw Error('HTTP ' + response.status)
  return response.json()
}
try {
  await restart()
  for (const origin of [desktop, phone]) {
    const response = await fetch(endpoint, { method: 'OPTIONS', headers: { Origin: origin } })
    assert.equal(response.status, 204)
    assert.equal(response.headers.get('access-control-allow-origin'), origin)
  }
  assert.equal(
    (await fetch(endpoint, { method: 'OPTIONS', headers: { Origin: 'https://unapproved.example.org' } }))
      .status,
    403,
  )
  const a = post(desktop),
    b = post(phone)
  let owner = await startPair(a, address)
  let guest = await startPair(b, address, owner.code)
  owner = await pairing(a, await pairing(a, owner, 'check'), 'confirm')
  const saved = {
    ...empty,
    saved: { train: 8 },
    collections: { trip: { name: 'Travel', ids: ['train'] } },
    history: { train: lookup(undefined, true, 5) },
  }
  await synchronize(a, owner, saved, async (next) => {
    owner = next
  })
  await restart()
  let received
  await synchronize(b, guest, empty, async (next, learning) => {
    guest = next
    received = learning
  })
  assert.deepEqual(received, saved)
  await pairing(a, owner, 'erase')
  await restart()
  await assert.rejects(
    () => synchronize(b, guest, received, async () => assert.fail('An erased room cannot commit')),
    /HTTP 410/,
  )
  console.log(
    'PASS — local relay HTTP, both allowed origins, cross-device SQLite persistence and erase across restarts',
  )
} finally {
  await stop()
  await rm(temp, { recursive: true, force: true })
}
