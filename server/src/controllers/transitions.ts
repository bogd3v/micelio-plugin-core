import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import type { Context } from 'koa'
import {
  EDITORIAL_NOTE_MAX_LENGTH,
  EDITORIAL_STATES,
  REVIEW_READ_PERMISSION,
} from '../constants/editorial'
import { TransitionError, type TransitionRequest } from '../editorial/transitions'
import type { TransitionsService } from '../services/transitions'
import { sendProblem } from '../utils/problem'
import { readAs, withMethods } from '../utils/shape'
import { withoutUndefined } from '../utils/without-undefined'

// The admin user of the request, as Strapi's admin authentication reads it, roles populated. A
// role is not checked: one that is not an object, or whose `code` is not text, matches no policy,
// as before.
const userSchema = z.looseObject({
  id: z.number(),
  roles: z.array(z.unknown()).nullish(),
})

interface PermissionChecker {
  cannot: Record<'read' | 'update' | 'publish', (entity: object, field?: string) => boolean>
}

const TITLES: Record<number, string> & Record<400 | 403, string> = {
  400: 'Bad Request',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
}

interface Ability {
  can(action: string, subject?: string): boolean
}

// What the admin's authentication puts in the context is typed `any`: checked here. An ability
// without `can` fails where it did.
const abilitySchema = withMethods<Ability>('can')

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** `POST /micelio/transitions` and `GET /micelio/review`, for an admin user: see `docs/api.md`. */
export default ({
  strapi,
}: {
  strapi: Core.Strapi
}): { perform(ctx: Context): Promise<void>; inReview(ctx: Context): Promise<void> } => ({
  async inReview(ctx) {
    const ability = readAs(abilitySchema, ctx.state.userAbility, 'the ability of the request')
    if (!ability.can(REVIEW_READ_PERMISSION)) {
      sendProblem(ctx, {
        type: 'about:blank',
        title: TITLES[403],
        status: 403,
        detail: `Reading the In review page needs the permission ${REVIEW_READ_PERMISSION}.`,
        code: 'reviewForbidden',
      })
      return
    }
    const checkers = new Map<string, PermissionChecker>()
    const checkerOf = (uid: string): PermissionChecker => {
      const checker =
        checkers.get(uid) ??
        strapi
          .plugin('content-manager')
          .service<{ create(options: object): PermissionChecker }>('permission-checker')
          .create({ userAbility: ability, model: uid })
      checkers.set(uid, checker)
      return checker
    }
    // The type first, then each entry: the conditions of the permission (an author's own entries,
    // some locales) decide which entries of a type the caller sees, and its fields which values of
    // an entry it sees.
    const mayRead = (uid: string, entry?: object, field?: string): boolean =>
      entry === undefined
        ? ability.can('plugin::content-manager.explorer.read', uid)
        : !checkerOf(uid).cannot.read(entry, field)
    const data = await strapi
      .plugin('micelio')
      .service<TransitionsService>('transitions')
      .inReview(mayRead)
    ctx.body = { data }
  },

  async perform(ctx) {
    const body = readBody(ctx.request.body)
    if (!body) {
      sendProblem(ctx, {
        type: 'about:blank',
        title: TITLES[400],
        status: 400,
        detail: `The body needs uid, documentId and to; locale, publishAt, a note of at most ${EDITORIAL_NOTE_MAX_LENGTH} characters and dryRun are optional`,
        code: 'editorialRequestInvalid',
      })
      return
    }
    const user = readAs(userSchema, ctx.state.user, 'the admin user')
    // Strapi's checker calls it only when a check asks: it is not read here.
    const userAbility: unknown = ctx.state.userAbility
    const checker = strapi
      .plugin('content-manager')
      .service<{ create(options: object): PermissionChecker }>('permission-checker')
      .create({ userAbility, model: body.uid })
    try {
      const result = await strapi
        .plugin('micelio')
        .service<TransitionsService>('transitions')
        .perform({
          ...body,
          actor: { kind: 'user', id: user.id, roles: codesOf(user.roles) },
          isPermitted: (action, entry) => !checker.cannot[action](entry),
        })
      ctx.body = { data: result }
    } catch (error) {
      if (!(error instanceof TransitionError)) throw error
      sendProblem(ctx, {
        type: 'about:blank',
        title: TITLES[error.status] ?? 'Error',
        status: error.status,
        detail: error.message,
        code: error.code,
        ...error.extensions,
      })
    }
  },
})

type TransitionBody = Omit<TransitionRequest, 'actor' | 'isPermitted'>

function readBody(body: unknown): TransitionBody | undefined {
  if (!isObject(body)) return undefined
  const { uid, documentId, locale, publishAt, note, dryRun } = body
  const to = EDITORIAL_STATES.find((state) => state === body.to)
  if (typeof uid !== 'string' || typeof documentId !== 'string') return undefined
  if (to === undefined) return undefined
  if (locale !== undefined && typeof locale !== 'string') return undefined
  if (publishAt !== undefined && typeof publishAt !== 'string') return undefined
  if (note !== undefined && typeof note !== 'string') return undefined
  if (dryRun !== undefined && typeof dryRun !== 'boolean') return undefined
  return withoutUndefined({ uid, documentId, to, locale, publishAt, note, dryRun })
}

/**
 * The codes of the roles of a user. A role that is not an object, or whose code is not text, is
 * left out: no policy lists it, so it never allowed a transition.
 */
function codesOf(roles: readonly unknown[] | null | undefined): string[] {
  return (roles ?? []).flatMap((role) =>
    isObject(role) && typeof role.code === 'string' ? [role.code] : []
  )
}
