// The content types of an archive and their documents, as the exporter writes them and the
// importer compares them with what the target holds.
import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import { REUSABLE_BLOCK_UID } from '../constants/reusable-blocks'
import { SITE_UID } from '../constants/site'
import { attributesOfHost, isContentTypeUid } from '../page-templates/read'
import { isSiteScoped, SITE_ATTRIBUTE } from '../site-scope'
import { readAs, withMethods } from '../utils/shape'
import { exportNameOf, exportPolicyOf, isWritten } from './names'
import {
  populateOf,
  serialiseData,
  toTimestamp,
  type Attribute,
  type Attributes,
  type SerialiseContext,
} from './serialise'
import type { ExportDocument, ExportVersion } from './types'

/** A content type an archive holds, with its export name. */
export interface ExportedType {
  uid: string
  name: string
  attributes: Attributes
  isLocalized: boolean
  hasDrafts: boolean
}

/** A stored row of a document, as `strapi.db.query` answers it. */
export type Row = Record<string, unknown> & {
  documentId: string
  locale?: string | null | undefined
}

interface LocalizedTypes {
  isLocalizedContentType(schema: object): unknown
}

// The host declares its types and components: an export or an import goes on with any attribute it
// can read a property of.
const attributesSchema = z.record(
  z.string(),
  z.custom<Attribute>((value) => value !== null && value !== undefined)
)
// A row whose document_id is NULL is matched by no `$in` below, as before: it stays out.
const ownedSchema = z.array(z.looseObject({ documentId: z.string().nullable() }))
const rowsSchema = z.array(z.looseObject({ documentId: z.string(), locale: z.string().nullish() }))

/**
 * The site type and every site-scoped type the archive writes: the reusable blocks first, which
 * pages reference (ADR-0022, section 1), then the others in byte order of export name.
 *
 * @param personal - Whether to count the types an archive writes only with personal data.
 */
export function exportedTypes(strapi: Core.Strapi, personal: boolean): ExportedType[] {
  const types: ExportedType[] = []
  const i18n = strapi.plugin('i18n')
  const localized = i18n
    ? readAs(
        withMethods<LocalizedTypes>('isLocalizedContentType'),
        i18n.service('content-types'),
        'the content types service of i18n'
      )
    : undefined
  for (const uid of Object.keys(strapi.contentTypes).filter((key) =>
    isContentTypeUid(strapi, key)
  )) {
    const schema = strapi.contentType(uid)
    if (uid !== SITE_UID && !isSiteScoped(schema)) continue
    if (!isWritten(exportPolicyOf(schema), personal)) continue
    types.push({
      uid,
      name: exportNameOf(uid, schema),
      attributes: attributesOf(strapi, uid),
      isLocalized: localized?.isLocalizedContentType(schema) === true,
      hasDrafts: schema.options?.draftAndPublish === true,
    })
  }
  return types.sort(byArchiveOrder)
}

/** The order of the types of an archive: `reusable-block` first, then byte order of export name. */
export function byArchiveOrder(a: ExportedType, b: ExportedType): number {
  const rank = (type: ExportedType) => (type.uid === REUSABLE_BLOCK_UID ? 0 : 1)
  return rank(a) - rank(b) || compare(a.name, b.name)
}

/**
 * Every row of the documents of a type that belong to a site.
 *
 * @remarks
 * A document belongs to the site when one of its rows does: a row in a locale the site itself
 * lacks can be stored without the relation.
 */
export async function siteRowsOf(
  strapi: Core.Strapi,
  type: ExportedType,
  site: { documentId: string },
  context: SerialiseContext
): Promise<Row[]> {
  const query = strapi.db.query(type.uid)
  const found: unknown = await query.findMany({
    select: ['documentId'],
    where: { [SITE_ATTRIBUTE]: { documentId: site.documentId } },
  })
  const owned = readAs(ownedSchema, found, `the documents of ${type.uid}`)
  const documentIds = [...new Set(owned.map((row) => row.documentId))]
  if (documentIds.length === 0) return []
  const rows: unknown = await query.findMany({
    where: { documentId: { $in: documentIds } },
    populate: populateOf(type.attributes, context, new Set([SITE_ATTRIBUTE])),
  })
  return readAs(rowsSchema, rows, `the rows of ${type.uid}`)
}

/**
 * The attributes of a content type as the loaded schema holds them.
 *
 * @throws `TypeError` when the host has no content type `uid`.
 */
export function attributesOf(strapi: Core.Strapi, uid: string): Attributes {
  const schema = isContentTypeUid(strapi, uid) ? strapi.contentType(uid) : undefined
  return readAs(attributesSchema, schema?.attributes, `the attributes of ${uid}`)
}

/** The attributes of a component the host registers, or `undefined`. */
export function componentAttributesOf(strapi: Core.Strapi, uid: string): Attributes | undefined {
  return readAs(attributesSchema.optional(), attributesOfHost(strapi)(uid), `component ${uid}`)
}

/** The documents of an archive's content file, from the stored rows of their versions. */
export function documentsOf(
  type: ExportedType,
  rows: Row[],
  context: SerialiseContext
): ExportDocument[] {
  const skip = new Set(type.uid === SITE_UID ? [] : [SITE_ATTRIBUTE])
  const documents = new Map<string, ExportVersion[]>()
  for (const row of rows) {
    const version: ExportVersion = {
      locale: type.isLocalized ? (row.locale ?? null) : null,
      status: type.hasDrafts && !row.publishedAt ? 'draft' : 'published',
      createdAt: toTimestamp(row.createdAt),
      updatedAt: toTimestamp(row.updatedAt),
      publishedAt: toTimestamp(row.publishedAt),
      data: serialiseData(type.attributes, row, context, skip),
    }
    documents.set(row.documentId, [...(documents.get(row.documentId) ?? []), version])
  }
  return [...documents.entries()]
    .sort(([a], [b]) => compare(a, b))
    .map(([documentId, versions]) => ({
      documentId,
      versions: versions.sort(
        (a, b) => compare(a.locale ?? '', b.locale ?? '') || compare(a.status, b.status)
      ),
    }))
}

/** Byte order of UTF-8, which for the ASCII of the archive is code unit order. */
export function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}
