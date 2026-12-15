import { AsyncLocalStorage } from 'node:async_hooks'
import type { Core, Modules, UID } from '@strapi/strapi'
import { errors } from '@strapi/utils'
import { z } from 'zod'
import { SITE_UID } from '../constants/site'
import {
  MAX_INSTALLED_THEMES,
  THEME_ACTIVATION_UID,
  THEMES_MANAGE_PERMISSION,
} from '../constants/themes'
import { inTurn } from '../document-version/documents'
import type { ThemePin } from '../types/themes'
import { abilityOf, adminUserIdOf } from '../utils/admin-request'
import { readAs } from '../utils/shape'
import { describe } from './activate'
import { readSiteThemes, readThemeSite, revertTarget } from './read'
import {
  changesOf,
  EMPTY_PIN,
  installedFrom,
  isRecord,
  isSamePin,
  pinFrom,
  refusalOfList,
  type InstalledRefusal,
  type SentPin,
} from './rules'

type Middleware = Modules.Documents.Middleware.Middleware
type Params = Record<string, unknown> & { data?: Record<string, unknown>; documentId?: string }

// What is read of a stored site: its theme is checked by the rules of the list.
const storedSiteRow = z
  .looseObject({
    id: z.number(),
    slug: z.string(),
    theme: z.record(z.string(), z.unknown()).nullish(),
  })
  .nullable()

type StoredSite = NonNullable<z.output<typeof storedSiteRow>>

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
 * the import of a site archive, which restores what was exported. Who may change the theme is checked
 * as for any write.
 */
export function asCheckedList<T>(work: () => Promise<T>): Promise<T> {
  return checked.run(true, work)
}

/**
 * The document service middleware that guards a site's theme pin (`themeId`, `themeVersion` and
 * `themeDigest` of `theme`) and its installed themes (`theme.installed`), and records the changes of the
 * latter, whatever writes the site.
 *
 * @remarks
 * - In a request, only an admin session with the permission `plugin::micelio.themes.manage` changes the
 *   pin or the list ({@link mayChangeTheme}): anyone else, and any API token, gets a `PolicyError` (403,
 *   `details.code` `themesForbidden`) and nothing is saved (ADR-0009 of `micelio`, section 3 and the
 *   amendment of 2026-12-01, point 3). A write outside a request (a boot step, the command line) is the
 *   system's. A pin or a list equal to the stored one is no change.
 * - For a caller who may not change the theme, a `theme` sent without a field of the pin keeps the stored
 *   one: Strapi removes the fields a role may not write, and would store the component without them.
 * - A change made by hand in the Content Manager keeps the rules of the list: `refusalOfList`, as a
 *   `ValidationError` (400) with the refusal in `details.code`.
 * - A `theme` sent without `installed` keeps the stored list. Strapi would write the component again
 *   without it, and the Customize page sends only its own fields.
 * - A `create` that names an existing site adds a locale to it, and is held to the theme of that site as an
 *   `update` is. Sent without a `theme`, it keeps the site's.
 * - The list of a copy of a site is the one sent, or the source's when none is: never a mix of the two.
 * - Each pin added or removed is a row of `plugin::micelio.theme-activation` and one `info` line.
 */
export function themeDocuments(strapi: Core.Strapi): Middleware {
  return async (context, next) => {
    if (context.uid !== SITE || !WRITE_ACTIONS.has(context.action)) return next()
    const { documentId, data } = context.params as Params
    // Strapi reads the site of a `create` from the data: one that names a site adds a locale to it.
    const named = context.action === 'create' ? data?.documentId : documentId
    const guarded = (stored: StoredSite | null) => guardWrite(strapi, context, next, stored)
    if (typeof named !== 'string' || named === '') return guarded(null)
    // In the turn of the document, so that the stored theme is still the one compared with when it is written.
    return inTurn(`${SITE_UID}|${named}`, async () => guarded(await storedSite(strapi, named)))
  }
}

// `stored` is the site the write changes or copies; `null` for a new one.
async function guardWrite(
  strapi: Core.Strapi,
  context: Parameters<Middleware>[0],
  next: Parameters<Middleware>[1],
  stored: StoredSite | null
): Promise<Awaited<ReturnType<Middleware>>> {
  const params = context.params as Params
  const isCopy = context.action === 'clone'
  const source = installedFrom(stored?.theme)
  if (context.action === 'create' && stored?.theme && params.data?.theme === undefined) {
    // The theme is the same in every locale: the new one has the site's, whole.
    params.data = { ...params.data, theme: withoutIds(stored.theme) }
  }
  const theme = params.data?.theme
  const mayChange = mayChangeTheme(strapi)
  const storedPin = pinFrom(stored?.theme)
  if (!mayChange && isRecord(theme)) {
    for (const [field, value] of Object.entries(storedPin)) {
      if (theme[field] === undefined) theme[field] = value
    }
  }
  // A write that names no list leaves the stored one, or copies the source's when it clones. A `theme`
  // that is no object names none either, and Strapi's validation refuses it.
  const keeps = theme !== null && !(isRecord(theme) && theme.installed !== undefined)
  if (isRecord(theme) && keeps && source.length > 0)
    theme.installed = source.map((pin) => ({ ...pin }))
  const before = isCopy ? [] : source
  const after = keeps ? source : installedFrom(theme)
  if (isCopy && isRecord(theme) && !keeps) {
    // The list of the copy is the one checked here. Strapi merges lists by position, so over a stored one it
    // is sent by position too, with its `length`.
    const list = after.map((pin) => ({ ...pin }))
    theme.installed = stored?.theme ? { ...list, length: list.length } : list
  }
  const { added, removed } = changesOf(before, after)
  // A pin written twice is a change too, though it adds and removes none.
  const changesList = added.length + removed.length > 0 || after.length !== before.length
  const changesPin = !isSamePin(writtenPin(theme, storedPin), isCopy ? EMPTY_PIN : storedPin)
  if (!mayChange && (changesList || changesPin)) {
    // The one 403 whose message and details Strapi answers as given: any other `ForbiddenError` becomes a bare one.
    throw new errors.PolicyError(
      `Changing the theme or the installed themes of a site needs an admin session with the permission ${THEMES_MANAGE_PERMISSION}.`,
      { code: 'themesForbidden' }
    )
  }
  if (!changesList) return next()

  const request = strapi.requestContext.get()
  if (request && checked.getStore() !== true) {
    // The list of a copied site was checked when the source got it.
    await assertRules(strapi, stored?.slug, isCopy, source, after)
  }
  const result = await next()
  const documentId = documentIdOf(result) ?? params.documentId
  const saved = documentId ? await storedSite(strapi, documentId) : null
  if (saved) await record(strapi, saved, added, removed, adminUserOf(request?.state))
  return result
}

// The pin a write leaves on the site, or on its copy: the stored one when it sends no `theme`, or one that
// is no object, which Strapi's validation refuses. The fields are as sent: a value that is no text is no
// empty field, but a change.
function writtenPin(theme: unknown, storedPin: ThemePin): SentPin {
  if (theme === null) return EMPTY_PIN
  return isRecord(theme) ? theme : storedPin
}

// The `documentId` of what a write answers, when it is text.
function documentIdOf(result: unknown): string | undefined {
  return isRecord(result) && typeof result.documentId === 'string' ? result.documentId : undefined
}

// A stored component as it is sent to be written again: the ids are the old rows'.
function withoutIds(component: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(component)
      .filter(([name]) => name !== 'id')
      .map(([name, value]) => [name, Array.isArray(value) ? value.map(withoutIds) : value])
  )
}

async function storedSite(strapi: Core.Strapi, documentId: string): Promise<StoredSite | null> {
  // The theme is not localised: every row of the site holds the same pin and the same list.
  const found: unknown = await strapi.db.query(SITE).findOne({
    where: { documentId },
    select: ['id', 'slug'],
    populate: { theme: { populate: { installed: true, accentOverrides: true } } },
    orderBy: { id: 'asc' },
  })
  return readAs(storedSiteRow, found, 'the stored site')
}

async function assertRules(
  strapi: Core.Strapi,
  slug: string | undefined,
  isCopy: boolean,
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
    site && !isCopy
      ? { active, previous: await revertTarget(strapi, site, active) }
      : { active: EMPTY_PIN, previous: null }
  )
  if (!broken) return
  const { pin, refusal } = broken
  throw new errors.ValidationError(REFUSALS[refusal].message(describe(pin)), { code: refusal })
}

/** Whether a request was made in an admin session; an admin API token has a user and abilities too, and is not one. */
export function isAdminSession(state: Record<string, unknown>): boolean {
  const { auth } = state
  const strategy = isRecord(auth) ? auth.strategy : undefined
  return isRecord(strategy) && strategy.name === 'admin'
}

/**
 * Whether the caller of the current request may change the theme of a site, its pin and its installed
 * themes alike: an admin session with the permission `plugin::micelio.themes.manage`. Outside a request it
 * is the system, which may.
 */
export function mayChangeTheme(strapi: Core.Strapi): boolean {
  const request = strapi.requestContext.get()
  if (!request) return true
  const ability = abilityOf(request.state)
  return isAdminSession(request.state) && ability?.can(THEMES_MANAGE_PERMISSION) === true
}

function adminUserOf(state: Record<string, unknown> | undefined): number | null {
  return adminUserIdOf(state)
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
    await strapi.db.query(THEME_ACTIVATION_UID).create({
      data: { ...change, adminUserId, site: site.id },
    })
    strapi.log.info(
      `[micelio] ${change.action === 'add' ? 'added' : 'removed'} ${describe(pin)} ${change.action === 'add' ? 'to' : 'from'} the installed themes of site ${site.slug}, admin user ${adminUserId ?? 'unknown'}`
    )
  }
}
