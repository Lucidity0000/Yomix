import { useEffect, useState, useRef } from 'react'
import { ScanText, X } from 'lucide-react'
import { createWorker, OEM, PSM, type Worker } from 'tesseract.js'
import { assetURL, bytes } from './assets'
import type { Lang } from './types'

export function useScan(lang: Lang) {
  const task = useRef<{ worker?: Worker } | undefined>(undefined)
  const [percent, set] = useState<number>()
  const [result, show] = useState('')
  const [error, fail] = useState('')
  function stop() {
    const job = task.current
    task.current = undefined
    job?.worker?.terminate()
  }
  useEffect(() => stop, [])
  async function scan(image: File | HTMLCanvasElement, layout: 'block' | 'page' = 'block') {
    stop()
    const job: { worker?: Worker } = {}
    task.current = job
    set(0)
    fail('')
    show('')
    let path = ''
    try {
      if (image instanceof File && image.size > 24 * 1024 * 1024)
        throw new Error('Choose an image under 24 MB.')
      if (
        image instanceof File &&
        image.type &&
        !['image/png', 'image/jpeg', 'image/webp', 'image/bmp'].includes(image.type)
      )
        throw new Error('Use a PNG, JPEG, WebP or BMP image.')
      const bitmap = await createImageBitmap(image)
      if (task.current !== job) {
        bitmap.close()
        return
      }
      const scale = Math.min(2, 2900 / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(bitmap.width * scale)
      canvas.height = Math.round(bitmap.height * scale)
      const c = canvas.getContext('2d')!
      c.fillStyle = 'white'
      c.fillRect(0, 0, canvas.width, canvas.height)
      c.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      bitmap.close()
      const codes = lang === 'en' ? ['eng'] : ['chi_tra', 'eng']
      const data = await Promise.all(
        codes.map(async (code) => ({ code, data: await bytes('ocr/' + code + '.bin') })),
      )
      if (task.current !== job) return
      path = assetURL('ocr/read.js', 'text/javascript')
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
      if (task.current !== job) {
        await job.worker.terminate()
        return
      }
      await job.worker.setParameters({
        tessedit_pageseg_mode: layout === 'page' ? PSM.AUTO : PSM.SINGLE_BLOCK,
        user_defined_dpi: '200',
      })
      const {
        data: { text },
      } = await job.worker.recognize(canvas)
      if (task.current !== job) return
      if (!text.trim()) throw new Error('No readable text found. Try a closer crop.')
      const value =
        lang === 'zh'
          ? text.replace(/(?<=\p{Script=Han})[ \t]+(?=[\p{Script=Han}。！？、，；：])/gu, '')
          : text
      show(value.trim())
    } catch (e) {
      if (task.current === job)
        fail(
          e instanceof Error && /^(Use a|Choose an|No readable)/.test(e.message)
            ? e.message
            : 'Couldn’t read this image. Try a well-lit, horizontal crop.',
        )
    } finally {
      if (path.startsWith('blob:')) URL.revokeObjectURL(path)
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
    cancel: () => {
      stop()
      set(undefined)
    },
  }
}

export function Ocr({ lang, append }: { lang: Lang; append: (text: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const { scan, result, show, error, percent, cancel } = useScan(lang)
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
          <small>Offline · {lang === 'en' ? 'English' : 'Traditional Chinese'}</small>
        )}
      </div>
      {error && <small role="alert">{error}</small>}
      {result && (
        <div className="stack scan-result">
          <textarea
            rows={4}
            aria-label="Recognized text"
            value={result}
            onChange={(e) => show(e.target.value)}
          />
          <div className="between">
            <button onClick={() => show('')}>
              <X size={15} />
              Discard
            </button>
            <button
              className="outline"
              onClick={() => {
                append(result)
                show('')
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
