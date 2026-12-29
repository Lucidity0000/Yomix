import { recallOpportunities, rememberRejection, wasRejected } from '../src/learning'
import { rejectionKey, sample } from '../src/engine'
import { initialState, type State, type Match } from '../src/types'
import { allowed, read, key, change } from './shared'
import { placement, protectedPage, selectedText, visibleParagraphs } from './surface'
import style from './overlay.css'

type Unit = { explained: Map<string, Set<string>>; seen: Set<string> }
type Block = {
  unit: Unit
  id: number
  text: string
  matches: Match[]
  signature: string
  originals: Set<string>
  rejected: Set<string>
  displayed: Set<string>
  hidden: Set<string>
}
type Token = {
  block: Block
  match: Match
  button: HTMLButtonElement
  source: string
  anchor?: Text
  revision?: string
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
function count(session: Unit) {
  return [...session.explained.values()].filter((set) => set.size).length
}

function install() {
  let state: State
  let permission = false
  let manual: Block | null = null
  let panelTop = 0
  let cache = new WeakMap<Element, Block>()
  let units = new WeakMap<Element, Unit>()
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
      chrome.runtime?.id &&
      (permission || isSelection) &&
      allowed(state, new URL(location.href), isSelection) &&
      !chrome.extension.inIncognitoContext &&
      !protectedPage()
    )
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
      savings(),
      state.reverse,
    ])
  }
  function blockFor(text: string, session: Unit, auto: boolean, existing?: Block): Block {
    if (existing && existing.text === text && existing.signature === signature()) return existing
    const block: Block =
      existing?.text === text
        ? existing
        : {
            text,
            unit: session,
            id: sequence++,
            rejected: new Set(),
            originals: new Set(),
            displayed: new Set(),
            hidden: new Set(),
            matches: [],
            signature: '',
          }
    block.signature = signature()
    block.matches = sample(text, state.language, prefs(), state, {
      rejected: block.rejected,
      automatic: auto,
      battery: savings(),
      seed: String(block.id),
    })
    block.originals.clear()
    const recall = recallOpportunities(block.matches, state, String(block.id))
    for (const m of block.matches) if (recall.has(m.start)) block.originals.add(rejectionKey(m))
    return block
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
      (!token.anchor || (token.anchor.isConnected && token.anchor.data === token.revision))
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
    token.block.rejected.add(rejectionKey(token.match))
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
    else tools.append(control('Doesn’t fit here', () => reject(token)))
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
    if (active) {
      clearTimeout(leaveTimer)
      leaveTimer = window.setTimeout(dismiss, 150)
    }
  }
  card.onpointerenter = resumePreview
  card.onpointerleave = leave
  function paint(token: Token) {
    const { button, match, block, source } = token
    const original = reveal || block.originals.has(rejectionKey(match))
    button.classList.toggle('source', original)
    button.textContent = original ? source : match.entry.ja
    button.lang = original ? (state.language === 'en' ? 'en' : 'zh-Hant') : 'ja'
    button.setAttribute('aria-label', button.textContent + ' · Toggle and show actions')
  }
  function toggle(token: Token) {
    if (!valid(token) || reveal) return
    const originals = token.block.originals
    const key = rejectionKey(token.match)
    if (originals.has(key)) originals.delete(key)
    else originals.add(key)
    paint(token)
    show(token, 'actions')
  }
  function makeToken(block: Block, match: Match, anchor?: Text) {
    const source = block.text.slice(match.start, match.end)
    const button = el('button', 'token')
    const token = { block, match, button, source, anchor, revision: anchor?.data }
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
    block.displayed.add(rejectionKey(match))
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
      !block.rejected.has(rejectionKey(match)) &&
      !wasRejected(block.text, match, state.language) &&
      (limit === null || count(block.unit) < limit || block.displayed.has(rejectionKey(match)))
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
    for (const { parent, unit: section, text, pieces } of visibleParagraphs()) {
      const session = units.get(section) || unit()
      units.set(section, session)
      const block = blockFor(text, session, true, cache.get(parent))
      cache.set(parent, block)
      for (const match of block.matches) {
        if (!available(block, match)) continue
        const piece = pieces.find((p) => p.start <= match.start && p.end >= match.end)
        if (!piece) continue
        const { node, bg, start } = piece
        const pos = placement(node, match.start - start, match.end - start, match.entry.ja)
        if (!pos) continue
        const { rect, font } = pos
        const button = makeToken(block, match, node)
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
    if (tokens.length) {
      const button = revealControl()
      button.classList.add('floating')
      content.append(button)
    }
  }
  function reset() {
    dismiss()
    tokens.length = 0
    content.replaceChildren()
  }
  function render() {
    reset()
    if (!eligible()) {
      if (!document.hidden) manual = null
      host.remove()
      return
    }
    theme()
    if (!host.isConnected) document.documentElement.append(host)
    if (manual) panel((manual = blockFor(manual.text, manual.unit, false, manual)), panelTop)
    else overlay()
  }
  function settle() {
    if (!state) return
    if (currentUrl !== location.href) {
      currentUrl = location.href
      manual = null
      cache = new WeakMap()
      units = new WeakMap()
    }
    if (manual && eligible() && content.firstChild) return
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
  const observer = new MutationObserver((records) => {
    if (
      records.some(
        (record) =>
          record.target !== host && record.addedNodes[0] !== host && record.removedNodes[0] !== host,
      )
    )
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
        if (state && batteryLow !== low) settle()
        batteryLow = low
      }
      update()
      supply.addEventListener('levelchange', update)
      supply.addEventListener('chargingchange', update)
    })
    .catch(() => {})
  let generation = 0
  async function load(selection = false) {
    const ticket = ++generation
    const [next, grant] = await Promise.all([read(), chrome.runtime.sendMessage({ type: 'grant' })])
    if (ticket !== generation) return { error: 'Settings changed. Please try again.' }
    permission = grant === true
    state = next
    if (selection) {
      if (!eligible(true)) return { error: 'Reading is disabled on this page.' }
      const text = selectedText()
      if (!text.trim()) return { error: 'Select ordinary page text outside forms and private areas first.' }
      panelTop = 0
      manual = blockFor(text, unit(), false)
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
        ],
      })
    }
    return {}
  }
  chrome.runtime.onMessage.addListener(({ manual }, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return false
    load(manual).then(reply, () => reply({ error: 'Could not read this page.' }))
    return true
  })
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(key in changes || 'grantChanged' in changes)) return
    const { oldValue: old, newValue: next } = (changes[key] ?? {}) as { oldValue?: State; newValue?: State }
    if (!changes.grantChanged && next) {
      // History-only changes must not disturb the current explanation or preview.
      const stable = (value: State) => JSON.stringify({ ...value, history: undefined, saved: undefined })
      if (stable(old ?? initialState) === stable(next)) {
        state = next
        return
      }
    }
    reset()
    void load()
  })
  void load()
}

// The popup also injects this script into tabs open before the site was enabled.
const scope = globalThis as typeof globalThis & { yomuInstalled?: boolean }
if (!scope.yomuInstalled) {
  scope.yomuInstalled = true
  install()
}
