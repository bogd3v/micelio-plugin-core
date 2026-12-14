import { z } from 'zod'
import type { TemplateBlock, TemplateChange, TemplateRevision } from '../types/page-templates'
import { readAs } from '../utils/shape'

const text = z.string().nullish()

/**
 * A page template as the database answers it, with its site. Its scalar columns are checked here,
 * `null` where a column can hold it; its JSON columns are checked where they are read
 * ({@link blocksOf}, {@link pageTypesOf}, {@link historyOf}).
 */
export const templateRowSchema = z.looseObject({
  documentId: z.string(),
  name: text,
  description: text,
  scope: text,
  origin: text,
  version: z.number().nullish(),
  retired: z.boolean().nullish(),
  createdAt: z.union([z.string(), z.date()]).nullish(),
  site: z.looseObject({ documentId: text, slug: text }).nullish(),
})

/** A row of {@link templateRowSchema}. */
export type TemplateRow = z.output<typeof templateRowSchema>

const blockSchema: z.ZodType<TemplateBlock> = z.looseObject({
  block: z.string(),
  component: z.string(),
  content: z.enum(['sample', 'clear']),
  fixed: z.boolean(),
  data: z.record(z.string(), z.unknown()),
})

const changeSchema: z.ZodType<TemplateChange> = z.looseObject({
  kind: z.enum(['added', 'removed', 'fixed', 'unfixed', 'option']),
  block: z.string(),
  option: z.exactOptional(z.string()),
  from: z.exactOptional(z.string()),
  to: z.exactOptional(z.string()),
  after: z.exactOptional(z.string().nullable()),
})

/** A version in the history of a template: what it says about itself and the blocks it had. */
type StoredRevision = TemplateRevision & { blocks: TemplateBlock[] }

const revisionSchema: z.ZodType<StoredRevision> = z.looseObject({
  version: z.number(),
  at: z.string(),
  by: z.string().nullable(),
  cause: z.enum(['save', 'import', 'duplicate', 'edit']),
  source: z.exactOptional(z.string()),
  changes: z.array(changeSchema),
  blocks: z.array(blockSchema),
})

/**
 * The blocks of a template.
 *
 * @throws `TypeError` when the stored JSON is not a list of blocks.
 */
export function blocksOf(row: TemplateRow): TemplateBlock[] {
  return readAs(z.array(blockSchema), row.blocks, `the blocks of page template ${row.documentId}`)
}

/**
 * The page types a template is for; none when the column is empty.
 *
 * @throws `TypeError` when the stored JSON is not a list of texts.
 */
export function pageTypesOf(row: TemplateRow): string[] {
  const source = `the page types of page template ${row.documentId}`
  return readAs(z.array(z.string()).nullish(), row.pageTypes, source) ?? []
}

/**
 * The stored history of a template, or `null` when it has none.
 *
 * @throws `TypeError` when the stored JSON is not a list of versions.
 */
export function historyOf(row: TemplateRow): StoredRevision[] | null {
  const source = `the history of page template ${row.documentId}`
  return readAs(z.array(revisionSchema).nullish(), row.history, source) ?? null
}

/**
 * The entries of a dynamic zone as Strapi reads it; none when the zone is not there.
 *
 * @throws `TypeError` when an entry is not an object.
 */
export function zoneEntries(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return []
  return readAs(z.array(z.record(z.string(), z.unknown())), value, 'a zone of the page')
}

// A client's entry may be any value: the fixed-block check only reads properties from it, which
// every value but `null` and `undefined` allows, and Strapi validates the entry after the check.
const writtenSchema = z.custom<Record<string, unknown>>(
  (value) => value !== null && value !== undefined
)

/**
 * The entries of a dynamic zone as a write sends them, before Strapi validates them.
 *
 * @throws `TypeError` for a `null` or absent entry, which no property can be read from.
 */
export function writtenEntries(value: unknown): Record<string, unknown>[] {
  return readAs(z.array(writtenSchema), value, 'the blocks of a write')
}

/**
 * The document id of the site of a page read with it, or `undefined` when the page has none.
 *
 * @throws `TypeError` when the site has no document id.
 */
export function siteIdOf(site: unknown): string | undefined {
  const schema = z.looseObject({ documentId: z.string() }).nullish()
  return readAs(schema, site, 'the site of the page')?.documentId
}
