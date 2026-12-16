import { useEffect } from 'react'
import { useBlocker } from 'react-router-dom'

/** What {@link useLeaveGuard} gives the page. */
export interface LeaveGuard {
  /** A navigation inside the admin is waiting for the editor's answer: the page shows `LeaveDialog`. */
  isAsking: boolean
  /** Drops that navigation; the page goes on as it was. */
  stay: () => void
  /** Goes where the editor was going. */
  leave: () => void
}

/**
 * Asks before an editor with unsaved changes is left.
 *
 * @param isDirty - Whether the page holds changes the CMS does not. While it is `false` nothing is
 *   asked, and a navigation that was waiting goes on by itself (its save was answered).
 *
 * @remarks
 * A reload, closing the tab and leaving the admin get the browser's own question (`beforeunload`).
 * A navigation inside the admin (a link, a shortcut, the browser's Back) is no unload, so it is held
 * with `useBlocker`, as the form of Strapi's Content Manager does; one to the same path and the same
 * query is no departure.
 */
export function useLeaveGuard(isDirty: boolean): LeaveGuard {
  useEffect(() => {
    if (!isDirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [isDirty])

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search)
  )
  const isBlocked = blocker.state === 'blocked'
  useEffect(() => {
    if (!isDirty && blocker.state === 'blocked') blocker.proceed()
  }, [isDirty, blocker])

  return {
    isAsking: isBlocked && isDirty,
    stay: () => blocker.reset?.(),
    leave: () => blocker.proceed?.(),
  }
}
