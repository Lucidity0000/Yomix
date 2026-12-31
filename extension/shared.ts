import type { SourceChoice } from '../src/language'
import { initialState, normalizeState, type State, type Site, type Lang } from '../src/types'

export const key = 'yomu-v1'
export function read(): Promise<State> {
  return chrome.storage.local
    .get(key)
    .then((result) =>
      normalizeState((result[key] as Partial<State> | undefined) ?? structuredClone(initialState)),
    )
}
// Capture the permission and learning context when an action is offered.
// No source text, URL or page offsets travel with it.
export type ReadingContext = {
  oneOff: boolean
  grant: boolean
  erase: number
  language: Lang
  autoLanguage: boolean
}

export async function canAct(state: State, sender: chrome.runtime.MessageSender, context?: ReadingContext) {
  if (
    !context ||
    !sender.url ||
    sender.frameId !== 0 ||
    !sender.tab ||
    sender.tab.incognito ||
    sender.tab.active === false ||
    context.erase !== (state.eraseRevision ?? 0) ||
    context.language !== state.language ||
    context.autoLanguage !== state.autoLanguage
  )
    return false
  const url = new URL(sender.url)
  if (!allowed(state, url, context.oneOff)) return false
  // An explicit activeTab request works without persistent permission. A
  // previously granted origin must still be present, including for speech.
  if (context.oneOff && !context.grant) return true
  const pattern = url.protocol + '//' + url.hostname + '/*'
  return !!(await chrome.permissions.getAll()).origins?.includes(pattern)
}

type LearningAction =
  | { type: 'lookup'; id: string; newPost: boolean; manual?: boolean }
  | { type: 'save'; id: string; ja: string; collection?: string }
  | { type: 'easy'; id: string; ja: string }
  | { type: 'undo'; id: string; date: number }
export type Action =
  | (LearningAction & { context: ReadingContext })
  | { type: 'site'; host: string; status: Site['status']; auto?: boolean }
  | { type: 'pause'; paused: boolean }
  | { type: 'language'; lang: SourceChoice }

export async function change(action: Action): Promise<State> {
  const result = await chrome.runtime.sendMessage(action)
  if (!result?.state) throw new Error('Could not save changes.')
  return result.state
}

export function protectedAddress(url: URL) {
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return true
  if (
    /(bank|creditunion|payments?|paypal|stripe|venmo|revolut|chase\.com|wise\.com|wellsfargo|citibank|cash\.app)/i.test(
      url.hostname,
    )
  )
    return true
  if (
    /(^|\.)(auth|id|idp|sso|mail|webmail|inbox|outlook|accounts?|chat|dashboard|wallet|private|discord|messenger|slack|whatsapp|telegram|teams|signal|chatgpt|messages|proton|icloud)\./i.test(
      url.hostname,
    )
  )
    return true
  let location: string
  try {
    location = decodeURIComponent(url.pathname + url.hash + url.search)
  } catch {
    return true
  }
  if (/驗證碼|登入|密碼|私訊|網銀|銀行|信用卡|付款/.test(location)) return true
  return /(?:^|[\/#?.&=_-])(?:auth|register|login|log-in|logout|sso|signin|sign-in|password|2fa|mfa|otp|verification|verify|checkout|billing|wallet|account|payment|profile|inbox|private|chat|messaging|messages?|mail|direct|dm|compose|settings)(?:[\/#?.&=_-]|$)/i.test(
    location,
  )
}

export function allowed(state: State, url: URL, manual: boolean) {
  if (state.paused || protectedAddress(url)) return false
  const site = state.sites[url.hostname]
  return manual
    ? !site || site.status === 'enabled'
    : state.mode === 'automatic' && site?.status === 'enabled'
}
