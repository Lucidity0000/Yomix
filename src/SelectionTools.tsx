import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { Languages, TextSelect } from 'lucide-react'
import { Manual } from './Manual'
import { Popup } from './Popup'
import type { Lang } from './types'

// Replace translated runs by their exact source, even if a selection ends inside one.
export function selectedText(el: HTMLElement): string {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || !selection.rangeCount) return ''
  const range = selection.getRangeAt(0)
  if (!el.contains(range.commonAncestorContainer)) return ''
  const same = range.startContainer.parentElement?.closest('[data-source]') as HTMLElement | null
  if (same?.contains(range.endContainer)) return same.dataset.source!
  const fragment = range.cloneContents()
  fragment.querySelectorAll<HTMLElement>('[data-source]').forEach((n) => {
    n.textContent = n.dataset.source!
  })
  return fragment.textContent ?? ''
}
type Target = { text: string; range?: Range; open: boolean }
export function SelectionTools({
  body,
  lang,
  read,
  shared,
  onExplain,
  onClose,
}: {
  body: RefObject<HTMLDivElement | null>
  lang: Lang
  read?: (text: string) => void
  shared?: string
  onExplain?: () => void
  onClose?: () => void
}) {
  const [target, set] = useState<Target | undefined>(() =>
    shared && shared.length <= 96 ? { text: shared, open: true } : undefined,
  )
  const [anchor, attach] = useState<HTMLElement | null>(null)
  const finish = useRef(onClose)
  finish.current = onClose
  const close = useCallback(() => {
    set(undefined)
    finish.current?.()
  }, [])
  useEffect(() => {
    const el = body.current!
    attach(el)
    function update() {
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed) {
        if (!document.activeElement?.closest('.popup')) set((prev) => (prev?.range ? undefined : prev))
        return
      }
      if (!el.contains(selection.anchorNode)) {
        if (!selection.anchorNode?.parentElement?.closest('.popup')) set(undefined)
        return
      }
      const text = selectedText(el)
      const range = selection.getRangeAt(0).cloneRange()
      set((prev) =>
        !text.trim()
          ? undefined
          : prev?.text === text &&
              prev.range?.compareBoundaryPoints(Range.START_TO_START, range) === 0 &&
              prev.range.compareBoundaryPoints(Range.END_TO_END, range) === 0
            ? prev
            : { text, range, open: false },
      )
    }
    document.addEventListener('selectionchange', update)
    return () => document.removeEventListener('selectionchange', update)
  }, [body])
  if (!target || !anchor) return null
  return (
    <Popup
      anchor={anchor}
      range={target.range}
      preview={false}
      leave={() => {}}
      enter={() => {}}
      close={close}
      pinned={target.open}
      label={target.open ? 'Translation' : 'Selection actions'}
    >
      {target.open ? (
        <Manual key={target.text} text={target.text} lang={lang} close={close} onExplain={onExplain} />
      ) : (
        <div className="popup-actions" onPointerDown={(e) => e.preventDefault()}>
          <button className="blue" onClick={() => set({ ...target, open: true })}>
            <Languages size={17} />
            Translate
          </button>
          {read && (
            <button onClick={() => read(target.text)}>
              <TextSelect size={16} />
              Read selection
            </button>
          )}
        </div>
      )}
    </Popup>
  )
}
