import { useLayoutEffect, useState, useRef } from 'react'
import { ScanText, X } from 'lucide-react'
import { createWorker, OEM, PSM, type Worker } from 'tesseract.js'
import { assetURL, bytes } from './assets'
import { resolveLanguage } from './language'
import { cleanScan, ocrCodes } from './media/source'
import type { Lang } from './types'

type ScanJob = { worker?: Worker; path?: string; controller: AbortController; canvas?: HTMLCanvasElement }
export function useScan(lang: Lang, autoLanguage = false) {
  const task = useRef<ScanJob | undefined>(undefined)
  const mode = autoLanguage ? 'auto' : lang
  const [percent, set] = useState<number>()
  const [result, show] = useState('')
  const [reviewing, review] = useState(false)
  const [error, fail] = useState('')
  function stop() {
    const job = task.current
    task.current = undefined
    job?.controller.abort()
    if (job?.canvas) job.canvas.width = 0
    if (job?.path?.startsWith('blob:')) URL.revokeObjectURL(job.path)
    void job?.worker?.terminate().catch(() => {})
  }
  function cancel() {
    stop()
    show('')
    set(undefined)
    fail('')
    review(false)
  }
  useLayoutEffect(() => {
    // End an in-flight recognition job when the model choice changes.
    // Keep completed text and corrections until the reader discards them.
    set(undefined)
    fail('')
    return stop
  }, [mode])
  async function scan(
    image: File | HTMLCanvasElement | (() => HTMLCanvasElement),
    layout: 'block' | 'page' = 'block',
  ) {
    cancel()
    const job: ScanJob = { controller: new AbortController() }
    task.current = job
    set(0)
    try {
      if (image instanceof File && image.size > 24 * 1024 * 1024)
        throw new Error('Choose an image under 24 MB.')
      if (
        image instanceof File &&
        image.type &&
        !['image/png', 'image/jpeg', 'image/webp', 'image/bmp'].includes(image.type)
      )
        throw new Error('Use a PNG, JPEG, WebP or BMP image.')
      // PDF pages and manga crops are already decoded. Draw them directly
      // without creating another full-size bitmap.
      const bitmap =
        image instanceof File ? await createImageBitmap(image) : typeof image === 'function' ? image() : image
      const canvas = (job.canvas = document.createElement('canvas'))
      try {
        if (task.current !== job) return
        if (bitmap.width * bitmap.height > 32_000_000) throw new Error('Choose an image under 32 megapixels.')
        const scale = Math.min(2, 2900 / Math.max(bitmap.width, bitmap.height))
        canvas.width = Math.max(1, Math.round(bitmap.width * scale))
        canvas.height = Math.max(1, Math.round(bitmap.height * scale))
        const c = canvas.getContext('2d')!
        c.fillStyle = 'white'
        c.fillRect(0, 0, canvas.width, canvas.height)
        c.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      } finally {
        if (bitmap instanceof ImageBitmap) bitmap.close()
        else if (typeof image === 'function') bitmap.width = 0
      }
      const codes = ocrCodes(lang, autoLanguage)
      const data = await Promise.all(
        codes.map(async (code) => ({
          code,
          data: await bytes('ocr/' + code + '.bin', job.controller.signal),
        })),
      )
      if (task.current !== job) return
      const path = (job.path = assetURL('ocr/read.js', 'text/javascript'))
      job.worker = await createWorker(data, OEM.LSTM_ONLY, {
        workerPath: path,
        workerBlobURL: false,
        corePath: path,
        cacheMethod: 'none',
        errorHandler: () => {},
        logger: ({ status, progress }) => {
          if (task.current === job && status === 'recognizing text') set(Math.round(progress * 100))
        },
      })
      // Recognition never reinitializes the worker with the same data.
      data.length = 0
      if (job.path?.startsWith('blob:')) URL.revokeObjectURL(job.path)
      job.path = undefined
      if (task.current !== job) {
        await job.worker.terminate()
        return
      }
      await job.worker.setParameters({
        tessedit_pageseg_mode: layout === 'page' ? PSM.AUTO : PSM.SINGLE_BLOCK,
        user_defined_dpi: '200',
      })
      if (task.current !== job) return
      const {
        data: { text },
      } = await job.worker.recognize(canvas)
      if (task.current !== job) return
      if (!text.trim()) throw new Error('No readable text found. Try a closer crop.')
      show(cleanScan(text))
      review(true)
    } catch (e) {
      if (task.current === job)
        fail(
          e instanceof Error && /^(Use a|Choose an|No readable)/.test(e.message)
            ? e.message
            : 'Couldn’t read this image. Try a well-lit, horizontal crop.',
        )
    } finally {
      if (task.current === job) {
        stop()
        set(undefined)
      }
    }
  }
  return {
    scan,
    result,
    show,
    error,
    percent,
    cancel,
    reviewing,
  }
}

export function Ocr({
  lang,
  autoLanguage = false,
  append,
}: {
  lang: Lang
  autoLanguage?: boolean
  append: (text: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const { scan, result, show, error, percent, cancel, reviewing } = useScan(lang, autoLanguage)
  const detected = resolveLanguage(result, { language: lang, autoLanguage })
  return (
    <div className="scan">
      <input
        ref={input}
        type="file"
        hidden
        accept="image/*"
        aria-label="Image for text recognition"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void scan(f)
        }}
      />
      <div className="between wrap">
        <button
          type="button"
          className="link"
          disabled={percent !== undefined}
          onClick={() => input.current?.click()}
        >
          <ScanText size={17} />
          Scan image
        </button>
        {percent !== undefined ? (
          <button className="link" onClick={cancel}>
            Scanning {percent}% · Cancel
          </button>
        ) : (
          <small>
            Offline ·{' '}
            {autoLanguage && !result.trim()
              ? 'Auto-detect'
              : detected === 'en'
                ? 'English'
                : 'Traditional Chinese'}
          </small>
        )}
      </div>
      {error && <small role="alert">{error}</small>}
      {reviewing && (
        <div className="stack scan-result">
          <textarea
            rows={4}
            aria-label="Recognized text"
            value={result}
            onChange={(e) => show(e.target.value)}
          />
          <div className="between">
            <button onClick={cancel}>
              <X size={15} />
              Discard
            </button>
            <button
              className="outline"
              disabled={!result.trim()}
              onClick={() => {
                append(result)
                cancel()
              }}
            >
              Insert text
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
