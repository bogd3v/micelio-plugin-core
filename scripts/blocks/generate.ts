// Writes the JSON Schema of the block catalogue and its reference from `contract/blocks.ts`
// (ADR-0018, section 3), which joins the entries people edit in `contract/section-blocks.ts` and
// `contract/article-blocks.ts`. With `--check` it writes nothing and fails when either file drifts.
//
//   npm run blocks:generate   # write contract/blocks.schema.json and the reference in docs/blocks.md
//   npm run lint:blocks       # the same, as a check
import { readFileSync, writeFileSync } from 'node:fs'
import prettier from 'prettier'
import { BLOCKS, optionsOf, type Block } from '../../contract/blocks'
import { ICON_FIELD } from '../../contract/icons'
import { triggerOf } from '../../contract/islands'
import {
  blockJsonSchema,
  iconFieldsOf,
  iconIssues,
  strapiComponents,
  withoutNull,
  type StrapiAttribute,
} from '../../contract/strapi'

const SCHEMA_FILE = new URL('../../contract/blocks.schema.json', import.meta.url)
const DOCS_FILE = new URL('../../docs/blocks.md', import.meta.url)
const START = '<!-- blocks:reference:start (npm run blocks:generate) -->'
const END = '<!-- blocks:reference:end -->'

/** Where each group of the catalogue is used, as the reference says it. */
const GROUP_LABEL: Record<Block['group'], string> = {
  section: 'page sections',
  article: 'article and About blocks',
  both: 'page sections, and article and About blocks',
}

const isCheck = process.argv.includes('--check')
const drifted: string[] = []

// An entry that breaks the icon rules of ADR-0021 is not written into the contract.
const issues = BLOCKS.flatMap(iconIssues)
if (issues.length) throw new Error(`contract/blocks.ts: ${issues.join('; ')}`)

await write(SCHEMA_FILE, JSON.stringify(catalogueSchema()), 'json')
const docs = readFileSync(DOCS_FILE, 'utf8')
const start = docs.indexOf(START)
const end = docs.indexOf(END)
if (start < 0 || end < start)
  throw new Error(`docs/blocks.md needs the markers ${START} and ${END}`)
await write(
  DOCS_FILE,
  `${docs.slice(0, start + START.length)}\n\n${reference()}\n\n${docs.slice(end)}`,
  'markdown'
)

if (drifted.length) {
  console.error(
    `${drifted.join(' and ')} drifted from contract/blocks.ts: run npm run blocks:generate`
  )
  process.exitCode = 1
}

function catalogueSchema(): Record<string, unknown> {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Micelio block catalogue',
    description:
      'The content of each block of the catalogue as the content API answers it, options included. ' +
      'Generated from contract/blocks.ts of @micelio/strapi-plugin-core (ADR-0018); do not edit.',
    $defs: Object.fromEntries(BLOCKS.map((block) => [block.id, blockJsonSchema(block)])),
  }
}

function reference(): string {
  const parts = new Map<string, Record<string, StrapiAttribute>>()
  const sections = BLOCKS.map((block) => {
    const { component, components } = strapiComponents(block)
    let own: Record<string, StrapiAttribute> = {}
    for (const [uid, attributes] of Object.entries(components)) {
      if (uid === component) own = attributes
      else parts.set(uid, attributes)
    }
    return blockSection(block, own)
  })
  const partSections = [...parts.keys()].sort().map((uid) => {
    const users = BLOCKS.filter((block) => uid in strapiComponents(block).components)
    return [
      `### \`${uid}\``,
      `Nested in ${users.map((block) => `\`${block.id}\``).join(', ')}.`,
      fieldTable(parts.get(uid) ?? {}),
    ].join('\n\n')
  })
  return [
    '## Blocks',
    summaryTable(),
    ...sections,
    '## Parts',
    'Nested components: each exists only inside the `schema` of the blocks listed with it.',
    ...partSections,
  ].join('\n\n')
}

function summaryTable(): string {
  const rows = BLOCKS.map((block) => {
    const island = block.cost.island
      ? `\`${block.cost.island.id}\` (${block.cost.island.kind})`
      : 'No'
    const own = block.options.variant
    const variant = [
      own?.values.map((value) => `\`${value}\``).join(', '),
      own?.storedAs && `(stored as \`${own.storedAs}\`)`,
    ]
      .filter(Boolean)
      .join(' ')
    const options = optionsOf(block)
      .filter(([, option]) => option !== own)
      .map(([name]) => `\`${name}\``)
      .join(', ')
    return `| \`${block.id}\` | \`${block.schema.component}\` | \`${block.category}\` | ${variant} | ${options} | ${block.cost.css} | ${block.cost.js} | ${island} |`
  })
  return [
    '| id | Component | Category | `variant` (default first) | Other options | CSS (B gzip) | JS (B gzip) | Island |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n')
}

function blockSection(block: Block, attributes: Record<string, StrapiAttribute>): string {
  const options = optionsOf(block)
  const content = Object.fromEntries(
    Object.entries(attributes).filter(([name]) => !options.some(([option]) => option === name))
  )
  const island = block.cost.island
  const icons = iconFieldsOf(block).flatMap(({ path, declaration }) =>
    declaration.defaults ? [{ path, defaults: Object.entries(declaration.defaults) }] : []
  )
  const lines = [
    `- **Component:** \`${block.schema.component}\` (${GROUP_LABEL[block.group]})`,
    `- **Category:** \`${block.category}\`${block.synonyms?.length ? `; the palette's search also finds it by ${block.synonyms.map((word) => `"${word}"`).join(', ')}` : ''}`,
    `- **Options:**${options.length ? '' : ' none'}`,
    ...options.map(
      ([name, option]) =>
        `  - \`${name}\`: ${option.values.map((value) => `\`${value}\``).join(', ')}; default \`${option.default}\``
    ),
    ...icons.map(
      ({ path, defaults }) =>
        `- **Default icons:** while \`${path}\` is empty, ${defaults.map(([value, name]) => `\`${name}\` for \`${value}\``).join(', ')}`
    ),
    `- **Cost:** ${block.cost.css} B of CSS and ${block.cost.js} B of JS, gzip${block.cost.icons === undefined ? '' : `; its icons add ${block.cost.icons} B of sprite entries, gzip`}${island ? `; the \`${island.id}\` island (budget \`${island.budget}\`) loads ${island.js} B of JS, gzip, once used` : ''}`,
    ...(island
      ? [
          `- **Island:** \`${island.kind}\`; loads ${island.loadKb} kB once used, ${triggerOf(island.loadKb) === 'click' ? 'on a click' : 'when it scrolls into view'}`,
          `- **Static alternative needs:** ${island.alternative.map((field) => `\`${field}\``).join(', ')}, filled in before the page is sent to review`,
        ]
      : []),
    ...(block.module
      ? [
          `- **Module:** \`${block.module}\`; not offered on a site that has it off in \`site.modules\``,
        ]
      : []),
    `- **Static:** ${block.static}`,
  ]
  return [`### \`${block.id}\``, lines.join('\n'), fieldTable(withMediaNotes(block, content))].join(
    '\n\n'
  )
}

// A media field's description is the contract's, never a Strapi attribute (`media` in
// `contract/fields.ts`): it is read from the block's JSON Schema.
function withMediaNotes(
  block: Block,
  attributes: Record<string, StrapiAttribute>
): Record<string, StrapiAttribute> {
  const { properties = {} } = blockJsonSchema(block)
  const descriptions = new Map(
    Object.entries(properties).map(([name, property]) => [name, withoutNull(property).description])
  )
  return Object.fromEntries(
    Object.entries(attributes).map(([name, attribute]) => {
      if (attribute.type !== 'media') return [name, attribute]
      return [name, { ...attribute, description: descriptions.get(name) }]
    })
  )
}

function fieldTable(attributes: Record<string, StrapiAttribute>): string {
  const rows = Object.entries(attributes).map(
    ([name, attribute]) =>
      `| \`${name}\` | ${typeOf(attribute)} | ${attribute.required ? 'Yes' : 'No'} | ${detailsOf(attribute)} |`
  )
  return ['| Field | Type | Required | Details |', '| --- | --- | --- | --- |', ...rows].join('\n')
}

function typeOf(attribute: StrapiAttribute): string {
  switch (attribute.type) {
    case 'media':
      return `media${attribute.multiple ? ', several' : ''} (${textsOf(attribute.allowedTypes).join(', ')})`
    case 'component':
      return `\`${String(attribute.component)}\`${attribute.repeatable ? ', repeatable' : ''}`
    case 'relation':
      return `relation to \`${String(attribute.target)}\``
    case 'customField':
      return attribute.customField === ICON_FIELD ? 'icon (`micelio.icon`)' : 'custom field'
    default:
      return attribute.type
  }
}

function detailsOf(attribute: StrapiAttribute): string {
  const details: string[] = []
  if (attribute.enum)
    details.push(
      textsOf(attribute.enum)
        .map((value) => `\`${value}\``)
        .join(', ')
    )
  // A `|` inside a table cell, even in code, ends the cell unless it is escaped.
  if (attribute.regex) details.push(`matches \`${textOf(attribute.regex).replaceAll('|', '\\|')}\``)
  if (attribute.minLength !== undefined)
    details.push(`at least ${textOf(attribute.minLength)} characters`)
  if (attribute.maxLength !== undefined)
    details.push(`at most ${textOf(attribute.maxLength)} characters`)
  if (attribute.min !== undefined) details.push(`at least ${textOf(attribute.min)}`)
  if (attribute.max !== undefined) details.push(`at most ${textOf(attribute.max)}`)
  if (attribute.default !== undefined) details.push(`default \`${textOf(attribute.default)}\``)
  if (attribute.description) details.push(textOf(attribute.description))
  if (attribute.customField === ICON_FIELD)
    details.push("a name of the icon catalogue, drawn in the block's `iconStyle`")
  return details.join('; ')
}

// A value of an attribute, which `contract/strapi.ts` copies from the JSON Schema, as the reference
// writes it: a string, a number or a boolean as it reads; anything else as its JSON, so that it
// never reads `[object Object]`.
function textOf(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : JSON.stringify(value)
}

// A list of an attribute (`enum`, `allowedTypes`), each member as `textOf` writes it.
function textsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.map((member: unknown) => textOf(member)) : [textOf(value)]
}

async function write(file: URL, content: string, parser: 'json' | 'markdown'): Promise<void> {
  const options = await prettier.resolveConfig(file)
  const formatted = await prettier.format(content, { ...options, parser })
  let current = ''
  try {
    current = readFileSync(file, 'utf8')
  } catch {
    // A missing file is written, or drifted under --check.
  }
  if (current === formatted) return
  if (isCheck) drifted.push(file.pathname.split('/').slice(-2).join('/'))
  else writeFileSync(file, formatted)
}
