import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import axe from 'axe-core'

const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const issues = []
const errors = []
const p = await browser.newPage({ viewport: { width: 1280, height: 900 } })
p.setDefaultTimeout(6000)
p.on('pageerror', (e) => errors.push(e.message))
const btn = (name) => p.getByRole('button', { name, exact: true })
async function audit(section) {
  await p.evaluate(async () => {
    await document.fonts.ready
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => a instanceof CSSTransition)
        .map((a) => a.finished),
    )
  })
  const result = await p.evaluate(async () => {
    const report = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    })
    return report.violations.map((v) => [
      v.id,
      v.nodes.length,
      v.nodes.slice(0, 3).map((n) => [n.target.join(' '), n.failureSummary]),
    ])
  })
  if (result.length) {
    console.log(section, JSON.stringify(result))
    issues.push(section)
  }
}
try {
  await p.goto(process.env.TEST_URL || 'http://localhost:3000/')
  await p.locator('.word').first().waitFor()
  await p.addScriptTag({ content: axe.source })
  for (const dark of [false, true]) {
    if (dark) {
      await btn('Dark mode').click()
      await btn('Light mode').waitFor()
      await p.setViewportSize({ width: 360, height: 800 })
    }
    const scope = dark ? 'dark mobile' : 'light desktop'
    await audit(scope + ' reader')
    await btn(/^Reading languages/).click()
    await audit(scope + ' languages')
    await p.keyboard.press('Escape')
    await p.locator('.word').first().click()
    await btn(/^Pronounce /).waitFor()
    await audit(scope + ' pronunciation')
    await p.keyboard.press('Escape')
    await p.mouse.move(0, 0)
    await p.locator('.word').first().press('ArrowDown')
    await p.getByText('Why this word?', { exact: true }).click()
    await p.getByText('Collections', { exact: true }).click()
    await audit(scope + ' explanation')
    await p.keyboard.press('Escape')
    await btn('New text').click()
    await audit(scope + ' dialog')
    await p.keyboard.press('Escape')
    await btn('Vocabulary').click()
    await audit(scope + ' vocabulary')
    await btn('Settings').click()
    await btn('Reading').click()
    await audit(scope + ' settings')
    await btn('Data & privacy').click()
    await audit(scope + ' privacy')
    await btn('Reader').click()
    for (const label of ['Book mode', 'Video subtitles', 'Manga mode']) {
      await btn('Open file').click()
      await btn(label).click()
      await audit(scope + ' ' + label)
      await btn('Close ' + label).click()
    }
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(issues, [])
  console.log('PASS — 22 WCAG 2.0 and 2.1 A/AA scans across the light desktop and dark mobile layouts')
} finally {
  await browser.close()
}
