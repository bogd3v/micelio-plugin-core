import { z } from 'zod'

/**
 * `value` itself, typed by `schema`, for data that comes from outside the code: Strapi, the
 * database, a request or another plugin.
 *
 * @remarks
 * The value is checked and handed back as it is: nothing is stripped, copied or converted, so the
 * methods of a service keep their object, and `schema` must not transform. Only what it declares
 * is checked.
 *
 * @param source - What the value is, for the error message.
 * @throws `TypeError` when the value does not have the shape. The message names `source` and the
 * failing paths (the path of a `z.record` includes the key), never a value. A route that lets it
 * through answers Strapi's 500, which says nothing of it; the server logs the message.
 */
export function readAs<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
  source: string
): z.output<Schema> {
  if (hasShape(schema, value)) return value
  const paths = schema
    .safeParse(value)
    .error?.issues.map((issue) => issue.path.map(String).join('.') || '(value)')
  throw new TypeError(`[micelio] unexpected shape of ${source}: ${paths?.join(', ') ?? ''}`)
}

/**
 * The schema of an object, or a function, that has a method under each of `names`, for a service a
 * library types as `any`.
 *
 * @remarks
 * Only that the methods are there is checked: `T` states what they take and answer.
 */
export function withMethods<T>(...names: readonly (keyof T & string)[]): z.ZodType<T> {
  return z.custom<T>(
    (value) =>
      (typeof value === 'object' || typeof value === 'function') &&
      value !== null &&
      names.every((name) => typeof Reflect.get(value, name) === 'function')
  )
}

function hasShape<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown
): value is z.output<Schema> {
  return schema.safeParse(value).success
}
