import { errors } from '@strapi/utils'
import { CHANGELOG_HEADING_INVALID, CHANGELOG_TAGS_INVALID } from '../constants/blocks'
import type { ChangelogHeadingViolation, ChangelogTagsViolation } from './rules'

/**
 * A save refused because the Markdown of an entry of a `changelog` block has a heading.
 *
 * @remarks
 * Strapi answers it as a `ValidationError` (400) where the route has no middleware to say better;
 * the `site-scope` route middleware turns it into the problem detail `docs/api.md` describes.
 */
export class ChangelogHeadingError extends errors.ValidationError {
  readonly violation: ChangelogHeadingViolation

  constructor(violation: ChangelogHeadingViolation) {
    const { zone, position, item, level, heading, line } = violation
    super(
      `The changelog block at ${zone}.${position} has the h${level} "${heading}" on line ${line} of the body of item ${item}; the body of an entry has no headings`,
      { code: CHANGELOG_HEADING_INVALID, ...violation }
    )
    this.violation = violation
  }
}

/**
 * A save refused because an entry of a `changelog` block names a tag twice.
 *
 * @remarks
 * It is answered as {@link ChangelogHeadingError} is.
 */
export class ChangelogTagsError extends errors.ValidationError {
  readonly violation: ChangelogTagsViolation

  constructor(violation: ChangelogTagsViolation) {
    const { zone, position, item, tag } = violation
    super(
      `The changelog block at ${zone}.${position} names the tag "${tag}" twice in item ${item}; an entry names each tag once`,
      { code: CHANGELOG_TAGS_INVALID, ...violation }
    )
    this.violation = violation
  }
}
