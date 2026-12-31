import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
export function Popup({
  anchor,
  range,
  label,
  children,
  preview,
  leave,
  enter,
  close,
  pinned,
}: {
  anchor: HTMLElement
  range?: Range
  label?: string
  children: ReactNode
  preview: boolean
  leave: () => void
  enter: () => void
  close: () => void
  pinned: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const panel = box.current!
    const position = () => {
      if (!anchor.isConnected) {
        close()
        return
      }
      const a = (range ?? anchor).getBoundingClientRect()
      const w = panel.offsetWidth,
        h = panel.offsetHeight
      if (a.bottom < 0 || a.top > innerHeight || (range && !anchor.contains(range.commonAncestorContainer))) {
        close()
        return
      }
      const above = a.bottom + h + 12 > innerHeight && a.top > h + 12
      const left = Math.min(innerWidth - w - 12, Math.max(12, a.left + (a.width - w) / 2))
      panel.style.left = left + 'px'
      panel.style.top =
        Math.max(8, Math.min(innerHeight - h - 8, above ? a.top - h - 9 : a.bottom + 9)) + 'px'
      panel.style.setProperty('--pointer', Math.max(15, Math.min(w - 15, a.left + a.width / 2 - left)) + 'px')
      panel.dataset.above = String(above)
    }
    position()
    const measure = new ResizeObserver(position)
    measure.observe(panel)
    window.addEventListener('scroll', position, true)
    window.addEventListener('resize', position)
    return () => {
      measure.disconnect()
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
    }
  }, [anchor, range, close, children])
  useEffect(() => {
    const outside = (e: Event) => {
      const target = e.target as Node
      if (!box.current?.contains(target) && (range || !anchor.contains(target))) close()
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close()
        anchor.focus({ preventScroll: true })
      }
    }
    const back = () => {
      close()
      anchor.focus({ preventScroll: true })
    }
    const scroll = (e: Event) => {
      if (preview && !box.current?.contains(e.target as Node)) close()
    }
    const visibility = () => {
      if (document.hidden && preview) close()
    }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', esc)
    window.addEventListener('scroll', scroll, true)
    document.addEventListener('visibilitychange', visibility)
    if (!preview) window.addEventListener('popstate', back)
    if (!preview && matchMedia('(pointer:coarse)').matches && !history.state?.card)
      history.pushState({ card: true }, '')
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', esc)
      window.removeEventListener('popstate', back)
      window.removeEventListener('scroll', scroll, true)
      document.removeEventListener('visibilitychange', visibility)
      if (!preview && history.state?.card) history.back()
    }
  }, [preview, close, anchor, range])
  return createPortal(
    <div
      ref={box}
      className={'popup ' + (!pinned && !preview ? 'strip' : '')}
      role="dialog"
      aria-label={label ?? (pinned || preview ? 'Japanese explanation' : 'Word actions')}
      onPointerEnter={enter}
      onPointerLeave={leave}
    >
      {children}
    </div>,
    document.body,
  )
}
