// Build assets are standard, padded Base64. Decode directly into bytes on
// recent browsers. Keep the temporary binary string small on older WebViews.
export function assetBytes(packed: string) {
  const ctor = Uint8Array as typeof Uint8Array & { fromBase64?: (text: string) => Uint8Array<ArrayBuffer> }
  if (ctor.fromBase64) return ctor.fromBase64(packed)
  const padding = packed.endsWith('==') ? 2 : packed.endsWith('=') ? 1 : 0
  const output = new Uint8Array(Math.floor((packed.length * 3) / 4) - padding)
  const step = 64 * 1024
  let at = 0
  for (let start = 0; start < packed.length; start += step) {
    const binary = atob(packed.slice(start, start + step))
    for (let i = 0; i < binary.length; i++) output[at++] = binary.charCodeAt(i)
  }
  return output
}
