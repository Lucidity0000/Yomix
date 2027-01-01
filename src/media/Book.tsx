import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, ChevronLeft, ChevronRight, ScanText } from 'lucide-react'
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist'
import { fileBlocks, fileHash } from '../fileHash'
import { Passage } from '../Passage'
import { useScan } from '../Ocr'
import { resolveLanguage } from '../language'
import { Count, PickFile, Start, useLanguageHint, type ViewProps } from './common'
import { pdfLoader, readEpub, type BookData } from './books'
import { ReadingSession } from './units'
import { firstOffset, restoreOffset } from './location'

type Position = { page: number; ratio: number; offset?: number }
const first = { page: 0, ratio: 0 }
function saved(id: string, total: number): Position | undefined {
  try {
    const pos = JSON.parse(localStorage.getItem(id) ?? 'null')
    if (
      pos &&
      Number.isInteger(pos.page) &&
      pos.page >= 0 &&
      pos.page < total &&
      Number.isFinite(pos.ratio) &&
      pos.ratio >= 0 &&
      pos.ratio <= 1
    )
      return {
        page: pos.page,
        ratio: pos.ratio,
        offset: Number.isSafeInteger(pos.offset) && pos.offset >= 0 ? pos.offset : undefined,
      }
  } catch {
    /* Positions are optional. */
  }
}
export function Book(props: ViewProps) {
  const [file, choose] = useState<File>()
  const [key, advance] = useState(0)
  const open = (
    <PickFile
      label={file ? 'Change book' : 'Open book'}
      accept=".epub,.pdf,application/epub+zip,application/pdf"
      secondary={!!file}
      choose={(file) => {
        choose(file)
        advance((n) => n + 1)
      }}
    />
  )
  if (!file)
    return (
      <Start
        title="Read a local book"
        description="Open an EPUB or PDF. Your place is saved on this device so you can resume when you reopen the file."
      >
        {open}
      </Start>
    )
  return (
    <>
      <div className="between wrap">
        <b className="media-file">{file.name}</b>
        {open}
      </div>
      <LoadBook key={key} file={file} {...props} />
    </>
  )
}

function LoadBook({ file, ...props }: { file: File } & ViewProps) {
  const [loaded, set] = useState<{ data: BookData; id: string; resume?: Position }>()
  const [error, fail] = useState('')
  useEffect(() => {
    const loading = new AbortController()
    const { signal } = loading
    let reader: ReturnType<typeof pdfLoader> | undefined
    async function load() {
      try {
        if (file.size > 128 * 1024 * 1024) throw new Error('Choose a book under 128 MB.')
        // Keep the exact fingerprint for old resume records. Reuse the first
        // slice to start PDF.js without collecting a second copy of the book.
        const pdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf'
        let header: Uint8Array | undefined
        const hash = await fileHash(file.size)
        const step = 256 * 1024
        let id: string
        try {
          for await (const chunk of fileBlocks(file.stream(), step, signal)) {
            hash.update(chunk)
            if (pdf && !header) header = chunk.slice()
          }
          signal.throwIfAborted()
          id = 'yomu-book-' + hash.digest()
        } finally {
          hash.destroy?.()
        }
        let data: BookData
        if (pdf) {
          reader = pdfLoader((message) => {
            loading.abort()
            set(undefined)
            fail(message)
          })
          data = await reader.load(file, header ?? new Uint8Array())
        } else data = await readEpub(file, () => signal.aborted)
        if (!signal.aborted) set({ data, id, resume: saved(id, data.total) })
      } catch (e) {
        reader?.close()
        reader = undefined
        if (!signal.aborted)
          fail(
            e instanceof Error && /^(Choose|This|Protected)/.test(e.message)
              ? e.message
              : 'Could not open this book. Choose a valid, unprotected PDF or EPUB.',
          )
      }
    }
    void load()
    return () => {
      loading.abort()
      reader?.close()
    }
  }, [file])
  if (error) return <p role="alert">{error}</p>
  if (!loaded) return <p role="status">Opening book…</p>
  return <BookReader {...loaded} {...props} />
}

function BookReader({
  data,
  id,
  resume,
  lang,
  autoLanguage,
  onLanguage,
  reveal,
}: ViewProps & { data: BookData; id: string; resume?: Position }) {
  const [position, set] = useState<Position | undefined>(() => (resume ? undefined : first))
  const [remember, toggle] = useState(true)
  const [error, fail] = useState('')
  const view = useRef<HTMLDivElement>(null)
  const location = useRef<Position>(first)
  const pending = useRef<number | undefined>(undefined)
  const session = useMemo(() => new ReadingSession(), [])
  const page = position?.page ?? resume?.page ?? 0
  const part = data.pages?.[page]
  const chapter = part?.chapter ?? data.chapters.filter((c) => c.page <= page).length - 1
  const chapterStart = data.chapters[chapter]?.page ?? 0
  const chapterEnd = data.chapters[chapter + 1]?.page ?? data.total
  const source = useMemo(
    () => part && resolveLanguage(part.text, { language: lang, autoLanguage }),
    [part, lang, autoLanguage],
  )
  useLanguageHint(data.pages ? onLanguage : undefined, source)
  const unit = part && source && session.run(part.text, source, 'epub-' + page, part.section)
  function write(value: Position | null) {
    try {
      if (value) localStorage.setItem(id, JSON.stringify(value))
      else localStorage.removeItem(id)
      fail('')
      return true
    } catch {
      fail('Couldn’t update the saved position. You can continue reading.')
      return false
    }
  }
  function flush() {
    if (pending.current === undefined) return
    clearTimeout(pending.current)
    pending.current = undefined
    if (part && view.current) location.current.offset = firstOffset(view.current)
    if (remember) write(location.current)
  }
  // A language switch replaces the passage DOM. Reattach the observer and
  // restore the live reading offset without resetting to the page's first line.
  useLayoutEffect(() => {
    if (position) location.current = position
  }, [position])
  useLayoutEffect(() => {
    if (!position || !view.current) return
    const el = view.current
    const restore = () => {
      const { offset, ratio } = location.current
      if (offset !== undefined && restoreOffset(el, offset)) return
      el.scrollTop = ratio * Math.max(0, el.scrollHeight - el.clientHeight)
    }
    restore()
    const resize = new ResizeObserver(restore)
    resize.observe(el)
    if (el.firstElementChild) resize.observe(el.firstElementChild)
    if (remember) write(location.current)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', flush)
    return () => {
      resize.disconnect()
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', flush)
      flush()
    }
  }, [position, remember, source])
  const turn = (page: number) => set({ page, ratio: 0 })
  const forget = (
    <button
      className="link"
      onClick={() => {
        flush()
        if (write(null)) {
          // Forgetting persistence must not jump a live reader back to the
          // beginning of the page it opened on.
          set(position ? location.current : first)
          toggle(false)
        }
      }}
    >
      Forget position
    </button>
  )
  if (!position)
    return (
      <>
        <div className="media-resume stack">
          <h2>
            <BookOpen size={20} />
            Page {page + 1} of {data.total}
          </h2>
          <div className="inline wrap">
            <button className="primary" onClick={() => set(resume)}>
              Resume reading
            </button>
            <button className="outline" onClick={() => set(first)}>
              Start over
            </button>
            {forget}
          </div>
          {error && <p role="alert">{error}</p>}
        </div>
      </>
    )
  return (
    <>
      <div className="between wrap">
        {!!data.chapters.length && (
          <select
            aria-label="Chapter"
            value={chapter}
            onChange={(e) => turn(data.chapters[Number(e.target.value)].page)}
          >
            <option disabled value={-1}>
              Chapters
            </option>
            {data.chapters.map((c, i) => (
              <option value={i} key={i}>
                {c.title}
              </option>
            ))}
          </select>
        )}
        <div className="inline">
          <button className="icon" aria-label="Previous page" onClick={() => turn(page - 1)} disabled={!page}>
            <ChevronLeft />
          </button>
          <label>
            Page{' '}
            <input
              key={page}
              aria-label="Page number"
              type="number"
              min="1"
              max={data.total}
              defaultValue={page + 1}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
              onBlur={(e) => {
                const value = e.currentTarget.valueAsNumber
                if (e.currentTarget.validity.valid && Number.isInteger(value) && value !== page + 1)
                  turn(value - 1)
                else e.currentTarget.value = String(page + 1)
              }}
            />{' '}
            of {data.total}
          </label>
          <button
            className="icon"
            aria-label="Next page"
            onClick={() => turn(page + 1)}
            disabled={page + 1 >= data.total}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
      {part && (
        <div className="inline">
          <progress
            aria-label="Chapter progress"
            max={chapterEnd - chapterStart}
            value={page - chapterStart + 1}
          />
          <small>
            {Math.round((100 * (page - chapterStart + 1)) / (chapterEnd - chapterStart))}% of chapter
          </small>
        </div>
      )}
      <div
        className="book-page"
        ref={view}
        tabIndex={0}
        aria-label="Book page"
        onScroll={(e) => {
          const el = e.currentTarget
          if (el.scrollHeight <= el.clientHeight) return
          const ratio = Math.min(1, Math.max(0, el.scrollTop / (el.scrollHeight - el.clientHeight)))
          location.current = { page, ratio }
          // Avoid forcing layout and synchronous storage for every scroll tick.
          clearTimeout(pending.current)
          pending.current = window.setTimeout(flush, 120)
        }}
      >
        {data.pdf ? (
          <PdfPage
            key={page}
            pdf={data.pdf}
            page={page}
            session={session}
            lang={lang}
            autoLanguage={autoLanguage}
            onLanguage={onLanguage}
            reveal={reveal}
          />
        ) : (
          unit && <Passage key={page + unit.lang} unit={unit} reveal={reveal} />
        )}
      </div>
      <div className="between wrap">
        {unit && <Count count={unit.count} />}
        {remember ? (
          forget
        ) : (
          <button
            className="link"
            onClick={() => {
              set(location.current)
              toggle(true)
            }}
          >
            Remember position
          </button>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </>
  )
}

function PdfPage({
  pdf,
  page,
  session,
  lang,
  autoLanguage,
  onLanguage,
  reveal,
}: ViewProps & { pdf: PDFDocumentProxy; page: number; session: ReadingSession }) {
  const image = useRef<HTMLCanvasElement>(null)
  const [text, set] = useState<string>()
  const [error, fail] = useState('')
  const { scan, result, show, error: scanError, percent, cancel, reviewing } = useScan(lang, autoLanguage)
  useEffect(() => {
    const canvas = image.current!
    let closed = false,
      loaded: PDFPageProxy | undefined,
      render: RenderTask | undefined
    async function read() {
      try {
        const p = (loaded = await pdf.getPage(page + 1))
        if (closed) return
        const size = p.getViewport({ scale: 1 })
        const viewport = p.getViewport({ scale: Math.min(2.5, 2600 / Math.max(size.width, size.height)) })
        canvas.width = viewport.width
        canvas.height = viewport.height
        render = p.render({ canvas, viewport, annotationMode: 0 })
        await render.promise
        if (closed) return
        // Some PDFs render correctly but have a broken or empty text layer.
        // The user may explicitly scan that page only after file permissions pass.
        const content = await p.getTextContent({ disableNormalization: true }).catch(() => null)
        const source =
          content?.items
            .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
            .join('') ?? ''
        if (!closed) set(source.trim() ? source : '')
      } catch {
        if (!closed) fail('Unable to display this page. Try another page or a different layout.')
      } finally {
        loaded?.cleanup()
      }
    }
    void read()
    return () => {
      closed = true
      render?.cancel()
      canvas.width = 0
    }
  }, [pdf, page])
  const original = text || result
  const source = useMemo(
    () => resolveLanguage(original, { language: lang, autoLanguage }),
    [original, lang, autoLanguage],
  )
  useLanguageHint(onLanguage, original.trim() ? source : undefined)
  const unit = text && session.run(text, source, 'pdf-' + page, 'page-' + page)
  return (
    <div className="media-columns">
      <canvas ref={image} aria-label={'PDF page ' + (page + 1)} />
      <div className="stack">
        <h2>Reading panel</h2>
        {error ? (
          <p role="alert">{error}</p>
        ) : text === undefined ? (
          <small role="status">Rendering page…</small>
        ) : unit ? (
          <>
            <Passage key={unit.lang} unit={unit} reveal={reveal} />
            <Count count={unit.count} />
          </>
        ) : (
          <>
            <p>This page has no usable text layer. Scan it on this device to read the words.</p>
            {percent === undefined ? (
              <button className="outline" onClick={() => void scan(image.current!, 'page')}>
                <ScanText size={17} />
                Scan this page
              </button>
            ) : (
              <button className="link" onClick={cancel}>
                Scanning {percent}% · Cancel
              </button>
            )}
            {scanError && <p role="alert">{scanError}</p>}
            {reviewing && (
              <>
                <textarea
                  rows={7}
                  aria-label="Review recognized text"
                  value={result}
                  onChange={(e) => show(e.target.value)}
                />
                <button className="primary" disabled={!result.trim()} onClick={() => set(result)}>
                  Read text
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
