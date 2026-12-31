import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Passage } from '../Passage'
import { Count, PickFile, Start, useLanguageHint, type ViewProps } from './common'
import { advanceCaption, cueWindow, parseCaptions, type Caption, type Cue } from './captions'
import { captionLanguages } from './source'
import { ReadingSession } from './units'

function useTrack(file?: File) {
  const [result, set] = useState<{ file: File; cues: Cue[]; error?: string }>()
  useEffect(() => {
    if (!file) return
    let stale = false
    async function load(file: File) {
      try {
        if (file.size > 5 * 1024 * 1024) throw new Error('Choose a subtitle file under 5 MB.')
        const source = await file.text()
        if (!stale) set({ file, cues: parseCaptions(source) })
      } catch (e) {
        if (!stale)
          set({ file, cues: [], error: e instanceof Error ? e.message : 'Could not read these subtitles.' })
      }
    }
    void load(file)
    return () => {
      stale = true
    }
  }, [file])
  return result?.file === file ? result : undefined
}

function format(t: number) {
  return [Math.floor(t / 3600), Math.floor(t / 60) % 60, Math.floor(t % 60)]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}

export function Video(props: ViewProps) {
  const [video, pickVideo] = useState<File>()
  const [track, pickTrack] = useState<File>()
  const [chapters, pickChapters] = useState<File>()
  const captions = useTrack(track)
  const sections = useTrack(chapters)
  const files = (
    <>
      <PickFile
        label={video ? 'Change video' : 'Open video'}
        accept="video/*"
        choose={pickVideo}
        secondary={!!video}
      />
      <PickFile
        label={track ? 'Change subtitles' : 'Open subtitles'}
        accept=".srt,.vtt,text/vtt,application/x-subrip"
        choose={pickTrack}
        secondary={!!track || !video}
      />
      {track && (
        <PickFile
          label={chapters ? 'Change chapters' : 'Add chapters'}
          accept=".vtt,text/vtt"
          choose={pickChapters}
          secondary
        />
      )}
      {chapters && (
        <button className="link" onClick={() => pickChapters(undefined)}>
          Remove chapters
        </button>
      )}
    </>
  )
  if (!video && !track)
    return (
      <Start
        title="Watch with Japanese captions"
        description="Choose a local video and an SRT or WebVTT subtitle file. You can also study subtitles on their own."
      >
        {files}
      </Start>
    )
  return (
    <>
      <div className="between wrap">
        <div className="inline wrap">{files}</div>
        <small className="media-file">
          {[video?.name, track?.name, chapters?.name].filter(Boolean).join(' · ')}
        </small>
      </div>
      {(captions?.error || sections?.error) && <p role="alert">{captions?.error || sections?.error}</p>}
      <Player {...props} video={video} cues={captions?.cues} chapters={sections?.cues} />
    </>
  )
}

function Player({
  video,
  cues,
  chapters,
  lang,
  autoLanguage,
  onLanguage,
  reveal,
}: ViewProps & { video?: File; cues?: Cue[]; chapters?: Cue[] }) {
  const player = useRef<HTMLVideoElement>(null)
  const [time, setTime] = useState(0)
  const [revision, invalidate] = useState(0)
  const [seeking, seek] = useState(false)
  const [error, fail] = useState(false)
  const [pinned, pin] = useState<number>()
  const [session, rows] = useMemo(() => {
    const session = new ReadingSession()
    let previous: Caption | undefined
    const rows = (cues ?? []).map((cue, id) => {
      const caption = advanceCaption(cue, previous, chapters, id)
      previous = caption
      return { id, cue, caption }
    })
    return [session, rows] as const
  }, [video, cues, chapters])
  const languages = useMemo(
    () => captionLanguages(cues ?? [], lang, autoLanguage),
    [cues, lang, autoLanguage],
  )
  const options = useMemo(
    () =>
      rows.map(({ id, cue }) => (
        <option key={id} value={id}>
          {id + 1} · {format(cue.start)}
        </option>
      )),
    [rows],
  )
  // Native cuechange follows the media clock, including high playback rates.
  // Leave the track hidden so only the reversible captions are displayed.
  useEffect(() => {
    const el = player.current
    if (!el || !video) return
    const url = URL.createObjectURL(video)
    fail(false)
    el.src = url
    return () => {
      el.pause()
      el.removeAttribute('src')
      el.load()
      URL.revokeObjectURL(url)
    }
  }, [video])
  const nativeTrack = useRef<{ el: HTMLVideoElement; track: TextTrack } | undefined>(undefined)
  useEffect(() => {
    invalidate((n) => n + 1)
    pin(undefined)
    seek(false)
    const el = player.current
    setTime(el?.currentTime ?? cues?.[0]?.start ?? 0)
    if (!el || !cues || !window.VTTCue) return
    if (nativeTrack.current?.el !== el) nativeTrack.current = { el, track: el.addTextTrack('metadata') }
    const track = nativeTrack.current.track
    track.mode = 'hidden'
    const indicators = cues.map((cue) => new VTTCue(cue.start, cue.end, ''))
    indicators.forEach((cue) => track.addCue(cue))
    track.oncuechange = () => {
      if (!el.seeking) setTime(el.currentTime)
    }
    return () => {
      track.oncuechange = null
      for (const cue of Array.from(track.cues ?? [])) track.removeCue(cue)
      track.mode = 'disabled'
    }
  }, [session, cues])
  const jump = (to: number) => {
    pin(undefined)
    invalidate((n) => n + 1)
    if (player.current && !error) player.current.currentTime = to
    else setTime(to)
  }
  const current = pinned ?? time
  const { active: visible, before, next } = cueWindow(rows, current)
  const active = seeking
    ? []
    : visible.map(({ id, cue, caption }) => ({
        id,
        unit: session.run(cue.text, languages.forCue(cue), 'cue-' + id, '', caption),
      }))
  useLanguageHint(onLanguage, rows.length ? (active[0]?.unit.lang ?? languages.track) : undefined)
  return (
    <>
      {video && (
        <video
          aria-label="Local video"
          controls
          playsInline
          ref={player}
          onError={() => {
            fail(true)
            seek(false)
            pin(undefined)
            invalidate((n) => n + 1)
          }}
          onSeeking={() => {
            seek(true)
            pin(undefined)
            invalidate((n) => n + 1)
          }}
          onSeeked={(e) => {
            seek(false)
            setTime(e.currentTarget.currentTime)
          }}
          onTimeUpdate={(e) => {
            const now = e.currentTarget.currentTime
            if (!nativeTrack.current || Math.floor(now) !== Math.floor(time)) setTime(now)
          }}
          onPlay={() => {
            pin(undefined)
            invalidate((n) => n + 1)
          }}
        />
      )}
      {error && (
        <small role="alert">This device can’t play this video. Try a compatible MP4 or WebM file.</small>
      )}
      {rows.length > 0 ? (
        <>
          <div className="between wrap">
            <div className="inline wrap">
              <button
                className="icon"
                aria-label="Previous subtitle"
                disabled={!before}
                onClick={() => before && jump(before.cue.start)}
              >
                <ChevronLeft />
              </button>
              <select
                aria-label="Subtitle"
                value={active[0]?.id ?? ''}
                onChange={(e) => jump(rows[Number(e.target.value)].cue.start)}
              >
                <option disabled value="">
                  Jump to subtitle
                </option>
                {options}
              </select>
              <button
                className="icon"
                aria-label="Next subtitle"
                disabled={!next}
                onClick={() => next && jump(next.cue.start)}
              >
                <ChevronRight />
              </button>
              {!!chapters?.length && (
                <select
                  aria-label="Caption chapter"
                  value={chapters.findIndex((c) => c.start <= current && current < c.end)}
                  onChange={(e) => jump(chapters[Number(e.target.value)].start)}
                >
                  <option disabled value={-1}>
                    Chapters
                  </option>
                  {chapters.map((c, i) => (
                    <option key={i} value={i}>
                      {c.text}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <small>
              {format(current)} · {rows.length} cues
            </small>
          </div>
          <div className="media-cues">
            {active.length ? (
              active.map(({ id, unit }) => {
                return (
                  <div key={revision + '-' + id + '-' + unit.lang}>
                    <Passage
                      unit={unit}
                      reveal={reveal}
                      onExplain={() => {
                        const el = player.current
                        if (!el || el.seeking) return
                        el.pause()
                        pin(el.currentTime)
                      }}
                      onClose={() => pin(undefined)}
                      resume={
                        video && !error
                          ? () => {
                              pin(undefined)
                              invalidate((n) => n + 1)
                              void player.current?.play().catch(() => fail(true))
                            }
                          : undefined
                      }
                    />
                    <Count count={unit.count} />
                  </div>
                )
              })
            ) : (
              <small>No subtitle at this time</small>
            )}
          </div>
        </>
      ) : (
        <small>Open subtitles to read along. Optional WebVTT chapters group lookups by chapter.</small>
      )}
    </>
  )
}
