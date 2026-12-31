import { AddToCollection, CollectionFilter } from './Collections'
import { useMemo, useState } from 'react'
import {
  BookOpen,
  CalendarDays,
  Upload,
  Bookmark,
  BookMarked,
  Check,
  ChevronRight,
  History,
  ListPlus,
  Search,
  Undo2,
  X,
} from 'lucide-react'
import { vocabulary } from './catalog'
import { levels, type Entry } from './types'
import { BookmarkButton, Dialog } from './ui'
import { useData, change, notify, restore } from './store'
import { StudyPath } from './StudyPath'
import { parseLesson, reviewLater } from './learning'
import { Gloss } from './Gloss'

const fold = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 96))
function aliases(e: Entry) {
  const values = [e.ja, e.kana, e.meaning.en, e.meaning.zh, ...e.source.en, ...e.source.zh]
  if (e.base !== e.ja) values.push(e.base)
  if (e.reading !== e.kana) values.push(e.reading)
  return { e, values: values.map(fold) }
}
type View = 'Saved' | 'History' | 'Dictionary' | 'Review' | 'Too easy'
let formatter: Intl.DateTimeFormat | undefined
function date(ts: number) {
  formatter ??= new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
  return Number.isFinite(ts) ? formatter.format(ts) : ''
}
export function WordCollection({ view }: { view: View }) {
  const s = useData()
  const [selected, select] = useState<Entry>()
  const [group, setGroup] = useState('')
  const filter = view === 'Saved' && s.collections?.[group]
  const [query, search] = useState('')
  const [level, setLevel] = useState('')
  const [kind, setKind] = useState('')
  const [confirm, ask] = useState<string[]>()
  const [checked, check] = useState<string[]>([])
  const easy = view === 'Too easy'
  const when = (id: string) =>
    easy ? s.easy[id]?.date : view === 'Saved' ? s.saved[id] : s.history[id]?.last
  const lang = s.explainLang === 'source' ? s.language : s.explainLang
  const [page, display] = useState({ key: '', n: 40 })
  const pageKey = JSON.stringify([query, level, kind, group])
  const n = page.key === pageKey ? page.n : 40
  const browse = view === 'Dictionary'
  const due = view === 'Review'
  const term = fold(query.trim())
  const { headwords, forms } = vocabulary()
  const records = browse ? undefined : easy ? s.easy : view === 'Saved' ? s.saved : s.history
  const all = useMemo(() => {
    if (!records) return [...headwords.values()]
    const list: Entry[] = []
    for (const id of Object.keys(records)) {
      const e = headwords.get(id)
      if (e) list.push(e)
    }
    return list
  }, [headwords, records])
  // Search only the active collection. Reuse its normalized aliases between
  // keystrokes, then release them on clearing the field or leaving this view.
  const searching = !!term
  const searchIndex = useMemo(() => {
    if (!searching) return []
    return all.flatMap((e) => forms.get(e.id)?.map(aliases) ?? aliases(e))
  }, [all, forms, searching])
  const hits = useMemo(() => {
    if (!term) return
    // Keep the matching inflection for exact searches, or null for a partial
    // match. Shared aliases such as readings prefer the headword.
    const found = new Map<string, Entry | null>()
    for (const { e, values } of searchIndex) {
      if (values.includes(term)) {
        if (!found.get(e.id) || e === headwords.get(e.id)) found.set(e.id, e)
      } else if (!found.has(e.id) && values.some((v) => v.includes(term))) found.set(e.id, null)
    }
    return found
  }, [term, searchIndex, headwords])
  const now = Date.now()
  const eligible = due ? all.filter((e) => !s.easy[e.id] && s.history[e.id]?.due <= now) : all
  const members = filter ? new Set(filter.ids) : undefined
  // Dictionary order is already stable. Collect exact matches first without
  // sorting or making a mapped copy of the entire dictionary per keystroke.
  const exact: Entry[] = []
  const rest: Entry[] = []
  for (const entry of eligible) {
    if (members && !members.has(entry.id)) continue
    const match = hits?.get(entry.id)
    if (hits && match === undefined) continue
    const e = browse && match ? match : entry
    if (level && e.level !== level) continue
    if (kind && (kind === 'word') !== (e.kind === 'word')) continue
    if (browse && match) exact.push(e)
    else rest.push(e)
  }
  const items = exact.length ? exact.concat(rest) : rest
  if (!browse)
    items.sort((a, b) => (due ? s.history[a.id].due - s.history[b.id].due : when(b.id) - when(a.id)))
  const ids = easy ? items.map((e) => e.id) : []
  const selection = new Set(checked)
  const active = ids.filter((id) => selection.has(id))
  return (
    <div className="collection">
      {view === 'Saved' && <CollectionFilter group={group} set={setGroup} />}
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
          {[...levels, 'Unrated'].map((l) => (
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
      {browse && (
        <div className="scope">
          <small>
            {items.length.toLocaleString()} learning items · JLPT levels are estimates. Unrated terms require
            the full N5–N1 reading range.
          </small>
        </div>
      )}
      {due && !!items.length && (
        <div className="scope">
          <small>These items also get priority in new passages. Open one to check your recall.</small>
        </div>
      )}
      {items.slice(0, n).map((e) => (
        <div className="collection-row" key={e.id}>
          {easy && (
            <input
              type="checkbox"
              aria-label={'Select ' + e.ja}
              checked={selection.has(e.id)}
              onChange={() =>
                check(selection.has(e.id) ? active.filter((id) => id !== e.id) : [...active, e.id])
              }
            />
          )}
          <button className="item" onClick={() => select(e)}>
            <span className="jp-row">
              {due ? (
                <b>{e.meaning[lang]}</b>
              ) : (
                <>
                  <b lang="ja">{e.ja}</b>
                  <span lang="ja">{e.kana}</span>
                </>
              )}
              <span className="level-tag">{e.level}</span>
            </span>
            <span>{due ? 'Reveal Japanese' : e.meaning[lang]}</span>
            {!due && e.ja !== e.base && (
              <small>
                {lang === 'en' ? 'Dictionary form' : '辭書形'} ·{' '}
                <span lang="ja">
                  {e.base}（{e.reading}）
                </span>
              </small>
            )}
            {view === 'Saved' && !!s.forms?.[e.id]?.some((f) => f !== e.ja) && (
              <small lang="ja">{s.forms[e.id].filter((f) => f !== e.ja).join(' · ')}</small>
            )}
            {!browse && !due && (
              <small>
                {easy ? 'Marked ' : view === 'Saved' ? 'Saved ' : 'Last explained '}
                {date(when(e.id))}
                {view === 'History' &&
                  ' · ' +
                    s.history[e.id].count +
                    (s.history[e.id].count === 1 ? ' lookup · ' : ' lookups · ') +
                    (s.easy[e.id] ? 'Too easy' : 'Review from ' + date(s.history[e.id].due))}
              </small>
            )}
          </button>
          {easy ? (
            <button className="outline" onClick={() => restore([e.id])}>
              <Undo2 size={15} />
              Restore
            </button>
          ) : (
            !due && <BookmarkButton wholeSense entry={e} />
          )}
        </div>
      ))}
      {items.length > n && (
        <button className="outline more-words" onClick={() => display({ key: pageKey, n: n + 40 })}>
          Show more · {items.length - n} left
        </button>
      )}
      {items.length === 0 && (
        <div className="empty">
          {easy ? <Check size={32} /> : view === 'Saved' ? <Bookmark size={32} /> : <History size={32} />}
          {filter && !filter.ids.length
            ? 'Open an entry in All saved and choose Collections to add it here.'
            : eligible.length
              ? 'No words match these filters.'
              : easy
                ? 'Words and phrases you mark Too easy will appear here.'
                : view === 'Saved'
                  ? 'Use the bookmark next to a word to save it here.'
                  : due
                    ? 'No reviews due. Your next words will appear as you read.'
                    : 'Words you explain in the reader will appear here.'}
        </div>
      )}
      {selected && (
        <Dialog title="Word details" close={() => select(undefined)} small>
          <Gloss entry={selected} lang={lang} />
          <AddToCollection entry={selected} />
          <StudyPath entry={selected} lang={lang} />
          {browse && (
            <button
              className="link study"
              disabled={s.wishlist.includes(selected.base)}
              onClick={() =>
                change((state) => ({ wishlist: [...new Set([...state.wishlist, selected.base])] }))
              }
            >
              {s.wishlist.includes(selected.base) ? 'On wishlist' : 'Add to wishlist'}
            </button>
          )}
          <div className="actions">
            <BookmarkButton wholeSense entry={selected} />
            {due && (
              <button
                className="primary"
                onClick={() =>
                  change(
                    (state) => {
                      const h = state.history[selected.id]
                      return h ? { history: { ...state.history, [selected.id]: reviewLater(h) } } : {}
                    },
                    () => {
                      select(undefined)
                      notify('Review rescheduled')
                    },
                  )
                }
              >
                Remembered
              </button>
            )}
            <button className={due ? 'outline' : 'primary'} onClick={() => select(undefined)}>
              {due ? 'Keep due' : 'Done'}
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
  const [view, set] = useState<Exclude<View, 'Too easy'> | 'Wishlist'>('Saved')
  const [error, fail] = useState('')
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
          {(['Saved', 'History', 'Review', 'Wishlist', 'Dictionary'] as const).map((tab) => (
            <button key={tab} aria-pressed={view === tab} onClick={() => set(tab)}>
              {tab === 'Saved' ? (
                <BookMarked />
              ) : tab === 'History' ? (
                <History />
              ) : tab === 'Review' ? (
                <CalendarDays />
              ) : tab === 'Dictionary' ? (
                <BookOpen />
              ) : (
                <ListPlus />
              )}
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
            <label className="inline upload">
              <Upload size={17} />
              Import TXT or CSV
              <input
                type="file"
                aria-label="Import lesson"
                accept=".txt,.csv,text/plain,text/csv"
                onChange={async (e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (!f) return
                  try {
                    if (f.size > 512000) throw new Error('Choose a lesson under 500 KB.')
                    const words = parseLesson(await f.text())
                    edit((old) =>
                      [old, ...words.map((w) => '"' + w.replaceAll('"', '""') + '"')]
                        .filter(Boolean)
                        .join('\n'),
                    )
                    fail('')
                  } catch (e) {
                    fail(e instanceof Error ? e.message : 'Could not load lesson.')
                  }
                }}
              />
            </label>
            {error && <small role="alert">{error}</small>}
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
                  let terms: string[]
                  try {
                    terms = parseLesson(draft)
                    fail('')
                  } catch (e) {
                    fail(e instanceof Error ? e.message : 'Check lesson format.')
                    return
                  }
                  change(
                    (state) => ({ wishlist: [...new Set([...state.wishlist, ...terms])] }),
                    () => {
                      edit('')
                      notify('Wishlist updated')
                    },
                  )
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
                  onClick={() => change((state) => ({ wishlist: state.wishlist.filter((w) => w !== t) }))}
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
