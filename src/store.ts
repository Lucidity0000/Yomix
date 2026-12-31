import { hasBookmark, saveForm, unsave } from './phrasebook'
import { useSyncExternalStore } from 'react'
import { initialState, normalizeState } from './types'
import type { State, Entry } from './types'

export const android = location.hostname === 'appassets.androidplatform.net'
export const extension = location.protocol === 'chrome-extension:'
const key = 'yomu-v1'
const listeners = new Set<() => void>()
function subscribe(callback: () => void) {
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}
function refresh() {
  listeners.forEach((f) => f())
}
let data = normalizeState(initialState)
export const useData = () => useSyncExternalStore(subscribe, () => data)
interface Toast {
  message: string
  action?: () => void
  label: string
}
let toast: Toast | undefined
let timer: number
export const useToast = () => useSyncExternalStore(subscribe, () => toast)
export function dismiss() {
  clearTimeout(timer)
  toast = undefined
  refresh()
}
export function notify(message: string, action?: () => void, label = 'Undo') {
  clearTimeout(timer)
  toast = { message, action, label }
  refresh()
  timer = window.setTimeout(dismiss, action ? 8000 : 3500)
}
async function read(): Promise<State> {
  const value = extension
    ? (await chrome.storage.local.get(key))[key]
    : JSON.parse(localStorage.getItem(key) ?? 'null')
  return normalizeState(value as State)
}
export async function init() {
  try {
    data = await read()
  } catch {
    notify('Local storage unavailable. Changes may not be saved.')
  }
  if (extension) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[key]) {
        data = normalizeState(changes[key].newValue as State)
        refresh()
      }
    })
  } else {
    window.addEventListener('storage', async (e) => {
      if (e.key === key || e.key === null) {
        data = await read()
        refresh()
      }
    })
  }
}
type Change = Partial<State> | ((s: State) => Partial<State>)
export async function change(patch: Change, done?: () => void) {
  const epoch = data.eraseRevision
  const apply = async () => {
    const before = await read()
    if (before.eraseRevision !== epoch) {
      data = before
      dismiss()
      return false
    }
    const after = normalizeState({ ...before, ...(typeof patch === 'function' ? patch(before) : patch) })
    if (extension) await chrome.storage.local.set({ [key]: after })
    else localStorage.setItem(key, JSON.stringify(after))
    data = after
    return true
  }
  try {
    if (!(await (navigator.locks ? navigator.locks.request(key, apply) : apply()))) return false
  } catch {
    notify('Couldn’t save changes. Your previous data is intact.', () => void change(patch, done), 'Retry')
    return false
  }
  done?.()
  refresh()
  return true
}
export function toggleSave(entry: Entry, wholeSense = false) {
  const id = entry.id
  void change(
    (s) => (hasBookmark(s, entry, wholeSense) ? unsave(s, id) : saveForm(s, entry)),
    () => notify(data.saved[id] ? 'Saved to vocabulary' : 'Removed from saved words'),
  )
}
export function restore(ids: string[]) {
  let removed: State['easy'] = {}
  void change(
    (s) => {
      const easy = { ...s.easy }
      removed = {}
      for (const id of ids)
        if (easy[id]) {
          removed[id] = easy[id]
          delete easy[id]
        }
      return { easy }
    },
    () =>
      notify(
        ids.length > 1 ? ids.length + ' items restored' : 'Restored',
        () => void change((s) => ({ easy: { ...removed, ...s.easy } })),
      ),
  )
}
