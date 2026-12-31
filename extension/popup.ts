import { read, change, protectedAddress } from './shared'
import type { SourceChoice } from '../src/language'

function element(id: string) {
  return document.getElementById(id)!
}
function button(id: string) {
  return element(id) as HTMLButtonElement
}
const language = element('language') as HTMLSelectElement
button('open').onclick = () => chrome.runtime.openOptionsPage()
const notice = (message: string) => {
  element('notice').innerText = message
}

async function setup() {
  const [tab] = await chrome.tabs.query({ currentWindow: true, active: true })
  const url = new URL(tab.url || 'about:blank')
  const host = url.hostname
  const origin = url.protocol + '//' + host + '/*'
  const id = tab.id!
  async function inject(request: { manual?: boolean; translate?: boolean; captions?: boolean }) {
    try {
      await chrome.scripting.executeScript({ target: { tabId: id }, files: ['content.js'] })
      const result = await chrome.tabs.sendMessage(id, request, { frameId: 0 })
      if (result?.error) notice(result.error)
      else window.close()
    } catch {
      notice('Yomu cannot read this page. You can paste text in the reader instead.')
    }
  }
  async function refresh() {
    notice('')
    const state = await read()
    button('everywhere').innerText = state.paused ? 'Resume everywhere' : 'Pause everywhere'
    button('everywhere').onclick = async () => {
      await change({ type: 'pause', paused: !state.paused })
      await refresh()
    }
    if (protectedAddress(url) || tab.incognito) {
      element('site').hidden = true
      notice('Reading is unavailable on this protected page.')
      return
    }
    element('host').innerText = host
    language.value = state.autoLanguage ? 'auto' : state.language
    const status = state.sites[host]?.status
    const granted = (await chrome.permissions.getAll()).origins?.includes(origin)
    const automatic = !!granted && state.mode === 'automatic' && status === 'enabled'
    const disabled = state.paused || status === 'paused' || status === 'excluded'
    for (const id of ['read', 'translate', 'captions', 'auto']) button(id).disabled = disabled
    button('pause').disabled = status === 'excluded' || state.paused
    button('pause').innerText = status === 'paused' ? 'Resume here' : 'Pause here'
    button('exclude').innerText = status === 'excluded' ? 'Allow site' : 'Exclude site'
    button('auto').innerText = automatic ? 'Turn off automatic reading' : 'Enable automatic reading'
    element('hint').innerText = state.paused
      ? 'Paused everywhere.'
      : status === 'excluded'
        ? 'This site is excluded.'
        : status === 'paused'
          ? 'Paused for this site.'
          : automatic
            ? 'Automatic reading is on. Scroll to see more translations.'
            : 'Highlight a passage on this page first. Automatic mode samples visible text on sites you approve.'
    button('read').onclick = () => inject({ manual: true })
    button('translate').onclick = () => inject({ translate: true })
    button('captions').onclick = () => inject({ captions: true })
    button('auto').onclick = async () => {
      if (automatic) {
        // Removing a site grant stops future sampling. Keep one-off selection available.
        await chrome.permissions.remove({ origins: [origin] })
        await change({ type: 'site', host, status: 'enabled' })
        await refresh()
        return
      }
      const confirmed = await chrome.permissions.request({ origins: [origin] })
      if (!confirmed) return notice('Permission declined. You can still read selected text.')
      await change({ type: 'site', host, status: 'enabled', auto: true })
      await inject({})
    }
    button('pause').onclick = async () => {
      await change({ type: 'site', host, status: status === 'paused' ? 'enabled' : 'paused' })
      await refresh()
      if (status === 'paused' && granted && state.mode === 'automatic') await inject({})
    }
    button('exclude').onclick = async () => {
      await change({ type: 'site', host, status: status === 'excluded' ? 'enabled' : 'excluded' })
      if (granted) await chrome.permissions.remove({ origins: [origin] })
      await refresh()
    }
  }
  language.onchange = async () => {
    language.disabled = true
    for (const id of ['read', 'translate', 'captions', 'auto']) button(id).disabled = true
    try {
      await change({ type: 'language', lang: language.value as SourceChoice })
    } finally {
      language.disabled = false
      await refresh()
    }
  }
  await refresh()
}
window.addEventListener('unhandledrejection', (event) => {
  event.preventDefault()
  notice('Could not update this setting. Please try again.')
})
void setup()
