import type { Core, Schema, UID } from '@strapi/strapi'
import { z } from 'zod'
import type { PluginConfig } from '../config'
import { TEMPLATE_ID_ATTRIBUTE, TEMPLATE_VERSION_ATTRIBUTE } from '../constants/page-settings'
import { PAGE_TEMPLATE_UID, TEMPLATE_CODES } from '../constants/page-templates'
import { SITE_UID } from '../constants/site'
import { hasPageSettings } from '../page-settings'
import type { TemplateSite } from '../services/page-templates'
import type {
  TemplateBlock,
  TemplateEditable,
  TemplateManaged,
  TemplatePage,
  TemplateRevision,
  TemplateSummary,
} from '../types/page-templates'
import { readAs } from '../utils/shape'
import { TemplateError } from './error'
import { costKbOf, optionsSummary, thumbnailOf, type AttributesOf } from './rules'
import { blocksOf, historyOf, pageTypesOf, templateRowSchema, type TemplateRow } from './schemas'
import { withoutUndefined } from '../utils/without-undefined'

/** A page as the document service answers it. */
export interface Row extends Record<string, unknown> {
  documentId: string
}

const withSite = { site: { select: ['documentId', 'slug'] } }

/** The attributes of the host's components, as the pure template rules read them. */
export function attributesOfHost(strapi: Core.Strapi): AttributesOf {
  const isComponent = (uid: string): uid is UID.Component => uid in strapi.components
  return (uid) => (isComponent(uid) ? strapi.components[uid]?.attributes : undefined)
}

/** Whether the host has a content type with this UID. */
export function isContentTypeUid(strapi: Core.Strapi, uid: string): uid is UID.ContentType {
  return uid in strapi.contentTypes
}

/** The content type of the host with this UID, or `undefined` when there is none. */
export function contentTypeOfHost(
  strapi: Core.Strapi,
  uid: string
): Schema.ContentType | undefined {
  return isContentTypeUid(strapi, uid) ? strapi.contentType(uid) : undefined
}

/** The database query of the page templates. */
export function templateQuery(strapi: Core.Strapi): ReturnType<Core.Strapi['db']['query']> {
  return strapi.db.query(PAGE_TEMPLATE_UID)
}

/** The page weight budgets of the configuration. */
export function budgetsOf(strapi: Core.Strapi): PluginConfig['budgets'] {
  return strapi.config.get<PluginConfig['budgets']>('plugin::micelio.budgets')
}

/** The site with this `slug`, or `null` when there is none. */
export async function siteOf(strapi: Core.Strapi, slug: string): Promise<TemplateSite | null> {
  const found: unknown = await strapi.db
    .query(SITE_UID)
    .findOne({ where: { slug }, select: ['documentId', 'slug', 'name'] })
  const schema = z.looseObject({
    documentId: z.string(),
    slug: z.string(),
    name: z.string().nullish(),
  })
  const row = readAs(schema.nullable(), found, 'the site')
  return row
    ? withoutUndefined({ documentId: row.documentId, slug: row.slug, name: row.name })
    : null
}

/** What the gallery and the service answer for a template row read with its site. */
export function summaryOf(row: TemplateRow): TemplateSummary {
  const blocks = blocksOf(row)
  return {
    id: row.documentId,
    name: String(row.name),
    description: typeof row.description === 'string' ? row.description : '',
    pageTypes: pageTypesOf(row),
    scope: row.scope === 'cms' ? 'cms' : 'site',
    origin: row.origin === 'theme' ? 'theme' : 'site',
    version: Number(row.version),
    retired: row.retired === true,
    kb: costKbOf(blocks),
    site: row.site?.slug ?? '',
    blocks: blocks.map((block) => ({
      block: block.block,
      options: optionsSummary(block),
      content: block.content,
      fixed: block.fixed,
    })),
    thumbnail: thumbnailOf(blocks),
  }
}

/** The row of the template `documentId` with its site, or `null`. */
export async function read(strapi: Core.Strapi, documentId: string): Promise<TemplateRow | null> {
  const found: unknown = await templateQuery(strapi).findOne({
    where: { documentId },
    populate: withSite,
  })
  return readAs(templateRowSchema.nullable(), found, 'a page template')
}

/**
 * The row of the template `documentId` with its site.
 *
 * @throws {@link TemplateError} 404 when there is none.
 */
export async function mustRead(strapi: Core.Strapi, documentId: string): Promise<TemplateRow> {
  const row = await read(strapi, documentId)
  if (!row) throw new TemplateError(404, TEMPLATE_CODES.notFound, 'There is no such template')
  return row
}

/** The site a template row, read with its site, belongs to. */
export function siteOfRow(row: TemplateRow): TemplateSite {
  return { documentId: String(row.site?.documentId ?? ''), slug: String(row.site?.slug ?? '') }
}

/** The versions a template went through; one made before the history was kept has only its current one. */
export function revisionsOf(row: TemplateRow): (TemplateRevision & { blocks: TemplateBlock[] })[] {
  return (
    historyOf(row) ?? [
      {
        version: Number(row.version),
        at: String(row.createdAt ?? new Date().toISOString()),
        by: null,
        cause: 'save',
        changes: [],
        blocks: blocksOf(row),
      },
    ]
  )
}

/** The rows a site may see, its own and the CMS-wide ones, by name. */
async function rowsOf(strapi: Core.Strapi, site: TemplateSite): Promise<TemplateRow[]> {
  const found: unknown = await templateQuery(strapi).findMany({
    where: { $or: [{ site: { documentId: site.documentId } }, { scope: 'cms' }] },
    populate: withSite,
    orderBy: { name: 'asc' },
  })
  return readAs(z.array(templateRowSchema), found, 'the page templates')
}

/** The templates a site may start a page from: its own and the CMS-wide ones that are not retired, by name. */
export async function listTemplates(
  strapi: Core.Strapi,
  site: TemplateSite
): Promise<TemplateSummary[]> {
  const rows = await rowsOf(strapi, site)
  return rows.filter((row) => row.retired !== true).map(summaryOf)
}

/** The template `documentId`, or `null`. */
export async function getTemplate(
  strapi: Core.Strapi,
  documentId: string
): Promise<TemplateSummary | null> {
  const row = await read(strapi, documentId)
  return row ? summaryOf(row) : null
}

/** Every template of a site with its pages and history: `manage` of the `pageTemplates` service. */
export async function manageTemplates(
  strapi: Core.Strapi,
  site: TemplateSite,
  mayRead?: (uid: string) => boolean
): Promise<TemplateManaged[]> {
  const rows = await rowsOf(strapi, site)
  const usage = await usageOf(strapi, mayRead)
  return rows.map((row) => {
    const pages = (usage.get(row.documentId) ?? []).sort((a, b) => a.title.localeCompare(b.title))
    return {
      ...summaryOf(row),
      usage: { count: pages.length, pages: pages.slice(0, 50) },
      history: revisionsOf(row)
        .map(({ blocks: _blocks, ...revision }) => revision)
        .sort((a, b) => b.version - a.version),
    }
  })
}

/** A template as the builder edits it; `null` when there is none. */
export async function templateDetail(
  strapi: Core.Strapi,
  documentId: string
): Promise<TemplateEditable | null> {
  const row = await read(strapi, documentId)
  if (!row) return null
  return {
    id: row.documentId,
    name: String(row.name),
    version: Number(row.version),
    site: siteOfRow(row).slug,
    origin: row.origin === 'theme' ? 'theme' : 'site',
    retired: row.retired === true,
    pageTypes: pageTypesOf(row),
    blocks: blocksOf(row),
  }
}

/** Every page made from a template and still linked to it, by template. */
async function usageOf(
  strapi: Core.Strapi,
  mayRead?: (uid: string) => boolean
): Promise<Map<string, TemplatePage[]>> {
  const usage = new Map<string, TemplatePage[]>()
  for (const uid of Object.keys(strapi.contentTypes)) {
    const model = contentTypeOfHost(strapi, uid)
    if (!model || !hasPageSettings(model) || (mayRead && !mayRead(uid))) continue
    const names = Object.keys(model.attributes)
    const fields = ['title', 'slug', TEMPLATE_ID_ATTRIBUTE, TEMPLATE_VERSION_ATTRIBUTE].filter(
      (name) => names.includes(name)
    )
    const filters = { [TEMPLATE_ID_ATTRIBUTE]: { $notNull: true } }
    const service = strapi.documents(model.uid)
    const drafts: Row[] = await service.findMany({
      filters,
      fields,
      status: 'draft',
      locale: '*',
    })
    const live: Row[] = await service.findMany({
      filters,
      fields: [TEMPLATE_ID_ATTRIBUTE],
      status: 'published',
      locale: '*',
    })
    const published = new Set(live.map((page) => `${page.documentId}|${String(page.locale)}`))
    for (const page of drafts) {
      const id = String(page[TEMPLATE_ID_ATTRIBUTE])
      const list = usage.get(id) ?? []
      // The host types its own title and slug: whatever they hold is shown as text.
      const title: unknown = page.title ?? page.slug ?? page.documentId
      list.push({
        uid,
        documentId: page.documentId,
        locale: typeof page.locale === 'string' ? page.locale : null,
        title: String(title),
        version: Number(page[TEMPLATE_VERSION_ATTRIBUTE]) || 1,
        state: published.has(`${page.documentId}|${String(page.locale)}`) ? 'published' : 'draft',
      })
      usage.set(id, list)
    }
  }
  return usage
}
