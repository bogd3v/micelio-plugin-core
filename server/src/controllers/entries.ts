import type { Core } from '@strapi/strapi'
import type { Context } from 'koa'
import { z } from 'zod'
import { pageTypesOf, readEntries, readPages } from '../entries/read'
import { isContentTypeUid } from '../page-templates/read'
import { isSiteScoped } from '../site-scope'
import { abilityOf } from '../utils/admin-request'
import { sendProblem } from '../utils/problem'
import { withoutUndefined } from '../utils/without-undefined'

/**
 * The handler of the entries the block panel's relation select offers, and of the pages its link
 * field offers.
 *
 * @public Part of the type of the server entry's default export: without `export` the build emits no
 * `dist/server/src/index.d.ts` (TS4082), the types of `./strapi-server`.
 */
export interface EntriesController {
  find(ctx: Context): Promise<void>
}

const READ = 'plugin::content-manager.explorer.read'

// One value of each parameter: `?uid[]=a` or a repeated parameter is refused, not read as its first.
// Either `uid` or `pages=true`, never both.
const query = z
  .object({
    uid: z.string().min(1).optional(),
    pages: z.literal('true').optional(),
    site: z.string().min(1),
    locale: z.string().min(1).optional(),
    q: z.string().optional(),
    page: z
      .string()
      .regex(/^[1-9]\d{0,5}$/)
      .optional(),
  })
  .refine(({ uid, pages }) => (uid === undefined) !== (pages === undefined))

/**
 * `GET /micelio/entries?uid=&site=&locale=&q=&page=`, for the block panel (`docs/api.md`): the
 * entries of one site-scoped type in one site and locale, 20 a page. A type that is not site-scoped
 * answers `entriesTypeInvalid` (400), a caller who cannot read the type in the Content Manager
 * `entriesForbidden` (403). With `pages=true` instead of `uid`, the pages of the site and locale
 * across the page types the caller may read, each with its path.
 */
export default ({ strapi }: { strapi: Core.Strapi }): EntriesController => ({
  async find(ctx) {
    const parsed = query.safeParse(ctx.query)
    if (!parsed.success) {
      sendProblem(ctx, {
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail:
          'site and one of uid or pages=true are required, locale and q are optional text, and page is a whole number from 1',
        code: 'entriesRequestInvalid',
      })
      return
    }
    const { uid, site, locale, q, page } = parsed.data
    if (uid === undefined) {
      const ability = abilityOf(ctx.state)
      ctx.set('Cache-Control', 'private, no-store')
      ctx.body = await readPages(
        strapi,
        withoutUndefined({
          // The page types the caller may not read are left out, as the Content Manager hides them.
          uids: pageTypesOf(strapi).filter((type) => ability?.can(READ, type) === true),
          site,
          locale,
          q: q || undefined,
          page: Number(page ?? '1'),
        })
      )
      return
    }
    if (!isContentTypeUid(strapi, uid) || !isSiteScoped(strapi.contentType(uid))) {
      sendProblem(ctx, {
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: `${uid} is not a site-scoped content type.`,
        code: 'entriesTypeInvalid',
      })
      return
    }
    if (abilityOf(ctx.state)?.can(READ, uid) !== true) {
      sendProblem(ctx, {
        type: 'about:blank',
        title: 'Forbidden',
        status: 403,
        detail: `Listing the entries of ${uid} needs the permission ${READ} on it.`,
        code: 'entriesForbidden',
      })
      return
    }
    ctx.set('Cache-Control', 'private, no-store')
    ctx.body = await readEntries(
      strapi,
      withoutUndefined({ uid, site, locale, q: q || undefined, page: Number(page ?? '1') })
    )
  },
})
