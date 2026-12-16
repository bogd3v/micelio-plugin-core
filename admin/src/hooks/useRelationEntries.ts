import { useFetchClient } from '@strapi/strapi/admin'
import { useEffect, useRef, useState } from 'react'

import type { EntriesAnswer, EntryOption } from '../../../server/src/types/entries'

/** The entries the select offers: the first page of the route's answer for what the editor typed. */
export type EntriesResource =
  | { kind: 'loading'; previous?: EntriesAnswer }
  | { kind: 'ready'; answer: EntriesAnswer }
  | { kind: 'error' }

/** What the relation holds in the CMS: `null` for none, `undefined` while it is read. */
export type StoredEntry = EntryOption | null | undefined

/** Where a relation of a block is stored: the component, its row and the attribute. */
export interface RelationSource {
  component: string
  /** The component's row; `undefined` for a block or an item not saved yet, which holds none. */
  id: number | undefined
  field: string
}

/** The entries read so far, by type and `documentId`: a chosen entry keeps its label across panels. */
const known = new Map<string, EntryOption>()
const keyOf = (target: string, documentId: string) => `${target}|${documentId}`

/** The entry of a type the panel has read, by `documentId`; `undefined` for one it has not. */
export function knownEntry(target: string, documentId: string): EntryOption | undefined {
  return known.get(keyOf(target, documentId))
}

/**
 * Reads `GET /micelio/entries` for a site, a locale and what the editor typed (`docs/api.md`),
 * again when one changes, and keeps the last answer while the next one loads.
 *
 * @param site - The `documentId` of the page's site.
 */
export function useEntries(
  target: string,
  site: string,
  locale: string | null,
  q: string
): EntriesResource {
  const client = useFetchClient()
  const clientRef = useRef(client)
  clientRef.current = client
  const [resource, setResource] = useState<EntriesResource>({ kind: 'loading' })

  useEffect(() => {
    let isCurrent = true
    setResource((now) =>
      now.kind === 'ready'
        ? { kind: 'loading', previous: now.answer }
        : now.kind === 'loading' && now.previous
          ? { kind: 'loading', previous: now.previous }
          : { kind: 'loading' }
    )
    const load = async () => {
      try {
        const { data } = await clientRef.current.get<EntriesAnswer>('/micelio/entries', {
          params: { uid: target, site, ...(locale ? { locale } : {}), ...(q ? { q } : {}) },
        })
        for (const entry of data.data) known.set(keyOf(target, entry.documentId), entry)
        if (isCurrent) setResource({ kind: 'ready', answer: data })
      } catch {
        if (isCurrent) setResource({ kind: 'error' })
      }
    }
    // A pause between keystrokes: the first read is at once.
    const timer = setTimeout(() => void load(), q ? 180 : 0)
    return () => {
      isCurrent = false
      clearTimeout(timer)
    }
  }, [target, site, locale, q])

  return resource
}

/**
 * The entry a relation of a stored block holds, from the Content Manager's
 * `GET /content-manager/relations/:component/:id/:field`, labelled by `mainField` as the entries
 * route labels it. A block not saved yet holds none.
 *
 * @param mainField - The target's main field, from the entries route; nothing is read without it.
 */
export function useStoredEntry(
  target: string,
  source: RelationSource,
  mainField: string | undefined
): StoredEntry {
  const client = useFetchClient()
  const clientRef = useRef(client)
  clientRef.current = client
  const [stored, setStored] = useState<{ key: string; entry: EntryOption | null }>()
  const { component, id, field } = source
  const key = `${component}|${id ?? ''}|${field}|${mainField ?? ''}`

  useEffect(() => {
    if (id === undefined || !mainField) return
    let isCurrent = true
    void (async () => {
      try {
        const { data } = await clientRef.current.get<{ results?: Record<string, unknown>[] }>(
          `/content-manager/relations/${component}/${id}/${field}`
        )
        const found = data.results?.[0]
        const documentId = found?.documentId
        const entry: EntryOption | null =
          found && typeof documentId === 'string'
            ? {
                documentId,
                label:
                  typeof found[mainField] === 'string' && found[mainField] !== ''
                    ? found[mainField]
                    : documentId,
                status:
                  found.status === 'draft' ||
                  found.status === 'published' ||
                  found.status === 'modified'
                    ? found.status
                    : null,
              }
            : null
        if (entry) known.set(keyOf(target, entry.documentId), entry)
        if (isCurrent) setStored({ key, entry })
      } catch {
        // The relation cannot be read: the field shows none, and choosing still writes a change.
        if (isCurrent) setStored({ key, entry: null })
      }
    })()
    return () => {
      isCurrent = false
    }
  }, [component, id, field, mainField, target, key])

  if (id === undefined) return null
  return stored?.key === key ? stored.entry : undefined
}
