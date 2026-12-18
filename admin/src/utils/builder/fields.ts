import { ICON_FIELD } from '../icons'

/** An attribute of a component as the Content Manager's API describes it (`/content-manager/components`). */
interface ComponentAttribute {
  type: string
  required?: boolean
  repeatable?: boolean
  component?: string
  enum?: string[]
  default?: string
  /** A media attribute: one file or several. */
  multiple?: boolean
  /** A media attribute: `images`, `videos`, `audios` and `files`; empty for any. */
  allowedTypes?: string[]
  /** A custom field: the UID of the field (`plugin::micelio.icon`). */
  customField?: string
  /** A relation attribute: the UID of the content type it points at. */
  target?: string
  /** A string attribute: the pattern its value must match (`url` of `section.link`). */
  regex?: string
}

/** A component's schema, reduced to what the panel reads. */
export interface ComponentSchema {
  uid: string
  attributes: Record<string, ComponentAttribute>
}

/** A text field of the panel. */
export interface TextField {
  name: string
  /** `text` and `richtext` take a textarea. */
  multiline: boolean
  required: boolean
  /** A `richtext` field: Markdown, edited with the toolbar. Absent for every other text. */
  isMarkdown?: true
}

/** A presentation option of the panel: an enumeration of the host's component the contract exposes. */
interface OptionField {
  name: string
  /** The values the editor may pick: the contract's, as the site merges them, that the host stores. */
  values: string[]
  /**
   * An enumeration of a part that requires a value (`license` of an image credit): set by
   * `partFieldsOf` only, since a block's options always hold one.
   */
  required?: true
}

/** A repeatable component of the block: its items open one level down. */
interface ItemsField {
  name: string
  component: string
  required: boolean
}

/** A media attribute of the panel: the file or files of a block or an item. */
export interface MediaField {
  name: string
  multiple: boolean
  /** What the Media Library dialog offers; empty offers every file. */
  allowedTypes: string[]
  required: boolean
}

/** A field `micelio.icon` of the panel: the picker edits it. */
export interface IconField {
  name: string
  required: boolean
}

/** A relation of the panel: one entry of a site-scoped type, chosen in a select. */
export interface RelationField {
  name: string
  /** The UID of the type the relation points at. */
  target: string
}

/**
 * A single (non-repeatable) component of a block or an item, such as a link or a badge: its fields
 * show in a titled group of the panel (`PartInputs`).
 */
export interface PartField {
  name: string
  component: string
}

/** What the panel shows for a block. */
export interface BlockFields {
  options: OptionField[]
  text: TextField[]
  /** The media attributes; absent for a component that has none. */
  media?: MediaField[]
  /** The fields `micelio.icon`; absent for a component that has none. */
  icons?: IconField[]
  /** The relations; absent for a component that has none. */
  relations?: RelationField[]
  /** The single components, `group` left out; absent for a component that has none. */
  parts?: PartField[]
  items: ItemsField[]
}

/** A file as the Content Manager populates it: the part of it the panel reads or shows. */
export interface MediaFile {
  id: number
  name?: string
  url?: string
  mime?: string
  /** In kilobytes, as the Media Library stores it. */
  size?: number
  /** `null` until someone writes one; the empty string is a file marked decorative. */
  alternativeText?: string | null
  formats?: { thumbnail?: { url?: string } } | null
}

const TEXT_TYPES = new Set(['string', 'text', 'richtext'])

const isRow = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The instance ids of a block and of an item (ADR-0018, section 1): the server writes them, editors never see them. */
const HIDDEN_FIELDS: ReadonlySet<string> = new Set(['blockId', 'itemId'])

/** The group key of a page section (ADR-0022, section 2): #202 edits it, not the panel's parts. */
const GROUP_FIELD = 'group'

/**
 * Sorts the attributes of a component into what the panel edits: options, text, media, icons,
 * relations, parts and items.
 *
 * @remarks
 * An option is an enumeration the block's contract exposes (`exposed`, with the values the site
 * allows); an enumeration the contract does not expose is left alone, as is every attribute the
 * panel does not edit, the `blockId` and `itemId` instance ids among them. A relation is kept with
 * its target, a part (a single component) with its component, except the `group` key. The panel
 * shows only what the host stores, so a value the host's enumeration lacks is never offered.
 *
 * @param exposed - The block's options as the site merges them, `values` by name.
 */
export function fieldsOf(
  schema: ComponentSchema | undefined,
  exposed: Record<string, readonly string[]>
): BlockFields {
  const fields: BlockFields = { options: [], text: [], items: [] }
  const media: MediaField[] = []
  const icons: IconField[] = []
  const relations: RelationField[] = []
  const parts: PartField[] = []
  for (const [name, attribute] of Object.entries(schema?.attributes ?? {})) {
    if (HIDDEN_FIELDS.has(name)) continue
    if (attribute.customField === ICON_FIELD) {
      icons.push({ name, required: attribute.required === true })
    } else if (attribute.type === 'enumeration') {
      const offered = exposed[name]
      if (!offered) continue
      const values = offered.filter((value) => attribute.enum?.includes(value))
      if (values.length > 0) fields.options.push({ name, values })
    } else if (TEXT_TYPES.has(attribute.type)) {
      fields.text.push({
        name,
        multiline: attribute.type !== 'string',
        required: attribute.required === true,
        ...(attribute.type === 'richtext' ? { isMarkdown: true as const } : {}),
      })
    } else if (attribute.type === 'relation' && attribute.target) {
      relations.push({ name, target: attribute.target })
    } else if (attribute.type === 'media') {
      media.push({
        name,
        multiple: attribute.multiple === true,
        allowedTypes: attribute.allowedTypes ?? [],
        required: attribute.required === true,
      })
    } else if (attribute.type === 'component' && attribute.repeatable && attribute.component) {
      fields.items.push({
        name,
        component: attribute.component,
        required: attribute.required === true,
      })
    } else if (attribute.type === 'component' && attribute.component && name !== GROUP_FIELD) {
      parts.push({ name, component: attribute.component })
    }
  }
  if (media.length > 0) fields.media = media
  if (icons.length > 0) fields.icons = icons
  if (relations.length > 0) fields.relations = relations
  if (parts.length > 0) fields.parts = parts
  return fields
}

/**
 * The names of the required text fields, media fields, item lists and part options of a block that
 * are empty.
 *
 * @param skip - Fields to leave out: an island's static alternative is required before the page
 * goes to review (`islandAlternativeMissing`), not to save.
 */
export function missingRequired(
  fields: BlockFields,
  values: Record<string, unknown>,
  skip: readonly string[] = []
): string[] {
  const text = fields.text
    .filter(
      ({ name, required }) =>
        required &&
        !skip.includes(name) &&
        !(typeof values[name] === 'string' && values[name].trim() !== '')
    )
    .map(({ name }) => name)
  const media = (fields.media ?? [])
    .filter(
      ({ name, required }) => required && !skip.includes(name) && filesOf(values, name).length === 0
    )
    .map(({ name }) => name)
  const icons = (fields.icons ?? [])
    .filter(
      ({ name, required }) =>
        required &&
        !skip.includes(name) &&
        !(typeof values[name] === 'string' && values[name] !== '')
    )
    .map(({ name }) => name)
  const items = fields.items
    .filter(
      ({ name, required }) => required && !skip.includes(name) && itemsOf(values, name).length === 0
    )
    .map(({ name }) => name)
  const options = fields.options
    .filter(
      ({ name, required }) =>
        required === true &&
        !skip.includes(name) &&
        !(typeof values[name] === 'string' && values[name] !== '')
    )
    .map(({ name }) => name)
  return [...text, ...media, ...icons, ...items, ...options]
}

/**
 * Whether a block lacks something its component requires, in itself, in one of its items or in a
 * part either of them holds: the check the builder makes before it saves. A part that is empty
 * (`null`) lacks nothing: only one that holds a value is checked.
 *
 * @param itemFields - The fields of the item component, by the field that holds the items.
 * @param skip - The block's own fields to leave out (see `missingRequired`).
 * @param partFields - The fields of each part's component, by component UID.
 */
export function isIncomplete(
  fields: BlockFields,
  itemFields: Record<string, BlockFields>,
  values: Record<string, unknown>,
  skip: readonly string[] = [],
  partFields: Record<string, BlockFields> = {}
): boolean {
  const lacksPart = (own: BlockFields, row: Record<string, unknown>) =>
    (own.parts ?? []).some(({ name, component }) => {
      const part = row[name]
      const inner = partFields[component]
      return inner !== undefined && isRow(part) && missingRequired(inner, part).length > 0
    })
  if (missingRequired(fields, values, skip).length > 0 || lacksPart(fields, values)) return true
  return fields.items.some(({ name }) => {
    const inner = itemFields[name]
    return (
      inner !== undefined &&
      itemsOf(values, name).some(
        (item) => missingRequired(inner, item).length > 0 || lacksPart(inner, item)
      )
    )
  })
}

/** The items of a repeatable field of a block, in order. */
export function itemsOf(values: Record<string, unknown>, name: string): Record<string, unknown>[] {
  const list = values[name]
  return Array.isArray(list)
    ? list.filter(
        (item): item is Record<string, unknown> => typeof item === 'object' && item !== null
      )
    : []
}

/** The files of a media field of a block or an item, in order: none for a field with no file. */
export function filesOf(values: Record<string, unknown>, name: string): MediaFile[] {
  const value = values[name]
  return [value]
    .flat()
    .filter(
      (file: unknown): file is MediaFile =>
        typeof file === 'object' && file !== null && 'id' in file && typeof file.id === 'number'
    )
}

/**
 * What a new block starts with: the site's default of each option the host stores. A `scene` that
 * starts in its `background` variant gets no `tone` or `align`: the variant paints its own poster
 * and the server refuses either there unless it is the core's default.
 */
export function startingFields(
  schema: ComponentSchema | undefined,
  defaults: Record<string, string>,
  component?: string
): Record<string, unknown> {
  const fields: Record<string, unknown> = {}
  const variant = schema?.attributes.variant
  const background =
    component === 'section.scene' &&
    (defaults.variant ?? (typeof variant?.default === 'string' ? variant.default : undefined)) ===
      'background'
  for (const [name, attribute] of Object.entries(schema?.attributes ?? {})) {
    if (background && (name === 'tone' || name === 'align')) continue
    const value = defaults[name]
    if (
      attribute.type === 'enumeration' &&
      value !== undefined &&
      attribute.enum?.includes(value)
    ) {
      fields[name] = value
    }
  }
  return fields
}
