// The indexed reads of the suites. Under `noUncheckedIndexedAccess` a read by index or by key may be
// `undefined`: these answer the element, or fail the test with what was missing.

/**
 * The element of a list at `index`.
 *
 * @throws `Error`, which fails the test, when the list holds none there; it names the index and the
 * length of the list.
 */
export function elementAt<T>(list: readonly T[], index: number): T {
  const element = list[index]
  if (element === undefined) {
    throw new Error(`No element at index ${index} of a list of ${list.length}`)
  }
  return element
}

/**
 * The value of a record at `key`.
 *
 * @throws `Error`, which fails the test, when the record holds none; it names the key and the keys
 * the record has.
 */
export function entryOf<T>(record: Readonly<Record<string, T>>, key: string): T {
  const value = record[key]
  if (value === undefined) {
    throw new Error(`No entry "${key}" among: ${Object.keys(record).join(', ')}`)
  }
  return value
}
