import { unzipSync } from 'fflate'
import { unzipRaw, type ZipEntry } from 'unzipit'

const maxPart = 8 * 1024 * 1024
const tooLarge = 'This EPUB is too large for the reader.'
const encrypted = 'This EPUB is encrypted. Choose an unprotected book.'

function canInflate() {
  try {
    new DecompressionStream('deflate-raw')
    return true
  } catch {
    // Older Safari and Android WebViews may support gzip alone.
    return false
  }
}

// Read the ZIP directory once. Decode only the metadata and requested
// spine documents, leaving illustrations, fonts and unused chapters on disk.
export async function epubFiles(file: Blob, closed: () => boolean) {
  let size = 0,
    count = 0
  function check() {
    if (closed()) throw new Error('Closed')
  }
  function include(name: string, bytes: number) {
    if (name === 'META-INF/encryption.xml') throw new Error(encrypted)
    if (!/\.(xml|opf|xhtml|html|htm)$/i.test(name)) return false
    size += bytes
    if (bytes > maxPart || size > 32 * 1024 * 1024 || ++count > 4096) throw new Error(tooLarge)
    return true
  }
  check()
  if (!canInflate()) {
    // Keep the existing, local fflate path where native raw deflate is missing.
    const bytes = new Uint8Array(await file.arrayBuffer())
    check()
    const files = unzipSync(bytes, { filter: (entry) => include(entry.name, entry.originalSize) })
    return async (path: string) => {
      check()
      return Object.hasOwn(files, path) ? files[path] : undefined
    }
  }
  const { entries } = await unzipRaw({
    getLength: async () => file.size,
    async read(offset, length) {
      check()
      // Includes the central directory. Never allocate based on an
      // unchecked length or accept a short read from a changed local file.
      if (length > maxPart || offset < 0 || offset + length > file.size) throw new Error(tooLarge)
      const bytes = new Uint8Array(await file.slice(offset, offset + length).arrayBuffer())
      check()
      if (bytes.length !== length) throw new Error('Short read')
      return bytes
    },
  })
  const files = new Map<string, ZipEntry>()
  for (const entry of entries) {
    if (entry.encrypted) throw new Error(encrypted)
    if (include(entry.name, entry.size)) files.set(entry.name, entry)
  }
  return async (path: string) => {
    check()
    const entry = files.get(path)
    if (!entry) return
    const bytes = new Uint8Array(await entry.arrayBuffer())
    check()
    return bytes
  }
}
