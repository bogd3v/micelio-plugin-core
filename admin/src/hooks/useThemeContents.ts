import { useFetchClient } from '@strapi/strapi/admin'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { ThemeContentsAnswer } from '../../../server/src/types/themes'
import { withoutUndefined } from '../../../server/src/utils/without-undefined'
import { ANSWER_REFUSALS, outcomeOf } from '../utils/fetchError'

/** What the page "What it ships" can be showing. */
export type ThemeContentsState =
  | { kind: 'loading' }
  | { kind: 'ready'; data: ThemeContentsAnswer }
  /** `code` and `detail` of the route's problem detail; neither when nothing answered. */
  | { kind: 'refused'; code?: string; detail?: string }

/** Loads `GET /micelio/themes/contents?query`, and again on `reload()`. */
export function useThemeContents(query: string): {
  state: ThemeContentsState
  reload: () => void
} {
  // The client is rebuilt on every render; the effect must not depend on it.
  const client = useFetchClient()
  const clientRef = useRef(client)
  clientRef.current = client
  const [state, setState] = useState<ThemeContentsState>({ kind: 'loading' })
  const [count, setCount] = useState(0)

  useEffect(() => {
    let isCurrent = true
    setState({ kind: 'loading' })
    void (async () => {
      let next: ThemeContentsState = { kind: 'refused' }
      try {
        const outcome = outcomeOf<ThemeContentsAnswer>(
          await clientRef.current.get(`/micelio/themes/contents?${query}`, ANSWER_REFUSALS)
        )
        next = outcome.ok
          ? { kind: 'ready', data: outcome.data }
          : withoutUndefined({ kind: 'refused', code: outcome.code, detail: outcome.detail })
      } catch {
        // No answer: the page offers to try again.
      }
      if (isCurrent) setState(next)
    })()
    return () => {
      isCurrent = false
    }
  }, [query, count])

  const reload = useCallback(() => setCount((value) => value + 1), [])
  return { state, reload }
}
