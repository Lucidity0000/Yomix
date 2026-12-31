import { SelectionTools, selectedText } from './SelectionTools'
import { Popup } from './Popup'
import { Gloss } from './Gloss'
import { Pronounce, usePlayback, voiceMessage } from './Playback'
import type { PassageProps } from './Passage'
import type { MediaMode } from './media/Media'
import { Clapperboard, PanelsTopLeft, FolderOpen, Blend } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useReducer, useMemo } from 'react'
import type { RefObject } from 'react'
import { readingText, type TextRun } from './ReadingText'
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
  MousePointerClick,
  Sparkles,
  Volume2,
  Square,
} from 'lucide-react'
import type { Match, Preferences } from './types'
import { detectLanguage, type SourceChoice } from './language'
import { change, useData, notify } from './store'
import { samples, type Story } from './stories'
import { rejectionKey } from './engine'
import { Unit } from './session'
import {
  BookmarkButton,
  Density,
  Dialog,
  FontSize,
  Language,
  Levels,
  Limit,
  Menu,
  Switch,
  Theme,
  useWordPage,
} from './ui'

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

function QuickSettings({ open, unit, redraw }: { open: () => void; unit: Unit; redraw: () => void }) {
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
        <div className="field immersion">
          <label className="between">
            Immersion
            <select
              aria-label="Immersion"
              disabled={!on}
              value={
                unit.immersion.trial !== undefined
                  ? 'trial'
                  : unit.immersion.frequency
                    ? 'occasional'
                    : 'mixed'
              }
              onChange={(e) => {
                unit.immersion.setFrequency(e.target.value === 'occasional' ? 10 : 0)
                redraw()
              }}
            >
              <option value="mixed">Mixed</option>
              {unit.immersion.trial !== undefined && <option value="trial">One sentence</option>}
              <option value="occasional">Occasional sentences</option>
            </select>
          </label>
          {unit.immersion.frequency > 0 && (
            <div className="inline rates">
              {([10, 25, 50] as const).map((n) => (
                <button
                  key={n}
                  aria-pressed={unit.immersion.frequency === n}
                  onClick={() => {
                    unit.immersion.setFrequency(n)
                    redraw()
                  }}
                >
                  {n}%
                </button>
              ))}
            </div>
          )}
          {unit.immersion.frequency > 0 && (
            <small>Applies to upcoming eligible sentences in this text.</small>
          )}
        </div>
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

type Active = { m: Match; el: HTMLElement; mode: 'preview' | 'strip' | 'pinned' }

function NewText({
  onOpen,
  close,
  story,
  editing,
}: {
  onOpen: (s: Story, autoLanguage: boolean) => void
  close: () => void
  story: Story
  editing: boolean
}) {
  const [value, edit] = useState(editing ? story.text : '')
  const s = useData()
  const [choice, choose] = useState<SourceChoice>(s.autoLanguage ? 'auto' : story.lang)
  const [title, name] = useState(editing ? story.title : '')
  const [selection, selected] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    // Mobile selection handles can move without a keyup or mouseup event.
    const field = input.current!
    const read = () => selected(field.value.slice(field.selectionStart, field.selectionEnd))
    field.addEventListener('select', read)
    field.addEventListener('selectionchange', read)
    return () => {
      field.removeEventListener('select', read)
      field.removeEventListener('selectionchange', read)
    }
  }, [])
  const source = selection.trim() ? selection : value
  const lang = choice === 'auto' ? detectLanguage(source, story.lang) : choice
  function update(text: string) {
    edit(text)
    selected('')
  }
  return (
    <Dialog title={editing ? 'Edit text' : 'New text'} close={close}>
      <div className="stack">
        <div className="between wrap source-choice">
          <label htmlFor="article">Original text</label>
          <Language lang={choice} setLang={choose} detected={source.trim() ? lang : undefined} />
        </div>
        <Ocr
          lang={lang}
          autoLanguage={choice === 'auto'}
          append={(text) => update(value ? value + '\n' + text : text)}
        />
        <textarea
          ref={input}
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
              onOpen(
                {
                  id: 'custom-' + Date.now(),
                  title: title.trim() || (lang === 'en' ? 'My text' : '我的文章'),
                  category: selection.trim() ? 'Selection' : 'My text',
                  text: source,
                  lang,
                },
                choice === 'auto',
              )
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

export function holdProps(hold: (v: boolean) => void) {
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
export function useReveal(shortcut: string) {
  const [reveal, hold] = useState(false)
  useEffect(() => {
    if (!shortcut) return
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
  const key =
    unit.immersion.frequency + ':' + matches.map((m) => rejectionKey(m) + (m.full ? 'f' : '')).join(',')
  useLayoutEffect(() => {
    if (!body.current) return
    const observer = new IntersectionObserver((items) => {
      for (const item of items)
        if (item.isIntersecting) {
          const marker = (item.target as HTMLElement).dataset.plan
          if (marker !== undefined) {
            unit.immersion.visit(Number(marker), false)
            observer.unobserve(item.target)
            continue
          }
          const start = Number((item.target as HTMLElement).dataset.at)
          if (item.target.classList.contains('sentence-word')) unit.immersion.visit(start, true)
          // Visibility affects future limit checks only. Rerendering the
          // entire document as each line scrolls into view does no work.
          unit.appeared.add(start)
          observer.unobserve(item.target)
        }
    })
    body.current.querySelectorAll('[data-at],[data-plan]').forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [unit, key, body])
}

export function Reader({
  doc,
  load = () => {},
  settings = () => {},
  embedded,
  openMedia,
}: {
  doc: Document
  embedded?: PassageProps
  openMedia?: (mode: MediaMode) => void
  load?: (s: Story, autoLanguage?: boolean) => void
  settings?: (tab?: Tab) => void
}) {
  const { story, unit } = doc
  const s = useData()
  const [modal, show] = useState<'new' | 'edit' | 'prefs' | null>(null)
  const [, redraw] = useReducer((n) => n + 1, 0)
  const [shared, clearShared] = useState(
    story.category === 'Shared' || story.id.startsWith('selection-') ? story.text : undefined,
  )
  const [study, focusTerm] = useState<Match>()
  const [active, activate] = useState<Active>()
  const [held, hold] = useReveal(embedded ? '' : s.shortcut)
  const reveal = embedded?.reveal ?? held
  const [offer, suggest] = useState<{ prefs: string; changes: Partial<Preferences> }>()
  const prefsKey = JSON.stringify(s.prefs)
  const suggestion = offer?.prefs === prefsKey ? offer.changes : undefined
  useEffect(() => {
    if (offer && (!suggestion || !s.adaptive)) suggest(undefined)
  }, [offer, suggestion, s.adaptive])
  const body = useRef<HTMLDivElement>(null)
  const engine = useAutomaticChecks(s, !embedded)
  const mixed = unit.getMatches(s, !!engine, !embedded)
  const minutes = useMemo(() => {
    if (embedded) return 0
    const length = story.lang === 'en' ? story.text.split(/\s+/).length : story.text.length
    return Math.max(1, Math.ceil(length / 180))
  }, [story.lang, story.text, !!embedded])
  const immersion = unit.immersion
  const plans = embedded ? [] : immersion.eligible(s, unit.rejected)
  const matches = immersion.apply(mixed, plans, unit.sections, unit.appeared, s.prefs.limit)
  const enabled = !s.paused && s.sites.reader.status === 'enabled'
  const lang = s.explainLang === 'source' ? story.lang : s.explainLang
  const eligible = matches.filter(
    (m) => unit.appeared.has(m.start) || !unit.sections.atLimit(m, s.prefs.limit),
  )
  const checks = useChecks(body, unit, s, eligible, !!modal || !!study, engine)
  const busy = checks.busy
  const pending = (m: Match) => !m.full && checks.pending(m)
  const available = eligible.filter((m) => !pending(m))
  const allowed = new Set(eligible)
  useVisible(body, unit, available)
  const byId = new Map<string, Match>()
  if (!embedded) for (const m of available) if (!byId.has(m.entry.id)) byId.set(m.entry.id, m)
  const { count, more } = useWordPage(byId.size, doc)
  const list: Match[] = []
  for (const m of byId.values()) {
    list.push(m)
    if (list.length === count) break
  }
  const hovering = useRef<number | undefined>(undefined)
  const leaving = useRef<number | undefined>(undefined)
  const previewLogged = useRef<Match | undefined>(undefined)
  const clear = useCallback(() => {
    clearTimeout(hovering.current)
    clearTimeout(leaving.current)
    hovering.current = undefined
    leaving.current = undefined
  }, [])
  const closed = useRef(embedded?.onClose)
  closed.current = embedded?.onClose
  const close = useCallback(() => {
    clear()
    closed.current?.()
    previewLogged.current = undefined
    activate(undefined)
  }, [clear])
  useEffect(() => {
    const cancel = () => clearTimeout(hovering.current)
    window.addEventListener('blur', cancel)
    window.addEventListener('scroll', cancel, true)
    document.addEventListener('visibilitychange', cancel)
    return () => {
      clear()
      window.removeEventListener('blur', cancel)
      window.removeEventListener('scroll', cancel, true)
      document.removeEventListener('visibilitychange', cancel)
    }
  }, [clear])
  useEffect(() => {
    if (reveal && active?.mode !== 'pinned') close()
  }, [reveal, active, close])
  const live = active && available.includes(active.m) ? active : undefined
  const { playing, play, stop } = usePlayback<Match>(unit, () => notify(voiceMessage(lang)))
  const audible = (m: Match) => m.full || !unit.recall.has(m.start) || unit.revealed.has(m.start)
  const listenable = available.filter(audible)
  useEffect(() => {
    if (playing && (live || modal || reveal || !listenable.includes(playing))) stop()
  }, [playing, live, modal, reveal, listenable, stop])
  const studying = study && available.includes(study)
  useEffect(() => {
    if (study && !studying) focusTerm(undefined)
  }, [study, studying])
  useEffect(() => {
    if (active) clearShared(undefined)
    if (active && !live) close()
  }, [live, active, close])
  function explain(m: Match) {
    unit.explain(m)
    redraw()
    const changes = adapt(s, unit.count, m.entry.id)
    suggest(changes ? { prefs: prefsKey, changes } : undefined)
  }
  useEffect(() => {
    if (live?.mode !== 'preview' || previewLogged.current === live.m) return
    const timer = window.setTimeout(() => {
      if (!document.hidden && !leaving.current && !reveal && live.el.isConnected) {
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
  function preview(m: Match, el: HTMLButtonElement, e: React.PointerEvent<HTMLElement>) {
    if (
      playing ||
      e.buttons ||
      e.pointerType !== 'mouse' ||
      reveal ||
      live?.mode === 'pinned' ||
      live?.mode === 'strip'
    )
      return
    if (live?.m === m) {
      enter()
      return
    }
    close()
    hovering.current = window.setTimeout(() => {
      if (!document.hidden && window.getSelection()?.isCollapsed && el.isConnected && el.matches(':hover'))
        activate({ m, el, mode: 'preview' })
    }, 220)
  }
  const pin = (m: Match, el: HTMLElement) => {
    clear()
    unit.appeared.add(m.start)
    embedded?.onExplain?.()
    activate({ m, el, mode: 'pinned' })
    if (previewLogged.current !== m) explain(m)
    previewLogged.current = undefined
  }
  const runs: TextRun[] = []
  const buttons = new Map<number, Match>()
  const chosen = new Set(matches.filter((m) => m.full).map((m) => m.start))
  const markers = immersion.frequency ? plans.filter((p) => !chosen.has(p.start)) : []
  let marker = 0
  let cursor = 0
  function markPlans(to: number) {
    while (marker < markers.length && markers[marker].start <= to) {
      const at = markers[marker++].start
      if (at >= cursor) runs.push({ kind: 'plan', start: at, end: at })
    }
  }
  for (const m of matches) {
    const { entry, start, end } = m
    markPlans(start)
    cursor = end
    if (!allowed.has(m)) {
      runs.push({ kind: 'original', start, end })
      continue
    }
    if (pending(m)) {
      runs.push({ kind: 'pending', start, end })
      continue
    }
    buttons.set(start, m)
    const reverse = !m.full && unit.recall.has(start)
    const revealed = m.full ? immersion.revealed : unit.revealed
    const flipped = revealed.has(start) !== reverse
    const current = live?.m === m
    runs.push({
      kind: 'word',
      start,
      end,
      key: rejectionKey(m),
      current,
      replacement: flipped || reveal ? undefined : (m.full ?? entry.ja),
      className:
        'word' +
        (m.full ? ' sentence-word' : '') +
        (flipped ? ' flipped' : '') +
        (reverse && flipped ? ' recall' : '') +
        (current ? ' current' : '') +
        (playing === m ? ' speaking' : '') +
        (reveal ? ' revealed' : ''),
    })
  }
  markPlans(story.text.length)
  // One set of handlers per passage. Resolve actions against the current
  // matches even when a block's displayed text did not change.
  function hit(target: EventTarget) {
    if (!(target instanceof HTMLButtonElement) || target.dataset.at === undefined) return
    const m = buttons.get(Number(target.dataset.at))
    if (m) return { m, el: target }
  }
  const trial =
    live &&
    plans.find(
      (m) => m.sentence === live.m.sentence && (live.m.full || !unit.sections.atLimit(m, s.prefs.limit)),
    )
  const popup = (
    <>
      {' '}
      {live && (
        <Popup
          anchor={live.el}
          preview={live.mode === 'preview'}
          pinned={live.mode === 'pinned'}
          leave={leave}
          enter={enter}
          close={close}
        >
          {live.mode === 'strip' && (
            <Pronounce key={rejectionKey(live.m)} entry={live.m.entry} sentence={live.m.full} lang={lang} />
          )}
          {live.mode !== 'strip' && (
            <>
              <div className="buttons">
                <BookmarkButton entry={live.m.entry} />
                <button className="icon" aria-label="Close explanation" onClick={close}>
                  <X size={18} />
                </button>
              </div>
              {live.m.full && (
                <div className="sentence-context" lang="ja">
                  {live.m.full}
                </div>
              )}
              <Gloss
                key={rejectionKey(live.m)}
                entry={live.m.entry}
                lang={lang}
                collections
                passage={story.text.slice(Math.max(0, live.m.start - 70), live.m.end + 30)}
              />
              {live.mode === 'pinned' && !embedded && !live.m.full && (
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
          {live.mode !== 'preview' && trial && (
            <button
              className="try-sentence link"
              onClick={() => {
                if (live.m.full) immersion.setFrequency(0)
                else {
                  immersion.setFrequency(0)
                  immersion.trial = trial.start
                }
                close()
              }}
            >
              <Blend size={15} />
              {live.m.full ? 'Return to mixed' : 'Try this sentence'}
            </button>
          )}
          {live.mode === 'pinned' && embedded?.resume && (
            <button
              className="link study"
              onClick={() => {
                close()
                embedded.resume?.()
              }}
            >
              Resume
            </button>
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
                unit.master(live.m.target ?? live.m)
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
                unit.reject(live.m.target ?? live.m)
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
    </>
  )
  const passage = (
    <>
      {' '}
      <div
        className="prose"
        ref={body}
        lang={story.lang === 'zh' ? 'zh-TW' : 'en'}
        style={{ fontSize: s.size }}
        onPointerOver={(e) => {
          const word = hit(e.target)
          if (word && audible(word.m)) preview(word.m, word.el, e)
        }}
        onPointerOut={(e) => {
          if (hit(e.target)) leave()
        }}
        onClick={(e) => {
          const word = hit(e.target)
          if (!word || reveal || !window.getSelection()?.isCollapsed) return
          const { m, el } = word
          if (live?.mode !== 'preview') previewLogged.current = undefined
          clear()
          unit.appeared.add(m.start)
          const revealed = m.full ? immersion.revealed : unit.revealed
          if (revealed.has(m.start)) revealed.delete(m.start)
          else revealed.add(m.start)
          const reverse = !m.full && unit.recall.has(m.start)
          embedded?.onReveal?.(revealed.has(m.start) !== reverse)
          activate({ m, el, mode: 'strip' })
        }}
        onKeyDown={(e) => {
          const word = hit(e.target)
          if (!word) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            pin(word.m, word.el)
          }
          if (e.key === 'Tab' && !e.shiftKey && live?.m === word.m) {
            const action = document.querySelector<HTMLButtonElement>(
              '.popup .popup-actions .blue, .popup:not(.strip) button',
            )
            if (action) {
              e.preventDefault()
              action.focus()
            }
          }
        }}
        onCopy={(e) => {
          const text = selectedText(body.current!)
          if (text) {
            e.preventDefault()
            e.clipboardData.setData('text/plain', text)
          }
        }}
        tabIndex={-1}
      >
        {readingText(story.text, story.lang, runs)}
      </div>
      {enabled && !live && (
        <SelectionTools
          body={body}
          lang={story.lang}
          shared={shared}
          onExplain={embedded?.onExplain}
          onClose={() => {
            clearShared(undefined)
            embedded?.onClose?.()
          }}
          read={
            embedded
              ? undefined
              : (text) =>
                  load({
                    title: 'Selected text',
                    category: 'Selection',
                    lang: s.autoLanguage ? detectLanguage(text, story.lang) : story.lang,
                    text,
                    id: 'selection-' + Date.now(),
                  })
          }
        />
      )}
    </>
  )
  if (embedded)
    return (
      <>
        {passage}
        {popup}
      </>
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
            <Menu
              label="Open file"
              wrap="file-menu"
              side="left"
              button={
                <>
                  <FolderOpen size={18} />
                  <span>Open file</span>
                  <ChevronDown size={15} />
                </>
              }
            >
              {(dismiss) => (
                <>
                  <small>Read a local file</small>
                  {(
                    [
                      ['book', 'Book mode', BookOpen],
                      ['manga', 'Manga mode', PanelsTopLeft],
                      ['video', 'Video subtitles', Clapperboard],
                    ] as const
                  ).map(([mode, title, Icon]) => (
                    <button
                      key={mode}
                      className="option"
                      onClick={() => {
                        dismiss()
                        openMedia?.(mode)
                      }}
                    >
                      <Icon size={17} />
                      {title}
                    </button>
                  ))}
                </>
              )}
            </Menu>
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
              aria-description="Hold to see the originals, then release to restore your reading mix."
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
            {!!listenable.length && (
              <button
                className="speak listen-replacements"
                aria-label={playing ? 'Stop pronunciation' : 'Listen to replacements'}
                title={playing ? 'Stop pronunciation' : 'Pronounce Japanese replacements in order'}
                onClick={
                  playing
                    ? stop
                    : () => {
                        close()
                        play(
                          listenable.map((match) => ({
                            key: match,
                            text: match.full ?? match.entry.kana,
                          })),
                        )
                      }
                }
              >
                {playing ? <Square size={15} /> : <Volume2 size={17} />}
                <span>{playing ? 'Stop' : 'Listen'}</span>
              </button>
            )}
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
          {passage}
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
                  : 'Tap a highlight for the original or select text to translate.'}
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
        <QuickSettings redraw={redraw} open={() => settings()} unit={unit} />
        <section className="panel words-card">
          <div className="side-head">
            <h2>
              <Languages size={21} />
              In this text <span className="pill">{byId.size}</span>
            </h2>
          </div>
          <div className="word-list">
            {!list.length && (
              <div className="no-words">
                {enabled ? 'No matches for these preferences.' : 'Resume the overlay to see words here.'}
              </div>
            )}
            {list.map((m) =>
              !m.full && unit.recall.has(m.start) && !unit.revealed.has(m.start) ? (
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
                    onClick={(e) => pin(m, e.currentTarget)}
                  >
                    <span className="jp-row">
                      <b lang="ja">{m.entry.ja}</b>
                      <span lang="ja">{m.entry.kana}</span>
                    </span>
                    <span>{m.entry.meaning[lang]}</span>
                  </button>
                  <button
                    className="icon speak"
                    aria-label={playing === m ? 'Stop ' + m.entry.ja : 'Listen to ' + m.entry.ja}
                    title={playing === m ? 'Stop' : 'Pronounce ' + m.entry.ja}
                    onClick={
                      playing === m
                        ? stop
                        : () => {
                            close()
                            play([{ key: m, text: m.entry.kana }])
                          }
                    }
                  >
                    {playing === m ? <Square size={15} /> : <Volume2 size={18} />}
                  </button>
                  <BookmarkButton entry={m.entry} />
                </div>
              ),
            )}
            {more}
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
            redraw={redraw}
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
      {popup}
    </main>
  )
}
