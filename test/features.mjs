import { chromium } from 'playwright'
import { existsSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const base = process.env.TEST_URL ?? 'http://localhost:3000/'
const errors = []
const btn = (p, name) => p.getByRole('button', { name, exact: true })
async function create(portable = false) {
  const p = await browser.newPage({ viewport: { width: 1280, height: 840 } })
  p.setDefaultTimeout(12000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 250))
  })
  if (portable)
    await p.route('http://localhost/Yomu.html', (r) =>
      r.fulfill({ contentType: 'text/html;charset=utf-8', body: readFileSync('artifacts/Yomu.html') }),
    )
  await p.goto(portable ? 'http://localhost/Yomu.html' : base)
  await p.locator('.prose').waitFor()
  if (!portable) await p.evaluate(() => navigator.serviceWorker.ready)
  return p
}
async function ocr(portable) {
  const p = await create(portable)
  await p.context().setOffline(true)
  await btn(p, 'New text').click()
  await p.evaluate(() => {
    const send = Worker.prototype.postMessage
    window.ocrTransfers = []
    Worker.prototype.postMessage = function (packet, ...args) {
      if (packet?.action === 'loadLanguage')
        this.addEventListener('message', ({ data }) => {
          if (data.action === 'loadLanguage' && data.status === 'resolve')
            window.ocrTransfers.push(['ack', data.data.length])
        })
      send.call(this, packet, ...args)
      // Transferring leaves the original typed arrays detached.
      if (packet?.action === 'loadLanguage')
        window.ocrTransfers.push(['packs', ...packet.payload.langs.map(({ data }) => data.byteLength)])
      if (packet?.action === 'initialize') window.ocrTransfers.push(['init', packet.payload.langs])
      if (packet?.action === 'recognize') window.ocrTransfers.push(['image', packet.payload.image.byteLength])
    }
  })
  for (const [lang, phrase] of [
    ['en', 'The train arrived at the station.'],
    ['zh', '今天早上我搭火車去車站。'],
  ]) {
    const png = await p.evaluate((phrase) => {
      const c = document.createElement('canvas')
      c.width = 860
      c.height = 112
      const ctx = c.getContext('2d')
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, c.width, c.height)
      ctx.fillStyle = 'black'
      ctx.font = '44px sans-serif'
      ctx.fillText(phrase, 30, 70)
      return c.toDataURL().split(',')[1]
    }, phrase)
    await p.locator('dialog select').selectOption(lang)
    await p
      .locator('input[type=file]')
      .setInputFiles({ name: 'example.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
    await p.locator('[aria-label="Recognized text"],[role=alert]').first().waitFor()
    if (await p.getByRole('alert').count()) throw new Error(await p.getByRole('alert').innerText())
    const result = await p.getByLabel('Recognized text').inputValue()
    console.log(portable ? 'portable' : 'web', 'OCR', lang, result)
    assert.ok(lang === 'en' ? result.includes('station') : result.includes('火車'))
    assert.deepEqual(await p.evaluate(() => window.ocrTransfers.splice(0).sort()), [
      ['ack', 0],
      ['image', 0],
      ['init', lang === 'en' ? 'eng' : 'chi_tra+eng'],
      lang === 'en' ? ['packs', 0] : ['packs', 0, 0],
    ])
    await btn(p, 'Insert text').click()
    assert.equal(p.workers().length, 0)
    assert.ok((await p.locator('#article').inputValue()).includes(result))
  }
  await p.context().close()
}
async function practice() {
  const p = await create()
  await p.evaluate(() => {
    const item = { last: 1, count: 2, posts: 2, due: 2 }
    localStorage.setItem('yomu-v1', JSON.stringify({ history: { train: item }, reverse: true }))
  })
  await p.reload()
  await p.locator('.recall').first().waitFor()
  const link = p.locator('.recall').first()
  assert.equal(await link.innerText(), 'train')
  await link.hover()
  await p.waitForTimeout(1300)
  assert.equal(await p.locator('.popup').count(), 0)
  await link.click()
  assert.equal(await p.locator('.word').first().innerText(), '電車')
  await p.keyboard.press('Escape')
  await btn(p, 'Vocabulary').click()
  await btn(p, 'Review').click()
  await p.getByText('Reveal Japanese').click()
  await btn(p, 'Remembered').click()
  await p.getByText(/No reviews due/).waitFor()
  const train = await p.evaluate(() => JSON.parse(localStorage.getItem('yomu-v1')).history.train)
  assert.ok(train.due > Date.now() && train.count === 2)
  await btn(p, 'Dictionary').click()
  for (const [query, ja, kana, meaning] of [
    ['悪くない', '悪くない', 'わるくない', 'Not bad, pretty good'],
    ['気にしないで', '気にしないで', 'きにしないで', 'Don’t worry about it'],
    ['食べた', '食べた', 'たべた', 'Ate'],
    ['まにあわなかった', '間に合わなかった', 'まにあわなかった', 'Didn’t make it in time'],
    ['間に合う', '間に合う', 'まにあう', 'To make it in time'],
  ]) {
    await p.getByLabel('Search words and phrases').fill(query)
    const item = p.locator('.collection-row .item').first()
    assert.equal(await item.locator('.jp-row b').innerText(), ja)
    assert.equal(await item.locator('.jp-row span[lang="ja"]').innerText(), kana)
    assert.equal(await item.locator(':scope > span').nth(1).innerText(), meaning)
  }
  await p.locator('[aria-label="Search words and phrases"]').fill('ビョウイン')
  assert.match(await p.locator('.collection-row').first().innerText(), /病院/)
  await p.locator('.item').first().click()
  await btn(p, 'Add to wishlist').click()
  await btn(p, 'Done').click()
  await btn(p, 'Wishlist').click()
  await p
    .getByLabel('Import lesson')
    .setInputFiles({ name: 'terms.csv', mimeType: 'text/csv', buffer: Buffer.from('電車,山\n山,駅') })
  await btn(p, 'Add to wishlist').click()
  await btn(p, 'Remove 駅').waitFor()
  assert.equal(await p.locator('.tags button').count(), 4)
  await btn(p, 'Dictionary').click()
  await p.setViewportSize({ width: 360, height: 780 })
  await p.screenshot({ path: 'artifacts/dictionary-phone.png' })
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 360)
  console.log('✓ due recall, masked answers, scheduling, dictionary, wishlist and CSV')
  await p.context().close()
}
async function chat() {
  const p = await create()
  const requests = []
  let resume
  const stalled = new Promise((resolve) => {
    resume = resolve
  })
  await p.route('https://fixture.invalid/v1/chat/completions', async (r) => {
    const req = r.request()
    const data = req.postDataJSON()
    requests.push(data)
    assert.equal(req.headers().authorization, 'Bearer ephemeral')
    if (data.messages.at(-1).content === 'Cancel this example') {
      await stalled
      return r.abort().catch(() => {})
    }
    if (data.messages.at(-1).content === 'Retry this example' && requests.length === 5)
      return r.fulfill({ status: 503, body: '{}', headers: { 'Access-Control-Allow-Origin': '*' } })
    const content = data.max_tokens === 36 ? '電車' : 'Example number ' + requests.length
    await r.fulfill({
      json: { choices: [{ message: { content } }] },
      headers: { 'Access-Control-Allow-Origin': '*' },
    })
  })
  await btn(p, 'Settings').click()
  await btn(p, 'Translation & tutor').click()
  await p.screenshot({ path: 'artifacts/engines.png' })
  await p.setViewportSize({ width: 390, height: 844 })
  await p.screenshot({ path: 'artifacts/engines-phone.png' })
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390)
  await p.setViewportSize({ width: 1280, height: 840 })
  const qwen = p.locator('.model').filter({ hasText: 'Qwen' })
  await qwen.getByText('Import GGUF').click()
  await p.getByRole('checkbox').check()
  await p
    .getByLabel('Local GGUF file')
    .setInputFiles({ name: 'q.gguf', mimeType: 'application/octet-stream', buffer: Buffer.from('invalid') })
  await p.getByText(/Choose the exact/).waitFor()
  await p.locator('.row').filter({ hasText: 'Cloud translation' }).getByText('Set up').click()
  await p.getByLabel('API base URL').fill('https://fixture.invalid/v1')
  await p.getByLabel('Model name').fill('demo')
  await p.getByLabel('Session API key').fill('ephemeral')
  assert.ok(await btn(p, 'Enable for this session').isDisabled())
  await p.getByRole('checkbox').check()
  await btn(p, 'Enable for this session').click()
  await btn(p, 'Reader').click()
  await p.locator('.word').first().click()
  await btn(p, 'Explain').click()
  await btn(p, 'Study with tutor').click()
  assert.equal(requests.length, 0)
  await btn(p, 'Check wording').click()
  await p.getByText(/translation matches/).waitFor()
  assert.equal(requests.length, 1)
  await btn(p, 'Explain grammar').click()
  await p.getByText('Example number 2').waitFor()
  await p.getByLabel('Ask tutor', { exact: true }).fill('More context?')
  await btn(p, 'Send question').click()
  await p.getByText('Example number 3').waitFor()
  assert.ok(requests[2].messages.some((m) => m.content === 'Example number 2'))
  assert.ok(requests[0].messages[1].content.length < 240)
  await p.getByLabel('Ask tutor', { exact: true }).fill('What is the reading?')
  await btn(p, 'Send question').click()
  await p.getByText(/Dictionary reading · 電車（でんしゃ）/).waitFor()
  assert.equal(requests.length, 3)
  assert.ok(
    !/ephemeral|More context|fixture.invalid|Example number/.test(
      await p.evaluate(() => JSON.stringify(localStorage)),
    ),
  )
  await p.screenshot({ path: 'artifacts/tutor.png' })
  const input = p.getByLabel('Ask tutor', { exact: true })
  const send = btn(p, 'Send question')
  const slow = p.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/chat/completions'))
  await input.fill('Cancel this example')
  await send.click()
  await slow
  await p.locator('.tutor').getByRole('button', { name: 'Cancel', exact: true }).click()
  resume()
  assert.equal(await input.inputValue(), 'Cancel this example')
  assert.equal(await p.locator('.chat .user').count(), 3)
  await input.fill('Retry this example')
  await send.click()
  await p.locator('.tutor [role=alert]').filter({ hasText: 'HTTP 503' }).waitFor()
  assert.equal(await input.inputValue(), 'Retry this example')
  await send.click()
  await p.getByText('Example number 6').waitFor()
  assert.equal(requests.length, 6)
  assert.deepEqual(
    requests[5].messages.map((m) => m.role),
    ['system', 'user', 'assistant', 'user', 'assistant', 'user'],
  )
  assert.equal(requests[5].messages.filter((m) => m.content === 'Retry this example').length, 1)
  assert.ok(!JSON.stringify(requests[5]).includes('Cancel this example'))
  for (let i = 0; i < 18; i++) {
    await input.fill('What is the reading?')
    await send.click()
  }
  await p.getByText('Showing the last 20 exchanges.').waitFor()
  assert.equal(await p.locator('.chat .user').count(), 20)
  assert.equal(await p.locator('.chat .assistant').count(), 20)
  assert.equal(requests.length, 6)
  await p.reload()
  await btn(p, 'Settings').click()
  await btn(p, 'Translation & tutor').click()
  await p.locator('.engine-current').getByText('Dictionary only').waitFor()
  console.log(
    '✓ invalid weights, opt-in, ephemeral keys, clipped context, alignment, tutor and follow-ups with simulated replies',
  )
  await p.context().close()
}
try {
  await chat()
  await practice()
  await ocr(false)
  await ocr(true)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
