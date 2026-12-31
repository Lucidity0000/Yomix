import { saveForm } from '../src/phrasebook'
import { check, cancelChecks, cancelVoice, relayVoice, type CheckRequest, type VoiceRequest } from './relay'
import type { State } from '../src/types'
import { key, read, allowed, canAct, type Action } from './shared'
import { lookup } from '../src/lookup'

const scriptId = 'yomu-auto'
// Register only origins for which the browser grant and the current profile agree.
async function sync() {
  await navigator.locks.request('yomu:origins', async () => {
    const [state, { origins = [] }, current] = await Promise.all([
      read(),
      chrome.permissions.getAll(),
      chrome.scripting.getRegisteredContentScripts({ ids: [scriptId] }),
    ])
    const matches = origins.filter(
      (pattern) => /^https?:\/\/[^/*]+\/\*$/.test(pattern) && allowed(state, new URL(pattern), false),
    )
    if (matches.length) {
      const definition = { id: scriptId, matches, js: ['content.js'], runAt: 'document_idle' as const }
      if (current.length) await chrome.scripting.updateContentScripts([definition])
      else await chrome.scripting.registerContentScripts([definition])
    } else if (current.length) await chrome.scripting.unregisterContentScripts({ ids: [scriptId] })
  })
}

async function save(action: Action, sender: chrome.runtime.MessageSender) {
  return navigator.locks.request(key, async () => {
    const state = await read()
    if (sender.id !== chrome.runtime.id || !sender.url) throw new Error()
    const url = new URL(sender.url)
    if (url.protocol !== 'chrome-extension:') {
      if (
        !['lookup', 'easy', 'undo', 'save'].includes(action.type) ||
        !('context' in action) ||
        !(await canAct(state, sender, action.context))
      )
        throw new Error()
      if (!action.id || typeof action.id !== 'string' || Object.hasOwn(Object.prototype, action.id))
        throw new Error()
    }
    switch (action.type) {
      case 'easy':
        state.easy[action.id] ??= { date: Date.now(), ja: action.ja }
        break
      case 'undo':
        if (state.easy[action.id]?.date === action.date) delete state.easy[action.id]
        break
      case 'save': {
        const { id, ja } = action
        if (!id || Object.hasOwn(Object.prototype, id) || !ja || typeof ja !== 'string' || ja.length > 256)
          throw new Error()
        if (action.collection && !Object.hasOwn(state.collections ?? {}, action.collection)) throw new Error()
        Object.assign(state, saveForm(state, { id, ja }, action.collection))
        break
      }
      case 'lookup':
        if (action.manual || !state.easy[action.id])
          state.history[action.id] = lookup(state.history[action.id], action.newPost)
        break
      case 'site':
        state.sites[action.host] = { ...state.sites[action.host], status: action.status }
        if (action.auto) state.mode = 'automatic'
        break
      case 'pause':
        state.paused = action.paused
        break
      case 'language':
        if (action.lang === 'auto') state.autoLanguage = true
        else if (action.lang === 'zh' || action.lang === 'en') {
          state.language = action.lang
          state.autoLanguage = false
        } else throw new Error('Unsupported language')
        break
    }
    await chrome.storage.local.set({ [key]: state })
    return { state }
  })
}

chrome.runtime.onMessage.addListener(
  (action: Action | CheckRequest | VoiceRequest | { type: 'grant' }, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return false
    if (action.type === 'voice' || action.type === 'quiet') {
      relayVoice(action, sender).then(reply, () => reply(false))
      return true
    }
    if (action.type === 'check' || action.type === 'cancel') {
      check(action, sender).then(reply, () => reply(null))
      return true
    }
    if (action.type === 'grant') {
      if (!sender.url) return false
      const url = new URL(sender.url)
      const pattern = url.protocol + '//' + url.hostname + '/*'
      chrome.permissions.getAll().then(
        (p) => reply(p.origins?.includes(pattern) ?? false),
        () => reply(false),
      )
      return true
    }
    save(action, sender).then(reply, () => reply({ error: true }))
    return true
  },
)
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes[key]) return
  const { oldValue: before, newValue: after } = changes[key] as { oldValue?: State; newValue?: State }
  if (
    before?.overlayModel !== after?.overlayModel ||
    before?.overlayCacheRevision !== after?.overlayCacheRevision ||
    before?.eraseRevision !== after?.eraseRevision ||
    before?.battery !== after?.battery ||
    before?.language !== after?.language ||
    before?.autoLanguage !== after?.autoLanguage ||
    before?.mode !== after?.mode ||
    before?.paused !== after?.paused ||
    JSON.stringify(before?.sites) !== JSON.stringify(after?.sites)
  ) {
    cancelChecks()
    cancelVoice()
    void sync()
  }
})
chrome.runtime.onInstalled.addListener(sync)
chrome.runtime.onStartup.addListener(sync)
async function notifyGrantChange() {
  try {
    await chrome.storage.local.set({ grantChanged: Date.now() })
  } catch {
    // With a full store the normal change event cannot reach running scripts.
    // Send no page data and inject nothing. Hidden documents check when shown.
    const tabs = await chrome.tabs.query({ active: true })
    await Promise.allSettled(
      tabs.flatMap(({ id }) =>
        id === undefined ? [] : [chrome.tabs.sendMessage(id, { grantChanged: true }, { frameId: 0 })],
      ),
    )
  }
}
async function permissionsChanged() {
  cancelChecks()
  cancelVoice()
  await Promise.allSettled([notifyGrantChange(), sync()])
}
chrome.permissions.onAdded.addListener(permissionsChanged)
chrome.permissions.onRemoved.addListener(permissionsChanged)
