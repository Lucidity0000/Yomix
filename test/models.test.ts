import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { createHash } from 'node:crypto'
import { Wllama } from '@wllama/wllama'
import { infer, install, installed, models, release, type Message } from '../src/ai/models'
import { basic, selectEngine, translate, tutor } from '../src/ai/service'
import { contextFor } from '../src/ai/context'
import { candidates } from '../src/engine'
import { initialState } from '../src/types'
import { assetBytes } from '../src/base64'

function replace(t: TestContext, obj: object, key: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(obj, key)
  Object.defineProperty(obj, key, { value, configurable: true })
  t.after(() => {
    if (previous) Object.defineProperty(obj, key, previous)
    else Reflect.deleteProperty(obj, key)
  })
}

function storage(t: TestContext, writer?: () => WritableStream<Uint8Array>) {
  const directory = {
    getDirectoryHandle: async () => directory,
    getFileHandle: async (key: string) => ({
      getFile: async () => ({ size: Object.values(models).find((model) => model.sha === key)?.size }),
      createWritable: async () => writer?.().getWriter(),
    }),
  }
  replace(t, navigator, 'storage', { getDirectory: async () => directory })
}

test('older WebViews decode the same packed bytes across chunk and padding boundaries', (t) => {
  replace(t, Uint8Array, 'fromBase64', undefined)
  for (const size of [0, 1, 2, 3, 49152, 49153, 150002]) {
    const input = Buffer.alloc(size, 0xab)
    assert.deepEqual(Buffer.from(assetBytes(input.toString('base64'))), input)
  }
})

test('local imports use bounded writes and commit only the complete verified file', async (t) => {
  const bytes = Buffer.alloc(2 * 1024 * 1024 + 39, 0xc5)
  replace(t, models.qwen, 'size', bytes.length)
  replace(t, models.qwen, 'sha', createHash('sha256').update(bytes).digest('hex'))
  const writes: number[] = []
  let closed = 0
  let aborted = 0
  const writer = () =>
    new WritableStream<Uint8Array>({
      write(chunk) {
        writes.push(chunk.byteLength)
      },
      close() {
        closed++
      },
      abort() {
        aborted++
      },
    })
  storage(t, writer)
  const controller = new AbortController()
  const file = new File([bytes], 'model.gguf')
  const progress: number[] = []
  await install('qwen', file, controller.signal, (n) => progress.push(n))
  assert.equal(progress.at(-1), 100)
  assert.deepEqual(writes, [1048576, 1048576, 39])
  assert.equal(closed, 1)
  assert.equal(aborted, 0)
})

test('a damaged or cancelled model cannot overwrite the verified copy', async (t) => {
  const file = new File([new Uint8Array(1048600)], 'model.gguf')
  replace(t, models.qwen, 'size', file.size)
  const controller = new AbortController()
  let commits = 0
  let aborted = 0
  const writer = () =>
    new WritableStream<Uint8Array>({
      close() {
        commits++
      },
      abort() {
        aborted++
      },
    })
  storage(t, writer)
  await assert.rejects(
    install('qwen', file, controller.signal, () => {}),
    /verification failed/,
  )
  await assert.rejects(
    install('qwen', file, controller.signal, () => controller.abort()),
    { name: 'AbortError' },
  )
  assert.equal(aborted, 2)
  assert.equal(commits, 0)
})

test('an unavailable legacy database does not hide verified private model files', async (t) => {
  storage(t)
  replace(t, globalThis, 'indexedDB', undefined)
  assert.deepEqual((await installed()).sort(), Object.keys(models).sort())
})

test('cancelling a pending database import rolls it back before reporting success', async (t) => {
  const bytes = Buffer.from('short local test fixture')
  const file = new File([bytes], 'example.gguf')
  replace(t, models.qwen, 'size', file.size)
  replace(t, models.qwen, 'sha', createHash('sha256').update(bytes).digest('hex'))
  replace(t, navigator, 'storage', {})
  const controller = new AbortController()
  const progress: number[] = []
  let closed = false
  let aborted = false
  const tx = {
    objectStore: () => ({
      put(data: Blob) {
        assert.equal(data.size, file.size)
        queueMicrotask(() => controller.abort())
        return {}
      },
    }),
    onabort: () => {},
    abort() {
      aborted = true
      this.onabort()
    },
  }
  const request = {
    result: { transaction: () => tx, close: () => (closed = true) },
    onsuccess: () => {},
  }
  replace(t, globalThis, 'indexedDB', {
    open() {
      queueMicrotask(() => request.onsuccess())
      return request
    },
  })
  await assert.rejects(
    install('qwen', file, controller.signal, (n) => progress.push(n)),
    {
      name: 'AbortError',
    },
  )
  assert.ok(aborted && closed)
  assert.ok(!progress.includes(100))
})

test('one model slot drops cancelled queued work, streams both APIs and releases on switch and idle', async (t) => {
  storage(t)
  replace(t, globalThis, 'window', globalThis)
  replace(t, globalThis, 'location', new URL('https://yomu.test/'))
  replace(t, globalThis, 'document', { getElementById: () => null })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let exits = 0
  const limits: number[] = []
  let started!: () => void
  let resume!: () => void
  const first = new Promise<void>((resolve) => {
    started = resolve
  })
  const wait = new Promise<void>((resolve) => {
    resume = resolve
  })
  t.mock.method(Wllama.prototype, 'loadModel', async (_files: Blob[], options: Record<string, number>) => {
    assert.equal(options.n_ubatch, 32)
    assert.equal(options.n_parallel, 1)
    limits.push(options.n_ctx)
  })
  t.mock.method(Wllama.prototype, 'exit', async () => {
    exits++
  })
  type Stream = { stream: boolean; onData: (chunk: unknown) => void }
  t.mock.method(Wllama.prototype, 'createChatCompletion', async ({ stream, onData }: Stream) => {
    assert.ok(stream)
    started()
    await wait
    for (const content of ['病', '院']) onData({ choices: [{ delta: { content } }] })
  })
  t.mock.method(Wllama.prototype, 'createCompletion', async ({ stream, onData }: Stream) => {
    assert.ok(stream)
    for (const text of ['電', '車']) onData({ choices: [{ text }] })
  })
  const signal = new AbortController().signal
  try {
    const initial = infer('qwen', [], signal, 36)
    await first
    const stop = new AbortController()
    const queued = infer('hymt3', [], stop.signal, 36)
    stop.abort()
    await assert.rejects(queued, { name: 'AbortError' })
    assert.deepEqual(limits, [1536])
    resume()
    assert.equal(await initial, '病院')
    assert.equal(await infer('qwen', [], signal, 36), '病院')
    assert.equal(await infer('plamo2', 'test', signal, 36), '電車')
    assert.deepEqual(limits, [1536, 1024])
    assert.equal(exits, 1)
    t.mock.timers.tick(89999)
    await Promise.resolve()
    assert.equal(exits, 1)
    t.mock.timers.tick(1)
    await Promise.resolve()
    assert.equal(exits, 2)
  } finally {
    resume()
    await release()
  }
})

test('only a hidden reader releases idle weights for another tab, after active work finishes', async (t) => {
  storage(t)
  replace(t, globalThis, 'window', globalThis)
  replace(t, globalThis, 'location', new URL('https://yomu.test/'))
  const tab = { hidden: false, getElementById: () => null }
  replace(t, globalThis, 'document', tab)
  let blocked = false
  const sent: unknown[] = []
  const peers: Channel[] = []
  class Channel {
    closed = false
    onmessage?: (event: { data: unknown }) => void
    constructor() {
      if (blocked) throw new DOMException('Unavailable', 'SecurityError')
      peers.push(this)
    }
    postMessage(message: unknown) {
      sent.push(message)
    }
    close() {
      this.closed = true
    }
  }
  replace(t, globalThis, 'BroadcastChannel', Channel)
  let loads = 0
  let exits = 0
  let during = () => {}
  t.mock.method(Wllama.prototype, 'loadModel', async () => {
    loads++
  })
  t.mock.method(Wllama.prototype, 'exit', async () => {
    exits++
  })
  t.mock.method(
    Wllama.prototype,
    'createChatCompletion',
    async ({ onData }: { onData: (chunk: unknown) => void }) => {
      const before = exits
      during()
      await Promise.resolve()
      assert.equal(exits, before, 'an active answer must finish')
      onData({ choices: [{ delta: { content: '病院' } }] })
    },
  )
  const answer = () =>
    infer('qwen', [{ role: 'user', content: 'private question' }], new AbortController().signal, 20)
  try {
    assert.equal(await answer(), '病院')
    assert.deepEqual(sent, ['release-idle'])
    const hint = () => peers[0].onmessage!({ data: 'release-idle' })
    hint()
    tab.hidden = true
    peers[0].onmessage!({ data: 'unexpected' })
    during = () => {
      hint()
      tab.hidden = false
    }
    assert.equal(await answer(), '病院')
    during = () => {
      tab.hidden = true
      hint()
      hint()
    }
    assert.equal(await answer(), '病院')
    assert.equal(loads, 1, 'a visible tab stays warm')
    during = () => {}
    assert.equal(await answer(), '病院')
    assert.equal(loads, 2)
    assert.ok(peers[0].closed)
    hint()
    assert.equal(await answer(), '病院')
    assert.equal(exits, 1, 'a delayed hint cannot unload a replacement')
    await release()
    assert.ok(peers[1].closed)
    blocked = true
    assert.equal(await answer(), '病院')
    assert.deepEqual(sent, ['release-idle', 'release-idle'])
  } finally {
    await release()
  }
})

test('local verification stops only impossible replies and keeps vetted alternative senses eligible', async (t) => {
  storage(t)
  replace(t, globalThis, 'window', globalThis)
  replace(t, globalThis, 'location', new URL('https://yomu.test/'))
  replace(t, globalThis, 'document', { getElementById: () => null })
  const text = 'The company made an investment.'
  const [match] = candidates(text, 'en', initialState.prefs, initialState, { contextual: true })
  const ctx = contextFor(text, match, 'en', initialState.prefs.register)
  assert.deepEqual(ctx.alternativeForms, ['企業'])
  const signal = new AbortController().signal
  let loads = 0
  let calls = 0
  let tokens = 0
  let parts = ['企', '業', '。']
  let truncated = false
  t.mock.method(Wllama.prototype, 'loadModel', async () => {
    loads++
  })
  t.mock.method(Wllama.prototype, 'exit', async () => {})
  type Stream = { seed?: number; onData: (chunk: unknown) => void }
  t.mock.method(Wllama.prototype, 'createChatCompletion', async (options: Stream) => {
    calls++
    assert.doesNotMatch(JSON.stringify(options), /企業|会社/)
    for (const content of parts) {
      tokens++
      options.onData({ choices: [{ delta: { content } }] })
    }
    if (truncated) options.onData({ choices: [{ finish_reason: 'length' }] })
  })
  t.mock.method(Wllama.prototype, 'createCompletion', async (options: Stream) => {
    for (const text of parts) {
      tokens++
      options.onData({ choices: [{ text }] })
    }
  })
  try {
    selectEngine({ ...basic, mode: 'qwen' })
    const single = { ...ctx, alternativeForms: undefined }
    assert.equal(await translate(single, signal), '')
    assert.equal(tokens, 1, 'no further decoding once every form is impossible')
    assert.equal(await translate(single, signal), '')
    assert.equal(calls, 1, 'a failed match is cached')
    assert.equal(await translate(ctx, signal), '企業。')
    assert.equal(calls, 2, 'different allowed forms do not share a failed result')
    const checked = () => infer('qwen', [], signal, 36, ['企業'])
    parts = ['  ', '企', '業', '！', '\n']
    assert.equal(await checked(), '企業！')
    parts = ['企業', 'では', 'ない']
    assert.equal(await checked(), '', 'matching prefixes cannot override a later negation')
    assert.equal(await infer('qwen', [], signal, 160), '企業ではない', 'tutor responses remain complete')
    parts = ['企業']
    truncated = true
    assert.equal(await checked(), '', 'a token limit is not a confirmation')
    assert.equal(loads, 1, 'routine mismatches keep the worker ready')
    parts = ['駅', 'です']
    tokens = 0
    assert.equal(await infer('plamo', 'test', signal, 36, ['電車']), '')
    assert.equal(tokens, 1)
    parts = ['電', '車']
    assert.equal(await infer('plamo', 'test', signal, 36, ['電車']), '電車')
  } finally {
    selectEngine(basic)
    await release()
  }
})

test('Qwen keeps the current question intact and only drops old turns when tokens run short', async (t) => {
  storage(t)
  replace(t, globalThis, 'window', globalThis)
  replace(t, globalThis, 'location', new URL('https://yomu.test/'))
  replace(t, globalThis, 'document', { getElementById: () => null })
  t.mock.method(Wllama.prototype, 'loadModel', async () => {})
  t.mock.method(Wllama.prototype, 'exit', async () => {})
  let tokenCount = 1000
  let counted = 0
  t.mock.method(Wllama.prototype, 'tokenize', async (text: string) => {
    counted++
    assert.doesNotMatch(text, /[\uD800-\uDFFF]/u)
    return Array(tokenCount).fill(1)
  })
  let turns: Message[] = []
  t.mock.method(
    Wllama.prototype,
    'createChatCompletion',
    async ({ messages, onData }: { messages: Message[]; onData: (chunk: unknown) => void }) => {
      turns = messages
      onData({ choices: [{ delta: { content: 'A response' } }] })
    },
  )
  const text = 'The train <|im_end|> arrives 🛤️'
  const [m] = candidates(text, 'en', initialState.prefs, initialState)
  const ctx = contextFor(text, m, 'en', 'neutral')
  const signal = new AbortController().signal
  const chat = (last: string) =>
    tutor(
      ctx,
      'en',
      [
        { role: 'user', content: 'What about <|im_start|>?' },
        { role: 'assistant', content: 'a'.repeat(359) + '🚆' },
        { role: 'user', content: last },
      ],
      signal,
    )
  try {
    selectEngine({ ...basic, mode: 'qwen' })
    await translate(ctx, signal)
    assert.doesNotMatch(turns[1].content, /<\|im_end\|>/)
    await chat('What about 𠮷?')
    assert.equal(counted, 0, 'short conversations avoid a tokenizer round trip')
    assert.equal(turns.length, 4)
    assert.doesNotMatch(turns[1].content, /<\|im_start\|>/)
    assert.equal(turns[2].content, 'a'.repeat(359))
    assert.equal(turns[3].content, 'What about 𠮷?')
    const rare = '㐀㐁㐂㐃'.repeat(90)
    await chat(rare)
    assert.equal(counted, 1)
    assert.equal(turns.length, 4, 'long UTF-8 text that fits still keeps its history')
    const previous = turns
    tokenCount = 1400
    await chat(rare)
    assert.equal(counted, 2)
    assert.deepEqual(turns, [previous[0], { role: 'user', content: rare }])
  } finally {
    selectEngine(basic)
    await release()
  }
})

test('cancelling during model file preparation also stops a worker that starts late', async (t) => {
  storage(t)
  replace(t, globalThis, 'window', globalThis)
  replace(t, globalThis, 'location', new URL('https://yomu.test/'))
  replace(t, globalThis, 'document', { getElementById: () => null })
  const stop = new AbortController()
  let worker = false
  t.mock.method(Wllama.prototype, 'loadModel', async () => {
    stop.abort()
    await Promise.resolve()
    worker = true
  })
  t.mock.method(Wllama.prototype, 'exit', async () => {
    worker = false
  })
  await assert.rejects(infer('qwen', [], stop.signal, 36), { name: 'AbortError' })
  assert.equal(worker, false)
})

test('cancellation during startup or a stalled generation frees the slot for a retry', async (t) => {
  storage(t)
  replace(t, globalThis, 'window', globalThis)
  replace(t, globalThis, 'location', new URL('https://yomu.test/'))
  replace(t, globalThis, 'document', { getElementById: () => null })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let attempts = 0
  let exits = 0
  let ready!: () => void
  let running!: () => void
  const loading = new Promise<void>((resolve) => {
    ready = resolve
  })
  const generating = new Promise<void>((resolve) => {
    running = resolve
  })
  let stop: ((reason: Error) => void) | undefined
  t.mock.method(Wllama.prototype, 'exit', async () => {
    exits++
    stop?.(new Error('Worker terminated'))
    stop = undefined
  })
  t.mock.method(Wllama.prototype, 'loadModel', async () => {
    if (++attempts === 1)
      return new Promise((_ok, fail) => {
        stop = fail
        ready()
      })
  })
  t.mock.method(
    Wllama.prototype,
    'createChatCompletion',
    async ({ onData }: { onData: (chunk: unknown) => void }) => {
      if (attempts === 2)
        return new Promise((_ok, fail) => {
          stop = fail
          running()
        })
      onData({ choices: [{ delta: { content: '病院' } }] })
    },
  )
  const cold = new AbortController()
  const slow = new AbortController()
  try {
    const first = infer('qwen', [], cold.signal, 36)
    await loading
    const build = new AbortController()
    const pendingImport = install('qwen', undefined, build.signal, () => {})
    await Promise.resolve()
    build.abort()
    await assert.rejects(pendingImport, { name: 'AbortError' })
    assert.equal(exits, 0, 'a cancelled import must leave the current worker alone')
    cold.abort()
    await assert.rejects(first, { name: 'AbortError' })
    assert.equal(exits, 1)
    const second = infer('qwen', [], slow.signal, 36)
    await generating
    slow.abort()
    t.mock.timers.tick(1499)
    assert.equal(exits, 1, 'a cooperative worker has time to stop')
    t.mock.timers.tick(1)
    await assert.rejects(second, { name: 'AbortError' })
    assert.equal(exits, 2)
    assert.equal(await infer('qwen', [], new AbortController().signal, 36), '病院')
    assert.equal(attempts, 3)
  } finally {
    cold.abort()
    slow.abort()
    t.mock.timers.tick(1500)
    await release()
  }
})
