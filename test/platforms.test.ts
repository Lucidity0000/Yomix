import test from 'node:test'
import assert from 'node:assert/strict'
import { restricted } from '../extension/surface'

test('allow explicit prose years, never unlabeled numbers, grouped codes or verification prompts', () => {
  for (const text of [
    'In 2024, the train arrived on time.',
    'The station opened in 1985 and expanded in March 2024.',
    '車站於2024年啟用。',
    '從 2024 年開始。',
  ])
    assert.equal(restricted(text), false, text)
  for (const text of [
    '2024',
    'In 1234, the train arrived on time.',
    'Enter 2024 now',
    '2 0 2 4',
    'In 2024-1234',
    'In 2024 5678',
    'In 20240',
    'In 2024, enter 4321',
    'The verification code in 2024',
    'Sign in 2024',
    'PIN in 2024',
    '驗證碼 2024 年',
  ])
    assert.equal(restricted(text), true, text)
})

test('Android expires old rows, heading associations and group counters while preserving recent ones', async (t) => {
  // Exercise the synchronous accessibility service commands without a device.
  for (const name of ['window', 'localStorage']) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original)
      else Reflect.deleteProperty(globalThis, name)
    })
  }
  const storage = new Map<string, string>()
  const engine = Object.assign(new EventTarget(), {
    yomuOverlay: undefined as unknown as (input: Record<string, unknown>) => {
      ok: boolean
      matches: { token: number; original: boolean }[]
    },
  })
  Object.defineProperties(globalThis, {
    window: { configurable: true, value: engine },
    localStorage: {
      configurable: true,
      value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
      },
    },
  })
  await import('../android/overlay')
  const run = (op: string, options: object) => {
    const result = engine.yomuOverlay({ app: 'org.wikipedia', op, ...options })
    assert.ok(result.ok)
    return result.matches
  }
  const row = (id: string, unit?: string) => ({ id, unit, text: 'I made it in time!' })
  const plan = (...rows: ReturnType<typeof row>[]) => run('plan', { rows, profile: { limit: '1' } })
  const [old, recent] = plan(row('old', 'heading/old'), row('recent', 'heading/recent'))
  for (const { token } of [old, recent]) {
    run('displayed', { visible: [token] })
    run('toggle', { token })
    run('explain', { token })
  }
  const snapshot = storage.get('yomu-v1')!
  for (let i = 0; i < 40; i++) {
    const batch = Array.from({ length: 20 }, (_, n) => {
      const id = String(i * 20 + n)
      return row(id, 'heading/' + id)
    })
    plan(...batch, row('recent'))
    run('clear', { purge: true })
  }
  assert.equal(plan(row('recent'))[0].original, true)
  assert.equal(plan(row('other-recent', 'heading/recent')).length, 0)
  assert.equal(plan(row('old', 'heading/old'))[0].original, false)
  assert.equal(plan(row('other-old', 'heading/old')).length, 1)
  assert.equal(storage.get('yomu-v1'), snapshot)
})
