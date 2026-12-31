import { useFetchClient } from '@strapi/strapi/admin'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { ThemesAnswer } from '../../../server/src/types/themes'
import { nextReadDelay } from '../utils/themes'

/** What a page of the themes can be showing. */
export type ThemesState =
  { kind: 'loading' } | { kind: 'ready'; data: ThemesAnswer } | { kind: 'error' }

/**
 * Loads `GET /micelio/themes?site=` (the default site when `site` is `null`), and again on `reload()`
 * (the page shows its loading state meanwhile), `refresh()` (the page keeps what it shows until the
 * new answer arrives, as while it waits for the frontend to switch) or `poll()` (as `refresh()`, and
 * a read that fails keeps what is shown too). `reread()` is the `poll()` after a change: until a read
 * answers, its failure sets `isUnread`, since what the page shows may then be from before the change.
 * `reads` counts the answers and failures so far.
 */
export function useThemes(site: string | null): {
  state: ThemesState
  reload: () => void
  refresh: () => void
  poll: () => void
  reread: () => void
  isUnread: boolean
  reads: number
} {
  // The client is rebuilt on every render; the effect must not depend on it.
  const client = useFetchClient()
  const clientRef = useRef(client)
  clientRef.current = client
  const [state, setState] = useState<ThemesState>({ kind: 'loading' })
  const [count, setCount] = useState(0)
  const isQuietRef = useRef(false)
  const isPollRef = useRef(false)
  const [reads, setReads] = useState(0)
  // Kept until a read answers: a later poll may replace the read a change asked for.
  const needsReadRef = useRef(false)
  const [isUnread, setIsUnread] = useState(false)

  useEffect(() => {
    let isCurrent = true
    if (!isQuietRef.current) setState({ kind: 'loading' })
    isQuietRef.current = false
    const isPoll = isPollRef.current
    isPollRef.current = false
    void (async () => {
      try {
        const query = site ? `?site=${encodeURIComponent(site)}` : ''
        const response = await clientRef.current.get<{ data: ThemesAnswer }>(
          `/micelio/themes${query}`
        )
        if (isCurrent) {
          setState({ kind: 'ready', data: response.data.data })
          needsReadRef.current = false
          setIsUnread(false)
        }
      } catch {
        // A refusal or no answer: the page offers to try again.
        if (isCurrent && !isPoll) setState({ kind: 'error' })
        if (isCurrent && needsReadRef.current) setIsUnread(true)
      }
      if (isCurrent) setReads((value) => value + 1)
    })()
    return () => {
      isCurrent = false
    }
  }, [site, count])

  const reload = useCallback(() => setCount((value) => value + 1), [])
  const refresh = useCallback(() => {
    isQuietRef.current = true
    setCount((value) => value + 1)
  }, [])
  const poll = useCallback(() => {
    isPollRef.current = true
    refresh()
  }, [refresh])
  const reread = useCallback(() => {
    needsReadRef.current = true
    poll()
  }, [poll])
  return { state, reload, refresh, poll, reread, isUnread, reads }
}

/**
 * Calls `poll` while a theme of the installed list is pending: every 3 seconds for 3 minutes from
 * when the page first saw one, then every 30 seconds (`nextReadDelay`); the 3 minutes start again
 * once nothing is pending. A page that saw a pending theme of a site and then gets no status from
 * its frontend reads every 30 seconds until it gets one. Nothing is read while the tab is hidden; a
 * return to it reads at once.
 *
 * @param reads - The reads answered so far: the next one is timed from the last answer.
 * @param isPaused - Whether something else reads the answer now, as while the page waits for a switch.
 * @param answer - What the page shows now; `undefined` while it loads or after a failed load, which
 * forgets nothing.
 * @param asked - The site the page's address asks for, `null` for the default one: a change of it
 * forgets the pending theme, whether or not the new site's load ever answers.
 */
export function useListPolling(
  isPending: boolean,
  reads: number,
  poll: () => void,
  isPaused: boolean,
  answer: ThemesAnswer | undefined,
  asked: string | null
): void {
  const [isHidden, setIsHidden] = useState(() => document.hidden)
  const sinceRef = useRef<number | null>(null)
  const wasHiddenRef = useRef(false)
  // The site on which the page saw a pending theme, until an answer says there is nothing to wait for.
  const pendingSiteRef = useRef<string | null>(null)
  const site = answer?.site.slug
  const isUnanswered = answer?.status === null

  useEffect(() => {
    const read = () => setIsHidden(document.hidden)
    document.addEventListener('visibilitychange', read)
    return () => document.removeEventListener('visibilitychange', read)
  }, [])

  // Before the effect that reads it: a change of site is a new visit at once.
  useEffect(() => {
    pendingSiteRef.current = null
  }, [asked])

  useEffect(() => {
    const isAwaited = isUnanswered && pendingSiteRef.current === site
    if (isPending) {
      pendingSiteRef.current = site ?? null
      sinceRef.current ??= Date.now()
    } else {
      sinceRef.current = null
      // A frontend that answered, or another site.
      if (site !== undefined && !isAwaited) pendingSiteRef.current = null
      if (!isAwaited) {
        wasHiddenRef.current = false
        return undefined
      }
    }
    if (isHidden) {
      wasHiddenRef.current = true
      return undefined
    }
    if (isPaused) return undefined
    const elapsed = sinceRef.current === null ? null : Date.now() - sinceRef.current
    const delay = wasHiddenRef.current ? 0 : nextReadDelay(elapsed)
    const timer = window.setTimeout(() => {
      wasHiddenRef.current = false
      poll()
    }, delay)
    return () => window.clearTimeout(timer)
  }, [isPending, reads, isHidden, isPaused, poll, site, isUnanswered])
}
