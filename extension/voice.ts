import { speak, stopSpeech } from '../src/speech'
import type { LocalVoiceRequest } from './relay'

// There is one voice for the whole extension. Late cancellations from an
// earlier document must never stop the current play request.
let playing: { id: string; finish: (success: boolean) => void } | undefined

export function voice(request: LocalVoiceRequest, reply: (value: boolean) => void) {
  if (request.type === 'localQuiet') {
    if (playing?.id === request.id) playing.finish(false)
    return false
  }
  playing?.finish(false)
  let timer: number
  const synth = window.speechSynthesis
  function finish(success: boolean) {
    if (playing?.finish !== finish) return
    playing = undefined
    clearTimeout(timer)
    synth?.removeEventListener('voiceschanged', start)
    if (!success) stopSpeech()
    reply(success)
  }
  const { text, speed } = request
  function start() {
    clearTimeout(timer)
    synth?.removeEventListener('voiceschanged', start)
    if (playing?.finish !== finish) return
    try {
      if (
        !speak(
          text,
          speed,
          () => finish(true),
          () => finish(false),
          true,
        )
      )
        finish(false)
    } catch {
      finish(false)
    }
  }
  playing = { id: request.id, finish }
  try {
    if (synth && !synth.getVoices().length) {
      synth.addEventListener('voiceschanged', start)
      timer = window.setTimeout(start, 700)
    } else start()
  } catch {
    finish(false)
  }
  return true
}
