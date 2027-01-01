import { useEffect, useRef, useState } from 'react'
import { Copy, Download, FolderOpen } from 'lucide-react'
import { android, change, notify, useData } from './store'
import { Dialog } from './ui'
import { decodeBackup, encodeBackup, importForDevice, transferLimit } from './vocabularyTransfer'
import type { Learning } from './types'

export function Transfer() {
  const state = useData()
  const [dialog, open] = useState<'save' | 'import'>()
  const [content, setContent] = useState('')
  const [preview, setPreview] = useState<Learning>()
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const request = useRef(0)
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )
  const reset = () => {
    request.current++
    setReading(false)
    open(undefined)
    setContent('')
    setPreview(undefined)
    fail('')
  }
  function save() {
    reset()
    try {
      setContent(encodeBackup(state))
      open('save')
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Unable to prepare the backup.')
    }
  }
  function exportFile() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([content], { type: 'text/plain' }))
    link.download = 'Yomu-vocabulary-' + new Date().toISOString().slice(0, 10) + '.txt'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  function review(text: string) {
    request.current++
    setReading(false)
    setPreview(undefined)
    try {
      setPreview(decodeBackup(text))
      fail('')
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Unable to open this backup.')
    }
  }
  async function readFile(file: File) {
    const ticket = ++request.current
    setContent('')
    setPreview(undefined)
    fail('')
    if (file.size > transferLimit) {
      setReading(false)
      fail('Choose a backup up to 4 MiB.')
      return
    }
    setReading(true)
    try {
      const bytes = await file.arrayBuffer()
      if (ticket !== request.current) return
      review(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
      if (ticket !== request.current) return
      setReading(false)
      fail('Could not read this backup. Choose a UTF-8 text file.')
    }
  }
  async function merge(data: Learning) {
    if (busy) return
    setBusy(true)
    fail('')
    const ok = await change(
      (s) => importForDevice(s, data),
      () => {
        reset()
        notify('Vocabulary merged')
      },
    )
    setBusy(false)
    if (!ok) {
      const message = 'The backup was not merged. Check storage space and try again.'
      // Replace the store's generic retry so cancelling this preview also
      // discards its pending import.
      notify(message)
      fail(message)
    }
  }
  return (
    <div className="row vertical">
      <b>Vocabulary backup</b>
      <small>
        Move your learning progress between devices. Backups include history, review dates, bookmarks, saved
        forms, collections, Too easy marks and your wishlist. Texts, account details and permissions stay on
        this device.
      </small>
      <div className="inline wrap">
        <button className="outline" onClick={save}>
          <Download size={16} />
          Back up
        </button>
        <button
          className="outline"
          onClick={() => {
            reset()
            open('import')
          }}
        >
          <FolderOpen size={16} />
          Import backup
        </button>
      </div>
      {dialog && (
        <Dialog
          title={dialog === 'save' ? 'Back up vocabulary' : 'Import vocabulary'}
          close={() => {
            if (!busy) reset()
          }}
        >
          <div className="stack">
            {dialog === 'save' ? (
              <>
                <p>Keep this plain-text backup private. Anyone with a copy can read your learning records.</p>
                <textarea
                  aria-label="Vocabulary backup"
                  readOnly
                  autoComplete="off"
                  spellCheck={false}
                  rows={5}
                  value={content}
                  onFocus={(e) => e.target.select()}
                />
                <div className="actions wrap">
                  <button
                    className="outline"
                    onClick={async () => {
                      const ticket = ++request.current
                      fail('')
                      try {
                        await navigator.clipboard.writeText(content)
                        if (ticket === request.current) notify('Backup copied')
                      } catch {
                        if (ticket === request.current) fail('Select the text above and choose Copy.')
                      }
                    }}
                  >
                    <Copy size={16} />
                    Copy backup
                  </button>
                  {!android && (
                    <button className="primary" onClick={exportFile}>
                      Save file
                    </button>
                  )}
                </div>
              </>
            ) : preview ? (
              <>
                <p>Merge these records with this installation?</p>
                <div className="source-line">
                  {Object.keys(preview.saved).length} bookmarks · {Object.keys(preview.history).length}{' '}
                  studied items · {Object.keys(preview.easy).length} Too easy marks ·{' '}
                  {preview.wishlist.length} wishlist entries · {Object.keys(preview.collections ?? {}).length}{' '}
                  collections
                </div>
                <small>
                  Existing items stay. Duplicate counts use the larger value. Imported Too easy marks can hide
                  matches, including items restored on this device. You can restore them under Learning.
                </small>
                {state.sync && (
                  <small>
                    If this backup adds lookups or reviews, Sync will ask whether they came from your paired
                    device. Sync that device first if they did.
                  </small>
                )}
                <div className="actions wrap">
                  <button className="outline" disabled={busy} onClick={reset}>
                    Cancel
                  </button>
                  <button disabled={busy} className="primary" onClick={() => void merge(preview)}>
                    {busy ? 'Merging…' : 'Merge vocabulary'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <small>
                  Choose a Yomu text backup up to 4 MiB or paste its contents below. Review the counts before
                  merging.
                </small>
                <input
                  type="file"
                  accept=".txt,text/plain"
                  aria-label="Choose backup file"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file) void readFile(file)
                  }}
                />
                {reading && <small role="status">Reading backup…</small>}
                <textarea
                  aria-label="Paste backup"
                  rows={5}
                  value={content}
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={(e) => {
                    request.current++
                    setReading(false)
                    const value = e.target.value
                    const oversized = value.length > transferLimit
                    fail(oversized ? 'Choose a backup up to 4 MiB.' : '')
                    setContent(oversized ? '' : value)
                  }}
                />
                <div className="actions">
                  <button className="primary" disabled={!content.trim()} onClick={() => review(content)}>
                    Review backup
                  </button>
                </div>
              </>
            )}
            {error && <small role="alert">{error}</small>}
          </div>
        </Dialog>
      )}
    </div>
  )
}
