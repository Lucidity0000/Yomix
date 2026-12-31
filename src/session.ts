import { Immersion } from './immersion'
import { passageCorrections, recallOpportunities, rememberRejection } from './learning'
import type { Match, Lang, State } from './types'
import { candidates, lookup, rejectionKey, sampleCandidates, wishlistKey } from './engine'
import { change, notify } from './store'

import { Sections } from './sections'

// Most subtitle cues have just one highlighted span. Avoid retaining a
// separate array for each one, including when the first word starts at 0.
type Offsets = number | number[]
function offsets(values: Set<number>): Offsets | undefined {
  return values.size > 1 ? [...values] : values.values().next().value
}
function restoreOffsets(target: Set<number>, saved?: Offsets) {
  target.clear()
  if (typeof saved === 'number') target.add(saved)
  else if (saved) for (const offset of saved) target.add(offset)
}

// A media passage can leave the working set and return after history or
// review dates change. Keep the exact selection without retaining its text,
// progress controller, immersion plans or sets for untouched actions.
export type UnitSnapshot = {
  plan: string
  selected: Match | Match[]
  recall?: Offsets
  appeared?: Offsets
  revealed?: Offsets
  rejected?: Set<string>
  hidden?: Set<string>
}

export class Unit {
  private plan = ''
  private matches: Match[] = []
  revealed = new Set<number>()
  recall = new Set<number>()
  appeared = new Set<number>()
  hidden = new Set<string>()
  rejected = new Set<string>()
  readonly sections: Sections
  readonly immersion: Immersion
  private readonly corrected: ReturnType<typeof passageCorrections>
  constructor(
    readonly text: string,
    readonly lang: Lang,
    readonly id: string,
    article = false,
    sections?: Sections,
  ) {
    this.corrected = passageCorrections(text, lang)
    this.immersion = new Immersion(text, lang, this.corrected)
    this.sections = sections ?? new Sections(text, article)
  }
  get count() {
    return this.sections.count
  }
  snapshot(): UnitSnapshot | undefined {
    if (!this.appeared.size && !this.revealed.size && !this.rejected.size && !this.hidden.size) return
    return {
      plan: this.plan,
      selected: this.matches.length === 1 ? this.matches[0] : this.matches.slice(),
      recall: offsets(this.recall),
      appeared: offsets(this.appeared),
      revealed: offsets(this.revealed),
      rejected: this.rejected.size ? this.rejected : undefined,
      // A pending Too easy undo can still remove the hidden mark.
      hidden: this.hidden.size ? this.hidden : undefined,
    }
  }
  restore(saved: UnitSnapshot) {
    this.plan = saved.plan
    this.matches = Array.isArray(saved.selected) ? saved.selected : [saved.selected]
    restoreOffsets(this.recall, saved.recall)
    restoreOffsets(this.appeared, saved.appeared)
    restoreOffsets(this.revealed, saved.revealed)
    if (saved.hidden) this.hidden = saved.hidden
    if (saved.rejected) this.rejected = saved.rejected
  }
  getMatches(state: State, contextual = false, prepareSentences = false) {
    if (state.paused || state.sites.reader?.status !== 'enabled') return []
    const { min, max, kinds, topics, density, register } = state.prefs
    const next = JSON.stringify([
      min,
      max,
      kinds,
      topics,
      density,
      register,
      wishlistKey(state.wishlist),
      state.reverse,
      contextual,
    ])
    if (next !== this.plan) {
      this.plan = next
      const options = { seed: this.id, contextual, rejected: this.rejected }
      const pool = candidates(this.text, this.lang, state.prefs, state, options)
      this.matches = sampleCandidates(pool, this.text, state.prefs, state, options)
      // Sentence trials use ordinary matching, before local suppressions.
      // Share the scan only when the two sets of rules agree.
      if (prepareSentences && !contextual && !this.rejected.size && !Object.keys(state.easy).length)
        this.immersion.prepare(state, pool)
      this.recall = recallOpportunities(this.matches, state, this.id)
    }
    // A new override also wins against an already sampled result. Restoring
    // from Settings only affects later matches, never the current paragraph.
    return this.matches.filter((m) => {
      if (!state.easy[m.entry.id] && !this.rejected.size && !this.hidden.size) return !this.corrected(m)
      const key = rejectionKey(m)
      if (state.easy[m.entry.id]) this.hidden.add(key)
      return !this.rejected.has(key) && !this.hidden.has(key) && !this.corrected(m)
    })
  }
  resolve(m: Match, entry: Match['entry']) {
    if (m.entry === entry) return true
    const alternatives = m.alternatives
    if (!alternatives) return false
    const at = alternatives.indexOf(entry)
    if (at < 0) return false
    const replacement = { ...m, entry }
    const key = rejectionKey(replacement)
    if (this.rejected.has(key) || this.hidden.has(key) || this.corrected(replacement)) return false
    // Recall prompts are tied to the original sense.
    this.recall.delete(m.start)
    // After switching models or clearing checks, the original sense must
    // still be eligible for exact verification on the same passage.
    alternatives[at] = m.entry
    m.entry = entry
    return true
  }
  reject(m: Match) {
    rememberRejection(this.text, m, this.lang)
    this.rejected.add(rejectionKey(m))
  }
  explain(m: Match) {
    const id = m.entry.id
    const first = this.sections.explain(m)
    void change((s) => ({ history: { ...s.history, [id]: lookup(s.history[id], first) } }))
  }
  master(m: Match) {
    const { id, ja, base } = m.entry
    // Chrome can notify subscribers before the write promise resolves.
    // Capture visibility before any subscriber can hide the occurrences.
    const suppressed = this.matches.filter((x) => x.entry.id === id && !this.hidden.has(rejectionKey(x)))
    const date = Date.now()
    void change(
      (s) => ({ easy: { ...s.easy, [id]: s.easy[id] ?? { date, ja } } }),
      () => {
        const recover = this.sections.remove(id)
        suppressed.forEach((x) => this.hidden.add(rejectionKey(x)))
        notify(base + ' marked Too easy', () => {
          void change(
            (s) => {
              const easy = { ...s.easy }
              if (easy[id]?.date === date) delete easy[id]
              return { easy }
            },
            () => {
              recover()
              this.immersion.restore(rejectionKey(m), id, date)
              suppressed.forEach((x) => this.hidden.delete(rejectionKey(x)))
            },
          )
        })
      },
    )
  }
}
