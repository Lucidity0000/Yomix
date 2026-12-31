import { Sections } from '../sections'
import { Unit } from '../session'
import type { Lang, Match, State } from '../types'
import { partAt, type Caption } from './captions'

// A rendered run need not coincide with a progress boundary. In particular
// the first words in a cue may still belong to the previous five-minute unit.
export class ReadingSession {
  private sections = new Map<string, Sections>()
  private sentences = new Map<string, number>()
  private runs = new Map<string, Partial<Record<Lang, Unit>>>()
  getSection(id: string) {
    if (!this.sections.has(id)) this.sections.set(id, new Sections('', false))
    return this.sections.get(id)!
  }
  sentence(id: string) {
    if (!this.sentences.has(id)) this.sentences.set(id, this.sentences.size)
    return this.sentences.get(id)!
  }
  removeMark(id: string) {
    const undo = Array.from(this.sections.values(), (section) => section.remove(id))
    return () => undo.forEach((fn) => fn())
  }
  run(text: string, lang: Lang, id: string, section: string, caption?: Caption) {
    // Switching source language preserves both the shared sentence counter
    // and the highlights for each language. A text edit invalidates both.
    let variants = this.runs.get(id)
    if ((variants?.en ?? variants?.zh)?.text !== text) variants = {}
    const old = variants?.[lang]
    if (old) return old
    const progress = new RunProgress(this, id, section, caption)
    const unit = caption
      ? new CueUnit(text, lang, id, false, progress)
      : new Unit(text, lang, id, false, progress)
    this.runs.set(id, { ...variants, [lang]: unit })
    return unit
  }
}

class RunProgress extends Sections {
  private active: Sections
  constructor(
    private session: ReadingSession,
    private run: string,
    private group: string,
    private caption?: Caption,
  ) {
    super('', false)
    this.active = session.getSection(caption?.parts[0].unit ?? group)
  }
  override get count() {
    return this.active.count
  }
  override atLimit(m: Match, limit: number | null) {
    const unit = this.caption ? partAt(this.caption, m.start).unit : this.group
    return this.session.getSection(unit).atLimit(m, limit)
  }
  override explain(m: Match) {
    const part = this.caption && partAt(this.caption, m.start)
    this.active = this.session.getSection(part?.unit ?? this.group)
    return this.active.explain({
      ...m,
      sentence: this.session.sentence(part?.sentence ?? this.run + ':' + m.sentence),
    })
  }
  override remove(id: string) {
    return this.session.removeMark(id)
  }
}

class CueUnit extends Unit {
  override getMatches(s: State) {
    return super.getMatches(s).filter((m) => {
      const line = this.text.lastIndexOf('\n', m.start) + 1
      const label = this.text.slice(line).match(/^\s*(?:[-–—]\s*)?[^\n:：]{1,40}[:：]/)
      return !label || m.start >= line + label[0].length
    })
  }
}
