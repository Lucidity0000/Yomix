import { useState } from 'react'
import { Bookmark, BookMarked, Check, ChevronRight, History, ListPlus, Search, Undo2, X } from 'lucide-react'
import { dictionary } from './dictionary'
import { levels, type Entry } from './types'
import { BookmarkButton, Dialog } from './ui'
import { useData, change, notify, restore } from './store'
import { Gloss } from './Reader'

const forms = new Map<string, Entry>()
for (const e of dictionary) {
  if (!forms.has(e.id) || (e.ja === e.base && !e.register)) forms.set(e.id, e)
}
const unique = [...forms.values()]
function date(ts: number) {
  return new Date(ts).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}
export function WordCollection({ view }: { view: 'Saved' | 'History' | 'Too easy' }) {
  const s = useData()
  const [selected, select] = useState<Entry>()
  const [query, search] = useState('')
  const [level, setLevel] = useState('')
  const [kind, setKind] = useState('')
  const [confirm, ask] = useState<string[]>()
  const [checked, check] = useState<string[]>([])
  const easy = view === 'Too easy'
  const when = (id: string) =>
    easy ? s.easy[id]?.date : view === 'Saved' ? s.saved[id] : s.history[id]?.last
  const lang = s.explainLang === 'source' ? s.language : s.explainLang
  const term = query.trim().normalize('NFKC').toLowerCase()
  const hits = new Set(
    dictionary
      .filter((e) =>
        [e.base, e.ja, e.kana, e.reading, e.meaning.en, e.meaning.zh, ...e.source.en, ...e.source.zh].some(
          (v) => v.normalize('NFKC').toLowerCase().includes(term),
        ),
      )
      .map((e) => e.id),
  )
  const all = unique.filter((e) => when(e.id))
  const items = all
    .filter(
      (e) =>
        hits.has(e.id) &&
        (!level || e.level === level) &&
        (!kind || (kind === 'word' ? e.kind === 'word' : e.kind !== 'word')),
    )
    .sort((a, b) => when(b.id) - when(a.id))
  const ids = items.map((e) => e.id)
  const active = ids.filter((id) => checked.includes(id))
  return (
    <div className="collection">
      <div className="filters">
        <label className="search">
          <Search size={18} />
          <input
            aria-label="Search words and phrases"
            placeholder="Search words, kana or meanings"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <select aria-label="Filter by JLPT level" value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="">All levels</option>
          {levels.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <select aria-label="Filter by type" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">All types</option>
          <option value="word">Words</option>
          <option value="phrase">Phrases</option>
        </select>
      </div>
      {easy && items.length > 0 && (
        <div className="between scope">
          <span>
            Japanese · {items.length} {items.length === 1 ? 'item' : 'items'}
          </span>
          <button className="link" onClick={() => ask(active.length ? active : ids)}>
            {active.length ? 'Restore selected (' + active.length + ')' : 'Restore all'}
          </button>
        </div>
      )}
      {items.map((e) => (
        <div className="collection-row" key={e.id}>
          {easy && (
            <input
              type="checkbox"
              aria-label={'Select ' + e.base}
              checked={active.includes(e.id)}
              onChange={() =>
                check(active.includes(e.id) ? active.filter((id) => id !== e.id) : [...active, e.id])
              }
            />
          )}
          <button className="item" onClick={() => select(e)}>
            <span className="jp-row">
              <b lang="ja">{e.base}</b>
              <span lang="ja">{e.reading}</span>
              <span className="level-tag">{e.level}</span>
            </span>
            <span>{e.meaning[lang]}</span>
            <small>
              {easy ? 'Marked ' : view === 'Saved' ? 'Saved ' : 'Last explained '}
              {date(when(e.id))}
              {view === 'History' &&
                ' · ' +
                  s.history[e.id].count +
                  (s.history[e.id].count === 1 ? ' lookup · ' : ' lookups · ') +
                  (s.easy[e.id] ? 'Too easy' : 'Review from ' + date(s.history[e.id].due))}
            </small>
          </button>
          {easy ? (
            <button className="outline" onClick={() => restore([e.id])}>
              <Undo2 size={15} />
              Restore
            </button>
          ) : (
            <BookmarkButton entry={e} />
          )}
        </div>
      ))}
      {items.length === 0 && (
        <div className="empty">
          {easy ? <Check size={32} /> : view === 'Saved' ? <Bookmark size={32} /> : <History size={32} />}
          {all.length
            ? 'No words match these filters.'
            : easy
              ? 'Words and phrases you mark Too easy will appear here.'
              : view === 'Saved'
                ? 'Use the bookmark next to a word to save it here.'
                : 'Words you explain in the reader will appear here.'}
        </div>
      )}
      {selected && (
        <Dialog title="Word details" close={() => select(undefined)} small>
          <Gloss entry={selected} lang={lang} />
          <div className="actions">
            <BookmarkButton entry={selected} />
            <button className="primary" onClick={() => select(undefined)}>
              Done
            </button>
          </div>
        </Dialog>
      )}
      {confirm && (
        <Dialog
          title={'Restore ' + confirm.length + ' Japanese ' + (confirm.length === 1 ? 'item' : 'items') + '?'}
          close={() => ask(undefined)}
          small
        >
          <p>These words will be eligible for future readings with your current preferences.</p>
          <p>
            {level || 'All levels'} · {kind ? (kind === 'word' ? 'Words' : 'Phrases') : 'All types'}
            {query && ' · “' + query + '”'}
          </p>
          <div className="actions">
            <button className="outline" onClick={() => ask(undefined)}>
              Cancel
            </button>
            <button
              className="primary"
              onClick={() => {
                restore(confirm)
                ask(undefined)
                check([])
              }}
            >
              Restore {confirm.length}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
export function Library({ learning }: { learning: () => void }) {
  const s = useData()
  const [view, set] = useState<'Saved' | 'History' | 'Wishlist'>('Saved')
  const [draft, edit] = useState('')
  return (
    <main className="contained">
      <div className="between page-head">
        <h1>Vocabulary</h1>
        <button className="link" onClick={learning}>
          Manage Too easy <ChevronRight size={16} />
        </button>
      </div>
      <div className="panel">
        <div className="tabs">
          {(['Saved', 'History', 'Wishlist'] as const).map((tab) => (
            <button key={tab} aria-pressed={view === tab} onClick={() => set(tab)}>
              {tab === 'Saved' ? <BookMarked /> : tab === 'History' ? <History /> : <ListPlus />}
              {tab}
            </button>
          ))}
        </div>
        {view === 'Wishlist' ? (
          <div className="stack box">
            <h2>Learning wishlist</h2>
            <p>
              Prioritize dictionary matches in new texts. Add a Japanese term, a source word or a list
              separated by commas or new lines.
            </p>
            <textarea
              aria-label="Wishlist terms"
              rows={4}
              value={draft}
              placeholder="間に合う, train, 海"
              onChange={(e) => edit(e.target.value)}
            />
            <div className="actions">
              <button
                className="primary"
                disabled={!draft.trim()}
                onClick={() => {
                  const terms = draft
                    .split(/[,、，\n]+/)
                    .map((s) => s.trim())
                    .filter(Boolean)
                  change({ wishlist: [...new Set([...s.wishlist, ...terms])] }, () => {
                    edit('')
                    notify('Wishlist updated')
                  })
                }}
              >
                Add to wishlist
              </button>
            </div>
            <div className="tags">
              {s.wishlist.map((t) => (
                <button
                  key={t}
                  aria-label={'Remove ' + t}
                  onClick={() => change({ wishlist: s.wishlist.filter((w) => w !== t) })}
                >
                  {t}
                  <X size={14} />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <WordCollection key={view} view={view} />
        )}
      </div>
    </main>
  )
}
