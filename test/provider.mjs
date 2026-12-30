// Opt-in provider checks. See PROVIDERS.md before enabling any live run.
// Keep service details and Playwright exceptions out of console output.
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { once } from 'node:events'

const flags = new Set(process.argv.slice(2))
const fixture = flags.has('--fixture')
const live = ['local', 'vox', 'cloud'].filter((name) => flags.has('--' + name))
const invalid = (reason) => {
  console.error('No requests sent.', reason)
  process.exit(2)
}
if ([...flags].some((flag) => !['--fixture', '--local', '--vox', '--cloud', '--allow-cost'].includes(flag)))
  invalid('See test/PROVIDERS.md for supported options.')
if (fixture && flags.size > 1) invalid('Run --fixture separately.')
if (flags.has('--cloud') !== flags.has('--allow-cost'))
  invalid('Cloud requests require both --cloud and --allow-cost.')
if (!fixture && !live.length) {
  console.log('SKIP — no providers selected. No browser launched and no requests sent.')
  process.exit(0)
}
if (process.env.DEBUG || process.env.PWDEBUG || process.env.NODE_DEBUG)
  invalid('Disable debug logging before running provider checks.')
const origin = 'http://localhost:3000'
const app = origin + '/Yomu.html'
const artifact = 'artifacts/Yomu.html'
if (!existsSync(artifact)) invalid('Build the portable production reader first.')
const cases = [
  { lang: 'en', text: 'I made it in time!', source: 'made it in time', sentence: 'I made it in time' },
  { lang: 'zh-TW', text: '我趕上了！', source: '趕上了', sentence: '我趕上了' },
]
const vox = { name: 'vox', endpoint: 'http://127.0.0.1:17439/translate' }
function chat(name, url, model, key = '') {
  if (!url || !model?.trim() || (name === 'cloud' && !key.trim()))
    invalid('Missing ' + name + ' settings. See test/PROVIDERS.md.')
  let u
  try {
    u = new URL(url)
  } catch {
    invalid('Invalid provider URL.')
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
  if (
    u.username ||
    u.password ||
    u.href.includes('?') ||
    u.href.includes('#') ||
    (name === 'cloud'
      ? local || u.protocol !== 'https:'
      : !local || !['http:', 'https:'].includes(u.protocol))
  )
    invalid('Use a credential-free base URL. Local requires loopback. Cloud requires HTTPS.')
  const base = u.href.replace(/\/+$/, '')
  return { name, base, model: model.trim(), key: key.trim(), endpoint: base + '/chat/completions' }
}
const selected = live.map((name) => {
  if (name === 'vox') return vox
  const env = 'YOMU_' + name.toUpperCase() + '_'
  return chat(name, process.env[env + 'URL'], process.env[env + 'MODEL'], process.env[env + 'KEY'])
})
// Isolate the fixture from real provider settings and use an ephemeral port.
const cors = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json',
}
const reply = (content) => ({ choices: [{ message: { role: 'assistant', content } }] })
let loopbackPosts = 0
function fakeLoopback() {
  return createServer((req, res) => {
    if (req.headers.origin !== origin || req.url !== '/v1/chat/completions') return res.writeHead(403).end()
    if (req.method === 'OPTIONS') return res.writeHead(204, cors).end()
    if (req.method !== 'POST' || req.headers.authorization !== 'Bearer fixture-token')
      return res.writeHead(403).end()
    req.resume()
    loopbackPosts++
    res.writeHead(200, cors).end(JSON.stringify(reply('間に合った')))
  })
}
function valid(req, provider, example) {
  const auth = req.headers().authorization
  if (auth !== (provider.key ? 'Bearer ' + provider.key : undefined)) return false
  const q = req.postDataJSON()
  if (provider.name === 'vox')
    return q.source === example.lang && q.text === example.source && Object.keys(q).length === 2
  if (
    q.model !== provider.model ||
    q.max_tokens !== 36 ||
    q.messages?.length !== 2 ||
    q.messages[0].role !== 'system' ||
    q.messages[1].role !== 'user'
  )
    return false
  const fragment = JSON.parse(q.messages[1].content)
  return (
    fragment.source === example.source &&
    fragment.sentence === example.sentence &&
    Object.keys(fragment).length === 2
  )
}
let stage = 'launching the browser'
function check(condition) {
  if (!condition) throw new Error('Provider assertion failed')
}
async function verify(browser, provider) {
  const { name, base, model, key, endpoint } = provider
  stage = name + ' initial page load'
  const context = await browser.newContext({ serviceWorkers: 'block', offline: fixture && name !== 'local' })
  try {
    // Chromium prompts for local network access even for a synthetic
    // localhost origin. Scope this to the isolated reader and local tests.
    if (name !== 'cloud') await context.grantPermissions(['local-network-access'], { origin })
    let allowed,
      sent = 0,
      unexpected = false
    await context.route('**/*', async (route) => {
      const req = route.request()
      if (req.url() === app && req.isNavigationRequest() && req.method() === 'GET')
        return route.fulfill({ path: artifact, contentType: 'text/html;charset=utf-8' })
      // Only an explicitly armed probe or wording check may send a POST.
      if (req.url() === endpoint && allowed) {
        const mock = fixture && name !== 'local'
        if (req.method() === 'OPTIONS')
          return mock ? route.fulfill({ status: 204, headers: cors }) : route.continue()
        let safe = false
        try {
          safe = req.method() === 'POST' && valid(req, provider, allowed)
        } catch {}
        if (safe) {
          const probe = allowed.probe
          allowed = undefined
          if (probe) {
            if (probe === 'failure') return route.fulfill({ status: 401, headers: cors, body: '{}' })
            return route.fulfill({
              json: name === 'vox' ? { translation: '病院' } : reply('病院'),
              headers: cors,
            })
          }
          sent++
          if (!mock) return route.continue()
          // Simulate one plausible but wrong form to exercise rejection.
          const body =
            name === 'vox' ? { translation: '間に合った' } : reply(sent === 2 ? '電車' : '間に合った')
          return route.fulfill({ json: body, headers: cors })
        }
      }
      unexpected = true
      return route.abort()
    })
    const p = await context.newPage()
    p.setDefaultTimeout(15000)
    p.on('pageerror', () => {
      unexpected = true
    })
    const button = (name) => p.getByRole('button', { name, exact: true })
    const settings = async () => {
      await button('Settings').click()
      await button('Translation & tutor').click()
    }
    await p.goto(app)
    await settings()
    stage = name + ' connection settings'
    const label = { local: 'Local server', cloud: 'Cloud translation and tutor', vox: 'VoxNexus MT' }[name]
    await p
      .locator('.row')
      .filter({ hasText: label })
      .getByText(name === 'local' ? 'Connect' : 'Set up', { exact: true })
      .click()
    if (name === 'vox') await button('Use local connector').click()
    else {
      await p.getByLabel('API base URL').fill(base)
      await p.getByLabel('Model name').fill(model)
      if (key) await p.getByLabel('Session API key').fill(key)
      const enable = button('Enable for this session')
      if (name === 'cloud') {
        check(await enable.isDisabled())
        await p.getByRole('dialog').getByRole('checkbox').check()
      }
      await enable.click()
    }
    await button('Disconnect').waitFor()
    if (fixture) {
      stage = name + ' explicit connection check'
      for (const probe of ['failure', 'success', 'success']) {
        check(!unexpected && !allowed && sent === 0)
        allowed = { lang: 'en', source: 'hospital', sentence: 'The hospital', probe }
        await button('Test connection').click()
        await p
          .locator('.row [role="status"]')
          .filter({
            hasText: probe === 'failure' ? /HTTP 401|Connection failed/ : /translated “hospital” as 病院/,
          })
          .waitFor()
        check(!unexpected && !allowed)
      }
    }
    await button('Reader').click()
    const results = []
    for (const example of cases) {
      stage = name + ' ' + example.lang + ' reader'
      await button('New text').click()
      await p.locator('#article').fill(example.text)
      await button('Start reading').click()
      await p.locator('.prose .word[data-source="' + example.source + '"]').click()
      await button('Explain').click()
      await button('Study with tutor').click()
      check(!unexpected && sent === results.length)
      stage = name + ' ' + example.lang + ' wording request'
      allowed = example
      await button('Check wording').click()
      const status = await p
        .locator('.tutor .source-line[role=status],.tutor [role=alert]')
        .innerText({ timeout: 100000 })
      const matched = status.includes('matches this dictionary form')
      check(matched || status.includes('Couldn’t verify this wording'))
      check(!unexpected && !allowed && sent === results.length + 1)
      if (fixture) check(matched !== (name === 'cloud' && example.lang === 'zh-TW'))
      results.push(example.lang + ' ' + (matched ? 'matched' : 'unverified'))
      await p.keyboard.press('Escape')
    }
    stage = name + ' session cleanup'
    const saved = await p.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))
    check(!base || !saved.includes(base))
    check(!key || !saved.includes(JSON.stringify(key)))
    await p.reload()
    await settings()
    await p.locator('.engine-current').getByText('Dictionary only').waitFor()
    check(!unexpected && sent === cases.length)
    if (fixture && name === 'local') check(loopbackPosts === cases.length)
    console.log(fixture ? 'PASS fixture' : 'PASS live', name, results.join(', '))
  } finally {
    await context.close()
  }
}
let server, browser
try {
  if (fixture) {
    server = fakeLoopback()
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    selected.push(
      chat('local', 'http://127.0.0.1:' + server.address().port + '/v1', 'fixture-model', 'fixture-token'),
      chat('cloud', 'https://fixture.invalid/v1', 'fixture-model', 'fixture-token'),
      vox,
    )
  }
  const { chromium } = await import('playwright')
  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    env: Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !/^YOMU_(LOCAL|CLOUD)_/i.test(key)),
    ),
  })
  for (const provider of selected) {
    try {
      await verify(browser, provider)
    } catch {
      process.exitCode = 1
      console.error(
        'FAIL during ' + stage + '. Check provider settings, origin permissions and service availability.',
      )
    }
  }
} catch {
  process.exitCode = 1
  console.error('FAIL during ' + stage + '. Check the build and Chromium installation.')
} finally {
  await browser?.close().catch(() => {})
  server?.close()
}
