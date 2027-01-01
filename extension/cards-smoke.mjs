import assert from 'node:assert/strict'

export async function checkCards(page) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const translate = (selector) =>
    page.evaluate((selector) => {
      getSelection().selectAllChildren(document.querySelector(selector))
      return requestOverlay({ translate: true })
    }, selector)
  await page.evaluate(async () => {
    document.body.insertAdjacentHTML(
      'afterbegin',
      '<div id="en">bank</div><div id="air">開冷氣</div><div id="unknown">eufytrdgg</div>',
    )
    window.patch = (changes) => chrome.storage.local.set({ 'yomu-v1': { ...state(), ...changes } })
    await patch({
      collections: { travel: { name: 'Travel', ids: [] } },
      easy: { 'air-conditioning': { date: 1, ja: 'エアコンをつける' } },
    })
  })
  assert.ok((await translate('[contenteditable]')).error)
  // No reading masked text, even if a script selected it on the page.
  await page.evaluate(() => (document.querySelector('#air').style.webkitTextSecurity = 'disc'))
  assert.ok((await translate('#air')).error)
  await page.evaluate(() => (document.querySelector('#air').style.webkitTextSecurity = ''))
  const stale = await page.evaluate(async () => {
    getSelection().selectAllChildren(document.querySelector('#air'))
    const request = requestOverlay({ translate: true })
    getSelection().selectAllChildren(document.querySelector('#zh'))
    return await request
  })
  assert.match(stale.error, /selection changed/)

  assert.deepEqual(await translate('#air'), {})
  const dialog = page.getByRole('dialog', { name: 'Translate selection' })
  await dialog.getByText('Too easy').waitFor()
  assert.match(await dialog.innerText(), /エアコンをつける/)
  assert.deepEqual(await page.evaluate(() => state().history), {})
  await button('Explain').click()
  await page.waitForFunction(() => state().history['air-conditioning']?.count === 1)
  assert.ok(await page.evaluate(() => state().easy['air-conditioning']))
  await page.keyboard.press('Escape')
  await button('Explain').click()
  await page.waitForFunction(() => state().history['air-conditioning'].count === 2)
  assert.equal(await page.evaluate(() => state().history['air-conditioning'].posts), 1)
  await page.evaluate(() => getSelection().selectAllChildren(document.querySelector('#zh')))
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(await translate('#zh'), {})
  await button('Explain').click()
  const why = dialog.locator('summary')
  await why.click()
  assert.match(await dialog.innerText(), /追上了前面的人/)
  await page.waitForFunction(() => {
    const card = [...document.documentElement.children]
      .find((el) => el.shadowRoot)
      ?.shadowRoot.querySelector('.card')
    return card && card.getBoundingClientRect().bottom <= innerHeight
  })
  await why.click()
  await dialog.getByRole('combobox', { name: 'Playback speed' }).selectOption('0.75')
  await button('Listen').click()
  await dialog.getByText(/找不到離線日語語音/).waitFor()
  await button('Play example').click()
  await button('Replay').click()
  await page.waitForFunction(() => voiceRequests.filter((r) => r.type === 'localVoice').length === 3)
  const spoken = await page.evaluate(() =>
    voiceRequests.filter((r) => r.type === 'localVoice').map((r) => [r.text, r.speed]),
  )
  assert.deepEqual(spoken, [
    ['まにあった', 0.75],
    ['ホームまで走って、電車に間に合った。', 0.75],
    ['ホームまで走って、電車に間に合った。', 0.75],
  ])
  await dialog.getByRole('combobox', { name: 'Save to collection' }).selectOption('travel')
  await button('Save').click()
  await page.waitForFunction(() => state().saved['in-time'])
  assert.deepEqual(await page.evaluate(() => state().forms['in-time']), ['間に合った'])
  assert.deepEqual(await page.evaluate(() => state().collections.travel.ids), ['in-time'])
  assert.equal(await page.evaluate(() => state().history['in-time'].count), 1)
  assert.equal(await page.evaluate(() => getSelection().toString()), '趕上了')
  await button('Dismiss translation').click()
  await page.evaluate(() => settings({ type: 'language', lang: 'en' }))
  assert.deepEqual(await translate('#en'), {})
  assert.ok((await dialog.locator('.sense').count()) >= 2)
  assert.deepEqual(await translate('#unknown'), {})
  assert.match(await dialog.innerText(), /No reliable match/)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })

  const full = '電車に間に合った。'
  const original = 'I made it in time for the train.'
  await page.evaluate((text) => {
    const p = document.createElement('div')
    p.id = 'trial'
    p.textContent = text
    document.body.prepend(p)
  }, original)
  assert.deepEqual(await page.evaluate(() => readSelection('#trial')), {})
  const sentence = page.locator('.reader .token')
  const mixed = await sentence.innerText()
  assert.notEqual(mixed, full)
  await sentence.click()
  await button('Try this sentence').click()
  assert.equal(await sentence.innerText(), full)
  await sentence.click()
  assert.equal(await sentence.innerText(), original)
  const earlier = await page.evaluate(() => state().history)
  await button('Pronounce').click()
  await page.waitForFunction((full) => voiceRequests.some((r) => r.text === full && r.speed === 0.75), full)
  assert.deepEqual(await page.evaluate(() => state().history), earlier)
  await button('Explain').click()
  assert.equal(await page.locator('.card .full-example').innerText(), full)
  assert.match(await page.locator('.reader small').innerText(), /^1 /)
  await button('Return to mixed').click()
  assert.notEqual(await sentence.innerText(), full)
  await page.getByRole('combobox', { name: 'Immersion' }).selectOption('10')
  assert.equal(await sentence.innerText(), full)
  await page.getByRole('combobox', { name: 'Immersion' }).selectOption('0')
  assert.equal(await page.evaluate(() => state().prefs.density), 10)
  assert.match(await page.locator('.reader small').innerText(), /^1 /)
  await button('Close reader').click()
  await page.evaluate(() => document.querySelector('#trial').remove())

  // Simulate a host's enabled WebVTT track. No media or microphone access.
  await page.evaluate(() => settings({ type: 'language', lang: 'auto' }))
  await page.evaluate(() => {
    getSelection().removeAllRanges()
    window.player = document.createElement('video')
    document.body.prepend(player)
    player.pause = player.play = () => {
      throw new Error('Called a host playback control')
    }
    window.track = player.addTextTrack('captions', 'English', 'en')
    window.frames = [new VTTCue(299, 300, '<v A>The train'), new VTTCue(300, 302, 'left the station.')]
    window.cue = (index) => {
      Object.defineProperty(track, 'activeCues', { value: [frames[index]], configurable: true })
      track.dispatchEvent(new Event('cuechange'))
    }
    cue(0)
  })
  assert.ok((await page.evaluate(() => requestOverlay({ captions: true }))).error)
  await page.evaluate(() => {
    track.mode = 'showing'
  })
  await page.waitForTimeout(100)
  assert.deepEqual(await page.evaluate(() => requestOverlay({ captions: true })), {})
  const panel = page.locator('.reader')
  const token = panel.locator('.token')
  await token.waitFor()
  assert.match(await panel.innerText(), /A: The 電車/)
  await token.click()
  await button('Explain').click()
  await page.evaluate(() => cue(1))
  assert.match(await panel.innerText(), /The train/)
  await page.keyboard.press('Escape')
  await token.waitFor()
  assert.equal(await token.innerText(), '駅')
  await token.click()
  await button('Explain').click()
  assert.match(await panel.locator('small').innerText(), /^1 /)
  await page.evaluate(() => player.dispatchEvent(new Event('seeking')))
  await page.locator('.card').waitFor({ state: 'hidden' })
  await token.waitFor({ state: 'hidden' })
  await page.evaluate(() => {
    cue(0)
    player.dispatchEvent(new Event('seeked'))
  })
  await token.waitFor()
  const revisited = await panel.innerText()
  assert.match(revisited, /A: The train/, 'the reader revealed this original')
  assert.match(await panel.locator('small').innerText(), /^1 /)
  await page.evaluate(() => {
    frames.push(new VTTCue(303, 306, '<v Train>Hello!\n<v Station>Bye.'))
    cue(2)
  })
  assert.match(await panel.innerText(), /Train: .+!\nStation: .+\./)
  await page.keyboard.down('Alt')
  assert.match(await panel.innerText(), /Train: Hello!\nStation: Bye\./)
  await page.keyboard.up('Alt')
  await page.evaluate(() => {
    frames.push(new VTTCue(307, 309, '<v Alice>趕上了！'))
    cue(3)
  })
  assert.equal(await token.innerText(), '間に合った')
  await page.evaluate(() => {
    for (let i = 0; i < 75; i++) {
      frames.push(new VTTCue(310 + i, 311 + i, 'The train.'))
      cue(frames.length - 1)
    }
    cue(0)
  })
  await token.waitFor()
  assert.equal(await panel.innerText(), revisited, 'evicting a cue keeps its reveal state and count')
  assert.match(await panel.locator('small').innerText(), /^1 /)
  await page.evaluate(() => {
    track.mode = 'disabled'
  })
  await panel.waitFor({ state: 'hidden' })
  await page.evaluate(() => settings({ type: 'language', lang: 'en' }))
  await page.evaluate(() => settings({ type: 'site', host: 'localhost', status: 'enabled', auto: true }))
  await page.evaluate(() => getSelection().selectAllChildren(document.querySelector('#en')))
  await button('Translate').click()
  assert.ok((await dialog.locator('.sense').count()) >= 2)
  // A grant may disappear before onChanged reaches the active content
  // script. Queued requests must recheck access in the extension worker.
  const before = await page.evaluate(() => state())
  const denied = await page.evaluate(async () => {
    window.granted = false
    const context = { oneOff: false, grant: true, language: 'en', autoLanguage: false, erase: 0 }
    const actions = [
      { type: 'lookup', id: 'station', newPost: true },
      { type: 'save', id: 'station', ja: '駅' },
      { type: 'easy', id: 'station', ja: '駅' },
      { type: 'voice', id: 778, text: 'えき', speed: 1 },
    ]
    return Promise.all(actions.map((action) => chrome.runtime.sendMessage({ ...action, context })))
  })
  assert.deepEqual(denied, [{ error: true }, { error: true }, { error: true }, false])
  assert.deepEqual(await page.evaluate(() => state()), before)
  assert.equal(await page.evaluate(() => voiceRequests.some((r) => r.text === 'えき')), false)
  await page.evaluate(async () => {
    window.fullStore = true
    await permissionRemoved()
  })
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(await page.evaluate(() => scripts), [])
  await page.evaluate(async () => {
    window.fullStore = false
    window.granted = true
    await chrome.storage.local.set({ grantChanged: 1 })
  })
  assert.deepEqual(await translate('#en'), {})
  await page.evaluate(() => document.querySelector('#en').setAttribute('data-private', ''))
  await dialog.waitFor({ state: 'hidden' })
  const late = await page.evaluate(async () => {
    document.querySelector('#en').removeAttribute('data-private')
    const context = { oneOff: true, grant: false, language: 'en', autoLanguage: false, erase: 0 }
    const queued = () => chrome.runtime.sendMessage({ type: 'lookup', id: 'train', newPost: true, context })
    await patch({ paused: true })
    const paused = await queued()
    await patch({ paused: false, eraseRevision: 1, history: {} })
    const erased = await queued()
    return { paused, erased, history: state().history }
  })
  assert.deepEqual(late, { paused: { error: true }, erased: { error: true }, history: {} })
  console.log(
    'PASS — extension translation, comparison, offline voice requests, collections, immersion and external captions',
  )
}

export async function checkLanguages(page) {
  const choice = (lang) => page.evaluate((lang) => settings({ type: 'language', lang }), lang)
  const direct = () =>
    page.evaluate(() => {
      getSelection().selectAllChildren(document.querySelector('#probe'))
      return requestOverlay({ translate: true })
    })
  await page.evaluate(() => {
    const sample = document.createElement('div')
    sample.id = 'probe'
    sample.textContent = '趕上了'
    document.body.prepend(sample)
  })
  await choice('en')
  assert.deepEqual(await direct(), {})
  assert.match(await page.locator('.translation').innerText(), /No reliable match/)
  await choice('auto')
  assert.deepEqual(await direct(), {})
  assert.match(await page.locator('.translation').innerText(), /間に合った/)
  assert.equal(await page.locator('.translation .meaning').first().getAttribute('lang'), 'zh-Hant')
  assert.deepEqual(await page.evaluate(() => readSelection('#probe')), {})
  const token = page.locator('.reader .token')
  await token.click()
  assert.equal(await token.getAttribute('lang'), 'zh-Hant')
  await page.getByRole('button', { name: 'Pronounce' }).click()
  await page.locator('.voice-status').getByText('まにあった').waitFor()
  await page.waitForFunction(() => voiceRequests.some((r) => r.text === 'まにあった' && r.speed === 1))
  assert.deepEqual(await page.evaluate(() => state().history), {})
  assert.equal(await page.evaluate(() => state().language), 'en')
  await page.getByRole('button', { name: 'Close reader' }).click()
  await page.evaluate(async () => {
    getSelection().removeAllRanges()
    document.querySelector('#probe').remove()
    document.querySelector('#zh').remove()
    const article = document.querySelector('article')
    const lines = ['The train. ', '火車站。'].map((text) => {
      const p = document.createElement('p')
      p.textContent = text.repeat(15)
      return p
    })
    article.replaceChildren(...lines)
    await settings({ type: 'site', host: 'localhost', status: 'enabled', auto: true })
  })
  await page.locator('.marker[data-source="train"]').first().waitFor()
  const zh = page.locator('.marker[data-source="火車站"]').first()
  await zh.waitFor()
  // Auto mode must allow a bounded Chinese check with an English fallback.
  // Overriding detection while the request is pending invalidates that result.
  await page.evaluate(async () => {
    document.querySelector('article p').remove()
    await chrome.storage.local.set({ 'yomu-v1': { ...state(), overlayModel: 'qwen' } })
  })
  await page.waitForFunction(() => modelRequests.length === 1)
  assert.equal(await page.evaluate(() => modelRequests[0].data.ctx.lang), 'zh')
  await choice('en')
  await page.waitForFunction(() => stopped.includes(modelRequests[0].data.id))
  await page.evaluate(() => modelRequests[0].resolve('駅'))
  await page.waitForTimeout(350)
  assert.equal(await page.locator('.marker').count(), 0)
  assert.equal(await page.evaluate(() => state().autoLanguage), false)
  console.log(
    'PASS — extension source detection, language override, local model cancellation and pronunciation',
  )
}
