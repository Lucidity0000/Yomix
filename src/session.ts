import { recallOpportunities, rememberRejection, wasRejected } from './learning'
import type { Match, Lang, State } from './types'
import { lookup, rejectionKey, sample } from './engine'
import { change, notify } from './store'

export class Unit {
  private plan = ''
  private matches: Match[] = []
  revealed = new Set<number>()
  recall = new Set<number>()
  appeared = new Set<number>()
  hidden = new Set<string>()
  rejected = new Set<string>()
  explained = new Map<number, Set<string>>()
  studied = new Set<string>()
  constructor(
    readonly text: string,
    readonly lang: Lang,
    readonly id: string,
  ) {}

  get count() {
    return Array.from(this.explained.values()).filter((ids) => ids.size).length
  }
  getMatches(state: State) {
    if (state.paused || state.sites.reader?.status !== 'enabled') return []
    const { min, max, kinds, topics, density, register } = state.prefs
    const next = JSON.stringify([min, max, kinds, topics, density, register, state.wishlist, state.reverse])
    if (next !== this.plan) {
      this.plan = next
      this.matches = sample(this.text, this.lang, state.prefs, state, {
        seed: this.id,
        rejected: this.rejected,
      })
      this.recall = recallOpportunities(this.matches, state, this.id)
    }
    // A new override also wins against an already sampled result. Restoring
    // from Settings only affects later matches, never the current paragraph.
    return this.matches.filter((m) => {
      const key = rejectionKey(m)
      if (state.easy[m.entry.id]) this.hidden.add(key)
      return !wasRejected(this.text, m, this.lang) && !this.rejected.has(key) && !this.hidden.has(key)
    })
  }
  reject(m: Match) {
    rememberRejection(this.text, m, this.lang)
    this.rejected.add(rejectionKey(m))
  }
  explain(m: Match) {
    const id = m.entry.id
    const ids = this.explained.get(m.sentence) ?? new Set<string>()
    ids.add(id)
    this.explained.set(m.sentence, ids)
    const first = !this.studied.has(id)
    this.studied.add(id)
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
        const contributions = Array.from(this.explained.values()).filter((set) => set.delete(id))
        suppressed.forEach((x) => this.hidden.add(rejectionKey(x)))
        notify(base + ' marked Too easy', () => {
          void change(
            (s) => {
              const easy = { ...s.easy }
              if (easy[id]?.date === date) delete easy[id]
              return { easy }
            },
            () => {
              contributions.forEach((set) => set.add(id))
              suppressed.forEach((x) => this.hidden.delete(rejectionKey(x)))
            },
          )
        })
      },
    )
  }
}
