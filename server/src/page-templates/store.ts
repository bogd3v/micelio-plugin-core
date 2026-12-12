import type { Core, UID } from '@strapi/strapi'
import {
  PAGE_TEMPLATE_UID,
  TEMPLATE_CODES,
  TEMPLATE_FORMAT,
  TEMPLATE_NAME_MAX_LENGTH,
} from '../constants/page-templates'
import type { PageTemplatesService, TemplateSite } from '../services/page-templates'
import { SITE_ATTRIBUTE } from '../site-scope'
import type {
  TemplateBlock,
  TemplateCause,
  TemplateDocument,
  TemplateSummary,
} from '../types/page-templates'
import { diffTemplates } from './changes'
import { TemplateError } from './error'
import {
  attributesOfHost,
  mustRead,
  read,
  revisionsOf,
  siteOfRow,
  summaryOf,
  templateQuery,
  type Row,
} from './read'
import { parseTemplateBlocks, thumbnailOf } from './rules'
import { evaluate, invalid, mustBeEditable } from './write-checks'
import { withoutUndefined } from '../utils/without-undefined'

/** Creates the row of a template that passed its checks, with the first entry of its history. */
export async function store(
  strapi: Core.Strapi,
  site: TemplateSite,
  template: TemplateDocument,
  made: { cause: TemplateCause; source?: string; by?: string }
): Promise<TemplateSummary> {
  const created = (await strapi.documents(PAGE_TEMPLATE_UID as UID.ContentType).create({
    data: {
      name: template.name,
      description: template.description,
      scope: template.scope,
      origin: 'site',
      pageTypes: template.pageTypes,
      blocks: template.blocks,
      version: template.version,
      thumbnail: thumbnailOf(template.blocks),
      history: [
        {
          version: template.version,
          at: new Date().toISOString(),
          by: made.by ?? null,
          cause: made.cause,
          ...(made.source ? { source: made.source } : {}),
          changes: [],
          blocks: template.blocks,
        },
      ],
      [SITE_ATTRIBUTE]: site.documentId,
    } as never,
  })) as unknown as Row
  return summaryOf((await read(strapi, created.documentId))!)
}

/** Saves the builder's blocks as the next version: {@link PageTemplatesService.update}. */
export async function updateTemplate(
  strapi: Core.Strapi,
  documentId: string,
  edit: Parameters<PageTemplatesService['update']>[1],
  by?: string
): Promise<TemplateSummary> {
  const row = await mustRead(strapi, documentId)
  mustBeEditable(row)
  if (Number(row.version) !== edit.expectedVersion) {
    throw new TemplateError(
      409,
      TEMPLATE_CODES.versionConflict,
      `The template is at version ${Number(row.version)}, not ${edit.expectedVersion}: someone saved it first`
    )
  }
  const blocks = parseTemplateBlocks(edit.blocks, attributesOfHost(strapi))
  if ('field' in blocks) throw invalid(blocks.field, blocks.detail)
  const before = row.blocks as TemplateBlock[]
  if (JSON.stringify(before) === JSON.stringify(blocks)) return summaryOf(row)
  const pageTypes = Array.isArray(row.pageTypes) ? (row.pageTypes as string[]) : []
  const { failure } = await evaluate(
    strapi,
    siteOfRow(row),
    {
      name: String(row.name),
      pageTypes,
      scope: row.scope === 'cms' ? 'cms' : 'site',
      blocks,
    },
    documentId
  )
  if (failure) throw failure
  const version = Number(row.version) + 1
  await strapi.documents(PAGE_TEMPLATE_UID as UID.ContentType).update({
    documentId,
    data: {
      blocks,
      version,
      thumbnail: thumbnailOf(blocks),
      history: [
        ...revisionsOf(row),
        {
          version,
          at: new Date().toISOString(),
          by: by ?? null,
          cause: 'edit',
          changes: diffTemplates(before, blocks),
          blocks,
        },
      ],
    } as never,
  })
  return summaryOf((await read(strapi, documentId))!)
}

/** Hides a template from New page, or shows it again: {@link PageTemplatesService.retire}. */
export async function retireTemplate(
  strapi: Core.Strapi,
  documentId: string,
  retired: boolean
): Promise<TemplateSummary> {
  const row = await mustRead(strapi, documentId)
  mustBeEditable(row)
  await strapi
    .documents(PAGE_TEMPLATE_UID as UID.ContentType)
    .update({ documentId, data: { retired } as never })
  return summaryOf((await read(strapi, documentId))!)
}

/** Copies a template to `site` under a free name: {@link PageTemplatesService.duplicate}. */
export async function duplicateTemplate(
  strapi: Core.Strapi,
  documentId: string,
  site: TemplateSite,
  by?: string
): Promise<TemplateSummary> {
  const row = await mustRead(strapi, documentId)
  let name = `${String(row.name)} (copy)`.slice(0, TEMPLATE_NAME_MAX_LENGTH)
  for (
    let n = 2;
    (await templateQuery(strapi).count({
      where: { name, site: { documentId: site.documentId } },
    })) > 0;
    n += 1
  ) {
    name = `${String(row.name).slice(0, TEMPLATE_NAME_MAX_LENGTH - 10)} (copy ${n})`
  }
  const template: TemplateDocument = {
    format: TEMPLATE_FORMAT,
    name,
    description: typeof row.description === 'string' ? row.description : '',
    pageTypes: Array.isArray(row.pageTypes) ? (row.pageTypes as string[]) : [],
    scope: 'site',
    origin: 'site',
    version: 1,
    blocks: structuredClone(row.blocks as TemplateBlock[]),
  }
  const { failure } = await evaluate(strapi, site, template)
  if (failure) throw failure
  return store(
    strapi,
    site,
    template,
    withoutUndefined({ cause: 'duplicate', source: String(row.name), by })
  )
}
