import { gunzipSync } from 'fflate'
import { assetBytes } from './base64'

// The portable edition keeps the large workers in inert, compressed script tags
// so they are only decoded when the user requests the corresponding feature.
const embedded = (path: string) => document.getElementById('pack-' + path)?.textContent

// The OCR language files are already compressed. Send those exact bytes to
// the recognition worker, which decompresses them off the main thread.
export async function bytes(path: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const packed = embedded(path)
  if (packed) return assetBytes(packed)
  const r = await fetch('./' + path, { credentials: 'same-origin', signal })
  if (!r.ok) throw new Error('Missing local asset')
  return new Uint8Array(await r.arrayBuffer())
}

export async function assetURL(path: string, type: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const packed = embedded(path)
  if (!packed) return new URL('./' + path, location.href).href
  if (typeof DecompressionStream !== 'function')
    return URL.createObjectURL(new Blob([gunzipSync(assetBytes(packed))], { type }))

  // Stream to a browser-owned blob. Do not inflate a full WASM binary or
  // worker script into a second, contiguous buffer on the reader thread.
  let offset = 0
  const chunks = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      const end = offset + 64 * 1024 // Keep Base64 quartets intact.
      controller.enqueue(assetBytes(packed.slice(offset, end)))
      offset = end
      if (offset >= packed.length) controller.close()
    },
  })
  const stream = chunks.pipeThrough(new DecompressionStream('gzip'), { signal })
  const blob = await new Response(stream, { headers: { 'Content-Type': type } }).blob()
  signal?.throwIfAborted()
  return URL.createObjectURL(blob)
}
