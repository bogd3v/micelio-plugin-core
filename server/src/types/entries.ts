// What `GET /micelio/entries` answers: the entries of a site-scoped type the block panel's relation
// select offers (`docs/api.md`).

/** Where an entry of a type with draft and publish stands, as the Content Manager names it. */
export type EntryStatus = 'draft' | 'published' | 'modified'

/** One entry of the type, in the site and the locale asked for. */
export interface EntryOption {
  documentId: string
  /** The value of the type's main field, or the `documentId` when it has none. */
  label: string
  /** `null` for a type without draft and publish. */
  status: EntryStatus | null
}

/** The answer of `GET /micelio/entries`. */
export interface EntriesAnswer {
  data: EntryOption[]
  meta: {
    /**
     * The type's main field (the `mainField` of its Content Manager configuration), so a client
     * that reads an entry elsewhere labels it as this route does.
     */
    mainField: string
    pagination: { page: number; pageSize: number; pageCount: number; total: number }
  }
}
