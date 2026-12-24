import { errors } from '@strapi/utils'
import { CALLOUT_HEADING_INVALID } from '../constants/blocks'
import type { CalloutHeadingViolation } from './rules'

/**
 * A save refused because the Markdown of a `callout` block has a heading.
 *
 * @remarks
 * Strapi answers it as a `ValidationError` (400) where the route has no middleware to say better;
 * the `site-scope` route middleware turns it into the problem detail `docs/api.md` describes.
 */
export class CalloutHeadingError extends errors.ValidationError {
  readonly violation: CalloutHeadingViolation

  constructor(violation: CalloutHeadingViolation) {
    const { zone, position, level, heading, line } = violation
    super(
      `The callout block at ${zone}.${position} has the h${level} "${heading}" on line ${line} of its body; a callout has no headings`,
      { code: CALLOUT_HEADING_INVALID, ...violation }
    )
    this.violation = violation
  }
}
