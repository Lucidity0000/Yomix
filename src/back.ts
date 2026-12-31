import { useLayoutEffect, useRef } from 'react'

// Back belongs to the topmost visible panel. Closing a panel from the UI
// also traverses history, but that asynchronous pop must not close a panel
// opened in the meantime (e.g. tapping a second highlighted word).
const panels: (() => void)[] = []
let traversing = false
let installed = false
let depth = 0
let scrollMode: ScrollRestoration

function reconcile() {
  if (traversing) return
  if (depth > panels.length) {
    traversing = true
    history.go(panels.length - depth)
    return
  }
  if (!installed && panels.length) {
    installed = true
    scrollMode = history.scrollRestoration
    history.scrollRestoration = 'manual'
    window.addEventListener('popstate', back)
  }
  while (depth < panels.length) {
    history.pushState({ yomixPanel: depth + 1, session: performance.timeOrigin }, '')
    depth++
  }
  if (installed && !depth) {
    window.removeEventListener('popstate', back)
    history.scrollRestoration = scrollMode
    installed = false
  }
}

function back(e: PopStateEvent) {
  const old = depth
  depth =
    e.state?.session === performance.timeOrigin && Number.isSafeInteger(e.state?.yomixPanel)
      ? Math.max(0, e.state.yomixPanel)
      : 0
  const dismiss = !traversing && old > depth
  traversing = false
  if (dismiss) {
    for (const close of panels.slice(depth).reverse()) close()
  } else reconcile()
}

export function usePanelBack(open: boolean, close: () => void) {
  const current = useRef(close)
  current.current = close
  useLayoutEffect(() => {
    if (!open || !matchMedia('(pointer:coarse)').matches) return
    const dismiss = () => current.current()
    panels.push(dismiss)
    reconcile()
    return () => {
      panels.splice(panels.indexOf(dismiss), 1)
      // Reuse a slot if React replaces a menu with a dialog in this commit.
      queueMicrotask(reconcile)
    }
  }, [open])
}
