import type { Core } from '@strapi/strapi'
import { ensureSiteSections } from './extensions/site-sections'
import { registerStatusRefresh } from './status/refresh'
import { registerScheduler } from './editorial/scheduler'
import { syncBlockCatalogue } from './migrations/block-catalogue'
import { ensureDefaultSite } from './migrations/default-site'
import { backfillSite } from './migrations/site-backfill'
import { registerBlocksPermissions } from './block-settings/permissions'
import { registerReviewPermission } from './editorial/permissions'
import { registerTemplatesPermission } from './page-templates/permissions'
import { registerPreviewPermission } from './preview/permissions'
import { registerPreviewRevocation } from './preview/revocation'
import { registerStatusPermission } from './status/permissions'
import { registerThemesPermission } from './themes/permissions'
import { registerTransferPermissions } from './transfers/permissions'
import type { AboutService } from './services/about'
import type { HostCheckService } from './services/host-check'
import type { TransfersService } from './services/transfers'

/** The first look at the frontends and the release feed; a failure is logged, never a failed boot. */
async function refreshAbout(strapi: Core.Strapi): Promise<void> {
  try {
    await strapi.plugin('micelio').service<AboutService>('about').refresh()
  } catch (error) {
    strapi.log.warn(`[micelio] the first check of the frontends failed: ${String(error)}`)
  }
}

/** Bootstrap phase: runs once the database and the other plugins are ready. */
const bootstrap = async ({ strapi }: { strapi: Core.Strapi }): Promise<void> => {
  await ensureDefaultSite(strapi)
  const backfilled = await backfillSite(strapi)
  if (backfilled > 0)
    strapi.log.info(`[micelio] gave the default site to ${backfilled} categories and tags`)
  await ensureSiteSections(strapi)
  // After the default site: the check reads the sites' origins.
  await strapi.plugin('micelio').service<HostCheckService>('hostCheck').enforce()
  registerScheduler(strapi)
  registerStatusRefresh(strapi)
  // In the background: the boot does not wait for a frontend or a feed.
  void refreshAbout(strapi)
  await registerStatusPermission(strapi)
  await registerPreviewPermission(strapi)
  await registerTransferPermissions(strapi)
  await registerBlocksPermissions(strapi)
  await registerTemplatesPermission(strapi)
  await registerReviewPermission(strapi)
  await registerThemesPermission(strapi)
  await strapi.plugin('micelio').service<TransfersService>('transfers').failInterrupted()
  registerPreviewRevocation(strapi)
  // Last: a boot the host check refuses announces no change.
  await syncBlockCatalogue(strapi)
}

export default bootstrap
