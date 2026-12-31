import { resolveLanguage } from '../src/language'
import { manualMatches } from '../src/extras'
import { levels, type Entry, type Preferences, type State } from '../src/types'
import { control, el, explanation, meaning, position, saveButton, silence } from './cards'
import { change, type ReadingContext } from './shared'
import { selectedText } from './surface'

function selection() {
  const selected = document.getSelection()
  if (!selected?.rangeCount || selected.isCollapsed) return
  const range = selected.getRangeAt(0)
  const bounds = range.getBoundingClientRect()
  if (
    bounds.bottom <= 0 ||
    bounds.top >= innerHeight ||
    bounds.right <= 0 ||
    bounds.left >= innerWidth ||
    !bounds.width ||
    !bounds.height
  )
    return
  const result = selectedText()
  if ('error' in result || result.text.length > 96) return
  return {
    text: result.text,
    bounds,
    start: range.startContainer,
    end: range.endContainer,
    startOffset: range.startOffset,
    endOffset: range.endOffset,
  }
}

// This unit lives only as long as the selection. Never route it through the
// automatic sampler or charge it to a neighbouring paragraph or caption.
export function translator(
  ui: HTMLElement,
  state: () => State,
  prefs: () => Preferences,
  eligible: (oneOff: boolean) => boolean,
  readingContext: (oneOff: boolean) => ReadingContext,
  notify: (text: string) => void,
  dismiss: () => void,
) {
  const panel = el('div', 'box card translation')
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-label', 'Translate selection')
  // A mouse click on the controls must leave the host selection intact.
  panel.onmousedown = (event) => {
    if (!(event.target instanceof HTMLSelectElement)) event.preventDefault()
  }
  let clear = () => {}
  let valid = () => false
  let back = clear
  function open(oneOff: boolean) {
    if (!eligible(oneOff)) return false
    const capture = selection()
    if (!capture) return false
    dismiss()
    const { text, bounds } = capture
    const context = readingContext(oneOff)
    const originalFocus = document.activeElement
    valid = () => {
      if (!panel.isConnected || !eligible(oneOff)) return false
      const now = selection()
      return (
        !!now &&
        now.text === text &&
        now.start === capture.start &&
        now.end === capture.end &&
        now.startOffset === capture.startOffset &&
        now.endOffset === capture.endOffset &&
        Math.abs(now.bounds.x - bounds.x) < 1 &&
        Math.abs(now.bounds.y - bounds.y) < 1
      )
    }
    clear = () => {
      silence()
      panel.remove()
      panel.replaceChildren()
      valid = () => false
      back = clear = () => {}
    }
    function close() {
      clear()
      if (originalFocus instanceof HTMLElement && originalFocus.isConnected)
        originalFocus.focus({ preventScroll: true })
    }
    const seen = new Set<string>()
    const { explainLang } = state()
    const language = resolveLanguage(text, state())
    const lang = explainLang === 'source' ? language : explainLang
    const buttons = new Map<Entry, HTMLButtonElement>()
    const closeButton = control('×', close, 'close')
    closeButton.setAttribute('aria-label', 'Dismiss translation')
    const header = el('div', 'selection-title')
    const source = el('strong', '', text)
    source.lang = language === 'en' ? 'en' : 'zh-Hant'
    header.append(source, closeButton)
    const results = el('div')
    const guard = () => valid() && header.isConnected
    function showResults(preferred?: Entry) {
      if (!valid()) return clear()
      silence()
      back = close
      panel.classList.remove('strip')
      panel.replaceChildren(header, results)
      position(panel, bounds)
      const focus = preferred ? buttons.get(preferred) : results.querySelector('button')
      ;(focus ?? closeButton).focus({ preventScroll: true })
    }
    async function record(entry: Entry) {
      if (!guard()) return
      const id = entry.id
      const newPost = !seen.has(id)
      seen.add(id)
      try {
        await change({ type: 'lookup', id, newPost, manual: true, context })
      } catch {
        if (newPost) seen.delete(id)
        if (guard()) notify('Could not save lookup. Please try again.')
      }
    }
    function explain(entry: Entry) {
      if (!guard()) return clear()
      back = () => showResults(entry)
      panel.replaceChildren(header)
      explanation(panel, entry, lang, guard, context)
      const tools = el('div', 'tools')
      const returnButton = control('Back to results', back)
      tools.append(returnButton, saveButton(entry, state(), guard, context, notify))
      panel.append(tools)
      position(panel, bounds)
      returnButton.focus({ preventScroll: true })
      void record(entry)
    }
    function lookup() {
      if (!valid()) return clear()
      const entries = manualMatches(text, language)
      const { min, max } = prefs()
      if (!entries.length)
        results.append(el('p', '', 'No reliable match. Try selecting a shorter phrase or a different word.'))
      else if (entries.length > 1) results.append(el('p', '', 'Choose the meaning that fits.'))
      for (const entry of entries) {
        const row = el('section', 'sense')
        const { term, definition } = meaning(entry, lang)
        row.append(term, definition)
        const level = entry.level === 'Unrated' ? -1 : levels.indexOf(entry.level)
        const outside =
          level < 0
            ? min !== 'N5' || max !== 'N1'
            : level < levels.indexOf(min) || level > levels.indexOf(max)
        if (state().easy[entry.id] || outside)
          row.append(el('small', '', state().easy[entry.id] ? 'Too easy' : 'Outside your range'))
        const button = control('Explain', () => explain(entry))
        buttons.set(entry, button)
        const tools = el('div', 'tools')
        tools.append(button, saveButton(entry, state(), guard, context, notify))
        row.append(tools)
        results.append(row)
      }
      showResults()
    }
    ui.append(panel)
    back = close
    if (oneOff) lookup()
    else {
      panel.classList.add('strip')
      panel.replaceChildren(control('Translate', lookup))
      position(panel, bounds)
    }
    return true
  }
  return {
    open,
    get visible() {
      return panel.isConnected
    },
    get valid() {
      return valid()
    },
    close: () => clear(),
    back: () => back(),
  }
}
