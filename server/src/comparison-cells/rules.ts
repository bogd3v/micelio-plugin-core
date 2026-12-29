/** The component of the `comparison` block, and the one of a cell of its rows. */
const BLOCK_COMPONENT = 'shared.comparison'
const CELL_COMPONENT = 'shared.comparison-cell'

/** The `value` of a cell whose meaning is its `text`. */
const TEXT_VALUE = 'text'

/** Where the row a save refuses is. */
interface RowPlace {
  /** The dynamic zone that holds the block. */
  zone: string
  /** The block's position in its zone, from 0. */
  position: number
  /** The `id` of the block in the catalogue. */
  block: 'comparison'
  /** The row's position in the block's `rows`, from 0. */
  row: number
}

/** A row of a `comparison` a save refuses, with where it is and why. */
export type ComparisonViolation =
  | (RowPlace & {
      /** The row has another number of cells than the block has columns. */
      reason: 'count'
      /** How many cells the row has. */
      cells: number
      /** How many columns the block has. */
      columns: number
    })
  | (RowPlace & {
      /** A cell whose `value` is `text` has no text. */
      reason: 'text'
      /** The cell's position in the row, from 0. */
      cell: number
    })

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])

/** Whether a cell says `text` and has none: its `text` is absent, `null` or blank. */
function lacksText(cell: unknown): boolean {
  if (!isRecord(cell) || cell.value !== TEXT_VALUE) return false
  const { text } = cell
  return text === undefined || text === null || (typeof text === 'string' && text.trim() === '')
}

/**
 * The first row of a `comparison` block whose number of cells is not the number of its columns, or
 * that has a `text` cell with no text.
 *
 * @remarks
 * A row holds one cell per column, in the order of the columns, and the meaning of a cell is text
 * (micelio-cms#457). A `cells` that is `null`, absent or not a list is a row of no cells, and absent
 * `columns` are no columns. A comparison with no rows is not checked, nor is a cell with no `value`:
 * Strapi asks for both when the page is published. Within a row the count goes first.
 *
 * @param zones - The dynamic zones of the save by attribute name, each a list of components.
 */
export function findComparisonViolation(
  zones: Readonly<Record<string, readonly unknown[]>>
): ComparisonViolation | null {
  for (const [zone, components] of Object.entries(zones)) {
    for (const [position, component] of components.entries()) {
      if (!isRecord(component) || component.__component !== BLOCK_COMPONENT) continue
      const columns = listOf(component.columns).length
      for (const [row, entry] of listOf(component.rows).entries()) {
        const place: RowPlace = { zone, position, block: 'comparison', row }
        const cells = isRecord(entry) ? listOf(entry.cells) : []
        if (cells.length !== columns) {
          return { ...place, reason: 'count', cells: cells.length, columns }
        }
        const cell = cells.findIndex(lacksText)
        if (cell !== -1) return { ...place, reason: 'text', cell }
      }
    }
  }
  return null
}

/**
 * What a page template keeps of a component, without the `value` of a `text` cell whose text it did
 * not keep: the page made from it would be refused. The cell stays, for the editor to choose its
 * value; any other component is returned as it is.
 */
export function withoutEmptyTextCell(
  component: string,
  kept: Record<string, unknown>
): Record<string, unknown> {
  if (component !== CELL_COMPONENT || !lacksText(kept)) return kept
  return Object.fromEntries(Object.entries(kept).filter(([name]) => name !== 'value'))
}
