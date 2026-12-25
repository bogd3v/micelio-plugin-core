import type { Core, Schema } from '@strapi/strapi'
import { z } from 'zod'
import { DEFAULT_PAGE_TYPE } from '../constants/budget'
import { SITE_UID } from '../constants/site'
import { THEME_ACTIVATION_UID } from '../constants/themes'
import { hasPageSettings } from '../page-settings'
import { isSiteScoped } from '../site-scope'
import { readSites } from '../status/read'
import type {
  FrontendThemeCatalogue,
  FrontendThemeStatus,
  StaticTheme,
  ThemeContentsAnswer,
  ThemeIndex,
  ThemePin,
  ThemePreviewPage,
  ThemesAnswer,
} from '../types/themes'
import { readAs } from '../utils/shape'
import { contentsSourceOf, parseThemeContents } from './contents'
import {
  indexOf,
  installedFrom,
  isPinInstalled,
  isSamePin,
  parseStaticTheme,
  parseThemeCatalogue,
  parseThemeStatus,
  pinFrom,
  withStates,
} from './rules'

// An answer that takes longer counts as none, as the host check's `/_health` (`host-check/facts.ts`).
const FRONTEND_TIMEOUT_MS = 2000

// The file a static build publishes holds one theme, a few hundred bytes; a larger answer is not it.
const STATIC_FILE_MAX_BYTES = 64 * 1024

// What is read of a site's rows, of the index a frontend answered last, and of a page's drafts.
const siteRows = z.array(
  z.looseObject({
    id: z.number(),
    documentId: z.string(),
    locale: z.string().nullish(),
    name: z.string().nullish(),
    slug: z.string(),
    isDefault: z.boolean().nullish(),
    url: z.string().nullish(),
    theme: z.record(z.string(), z.unknown()).nullish(),
  })
)
const storedIndex = z
  .looseObject({
    builtIn: z.array(z.looseObject({ id: z.string(), version: z.string() })),
    themes: z.array(
      z.looseObject({
        id: z.string(),
        versions: z.array(
          z.looseObject({
            version: z.string(),
            digest: z.string(),
            status: z.string(),
            code: z.boolean(),
            runs: z.boolean(),
          })
        ),
      })
    ),
  })
  .nullish()
const pageRows = z.array(
  z.looseObject({
    documentId: z.string(),
    locale: z.string().nullish(),
    pageType: z.string().nullish(),
    updatedAt: z.union([z.string(), z.date(), z.number()]),
    title: z.string().nullish(),
  })
)

/** A site as the Themes routes read it: its row ids, its origin and its pin. */
export interface ThemeSite {
  /** The database id of the row the log relates to. */
  id: number
  documentId: string
  locale: string | null
  slug: string
  name: string
  isDefault: boolean
  /** The origin of the site's `url`; `null` when it has none. */
  origin: string | null
  /** The site's `theme` component as stored: the pin, the installed list and the fields the page does not change. */
  theme: Record<string, unknown> | null
}

/** The frontend's status and catalogue; each `null` when it did not answer one. */
export interface FrontendThemes {
  status: FrontendThemeStatus | null
  catalogue: FrontendThemeCatalogue | null
}

/**
 * Gathers what `GET /micelio/themes?site=` answers for the site `slug`, the default site when it is
 * `null`; `null` when there is no such site.
 *
 * @remarks
 * Asks the site's frontend for its theme status and catalogue on every call, at most two seconds
 * each: the admin never calls the frontend (decision D1 of 2026-11-25). Without a status it then asks for
 * the file a static build publishes, with the same limit of time.
 * @throws `TypeError` when a site, or a draft of the pages, has a NULL `documentId`, or a site a NULL `slug`: the route answers 500.
 */
export async function readThemes(
  strapi: Core.Strapi,
  slug: string | null
): Promise<ThemesAnswer | null> {
  const sites = await readSites(strapi)
  const site = await readThemeSite(strapi, slug)
  if (!site) return null
  const { status, catalogue } = await readSiteThemes(strapi, site)
  // A frontend that answers its status is not a static site: it is never asked for the file.
  const staticTheme = status ? null : await readStaticTheme(site.origin)
  const pin = pinFrom(site.theme)
  return {
    sites: sites.map(({ slug: each, name, isDefault }) => ({ slug: each, name, isDefault })),
    site: { slug: site.slug, name: site.name, isDefault: site.isDefault, origin: site.origin },
    pin,
    installed: withStates(installedFrom(site.theme), status),
    status,
    catalogue,
    staticTheme,
    revert: await revertOf(strapi, site, pin, status),
    pages: await readPages(strapi, site.id),
  }
}

/**
 * The site `slug` with its pin, or the default site when `slug` is `null`; `null` when there is none.
 *
 * @throws `TypeError` when the site has a NULL `documentId` or `slug`: the route answers 500.
 */
export async function readThemeSite(
  strapi: Core.Strapi,
  slug: string | null
): Promise<ThemeSite | null> {
  const found: unknown = await strapi.db.query(SITE_UID).findMany({
    where: slug === null ? { isDefault: true } : { slug },
    select: ['id', 'documentId', 'locale', 'name', 'slug', 'isDefault', 'url'],
    populate: { theme: { populate: { accentOverrides: true, installed: true } } },
    orderBy: { id: 'asc' },
  })
  const [row] = readAs(siteRows, found, 'the site of the themes')
  if (!row) return null
  return {
    id: row.id,
    documentId: row.documentId,
    locale: row.locale ?? null,
    slug: row.slug,
    name: row.name ?? row.slug,
    isDefault: row.isDefault === true,
    origin: originOf(row.url ?? null),
    theme: row.theme ?? null,
  }
}

/** Asks the frontend at `origin` for `GET /api/theme/status` and `GET /api/theme/catalogue`, in parallel. */
export async function readFrontendThemes(origin: string | null): Promise<FrontendThemes> {
  if (!origin) return { status: null, catalogue: null }
  const [status, catalogue] = await Promise.all([
    readJson(`${origin}/api/theme/status`),
    readJson(`${origin}/api/theme/catalogue`),
  ])
  return { status: parseThemeStatus(status), catalogue: parseThemeCatalogue(catalogue) }
}

/** The theme the static site at `origin` was built with, from its `/_micelio.json`; `null` when it answers no such file. */
async function readStaticTheme(origin: string | null): Promise<StaticTheme | null> {
  if (!origin) return null
  return parseStaticTheme(await readJson(`${origin}/_micelio.json`, STATIC_FILE_MAX_BYTES))
}

/**
 * What the theme `id` at `version` ships, as the frontend at `origin` says:
 * `frontendUnavailable` when its catalogue does not answer, `unknown` when no store holds the theme
 * and the registry's index does not list it.
 *
 * @remarks
 * Reads `GET /api/theme/catalogue`, and `GET /api/theme/contents` for an installed theme alone, at
 * most two seconds each. It writes nothing: the kept registry index is left as it is.
 */
export async function readThemeContents(
  origin: string | null,
  theme: { id: string; version: string }
): Promise<ThemeContentsAnswer | 'frontendUnavailable' | 'unknown'> {
  if (!origin) return 'frontendUnavailable'
  const catalogue = parseThemeCatalogue(await readJson(`${origin}/api/theme/catalogue`))
  if (!catalogue) return 'frontendUnavailable'
  const found = contentsSourceOf(theme, catalogue)
  if (!found) return 'unknown'
  if (found.source === 'registry') return found
  const query = new URLSearchParams({ id: theme.id, version: theme.version })
  const contents = parseThemeContents(
    await readJson(`${origin}/api/theme/contents?${query.toString()}`)
  )
  return { ...found, contents }
}

/**
 * Asks the site's frontend as {@link readFrontendThemes} does, and answers with it the registry index
 * the installed list is checked against: the catalogue's, or the last one the frontend answered.
 *
 * @remarks
 * Keeps each new index in Strapi's store, per site: the CMS never reads the registry itself, and a pin
 * can be added while the frontend is down (ADR-0009 of `micelio`, amendment of 2026-12-01). `index` is
 * `null` until the frontend answered one, and while the kept one is not in the shape of an index.
 */
export async function readSiteThemes(
  strapi: Core.Strapi,
  site: Pick<ThemeSite, 'documentId' | 'origin'>
): Promise<FrontendThemes & { index: ThemeIndex | null }> {
  const frontend = await readFrontendThemes(site.origin)
  const store = {
    type: 'plugin',
    name: 'micelio',
    key: `theme-index-${site.documentId}`,
  } as const
  // An index kept in another shape (an older version wrote it) is none: the frontend sends it again.
  const kept = storedIndex.safeParse(await strapi.store.get(store))
  const stored = kept.success ? kept.data : null
  const current = indexOf(frontend.catalogue)
  if (current && JSON.stringify(current) !== JSON.stringify(stored)) {
    await strapi.store.set({ ...store, value: current })
  }
  return { ...frontend, index: current ?? stored ?? null }
}

/** The newest activation or revert of the site's log, or `null` when its pin was never changed from the page. */
async function lastActivation(
  strapi: Core.Strapi,
  siteId: number
): Promise<{ action: unknown; pinBefore: ThemePin; pinAfter: ThemePin } | null> {
  const found: unknown = await strapi.db.query(THEME_ACTIVATION_UID).findOne({
    // The log also holds the changes of the installed list, which a revert does not undo.
    where: { site: siteId, action: { $in: ['activate', 'revert'] } },
    orderBy: { id: 'desc' },
  })
  // The pins are read by `pinFrom`, whatever they hold.
  const row = readAs(z.looseObject({}).nullable(), found, 'the last activation of the site')
  if (!row) return null
  return { action: row.action, pinBefore: pinFrom(row.pinBefore), pinAfter: pinFrom(row.pinAfter) }
}

/**
 * The pin a revert writes back: the one the last activation replaced, while the site still holds the
 * pin that activation wrote; `null` otherwise (no activation, the last change was a revert, or the pin
 * changed since in the Content Manager).
 * @throws `TypeError` when the last activation of the site is not a row.
 */
export async function revertTarget(
  strapi: Core.Strapi,
  site: ThemeSite,
  pin: ThemePin
): Promise<ThemePin | null> {
  const last = await lastActivation(strapi, site.id)
  if (!last || last.action !== 'activate' || !isSamePin(last.pinAfter, pin)) return null
  return last.pinBefore
}

async function revertOf(
  strapi: Core.Strapi,
  site: ThemeSite,
  pin: ThemePin,
  status: FrontendThemeStatus | null
): Promise<ThemesAnswer['revert']> {
  const target = await revertTarget(strapi, site, pin)
  if (!target) return null
  return { pin: target, isInstalled: status !== null && isPinInstalled(target, status) }
}

/**
 * The newest draft of each page type of the site (the `pageType` of the types made with
 * `withPageSettings`, `standard` when it has none), one entry per page type, newest first.
 *
 * @remarks
 * Reads the site's drafts of those types with five columns each and keeps the first of each page
 * type: no limit, so a page type whose newest draft is older than many others is still answered.
 */
async function readPages(strapi: Core.Strapi, siteId: number): Promise<ThemePreviewPage[]> {
  const newest = new Map<string, ThemePreviewPage & { updatedAt: string }>()
  const types: Record<string, Schema.ContentType> = { ...strapi.contentTypes }
  for (const [uid, schema] of Object.entries(types)) {
    if (!hasPageSettings(schema) || !isSiteScoped(schema)) continue
    const hasTitle = 'title' in schema.attributes
    const found: unknown = await strapi.db.query(uid).findMany({
      where: { site: siteId, publishedAt: null },
      select: ['documentId', 'locale', 'pageType', 'updatedAt', ...(hasTitle ? ['title'] : [])],
      orderBy: { updatedAt: 'desc' },
    })
    const rows = readAs(pageRows, found, `the drafts of ${uid}`)
    for (const row of rows) {
      const pageType = row.pageType || DEFAULT_PAGE_TYPE
      const updatedAt = new Date(row.updatedAt).toISOString()
      const kept = newest.get(pageType)
      if (kept && kept.updatedAt >= updatedAt) continue
      newest.set(pageType, {
        uid,
        documentId: row.documentId,
        locale: row.locale ?? null,
        title: row.title || row.documentId,
        pageType,
        updatedAt,
      })
    }
  }
  return [...newest.values()]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map(({ updatedAt: _updatedAt, ...page }) => page)
}

async function readJson(url: string, maxBytes?: number): Promise<unknown> {
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(FRONTEND_TIMEOUT_MS),
    })
    if (!response.ok) return null
    if (maxBytes === undefined) return await response.json()
    return JSON.parse(await textWithin(response, maxBytes))
  } catch {
    // Refused, timed out, not resolvable, too large or not JSON: the page says the frontend did not answer.
    return null
  }
}

/**
 * The body of a response as text, read no further than `maxBytes` after decompression.
 *
 * @throws `RangeError` for a longer body, `TypeError` for a chunk that is not bytes.
 */
async function textWithin(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let bytes = 0
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    // Node's types leave a chunk untyped; a fetched body is made of bytes.
    const chunk: unknown = read.value
    if (!(chunk instanceof Uint8Array)) throw new TypeError('A chunk of the body is not bytes')
    bytes += chunk.byteLength
    if (bytes > maxBytes) {
      await reader.cancel()
      throw new RangeError(`The body is longer than ${maxBytes} bytes`)
    }
    text += decoder.decode(chunk, { stream: true })
  }
  return text + decoder.decode()
}

function originOf(url: string | null): string | null {
  if (!url) return null
  try {
    // The origin drops any credentials, path and query.
    return new URL(url).origin
  } catch {
    // The site's own regex refuses such a value; a row that has one has no frontend to ask.
    return null
  }
}
