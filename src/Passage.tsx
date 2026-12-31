import { Reader } from './Reader'
import type { Unit } from './session'

export type PassageProps = {
  unit: Unit
  onExplain?: () => void
  onReveal?: (revealed: boolean) => void
  onClose?: () => void
  resume?: () => void
  reveal?: boolean
}

// Keep captions, OCR and reflowed pages on the same reveal and lookup path as prose.
export function Passage(props: PassageProps) {
  const { unit } = props
  const story = { id: unit.id, title: '', text: unit.text, lang: unit.lang, category: 'Media' }
  return <Reader key={unit.id} doc={{ story, unit }} embedded={props} />
}
