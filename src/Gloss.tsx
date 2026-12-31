import { useState } from 'react'
import { ChevronDown, Lightbulb, RotateCcw, Square, Volume2 } from 'lucide-react'
import { AddToCollection } from './Collections'
import { contrast } from './extras'
import { speeds, readSpeed, setSpeed } from './speech'
import { usePlayback, VoiceError } from './Playback'
import type { Entry, Lang } from './types'

type Item = 'word' | 'example'
export function Gloss({
  entry,
  lang,
  passage = '',
  collections = false,
}: {
  entry: Entry
  lang: Lang
  passage?: string
  collections?: boolean
}) {
  const [speed, update] = useState(readSpeed)
  const { playing, play: start, stop, error } = usePlayback<Item>(entry)
  const [last, remember] = useState<Item>()
  const [comparing, compare] = useState(false)
  const why = contrast(entry, lang, passage)
  function play(which: Item) {
    remember(which)
    start([{ key: which, text: which === 'word' ? entry.kana : entry.example }], speed)
  }
  return (
    <>
      <div className="gloss-title">
        <b lang="ja">{entry.ja}</b>
        <span lang="ja">{entry.kana}</span>
        <span className="level-tag">{entry.level}</span>
      </div>
      <div className="listen-tools inline wrap">
        <button className="speak" onClick={() => play('word')}>
          <Volume2 size={16} />
          Listen
        </button>
        <select
          aria-label="Playback speed"
          value={speed}
          onChange={(e) => {
            setSpeed(+e.target.value)
            update(+e.target.value)
          }}
        >
          {speeds.map((x) => (
            <option key={x} value={x}>
              {x}×
            </option>
          ))}
        </select>
        {playing ? (
          <button className="link" onClick={stop}>
            <Square size={14} /> Stop
          </button>
        ) : (
          last &&
          !error && (
            <button className="link" onClick={() => play(last)}>
              <RotateCcw size={14} /> Replay
            </button>
          )
        )}
      </div>
      {error && <VoiceError lang={lang} />}
      <div className="meaning">{entry.meaning[lang]}</div>
      <div className="caption">{lang === 'en' ? 'Usage' : '用法'}</div>
      <p>{entry.note[lang]}</p>
      <div className="caption">{lang === 'en' ? 'Example' : '例句'}</div>
      <div className="inline sample-audio">
        <p lang="ja">{entry.example}</p>
        <button
          className="icon speak"
          title="Play example"
          aria-label="Play example"
          onClick={() => play('example')}
        >
          <Volume2 size={17} />
        </button>
      </div>
      {entry.exampleCredit && <small>{entry.exampleCredit}</small>}
      {why && (
        <details className="contrast" onToggle={(e) => compare(e.currentTarget.open)}>
          <summary>
            <Lightbulb size={16} />
            Why this word?
            <ChevronDown size={15} />
          </summary>
          <p>{why.clue}</p>
          {comparing &&
            why.forms.map((f) => (
              <div className="contrast-line" key={f.ja}>
                <b lang="ja">{f.ja}</b> <small lang="ja">{f.kana}</small>
                <p>{f.meaning}</p>
                <p lang="ja">{f.example}</p>
              </div>
            ))}
        </details>
      )}
      {collections && <AddToCollection entry={entry} />}
    </>
  )
}
