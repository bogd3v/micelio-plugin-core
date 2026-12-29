import { describe, expect, it } from 'vitest'
import { findComparisonViolation } from '../server/src/comparison-cells/rules'

describe('findComparisonViolation', () => {
  const yes = { value: 'yes' }
  const comparison = (...rows: unknown[]) => ({
    __component: 'shared.comparison',
    columns: [{ label: 'Cloud' }, { label: 'Your server' }],
    rows: rows.map((cells) => ({ feature: 'Backups', cells })),
  })
  const inBlocks = (...blocks: unknown[]) => findComparisonViolation({ blocks })

  it('finds the first row with another number of cells across zones and blocks', () => {
    expect(
      findComparisonViolation({
        sections: [comparison([yes, yes])],
        blocks: [{ __component: 'shared.quote' }, comparison([yes, yes], [yes])],
      })
    ).toEqual({
      zone: 'blocks',
      position: 1,
      block: 'comparison',
      row: 1,
      reason: 'count',
      cells: 1,
      columns: 2,
    })
  })

  it('reads a cells that is no list, or a row that is no object, as no cells', () => {
    for (const cells of [null, undefined, 'yes', []]) {
      expect(inBlocks(comparison(cells))).toMatchObject({ reason: 'count', cells: 0, columns: 2 })
    }
    expect(inBlocks({ ...comparison(), rows: [null] })).toMatchObject({ row: 0, cells: 0 })
    expect(inBlocks({ ...comparison([yes]), columns: null })).toMatchObject({ columns: 0 })
  })

  it('finds a text cell whose text is absent, null or blank, and names the cell', () => {
    for (const text of [undefined, null, '', ' \n\t']) {
      expect(inBlocks(comparison([yes, yes], [yes, { value: 'text', text }]))).toEqual({
        zone: 'blocks',
        position: 0,
        block: 'comparison',
        row: 1,
        reason: 'text',
        cell: 1,
      })
    }
  })

  it('names the earlier row, and the count before the text in one row', () => {
    const empty = { value: 'text' }
    expect(inBlocks(comparison([empty, yes], [yes]))).toMatchObject({ row: 0, reason: 'text' })
    expect(inBlocks(comparison([empty]))).toMatchObject({ row: 0, reason: 'count' })
  })

  it('accepts one cell per column, and leaves the text of the other values and other blocks alone', () => {
    expect(
      inBlocks(
        comparison(
          [yes, { value: 'text', text: 'Daily' }],
          [
            { value: 'no', text: '' },
            { value: 'partial', text: null },
          ],
          [null, { value: null }]
        ),
        comparison(),
        { __component: 'shared.comparison' },
        { __component: 'shared.table', columns: [{}], rows: [{ cells: [{ value: 'text' }] }] },
        null,
        'text'
      )
    ).toBeNull()
  })
})
