import type { Core } from '@strapi/strapi'
import { blockIdsDocuments } from './block-ids/documents'
import { blockOptionsDocuments } from './block-options/documents'
import { newsletterConsentDocuments } from './newsletter-consent/documents'
import { planCurrencyDocuments } from './plan-currency/documents'
import { blockSettingsDocuments } from './block-settings/documents'
import { registerComponents } from './components'
import { documentVersionDocuments } from './document-version/documents'
import { editorialGuard } from './editorial/guard'
import { siteSectionInstances } from './extensions/site-sections'
import { hooksOf } from './hooks'
import { iconDocuments } from './icons/documents'
import { registerIconField } from './icons/register'
import { renameLegacyUids } from './migrations/rename-legacy-uids'
import { templateFixedDocuments } from './page-templates/documents'
import { redirectDocuments } from './page-settings/documents'
import { registerPreviewShortcut } from './preview/shortcut'
import { fillReusableBlockZone } from './reusable-blocks'
import { reusableBlockDocuments } from './reusable-blocks/documents'
import { liftSeoLimits } from './seo'
import { seoDocuments } from './seo/documents'
import { siteCreatedHook } from './sites/hooks'
import { siteScopeDocuments } from './site-scope/documents'
import { siteRules } from './sites/rules'
import { themeDocuments } from './themes/documents'
import type { ReusableBlocksService } from './services/reusable-blocks'
import { readAs, withMethods } from './utils/shape'
import type { EntryPayload } from './types/hooks'

/** Register phase: runs before the database is ready. */
const register = ({ strapi }: { strapi: Core.Strapi }): void => {
  registerComponents(strapi)
  registerIconField(strapi)
  registerPreviewShortcut(strapi)
  liftSeoLimits(strapi)
  fillReusableBlockZone(strapi)
  // Before any plugin bootstraps: users-permissions deletes the permissions of an action that no
  // longer exists in its own bootstrap, and the rename has to reach them first (ADR-0017,
  // amendment of 2026-10-23).
  const beforeSync = readAs(
    withMethods<{ register(handler: () => Promise<void>): void }>('register'),
    strapi.hook('strapi::content-types.beforeSync'),
    'the hook strapi::content-types.beforeSync'
  )
  beforeSync.register(async () => {
    const report = await renameLegacyUids(strapi)
    if (report.actions + report.subjects + report.layouts > 0) {
      strapi.log.info(`[micelio] moved legacy category and tag UIDs: ${JSON.stringify(report)}`)
    }
  })
  // Outermost, so the hook runs once `siteRules` has finished, the default switch included.
  strapi.documents.use(siteCreatedHook(strapi))
  strapi.documents.use(siteRules(strapi))
  strapi.documents.use(documentVersionDocuments(strapi))
  // Inside the turn of the document: it compares the theme sent with the stored one.
  strapi.documents.use(themeDocuments(strapi))
  strapi.documents.use(siteSectionInstances(strapi))
  strapi.documents.use(siteScopeDocuments(strapi))
  strapi.documents.use(reusableBlockDocuments(strapi))
  strapi.documents.use(blockOptionsDocuments(strapi))
  strapi.documents.use(newsletterConsentDocuments(strapi))
  strapi.documents.use(planCurrencyDocuments(strapi))
  strapi.documents.use(blockIdsDocuments(strapi))
  strapi.documents.use(blockSettingsDocuments(strapi))
  strapi.documents.use(iconDocuments(strapi))
  strapi.documents.use(templateFixedDocuments(strapi))
  strapi.documents.use(redirectDocuments(strapi))
  strapi.documents.use(seoDocuments(strapi))
  strapi.documents.use(editorialGuard(strapi))
  // `strapi.plugin('micelio').hooks`: the `hooks` service under the name the API documents.
  Object.defineProperty(strapi.plugin('micelio'), 'hooks', {
    value: hooksOf(strapi),
    enumerable: true,
  })
  // A reusable block's publish, republish or unpublish lists the pages that show it (ADR-0022).
  const republish = (payload: EntryPayload) =>
    strapi.plugin('micelio').service<ReusableBlocksService>('reusableBlocks').republish(payload)
  hooksOf(strapi).on('afterPublish', republish)
  hooksOf(strapi).on('afterUnpublish', republish)
}

export default register
