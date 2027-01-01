import { createSHA256 } from 'hash-wasm'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'

interface FileHash {
  update(bytes: Uint8Array): void
  digest(): string
  destroy?(): void
}

function streamReader(stream: ReadableStream<Uint8Array>, size: number) {
  try {
    const reader = stream.getReader({ mode: 'byob' })
    let view = new Uint8Array(size)
    const read = async () => {
      const chunk = await reader.read(view)
      // A byte stream transfers ownership of the supplied buffer on each
      // read. Reuse the returned storage instead of allocating it again.
      if (!chunk.done) view = new Uint8Array(chunk.value.buffer)
      return chunk
    }
    return { reader, read }
  } catch {
    // Older WebViews and non-byte streams only support a default reader.
    const reader = stream.getReader()
    return { reader, read: () => reader.read() }
  }
}

// Consume or copy a block before advancing. The next read reuses its storage.
export async function* fileBlocks(stream: ReadableStream<Uint8Array>, size: number, signal: AbortSignal) {
  if (!Number.isSafeInteger(size) || size <= 0) throw new RangeError('Invalid block size.')
  const { reader, read } = streamReader(stream, size)
  const cancel = () => void reader.cancel().catch(() => {})
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const block = new Uint8Array(size)
    let filled = 0
    for (;;) {
      signal.throwIfAborted()
      const { done, value } = await read()
      signal.throwIfAborted()
      // A final read can include a short tail alongside the done flag.
      if (value) {
        for (let pos = 0; pos < value.length;) {
          const count = Math.min(size - filled, value.length - pos)
          block.set(value.subarray(pos, pos + count), filled)
          filled += count
          pos += count
          if (filled === size) {
            yield block
            signal.throwIfAborted()
            filled = 0
          }
        }
      }
      if (done) break
    }
    if (filled) yield block.subarray(0, filled)
  } finally {
    signal.removeEventListener('abort', cancel)
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

// Model imports and book positions use the same exact SHA-256 as before.
// Stream both paths. Avoid start-up costs for small books and keep reading
// available when browser policy prevents compiling the bundled module.
export async function fileHash(size: number): Promise<FileHash> {
  if (size >= 1024 * 1024 && typeof WebAssembly !== 'undefined') {
    try {
      return await createSHA256()
    } catch {
      // Fall through to the incremental JavaScript implementation.
    }
  }
  const hash = sha256.create()
  return {
    update: (bytes) => hash.update(bytes),
    digest: () => bytesToHex(hash.digest()),
    destroy: () => hash.destroy(),
  }
}
