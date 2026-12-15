// Writes an archive of format 1.x into an instance (`docs/export-format.md`, "Import").
import type { Readable } from 'node:stream'
import type { Core } from '@strapi/strapi'
import { SITE_UID } from '../constants/site'
import { runAsTransition } from '../editorial/context'
import { SITE_ATTRIBUTE } from '../site-scope'
import { withStagedArchive, type StagedArchive } from './archive'
import {
  deserialiseContext,
  planImport,
  siteData,
  unknownRoles,
  validate,
  type ArchivedType,
  type Plan,
} from './import-plan'
import { deserialiseData, type DeserialiseContext } from './deserialise'
import {
  canonical,
  inspectDocument,
  isDraftOnly as inspectDraftOnly,
  serialiseContext,
} from './inspect'
import { byArchiveOrder, compare, exportedTypes, siteRowsOf } from './model'
import { importRedirects, type RedirectsReport } from './redirects'
import { readSections } from './sections'
import { removeMedia, storeMedia } from './store-media'
import type { SectionImportReport } from '../types/extensions'
import { asTemplateWrite } from '../page-templates/documents'
import { asCheckedList } from '../themes/documents'
import type { ExportDocument, ExportVersion } from './types'
import { withoutUndefined } from '../utils/without-undefined'

/** What an import does with a document the target already holds. */
export type ExistingPolicy = 'skip' | 'update' | 'keep-both'

/** How to import. */
export interface ImportRequest {
  /**
   * `merge` leaves the site's documents the archive does not hold; `replace` deletes them.
   *
   * @defaultValue 'merge'
   */
  mode?: 'merge' | 'replace'
  /**
   * What to do with a document the target already holds: `update` rewrites it with the archive's
   * versions, `skip` leaves it as it is, `keep-both` writes the archive's document as a new one,
   * with a `documentId` derived from the target's site and the archive's, so that importing the
   * same archive again writes nothing.
   *
   * @remarks
   * The site's own settings are rewritten only by `update`. `replace` mode and `skip` do not mix
   * well: `replace` still deletes what the archive does not hold.
   *
   * @defaultValue 'update', which is what `merge` always did.
   */
  existing?: ExistingPolicy
  /**
   * The slug of an existing site of the target to import into, instead of the archive's own site.
   * It keeps its slug and whether it is the default.
   */
  into?: string
  /**
   * An existing site keeps its `name`, `hosts`, `url` and default locale whatever the policy; the
   * rest of its settings follow `existing`. The Export and import page always sets it.
   *
   * @defaultValue false
   */
  keepIdentity?: boolean
  /**
   * Whether the caller may publish a type. A type it may not publish arrives as a draft: its
   * published versions are written as drafts and nothing is unpublished. Unset, the import is a
   * restore and writes what the archive says.
   */
  canPublish?: (uid: string) => boolean
  /** The most the archive may hold uncompressed, in bytes; an archive over it is refused. */
  maxBytes?: number
}

/** What an import did to the documents of one export name. */
interface ImportTypeReport {
  created: number
  replaced: number
  deleted: number
  /** Documents the target already held as the archive does: nothing was written. */
  skipped: number
}

/** What an import did. */
export interface ImportReport {
  /** The target's site the archive was written into. */
  site: { documentId: string; slug: string }
  types: Record<string, ImportTypeReport>
  /** Export names of the archive the target has no type for: not imported. */
  unknownTypes: string[]
  /** Role codes of the site's `editorialPolicy` the target does not have: they grant nothing. */
  unknownRoles: string[]
  /** References to documents neither the archive nor the target holds: left out. */
  missingReferences: number
  media: { stored: number; reused: number }
  /** What the import did with the archive's redirects; none to create for a format 1.1 archive. */
  redirects: RedirectsReport
  /** What each plugin section's `read` did, by section `id`. */
  plugins: Record<string, SectionImportReport>
  /** Sections of the archive that were not read: no plugin registered them, or another major. */
  skippedPlugins: { id: string; reason: 'unknown' | 'version' }[]
}

/**
 * Imports a gzip-compressed archive and answers what it did.
 *
 * @remarks
 * Nothing is written until the whole archive is read and checked. The media is stored first, then
 * the content in one database transaction; when the transaction fails the media it stored is
 * removed. The import is a restore: published versions are written as they are, without the
 * transition policy and without the editorial hooks.
 *
 * @throws `ExportError` with one of the codes of the specification.
 */
export async function importSite(
  strapi: Core.Strapi,
  source: Readable,
  request: ImportRequest = {}
): Promise<ImportReport> {
  return withStagedArchive(
    source,
    (staged) => importStaged(strapi, staged, request),
    request.maxBytes
  )
}

async function importStaged(
  strapi: Core.Strapi,
  staged: StagedArchive,
  request: ImportRequest
): Promise<ImportReport> {
  const all = exportedTypes(strapi, true)
  const archived = new Set(staged.manifest.types.map((type) => type.name))
  const types = all.filter((type) => archived.has(type.name))
  const report: ImportReport = {
    site: { documentId: '', slug: '' },
    types: Object.fromEntries(
      types.map((type) => [type.name, { created: 0, replaced: 0, deleted: 0, skipped: 0 }])
    ),
    unknownTypes: [...archived].filter((name) => !all.some((type) => type.name === name)).sort(),
    unknownRoles: [],
    missingReferences: 0,
    media: { stored: 0, reused: 0 },
    redirects: { created: 0, existing: [], invalid: [] },
    plugins: {},
    skippedPlugins: [],
  }

  const plan = await planImport(strapi, staged, request)
  report.site = { documentId: plan.site.documentId, slug: plan.site.slug }
  report.unknownRoles = await unknownRoles(strapi, siteData(plan))
  report.missingReferences = await validate(strapi, plan)

  const media = await storeMedia(strapi, staged.media)
  report.media = { stored: media.uploaded.length, reused: media.reused }
  try {
    await strapi.db.transaction(() =>
      runAsTransition(async () => {
        await asCheckedList(() => writeContent(strapi, plan, media.files, request, report))
        report.redirects = await importRedirects(strapi, plan.site.documentId, staged.redirects)
        const sections = await readSections(strapi, staged.manifest.plugins, staged.sections, {
          documentId: plan.site.documentId,
          slug: plan.site.slug,
        })
        report.plugins = sections.sections
        report.skippedPlugins = sections.skipped
      })
    )
  } catch (error) {
    await removeMedia(strapi, media.uploaded)
    throw error
  }
  return report
}

async function writeContent(
  strapi: Core.Strapi,
  plan: Plan,
  files: Map<string, number>,
  request: ImportRequest,
  report: ImportReport
): Promise<void> {
  const written = new Set<string>()
  // A document of the archive the target already holds can be referenced before it is rewritten.
  for (const key of plan.inArchive) if (plan.targetHas.has(key)) written.add(key)
  const context = deserialiseContext(strapi, plan, files, written)
  const shaOf = new Map([...files.entries()].map(([sha256, id]) => [id, sha256]))
  // The site, then the reusable blocks, so the pages that reference them link them in one write.
  const ordered = [...plan.types]
    .sort((a, b) => (a.uid === SITE_UID ? -1 : b.uid === SITE_UID ? 1 : byArchiveOrder(a, b)))
    .map((type) => {
      const count: ImportTypeReport = { created: 0, replaced: 0, deleted: 0, skipped: 0 }
      report.types[type.name] = count
      return { type, count }
    })
  const pending: [ArchivedType, ExportDocument][] = []
  for (const { type, count } of ordered) {
    for (const document of type.documents) {
      const outcome = await writeDocument(strapi, plan, type, document, context, shaOf)
      written.add(`${type.name}:${document.documentId}`)
      count[outcome.result] += 1
      if (outcome.pending) pending.push([type, document])
    }
  }
  // The references to documents written after them are linked now that every document exists.
  for (const [type, document] of pending) {
    await writeDocument(strapi, plan, type, document, context, shaOf)
  }
  if (request.mode === 'replace') {
    for (const { type, count } of ordered) {
      if (type.uid === SITE_UID) continue
      const kept = new Set(type.documents.map((document) => document.documentId))
      const rows = await siteRowsOf(strapi, type, plan.site, serialiseContext(strapi, plan, shaOf))
      for (const documentId of new Set(rows.map((row) => row.documentId))) {
        if (kept.has(documentId)) continue
        await strapi.documents(type.uid).delete({ documentId, locale: '*' })
        count.deleted += 1
      }
    }
  }
}

async function writeDocument(
  strapi: Core.Strapi,
  plan: Plan,
  type: ArchivedType,
  document: ExportDocument,
  context: DeserialiseContext,
  shaOf: Map<number, string>
): Promise<{ result: 'created' | 'replaced' | 'skipped'; pending: boolean }> {
  const isSite = type.uid === SITE_UID
  const documentId = isSite ? plan.site.documentId : document.documentId
  const query = strapi.db.query(type.uid)
  const { rows, desired, result } = await inspectDocument(strapi, plan, type, document, shaOf)
  const isDraftOnly = inspectDraftOnly(plan, type)
  if (result === 'skipped') return { result, pending: false }

  const documents = strapi.documents(type.uid)
  let exists = rows.length > 0
  let pending = false
  const put = async (version: ExportVersion, locale: string | undefined): Promise<void> => {
    const where = `${type.name} ${document.documentId} (${locale ?? 'no locale'})`
    const result = deserialiseData(type.attributes, version.data, context, where)
    pending ||= result.pending > 0
    const data: Record<string, unknown> = { ...result.data }
    if (!exists) {
      if (!isSite) data[SITE_ATTRIBUTE] = plan.site.documentId
      await documents.create(withoutUndefined({ locale, data: { ...data, documentId } }))
      exists = true
    } else {
      await asTemplateWrite(() => documents.update(withoutUndefined({ documentId, locale, data })))
    }
  }

  const locales = [...new Set(desired.map((version) => version.locale))].sort((a, b) =>
    a === plan.defaultLocale ? -1 : b === plan.defaultLocale ? 1 : compare(a ?? '', b ?? '')
  )
  for (const code of locales) {
    const locale = code ?? undefined
    const versions = desired.filter((version) => version.locale === code)
    const draft = versions.find((version) => version.status === 'draft')
    const published = versions.find((version) => version.status === 'published')
    if (!type.hasDrafts) {
      for (const version of versions.slice(0, 1)) await put(version, locale)
      continue
    }
    if (published) {
      // Strapi publishes the draft: the published data goes in first, the draft's after it.
      await put(published, locale)
      await documents.publish(withoutUndefined({ documentId, locale }))
      if (draft && canonical(draft.data) !== canonical(published.data)) await put(draft, locale)
    } else {
      if (draft) await put(draft, locale)
      // Unpublishing is publishing's permission too: a draft-only import leaves it as it is.
      if (!isDraftOnly && rows.some((row) => (row.locale ?? null) === code && row.publishedAt)) {
        await documents.unpublish(withoutUndefined({ documentId, locale }))
      }
    }
  }
  // The archive's versions replace the document's: a locale it does not hold is deleted.
  for (const code of new Set(rows.map((row) => row.locale ?? null))) {
    if (type.isLocalized && code && !locales.includes(code)) {
      await documents.delete({ documentId, locale: code })
    }
  }
  for (const version of desired) {
    await query.updateMany({
      where: {
        documentId,
        ...(type.isLocalized ? { locale: version.locale } : {}),
        publishedAt: version.status === 'published' ? { $notNull: true } : { $null: true },
      },
      data: {
        createdAt: version.createdAt ?? undefined,
        updatedAt: version.updatedAt ?? undefined,
        ...(version.status === 'published' ? { publishedAt: version.publishedAt } : {}),
      },
    })
  }
  return { result: rows.length > 0 ? 'replaced' : 'created', pending }
}
