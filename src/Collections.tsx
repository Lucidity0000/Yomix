import { useState } from 'react'
import { Check, FolderPlus, Folders, Pencil, Trash2, X } from 'lucide-react'
import { change, notify, useData } from './store'
import { collectionName, membership, saveForm, validName } from './phrasebook'
import type { Entry } from './types'

function NameEditor({ id, entry, close }: { id?: string; entry?: Entry; close: (id?: string) => void }) {
  const { collections } = useData()
  const [value, set] = useState(id ? (collections?.[id]?.name ?? '') : '')
  const name = collectionName(value)
  const duplicate = Object.entries(collections ?? {}).some(
    ([key, g]) => key !== id && g.name.toLowerCase() === name.toLowerCase(),
  )
  return (
    <form
      className="inline group-name"
      onSubmit={(e) => {
        e.preventDefault()
        if (!validName(name) || duplicate) return
        const key =
          id ??
          Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(
            '',
          )
        void change(
          (s) => {
            if (id && !s.collections?.[id]) return {}
            const next = {
              ...s,
              collections: { ...s.collections, [key]: { name, ids: s.collections?.[key]?.ids ?? [] } },
            }
            return entry ? saveForm(next, entry, key) : { collections: next.collections }
          },
          () => close(key),
        )
      }}
    >
      <input
        aria-label="Collection name"
        autoFocus
        maxLength={60}
        placeholder="Collection name"
        value={value}
        onChange={(e) => set(e.target.value)}
      />
      <button type="submit" className="link" disabled={duplicate || !validName(name)}>
        {id ? 'Rename' : 'Create'}
      </button>
      <button type="button" aria-label="Cancel collection" className="icon" onClick={() => close()}>
        <X size={17} />
      </button>
      {duplicate && <small role="alert">That collection already exists.</small>}
    </form>
  )
}

export function CollectionFilter({ group, set }: { group: string; set: (id: string) => void }) {
  const { collections = {}, saved } = useData()
  const [edit, show] = useState<'new' | 'rename' | 'delete'>()
  const selected = collections[group]
  return (
    <div className="group-bar">
      <div className="inline wrap">
        <select
          aria-label="Filter by collection"
          value={selected ? group : ''}
          onChange={(e) => {
            set(e.target.value)
            show(undefined)
          }}
        >
          <option value="">All saved ({Object.keys(saved).length})</option>
          {Object.entries(collections).map(([id, g]) => (
            <option value={id} key={id}>
              {g.name} ({g.ids.length})
            </option>
          ))}
        </select>
        {selected && (
          <>
            <button
              className="icon"
              title="Rename collection"
              aria-label="Rename collection"
              onClick={() => show('rename')}
            >
              <Pencil size={17} />
            </button>
            <button
              className="icon"
              title="Delete collection"
              aria-label="Delete collection"
              onClick={() => show('delete')}
            >
              <Trash2 size={17} />
            </button>
          </>
        )}
        <button className="link" onClick={() => show('new')}>
          <FolderPlus size={17} /> New collection
        </button>
      </div>
      {edit === 'delete' && selected && (
        <div className="notice wrap">
          <span>Delete “{selected.name}”? Its entries will stay in All saved.</span>
          <button onClick={() => show(undefined)}>Cancel</button>
          <button
            onClick={() =>
              void change(
                (s) => {
                  const next = { ...s.collections }
                  delete next[group]
                  return { collections: next }
                },
                () => {
                  set('')
                  show(undefined)
                  notify('Collection deleted')
                },
              )
            }
          >
            Delete
          </button>
        </div>
      )}
      {(edit === 'new' || (edit === 'rename' && selected)) && (
        <NameEditor
          key={edit}
          id={edit === 'rename' ? group : undefined}
          close={(id) => {
            show(undefined)
            if (id) set(id)
          }}
        />
      )}
    </div>
  )
}

export function AddToCollection({ entry }: { entry: Entry }) {
  const { collections = {}, forms, saved } = useData()
  const [adding, add] = useState(false)
  const stored = forms?.[entry.id]
  return (
    <details className="group-picker">
      <summary>
        <Folders size={16} /> Collections
      </summary>
      {Object.entries(collections).map(([id, g]) => (
        <label key={id} className="inline">
          <input
            type="checkbox"
            checked={g.ids.includes(entry.id)}
            onChange={(event) => {
              const include = event.currentTarget.checked
              void change((s) => membership(s, entry, id, include))
            }}
          />
          {g.name}
        </label>
      ))}
      {adding ? (
        <NameEditor entry={entry} close={() => add(false)} />
      ) : (
        <button className="link" onClick={() => add(true)}>
          <FolderPlus size={16} />
          New collection
        </button>
      )}
      {Object.hasOwn(saved, entry.id) && !stored?.includes(entry.ja) && (
        <button className="link" onClick={() => void change((s) => saveForm(s, entry))}>
          <Check size={16} /> Save form {entry.ja}
        </button>
      )}
    </details>
  )
}
