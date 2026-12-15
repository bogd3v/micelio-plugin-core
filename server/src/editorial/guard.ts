import type { Core, Modules, UID } from '@strapi/strapi'
import { errors } from '@strapi/utils'
import { EDITORIAL_ATTRIBUTE } from '../constants/editorial'
import { isEditorial } from '.'
import { isInsideTransition } from './context'
import { withoutUndefined } from '../utils/without-undefined'

type Params = Record<string, unknown> & {
  data?: Record<string, unknown>
  documentId?: string
  status?: string
}

const PUBLISHING_ACTIONS = new Set(['publish', 'unpublish'])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The document service middleware that keeps publishing in the hands of the transitions.
 *
 * @remarks
 * For a type made with `withEditorial`, outside a transition:
 * - `publish` and `unpublish` are refused, and so is a `create` or `update` that asks for the
 *   published status. This covers the Content Manager and the content API alike.
 * - A new entry starts in `draft`, whatever it was sent with.
 * - An update keeps the stored component: a different `state` is refused, and the other fields of
 *   the component, which the Content Manager sends back on every save, are left as they are.
 * - An update of a `scheduled` entry moves it back to `draft` and clears its `publishAt`: what was
 *   scheduled is not what would publish, so the editor schedules it again (issue #57). It is the
 *   edit itself, not a transition: it needs no role of the site's policy and fires no hook.
 */
export function editorialGuard(strapi: Core.Strapi): Modules.Documents.Middleware.Middleware {
  return async (context, next) => {
    if (isInsideTransition() || !isEditorial(strapi.contentType(context.uid))) return next()
    const params: Params = context.params

    if (
      PUBLISHING_ACTIONS.has(context.action) ||
      ((context.action === 'create' || context.action === 'update') &&
        params.status === 'published')
    ) {
      throw new errors.ForbiddenError('Entries are published through the editorial transitions')
    }
    if (context.action === 'create') {
      const state = stateOf(params.data?.[EDITORIAL_ATTRIBUTE])
      if (state !== undefined && state !== 'draft') {
        throw new errors.ValidationError('A new entry starts in the draft editorial state')
      }
      params.data = { ...params.data, [EDITORIAL_ATTRIBUTE]: { state: 'draft' } }
    }
    if (context.action === 'update' && params.data) {
      const stored = await storedEditorial(strapi, context.uid, context.params)
      const data = { ...params.data }
      if (EDITORIAL_ATTRIBUTE in data) {
        const state = stateOf(data[EDITORIAL_ATTRIBUTE])
        if (state !== undefined && state !== (stored?.state ?? 'draft')) {
          throw new errors.ValidationError('The editorial state changes only through a transition')
        }
        delete data[EDITORIAL_ATTRIBUTE]
      }
      if (stored?.state === 'scheduled') {
        data[EDITORIAL_ATTRIBUTE] = {
          state: 'draft',
          publishAt: null,
          reviewedBy: idOf(stored.reviewedBy),
          publishedBy: idOf(stored.publishedBy),
          note: stored.note ?? null,
        }
      }
      params.data = data
    }
    return next()
  }
}

/** The `state` of the editorial component a write sends, whatever it holds. */
const stateOf = (sent: unknown): unknown => (isRecord(sent) ? sent.state : undefined)

/** The `id` of a populated relation, or `null` when it is empty. */
export const idOf = (related: unknown): unknown => (isRecord(related) ? (related.id ?? null) : null)

/** The editorial component of the stored draft, or `null` when it has none. */
async function storedEditorial(
  strapi: Core.Strapi,
  uid: UID.ContentType,
  params: { documentId?: string; locale?: string }
): Promise<Record<string, unknown> | null> {
  const entry = await strapi.documents(uid).findOne({
    documentId: params.documentId ?? '',
    ...withoutUndefined({ locale: params.locale }),
    status: 'draft',
    populate: { [EDITORIAL_ATTRIBUTE]: { populate: ['reviewedBy', 'publishedBy'] } },
  })
  const editorial: unknown = entry?.[EDITORIAL_ATTRIBUTE]
  return isRecord(editorial) ? editorial : null
}
