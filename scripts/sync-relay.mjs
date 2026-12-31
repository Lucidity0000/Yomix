// Optional two-device relay. Run behind HTTPS, see SYNC.md. There is no
// directory, public retrieval endpoint or create-on-write operation.
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'

const limit = 6 * 1024 * 1024
const digest = (token) => createHash('sha256').update(token).digest('base64url')
const identifier = (s) => typeof s === 'string' && /^[\w-]{43}$/.test(s)
const reject = (status) => {
  throw new Error('Relay rejected request', { cause: status })
}

export function createRelay(file = ':memory:', capacity = 16) {
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA secure_delete = ON;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY, owner TEXT, guest TEXT, invite TEXT,
      stage TEXT NOT NULL, expires INTEGER, rev INTEGER NOT NULL DEFAULT 0, payload TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS retired (id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE IF NOT EXISTS attempts (
      id TEXT REFERENCES rooms(id) ON DELETE CASCADE, device TEXT, ticket TEXT,
      PRIMARY KEY(id, device)
    ) STRICT;
  `)
  const run = (sql, ...params) => db.prepare(sql).run(...params)
  function handle({ room, token, op, gate, peer, revision, payload, ticket }) {
    if (!identifier(room) || !identifier(token)) reject(400)
    const auth = digest(token)
    const now = Date.now()
    run('DELETE FROM rooms WHERE expires < ?', now)
    const row = db.prepare('SELECT * FROM rooms WHERE id=?').get(room)
    if (op === 'create') {
      if (!identifier(gate)) reject(400)
      if (row?.stage === 'open' && auth === row.owner && digest(gate) === row.invite) return {}
      if (db.prepare('SELECT 1 FROM retired WHERE id=?').get(room)) reject(410)
      if (row) reject(409)
      if (db.prepare('SELECT count(*) AS n FROM rooms').get().n >= capacity) reject(429)
      run(
        "INSERT INTO rooms(id,owner,invite,stage,expires) VALUES(?,?,?,'open',?)",
        room,
        auth,
        digest(gate),
        now + 900000,
      )
      return {}
    }
    // Missing and revoked rooms are terminal. Old queued writes cannot
    // recreate an erased room or restore an earlier pairing.
    if (!row) reject(410)
    if (op === 'join') {
      if ((row.stage === 'waiting' || row.stage === 'active') && auth === row.guest)
        return { peer: row.owner }
      if (row.stage !== 'open' || !identifier(gate) || digest(gate) !== row.invite || auth === row.owner)
        reject(410)
      run("UPDATE rooms SET guest=?, invite=NULL, stage='waiting' WHERE id=?", auth, room)
      return { peer: row.owner }
    }
    const owner = auth === row.owner
    if (!owner && auth !== row.guest) reject(410)
    if (op === 'erase' || (op === 'disconnect' && (row.stage === 'open' || row.stage === 'waiting'))) {
      // No credentials or learning records remain. A delayed enrollment
      // request for the retired ID cannot recreate this pairing.
      run('INSERT OR IGNORE INTO retired VALUES(?)', room)
      run('DELETE FROM rooms WHERE id=?', room)
      return {}
    }
    if (row.stage === 'ended') reject(423)
    if (op === 'disconnect' || op === 'revoke') {
      if (row.stage !== 'active') reject(425)
      run('DELETE FROM attempts WHERE id=?', room)
      const removeOwner = op === 'disconnect' ? owner : !owner
      run(`UPDATE rooms SET ${removeOwner ? 'owner' : 'guest'}=NULL, stage='ended' WHERE id=?`, room)
      return {}
    }
    if (op === 'check' && owner) return { peer: row.guest }
    if (op === 'confirm' && owner && identifier(peer) && peer === row.guest) {
      run("UPDATE rooms SET stage='active', expires=NULL WHERE id=?", room)
      return {}
    }
    if (row.stage !== 'active') reject(425)
    if (op === 'read') {
      // A previous upload may still be in flight after the client timed out.
      // Invalidate that device's old attempt before it replaces its local marker.
      const fresh = randomBytes(32).toString('base64url')
      run('INSERT OR REPLACE INTO attempts VALUES(?,?,?)', room, auth, fresh)
      return { revision: row.rev, payload: row.payload, ticket: fresh }
    }
    if (
      op !== 'write' ||
      typeof payload !== 'string' ||
      payload.length < 40 ||
      payload.length > limit - 512 ||
      !/^[\w-]+$/.test(payload)
    )
      reject(400)
    if (
      revision !== row.rev ||
      !identifier(ticket) ||
      !run('DELETE FROM attempts WHERE id=? AND device=? AND ticket=?', room, auth, ticket).changes
    )
      reject(409)
    run('UPDATE rooms SET payload=?, rev=rev+1 WHERE id=?', payload, room)
    return { revision: row.rev + 1 }
  }
  return {
    request(body) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const result = handle(body)
        db.exec('COMMIT')
        return result
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    close() {
      db.close()
    },
  }
}

export function httpRelay(relay, origins) {
  return createServer(async (req, res) => {
    const origin = req.headers.origin
    res.setHeader('Cache-Control', 'no-store')
    if (req.url !== '/yomix/sync' || !origins.includes(origin)) return res.writeHead(403).end()
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    if (req.method === 'OPTIONS') return res.writeHead(204).end()
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json')
      return res.writeHead(400).end()
    try {
      let size = 0
      const parts = []
      for await (const part of req) {
        size += part.length
        if (size > limit) reject(413)
        parts.push(part)
      }
      const result = relay.request(JSON.parse(Buffer.concat(parts).toString('utf8')))
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(result))
    } catch (error) {
      res.writeHead(Number.isInteger(error.cause) ? error.cause : 400).end()
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077)
  if (!process.env.YOMIX_DB) mkdirSync('artifacts', { recursive: true })
  const relay = createRelay(process.env.YOMIX_DB || 'artifacts/yomix-sync.sqlite')
  const origins = (
    process.env.YOMIX_ORIGINS || 'https://yomu.local,https://appassets.androidplatform.net'
  ).split(',')
  const port = Number(process.env.YOMIX_PORT || 3954)
  httpRelay(relay, origins).listen(port, '127.0.0.1', () =>
    console.log('Yomix sync listening on http://127.0.0.1:' + port + '/yomix/sync behind your HTTPS proxy.'),
  )
}
