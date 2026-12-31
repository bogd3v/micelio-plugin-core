import type {
  CatalogueLayout,
  CatalogueMode,
  CatalogueReport,
  CatalogueSlot,
  FrontendThemeCatalogue,
  FrontendThemeStatus,
  InstalledTheme,
  StaticTheme,
  ThemePin,
  ThemesAnswer,
} from '../../../server/src/types/themes'
import { MAX_INSTALLED_THEMES } from '../../../server/src/constants/themes'
import { isSamePin } from '../../../server/src/themes/rules'
import { withoutUndefined } from '../../../server/src/utils/without-undefined'
import { declarativeSlotCount } from './themeContents'

/** A theme the pages name: an id and, but for a built-in theme pinned by id alone, a version. */
export interface ThemeRef {
  id: string
  version?: string
}

/** Which list of the Themes page a card belongs to, and so its badge and buttons. */
export type ThemeCardKind = 'installed' | 'registry' | 'update'

/** A theme as one card of the Themes page shows it (issue #288). */
export interface ThemeCardModel {
  kind: ThemeCardKind
  theme: ThemeRef
  /** The catalogue's `name` of the theme, or its id when the catalogue has none. */
  name: string
  code: boolean
  /** The contract the version declares, as `major.minor`; empty when the catalogue does not say. */
  contract: string
  /** The SPDX id of a registry version. */
  license?: string
  /** The tier of a registry version. */
  tier?: string
  /** The installed version an update replaces. */
  from?: string
  modes?: CatalogueMode[]
  layout?: CatalogueLayout
  report?: CatalogueReport
  /** Whether this core runs the version; `false` only for a registry version that says so. */
  runs: boolean
  /** How many slots a data-only theme fills without a component; absent with none or unknown. */
  slots?: number
  /** The pin of the site's installed list the card shows; absent for a theme that is not on it. */
  listed?: ListedPin
}

/**
 * How far a theme of the site's installed list is, as the table of issue #419 reads the server's
 * answer: `retrying` is a failure that may pass; `waiting`, `older` and `noAnswer` are the three
 * ways a state is unknown (the frontend has not read the list, it predates the list, it did not answer).
 */
export type ListedState =
  'installed' | 'installing' | 'failed' | 'retrying' | 'waiting' | 'older' | 'noAnswer'

/** What a card says of its pin of the installed list. */
export interface ListedPin {
  state: ListedState
  /** The frontend's one-line reason of a failed install, as it sends it; `null` when it gave none. */
  reason: string | null
  /** The pin's digest, which tells two pins of one version apart. */
  digest: string
  /** Whether a catalogue names that version; a card of a version none names has no chips. */
  isDescribed: boolean
}

/** The badge a listed theme has: the three unknown states share one. */
export type ListedBadge = Exclude<ListedState, 'older' | 'noAnswer'> | 'unknown'

/** The badges in the order the counter names them. */
export const LISTED_BADGES: ListedBadge[] = [
  'installed',
  'installing',
  'failed',
  'retrying',
  'waiting',
  'unknown',
]

/** Whether a button of a card is offered, disabled with a reason the card writes, or not there. */
type ThemeAction<Reason extends string> =
  { kind: 'offered' } | { kind: 'disabled'; reason: Reason } | { kind: 'absent' }

/** Why Install is disabled: the frontend installs no theme, not one of this tier, or the list is full. */
type InstallReason = 'off' | 'tier' | 'full'

/**
 * Why Remove is disabled: the site's active theme, the one a revert goes back to, or a theme of the image;
 * on a static site, `pinned` for the first two, which only a change of the pin frees.
 */
type RemoveReason = 'active' | 'previous' | 'builtIn' | 'pinned'

/** Why a button that activates is disabled: the frontend gives no status, so the server would refuse it. */
type ActivateReason = 'noStatus'

/** The buttons of a registry card that change the site's installed list or its theme. */
export interface ThemeActions {
  install: ThemeAction<InstallReason>
  remove: ThemeAction<RemoveReason>
  /** Activate, on a theme the frontend holds. */
  activate: ThemeAction<ActivateReason>
  /** Install and activate, on a theme that can join the list. */
  installAndActivate: ThemeAction<InstallReason | ActivateReason>
}

/** What the button of the theme preview does with the candidate. */
export interface PreviewActivation {
  /** The route it calls: `install` puts the theme on the site's list, which a built-in theme does not need. */
  route: 'activate' | 'install'
  /** Whether the theme is not installed yet, so the button says Install and activate and asks in a dialog. */
  isInstall: boolean
  /** Whether the site's list has the theme already. */
  isListed: boolean
  /** Why the button is disabled, `static` on a static site; `null` when it is not. */
  reason: InstallReason | ActivateReason | 'static' | null
}

/** What a semver change from one version to another is. */
export type VersionChange = 'major' | 'minor' | 'patch'

/**
 * The cards of the three tabs of the Themes page, from the frontend's catalogue: the installed themes
 * (the active one first), the newest published version of each registry theme, and the updates.
 *
 * @remarks
 * A registry or update card takes the `name`, `modes` and `layout` of an installed theme of the same id
 * (bogd3v/micelio#1018 lists them for installed themes only); a frontend without them gives the id.
 */
export function themeCards(
  catalogue: FrontendThemeCatalogue | null,
  status: FrontendThemeStatus | null
): Record<ThemeCardKind, ThemeCardModel[]> {
  const installedOf = (id: string) => catalogue?.installed.find((theme) => theme.id === id)
  // The modes and variants are those of the installed version: another version may change them.
  const looks = (id: string, version: string) => {
    const theme = installedOf(id)
    const same = theme?.version === version ? theme : undefined
    return {
      name: theme?.name ?? id,
      ...(same?.modes ? { modes: same.modes } : {}),
      ...(same?.layout ? { layout: same.layout } : {}),
    }
  }
  const installed = [...(catalogue?.installed ?? [])]
    .sort((a, b) => Number(isActive(b, status)) - Number(isActive(a, status)))
    .map((theme) =>
      withSlots(
        {
          kind: 'installed',
          theme: { id: theme.id, version: theme.version },
          ...looks(theme.id, theme.version),
          code: theme.code,
          contract: theme.contract,
          ...withoutUndefined({ report: reportOf(theme.report, catalogue) }),
          runs: true,
        },
        theme.slots
      )
    )
  const registry = (catalogue?.registry ?? []).flatMap(({ id, versions }): ThemeCardModel[] => {
    const newest = versions.find(({ status: state }) => state === 'published') ?? versions[0]
    if (!newest) return []
    return [
      withSlots(
        {
          kind: 'registry',
          theme: { id, version: newest.version },
          ...looks(id, newest.version),
          code: newest.code,
          contract: newest.contract,
          license: newest.license,
          tier: newest.tier,
          ...withoutUndefined({ report: reportOf(newest.report, catalogue) }),
          runs: newest.runs,
        },
        installedTheme({ id, version: newest.version }, catalogue)?.slots
      ),
    ]
  })
  const updates = (catalogue?.updates ?? []).map((update): ThemeCardModel => {
    const listed = catalogue?.registry
      ?.find(({ id }) => id === update.id)
      ?.versions.find(({ version }) => version === update.version)
    return {
      kind: 'update',
      theme: { id: update.id, version: update.version },
      name: installedOf(update.id)?.name ?? update.id,
      code: listed?.code ?? false,
      contract: listed?.contract ?? '',
      from: update.from,
      ...withoutUndefined({
        report: catalogue?.reports.find(
          ({ id, version }) => id === update.id && version === update.version
        ),
      }),
      runs: true,
    }
  })
  return { installed, registry, update: updates }
}

/**
 * The card with the count of its chip: from the installed theme's `slots` or, without them, its
 * report. A theme with code, and one with no slot filled or said, gets none.
 */
function withSlots(card: ThemeCardModel, slots: CatalogueSlot[] | undefined): ThemeCardModel {
  const count = card.code ? 0 : declarativeSlotCount(slots, card.report?.declarativeSlots)
  return count ? { ...card, slots: count } : card
}

/** The state of one pin of the installed list, from the server's entry and the frontend's status. */
function listedState(entry: InstalledTheme, status: FrontendThemeStatus | null): ListedState {
  switch (entry.state) {
    case 'installed':
    case 'installing':
      return entry.state
    case 'failed':
      return entry.retryable ? 'retrying' : 'failed'
    case 'unknown':
      if (!status) return 'noAnswer'
      return status.pins ? 'waiting' : 'older'
  }
}

/**
 * The cards of the registry tab with the site's installed list: the card of a listed version takes
 * its state, and a listed version with no card (not the registry's newest, or in no catalogue) gets
 * its own, after the others, so every theme of the list is on the tab (issue #419).
 *
 * @param registry - The registry cards of {@link themeCards}.
 * @param installed - `installed` of the answer of `GET /micelio/themes`.
 */
export function withInstalledList(
  registry: ThemeCardModel[],
  installed: InstalledTheme[],
  status: FrontendThemeStatus | null,
  catalogue: FrontendThemeCatalogue | null
): ThemeCardModel[] {
  const cards = [...registry]
  const own: ThemeCardModel[] = []
  for (const entry of installed) {
    const id = entry.pin.themeId ?? ''
    const version = entry.pin.themeVersion ?? ''
    const held = installedTheme({ id, version }, catalogue)
    const published = catalogue?.registry
      ?.find((theme) => theme.id === id)
      ?.versions.find((each) => each.version === version)
    const listed: ListedPin = {
      state: listedState(entry, status),
      reason: entry.reason,
      digest: entry.pin.themeDigest ?? '',
      isDescribed: Boolean(held ?? published),
    }
    const at = cards.findIndex(
      (card) => !card.listed && card.theme.id === id && card.theme.version === version
    )
    const card = cards[at]
    if (card) {
      cards[at] = { ...card, listed }
      continue
    }
    const ownCard: ThemeCardModel = {
      kind: 'registry',
      theme: { id, version },
      name: themeName(id, catalogue),
      // The list holds data-only themes alone (ADR-0009 of `micelio`, amendment of 2026-12-01).
      code: false,
      contract: published?.contract ?? held?.contract ?? '',
      ...withoutUndefined({
        license: published?.license,
        tier: published?.tier,
        modes: held?.modes,
        layout: held?.layout,
        report: reportOf(published?.report ?? held?.report, catalogue),
      }),
      runs: published?.runs ?? true,
      listed,
    }
    own.push(withSlots(ownCard, held?.slots))
  }
  return [...cards, ...own]
}

/** The badge of a listed state. */
export function listedBadge(state: ListedState): ListedBadge {
  return state === 'older' || state === 'noAnswer' ? 'unknown' : state
}

/** How many listed cards have each badge. */
export function countListed(cards: ThemeCardModel[]): Record<ListedBadge, number> {
  const counts: Record<ListedBadge, number> = {
    installed: 0,
    installing: 0,
    failed: 0,
    retrying: 0,
    waiting: 0,
    unknown: 0,
  }
  for (const { listed } of cards) if (listed) counts[listedBadge(listed.state)] += 1
  return counts
}

/** Whether the page reads the answer again for a theme in this state: it can change on its own. */
export function isPending(state: ListedState): boolean {
  return state === 'installing' || state === 'waiting' || state === 'retrying'
}

/**
 * How long the page waits before it reads the answer again, `elapsedMs` after it first saw a pending
 * theme: 3 seconds for 3 minutes, then 30 seconds.
 *
 * @param elapsedMs - `null` while no theme is pending and the page waits for a frontend that gave no
 * status: 30 seconds.
 */
export function nextReadDelay(elapsedMs: number | null): number {
  return elapsedMs !== null && elapsedMs < 3 * 60_000 ? 3000 : 30_000
}

/** The modes of a theme by name, or by id when one has no name, in the theme's order. */
export function modeNames(modes: CatalogueMode[]): string[] {
  return modes.map(({ id, name }) => name || id)
}

/** The variants a theme picked for header, home, post list, article and footer, in that order. */
export function layoutVariants(layout: CatalogueLayout): string[] {
  return [layout.header, layout.home, layout.postList, layout.article, layout.footer]
}

/**
 * What an admission report's chip adds to "Admitted": `aa` when its static and quality checks passed,
 * `budgets` when its performance runs passed. A report without `checks` (an older frontend) adds none.
 */
export function admissionPasses(report: CatalogueReport): { aa: boolean; budgets: boolean } {
  return {
    aa: report.checks?.static === 'passed' && report.checks.quality === 'passed',
    budgets: report.checks?.performance === 'passed',
  }
}

/**
 * The date of the manual accessibility check a report records as passed for the version it admitted:
 * `''` when the record has no date, `null` when there is no such check.
 */
export function manualCheckDate(report: CatalogueReport | undefined): string | null {
  const record = report?.accessibility
  if (!record || record.status !== 'passed' || !record.current) return null
  return record.date ?? ''
}

/**
 * The part of `major.minor.patch` that differs first between `from` and `to`, the parts compared as
 * written; `patch` when neither the major nor the minor differs.
 */
export function versionChange(from: string, to: string): VersionChange {
  const [fromMajor, fromMinor] = from.split(/[.+-]/)
  const [toMajor, toMinor] = to.split(/[.+-]/)
  if (fromMajor !== toMajor) return 'major'
  return fromMinor !== toMinor ? 'minor' : 'patch'
}

/**
 * Whether a theme is a code theme the frontend's image was not built with: it never activates on that
 * image (ADR-0009 of `micelio`, section 4): the Themes page's card says it needs an image built with it,
 * and the theme preview shows the rebuild notice instead of Activate.
 * The server decides it again on activation (`server/src/themes/rules.ts`).
 */
export function needsRebuild(
  theme: ThemeRef & { code: boolean },
  status: FrontendThemeStatus | null
): boolean {
  if (!theme.code) return false
  return !status?.available.builtIn.some(
    ({ id, version }) =>
      id === theme.id && (!version || !theme.version || version === theme.version)
  )
}

/**
 * What activating a theme takes, as the theme preview's "If you activate" says it: `none` for a
 * data-only theme (the frontend switches at runtime), `builtIn` for a code theme the frontend's image
 * was built with, `rebuild` for a code theme it lacks (`needsRebuild`).
 */
export function activationRebuild(
  theme: ThemeRef & { code: boolean },
  status: FrontendThemeStatus | null
): 'none' | 'builtIn' | 'rebuild' {
  if (!theme.code) return 'none'
  return needsRebuild(theme, status) ? 'rebuild' : 'builtIn'
}

/**
 * The modes of a site's accent overrides that a theme does not have, in the overrides' order: the
 * frontend applies an override by mode id (`resolveTheme` of `micelio`), so these would not apply.
 *
 * @param overrides - The site's overrides, by mode (`accents` of `CustomizeValues`).
 * @param modes - The theme's modes; `undefined` when the catalogue does not list them.
 * @returns `null` when the catalogue does not list the theme's modes: nothing can be said.
 */
export function unappliedOverrides(
  overrides: Record<string, string>,
  modes: CatalogueMode[] | undefined
): string[] | null {
  if (!modes) return null
  return Object.keys(overrides).filter((mode) => !modes.some(({ id }) => id === mode))
}

/**
 * The catalogue's entry of an installed theme at that version, which names its modes and, for its id,
 * its name; `undefined` when no store of the frontend holds it.
 */
export function installedTheme(
  theme: ThemeRef,
  catalogue: FrontendThemeCatalogue | null
): FrontendThemeCatalogue['installed'][number] | undefined {
  return catalogue?.installed.find(
    ({ id, version }) => id === theme.id && (!theme.version || version === theme.version)
  )
}

/** The catalogue's `name` of a theme, from an installed theme of its id; the id when it has none. */
export function themeName(id: string, catalogue: FrontendThemeCatalogue | null): string {
  return catalogue?.installed.find((theme) => theme.id === id)?.name ?? id
}

/** Whether the frontend renders that theme now. */
export function isActive(theme: ThemeRef, status: FrontendThemeStatus | null): boolean {
  if (!status || status.active.id !== theme.id) return false
  return !theme.version || !status.active.version || status.active.version === theme.version
}

/** The admission report a theme's `report` digest names, when the catalogue read it. */
export function reportOf(
  digest: string | undefined,
  catalogue: FrontendThemeCatalogue | null
): CatalogueReport | undefined {
  return digest ? catalogue?.reports.find((report) => report.digest === digest) : undefined
}

/** What the buttons of a theme are decided from: these fields of the answer of `GET /micelio/themes`. */
type ActionsAnswer = Pick<ThemesAnswer, 'installed' | 'pin' | 'revert' | 'status' | 'catalogue'> &
  Partial<Pick<ThemesAnswer, 'staticTheme'>>

/**
 * The buttons of a registry card (issues #292 and #420), from the answer of `GET /micelio/themes`; all
 * absent on a card of another tab.
 *
 * @remarks
 * A theme of the list is decided by the list, built into the image or not: it has no action while it
 * installs, and its Remove is disabled for the site's active theme and the one a revert goes back to,
 * as the server refuses them. A frontend that does not say what it installs installs every tier. The
 * active theme, the one the site's pin names, has neither Activate nor Install and activate. A static site
 * offers Remove alone: it keeps the theme it was built with.
 */
export function themeActions(card: ThemeCardModel, answer: ActionsAnswer): ThemeActions {
  const absent = { kind: 'absent' } as const
  const none: ThemeActions = {
    install: absent,
    remove: absent,
    activate: absent,
    installAndActivate: absent,
  }
  if (card.kind !== 'registry') return none
  if (answer.staticTheme) return { ...none, remove: staticRemove(card, answer) }
  const { status, catalogue } = answer
  const { id, version = '' } = card.theme
  const isInImage = isBuiltIn(card.theme, catalogue)
  const activate: ThemeActions['activate'] = status
    ? { kind: 'offered' }
    : { kind: 'disabled', reason: 'noStatus' }

  if (card.listed) {
    const { state, digest } = card.listed
    if (state === 'installing') return none
    const pin = { themeId: id, themeVersion: version, themeDigest: digest }
    const isPinned = isSamePin(pin, answer.pin)
    const isHeld = isInImage || state === 'installed' || state === 'noAnswer'
    const isCurrent = isPinned || (isInImage && isPinnedTheme(card.theme, answer))
    const actions = { ...none, activate: isHeld && !isCurrent ? activate : absent }
    if (isPinned) return { ...actions, remove: { kind: 'disabled', reason: 'active' } }
    if (answer.revert && isSamePin(pin, answer.revert.pin)) {
      return { ...actions, remove: { kind: 'disabled', reason: 'previous' } }
    }
    return { ...actions, remove: { kind: 'offered' } }
  }
  const isCurrent = isPinnedTheme(card.theme, answer)
  if (isInImage) {
    return {
      ...none,
      remove: { kind: 'disabled', reason: 'builtIn' },
      activate: isCurrent ? absent : activate,
    }
  }
  const published = registryVersion(card.theme, catalogue)
  if (card.code || !card.runs || published?.status !== 'published') return none
  const reason = installRefusal(published.tier, answer)
  const install: ThemeActions['install'] = reason
    ? { kind: 'disabled', reason }
    : { kind: 'offered' }
  if (isCurrent) return { ...none, install }
  return { ...none, install, installAndActivate: reason ? install : activate }
}

/** Remove on a static site: disabled for the themes the server keeps, the pinned one and the one a revert goes back to. */
function staticRemove(
  { theme, listed }: ThemeCardModel,
  { pin, revert }: ActionsAnswer
): ThemeActions['remove'] {
  if (!listed) return { kind: 'absent' }
  const own = { themeId: theme.id, themeVersion: theme.version, themeDigest: listed.digest }
  const isHeld = isSamePin(own, pin) || (revert !== null && isSamePin(own, revert.pin))
  return isHeld ? { kind: 'disabled', reason: 'pinned' } : { kind: 'offered' }
}

/**
 * What activating `theme` from its preview does, and why it cannot (issue #420). It does not say that a
 * code theme needs a rebuild ({@link needsRebuild}) nor that the theme is active ({@link isActive}).
 *
 * @remarks
 * A theme of the image goes through `activate`, and so does one that no catalogue and no list names,
 * which the server refuses. Any other joins the site's list, so its button is disabled where Install
 * would be. On a static site it is always disabled.
 */
export function previewActivation(theme: ThemeRef, answer: ActionsAnswer): PreviewActivation {
  const { status, catalogue } = answer
  const isStatic = Boolean(answer.staticTheme)
  const noStatus = isStatic ? 'static' : status ? null : 'noStatus'
  const isInImage =
    isBuiltIn(theme, catalogue) ||
    status?.available.builtIn.some(
      ({ id, version }) =>
        id === theme.id && (!version || !theme.version || version === theme.version)
    )
  const held = isInstalled(theme, catalogue)
  const published = registryVersion(theme, catalogue)
  const listed = answer.installed.find(
    ({ pin }) => pin.themeId === theme.id && pin.themeVersion === theme.version
  )
  if (isInImage || !theme.version || !(held || published || listed)) {
    return { route: 'activate', isInstall: false, isListed: false, reason: noStatus }
  }
  return {
    route: 'install',
    isInstall: !held && listed?.state !== 'installed',
    isListed: listed !== undefined,
    reason: (listed || isStatic ? null : installRefusal(published?.tier, answer)) ?? noStatus,
  }
}

/** Why a theme of `tier` cannot join the site's list now; `null` when it can. */
function installRefusal(tier: string | undefined, answer: ActionsAnswer): InstallReason | null {
  const installs = answer.status?.available.registry
  if (installs && !installs.install) return 'off'
  if (installs && tier !== undefined && !installs.tiers.includes(tier)) return 'tier'
  return answer.installed.length >= MAX_INSTALLED_THEMES ? 'full' : null
}

/** Whether the frontend's image was built with that version, as its catalogue says: such a theme goes through `activate`. */
export function isBuiltIn(theme: ThemeRef, catalogue: FrontendThemeCatalogue | null): boolean {
  return (
    catalogue?.installed.some(
      ({ id, version, store }) =>
        store === 'built-in' && id === theme.id && version === theme.version
    ) ?? false
  )
}

/**
 * Whether the site's pin names the theme, or it is the instance's default the site renders with no pin.
 * An id alone names the version of the image, not another one of the registry.
 */
function isPinnedTheme(theme: ThemeRef, { pin, status, catalogue }: ActionsAnswer): boolean {
  if (!pin.themeId) return isActive(theme, status)
  if (pin.themeId !== theme.id) return false
  return pin.themeVersion ? pin.themeVersion === theme.version : isBuiltIn(theme, catalogue)
}

function registryVersion(theme: ThemeRef, catalogue: FrontendThemeCatalogue | null) {
  return catalogue?.registry
    ?.find(({ id }) => id === theme.id)
    ?.versions.find(({ version }) => version === theme.version)
}

/**
 * What a read of the site's installed list says of a theme the page waits for, by its whole pin:
 * `missing` when the list no longer has it, `waiting` while it installs or its state is unknown.
 */
export function installOutcome(
  pin: ThemePin,
  installed: InstalledTheme[]
):
  | { kind: 'waiting' | 'installed' | 'missing' }
  | { kind: 'failed'; reason: string | null; retryable: boolean } {
  const entry = installed.find((each) => isSamePin(each.pin, pin))
  if (!entry) return { kind: 'missing' }
  if (entry.state === 'failed') {
    return { kind: 'failed', reason: entry.reason, retryable: entry.retryable }
  }
  return { kind: entry.state === 'installed' ? 'installed' : 'waiting' }
}

/**
 * Whether a registry card offers Preview: a store of the frontend holds that version, and it is not a
 * code theme the image was not built with. A preview installs nothing (ADR-0019 of `micelio`).
 */
export function offersPreview(
  card: ThemeCardModel,
  catalogue: FrontendThemeCatalogue | null,
  status: FrontendThemeStatus | null
): boolean {
  return (
    isInstalled(card.theme, catalogue) && !needsRebuild({ ...card.theme, code: card.code }, status)
  )
}

/** Whether a registry card says to install the theme to preview it: only where Install is there. */
export function saysInstallToPreview(
  card: ThemeCardModel,
  actions: ThemeActions,
  catalogue: FrontendThemeCatalogue | null
): boolean {
  return !card.code && actions.install.kind !== 'absent' && !isInstalled(card.theme, catalogue)
}

/** Whether a store of the frontend holds that version of a theme, which a preview needs: a preview installs nothing. */
export function isInstalled(theme: ThemeRef, catalogue: FrontendThemeCatalogue | null): boolean {
  return (
    catalogue?.installed.some(
      ({ id, version }) => id === theme.id && (!theme.version || version === theme.version)
    ) ?? false
  )
}

/** `id version`, or the id alone. */
export function themeLabel(theme: ThemeRef): string {
  return theme.version ? `${theme.id} ${theme.version}` : theme.id
}

/** {@link themeLabel} of the theme a static site was built with. */
export function staticThemeLabel({ id, version }: StaticTheme): string {
  return themeLabel(version === null ? { id } : { id, version })
}

/** The theme a pin names; `null` for an empty pin, the instance's default. */
export function themeOfPin(pin: ThemePin): ThemeRef | null {
  return pin.themeId
    ? { id: pin.themeId, ...(pin.themeVersion ? { version: pin.themeVersion } : {}) }
    : null
}

/**
 * Where a switch the page asked for stands, from the frontend's status: `done` once the frontend
 * renders the theme the pin names (or, for an empty pin, asks for none), `failed` with the reason
 * once the frontend refused it, `waiting` until then.
 *
 * @param before - The frontend's error when the pin was written. It is not this change's failure:
 * only an error that differs from it (another time or reason) and names the theme asked for is.
 */
export function switchOutcome(
  wanted: ThemeRef | null,
  status: FrontendThemeStatus | null,
  before: FrontendThemeStatus['error'] = null
): { kind: 'waiting' } | { kind: 'done' } | { kind: 'failed'; message: string } {
  if (!status) return { kind: 'waiting' }
  const { error } = status
  const isNew =
    error !== null &&
    (before === null || error.at !== before.at || error.message !== before.message)
  if (isNew && (wanted === null ? !error.requested : error.requested?.id === wanted.id)) {
    return { kind: 'failed', message: error.message }
  }
  if (wanted === null) return status.requested === null ? { kind: 'done' } : { kind: 'waiting' }
  return isActive(wanted, status) ? { kind: 'done' } : { kind: 'waiting' }
}
