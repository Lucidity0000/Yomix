import { BookOpen, Clapperboard, Eye, PanelsTopLeft, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { holdProps, useReveal } from '../Reader'
import { FontSize, Menu } from '../ui'
import { useData } from '../store'
import { Book } from './Book'
import { Video } from './Video'
import { Manga } from './Manga'
import './media.css'

const modes = {
  book: { title: 'Book mode', icon: BookOpen, view: Book },
  video: { title: 'Video subtitles', icon: Clapperboard, view: Video },
  manga: { title: 'Manga mode', icon: PanelsTopLeft, view: Manga },
}
export type MediaMode = keyof typeof modes
export function Media({ mode, onClose }: { mode: MediaMode; onClose: () => void }) {
  const s = useData()
  const { title, icon: Icon, view: View } = modes[mode]
  const [reveal, hold] = useReveal(s.shortcut)
  const ref = useRef<HTMLElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
    if (!matchMedia('(pointer:coarse)').matches) return
    if (!history.state?.media) history.pushState({ media: true }, '')
    const back = () => {
      // A card sits one step above the reader. Its Back action returns here.
      if (!history.state?.media && !history.state?.card) close.current()
    }
    window.addEventListener('popstate', back)
    return () => {
      window.removeEventListener('popstate', back)
      if (history.state?.media) history.back()
    }
  }, [])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !document.querySelector('.popup,[role="dialog"],[aria-expanded="true"]')
      )
        onClose()
    }
    document.addEventListener('keydown', esc, true)
    return () => document.removeEventListener('keydown', esc, true)
  }, [onClose])
  return (
    <main className="panel media-reader stack" ref={ref} tabIndex={-1} aria-label={title}>
      <div className="between media-heading wrap">
        <h2>
          <Icon size={21} />
          {title}
        </h2>
        <div className="inline">
          <button
            className="icon reveal"
            title="Hold to see originals"
            aria-label="Hold to see originals"
            aria-pressed={reveal}
            {...holdProps(hold)}
          >
            <Eye size={20} />
          </button>
          <Menu label="Text size" button={<span className="aa">Aa</span>} className="icon">
            <div className="appearance">
              <FontSize />
            </div>
          </Menu>
          <span className="divider" />
          <button className="icon" aria-label={'Close ' + title} onClick={onClose}>
            <X size={20} />
          </button>
        </div>
      </div>
      {s.paused || s.sites.reader.status !== 'enabled' ? (
        <p role="status">Reading is paused. Resume reading in Settings to open a local file.</p>
      ) : (
        <View lang={s.language} reveal={reveal} key={mode + s.eraseRevision} />
      )}
    </main>
  )
}
