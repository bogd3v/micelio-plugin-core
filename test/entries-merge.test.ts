import { describe, expect, it } from 'vitest'
import { mergeInOrder } from '../server/src/entries/merge'

// `mergeInOrder` (#401): the pages of several types, each list in the database's order.
describe('the merge of the pages of several page types', () => {
  // As PostgreSQL's `en_US.UTF-8` collation orders slugs: it ignores a hyphen at the first level, so
  // `a-c` sorts between `ab` and `ad`, where JavaScript's `<` puts every `a-` before `ab`.
  const collation = (a: string, b: string): number =>
    a.replaceAll('-', '').localeCompare(b.replaceAll('-', '')) || a.localeCompare(b)
  const byPath = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
  const handouts = ['a-a', 'ab', 'a-c', 'ad', 'a-e', 'af', 'a-g', 'ah'].sort(collation)
  const leaflets = ['aa', 'a-b', 'ac', 'a-d', 'ae', 'a-f', 'ag', 'a-h'].sort(collation)

  it('gives every page once across the pages it is read in, whatever the collation', () => {
    const size = 3
    // Each page reads the first `page * size` of each list, as `readPages` does.
    const pageOf = (page: number) =>
      mergeInOrder(
        [handouts.slice(0, page * size), leaflets.slice(0, page * size)],
        byPath,
        page * size
      ).slice((page - 1) * size)
    const read = [1, 2, 3, 4, 5, 6].flatMap(pageOf)
    expect(read).toHaveLength(handouts.length + leaflets.length)
    expect(new Set(read).size).toBe(read.length)
    // Never reorders a list: each type's pages keep the database's order.
    expect(read.filter((slug) => handouts.includes(slug))).toEqual(handouts)
    expect(read.filter((slug) => leaflets.includes(slug))).toEqual(leaflets)
  })

  it('takes the earlier list on a tie and stops when the lists run out', () => {
    expect(
      mergeInOrder(
        [
          ['b', 'c'],
          ['b', 'a'],
        ],
        byPath,
        10
      )
    ).toEqual(['b', 'b', 'a', 'c'])
    expect(mergeInOrder([['a'], []], byPath, 0)).toEqual([])
  })
})
