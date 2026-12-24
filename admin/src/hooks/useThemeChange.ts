import { useFetchClient } from '@strapi/strapi/admin'
import { useCallback, useEffect, useRef, useState } from 'react'

import type {
  FrontendThemeStatus,
  InstalledTheme,
  ThemeActivationAnswer,
  ThemeInstallActivationAnswer,
  ThemePin,
  ThemesAnswer,
} from '../../../server/src/types/themes'
import { ANSWER_REFUSALS, outcomeOf } from '../utils/fetchError'
import { installOutcome, switchOutcome, themeOfPin, type ThemeRef } from '../utils/themes'
import { withoutUndefined } from '../../../server/src/utils/without-undefined'

// How often the page reads the frontend's status while it waits, and for how long: the frontend
// reads the site settings again after up to a minute (its cache), then switches in the background, a
// data-only theme after a download (ADR-0009 of micelio, section 3). An install waits as long.
const POLL_MS = 3000
const MAX_WAIT_MS = 3 * 60_000

/** Why a theme the page waited for did not install, so the site keeps the one it has. */
type NotInstalledReason =
  /** The frontend refused it, or could not install it yet when `retryable`. */
  | { why: 'failed'; reason: string | null; retryable: boolean }
  /** The page stopped waiting after `MAX_WAIT_MS`; the theme may be installed by then. */
  | { why: 'slow' }
  /** The site's list no longer has it. */
  | { why: 'removed' }

/** Where an activation or a revert the page asked for stands. */
export type ThemeChange =
  | { kind: 'idle' }
  /** `install` is the first request of an install and activate; the second one is an `activate`. */
  | { kind: 'sending'; action: 'activate' | 'revert' | 'install' }
  /** `isInstall`: the request also puts the theme on the list, so with no answer something may be saved. */
  | { kind: 'refused'; code?: string; detail?: string; isInstall: boolean }
  | {
      kind: 'installing'
      theme: ThemeRef
      /** The theme's pin on the site's list. */
      pin: ThemePin
      /** When the theme was asked for, by the page's clock: after `MAX_WAIT_MS` the page stops waiting. */
      startedAt: number
      /** The list the page held then: the outcome is read from a later one. */
      since: InstalledTheme[] | undefined
      /** Whether a later list had the theme: only then has it left the list when one lacks it. */
      isSeen: boolean
    }
  | ({ kind: 'notInstalled'; theme: ThemeRef } & NotInstalledReason)
  | {
      kind: 'waiting'
      /** The theme the written pin names; `null` for the instance's default. */
      wanted: ThemeRef | null
      /** When the pin was written, by the page's clock: after `MAX_WAIT_MS` the page stops waiting. */
      startedAt: number
      /** The status the page held when the pin was written: the outcome is read from a later one. */
      since: FrontendThemeStatus | null | undefined
    }
  | { kind: 'done'; wanted: ThemeRef | null }
  | { kind: 'failed'; wanted: ThemeRef | null; message: string }
  | { kind: 'slow'; wanted: ThemeRef | null }

/** Whether a change is under way, so another one would replace what the page says of it. */
export function isChanging(change: ThemeChange): boolean {
  return change.kind === 'sending' || change.kind === 'installing' || change.kind === 'waiting'
}

/** The page's view of the themes the hook follows a change with: `useThemes`. */
interface ThemesReads {
  /** The site the page's address asks for; `null` for the default one. A change belongs to it. */
  asked: string | null
  /** What the page shows now; `undefined` while it loads. */
  data: ThemesAnswer | undefined
  /** The reads answered or failed so far: the next one is timed from the last. */
  reads: number
  /** Reads the status again while the page waits for the switch. */
  refresh: () => void
  /** Reads the list again while a theme installs: a read that fails keeps the page. */
  poll: () => void
}

/**
 * Activates a theme, installs and activates one, or reverts the last activation of `site`
 * (`POST /micelio/themes/activate`, `/install-and-activate` and `/revert`), then reads the status until
 * the frontend renders the theme asked for or says why not.
 *
 * @remarks
 * `installAndActivate` sends its request once, reads the list until the frontend reports the theme
 * installed, and sends it a second time to switch: nothing waits on the server (`docs/api.md`, Themes).
 * Two requests are the most one press sends. Once the page asks for another site or closes, nothing
 * more is sent or read, and an answer still on its way changes nothing.
 *
 * @returns The actions resolve to whether the page still shows the site the change was asked for.
 */
export function useThemeChange(
  site: string,
  { asked, data, reads, refresh, poll }: ThemesReads
): {
  change: ThemeChange
  activate: (theme: ThemeRef) => Promise<boolean>
  installAndActivate: (theme: ThemeRef) => Promise<boolean>
  revert: () => Promise<boolean>
} {
  const client = useFetchClient()
  const [change, setChange] = useState<ThemeChange>({ kind: 'idle' })
  const status = data?.status
  const installed = data?.installed
  // What the page holds when an answer arrives, which may be newer than when the request was sent.
  const dataRef = useRef(data)
  dataRef.current = data
  // The request whose answer counts: a change of site and a closed page leave none.
  const requestRef = useRef(0)

  useEffect(() => {
    setChange({ kind: 'idle' })
    return () => {
      requestRef.current += 1
    }
  }, [asked])

  const send = useCallback(
    async <T>(
      request: { route: string; action: 'activate' | 'revert' | 'install'; isInstall: boolean },
      body: Record<string, unknown>,
      apply: (answer: T) => void
    ): Promise<boolean> => {
      const { route, action, isInstall } = request
      requestRef.current += 1
      const sent = requestRef.current
      setChange({ kind: 'sending', action })
      try {
        const outcome = outcomeOf<T>(
          await client.post(`/micelio/themes/${route}`, body, ANSWER_REFUSALS)
        )
        if (sent !== requestRef.current) return false
        if (outcome.ok) apply(outcome.data)
        else {
          const { code, detail } = outcome
          setChange(withoutUndefined({ kind: 'refused', code, detail, isInstall }))
        }
      } catch {
        // No answer: the page says it failed, and nothing tells whether the pin was written.
        if (sent !== requestRef.current) return false
        setChange({ kind: 'refused', isInstall })
      }
      return true
    },
    [client]
  )

  const waitForSwitch = useCallback(
    (pin: ThemePin) => {
      setChange({
        kind: 'waiting',
        wanted: themeOfPin(pin),
        startedAt: Date.now(),
        since: dataRef.current?.status,
      })
      refresh()
    },
    [refresh]
  )

  const install = useCallback(
    (theme: ThemeRef, isSecond: boolean) =>
      send<ThemeInstallActivationAnswer>(
        {
          route: 'install-and-activate',
          action: isSecond ? 'activate' : 'install',
          isInstall: true,
        },
        { site, id: theme.id, version: theme.version },
        (answer) => {
          const { pin } = answer.theme
          if (answer.isActivated) {
            waitForSwitch(pin)
            return
          }
          const outcome = installOutcome(pin, [answer.theme])
          if (outcome.kind === 'failed') {
            setChange({ ...outcome, kind: 'notInstalled', why: 'failed', theme })
          } else if (isSecond) {
            // It was installed a moment ago and is not now: a third request is never sent.
            setChange({ kind: 'notInstalled', why: 'slow', theme })
          } else {
            setChange({
              kind: 'installing',
              theme,
              pin,
              startedAt: Date.now(),
              since: dataRef.current?.installed,
              isSeen: false,
            })
          }
          poll()
        }
      ),
    [poll, send, site, waitForSwitch]
  )

  useEffect(() => {
    // Without a list the page loads its answer: a read here would replace that one.
    if (change.kind !== 'installing' || !installed) return undefined
    const { theme } = change
    // A suspended machine or a throttled tab reads long after it asked: the site no longer switches then.
    const isOver = Date.now() - change.startedAt >= MAX_WAIT_MS
    if (installed !== change.since) {
      const outcome = installOutcome(change.pin, installed)
      if (outcome.kind === 'installed' && !isOver) {
        void install(theme, true)
        return undefined
      }
      if (outcome.kind === 'failed') {
        setChange({ ...outcome, kind: 'notInstalled', why: 'failed', theme })
        return undefined
      }
      if (outcome.kind === 'missing' && change.isSeen) {
        setChange({ kind: 'notInstalled', why: 'removed', theme })
        return undefined
      }
      if (outcome.kind === 'waiting' && !change.isSeen) {
        setChange({ ...change, isSeen: true })
        return undefined
      }
    }
    if (isOver) {
      setChange({ kind: 'notInstalled', why: 'slow', theme })
      return undefined
    }
    const timer = window.setTimeout(poll, POLL_MS)
    return () => window.clearTimeout(timer)
  }, [change, installed, reads, poll, install])

  useEffect(() => {
    if (change.kind !== 'waiting') return undefined
    if (status !== change.since) {
      const outcome = switchOutcome(change.wanted, status ?? null, change.since?.error ?? null)
      if (outcome.kind === 'done') {
        setChange({ kind: 'done', wanted: change.wanted })
        return undefined
      }
      if (outcome.kind === 'failed') {
        setChange({ kind: 'failed', wanted: change.wanted, message: outcome.message })
        return undefined
      }
    }
    if (Date.now() - change.startedAt >= MAX_WAIT_MS) {
      setChange({ kind: 'slow', wanted: change.wanted })
      return undefined
    }
    const timer = window.setTimeout(() => {
      refresh()
    }, POLL_MS)
    return () => window.clearTimeout(timer)
  }, [change, status, refresh])

  const activate = useCallback(
    (theme: ThemeRef) =>
      send<ThemeActivationAnswer>(
        { route: 'activate', action: 'activate', isInstall: false },
        { site, id: theme.id, ...(theme.version ? { version: theme.version } : {}) },
        ({ after }) => waitForSwitch(after)
      ),
    [send, site, waitForSwitch]
  )
  const installAndActivate = useCallback((theme: ThemeRef) => install(theme, false), [install])
  const revert = useCallback(
    () =>
      send<ThemeActivationAnswer>(
        { route: 'revert', action: 'revert', isInstall: false },
        { site },
        ({ after }) => waitForSwitch(after)
      ),
    [send, site, waitForSwitch]
  )
  return { change, activate, installAndActivate, revert }
}
