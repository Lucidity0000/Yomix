// The rendered Japanese and its source span can have different lengths.
// Measure against source offsets so that re-sampling and reflow do not move
// the saved EPUB passage. No page text or DOM ranges leave this function.
function runLength(node: ChildNode) {
  return (
    (node instanceof HTMLElement ? (node.dataset.source ?? node.textContent) : node.textContent)?.length ?? 0
  )
}

function topOf(node: ChildNode, at: number) {
  if (node instanceof HTMLElement) return node.getBoundingClientRect().top
  const range = document.createRange()
  range.setStart(node, at)
  range.setEnd(node, at + 1)
  return range.getBoundingClientRect().top
}

export function firstOffset(view: HTMLDivElement) {
  if (view.scrollTop <= 0) return 0
  const prose = view.querySelector(':scope > .prose')
  if (!prose) return
  const top = view.getBoundingClientRect().top
  let from = 0
  for (const node of prose.childNodes) {
    const length = runLength(node)
    if (!length) continue
    if (topOf(node, length - 1) >= top) {
      let lo = 0,
        hi = length - 1
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (topOf(node, mid) < top) lo = mid + 1
        else hi = mid
      }
      return from + lo
    }
    from += length
  }
}

export function restoreOffset(view: HTMLDivElement, offset: number) {
  const prose = view.querySelector(':scope > .prose')
  if (!prose) return false
  if (!offset) {
    view.scrollTop = 0
    return true
  }
  for (const node of prose.childNodes) {
    const length = runLength(node)
    if (offset < length) {
      view.scrollTop += topOf(node, offset) - view.getBoundingClientRect().top - 4
      return true
    }
    offset -= length
  }
  return false
}
