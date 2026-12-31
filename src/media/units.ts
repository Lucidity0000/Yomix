import { Sections } from '../sections'
import { Unit, type UnitSnapshot } from '../session'
import { fingerprint } from '../learning'
import type { Lang, Match, State } from '../types'
import { partAt, type Caption } from './captions'

type Variants<T> = Partial<Record<Lang, T>>

// A rendered run need not coincide with a progress boundary. In particular
// the first words in a cue may still belong to the previous five-minute unit.
export class ReadingSession {
  private sections = new Map<string, Sections>()
  private sentences = new Map<string, number>()
  private runs = new Map<string, Variants<Unit>>()
  private remembered = new Map<string, { revision: string; marks: Variants<UnitSnapshot> }>()
  private recentPlan = ''
  private save(unit: Unit) {
    const saved = unit.snapshot()
    if (saved) {
      // Many thousands of cues normally share one set of preferences.
      if (this.recentPlan === saved.plan) saved.plan = this.recentPlan
      else this.recentPlan = saved.plan
    }
    return saved
  }
  // A track can contain 50,000 cues but only 16 can be visible at once.
  // Do not retain text or per-page observers for the whole file.
  private trim() {
    if (this.runs.size <= 64) return
    const [id, variants] = this.runs.entries().next().value!
    this.runs.delete(id)
    const previous = this.remembered.get(id)
    const en = variants.en ? this.save(variants.en) : previous?.marks.en
    const zh = variants.zh ? this.save(variants.zh) : previous?.marks.zh
    if (en || zh)
      this.remembered.set(id, {
        revision: fingerprint((variants.en ?? variants.zh)!.text),
        marks: { en, zh },
      })
    else this.remembered.delete(id)
  }
  forgetRun(id: string) {
    this.runs.delete(id)
    this.remembered.delete(id)
  }
  count(id: string) {
    return this.sections.get(id)?.count ?? 0
  }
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
    if (variants && (variants.en ?? variants.zh)!.text !== text) {
      this.forgetRun(id)
      variants = undefined
    }
    // Refresh recency even when switching between source languages.
    this.runs.delete(id)
    const old = variants?.[lang]
    if (old) {
      this.runs.set(id, variants!)
      return old
    }
    const progress = new RunProgress(this, id, section, caption)
    const unit = caption
      ? new CueUnit(text, lang, id, false, progress)
      : new Unit(text, lang, id, false, progress)
    const previous = this.remembered.get(id)
    if (previous) {
      if (previous.revision !== fingerprint(text)) this.remembered.delete(id)
      else {
        const saved = previous.marks[lang]
        if (saved) unit.restore(saved)
        delete previous.marks[lang]
        if (!previous.marks.en && !previous.marks.zh) this.remembered.delete(id)
      }
    }
    this.runs.set(id, { ...variants, [lang]: unit })
    this.trim()
    return unit
  }
}

class RunProgress extends Sections {
  private active: string
  constructor(
    private session: ReadingSession,
    private run: string,
    private group: string,
    private caption?: Caption,
  ) {
    super('', false)
    this.active = caption?.parts[0].unit ?? group
  }
  override get count() {
    return this.session.count(this.active)
  }
  override atLimit(m: Match, limit: number | null) {
    const unit = this.caption ? partAt(this.caption, m.start).unit : this.group
    return limit !== null && this.session.count(unit) >= limit
  }
  override explain(m: Match) {
    const part = this.caption && partAt(this.caption, m.start)
    this.active = part?.unit ?? this.group
    return this.session.getSection(this.active).explain({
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
