// What `GET /micelio/entries` reads: the entries of one site-scoped type in one site (#208).
import type { Core, UID } from '@strapi/strapi'
import { z } from 'zod'
import { SITE_ATTRIBUTE } from '../site-scope'
import type { EntriesAnswer, EntryStatus } from '../types/entries'
import { readAs, withMethods } from '../utils/shape'

/** What the route reads: a site-scoped type, the site by `documentId`, and the page asked for. */
export interface EntriesQuery {
  uid: UID.ContentType
  site: string
  /** Read only when the type is localized; the default locale otherwise. */
  locale?: string
  /** Matched, case-insensitive, anywhere in the main field. */
  q?: string
  /** From 1. */
  page: number
}

/** Entries a page: what the relation select lists before the editor narrows it. */
const PAGE_SIZE = 20

const TEXT_TYPES: ReadonlySet<string> = new Set(['string', 'text', 'uid', 'email'])

const timestamp = z.union([z.string(), z.date(), z.number()]).nullish()
const entryRows = z.array(z.looseObject({ documentId: z.string(), updatedAt: timestamp }))
const configuration = z
  .looseObject({ settings: z.looseObject({ mainField: z.string().nullish() }).nullish() })
  .nullish()
const configurationService = withMethods<{ findConfiguration(type: { uid: string }): unknown }>(
  'findConfiguration'
)

const time = (value: unknown): number =>
  value instanceof Date || typeof value === 'string' || typeof value === 'number'
    ? new Date(value).getTime()
    : Number.NaN

/**
 * One page of the entries of a site-scoped type that belong to `site`, by their main field.
 *
 * @remarks
 * It reads through the document service with an explicit filter on the `site` relation: an admin
 * request is not scoped by the `site-scope` route middleware, so nothing else filters it. The main
 * field is the `mainField` of the type's Content Manager configuration when it is a text field,
 * else the `documentId`. A type with draft and publish is read on its drafts, each with the state
 * its published row gives it. The caller checks that the type is site-scoped and readable.
 */
export async function readEntries(
  strapi: Core.Strapi,
  query: EntriesQuery
): Promise<EntriesAnswer> {
  const { uid } = query
  const type = strapi.contentType(uid)
  const isLocalized = readAs(
    z.looseObject({ i18n: z.looseObject({ localized: z.boolean().optional() }).optional() }),
    type.pluginOptions ?? {},
    `the plugin options of ${query.uid}`
  ).i18n?.localized
  const hasDraftAndPublish = type.options?.draftAndPublish === true
  const mainField = await mainFieldOf(strapi, query.uid, type.attributes)
  const filters = {
    $and: [
      { [SITE_ATTRIBUTE]: { documentId: query.site } },
      ...(query.q ? [{ [mainField]: { $containsi: query.q } }] : []),
    ],
  }
  const scope = {
    filters,
    ...(isLocalized === true && query.locale ? { locale: query.locale } : {}),
    ...(hasDraftAndPublish ? { status: 'draft' as const } : {}),
  }
  const documents = strapi.documents(uid)
  const total = await documents.count(scope)
  const found: unknown = await documents.findMany({
    ...scope,
    fields: [...new Set([mainField, 'documentId', 'updatedAt'])],
    sort: [`${mainField}:asc`, 'documentId:asc'],
    start: (query.page - 1) * PAGE_SIZE,
    limit: PAGE_SIZE,
  })
  const rows = readAs(entryRows, found, `the entries of ${query.uid}`)
  const published = new Map<string, unknown>()
  if (hasDraftAndPublish && rows.length > 0) {
    const live: unknown = await documents.findMany({
      ...scope,
      filters: { documentId: { $in: rows.map((row) => row.documentId) } },
      status: 'published',
      fields: ['documentId', 'updatedAt'],
    })
    for (const row of readAs(entryRows, live, `the published entries of ${query.uid}`)) {
      published.set(row.documentId, row.updatedAt)
    }
  }
  return {
    data: rows.map((row) => {
      const value = row[mainField]
      return {
        documentId: row.documentId,
        label: typeof value === 'string' && value !== '' ? value : row.documentId,
        status: hasDraftAndPublish
          ? entryStatus(row.updatedAt, published.get(row.documentId))
          : null,
      }
    }),
    meta: {
      mainField,
      pagination: {
        page: query.page,
        pageSize: PAGE_SIZE,
        pageCount: Math.ceil(total / PAGE_SIZE),
        total,
      },
    },
  }
}

// The type's main field in the Content Manager, when it is text; the `documentId` otherwise.
async function mainFieldOf(
  strapi: Core.Strapi,
  uid: string,
  attributes: Record<string, { type?: unknown }>
): Promise<string> {
  const service = readAs(
    configurationService,
    strapi.plugin('content-manager').service('content-types'),
    'the content types service of the Content Manager'
  )
  const settings = readAs(
    configuration,
    await service.findConfiguration({ uid }),
    `the Content Manager configuration of ${uid}`
  )?.settings
  const field = settings?.mainField
  const type = field ? attributes[field]?.type : undefined
  return field && typeof type === 'string' && TEXT_TYPES.has(type) ? field : 'documentId'
}

/**
 * Where a document of a type with draft and publish stands, as the Content Manager tells it:
 * `published` while its draft was not saved after the published row, `modified` once it was, and
 * `draft` with no published row.
 *
 * @param publishedUpdatedAt - The `updatedAt` of the published row; `undefined` or `null` when there
 * is none.
 */
function entryStatus(draftUpdatedAt: unknown, publishedUpdatedAt: unknown): EntryStatus {
  if (publishedUpdatedAt === undefined || publishedUpdatedAt === null) return 'draft'
  return time(draftUpdatedAt) > time(publishedUpdatedAt) ? 'modified' : 'published'
}
