import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { fileBlocks, fileHash } from '../src/fileHash'

test('byte and default streams preserve every block, including an uneven tail', async () => {
  const data = Uint8Array.from({ length: 127 }, (_, i) => i)
  const chunks = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const [start, end] of [
        [0, 3],
        [3, 88],
        [88, 89],
        [89, 127],
      ])
        controller.enqueue(data.subarray(start, end))
      controller.close()
    },
  })
  const signal = new AbortController().signal
  for (const stream of [new Blob([data]).stream(), chunks]) {
    const blocks: Uint8Array[] = []
    for await (const block of fileBlocks(stream, 40, signal)) blocks.push(block.slice())
    assert.deepEqual(
      blocks.map((block) => block.length),
      [40, 40, 40, 7],
    )
    assert.deepEqual(new Uint8Array(Buffer.concat(blocks)), data)
    assert.equal(stream.locked, false)
  }
})

test('cancelling an in-flight read and leaving early both release the stream', async () => {
  for (const aborted of [true, false]) {
    const controller = new AbortController()
    let cancelled = 0
    const stream = new ReadableStream<Uint8Array>({
      start(target) {
        if (!aborted) target.enqueue(new Uint8Array(64))
      },
      cancel() {
        cancelled++
      },
    })
    const blocks = fileBlocks(stream, 8, controller.signal)
    const pending = blocks.next()
    if (aborted) {
      controller.abort()
      await assert.rejects(pending, { name: 'AbortError' })
    } else {
      assert.equal((await pending).done, false)
      await blocks.return(undefined)
    }
    assert.equal(stream.locked, false)
    assert.equal(cancelled, 1)
  }
})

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
