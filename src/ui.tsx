import { usePanelBack } from './back'
import { useState, useEffect, useLayoutEffect, useRef, useId } from 'react'
import type { ReactNode, CSSProperties } from 'react'
import { Bookmark, Check, ChevronDown, CircleHelp, Languages, Minus, Plus, X } from 'lucide-react'
import type { SourceChoice } from './language'
import { change, useData, toggleSave } from './store'
import { levels } from './types'
import type { Preferences, Lang, Entry, Level } from './types'
import { hasBookmark } from './phrasebook'
import { validLimit } from './engine'

export function Switch({
  value,
  onChange,
  label,
}: {
  value: boolean
  onChange: (next: boolean) => void
  label: string
}) {
  return (
    <button
      className="switch"
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={value}
      onClick={() => onChange(!value)}
    >
      <span />
    </button>
  )
}
export function Dialog({
  title,
  close,
  children,
  small = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  small?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  usePanelBack(true, close)
  useLayoutEffect(() => {
    const el = ref.current!
    const trigger = document.activeElement
    el.showModal()
    return () => {
      el.close()
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={small ? 'compact' : ''}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-body">
        <div className="between dialog-head">
          <h2 id={id}>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Menu({
  label,
  button,
  children,
  side = 'right',
  className = 'plain',
  wrap = '',
}: {
  label: string
  button: ReactNode
  children: ReactNode | ((close: () => void) => ReactNode)
  side?: 'left' | 'right'
  className?: string
  wrap?: string
}) {
  const [open, setOpen] = useState(false)
  const el = useRef<HTMLDivElement>(null)
  usePanelBack(open, () => {
    setOpen(false)
    el.current?.querySelector('button')?.focus({ preventScroll: true })
  })
  useEffect(() => {
    if (!open) return
    const outside = (e: Event) => {
      if (!el.current?.contains(e.target as Node)) setOpen(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        el.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  return (
    <div className={'menu ' + wrap} ref={el}>
      <button
        type="button"
        className={className}
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {button}
      </button>
      {open && (
        <div className={'dropdown ' + side}>
          {typeof children === 'function' ? children(() => setOpen(false)) : children}
        </div>
      )}
    </div>
  )
}
export function Info({ text }: { text: string }) {
  return (
    <span className="tooltip" role="img" tabIndex={0} aria-label={text}>
      <CircleHelp size={15} />
      <span role="tooltip">{text}</span>
    </span>
  )
}
// Keep the full word count and order without rendering every entry's
// controls up front. Move focus to the first new row, even on the last page
// where the Show more button disappears.
const pageSize = 40
// A document can outlive the Reader view while the user visits Vocabulary.
// Remember its expanded height without keeping a discarded document alive.
const expandedPages = new WeakMap<object, number>()
export function useWordPage(total: number, key: string | object = '') {
  const [page, display] = useState<{ key: string | object; count: number }>()
  const saved = typeof key === 'object' ? expandedPages.get(key) : undefined
  const count = page?.key === key ? page.count : (saved ?? pageSize)
  const last = useRef<Element | null>(null)
  useLayoutEffect(() => {
    last.current?.nextElementSibling?.querySelector<HTMLElement>('input, button')?.focus()
    last.current = null
  }, [count])
  const more = total > count && (
    <button
      className="outline more-words"
      onClick={(event) => {
        last.current = event.currentTarget.previousElementSibling
        if (typeof key === 'object') expandedPages.set(key, count + pageSize)
        display({ key, count: count + pageSize })
      }}
    >
      Show more · {total - count} left
    </button>
  )
  return { count, more }
}

export function BookmarkButton({ entry, wholeSense }: { entry: Entry; wholeSense?: boolean }) {
  const s = useData()
  const saved = hasBookmark(s, entry, wholeSense)
  const forms = wholeSense && saved ? s.forms?.[entry.id] : undefined
  const name =
    forms && forms.length > 1
      ? 'Unsave all forms of ' + entry.base
      : (saved ? 'Unsave ' : 'Save ') + (forms?.[0] ?? entry.ja)
  return (
    <button
      className={'icon save ' + (saved ? 'blue' : '')}
      aria-pressed={saved}
      title={name}
      aria-label={name}
      onClick={() => toggleSave(entry, wholeSense)}
    >
      <Bookmark size={19} fill={saved ? 'currentColor' : 'none'} />
    </button>
  )
}
export function Language({
  lang,
  setLang,
  detected,
}: {
  lang: SourceChoice
  setLang: (l: SourceChoice) => void
  detected?: Lang
}) {
  return (
    <select
      aria-label="Source language"
      value={lang}
      onChange={(e) => setLang(e.target.value as SourceChoice)}
    >
      <option value="auto">
        {lang === 'auto' && detected
          ? 'Auto · ' + (detected === 'en' ? 'English' : '繁體中文')
          : 'Auto-detect'}
      </option>
      <option value="en">English</option>
      <option value="zh">Traditional Chinese</option>
    </select>
  )
}
export function Levels({ p, set }: { p: Preferences; set: (patch: Partial<Preferences>) => void }) {
  const a = levels.indexOf(p.min),
    b = levels.indexOf(p.max)
  const [anchor, anchorAt] = useState<Level>()
  useEffect(() => {
    if (anchor) {
      const t = setTimeout(() => anchorAt(undefined), 4500)
      return () => clearTimeout(t)
    }
  }, [anchor])
  const pick = (level: Level) => {
    if (anchor) {
      const forward = levels.indexOf(anchor) < levels.indexOf(level)
      set({ min: forward ? anchor : level, max: forward ? level : anchor })
      anchorAt(undefined)
    } else if (a === b && level !== p.min) {
      set(levels.indexOf(level) < a ? { min: level } : { max: level })
    } else {
      set({ min: level, max: level })
      anchorAt(level)
    }
  }
  return (
    <div className="field">
      <div className="between">
        <span className="inline">
          JLPT range{' '}
          <Info text="Choose a level, then a second level to set a range. N5 is easiest and N1 is most advanced." />
        </span>
        <span className="value">{a === b ? p.min : p.min + ' – ' + p.max}</span>
      </div>
      <div
        className="levels"
        role="group"
        aria-label="JLPT difficulty"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) anchorAt(undefined)
        }}
      >
        {levels.map((level, i) => (
          <button key={level} aria-pressed={i >= a && i <= b} onClick={() => pick(level)}>
            {level}
          </button>
        ))}
      </div>
    </div>
  )
}
export function Density({ p, set }: { p: Preferences; set: (patch: Partial<Preferences>) => void }) {
  return (
    <label className="field">
      <span className="between">
        Replacement density <span className="value">{p.density}%</span>
      </span>
      <input
        className="range"
        type="range"
        min={5}
        max={30}
        step={1}
        value={p.density}
        aria-label="Replacement density"
        style={{ '--fraction': (p.density - 5) * 4 + '%' } as CSSProperties}
        onChange={(e) => set({ density: e.target.valueAsNumber })}
      />
      <span className="between limits">
        <span>5%</span>
        <span>30%</span>
      </span>
    </label>
  )
}
export function Limit({ p, set }: { p: Preferences; set: (patch: Partial<Preferences>) => void }) {
  const [draft, edit] = useState(String(p.finite))
  useEffect(() => edit(String(p.finite)), [p.finite])
  const update = (n: number) => set({ finite: n, limit: n })
  const invalid = !validLimit(draft)
  return (
    <div className="field">
      <div className="between wrap">
        <span className="inline">
          Sentence limit{' '}
          <Info text="After this many sentences with explanations, upcoming text stays in the original language." />
        </span>
        {p.limit !== null ? (
          <div className="stepper">
            <button
              className="icon"
              aria-label="Decrease limit"
              disabled={p.finite <= 1}
              onClick={() => update(p.finite - 1)}
            >
              <Minus size={15} />
            </button>
            <input
              type="text"
              inputMode="numeric"
              value={draft}
              aria-label="Unfamiliar sentences per text"
              aria-invalid={invalid}
              onChange={(e) => {
                edit(e.target.value)
                const n = validLimit(e.target.value)
                if (n) update(n)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !invalid) e.currentTarget.blur()
              }}
              onBlur={() => edit(String(p.finite))}
              style={{ width: Math.min(115, Math.max(37, draft.length * 10 + 8)) }}
            />
            <button
              className="icon"
              aria-label="Increase limit"
              disabled={p.finite === Number.MAX_SAFE_INTEGER}
              onClick={() => update(p.finite + 1)}
            >
              <Plus size={15} />
            </button>
          </div>
        ) : (
          <span className="value">Unlimited</span>
        )}
      </div>
      {invalid && <small role="alert">Enter a positive whole number.</small>}
      <label className="check">
        <input
          type="checkbox"
          checked={p.limit === null}
          onChange={(e) => set({ limit: e.target.checked ? null : p.finite })}
        />
        No limit
      </label>
    </div>
  )
}
export function FontSize() {
  const { size } = useData()
  return (
    <div className="between font-size">
      <span>Text size</span>
      <div className="stepper">
        <button
          className="icon"
          aria-label="Smaller text"
          disabled={size <= 15}
          onClick={() => change({ size: size - 2 })}
        >
          <Minus size={16} />
        </button>
        <span>{size}</span>
        <button
          className="icon"
          aria-label="Larger text"
          disabled={size >= 31}
          onClick={() => change({ size: size + 2 })}
        >
          <Plus size={16} />
        </button>
      </div>
    </div>
  )
}
export function Theme() {
  const { theme } = useData()
  return (
    <div className="segments">
      {(['light', 'dark', 'system'] as const).map((t) => (
        <button key={t} aria-pressed={t === theme} onClick={() => change({ theme: t })}>
          {t}
        </button>
      ))}
    </div>
  )
}
export function LanguageMenu({
  lang,
  auto,
  setLang,
}: {
  lang: Lang
  auto: boolean
  setLang: (l: SourceChoice) => void
}) {
  const name = lang === 'en' ? 'English' : '繁體中文'
  return (
    <Menu
      label={'Reading languages, ' + (auto ? 'Auto ' : '') + name + ' → Japanese'}
      wrap="language-menu"
      button={
        <>
          {auto && <span className="auto-label">{'Auto '}</span>}
          <span className={'flag ' + lang} />
          <span className="lang-name">{name}</span>
          <span className="to">→</span>
          <span className="flag ja" />
          <span className="lang-name">Japanese</span>
          <ChevronDown size={15} />
        </>
      }
    >
      {(close) => (
        <>
          <small>Source language</small>
          {(['auto', 'en', 'zh'] as const).map((l) => (
            <button
              className="option"
              aria-pressed={l === (auto ? 'auto' : lang)}
              key={l}
              onClick={() => {
                setLang(l)
                close()
              }}
            >
              {l === 'auto' ? (
                <Languages className="source-auto" size={20} />
              ) : (
                <span className={'flag ' + l} />
              )}
              {l === 'auto' ? 'Auto-detect' : l === 'en' ? 'English' : 'Traditional Chinese'}
              {(auto ? 'auto' : lang) === l && <Check size={16} />}
            </button>
          ))}
        </>
      )}
    </Menu>
  )
}
