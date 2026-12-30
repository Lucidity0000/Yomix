import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
const b = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const open = async (opts = {}) => {
  const p = await (await b.newContext(opts)).newPage()
  p.setDefaultTimeout(10000)
  await p.goto(process.env.TEST_URL || 'http://localhost:3000/')
  await p.locator('.word').first().waitFor()
  return p
}
const btn = (p, name) => p.getByRole('button', { name, exact: true })
const passage = async (p, text) => {
  await btn(p, 'New text').click()
  await p.locator('#article').fill(text)
  await btn(p, 'Start reading').click()
  await p.locator('.word').first().waitFor()
}
const settings = async (p, overrides) => {
  await p.evaluate((o) => {
    const prefs = {
      min: 'N5',
      max: 'N1',
      density: 10,
      limit: 2,
      finite: 2,
      kinds: ['word', 'expression'],
      topics: [],
      register: 'neutral',
      ...o,
    }
    localStorage.setItem('yomu-v1', JSON.stringify({ prefs }))
  }, overrides)
  await p.reload()
  await p.locator('.prose').waitFor()
}
try {
  const p = await open()
  console.log('production reader script', await p.locator('script[type=module]').first().getAttribute('src'))
  await settings(p, { min: 'N2', max: 'N1', density: 5, limit: null, kinds: ['word'] })
  await passage(p, 'An itinerary. A detour. A breeze. A seagull. '.repeat(20))
  console.log('highlights before suggestion', await p.locator('.word').count())
  for (let i = 0; i < 3; i++) {
    await p.locator('.word').nth(i).press('ArrowDown')
    await btn(p, 'Close explanation').click()
  }
  const suggestion = p.getByRole('button', { name: /^Set N/ })
  console.log('adaptation', await suggestion.innerText())
  await btn(p, 'N1').click()
  await suggestion.waitFor({ state: 'hidden' })
  const prefs = () => p.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1')).prefs)
  await p.reload()
  await p.locator('.word').first().waitFor()
  assert.equal((await prefs()).min, 'N1')
  assert.equal((await prefs()).max, 'N1')
  console.log('✓ Stale suggestion removed, N1-only range survives reload')
  await settings(p, { limit: 1, density: 30 })
  await passage(
    p,
    'A train. A station. A bus. A ticket. '.repeat(30) +
      '\n\n' +
      'A book. A cat. A house. A park. '.repeat(25),
  )
  const bottom = () =>
    p
      .locator('.word')
      .evaluateAll(
        (ws) => ws.filter((w) => ['book', 'cat', 'house', 'park'].includes(w.dataset.source)).length,
      )
  const before = await bottom()
  assert.ok(before > 0)
  await p.locator('.word').first().press('ArrowDown')
  await btn(p, 'Close explanation').click()
  await p.locator('.paper-foot').scrollIntoViewIfNeeded()
  await p.waitForTimeout(350)
  assert.equal(await bottom(), before)
  console.log('✓ Article paragraphs have independent budgets')
  const secondary = await p.context().newPage()
  await secondary.goto(process.env.TEST_URL || 'http://localhost:3000/')
  await btn(secondary, 'Settings').click()
  await btn(secondary, 'Data & privacy').click()
  await btn(secondary, 'Erase learning data').click()
  await btn(secondary, 'Erase all data').click()
  await p.bringToFront()
  await p.getByText('Learning data erased').waitFor()
  assert.equal(await p.locator('.count').count(), 0)
  assert.ok((await p.locator('.word').count()) > before)
  assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1')).history), {})
  console.log('✓ Erasure resets active sessions across tabs')

  const q = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await passage(q, '你吃飯了嗎？')
  assert.equal(await q.locator('.prose').innerText(), '你ご飯を食べた嗎？')
  await q.locator('.word').first().tap()
  const rect = await btn(q, 'Doesn’t fit here').boundingBox()
  assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= 390)
  await btn(q, 'Doesn’t fit here').tap()
  await q.locator('.word').first().waitFor({ state: 'hidden' })
  assert.equal(await q.locator('.prose').innerText(), '你吃飯了嗎？')
  assert.deepEqual(await q.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1')).history), {})
  await passage(q, '我很喜歡你。')
  assert.equal(await q.locator('.prose').innerText(), '我很好き你。')
  console.log('✓ Traditional Chinese meanings and lookup-free mobile correction')
} finally {
  await b.close()
}
