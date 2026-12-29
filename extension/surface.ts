const protectedField = [
  'input[type=password]',
  'input[autocomplete^=cc-]',
  '[autocomplete=one-time-code]',
  'input[name*=otp i]',
  'input[name*=password i]',
  '[data-private]',
  '[data-sensitive]',
  'input[name*=verification i]',
  'input[name*=creditcard i]',
  '[aria-label*=banking i]',
].join(',')
const skip = [
  'input',
  'textarea',
  'select',
  'option',
  'button',
  'pre',
  'code',
  'script',
  'style',
  'svg',
  'canvas',
  'iframe',
  '[contenteditable]',
  '[aria-hidden=true]',
  '[hidden]',
  '[inert]',
  '[role=textbox]',
  '[role=combobox]',
  '[role=dialog]',
  '[role=log]',
  'dialog',
  'form',
  '[aria-label*=private i]',
  '[aria-label*=chat i]',
  '[aria-label*=message i]',
  '[class*=private i]',
  '[class*=message i]',
  '[class*=chat i]',
  '[id*=password i]',
].join(',')
const interactive =
  'a, label, audio, video, summary, [role=button], [role=link], [onclick], [tabindex], [draggable=true]'
export function protectedPage() {
  return document.designMode === 'on' || document.hidden || !!document.querySelector(protectedField)
}

function restricted(text: string) {
  return /(?:\d[ -]?){4,}|(?:one.time|verification|authentication|security|login) code|驗證碼|信用卡|網路銀行/i.test(
    text,
  )
}

export function selectedText() {
  const selection = document.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return ''
  const range = selection.getRangeAt(0)
  const node = range.commonAncestorContainer
  const parent = node instanceof Element ? node : node.parentElement
  if (!parent || parent.closest(skip) || parent.getRootNode() !== document) return ''
  // Check the entire selection before retrieving its content. Editable fields
  // nested between two ordinary paragraphs make the whole range ineligible.
  for (const field of parent.querySelectorAll(skip)) if (range.intersectsNode(field)) return ''
  const value = selection.toString()
  return value.length <= 30000 && !restricted(value) ? value : ''
}

function inView(rect: DOMRect) {
  return (
    rect.top >= 0 &&
    rect.left >= 0 &&
    rect.right <= innerWidth &&
    rect.bottom <= innerHeight &&
    rect.width > 0 &&
    rect.height > 0
  )
}

function background(parent: Element): string | null {
  let color = ''
  for (let el: Element | null = parent; el; el = el.parentElement) {
    const css = getComputedStyle(el)
    if (
      css.opacity !== '1' ||
      css.transform !== 'none' ||
      css.filter !== 'none' ||
      css.mixBlendMode !== 'normal' ||
      css.visibility !== 'visible' ||
      css.writingMode !== 'horizontal-tb' ||
      css.direction === 'rtl'
    )
      return null
    if (color) continue
    if (css.backgroundImage !== 'none') return null
    if (css.backgroundColor.startsWith('rgb(')) color = css.backgroundColor
    else if (css.backgroundColor !== 'rgba(0, 0, 0, 0)') return null
  }
  return color || 'rgb(255, 255, 255)'
}

// Yield only fully visible, ordinary text nodes. The reader panel can handle
// selections that span links, long paragraphs or unusual layouts.
type Fragment = { node: Text; start: number; end: number; bg: string }
type Paragraph = { parent: Element; unit: Element; text: string; pieces: Fragment[] }
export function visibleParagraphs() {
  const paragraphs = new Map<Element, Paragraph>()
  const range = document.createRange()
  const blocks = document.querySelectorAll('p, blockquote, li, dd, [role=article], article')
  const seen = new Set<Node>()
  for (const block of blocks) {
    const bounds = block.getBoundingClientRect()
    if (bounds.bottom <= 0 || bounds.top >= innerHeight || bounds.right <= 0 || bounds.left >= innerWidth)
      continue
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    let node: Node | null
    while ((node = walker.nextNode())) {
      if (!(node instanceof Text) || seen.has(node)) continue
      seen.add(node)
      const parent = node.parentElement
      if (!parent || parent.closest(skip + ',' + interactive) || parent.isContentEditable) continue
      range.selectNodeContents(node)
      if (!inView(range.getBoundingClientRect())) continue
      const bg = background(parent)
      if (!bg || !node.data.trim() || restricted(node.data)) continue
      const paragraph = parent.closest('p, blockquote, li, dd') || block
      const unit = parent.closest('section, article, [role=article]') || paragraph
      const entry: Paragraph = paragraphs.get(paragraph) ?? { parent: paragraph, unit, text: '', pieces: [] }
      // Inline formatting may divide one sentence into several text nodes.
      // Keep a common sentence index but never place a marker across nodes.
      if (entry.text && !/\s$/.test(entry.text) && !/^\s/.test(node.data)) entry.text += ' '
      const start = entry.text.length
      entry.text += node.data
      entry.pieces.push({ node, bg, start, end: entry.text.length })
      paragraphs.set(paragraph, entry)
    }
  }
  return paragraphs.values()
}

export function placement(node: Text, start: number, end: number, japanese: string) {
  const range = new Range()
  range.setStart(node, start)
  range.setEnd(node, end)
  const rects = range.getClientRects()
  if (rects.length !== 1 || !inView(rects[0])) return null
  const rect = rects[0]
  // Keep the original if the replacement is wrapped, occluded or too small.
  for (const ratio of [0.05, 0.5, 0.95]) {
    const hit = document.elementFromPoint(rect.left + ratio * rect.width, rect.top + rect.height / 2)
    if (hit !== node.parentElement) return null
  }
  const font = Math.min(
    parseFloat(getComputedStyle(node.parentElement!).fontSize),
    rect.height * 0.82,
    rect.width / Array.from(japanese).length,
  )
  return font < 11 ? null : { rect, font }
}
