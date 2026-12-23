import type { Core } from '@strapi/strapi'
import type { Context } from 'koa'
import themeSchema from '../components/site/theme.json'
import { THEMES_MANAGE_PERMISSION } from '../constants/themes'
import { activateTheme, revertTheme, ThemeChangeError } from '../themes/activate'
import { isAdminSession } from '../themes/documents'
import {
  addTheme,
  installAndActivateTheme,
  removeTheme,
  type InstalledRequest,
} from '../themes/installed'
import { readThemeContents, readThemeSite, readThemes } from '../themes/read'
import { abilityOf, adminUserIdOf } from '../utils/admin-request'
import { sendProblem } from '../utils/problem'
import { createRateLimiter, type RateLimiter } from '../utils/rate-limit'
import { withoutUndefined } from '../utils/without-undefined'

type Handler = (ctx: Context) => Promise<void>

const TITLES: Record<number, string> = {
  400: 'Bad Request',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  429: 'Too Many Requests',
  502: 'Bad Gateway',
}

// A change of the theme writes the pin and makes the frontend install: a few a minute per admin
// user, over activate and revert together, as `POST /micelio/about/refresh` (standard, section 9).
const CHANGE_LIMIT = 5
const CHANGE_WINDOW_SECONDS = 60
// The installed list has a count of its own: installing and activating one theme takes two requests.
const LIST_LIMIT = 10

// The grammar of the site's pin: the regexes of its theme component.
const THEME_ID = new RegExp(themeSchema.attributes.themeId.regex)
const THEME_VERSION = new RegExp(themeSchema.attributes.themeVersion.regex)

/**
 * `GET /micelio/themes` and `GET /micelio/themes/contents`, the changes of a site's theme (`activate`, `revert`) and of its installed list
 * (`add`, `remove`, `install-and-activate`), for an admin user with the themes permission: see
 * `docs/api.md`.
 */
export default ({
  strapi,
}: {
  strapi: Core.Strapi
}): Record<
  'find' | 'contents' | 'activate' | 'revert' | 'add' | 'remove' | 'installAndActivate',
  Handler
> => {
  const limiter = createRateLimiter(CHANGE_LIMIT, CHANGE_WINDOW_SECONDS)
  const listLimiter = createRateLimiter(LIST_LIMIT, CHANGE_WINDOW_SECONDS)

  /** A handler that changes the installed list: who may, the rate, the body. */
  const listChange =
    (change: (request: InstalledRequest, adminUserId: number | null) => Promise<unknown>) =>
    async (ctx: Context): Promise<void> => {
      if (!mayChange(ctx) || isLimited(ctx, listLimiter)) return
      const { site, id, version } = bodyOf(ctx)
      if (
        (site !== undefined && typeof site !== 'string') ||
        typeof id !== 'string' ||
        !THEME_ID.test(id) ||
        typeof version !== 'string' ||
        !THEME_VERSION.test(version)
      ) {
        refuse(
          ctx,
          400,
          'themeRequestInvalid',
          'The body needs id, in the grammar of themeId, and version, an exact SemVer version; site is a slug, and optional.'
        )
        return
      }
      await answer(ctx, () => change({ site: site ?? null, id, version }, adminUserOf(ctx)))
    }

  return {
    async find(ctx) {
      if (!isAllowed(ctx)) return
      const slug =
        typeof ctx.query.site === 'string' && ctx.query.site !== '' ? ctx.query.site : null
      const answer = await readThemes(strapi, slug)
      if (!answer) {
        refuse(ctx, 404, 'themeSiteNotFound', `There is no site "${slug}".`)
        return
      }
      ctx.set('Cache-Control', 'private, no-store')
      ctx.body = { data: answer }
    },

    async contents(ctx) {
      if (!isAllowed(ctx)) return
      const { site, id, version } = ctx.query
      if (
        (site !== undefined && typeof site !== 'string') ||
        typeof id !== 'string' ||
        !THEME_ID.test(id) ||
        typeof version !== 'string' ||
        !THEME_VERSION.test(version)
      ) {
        refuse(
          ctx,
          400,
          'themeRequestInvalid',
          'The query needs id, in the grammar of themeId, and version, an exact SemVer version; site is a slug, and optional.'
        )
        return
      }
      const slug = site === undefined || site === '' ? null : site
      const found = await readThemeSite(strapi, slug)
      if (!found) {
        refuse(ctx, 404, 'themeSiteNotFound', `There is no site "${slug}".`)
        return
      }
      const answer = await readThemeContents(found.origin, { id, version })
      if (answer === 'frontendUnavailable') {
        refuse(
          ctx,
          502,
          'themesFrontendUnavailable',
          'The frontend of the site did not answer its theme catalogue.'
        )
        return
      }
      if (answer === 'unknown') {
        refuse(ctx, 404, 'themeUnknown', `The frontend has no theme ${id} at ${version}.`)
        return
      }
      ctx.set('Cache-Control', 'private, no-store')
      ctx.body = { data: answer }
    },

    async activate(ctx) {
      if (!mayChange(ctx) || isLimited(ctx, limiter)) return
      const { site, id, version } = bodyOf(ctx)
      if (
        (site !== undefined && typeof site !== 'string') ||
        typeof id !== 'string' ||
        !THEME_ID.test(id) ||
        (version !== undefined && (typeof version !== 'string' || !THEME_VERSION.test(version)))
      ) {
        refuse(
          ctx,
          400,
          'themeRequestInvalid',
          'The body needs id, in the grammar of themeId; site is a slug and version an exact SemVer version, both optional.'
        )
        return
      }
      await answer(ctx, () =>
        activateTheme(
          strapi,
          withoutUndefined({ site: site ?? null, id, version }),
          adminUserOf(ctx)
        )
      )
    },

    async revert(ctx) {
      if (!mayChange(ctx) || isLimited(ctx, limiter)) return
      const { site } = bodyOf(ctx)
      if (site !== undefined && typeof site !== 'string') {
        refuse(ctx, 400, 'themeRequestInvalid', 'site is a slug, and optional.')
        return
      }
      await answer(ctx, () => revertTheme(strapi, { site: site ?? null }, adminUserOf(ctx)))
    },

    add: listChange((request) => addTheme(strapi, request)),
    remove: listChange((request) => removeTheme(strapi, request)),
    installAndActivate: listChange((request, adminUserId) =>
      installAndActivateTheme(strapi, request, adminUserId)
    ),
  }
}

/**
 * Whether the admin user made more changes in the minute than `limiter` allows; answers the
 * `429` with `Retry-After` itself when so, before anything is read or written.
 */
function isLimited(ctx: Context, limiter: RateLimiter): boolean {
  const wait = limiter.hit(String(adminUserOf(ctx) ?? 'unknown'))
  if (wait === 0) return false
  ctx.set('Retry-After', String(wait))
  refuse(ctx, 429, 'themeChangeLimited', `Change the theme again in ${wait} seconds.`)
  return true
}

/** Answers what `work` returns, or its refusal as a problem detail. */
async function answer(ctx: Context, work: () => Promise<unknown>): Promise<void> {
  try {
    ctx.body = { data: await work() }
  } catch (error) {
    if (!(error instanceof ThemeChangeError)) throw error
    refuse(ctx, error.status, error.code, error.message)
  }
}

function refuse(ctx: Context, status: number, code: string, detail: string): void {
  sendProblem(ctx, { type: 'about:blank', title: TITLES[status] ?? 'Error', status, detail, code })
}

function adminUserOf(ctx: Context): number | null {
  return adminUserIdOf(ctx.state)
}

// The fields of the body; a body that is not an object has none, and the checks refuse it.
function bodyOf(ctx: Context): Partial<Record<string, unknown>> {
  const body: unknown = ctx.request.body
  return typeof body === 'object' && body !== null ? { ...body } : {}
}

/**
 * Whether the request comes from an admin session: an admin API token has its owner's permissions and
 * never changes the theme of a site or its installed themes (ADR-0009 of `micelio`, amendment of
 * 2026-12-01, point 3). Answers the `403` itself when not.
 */
function isSession(ctx: Context): boolean {
  if (isAdminSession(ctx.state)) return true
  refuse(ctx, 403, 'themesForbidden', 'An API token cannot change the theme of a site.')
  return false
}

/** Whether the caller may change the theme of a site, as `mayChangeTheme`; answers the `403` itself when not. */
function mayChange(ctx: Context): boolean {
  return isAllowed(ctx) && isSession(ctx)
}

/** Whether the admin may use the Themes page; answers the `403` itself when not. */
function isAllowed(ctx: Context): boolean {
  const ability = abilityOf(ctx.state)
  if (ability?.can(THEMES_MANAGE_PERMISSION) === true) return true
  refuse(
    ctx,
    403,
    'themesForbidden',
    `Changing the theme of a site needs the permission ${THEMES_MANAGE_PERMISSION}.`
  )
  return false
}
