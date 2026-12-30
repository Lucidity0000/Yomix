import { useCallback, useEffect, useLayoutEffect, useRef, useState, useReducer } from 'react'
import type { ReactNode, RefObject } from 'react'
import {
  BookOpen,
  BookOpenText,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock3,
  Copy,
  Eye,
  Flag,
  Languages,
  Lightbulb,
  Plus,
  SlidersHorizontal,
  X,
  PencilLine,
  TextSelect,
  MousePointerClick,
  Sparkles,
} from 'lucide-react'
import type { Entry, Match, Lang, Preferences } from './types'
import { change, useData, notify } from './store'
import { samples, type Story } from './stories'
import { rejectionKey } from './engine'
import { Unit } from './session'
import { BookmarkButton, Density, Dialog, FontSize, Language, Levels, Limit, Menu, Switch, Theme } from './ui'

import type { Tab } from './Settings'
import { suggestion as adapt } from './learning'
import { useAutomaticChecks, useChecks } from './ai/validate'
import { Tutor } from './ai/Tutor'
import { Ocr } from './Ocr'
export interface Document {
  story: Story
  unit: Unit
}
export function makeDocument(story: Story): Document {
  return { story, unit: new Unit(story.text, story.lang, story.title, story.category === 'My text') }
}

function QuickSettings({ open, unit }: { open: () => void; unit: Unit }) {
  const s = useData()
  const p = s.prefs
  const set = (patch: Partial<Preferences>) => void change((old) => ({ prefs: { ...old.prefs, ...patch } }))
  const on = !s.paused && s.sites.reader.status === 'enabled'
  return (
    <section className="panel settings-card">
      <div className="between side-head">
        <h2>
          <SlidersHorizontal size={20} />
          Overlay settings
        </h2>
        {s.paused ? (
          <button className="link" onClick={() => change({ paused: false })}>
            Resume all
          </button>
        ) : (
          <Switch
            label="Japanese overlay"
            value={on}
            onChange={(v) =>
              change((old) => ({ sites: { ...old.sites, reader: { status: v ? 'enabled' : 'paused' } } }))
            }
          />
        )}
      </div>
      <div className="quick">
        <Levels p={p} set={set} />
        <Density p={p} set={set} />
        <Limit p={p} set={set} />
        {unit.count > 0 && (
          <div className="count" role="status">
            {unit.sections.partNumber && 'Part ' + unit.sections.partNumber + ' · '}
            {unit.count} {unit.count === 1 ? 'sentence' : 'sentences'} explained
            {p.limit != null && unit.count >= p.limit ? ' · New replacements paused' : ''}
          </div>
        )}
      </div>
      <button className="more" onClick={open}>
        More settings <ChevronRight size={17} />
      </button>
    </section>
  )
}

export function Gloss({ entry, lang }: { entry: Entry; lang: Lang }) {
  return (
    <>
      <div className="gloss-title">
        <b lang="ja">{entry.ja}</b>
        <span lang="ja">{entry.kana}</span>
        <span className="level-tag">{entry.level}</span>
      </div>
      <div className="meaning">{entry.meaning[lang]}</div>
      <div className="caption">{lang === 'en' ? 'Usage' : '用法'}</div>
      <p>{entry.note[lang]}</p>
      <div className="caption">{lang === 'en' ? 'Example' : '例句'}</div>
      <p lang="ja">{entry.example}</p>
      {entry.exampleCredit && <small>{entry.exampleCredit}</small>}
    </>
  )
}
function Popup({
  anchor,
  children,
  preview,
  leave,
  enter,
  close,
  pinned,
}: {
  anchor: HTMLElement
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
      const a = anchor.getBoundingClientRect()
      const w = panel.offsetWidth,
        h = panel.offsetHeight
      if (a.bottom < 0 || a.top > innerHeight) {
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
  }, [anchor, close, children])
  useEffect(() => {
    const outside = (e: Event) => {
      const target = e.target as Node
      if (!box.current?.contains(target) && !anchor.contains(target)) close()
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close()
        anchor.focus({ preventScroll: true })
      }
    }
    const back = () => close()
    const scroll = () => {
      if (preview) close()
    }
    const visibility = () => {
      if (document.hidden && preview) close()
    }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', esc)
    window.addEventListener('scroll', scroll)
    document.addEventListener('visibilitychange', visibility)
    if (pinned) window.addEventListener('popstate', back)
    if (pinned && matchMedia('(pointer:coarse)').matches && !history.state?.card)
      history.pushState({ card: true }, '')
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', esc)
      window.removeEventListener('popstate', back)
      window.removeEventListener('scroll', scroll)
      document.removeEventListener('visibilitychange', visibility)
      if (pinned && history.state?.card) history.back()
    }
  }, [preview, close, anchor, pinned])
  return (
    <div
      ref={box}
      className={'popup ' + (!pinned && !preview ? 'strip' : '')}
      role="dialog"
      aria-label={pinned || preview ? 'Japanese explanation' : 'Word actions'}
      onPointerEnter={enter}
      onPointerLeave={leave}
    >
      {children}
    </div>
  )
}
type Active = { m: Match; el: HTMLElement; mode: 'preview' | 'strip' | 'pinned' }

function NewText({
  onOpen,
  close,
  story,
  editing,
}: {
  onOpen: (s: Story) => void
  close: () => void
  story: Story
  editing: boolean
}) {
  const [value, edit] = useState(editing ? story.text : '')
  const [lang, setLang] = useState<Lang>(story.lang)
  const [title, name] = useState(editing ? story.title : '')
  const manualLang = useRef(false)
  const [selection, selected] = useState('')
  function update(text: string) {
    edit(text)
    selected('')
    if (!manualLang.current && text.trim()) setLang(/[\u4e00-\u9fff]/.test(text) ? 'zh' : 'en')
  }
  return (
    <Dialog title={editing ? 'Edit text' : 'New text'} close={close}>
      <div className="stack">
        <div className="between">
          <label htmlFor="article">Original text</label>
          <Language
            lang={lang}
            setLang={(next) => {
              manualLang.current = true
              setLang(next)
            }}
          />
        </div>
        <Ocr lang={lang} append={(text) => update(value ? value + '\n' + text : text)} />
        <textarea
          autoFocus
          id="article"
          rows={9}
          value={value}
          onChange={(e) => update(e.target.value)}
          onSelect={(e) =>
            selected(value.slice(e.currentTarget.selectionStart, e.currentTarget.selectionEnd))
          }
          placeholder="Paste or type English or Traditional Chinese here…"
        />
        <input
          value={title}
          onChange={(e) => name(e.target.value)}
          aria-label="Title"
          placeholder="Title (optional)"
        />
        <small>
          Text stays on this device for this session. Select part of it to read only that selection.
        </small>
        <div className="actions">
          <button className="outline" onClick={close}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={!value.trim()}
            onClick={() => {
              onOpen({
                id: 'custom-' + Date.now(),
                title: title.trim() || (lang === 'en' ? 'My text' : '我的文章'),
                category: selection.trim() ? 'Selection' : 'My text',
                text: selection.trim() ? selection : value,
                lang,
              })
              close()
            }}
          >
            <BookOpen size={17} />
            {selection.trim() ? 'Read selection' : 'Start reading'}
          </button>
        </div>
      </div>
    </Dialog>
  )
}

// The visual tree is flat. Replace each translated run with its original when
// copying a selection, including one whose endpoints land inside a replacement.
function selectedText(el: HTMLElement): string {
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

function holdProps(hold: (v: boolean) => void) {
  return {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      hold(true)
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onLostPointerCapture: () => hold(false),
    onPointerCancel: () => hold(false),
    onPointerUp: () => hold(false),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault()
        hold(true)
      }
    },
    onKeyUp: () => hold(false),
    onBlur: () => hold(false),
  }
}
function useReveal(shortcut: string) {
  const [reveal, hold] = useState(false)
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (
        e.key === shortcut &&
        !(e.target as Element).closest('input,textarea,select,[contenteditable]') &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault()
        hold(true)
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === shortcut) hold(false)
    }
    const blur = () => hold(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', blur)
    }
  }, [shortcut])
  return [reveal, hold] as const
}
function useVisible(body: RefObject<HTMLDivElement | null>, unit: Unit, matches: Match[]) {
  const [, update] = useReducer((n) => n + 1, 0)
  const key = matches.map(rejectionKey).join(',')
  useLayoutEffect(() => {
    if (!body.current) return
    const observer = new IntersectionObserver((items) => {
      let changed = false
      for (const item of items)
        if (item.isIntersecting) {
          const start = Number((item.target as HTMLElement).dataset.at)
          if (!unit.appeared.has(start)) {
            unit.appeared.add(start)
            changed = true
          }
          observer.unobserve(item.target)
        }
      if (changed) update()
    })
    body.current.querySelectorAll('[data-at]').forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [unit, key, body])
}

export function Reader({
  doc,
  load,
  settings,
}: {
  doc: Document
  load: (s: Story) => void
  settings: (tab?: Tab) => void
}) {
  const { story, unit } = doc
  const s = useData()
  const [modal, show] = useState<'new' | 'edit' | 'prefs' | null>(null)
  const [, redraw] = useReducer((n) => n + 1, 0)
  const [study, focusTerm] = useState<Match>()
  const [active, activate] = useState<Active>()
  const [reveal, hold] = useReveal(s.shortcut)
  const [selection, select] = useState('')
  const [offer, suggest] = useState<{ prefs: string; changes: Partial<Preferences> }>()
  const prefsKey = JSON.stringify(s.prefs)
  const suggestion = offer?.prefs === prefsKey ? offer.changes : undefined
  useEffect(() => {
    if (offer && (!suggestion || !s.adaptive)) suggest(undefined)
  }, [offer, suggestion, s.adaptive])
  const body = useRef<HTMLDivElement>(null)
  const checking = useAutomaticChecks(s)
  const matches = unit.getMatches(s, checking)
  const enabled = !s.paused && s.sites.reader.status === 'enabled'
  const lang = s.explainLang === 'source' ? story.lang : s.explainLang
  const eligible = matches.filter(
    (m) => unit.appeared.has(m.start) || !unit.sections.atLimit(m, s.prefs.limit),
  )
  const { pending, busy } = useChecks(body, unit, s, eligible, !!modal || !!study, checking)
  const available = eligible.filter((m) => !pending(m))
  const allowed = new Set(eligible)
  useVisible(body, unit, available)
  const byId = new Map<string, Match>()
  for (const m of available) if (!byId.has(m.entry.id)) byId.set(m.entry.id, m)
  const list = [...byId.values()]
  const hovering = useRef<number | undefined>(undefined)
  const leaving = useRef<number | undefined>(undefined)
  const previewLogged = useRef<Match | undefined>(undefined)
  const clear = useCallback(() => {
    clearTimeout(hovering.current)
    clearTimeout(leaving.current)
    hovering.current = undefined
    leaving.current = undefined
  }, [])
  const close = useCallback(() => {
    clear()
    previewLogged.current = undefined
    activate(undefined)
  }, [clear])
  useEffect(() => {
    const cancel = () => clearTimeout(hovering.current)
    window.addEventListener('scroll', cancel)
    document.addEventListener('visibilitychange', cancel)
    return () => {
      clear()
      window.removeEventListener('scroll', cancel)
      document.removeEventListener('visibilitychange', cancel)
    }
  }, [clear])
  useEffect(() => {
    if (reveal && active?.mode !== 'pinned') close()
  }, [reveal, active, close])
  const live = active && available.includes(active.m) ? active : undefined
  const studying = study && available.includes(study)
  useEffect(() => {
    if (study && !studying) focusTerm(undefined)
  }, [study, studying])
  useEffect(() => {
    if (active && !live) close()
  }, [live, active, close])
  function explain(m: Match) {
    unit.explain(m)
    redraw()
    const changes = adapt(s, unit.count, m.entry.id)
    suggest(changes ? { prefs: prefsKey, changes } : undefined)
  }
  useEffect(() => {
    if (live?.mode !== 'preview') return
    const timer = window.setTimeout(() => {
      if (!document.hidden && !leaving.current && !reveal) {
        previewLogged.current = live.m
        explain(live.m)
      }
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [live])
  const leave = () => {
    clear()
    if (live?.mode === 'preview') leaving.current = window.setTimeout(close, 130)
  }
  const enter = () => {
    clear()
    leaving.current = undefined
  }
  function preview(m: Match, e: React.PointerEvent<HTMLElement>) {
    if (e.pointerType !== 'mouse' || reveal || live?.mode === 'pinned' || live?.mode === 'strip') return
    const el = e.currentTarget
    if (live?.m === m) {
      enter()
      return
    }
    close()
    hovering.current = window.setTimeout(() => {
      if (!document.hidden) activate({ m, el, mode: 'preview' })
    }, 220)
  }
  const pin = (m: Match, el: HTMLElement) => {
    clear()
    unit.appeared.add(m.start)
    activate({ m, el, mode: 'pinned' })
    if (previewLogged.current !== m) explain(m)
    previewLogged.current = undefined
  }
  const parts: ReactNode[] = []
  const originalRun = (start: number, end?: number) => {
    story.text
      .slice(start, end)
      .split(/(\r?\n\r?\n)/)
      .forEach((piece, i) => {
        parts.push(
          i % 2 ? (
            <span className="paragraph-break" key={start + '-' + i}>
              {piece}
            </span>
          ) : (
            piece
          ),
        )
      })
  }
  let cursor = 0
  for (const m of matches) {
    const { entry, start, end } = m
    const original = story.text.slice(start, end)
    originalRun(cursor, start)
    const shown = allowed.has(m)
    if (shown && pending(m)) {
      parts.push(
        <span key={'pending-' + start} data-check={start}>
          {original}
        </span>,
      )
      cursor = end
      continue
    }
    const reverse = unit.recall.has(start)
    const flipped = unit.revealed.has(start) !== reverse
    const content = flipped || reveal ? original : entry.ja
    parts.push(
      shown ? (
        <button
          className={
            'word' +
            (flipped ? ' flipped' : '') +
            (reverse && flipped ? ' recall' : '') +
            (live?.m === m ? ' current' : '') +
            (reveal ? ' revealed' : '')
          }
          key={rejectionKey(m)}
          data-at={start}
          data-source={original}
          lang={flipped || reveal ? story.lang : 'ja'}
          aria-expanded={live?.m === m}
          onPointerEnter={(e) => {
            if (!reverse || !flipped) preview(m, e)
          }}
          onPointerLeave={leave}
          onClick={(e) => {
            if (reveal || !window.getSelection()?.isCollapsed) return
            previewLogged.current = undefined
            clear()
            unit.appeared.add(start)
            if (unit.revealed.has(start)) unit.revealed.delete(start)
            else unit.revealed.add(start)
            activate({ m, el: e.currentTarget, mode: 'strip' })
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              pin(m, e.currentTarget)
            }
            if (e.key === 'Tab' && !e.shiftKey && live?.m === m) {
              const action = document.querySelector<HTMLButtonElement>('.popup button')
              if (action) {
                e.preventDefault()
                action.focus()
              }
            }
          }}
        >
          {content}
        </button>
      ) : (
        <span key={start}>{original}</span>
      ),
    )
    cursor = end
  }
  originalRun(cursor)
  const minutes = Math.max(
    1,
    Math.ceil((story.lang === 'en' ? story.text.split(/\s+/).length : story.text.length) / 180),
  )
  const custom = story.id.startsWith('custom-')
  return (
    <main className="workspace">
      <article className="panel paper">
        <div className="toolbar between">
          <div className="inline tools">
            <Menu
              label="Sample texts"
              side="left"
              button={
                <>
                  <BookOpenText size={19} />
                  <span>Sample texts</span>
                  <ChevronDown size={16} />
                </>
              }
            >
              {(dismiss) => (
                <>
                  <small>Sample texts</small>
                  {samples[story.lang].map((sample) => (
                    <button
                      className="option"
                      key={sample.id}
                      onClick={() => {
                        load(sample)
                        dismiss()
                      }}
                    >
                      {sample.title}
                      {story.id === sample.id && <Check size={16} />}
                    </button>
                  ))}
                </>
              )}
            </Menu>
            <span className="divider" />
            <button className="plain new" onClick={() => show('new')}>
              <Plus size={18} />
              New text
            </button>
          </div>
          <div className="inline tools right-tools">
            <Menu label="Reading appearance" button={<span className="aa">Aa</span>} className="icon">
              <div className="stack appearance">
                <FontSize />
                <Theme />
              </div>
            </Menu>
            <span className="divider" />
            <button
              className="plain reveal"
              title={'Hold ' + s.shortcut + ' to reveal all originals'}
              aria-label="Hold to reveal all originals"
              aria-pressed={reveal}
              {...holdProps(hold)}
            >
              <Eye size={18} />
              <span>Reveal all</span>
              <kbd>{s.shortcut}</kbd>
            </button>
            <button className="icon mobile" aria-label="Overlay settings" onClick={() => show('prefs')}>
              <SlidersHorizontal size={19} />
            </button>
          </div>
        </div>
        {story.image && (
          <img
            className="cover"
            src={story.image}
            alt="An Enoden train by the coast, with Mount Fuji across the bay."
          />
        )}
        <div className="reading">
          <div className="meta">
            {custom && (
              <button className="link" onClick={() => show('edit')}>
                <PencilLine size={15} />
                Edit text
              </button>
            )}
            {!custom && <span className="category">{story.category}</span>}
            <span className="dot" />
            <span className="time">
              <Clock3 size={14} />
              {minutes} min read
            </span>
          </div>
          <h1 lang={story.lang}>{story.title}</h1>
          {!enabled && (
            <div className="notice">
              <span>Overlay paused{s.paused ? ' everywhere' : ''}</span>
              <button
                onClick={() =>
                  change((old) =>
                    old.paused
                      ? { paused: false }
                      : { sites: { ...old.sites, reader: { status: 'enabled' } } },
                  )
                }
              >
                {s.paused ? 'Resume everywhere' : 'Resume'}
              </button>
            </div>
          )}
          {selection && (
            <div className="notice">
              <span>Text selected</span>
              <button
                onClick={() => {
                  load({
                    title: 'Selected text',
                    category: 'Selection',
                    lang: story.lang,
                    text: selection,
                    id: 'selection-' + Date.now(),
                  })
                  select('')
                }}
              >
                <TextSelect size={16} />
                Read selection
              </button>
            </div>
          )}
          <div
            className="prose"
            ref={body}
            lang={story.lang === 'zh' ? 'zh-TW' : 'en'}
            style={{ fontSize: s.size }}
            onCopy={(e) => {
              const text = selectedText(body.current!)
              if (text) {
                e.preventDefault()
                e.clipboardData.setData('text/plain', text)
              }
            }}
            onPointerUp={() =>
              setTimeout(() => {
                if (body.current) select(selectedText(body.current))
              }, 0)
            }
            onKeyUp={() => select(selectedText(body.current!))}
          >
            {parts}
          </div>
          {busy && (
            <div role="status" className="notice muted">
              <Sparkles size={16} />
              Checking visible phrases on this device…
            </div>
          )}
          {enabled && !matches.length && (
            <div className="notice muted">
              <CircleAlert size={18} />
              No eligible matches in this text with your current settings.
            </div>
          )}
          {suggestion && s.adaptive && (
            <div className="notice wrap">
              <Sparkles size={18} />
              {suggestion.density
                ? 'Try fewer replacements?'
                : suggestion.kinds
                  ? 'Try shorter expressions?'
                  : 'Try a narrower JLPT range?'}
              <button
                onClick={() => {
                  change((old) =>
                    old.adaptive && JSON.stringify(old.prefs) === prefsKey
                      ? { prefs: { ...old.prefs, ...suggestion } }
                      : {},
                  )
                  suggest(undefined)
                }}
              >
                {suggestion.density
                  ? 'Reduce to ' + suggestion.density + '%'
                  : suggestion.kinds
                    ? 'Allow ' + suggestion.kinds.join(' + ')
                    : 'Set ' + s.prefs.min + '–' + suggestion.max}
              </button>
              <button onClick={() => suggest(undefined)}>Not now</button>
              <button
                onClick={() => {
                  change({ adaptive: false })
                  suggest(undefined)
                }}
              >
                Stop suggesting
              </button>
            </div>
          )}
          <div className="paper-foot">
            {!!matches.length && (
              <span className="inline">
                <MousePointerClick size={17} />
                {unit.recall.size
                  ? 'Recall the Japanese for underlined phrases, then tap to check.'
                  : 'Tap a highlighted word to see the original.'}
              </span>
            )}
            <button
              className="plain"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(story.text)
                  notify('Original text copied')
                } catch {
                  notify('Select the text and use Copy.')
                }
              }}
            >
              <Copy size={16} />
              Copy original
            </button>
          </div>
        </div>
      </article>
      <aside className="rail">
        <QuickSettings open={() => settings()} unit={unit} />
        <section className="panel words-card">
          <div className="side-head">
            <h2>
              <Languages size={21} />
              In this text <span className="pill">{list.length}</span>
            </h2>
          </div>
          <div className="word-list">
            {!list.length && (
              <div className="no-words">
                {enabled ? 'No matches for these preferences.' : 'Resume the overlay to see words here.'}
              </div>
            )}
            {list.map((m) =>
              unit.recall.has(m.start) && !unit.revealed.has(m.start) ? (
                <div className="vocab-line" key={m.entry.id}>
                  <button
                    className="vocab"
                    onClick={() => {
                      unit.revealed.add(m.start)
                      redraw()
                    }}
                  >
                    <b>{story.text.slice(m.start, m.end)}</b>
                    <span>Recall Japanese · Reveal</span>
                  </button>
                </div>
              ) : (
                <div className="vocab-line" key={m.entry.id}>
                  <button
                    className="vocab"
                    title={'Explain ' + m.entry.ja}
                    aria-label={'Explain ' + m.entry.ja}
                    onClick={(e) => pin(m, e.currentTarget)}
                  >
                    <span className="jp-row">
                      <b lang="ja">{m.entry.ja}</b>
                      <span lang="ja">{m.entry.kana}</span>
                    </span>
                    <span>{m.entry.meaning[lang]}</span>
                  </button>
                  <BookmarkButton entry={m.entry} />
                </div>
              ),
            )}
          </div>
        </section>
      </aside>
      <button
        className="floating mobile"
        aria-label="Hold to show originals"
        aria-pressed={reveal}
        {...holdProps(hold)}
      >
        <Eye size={22} />
      </button>
      {(modal === 'new' || modal === 'edit') && (
        <NewText story={story} editing={modal === 'edit'} onOpen={load} close={() => show(null)} />
      )}
      {modal === 'prefs' && (
        <Dialog title="Reading preferences" close={() => show(null)}>
          <QuickSettings
            open={() => {
              show(null)
              settings()
            }}
            unit={unit}
          />
        </Dialog>
      )}
      {study && studying && (
        <Tutor
          unit={unit}
          m={study}
          lang={lang}
          close={() => focusTerm(undefined)}
          setup={() => {
            focusTerm(undefined)
            settings('Translation & tutor')
          }}
        />
      )}
      {live && (
        <Popup
          anchor={live.el}
          preview={live.mode === 'preview'}
          pinned={live.mode === 'pinned'}
          leave={leave}
          enter={enter}
          close={close}
        >
          {live.mode !== 'strip' && (
            <>
              <div className="buttons">
                <BookmarkButton entry={live.m.entry} />
                <button className="icon" aria-label="Close explanation" onClick={close}>
                  <X size={18} />
                </button>
              </div>
              <Gloss entry={live.m.entry} lang={lang} />
              {live.mode === 'pinned' && (
                <button
                  className="link study"
                  onClick={() => {
                    close()
                    focusTerm(live.m)
                  }}
                >
                  <Sparkles size={15} />
                  Study with tutor
                </button>
              )}
            </>
          )}
          <div className="popup-actions">
            {live.mode !== 'pinned' && (
              <button className="blue" onClick={() => pin(live.m, live.el)}>
                <Lightbulb size={17} />
                Explain
              </button>
            )}
            <button
              onClick={() => {
                unit.master(live.m)
                close()
              }}
            >
              <CheckCheck size={17} />
              Too easy
            </button>
            {live.mode === 'strip' && <BookmarkButton entry={live.m.entry} />}
            <button
              className="flag-action"
              title="Doesn’t fit here"
              aria-label="Doesn’t fit here"
              onClick={() => {
                unit.reject(live.m)
                close()
                notify('Original restored in this context for this session.')
              }}
            >
              <Flag size={15} />
              {live.mode === 'pinned' && 'Doesn’t fit here'}
            </button>
          </div>
        </Popup>
      )}
    </main>
  )
}
