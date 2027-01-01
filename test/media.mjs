// Synthetic files exercise the real local parsers, OCR, worker and session UI.
import { chromium } from 'playwright'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { zipSync, strToU8 } from 'fflate'
import { rangedPdf } from './pdf.mjs'

const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const context = await browser.newContext({ viewport: { width: 1200, height: 980 } })
const p = await context.newPage()
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('console', (m) => {
  if (m.type() === 'error') console.log(m.text())
})
p.on('request', (r) => {
  if (r.url().includes('untrusted.invalid')) errors.push(r.url())
})
p.setDefaultTimeout(6500)
p.setDefaultNavigationTimeout(30000)
const btn = (name) => p.getByRole('button', { name, exact: true })
const open = async (name) => {
  await btn('Open file').click()
  await btn(name).click()
}
const load = (label, name, mimeType, buffer) =>
  p.locator('input[type="file"][aria-label="' + label + '"]').setInputFiles({ name, mimeType, buffer })
const wait = (text) => p.getByText(text, { exact: true }).first().waitFor()
const explain = async () => {
  await p.locator('.word:visible').first().press('ArrowDown')
  await p.locator('.gloss-title').waitFor()
  await p.keyboard.press('Escape')
}
const epub = Buffer.from(
  zipSync({
    mimetype: strToU8('application/epub+zip'),
    'cover.jpg': [new Uint8Array(512 * 1024), { level: 0 }],
    'Book/unused.xhtml': [new Uint8Array(512 * 1024), { level: 0 }],
    'META-INF/container.xml': strToU8(
      '<container><rootfiles><rootfile full-path="Book/content.opf"/></rootfiles></container>',
    ),
    'Book/content.opf': strToU8(
      '<package><manifest><item id="a" href="chapter.xhtml"/><item id="b" href="two.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>',
    ),
    'Book/chapter.xhtml': strToU8(
      '<html xmlns="http://www.w3.org/1999/xhtml"><body><section><h1>Opening</h1><p>I made it in time for the train.</p><p>' +
        'I went to the station. '.repeat(100) +
        '</p></section><img src="https://untrusted.invalid/pixel"/><script>throw Error("untrusted")</script></body></html>',
    ),
    'Book/two.xhtml': strToU8(
      '<html><body><section><h2>End</h2><div>Before <em>this</em><p>Middle.</p>After <b>that.</b></div><script>never display</script><table><tr><td>A</td><td>B</td></tr></table></section></body></html>',
    ),
  }),
)
mkdirSync('artifacts', { recursive: true })
try {
  const url = process.env.TEST_URL ?? 'http://localhost:3000/'
  let desktopFiles
  if (process.argv.includes('--desktop')) {
    const { openDesktop } = await import('../windows/checks.mjs')
    await context.setOffline(true)
    desktopFiles = await openDesktop(p, errors)
  } else if (process.argv.includes('--portable')) {
    await p.route('http://localhost:3000/', (route) =>
      route.fulfill({ contentType: 'text/html', body: readFileSync('artifacts/Yomu.html') }),
    )
    await p.goto('http://localhost:3000/')
  } else {
    await p.goto(url)
    if (!process.argv.includes('--dev')) {
      // The first installation caches the entire OCR and model runtime.
      await p.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 30000 })
    }
  }
  if (!process.argv.includes('--dev')) await context.setOffline(true)
  await open('Video subtitles')
  const srt =
    '1\n00:00:00,000 --> 00:00:01,000\nI made it in time\n\n2\n00:00:01,000 --> 00:00:05,000\nfor the train.\n'
  await load('Open subtitles', 'sample.srt', 'application/x-subrip', Buffer.from(srt))
  await explain()
  await wait('1 sentence explained')
  await btn('Next subtitle').click()
  await explain()
  await wait('1 sentence explained')
  await btn('Previous subtitle').click()
  await wait('1 sentence explained')
  await load(
    'Change subtitles',
    'new.vtt',
    'text/vtt',
    Buffer.from('WEBVTT\n\n00:00.000 --> 00:08.000\nI made it in time.'),
  )
  await wait('0 sentences explained')
  await p.locator('.word').first().press('ArrowDown')
  await p.locator('.gloss-title').waitFor()
  await load(
    'Change subtitles',
    'late.vtt',
    'text/vtt',
    Buffer.from('WEBVTT\n\n00:20.000 --> 00:25.000\nThe train.\n\n00:20.000 --> 00:25.000\nA station.'),
  )
  await p.locator('.media-cues .word').nth(1).waitFor()
  assert.equal(await p.locator('.popup').count(), 0)
  await explain()
  await p.locator('.word').nth(1).press('ArrowDown')
  await p.locator('.gloss-title').waitFor()
  await p.keyboard.press('Escape')
  await p
    .getByText(/2 sentences explained/)
    .first()
    .waitFor()
  const stamp = (n) => '00:0' + Math.floor(n / 1000) + '.' + String(n % 1000).padStart(3, '0')
  const manyCues = Buffer.from(
    'WEBVTT\n\n' +
      Array.from(
        { length: 751 },
        (_, i) => stamp(i * 2) + ' --> ' + stamp(i * 2 + 2) + '\nCue ' + i + '.',
      ).join('\n\n'),
  )
  await load('Change subtitles', 'long.vtt', 'text/vtt', manyCues)
  const range = p.getByLabel('Subtitle range', { exact: true })
  const picker = p.getByLabel('Subtitle', { exact: true })
  await range.selectOption('500')
  await picker.selectOption('510')
  await p.locator('.media-cues').getByText(/510\./).waitFor()
  assert.equal(await picker.locator('option').count(), 251)
  await range.selectOption('750')
  await p.locator('.media-cues').getByText(/750\./).waitFor()
  await btn('Previous subtitle').click()
  await p.locator('.media-cues').getByText(/749\./).waitFor()
  await load(
    'Change subtitles',
    'again.vtt',
    'text/vtt',
    Buffer.from('WEBVTT\n\n00:00.000 --> 00:08.000\nI made it in time.'),
  )
  await wait('0 sentences explained')
  const webm = await p.evaluate(async () => {
    const c = document.createElement('canvas')
    c.width = 320
    c.height = 180
    const ctx = c.getContext('2d')
    const stream = c.captureStream(12)
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' })
    const chunks = []
    recorder.ondataavailable = (e) => chunks.push(e.data)
    const stopped = new Promise((resolve) => {
      recorder.onstop = resolve
    })
    recorder.start()
    for (let i = 0; i < 20; i++) {
      ctx.fillStyle = i % 2 ? '#bbb' : '#ccc'
      ctx.fillRect(0, 0, c.width, c.height)
      await new Promise((resolve) => setTimeout(resolve, 90))
    }
    recorder.stop()
    await stopped
    return [...new Uint8Array(await new Blob(chunks).arrayBuffer())]
  })
  await load('Open video', 'blank.webm', 'video/webm', Buffer.from(webm))
  await p.waitForFunction(() => document.querySelector('video')?.readyState >= 2)
  await explain()
  assert.ok(await p.locator('video').evaluate((el) => el.paused))
  await p.locator('video').evaluate((el) => el.play())
  await p.locator('.word:visible').first().press('ArrowDown')
  await btn('Resume').waitFor()
  assert.ok(await p.locator('video').evaluate((el) => el.paused))
  await btn('Resume').click()
  await p.waitForFunction(() => !document.querySelector('video').paused)
  await p.locator('video').evaluate((el) => el.pause())
  await load('Change subtitles', 'many.vtt', 'text/vtt', manyCues)
  await range.waitFor()
  for (const time of [1.021, 0.071, 0.631]) {
    await p.locator('video').evaluate((el, t) => {
      el.currentTime = t
    }, time)
    await p.waitForFunction(() => !document.querySelector('video').seeking)
    const count = await p.locator('video').evaluate((el) => el.textTracks[0].cues.length)
    assert.ok(count > 0 && count <= 384, 'bounded number of native cues')
    await p
      .locator('.media-cues')
      .getByText(new RegExp('\\b' + Math.floor(time * 500) + '\\.'))
      .waitFor()
  }
  await load(
    'Change subtitles',
    'single.vtt',
    'text/vtt',
    Buffer.from('WEBVTT\n\n00:00.000 --> 00:08.000\nDone.'),
  )
  await p.waitForFunction(() => document.querySelector('video').textTracks[0].cues?.length === 1)
  await btn('Close Video subtitles').click()
  console.log('✓ Local video, pause/resume, split subtitles, seek and track change')
  await open('Book mode')
  await load('Open book', 'test.epub', 'application/epub+zip', epub)
  await explain()
  await wait('1 sentence explained')
  await btn('Next page').click()
  await wait('1 sentence explained')
  await p.locator('.book-page').evaluate((el) => {
    el.scrollTop = 400
  })
  await p.waitForFunction(() =>
    Object.keys(localStorage).some(
      (k) => k.startsWith('yomu-book-') && JSON.parse(localStorage.getItem(k)).offset > 0,
    ),
  )
  await btn('Text size').click()
  await btn('Larger text').click()
  await p.keyboard.press('Escape')
  await wait('1 sentence explained')
  // Close in the same turn as the scroll, before the deferred save can run.
  const lastRatio = await btn('Close Book mode').evaluate((button) => {
    const el = document.querySelector('.book-page')
    const height = el.scrollHeight - el.clientHeight
    el.scrollTop = height * 0.75
    el.dispatchEvent(new Event('scroll'))
    button.click()
    return el.scrollTop / height
  })
  await p.locator('.book-page').waitFor({ state: 'detached' })
  const savedRatio = await p.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)).ratio,
    'yomu-book-' + createHash('sha256').update(epub).digest('hex'),
  )
  assert.ok(lastRatio > 0.7 && Math.abs(savedRatio - lastRatio) < 0.01)
  await open('Book mode')
  // Reopen with the fallback used by older Safari and Android WebViews.
  await p.evaluate(() => {
    window.nativeDecompression = window.DecompressionStream
    window.DecompressionStream = undefined
    window.bookBytes = 0
    const { slice, arrayBuffer } = File.prototype
    File.prototype.slice = function (...args) {
      const data = slice.apply(this, args)
      if (this.name === 'test.epub') window.bookBytes += data.size
      return data
    }
    File.prototype.arrayBuffer = function () {
      if (this.name === 'test.epub') window.bookBytes += this.size
      return arrayBuffer.call(this)
    }
  })
  await load('Open book', 'test.epub', 'application/epub+zip', epub)
  await btn('Resume reading').click()
  await wait('0 sentences explained')
  const bookBytes = await p.evaluate(() => {
    window.DecompressionStream = window.nativeDecompression
    delete window.nativeDecompression
    delete File.prototype.slice
    delete File.prototype.arrayBuffer
    return window.bookBytes
  })
  console.log('EPUB fallback read', bookBytes, 'of', epub.length, 'bytes after fingerprinting')
  assert.ok(
    bookBytes > 0 && bookBytes < 128 * 1024,
    'fallback must read only metadata and requested chapters',
  )
  assert.equal(await p.getByLabel('Page number').inputValue(), '2')
  assert.ok(await p.locator('.book-page').evaluate((el) => el.scrollTop > 100))
  await btn('Forget position').evaluate((button) => {
    const el = document.querySelector('.book-page')
    el.scrollTop -= 30
    el.dispatchEvent(new Event('scroll'))
    button.click()
  })
  // A pending writer must not resurrect a forgotten position.
  await p.waitForTimeout(200)
  assert.ok(await p.locator('.book-page').evaluate((el) => el.scrollTop > 100))
  assert.equal(
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('yomu-book-')).length),
    0,
  )
  await p.getByLabel('Chapter', { exact: true }).selectOption('1')
  await p.keyboard.down('Alt')
  assert.equal(
    await p.locator('.book-page .prose').textContent(),
    'End\n\nBefore this\n\nMiddle.\n\nAfter that.\n\nA\n\nB',
  )
  await p.keyboard.up('Alt')
  assert.equal(
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('yomu-book-')).length),
    0,
  )
  await load(
    'Change book',
    'protected.epub',
    'application/epub+zip',
    Buffer.from(zipSync({ 'META-INF/encryption.xml': strToU8('<encryption/>') })),
  )
  await p.getByText(/This EPUB is encrypted/).waitFor()
  assert.equal(await p.locator('.book-page').count(), 0)
  await load('Change book', 'broken.pdf', 'application/pdf', Buffer.from('%PDF-1.7\nbroken'))
  await p.getByText(/This PDF is protected or unreadable/).waitFor()
  const ranged = rangedPdf()
  const readPage = async (num, text) => {
    await p.getByLabel('PDF page ' + num, { exact: true }).waitFor()
    await p.locator('.book-page .prose').waitFor()
    await p.keyboard.down('Alt')
    assert.equal(await p.locator('.book-page .prose').textContent(), text)
    await p.keyboard.up('Alt')
  }
  await load('Change book', 'large.pdf', 'application/pdf', ranged)
  await readPage(1, 'The airport is quiet.')
  await btn('Next page').click()
  await readPage(2, 'I made it in time for the train.')
  const bookmark = 'yomu-book-' + createHash('sha256').update(ranged).digest('hex')
  assert.equal(await p.evaluate((key) => JSON.parse(localStorage.getItem(key)).page, bookmark), 1)
  await load('Change book', 'lost.pdf', 'application/pdf', ranged)
  await btn('Start over').click()
  await readPage(1, 'The airport is quiet.')
  // Revoke access after opening. The second page should need another slice
  // and report failure rather than leaving a permanently pending render.
  await p.evaluate(() => {
    const slice = File.prototype.slice
    File.prototype.slice = function (...args) {
      if (this.name === 'lost.pdf') throw new DOMException('File moved', 'NotReadableError')
      return slice.apply(this, args)
    }
  })
  await btn('Next page').click()
  await p.getByText(/Could not read this PDF/).waitFor()
  await p.evaluate(() => delete File.prototype.slice)
  assert.equal(await p.locator('.book-page').count(), 0)
  await load('Change book', 'recovered.pdf', 'application/pdf', ranged)
  await btn('Resume reading').click()
  await readPage(2, 'I made it in time for the train.')
  console.log('✓ Local PDF ranges, source text, file loss and recovery at the saved page')
  const fixture = await browser.newPage()
  await fixture.setContent(
    '<div style="display:flex;justify-content:space-between"><p>I made it in time for the train.</p><p>The station.</p></div>',
  )
  const pdf = await fixture.pdf()
  await fixture.setContent(
    '<canvas width="700" height="180"></canvas><p style="break-before:page">I made it in time.</p>',
  )
  await fixture.evaluate(() => {
    const ctx = document.querySelector('canvas').getContext('2d')
    ctx.font = '48px sans-serif'
    ctx.fillText('I made it in time.', 40, 90)
  })
  const scan = await fixture.pdf()
  await fixture.close()
  await load('Change book', 'sample.pdf', 'application/pdf', pdf)
  await p.locator('.media-columns canvas').waitFor()
  await explain()
  await wait('1 sentence explained')
  await p.setViewportSize({ width: 1100, height: 600 })
  await p.locator('.book-page').evaluate((el) => {
    el.scrollTop = 110
  })
  await p.waitForFunction(() =>
    Object.keys(localStorage).some(
      (k) => k.startsWith('yomu-book-') && JSON.parse(localStorage.getItem(k)).ratio > 0,
    ),
  )
  await load('Change book', 'same.pdf', 'application/pdf', pdf)
  await btn('Resume reading').click()
  await p.locator('.media-columns .word').first().waitFor()
  await p.waitForFunction(() => document.querySelector('.book-page').scrollTop > 50)
  await p.setViewportSize({ width: 1200, height: 980 })
  await load('Change book', 'scan.pdf', 'application/pdf', scan)
  await btn('Scan this page').waitFor()
  await btn('Scan this page').click()
  await btn('Next page').click()
  await p.locator('.media-columns .word').first().waitFor()
  assert.equal(await p.getByLabel('Review recognized text').count(), 0)
  await btn('Previous page').click()
  await btn('Scan this page').waitFor()
  assert.equal(await p.locator('.book-page .word').count(), 0)
  await btn('Scan this page').click()
  await p.getByLabel('Review recognized text').waitFor({ timeout: 25000 })
  assert.match(await p.getByLabel('Review recognized text').inputValue(), /made it in time/i)
  await p.getByLabel('Review recognized text').fill('')
  assert.equal(await btn('Read text').isDisabled(), true)
  await p.getByLabel('Review recognized text').fill('The train.')
  await btn('Read text').click()
  await p.locator('.book-page .word').first().waitFor()
  await btn('Close Book mode').click()
  console.log('✓ EPUB section progress, font size, resume, forgetting and PDF text layer')
  await open('Manga mode')
  const png = await p.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 1080
    c.height = 600
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#444'
    ctx.fillRect(0, 0, 1080, 600)
    for (const x of [270, 810]) {
      ctx.beginPath()
      ctx.fillStyle = 'white'
      ctx.ellipse(x, 300, 235, 240, 0, 0, 2 * Math.PI)
      ctx.fill()
      ctx.fillStyle = 'black'
      ctx.font = '42px sans-serif'
      ctx.fillText('The train.', x - 100, 300)
    }
    return c.toDataURL().split(',')[1]
  })
  await p.evaluate((fallback) => {
    const decode = window.createImageBitmap.bind(window)
    window.createImageBitmap = async (...args) => {
      window.decoded = await decode(...args)
      window.createImageBitmap = decode
      return window.decoded
    }
    if (fallback) {
      const getContext = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
        return kind === 'bitmaprenderer' ? null : getContext.call(this, kind, ...args)
      }
    }
  }, process.argv.includes('--portable'))
  const aligned = () =>
    p.evaluate(() => {
      const frame = document.querySelector('.manga-image')
      const canvas = frame.querySelector('canvas')
      const a = frame.getBoundingClientRect()
      const b = canvas.getBoundingClientRect()
      return (
        canvas === window.pageSurface &&
        ['left', 'top', 'width', 'height'].every((key) => Math.abs(a[key] - b[key]) < 1)
      )
    })
  await load('Open image', 'image.png', 'image/png', Buffer.from(png, 'base64'))
  await btn('Select bubble 2').click()
  assert.deepEqual(
    await p.evaluate(() => {
      const canvas = (window.pageSurface = document.querySelector('.manga-image canvas'))
      return [window.decoded.width, canvas.width, canvas.height]
    }),
    [0, 1080, 600],
  )
  assert.ok(await aligned())
  await btn('Scan bubble').click()
  await p.waitForFunction(
    () => document.querySelector('.manga-edit textarea')?.value.toLowerCase().includes('train'),
    null,
    { timeout: 25000 },
  )
  await p.getByLabel('Review bubble text').fill('I made it in time.')
  await btn('Read bubble').click()
  await explain()
  await wait('1 sentence explained')
  await p.locator('.word:visible').first().click()
  await p.locator('.bubble-text[data-original=true]').waitFor()
  await p.locator('.word:visible').first().click()
  await p.keyboard.press('Escape')
  await btn('Rotate page').click()
  await btn('Zoom in').click()
  await wait('1 sentence explained')
  assert.ok(await aligned())
  await p.setViewportSize({ width: 390, height: 750 })
  assert.ok(await aligned())
  await p.getByLabel('Review bubble text').fill('The train. '.repeat(50))
  await btn('Update bubble').click()
  await p.locator('.media-linked .word').first().waitFor()
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
  await p.locator('.manga-edit summary').click()
  await p.getByLabel('Width', { exact: true }).press('ArrowLeft')
  await p.locator('.media-linked').waitFor({ state: 'detached' })
  assert.equal(await p.locator('.manga-box .word').count(), 0)
  assert.equal(await p.getByLabel('Review bubble text').inputValue(), 'The train. '.repeat(50))
  await btn('Scan bubble').click()
  await p.getByLabel('Width', { exact: true }).press('ArrowLeft')
  await btn('Scan bubble').waitFor()
  assert.equal(await p.getByLabel('Review bubble text').inputValue(), '')
  await btn(/^Reading languages/).click()
  await btn('Traditional Chinese').click()
  const vertical = await p.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 220
    c.height = 620
    const ctx = c.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 220, 620)
    ctx.fillStyle = 'black'
    ctx.font = '70px "Noto Sans CJK TC",sans-serif'
    Array.from('我一路跑到月台').forEach((ch, i) => ctx.fillText(ch, 75, 90 + 80 * i))
    return c.toDataURL().split(',')[1]
  })
  await load('Change image', 'vertical.png', 'image/png', Buffer.from(vertical, 'base64'))
  await btn('Select whole image').click()
  await p.waitForFunction(() => window.pageSurface.width === 0)
  await p.evaluate(() => (window.pageSurface = document.querySelector('.manga-image canvas')))
  assert.ok(await aligned())
  await btn('Rotate page').click()
  assert.ok(await aligned())
  await p.getByLabel(/Vertical text/).check()
  await btn('Scan bubble').click()
  await p.waitForFunction(() => document.querySelector('.manga-edit textarea')?.value, null, {
    timeout: 25000,
  })
  assert.equal(await p.locator('.manga-box .word').count(), 0)
  assert.match(await p.getByLabel('Review bubble text').inputValue(), /[\p{Script=Han}]/u)
  await btn('Close Manga mode').click()
  await p.waitForFunction(() => window.pageSurface.width === 0)
  if (desktopFiles) {
    for (const file of ['ocr/read.js', 'ocr/pdf.js', 'ocr/pdf.worker.js', 'ocr/eng.bin', 'ocr/chi_tra.bin'])
      assert.ok(desktopFiles.has(file), file)
    assert.equal(desktopFiles.has('wasm/wllama.wasm'), false)
  }
  assert.deepEqual(errors, [])
  console.log('✓ Bubble detection, OCR, correction, rotation, zoom, linked text and mobile layout')
} catch (e) {
  console.log((await p.locator('body').innerText()).slice(0, 1100))
  await p.screenshot({ path: 'artifacts/media-failure.png' })
  throw e
} finally {
  await browser.close()
}
