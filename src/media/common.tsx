import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'
import { FolderOpen } from 'lucide-react'
import { useData } from '../store'
import type { Lang } from '../types'

export type ViewProps = {
  lang: Lang
  autoLanguage: boolean
  onLanguage?: (language: Lang | undefined) => void
  reveal: boolean
}

export function useLanguageHint(onLanguage: ViewProps['onLanguage'], language?: Lang) {
  useEffect(() => {
    onLanguage?.(language)
    return () => onLanguage?.(undefined)
  }, [onLanguage, language])
}

export function PickFile({
  accept,
  label,
  choose,
  secondary,
}: {
  accept: string
  label: string
  choose: (file: File) => void
  secondary?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        hidden
        type="file"
        aria-label={label}
        accept={accept}
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) choose(f)
        }}
      />
      <button className={secondary ? 'outline' : 'primary'} onClick={() => input.current?.click()}>
        <FolderOpen size={17} />
        {label}
      </button>
    </>
  )
}

export function Start({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <div className="media-start stack">
      <h1>{title}</h1>
      <p>{description}</p>
      <div className="inline wrap">{children}</div>
      <small>Files stay on this device.</small>
    </div>
  )
}

export function Count({ count }: { count: number }) {
  const limit = useData().prefs.limit
  return (
    <small role="status">
      {count} {count === 1 ? 'sentence' : 'sentences'} explained
      {limit !== null && count >= limit && ' · New replacements paused'}
    </small>
  )
}
