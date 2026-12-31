import { Immersion, type FullSentence, type Frequency } from '../src/immersion'
import type { Lang, Match, State } from '../src/types'
import { control, el } from './cards'

// A site can host many unrelated posts. This opt-in belongs to one selected
// passage and stays in memory with its original mixed choices.
export class SelectionImmersion {
  readonly mode: Immersion
  readonly appeared = new Set<number>()
  private plans: FullSentence[] = []

  constructor(
    text: string,
    readonly language: Lang,
  ) {
    this.mode = new Immersion(text, language)
  }

  choose(state: State, mixed: Match[], rejected: Set<string>, atLimit: () => boolean) {
    this.plans = this.mode.eligible(state, rejected)
    return this.mode.apply(mixed, this.plans, { atLimit }, this.appeared, state.prefs.limit)
  }

  controls(panel: HTMLElement, refresh: () => void) {
    const { mode } = this
    if (!this.plans.length && !mode.frequency && mode.trial === undefined) return
    const label = el('label', 'immersion', 'Immersion')
    const select = el('select')
    if (mode.trial !== undefined) select.add(new Option('One sentence', 'trial', true, true))
    for (const rate of [0, 10, 25, 50] as const) {
      const name = rate === 0 ? 'Mixed' : 'Occasional sentences · ' + rate + '%'
      select.add(new Option(name, String(rate), false, mode.trial === undefined && mode.frequency === rate))
    }
    select.onchange = () => {
      mode.setFrequency(Number(select.value) as Frequency)
      refresh()
    }
    label.append(select)
    panel.append(label)
  }

  action(tools: HTMLElement, match: Match, isAvailable: (m: Match) => boolean, refresh: () => void) {
    const { mode } = this
    const plan = this.plans.find((m) => m.sentence === match.sentence)
    if (!plan || (!match.full && !isAvailable(plan))) return
    tools.append(
      control(match.full ? 'Return to mixed' : 'Try this sentence', () => {
        if (match.full) mode.setFrequency(0)
        else {
          if (!isAvailable(plan)) return
          mode.setFrequency(0)
          mode.trial = plan.start
        }
        refresh()
      }),
    )
  }

  // Mark unchosen sentences as they enter the viewport, even when density
  // leaves them with no word token. Changing frequency affects future lines.
  track(body: HTMLElement, text: string, matches: Match[]) {
    const chosen = new Set(matches.filter((m) => m.full).map((m) => m.start))
    const remaining = this.mode.frequency ? this.plans.filter((m) => !chosen.has(m.start)) : []
    const markers = new Map<HTMLSpanElement, number>()
    let index = 0
    const plain = (from: number, end: number) => {
      while (index < remaining.length && remaining[index].start <= end) {
        const { start } = remaining[index++]
        if (start < from) continue
        const anchor = el('span', 'boundary')
        body.append(text.slice(from, start), anchor)
        markers.set(anchor, start)
        from = start
      }
      body.append(text.slice(from, end))
    }
    const advance = (view: DOMRect) => {
      for (const [node, start] of markers) {
        const rect = node.getBoundingClientRect()
        if (rect.bottom < view.top || rect.top > view.bottom) continue
        this.mode.visit(start, false)
        markers.delete(node)
      }
    }
    return { plain, advance }
  }
}
