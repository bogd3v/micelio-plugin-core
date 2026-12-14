import type { Core } from '@strapi/strapi'
import type { Context, DefaultContext, DefaultState, ParameterizedContext } from 'koa'
import { REUSABLE_BLOCK_UID } from '../constants/reusable-blocks'
import type { ReusableBlocksService } from '../services/reusable-blocks'
import { sendProblem } from '../utils/problem'
import { withoutUndefined } from '../utils/without-undefined'

interface UserAbility {
  can(action: string, subject?: string): boolean
}

const READ = 'plugin::content-manager.explorer.read'

// What the admin's authentication and the route put in the context.
type UsedOnContext = ParameterizedContext<
  DefaultState & { userAbility?: UserAbility },
  DefaultContext & { params: { documentId?: string } }
>

/**
 * The handler of the pages that show a reusable block.
 *
 * @public Part of the type of the server entry's default export: without `export` the build emits no
 * `dist/server/src/index.d.ts` (TS4082), the types of `./strapi-server`.
 */
export interface ReusableBlocksController {
  usedOn(ctx: Context): Promise<void>
}

/**
 * `GET /micelio/reusable-blocks/:documentId/used-on?locale=`, for the builder's publish dialog
 * (`docs/api.md`): the pages of the block's site that show it, of the types the caller may read in
 * the Content Manager, and `total`, which counts every one of them.
 */
export default ({ strapi }: { strapi: Core.Strapi }): ReusableBlocksController => ({
  async usedOn(ctx: UsedOnContext) {
    const ability = ctx.state.userAbility
    if (ability?.can(READ, REUSABLE_BLOCK_UID) !== true) {
      sendProblem(ctx, {
        type: 'about:blank',
        title: 'Forbidden',
        status: 403,
        detail: `Listing the pages of a reusable block needs the permission ${READ} on ${REUSABLE_BLOCK_UID}.`,
        code: 'reusableBlockForbidden',
      })
      return
    }
    const locale = ctx.query.locale
    if (locale !== undefined && (typeof locale !== 'string' || locale === '')) {
      sendProblem(ctx, {
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: 'locale is one locale code, or omitted for every locale',
        code: 'reusableBlockRequestInvalid',
      })
      return
    }
    const service = strapi.plugin('micelio').service<ReusableBlocksService>('reusableBlocks')
    const pages = await service.usedOn(
      withoutUndefined({ documentId: String(ctx.params.documentId), locale })
    )
    ctx.set('Cache-Control', 'private, no-store')
    ctx.body = {
      data: pages.filter((page) => ability.can(READ, page.uid)),
      meta: { total: pages.length },
    }
  },
})
