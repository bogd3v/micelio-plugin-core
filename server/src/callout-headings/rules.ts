import { BLOCKS, type Block } from '../../../contract/blocks'
import { headingsOf } from '../prose-headings/rules'

/** The `id` of the catalogue's callout, and the field its Markdown is stored in. */
const CALLOUT_BLOCK = 'callout'
const BODY_FIELD = 'body'

// A line that can be the text of a setext heading. Wider than the one of `prose`: it may start with
// inline markup or a digit (`**Careful**`, `2 things`). It is no list item, quote, table row, HTML,
// fence, ATX heading, underline or thematic break.
const PARAGRAPH =
  /^ {0,3}(?![-*+](?:[ \t]|$)|\d{1,9}[.)](?:[ \t]|$)|[>|<]|`{3}|~{3}|#{1,6}(?:[ \t]|$)|=+[ \t]*$|([-*_])[ \t]*(?:\1[ \t]*){2,}$)\S/

/** A heading in the body of a callout, with where it is. */
export interface CalloutHeadingViolation {
  /** The dynamic zone that holds the block. */
  zone: string
  /** The block's position in its zone, from 0. */
  position: number
  /** The `id` of the block in the catalogue: `callout`. */
  block: string
  /** The heading's level, 1 to 6. */
  level: number
  /** The heading's text. */
  heading: string
  /** Its line in the body, from 1. */
  line: number
}

/**
 * The first heading of a Markdown body that takes none (a callout's, a tab's), or `null`.
 *
 * @remarks
 * A heading is what `headingsOf` reads: ATX or setext, outside a fenced code block. The text of a
 * setext one may also start with inline markup or a digit, which the check of `prose` leaves out. An
 * absent, `null` or empty body has none.
 *
 * @param body - The body as written in the save.
 */
export function firstHeadingIn(
  body: unknown
): Pick<CalloutHeadingViolation, 'level' | 'heading' | 'line'> | null {
  const [first] = typeof body === 'string' ? headingsOf(body, PARAGRAPH) : []
  return first ? { level: first.level, heading: first.text, line: first.line } : null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The first heading in the body of a `callout` block of a save: a callout sits inside the text of a
 * page and opens no section of it, so its Markdown takes no heading of any level.
 *
 * @remarks
 * {@link firstHeadingIn} says what a heading is. The zones are looked at in the order of `zones`.
 *
 * @param zones - The dynamic zones of the save by attribute name, each a list of components.
 * @param blocks - The catalogue to check against.
 */
export function findCalloutHeadingViolation(
  zones: Readonly<Record<string, readonly unknown[]>>,
  blocks: readonly Block[] = BLOCKS
): CalloutHeadingViolation | null {
  const callout = blocks.find((block) => block.id === CALLOUT_BLOCK)
  if (!callout) return null
  for (const [zone, components] of Object.entries(zones)) {
    for (const [position, component] of components.entries()) {
      if (!isRecord(component) || component.__component !== callout.schema.component) continue
      const first = firstHeadingIn(component[BODY_FIELD])
      if (first) return { zone, position, block: callout.id, ...first }
    }
  }
  return null
}
