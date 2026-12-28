import { errors } from '@strapi/utils'
import { TABS_HEADING_INVALID } from '../constants/blocks'
import type { TabsHeadingViolation } from './rules'

/**
 * A save refused because the Markdown of a tab of a `tabs` block has a heading.
 *
 * @remarks
 * Strapi answers it as a `ValidationError` (400) where the route has no middleware to say better;
 * the `site-scope` route middleware turns it into the problem detail `docs/api.md` describes.
 */
export class TabsHeadingError extends errors.ValidationError {
  readonly violation: TabsHeadingViolation

  constructor(violation: TabsHeadingViolation) {
    const { zone, position, item, level, heading, line } = violation
    super(
      `The tabs block at ${zone}.${position} has the h${level} "${heading}" on line ${line} of the body of item ${item}; the body of a tab has no headings`,
      { code: TABS_HEADING_INVALID, ...violation }
    )
    this.violation = violation
  }
}
