import { useEffect, useState } from 'react'

const messages = {
  preparing: 'Preparing offline reading…',
  ready: 'Ready for offline reading',
  partial: 'Text reading is ready offline. Some optional files are missing.',
  retrying: 'Downloading missing offline files…',
  unavailable: 'Offline reading unavailable. Reopen online in a supported browser.',
}
type Status = keyof typeof messages

// Separate from notifications so an install never replaces a pending Undo.
export function OfflineStatus() {
  const [status, setStatus] = useState<Status>('preparing')
  const web = location.protocol !== 'file:' && !!document.querySelector('link[rel=manifest]')
  useEffect(() => {
    if (!web) return
    const workers = navigator.serviceWorker
    if (!workers) {
      setStatus('unavailable')
      return
    }
    function check() {
      workers.controller?.postMessage('offline-status')
    }
    function receive(event: MessageEvent) {
      if (event.source !== workers.controller || event.data?.type !== 'offline-status') return
      const value = event.data.status
      if (value === 'ready' || value === 'partial' || value === 'unavailable') setStatus(value)
    }
    workers.addEventListener('message', receive)
    workers.addEventListener('controllerchange', check)
    workers.register('./sw.js').then(check, () => {
      if (workers.controller) check()
      else setStatus('unavailable')
    })
    return () => {
      workers.removeEventListener('message', receive)
      workers.removeEventListener('controllerchange', check)
    }
  }, [web])
  useEffect(() => {
    if (!web || (status !== 'preparing' && status !== 'retrying')) return
    const timeout = window.setTimeout(
      () => setStatus(status === 'retrying' ? 'partial' : 'unavailable'),
      65000,
    )
    return () => window.clearTimeout(timeout)
  }, [status, web])
  if (!web) return null
  return (
    <footer className="frame offline-status">
      <small role="status">{messages[status]}</small>
      {status === 'partial' && (
        <button
          className="link"
          onClick={() => {
            setStatus('retrying')
            navigator.serviceWorker.controller?.postMessage('offline-retry')
          }}
        >
          Retry download
        </button>
      )}
    </footer>
  )
}
