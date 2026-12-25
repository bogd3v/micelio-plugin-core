// The pure part of the Themes page (issue #59): what the frontend's answers hold, which pin an
// activation writes, and whether a pin is still installed. No Strapi import.

import { MAX_INSTALLED_THEMES } from '../constants/themes'
import type {
  CatalogueAccessibility,
  CatalogueCheckStatus,
  CatalogueChecks,
  CatalogueLayout,
  CatalogueMode,
  CatalogueReportSlot,
  CatalogueSlot,
  FrontendInstalledPin,
  FrontendThemeCatalogue,
  FrontendThemeStatus,
  InstalledTheme,
  RequestedTheme,
  StaticTheme,
  ThemeIdentity,
  ThemeIndex,
  ThemePin,
} from '../types/themes'
import { withoutUndefined } from '../utils/without-undefined'

/**
 * What activating a theme does: the pin it writes, or why it cannot.
 *
 * - `pin`: the pin to write, `themeId` alone for a theme the image was built with, or the three
 *   fields for a data-only theme the frontend installs at runtime (ADR-0009 of `micelio`, section 3).
 * - `rebuild`: a code theme the image was not built with (ADR-0009, section 4), answered
 *   `themeRebuildRequired`.
 * - `unknown`: neither the image nor the catalogue holds that version of it.
 */
export type ActivationPlan =
  { kind: 'pin'; pin: ThemePin } | { kind: 'rebuild' } | { kind: 'unknown' }

/** Why a change of the installed list is refused; each is the code of a problem detail (`docs/api.md`). */
export type InstalledRefusal =
  | 'themeRequestInvalid'
  | 'themeIndexUnavailable'
  | 'themeBuiltIn'
  | 'themeRebuildRequired'
  | 'themeUnknown'
  | 'themeListFull'
  | 'themeNotListed'
  | 'themeActive'
  | 'themePrevious'

/** What a removal is checked against: the site's pin, and the one a revert writes back (`null` when there is none). */
export interface HeldPins {
  active: ThemePin
  previous: ThemePin | null
}

/** The pin of no theme: the instance's default applies. */
export const EMPTY_PIN: ThemePin = { themeId: null, themeVersion: null, themeDigest: null }

/** The fields of a pin as a write sends them: a value that is no text is compared as it is. */
export type SentPin = Readonly<Partial<Record<keyof ThemePin, unknown>>>

/** Whether a value is a plain object: not `null`, an array or a primitive. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Whether a value is a string. */
export const isString = (value: unknown): value is string => typeof value === 'string'

const optionalString = (value: unknown): string | undefined => (isString(value) ? value : undefined)

// What `micelio` allows in the file of a static build: `THEME_ID` and `VERSION_MAX_LENGTH` of its
// `modules/theme/constants.ts`, and `THEME_DIGEST` of its `modules/theme/registry/constants.ts`.
const STATIC_THEME_ID = /^(?=.{1,64}$)[a-z0-9]+(-[a-z0-9]+)*$/
const PACKAGE_DIGEST = /^sha256:[0-9a-f]{64}$/
const MAX_VERSION_LENGTH = 128

// The states a frontend's status gives a pin (bogd3v/micelio#1033).
const PIN_STATES: readonly FrontendInstalledPin['state'][] = ['installed', 'installing', 'failed']
// The fields of bogd3v/micelio#1018: an older frontend answers none, and one of another shape is left out.
const CHECK_STATUSES = new Set(['passed', 'failed', 'skipped', 'missing'])
const ACCESSIBILITY_STATUSES: readonly CatalogueAccessibility['status'][] = [
  'passed',
  'passed-with-core-failures',
  'partial',
  'failed',
]

// The fields of bogd3v/micelio#1207.
const SLOT_FORMS: readonly CatalogueSlot['form'][] = [
  'drawing',
  'set',
  'css',
  'component',
  'default',
]

/** Whether `value` is one of `members`. */
const isOneOf = <T extends string>(members: readonly T[], value: unknown): value is T =>
  members.some((member) => member === value)

/**
 * The plan of activating `theme` on a frontend whose status and catalogue are given.
 *
 * @remarks
 * A theme of `available.builtIn` at the version asked (or with none) is pinned by its id alone: a bare
 * id names a built-in theme, and a version with no digest is a partial pin the frontend ignores
 * (`server/lib/themeSwitch/switch.ts` of `micelio`). Any other theme must be in the catalogue at that
 * version: a data-only one is pinned with its package digest, a code one is `rebuild`. A version the
 * registry says does not run on this core is `unknown`: the frontend would refuse it.
 */
export function planActivation(
  theme: { id: string; version?: string },
  status: FrontendThemeStatus,
  catalogue: FrontendThemeCatalogue | null
): ActivationPlan {
  const builtIn = status.available.builtIn.find(({ id }) => id === theme.id)
  if (
    builtIn &&
    (theme.version === undefined ||
      builtIn.version === undefined ||
      builtIn.version === theme.version)
  ) {
    return { kind: 'pin', pin: { themeId: theme.id, themeVersion: null, themeDigest: null } }
  }
  if (theme.version === undefined) return { kind: 'unknown' }
  const installed = catalogue?.installed.find(
    ({ id, version }) => id === theme.id && version === theme.version
  )
  const listed = catalogue?.registry
    ?.find(({ id }) => id === theme.id)
    ?.versions.find(({ version }) => version === theme.version)
  if (installed?.code === true || listed?.code === true) return { kind: 'rebuild' }
  if (installed && installed.store === 'deployment') {
    return { kind: 'pin', pin: pinOf(theme.id, theme.version, installed.packageDigest) }
  }
  if (listed && listed.runs)
    return { kind: 'pin', pin: pinOf(theme.id, theme.version, listed.digest) }
  return { kind: 'unknown' }
}

/**
 * Whether the frontend still holds the theme a pin names, so reverting to it switches the site.
 *
 * @remarks
 * An empty pin is the instance's default, always there. An id alone is held when the image was built
 * with it; a full pin when the image was, at that version, or when it is the frontend's `lastGood` or
 * `active` package.
 */
export function isPinInstalled(pin: ThemePin, status: FrontendThemeStatus): boolean {
  if (!pin.themeId) return true
  const builtIn = status.available.builtIn.find(({ id }) => id === pin.themeId)
  if (!pin.themeVersion || !pin.themeDigest) return builtIn !== undefined
  if (builtIn && builtIn.version === pin.themeVersion) return true
  return [status.lastGood, status.active].some(
    (held) => held !== null && held.id === pin.themeId && held.packageDigest === pin.themeDigest
  )
}

/**
 * The pin that adding `theme` to the installed list writes, or why it is refused.
 *
 * @remarks
 * Only a data-only theme of the registry index, at a version the index holds as `published` and this core
 * runs, may be added, and the list holds at most `MAX_INSTALLED_THEMES` (ADR-0009 of `micelio`, section 3
 * and the amendment of 2026-12-01). A theme built into the image at that version needs no entry. A theme already on the
 * list answers its pin.
 *
 * @param index - The last index the frontend answered; `null` when none was ever read.
 */
export function planAddition(
  theme: { id: string; version: string },
  installed: ThemePin[],
  index: ThemeIndex | null
): { pin: ThemePin } | { refusal: InstalledRefusal } {
  const listed = findPin(theme, installed)
  if (listed) return { pin: listed }
  if (!index) return { refusal: 'themeIndexUnavailable' }
  if (index.builtIn.some(({ id, version }) => id === theme.id && version === theme.version)) {
    return { refusal: 'themeBuiltIn' }
  }
  const version = index.themes
    .find(({ id }) => id === theme.id)
    ?.versions.find((each) => each.version === theme.version)
  if (version?.code) return { refusal: 'themeRebuildRequired' }
  // `runs` says nothing of the status: a yanked version still runs, and the frontend never installs a new one.
  if (!version?.runs || version.status !== 'published') return { refusal: 'themeUnknown' }
  if (installed.length >= MAX_INSTALLED_THEMES) return { refusal: 'themeListFull' }
  return { pin: pinOf(theme.id, theme.version, version.digest) }
}

/** Why `pin` may not leave the installed list: it is the active theme or the one a revert goes back to; `null` when it may. */
export function refusalOfRemoval(pin: ThemePin, held: HeldPins): InstalledRefusal | null {
  if (isSamePin(pin, held.active)) return 'themeActive'
  if (held.previous && isSamePin(pin, held.previous)) return 'themePrevious'
  return null
}

/** The pins a change of the installed list adds and removes; a change of order alone is neither. */
export function changesOf(
  before: ThemePin[],
  after: ThemePin[]
): { added: ThemePin[]; removed: ThemePin[] } {
  const without = (pins: ThemePin[], others: ThemePin[]) =>
    pins.filter((pin) => !others.some((other) => isSamePin(pin, other)))
  return { added: without(after, before), removed: without(before, after) }
}

/** Why a list written whole, as the Content Manager saves it, breaks the rules of the list, and the pin that does; `null` when it keeps them. */
export function refusalOfList(
  before: ThemePin[],
  after: ThemePin[],
  index: ThemeIndex | null,
  held: HeldPins
): { refusal: InstalledRefusal; pin: ThemePin } | null {
  const { added, removed } = changesOf(before, after)
  for (const pin of removed) {
    const refusal = refusalOfRemoval(pin, held)
    if (refusal) return { refusal, pin }
  }
  const kept = before.filter((pin) => !removed.includes(pin))
  for (const pin of added) {
    // Two entries of one version: the second would read as already listed.
    if (findPin({ id: pin.themeId, version: pin.themeVersion }, kept)) {
      return { refusal: 'themeRequestInvalid', pin }
    }
    const plan = planAddition(
      { id: pin.themeId ?? '', version: pin.themeVersion ?? '' },
      kept,
      index
    )
    if ('refusal' in plan) return { refusal: plan.refusal, pin }
    if (!isSamePin(plan.pin, pin)) return { refusal: 'themeUnknown', pin }
    kept.push(pin)
  }
  const twice = after.find(
    (pin, position) => after.findIndex((each) => isSamePin(each, pin)) < position
  )
  return twice ? { refusal: 'themeRequestInvalid', pin: twice } : null
}

/** The pin of `pins` that names a theme at a version, or `undefined`. */
export function findPin(
  theme: { id: string | null; version: string | null },
  pins: ThemePin[]
): ThemePin | undefined {
  return pins.find(
    ({ themeId, themeVersion }) => themeId === theme.id && themeVersion === theme.version
  )
}

/** The installed list a stored or sent `theme` component holds, in its order; empty when it has none. */
export function installedFrom(theme: unknown): ThemePin[] {
  if (!isRecord(theme) || !Array.isArray(theme.installed)) return []
  return theme.installed.map(pinFrom)
}

/** Joins the installed list with the frontend's status: a pin the status does not report is `unknown`, never assumed installed. */
export function withStates(
  installed: ThemePin[],
  status: FrontendThemeStatus | null
): InstalledTheme[] {
  return installed.map((pin) => withState(pin, status))
}

/** One pin of {@link withStates}: the pin with the state its frontend reports, `unknown` when none. */
export function withState(pin: ThemePin, status: FrontendThemeStatus | null): InstalledTheme {
  const reported = status?.pins?.find((each) =>
    isSamePin(pin, pinOf(each.id, each.version, each.digest))
  )
  return {
    pin,
    state: reported?.state ?? 'unknown',
    reason: reported?.reason ?? null,
    retryable: reported?.retryable ?? false,
  }
}

/** What a catalogue says may be added, or `null` when the frontend has not read the registry's index. */
export function indexOf(catalogue: FrontendThemeCatalogue | null): ThemeIndex | null {
  if (!catalogue?.registry) return null
  return {
    builtIn: catalogue.installed
      .filter(({ store }) => store === 'built-in')
      .map(({ id, version }) => ({ id, version })),
    themes: catalogue.registry.map(({ id, versions }) => ({
      id,
      versions: versions.map(({ version, digest, status, code, runs }) => ({
        version,
        digest,
        status,
        code,
        runs,
      })),
    })),
  }
}

/** Whether two pins name the same theme; empty fields are equal to missing ones. */
export function isSamePin(a: SentPin, b: SentPin): boolean {
  return (
    (a.themeId || null) === (b.themeId || null) &&
    (a.themeVersion || null) === (b.themeVersion || null) &&
    (a.themeDigest || null) === (b.themeDigest || null)
  )
}

/** The pin a stored value holds (a `theme` component or a log row's JSON); anything else is the empty pin. */
export function pinFrom(value: unknown): ThemePin {
  if (!isRecord(value)) return EMPTY_PIN
  const field = (name: string) => {
    const read = value[name]
    return isString(read) && read !== '' ? read : null
  }
  return {
    themeId: field('themeId'),
    themeVersion: field('themeVersion'),
    themeDigest: field('themeDigest'),
  }
}

/** The frontend's status, or `null` when the body is not one. */
export function parseThemeStatus(body: unknown): FrontendThemeStatus | null {
  if (!isRecord(body)) return null
  const active = identityOf(body.active)
  const available = isRecord(body.available) ? body.available : null
  if (!active || !available || !Array.isArray(available.builtIn)) return null
  const registry = installationOf(available.registry)
  return {
    active,
    requested: requestedOf(body.requested),
    lastGood: identityOf(body.lastGood),
    error: errorOf(body.error),
    available: {
      builtIn: available.builtIn.flatMap((item: unknown) =>
        isRecord(item) && isString(item.id)
          ? [
              withoutUndefined({
                id: item.id,
                version: optionalString(item.version),
                code: item.code === true,
              }),
            ]
          : []
      ),
      ...(registry ? { registry } : {}),
    },
    ...(Array.isArray(body.pins) ? { pins: body.pins.flatMap(reportedPinOf) } : {}),
  }
}

/**
 * The theme of the file a static build publishes (`/_micelio.json`), or `null` when the body is not one:
 * a static host may answer anything there.
 */
export function parseStaticTheme(body: unknown): StaticTheme | null {
  if (!isRecord(body) || !isRecord(body.theme)) return null
  const { id, version, packageDigest } = body.theme
  if (!isString(id) || !STATIC_THEME_ID.test(id)) return null
  if (!isString(packageDigest) || !PACKAGE_DIGEST.test(packageDigest)) return null
  // The build writes `null` for a theme without a version.
  if (version === null) return { id, version, packageDigest }
  if (!isString(version) || version === '' || version.length > MAX_VERSION_LENGTH) return null
  return { id, version, packageDigest }
}

/**
 * The frontend's catalogue, or `null` when the body is not one. Entries of another shape are left out,
 * and so is an optional field of bogd3v/micelio#1018 (`name`, `modes`, `layout`, `checks`,
 * `accessibility`) or of bogd3v/micelio#1207 (`slots`, `declarativeSlots`, `packageBytes`) that an
 * older frontend lacks or that has another shape.
 */
export function parseThemeCatalogue(body: unknown): FrontendThemeCatalogue | null {
  if (!isRecord(body) || !Array.isArray(body.installed)) return null
  const list = (value: unknown): Record<string, unknown>[] =>
    Array.isArray(value) ? value.filter(isRecord) : []
  return {
    installed: list(body.installed).flatMap((item) =>
      isString(item.id) && isString(item.version)
        ? [
            withoutUndefined({
              id: item.id,
              version: item.version,
              packageDigest: isString(item.packageDigest) ? item.packageDigest : '',
              contract: isString(item.contract) ? item.contract : '',
              code: item.code === true,
              store: item.store === 'deployment' ? ('deployment' as const) : ('built-in' as const),
              report: optionalString(item.report),
              name: isString(item.name) && item.name !== '' ? item.name : undefined,
              modes: modesOf(item.modes),
              layout: layoutOf(item.layout),
              slots: slotsOf(item.slots),
            }),
          ]
        : []
    ),
    registry: Array.isArray(body.registry)
      ? list(body.registry).flatMap((theme) =>
          isString(theme.id)
            ? [
                {
                  id: theme.id,
                  versions: list(theme.versions).flatMap((version) =>
                    isString(version.version) && isString(version.digest)
                      ? [
                          withoutUndefined({
                            version: version.version,
                            digest: version.digest,
                            contract: isString(version.contract) ? version.contract : '',
                            license: isString(version.license) ? version.license : '',
                            tier: isString(version.tier) ? version.tier : '',
                            status: isString(version.status) ? version.status : '',
                            code: version.code === true,
                            report: optionalString(version.report),
                            runs: version.runs === true,
                          }),
                        ]
                      : []
                  ),
                },
              ]
            : []
        )
      : null,
    reason: isString(body.reason) ? body.reason : null,
    updates: list(body.updates).flatMap((update) =>
      isString(update.id) && isString(update.from) && isString(update.version)
        ? [
            {
              id: update.id,
              from: update.from,
              store:
                update.store === 'deployment' ? ('deployment' as const) : ('built-in' as const),
              version: update.version,
              digest: isString(update.digest) ? update.digest : '',
            },
          ]
        : []
    ),
    reports: list(body.reports).flatMap((report) =>
      isString(report.id) && isString(report.version) && isString(report.digest)
        ? [
            withoutUndefined({
              id: report.id,
              version: report.version,
              digest: report.digest,
              ok: report.ok === true,
              summary: isString(report.summary) ? report.summary : '',
              checks: checksOf(report.checks),
              accessibility: accessibilityOf(report.accessibility),
              declarativeSlots: reportSlotsOf(report.declarativeSlots),
              packageBytes: report.packageBytes === null ? null : bytesOf(report.packageBytes),
            }),
          ]
        : []
    ),
  }
}

function bytesOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined
}

function slotsOf(value: unknown): CatalogueSlot[] | undefined {
  if (!Array.isArray(value)) return undefined
  return value.flatMap((item: unknown) =>
    isRecord(item) &&
    isString(item.slot) &&
    isOneOf(SLOT_FORMS, item.form) &&
    Array.isArray(item.files)
      ? [
          {
            slot: item.slot,
            form: item.form,
            files: item.files.flatMap((file: unknown) => {
              const bytes = isRecord(file) ? bytesOf(file.bytes) : undefined
              return isRecord(file) && isString(file.file) && bytes !== undefined
                ? [{ file: file.file, bytes }]
                : []
            }),
          },
        ]
      : []
  )
}

function reportSlotsOf(value: unknown): CatalogueReportSlot[] | undefined {
  if (!Array.isArray(value)) return undefined
  return value.flatMap((item: unknown) => {
    if (!isRecord(item) || !isString(item.slot) || !isString(item.file)) return []
    const bytes = bytesOf(item.bytes)
    return bytes === undefined ? [] : [{ slot: item.slot, file: item.file, bytes }]
  })
}

function modesOf(value: unknown): CatalogueMode[] | undefined {
  if (!Array.isArray(value)) return undefined
  return value.flatMap((mode: unknown) =>
    isRecord(mode) && isString(mode.id) && (mode.scheme === 'light' || mode.scheme === 'dark')
      ? [withoutUndefined({ id: mode.id, scheme: mode.scheme, name: optionalString(mode.name) })]
      : []
  )
}

function layoutOf(value: unknown): CatalogueLayout | undefined {
  if (!isRecord(value)) return undefined
  const { header, home, postList, article, footer } = value
  return isString(header) &&
    isString(home) &&
    isString(postList) &&
    isString(article) &&
    isString(footer)
    ? { header, home, postList, article, footer }
    : undefined
}

function checksOf(value: unknown): CatalogueChecks | undefined {
  if (!isRecord(value)) return undefined
  const { static: staticCheck, quality, performance } = value
  return isCheckStatus(staticCheck) && isCheckStatus(quality) && isCheckStatus(performance)
    ? { static: staticCheck, quality, performance }
    : undefined
}

function isCheckStatus(value: unknown): value is CatalogueCheckStatus {
  return isString(value) && CHECK_STATUSES.has(value)
}

function accessibilityOf(value: unknown): CatalogueAccessibility | null | undefined {
  if (value === null) return null
  if (
    !isRecord(value) ||
    !isOneOf(ACCESSIBILITY_STATUSES, value.status) ||
    typeof value.current !== 'boolean' ||
    !(value.date === null || isString(value.date))
  ) {
    return undefined
  }
  return {
    status: value.status,
    current: value.current,
    date: value.date,
  }
}

function pinOf(themeId: string, themeVersion: string, themeDigest: string): ThemePin {
  return { themeId, themeVersion, themeDigest }
}

/** What the frontend says it installs from the registry; `undefined` when it does not say, or not in this shape. */
function installationOf(value: unknown): FrontendThemeStatus['available']['registry'] {
  if (!isRecord(value) || typeof value.install !== 'boolean' || !Array.isArray(value.tiers)) {
    return undefined
  }
  return { install: value.install, tiers: value.tiers.filter(isString) }
}

function reportedPinOf(value: unknown): FrontendInstalledPin[] {
  if (
    !isRecord(value) ||
    !isString(value.id) ||
    !isString(value.version) ||
    !isString(value.digest) ||
    !isOneOf(PIN_STATES, value.state)
  ) {
    return []
  }
  return [
    {
      id: value.id,
      version: value.version,
      digest: value.digest,
      state: value.state,
      reason: isString(value.reason) ? value.reason : null,
      retryable: value.retryable === true,
    },
  ]
}

function identityOf(value: unknown): ThemeIdentity | null {
  if (!isRecord(value) || !isString(value.id) || !isString(value.digest)) return null
  return withoutUndefined({
    id: value.id,
    version: optionalString(value.version),
    digest: value.digest,
    packageDigest: isString(value.packageDigest) ? value.packageDigest : '',
  })
}

function requestedOf(value: unknown): RequestedTheme | null {
  if (!isRecord(value) || !isString(value.id)) return null
  return withoutUndefined({
    id: value.id,
    version: optionalString(value.version),
    digest: optionalString(value.digest),
  })
}

function errorOf(value: unknown): FrontendThemeStatus['error'] {
  if (!isRecord(value) || !isString(value.rule) || !isString(value.message)) return null
  return {
    rule: value.rule,
    message: value.message,
    at: isString(value.at) ? value.at : '',
    requested: requestedOf(value.requested),
  }
}
