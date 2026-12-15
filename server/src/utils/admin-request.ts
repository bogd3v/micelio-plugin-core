import { z } from 'zod'
import { readAs, withMethods } from './shape'

/** What decides whether an admin user may do something: the ability of their roles. */
export interface AdminAbility {
  /** A plugin permission has no subject, so `can` takes the action alone. */
  can(action: string, subject?: string): boolean
}

const abilitySchema = withMethods<AdminAbility>('can').nullish()

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/**
 * The ability Strapi's admin authentication leaves in `ctx.state.userAbility`, or `undefined` (or
 * `null`) when the request has none.
 *
 * @param state - The `ctx.state` of the request, or the `state` of `strapi.requestContext.get()`.
 * @throws `TypeError` when the request holds an ability without `can`: a route that lets it
 * through answers 500, as it did when `can` was called on it.
 */
export function abilityOf(state: unknown): AdminAbility | null | undefined {
  const ability = isRecord(state) ? state.userAbility : undefined
  return readAs(abilitySchema, ability, 'the ability of the request')
}

/**
 * The id of the admin user of the request, from `ctx.state.user`; `null` when it has no user or
 * the user's `id` is not a number.
 */
export function adminUserIdOf(state: unknown): number | null {
  const user = isRecord(state) ? state.user : undefined
  const id = isRecord(user) ? user.id : undefined
  return typeof id === 'number' ? id : null
}

/**
 * The admin user of the request, from `ctx.state.user`, with whatever `id` it holds.
 *
 * @throws `TypeError` when the request has no user: a route that lets it through answers 500, as it
 * did when the `id` of no user was read.
 */
export function adminUserOf(state: unknown): { id?: unknown } {
  const user = isRecord(state) ? state.user : undefined
  return readAs(z.looseObject({}), user, 'the admin user')
}
