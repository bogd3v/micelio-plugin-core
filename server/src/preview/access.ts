import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import { isContentTypeUid } from '../page-templates/read'
import { SITE_ATTRIBUTE } from '../site-scope'
import { readAs, withMethods } from '../utils/shape'
import { withoutUndefined } from '../utils/without-undefined'

/** What decides whether an admin user may read a draft: the ability of their roles. */
export interface UserAbility {
  /** A plugin permission has no subject, so `can` takes the action alone. */
  can(action: string): boolean
}

interface PermissionChecker {
  cannot: Record<'read', (entity: object) => boolean>
}

// What is read of the database, and the service of Strapi's admin that makes an ability.
const draftRow = z
  .looseObject({
    locale: z.string().nullish(),
    site: z.looseObject({ documentId: z.string() }).nullish(),
  })
  .nullable()
const permissionService = z.looseObject({
  engine: withMethods<{ generateUserAbility(user: object): Promise<unknown> }>(
    'generateUserAbility'
  ),
})

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The draft an admin user may read: its site and the locale of the version found. */
interface ReadableDraft {
  siteDocumentId: string
  locale: string | null
}

/** Why a draft cannot be previewed, or the draft itself. */
export type DraftAccess =
  | { status: 'ok'; draft: ReadableDraft }
  | { status: 'missing' }
  | { status: 'forbidden' }
  | { status: 'not-site-scoped' }

/**
 * Finds a draft and checks that the abilities may read it, the way the Content Manager does.
 *
 * @remarks
 * `createdBy` is populated so that conditions such as `isCreator` apply. The locale found is the
 * one a request without `locale` resolves to, so the credential is bound to the draft shown.
 *
 * @throws `TypeError` when the draft's site has no `documentId`; a route that lets it through answers 500.
 */
export async function readableDraft(
  strapi: Core.Strapi,
  userAbility: unknown,
  contentType: string,
  documentId: string,
  locale?: string | null
): Promise<DraftAccess> {
  if (
    !isContentTypeUid(strapi, contentType) ||
    !strapi.contentType(contentType)?.attributes?.[SITE_ATTRIBUTE]
  ) {
    return { status: 'not-site-scoped' }
  }
  const found = await strapi.documents(contentType).findOne({
    documentId,
    ...withoutUndefined({ locale: locale ?? undefined }),
    status: 'draft',
    populate: { [SITE_ATTRIBUTE]: { fields: ['documentId'] }, createdBy: true },
  })
  const entry = readAs(draftRow, found, 'the draft to preview')
  if (!entry?.site) return { status: 'missing' }
  const checker = strapi
    .plugin('content-manager')
    .service<{ create(options: object): PermissionChecker }>('permission-checker')
    .create({ userAbility, model: contentType })
  if (checker.cannot.read(entry)) return { status: 'forbidden' }
  return {
    status: 'ok',
    draft: { siteDocumentId: entry.site.documentId, locale: entry.locale ?? null },
  }
}

/**
 * The abilities of an admin user as they are now, or `null` when the user is gone or inactive.
 *
 * @remarks
 * Read again at every exchange and every draft request, so a role that lost its permissions
 * stops working at once.
 */
export async function abilityOf(strapi: Core.Strapi, adminUser: number): Promise<unknown> {
  const user: unknown = await strapi.db
    .query('admin::user')
    .findOne({ where: { id: adminUser }, populate: ['roles'] })
  if (!isRecord(user) || user.isActive === false) return null
  const permissions = readAs(
    permissionService,
    strapi.service('admin::permission'),
    'the permission service'
  )
  return permissions.engine.generateUserAbility(user)
}
