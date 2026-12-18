// What `GET /micelio/entries` reads: the entries of one site-scoped type in one site (#208), and the
// pages of a site across its page types (#401).
import type { Core, Schema, UID } from '@strapi/strapi'
import { z } from 'zod'
import { SLUG_ATTRIBUTE } from '../constants/page-settings'
import { hasPageSettings } from '../page-settings'
import { isSiteScoped, SITE_ATTRIBUTE } from '../site-scope'
import { mergeInOrder } from './merge'
import type { EntriesAnswer, EntryStatus, PagesAnswer } from '../types/entries'
import { readAs, withMethods } from '../utils/shape'
import { withoutUndefined } from '../utils/without-undefined'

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

/** Entries a page: what the relation select and the page select list before the editor narrows them. */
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

/** What `readPages` reads: the pages of a site, by their path, from the types the caller may read. */
export interface PagesQuery {
  /** The page types to read: site-scoped and made with `withPageSettings`. */
  uids: readonly UID.ContentType[]
  site: string
  /** Read only for a localized type; the default locale otherwise. */
  locale?: string
  /** Matched, case-insensitive, anywhere in the main field or the slug. */
  q?: string
  /** From 1. */
  page: number
}

/** One entry of a list, before it is shaped for the answer. */
interface Listed {
  documentId: string
  label: string
  status: EntryStatus | null
  /** The slug; read only for a list of pages. */
  slug?: string
}

/** What `readList` reads of one type. */
interface ListScope {
  uid: UID.ContentType
  site: string
  locale?: string
  q?: string
  /** A list of pages: only the entries with a slug, ordered by it, and `q` matches it too. */
  isPages: boolean
  start: number
  limit: number
}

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
  const list = await readList(
    strapi,
    withoutUndefined({
      uid: query.uid,
      site: query.site,
      locale: query.locale,
      q: query.q,
      isPages: false,
      start: (query.page - 1) * PAGE_SIZE,
      limit: PAGE_SIZE,
    })
  )
  return {
    data: list.rows.map(({ documentId, label, status }) => ({ documentId, label, status })),
    meta: { mainField: list.mainField, pagination: paginationOf(query.page, list.total) },
  }
}

/**
 * One page of the pages of `site`, across the page types of `query.uids`, ordered by their path.
 *
 * @remarks
 * Each page type is read as {@link readEntries} reads a type (its drafts, the site filter, the
 * locale), keeping only the entries with a slug; `path` is `/` and the slug, the address a link to
 * the page stores and `findLinksToDraftsIn` matches. The types' lists are merged, each in the
 * database's order (`mergeInOrder`). The caller passes the types the user may read.
 */
export async function readPages(strapi: Core.Strapi, query: PagesQuery): Promise<PagesAnswer> {
  const lists = await Promise.all(
    [...query.uids].sort().map(async (uid) => ({
      uid,
      list: await readList(
        strapi,
        withoutUndefined({
          uid,
          site: query.site,
          locale: query.locale,
          q: query.q,
          isPages: true,
          // Every type's first pages: the merged order decides which of them this page shows.
          start: 0,
          limit: query.page * PAGE_SIZE,
        })
      ),
    }))
  )
  // Each type's list keeps the database's order; merging them (never sorting them again) keeps
  // every page a slice of one order, whatever the collation (`mergeInOrder`).
  const pages = mergeInOrder(
    lists.map(({ uid, list }) =>
      list.rows.map(({ documentId, label, status, slug }) => ({
        uid,
        documentId,
        path: `/${slug ?? ''}`,
        label,
        status,
      }))
    ),
    (a, b) => compare(a.path, b.path),
    query.page * PAGE_SIZE
  )
  const total = lists.reduce((sum, { list }) => sum + list.total, 0)
  return {
    data: pages.slice((query.page - 1) * PAGE_SIZE, query.page * PAGE_SIZE),
    meta: { pagination: paginationOf(query.page, total) },
  }
}

/** The page types of the instance: site-scoped and made with `withPageSettings`. */
export function pageTypesOf(strapi: Core.Strapi): UID.ContentType[] {
  const types: Record<string, Schema.ContentType> = { ...strapi.contentTypes }
  return Object.values(types)
    .filter((schema) => hasPageSettings(schema) && isSiteScoped(schema))
    .map((schema) => schema.uid)
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

const paginationOf = (page: number, total: number) => ({
  page,
  pageSize: PAGE_SIZE,
  pageCount: Math.ceil(total / PAGE_SIZE),
  total,
})

// The entries of one type in one site and locale, with their label and state.
async function readList(
  strapi: Core.Strapi,
  scope: ListScope
): Promise<{ rows: Listed[]; total: number; mainField: string }> {
  const { uid } = scope
  const type = strapi.contentType(uid)
  const isLocalized = readAs(
    z.looseObject({ i18n: z.looseObject({ localized: z.boolean().optional() }).optional() }),
    type.pluginOptions ?? {},
    `the plugin options of ${uid}`
  ).i18n?.localized
  const hasDraftAndPublish = type.options?.draftAndPublish === true
  const mainField = await mainFieldOf(strapi, uid, type.attributes)
  const matches = scope.q ? [{ [mainField]: { $containsi: scope.q } }] : []
  const filters = {
    $and: [
      { [SITE_ATTRIBUTE]: { documentId: scope.site } },
      ...(scope.isPages
        ? [
            { [SLUG_ATTRIBUTE]: { $notNull: true, $ne: '' } },
            ...(scope.q
              ? [{ $or: [...matches, { [SLUG_ATTRIBUTE]: { $containsi: scope.q } }] }]
              : []),
          ]
        : matches),
    ],
  }
  const where = {
    filters,
    ...(isLocalized === true && scope.locale ? { locale: scope.locale } : {}),
    ...(hasDraftAndPublish ? { status: 'draft' as const } : {}),
  }
  const documents = strapi.documents(uid)
  const total = await documents.count(where)
  const order = scope.isPages ? SLUG_ATTRIBUTE : mainField
  const found: unknown = await documents.findMany({
    ...where,
    fields: [
      ...new Set([
        mainField,
        'documentId',
        'updatedAt',
        ...(scope.isPages ? [SLUG_ATTRIBUTE] : []),
      ]),
    ],
    sort: [`${order}:asc`, 'documentId:asc'],
    start: scope.start,
    limit: scope.limit,
  })
  const rows = readAs(entryRows, found, `the entries of ${uid}`)
  const published = new Map<string, unknown>()
  if (hasDraftAndPublish && rows.length > 0) {
    const live: unknown = await documents.findMany({
      ...where,
      filters: { documentId: { $in: rows.map((row) => row.documentId) } },
      status: 'published',
      fields: ['documentId', 'updatedAt'],
    })
    for (const row of readAs(entryRows, live, `the published entries of ${uid}`)) {
      published.set(row.documentId, row.updatedAt)
    }
  }
  return {
    rows: rows.map((row) => {
      const value = row[mainField]
      const slug = row[SLUG_ATTRIBUTE]
      return {
        documentId: row.documentId,
        label: typeof value === 'string' && value !== '' ? value : row.documentId,
        status: hasDraftAndPublish
          ? entryStatus(row.updatedAt, published.get(row.documentId))
          : null,
        ...(scope.isPages && typeof slug === 'string' ? { slug } : {}),
      }
    }),
    total,
    mainField,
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
