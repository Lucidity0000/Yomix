// Packaged extension module. Only local checks load the dictionary and WASM runtime.
import { release as unload } from '../src/ai/models'
import { clearCache } from '../src/engine'
export { runOverlay } from '../src/ai/local'
export function release() {
  clearCache()
  return unload()
}
