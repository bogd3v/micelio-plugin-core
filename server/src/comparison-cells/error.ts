import { errors } from '@strapi/utils'
import { COMPARISON_CELLS_INVALID } from '../constants/blocks'
import type { ComparisonViolation } from './rules'

/**
 * A save refused because a row of a `comparison` block has another number of cells than its columns,
 * or a `text` cell with no text.
 *
 * @remarks
 * Strapi answers it as a `ValidationError` (400) where the route has no middleware to say better;
 * the `site-scope` route middleware turns it into the problem detail `docs/api.md` describes.
 */
export class ComparisonCellsError extends errors.ValidationError {
  readonly violation: ComparisonViolation

  constructor(violation: ComparisonViolation) {
    const { zone, position, row } = violation
    super(
      `The comparison block at ${zone}.${position} has ` +
        (violation.reason === 'count'
          ? `${violation.cells} cells in row ${row}, which is not its ${violation.columns} columns`
          : `no text in cell ${violation.cell} of row ${row}, whose value is text`),
      { code: COMPARISON_CELLS_INVALID, ...violation }
    )
    this.violation = violation
  }
}
