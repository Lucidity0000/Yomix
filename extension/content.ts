import { OverlayChecks, overlayModel } from '../src/ai/overlay'
import type { CheckRequest } from './relay'
import { recallOpportunities, rememberRejection, wasRejected, resetCorrections } from '../src/learning'
import { candidates, rejectionKey, sample } from '../src/engine'
import { normalizeState, type State, type Match } from '../src/types'
import { allowed, read, key, change } from './shared'
import {
  placement,
  protectedPage,
  selectedText,
  visibleParagraphs,
  type Paragraph,
  type Fragment,
} from './surface'
import style from './overlay.css'

type Unit = { explained: Map<string, Set<string>>; seen: Set<string> }
type Progress = {
  unit: Unit
  id: number
  signature: string
  recall: Set<string>
  originals: Set<string>
  rejected: Set<string>
  displayed: Set<string>
  hidden: Set<string>
}
type Block = Progress & { text: string; matches: Match[]; keys?: Map<Match, string> }
type Journal = Progress & { chosen: Map<string, boolean>; sentences: Map<string, number> }
type Token = {
  block: Block
  match: Match
  button: HTMLButtonElement
  source: string
  anchor?: { node: Text; offset: number }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', label = '') {
  const element = document.createElement(tag)
  element.className = cls
  if (label) element.textContent = label
  return element
}
function control(label: string, activity: () => void, cls = 'control') {
  const button = el('button', cls, label)
  button.type = 'button'
  button.onclick = activity
  return button
}
function unit(): Unit {
  return { explained: new Map(), seen: new Set() }
}
function sentence(token: Token) {
  return token.block.id + '/' + token.match.sentence
}
function occurrence(block: Block, m: Match) {
  return block.keys?.get(m) ?? rejectionKey(m)
}
function count(session: Unit) {
  return [...session.explained.values()].filter((set) => set.size).length
}

function install() {
  let state: State
  let permission = false
  let ready = false
  let manual: Block | null = null
  let panelTop = 0
  let cache = new WeakMap<Element, Journal>()
  let nodeIds = new WeakMap<Text, number>()
  let nextNode = 0
  let nextSentence = 0
  let units = new WeakMap<Element, Unit>()
  let splitArticles = new WeakMap<Element, boolean>()
  let sequence = 0
  let currentUrl = location.href
  let active: Token | undefined
  let pending: Token | undefined
  let previewStart = 0
  let previewLogged = false
  let pinned = false
  let reveal = false
  let previewTimer: number, lookupTimer: number, leaveTimer: number, debounce: number, toastTimer: number
  let batteryLow = false
  const host = el('div')
  const root = host.attachShadow({ mode: 'closed' })
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(style)
  root.adoptedStyleSheets = [sheet]
  const ui = el('div', 'ui')
  const content = el('div')
  const card = el('div', 'box card')
  const toast = el('div', 'box toast')
  const tokens: Token[] = []
  const counter = el('small')
  const prefersDark = window.matchMedia('(prefers-color-scheme:dark)')
  card.setAttribute('role', 'dialog')
  card.setAttribute('aria-label', 'Japanese expression')
  toast.setAttribute('role', 'status')
  root.append(ui)
  ui.append(content)
  function theme() {
    ui.classList.toggle('dark', state.theme === 'dark' || (state.theme === 'system' && prefersDark.matches))
    ui.style.setProperty('--size', state.size + 'px')
  }
  prefersDark.addEventListener('change', theme)
  function eligible(isSelection = !!manual) {
    return (
      state &&
      ready &&
      chrome.runtime?.id &&
      (permission || isSelection) &&
      allowed(state, new URL(location.href), isSelection) &&
      !chrome.extension.inIncognitoContext &&
      !protectedPage()
    )
  }
  let requestId = 0
  let checkTimer: number
  let waitingToPaint = false
  const checks = new OverlayChecks(async (model, ctx, signal) => {
    signal.throwIfAborted()
    if (manual || !eligible(false) || overlayModel(state, batteryLow) !== model)
      throw new Error('Unavailable')
    const id = ++requestId
    const cancel = () => {
      if (chrome.runtime?.id)
        void chrome.runtime.sendMessage({ type: 'cancel', id } satisfies CheckRequest).catch(() => {})
    }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      const text = await chrome.runtime.sendMessage({
        type: 'check',
        id,
        model,
        ctx,
        erase: state.eraseRevision ?? 0,
        revision: state.overlayCacheRevision ?? 0,
      } satisfies CheckRequest)
      signal.throwIfAborted()
      if (typeof text !== 'string') throw new Error('Unavailable')
      return text
    } finally {
      signal.removeEventListener('abort', cancel)
    }
  }, updateChecks)
  // A completion can only trigger a fresh scan. Never replace an explanation,
  // interrupt a keyboard interaction or paint geometry from an earlier frame.
  function updateChecks() {
    clearTimeout(checkTimer)
    checkTimer = window.setTimeout(() => {
      if (manual || !eligible(false)) return
      if (active || pending || reveal || root.activeElement) {
        waitingToPaint = true
        return
      }
      render()
    }, 160)
  }
  function resumeChecks() {
    if (!waitingToPaint) return
    waitingToPaint = false
    updateChecks()
  }
  root.addEventListener('focusout', resumeChecks)
  function cancelChecks(clear = false) {
    waitingToPaint = false
    clearTimeout(checkTimer)
    if (clear) checks.clear()
    else checks.retain(new Set())
  }
  function prefs() {
    return { ...state.prefs, ...state.sites[location.hostname]?.profile }
  }
  function savings() {
    return state.battery === 'on' || (state.battery === 'auto' && batteryLow)
  }
  function signature() {
    const { min, max, kinds, density, register, topics } = prefs()
    return JSON.stringify([
      state.language,
      min,
      max,
      kinds,
      density,
      register,
      topics,
      state.wishlist,
      state.reverse,
    ])
  }

  function progress(session: Unit): Progress {
    return {
      unit: session,
      id: sequence++,
      signature: signature(),
      rejected: new Set(),
      originals: new Set(),
      recall: new Set(),
      displayed: new Set(),
      hidden: new Set(),
    }
  }
  function manualBlock(text: string, existing?: Block): Block {
    if (existing?.signature === signature()) return existing
    const b: Block = existing ?? { ...progress(unit()), text, matches: [] }
    b.signature = signature()
    b.matches = sample(text, state.language, prefs(), state, { seed: String(b.id), rejected: b.rejected })
    b.originals.clear()
    b.recall.clear()
    const recall = recallOpportunities(b.matches, state, String(b.id))
    for (const m of b.matches)
      if (recall.has(m.start)) {
        b.originals.add(rejectionKey(m))
        b.recall.add(rejectionKey(m))
      }
    return b
  }
  // A paragraph's visible fragments change as it scrolls. Keep its original
  // sampling decisions, reveal state and sentence IDs keyed by source node and
  // UTF-16 offset. No page content is retained in this journal.
  function automaticBlock({ parent, unit: section, text, pieces }: Paragraph) {
    // Feed entries keep a common limit. For a standalone long article
    // without explicit section boundaries, use each paragraph. Freeze the
    // initial classification so resizing or appending text won't reset it.
    if (section.matches('article:not([role])')) {
      let split = splitArticles.get(section)
      if (split === undefined) {
        const inFeed =
          section.closest('[role=feed], [role=list], [role=listitem], li') ||
          (section.parentElement?.querySelectorAll(':scope > article').length ?? 0) > 1
        split = !inFeed && section.getBoundingClientRect().height >= innerHeight * 2
        splitArticles.set(section, split)
      }
      if (split) section = parent
    }
    const session = units.get(section) ?? unit()
    units.set(section, session)
    let journal = cache.get(parent)
    if (!journal || journal.unit !== session) {
      journal = { ...progress(session), chosen: new Map(), sentences: new Map() }
      cache.set(parent, journal)
    }
    const j = journal
    if (j.signature !== signature()) {
      j.signature = signature()
      j.chosen.clear()
      j.originals.clear()
      j.recall.clear()
    }
    const keys = new Map<Match, string>()
    const block: Block = { ...j, text, matches: [], keys }
    const rows: { match: Match; piece: Fragment; key: string }[] = []
    const grouping = new Map<number, number>()
    let pieceIndex = 0
    for (const match of candidates(text, state.language, prefs(), state)) {
      while (pieces[pieceIndex]?.end <= match.start) pieceIndex++
      const piece = pieces[pieceIndex]
      if (!piece || match.start < piece.start || match.end > piece.end) continue
      let id = nodeIds.get(piece.node)
      if (id === undefined) {
        id = nextNode++
        nodeIds.set(piece.node, id)
      }
      const start = piece.offset + match.start - piece.start
      const key = id + '/' + start + '/' + (match.end - match.start) + '/' + match.entry.id
      const sentenceId = j.sentences.get(key)
      if (sentenceId !== undefined) grouping.set(match.sentence, sentenceId)
      rows.push({ match, piece, key })
    }
    // Only sample newly exposed candidates. Repeated renders, a battery
    // transition and lookups cannot shuffle decisions already made.
    if (rows.some((r) => !j.chosen.has(r.key))) {
      const seed = String(j.id)
      const sampled = sample(text, state.language, prefs(), state, {
        seed,
        automatic: true,
        battery: savings(),
      })
      const selected = new Set(sampled.map(rejectionKey))
      const prompts = recallOpportunities(sampled, state, seed)
      for (const { match, key } of rows) {
        if (j.chosen.has(key)) continue
        j.chosen.set(key, selected.has(rejectionKey(match)))
        if (prompts.has(match.start)) {
          j.recall.add(key)
          j.originals.add(key)
        }
      }
    }
    const chosen = []
    for (const row of rows) {
      const { match, key } = row
      if (!grouping.has(match.sentence)) grouping.set(match.sentence, nextSentence++)
      const id = grouping.get(match.sentence)!
      j.sentences.set(key, id)
      match.sentence = id
      if (j.chosen.get(key)) {
        block.matches.push(match)
        keys.set(match, key)
        chosen.push(row)
      }
    }
    return { block, chosen }
  }
  function message(text: string, action?: () => void, label = 'Undo') {
    toast.replaceChildren(text)
    if (action)
      toast.append(
        control(label, () => {
          toast.remove()
          action()
        }),
      )
    ui.append(toast)
    clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => toast.remove(), 6500)
  }
  function dismiss() {
    clearTimeout(previewTimer)
    clearTimeout(lookupTimer)
    lookupTimer = 0
    clearTimeout(leaveTimer)
    pinned = previewLogged = false
    active = pending = undefined
    card.remove()
    resumeChecks()
  }
  function updateCount() {
    if (!manual) return
    counter.textContent = count(manual.unit) + ' / ' + (prefs().limit ?? '∞') + ' unfamiliar sentences'
  }
  function valid(token: Token) {
    return (
      eligible() &&
      token.button.isConnected &&
      !state.easy[token.match.entry.id] &&
      (!token.anchor ||
        (token.anchor.node.isConnected &&
          !!placement(
            token.anchor.node,
            token.anchor.offset,
            token.anchor.offset + token.source.length,
            token.match.entry.ja,
          ) &&
          token.anchor.node.substringData(token.anchor.offset, token.source.length) === token.source))
    )
  }
  async function explain(token: Token) {
    if (!valid(token)) return
    const { unit } = token.block
    const id = token.match.entry.id
    const key = sentence(token)
    const entries = unit.explained.get(key) || new Set<string>()
    const newPost = !unit.seen.has(id)
    const isNew = !entries.has(id)
    entries.add(id)
    unit.explained.set(key, entries)
    unit.seen.add(id)
    updateCount()
    try {
      await change({ type: 'lookup', id, newPost })
    } catch {
      if (isNew) entries.delete(id)
      if (newPost) unit.seen.delete(id)
      updateCount()
      message('Could not save lookup.', () => explain(token), 'Retry')
    }
  }
  async function mark(token: Token) {
    if (!valid(token)) return
    const { id, ja, base } = token.match.entry
    const { unit } = token.block
    const sets = [...unit.explained.values()].filter((s) => s.has(id))
    const blocks = tokens.filter((t) => t.match.entry.id === id).map((t) => t.block)
    try {
      const result = await change({ type: 'easy', id, ja })
      const date = result.easy[id].date
      sets.forEach((set) => set.delete(id))
      blocks.forEach((block) => block.hidden.add(id))
      updateCount()
      async function undo() {
        try {
          const next = await change({ type: 'undo', id, date })
          if (!next.easy[id]) {
            sets.forEach((set) => set.add(id))
            blocks.forEach((block) => block.hidden.delete(id))
            await load()
          }
          updateCount()
        } catch {
          message('Could not undo.', undo, 'Retry')
        }
      }
      message(base + ' marked Too easy', undo)
    } catch {
      message('Could not save.', () => mark(token), 'Retry')
    }
  }
  function reject(token: Token) {
    token.block.rejected.add(occurrence(token.block, token.match))
    rememberRejection(token.block.text, token.match, state.language)
    render()
    message('Original restored for this passage.')
  }
  function show(token: Token, mode: 'preview' | 'actions' | 'explain', focus = false) {
    if (!valid(token)) return
    const alreadyLogged = active === token && previewLogged
    dismiss()
    active = token
    pinned = mode !== 'preview'
    const entry = token.match.entry
    const lang = state.explainLang === 'source' ? state.language : state.explainLang
    const tools = el('div', 'tools')
    const close = control(
      '×',
      () => {
        dismiss()
        token.button.focus({ preventScroll: true })
      },
      'close',
    )
    close.setAttribute('aria-label', 'Dismiss')
    card.replaceChildren()
    card.classList.toggle('strip', mode === 'actions')
    if (mode !== 'actions') {
      const term = el('div', 'term')
      term.lang = 'ja'
      term.append(el('h2', '', entry.ja), el('span', '', entry.kana), el('span', 'level', entry.level))
      card.append(
        term,
        el('p', 'meaning', entry.meaning[lang]),
        el('p', '', entry.note[lang]),
        el('p', '', entry.example),
        ...(entry.exampleCredit ? [el('small', '', entry.exampleCredit)] : []),
      )
    }
    if (mode !== 'explain') tools.append(control('Explain', () => show(token, 'explain', true)))
    tools.append(control('Doesn’t fit here', () => reject(token)))
    tools.append(
      control('Too easy', () => mark(token)),
      close,
    )
    card.append(tools)
    ui.append(card)
    const rect = token.button.getBoundingClientRect()
    card.style.left = Math.max(8, Math.min(innerWidth - card.offsetWidth - 8, rect.left)) + 'px'
    const under = rect.bottom + 6
    const above = rect.top - card.offsetHeight - 6
    card.style.top = Math.max(8, under + card.offsetHeight <= innerHeight - 8 ? under : above) + 'px'
    if (mode === 'preview') {
      previewStart = performance.now()
      resumePreview()
    } else if (mode === 'explain' && !alreadyLogged) void explain(token)
    if (focus) tools.querySelector('button')?.focus({ preventScroll: true })
  }
  function resumePreview() {
    clearTimeout(leaveTimer)
    if (active && !pinned && !previewLogged && !lookupTimer) {
      lookupTimer = window.setTimeout(
        () => {
          if (active && !document.hidden) {
            previewLogged = true
            void explain(active)
          }
        },
        Math.max(0, 1000 - (performance.now() - previewStart)),
      )
    }
  }
  function enter(token: Token) {
    const key = occurrence(token.block, token.match)
    if (token.block.recall.has(key) && token.block.originals.has(key)) {
      if (!pinned) dismiss()
      return
    }
    clearTimeout(leaveTimer)
    if (active === token) return resumePreview()
    if (pinned || reveal || pending === token) return
    dismiss()
    pending = token
    previewTimer = window.setTimeout(() => show(token, 'preview'), 220)
  }
  function leave() {
    if (pinned) return
    clearTimeout(previewTimer)
    clearTimeout(lookupTimer)
    lookupTimer = 0
    pending = undefined
    resumeChecks()
    if (active) {
      clearTimeout(leaveTimer)
      leaveTimer = window.setTimeout(dismiss, 150)
    }
  }
  card.onpointerenter = resumePreview
  card.onpointerleave = leave
  function paint(token: Token) {
    const { button, match, block, source } = token
    const original = reveal || block.originals.has(occurrence(block, match))
    button.classList.toggle('source', original)
    button.textContent = original ? source : match.entry.ja
    button.lang = original ? (state.language === 'en' ? 'en' : 'zh-Hant') : 'ja'
    button.setAttribute('aria-label', button.textContent + ' · Toggle and show actions')
  }
  function toggle(token: Token) {
    if (!valid(token) || reveal) return
    const originals = token.block.originals
    const key = occurrence(token.block, token.match)
    if (originals.has(key)) originals.delete(key)
    else originals.add(key)
    paint(token)
    show(token, 'actions')
  }
  function makeToken(block: Block, match: Match, anchor?: Token['anchor']) {
    const source = block.text.slice(match.start, match.end)
    const button = el('button', 'token')
    const token = { block, match, button, source, anchor }
    tokens.push(token)
    button.dataset.source = source
    button.setAttribute('aria-haspopup', 'dialog')
    button.onclick = () => toggle(token)
    button.onkeydown = (event) => {
      if (event.key === 'Tab' && !event.shiftKey && active === token && pinned) {
        event.preventDefault()
        card.querySelector('button')?.focus({ preventScroll: true })
      }
    }
    button.onpointerenter = (event) => {
      if (event.pointerType === 'mouse') enter(token)
    }
    button.onpointerleave = leave
    paint(token)
    block.displayed.add(occurrence(block, match))
    return button
  }
  function hold(on: boolean) {
    if (reveal === on) return
    dismiss()
    reveal = on
    tokens.forEach(paint)
  }
  function revealControl() {
    const button = el('button', 'hold control', 'Hold for originals')
    button.title = 'Or hold ' + state.shortcut
    button.onpointerdown = (event) => {
      button.setPointerCapture(event.pointerId)
      hold(true)
    }
    button.onlostpointercapture = () => hold(false)
    button.onkeydown = (event) => {
      if (event.key === ' ' || event.key === 'Enter') hold(true)
    }
    button.onkeyup = button.onblur = () => hold(false)
    return button
  }
  function available(block: Block, match: Match) {
    const limit = prefs().limit
    if (state.easy[match.entry.id]) block.hidden.add(match.entry.id)
    return (
      !block.hidden.has(match.entry.id) &&
      !block.rejected.has(occurrence(block, match)) &&
      !wasRejected(block.text, match, state.language) &&
      (limit === null || count(block.unit) < limit || block.displayed.has(occurrence(block, match)))
    )
  }
  function panel(block: Block, top: number) {
    const wrap = el('section', 'reader box')
    const header = el('header')
    const close = control(
      '×',
      () => {
        manual = null
        render()
      },
      'close',
    )
    close.setAttribute('aria-label', 'Close reader')
    header.append(el('strong', '', 'Yomu'), revealControl(), close)
    const body = el('p')
    let offset = 0
    const upcoming = new Map<HTMLSpanElement, Match>()
    for (const match of block.matches) {
      if (!available(block, match)) continue
      const source = el('span', '', block.text.slice(match.start, match.end))
      body.append(block.text.slice(offset, match.start), source)
      upcoming.set(source, match)
      offset = match.end
    }
    function advance() {
      const view = body.getBoundingClientRect()
      for (const [source, match] of upcoming) {
        const rect = source.getBoundingClientRect()
        if (rect.bottom < view.top || rect.top > view.bottom || !available(block, match)) continue
        source.replaceWith(makeToken(block, match))
        upcoming.delete(source)
      }
    }
    body.append(block.text.slice(offset))
    body.onscroll = () => {
      if (!body.isConnected) return
      panelTop = body.scrollTop
      dismiss()
      advance()
    }
    body.oncopy = (event) => {
      // A partial selection intersecting a replacement copies its full source span.
      const selection = (root as ShadowRoot & { getSelection(): Selection }).getSelection()
      if (!selection?.rangeCount || selection.isCollapsed || !event.clipboardData) return
      const range = selection.getRangeAt(0)
      if (!body.contains(range.commonAncestorContainer)) return
      const fragment = range.cloneContents()
      const single = range.commonAncestorContainer.parentElement?.closest<HTMLButtonElement>('.token')
      for (const token of fragment.querySelectorAll<HTMLElement>('.token'))
        token.textContent = token.dataset.source!
      event.clipboardData.setData('text/plain', single?.dataset.source ?? fragment.textContent ?? '')
      event.preventDefault()
    }
    wrap.append(header, body, counter)
    content.append(wrap)
    body.scrollTop = top
    updateCount()
    advance()
    if (!tokens.length && !upcoming.size) counter.textContent = 'No eligible expressions for these settings.'
  }
  function overlay() {
    const model = overlayModel(state, batteryLow)
    const scopes = new Set<string>()
    const preferences = prefs()
    for (const paragraph of visibleParagraphs()) {
      const { block, chosen } = automaticBlock(paragraph)
      for (const { match, piece } of chosen) {
        if (!available(block, match)) continue
        const { node, bg, start } = piece
        const offset = piece.offset + match.start - start
        const pos = placement(node, offset, offset + match.end - match.start, match.entry.ja)
        if (!pos) continue
        if (model) {
          const scope = block.id + '/' + occurrence(block, match)
          scopes.add(scope)
          if (!checks.check(scope, model, block.text, match, state.language, preferences)) continue
        }
        const { rect, font } = pos
        const button = makeToken(block, match, { node, offset })
        button.classList.add('marker')
        const [r, g, b] = bg.match(/\d+/g)!.map(Number)
        Object.assign(button.style, {
          left: rect.left + 'px',
          top: rect.top + 'px',
          width: rect.width + 'px',
          height: rect.height + 'px',
          background: bg,
          color: r * 0.3 + g * 0.6 + b * 0.1 > 150 ? '#144eb5' : '#b8d4ff',
          fontSize: font + 'px',
        })
        content.append(button)
      }
    }
    checks.retain(scopes)
    if (tokens.length) {
      const button = revealControl()
      button.classList.add('floating')
      content.append(button)
    } else if (checks.pending) {
      const status = el('div', 'box checking', 'Checking on device…')
      status.setAttribute('role', 'status')
      content.append(status)
    }
  }
  function reset() {
    dismiss()
    tokens.length = 0
    content.replaceChildren()
  }
  function forget() {
    cancelChecks(true)
    clearTimeout(debounce)
    clearTimeout(toastTimer)
    reset()
    reveal = false
    manual = null
    panelTop = 0
    toast.remove()
    toast.replaceChildren()
    cache = new WeakMap()
    units = new WeakMap()
    splitArticles = new WeakMap()
    nodeIds = new WeakMap()
    resetCorrections()
  }
  function render() {
    reset()
    if (!eligible()) {
      cancelChecks(true)
      if (!document.hidden) manual = null
      host.remove()
      return
    }
    theme()
    if (!host.isConnected) document.documentElement.append(host)
    if (manual) panel((manual = manualBlock(manual.text, manual)), panelTop)
    else overlay()
  }
  function settle() {
    if (!state || !ready) return
    if (currentUrl !== location.href) {
      forget()
      host.remove()
      reload()
      return
    }
    if (manual && eligible() && content.firstChild) return
    cancelChecks()
    if (document.hidden) {
      clearTimeout(debounce)
      reset()
      reveal = false
      host.remove()
      return
    }
    if (!manual && !permission && !host.isConnected) return
    reset()
    clearTimeout(debounce)
    debounce = window.setTimeout(render, savings() ? 400 : 150)
  }
  // The fixed layer never intercepts drag-selection or link clicks on the page.
  function hit(event: MouseEvent) {
    if (!event.isTrusted || !tokens.length || manual || event.composedPath().includes(host)) return
    return tokens.find((token) => {
      const rect = token.button.getBoundingClientRect()
      return (
        rect.left <= event.clientX &&
        rect.top <= event.clientY &&
        rect.right > event.clientX &&
        rect.bottom > event.clientY
      )
    })
  }
  document.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType !== 'mouse' || manual || pinned || event.composedPath().includes(host)) return
      const token = !event.buttons && hit(event)
      if (token) enter(token)
      else if (active || pending) leave()
    },
    true,
  )
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (!event.composedPath().includes(host) && !hit(event)) dismiss()
    },
    true,
  )
  document.addEventListener(
    'click',
    (event) => {
      const token = hit(event)
      if (token && document.getSelection()?.isCollapsed) toggle(token)
    },
    true,
  )
  window.addEventListener(
    'keydown',
    (event) => {
      if (!event.isTrusted || event.repeat || (!tokens.length && !manual)) return
      if (event.key === 'Escape') {
        const token = active
        dismiss()
        if (token) token.button.focus({ preventScroll: true })
        else if (manual) {
          manual = null
          render()
        }
      } else if (
        event.key === state.shortcut &&
        !(event.target as Element)?.closest?.('input,textarea,select,[contenteditable]')
      )
        hold(true)
    },
    true,
  )
  window.addEventListener(
    'keyup',
    (event) => {
      if (event.key === state?.shortcut) hold(false)
    },
    true,
  )
  window.addEventListener('blur', () => {
    hold(false)
    dismiss()
  })
  window.addEventListener('resize', () => {
    dismiss()
    settle()
  })
  document.addEventListener('mouseleave', leave)
  document.fonts.addEventListener('loadingdone', settle)
  document.addEventListener(
    'load',
    (event) => {
      if (event.target instanceof HTMLImageElement) settle()
    },
    true,
  )
  window.addEventListener(
    'scroll',
    () => {
      dismiss()
      settle()
    },
    { capture: true, passive: true },
  )
  window.addEventListener('hashchange', settle)
  window.navigation?.addEventListener('currententrychange', settle)
  document.addEventListener('visibilitychange', settle)
  window.addEventListener('pagehide', () => {
    generation++
    ready = false
    observer.disconnect()
    forget()
    host.remove()
  })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) reload()
  })
  const observer = new MutationObserver((records) => {
    let changed = false
    for (const record of records) {
      if (record.target === host || record.addedNodes[0] === host || record.removedNodes[0] === host) continue
      changed = true
      const parent = record.target instanceof Element ? record.target : record.target.parentElement
      if (!parent) continue
      if (record.type === 'characterData' && record.target instanceof Text) nodeIds.delete(record.target)
      if (record.type === 'characterData' || record.removedNodes.length) {
        const p = parent.closest('p, blockquote, li, dd, [role=listitem], article, [role=article]')
        const journal = p && cache.get(p)
        if (p && journal) {
          // Recycled containers represent a new revision. Remove only the
          // changed paragraph's sentence contributions, retaining siblings.
          for (const id of journal.unit.explained.keys())
            if (id.startsWith(journal.id + '/')) journal.unit.explained.delete(id)
          cache.delete(p)
          units.delete(p)
        }
        if (
          parent.matches('section, article, [role=article], li, [role=listitem]') &&
          ![...parent.children].some((el) => cache.has(el))
        ) {
          units.delete(parent)
          splitArticles.delete(parent)
        }
      }
    }
    if (changed) settle()
  })
  const battery = (
    navigator as Navigator & {
      getBattery?: () => Promise<EventTarget & { charging: boolean; level: number }>
    }
  ).getBattery?.()
  battery
    ?.then((supply) => {
      function update() {
        const low = !supply.charging && supply.level <= 0.2
        if (batteryLow === low) return
        batteryLow = low
        if (state?.battery === 'auto') settle()
      }
      update()
      supply.addEventListener('levelchange', update)
      supply.addEventListener('chargingchange', update)
    })
    .catch(() => {})
  let generation = 0
  async function load(selection = false) {
    const ticket = ++generation
    const origin = location.href
    ready = false
    cancelChecks()
    clearTimeout(debounce)
    const [next, grant] = await Promise.all([read(), chrome.runtime.sendMessage({ type: 'grant' })])
    if (ticket !== generation) return { error: 'Settings changed. Please try again.' }
    if (
      state &&
      (state.overlayCacheRevision !== next.overlayCacheRevision || state.overlayModel !== next.overlayModel)
    )
      cancelChecks(true)
    const erased = state && state.eraseRevision !== next.eraseRevision
    const selectionText = erased && currentUrl === origin ? manual?.text : undefined
    if (
      erased ||
      currentUrl !== location.href ||
      next.sites[location.hostname]?.status === 'excluded' ||
      (permission && grant !== true)
    )
      forget()
    currentUrl = location.href
    permission = grant === true
    state = next
    ready = true
    if (selectionText && origin === location.href && eligible(true)) manual = manualBlock(selectionText)
    if (selection && origin !== location.href) {
      render()
      return { error: 'Page changed. Select the text again.' }
    }
    if (selection) {
      if (!eligible(true)) {
        render()
        return { error: 'Reading is disabled on this page.' }
      }
      const text = selectedText()
      if (!text.trim()) return { error: 'Select ordinary page text outside forms and private areas first.' }
      panelTop = 0
      manual = manualBlock(text)
    }
    clearTimeout(debounce)
    observer.disconnect()
    render()
    if (manual || (permission && allowed(state, new URL(location.href), false))) {
      observer.observe(document.documentElement, {
        childList: true,
        characterData: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
          'style',
          'class',
          'hidden',
          'contenteditable',
          'aria-hidden',
          'type',
          'autocomplete',
          'name',
          'id',
          'role',
          'aria-label',
          'data-private',
          'data-sensitive',
          'inert',
          'tabindex',
          'onclick',
          'draggable',
        ],
      })
    }
    return {}
  }
  function disconnected() {
    if (ready) return
    permission = false
    observer.disconnect()
    forget()
    host.remove()
  }
  function reload() {
    void load().catch(disconnected)
  }
  chrome.runtime.onMessage.addListener(({ manual }, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return false
    load(manual).then(reply, () => {
      disconnected()
      reply({ error: 'Could not read this page.' })
    })
    return true
  })
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(key in changes || 'grantChanged' in changes)) return
    const { oldValue: old, newValue: next } = (changes[key] ?? {}) as { oldValue?: State; newValue?: State }
    if (!changes.grantChanged && next && ready) {
      // History-only changes must not disturb the current explanation or preview.
      const stable = (value: State) => JSON.stringify({ ...value, history: undefined, saved: undefined })
      const normalized = normalizeState(next)
      if (stable(normalizeState(old)) === stable(normalized)) {
        state = normalized
        return
      }
    }
    if (next) {
      for (const t of tokens) {
        const id = t.match.entry.id
        if (next.easy?.[id]) t.block.hidden.add(id)
      }
    }
    reset()
    reload()
  })
  reload()
}

// The popup also injects this script into tabs open before the site was enabled.
const scope = globalThis as typeof globalThis & { yomuInstalled?: boolean }
if (!scope.yomuInstalled) {
  scope.yomuInstalled = true
  install()
}
