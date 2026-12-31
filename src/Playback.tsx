import { useCallback, useEffect, useRef, useState } from 'react'
import { Square, Volume2 } from 'lucide-react'
import { readSpeed, speak, stopSpeech } from './speech'
import type { Entry, Lang } from './types'

// A reader, pop-up or glossary may own the voice. Closing an old panel must
// never stop a newer one, including during the pause between replacements.
let cancelActive: (() => void) | undefined
export function usePlayback<T>(target: unknown, onError?: () => void) {
  const [playing, setPlaying] = useState<T>()
  const [error, fail] = useState(false)
  const pause = useRef<number | undefined>(undefined)
  const stop = useCallback(() => {
    if (cancelActive !== stop) return
    cancelActive = undefined
    clearTimeout(pause.current)
    stopSpeech()
    setPlaying(undefined)
  }, [])
  useEffect(() => {
    fail(false)
    // Chromium can populate its voice list asynchronously.
    try {
      window.speechSynthesis?.getVoices()
    } catch {
      // Some WebViews restrict speech APIs. Playback will offer setup help.
    }
    return stop
  }, [target, stop])
  useEffect(() => {
    if (playing === undefined) return
    function hide() {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', stop)
    window.addEventListener('blur', stop)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', stop)
      window.removeEventListener('blur', stop)
    }
  }, [playing, stop])
  function play(queue: { key: T; text: string }[], rate = readSpeed()) {
    cancelActive?.()
    fail(false)
    if (!queue.length) return
    cancelActive = stop
    function unavailable() {
      stop()
      fail(true)
      onError?.()
    }
    function next(index: number) {
      if (cancelActive !== stop) return
      const item = queue[index]
      setPlaying(item.key)
      const finish = () => {
        if (index + 1 === queue.length) stop()
        else pause.current = window.setTimeout(() => next(index + 1), 500)
      }
      if (!speak(item.text, rate, finish, unavailable)) unavailable()
    }
    next(0)
  }
  return { playing, error, stop, play }
}

export function voiceMessage(lang: Lang) {
  return lang === 'zh'
    ? '找不到離線日語語音。請在裝置的文字轉語音設定中安裝日語語音，再重新開啟閱讀器。'
    : 'No offline Japanese voice available. Install a Japanese voice in your device’s speech settings, then reopen the reader.'
}

export function VoiceError({ lang }: { lang: Lang }) {
  return (
    <p className="voice-error" role="status">
      {voiceMessage(lang)}
    </p>
  )
}

export function Pronounce({ entry, sentence, lang }: { entry: Entry; sentence?: string; lang: Lang }) {
  const { playing, error, play, stop } = usePlayback(entry)
  return (
    <div className="pronunciation">
      <div className="between">
        <span className="jp-row" lang="ja">
          <b>{sentence ?? entry.ja}</b>
          {!sentence && <span>{entry.kana}</span>}
        </span>
        <button
          className="speak"
          aria-label={playing ? 'Stop' : 'Pronounce ' + (sentence ?? entry.ja)}
          onClick={playing ? stop : () => play([{ key: true, text: sentence ?? entry.kana }])}
        >
          {playing ? <Square size={15} /> : <Volume2 size={17} />}
          {playing ? 'Stop' : 'Pronounce'}
        </button>
      </div>
      {error && <VoiceError lang={lang} />}
    </div>
  )
}
