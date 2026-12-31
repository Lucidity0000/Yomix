import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { modelBundle, workerLifetime } from '../scripts/worker-lifecycle'

test('the local worker factory releases its URL on response, error and early exit', () => {
  const module = new URL(import.meta.resolve('@wllama/wllama'))
  assert.ok(modelBundle.test(module.pathname))
  const release = workerLifetime(readFileSync(module, 'utf8'))
  assert.throws(() => workerLifetime(release), /Unrecognized Wllama/)

  // Run just the patched factory from the dependency, with no WASM or file IO.
  const factory = release.match(/var createWorker = [\s\S]*?\n};/)?.[0]
  assert.ok(factory)
  let freed = 0
  let stopped = 0
  let blocked = false
  const create = runInNewContext(factory + '\ncreateWorker', {
    isString: () => false,
    URL: {
      createObjectURL: () => 'blob:worker',
      revokeObjectURL: (url: string) => {
        assert.equal(url, 'blob:worker')
        freed++
      },
    },
    Worker: class extends EventTarget {
      constructor() {
        super()
        if (blocked) throw new Error('blocked')
      }
      terminate() {
        stopped++
      }
    },
  }) as () => Worker
  for (const outcome of ['message', 'error', 'cancel']) {
    const previous = freed
    const worker = create()
    assert.equal(freed, previous, 'the reader must allow asynchronous loading')
    if (outcome !== 'cancel') {
      worker.dispatchEvent(new Event(outcome))
      assert.equal(freed, previous + 1)
    }
    worker.terminate()
    assert.equal(freed, previous + 1)
    assert.equal(stopped, freed)
  }
  blocked = true
  assert.throws(create, /blocked/)
  assert.equal(freed, 4)
})
