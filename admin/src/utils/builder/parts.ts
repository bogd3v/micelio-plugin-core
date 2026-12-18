// The single components of a block or an item that the panel edits (#401): a link
// (`section.link`), a hero's badge (`section.hero-badge`) and an image credit (`shared.image-credit`),
// all in `contract/block-parts.ts`.
import { fieldsOf, type BlockFields, type ComponentSchema, type TextField } from './fields'

/** A boolean of a part: a checkbox (`external` and `download` of a link). */
interface ToggleField {
  name: string
}

/** What the panel shows for a part: the fields of its component, its booleans and its defaults. */
export interface PartFields extends BlockFields {
  text: (TextField & {
    /** The pattern the value must match, from the component's schema (`url` of a link). */
    pattern?: string
  })[]
  toggles: ToggleField[]
  /** The default of each enumeration that declares one: a new part starts with them. */
  defaults: Record<string, string>
}

/** A link to a draft page, as the dry run of send to review answers it, on a block of the page. */
export interface LinkWarning {
  /** The builder's key of the block that holds the link. */
  key: string
  /** Where the link is in the block: `primaryLink`, or `items[1].link` for an item's. */
  field: string
  /** The address the link stores: `/pricing`. */
  path: string
  /** The title of the draft page it points to. */
  page: string
}

/** Where a link of a warning is: a part of the block, or a part of one of its items. */
export type LinkPlace =
  { kind: 'block'; part: string } | { kind: 'item'; field: string; index: number; part: string }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const ITEM_PART = /^([A-Za-z_]\w*)\[(\d+)\]\.([A-Za-z_]\w*)$/
const BLOCK_PART = /^[A-Za-z_]\w*$/

/**
 * Sorts the attributes of a part's component as {@link fieldsOf} sorts a block's, with every
 * enumeration offered (a part's options belong to its component, not to the block's contract), its
 * booleans, the pattern of each text field and the defaults of its enumerations.
 */
export function partFieldsOf(schema: ComponentSchema | undefined): PartFields {
  const attributes = schema?.attributes ?? {}
  const enums = Object.fromEntries(
    Object.entries(attributes).flatMap(([name, attribute]) =>
      attribute.type === 'enumeration' && attribute.enum ? [[name, attribute.enum]] : []
    )
  )
  const fields = fieldsOf(schema, enums)
  return {
    ...fields,
    options: fields.options.map((option) =>
      attributes[option.name]?.required === true ? { ...option, required: true as const } : option
    ),
    text: fields.text.map((field) => {
      const regex = attributes[field.name]?.regex
      return regex ? { ...field, pattern: regex } : field
    }),
    toggles: Object.entries(attributes)
      .filter(([, attribute]) => attribute.type === 'boolean')
      .map(([name]) => ({ name })),
    defaults: Object.fromEntries(
      Object.entries(attributes).flatMap(([name, attribute]) =>
        attribute.type === 'enumeration' && typeof attribute.default === 'string'
          ? [[name, attribute.default]]
          : []
      )
    ),
  }
}

/** The value of a part of a block or an item; `null` while it holds nothing. */
export function partOf(
  values: Record<string, unknown>,
  name: string
): Record<string, unknown> | null {
  const value = values[name]
  return isRecord(value) ? value : null
}

/**
 * The part with one of its fields changed, or `null` when the change would create a part that holds
 * nothing: an empty part is not saved until one of its fields has a value. A new part starts with
 * the defaults of its enumerations, as the Content Manager's form starts one.
 */
export function withPartValue(
  part: Record<string, unknown> | null,
  defaults: Record<string, string>,
  name: string,
  value: unknown
): Record<string, unknown> | null {
  if (part) return { ...part, [name]: value }
  if (value === null || value === undefined || value === '' || value === false) return null
  return { ...defaults, [name]: value }
}

/** Whether a part is a link: its component ends in `.link`, as the server reads it (`links.ts`). */
export function isLinkPart(component: string): boolean {
  return component.endsWith('.link')
}

/**
 * The address of a page of the site a link may store, `/<slug>`, or `undefined` for any other
 * `url` (a full address, `mailto:`, a path with more than one segment, a query or a fragment).
 */
export function pagePathOf(url: unknown): string | undefined {
  return typeof url === 'string' && /^\/[^/?#\s]+$/.test(url) ? url : undefined
}

/** Whether `url` matches the part's pattern; a field with no pattern takes any text. */
export function matchesPattern(url: string, pattern: string | undefined): boolean {
  if (!pattern) return true
  try {
    return new RegExp(pattern).test(url)
  } catch {
    // A pattern the browser cannot read is the server's to check: the save answers it.
    return true
  }
}

/** Where the link a warning names is: a part of the block or of one of its items. */
export function linkPlaceOf(field: string): LinkPlace | undefined {
  const item = ITEM_PART.exec(field)
  if (item) {
    const [, list = '', index = '0', part = ''] = item
    return { kind: 'item', field: list, index: Number(index), part }
  }
  return BLOCK_PART.test(field) ? { kind: 'block', part: field } : undefined
}

/** A link of a `linkToDraft` warning: the block's position in `zone` and the link's field. */
export interface DraftLink {
  zone: string
  position: number
  field: string
  path: string
  /** The draft page's title; empty when the warning does not give it. */
  page: string
}

/**
 * The links of one `linkToDraft` warning that sit in `zone`.
 *
 * @remarks
 * The server checks every dynamic zone of the page and names each link's zone; the builder edits one
 * (`ZONE`), so a link of another zone has no block of the builder to show, and a position counts
 * only in its own zone. Anything else than a `linkToDraft` warning gives no link.
 */
export function draftLinksOf(warning: unknown, zone: string): DraftLink[] {
  if (!isRecord(warning) || warning.code !== 'linkToDraft' || !Array.isArray(warning.blocks)) {
    return []
  }
  return warning.blocks.flatMap((link: unknown) => {
    if (!isRecord(link) || link.zone !== zone || typeof link.position !== 'number') return []
    const { field, path } = link
    const page = isRecord(link.page) && typeof link.page.title === 'string' ? link.page.title : ''
    return typeof field === 'string' && typeof path === 'string'
      ? [{ zone, position: link.position, field, path, page }]
      : []
  })
}

/**
 * The links of the `linkToDraft` warnings of a dry run that sit in `zone`, each on the block it
 * names.
 *
 * @remarks
 * The server names a block by its position in the zone it checked, the saved draft: the dry run
 * runs on a page with nothing left to save, so the position is the builder's at that moment, and
 * the warning keeps the block's key from then on. A link of another zone, or a position the page
 * does not have, is left out.
 *
 * @param warnings - The warnings of `POST /micelio/transitions`, each a problem detail.
 * @param blocks - The blocks of `zone`, in order, as the dry run ran.
 * @param zone - The dynamic zone the builder edits.
 */
export function linkWarningsOf(
  warnings: readonly unknown[],
  blocks: readonly { key: string }[],
  zone: string
): LinkWarning[] {
  return warnings.flatMap((warning) =>
    draftLinksOf(warning, zone).flatMap(({ position, field, path, page }) => {
      const block = blocks[position]
      return block ? [{ key: block.key, field, path, page }] : []
    })
  )
}
