import type { Core } from '@strapi/strapi'
import {
  TEMPLATE_FIXED_ATTRIBUTE,
  TEMPLATE_ID_ATTRIBUTE,
  TEMPLATE_SAMPLES_ATTRIBUTE,
  TEMPLATE_VERSION_ATTRIBUTE,
} from '../constants/page-settings'
import { TEMPLATE_CODES } from '../constants/page-templates'
import { hasPageSettings } from '../page-settings'
import type { PageRequest, PageTemplatesService } from '../services/page-templates'
import { SITE_ATTRIBUTE } from '../site-scope'
import { fixedMarksOf } from './changes'
import { TemplateError } from './error'
import { attributesOfHost, contentTypeOfHost, read } from './read'
import { samplesOf, slugOf } from './rules'
import { blocksOf, pageTypesOf } from './schemas'
import { invalid } from './write-checks'

/** Creates a draft page from a template: {@link PageTemplatesService.createPage}. */
export async function createPage(
  strapi: Core.Strapi,
  templateId: string,
  request: PageRequest
): ReturnType<PageTemplatesService['createPage']> {
  const row = await read(strapi, templateId)
  const ownerId = row?.site?.documentId
  if (!row || (row.scope !== 'cms' && ownerId !== request.site.documentId)) {
    throw new TemplateError(404, TEMPLATE_CODES.notFound, 'There is no such template on this site')
  }
  if (row.retired === true) {
    throw new TemplateError(
      409,
      TEMPLATE_CODES.retired,
      `The template "${String(row.name)}" is retired: no new page starts from it`
    )
  }
  const model = contentTypeOfHost(strapi, request.uid)
  if (!model || !hasPageSettings(model)) {
    throw invalid('uid', `${request.uid} is not a page type with page settings`)
  }
  const { uid } = model
  const blocks = blocksOf(row)
  const attributes = model.attributes as Record<string, { type?: string; components?: string[] }>
  const zone = Object.entries(attributes).find(
    ([, attribute]) =>
      attribute.type === 'dynamiczone' &&
      blocks.every((block) => attribute.components?.includes(block.component))
  )?.[0]
  if (!zone)
    throw invalid('uid', `${request.uid} has no zone that accepts every block of the template`)

  const types = pageTypesOf(row)
  const title = (request.title ?? '').trim() || String(row.name)
  const data: Record<string, unknown> = {
    [SITE_ATTRIBUTE]: request.site.documentId,
    [zone]: blocks.map((block) => ({
      __component: block.component,
      ...structuredClone(block.data),
    })),
    pageType: types[0] ?? 'standard',
    [TEMPLATE_ID_ATTRIBUTE]: templateId,
    [TEMPLATE_VERSION_ATTRIBUTE]: Number(row.version),
    [TEMPLATE_SAMPLES_ATTRIBUTE]: samplesOf(attributesOfHost(strapi), blocks),
    [TEMPLATE_FIXED_ATTRIBUTE]: fixedMarksOf(blocks),
  }
  if ('title' in attributes) data.title = title
  if ('slug' in attributes) {
    const base = slugOf(title)
    let slug = base
    for (let n = 2; (await strapi.db.query(uid).count({ where: { slug } })) > 0; n += 1) {
      slug = `${base}-${n}`
    }
    data.slug = slug
  }
  if (request.mayWrite) {
    const kept = await request.mayWrite(data)
    const refused = [zone, 'title', 'slug', 'pageType'].find(
      (field) => field in data && JSON.stringify(kept[field]) !== JSON.stringify(data[field])
    )
    if (refused) {
      throw new TemplateError(
        403,
        TEMPLATE_CODES.forbidden,
        `This needs the permission to create ${refused} on ${request.uid} in the Content Manager.`
      )
    }
  }
  const created: { documentId: string; locale?: string | null } = await strapi
    .documents(uid)
    .create({ data, ...(request.locale ? { locale: request.locale } : {}) })
  return { uid: request.uid, documentId: created.documentId, locale: created.locale ?? null }
}
