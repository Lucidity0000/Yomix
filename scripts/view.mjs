import { chromium } from 'playwright'
import fs from 'node:fs'
if (!fs.existsSync('artifacts')) fs.mkdirSync('artifacts')
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ?? (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 1050 } })
  p.on('pageerror', (e) => console.log(e))
  p.on('console', (e) => console.log(e.text()))
  await p.goto('http://localhost:3000/')
  await p.waitForTimeout(400)
  for (const [width, height] of [
    [1440, 1020],
    [1280, 800],
    [390, 844],
  ]) {
    await p.setViewportSize({ width, height })
    await p.waitForTimeout(100)
    await p.screenshot({ path: 'artifacts/' + width + '.png' })
  }
} finally {
  await browser.close()
}
