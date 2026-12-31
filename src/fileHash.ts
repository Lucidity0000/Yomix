import { createSHA256 } from 'hash-wasm'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'

interface FileHash {
  update(bytes: Uint8Array): void
  digest(): string
  destroy?(): void
}

// Model imports and book positions use the same exact SHA-256 as before.
// Stream both paths. Avoid start-up costs for small books and keep reading
// available when browser policy prevents compiling the bundled module.
export async function fileHash(size: number): Promise<FileHash> {
  if (size >= 1024 * 1024 && typeof WebAssembly !== 'undefined') {
    try {
      return await createSHA256()
    } catch {
      // Fall through to the incremental JavaScript implementation.
    }
  }
  const hash = sha256.create()
  return {
    update: (bytes) => hash.update(bytes),
    digest: () => bytesToHex(hash.digest()),
    destroy: () => hash.destroy(),
  }
}
