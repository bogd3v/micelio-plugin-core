/** `T` with each field that may be `undefined` as an optional one, as `exactOptionalPropertyTypes` reads it. */
type WithoutUndefined<T> = {
  [K in keyof T as undefined extends T[K] ? never : K]: T[K]
} & {
  [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined>
}

/**
 * A copy of an object that leaves out the fields whose value is `undefined`, for a type whose
 * optional fields are absent when they have no value. A `null` stays.
 *
 * @example
 * ```ts
 * withoutUndefined({ documentId: 'abc', locale: undefined }) // { documentId: 'abc' }
 * ```
 */
export function withoutUndefined<const T extends object>(value: T): WithoutUndefined<T>
export function withoutUndefined(value: object): object {
  return Object.fromEntries(
    Object.entries<unknown>({ ...value }).filter(([, field]) => field !== undefined)
  )
}
