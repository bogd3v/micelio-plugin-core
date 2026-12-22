import { errors } from '@strapi/utils'
import { LOGO_SVG_INVALID } from '../constants/blocks'
import type { LogoSvgRule, LogoSvgViolation } from './rules'

/** What each rule says of the image, for the message. */
const REASONS: Record<LogoSvgRule, string> = {
  script: 'has a <script> element',
  style: 'has a <style> element or a stylesheet',
  image: 'has an <image> element',
  foreignObject: 'has a <foreignObject> element',
  a: 'has an <a> element',
  externalUse: 'has a <use> of something outside the file',
  eventAttribute: 'has an event attribute',
  xlinkHref: 'has an xlink:href attribute',
  dataUrl: 'has a data: URL',
  id: 'has an id attribute',
  notSvg: 'does not parse as SVG',
  unreadable: 'could not be read',
}

/**
 * A save refused because the image of a logo, or of a badge of a feature grid, is an SVG that breaks
 * an element rule of ADR-0021, section 4.
 *
 * @remarks
 * Strapi answers it as a `ValidationError` (400) where the route has no middleware to say better;
 * the `site-scope` route middleware turns it into the problem detail `docs/api.md` describes.
 */
export class LogoSvgError extends errors.ValidationError {
  readonly violation: LogoSvgViolation

  constructor(violation: LogoSvgViolation) {
    const { zone, position, block, item, rule } = violation
    const image =
      block === 'feature-grid' ? `badge ${violation.badge} of item ${item}` : `logo ${item}`
    super(
      `The ${block} block at ${zone}.${position} has an SVG image in ${image} that is not allowed: it ${REASONS[rule]}`,
      { code: LOGO_SVG_INVALID, ...violation }
    )
    this.violation = violation
  }
}
