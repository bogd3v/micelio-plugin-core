// The generated JSON Schema of a block, read back as the Strapi attributes that store it. The test
// of the catalogue compares them with the component JSON of `micelio-cms`, and the reference in
// `docs/blocks.md` is written from them.
import { z } from 'zod'
import { blockContentSchema, type Block } from './blocks'
import { ICON_KEYWORD, STRAPI_KEYWORD, type IconDeclaration, type StrapiAnnotation } from './fields'
import { ICON_FIELD } from './icons'

/** An icon's declaration as the generated schema holds it: `defaults` only where the block has one. */
type DeclaredIcon = Required<Omit<IconDeclaration, 'defaults'>> & Pick<IconDeclaration, 'defaults'>

/** The part of JSON Schema the field builders produce. */
export interface JsonSchema {
  type?: string
  properties?: Record<string, JsonSchema>
  required?: string[]
  items?: JsonSchema
  anyOf?: JsonSchema[]
  /** What the value must not match: a part whose `icon` and `customIcon` exclude each other. */
  not?: JsonSchema
  enum?: string[]
  default?: unknown
  description?: string
  pattern?: string
  minLength?: number
  maxLength?: number
  minimum?: number
  maximum?: number
  minItems?: number
  maxItems?: number
  [STRAPI_KEYWORD]?: StrapiAnnotation
  [ICON_KEYWORD]?: DeclaredIcon
}

// What `z.toJSONSchema` writes of a block, read back with the members the builders of `fields.ts`
// give it: a member of another shape stops the read instead of reaching a component.
const strapiAnnotation = z.discriminatedUnion('type', [
  z.object({
    type: z.enum([
      'string',
      'text',
      'richtext',
      'integer',
      'boolean',
      'enumeration',
      'date',
      'json',
    ]),
  }),
  z.object({
    type: z.literal('media'),
    multiple: z.boolean(),
    allowedTypes: z.array(z.enum(['images', 'videos', 'files'])),
  }),
  z.object({ type: z.literal('relation'), relation: z.literal('oneToOne'), target: z.string() }),
  z.object({ type: z.literal('component'), component: z.string(), repeatable: z.boolean() }),
  z.object({ type: z.literal('customField'), customField: z.literal(ICON_FIELD) }),
])
const jsonSchema: z.ZodType<JsonSchema> = z.lazy(() =>
  z.looseObject({
    type: z.string().exactOptional(),
    properties: z.record(z.string(), jsonSchema).exactOptional(),
    required: z.array(z.string()).exactOptional(),
    items: jsonSchema.exactOptional(),
    anyOf: z.array(jsonSchema).exactOptional(),
    not: jsonSchema.exactOptional(),
    enum: z.array(z.string()).exactOptional(),
    default: z.unknown().exactOptional(),
    description: z.string().exactOptional(),
    pattern: z.string().exactOptional(),
    minLength: z.number().exactOptional(),
    maxLength: z.number().exactOptional(),
    minimum: z.number().exactOptional(),
    maximum: z.number().exactOptional(),
    minItems: z.number().exactOptional(),
    maxItems: z.number().exactOptional(),
    [STRAPI_KEYWORD]: strapiAnnotation.exactOptional(),
    [ICON_KEYWORD]: z
      .object({
        required: z.boolean(),
        alone: z.boolean(),
        defaults: z.record(z.string(), z.string()).exactOptional(),
      })
      .exactOptional(),
  })
)

/** A Strapi attribute, as a component's JSON declares it. */
export type StrapiAttribute = Record<string, unknown> & { type: string }

/** A component as Strapi declares it, reduced to its attributes. */
export type StrapiAttributes = Record<string, StrapiAttribute>

/** The attributes of a block's component and of every part nested in it, keyed by UID. */
interface StrapiComponents {
  /** The UID of the block's own component. */
  component: string
  /** Every component of the block, its own included. */
  components: Record<string, StrapiAttributes>
}

/**
 * The JSON Schema of a block's content as the content API answers it, `variant` included.
 *
 * @throws `TypeError` when what zod writes of the block has a member of another shape than
 * {@link JsonSchema} declares (an `enum` of numbers, an annotation Strapi does not know); the
 * message names the block and the failing paths.
 */
export function blockJsonSchema(block: Block): JsonSchema {
  const schema = z.toJSONSchema(blockContentSchema(block), { io: 'input' })
  if (!isJsonSchema(schema)) {
    const paths = jsonSchema
      .safeParse(schema)
      .error?.issues.map(({ path }) => path.map(String).join('.'))
    throw new TypeError(
      `the JSON Schema of the block ${block.id} has another shape at: ${paths?.join(', ') ?? ''}`
    )
  }
  // The dialect is declared once, by the catalogue's schema.
  Reflect.deleteProperty(schema, '$schema')
  return { ...schema, [STRAPI_KEYWORD]: annotationOf(block) }
}

/** The Strapi components a block's JSON Schema describes. */
export function strapiComponents(block: Block): StrapiComponents {
  const components: Record<string, StrapiAttributes> = {}
  collect(block.schema.component, blockJsonSchema(block), components)
  return { component: block.schema.component, components }
}

/** An icon field of a block: where it is and how the block declares it. */
export interface IconField {
  /** From the block's root, a part's fields included: `items[].icon`. */
  path: string
  declaration: DeclaredIcon
}

/** The icon fields of a block (ADR-0021, section 1), in the order of its schema. */
export function iconFieldsOf(block: Block): IconField[] {
  return walk(blockJsonSchema(block), '').flatMap(({ path, schema }) => {
    const declaration = schema[ICON_KEYWORD]
    return declaration ? [{ path, declaration }] : []
  })
}

/**
 * What a block's icon fields break of the rules of ADR-0021 (sections 1 and 3), one sentence each;
 * empty when it keeps them all, as a block without an icon field does when it offers no `iconStyle`
 * and declares no `cost.icons`.
 *
 * @remarks
 * An icon that stands alone needs a required `label` beside it, its accessible name. A block with an
 * icon field offers `iconStyle` (the drawing of all its icons) and declares in `cost.icons` the bytes
 * of the sprite entries its icons add; a block without one does neither.
 */
export function iconIssues(block: Block): string[] {
  const issues: string[] = []
  const fields = walk(blockJsonSchema(block), '').filter(({ schema }) => schema[ICON_KEYWORD])
  for (const { path, schema, parent } of fields) {
    if (!schema[ICON_KEYWORD]?.alone) continue
    const label = parent.properties?.label
    if (!parent.required?.includes('label') || !label || withoutNull(label).type !== 'string') {
      issues.push(`${block.id}: the icon ${path} stands alone and needs a required label beside it`)
    }
  }
  const offers = fields.length > 0
  if (offers !== Boolean(block.options.iconStyle)) {
    issues.push(
      offers
        ? `${block.id}: a block with an icon field offers iconStyle`
        : `${block.id}: iconStyle is offered with no icon field`
    )
  }
  if (offers !== (block.cost.icons !== undefined)) {
    issues.push(
      offers
        ? `${block.id}: a block with an icon field declares cost.icons`
        : `${block.id}: cost.icons is declared with no icon field`
    )
  }
  return issues
}

/** A field of a schema, with its path and the object that holds it. */
interface Located {
  path: string
  schema: JsonSchema
  parent: JsonSchema
}

// Every field of a schema, a part's fields included (`items[].icon`).
function walk(parent: JsonSchema, prefix: string): Located[] {
  return Object.entries(parent.properties ?? {}).flatMap(([name, property]) => {
    const schema = withoutNull(property)
    const path = `${prefix}${name}`
    const inner = schema.items ?? schema
    return [
      { path, schema, parent },
      ...(inner.properties ? walk(inner, `${path}${schema.items ? '[]' : ''}.`) : []),
    ]
  })
}

// The value itself, not the copy zod parses: what is written is what zod wrote.
function isJsonSchema(value: unknown): value is JsonSchema {
  return jsonSchema.safeParse(value).success
}

function annotationOf(block: Block): StrapiAnnotation {
  return { type: 'component', component: block.schema.component, repeatable: false }
}

function collect(uid: string, schema: JsonSchema, into: Record<string, StrapiAttributes>): void {
  const attributes: StrapiAttributes = {}
  const required = new Set(schema.required ?? [])
  for (const [name, property] of Object.entries(schema.properties ?? {})) {
    const field = withoutNull(property)
    const attribute = attributeOf(field, required.has(name))
    attributes[name] = attribute
    if (attribute.type === 'component') {
      collect(String(attribute.component), field.items ?? field, into)
    }
  }
  into[uid] = attributes
}

function attributeOf(field: JsonSchema, required: boolean): StrapiAttribute {
  const annotation = field[STRAPI_KEYWORD]
  if (!annotation) throw new Error(`a field has no ${STRAPI_KEYWORD} annotation`)
  const attribute: StrapiAttribute = { ...annotation }
  if (annotation.type === 'component' && annotation.repeatable) {
    copy(attribute, { min: field.minItems, max: field.maxItems })
  } else if (annotation.type === 'integer') {
    copy(attribute, { min: field.minimum, max: field.maximum })
  } else if (annotation.type === 'enumeration') {
    copy(attribute, { enum: field.enum })
  } else if (['string', 'text', 'richtext'].includes(annotation.type)) {
    copy(attribute, {
      regex: field.pattern,
      minLength: field.minLength,
      maxLength: field.maxLength,
      description: field.description,
    })
  }
  copy(attribute, { default: field.default, required: required || undefined })
  return attribute
}

/** The field itself: an optional one is `anyOf: [field, { type: 'null' }]`. */
export function withoutNull(schema: JsonSchema): JsonSchema {
  return schema.anyOf?.find((option) => option.type !== 'null') ?? schema
}

function copy(target: StrapiAttribute, values: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(values)) if (value !== undefined) target[key] = value
}
