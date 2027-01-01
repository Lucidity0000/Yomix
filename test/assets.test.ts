import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { gzipSync } from 'node:zlib'
import { assetURL, bytes } from '../src/assets'

function globals(t: TestContext, key: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key)
  Object.defineProperty(globalThis, key, { value, configurable: true })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, key, previous)
    else Reflect.deleteProperty(globalThis, key)
  })
}

// Uncompressed deflate blocks exercise multiple 64 KiB Base64 reads.
const original = Buffer.alloc(192 * 1024 + 37, 0xb6)
const compressed = gzipSync(original, { level: 0 })
const textContent = compressed.toString('base64')

test('portable language packs reach OCR still compressed, while scripts inflate exactly once', async (t) => {
  globals(t, 'document', { getElementById: () => ({ textContent }) })
  assert.deepEqual(Buffer.from(await bytes('ocr/eng.bin')), compressed)
  for (const stream of [true, false]) {
    if (!stream) globals(t, 'DecompressionStream', undefined)
    const url = await assetURL('wasm/wllama.wasm', 'application/wasm')
    try {
      const asset = await fetch(url)
      assert.equal(asset.headers.get('content-type'), 'application/wasm')
      assert.deepEqual(Buffer.from(await asset.arrayBuffer()), original)
    } finally {
      URL.revokeObjectURL(url)
    }
  }
})

test('cancelling a portable worker unpack leaves no published URL', async (t) => {
  globals(t, 'document', { getElementById: () => ({ textContent }) })
  const create = t.mock.method(URL, 'createObjectURL')
  const controller = new AbortController()
  const pending = assetURL('ocr/read.js', 'text/javascript', controller.signal)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  await assert.rejects(assetURL('ocr/read.js', 'text/javascript', controller.signal), { name: 'AbortError' })
  assert.equal(create.mock.callCount(), 0)
})
