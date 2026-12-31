import { useEffect, useState } from 'react'
import { ChevronDown, Lightbulb, RotateCcw, Square, Volume2 } from 'lucide-react'
import { AddToCollection } from './Collections'
import { contrast } from './extras'
import { speeds, readSpeed, setSpeed, speak, stopSpeech } from './speech'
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
  const [playing, setPlaying] = useState<Item>()
  const [last, remember] = useState<Item>()
  const [comparing, compare] = useState(false)
  const [error, fail] = useState(false)
  const why = contrast(entry, lang, passage)
  function stop() {
    stopSpeech()
    setPlaying(undefined)
  }
  useEffect(() => {
    // Start local voice enumeration before the first request on Chromium.
    window.speechSynthesis?.getVoices()
    const hide = () => {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', stop)
    window.addEventListener('blur', stop)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', stop)
      window.removeEventListener('blur', stop)
      stopSpeech()
    }
  }, [entry])
  function play(which: Item) {
    fail(false)
    setPlaying(which)
    remember(which)
    const finish = () => setPlaying(undefined)
    const unavailable = () => {
      finish()
      fail(true)
    }
    if (!speak(which === 'word' ? entry.kana : entry.example, speed, finish, unavailable)) unavailable()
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
      {error && (
        <p className="voice-error" role="status">
          {lang === 'zh'
            ? '找不到離線日語語音。請在裝置的文字轉語音設定中安裝日語語音，再重新開啟閱讀器。'
            : 'No offline Japanese voice available. Install a Japanese voice in your device’s speech settings, then reopen the reader.'}
        </p>
      )}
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
