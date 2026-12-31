import { gunzipSync } from 'fflate'
import { assetBytes } from './base64'

// The portable edition keeps the large workers in inert, compressed script tags
// so they are only decoded when the user requests the corresponding feature.
function embedded(path: string) {
  const packed = document.getElementById('pack-' + path)?.textContent
  if (!packed) return null
  return gunzipSync(assetBytes(packed))
}
export async function bytes(path: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const data = embedded(path)
  if (data) return data
  const r = await fetch('./' + path, { credentials: 'same-origin', signal })
  if (!r.ok) throw new Error('Missing local asset')
  return new Uint8Array(await r.arrayBuffer())
}
export function assetURL(path: string, type: string) {
  const data = embedded(path)
  return data ? URL.createObjectURL(new Blob([data], { type })) : new URL('./' + path, location.href).href
}
