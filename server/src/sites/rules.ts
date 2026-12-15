import type { Core, Modules, UID } from '@strapi/strapi'
import { errors } from '@strapi/utils'
import { z } from 'zod'
import { SITE_UID } from '../constants/site'
import { parseEditorialPolicy } from '../editorial/machine'
import { normalizeHosts } from '../site-scope/hosts'
import { readAs } from '../utils/shape'

type Params = Record<string, unknown> & { data?: Record<string, unknown>; documentId?: string }

const SITE = SITE_UID as UID.ContentType

/**
 * The document service middleware that keeps the sites consistent.
 *
 * @remarks
 * - `hosts` is a list of host names in lower case, and no two sites share one.
 * - `editorialPolicy`, when set, maps user transitions to lists of role codes.
 * - Exactly one site is the default: making a site the default takes it from the previous one,
 *   and the default site can be neither unset nor deleted. Make another site the default first.
 */
export function siteRules(strapi: Core.Strapi): Modules.Documents.Middleware.Middleware {
  return async (context, next) => {
    if (context.uid !== SITE) return next()
    const params = context.params as Params
    const documentId = context.action === 'create' ? undefined : params.documentId

    if (context.action === 'delete' && documentId && (await isDefaultSite(strapi, documentId))) {
      throw new errors.ValidationError('The default site cannot be deleted')
    }
    if (context.action !== 'create' && context.action !== 'update') return next()

    const data = params.data ?? {}
    if ('hosts' in data) {
      const hosts = normalizeHosts(data.hosts)
      if ('error' in hosts) throw new errors.ValidationError(hosts.error)
      const taken = await hostsOfOtherSites(strapi, documentId)
      const shared = hosts.find((host) => taken.has(host))
      if (shared) throw new errors.ValidationError(`Another site already has the host "${shared}"`)
      data.hosts = hosts
    }
    if ('editorialPolicy' in data) {
      const parsed = parseEditorialPolicy(data.editorialPolicy)
      if ('error' in parsed) throw new errors.ValidationError(parsed.error)
    }
    if (
      context.action === 'update' &&
      data.isDefault === false &&
      documentId &&
      (await isDefaultSite(strapi, documentId))
    ) {
      throw new errors.ValidationError('Make another site the default instead')
    }

    const result = await next()
    if (data.isDefault === true) {
      const saved = documentIdOf(result) ?? documentId
      await strapi.db.query(SITE).updateMany({
        where: { isDefault: true, documentId: { $ne: saved } },
        data: { isDefault: false },
      })
    }
    return result
  }
}

async function isDefaultSite(strapi: Core.Strapi, documentId: string): Promise<boolean> {
  return (await strapi.db.query(SITE).count({ where: { documentId, isDefault: true } })) > 0
}

async function hostsOfOtherSites(
  strapi: Core.Strapi,
  documentId: string | undefined
): Promise<Set<string>> {
  const found: unknown = await strapi.db.query(SITE).findMany({
    select: ['hosts'],
    where: documentId ? { documentId: { $ne: documentId } } : {},
  })
  // `hosts` is read as it is: what is not a list of names takes no name.
  const rows = readAs(z.array(z.looseObject({})), found, 'the hosts of the other sites')
  return new Set(
    rows.flatMap(({ hosts }) =>
      Array.isArray(hosts) ? hosts.filter((host): host is string => typeof host === 'string') : []
    )
  )
}

// The `documentId` of what a write answers, when it is text.
function documentIdOf(result: unknown): string | undefined {
  if (typeof result !== 'object' || result === null || !('documentId' in result)) return undefined
  return typeof result.documentId === 'string' ? result.documentId : undefined
}
