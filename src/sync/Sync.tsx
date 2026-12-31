import { useEffect, useMemo, useRef, useState } from 'react'
import { Copy, LaptopMinimalCheck, RefreshCw } from 'lucide-react'
import { android, change, extension, notify, useData } from '../store'
import type { Learning } from '../types'
import { Dialog } from '../ui'
import {
  EndedPair,
  ExpiredPair,
  enroll,
  pairing,
  startPair,
  synchronize,
  transport,
  validPair,
} from './client'
import { pendingCount, type Conflict, type Decisions, type Pair } from './model'

type Task =
  'create' | 'join' | 'enroll' | 'forget' | 'check' | 'confirm' | 'sync' | 'disconnect' | 'revoke' | 'erase'
const danger = {
  forget: [
    'Forget pairing',
    'Remove the pairing from this device and keep your local learning records. This cannot revoke the other device or erase the relay copy. Use your other device for those actions.',
  ],
  disconnect: [
    'Disconnect',
    'This device keeps its local records and loses access. The other device can erase the encrypted relay copy.',
  ],
  revoke: [
    'Revoke other device',
    'End sharing and prevent the other device from receiving updates. Its local copy stays on that device.',
  ],
  erase: [
    'Erase shared learning data',
    'Permanently delete the relay copy and end this pairing for both devices. Each device keeps its local records. Older pending edits cannot restart sharing.',
  ],
}
const fingerprint = (id?: string) => id?.slice(0, 10)

export function Sync() {
  const state = useData()
  const damaged = useMemo(() => state.sync !== undefined && !validPair(state.sync), [state.sync])
  const pair = damaged ? undefined : state.sync
  const identity = damaged ? 'damaged' : JSON.stringify([pair?.device, pair?.peer, pair?.relay])
  const [open, show] = useState(false)
  const [joining, join] = useState(false)
  const [relay, setRelay] = useState('')
  const [code, setCode] = useState('')
  // A confirmation or retry must never affect a new pairing opened in another tab.
  const [confirmation, setConfirmation] = useState<{ task: keyof typeof danger; identity: string }>()
  const confirm = confirmation?.identity === identity ? confirmation.task : undefined
  const ask = (task?: keyof typeof danger) => setConfirmation(task ? { task, identity } : undefined)
  const [busy, working] = useState(false)
  const [error, fail] = useState('')
  const [retrying, setRetrying] = useState<{ task: Task; device?: string }>()
  const retry = retrying && retrying.device === pair?.device ? retrying.task : undefined
  const [conflicts, review] = useState<Conflict[]>([])
  const [choices, choose] = useState<Decisions>({})
  const job = useRef<AbortController | null>(null)
  useEffect(() => () => job.current?.abort(), [])
  if (extension || (android && !document.querySelector('meta[name="yomu-network"][content="opt-in"]')))
    return null
  const active = pair?.stage === 'active'
  const count = pair ? pendingCount(state, pair.base) : 0
  const status = damaged
    ? 'Pairing unavailable'
    : pair
      ? active
        ? 'Paired with ' + fingerprint(pair.peer)
        : pair.stage === 'ended'
          ? 'Sharing stopped'
          : 'Pairing in progress'
      : 'Off'
  const summary = pair && (
    <small>
      Last sync · {pair.last ? new Date(pair.last).toLocaleString() : 'Never'}
      <br />
      {count} pending {count === 1 ? 'change' : 'changes'}
      {pair.pending && ' · Awaiting confirmation'}
    </small>
  )

  function clear() {
    fail('')
    setRetrying(undefined)
    ask(undefined)
    review([])
    choose({})
  }
  function close() {
    job.current?.abort()
    job.current = null
    working(false)
    clear()
    show(false)
    join(false)
    setCode('')
    setRelay('')
  }

  async function run(task: Task) {
    if (job.current) return
    const controller = new AbortController()
    job.current = controller
    const signal = controller.signal
    const post = transport(signal)
    working(true)
    show(true)
    fail('')
    setRetrying(undefined)
    let expected = state.sync
    // Store and recheck the exact pre-merge version under the app's write lock.
    // An overlay lookup, local erasure, or another tab can invalidate this request.
    async function save(next?: Pair, incoming?: Learning) {
      signal.throwIfAborted()
      let applied = false
      const ok = await change((now) => {
        if (
          signal.aborted ||
          now.eraseRevision !== state.eraseRevision ||
          JSON.stringify(now.sync) !== JSON.stringify(expected) ||
          (task === 'sync' && pendingCount(now, state))
        )
          return {}
        applied = true
        return { ...incoming, sync: next }
      })
      if (!ok) {
        notify('Couldn’t save sync progress. Check storage space.')
        throw Error('Couldn’t save sync progress. Check storage space.')
      }
      if (!applied) throw Error('Your records changed during sync. Retry to include them.')
      expected = next
    }
    try {
      if (task === 'forget') {
        await save(undefined)
        close()
        notify('Pairing forgotten on this device')
      } else if (task === 'create' || task === 'join') {
        if (damaged || pair) throw Error('Your pairing settings changed. Reopen Sync.')
        await save(await startPair(post, relay, task === 'join' ? code : undefined, state, save))
        setCode('')
      } else if (pair) {
        if (task === 'enroll') {
          await save(await enroll(post, pair))
          setCode('')
        } else if (task === 'sync') {
          const unresolved = await synchronize(post, pair, state, save, choices)
          if (unresolved.length) {
            review(unresolved)
            return
          }
          close()
          notify('Learning data synced')
        } else {
          await save(await pairing(post, pair, task))
          ask(undefined)
          if (!expected) close()
        }
      }
    } catch (e) {
      if (signal.aborted) return
      if (pair && e instanceof EndedPair) {
        try {
          await save({ ...pair, stage: 'ended', pending: undefined })
          clear()
          return
        } catch {
          /* Retry on local storage failure. */
        }
      }
      if (e instanceof ExpiredPair && expected) {
        try {
          await save(undefined)
          close()
          notify('Pairing ended. Your local records are intact.')
          return
        } catch {
          /* Keep Retry available on local storage failure. */
        }
      }
      fail(
        e instanceof Error && e.name === 'Error'
          ? e.message
          : 'Couldn’t reach the relay. Check your connection.',
      )
      const registering = expected?.stage === 'creating' || expected?.stage === 'joining'
      setRetrying({
        task: registering && (task === 'create' || task === 'join') ? 'enroll' : task,
        device: expected?.device,
      })
    } finally {
      if (job.current === controller) {
        job.current = null
        working(false)
      }
    }
  }

  const sync = (
    <button className="primary" disabled={busy} onClick={() => void run('sync')}>
      <RefreshCw size={15} /> Sync now
    </button>
  )
  return (
    <div className="row">
      <div>
        <b>Sync</b>
        <small>{status} · End-to-end encrypted</small>
        {summary}
      </div>
      {crypto.subtle ? (
        <div className="inline wrap">
          {active && sync}
          <button className="outline" onClick={() => show(true)}>
            <LaptopMinimalCheck size={16} />
            {damaged || pair ? 'Manage sync' : 'Pair device'}
          </button>
        </div>
      ) : (
        <small>Open the reader in a secure context to pair.</small>
      )}
      {open && (
        <Dialog title={confirm ? danger[confirm][0] + '?' : 'Sync'} close={close}>
          <div className="stack">
            {busy ? (
              <p role="status">Contacting your relay…</p>
            ) : confirm ? (
              <>
                <p>{danger[confirm][1]}</p>
                <div className="actions">
                  <button className="outline" onClick={clear}>
                    Cancel
                  </button>
                  <button className="primary danger" onClick={() => void run(confirm)}>
                    {danger[confirm][0]}
                  </button>
                </div>
              </>
            ) : conflicts.length ? (
              <>
                <p>
                  {conflicts[0]?.imported
                    ? 'Did this backup come from your paired device? If so, sync that device first. Lookups and reviews made separately on this device still count.'
                    : conflicts[0]?.overlap
                      ? 'These records were already on both devices before pairing. Choose how to combine them. Later lookups and reviews always add together.'
                      : 'Both devices edited the same item. Choose which change to keep.'}
                </p>
                {conflicts.map((c) => (
                  <div className="stack source-line" key={c.key}>
                    <b>{c.label}</b>
                    <div className="tags">
                      <button
                        aria-pressed={choices[c.key] === 'local'}
                        onClick={() => choose({ ...choices, [c.key]: 'local' })}
                      >
                        {!c.overlap && !c.imported && 'This device · '}
                        {c.local}
                      </button>
                      <button
                        aria-pressed={choices[c.key] === 'remote'}
                        onClick={() => choose({ ...choices, [c.key]: 'remote' })}
                      >
                        {!c.overlap && !c.imported && 'Other device · '}
                        {c.remote}
                      </button>
                    </div>
                  </div>
                ))}
                <button
                  className="primary"
                  disabled={conflicts.some((c) => !choices[c.key])}
                  onClick={() => void run('sync')}
                >
                  Apply choices and sync
                </button>
              </>
            ) : damaged ? (
              <>
                <p role="alert">Sync is blocked because stored records are damaged. No data was sent.</p>
                <small>Check your local learning records before pairing again.</small>
                <button className="outline" onClick={() => ask('forget')}>
                  Forget pairing
                </button>
              </>
            ) : !pair ? (
              <>
                <p>
                  Pair two devices to share saved words and forms, collections, wishlist terms, lookup
                  history, review dates and Too easy changes.
                </p>
                <small>
                  Texts, URLs, media, book positions, permissions, models and credentials stay here. Only Sync
                  now sends learning records.
                </small>
                <small>
                  Matching histories from the same backup count once. If earlier totals differ, you’ll choose
                  how to combine them.
                </small>
                <div className="tags">
                  <button
                    aria-pressed={!joining}
                    onClick={() => {
                      clear()
                      join(false)
                    }}
                  >
                    Create code
                  </button>
                  <button
                    aria-pressed={joining}
                    onClick={() => {
                      clear()
                      join(true)
                    }}
                  >
                    Enter code
                  </button>
                </div>
                <label className="stack">
                  HTTPS relay
                  <input
                    value={relay}
                    placeholder="https://sync.example.org"
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => {
                      clear()
                      setRelay(e.target.value)
                    }}
                  />
                </label>
                <small>
                  Enter the same private Yomix relay address on both devices. The setup guide is in SYNC.md.
                </small>
                {joining && (
                  <label>
                    Pairing code
                    <input
                      type="password"
                      autoComplete="off"
                      value={code}
                      onChange={(e) => {
                        clear()
                        setCode(e.target.value)
                      }}
                    />
                  </label>
                )}
                <button
                  className="primary"
                  disabled={!relay.trim() || (joining && !code.trim())}
                  onClick={() => void run(joining ? 'join' : 'create')}
                >
                  {joining ? 'Confirm pairing' : 'Get pairing code'}
                </button>
              </>
            ) : (
              <>
                <div className="source-line">
                  <b>{status}</b>
                  <br />
                  This device · {fingerprint(pair.device)}
                  <br />
                  {pair.peer && !active && pair.stage !== 'ended' && (
                    <>
                      Other device · {fingerprint(pair.peer)}
                      <br />
                    </>
                  )}
                  {pair.relay}
                </div>
                {pair.stage === 'creating' || pair.stage === 'joining' ? (
                  <>
                    <p>Pairing is unfinished. Retry with the same device ID or cancel the pairing.</p>
                    {!retry && (
                      <button className="primary" onClick={() => void run('enroll')}>
                        Retry pairing
                      </button>
                    )}
                  </>
                ) : pair.stage === 'invite' && !pair.peer ? (
                  <>
                    <p>
                      On your second device choose Pair device, then Enter code. Keep this code private. It
                      expires for new pairings in 15 minutes.
                    </p>
                    <input
                      aria-label="Pairing code"
                      readOnly
                      value={pair.code}
                      onFocus={(e) => e.target.select()}
                    />
                    <div className="inline wrap">
                      <button
                        className="outline"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(pair.code)
                            notify('Pairing code copied')
                          } catch {
                            fail('Select the code and choose Copy.')
                          }
                        }}
                      >
                        <Copy size={15} /> Copy code
                      </button>
                      <button className="primary" onClick={() => void run('check')}>
                        Check for device
                      </button>
                    </div>
                  </>
                ) : pair.stage === 'invite' ? (
                  <>
                    <p>Verify the device IDs on both screens. Only confirm if they match.</p>
                    <button className="primary" onClick={() => void run('confirm')}>
                      Confirm pairing
                    </button>
                  </>
                ) : pair.stage !== 'ended' ? (
                  <>
                    {pair.stage === 'waiting' && (
                      <p>Verify both device IDs and confirm on the first device. Then sync here.</p>
                    )}
                    {summary}
                    {sync}
                  </>
                ) : (
                  <small>This pairing has ended. Erase the relay copy before pairing again.</small>
                )}
                <div className="inline wrap">
                  {pair.stage !== 'ended' && (
                    <button
                      className="outline"
                      onClick={() => {
                        clear()
                        ask('disconnect')
                      }}
                    >
                      Disconnect
                    </button>
                  )}
                  {(pair.stage === 'ended' || retry === 'disconnect') && (
                    <button
                      className="outline"
                      onClick={() => {
                        clear()
                        ask('forget')
                      }}
                    >
                      Forget pairing
                    </button>
                  )}
                  {active && (
                    <button
                      className="outline danger"
                      onClick={() => {
                        clear()
                        ask('revoke')
                      }}
                    >
                      Revoke other device
                    </button>
                  )}
                  {(active || pair.stage === 'waiting' || pair.stage === 'ended') && (
                    <button
                      className="outline danger"
                      onClick={() => {
                        clear()
                        ask('erase')
                      }}
                    >
                      Erase shared learning data
                    </button>
                  )}
                </div>
              </>
            )}
            {error && <small role="alert">{error}</small>}
            {retry && (
              <button className="outline" onClick={() => void run(retry)}>
                Retry
              </button>
            )}
          </div>
        </Dialog>
      )}
    </div>
  )
}
