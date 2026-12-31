// Never let the browser pick its default voice, which can be a remote service.
const speedKey = 'yomix-speech-speed'
export const speeds = [0.75, 1, 1.25]
export function readSpeed() {
  try {
    const n = Number(localStorage.getItem(speedKey))
    if (speeds.includes(n)) return n
  } catch {
    /* unavailable */
  }
  return 1
}
export function setSpeed(n: number) {
  try {
    if (speeds.includes(n)) localStorage.setItem(speedKey, String(n))
  } catch {
    /* session only */
  }
}
// Android System WebView may lack Web Speech. Only the bundled reader
// receives a message port to its native, offline-only speech service.
let nativeVoice: MessagePort | undefined
let utterance = 0
let nativeTask: { id: number; done: () => void; failed: () => void } | undefined
if (typeof location !== 'undefined' && location.hostname === 'appassets.androidplatform.net') {
  window.addEventListener('message', (event) => {
    if (event.data !== 'yomix-local-voice' || !event.ports[0] || event.source || nativeVoice) return
    nativeVoice = event.ports[0]
    nativeVoice.onmessage = ({ data }) => {
      const task = nativeTask
      if (!task || (data !== 'done:' + task.id && data !== 'error:' + task.id)) return
      nativeTask = undefined
      if (data === 'done:' + task.id) task.done()
      else task.failed()
    }
  })
}
let current: SpeechSynthesisUtterance | undefined
export function stopSpeech() {
  if (nativeTask) {
    nativeTask = undefined
    nativeVoice?.postMessage('stop')
  }
  if (current) {
    current = undefined
    window.speechSynthesis.cancel()
  }
}
export function speak(text: string, rate: number, done: () => void, failed = done, offscreen = false) {
  stopSpeech()
  try {
    if (nativeVoice && !document.hidden && text && speeds.includes(rate)) {
      nativeTask = { id: ++utterance, done, failed }
      nativeVoice.postMessage(JSON.stringify({ token: utterance, text, rate }))
      return true
    }
    const synth = window.speechSynthesis
    const voice = synth?.getVoices().find((v) => v.localService && /^ja(?:[-_]|$)/i.test(v.lang))
    if (!voice || !text || (!offscreen && document.hidden)) return false
    const u = new SpeechSynthesisUtterance(text)
    u.voice = voice
    u.lang = voice.lang
    u.rate = speeds.includes(rate) ? rate : 1
    u.onend = () => {
      if (current === u) {
        current = undefined
        done()
      }
    }
    u.onerror = () => {
      if (current === u) {
        current = undefined
        failed()
      }
    }
    current = u
    synth.speak(u)
    return true
  } catch {
    nativeTask = undefined
    current = undefined
    return false
  }
}
