import { Wllama } from '@wllama/wllama'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { assetURL } from '../assets'

export const models = {
  plamo: {
    name: 'PLaMo 3 Translate 0.8B',
    role: 'Translation with sentence context and Japanese register',
    repo: 'pfnet/plamo-3-translate-0.8b-GGUF',
    revision: '437115d67f543bcf630eac1cdc0735f8cdee4b2e',
    file: 'plamo-3-translate-0.8b-Q4_0.gguf',
    size: 547543232,
    sha: '33deed2822f799de4d15bb03bea1ac40efa7d663d9239ee54cc7f65f5ab92917',
    license:
      'PFN model license. Commercial use requires prior registration and eligibility or a separate license.',
  },
  plamo2: {
    name: 'PLaMo 3 Translate 2B',
    role: 'Larger translator for complex phrasing · allow 6 GB free memory',
    repo: 'pfnet/plamo-3-translate-2b-GGUF',
    revision: '784723518cc5a92bdca184a79b4b9934c9543b2d',
    file: 'plamo-3-translate-2b-Q4_0.gguf',
    size: 1698577120,
    sha: '429b7934c88332262b4cca9fd5de36eb02e00f42dcd08ceb511a23e7ee4abafb',
    license:
      'PFN model license. Commercial use requires prior registration and eligibility or a separate license. Use a high-memory 64-bit desktop browser.',
  },
  qwen: {
    name: 'Qwen 2.5 0.5B Instruct',
    role: 'Tutor, grammar questions and short translations',
    repo: 'Qwen/Qwen2.5-0.5B-Instruct-GGUF',
    revision: '9217f5db79a29953eb74d5343926648285ec7e67',
    file: 'qwen2.5-0.5b-instruct-q4_0.gguf',
    size: 428730208,
    sha: '7671c0c304e6ce5a7fc577bcb12aba01e2c155cc2efd29b2213c95b18edaf6ed',
    license: 'Apache 2.0 · Qwen team',
  },
} as const
export type ModelId = keyof typeof models
export const modelIds = Object.keys(models) as ModelId[]
export function modelSize(n: number) {
  return Math.round(n / 1048576) + ' MiB'
}
function openDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('yomu-models-v1', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('files')
    req.onerror = () => reject(new Error('Model storage unavailable. Check browser permissions.'))
    req.onsuccess = () => resolve(req.result)
  })
}
async function transaction<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('files', mode)
      const request = op(tx.objectStore('files'))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(new Error('Model storage failed. Check available disk space.'))
    })
  } finally {
    db.close()
  }
}
// File-backed storage allows random reads without keeping a second large blob
// in memory. Older browsers and installations can continue to use IndexedDB.
async function storageDirectory(create = false) {
  try {
    const root = await navigator.storage?.getDirectory?.()
    return await root?.getDirectoryHandle('yomu-models', { create })
  } catch {
    return undefined
  }
}
async function privateFile(id: ModelId) {
  try {
    const directory = await storageDirectory()
    const handle = await directory?.getFileHandle(models[id].sha)
    const file = await handle?.getFile()
    if (file?.size === models[id].size) return file
  } catch {
    /* The file isn't installed in this storage backend. */
  }
}
async function openWriter(id: ModelId) {
  try {
    const directory = await storageDirectory(true)
    const handle = await directory?.getFileHandle(models[id].sha, { create: true })
    return await handle?.createWritable()
  } catch {
    return undefined
  }
}
export async function installed() {
  const keys = await transaction('readonly', (s) => s.getAllKeys())
  const files = await Promise.all(modelIds.map(privateFile))
  return modelIds.filter((id, i) => files[i] || keys.includes(models[id].sha))
}
export async function readModel(id: ModelId): Promise<Blob | undefined> {
  const file = await privateFile(id)
  if (file) return file
  const legacy: Blob | undefined = await transaction('readonly', (s) => s.get(models[id].sha))
  if (!legacy) return
  const writer = await openWriter(id)
  if (writer) {
    try {
      await legacy.stream().pipeTo(writer)
      const migrated = await privateFile(id)
      if (migrated) {
        await transaction('readwrite', (s) => s.delete(models[id].sha)).catch(() => {})
        return migrated
      }
    } catch {
      /* Keep using the original on low storage or unsupported filesystems. */
    }
  }
  return legacy
}
export async function install(
  id: ModelId,
  file: File | undefined,
  signal: AbortSignal,
  report: (n: number) => void,
) {
  const m = models[id]
  if (file && file.size !== m.size)
    throw new Error('Choose the exact ' + m.file + ' from the linked release.')
  const capacity = await navigator.storage?.estimate?.()
  if (capacity?.quota && capacity.quota - (capacity.usage || 0) < m.size)
    throw new Error('Not enough space for this model.')
  const url = 'https://huggingface.co/' + m.repo + '/resolve/' + m.revision + '/' + m.file
  const stream =
    file?.stream() ??
    (await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' }).then(
      (r) => {
        if (!r.ok || !r.body)
          throw new Error('Download unavailable. Import the verified file from the model page.')
        return r.body
      },
    ))
  if (!stream) throw new Error('No model data available.')
  const reader = stream.getReader()
  const writer = await openWriter(id)
  const hash = sha256.create()
  let received = 0
  // Flush small batches to private storage so large model
  // downloads never accumulate the whole model on the JavaScript heap.
  const block = 8 * 1024 * 1024
  const buffer = new Uint8Array(block)
  const parts: Blob[] = []
  let batch = 0
  try {
    while (true) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      received += value.length
      if (received > m.size) throw new Error('Unexpected model size.')
      hash.update(value)
      for (let start = 0; start < value.length;) {
        const count = Math.min(value.length - start, block - batch)
        buffer.set(value.subarray(start, start + count), batch)
        batch += count
        start += count
        if (batch === block) {
          if (writer) await writer.write(buffer)
          else parts.push(new Blob([buffer]))
          batch = 0
          await new Promise<void>((r) => setTimeout(r, 0))
        }
      }
      report(Math.floor((received / m.size) * 100))
    }
    if (received !== m.size || bytesToHex(hash.digest()) !== m.sha)
      throw new Error('File verification failed. No model was saved.')
    signal.throwIfAborted()
    if (writer) {
      if (batch) await writer.write(buffer.subarray(0, batch))
      signal.throwIfAborted()
      // A writable commits atomically on close. A failed import never replaces
      // the last verified model, even on cancellation or storage exhaustion.
      await writer.close()
    } else {
      if (batch) parts.push(new Blob([buffer.subarray(0, batch)]))
      await transaction('readwrite', (s) => s.put(new Blob(parts), m.sha))
    }
  } catch (error) {
    await writer?.abort().catch(() => {})
    throw error
  } finally {
    await reader.cancel().catch(() => {})
  }
}
let active: { id: ModelId; instance: Wllama; url: string } | undefined
let tail: Promise<unknown> = Promise.resolve()
let idle: number | undefined
function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const task = tail.then(work, work)
  tail = task.catch(() => {})
  return task
}
async function unload() {
  clearTimeout(idle)
  const prev = active
  active = undefined
  if (prev) {
    if (prev.url.startsWith('blob:')) URL.revokeObjectURL(prev.url)
    await prev.instance.exit().catch(() => {})
  }
}
export function release() {
  return enqueue(unload)
}
export function remove(id: ModelId) {
  return enqueue(async () => {
    if (active?.id === id) await unload()
    const directory = await storageDirectory()
    try {
      await directory?.removeEntry(models[id].sha)
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error
    }
    await transaction('readwrite', (s) => s.delete(models[id].sha))
  })
}
export type Message = { role: 'system' | 'user' | 'assistant'; content: string }
export function infer(id: ModelId, input: string | Message[], signal: AbortSignal, maxTokens: number) {
  return enqueue(async () => {
    signal.throwIfAborted()
    clearTimeout(idle)
    try {
      if (active?.id !== id) {
        await unload()
        signal.throwIfAborted()
        const blob = await readModel(id)
        if (!blob) throw new Error('Install or import this model under Settings → Translation & tutor.')
        const url = assetURL('wasm/wllama.wasm', 'application/wasm')
        const quiet = () => {}
        const instance = new Wllama(
          { default: url },
          { suppressNativeLog: true, logger: { log: quiet, error: quiet, warn: quiet, debug: quiet } },
        )
        // The runtime defaults to a remote compatibility worker on older
        // browsers. Never fetch code from a CDN when the user selects local.
        instance.setCompat(null)
        active = { id, instance, url }
        try {
          await instance.loadModel([blob], {
            n_ctx: 1536,
            n_threads: 1,
            n_parallel: 1,
            n_gpu_layers: 0,
            n_batch: 128,
            warmup: false,
          })
        } catch (err) {
          await unload()
          throw new Error(
            'Could not start the model. Try closing other tabs or using a recent Chromium browser.',
            { cause: err },
          )
        }
      }
      signal.throwIfAborted()
      const options = { temperature: 0.1, max_tokens: maxTokens, abortSignal: signal, stream: false as const }
      const runtime = active.instance
      const answer =
        typeof input === 'string'
          ? (
              await runtime.createCompletion({
                ...options,
                prompt: input,
                stop: ['<|plamo:tag|>', '<|plamo:bos|>'],
              })
            ).choices[0]?.text
          : (await runtime.createChatCompletion({ ...options, messages: input })).choices[0]?.message.content
      signal.throwIfAborted()
      if (!answer?.trim()) throw new Error('The model returned no text.')
      return answer.trim()
    } finally {
      idle = window.setTimeout(() => void release(), 90000)
    }
  })
}
