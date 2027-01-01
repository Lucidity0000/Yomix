import { wishlistKey } from '../engine'
import { isModel } from './registry'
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

export function useAutomaticChecks(s: State, enabled: boolean) {
  const c = useEngine()
  const checking = enabled && c.automatic && isModel(c.mode)
  const save = useSavings(checking ? s.battery : 'off')
  return checking && !save ? c : undefined
}

// One local worker, one active translation. Keep only DOM references for
// waiting visible phrases, so each gets its own full deadline when it starts.
export function useChecks(
  root: RefObject<HTMLElement | null>,
  unit: Unit,
  s: State,
  matches: Match[],
  paused: boolean,
  engine: ReturnType<typeof useAutomaticChecks>,
) {
  const revision = s.overlayCacheRevision
  const key = engine
    ? JSON.stringify([
        s.prefs,
        wishlistKey(s.wishlist),
        s.reverse,
        Object.keys(s.easy),
        matches.map((m) => m.start),
      ])
    : ''
  const [results] = useState(
    () => new WeakMap<Match, { engine: typeof engine; revision?: number; accepted: boolean }>(),
  )
  const [, redraw] = useReducer((n) => n + 1, 0)
  const [busy, status] = useState(false)
  function result(m: Match) {
    const previous = results.get(m)
    return previous && previous.engine === engine && previous.revision === revision ? previous : undefined
  }
  function pending(m: Match) {
    return !!engine && !result(m)?.accepted
  }
  useEffect(() => {
    status(false)
    if (!engine || !root.current || paused) return
    const plans = new Map(matches.filter((m) => !m.full && !result(m)).map((m) => [String(m.start), m]))
    if (!plans.size) return
    const visible = new Map<HTMLElement, Match>()
    let current: { el: HTMLElement; work: AbortController } | undefined
    let timer: number | undefined
    let settled: number | undefined
    let resume: (() => void) | undefined
    let closed = false
    function onScreen(el: HTMLElement) {
      if (!el.isConnected || document.hidden) return false
      const pos = el.getBoundingClientRect()
      return pos.bottom > 0 && pos.top < innerHeight
    }
    async function check() {
      timer = undefined
      if (closed || current || settled !== undefined) return
      const first = visible.entries().next().value
      if (!first) {
        status(false)
        return
      }
      const [el, m] = first
      visible.delete(el)
      const work = new AbortController()
      current = { el, work }
      try {
        if (result(m) || !onScreen(el)) return
        const ctx = contextFor(unit.text, m, unit.lang, s.prefs.register)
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
        // A replacement can reflow the paragraph. Do not move the text
        // under the reader's finger, even if inference just completed.
        if (settled !== undefined)
          await new Promise<void>((done) => {
            resume = done
          })
        if (closed || work.signal.aborted || engine !== getEngine() || !onScreen(el)) return
        results.set(m, { engine, revision, accepted: !!approved && unit.resolve(m, approved) })
        observer.unobserve(el)
        redraw()
      } finally {
        current = undefined
        if (!closed) schedule(0)
      }
    }
    function schedule(delay: number) {
      if (current || timer !== undefined || settled !== undefined) return
      status(!!visible.size)
      if (visible.size) timer = window.setTimeout(check, delay)
    }
    const observer = new IntersectionObserver((entries) => {
      if (closed || document.hidden) return
      for (const item of entries) {
        const el = item.target as HTMLElement
        const m = plans.get(el.dataset.check!)
        if (!item.isIntersecting) {
          visible.delete(el)
          if (current?.el === el) current.work.abort()
        } else if (m && !result(m) && (current?.el !== el || current.work.signal.aborted)) visible.set(el, m)
      }
      schedule(400)
    })
    function endScroll() {
      settled = undefined
      resume?.()
      resume = undefined
    }
    function reset() {
      clearTimeout(settled)
      endScroll()
      clearTimeout(timer)
      timer = undefined
      observer.disconnect()
      visible.clear()
      current?.work.abort()
      if (!closed) status(false)
    }
    function sync() {
      reset()
      if (!document.hidden)
        root.current?.querySelectorAll<HTMLElement>('[data-check]').forEach((el) => {
          if (plans.has(el.dataset.check!)) observer.observe(el)
        })
    }
    function scroll() {
      // The observer cancels work that leaves the screen. Keep a still
      // visible phrase running across small scrolls, especially while a
      // large model is loading. Defer new work until the viewport settles.
      clearTimeout(timer)
      timer = undefined
      clearTimeout(settled)
      settled = window.setTimeout(() => {
        endScroll()
        if (current && !onScreen(current.el)) current.work.abort()
        schedule(400)
      }, 160)
    }
    sync()
    window.addEventListener('scroll', scroll, { passive: true })
    document.addEventListener('visibilitychange', sync)
    return () => {
      closed = true
      window.removeEventListener('scroll', scroll)
      document.removeEventListener('visibilitychange', sync)
      reset()
    }
  }, [key, revision, unit, paused, engine, root])
  return { pending, busy }
}
