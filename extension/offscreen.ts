import { voice } from './voice'
import type { LocalRequest, LocalVoiceRequest } from './relay'

// Speech uses the same offscreen document. Loading the model bundle for
// pronunciation alone would also expand a second dictionary in this realm.
let runtime: Promise<typeof import('./inference')> | undefined
function load() {
  return (runtime ??= import(chrome.runtime.getURL('inference.js')).catch((error) => {
    runtime = undefined
    throw error
  }))
}

// Only the internal extension worker can request inference. No requests from
// tabs, no downloaded code and no network fallback. Shared model storage lives
// at the extension origin, never at an origin the user is reading.
const work = new Map<string, AbortController>()
chrome.runtime.onMessage.addListener((request: LocalRequest | LocalVoiceRequest, sender, reply) => {
  if (
    sender.id !== chrome.runtime.id ||
    sender.tab ||
    (sender.url && sender.url !== chrome.runtime.getURL('worker.js'))
  )
    return false
  if (request.type === 'localVoice' || request.type === 'localQuiet') return voice(request, reply)
  if (request.type === 'release') {
    for (const controller of work.values()) controller.abort()
    void runtime?.then((api) => api.release()).catch(() => {})
    return false
  }
  const { id } = request
  if (request.type === 'stop') {
    work.get(id)?.abort()
    return false
  }
  if (request.type !== 'local' || work.has(id)) return false
  const controller = new AbortController()
  work.set(id, controller)
  const timeout = setTimeout(() => controller.abort(), 90000)
  load()
    .then((api) => api.runOverlay(request.model, request.ctx, controller.signal))
    .then(
      (text) => reply(controller.signal.aborted ? null : text),
      () => reply(null),
    )
    .finally(() => {
      clearTimeout(timeout)
      work.delete(id)
    })
  return true
})
