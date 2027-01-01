import { hasBookmark, removeBookmark, saveForm } from './phrasebook'
import { useSyncExternalStore } from 'react'
import { initialState, normalizeState } from './types'
import type { State, Entry } from './types'

export const android = globalThis.location?.hostname === 'appassets.androidplatform.net'
export const extension = globalThis.location?.protocol === 'chrome-extension:'
const key = 'yomu-v1'
function signalDesktop() {
  if (globalThis.location?.hostname === 'yomu.local') window.dispatchEvent(new Event('yomu-settings-changed'))
}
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
async function read(onRepair?: () => void, current?: State): Promise<State> {
  const encoded = extension ? null : localStorage.getItem(key)
  // Still check storage under the write lock. Comparing the exact contents
  // avoids rebuilding thousands of history rows on every lookup, without
  // keeping a second serialized profile or trusting storage event timing.
  if (current && encoded !== null && encoded === JSON.stringify(current)) return current
  const value = extension ? (await chrome.storage.local.get(key))[key] : JSON.parse(encoded ?? 'null')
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
              signalDesktop()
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
// Updaters return a patch and leave the current React snapshot untouched, so
// a failed write can be retried against the latest record.
type Change = Partial<State> | ((s: Readonly<State>) => Partial<State>)
export async function change(patch: Change, done?: () => void) {
  const epoch = data.eraseRevision
  const apply = async () => {
    const before = await read(undefined, data)
    if (before.eraseRevision !== epoch) {
      data = before
      dismiss()
      return false
    }
    const after = normalizeState({ ...before, ...(typeof patch === 'function' ? patch(before) : patch) })
    if (extension) await chrome.storage.local.set({ [key]: after })
    else localStorage.setItem(key, JSON.stringify(after))
    data = after
    signalDesktop()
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
  if (!hasBookmark(data, entry, wholeSense)) {
    void change(
      (s) => saveForm(s, entry),
      () => notify('Saved to vocabulary'),
    )
    return
  }
  const { id } = entry
  const date = data.saved[id]
  const epoch = data.eraseRevision
  const forms = data.forms?.[id]
  let removal: ReturnType<typeof removeBookmark>
  void change(
    (s) => {
      // Retrying a whole-entry removal must not erase a form added in another tab.
      removal = undefined
      if (s.saved[id] !== date || (wholeSense && s.forms?.[id]?.some((form) => !forms?.includes(form))))
        return {}
      removal = removeBookmark(s, entry, wholeSense)
      return removal?.patch ?? {}
    },
    () => {
      if (!removal) return notify('Bookmark changed. Check your saved words.')
      const { undo } = removal
      notify('Removed from saved words', () => {
        if (data.eraseRevision === epoch) void change(undo)
      })
    },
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
