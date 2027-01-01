import assert from 'node:assert/strict'
import test from 'node:test'
import { change } from '../src/store'
import type { State } from '../src/types'

test('unchanged profiles reuse learning rows and same-length external edits are revalidated', async (t) => {
  let raw = JSON.stringify({
    history: { train: { count: 2, posts: 1, last: 1, due: 10 } },
    wishlist: ['駅'],
  })
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => raw,
      setItem: (_key: string, value: string) => {
        raw = value
      },
    },
  })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })

  let first: State['history'] | undefined
  let second: State['history'] | undefined
  assert.ok(
    await change((s) => {
      first = s.history
      return { size: 20 }
    }),
  )
  assert.ok(
    await change((s) => {
      second = s.history
      return { size: 21 }
    }),
  )
  assert.ok(first?.train)
  assert.equal(first, second)

  const next = JSON.parse(raw)
  next.history.train.posts = 0
  next.wishlist = ['川']
  assert.equal(JSON.stringify(next).length, raw.length)
  raw = JSON.stringify(next)
  assert.ok(await change({ size: 22 }))
  assert.deepEqual(JSON.parse(raw).history, {})
  assert.deepEqual(JSON.parse(raw).wishlist, ['川'])
  assert.equal(first.train.posts, 1)
})
