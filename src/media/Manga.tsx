import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { ArrowDown, ArrowUp, BoxSelect, RotateCw, ScanText, Trash2, ZoomIn, ZoomOut } from 'lucide-react'
import { useScan } from '../Ocr'
import { Passage } from '../Passage'
import { resolveLanguage } from '../language'
import type { Unit } from '../session'
import { useData } from '../store'
import { ReadingSession } from './units'
import { Count, PickFile, Start, useLanguageHint, type ViewProps } from './common'
import { crop, detect, rotateBox, styleFor, type Box } from './bubbles'

type Bubble = { id: number; box: Box; text: string }

export function Manga(props: ViewProps) {
  const [file, choose] = useState<File>()
  const [image, set] = useState<{ file: File; artwork: HTMLCanvasElement; boxes: Box[] }>()
  const [error, fail] = useState('')
  useEffect(() => {
    if (!file) return
    let closed = false
    let artwork: HTMLCanvasElement | undefined
    async function load(file: File) {
      let bitmap: ImageBitmap | undefined
      try {
        if (file.size > 24 * 1024 * 1024 || !/^(image\/(png|jpeg|bmp|webp))?$/.test(file.type))
          throw new Error()
        bitmap = await createImageBitmap(file)
        if (closed) return
        if (bitmap.width * bitmap.height > 32_000_000) throw new Error()
        const boxes = detect(bitmap)
        // Keep a single full-resolution surface for both display and OCR.
        // Transfer the pixels directly when supported, otherwise draw once.
        artwork = document.createElement('canvas')
        artwork.setAttribute('aria-label', 'Original manga page')
        artwork.width = bitmap.width
        artwork.height = bitmap.height
        const renderer = artwork.getContext('bitmaprenderer')
        if (renderer) renderer.transferFromImageBitmap(bitmap)
        else artwork.getContext('2d')!.drawImage(bitmap, 0, 0)
        set({ file, artwork, boxes })
      } catch {
        if (artwork) artwork.width = 0
        if (!closed) fail('Choose a readable PNG, JPEG, WebP or BMP under 24 MB and 32 megapixels.')
      } finally {
        bitmap?.close()
      }
    }
    void load(file)
    return () => {
      closed = true
      if (artwork) artwork.width = 0
    }
  }, [file])
  const open = (
    <PickFile
      label={file ? 'Change image' : 'Open image'}
      accept="image/png,image/jpeg,image/webp,image/bmp"
      secondary={!!file}
      choose={(f) => {
        set(undefined)
        fail('')
        choose(f)
      }}
    />
  )
  if (!file)
    return (
      <Start
        title="Read a manga page"
        description="Open an image and select a speech bubble. Review the recognized text before adding Japanese to the artwork."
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
      {error ? (
        <p role="alert">{error}</p>
      ) : image?.file === file ? (
        <Board {...props} artwork={image.artwork} boxes={image.boxes} />
      ) : (
        <p role="status">Finding speech bubbles…</p>
      )}
    </>
  )
}

function Board({
  artwork,
  boxes,
  lang,
  autoLanguage,
  onLanguage,
  reveal,
}: ViewProps & { artwork: HTMLCanvasElement; boxes: Box[] }) {
  const [bubbles, set] = useState<Bubble[]>(() => boxes.map((box, i) => ({ id: i + 1, box, text: '' })))
  const [selected, select] = useState<number | undefined>(bubbles[0]?.id)
  const [zoom, scale] = useState(1)
  const [rotation, rotate] = useState(0)
  const [drawing, draw] = useState(!boxes.length)
  const [draft, preview] = useState<Box>()
  const [linked, link] = useState<Set<number>>(new Set())
  const next = useRef(boxes.length + 1)
  const start = useRef<{ x: number; y: number } | undefined>(undefined)
  const stage = useRef<HTMLDivElement>(null)
  const session = useMemo(() => new ReadingSession(), [])
  const current = bubbles.find((b) => b.id === selected)
  const index = bubbles.findIndex((b) => b.id === selected)
  const unitFor = (b: Bubble) =>
    session.run(b.text, resolveLanguage(b.text, { language: lang, autoLanguage }), 'bubble-' + b.id, 'manga')
  const linkedUnit = current && linked.has(current.id) && current.text ? unitFor(current) : undefined
  // Rotate the displayed surface while keeping crop coordinates in the
  // original image. Rotating or zooming never allocates a second canvas.
  const ratio = artwork.width / artwork.height
  const sideways = rotation % 2 === 1
  useLayoutEffect(() => {
    stage.current!.append(artwork)
    return () => artwork.remove()
  }, [artwork])
  useLayoutEffect(() => {
    artwork.style.width = (sideways ? ratio * 100 : 100) + '%'
    artwork.style.transform = `translate(-50%, -50%) rotate(${rotation * 90}deg)`
  }, [artwork, ratio, rotation, sideways])
  function point(e: PointerEvent) {
    const rect = e.currentTarget.getBoundingClientRect()
    const clip = (n: number) => Math.min(1, Math.max(0, n))
    return { x: clip((e.clientX - rect.left) / rect.width), y: clip((e.clientY - rect.top) / rect.height) }
  }
  function rectangle(e: PointerEvent) {
    const { x, y } = point(e),
      a = start.current!
    return { x: Math.min(x, a.x), y: Math.min(y, a.y), w: Math.abs(x - a.x), h: Math.abs(y - a.y) }
  }
  function add(box: Box) {
    const id = next.current++
    set((prev) => [...prev, { box, id, text: '' }])
    select(id)
    draw(false)
  }
  function move(dir: number) {
    const ordered = [...bubbles]
    ordered.splice(index + dir, 0, ...ordered.splice(index, 1))
    set(ordered)
  }
  return (
    <>
      <div className="between wrap">
        <div className="inline wrap">
          <button className="outline" aria-pressed={drawing} onClick={() => draw(!drawing)}>
            <BoxSelect size={18} />
            Select region
          </button>
          <button
            className="icon"
            aria-label="Zoom out"
            disabled={zoom <= 0.5}
            onClick={() => scale(zoom - 0.25)}
          >
            <ZoomOut size={19} />
          </button>
          <small>{zoom * 100}%</small>
          <button
            className="icon"
            aria-label="Zoom in"
            disabled={zoom >= 4}
            onClick={() => scale(zoom + 0.25)}
          >
            <ZoomIn size={19} />
          </button>
          <button className="icon" aria-label="Rotate page" onClick={() => rotate((rotation + 1) % 4)}>
            <RotateCw size={19} />
          </button>
        </div>
        <Count count={session.getSection('manga').count} />
      </div>
      {drawing && (
        <div className="between wrap">
          <small>Drag over a bubble or start with the whole image and adjust its edges.</small>
          <button className="link" onClick={() => add({ x: 0, y: 0, w: 1, h: 1 })}>
            Select whole image
          </button>
        </div>
      )}
      <div className="manga-layout">
        <div className="manga-scroll" tabIndex={0} aria-label="Manga artwork">
          <div className="manga-image" style={{ width: zoom * 100 + '%' }}>
            <div
              ref={stage}
              className="manga-artwork"
              style={{ aspectRatio: sideways ? 1 / ratio : ratio }}
            />
            {bubbles.map((b, i) => (
              <Layer
                key={b.id}
                bubble={b}
                number={i + 1}
                reveal={reveal}
                selected={b.id === selected}
                box={rotateBox(b.box, rotation)}
                choose={() => select(b.id)}
                unit={b.text ? unitFor(b) : undefined}
                onLinked={(value) =>
                  link((prev) => {
                    if (prev.has(b.id) === value) return prev
                    const copy = new Set(prev)
                    if (value) copy.add(b.id)
                    else copy.delete(b.id)
                    return copy
                  })
                }
              />
            ))}
            {drawing && (
              <div
                className="manga-draw"
                onPointerDown={(e) => {
                  if (!e.isPrimary) return
                  e.currentTarget.setPointerCapture(e.pointerId)
                  start.current = point(e)
                }}
                onPointerMove={(e) => {
                  if (start.current && e.isPrimary) preview(rectangle(e))
                }}
                onPointerCancel={() => {
                  start.current = undefined
                  preview(undefined)
                }}
                onPointerUp={(e) => {
                  if (!start.current || !e.isPrimary) return
                  const rect = rectangle(e)
                  if (rect.w > 0.008 && rect.h > 0.008) add(rotateBox(rect, -rotation))
                  start.current = undefined
                  preview(undefined)
                }}
              >
                {draft && <span style={styleFor(draft)} />}
              </div>
            )}
          </div>
        </div>
        <div className="stack manga-edit">
          {current ? (
            <>
              <div className="between wrap">
                <select
                  aria-label="Selected bubble"
                  value={current.id}
                  onChange={(e) => select(Number(e.target.value))}
                >
                  {bubbles.map((b, i) => (
                    <option value={b.id} key={b.id}>
                      Bubble {i + 1}
                    </option>
                  ))}
                </select>
                <div className="inline">
                  <button
                    className="icon"
                    aria-label="Move earlier"
                    disabled={!index}
                    onClick={() => move(-1)}
                  >
                    <ArrowUp size={17} />
                  </button>
                  <button
                    className="icon"
                    aria-label="Move later"
                    disabled={index === bubbles.length - 1}
                    onClick={() => move(1)}
                  >
                    <ArrowDown size={17} />
                  </button>
                  <button
                    className="icon"
                    aria-label="Remove bubble"
                    onClick={() => {
                      session.forgetRun('bubble-' + current.id)
                      const rest = bubbles.filter((b) => b !== current)
                      set(rest)
                      select(rest[0]?.id)
                    }}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              </div>
              {linkedUnit && (
                <div className="media-linked">
                  <small>This bubble fits better in the reading panel.</small>
                  <Passage
                    key={current.id + '-' + current.text + '-' + linkedUnit.lang}
                    unit={linkedUnit}
                    reveal={reveal}
                  />
                </div>
              )}
              <Editor
                key={current.id}
                artwork={artwork}
                bubble={current}
                lang={lang}
                autoLanguage={autoLanguage}
                onLanguage={onLanguage}
                save={(patch) => set(bubbles.map((b) => (b.id === selected ? { ...b, ...patch } : b)))}
              />
            </>
          ) : (
            <small>No bubble selected. Draw a region to scan or type its text.</small>
          )}
        </div>
      </div>
    </>
  )
}

function Editor({
  artwork,
  bubble,
  lang,
  autoLanguage,
  onLanguage,
  save,
}: Pick<ViewProps, 'lang' | 'autoLanguage' | 'onLanguage'> & {
  artwork: HTMLCanvasElement
  bubble: Bubble
  save: (patch: Partial<Bubble>) => void
}) {
  const [vertical, orient] = useState(false)
  const canReadVertical = autoLanguage || lang === 'zh'
  const verticalMode = canReadVertical && vertical
  const { result, reviewing, error, percent, scan, cancel } = useScan(
    verticalMode ? 'zh' : lang,
    autoLanguage && !verticalMode,
  )
  const [edited, edit] = useState<string>()
  const text = edited ?? (reviewing ? result : bubble.text)
  useLanguageHint(
    onLanguage,
    text.trim() ? resolveLanguage(text, { language: lang, autoLanguage }) : undefined,
  )
  return (
    <>
      <details>
        <summary>Adjust region</summary>
        {(['x', 'y', 'w', 'h'] as const).map((axis, i) => (
          <label className="between" key={axis}>
            {['Left', 'Top', 'Width', 'Height'][i]}
            <input
              type="range"
              min={i < 2 ? 0 : 1}
              max={i < 2 ? 99 : 100}
              value={Math.round(bubble.box[axis] * 100)}
              onChange={(e) => {
                cancel()
                const box = { ...bubble.box, [axis]: e.target.valueAsNumber / 100 }
                box.w = Math.min(1 - box.x, box.w)
                box.h = Math.min(1 - box.y, box.h)
                // Preserve a hand-corrected draft, but remove any accepted
                // overlay until the new rectangle has been reviewed.
                if (bubble.text && edited === undefined) edit(bubble.text)
                save({ box, text: '' })
              }}
            />
          </label>
        ))}
      </details>
      {canReadVertical && (
        <label className="inline">
          <input
            type="checkbox"
            checked={vertical}
            disabled={percent !== undefined}
            onChange={(e) => orient(e.target.checked)}
          />
          Vertical text · right to left
        </label>
      )}
      {percent !== undefined ? (
        <button className="outline" onClick={cancel}>
          Scanning {percent}% · Cancel
        </button>
      ) : (
        <button
          className="outline"
          onClick={() => {
            edit(undefined)
            void scan(() => crop(artwork, bubble.box, verticalMode))
          }}
        >
          <ScanText size={17} />
          Scan bubble
        </button>
      )}
      {error && <small role="alert">{error} You can enter the text below.</small>}
      <label className="field">
        Review bubble text
        <textarea
          rows={4}
          disabled={percent !== undefined}
          value={text}
          placeholder="Scan or type the original text…"
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <button
        className="primary"
        disabled={!text.trim() || percent !== undefined}
        onClick={() => {
          save({ text })
          edit(undefined)
          cancel()
        }}
      >
        {bubble.text ? 'Update bubble' : 'Read bubble'}
      </button>
      {bubble.text && (
        <button
          className="link"
          onClick={() => {
            cancel()
            edit(undefined)
            save({ text: '' })
          }}
        >
          Clear overlay
        </button>
      )}
    </>
  )
}

function Layer({
  bubble,
  box,
  number,
  selected,
  choose,
  unit,
  onLinked,
  reveal,
}: {
  bubble: Bubble
  box: Box
  number: number
  selected: boolean
  choose: () => void
  unit?: Unit
  onLinked: (linked: boolean) => void
  reveal: boolean
}) {
  const s = useData()
  const ref = useRef<HTMLDivElement>(null)
  const [linked, set] = useState(false)
  const [original, show] = useState(false)
  useLayoutEffect(() => show(false), [unit])
  const fits = !!unit
    ?.getMatches(s)
    .some((m) => unit.appeared.has(m.start) || !unit.sections.atLimit(m, s.prefs.limit))
  useLayoutEffect(() => {
    const el = ref.current!
    const measure = () => {
      const inner = el.querySelector<HTMLElement>('.bubble-text')
      const small =
        !!unit &&
        (!fits || !inner || inner.scrollHeight > el.clientHeight || inner.scrollWidth > el.clientWidth)
      set(small)
      onLinked(small)
    }
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(el)
    if (el.lastElementChild) resize.observe(el.lastElementChild)
    return () => resize.disconnect()
  }, [unit, fits, s.size, onLinked])
  return (
    <div
      className={'manga-box' + (selected ? ' chosen' : '')}
      style={styleFor(box)}
      ref={ref}
      data-reveal={reveal}
    >
      <button className="bubble-number" aria-label={'Select bubble ' + number} onClick={choose}>
        {number}
      </button>
      {unit && (
        <div
          className="bubble-text"
          style={{ visibility: linked ? 'hidden' : 'visible' }}
          data-original={original || reveal}
          onClick={choose}
        >
          <Passage key={unit.lang + bubble.text} unit={unit} reveal={reveal} onReveal={show} />
        </div>
      )}
    </div>
  )
}
