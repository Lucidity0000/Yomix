import { gunzipSync } from 'fflate'

// The portable edition keeps the large workers in inert, compressed script tags
// so they are only decoded when the user requests the corresponding feature.
function embedded(path: string) {
  const packed = document.getElementById('pack-' + path)?.textContent
  if (!packed) return null
  const raw = atob(packed)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return Uint8Array.from(gunzipSync(bytes))
}
export async function bytes(path: string) {
  const data = embedded(path)
  if (data) return data
  const r = await fetch('./' + path, { credentials: 'same-origin' })
  if (!r.ok) throw new Error('Missing local asset')
  return new Uint8Array(await r.arrayBuffer())
}
export function assetURL(path: string, type: string) {
  const data = embedded(path)
  return data ? URL.createObjectURL(new Blob([data], { type })) : new URL('./' + path, location.href).href
}
