import { advanceCaption, captionText, type Caption, type Cue } from '../src/media/captions'
import { permittedVideo, restricted } from './surface'

export type Frame = {
  start: number
  text: string
  caption: Caption
}

// Watch only a caption track which the viewer already enabled. Never load a
// track, change its mode, query another frame or control the host player.
export function watchCaptions(
  allowed: () => boolean,
  update: (frame?: Frame, interrupt?: boolean) => void,
  close: () => void,
) {
  if (!allowed()) return
  function visible(video: HTMLVideoElement) {
    if (!permittedVideo(video)) return []
    return Array.from(video.textTracks).filter(
      (t) => t.mode === 'showing' && (t.kind === 'subtitles' || t.kind === 'captions'),
    )
  }
  const players = Array.from(document.querySelectorAll('video')).flatMap((video) =>
    visible(video).map((track) => ({ video, track })),
  )
  if (players.length !== 1) return
  const [{ video, track }] = players
  const controller = new AbortController()
  const { signal } = controller
  let previous: Caption | undefined
  let current: Frame | undefined
  const known = new WeakMap<VTTCue, Frame>()
  function valid() {
    return !signal.aborted && allowed() && visible(video).includes(track)
  }
  function chapter(start: number): Cue[] {
    // Only timing information from enabled chapters, never chapter body text.
    const chapters = Array.from(video.textTracks).find((t) => t.mode !== 'disabled' && t.kind === 'chapters')
    const item = Array.from(chapters?.activeCues ?? []).find((c) => c.startTime <= start && start < c.endTime)
    return item ? [{ start: item.startTime, end: item.endTime, text: '' }] : []
  }
  function refresh() {
    if (!valid()) return close()
    try {
      if (video.seeking) return interrupt()
      const cues = track.activeCues
      const cue = cues?.length === 1 ? cues[0] : undefined
      if (!(cue instanceof VTTCue) || !cue.text || cue.text.length > 4096 || restricted(cue.text)) {
        current = undefined
        if (cues?.length) {
          previous = undefined
          update(undefined, true)
        } else update()
        return
      }
      const text = captionText(cue.text)
      let frame = known.get(cue)
      if (
        !frame ||
        frame.text !== text ||
        frame.start !== cue.startTime ||
        frame.caption.end !== cue.endTime
      ) {
        const timed = { start: cue.startTime, end: cue.endTime, text }
        frame = { start: cue.startTime, text, caption: advanceCaption(timed, previous, chapter(timed.start)) }
        known.set(cue, frame)
      }
      previous = frame.caption
      if (current !== frame) update(frame)
      current = frame
    } catch {
      close()
    }
  }
  function interrupt() {
    previous = current = undefined
    update(undefined, true)
  }
  video.addEventListener('seeking', interrupt, { signal })
  video.addEventListener('seeked', refresh, { signal })
  for (const name of ['encrypted', 'emptied', 'error', 'abort'])
    video.addEventListener(name, close, { signal })
  for (const name of ['change', 'removetrack', 'addtrack'])
    video.textTracks.addEventListener(name, close, { signal })
  track.addEventListener('cuechange', refresh, { signal })
  return { valid, refresh, stop: () => controller.abort() }
}
