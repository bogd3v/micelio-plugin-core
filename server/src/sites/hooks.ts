import type { Core, Modules } from '@strapi/strapi'
import { z } from 'zod'
import { SITE_UID } from '../constants/site'
import { hooksOf } from '../hooks'
import type { SiteCreatedPayload } from '../types/hooks'
import { readAs } from '../utils/shape'

// What is read of the site a write created. A create whose `fields` leave a field out answers without it.
const createdSite = z.looseObject({
  documentId: z.string().optional(),
  slug: z.string().optional(),
  isDefault: z.boolean().nullish(),
})

/** The document service middleware that runs the `siteCreated` hook after a site is created. */
export function siteCreatedHook(strapi: Core.Strapi): Modules.Documents.Middleware.Middleware {
  return async (context, next) => {
    const result = await next()
    if (context.uid !== SITE_UID || context.action !== 'create') return result
    const site = readAs(createdSite, result, 'the created site')
    const payload = { site: site.documentId, slug: site.slug, isDefault: site.isDefault === true }
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- decision D1 of #356: a create whose `fields` leave out `slug` runs the hook without it, as before, and never answers 500 after its row is written
    await hooksOf(strapi).runAfter('siteCreated', payload as SiteCreatedPayload)
    return result
  }
}
