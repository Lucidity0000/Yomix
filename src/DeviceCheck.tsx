import { useEffect, useRef, useState } from 'react'
import { Activity, Copy } from 'lucide-react'
import { deviceCheck, localModel, type BenchMode } from './bench'
import { models } from './ai/models'
import { Dialog } from './ui'
import { notify } from './store'

type Result = Awaited<ReturnType<typeof deviceCheck>>
export function DeviceCheck() {
  const [open, show] = useState(false)
  const [mode, choose] = useState<BenchMode>('dictionary')
  const [size, setSize] = useState<10 | 100>(100)
  const [status, update] = useState<{ label: string; done: number; total: number }>()
  const [result, report] = useState<Result>()
  const [error, fail] = useState('')
  const job = useRef<AbortController | undefined>(undefined)
  const model = localModel()
  useEffect(() => {
    const hide = () => {
      if (document.hidden) job.current?.abort()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      job.current?.abort()
    }
  }, [])
  async function run() {
    if (job.current) return
    const task = new AbortController()
    job.current = task
    update({ label: 'Preparing samples…', done: 0, total: size * 2 })
    fail('')
    report(undefined)
    try {
      const result = await deviceCheck(mode, size, task.signal, (label, done, total) =>
        update({ label, done, total }),
      )
      if (!task.signal.aborted) report(result)
    } catch (e) {
      fail(
        task.signal.aborted
          ? 'Check stopped. Keep this window visible for accurate timings.'
          : e instanceof Error
            ? e.message
            : 'Unable to complete the check.',
      )
    } finally {
      if (job.current === task) {
        job.current = undefined
        update(undefined)
      }
    }
  }
  const select = (mode: BenchMode) => {
    choose(mode)
    setSize(mode === 'original' || mode === 'dictionary' ? 100 : 10)
    report(undefined)
    fail('')
  }
  const close = () => {
    job.current?.abort()
    show(false)
  }
  return (
    <div className="row">
      <div>
        <b>Device check</b>
        <small>Measure reading speed and check Japanese matches using built-in samples.</small>
      </div>
      <button
        className="outline"
        onClick={() => {
          select('dictionary')
          show(true)
        }}
      >
        <Activity size={16} />
        Check device
      </button>
      {open && (
        <Dialog title="Device check" close={close}>
          <div className="stack">
            <small>
              Runs twice with the same English and Traditional Chinese samples. No network requests or changes
              to learning records. Keep the window visible.
            </small>
            <div className="inline wrap">
              {(['original', 'dictionary', ...(model ? [model] : [])] as BenchMode[]).map((m) => (
                <button
                  className="outline"
                  key={m}
                  disabled={!!status}
                  aria-pressed={mode === m}
                  onClick={() => select(m)}
                >
                  {m === 'original' ? 'Originals' : m === 'dictionary' ? 'Dictionary' : models[m].name}
                </button>
              ))}
            </div>
            {mode === model ? (
              <>
                <small>Local inference can take several minutes, consume battery and warm your device.</small>
                <label className="inline">
                  <input
                    type="checkbox"
                    disabled={!!status}
                    checked={size === 100}
                    onChange={(e) => {
                      setSize(e.target.checked ? 100 : 10)
                      report(undefined)
                    }}
                  />
                  Run all 100 samples instead of 10
                </label>
              </>
            ) : (
              !model && (
                <small>
                  To measure local AI, first select an installed model under Translation &amp; tutor.
                </small>
              )
            )}
            {status && (
              <div className="stack bench-progress">
                <b>{status.label}</b>
                <progress aria-label="Device check progress" value={status.done} max={status.total} />
                <small>
                  {status.done} of {status.total}
                </small>
              </div>
            )}
            {error && <small role="alert">{error}</small>}
            {result && (
              <>
                <div role="status">
                  <b>Check complete</b>
                  <small>
                    First sample {result.rows[0].ms} ms · Total {(result.elapsedMs / 1000).toFixed(1)} s
                  </small>
                </div>
                <table className="bench-table">
                  <thead>
                    <tr>
                      <th>Measurement</th>
                      <th>First pass</th>
                      <th>Repeat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        ['Median (ms)', 'p50'],
                        ['95th percentile (ms)', 'p95'],
                        ['Exact matches', 'matches'],
                        ['Other forms', 'incorrect'],
                        ['Unverified', 'unverified'],
                        ['Errors', 'errors'],
                        ['Model cache hits', 'cacheHits'],
                      ] as const
                    ).map(
                      ([label, k], i) =>
                        (mode !== 'original' || i < 2) &&
                        (k !== 'cacheHits' || mode === model) && (
                          <tr key={k}>
                            <td>{label}</td>
                            <td>{result.first[k]}</td>
                            <td>{result.repeat[k]}</td>
                          </tr>
                        ),
                    )}
                  </tbody>
                </table>
                <small>
                  Timings include the sample display and two animation frames. An exact match means the form
                  agreed with the reference. This check cannot measure language fluency or battery use.
                </small>
                <details>
                  <summary>Measurement data</summary>
                  <textarea
                    readOnly
                    aria-label="Device results"
                    rows={5}
                    value={JSON.stringify(result)}
                    onFocus={(e) => e.target.select()}
                  />
                  <button
                    className="outline"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(JSON.stringify(result))
                        notify('Measurements copied')
                      } catch {
                        notify('Select the measurements and use Copy.')
                      }
                    }}
                  >
                    <Copy size={16} />
                    Copy results
                  </button>
                </details>
              </>
            )}
            <div className="actions">
              {status ? (
                <button className="outline" onClick={() => job.current?.abort()}>
                  Stop check
                </button>
              ) : (
                <button className="primary" onClick={() => void run()}>
                  Run check
                </button>
              )}
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}
