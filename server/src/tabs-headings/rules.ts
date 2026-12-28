import { BLOCKS, type Block } from '../../../contract/blocks'
import { firstHeadingIn, type CalloutHeadingViolation } from '../callout-headings/rules'

/** The `id` of the catalogue's tabs, the field of its tabs and the field a tab's Markdown is stored in. */
const TABS_BLOCK = 'tabs'
const ITEMS_FIELD = 'items'
const BODY_FIELD = 'body'

/** A heading in the body of a tab, with where it is; its `line` is the one in that tab's body. */
export interface TabsHeadingViolation extends CalloutHeadingViolation {
  /** The `id` of the block in the catalogue: `tabs`. */
  block: string
  /** The tab's position in the block's `items`, from 0. */
  item: number
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The first heading in the body of a tab of a `tabs` block of a save: a tab's `label` is the heading
 * of its panel, so its Markdown takes no heading of any level.
 *
 * @remarks
 * `firstHeadingIn` says what a heading is, as for a callout. The zones are looked at in the order of
 * `zones`, and the tabs of a block in their own.
 *
 * @param zones - The dynamic zones of the save by attribute name, each a list of components.
 * @param blocks - The catalogue to check against.
 */
export function findTabsHeadingViolation(
  zones: Readonly<Record<string, readonly unknown[]>>,
  blocks: readonly Block[] = BLOCKS
): TabsHeadingViolation | null {
  const tabs = blocks.find((block) => block.id === TABS_BLOCK)
  if (!tabs) return null
  for (const [zone, components] of Object.entries(zones)) {
    for (const [position, component] of components.entries()) {
      if (!isRecord(component) || component.__component !== tabs.schema.component) continue
      const items = component[ITEMS_FIELD]
      if (!Array.isArray(items)) continue
      for (const [item, tab] of items.entries()) {
        const first = isRecord(tab) ? firstHeadingIn(tab[BODY_FIELD]) : null
        if (first) return { zone, position, block: tabs.id, item, ...first }
      }
    }
  }
  return null
}
