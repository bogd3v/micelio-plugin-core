import type { Core } from '@strapi/strapi'
import type {
  ThemeInstallActivationAnswer,
  ThemeListAnswer,
  ThemePin,
  ThemeIndex,
} from '../types/themes'
import {
  requireSite,
  ThemeChangeError,
  unavailable,
  withSite,
  writePin,
  writeTheme,
} from './activate'
import { asCheckedList, REFUSALS } from './documents'
import { readSiteThemes, revertTarget, type ThemeSite } from './read'
import {
  findPin,
  installedFrom,
  isSamePin,
  pinFrom,
  planAddition,
  refusalOfRemoval,
  withStates,
  type InstalledRefusal,
} from './rules'

/** A change of the installed list: the site (the default one when `null`) and the theme at an exact version. */
export interface InstalledRequest {
  site: string | null
  id: string
  version: string
}

/**
 * Adds a data-only theme of the registry to a site's installed list, which its frontend follows.
 *
 * @remarks
 * Does not need the frontend to answer: without it, the theme is checked against the last registry
 * index it answered ({@link readSiteThemes}). Adding a theme that is already on the list writes nothing.
 * `installedListDocuments` records the change.
 *
 * @throws {@link ThemeChangeError} `themeSiteNotFound`, or the refusal of `planAddition`. Each writes
 * nothing.
 */
export async function addTheme(
  strapi: Core.Strapi,
  request: InstalledRequest
): Promise<ThemeListAnswer> {
  const { index } = await readSiteThemes(strapi, await requireSite(strapi, request.site))
  return withSite(strapi, request.site, async (site) => {
    const { pin, installed } = await addPin(strapi, site, request, index)
    return { site: site.slug, pin, installed }
  })
}

/**
 * Takes a theme off a site's installed list. Asks the frontend nothing.
 *
 * @throws {@link ThemeChangeError} `themeSiteNotFound`, `themeNotListed` (404) when the list does not
 * hold that version, `themeActive` or `themePrevious` (409) for the site's active theme and the one a
 * revert goes back to. Each writes nothing.
 */
export async function removeTheme(
  strapi: Core.Strapi,
  request: InstalledRequest
): Promise<ThemeListAnswer> {
  return withSite(strapi, request.site, async (site) => {
    const before = installedFrom(site.theme)
    const pin = findPin(request, before)
    if (!pin) throw refused('themeNotListed', request)
    const active = pinFrom(site.theme)
    const refusal = refusalOfRemoval(pin, {
      active,
      previous: await revertTarget(strapi, site, active),
    })
    if (refusal) throw refused(refusal, request)
    const installed = before.filter((each) => each !== pin)
    await asCheckedList(() => writeTheme(strapi, site, { installed }))
    return { site: site.slug, pin, installed }
  })
}

/**
 * Adds a theme to a site's installed list and activates it once the frontend reports it `installed`.
 *
 * @remarks
 * One call adds the pin when the list lacks it and switches only if the status of that moment reports
 * it installed (`isActivated`). Nothing waits in the background: the caller reads the list until the
 * frontend reports the theme installed and calls again (ADR-0009 of `micelio`, amendment of 2026-12-01,
 * points 2 and 5).
 *
 * @throws {@link ThemeChangeError} `themeSiteNotFound`, `themesFrontendUnavailable` (502) when the
 * frontend did not answer its status, or the refusal of `planAddition`. Each writes nothing.
 */
export async function installAndActivateTheme(
  strapi: Core.Strapi,
  request: InstalledRequest,
  adminUserId: number | null
): Promise<ThemeInstallActivationAnswer> {
  const asked = await requireSite(strapi, request.site)
  const { status, index } = await readSiteThemes(strapi, asked)
  if (!status) throw unavailable(asked)
  return withSite(strapi, request.site, async (site) => {
    const { pin } = await addPin(strapi, site, request, index)
    const theme = withStates([pin], status)[0]!
    const isActive = isSamePin(pin, pinFrom(site.theme))
    if (!isActive && theme.state === 'installed') {
      await writePin(strapi, site, pin, 'activate', adminUserId)
    }
    return { site: site.slug, theme, isActivated: isActive || theme.state === 'installed' }
  })
}

async function addPin(
  strapi: Core.Strapi,
  site: ThemeSite,
  request: InstalledRequest,
  index: ThemeIndex | null
): Promise<{ pin: ThemePin; installed: ThemePin[] }> {
  const before = installedFrom(site.theme)
  const plan = planAddition(request, before, index)
  if ('refusal' in plan) throw refused(plan.refusal, request)
  if (before.includes(plan.pin)) return { pin: plan.pin, installed: before }
  const installed = [...before, plan.pin]
  await asCheckedList(() => writeTheme(strapi, site, { installed }))
  return { pin: plan.pin, installed }
}

function refused(code: InstalledRefusal, { id, version }: InstalledRequest): ThemeChangeError {
  const { status, message } = REFUSALS[code]
  return new ThemeChangeError(code, status, message(`${id}@${version}`))
}
