import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import { SITE_UID } from '../constants/site'
import { componentAttributesOf, documentsOf, exportedTypes, siteRowsOf } from '../site-export/model'
import type { StoredFile } from '../site-export/serialise'
import type { TransferOptions } from '../types/transfer'
import { readAs } from '../utils/shape'

/** The counts the Export and import page shows before an export: what a default export would hold. */
export type SiteCounts = Pick<
  TransferOptions,
  'entries' | 'mediaFiles' | 'mediaBytes' | 'estimatedBytes' | 'hasPersonalTypes'
>

// The site whose content is counted: a row without a `documentId` names none.
const siteRows = z.array(z.looseObject({ documentId: z.string() }))

/**
 * Counts what an export of a site holds without personal data, without reading a media file.
 *
 * @remarks
 * The archive's size is an estimate: the JSON of the documents plus the size the library records
 * for each file, before compression.
 *
 * @returns `null` when no site has the slug.
 * @throws `TypeError` when the site's stored `documentId` is `null`.
 */
export async function countSite(strapi: Core.Strapi, slug: string): Promise<SiteCounts | null> {
  const found: unknown = await strapi.db.query(SITE_UID).findMany({
    where: { slug },
    select: ['documentId'],
  })
  const sites = readAs(siteRows, found, `the site "${slug}"`)
  if (!sites[0]) return null
  const types = exportedTypes(strapi, false)
  const names = new Map(types.map((type) => [type.uid, type.name]))
  const files = new Map<number, number>()
  const context = {
    componentAttributes: (uid: string) => componentAttributesOf(strapi, uid) ?? {},
    exportNameOf: (uid: string) => names.get(uid),
    mediaRef(file: StoredFile) {
      // The library records the size in kB.
      files.set(file.id, Math.round(Number(file.size ?? 0) * 1024))
      return { media: '' }
    },
    personal: false,
  }
  let entries = 0
  let jsonBytes = 0
  for (const type of types) {
    if (type.uid === SITE_UID) continue
    const documents = documentsOf(type, await siteRowsOf(strapi, type, sites[0], context), context)
    entries += documents.length
    jsonBytes += JSON.stringify(documents).length
  }
  const mediaBytes = [...files.values()].reduce((sum, bytes) => sum + bytes, 0)
  return {
    entries,
    mediaFiles: files.size,
    mediaBytes,
    estimatedBytes: jsonBytes + mediaBytes,
    hasPersonalTypes: exportedTypes(strapi, true).length > types.length,
  }
}
