import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import { BLOCKS } from '../../../contract/blocks'
import { BlockOptionError } from '../block-options/error'
import { findBlockOptionViolation } from '../block-options/rules'
import { modulesOf } from '../block-settings/check'
import { findBlockNotAllowed, knownPageTypes, settingOf } from '../block-settings/rules'
import { budgetKbOf } from '../budget/rules'
import { BLOCK_SETTING_UID } from '../constants/blocks'
import {
  TEMPLATE_CODES,
  TEMPLATE_DESCRIPTION_MAX_LENGTH,
  TEMPLATE_NAME_MAX_LENGTH,
} from '../constants/page-templates'
import { SITE_UID } from '../constants/site'
import type { TemplateRequest, TemplateSite } from '../services/page-templates'
import type { TemplateCheck, TemplateDocument } from '../types/page-templates'
import { TemplateError } from './error'
import { budgetsOf, templateQuery } from './read'
import { costKbOf } from './rules'
import type { TemplateRow } from './schemas'
import { readAs } from '../utils/shape'
import { withoutUndefined } from '../utils/without-undefined'

/** The refusal of a malformed request, naming its `field`. */
export function invalid(field: string, detail: string): TemplateError {
  return new TemplateError(400, TEMPLATE_CODES.invalid, detail, { field })
}

/**
 * Every check of a template, each with what makes it fail.
 *
 * @param editing - The template being edited: it does not take its own name.
 * @returns The checks, the structure's weight in kB, and as `failure` the error of the first check
 * that refuses, which the caller throws before it writes.
 */
export async function evaluate(
  strapi: Core.Strapi,
  site: TemplateSite,
  template: Pick<TemplateDocument, 'name' | 'pageTypes' | 'scope' | 'blocks'>,
  editing?: string
): Promise<{ checks: TemplateCheck[]; failure?: Error; kb: number }> {
  const kb = costKbOf(template.blocks)
  const checks: TemplateCheck[] = []
  let failure: Error | undefined
  const refuse = (error: Error) => (failure ??= error)

  const violation = findBlockOptionViolation(
    template.blocks.map((block) => ({ __component: block.component, ...block.data }))
  )
  checks.push({
    id: 'options',
    ok: violation === null,
    detail: violation
      ? `The ${violation.block} block has no ${violation.option} "${String(violation.value)}"`
      : 'Every option is one the catalogue offers',
  })
  if (violation) refuse(new BlockOptionError(violation))

  const [firstType = 'standard', ...otherTypes] = template.pageTypes
  const types = [firstType, ...otherTypes]
  let budgetCheck: TemplateCheck = {
    id: 'budget',
    ok: true,
    detail: `${kb} kB of ${budgetKbOf(budgetsOf(strapi), site.slug, firstType)} kB ${firstType} budget (before content)`,
  }
  for (const type of types) {
    const budgetKb = budgetKbOf(budgetsOf(strapi), site.slug, type)
    if (kb > budgetKb) {
      budgetCheck = {
        id: 'budget',
        ok: false,
        detail: `${kb} kB is over the ${budgetKb} kB ${type} budget before any content`,
      }
      refuse(
        new TemplateError(400, TEMPLATE_CODES.overBudget, budgetCheck.detail, {
          pageType: type,
          budgetKb,
          kb,
        })
      )
      break
    }
  }
  checks.push(budgetCheck)

  const islands = template.blocks.filter((block) => {
    return BLOCKS.find((entry) => entry.id === block.block)?.cost.island
  })
  checks.push({
    id: 'islands',
    ok: true,
    detail:
      islands.length === 0
        ? 'No island, no static alternative to require'
        : `${islands.map((block) => block.block).join(', ')}: a page made from it fills in the static alternative before review`,
  })

  const sites = template.scope === 'cms' ? await everySite(strapi) : [site]
  let scopeCheck: TemplateCheck = {
    id: 'scope',
    ok: true,
    detail:
      template.scope === 'cms'
        ? `Every block is enabled on all ${sites.length} sites`
        : `Every block is enabled on ${site.slug}`,
  }
  scan: for (const other of sites) {
    const settings = await settingsOf(strapi, other)
    const modules = await modulesOf(strapi, other.documentId)
    // The column of the slug can hold `null`: the refusal still names the site.
    const slug = String(other.slug)
    for (const type of types) {
      const found = findBlockNotAllowed(
        template.blocks.map((block) => block.block),
        [],
        settings,
        type,
        modules
      )
      if (!found) continue
      const reason =
        found.reason === 'moduleOff'
          ? `needs the ${found.module} module, which is off on ${slug}`
          : found.reason === 'disabled'
            ? `is disabled on ${slug}`
            : `is not allowed on ${type} pages of ${slug}`
      scopeCheck = { id: 'scope', ok: false, detail: `The ${found.block} block ${reason}` }
      refuse(
        new TemplateError(400, TEMPLATE_CODES.blockNotAllowed, scopeCheck.detail, {
          site: other.slug,
          block: found.block,
          reason: found.reason,
          ...(found.pageType ? { pageType: found.pageType } : {}),
        })
      )
      break scan
    }
  }
  checks.push(scopeCheck)

  const taken =
    template.name !== '' &&
    (await templateQuery(strapi).count({
      where: {
        name: { $eqi: template.name },
        site: { documentId: site.documentId },
        ...(editing ? { documentId: { $ne: editing } } : {}),
      },
    })) > 0
  checks.push({
    id: 'name',
    ok: !taken,
    detail: taken
      ? `A template named ${template.name} exists on ${site.slug}`
      : `Name is unique on ${site.slug}`,
  })
  if (taken) {
    refuse(
      new TemplateError(
        409,
        TEMPLATE_CODES.nameTaken,
        `A template named "${template.name}" already exists on ${site.slug}`
      )
    )
  }
  return withoutUndefined({ checks, failure, kb })
}

/**
 * The name, description and page types of a save, trimmed and defaulted.
 *
 * @throws {@link TemplateError} 400 for a name or description out of bounds, or a page type the
 * site does not have.
 */
export function validated(
  strapi: Core.Strapi,
  request: TemplateRequest
): {
  name: string
  description: string
  pageTypes: string[]
} {
  const name = request.name.trim()
  if (name === '' || name.length > TEMPLATE_NAME_MAX_LENGTH) {
    throw invalid('name', `A template needs a name of 1 to ${TEMPLATE_NAME_MAX_LENGTH} characters`)
  }
  const description = request.description ?? ''
  if (description.length > TEMPLATE_DESCRIPTION_MAX_LENGTH) {
    throw invalid(
      'description',
      `The description is at most ${TEMPLATE_DESCRIPTION_MAX_LENGTH} characters`
    )
  }
  const known = knownPageTypes(budgetsOf(strapi), request.site.slug)
  const unknown = (request.pageTypes ?? []).find((type) => !known.includes(type))
  if (unknown !== undefined) throw invalid('pageTypes', `This site has no page type "${unknown}"`)
  return { name, description, pageTypes: request.pageTypes ?? [] }
}

/**
 * Refuses a change to a template that a theme brought.
 *
 * @throws {@link TemplateError} 409 `readOnly`.
 */
export function mustBeEditable(row: TemplateRow): void {
  if (row.origin === 'theme') {
    throw new TemplateError(
      409,
      TEMPLATE_CODES.readOnly,
      `The template "${String(row.name)}" comes from a theme and is read-only: duplicate it to change it`
    )
  }
}

/** Every site of the CMS, by slug. */
async function everySite(strapi: Core.Strapi) {
  const found: unknown = await strapi.db.query(SITE_UID).findMany({
    select: ['documentId', 'slug'],
    orderBy: { slug: 'asc' },
  })
  const site = z.looseObject({ documentId: z.string(), slug: z.string().nullable() })
  return readAs(z.array(site), found, 'the sites')
}

/** The block settings of a site by block. */
async function settingsOf(strapi: Core.Strapi, site: Pick<TemplateSite, 'documentId'>) {
  const found: unknown = await strapi.db.query(BLOCK_SETTING_UID).findMany({
    where: { site: { documentId: site.documentId } },
  })
  const setting = z.looseObject({ block: z.string().nullish() })
  const rows = readAs(z.array(setting), found, 'the block settings')
  return new Map(rows.map((row) => [String(row.block), settingOf(String(row.block), row)] as const))
}
