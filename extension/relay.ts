import type { Context } from '../src/ai/context'
import type { ModelId } from '../src/ai/models'
import { allowed, read } from './shared'

export type CheckRequest =
  | { type: 'check'; id: number; model: ModelId; ctx: Context; erase: number; revision: number }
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
    request.ctx.lang !== s.language ||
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
    await navigator.locks.request('yomu:offscreen', async () => {
      if (!jobs.has(id) || (await hasDocument())) return
      await chrome.offscreen.createDocument({
        url: documentPath,
        reasons: Object.hasOwn(chrome.offscreen.Reason ?? {}, 'WORKERS') ? ['WORKERS', 'BLOBS'] : ['BLOBS'],
        justification: 'Check selected expressions with an installed local model in a WebAssembly worker.',
      })
    })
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
