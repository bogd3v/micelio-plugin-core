import { SITES_READ_PERMISSION } from '../../permissions'

/** The content type UID of a site. */
export const SITE_UID = SITES_READ_PERMISSION.subject
/** What the Create button needs: the Content Manager permission to create a site. */
export const CREATE_PERMISSION = {
  action: 'plugin::content-manager.explorer.create',
  subject: SITE_UID,
}

/** Whether the caller holds the wanted permission (a `null` subject matches any subject). */
export const can = (
  permissions: { action: string; subject?: string | null }[],
  wanted: { action: string; subject: string | null }
): boolean =>
  permissions.some(
    ({ action, subject }) =>
      action === wanted.action && (wanted.subject === null || subject === wanted.subject)
  )

/** The Content Manager's path to the edit view of one site. */
export const entryPath = (documentId: string): string =>
  `/content-manager/collection-types/${SITE_UID}/${documentId}`
