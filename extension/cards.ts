import { hasBookmark } from '../src/phrasebook'
import { contrast } from '../src/extras'
import type { Entry, Lang, State } from '../src/types'
import { change, type ReadingContext } from './shared'
import type { VoiceRequest } from './relay'

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', label = '') {
  const element = document.createElement(tag)
  element.className = cls
  if (label) element.textContent = label
  return element
}
export function control(label: string, activity: () => void, cls = 'control') {
  const button = el('button', cls, label)
  button.type = 'button'
  button.onclick = activity
  return button
}
// Voice feedback and comparisons can expand after the initial placement.
// Observe the two reusable panels only while they are part of the page.
const resize = new ResizeObserver((entries) => {
  for (const { target } of entries) {
    if (!target.isConnected) {
      resize.unobserve(target)
      continue
    }
    const bounds = target.getBoundingClientRect()
    if (bounds.bottom > innerHeight - 8)
      (target as HTMLElement).style.top = Math.max(8, innerHeight - bounds.height - 8) + 'px'
  }
})
export function position(card: HTMLElement, rect: DOMRect) {
  resize.observe(card)
  card.style.left = Math.max(8, Math.min(innerWidth - card.offsetWidth - 8, rect.left)) + 'px'
  const under = rect.bottom + 6
  const above = rect.top - card.offsetHeight - 6
  card.style.top = Math.max(8, under + card.offsetHeight <= innerHeight - 8 ? under : above) + 'px'
}

// The page's origin must never see a reader preference. Only the extension
// document plays speech, so Stop cannot interrupt the host's own speech.
const speedKey = 'yomu-voice-speed'
let speed = 1
void chrome.storage.local
  .get(speedKey)
  .then((result) => {
    const saved = result[speedKey]
    if (typeof saved === 'number' && [0.75, 1, 1.25].includes(saved)) speed = saved
  })
  .catch(() => {})
chrome.storage.onChanged.addListener((changes, area) => {
  const next = changes[speedKey]?.newValue
  if (area === 'local' && typeof next === 'number' && [0.75, 1, 1.25].includes(next)) speed = next
})
let playback = 0
let current: number | undefined
export function silence() {
  if (current === undefined) return
  if (chrome.runtime?.id)
    void chrome.runtime.sendMessage({ type: 'quiet', id: current } satisfies VoiceRequest).catch(() => {})
  current = undefined
}

function japanese(tag: 'p' | 'span' | 'strong' | 'h2', text: string) {
  const node = el(tag, '', text)
  node.lang = 'ja'
  return node
}

export function meaning(entry: Entry, language: Lang) {
  const term = el('div', 'term')
  term.append(japanese('h2', entry.ja), japanese('span', entry.kana), el('span', 'level', entry.level))
  const definition = el('p', 'meaning', entry.meaning[language])
  definition.lang = language === 'en' ? 'en' : 'zh-Hant'
  return { term, definition }
}

// Pronounce and the expanded explanation share one playback channel. Only
// dictionary readings, examples and reviewed Japanese sentences reach it.
async function playVoice(
  text: string,
  rate: number,
  language: Lang,
  context: ReadingContext,
  notice: HTMLElement,
  finished: () => void,
  showReading = false,
) {
  silence()
  const id = ++playback
  current = id
  notice.lang = language === 'zh' ? 'zh-Hant' : 'en'
  notice.textContent = language === 'zh' ? '播放中…' : 'Playing…'
  if (showReading) notice.prepend(japanese('span', text), ' · ')
  let played = false
  try {
    played = await chrome.runtime.sendMessage({
      type: 'voice',
      id,
      text,
      speed: rate,
      context,
    } satisfies VoiceRequest)
  } catch {
    /* An unavailable voice still leaves the reading accessible. */
  }
  if (current !== id) return
  current = undefined
  finished()
  notice.textContent =
    language === 'zh'
      ? played
        ? '換你跟著唸。'
        : '找不到離線日語語音。請在裝置的文字轉語音設定中安裝日語語音，然後再試一次。'
      : played
        ? 'Your turn to repeat.'
        : 'No offline Japanese voice available. Install a Japanese speech pack in your system language settings, then try again.'
  if (showReading) notice.prepend(japanese('span', text), ' · ')
}

function voiceStatus() {
  const notice = el('small', 'voice-status')
  notice.setAttribute('role', 'status')
  return notice
}

export function pronounce(text: string, language: Lang, valid: () => boolean, context: ReadingContext) {
  const notice = voiceStatus()
  let playing = false
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  icon.setAttribute('aria-hidden', 'true')
  icon.setAttribute('viewBox', '0 0 24 24')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', 'M11 4 5 9H2v6h3l6 5zM15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14')
  icon.append(path)
  function ready() {
    playing = false
    button.replaceChildren(icon, 'Pronounce')
  }
  const button = control(
    'Pronounce',
    () => {
      if (playing) {
        silence()
        notice.replaceChildren()
        ready()
        return
      }
      if (!valid()) return
      playing = true
      button.textContent = 'Stop'
      void playVoice(text, speed, language, context, notice, ready, true)
    },
    'control pronounce',
  )
  ready()
  return { button, notice }
}

export function explanation(
  card: HTMLElement,
  entry: Entry,
  language: Lang,
  valid: () => boolean,
  context: ReadingContext,
  passage = '',
) {
  const { term, definition } = meaning(entry, language)
  const notice = voiceStatus()
  const replay = control('Replay', () => play(last))
  const stop = control('Stop', () => {
    silence()
    notice.textContent = ''
    stop.disabled = true
  })
  const rate = el('select')
  rate.setAttribute('aria-label', 'Playback speed')
  for (const n of [0.75, 1, 1.25]) {
    rate.add(new Option(n + '×', String(n), false, n === speed))
  }
  rate.onchange = () => {
    speed = Number(rate.value)
    void chrome.storage.local.set({ [speedKey]: speed }).catch(() => {
      notice.textContent = 'Could not remember this speed.'
    })
  }
  let last = entry.kana
  replay.disabled = stop.disabled = true
  function play(text: string) {
    if (!valid()) return
    last = text
    stop.disabled = replay.disabled = false
    void playVoice(text, Number(rate.value), language, context, notice, () => {
      stop.disabled = true
    })
  }
  const audio = el('div', 'playback')
  const example = el('div', 'example')
  term.append(control('Listen', () => play(entry.kana)))
  example.append(
    japanese('p', entry.example),
    control('Play example', () => play(entry.example)),
  )
  audio.append(rate, replay, stop)
  const note = el('p', '', entry.note[language])
  note.lang = definition.lang
  card.append(term, definition, note, example)
  if (entry.exampleCredit) card.append(el('small', '', entry.exampleCredit))
  card.append(audio, notice)
  const distinction = contrast(entry, language, passage)
  if (!distinction) return
  const details = el('details', 'contrast')
  const clue = el('p', '', distinction.clue)
  clue.lang = definition.lang
  details.append(el('summary', '', 'Why this word?'), clue)
  for (const form of distinction.forms) {
    const row = el('div')
    row.lang = definition.lang
    row.append(
      japanese('strong', form.ja),
      ' ',
      japanese('span', form.kana),
      el('br'),
      form.meaning,
      japanese('p', form.example),
    )
    details.append(row)
  }
  card.append(details)
}

export function saveButton(
  entry: Entry,
  state: State,
  valid: () => boolean,
  context: ReadingContext,
  notify: (message: string) => void,
) {
  const { id, ja } = entry
  const saved = hasBookmark(state, entry)
  const collections = Object.entries(state.collections ?? {})
  const target = el('select')
  target.setAttribute('aria-label', 'Save to collection')
  target.add(new Option('All saved', ''))
  for (const [key, group] of collections) target.add(new Option(group.name, key))
  const save = control(saved ? 'Saved' : 'Save', async () => {
    if (!valid()) return
    save.disabled = true
    try {
      const collection = target.value || undefined
      target.disabled = true
      const next = await change({ type: 'save', id, ja, collection, context })
      if (!valid()) return
      save.textContent = 'Saved'
      state = next
      if (collection) {
        notify('Saved to ' + next.collections![collection].name)
      } else notify('Saved to vocabulary')
    } catch {
      save.disabled = false
      if (valid()) notify('Could not save. Please try again.')
    } finally {
      target.disabled = false
    }
  })
  save.disabled = saved
  if (!collections.length) return save
  const wrap = el('div', 'save-control')
  wrap.append(target, save)
  target.onchange = () => {
    const known =
      hasBookmark(state, entry) && (!target.value || !!state.collections?.[target.value]?.ids.includes(id))
    save.textContent = known ? 'Saved' : 'Save'
    save.disabled = known
  }
  return wrap
}
