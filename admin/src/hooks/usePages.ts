import { useFetchClient } from '@strapi/strapi/admin'
import { useEffect, useRef, useState } from 'react'

import type { PageOption, PagesAnswer } from '../../../server/src/types/entries'

/** The pages the link field offers: the first page of the route's answer for what the editor typed. */
export type PagesResource =
  | { kind: 'idle' }
  | { kind: 'loading'; previous?: PagesAnswer }
  | { kind: 'ready'; answer: PagesAnswer }
  | { kind: 'error' }

/** Where the pages are listed: the page's site, by `documentId`, and its locale. */
export interface PagesScope {
  site: string
  /** `null` for a type that is not localized. */
  locale: string | null
}

/** The pages read so far, by site, locale and path: a chosen page keeps its title across panels. */
const known = new Map<string, PageOption>()
const keyOf = (scope: PagesScope, path: string) => `${scope.site}|${scope.locale ?? ''}|${path}`

/** The page of a site at a path that the panel has read; `undefined` for one it has not. */
export function knownPage(scope: PagesScope, path: string): PageOption | undefined {
  return known.get(keyOf(scope, path))
}

/**
 * Reads `GET /micelio/entries?pages=true` for a site, a locale and what the editor typed
 * (`docs/api.md`), again when one changes, and keeps the last answer while the next one loads.
 *
 * @param isEnabled - Nothing is read while it is false: the resource stays `idle`.
 */
export function usePages(scope: PagesScope, q: string, isEnabled: boolean): PagesResource {
  const client = useFetchClient()
  const clientRef = useRef(client)
  clientRef.current = client
  const [resource, setResource] = useState<PagesResource>({ kind: 'idle' })
  const { site, locale } = scope

  useEffect(() => {
    if (!isEnabled) return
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
        const { data } = await clientRef.current.get<PagesAnswer>('/micelio/entries', {
          params: { pages: 'true', site, ...(locale ? { locale } : {}), ...(q ? { q } : {}) },
        })
        for (const page of data.data) known.set(keyOf({ site, locale }, page.path), page)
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
  }, [site, locale, q, isEnabled])

  return resource
}
