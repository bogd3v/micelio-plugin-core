// The value of a relation of a block, as the Content Manager's API reads and writes it (#208).

/** One side of a change of a relation: the entry by `documentId`, in a locale when it has one. */
interface RelationRef {
  documentId: string
  locale?: string
}

/**
 * A change of a relation as the Content Manager's form sends it: the entries to connect and to
 * disconnect. Both empty leave the relation as it is.
 */
export interface RelationChange {
  connect: RelationRef[]
  disconnect: RelationRef[]
}

/** What the field holds now, read from its value. */
export type RelationChoice =
  /** The value is the Content Manager's read (`{ count }`) or an empty change: what is stored. */
  { kind: 'stored' } | { kind: 'entry'; documentId: string } | { kind: 'none' }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const refsOf = (value: unknown): RelationRef[] =>
  Array.isArray(value)
    ? value.flatMap((ref: unknown) =>
        isRecord(ref) && typeof ref.documentId === 'string'
          ? [
              typeof ref.locale === 'string'
                ? { documentId: ref.documentId, locale: ref.locale }
                : { documentId: ref.documentId },
            ]
          : []
      )
    : []

/**
 * What a relation field holds: the stored entry until the editor changes it, then the entry the
 * change connects, or none when it only disconnects.
 */
export function relationChoiceOf(value: unknown): RelationChoice {
  if (!isRecord(value)) return { kind: 'stored' }
  const [connected] = refsOf(value.connect)
  if (connected) return { kind: 'entry', documentId: connected.documentId }
  return refsOf(value.disconnect).length > 0 ? { kind: 'none' } : { kind: 'stored' }
}

/**
 * The value a choice in the select writes, in the form the Content Manager's form writes a relation
 * of a component: `connect` the entry chosen and `disconnect` every other entry the relation may
 * hold, or both empty for **None** when it may hold none.
 *
 * @remarks
 * The form also sends each entry's row `id` and `isTemporary`; the document service resolves an
 * entry by its `documentId` and locale and drops the rest, so the stored value is the same.
 *
 * Several entries may be held because a save in between changes what the CMS holds: the entry read
 * when the panel opened, and each one the panel connected since. A change built from the first
 * alone writes nothing when the editor goes back to it, or to **None**, after a save (#208). The
 * entry chosen is connected even when it may be held already: an empty change reads back as what
 * the panel read when it opened (`relationChoiceOf`), which a save since may have changed.
 *
 * @param held - The entries the relation may hold in the CMS, by `documentId`; empty for none.
 * @param chosen - The `documentId` chosen, or `null` for **None**.
 * @param locale - The page's locale, for a localized target; `null` for a type that is not.
 */
export function relationChange(
  held: readonly string[],
  chosen: string | null,
  locale: string | null
): RelationChange {
  const ref = (documentId: string): RelationRef =>
    locale ? { documentId, locale } : { documentId }
  const others = [...new Set(held)].filter((documentId) => documentId !== chosen)
  return {
    connect: chosen ? [ref(chosen)] : [],
    disconnect: others.map(ref),
  }
}

/** Whether a value the panel writes is a change of a relation, not a file. */
export function isRelationChange(value: unknown): value is RelationChange {
  return isRecord(value) && Array.isArray(value.connect) && Array.isArray(value.disconnect)
}
