import type { Core } from '@strapi/strapi'
import { BLOCKS, type Block } from '../../../contract/blocks'
import { populateOf } from '../block-settings/populate'
import { knownPageTypes } from '../block-settings/rules'
import { TEMPLATE_CODES, TEMPLATE_FORMAT } from '../constants/page-templates'
import type { PageTemplatesService, TemplateRequest } from '../services/page-templates'
import { SITE_ATTRIBUTE } from '../site-scope'
import type {
  BlockChoice,
  TemplateBlock,
  TemplateDocument,
  TemplateInspection,
  TemplateSummary,
} from '../types/page-templates'
import { TemplateError } from './error'
import { attributesOfHost, budgetsOf, contentTypeOfHost, type Row } from './read'
import { blockOfComponent, optionsSummary, shapeContent } from './rules'
import { siteIdOf, zoneEntries } from './schemas'
import { store } from './store'
import { evaluate, invalid, validated } from './write-checks'
import { withoutUndefined } from '../utils/without-undefined'

/** What the Save as template dialog shows for a page: {@link PageTemplatesService.inspect}. */
export async function inspectPage(
  strapi: Core.Strapi,
  request: Parameters<PageTemplatesService['inspect']>[0]
): Promise<TemplateInspection> {
  const { draft, entries } = await source(strapi, request)
  const blocks = structureOf(strapi, entries, request.blocks)
  const pageType = pageTypeOf(draft, request)
  const known = knownPageTypes(budgetsOf(strapi), request.site.slug)
  const pageTypes = request.pageTypes ?? [known.includes(pageType) ? pageType : 'standard']
  const { checks, kb } = await evaluate(strapi, request.site, {
    name: (request.name ?? '').trim(),
    pageTypes,
    scope: request.scope,
    blocks,
  })
  return {
    title: titleOf(draft, request),
    siteName: request.site.name ?? request.site.slug,
    pageType,
    blocks: blocks.map((block, index) => ({
      block: block.block,
      options: optionsSummary(block),
      items: entries
        .slice(index, index + 1)
        .flatMap(({ entry }) => Object.values(entry))
        .reduce<number>((count, value) => count + (Array.isArray(value) ? value.length : 0), 0),
      isIsland: isIsland(block.block),
    })),
    kb,
    checks,
  }
}

/** Whether the catalogue gives the block an island: it says `null` for a block without one. */
function isIsland(id: string): boolean {
  const island = BLOCKS.find((entry) => entry.id === id)?.cost.island
  return island !== null && island !== undefined
}

/** Saves a page's blocks as a template at version 1: {@link PageTemplatesService.save}. */
export async function saveFromPage(
  strapi: Core.Strapi,
  request: TemplateRequest
): Promise<TemplateSummary> {
  const { name, description, pageTypes } = validated(strapi, request)
  const { draft, entries } = await source(strapi, request)
  const blocks = structureOf(strapi, entries, request.blocks)
  const types = pageTypes.length > 0 ? pageTypes : [pageTypeOf(draft, request)]
  const template: TemplateDocument = {
    format: TEMPLATE_FORMAT,
    name,
    description,
    pageTypes: types,
    scope: request.scope,
    origin: 'site',
    version: 1,
    blocks,
  }
  const { failure } = await evaluate(strapi, request.site, template)
  if (failure) throw failure
  return store(
    strapi,
    request.site,
    template,
    withoutUndefined({
      cause: 'save',
      source: titleOf(draft, request),
      by: request.by,
    })
  )
}

/** The page the template is made from: its draft and the blocks of the catalogue it holds. */
async function source(
  strapi: Core.Strapi,
  request: Pick<TemplateRequest, 'uid' | 'documentId' | 'locale' | 'site' | 'mayRead'>
) {
  const model = contentTypeOfHost(strapi, request.uid)
  if (!model) throw invalid('uid', `There is no content type ${request.uid}`)
  const site: { fields: string[] } = { fields: ['documentId'] }
  const populate = {
    ...populateOf(model.attributes, attributesOfHost(strapi)),
    [SITE_ATTRIBUTE]: site,
  }
  const draft: Row | null = await strapi.documents(model.uid).findOne(
    withoutUndefined({
      documentId: request.documentId,
      locale: request.locale ?? undefined,
      status: 'draft',
      populate,
    })
  )
  if (!draft || siteIdOf(draft[SITE_ATTRIBUTE]) !== request.site.documentId) {
    throw new TemplateError(404, TEMPLATE_CODES.notFound, 'There is no such page on this site')
  }
  if (request.mayRead && !request.mayRead(draft)) {
    throw new TemplateError(
      403,
      TEMPLATE_CODES.forbidden,
      `This needs the permission to read ${request.uid} in the Content Manager.`
    )
  }
  const zones = Object.entries(model.attributes as Record<string, { type?: string }>)
    .filter(([, attribute]) => attribute.type === 'dynamiczone')
    .map(([name]) => ({
      name,
      entries: zoneEntries(draft[name]).flatMap((entry) => {
        const block = blockOfComponent(String(entry.__component))
        return block ? [{ entry, block }] : []
      }),
    }))
  // A zone the template takes blocks from is copied whole (options and text): the role must read it.
  const unread = zones.find(
    ({ name, entries }) => entries.length > 0 && request.mayRead && !request.mayRead(draft, name)
  )
  if (unread) {
    throw new TemplateError(
      403,
      TEMPLATE_CODES.forbidden,
      `This needs the permission to read ${unread.name} of ${request.uid} in the Content Manager.`
    )
  }
  return { draft, entries: zones.flatMap(({ entries }) => entries) }
}

/** The page's title as the caller may read it: the first of `title`, `name` and `slug`, else the document id. */
function titleOf(draft: Row, request: Pick<TemplateRequest, 'documentId' | 'mayRead'>): string {
  const title = (['title', 'name', 'slug'] as const)
    .filter((field) => !request.mayRead || request.mayRead(draft, field))
    .map((field) => draft[field])
    .find((value): value is string => typeof value === 'string' && value !== '')
  return title ?? request.documentId
}

/** The page's type as the caller may read it; `standard` when it is unset or the caller may not read it. */
function pageTypeOf(draft: Row, request: Pick<TemplateRequest, 'mayRead'>): string {
  const readable = !request.mayRead || request.mayRead(draft, 'pageType')
  return readable && typeof draft.pageType === 'string' ? draft.pageType : 'standard'
}

function structureOf(
  strapi: Core.Strapi,
  entries: { entry: Record<string, unknown>; block: Block }[],
  choices: BlockChoice[] | undefined
): TemplateBlock[] {
  if (choices && choices.length !== entries.length) {
    throw invalid(
      'blocks',
      `The page holds ${entries.length} blocks and ${choices.length} choices came`
    )
  }
  return entries.map(({ entry, block }, index) => {
    const choice = choices?.[index] ?? { content: 'sample', fixed: false }
    return {
      block: block.id,
      component: block.schema.component,
      content: choice.content,
      fixed: choice.fixed,
      data: shapeContent(attributesOfHost(strapi), block.schema.component, entry, choice.content),
    }
  })
}
