import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { fileHash } from '../src/fileHash'

test('large-file checksums agree across independent streams, odd slices and the JS fallback', async (t) => {
  const data = Uint8Array.from({ length: 2 * 1024 * 1024 + 73 }, (_, i) => (i * 37) & 255)
  const first = data.subarray(1)
  const second = data.subarray(19)
  const reference = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
  const [a, b] = await Promise.all([fileHash(first.length), fileHash(second.length)])
  for (let i = 0; i < first.length; i += 131071) {
    a.update(first.subarray(i, i + 131071))
    b.update(second.subarray(i, i + 131071))
  }
  assert.equal(a.digest(), reference(first))
  assert.equal(b.digest(), reference(second))
  const wasm = Object.getOwnPropertyDescriptor(globalThis, 'WebAssembly')!
  t.after(() => Object.defineProperty(globalThis, 'WebAssembly', wasm))
  Object.defineProperty(globalThis, 'WebAssembly', { value: undefined, configurable: true })
  const fallback = await fileHash(data.length)
  fallback.update(data.subarray(0, 31))
  fallback.update(data.subarray(31))
  assert.equal(fallback.digest(), reference(data))
  fallback.destroy?.()
})
