import { isModel } from './ai/registry'
import { sample, clearCache } from './engine'
import { initialState } from './types'
import { corpusVersion, trials } from './pilot'
import { runOverlay } from './ai/local'
import { getEngine } from './ai/service'
import { OverlayChecks } from './ai/overlay'
import { models, release, type ModelId } from './ai/models'

export type BenchMode = 'original' | 'dictionary' | ModelId
export function localModel() {
  const mode = getEngine().mode
  return isModel(mode) ? mode : undefined
}
export type Timing = {
  trial: string
  language: string
  pass: 'first' | 'repeat'
  ms: number
  outcome: 'original' | 'matched' | 'unverified' | 'unexpected' | 'error'
  cacheHit: boolean | null
}
export const percentile = (times: number[], part: number) => {
  if (!times.length) return null
  const sorted = [...times].sort((a, b) => a - b)
  return sorted[Math.max(0, Math.ceil(times.length * part) - 1)]
}
export function summary(rows: Timing[]) {
  const completed = rows.filter((r) => r.outcome !== 'error').map((r) => r.ms)
  const lookups = rows.filter((r) => r.cacheHit !== null)
  return {
    trials: rows.length,
    errors: rows.length - completed.length,
    p50: percentile(completed, 0.5),
    p95: percentile(completed, 0.95),
    matches: rows.filter((r) => r.outcome === 'matched').length,
    incorrect: rows.filter((r) => r.outcome === 'unexpected').length,
    unverified: rows.filter((r) => r.outcome === 'unverified').length,
    cacheHits: lookups.filter((r) => r.cacheHit).length,
    lookups: lookups.length,
  }
}
export let startupMs: number | undefined
export function markReady() {
  if (startupMs === undefined) startupMs = Math.round(performance.now())
}
const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()))
const rounded = (t: number) => Math.round(t * 100) / 100
export async function deviceCheck(
  mode: BenchMode,
  size: 10 | 100,
  signal: AbortSignal,
  paint: (label: string, done: number, total: number) => void,
) {
  const model = mode === 'dictionary' || mode === 'original' ? undefined : mode
  if (model && localModel() !== model) throw Error('Select an installed on-device model first.')
  const rows: Timing[] = []
  const selected = trials.slice(0, size)
  const started = performance.now()
  let done: () => void = () => {}
  let errors = 0
  const checks = new OverlayChecks(
    async (id, ctx, abort) => {
      try {
        return await runOverlay(id, ctx, abort)
      } catch (e) {
        errors++
        throw e
      }
    },
    () => done(),
    0,
  )
  const stop = () => {
    checks.clear()
    done()
  }
  signal.addEventListener('abort', stop, { once: true })
  try {
    if (model) await release()
    clearCache()
    for (const pass of ['first', 'repeat'] as const) {
      for (const { text, lang, expected, id } of selected) {
        signal.throwIfAborted()
        if (document.hidden) throw Error('Keep the test visible to measure rendering.')
        const start = performance.now()
        const m =
          mode === 'original'
            ? undefined
            : sample(text, lang, initialState.prefs, initialState, { seed: id, now: 0 })[0]
        const failures = errors
        let cacheHit: boolean | null = null
        let accepted = !!m
        if (model && m) {
          const complete = new Promise<void>((resolve) => {
            done = resolve
          })
          const check = () => checks.check(id, model, text, m, lang, initialState.prefs)
          const hits = checks.cacheHits
          accepted = check()
          cacheHit = checks.cacheHits !== hits ? true : checks.pending ? false : null
          if (!accepted && checks.pending) {
            await complete
            signal.throwIfAborted()
            accepted = check()
          }
        }
        const outcome =
          mode === 'original'
            ? 'original'
            : errors > failures
              ? 'error'
              : !accepted || !m
                ? 'unverified'
                : m.entry.ja === expected
                  ? 'matched'
                  : 'unexpected'
        const label = accepted && m ? text.slice(0, m.start) + m.entry.ja + text.slice(m.end) : text
        paint(label, rows.length + 1, selected.length * 2)
        await frame()
        await frame()
        signal.throwIfAborted()
        rows.push({
          trial: id,
          language: lang,
          pass,
          ms: rounded(performance.now() - start),
          outcome,
          cacheHit,
        })
        if (errors >= 3)
          throw Error('Three model requests failed. Check the installation and available memory.')
      }
    }
    return {
      corpus: corpusVersion,
      mode,
      modelRevision: model ? models[model].revision : undefined,
      startupMs,
      elapsedMs: rounded(performance.now() - started),
      first: summary(rows.slice(0, size)),
      repeat: summary(rows.slice(size)),
      rows,
    }
  } finally {
    signal.removeEventListener('abort', stop)
    checks.clear()
    if (model) void release()
  }
}
