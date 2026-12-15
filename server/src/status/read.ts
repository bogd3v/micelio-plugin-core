import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import packageJson from '../../../package.json'
import { BLOCKS } from '../../../contract/blocks'
import { SITE_UID } from '../constants/site'
import { extensionsOf } from '../extensions'
import { readFrontend } from '../host-check/facts'
import { contractsOf, describeSiblings, siblingPlugins } from './siblings'
import type { HostCheckService } from '../services/host-check'
import type {
  SiteTheme,
  SiteWithSections,
  StatusFrontend,
  StatusReport,
  StatusSite,
} from '../types/status'
import { readAs } from '../utils/shape'

// What is read of a site's rows: the populated sections and `theme`, and `hosts`, are read as they are.
const siteRow = z.looseObject({
  documentId: z.string(),
  locale: z.string().nullish(),
  name: z.string().nullish(),
  slug: z.string(),
  isDefault: z.boolean().nullish(),
  url: z.string().nullish(),
})

type SiteRow = z.output<typeof siteRow>

/**
 * Gathers what the status page shows.
 *
 * @remarks
 * The host check and the plugins' checks are the latest run (`hostCheck.latest()`), not a new one. The frontends are asked
 * for `/_health` on every call, at most two seconds each and in parallel: at boot they are usually
 * not up yet, so the boot's answer would be stale. `can` tells whether the caller holds a
 * registration's `permission`: the ids of the ones it does not hold are left out of `siblings`, and
 * the sibling says that some were (`hidden`).
 */
export async function readStatus(
  strapi: Core.Strapi,
  can: (permission: string) => boolean = () => true
): Promise<StatusReport> {
  const sites = await readSites(strapi)
  const latest = strapi.plugin('micelio').service<HostCheckService>('hostCheck').latest()
  return {
    plugin: { version: packageJson.version, coreLine: packageJson.micelio },
    sites,
    frontends: await readFrontends(sites),
    hostCheck: latest ?? null,
    blocks: { count: BLOCKS.length },
    siblings: describeSiblings(
      siblingPlugins(strapi),
      {
        adminPages: extensionsOf(strapi).adminPages(),
        siteSections: extensionsOf(strapi).siteSections(),
        statusChecks: extensionsOf(strapi).statusChecks(),
        exportSections: extensionsOf(strapi).exportSections(),
      },
      can
    ),
    contracts: contractsOf(),
    plugins: extensionsOf(strapi).statusResults(),
  }
}

/**
 * One entry per site, in the default locale when the site has it, the default site first.
 *
 * @throws `TypeError` when a site has a NULL `documentId` or `slug`: a route that lets it through answers 500.
 */
export async function readSites(strapi: Core.Strapi): Promise<StatusSite[]> {
  return (await readSiteRows(strapi, {})).map(toSite)
}

/**
 * The sites as `GET /micelio/sites` answers them: each with the instances of the site sections
 * named in `sections` (by section `id`), keyed by that `id`.
 */
export async function readSitesWithSections(
  strapi: Core.Strapi,
  sections: string[]
): Promise<SiteWithSections[]> {
  const attributes = Object.fromEntries(
    sections.map((id) => [extensionsOf(strapi).siteSectionAttribute(id), true])
  )
  const rows = await readSiteRows(strapi, { ...attributes, theme: true })
  return rows.map((row) => ({
    ...toSite(row),
    theme: themeOf(row.theme),
    sections: Object.fromEntries(
      sections.map((id) => [id, row[extensionsOf(strapi).siteSectionAttribute(id)] ?? null])
    ),
  }))
}

async function readSiteRows(
  strapi: Core.Strapi,
  populate: Record<string, boolean>
): Promise<SiteRow[]> {
  const locales = strapi.plugin('i18n').service<{
    getDefaultLocale: () => Promise<string>
  }>('locales')
  const defaultLocale = await locales.getDefaultLocale()
  const found: unknown = await strapi.db.query(SITE_UID).findMany({
    select: ['documentId', 'locale', 'name', 'slug', 'hosts', 'isDefault', 'url'],
    populate,
    orderBy: { slug: 'asc' },
  })
  const rows = readAs(z.array(siteRow), found, 'the rows of the sites')
  const byDocument = new Map<string, SiteRow>()
  for (const row of rows) {
    const kept = byDocument.get(row.documentId)
    if (!kept || (kept.locale !== defaultLocale && row.locale === defaultLocale)) {
      byDocument.set(row.documentId, row)
    }
  }
  const sites = [...byDocument.values()]
  return [...sites.filter((site) => site.isDefault), ...sites.filter((site) => !site.isDefault)]
}

function toSite(row: SiteRow): StatusSite {
  return {
    documentId: row.documentId,
    name: row.name ?? row.slug,
    slug: row.slug,
    hosts: Array.isArray(row.hosts) ? row.hosts.filter((host) => typeof host === 'string') : [],
    isDefault: row.isDefault === true,
    origin: originOf(row.url),
  }
}

/** The id and version of a site's `theme` component; `null` when it has none or no id. */
function themeOf(theme: unknown): SiteTheme | null {
  const { themeId, themeVersion } = isRecord(theme) ? theme : {}
  if (typeof themeId !== 'string' || themeId === '') return null
  return { id: themeId, version: typeof themeVersion === 'string' ? themeVersion : '' }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

function originOf(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    // Only the origin: a `url` could carry credentials, a path or a query.
    return new URL(url).origin
  } catch {
    // The site's regex refuses such a value; a row that has one shows no origin.
    return null
  }
}

async function readFrontends(sites: StatusSite[]): Promise<StatusFrontend[]> {
  const slugsByOrigin = new Map<string, string[]>()
  for (const { origin, slug } of sites) {
    if (origin) slugsByOrigin.set(origin, [...(slugsByOrigin.get(origin) ?? []), slug])
  }
  const origins = [...slugsByOrigin.keys()].sort()
  return Promise.all(
    origins.map(async (origin) => {
      const { reachable, version } = await readFrontend(origin)
      return {
        origin,
        sites: slugsByOrigin.get(origin) ?? [],
        health: reachable ? 'reachable' : 'unavailable',
        ...(version ? { version } : {}),
      } satisfies StatusFrontend
    })
  )
}
