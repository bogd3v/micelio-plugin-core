import { useFetchClient } from '@strapi/strapi/admin'
import { useCallback, useEffect, useState } from 'react'

import type { ThemeListAnswer } from '../../../server/src/types/themes'
import { withoutUndefined } from '../../../server/src/utils/without-undefined'
import { ANSWER_REFUSALS, outcomeOf } from '../utils/fetchError'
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
 * is read.
 *
 * @param reread - Reads the themes again without the page's loading state.
 */
export function useThemeList(
  site: string,
  reread: () => void
): {
  change: ThemeListChange
  add: (theme: ThemeRef) => Promise<void>
  remove: (theme: ThemeRef) => Promise<void>
} {
  const client = useFetchClient()
  const [change, setChange] = useState<ThemeListChange>({ kind: 'idle' })

  // A change belongs to the site it was asked for.
  useEffect(() => {
    setChange({ kind: 'idle' })
  }, [site])

  const send = useCallback(
    async (action: 'add' | 'remove', theme: ThemeRef) => {
      setChange({ kind: 'sending', theme: themeLabel(theme) })
      try {
        const outcome = outcomeOf<ThemeListAnswer>(
          await client.post(
            `/micelio/themes/${action}`,
            { site, id: theme.id, version: theme.version },
            ANSWER_REFUSALS
          )
        )
        if (!outcome.ok) {
          setChange(
            withoutUndefined({ kind: 'refused', code: outcome.code, detail: outcome.detail })
          )
          return
        }
        setChange({ kind: 'idle' })
        reread()
      } catch {
        // No answer: nothing tells whether the list was written.
        setChange({ kind: 'refused' })
      }
    },
    [client, reread, site]
  )

  const add = useCallback((theme: ThemeRef) => send('add', theme), [send])
  const remove = useCallback((theme: ThemeRef) => send('remove', theme), [send])
  return { change, add, remove }
}
