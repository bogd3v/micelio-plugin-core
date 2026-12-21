// The order of a list of pages read from several types (#401): pure, no Strapi import.

/**
 * The first `count` items of the merge of `lists`, each already in the database's order.
 *
 * @remarks
 * A k-way merge: it takes the smallest head by `compare` each time, the earlier list on a tie, and
 * never reorders a list. The first `n` items it gives depend only on the first `n` of each list, so
 * a list read with `limit: page * size` gives the same first `page * size` items whatever the
 * database's collation, and page `n + 1` starts where page `n` ended. Sorting the lists together
 * again would not: the database orders the slugs by its collation (PostgreSQL's ignores a hyphen),
 * and a page read further on could then repeat or skip an entry.
 */
export function mergeInOrder<T>(
  lists: readonly (readonly T[])[],
  compare: (a: T, b: T) => number,
  count: number
): T[] {
  const heads = lists.map(() => 0)
  const merged: T[] = []
  while (merged.length < count) {
    let best: { index: number; item: T } | undefined
    lists.forEach((list, index) => {
      const at = heads[index] ?? 0
      if (at >= list.length) return
      const item = list[at]
      if (item !== undefined && (best === undefined || compare(item, best.item) < 0)) {
        best = { index, item }
      }
    })
    if (best === undefined) break
    merged.push(best.item)
    heads[best.index] = (heads[best.index] ?? 0) + 1
  }
  return merged
}
