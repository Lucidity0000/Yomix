import { Media, type MediaMode } from './media/Media'
import { resetCorrections } from './learning'
import { markReady } from './bench'
import { runOverlay } from './ai/local'
import { release } from './ai/models'
import { clearCache } from './engine'
import * as desktopTools from './desktop'
import { clearTranslationCache } from './ai/service'
import { useState, useRef, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BookOpen, Bookmark, Moon, Settings as Gear, Sun, X } from 'lucide-react'
import { change, dismiss, extension, android, init, notify, useData, useToast } from './store'
import { Reader, makeDocument, type Document } from './Reader'
import { LanguageMenu } from './ui'
import { samples, type Story } from './stories'
import { Library } from './Library'
import { OfflineStatus } from './OfflineStatus'
import { Settings, type Tab } from './Settings'
import type { Lang } from './types'
import { detectLanguage, resolveLanguage, type SourceChoice } from './language'
import '@fontsource-variable/dm-sans'
import '@fontsource/lora/latin-600.css'
import '@fontsource/lora/latin-400.css'
import './style.css'
import './features.css'

let dormant: number | undefined
function discardLookups() {
  clearTimeout(dormant)
  clearCache()
}
if (location.hostname === 'yomu.local') {
  // A minimized desktop window can still be serving another app's overlay.
  Object.defineProperty(window, 'yomuLocalCheck', { value: runOverlay })
  Object.defineProperty(window, 'yomuDesktopTools', { value: desktopTools })
} else {
  document.addEventListener('visibilitychange', () => {
    clearTimeout(dormant)
    if (!document.hidden) return
    // Keep fast tab switches warm. The open passage retains its highlights.
    dormant = window.setTimeout(discardLookups, 60_000)
    // Android can start a separate overlay WebView while the reader is hidden.
    if (android) void release()
  })
}
window.addEventListener('pagehide', () => {
  clearTimeout(dormant)
  clearTranslationCache()
})
function takeSharedText() {
  const share = document.querySelector<HTMLTemplateElement>('#shared')
  if (!share) return
  const text = share.content.textContent
  share.remove()
  if (!android) history.replaceState(null, '', './')
  return text
}
const nav = [
  ['Reader', BookOpen],
  ['Vocabulary', Bookmark],
  ['Settings', Gear],
] as const
type Page = (typeof nav)[number][0]
const prefersDark = window.matchMedia('(prefers-color-scheme: dark)')
function Toast() {
  const t = useToast()
  if (!t) return null
  return (
    <div className="toast" role="status">
      {t.message}
      {t.action && (
        <button
          onClick={() => {
            dismiss()
            t.action?.()
          }}
        >
          {t.label}
        </button>
      )}
      <button className="icon" aria-label="Dismiss" onClick={dismiss}>
        <X size={16} />
      </button>
    </div>
  )
}
function App() {
  const s = useData()
  useEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(markReady))
  }, [])
  const [system, setSystem] = useState(prefersDark.matches)
  const [page, show] = useState<Page>('Reader')
  const [media, setMedia] = useState<MediaMode>()
  const [mediaLanguage, setMediaLanguage] = useState<Lang>()
  const articlePosition = useRef(0)
  const [tab, set] = useState<Tab>('Reading')
  const [doc, open] = useState<Document>(() => {
    const received = takeSharedText()
    return makeDocument(
      received
        ? {
            title: 'Shared text',
            text: received,
            lang: resolveLanguage(received, s),
            category: 'Shared',
            id: 'custom-share',
          }
        : samples[s.language][0],
    )
  })
  const units = useRef(new Map<string, Document>())
  const scroll = useRef(0)
  const dark = s.theme === 'system' ? system : s.theme === 'dark'
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  useEffect(() => {
    const update = () => setSystem(prefersDark.matches)
    prefersDark.addEventListener('change', update)
    return () => prefersDark.removeEventListener('change', update)
  }, [])
  function go(next: Page, t?: Tab) {
    if (page === 'Reader' && next !== page) scroll.current = window.scrollY
    if (t) set(t)
    show(next)
    requestAnimationFrame(() => window.scrollTo(0, next === 'Reader' && next !== page ? scroll.current : 0))
  }
  function load(story: Story, autoLanguage = s.autoLanguage) {
    if (samples[doc.story.lang].includes(doc.story)) units.current.set(doc.story.lang + doc.story.id, doc)
    const key = story.lang + story.id
    const next = units.current.get(key) ?? makeDocument(story)
    setMedia(undefined)
    setMediaLanguage(undefined)
    open(next)
    if (story.lang !== s.language || autoLanguage !== s.autoLanguage)
      void change({ language: story.lang, autoLanguage })
    window.scrollTo(0, 0)
    scroll.current = 0
  }
  useEffect(() => {
    if (location.hostname !== 'yomu.local') return
    const receive = (ev: Event) => {
      const text = (ev as CustomEvent).detail
      if (typeof text !== 'string' || !text.trim()) return
      load({
        title: 'Selected text',
        text,
        lang: resolveLanguage(text, s),
        category: 'Selection',
        id: 'selection-' + Date.now(),
      })
      show('Reader')
    }
    window.addEventListener('yomu-selection', receive)
    return () => window.removeEventListener('yomu-selection', receive)
  }, [doc, s.language, s.autoLanguage])
  function language(choice: SourceChoice) {
    const story = doc.story
    const autoLanguage = choice === 'auto'
    if (media) {
      void change({ language: choice === 'auto' ? s.language : choice, autoLanguage })
      return
    }
    const lang = choice === 'auto' ? detectLanguage(story.text, story.lang) : choice
    if (lang !== story.lang)
      load(samples[lang].find((it) => it.id === story.id) ?? { ...story, lang }, autoLanguage)
    else void change({ language: lang, autoLanguage })
  }
  const previousCache = useRef(s.overlayCacheRevision)
  useEffect(() => {
    if (previousCache.current === s.overlayCacheRevision) return
    previousCache.current = s.overlayCacheRevision
    clearTranslationCache()
  }, [s.overlayCacheRevision])
  const previousErase = useRef(s.eraseRevision)
  useEffect(() => {
    if (previousErase.current === s.eraseRevision) return
    previousErase.current = s.eraseRevision
    units.current.clear()
    resetCorrections()
    clearTranslationCache()
    open((current) => makeDocument(current.story))
    notify('Learning data erased')
  }, [s.eraseRevision])
  function erase() {
    void change((old) => ({
      history: {},
      easy: {},
      saved: {},
      collections: undefined,
      forms: undefined,
      sync: undefined,
      wishlist: [],
      eraseRevision: (old.eraseRevision ?? 0) + 1,
    }))
  }
  return (
    <>
      <header className="header">
        <div className="frame header-inner">
          <button className="brand" onClick={() => go('Reader')}>
            <img src="./icon.svg" alt="" />
            Yomix
          </button>
          <nav className={page === 'Reader' ? 'reading-nav' : undefined}>
            {nav.map(([name, Icon]) => (
              <button key={name} aria-current={name === page ? 'page' : undefined} onClick={() => go(name)}>
                <Icon size={19} />
                {name}
              </button>
            ))}
          </nav>
          <div className="inline utilities">
            <LanguageMenu
              lang={media ? (s.autoLanguage && mediaLanguage) || s.language : doc.story.lang}
              auto={s.autoLanguage}
              setLang={language}
            />
            <span className="divider" />
            <button
              className="icon theme"
              aria-label={dark ? 'Light mode' : 'Dark mode'}
              onClick={() => change({ theme: dark ? 'light' : 'dark' })}
            >
              {dark ? <Sun size={20} /> : <Moon size={20} />}
            </button>
          </div>
        </div>
      </header>
      <div className="frame">
        {page === 'Reader' && media ? (
          <Media
            mode={media}
            onLanguage={setMediaLanguage}
            onClose={() => {
              const { story } = doc
              const lang = resolveLanguage(story.text, s)
              if (lang !== story.lang) {
                load(samples[lang].find((it) => it.id === story.id) ?? { ...story, lang })
              } else {
                setMedia(undefined)
                setMediaLanguage(undefined)
              }
              requestAnimationFrame(() => {
                window.scrollTo(0, articlePosition.current)
                document
                  .querySelector<HTMLButtonElement>('.file-menu > button')
                  ?.focus({ preventScroll: true })
              })
            }}
          />
        ) : page === 'Reader' ? (
          <Reader
            key={doc.story.id + doc.story.lang + s.eraseRevision}
            doc={doc}
            load={load}
            openMedia={(mode) => {
              articlePosition.current = window.scrollY
              setMediaLanguage(undefined)
              setMedia(mode)
              window.scrollTo(0, 0)
            }}
            settings={(t) => go('Settings', t ?? 'Reading')}
          />
        ) : page === 'Vocabulary' ? (
          <Library learning={() => go('Settings', 'Learning')} />
        ) : (
          <Settings tab={tab} go={set} erase={erase} setLang={language} />
        )}
      </div>
      {!extension && !android && import.meta.env.PROD && <OfflineStatus />}
      <Toast />
    </>
  )
}

void init().then(() => createRoot(document.getElementById('root')!).render(<App />))
