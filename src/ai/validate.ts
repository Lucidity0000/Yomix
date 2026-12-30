import { useEffect, useReducer, useState, type RefObject } from 'react'
import type { Match, State } from '../types'
import type { Unit } from '../session'
import { align, contextFor } from './context'
import { getEngine, useEngine, translate } from './service'
import { release } from './models'

type Battery = EventTarget & { charging: boolean; level: number }
function useSavings(choice: State['battery']) {
  const [low, update] = useState(false)
  useEffect(() => {
    if (choice !== 'auto') return
    const api = navigator as Navigator & { getBattery?: () => Promise<Battery> }
    let battery: Battery | undefined
    let closed = false
    const check = () => update(!!battery && !battery.charging && battery.level <= 0.2)
    api
      .getBattery?.()
      .then((v) => {
        if (closed) return
        battery = v
        check()
        v.addEventListener('chargingchange', check)
        v.addEventListener('levelchange', check)
      })
      .catch(() => {})
    return () => {
      closed = true
      battery?.removeEventListener('chargingchange', check)
      battery?.removeEventListener('levelchange', check)
    }
  }, [choice])
  const saving = choice === 'on' || (choice === 'auto' && low)
  useEffect(() => {
    if (saving) void release()
  }, [saving])
  return saving
}

export function useAutomaticChecks(s: State) {
  const c = useEngine()
  const save = useSavings(s.battery)
  return c.automatic && (c.mode === 'plamo' || c.mode === 'plamo2' || c.mode === 'qwen') && !save
}

// Observe only the original text of eligible spans. Never enqueue an entire
// article. The observer, timers and worker requests belong to this revision.
export function useChecks(
  root: RefObject<HTMLElement | null>,
  unit: Unit,
  s: State,
  matches: Match[],
  paused: boolean,
  active: boolean,
) {
  const c = useEngine()
  const key = JSON.stringify([
    s.prefs,
    s.wishlist,
    s.reverse,
    s.paused,
    s.sites.reader.status,
    Object.keys(s.easy),
    matches.map((m) => m.start),
  ])
  const [results] = useState(() => new WeakMap<Match, { engine: typeof c; accepted: boolean }>())
  const [, redraw] = useReducer((n) => n + 1, 0)
  const [busy, status] = useState(false)
  function pending(m: Match) {
    const result = results.get(m)
    return active && (result?.engine !== c || !result.accepted)
  }
  useEffect(() => {
    status(false)
    if (!active || !root.current || paused) return
    const plans = new Map(matches.filter(pending).map((m) => [String(m.start), m]))
    if (!plans.size) return
    const jobs = new Map<Element, AbortController>()
    function cancel(el: Element) {
      jobs.get(el)?.abort()
      jobs.delete(el)
    }
    let closed = false
    function inspect(el: Element) {
      const m = plans.get((el as HTMLElement).dataset.check!)
      if (!m || results.get(m)?.engine === c || jobs.has(el) || document.hidden) return
      const ctx = contextFor(unit.text, m, unit.lang, s.prefs.register)
      const work = new AbortController()
      jobs.set(el, work)
      status(true)
      const timer = window.setTimeout(async () => {
        let approved: Match['entry'] | undefined
        try {
          const text = await translate(ctx, work.signal)
          approved = align(ctx, text, s.prefs, s.easy)
          for (const target of m.alternatives ?? []) {
            if (approved) break
            approved = align({ ...ctx, target }, text, s.prefs, s.easy)
          }
        } catch {
          /* Keep the original on error, without retrying every scroll. */
        }
        if (closed || work.signal.aborted || c !== getEngine() || !el.isConnected) return
        const pos = el.getBoundingClientRect()
        jobs.delete(el)
        status(jobs.size > 0)
        if (document.hidden || pos.bottom <= 0 || pos.top >= innerHeight) return
        results.set(m, { engine: c, accepted: !!approved && unit.resolve(m, approved) })
        redraw()
      }, 400)
      work.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
    }
    const observer = new IntersectionObserver((entries) => {
      for (const item of entries)
        if (item.isIntersecting) inspect(item.target)
        else cancel(item.target)
      status(jobs.size > 0)
    })
    function sync() {
      observer.disconnect()
      for (const el of jobs.keys()) cancel(el)
      status(false)
      if (!document.hidden)
        root.current?.querySelectorAll('[data-check]').forEach((el) => observer.observe(el))
    }
    let settled: number | undefined
    function scroll() {
      clearTimeout(settled)
      observer.disconnect()
      for (const el of jobs.keys()) cancel(el)
      status(false)
      settled = window.setTimeout(sync, 160)
    }
    sync()
    window.addEventListener('scroll', scroll, { passive: true })
    document.addEventListener('visibilitychange', sync)
    return () => {
      closed = true
      clearTimeout(settled)
      window.removeEventListener('scroll', scroll)
      document.removeEventListener('visibilitychange', sync)
      observer.disconnect()
      for (const el of jobs.keys()) cancel(el)
    }
  }, [key, unit, paused, active, c, root])
  return { pending, busy }
}
