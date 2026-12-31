import { resolveLanguage } from '../src/language'
import type { Context } from '../src/ai/context'
import type { ModelId } from '../src/ai/models'
import { allowed, canAct, read, type ReadingContext } from './shared'

export type CheckRequest =
  | {
      type: 'check'
      id: number
      model: ModelId
      ctx: Context
      erase: number
      revision: number
      language: Context['lang']
      autoLanguage: boolean
    }
  | { type: 'cancel'; id: number }
export type LocalRequest =
  { type: 'local'; id: string; model: ModelId; ctx: Context } | { type: 'stop' | 'release'; id: string }

// Content scripts have no direct access to the model files. Check the browser's
// sender identity, site grant and opt-in again before dispatching any context.
const jobs = new Set<string>()
async function permitted(
  sender: chrome.runtime.MessageSender,
  request: Extract<CheckRequest, { type: 'check' }>,
) {
  const url = new URL(sender.url!)
  const [s, permissions] = await Promise.all([read(), chrome.permissions.getAll()])
  if (
    !jobs.has(owner(sender, request)) ||
    !permissions.origins?.includes(url.protocol + '//' + url.hostname + '/*') ||
    !allowed(s, url, false) ||
    !request.model ||
    s.battery === 'on' ||
    s.overlayModel !== request.model ||
    request.language !== s.language ||
    request.autoLanguage !== s.autoLanguage ||
    // Recheck the bounded sentence at the relay. If it disagrees with the
    // visible paragraph, leave the source alone instead of widening access.
    request.ctx.lang !== resolveLanguage(request.ctx.sentence, s) ||
    request.erase !== (s.eraseRevision ?? 0) ||
    request.revision !== (s.overlayCacheRevision ?? 0) ||
    s.easy[request.ctx.target.id]
  )
    return false
  return true
}

function owner(sender: chrome.runtime.MessageSender, request: CheckRequest) {
  return sender.documentId + '/' + request.id
}
function stop(id: string) {
  if (!jobs.delete(id)) return
  void chrome.runtime.sendMessage({ type: 'stop', id } satisfies LocalRequest).catch(() => {})
}
export function cancelChecks() {
  for (const id of jobs) stop(id)
  if (chrome.offscreen)
    void chrome.runtime.sendMessage({ type: 'release', id: '' } satisfies LocalRequest).catch(() => {})
}

const documentPath = 'offscreen.html'
async function hasDocument() {
  // Chrome 150 added the direct check. 116–149 can query runtime
  // contexts, and earlier MV3 browsers expose the document as a client.
  if (typeof chrome.offscreen.hasDocument === 'function') return chrome.offscreen.hasDocument()
  const url = chrome.runtime.getURL(documentPath)
  if (typeof chrome.runtime.getContexts === 'function') {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [url],
    })
    return contexts.length > 0
  }
  // The extension tsconfig includes DOM types, not service worker types.
  const { clients } = globalThis as unknown as {
    clients: { matchAll(options: { includeUncontrolled: true }): Promise<{ url: string }[]> }
  }
  return (await clients.matchAll({ includeUncontrolled: true })).some((client) => client.url === url)
}

export async function check(request: CheckRequest, sender: chrome.runtime.MessageSender) {
  if (
    !chrome.offscreen ||
    sender.id !== chrome.runtime.id ||
    !sender.url ||
    !sender.documentId ||
    !sender.tab ||
    sender.tab.incognito ||
    sender.frameId !== 0
  )
    return null
  const id = owner(sender, request)
  if (request.type === 'cancel') {
    stop(id)
    return null
  }
  if (
    sender.tab.active === false ||
    !request.ctx?.source ||
    !request.ctx.sentence?.includes(request.ctx.source) ||
    request.ctx.sentence.length > request.ctx.source.length + 188 ||
    request.ctx.source.length > 256 ||
    jobs.has(id)
  )
    return null
  jobs.add(id)
  try {
    if (!(await permitted(sender, request))) return null
    await ensureDocument(() => jobs.has(id))
    if (!(await permitted(sender, request))) return null
    const answer = await chrome.runtime.sendMessage({
      type: 'local',
      id,
      model: request.model,
      ctx: request.ctx,
    } satisfies LocalRequest)
    return jobs.has(id) && typeof answer === 'string' ? answer : null
  } finally {
    jobs.delete(id)
  }
}

async function ensureDocument(needed: () => boolean) {
  await navigator.locks.request('yomu:offscreen', async () => {
    if (!needed() || (await hasDocument())) return
    const reasons: chrome.offscreen.CreateParameters['reasons'] = ['BLOBS', 'AUDIO_PLAYBACK']
    if (Object.hasOwn(chrome.offscreen.Reason ?? {}, 'WORKERS')) reasons.push('WORKERS')
    await chrome.offscreen.createDocument({
      url: documentPath,
      reasons,
      justification: 'Play installed Japanese voices and check phrases with the local WebAssembly model.',
    })
  })
}

export type VoiceRequest =
  | { type: 'voice'; id: number; text: string; speed: number; context: ReadingContext }
  | { type: 'quiet'; id: number }
export type LocalVoiceRequest =
  { type: 'localVoice'; id: string; text: string; speed: number } | { type: 'localQuiet'; id: string }

let currentVoice: string | undefined
export function cancelVoice() {
  if (currentVoice === undefined) return
  const id = currentVoice
  currentVoice = undefined
  void chrome.runtime.sendMessage({ type: 'localQuiet', id } satisfies LocalVoiceRequest).catch(() => {})
}
export async function relayVoice(request: VoiceRequest, sender: chrome.runtime.MessageSender) {
  if (
    !chrome.offscreen ||
    !sender.documentId ||
    !sender.url ||
    !sender.tab ||
    sender.tab.incognito ||
    sender.frameId !== 0 ||
    !Number.isSafeInteger(request.id)
  )
    return false
  const id = sender.documentId + '/' + request.id
  if (request.type === 'quiet') {
    if (currentVoice === id) currentVoice = undefined
    await chrome.runtime.sendMessage({ type: 'localQuiet', id } satisfies LocalVoiceRequest)
    return false
  }
  const { text, speed } = request
  if (
    sender.tab.active === false ||
    typeof text !== 'string' ||
    !text.length ||
    text.length > 512 ||
    ![0.75, 1, 1.25].includes(speed)
  )
    return false
  currentVoice = id
  try {
    if (!(await canAct(await read(), sender, request.context)) || currentVoice !== id) return false
    await ensureDocument(() => currentVoice === id)
    if (!(await canAct(await read(), sender, request.context)) || currentVoice !== id) return false
    return await chrome.runtime.sendMessage({
      type: 'localVoice',
      id,
      text,
      speed,
    } satisfies LocalVoiceRequest)
  } finally {
    if (currentVoice === id) currentVoice = undefined
  }
}
