import assert from 'node:assert/strict'
import test from 'node:test'
import { deflateSync, strToU8, zipSync } from 'fflate'
import { epubFiles } from '../src/media/epub'
import { maxPart, ZipInflater } from '../src/media/ZipInflater'

const open = () => false
const chapter = '<html><body><p>The train. 火車來了。</p></body></html>'
const archive = (files: Parameters<typeof zipSync>[0]) => new Blob([Uint8Array.from(zipSync(files))])

test('EPUB extraction reads slices for requested text, ignores unused assets and stops on close', async () => {
  const book = archive({
    'META-INF/container.xml': strToU8('<container/>'),
    'cover.jpg': [new Uint8Array(4 * 1024 * 1024), { level: 0 }],
    'unused.xhtml': [new Uint8Array(2 * 1024 * 1024), { level: 0 }],
    'one.xhtml': strToU8(chapter),
    'two.xhtml': [strToU8(chapter), { level: 0 }],
  })
  const slice = book.slice.bind(book)
  let read = 0
  book.slice = (start, end) => {
    const data = slice(start, end)
    read += data.size
    return data
  }
  book.arrayBuffer = async () => assert.fail('An EPUB should not require a contiguous copy')
  let closed = false
  const get = await epubFiles(book, () => closed)
  assert.equal(await get('cover.jpg'), undefined)
  assert.equal(await get('missing.xhtml'), undefined)
  for (const name of ['one.xhtml', 'two.xhtml', 'one.xhtml']) {
    assert.equal(new TextDecoder().decode(await get(name)), chapter)
  }
  assert.ok(read > 0 && read < 128 * 1024, 'only ZIP metadata and requested chapters were read')
  closed = true
  await assert.rejects(get('one.xhtml'), /Closed/)
})

test('EPUB metadata rejects oversized text and protected archives before parsing a chapter', async () => {
  await assert.rejects(
    epubFiles(archive({ 'META-INF/encryption.xml': strToU8('<encryption/>') }), open),
    /encrypted/,
  )
  const large = archive({ 'unused.xml': new Uint8Array(8 * 1024 * 1024 + 1) })
  await assert.rejects(epubFiles(large, open), /too large/)
  await assert.rejects(
    epubFiles(large, () => true),
    /Closed/,
  )
})

test('a reader without raw deflate can stream split chapters and rejects oversized output', async (t) => {
  const native = Object.getOwnPropertyDescriptor(globalThis, 'DecompressionStream')!
  Object.defineProperty(globalThis, 'DecompressionStream', { value: undefined, configurable: true })
  t.after(() => {
    Object.defineProperty(globalThis, 'DecompressionStream', native)
  })
  const decode = (bytes: Uint8Array<ArrayBuffer>) => {
    const input = new ReadableStream<BufferSource>({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 173) controller.enqueue(bytes.subarray(i, i + 173))
        controller.close()
      },
    })
    return new Response(input.pipeThrough(new ZipInflater('deflate-raw'))).text()
  }
  const book = Array.from({ length: 4096 }, (_, i) => i + chapter).join('\n')
  assert.equal(await decode(deflateSync(strToU8(book))), book)
  await assert.rejects(decode(deflateSync(new Uint8Array(maxPart + 1))), /too large/)
  await assert.rejects(decode(new Uint8Array([255, 0])))
  assert.equal(globalThis.DecompressionStream, undefined)
})
