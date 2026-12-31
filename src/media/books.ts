import { strFromU8, unzipSync } from 'fflate'
import type { PDFDocumentProxy, PDFDocumentLoadingTask, PDFWorker } from 'pdfjs-dist'
import { assetURL } from '../assets'

export type Chapter = { title: string; page: number }
export type Page = { text: string; section: string; chapter: number }
export type BookData = { chapters: Chapter[]; total: number } & (
  { pages: Page[]; pdf?: never } | { pdf: PDFDocumentProxy; pages?: never }
)
const unsupported = 'This layout isn’t supported. Choose an EPUB with reflowable text or an unprotected PDF.'

function xml(data: Uint8Array | undefined) {
  if (!data) throw new Error(unsupported)
  const source = strFromU8(data)
  // XML documents stay detached. No markup, external entities, links, images
  // or styles from the archive can enter the reader.
  if (/<!ENTITY/i.test(source)) throw new Error(unsupported)
  const doc = new DOMParser().parseFromString(source.replaceAll('&nbsp;', '&#160;'), 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error(unsupported)
  return doc
}

function pathFor(root: string, href: string) {
  const path = decodeURIComponent(href.split('#')[0])
  if (/^(?:\/|[a-z]+:)|\\/i.test(path)) throw new Error(unsupported)
  const parts = root.split('/').slice(0, -1)
  for (const segment of path.split('/')) {
    if (segment === '..') {
      if (!parts.pop()) throw new Error(unsupported)
    } else if (segment && segment !== '.') parts.push(segment)
  }
  return parts.join('/')
}

// A page is a bounded run of prose, with stable boundaries independent of
// viewport and font. Progress is shared by every run in the same section.
function paginate(text: string) {
  const runs: string[] = []
  let from = 0
  while (text.length - from > 1750) {
    const candidate = text.slice(from, from + 1750)
    const last = Math.max(
      ...['. ', '? ', '! ', '。', '！', '？', '\n'].map((stop) => candidate.lastIndexOf(stop)),
    )
    let count = last >= 900 ? last + 1 : Math.max(1000, candidate.lastIndexOf(' '))
    if (/[\uD800-\uDBFF]/u.test(candidate[count - 1])) count--
    runs.push(text.slice(from, from + count))
    from += count
  }
  if (from < text.length) runs.push(text.slice(from))
  return runs
}

export function readEpub(bytes: Uint8Array): BookData {
  let size = 0,
    items = 0
  const files = unzipSync(bytes, {
    filter(file) {
      if (!/\.(xml|opf|xhtml|html|htm)$/i.test(file.name)) return false
      size += file.originalSize
      if (file.originalSize > 8 * 1024 * 1024 || size > 32 * 1024 * 1024 || ++items > 4096)
        throw new Error('This EPUB is too large for the reader.')
      return true
    },
  })
  if (files['META-INF/encryption.xml']) throw new Error('This EPUB is encrypted. Choose an unprotected book.')
  const root = xml(files['META-INF/container.xml']).querySelector('rootfile')?.getAttribute('full-path')
  if (!root) throw new Error(unsupported)
  const opf = xml(files[root])
  if (opf.querySelector('meta[property="rendition:layout"]')?.textContent?.trim() === 'pre-paginated')
    throw new Error(unsupported)
  const manifest = new Map(
    [...opf.querySelectorAll('manifest item')].map((item) => [item.id, item.getAttribute('href')]),
  )
  const chapters: Chapter[] = []
  const pages: Page[] = []
  let spineBytes = 0
  const spine = opf.querySelectorAll('spine itemref')
  if (spine.length > 4096) throw new Error(unsupported)
  for (const item of spine) {
    if (item.getAttribute('linear') === 'no') continue
    const href = manifest.get(item.getAttribute('idref') ?? '')
    if (!href) throw new Error(unsupported)
    const data = files[pathFor(root, href)]
    spineBytes += data?.length ?? 0
    if (spineBytes > 32 * 1024 * 1024) throw new Error(unsupported)
    const doc = xml(data)
    doc
      .querySelectorAll('head,script,style,svg,form,iframe,object,video,audio,[hidden],rt,rp')
      .forEach((n) => n.remove())
    doc.querySelectorAll('br').forEach((n) => n.replaceWith('\n'))
    const body = doc.querySelector('body')
    if (!body) throw new Error(unsupported)
    const chapter = chapters.length
    const title =
      body.querySelector('h1,h2,h3')?.textContent?.trim().slice(0, 100) || 'Chapter ' + (chapter + 1)
    const start = pages.length
    const blocks = [...body.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,pre,blockquote,div')].filter(
      (e) => !e.querySelector('p,h1,h2,h3,h4,h5,h6,li,pre,blockquote,div'),
    )
    const hasHeading = !!body.querySelector('h1,h2,h3,h4,h5,h6')
    const sections = new Map<Element, number>()
    let section = 0
    for (const node of blocks.length ? blocks : [body]) {
      const text = node.textContent?.trim()
      if (!text) continue
      const ancestor = node.closest('section,article')
      if (ancestor && !sections.has(ancestor)) sections.set(ancestor, sections.size)
      if (node.matches('h1,h2,h3,h4,h5,h6') || !hasHeading) section++
      const group = chapter + '/' + (ancestor ? 's' + sections.get(ancestor) : section)
      const prev = pages[pages.length - 1]
      if (prev?.section === group && prev.text.length + text.length <= 1750) prev.text += '\n\n' + text
      else for (const run of paginate(text)) pages.push({ text: run, section: group, chapter })
    }
    if (pages.length > start) chapters.push({ title, page: start })
  }
  if (!pages.length) throw new Error(unsupported)
  return { pages, chapters, total: pages.length }
}

async function outline(pdf: PDFDocumentProxy) {
  const chapters: Chapter[] = []
  const nodes = await pdf.getOutline()
  for (const node of (nodes ?? []).slice(0, 500)) {
    try {
      const dest = typeof node.dest === 'string' ? await pdf.getDestination(node.dest) : node.dest
      if (!dest) continue
      const page = typeof dest[0] === 'number' ? dest[0] : await pdf.getPageIndex(dest[0])
      if (page >= 0 && page < pdf.numPages) chapters.push({ title: node.title, page })
    } catch {
      /* Broken outline links must not block an otherwise readable page. */
    }
  }
  return chapters.sort((a, b) => a.page - b.page)
}

export function pdfLoader() {
  let task: PDFDocumentLoadingTask | undefined
  let worker: Worker | undefined, pdfWorker: PDFWorker | undefined
  let closed = false
  const paths = ['ocr/pdf.js', 'ocr/pdf.worker.js'].map((path) => assetURL(path, 'text/javascript'))
  async function load(data: Uint8Array): Promise<BookData> {
    const lib: typeof import('pdfjs-dist') = await import(/* @vite-ignore */ paths[0])
    if (closed) throw new Error('Closed')
    worker = new Worker(paths[1], { type: 'module' })
    pdfWorker = lib.PDFWorker.create({ port: worker })
    task = lib.getDocument({
      data,
      worker: pdfWorker,
      useWorkerFetch: false,
      useWasm: false,
      disableWorkerRendering: true,
      maxImageSize: 32_000_000,
      enableXfa: false,
      disableAutoFetch: true,
    })
    try {
      const pdf = await task.promise
      const permissions = await pdf.getPermissions()
      if (permissions && !permissions.has(lib.PermissionFlag.COPY)) throw new Error('Protected')
      return { pdf, total: pdf.numPages, chapters: await outline(pdf).catch(() => []) }
    } catch {
      throw new Error('This PDF is protected or unreadable. Choose an unprotected PDF with copying enabled.')
    }
  }
  function close() {
    closed = true
    // Terminating the owned worker also discards its parser and decoded pages.
    void task?.destroy().catch(() => {})
    pdfWorker?.destroy()
    worker?.terminate()
    paths.forEach((path) => {
      if (path.startsWith('blob:')) URL.revokeObjectURL(path)
    })
  }
  return { load, close }
}
