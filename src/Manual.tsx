import { useMemo, useState } from 'react'
import { Lightbulb, X } from 'lucide-react'
import { manualMatches } from './extras'
import { Gloss } from './Gloss'
import { Unit } from './session'
import { useData } from './store'
import { levels, type Entry, type Lang } from './types'
import { BookmarkButton } from './ui'

export function Manual({
  text,
  lang,
  close,
  onExplain,
}: {
  text: string
  lang: Lang
  close: () => void
  onExplain?: () => void
}) {
  const s = useData()
  const language = s.explainLang === 'source' ? lang : s.explainLang
  const unit = useMemo(() => new Unit(text, lang, 'manual'), [text, lang])
  const senses = useMemo(() => manualMatches(text, lang), [text, lang])
  const [selected, select] = useState<Entry>()
  const label = (e: Entry) => {
    if (s.easy[e.id]) return 'Too easy'
    const { min, max } = s.prefs
    const outside =
      e.level === 'Unrated'
        ? min !== 'N5' || max !== 'N1'
        : levels.indexOf(e.level) < levels.indexOf(min) || levels.indexOf(e.level) > levels.indexOf(max)
    return outside ? 'Outside your range' : ''
  }
  return (
    <div className="manual">
      <div className="between">
        <span className="caption">Selected text</span>
        <button className="icon" aria-label="Close translation" onClick={close}>
          <X size={17} />
        </button>
      </div>
      <div className="quoted">{text}</div>
      {!senses.length && (
        <p role="status">No reliable dictionary match. Try selecting a shorter phrase or a different word.</p>
      )}
      {senses.length > 1 && <p>Choose the meaning that fits.</p>}
      {senses.map((entry) => (
        <div key={entry.id} className="sense">
          {label(entry) && <small className="level-tag">{label(entry)}</small>}
          {selected === entry ? (
            <Gloss entry={entry} lang={language} collections />
          ) : (
            <>
              <div className="gloss-title">
                <b lang="ja">{entry.ja}</b> <span lang="ja">{entry.kana}</span>
              </div>
              <div className="meaning">{entry.meaning[language]}</div>
            </>
          )}
          <div className="inline">
            {selected !== entry && (
              <button
                className="link"
                onClick={() => {
                  unit.explain({ start: 0, end: text.length, sentence: 0, entry })
                  select(entry)
                  onExplain?.()
                }}
              >
                <Lightbulb size={16} />
                Explain
              </button>
            )}
            <BookmarkButton entry={entry} />
          </div>
        </div>
      ))}
    </div>
  )
}
