import { memo, type ReactNode } from 'react'
import type { Lang } from './types'

// Snapshot the displayed fields. A local check can change the entry on an
// existing match, so comparing the mutable match objects would miss updates.
export type TextRun = { start: number; end: number } & (
  | { kind: 'plan' | 'pending' | 'original' }
  | { kind: 'word'; key: string; className: string; current: boolean; replacement?: string }
)
type BlockProps = {
  text: string
  lang: Lang
  from: number
  to: number
  runs: TextRun[]
}

function sameBlock(a: BlockProps, b: BlockProps) {
  if (
    a.text !== b.text ||
    a.lang !== b.lang ||
    a.from !== b.from ||
    a.to !== b.to ||
    a.runs.length !== b.runs.length
  )
    return false
  return a.runs.every((x, i) => {
    const y = b.runs[i]
    if (x.start !== y.start || x.end !== y.end || x.kind !== y.kind) return false
    return (
      x.kind !== 'word' ||
      (y.kind === 'word' &&
        x.key === y.key &&
        x.className === y.className &&
        x.current === y.current &&
        x.replacement === y.replacement)
    )
  })
}

const TextBlock = memo(function TextBlock({ text, lang, from, to, runs }: BlockProps) {
  const parts: ReactNode[] = []
  function plain(start: number, end: number) {
    if (start === end) return
    text
      .slice(start, end)
      .split(/(\r?\n\r?\n)/)
      .forEach((piece, i) => {
        parts.push(
          i % 2 ? (
            <span className="paragraph-break" key={start + '-' + i}>
              {piece}
            </span>
          ) : (
            piece
          ),
        )
      })
  }
  let cursor = from
  for (const run of runs) {
    const { start, end } = run
    plain(cursor, start)
    cursor = end
    const original = text.slice(start, end)
    switch (run.kind) {
      case 'plan':
        parts.push(<span className="plan-marker" key={'m-' + start} data-plan={start} />)
        break
      case 'pending':
        parts.push(
          <span key={'pending-' + start} data-check={start}>
            {original}
          </span>,
        )
        break
      case 'original':
        parts.push(<span key={start}>{original}</span>)
        break
      case 'word':
        parts.push(
          <button
            key={run.key}
            className={run.className}
            data-at={start}
            data-source={original}
            lang={run.replacement === undefined ? lang : 'ja'}
            aria-expanded={run.current}
          >
            {run.replacement ?? original}
          </button>,
        )
    }
  }
  plain(cursor, to)
  return parts
}, sameBlock)

// Partition by original offset so earlier decisions cannot move a focused
// word to another block. No extra DOM boxes, split words or hidden text.
export function readingText(text: string, lang: Lang, runs: TextRun[]) {
  const blocks: ReactNode[] = []
  let from = 0
  const span = 2048
  for (let i = 0; i < runs.length;) {
    const key = Math.floor(runs[i].start / span)
    const first = i++
    while (i < runs.length && runs[i].start < (key + 1) * span) i++
    const to = i === runs.length ? text.length : runs[i - 1].end
    blocks.push(
      <TextBlock key={key} text={text} lang={lang} from={from} to={to} runs={runs.slice(first, i)} />,
    )
    from = to
  }
  return blocks.length ? blocks : <TextBlock text={text} lang={lang} from={0} to={text.length} runs={runs} />
}
