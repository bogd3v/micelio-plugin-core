import { useFetchClient } from '@strapi/strapi/admin'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { ThemeListAnswer } from '../../../server/src/types/themes'
import { withoutUndefined } from '../../../server/src/utils/without-undefined'
import { ANSWER_REFUSALS, outcomeOf, type Outcome } from '../utils/fetchError'
import { themeLabel, type ThemeRef } from '../utils/themes'

/** Where a change of the installed list the page asked for stands. */
export type ThemeListChange =
  | { kind: 'idle' }
  /** `theme` is the {@link themeLabel} of the one being added or removed. */
  | { kind: 'sending'; theme: string }
  | { kind: 'refused'; code?: string; detail?: string }

/**
 * Adds a theme to the installed list of `site`, or takes it off (`POST /micelio/themes/add` and
 * `/remove`), then reads the page again through `reread`. A refusal is kept in `change` and nothing
 * is read. Once the page asks for another site, an answer still on its way changes nothing, also when
 * the page is back on the first site by then; the change itself is not cancelled.
 *
 * @param page - `asked`, the site the page's address asks for (`null` for the default one), and `reread`,
 * which reads the themes again without the page's loading state.
 * @returns The actions resolve to whether the page stayed on the site the change was asked for.
 */
export function useThemeList(
  site: string,
  page: { asked: string | null; reread: () => void }
): {
  change: ThemeListChange
  add: (theme: ThemeRef) => Promise<boolean>
  remove: (theme: ThemeRef) => Promise<boolean>
} {
  const { asked, reread } = page
  const client = useFetchClient()
  const [change, setChange] = useState<ThemeListChange>({ kind: 'idle' })
  // The request whose answer counts: a change of site leaves none.
  const requestRef = useRef(0)

  // A change belongs to the site it was asked for.
  useEffect(() => {
    setChange({ kind: 'idle' })
  }, [site])

  // By `asked`, not `site`: a page that loads the default site again has no slug for a moment.
  useEffect(
    () => () => {
      requestRef.current += 1
    },
    [asked]
  )

  const send = useCallback(
    async (action: 'add' | 'remove', theme: ThemeRef): Promise<boolean> => {
      requestRef.current += 1
      const sent = requestRef.current
      setChange({ kind: 'sending', theme: themeLabel(theme) })
      let outcome: Outcome<ThemeListAnswer>
      try {
        outcome = outcomeOf<ThemeListAnswer>(
          await client.post(
            `/micelio/themes/${action}`,
            { site, id: theme.id, version: theme.version },
            ANSWER_REFUSALS
          )
        )
      } catch {
        // No answer: nothing tells whether the list was written.
        outcome = { ok: false }
      }
      if (sent !== requestRef.current) return false
      if (outcome.ok) {
        setChange({ kind: 'idle' })
        reread()
      } else {
        const { code, detail } = outcome
        setChange(withoutUndefined({ kind: 'refused', code, detail }))
      }
      return true
    },
    [client, reread, site]
  )

  const add = useCallback((theme: ThemeRef) => send('add', theme), [send])
  const remove = useCallback((theme: ThemeRef) => send('remove', theme), [send])
  return { change, add, remove }
}
