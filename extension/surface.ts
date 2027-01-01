const protectedField = [
  'input[type=password]',
  'input[autocomplete*=cc- i]',
  '[autocomplete~=one-time-code i]',
  '[aria-label*=verification i]',
  '[aria-label*=password i]',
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
  '[role=searchbox]',
  '[role=spinbutton]',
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

// Match the entire run first. Never exempt four digits embedded in a longer
// account number or a spaced/dashed code just because they resemble a year.
const yearPrefix =
  /\b(?:in|during|since|until|before|after|from|through|by|year|January|February|March|April|May|June|July|August|September|October|November|December)[ \t]+$/i
const codeContext =
  /\b(?:OTP|PIN|CVV|2FA|MFA|passcode|password|code|sign[ -]?in|log[ -]?in|verification|authentication)\b|密碼|認證碼|安全碼|登入/i
export function restricted(text: string) {
  if (/(?:one.time|verification|authentication|security|login) code|驗證碼|信用卡|網路銀行/i.test(text))
    return true
  let year = false
  for (const match of text.matchAll(/\d(?:[ -]?\d){3,}/g)) {
    if (!/^(?:18|19|20)\d{2}$/.test(match[0])) return true
    const before = text.slice(Math.max(0, match.index - 32), match.index)
    const after = text.slice(match.index + 4)
    const chineseYear = !/[a-z0-9_]$/i.test(before) && /^[ \t]*年/.test(after)
    const englishYear = yearPrefix.test(before) && !/^[a-z0-9_]/i.test(after)
    if (!chineseYear && !englishYear) return true
    year = true
  }
  return year && codeContext.test(text)
}

export function selectedText(): { text: string } | { error: string } {
  const unavailable = { error: 'Select visible page text outside forms and private areas first.' }
  const selection = document.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return unavailable
  const range = selection.getRangeAt(0)
  const node = range.commonAncestorContainer
  const parent = node instanceof Element ? node : node.parentElement
  if (!parent || parent.closest(skip) || parent.getRootNode() !== document) return unavailable
  // Check visibility before retrieving any content, including selections made
  // programmatically and fields nested between two eligible paragraphs.
  function readable(element: Element) {
    return (
      !(element instanceof HTMLElement && element.isContentEditable) &&
      element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      getComputedStyle(element).getPropertyValue('-webkit-text-security') === 'none'
    )
  }
  if (!readable(parent)) return unavailable
  const fields = document.createTreeWalker(parent, NodeFilter.SHOW_ELEMENT, {
    acceptNode: (field) =>
      range.intersectsNode(field) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT,
  })
  for (let field = fields.nextNode(); field instanceof Element; field = fields.nextNode())
    if (field.matches(skip) || !readable(field)) return unavailable
  const value = selection.toString()
  if (value.length > 30000) return { error: 'Select up to 30,000 characters at a time.' }
  if (!value.trim()) return unavailable
  if (restricted(value))
    return { error: 'Skipped for privacy. Select a passage without possible codes or private numbers.' }
  return { text: value }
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
      css.clipPath !== 'none' ||
      css.contentVisibility === 'hidden' ||
      css.getPropertyValue('-webkit-text-security') !== 'none' ||
      (el === parent && css.getPropertyValue('-webkit-text-fill-color') === 'rgba(0, 0, 0, 0)') ||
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

// Geometry comes first. A tall text node can occupy hundreds of lines.
// Locate the complete visible lines before requesting any text from the DOM.
// CharacterData.length and Range measurements do not copy the node's data.
interface WindowBounds {
  top: number
  left: number
  bottom: number
  right: number
}
function clip(parent: Element) {
  const bounds: WindowBounds = { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
  for (let p: Element | null = parent; p && p !== document.documentElement; p = p.parentElement) {
    const css = getComputedStyle(p)
    if (css.overflowX === 'visible' && css.overflowY === 'visible') continue
    const rect = p.getBoundingClientRect()
    if (css.overflowX !== 'visible') {
      bounds.left = Math.max(bounds.left, rect.left + p.clientLeft)
      bounds.right = Math.min(bounds.right, rect.left + p.clientLeft + p.clientWidth)
    }
    if (css.overflowY !== 'visible') {
      bounds.top = Math.max(bounds.top, rect.top + p.clientTop)
      bounds.bottom = Math.min(bounds.bottom, rect.top + p.clientTop + p.clientHeight)
    }
  }
  return bounds
}
function hitLine(node: Text, r: DOMRect, overlay?: Element) {
  for (const ratio of [0.05, 0.5, 0.95]) {
    const x = r.left + r.width * ratio
    const y = r.top + r.height / 2
    // An expanded comparison can cover its own anchor on a narrow screen.
    // Keep checking for intervening host elements under our overlay.
    const hit = overlay
      ? document.elementsFromPoint(x, y).find((element) => element !== overlay)
      : document.elementFromPoint(x, y)
    if (hit !== node.parentElement) return false
  }
  return true
}
function visibleSlice(node: Text, range: Range) {
  const parent = node.parentElement!
  const screen = clip(parent)
  const size = node.length
  if (!size) return
  // The checked CSS path guarantees ordinary horizontal flow. If the text
  // wraps over columns or has non-monotone geometry, fail closed.
  const lines = range.getClientRects()
  let top: number | undefined,
    bottom = 0,
    last = -Infinity
  for (const line of lines) {
    if (!line.width || !line.height) continue
    if (line.top < last - 1) return
    last = line.top
    if (line.top < screen.top) continue
    if (line.bottom > screen.bottom) break
    if (line.left < screen.left || line.right > screen.right || !hitLine(node, line)) {
      if (top !== undefined) break
      continue
    }
    top ??= line.top
    bottom = line.bottom
  }
  if (top === undefined) return
  function lowerBound(y: number) {
    let lo = 0,
      hi = size
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      range.setStart(node, mid)
      range.setEnd(node, mid + 1)
      const box = range.getBoundingClientRect()
      if (box.top + box.height / 2 < y) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  const from = lowerBound(top)
  const until = lowerBound(bottom)
  if (from >= until || until - from > 30000) return
  range.setStart(node, from)
  range.setEnd(node, until)
  for (const line of range.getClientRects()) {
    if (
      line.width &&
      line.height &&
      (line.top < screen.top ||
        line.bottom > screen.bottom ||
        line.left < screen.left ||
        line.right > screen.right ||
        !hitLine(node, line))
    )
      return
  }
  return { from, until }
}
export type Fragment = { node: Text; start: number; end: number; offset: number; bg: string }
export type Paragraph = { parent: Element; unit: Element; text: string; pieces: Fragment[] }
export function visibleParagraphs() {
  const paragraphs = new Map<Element, Paragraph>()
  const range = document.createRange()
  const blocks = document.querySelectorAll('p, blockquote, li, dd, [role=listitem], [role=article], article')
  const seen = new Set<Node>()
  const unsafe = new Set<Element>()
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
      const paragraph = parent.closest('p, blockquote, li, dd, [role=listitem]') || block
      if (unsafe.has(paragraph)) continue
      range.selectNodeContents(node)
      const box = range.getBoundingClientRect()
      if (
        !box.width ||
        !box.height ||
        box.bottom <= 0 ||
        box.top >= innerHeight ||
        box.right <= 0 ||
        box.left >= innerWidth
      )
        continue
      const bg = background(parent)
      if (!bg) continue
      const span = visibleSlice(node, range)
      if (!span) continue
      const value = node.substringData(span.from, span.until - span.from)
      if (!value.trim()) continue
      if (restricted(value)) {
        unsafe.add(paragraph)
        paragraphs.delete(paragraph)
        continue
      }
      const unit = parent.closest('section, article, [role=article], [role=listitem], li') || paragraph
      const entry: Paragraph = paragraphs.get(paragraph) ?? { parent: paragraph, unit, text: '', pieces: [] }
      if (entry.text && !/\s$/.test(entry.text) && !/^\s/.test(value)) entry.text += ' '
      const start = entry.text.length
      entry.text += value
      entry.pieces.push({ node, bg, start, end: entry.text.length, offset: span.from })
      paragraphs.set(paragraph, entry)
    }
  }
  return [...paragraphs.values()].filter(({ text }) => !restricted(text))
}

export function placement(node: Text, start: number, end: number, japanese: string, overlay?: Element) {
  if (
    !node.isConnected ||
    !node.parentElement ||
    node.parentElement.closest(skip + ',' + interactive) ||
    end > node.length
  )
    return null
  const range = new Range()
  range.setStart(node, start)
  range.setEnd(node, end)
  const rects = range.getClientRects()
  if (rects.length !== 1 || !inView(rects[0])) return null
  const rect = rects[0]
  // Keep the original if the replacement is wrapped, occluded or too small.
  if (!hitLine(node, rect, overlay)) return null
  const font = Math.min(
    parseFloat(getComputedStyle(node.parentElement!).fontSize),
    rect.height * 0.82,
    rect.width / Array.from(japanese).length,
  )
  return font < 11 ? null : { rect, font }
}

export function permittedVideo(video: HTMLVideoElement) {
  if (
    !video.isConnected ||
    video.closest(skip) ||
    video.mediaKeys ||
    video.srcObject ||
    video.error ||
    !video.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
  )
    return false
  const rect = video.getBoundingClientRect()
  const x = rect.left + rect.width / 2
  const y = rect.top + rect.height / 2
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    x > 0 &&
    y > 0 &&
    x < innerWidth &&
    y < innerHeight &&
    document.elementsFromPoint(x, y).includes(video)
  )
}
