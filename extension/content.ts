import { resolveLanguage } from '../src/language'
import { SelectionImmersion } from './immersion'
import { control, el, explanation, position, pronounce, saveButton, silence } from './cards'
import { translator } from './translation'
import { watchCaptions, type Frame } from './captions'
import { partAt, type Caption } from '../src/media/captions'
import { OverlayChecks, overlayModel } from '../src/ai/overlay'
import type { CheckRequest } from './relay'
import { recallOpportunities, rememberRejection, wasRejected, resetCorrections } from '../src/learning'
import { candidates, clearCache, rejectionKey, sample, sampleCandidates, wishlistKey } from '../src/engine'
import { normalizeState, type State, type Match, type Lang } from '../src/types'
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
type Block = Progress & {
  language: Lang
  text: string
  matches: Match[]
  keys?: Map<Match, string>
  immersion?: SelectionImmersion
  caption?: Caption
  sessions?: Map<string, Unit>
}
type Journal = Progress & { chosen: Map<string, boolean>; sentences: Map<string, number> }
type SavedCaption = Pick<Block, 'id' | 'signature' | 'language' | 'matches'> & {
  displayed?: string[]
  originals?: string[]
  recall?: string[]
  rejected?: Set<string>
  hidden?: Set<string>
}
type Token = {
  block: Block
  match: Match
  button: HTMLButtonElement
  source: string
  anchor?: { node: Text; offset: number }
}

function unit(): Unit {
  return { explained: new Map(), seen: new Set() }
}
function session(block: Block, match: Match) {
  if (block.caption && block.sessions) {
    const key = partAt(block.caption, match.start).unit
    if (!block.sessions.has(key)) block.sessions.set(key, unit())
    return block.sessions.get(key)!
  }
  return block.unit
}
function sentence(token: Token) {
  if (token.block.caption) return partAt(token.block.caption, token.match.start).sentence
  return token.block.id + '/' + token.match.sentence
}
function occurrence(block: Block, m: Match) {
  return block.keys?.get(m) ?? rejectionKey(m)
}
function count(session: Unit) {
  return [...session.explained.values()].filter((set) => set.size).length
}

// A hidden timer can update more often than the scroll debounce. Do not
// discard a pinned card on each tick. A display:contents wrapper has no
// box but can still contain visible text, so check for actual display:none.
function hiddenTree(element: Element) {
  if (element.checkVisibility()) return false
  for (let el: Element | null = element; el; el = el.parentElement)
    if (getComputedStyle(el).display === 'none') return true
  return false
}
function hiddenUpdate(record: MutationRecord, parent: Element) {
  // Attribute changes can hide a previously visible anchor. Stylesheets
  // also affect the rest of the document even when their own box is hidden.
  if (record.type === 'attributes' || parent.closest('style,link')) return false
  if (record.type === 'childList') {
    const insertedHidden =
      !record.removedNodes.length &&
      [...record.addedNodes].every((n) => n instanceof Element && hiddenTree(n))
    if (!insertedHidden && !hiddenTree(parent)) return false
    for (const node of [...record.addedNodes, ...record.removedNodes])
      if (node instanceof Element && (node.matches('style,link') || node.querySelector('style,link')))
        return false
    return true
  }
  return hiddenTree(parent)
}

function install() {
  let state: State
  let permission = false
  let ready = false
  let manual: Block | null = null
  let captions: ReturnType<typeof watchCaptions>
  let deferred: Block | undefined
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
    if (!ready) return
    ui.classList.toggle('dark', state.theme === 'dark' || (state.theme === 'system' && prefersDark.matches))
    ui.style.setProperty('--size', state.size + 'px')
  }
  prefersDark.addEventListener('change', theme)
  function eligible(isSelection = !!manual) {
    return (
      state &&
      ready &&
      !!chrome.runtime?.id &&
      (permission || isSelection) &&
      allowed(state, new URL(location.href), isSelection) &&
      !chrome.extension.inIncognitoContext &&
      !protectedPage()
    )
  }
  function readingContext(oneOff = !!manual) {
    return {
      oneOff,
      grant: permission,
      erase: state.eraseRevision ?? 0,
      language: state.language,
      autoLanguage: state.autoLanguage,
    }
  }
  const translate = translator(ui, () => state, prefs, eligible, readingContext, message, dismiss)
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
        language: state.language,
        autoLanguage: state.autoLanguage,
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
      if (active || pending || reveal || root.activeElement || translate.visible) {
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
      state.autoLanguage,
      min,
      max,
      kinds,
      density,
      register,
      topics,
      wishlistKey(state.wishlist),
      state.reverse,
    ])
  }

  function progress(session: Unit, plan = signature()): Progress {
    return {
      unit: session,
      id: sequence++,
      signature: plan,
      rejected: new Set(),
      originals: new Set(),
      recall: new Set(),
      displayed: new Set(),
      hidden: new Set(),
    }
  }
  function manualBlock(text: string, existing?: Block): Block {
    const plan = signature()
    if (existing?.signature === plan) return existing
    const b: Block = existing ?? { ...progress(unit(), plan), text, language: state.language, matches: [] }
    b.signature = plan
    // Mask each speaker label with equal-length whitespace for matching
    // only. Preserve the original labels, offsets and line breaks.
    const source = b.caption
      ? text.replace(/^[ \t]*(?:[-–—][ \t]*)?[^\n:：]{1,40}[:：]/gm, (label) => ' '.repeat(label.length))
      : text
    b.language = resolveLanguage(source, state)
    b.matches = sample(source, b.language, prefs(), state, {
      seed: String(b.id),
      rejected: b.rejected,
    })
    if (b.caption && b.matches.length) b.unit = session(b, b.matches[0])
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
  function automaticBlock(
    { parent, unit: section, text, pieces }: Paragraph,
    plan: string,
    preferences: State['prefs'],
  ) {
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
      journal = { ...progress(session, plan), chosen: new Map(), sentences: new Map() }
      cache.set(parent, journal)
    }
    const j = journal
    if (j.signature !== plan) {
      j.signature = plan
      j.chosen.clear()
      j.originals.clear()
      j.recall.clear()
    }
    const keys = new Map<Match, string>()
    // Classify just the permitted visible paragraph. Adjacent posts can
    // have different source languages on the same page.
    const language = resolveLanguage(text, state)
    const block: Block = { ...j, text, language, matches: [], keys }
    const rows: { match: Match; piece: Fragment; key: string }[] = []
    const grouping = new Map<number, number>()
    let pieceIndex = 0
    const eligible = candidates(text, language, preferences, state)
    for (const match of eligible) {
      while (pieces[pieceIndex]?.end <= match.start) pieceIndex++
      const piece = pieces[pieceIndex]
      if (!piece || match.start < piece.start || match.end > piece.end) continue
      let id = nodeIds.get(piece.node)
      if (id === undefined) {
        id = nextNode++
        nodeIds.set(piece.node, id)
      }
      const start = piece.offset + match.start - piece.start
      const key = language + '/' + id + '/' + start + '/' + (match.end - match.start) + '/' + match.entry.id
      const sentenceId = j.sentences.get(key)
      if (sentenceId !== undefined) grouping.set(match.sentence, sentenceId)
      rows.push({ match, piece, key })
    }
    // Only sample newly exposed candidates. Repeated renders, a battery
    // transition and lookups cannot shuffle decisions already made.
    if (rows.some((r) => !j.chosen.has(r.key))) {
      const seed = String(j.id)
      const sampled = sampleCandidates(eligible, text, preferences, state, {
        seed,
        automatic: true,
        battery: savings(),
      })
      const selected = new Set(sampled)
      const prompts = recallOpportunities(sampled, state, seed)
      for (const { match, key } of rows) {
        if (j.chosen.has(key)) continue
        j.chosen.set(key, selected.has(match))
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
    // Some feeds replace the contents of one long-lived paragraph forever.
    // Bound its journal without dropping any currently visible decision.
    if (j.sentences.size > 4096) {
      const live = new Set(rows.map((row) => row.key))
      for (const key of j.sentences.keys()) {
        if (live.has(key)) continue
        j.sentences.delete(key)
        j.chosen.delete(key)
        j.displayed.delete(key)
        j.originals.delete(key)
        j.recall.delete(key)
        j.rejected.delete(key)
        if (j.sentences.size <= 3072) break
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
    translate.close()
    silence()
    clearTimeout(previewTimer)
    clearTimeout(lookupTimer)
    lookupTimer = 0
    clearTimeout(leaveTimer)
    pinned = previewLogged = false
    active = pending = undefined
    card.remove()
    card.replaceChildren()
    if (captions && deferred)
      queueMicrotask(() => {
        if (!captions || !deferred || pinned || !captions.valid()) return
        manual = deferred
        deferred = undefined
        render()
      })
    resumeChecks()
  }
  function updateCount() {
    if (!manual) return
    counter.textContent = count(manual.unit) + ' / ' + (prefs().limit ?? '∞') + ' unfamiliar sentences'
  }
  function stillPlaced(token: Token) {
    if (!token.anchor) return true
    const { node, offset } = token.anchor
    const pos = placement(node, offset, offset + token.source.length, token.match.entry.ja, host)
    if (!pos || node.substringData(offset, token.source.length) !== token.source) return false
    // Markers are fixed to viewport coordinates. A sibling's text can push
    // the article down without changing a single node inside the article.
    const box = token.button.getBoundingClientRect()
    return (
      Math.abs(pos.rect.left - box.left) < 0.5 &&
      Math.abs(pos.rect.top - box.top) < 0.5 &&
      Math.abs(pos.rect.width - box.width) < 0.5 &&
      Math.abs(pos.rect.height - box.height) < 0.5
    )
  }
  function valid(token: Token) {
    return (
      eligible() &&
      (!captions || captions.valid()) &&
      token.button.isConnected &&
      !state.easy[token.match.entry.id] &&
      stillPlaced(token)
    )
  }
  async function explain(token: Token) {
    if (!valid(token)) return
    const unit = session(token.block, token.match)
    const id = token.match.entry.id
    const key = sentence(token)
    const entries = unit.explained.get(key) || new Set<string>()
    const newPost = !unit.seen.has(id)
    const isNew = !entries.has(id)
    entries.add(id)
    unit.explained.set(key, entries)
    unit.seen.add(id)
    if (token.block.caption) token.block.unit = unit
    updateCount()
    try {
      await change({ type: 'lookup', id, newPost, context: readingContext() })
    } catch {
      if (isNew) entries.delete(id)
      if (newPost) unit.seen.delete(id)
      updateCount()
      if (valid(token)) message('Could not save lookup.', () => explain(token), 'Retry')
    }
  }
  async function mark(token: Token) {
    if (!valid(token)) return
    const { id, ja, base } = token.match.entry
    const unit = session(token.block, token.match)
    const sets = [...unit.explained.values()].filter((s) => s.has(id))
    const blocks = tokens.filter((t) => t.match.entry.id === id).map((t) => t.block)
    const context = readingContext()
    try {
      const result = await change({ type: 'easy', id, ja, context })
      const date = result.easy[id].date
      sets.forEach((set) => set.delete(id))
      blocks.forEach((block) => block.hidden.add(id))
      updateCount()
      async function undo() {
        try {
          const next = await change({ type: 'undo', id, date, context })
          if (!next.easy[id]) {
            sets.forEach((set) => set.add(id))
            blocks.forEach((block) => {
              block.hidden.delete(id)
              block.immersion?.mode.restore(rejectionKey(token.match.target ?? token.match))
            })
            await load()
          }
          updateCount()
        } catch {
          message('Could not undo.', undo, 'Retry')
        }
      }
      message(base + ' marked Too easy', undo)
    } catch {
      if (valid(token)) message('Could not save.', () => mark(token), 'Retry')
    }
  }
  function reject(token: Token) {
    const target = token.match.target ?? token.match
    token.block.rejected.add(occurrence(token.block, target))
    rememberRejection(token.block.text, target, token.block.language)
    render()
    message('Original restored for this passage.')
  }
  function show(token: Token, mode: 'preview' | 'actions' | 'explain', focus = false) {
    if (!valid(token)) return
    const alreadyLogged = active === token && previewLogged
    dismiss()
    previewLogged = alreadyLogged
    active = token
    pinned = mode !== 'preview'
    const entry = token.match.entry
    const lang = state.explainLang === 'source' ? token.block.language : state.explainLang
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
      if (token.match.full) {
        const original = el('p', 'full-example', token.match.full)
        original.lang = 'ja'
        card.append(original)
      }
      explanation(
        card,
        entry,
        lang,
        () => active === token && valid(token),
        readingContext(),
        token.block.text,
      )
    }
    if (mode !== 'explain') tools.append(control('Explain', () => show(token, 'explain', true)))
    const audio =
      mode === 'actions'
        ? pronounce(
            token.match.full ?? entry.kana,
            lang,
            () => active === token && valid(token),
            readingContext(),
          )
        : undefined
    if (audio) tools.append(audio.button)
    token.block.immersion?.action(
      tools,
      token.match,
      (m) => valid(token) && available(token.block, m),
      render,
    )
    tools.append(saveButton(entry, state, () => active === token && valid(token), readingContext(), message))
    tools.append(control('Doesn’t fit here', () => reject(token)))
    tools.append(
      control('Too easy', () => mark(token)),
      close,
    )
    card.append(tools)
    if (audio) card.append(audio.notice)
    ui.append(card)
    position(card, token.button.getBoundingClientRect())
    if (mode === 'preview') {
      previewStart = performance.now()
      resumePreview()
    } else if (mode === 'explain' && !alreadyLogged) void explain(token)
    if (focus) card.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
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
    const original =
      reveal ||
      (match.full
        ? block.immersion?.mode.revealed.has(match.start)
        : block.originals.has(occurrence(block, match)))
    button.classList.toggle('source', original)
    button.textContent = original ? source : (match.full ?? match.entry.ja)
    button.lang = original ? (block.language === 'en' ? 'en' : 'zh-Hant') : 'ja'
    button.setAttribute('aria-label', button.textContent + ' · Toggle and show actions')
  }
  function toggle(token: Token) {
    if (!valid(token) || reveal) return
    if (token.match.full && token.block.immersion) {
      const { revealed } = token.block.immersion.mode
      if (!revealed.delete(token.match.start)) revealed.add(token.match.start)
    } else {
      const originals = token.block.originals
      const key = occurrence(token.block, token.match)
      if (!originals.delete(key)) originals.add(key)
    }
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
    if (match.full && block.immersion) {
      block.immersion.appeared.add(match.start)
      block.immersion.mode.visit(match.start, true)
    }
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
      !wasRejected(block.text, match, block.language) &&
      (limit === null ||
        count(session(block, match)) < limit ||
        block.displayed.has(occurrence(block, match)))
    )
  }
  function closePanel() {
    captions?.stop()
    captions = deferred = undefined
    manual = null
    panelTop = 0
  }
  function startCaptions() {
    closePanel()
    // The player can own every VTTCue until the video closes. Weak keys
    // alone would keep a fully populated reading panel for each visited cue.
    const blocks = new Map<Frame, Block>()
    const saved = new WeakMap<Frame, SavedCaption>()
    const sessions = new Map<string, Unit>()
    const empty = manualBlock('')
    manual = empty
    function readFrame(frame: Frame) {
      let block = blocks.get(frame)
      blocks.delete(frame)
      if (!block) {
        const old = saved.get(frame)
        saved.delete(frame)
        block = {
          ...progress(empty.unit, ''),
          text: frame.text,
          language: state.language,
          matches: [],
          caption: frame.caption,
          sessions,
        }
        if (old) {
          block.id = old.id
          block.signature = old.signature
          block.language = old.language
          block.matches = old.matches
          if (old.matches.length) block.unit = session(block, old.matches[0])
          if (old.displayed) block.displayed = new Set(old.displayed)
          if (old.originals) block.originals = new Set(old.originals)
          if (old.recall) block.recall = new Set(old.recall)
          if (old.rejected) block.rejected = old.rejected
          if (old.hidden) block.hidden = old.hidden
        }
      }
      blocks.set(frame, block)
      if (blocks.size > 64) {
        for (const [prior, b] of blocks) {
          if (b === manual || b === deferred) continue
          blocks.delete(prior)
          saved.set(prior, {
            id: b.id,
            signature: b.signature,
            language: b.language,
            matches: b.matches.slice(),
            displayed: b.displayed.size ? [...b.displayed] : undefined,
            originals: b.originals.size ? [...b.originals] : undefined,
            recall: b.recall.size ? [...b.recall] : undefined,
            rejected: b.rejected.size ? b.rejected : undefined,
            hidden: b.hidden.size ? b.hidden : undefined,
          })
          break
        }
      }
      return block
    }
    function update(frame?: Frame, interrupt = false) {
      const block = frame ? readFrame(frame) : empty
      // The host remains in control. While the reader examines a word, freeze
      // the panel only. A seek or track change invalidates even a pinned cue.
      if (pinned && !interrupt) deferred = block
      else {
        deferred = undefined
        manual = block
        panelTop = 0
        render()
      }
    }
    captions = watchCaptions(
      () => eligible(true),
      update,
      () => {
        closePanel()
        render()
      },
    )
    if (!captions) {
      closePanel()
      return false
    }
    captions.refresh()
    return true
  }
  function panel(block: Block, top: number) {
    const wrap = el('section', 'reader box')
    const header = el('header')
    const close = control(
      '×',
      () => {
        closePanel()
        render()
      },
      'close',
    )
    close.setAttribute('aria-label', 'Close reader')
    header.append(el('strong', '', captions ? 'Captions' : 'Yomu'), revealControl(), close)
    wrap.append(header)
    const body = el('p')
    body.lang = block.language === 'zh' ? 'zh-Hant' : 'en'
    if (!captions && block.immersion?.language !== block.language)
      block.immersion = new SelectionImmersion(block.text, block.language)
    const profile = prefs()
    const matches =
      block.immersion?.choose(
        { ...state, prefs: profile },
        block.matches,
        block.rejected,
        () => profile.limit !== null && count(block.unit) >= profile.limit,
      ) ?? block.matches
    const tracker = block.immersion?.track(body, block.text, matches)
    const plain = tracker?.plain ?? ((from: number, to: number) => body.append(block.text.slice(from, to)))
    block.immersion?.controls(wrap, () => {
      render()
      content.querySelector<HTMLSelectElement>('.immersion select')?.focus({ preventScroll: true })
    })
    let offset = 0
    const upcoming = new Map<HTMLSpanElement, Match>()
    for (const match of matches) {
      if (!available(block, match)) continue
      const source = el('span', '', block.text.slice(match.start, match.end))
      plain(offset, match.start)
      body.append(source)
      upcoming.set(source, match)
      offset = match.end
    }
    function advance() {
      const view = body.getBoundingClientRect()
      tracker?.advance(view)
      for (const [source, match] of upcoming) {
        const rect = source.getBoundingClientRect()
        if (rect.bottom < view.top || rect.top > view.bottom || !available(block, match)) continue
        source.replaceWith(makeToken(block, match))
        upcoming.delete(source)
      }
    }
    plain(offset, block.text.length)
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
    wrap.append(body, counter)
    content.append(wrap)
    body.scrollTop = top
    updateCount()
    advance()
    if (!tokens.length && !upcoming.size)
      counter.textContent =
        captions && !block.text
          ? 'Waiting for the next caption…'
          : 'No eligible expressions for these settings.'
  }
  function overlay() {
    const model = overlayModel(state, batteryLow)
    const scopes = new Set<string>()
    const preferences = prefs()
    const plan = signature()
    for (const paragraph of visibleParagraphs()) {
      const { block, chosen } = automaticBlock(paragraph, plan, preferences)
      for (const { match, piece } of chosen) {
        if (!available(block, match)) continue
        const { node, bg, start } = piece
        const offset = piece.offset + match.start - start
        const pos = placement(node, offset, offset + match.end - match.start, match.entry.ja)
        if (!pos) continue
        if (model) {
          const scope = block.id + '/' + occurrence(block, match)
          scopes.add(scope)
          if (!checks.check(scope, model, block.text, match, block.language, preferences)) continue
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
  let dormant: number | undefined
  function releaseLookups() {
    clearTimeout(dormant)
    clearCache()
  }
  function releaseProfile() {
    // Visibility and explicit popup actions always read the latest profile.
    // Keep enough information to invalidate the journal and model decisions
    // on return, without a copy of the user's vocabulary in every idle tab.
    ready = false
    if (!state) return
    const { eraseRevision, overlayCacheRevision, overlayModel } = state
    state = normalizeState({ eraseRevision, overlayCacheRevision, overlayModel })
  }
  function forget() {
    cancelChecks(true)
    clearTimeout(debounce)
    clearTimeout(toastTimer)
    reset()
    reveal = false
    closePanel()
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
    if (captions && !captions.valid()) closePanel()
    if (!eligible()) {
      cancelChecks(true)
      if (!document.hidden) {
        closePanel()
        releaseLookups()
      }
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
    if (captions && !captions.valid()) closePanel()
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
  document.addEventListener('selectionchange', () => {
    if (translate.visible) {
      if (translate.valid) return
      translate.close()
    }
    const selection = document.getSelection()
    if (!manual && eligible(false) && selection?.rangeCount && !selection.isCollapsed && host.isConnected)
      translate.open(false)
  })
  document.addEventListener(
    'pointermove',
    (event) => {
      if (
        event.pointerType !== 'mouse' ||
        manual ||
        translate.visible ||
        pinned ||
        event.composedPath().includes(host)
      )
        return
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
      if (!event.isTrusted || event.repeat || (!tokens.length && !manual && !translate.visible)) return
      if (event.key === 'Escape') {
        if (translate.visible) return translate.back()
        const token = active
        dismiss()
        if (token) token.button.focus({ preventScroll: true })
        else if (manual) {
          closePanel()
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
  document.addEventListener('visibilitychange', () => {
    clearTimeout(dormant)
    if (document.hidden) {
      // A read already in flight must not reattach a profile after hiding.
      generation++
      clearTimeout(debounce)
      cancelChecks()
      if (captions) closePanel()
      reset()
      reveal = false
      host.remove()
      releaseProfile()
      // A quick tab switch should stay warm. Keep the journal but discard
      // the shared lookup tables when the user is reading elsewhere.
      dormant = window.setTimeout(releaseLookups, 60_000)
    } else reload()
  })
  window.addEventListener('pagehide', () => {
    generation++
    releaseProfile()
    observer.disconnect()
    forget()
    releaseLookups()
    host.remove()
  })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) reload()
  })
  const observer = new MutationObserver((records) => {
    let changed = false
    let hiddenOnly = true
    let outsideTextOnly = !manual && tokens.length > 0 && !checks.pending && !translate.visible
    for (const record of records) {
      if (record.target === host || record.addedNodes[0] === host || record.removedNodes[0] === host) continue
      changed = true
      const parent = record.target instanceof Element ? record.target : record.target.parentElement
      if (!parent) {
        hiddenOnly = outsideTextOnly = false
        continue
      }
      // A hidden clock nested inside a paragraph must not reset its toggles
      // or counters. Still retire a previously sampled text node if edited.
      const sampled = (node: Node) => node instanceof Text && nodeIds.has(node)
      if (hiddenUpdate(record, parent) && !sampled(record.target) && ![...record.removedNodes].some(sampled))
        continue
      hiddenOnly = false
      const p = parent.closest('p, blockquote, li, dd, [role=listitem], article, [role=article]')
      if (outsideTextOnly) {
        const article = parent.closest('article,[role=article]') ?? p
        outsideTextOnly =
          record.type !== 'attributes' &&
          !parent.closest('style,link') &&
          [...record.removedNodes, ...record.addedNodes].every((node) => node instanceof Text) &&
          !tokens.some((token) => token.anchor && article?.contains(token.anchor.node))
      }
      if (record.type === 'characterData' && record.target instanceof Text) nodeIds.delete(record.target)
      if (record.type === 'characterData' || record.removedNodes.length) {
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
    // Even a hidden subtree can introduce a protected field. Recheck access
    // before taking the fast path, and scan again when protection is removed.
    if (!changed) return
    if (host.isConnected && currentUrl === location.href && eligible()) {
      if (hiddenOnly) return
      // Leave an open card alone on unrelated text ticks. Rescan once the
      // page settles and the reader finishes the current interaction.
      if (outsideTextOnly && tokens.every(stillPlaced)) return updateChecks()
    }
    settle()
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
  async function load(selection = false, direct = false, video = false) {
    if (document.hidden) return { error: 'Reading is disabled on this page.' }
    const ticket = ++generation
    const origin = location.href
    // Keep only boundary metadata until permission and pause checks complete.
    const selected = selection || direct ? document.getSelection() : null
    const anchor = selected?.anchorNode,
      focus = selected?.focusNode
    const from = selected?.anchorOffset,
      to = selected?.focusOffset
    ready = false
    cancelChecks()
    clearTimeout(debounce)
    const [next, grant] = await Promise.all([read(), chrome.runtime.sendMessage({ type: 'grant' })])
    if (ticket !== generation) return { error: 'Settings changed. Please try again.' }
    if (
      state &&
      (state.overlayCacheRevision !== next.overlayCacheRevision || state.overlayModel !== next.overlayModel)
    ) {
      cancelChecks(true)
      if (state.overlayCacheRevision !== next.overlayCacheRevision) clearCache()
    }
    const erased = state && state.eraseRevision !== next.eraseRevision
    const selectionText = !captions && erased && currentUrl === origin ? manual?.text : undefined
    if (
      erased ||
      currentUrl !== location.href ||
      !allowed(next, new URL(location.href), true) ||
      (permission && grant !== true)
    )
      forget()
    currentUrl = location.href
    permission = grant === true
    state = next
    ready = true
    if (selectionText && origin === location.href && eligible(true)) manual = manualBlock(selectionText)
    if ((selection || direct || video) && origin !== location.href) {
      render()
      return { error: 'Page changed. Select the text again.' }
    }
    if (selection || direct || video) {
      if (!eligible(true)) {
        render()
        return { error: 'Reading is disabled on this page.' }
      }
      if (
        selected &&
        (selected.anchorNode !== anchor ||
          selected.focusNode !== focus ||
          selected.anchorOffset !== from ||
          selected.focusOffset !== to)
      ) {
        render()
        return { error: 'The selection changed. Select the text again.' }
      }
      if (selection) {
        const result = selectedText()
        if ('error' in result) return result
        closePanel()
        manual = manualBlock(result.text)
      } else if (video && !startCaptions()) {
        render()
        return { error: 'Show captions on one visible, unprotected video first.' }
      }
    }
    clearTimeout(debounce)
    observer.disconnect()
    render()
    if (direct) {
      theme()
      if (!host.isConnected) document.documentElement.append(host)
      if (!translate.open(true)) {
        if (!eligible()) host.remove()
        return { error: 'Select a visible word or short phrase outside forms and private areas first.' }
      }
    }
    if (direct || manual || (permission && allowed(state, new URL(location.href), false))) {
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
    } else releaseProfile()
    return {}
  }
  function disconnected() {
    if (ready) return
    permission = false
    observer.disconnect()
    forget()
    releaseProfile()
    releaseLookups()
    host.remove()
  }
  function reload() {
    void load().catch(disconnected)
  }
  chrome.runtime.onMessage.addListener(({ manual, translate, captions, grantChanged }, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return false
    if (grantChanged) reset()
    load(manual, translate, captions).then(reply, () => {
      disconnected()
      reply({ error: 'Could not read this page.' })
    })
    return true
  })
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(key in changes || 'grantChanged' in changes)) return
    const { oldValue: old, newValue: next } = (changes[key] ?? {}) as { oldValue?: State; newValue?: State }
    if (document.hidden) {
      // Do not wake background tabs on every lookup in another document.
      // Invalidate private state immediately even if access is later restored.
      if (
        changes.grantChanged ||
        !next?.sites ||
        (next.eraseRevision ?? 0) !== state?.eraseRevision ||
        !allowed(next, new URL(location.href), true)
      )
        forget()
      if (changes.grantChanged || (next?.overlayCacheRevision ?? 0) !== state?.overlayCacheRevision)
        releaseLookups()
      return
    }
    if (!changes.grantChanged && next && ready) {
      // History-only changes must not disturb the current explanation or preview.
      const stable = (value: State) =>
        JSON.stringify({
          ...value,
          history: undefined,
          saved: undefined,
          forms: undefined,
          collections: undefined,
        })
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
