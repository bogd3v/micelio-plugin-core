import type { Core, Schema, UID } from '@strapi/strapi'
import { populateOf } from '../block-settings/populate'
import {
  TEMPLATE_FIXED_ATTRIBUTE,
  TEMPLATE_ID_ATTRIBUTE,
  TEMPLATE_SAMPLES_ATTRIBUTE,
  TEMPLATE_VERSION_ATTRIBUTE,
} from '../constants/page-settings'
import { TEMPLATE_CODES } from '../constants/page-templates'
import { hasPageSettings } from '../page-settings'
import type { PageTarget } from '../services/page-templates'
import { SITE_ATTRIBUTE } from '../site-scope'
import type { TemplateBlock, TemplateOffer, TemplateSwitchPlan } from '../types/page-templates'
import { applyOffer, diffTemplates, planSwitch, storedMarksOf } from './changes'
import { asTemplateWrite } from './documents'
import { TemplateError } from './error'
import { attributesOfHost, contentTypeOfHost, read, revisionsOf, type Row } from './read'
import { samplesOf, thumbnailOf } from './rules'
import { blocksOf, siteIdOf, zoneEntries, type TemplateRow } from './schemas'
import { invalid } from './write-checks'
import { withoutUndefined } from '../utils/without-undefined'

/** What the Template tab shows for a page: its template, what changed since, what is fixed. */
export async function pageOffer(strapi: Core.Strapi, target: PageTarget): Promise<TemplateOffer> {
  const { draft } = await pageOf(strapi, target)
  return (await offerOf(strapi, draft)).offer
}

/**
 * Applies the structure changes of the page's template and answers the offer that is left.
 *
 * @throws {@link TemplateError} 404 for a page without a template to apply, 403 without the
 * permission to update its zone.
 */
export async function applyToPage(strapi: Core.Strapi, target: PageTarget): Promise<TemplateOffer> {
  const { uid, model, draft } = await pageOf(strapi, target)
  const { offer, row } = await offerOf(strapi, draft)
  if (!row || offer.version === null) {
    throw new TemplateError(404, TEMPLATE_CODES.notFound, 'The page has no template to apply')
  }
  const current = blocksOf(row)
  const base =
    revisionsOf(row).find((revision) => revision.version === offer.version)?.blocks ?? current
  const zone = zoneFor(model, target.uid, [...base, ...current])
  mayUpdate(target, draft, zone)
  const result = applyOffer(zoneEntries(draft[zone]), storedMarksOf(draft), base, current)
  const samples = samplesStoredIn(draft)
  await writePage(strapi, uid, target, {
    [zone]: result.zone,
    [TEMPLATE_VERSION_ATTRIBUTE]: Number(row.version),
    [TEMPLATE_FIXED_ATTRIBUTE]: result.fixed,
    [TEMPLATE_SAMPLES_ATTRIBUTE]: [
      ...new Set([...samples, ...samplesOf(attributesOfHost(strapi), result.added)]),
    ],
  })
  return (await offerOf(strapi, (await pageOf(strapi, target)).draft)).offer
}

/**
 * What switching the page to another template keeps, adds and drops; with `isDryRun` false it
 * does it.
 *
 * @throws {@link TemplateError} 404 for a template that is not of the page's site, 409 for a retired
 * one, 403 (only when it writes) without the permission to update the zone.
 */
export async function switchPage(
  strapi: Core.Strapi,
  target: PageTarget,
  templateId: string,
  isDryRun: boolean
): Promise<{ plan: TemplateSwitchPlan; offer: TemplateOffer }> {
  const { uid, model, draft } = await pageOf(strapi, target)
  const row = await read(strapi, templateId)
  const pageSite = siteIdOf(draft[SITE_ATTRIBUTE])
  const ownerId = row?.site?.documentId
  if (!row || (row.scope !== 'cms' && ownerId !== pageSite)) {
    throw new TemplateError(
      404,
      TEMPLATE_CODES.notFound,
      "There is no such template on the page's site"
    )
  }
  if (row.retired === true) {
    throw new TemplateError(
      409,
      TEMPLATE_CODES.retired,
      `The template "${String(row.name)}" is retired: no page switches to it`
    )
  }
  const blocks = blocksOf(row)
  const zone = zoneFor(model, target.uid, blocks)
  const planned = planSwitch(zoneEntries(draft[zone]), blocks)
  if (!isDryRun) {
    mayUpdate(target, draft, zone)
    const samples = samplesStoredIn(draft)
    await writePage(strapi, uid, target, {
      [zone]: planned.zone,
      [TEMPLATE_ID_ATTRIBUTE]: templateId,
      [TEMPLATE_VERSION_ATTRIBUTE]: Number(row.version),
      [TEMPLATE_FIXED_ATTRIBUTE]: planned.fixed,
      [TEMPLATE_SAMPLES_ATTRIBUTE]: [
        ...new Set([...samples, ...samplesOf(attributesOfHost(strapi), planned.added)]),
      ],
    })
  }
  return {
    plan: planned.plan,
    offer: (await offerOf(strapi, (await pageOf(strapi, target)).draft)).offer,
  }
}

/**
 * Lifts the page's fixed blocks and stops its offers: the page no longer records a template.
 *
 * @throws {@link TemplateError} 403 without the permission to update the page.
 */
export async function detachPage(strapi: Core.Strapi, target: PageTarget): Promise<TemplateOffer> {
  const { uid, draft } = await pageOf(strapi, target)
  mayUpdate(target, draft, '')
  await writePage(strapi, uid, target, {
    [TEMPLATE_ID_ATTRIBUTE]: null,
    [TEMPLATE_VERSION_ATTRIBUTE]: null,
    [TEMPLATE_FIXED_ATTRIBUTE]: [],
  })
  return (
    await offerOf(strapi, {
      ...draft,
      [TEMPLATE_ID_ATTRIBUTE]: null,
      [TEMPLATE_FIXED_ATTRIBUTE]: [],
    })
  ).offer
}

/** The draft of the page the Template tab acts on, with its blocks and the site it belongs to. */
async function pageOf(strapi: Core.Strapi, target: PageTarget) {
  const model = contentTypeOfHost(strapi, target.uid)
  if (!model || !hasPageSettings(model)) {
    throw invalid('uid', `${target.uid} is not a page type with page settings`)
  }
  const { uid } = model
  const site: { fields: string[] } = { fields: ['documentId'] }
  const populate = {
    ...populateOf(model.attributes, attributesOfHost(strapi)),
    [SITE_ATTRIBUTE]: site,
  }
  const draft: Row | null = await strapi.documents(uid).findOne(
    withoutUndefined({
      documentId: target.documentId,
      locale: target.locale ?? undefined,
      status: 'draft',
      populate,
    })
  )
  if (!draft) throw new TemplateError(404, TEMPLATE_CODES.notFound, 'There is no such page')
  if (target.mayRead && !target.mayRead(draft)) {
    throw new TemplateError(
      403,
      TEMPLATE_CODES.forbidden,
      `This needs the permission to read ${target.uid} in the Content Manager.`
    )
  }
  return { uid, model, draft }
}

/** The dynamic zone of a page type that accepts every component of `blocks`. */
function zoneFor(
  model: Pick<Schema.ContentType, 'attributes'>,
  uid: string,
  blocks: readonly Pick<TemplateBlock, 'component'>[]
): string {
  const zone = Object.entries(
    model.attributes as Record<string, { type?: string; components?: string[] }>
  ).find(
    ([, attribute]) =>
      attribute.type === 'dynamiczone' &&
      blocks.every((block) => attribute.components?.includes(block.component))
  )?.[0]
  if (!zone) throw invalid('uid', `${uid} has no zone that accepts every block of the template`)
  return zone
}

// Only spread into the next list: what the page stores goes back as it is.
const samplesStoredIn = (draft: Row): unknown[] => {
  const samples = draft[TEMPLATE_SAMPLES_ATTRIBUTE]
  return Array.isArray(samples) ? samples : []
}

const mayUpdate = (target: PageTarget, draft: Row, zone: string) => {
  if (target.mayUpdate && !target.mayUpdate(draft, zone)) {
    throw new TemplateError(
      403,
      TEMPLATE_CODES.forbidden,
      `This needs the permission to update ${zone} on ${target.uid} in the Content Manager.`
    )
  }
}

async function offerOf(
  strapi: Core.Strapi,
  draft: Row
): Promise<{ offer: TemplateOffer; row: TemplateRow | null }> {
  const templateId = draft[TEMPLATE_ID_ATTRIBUTE]
  const version = Number(draft[TEMPLATE_VERSION_ATTRIBUTE]) || null
  const fixed = storedMarksOf(draft)
  const startedAt = typeof draft.createdAt === 'string' ? draft.createdAt : null
  if (typeof templateId !== 'string' || templateId === '') {
    return {
      row: null,
      offer: {
        isLinked: false,
        template: null,
        version: null,
        startedAt: null,
        changes: [],
        fixed,
      },
    }
  }
  const row = await read(strapi, templateId)
  if (!row) {
    return {
      row: null,
      offer: { isLinked: true, template: null, version, startedAt, changes: [], fixed },
    }
  }
  const current = Number(row.version)
  const base = revisionsOf(row).find((revision) => revision.version === version)?.blocks
  const changes =
    version !== null && version < current && base ? diffTemplates(base, blocksOf(row)) : []
  return {
    row,
    offer: {
      isLinked: true,
      template: {
        id: row.documentId,
        name: String(row.name),
        version: current,
        retired: row.retired === true,
        thumbnail: thumbnailOf(blocksOf(row)),
      },
      version,
      startedAt,
      changes,
      fixed,
    },
  }
}

async function writePage(
  strapi: Core.Strapi,
  uid: UID.ContentType,
  target: PageTarget,
  data: Record<string, unknown>
): Promise<void> {
  await asTemplateWrite(() =>
    strapi.documents(uid).update(
      withoutUndefined({
        documentId: target.documentId,
        locale: target.locale ?? undefined,
        data,
      })
    )
  )
}
