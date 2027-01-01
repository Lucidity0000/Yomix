import { Inflate } from 'fflate'

export const maxPart = 8 * 1024 * 1024

// unzipit limits the compressed chunks and verifies the final byte count.
// Keep the same streaming pipeline on WebViews with gzip but no raw deflate.
export class ZipInflater {
  readonly readable
  readonly writable

  constructor(format: CompressionFormat) {
    try {
      const native = new DecompressionStream(format)
      this.readable = native.readable
      this.writable = native.writable
    } catch (error) {
      if (format !== 'deflate-raw') throw error
      let inflater: Inflate
      let size = 0
      const fallback = new TransformStream<BufferSource, Uint8Array<ArrayBuffer>>({
        start(controller) {
          inflater = new Inflate((bytes) => {
            size += bytes.length
            if (size > maxPart) throw new Error('This EPUB is too large for the reader.')
            if (bytes.length) controller.enqueue(bytes)
          })
        },
        transform(input) {
          const chunk = ArrayBuffer.isView(input)
            ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
            : new Uint8Array(input)
          // Highly compressible pages can expand by about 1,000x in one
          // push. Bound each allocation before checking the expanded size.
          for (let i = 0; i < chunk.length; i += 1024) inflater.push(chunk.subarray(i, i + 1024))
        },
        flush() {
          inflater.push(new Uint8Array(), true)
        },
      })
      this.readable = fallback.readable
      this.writable = fallback.writable
    }
  }
}
