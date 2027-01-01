import { usePanelBack } from '../back'
import { BookOpen, Clapperboard, Eye, PanelsTopLeft, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { holdProps, useReveal } from '../Reader'
import { FontSize, Menu } from '../ui'
import { useData } from '../store'
import { Book } from './Book'
import { Video } from './Video'
import { Manga } from './Manga'
import type { ViewProps } from './common'
import './media.css'

const modes = {
  book: { title: 'Book mode', icon: BookOpen, view: Book },
  video: { title: 'Video subtitles', icon: Clapperboard, view: Video },
  manga: { title: 'Manga mode', icon: PanelsTopLeft, view: Manga },
}
export type MediaMode = keyof typeof modes
export function Media({
  mode,
  onClose,
  onLanguage,
}: {
  mode: MediaMode
  onClose: () => void
  onLanguage?: ViewProps['onLanguage']
}) {
  const s = useData()
  const { title, icon: Icon, view: View } = modes[mode]
  const [reveal, hold] = useReveal(s.shortcut)
  const ref = useRef<HTMLElement>(null)
  usePanelBack(true, onClose)
  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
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
            className="icon reveal floating"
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
        <View
          lang={s.language}
          autoLanguage={s.autoLanguage}
          onLanguage={onLanguage}
          reveal={reveal}
          key={mode + s.eraseRevision}
        />
      )}
    </main>
  )
}
