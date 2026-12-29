import { examples, glossExample } from './ai/examples'
import { dictionary } from './dictionary'
import { paths } from './learning'
import { levels, type Entry, type Lang } from './types'
import { useData } from './store'
import { BookmarkButton } from './ui'

const groups = new Map<string, Entry[]>()
for (const e of dictionary) {
  if (!e.extended) groups.set(e.id, [...(groups.get(e.id) || []), e])
}
export function StudyPath({ entry, lang }: { entry: Entry; lang: Lang }) {
  const s = useData()
  const p = s.prefs
  const path = paths.find((ids) => ids.includes(entry.id))
  const forms = (groups.get(entry.id) || []).filter((e) => e.ja !== entry.ja)
  const related =
    path
      ?.filter((id) => id !== entry.id && !s.easy[id])
      .flatMap((id) => {
        const items = groups.get(id) || []
        const e = items.find((e) => e.ja === e.base && !e.register) ?? items[0]
        return e ? [e] : []
      }) ?? []
  const eligible = (e: Entry) =>
    e.level !== 'Unrated' &&
    levels.indexOf(e.level) >= levels.indexOf(p.min) &&
    levels.indexOf(e.level) <= levels.indexOf(p.max) &&
    p.kinds.includes(e.kind)
  const list = [...forms, ...related].filter(eligible)
  const more = examples(entry)
  return (
    <>
      {list.length > 0 && (
        <details className="path">
          <summary>Forms &amp; related expressions · {list.length}</summary>
          {list.map((e) => (
            <div key={e.id + e.ja} className="between">
              <div>
                <b lang="ja">{e.ja}</b> <small>{e.kana}</small>
                <div>
                  {e.meaning[lang]} · {e.register || e.level}
                </div>
                <small>{e.note[lang]}</small>
              </div>
              {e.id !== entry.id && <BookmarkButton entry={e} />}
            </div>
          ))}
        </details>
      )}
      {more.length > 0 && (
        <details className="path">
          <summary>Other examples with {entry.ja}</summary>
          {more.map((e) => (
            <div className="between" key={e.id + e.example}>
              <div>
                <span lang="ja">{e.example}</span>
                {glossExample(e.example, lang) && (
                  <div style={{ whiteSpace: 'pre-line' }}>
                    <small>{glossExample(e.example, lang)}</small>
                  </div>
                )}
                {e.exampleCredit && (
                  <div>
                    <small>{e.exampleCredit}</small>
                  </div>
                )}
              </div>
            </div>
          ))}
        </details>
      )}
    </>
  )
}
