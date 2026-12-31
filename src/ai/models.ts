import { Wllama } from '@wllama/wllama'
import { fileHash } from '../fileHash'
import { assetURL } from '../assets'

import { models, modelIds, type ModelId } from './registry'
export { models, modelIds, type ModelId }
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
export async function readModel(id: ModelId, signal?: AbortSignal): Promise<Blob | undefined> {
  signal?.throwIfAborted()
  const file = await privateFile(id)
  if (file) return file
  const legacy: Blob | undefined = await transaction('readonly', (s) => s.get(models[id].sha))
  if (!legacy) return
  signal?.throwIfAborted()
  const writer = await openWriter(id)
  if (writer) {
    try {
      await legacy.stream().pipeTo(writer, { signal })
      const migrated = await privateFile(id)
      if (migrated) {
        await transaction('readwrite', (s) => s.delete(models[id].sha)).catch(() => {})
        return migrated
      }
    } catch {
      signal?.throwIfAborted()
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
  signal.throwIfAborted()
  const m = models[id]
  if (file && file.size !== m.size)
    throw new Error('Choose the exact ' + m.file + ' from the linked release.')
  const capacity = await navigator.storage?.estimate?.()
  if (capacity?.quota && capacity.quota - (capacity.usage || 0) < m.size)
    throw new Error('Not enough space for this model.')
  // Release the previous model before allocating storage and hashing a new one.
  await enqueue(unload, signal)
  signal.throwIfAborted()
  const url = 'https://huggingface.co/' + m.repo + '/resolve/' + m.revision + '/' + m.file
  const stream =
    file?.stream() ??
    (await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' }).then(
      (r) => {
        if (!r.ok || !r.body) {
          void r.body?.cancel().catch(() => {})
          throw new Error('Download unavailable. Import the verified file from the model page.')
        }
        return r.body
      },
    ))
  if (!stream) throw new Error('No model data available.')
  const reader = stream.getReader()
  const cancel = () => {
    void reader.cancel().catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  const writer = await openWriter(id)
  const hash = await fileHash(m.size)
  let received = 0
  // Flush small batches to private storage so large model
  // downloads never accumulate the whole model on the JavaScript heap.
  const block = 1024 * 1024
  const buffer = new Uint8Array(block)
  const parts: Blob[] = []
  let batch = 0
  // A full write can take multiple frames to hash on a phone. Yield between
  // smaller slices without multiplying filesystem writes or copying the data.
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler
  async function verify(chunk: Uint8Array) {
    const step = 128 * 1024
    let since = performance.now()
    for (let pos = 0; pos < chunk.length; pos += step) {
      hash.update(chunk.subarray(pos, pos + step))
      if (pos + step < chunk.length && performance.now() - since >= 10) {
        await (scheduler?.yield?.() ?? new Promise<void>((r) => setTimeout(r, 0)))
        signal.throwIfAborted()
        since = performance.now()
      }
    }
  }
  try {
    while (true) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      received += value.length
      if (received > m.size) throw new Error('Unexpected model size.')
      for (let start = 0; start < value.length;) {
        const count = Math.min(value.length - start, block - batch)
        buffer.set(value.subarray(start, start + count), batch)
        batch += count
        start += count
        if (batch === block) {
          signal.throwIfAborted()
          await verify(buffer)
          if (writer) await writer.write(buffer)
          else {
            parts.push(new Blob([buffer]))
            await new Promise<void>((r) => setTimeout(r, 0))
          }
          batch = 0
        }
      }
      report(Math.floor((received / m.size) * 100))
    }
    signal.throwIfAborted()
    if (batch) await verify(buffer.subarray(0, batch))
    if (received !== m.size || hash.digest() !== m.sha)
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
    signal.throwIfAborted()
    if (
      error instanceof Error &&
      (error.name === 'QuotaExceededError' || /write data to data pipe|out of space/i.test(error.message))
    ) {
      throw new Error(
        'Could not save the model. Try a regular browser window, free some disk space or choose a smaller model.',
        { cause: error },
      )
    }
    throw error
  } finally {
    hash.destroy?.()
    signal.removeEventListener('abort', cancel)
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
let active: { id: ModelId; instance: Wllama } | undefined
let idle: number | undefined
// The CPU runtime has a single slot. Remove cancelled waiting jobs immediately,
// even if the preceding model is still loading. Never retain the last reply.
const waiting = new Set<() => void>()
let busy = false
function next() {
  const start = waiting.values().next().value
  busy = !!start
  if (start) {
    waiting.delete(start)
    start()
  }
}
function enqueue<T>(work: () => Promise<T>, signal?: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    signal?.throwIfAborted()
    function cancel() {
      waiting.delete(start)
      reject(signal?.reason)
    }
    function start() {
      signal?.removeEventListener('abort', cancel)
      work().then(resolve, reject).then(next)
    }
    signal?.addEventListener('abort', cancel, { once: true })
    waiting.add(start)
    if (!busy) next()
  })
}
async function unload() {
  clearTimeout(idle)
  const prev = active
  active = undefined
  if (prev) await prev.instance.exit().catch(() => {})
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
const qwenContext = 1536

// The tutor sends a system turn, at most one earlier exchange and a new
// question. Rare kanji can cost several tokens each. Reserve the answer and
// ChatML framing before deciding whether to keep that earlier exchange.
async function fitConversation(model: Wllama, messages: Message[], maxTokens: number) {
  if (messages.length <= 2) return messages
  const budget = qwenContext - maxTokens - 8 * (messages.length + 1)
  const text = messages.map((m) => m.content).join('\n')
  // UTF-8 bytes bound the token count for this byte-level tokenizer.
  if (new TextEncoder().encode(text).length <= budget) return messages
  const tokens = await model.tokenize(text, { parseSpecial: false })
  return tokens.length <= budget ? messages : [messages[0], messages[messages.length - 1]]
}

async function runtime(id: ModelId, signal: AbortSignal) {
  if (active?.id === id) return active.instance
  await unload()
  signal.throwIfAborted()
  const blob = await readModel(id, signal)
  signal.throwIfAborted()
  if (!blob) throw new Error('Install or import this model under Settings → Translation & tutor.')
  const url = assetURL('wasm/wllama.wasm', 'application/wasm')
  try {
    const quiet = () => {}
    const instance = new Wllama(
      { default: url },
      { suppressNativeLog: true, logger: { log: quiet, error: quiet, warn: quiet, debug: quiet } },
    )
    // Never fetch a CDN compatibility worker in local-only mode.
    instance.setCompat(null)
    active = { id, instance }
    const stop = () => void unload()
    signal.addEventListener('abort', stop, { once: true })
    try {
      await instance.loadModel([blob], {
        // Only Qwen needs a multi-turn conversation. Translators receive a
        // clipped sentence, a short fragment and at most two glossary entries.
        n_ctx: id === 'qwen' ? qwenContext : 1024,
        n_threads: 1,
        n_parallel: 1,
        n_gpu_layers: 0,
        n_batch: 64,
        n_ubatch: 32,
        n_ctx_checkpoints: 0,
        cache_idle_slots: false,
        warmup: false,
      })
      // loadModel prepares the file asynchronously before it owns a worker.
      // An earlier exit() can therefore succeed before the worker exists.
      if (signal.aborted) await instance.exit().catch(() => {})
      signal.throwIfAborted()
      return instance
    } catch (err) {
      await unload()
      signal.throwIfAborted()
      throw new Error(
        'Could not start the model. Try closing other tabs or using a recent Chromium browser.',
        { cause: err },
      )
    } finally {
      signal.removeEventListener('abort', stop)
    }
  } finally {
    // The portable WASM has already been compiled by the worker.
    if (url.startsWith('blob:')) URL.revokeObjectURL(url)
  }
}

const mismatch = Symbol('unverified')
export function infer(
  id: ModelId,
  input: string | Message[],
  signal: AbortSignal,
  maxTokens: number,
  forms?: readonly string[],
) {
  return enqueue(async () => {
    signal.throwIfAborted()
    clearTimeout(idle)
    const model = await runtime(id, signal)
    // The streaming API checks for cancellation between generated tokens.
    // Keep a responsive worker warm, but never leave a stuck one blocking
    // the queue after cancellation or a deadline.
    let watchdog: number | undefined
    const stop = () => {
      watchdog = window.setTimeout(() => void unload(), 1500)
    }
    signal.addEventListener('abort', stop, { once: true })
    try {
      signal.throwIfAborted()
      const options = {
        temperature: 0.1,
        seed: forms ? 42 : undefined,
        max_tokens: maxTokens,
        abortSignal: signal,
        stream: true as const,
      }
      let answer = ''
      function append(text: string, truncated: boolean) {
        answer += text
        if (!forms) return
        // Wllama cancels the request and releases its slot when onData
        // throws. Only reject early. Even an exact prefix might be followed
        // by a negation or explanation, so require the full result to align.
        const value = answer.trim()
        if (
          truncated ||
          !forms.some((ja) => ja.startsWith(value) || value === ja + '。' || value === ja + '！')
        )
          throw mismatch
      }
      if (typeof input === 'string') {
        await model.createCompletion({
          ...options,
          prompt: input,
          stop: ['<|plamo:tag|>', '<|plamo:bos|>'],
          onData: (chunk) => {
            const choice = chunk.choices[0]
            append(choice?.text ?? '', choice?.finish_reason === 'length')
          },
        })
      } else {
        const messages = id === 'qwen' && !forms ? await fitConversation(model, input, maxTokens) : input
        signal.throwIfAborted()
        await model.createChatCompletion({
          ...options,
          messages,
          onData: (chunk) => {
            const choice = chunk.choices[0]
            append(choice?.delta?.content ?? '', choice?.finish_reason === 'length')
          },
        })
      }
      signal.throwIfAborted()
      if (!answer.trim()) throw new Error('The model returned no text.')
      return answer.trim()
    } catch (error) {
      signal.throwIfAborted()
      if (error === mismatch) return ''
      // A failed runtime may have lost its worker. Allow a clean retry.
      await unload()
      throw error
    } finally {
      signal.removeEventListener('abort', stop)
      clearTimeout(watchdog)
      if (active) idle = window.setTimeout(() => void release(), 90000)
    }
  }, signal)
}
