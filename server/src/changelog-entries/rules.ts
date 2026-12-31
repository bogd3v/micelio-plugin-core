import { BLOCKS, type Block } from '../../../contract/blocks'
import { firstHeadingIn, type CalloutHeadingViolation } from '../callout-headings/rules'

/** The `id` of the catalogue's changelog, the field of its entries and the fields of one that are checked. */
const CHANGELOG_BLOCK = 'changelog'
const ENTRIES_FIELD = 'entries'
const BODY_FIELD = 'body'
const TAGS_FIELD = 'tags'

/** An entry of a `changelog` block, by where it is. */
interface EntryPlace {
  /** The dynamic zone that holds the block. */
  zone: string
  /** The block's position in its zone, from 0. */
  position: number
  /** The `id` of the block in the catalogue: `changelog`. */
  block: string
  /** The entry's position in the block's `entries`, from 0. */
  item: number
}

/** A heading in the notes of an entry, with where it is; its `line` is the one in that entry's body. */
export type ChangelogHeadingViolation = EntryPlace &
  Pick<CalloutHeadingViolation, 'level' | 'heading' | 'line'>

/** A tag an entry names more than once, with where it is. */
export interface ChangelogTagsViolation extends EntryPlace {
  /** The repeated tag, a `value` of `shared.changelog-tag`. */
  tag: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** What `check` finds in the first entry it refuses, with that entry's place, or `null`. */
function firstInEntries<Found extends object>(
  zones: Readonly<Record<string, readonly unknown[]>>,
  blocks: readonly Block[],
  check: (entry: Record<string, unknown>) => Found | null
): (EntryPlace & Found) | null {
  const changelog = blocks.find((block) => block.id === CHANGELOG_BLOCK)
  if (!changelog) return null
  for (const [zone, components] of Object.entries(zones)) {
    for (const [position, component] of components.entries()) {
      if (!isRecord(component) || component.__component !== changelog.schema.component) continue
      const entries = component[ENTRIES_FIELD]
      if (!Array.isArray(entries)) continue
      for (const [item, entry] of entries.entries()) {
        const found = isRecord(entry) ? check(entry) : null
        if (found) return { zone, position, block: changelog.id, item, ...found }
      }
    }
  }
  return null
}

/** The first tag a list of tag rows names again, or `null`; a row with no `value` names none. */
function repeatedTagIn(tags: unknown): string | null {
  if (!Array.isArray(tags)) return null
  const seen = new Set<string>()
  for (const row of tags) {
    const value = isRecord(row) ? row.value : null
    if (typeof value !== 'string' || !value) continue
    if (seen.has(value)) return value
    seen.add(value)
  }
  return null
}

/**
 * The first heading in the body of an entry of a `changelog` block of a save: the notes belong to
 * their entry and open no section of the page, so their Markdown takes no heading of any level.
 *
 * @remarks
 * `firstHeadingIn` says what a heading is, as for a callout. The zones are looked at in the order of
 * `zones`, and the entries of a block in their own.
 *
 * @param zones - The dynamic zones of the save by attribute name, each a list of components.
 * @param blocks - The catalogue to check against.
 */
export function findChangelogHeadingViolation(
  zones: Readonly<Record<string, readonly unknown[]>>,
  blocks: readonly Block[] = BLOCKS
): ChangelogHeadingViolation | null {
  return firstInEntries(zones, blocks, (entry) => firstHeadingIn(entry[BODY_FIELD]))
}

/**
 * The first tag that an entry of a `changelog` block of a save names twice.
 *
 * @remarks
 * Two entries may name the same tag. A tag row with no `value` yet, as a draft may hold, is not a
 * repeat. The zones and the entries are looked at in their order.
 *
 * @param zones - The dynamic zones of the save by attribute name, each a list of components.
 * @param blocks - The catalogue to check against.
 */
export function findChangelogTagsViolation(
  zones: Readonly<Record<string, readonly unknown[]>>,
  blocks: readonly Block[] = BLOCKS
): ChangelogTagsViolation | null {
  return firstInEntries(zones, blocks, (entry) => {
    const tag = repeatedTagIn(entry[TAGS_FIELD])
    return tag === null ? null : { tag }
  })
}
