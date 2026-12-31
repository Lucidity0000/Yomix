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
function repaired() {
  notify('Some local records were damaged. Check your vocabulary and restore from a backup if needed.')
}
async function read(onRepair?: () => void): Promise<State> {
  const value = extension
    ? (await chrome.storage.local.get(key))[key]
    : JSON.parse(localStorage.getItem(key) ?? 'null')
  if (value != null && (typeof value !== 'object' || Array.isArray(value))) throw new SyntaxError()
  return normalizeState(value as State, onRepair)
}
function unavailable(error: unknown) {
  if (error instanceof SyntaxError && !extension) {
    notify(
      'Local records are unreadable. They have not been overwritten.',
      () => {
        const message =
          'Reset unreadable local records? This removes learning data, preferences and local pairing. You can import a backup after reloading.'
        if (!window.confirm(message)) return
        // A second tab may already have restored the data while the prompt was open.
        void read().then(
          () => location.reload(),
          (reason) => {
            if (!(reason instanceof SyntaxError)) return unavailable(reason)
            try {
              localStorage.removeItem(key)
              location.reload()
            } catch {
              notify('Storage is unavailable. The local records could not be reset.')
            }
          },
        )
      },
      'Reset…',
    )
  } else notify('Local storage unavailable. Changes may not be saved.')
}
async function reload() {
  try {
    data = await read(repaired)
    refresh()
  } catch (error) {
    unavailable(error)
  }
}
export async function init() {
  await reload()
  if (extension) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[key]) void reload()
    })
  } else {
    window.addEventListener('storage', (e) => {
      if (e.key === key || e.key === null) void reload()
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
  } catch (error) {
    if (error instanceof SyntaxError) unavailable(error)
    else
      notify(
        'Couldn’t save changes. Your previous data is intact.',
        () => {
          if (data.eraseRevision === epoch) void change(patch, done)
        },
        'Retry',
      )
    return false
  }
  done?.()
  refresh()
  return true
}
export function toggleSave(entry: Entry, wholeSense = false) {
  const id = entry.id
  const remove = hasBookmark(data, entry, wholeSense)
  void change(
    (s) => (remove ? unsave(s, id) : saveForm(s, entry)),
    () => notify(remove ? 'Removed from saved words' : 'Saved to vocabulary'),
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
