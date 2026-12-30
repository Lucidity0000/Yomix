import { isModel } from './registry'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { State, Preferences, Lang, Match } from '../types'
import type { ModelId } from './models'
import { align, contextFor, type Context } from './context'

export type OverlayRunner = (model: ModelId, context: Context, signal: AbortSignal) => Promise<string>
export function overlayModel(s: State, lowPower: boolean): ModelId | undefined {
  if (s.paused || s.battery === 'on' || (s.battery === 'auto' && lowPower)) return
  const id = s.overlayModel
  if (isModel(id)) return id
}
type Work = {
  ctx: Context
  model: ModelId
  prefs: Preferences
  clients: Set<string>
  controller: AbortController
}
const utf8 = new TextEncoder()
function fingerprint(model: ModelId, c: Context, p: Preferences) {
  return bytesToHex(
    sha256(
      utf8.encode(
        JSON.stringify([
          model,
          c.source,
          c.sentence,
          c.lang,
          c.target.id,
          c.target.ja,
          c.register,
          p.min,
          p.max,
          p.kinds,
        ]),
      ),
    ),
  )
}

// Polling native clients can synchronously ask whether to paint a label.
// Results never paint directly. The client must re-check permission, visibility,
// the source revision, suppression and sentence limits on the next scan.
export class OverlayChecks {
  private jobs = new Map<string, Work>()
  private scopes = new Map<string, string>()
  private cache = new Map<string, boolean>()
  private running?: Work
  private timer?: ReturnType<typeof setTimeout>
  constructor(
    private readonly run: OverlayRunner,
    private readonly updated: () => void,
    private readonly delay = 280,
    private readonly timeout = 90000,
  ) {}
  private hits = 0
  get cacheHits() {
    return this.hits
  }
  get pending() {
    return this.jobs.size
  }
  check(
    scope: string,
    model: ModelId | undefined,
    text: string,
    m: Match,
    lang: Lang,
    prefs: Preferences,
  ): boolean {
    if (!model) {
      this.drop(scope)
      return true
    }
    const ctx = contextFor(text, m, lang, prefs.register)
    if (!align(ctx, m.entry.ja, prefs, {})) {
      this.drop(scope)
      return false
    }
    const key = fingerprint(model, ctx, prefs)
    if (this.scopes.get(scope) !== key) this.drop(scope)
    const cached = this.cache.get(key)
    if (cached !== undefined) {
      this.hits++
      return cached
    }
    let task = this.jobs.get(key)
    if (!task) {
      // Schedule only a small window of visible work. Completions trigger
      // another scan, so long pages never queue a whole article for inference.
      if (this.jobs.size >= 12) return false
      task = { ctx, model, prefs, clients: new Set(), controller: new AbortController() }
      this.jobs.set(key, task)
    }
    this.scopes.set(scope, key)
    task.clients.add(scope)
    this.schedule()
    return false
  }
  private drop(scope: string) {
    const key = this.scopes.get(scope)
    if (!key) return
    this.scopes.delete(scope)
    const task = this.jobs.get(key)
    if (!task) return
    task.clients.delete(scope)
    if (task.clients.size) return
    this.jobs.delete(key)
    task.controller.abort()
    if (this.running === task) this.running = undefined
    if (!this.jobs.size) {
      clearTimeout(this.timer)
      this.timer = undefined
    } else this.schedule()
  }
  retain(scopes: ReadonlySet<string>) {
    for (const scope of this.scopes.keys()) if (!scopes.has(scope)) this.drop(scope)
  }
  clear() {
    clearTimeout(this.timer)
    this.timer = undefined
    this.running = undefined
    this.scopes.clear()
    this.cache.clear()
    this.hits = 0
    for (const job of this.jobs.values()) job.controller.abort()
    this.jobs.clear()
  }
  private schedule() {
    if (this.running || this.timer !== undefined || !this.jobs.size) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      const next = this.jobs.entries().next().value
      if (next) void this.start(...next)
    }, this.delay)
  }
  private async start(key: string, task: Work) {
    this.running = task
    const { model, ctx, controller, prefs } = task
    let accepted = false
    const timer = setTimeout(() => controller.abort(), this.timeout)
    let stop!: () => void
    const stopped = new Promise<string>((resolve) => {
      stop = () => resolve('')
      controller.signal.addEventListener('abort', stop, { once: true })
    })
    try {
      const raw = await Promise.race([this.run(model, ctx, controller.signal), stopped])
      accepted = !controller.signal.aborted && !!align(ctx, raw, prefs, {})
    } catch {
      /* A failed check keeps the source intact. No network fallback. */
    } finally {
      clearTimeout(timer)
      controller.signal.removeEventListener('abort', stop)
    }
    if (this.jobs.get(key) !== task) return
    this.running = undefined
    this.jobs.delete(key)
    for (const scope of task.clients) this.scopes.delete(scope)
    if (this.cache.size >= 256) this.cache.delete(this.cache.keys().next().value!)
    this.cache.set(key, accepted)
    this.schedule()
    this.updated()
  }
}
