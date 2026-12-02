import { AsyncLocalStorage } from 'node:async_hooks'
import type { Core, Modules, UID } from '@strapi/strapi'
import { errors } from '@strapi/utils'
import { SITE_UID } from '../constants/site'
import {
  MAX_INSTALLED_THEMES,
  THEME_ACTIVATION_UID,
  THEMES_MANAGE_PERMISSION,
} from '../constants/themes'
import type { ThemePin } from '../types/themes'
import { describe } from './activate'
import { readSiteThemes, readThemeSite, revertTarget } from './read'
import {
  changesOf,
  EMPTY_PIN,
  installedFrom,
  isRecord,
  pinFrom,
  refusalOfList,
  type InstalledRefusal,
} from './rules'

type Params = Record<string, unknown> & { data?: Record<string, unknown>; documentId?: string }

interface StoredSite {
  id: number
  slug: string
  theme: Record<string, unknown> | null
}

const SITE = SITE_UID as UID.ContentType
const WRITE_ACTIONS: ReadonlySet<string> = new Set(['create', 'update', 'clone'])
const checked = new AsyncLocalStorage<true>()

/** The HTTP status and the text of each refusal of the installed list; `theme` is `<id>@<version>`, or the list. */
export const REFUSALS: Record<
  InstalledRefusal,
  { status: number; message: (theme: string) => string }
> = {
  themeRequestInvalid: {
    status: 400,
    message: (theme) => `${theme} is on the list twice.`,
  },
  themeIndexUnavailable: {
    status: 502,
    message: (theme) =>
      `${theme} cannot be checked: the frontend of this site has not answered the index of its registry yet.`,
  },
  themeBuiltIn: {
    status: 409,
    message: (theme) => `${theme} is built into the frontend's image and needs no entry.`,
  },
  themeRebuildRequired: {
    status: 409,
    message: (theme) =>
      `${theme} ships code: it runs only on an image built with it and cannot be installed.`,
  },
  themeUnknown: {
    status: 404,
    message: (theme) => `The registry's index holds no published ${theme} that this core runs.`,
  },
  themeListFull: {
    status: 409,
    message: (theme) =>
      `The site already has ${MAX_INSTALLED_THEMES} installed themes: remove one before adding ${theme}.`,
  },
  themeNotListed: {
    status: 404,
    message: (theme) => `${theme} is not an installed theme of this site.`,
  },
  themeActive: {
    status: 409,
    message: (theme) => `${theme} is the active theme of this site and cannot be removed.`,
  },
  themePrevious: {
    status: 409,
    message: (theme) => `${theme} is the theme a revert goes back to and cannot be removed.`,
  },
}

/**
 * Runs a write whose installed list needs no check against the registry: an action that checked it, or
 * the import of a site archive, which restores what was exported. Who may change the list is checked
 * as for any write.
 */
export function asCheckedList<T>(work: () => Promise<T>): Promise<T> {
  return checked.run(true, work)
}

/**
 * The document service middleware that guards and records a site's installed themes
 * (`theme.installed`), whatever writes the site.
 *
 * @remarks
 * - In a request, only an admin session with the permission `plugin::micelio.themes.manage` changes the
 *   list: anyone else, and any API token, gets a `PolicyError` (403, `details.code`
 *   `themesForbidden`) and nothing is saved (ADR-0009 of `micelio`, amendment of 2026-12-01, point 3).
 *   A write outside a request (a boot step, the command line) is the system's.
 * - A change made by hand in the Content Manager keeps the rules of the list: `refusalOfList`, as a
 *   `ValidationError` (400) with the refusal in `details.code`.
 * - A `theme` sent without `installed` keeps the stored list. Strapi would write the component again
 *   without it, and the Customize page sends only its own fields.
 * - Each pin added or removed is a row of `plugin::micelio.theme-activation` and one `info` line.
 */
export function installedListDocuments(
  strapi: Core.Strapi
): Modules.Documents.Middleware.Middleware {
  return async (context, next) => {
    if (context.uid !== SITE || !WRITE_ACTIONS.has(context.action)) return next()
    const params = context.params as Params
    const isUpdate = context.action === 'update'
    const stored = params.documentId ? await storedSite(strapi, params.documentId) : null
    const source = installedFrom(stored?.theme)
    const theme = params.data?.theme
    // A write that names no list leaves the stored one, or copies the source's when it clones. A `theme`
    // that is no object names none either, and Strapi's validation refuses it.
    const keeps = theme !== null && !(isRecord(theme) && theme.installed !== undefined)
    if (isRecord(theme) && keeps && source.length > 0)
      theme.installed = source.map((pin) => ({ ...pin }))
    const before = isUpdate ? source : []
    const after = keeps ? source : installedFrom(theme)
    const { added, removed } = changesOf(before, after)
    // A pin written twice is a change too, though it adds and removes none.
    if (added.length + removed.length === 0 && after.length === before.length) return next()

    const request = strapi.requestContext.get()
    if (!mayChangeInstalledThemes(strapi)) {
      // The one 403 whose message and details Strapi answers as given: any other `ForbiddenError` becomes a bare one.
      throw new errors.PolicyError(
        `Changing the installed themes of a site needs an admin session with the permission ${THEMES_MANAGE_PERMISSION}.`,
        { code: 'themesForbidden' }
      )
    }
    if (request && checked.getStore() !== true) {
      // The list of a copied site was checked when the source got it.
      await assertRules(strapi, stored?.slug, isUpdate, source, after)
    }
    const result = await next()
    const documentId = (result as { documentId?: string } | null)?.documentId ?? params.documentId
    const saved = documentId ? await storedSite(strapi, documentId) : null
    if (saved) await record(strapi, saved, added, removed, adminUserOf(request?.state))
    return result
  }
}

async function storedSite(strapi: Core.Strapi, documentId: string): Promise<StoredSite | null> {
  // The list is not localised: every row of the site holds the same one.
  return (await strapi.db.query(SITE).findOne({
    where: { documentId },
    select: ['id', 'slug'],
    populate: { theme: { populate: { installed: true } } },
    orderBy: { id: 'asc' },
  })) as StoredSite | null
}

async function assertRules(
  strapi: Core.Strapi,
  slug: string | undefined,
  isUpdate: boolean,
  before: ThemePin[],
  after: ThemePin[]
): Promise<void> {
  const site = slug === undefined ? null : await readThemeSite(strapi, slug)
  const active = pinFrom(site?.theme)
  const broken = refusalOfList(
    before,
    after,
    // A site being created has no frontend yet, and so no index: its themes are added once it exists.
    site ? (await readSiteThemes(strapi, site)).index : null,
    // A copy of a site has no theme of its own to hold.
    site && isUpdate
      ? { active, previous: await revertTarget(strapi, site, active) }
      : { active: EMPTY_PIN, previous: null }
  )
  if (!broken) return
  const { pin, refusal } = broken
  throw new errors.ValidationError(REFUSALS[refusal].message(describe(pin)), { code: refusal })
}

/** Whether a request was made in an admin session; an admin API token has a user and abilities too, and is not one. */
export function isAdminSession(state: Record<string, unknown>): boolean {
  return (state.auth as { strategy?: { name?: string } } | undefined)?.strategy?.name === 'admin'
}

/**
 * Whether the caller of the current request may change the installed themes of a site: an admin session
 * with the permission `plugin::micelio.themes.manage`. Outside a request it is the system, which may.
 */
export function mayChangeInstalledThemes(strapi: Core.Strapi): boolean {
  const request = strapi.requestContext.get()
  if (!request) return true
  const ability = request.state.userAbility as { can(action: string): boolean } | undefined
  return isAdminSession(request.state) && ability?.can(THEMES_MANAGE_PERMISSION) === true
}

function adminUserOf(state: Record<string, unknown> | undefined): number | null {
  const id = (state?.user as { id?: unknown } | undefined)?.id
  return typeof id === 'number' ? id : null
}

async function record(
  strapi: Core.Strapi,
  site: StoredSite,
  added: ThemePin[],
  removed: ThemePin[],
  adminUserId: number | null
): Promise<void> {
  const changes = [
    ...removed.map((pin) => ({ action: 'remove', pinBefore: pin, pinAfter: EMPTY_PIN, pin })),
    ...added.map((pin) => ({ action: 'add', pinBefore: EMPTY_PIN, pinAfter: pin, pin })),
  ]
  for (const { pin, ...change } of changes) {
    await strapi.db.query(THEME_ACTIVATION_UID as UID.ContentType).create({
      data: { ...change, adminUserId, site: site.id },
    })
    strapi.log.info(
      `[micelio] ${change.action === 'add' ? 'added' : 'removed'} ${describe(pin)} ${change.action === 'add' ? 'to' : 'from'} the installed themes of site ${site.slug}, admin user ${adminUserId ?? 'unknown'}`
    )
  }
}
