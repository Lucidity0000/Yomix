import type { HistoryItem } from './types'

const day = 86_400_000

/** Each call represents a qualifying explanation, never an impression or reveal. */
export function lookup(previous: HistoryItem | undefined, newPost: boolean, now = Date.now()): HistoryItem {
  const posts = previous ? previous.posts + Number(newPost) : 1
  const days = posts === 1 ? 1 : posts === 2 ? 3 : 7
  // Reopening the same item cannot postpone a review.
  const due = previous && !newPost ? previous.due : now + days * day
  return { ...previous, count: (previous?.count ?? 0) + 1, posts, last: now, due }
}
