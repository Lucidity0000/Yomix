import { OEM, PSM } from 'tesseract.js'
import { assetURL, bytes } from './assets'

// Speak the bundled Tesseract.js 7 worker protocol directly. Its convenience
// client hides the worker until initialization succeeds, so an interrupted
// language load could leave both the worker and the scan promise alive.
export async function recognize(
  canvas: HTMLCanvasElement,
  codes: string[],
  layout: 'page' | 'block',
  signal: AbortSignal,
  progress: (percent: number) => void,
) {
  const png = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Image encoding failed')))),
  )
  canvas.width = 0
  signal.throwIfAborted()
  const packs = await Promise.all(
    codes.map(async (code) => ({ code, data: await bytes('ocr/' + code + '.bin', signal) })),
  )
  signal.throwIfAborted()
  const image = new Uint8Array(await png.arrayBuffer())
  signal.throwIfAborted()
  const path = await assetURL('ocr/read.js', 'text/javascript', signal)
  let worker: Worker | undefined
  let loaded = false
  try {
    signal.throwIfAborted()
    const client = (worker = new Worker(path))
    // One job at a time, with a unique action for each step. Reject on any
    // startup failure, cancellation or a worker that stops responding.
    async function run(action: string, payload: object, transfer: Transferable[] = []) {
      signal.throwIfAborted()
      let timer: number | undefined
      let cancel: () => void = () => {}
      try {
        return await new Promise<string>((resolve, reject) => {
          cancel = () => reject(signal.reason)
          signal.addEventListener('abort', cancel, { once: true })
          timer = window.setTimeout(() => reject(new Error('Scan timed out')), 180000)
          client.onerror = client.onmessageerror = () => reject(new Error('Scan worker failed'))
          client.onmessage = ({ data }) => {
            if (data.jobId !== action) return
            if (data.status === 'reject') reject(new Error(String(data.data)))
            if (data.status === 'resolve') resolve(data.data?.text ?? '')
            if (data.status === 'progress' && data.data.status === 'recognizing text')
              progress(Math.round(data.data.progress * 100))
          }
          client.postMessage({ workerId: 'scan', jobId: action, action, payload }, transfer)
        })
      } finally {
        clearTimeout(timer)
        signal.removeEventListener('abort', cancel)
      }
    }
    await run('load', { options: { lstmOnly: true, corePath: path, logging: false } })
    if (path.startsWith('blob:')) URL.revokeObjectURL(path)
    loaded = true
    await run(
      'loadLanguage',
      { langs: packs, options: { cacheMethod: 'none', lstmOnly: true, gzip: true } },
      packs.map(({ data }) => data.buffer),
    )
    await run('initialize', { langs: codes.join('+'), oem: OEM.LSTM_ONLY, config: {} })
    await run('setParameters', {
      params: {
        tessedit_pageseg_mode: layout === 'page' ? PSM.AUTO : PSM.SINGLE_BLOCK,
        user_defined_dpi: '200',
      },
    })
    return await run('recognize', { image, options: {}, output: { text: true } }, [image.buffer])
  } finally {
    worker?.terminate()
    if (!loaded && path.startsWith('blob:')) URL.revokeObjectURL(path)
  }
}
