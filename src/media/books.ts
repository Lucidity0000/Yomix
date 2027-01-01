import { epubFiles } from './epub'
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
  // XML permits UTF-8 and both byte orders of UTF-16. Fail closed on
  // undecodable text rather than silently replacing characters.
  const encoding =
    data[0] === 0xff || data[1] === 0 ? 'utf-16le' : data[0] === 0xfe || data[0] === 0 ? 'utf-16be' : 'utf-8'
  const source = new TextDecoder(encoding, { fatal: true }).decode(data)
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

// Iterating only leaf block elements loses text directly inside a wrapper
// before and after a nested paragraph. Visit text nodes in source order,
// coalescing inline markup without separating words or repeating subtrees.
function* proseBlocks(body: Element) {
  const walker = body.ownerDocument.createTreeWalker(
    body,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_CDATA_SECTION,
  )
  let block: Element | undefined
  let text = ''
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const next =
      node.parentElement?.closest(
        'p,h1,h2,h3,h4,h5,h6,li,pre,blockquote,div,section,article,figcaption,dt,dd,td,th',
      ) ?? body
    if (block !== next) {
      if (block && text.trim()) yield { node: block, text: text.trim() }
      block = next
      text = ''
    }
    text += node.nodeValue
  }
  if (block && text.trim()) yield { node: block, text: text.trim() }
}

export async function readEpub(file: Blob, closed: () => boolean): Promise<BookData> {
  const read = await epubFiles(file, closed)
  const root = xml(await read('META-INF/container.xml'))
    .querySelector('rootfile')
    ?.getAttribute('full-path')
  if (!root) throw new Error(unsupported)
  const opf = xml(await read(root))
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
  let lastYield = performance.now()
  for (const item of spine) {
    if (performance.now() - lastYield > 16) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      if (closed()) throw new Error('Closed')
      lastYield = performance.now()
    }
    if (item.getAttribute('linear') === 'no') continue
    if (item.getAttribute('properties')?.split(/\s+/).includes('rendition:layout-pre-paginated'))
      throw new Error(unsupported)
    const href = manifest.get(item.getAttribute('idref') ?? '')
    if (!href) throw new Error(unsupported)
    const data = await read(pathFor(root, href))
    spineBytes += data?.length ?? 0
    if (spineBytes > 32 * 1024 * 1024) throw new Error(unsupported)
    const doc = xml(data)
    doc
      .querySelectorAll(
        'head,script,style,svg,form,iframe,object,video,audio,template,noscript,[hidden],rt,rp',
      )
      .forEach((n) => n.remove())
    doc.querySelectorAll('br').forEach((n) => n.replaceWith('\n'))
    const body = doc.querySelector('body')
    if (!body) throw new Error(unsupported)
    const chapter = chapters.length
    const title =
      body.querySelector('h1,h2,h3')?.textContent?.trim().slice(0, 100) || 'Chapter ' + (chapter + 1)
    const start = pages.length
    const hasHeading = !!body.querySelector('h1,h2,h3,h4,h5,h6')
    const sections = new Map<Element, number>()
    let section = 0
    for (const { node, text } of proseBlocks(body)) {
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

// The portable edition uses object URLs. Re-importing the PDF library from
// a new URL for every book leaks one module instance per open document.
let pdfLibrary: Promise<typeof import('pdfjs-dist')> | undefined
function library() {
  if (!pdfLibrary) {
    pdfLibrary = assetURL('ocr/pdf.js', 'text/javascript')
      .then(async (path) => {
        try {
          return await import(/* @vite-ignore */ path)
        } finally {
          if (path.startsWith('blob:')) URL.revokeObjectURL(path)
        }
      })
      .catch((error) => {
        pdfLibrary = undefined
        throw error
      })
  }
  return pdfLibrary
}

// PDF.js owns transferred buffers. Supply only the requested file ranges so
// large image and font streams on unread pages need not become resident.
function pdfSource(
  lib: typeof import('pdfjs-dist'),
  file: Blob,
  header: Uint8Array,
  interrupt: (message: string) => void,
) {
  if (file.size === header.length) return { data: header }
  class FileRanges extends lib.PDFDataRangeTransport {
    stopped = false
    override abort() {
      this.stopped = true
    }
    override async requestDataRange(begin: number, end: number) {
      try {
        const part = await file.slice(begin, end).arrayBuffer()
        if (this.stopped) return
        if (part.byteLength !== end - begin) throw new Error('Incomplete PDF range')
        this.onDataRange(begin, new Uint8Array(part))
      } catch {
        // PDFDataRangeTransport has no error channel. Terminate the whole
        // document if the source disappears, even after the first render.
        if (!this.stopped) interrupt('Could not read this PDF. Reopen the file to continue.')
      }
    }
  }
  return {
    range: new FileRanges(file.size, header, true),
    rangeChunkSize: header.length,
    disableStream: true,
  }
}

export function pdfLoader(onError: (message: string) => void) {
  let task: PDFDocumentLoadingTask | undefined
  let worker: Worker | undefined, pdfWorker: PDFWorker | undefined
  let closed = false
  let path = ''
  const controller = new AbortController()
  async function load(file: Blob, header: Uint8Array): Promise<BookData> {
    const lib = await library()
    if (closed) throw new Error('Closed')
    path = await assetURL('ocr/pdf.worker.js', 'text/javascript', controller.signal)
    if (closed) {
      if (path.startsWith('blob:')) URL.revokeObjectURL(path)
      throw new Error('Closed')
    }
    worker = new Worker(path, { type: 'module' })
    // A failed worker import or lost file never resolves the PDF.js promise.
    let interrupt!: (message: string) => void
    const unavailable = new Promise<never>((_, reject) => {
      interrupt = (message) => {
        if (closed) return
        reject(new Error(message))
        close()
        onError(message)
      }
    })
    worker.addEventListener('error', () => interrupt('Unable to run the local PDF reader.'), {
      once: true,
    })
    pdfWorker = lib.PDFWorker.create({ port: worker })
    task = lib.getDocument({
      ...pdfSource(lib, file, header, interrupt),
      worker: pdfWorker,
      useWorkerFetch: false,
      useWasm: false,
      disableWorkerRendering: true,
      maxImageSize: 32_000_000,
      enableXfa: false,
      disableAutoFetch: true,
    })
    try {
      const pdf = await Promise.race([task.promise, unavailable])
      if (closed || pdf.isPureXfa || pdf.numPages < 1) throw new Error(unsupported)
      const permissions = await Promise.race([pdf.getPermissions(), unavailable])
      if (closed || (permissions && !permissions.has(lib.PermissionFlag.COPY))) throw new Error('Protected')
      return {
        pdf,
        total: pdf.numPages,
        chapters: await Promise.race([outline(pdf), unavailable]).catch(() => []),
      }
    } catch (e) {
      if (e instanceof Error && e.message === unsupported) throw e
      throw new Error('This PDF is protected or unreadable. Choose an unprotected PDF with copying enabled.')
    }
  }
  function close() {
    if (closed) return
    closed = true
    controller.abort()
    if (path.startsWith('blob:')) URL.revokeObjectURL(path)
    // The transport must finish removing the document's loaded fonts and
    // page cache before we terminate its worker. Still close a failed worker.
    const terminate = () => {
      worker?.terminate()
      worker = undefined
      pdfWorker?.destroy()
      pdfWorker = undefined
    }
    if (!task) {
      terminate()
      return
    }
    const fallback = window.setTimeout(terminate, 1500)
    void task
      .destroy()
      .catch(() => {})
      .finally(() => {
        clearTimeout(fallback)
        terminate()
      })
  }
  return { load, close }
}
