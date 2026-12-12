import type { Core } from '@strapi/strapi'
import { TEMPLATE_CODES, TEMPLATE_FORMAT } from '../constants/page-templates'
import type { TemplateSite } from '../services/page-templates'
import type { TemplateBlock, TemplateDocument, TemplateSummary } from '../types/page-templates'
import { TemplateError } from './error'
import { attributesOfHost, read } from './read'
import { parseTemplateDocument } from './rules'
import { store } from './store'
import { evaluate, invalid, validated } from './write-checks'
import { withoutUndefined } from '../utils/without-undefined'

/**
 * The JSON document of a template, which {@link importTemplate} reads back.
 *
 * @throws {@link TemplateError} 404 when there is no such template.
 */
export async function exportTemplate(
  strapi: Core.Strapi,
  documentId: string
): Promise<TemplateDocument> {
  const row = await read(strapi, documentId)
  if (!row) throw new TemplateError(404, TEMPLATE_CODES.notFound, 'There is no such template')
  return {
    format: TEMPLATE_FORMAT,
    name: String(row.name),
    description: typeof row.description === 'string' ? row.description : '',
    pageTypes: Array.isArray(row.pageTypes) ? (row.pageTypes as string[]) : [],
    scope: row.scope === 'cms' ? 'cms' : 'site',
    origin: row.origin === 'theme' ? 'theme' : 'site',
    version: Number(row.version),
    blocks: row.blocks as TemplateBlock[],
  }
}

/**
 * Stores an exported template on a site, as the same template: its name, blocks and version. The
 * checks of a save apply to it.
 *
 * @param raw - The parsed JSON.
 * @param scope - Where it is available; the document's own when absent.
 * @throws {@link TemplateError} for a document that is not a template, or any refusal of a save.
 */
export async function importTemplate(
  strapi: Core.Strapi,
  raw: unknown,
  site: TemplateSite,
  scope?: 'site' | 'cms',
  by?: string
): Promise<TemplateSummary> {
  const parsed = parseTemplateDocument(raw, attributesOfHost(strapi), TEMPLATE_FORMAT)
  if ('field' in parsed) throw invalid(parsed.field, parsed.detail)
  const template = { ...parsed, scope: scope ?? parsed.scope }
  validated(strapi, { ...template, site, uid: '', documentId: '' })
  const { failure } = await evaluate(strapi, site, template)
  if (failure) throw failure
  return store(strapi, site, template, withoutUndefined({ cause: 'import', by }))
}
