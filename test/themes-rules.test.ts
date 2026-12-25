import { describe, expect, it } from 'vitest'
import {
  changesOf,
  EMPTY_PIN,
  indexOf,
  installedFrom,
  isPinInstalled,
  isSamePin,
  parseStaticTheme,
  parseThemeCatalogue,
  parseThemeStatus,
  pinFrom,
  planActivation,
  planAddition,
  refusalOfList,
  refusalOfRemoval,
  withStates,
} from '../server/src/themes/rules'
import type { FrontendThemeStatus, ThemePin } from '../server/src/types/themes'
import { newThemeBehaviour } from './strapi/theme-site'

const DIGEST = `sha256:${'a'.repeat(64)}`

function statusOf(behaviour = newThemeBehaviour()): FrontendThemeStatus {
  return {
    active: { id: 'bogota', version: '1.0.0', digest: 'd1', packageDigest: 'p-bogota' },
    requested: null,
    lastGood: null,
    error: null,
    available: { builtIn: behaviour.builtIn },
  }
}

describe('the rules of the Themes page', () => {
  it('lets a theme activate when the frontend lists it as built in, or when it is data-only, and never a code theme the frontend was not built with', () => {
    const behaviour = newThemeBehaviour()
    const status = statusOf(behaviour)
    const { catalogue } = behaviour
    const sendero = catalogue.registry!.find(({ id }) => id === 'sendero')!.versions[0]!

    // Built in: the id alone, whatever the version asked, the code theme of the image included.
    expect(planActivation({ id: 'starter', version: '1.2.0' }, status, catalogue)).toEqual({
      kind: 'pin',
      pin: { themeId: 'starter', themeVersion: null, themeDigest: null },
    })
    expect(planActivation({ id: 'bogota' }, status, catalogue)).toEqual({
      kind: 'pin',
      pin: { themeId: 'bogota', themeVersion: null, themeDigest: null },
    })
    // Data-only from the registry: the version and its package digest, which the frontend installs.
    expect(planActivation({ id: 'sendero', version: '2.1.0' }, status, catalogue)).toEqual({
      kind: 'pin',
      pin: { themeId: 'sendero', themeVersion: '2.1.0', themeDigest: sendero.digest },
    })
    // Another version of a built-in theme is another theme: data-only, pinned in full.
    expect(planActivation({ id: 'starter', version: '1.3.0' }, status, catalogue)).toMatchObject({
      kind: 'pin',
      pin: { themeId: 'starter', themeVersion: '1.3.0' },
    })
    // A data-only theme of the deployment store: its package digest.
    const deployed = {
      ...catalogue,
      installed: [
        ...catalogue.installed,
        {
          id: 'lienzo',
          version: '1.0.0',
          packageDigest: DIGEST,
          contract: '2.3',
          code: false,
          store: 'deployment' as const,
        },
      ],
    }
    expect(planActivation({ id: 'lienzo', version: '1.0.0' }, status, deployed)).toEqual({
      kind: 'pin',
      pin: { themeId: 'lienzo', themeVersion: '1.0.0', themeDigest: DIGEST },
    })

    // A code theme the image was not built with, from the registry or a store: never pinned.
    expect(planActivation({ id: 'mosaico', version: '0.9.0' }, status, catalogue)).toEqual({
      kind: 'rebuild',
    })
    const codeInStore = {
      ...catalogue,
      installed: [{ ...deployed.installed.at(-1)!, code: true }],
    }
    expect(planActivation({ id: 'lienzo', version: '1.0.0' }, status, codeInStore)).toEqual({
      kind: 'rebuild',
    })
    // The image's own code theme at another version is not the image's either.
    const bogotaNext = {
      ...catalogue,
      registry: [
        ...catalogue.registry!,
        { id: 'bogota', versions: [{ ...sendero, version: '2.0.0', code: true }] },
      ],
    }
    expect(planActivation({ id: 'bogota', version: '2.0.0' }, status, bogotaNext)).toEqual({
      kind: 'rebuild',
    })

    // Unknown: not built in and in no catalogue, an id alone that is not built in, a version that does not run here.
    expect(planActivation({ id: 'nadie', version: '1.0.0' }, status, catalogue)).toEqual({
      kind: 'unknown',
    })
    expect(planActivation({ id: 'sendero' }, status, catalogue)).toEqual({ kind: 'unknown' })
    expect(planActivation({ id: 'sendero', version: '2.1.0' }, status, null)).toEqual({
      kind: 'unknown',
    })
    const notRunning = {
      ...catalogue,
      registry: [{ id: 'sendero', versions: [{ ...sendero, runs: false }] }],
    }
    expect(planActivation({ id: 'sendero', version: '2.1.0' }, status, notRunning)).toEqual({
      kind: 'unknown',
    })
  })

  it('tells whether the theme a pin names is still installed', () => {
    const status = statusOf()
    expect(isPinInstalled(EMPTY_PIN, status)).toBe(true)
    expect(isPinInstalled({ ...EMPTY_PIN, themeId: 'starter' }, status)).toBe(true)
    expect(isPinInstalled({ ...EMPTY_PIN, themeId: 'sendero' }, status)).toBe(false)
    const sendero = { themeId: 'sendero', themeVersion: '2.1.0', themeDigest: DIGEST }
    expect(isPinInstalled(sendero, status)).toBe(false)
    const held = { id: 'sendero', version: '2.1.0', digest: 'd2', packageDigest: DIGEST }
    expect(isPinInstalled(sendero, { ...status, lastGood: held })).toBe(true)
    expect(isPinInstalled(sendero, { ...status, active: held })).toBe(true)
    expect(isPinInstalled({ ...sendero, themeId: 'starter', themeVersion: '1.2.0' }, status)).toBe(
      true
    )
  })

  it('reads pins and the frontend answers, leaving out what has another shape', () => {
    expect(pinFrom({ id: 3, themeId: 'starter', themeVersion: '', themeDigest: null })).toEqual({
      themeId: 'starter',
      themeVersion: null,
      themeDigest: null,
    })
    expect(pinFrom(null)).toEqual(EMPTY_PIN)
    expect(isSamePin(EMPTY_PIN, { themeId: '', themeVersion: null, themeDigest: '' })).toBe(true)
    expect(isSamePin(EMPTY_PIN, { ...EMPTY_PIN, themeId: 'starter' })).toBe(false)

    expect(parseThemeStatus(null)).toBeNull()
    expect(parseThemeStatus({ active: { id: 'x' } })).toBeNull()
    const status = parseThemeStatus({
      ...statusOf(),
      available: { builtIn: [{ id: 'starter', code: 'no' }, 7], registry: {} },
      lastGood: 'none',
    })
    expect(status?.available.builtIn).toEqual([{ id: 'starter', version: undefined, code: false }])
    expect(status?.lastGood).toBeNull()

    expect(parseThemeCatalogue({ registry: [] })).toBeNull()
    const catalogue = parseThemeCatalogue({
      installed: [{ id: 'starter', version: '1.2.0', store: 'deployment' }, { id: 1 }],
      registry: null,
      reason: 'the index did not verify',
      updates: 'none',
    })
    expect(catalogue).toEqual({
      installed: [
        {
          id: 'starter',
          version: '1.2.0',
          packageDigest: '',
          contract: '',
          code: false,
          store: 'deployment',
          report: undefined,
        },
      ],
      registry: null,
      reason: 'the index did not verify',
      updates: [],
      reports: [],
    })
    const full = newThemeBehaviour().catalogue
    expect(parseThemeCatalogue(JSON.parse(JSON.stringify(full)))).toEqual(
      JSON.parse(JSON.stringify(full))
    )
  })

  it('reads the slots of a theme and of a report, and none from an older frontend', () => {
    const entry = { id: 'starter', version: '1.2.0' }
    const report = { id: 'starter', version: '1.2.0', digest: DIGEST }
    const read = (theme: object, of: object) => {
      const catalogue = parseThemeCatalogue({
        installed: [{ ...entry, ...theme }],
        reports: [{ ...report, ...of }],
      })!
      return { theme: catalogue.installed[0]!, report: catalogue.reports[0]! }
    }
    const file = { file: 'slots/ThemeHero.svg', bytes: 1204 }
    const slot = { slot: 'ThemeHero', form: 'drawing', files: [file] }
    const declared = { slot: 'ThemeHero', ...file }

    const full = read({ slots: [slot] }, { declarativeSlots: [declared], packageBytes: 20480 })
    expect(full.theme.slots).toStrictEqual([slot])
    expect(full.report.declarativeSlots).toStrictEqual([declared])
    expect(full.report.packageBytes).toBe(20480)
    expect(read({}, { packageBytes: null }).report.packageBytes).toBeNull()

    // An older frontend answers none, and a value of another shape is none.
    for (const [theme, of] of [
      [{}, {}],
      [{ slots: 'all' }, { declarativeSlots: {}, packageBytes: '20480' }],
      [{ slots: null }, { declarativeSlots: null, packageBytes: -1 }],
      [{}, { packageBytes: 1.5 }],
    ] as const) {
      const older = read(theme, of)
      expect(older.theme.slots).toBeUndefined()
      expect(older.report.declarativeSlots).toBeUndefined()
      expect(older.report.packageBytes).toBeUndefined()
    }

    // An entry or a file of another shape is left out, the others stay.
    const mixed = read(
      {
        slots: [
          7,
          { ...slot, slot: 1 },
          { ...slot, form: 'video' },
          { ...slot, files: 'none' },
          { ...slot, files: [7, { file: 'a' }, { file: 3, bytes: 1 }, file] },
        ],
      },
      {
        declarativeSlots: [
          null,
          { slot: 'ThemeHero' },
          { ...declared, slot: 2 },
          { ...declared, bytes: -1 },
          declared,
        ],
      }
    )
    expect(mixed.theme.slots).toStrictEqual([slot])
    expect(mixed.report.declarativeSlots).toStrictEqual([declared])
  })

  it('reads whether the frontend installs from the registry and which tiers', () => {
    const answered = (registry: unknown) =>
      parseThemeStatus({ ...statusOf(), available: { builtIn: [], registry } })?.available
    expect(answered({ install: true, tiers: ['official', 'verified'] })).toEqual({
      builtIn: [],
      registry: { install: true, tiers: ['official', 'verified'] },
    })
    expect(answered({ install: false, tiers: ['official', 7] })).toEqual({
      builtIn: [],
      registry: { install: false, tiers: ['official'] },
    })
    // A frontend that does not say, or says it in another shape: the member is left out.
    for (const registry of [undefined, {}, { install: 'no', tiers: [] }, { install: false }, []]) {
      expect(answered(registry)).toEqual({ builtIn: [] })
    }
  })

  it('reads the theme of a build file, and null for any other shape', () => {
    const theme = { id: 'sendero', version: '2.1.0', packageDigest: DIGEST }
    const read = (changes: Record<string, unknown>) =>
      parseStaticTheme({ theme: { ...theme, digest: 'd', source: 'installed', ...changes } })
    expect(read({})).toEqual(theme)
    expect(read({ version: null })).toEqual({ ...theme, version: null })
    expect(read({ id: '3d-1' })?.id).toBe('3d-1')
    // The longest id and version `micelio` allows.
    const longest = { id: 'a'.repeat(64), version: `1.0.0-${'a'.repeat(122)}` }
    expect(longest.version).toHaveLength(128)
    expect(read(longest)).toEqual({ ...theme, ...longest })

    for (const changes of [
      { id: undefined },
      { id: 7 },
      { id: 'Sendero' },
      { id: '../sendero' },
      { id: '<b>x</b>' },
      { id: 'a'.repeat(65) },
      { version: undefined },
      { version: 2 },
      { version: '' },
      { version: `1.0.0-${'a'.repeat(123)}` },
      { packageDigest: undefined },
      { packageDigest: 'a'.repeat(64) },
      { packageDigest: `${DIGEST}0` },
    ]) {
      expect(read(changes), JSON.stringify(changes)).toBeNull()
    }
    for (const body of [
      null,
      undefined,
      'sendero',
      7,
      [],
      [{ theme }],
      {},
      { theme: null },
      theme,
    ]) {
      expect(parseStaticTheme(body), JSON.stringify(body)).toBeNull()
    }
    expect(parseStaticTheme({ theme: [theme] })).toBeNull()
  })

  it('refuses a code theme, a ninth pin, a version the index does not hold, and the removal of the active or the previous theme', () => {
    const { catalogue } = newThemeBehaviour()
    const index = indexOf(catalogue)
    const digest = catalogue.registry!.find(({ id }) => id === 'sendero')!.versions[0]!.digest
    const sendero = { themeId: 'sendero', themeVersion: '2.1.0', themeDigest: digest }
    const pins = (count: number): ThemePin[] =>
      Array.from({ length: count }, (_, position) => ({
        themeId: `theme-${position}`,
        themeVersion: '1.0.0',
        themeDigest: DIGEST,
      }))

    expect(planAddition({ id: 'sendero', version: '2.1.0' }, pins(7), index)).toEqual({
      pin: sendero,
    })
    expect(planAddition({ id: 'mosaico', version: '0.9.0' }, [], index)).toEqual({
      refusal: 'themeRebuildRequired',
    })
    expect(planAddition({ id: 'sendero', version: '2.1.0' }, pins(8), index)).toEqual({
      refusal: 'themeListFull',
    })
    expect(planAddition({ id: 'sendero', version: '9.9.9' }, [], index)).toEqual({
      refusal: 'themeUnknown',
    })
    expect(planAddition({ id: 'nadie', version: '1.0.0' }, [], index)).toEqual({
      refusal: 'themeUnknown',
    })
    // A version the registry says does not run on this core.
    const stopped = structuredClone(index!)
    stopped.themes.find(({ id }) => id === 'sendero')!.versions[0]!.runs = false
    expect(planAddition({ id: 'sendero', version: '2.1.0' }, [], stopped)).toEqual({
      refusal: 'themeUnknown',
    })
    // A version the registry has yanked still runs, and is not added; one already on the list stays.
    const yanked = structuredClone(catalogue)
    yanked.registry!.find(({ id }) => id === 'sendero')!.versions[0]!.status = 'yanked'
    expect(planAddition({ id: 'sendero', version: '2.1.0' }, [], indexOf(yanked))).toEqual({
      refusal: 'themeUnknown',
    })
    expect(planAddition({ id: 'sendero', version: '2.1.0' }, [sendero], indexOf(yanked))).toEqual({
      pin: sendero,
    })
    // Built into the image at that version, whatever the index lists; another version is another theme.
    expect(planAddition({ id: 'starter', version: '1.2.0' }, [], index)).toEqual({
      refusal: 'themeBuiltIn',
    })
    expect(planAddition({ id: 'starter', version: '1.3.0' }, [], index)).toMatchObject({
      pin: { themeId: 'starter', themeVersion: '1.3.0' },
    })
    // No index was ever read: nothing can be checked, and a theme already listed needs no check.
    expect(planAddition({ id: 'sendero', version: '2.1.0' }, [], null)).toEqual({
      refusal: 'themeIndexUnavailable',
    })
    expect(planAddition({ id: 'sendero', version: '2.1.0' }, [sendero], null)).toEqual({
      pin: sendero,
    })
    expect(indexOf({ ...catalogue, registry: null })).toBeNull()

    const other = pins(1)[0]!
    expect(refusalOfRemoval(sendero, { active: sendero, previous: null })).toBe('themeActive')
    expect(refusalOfRemoval(sendero, { active: other, previous: sendero })).toBe('themePrevious')
    expect(refusalOfRemoval(sendero, { active: other, previous: null })).toBeNull()
    expect(refusalOfRemoval(sendero, { active: EMPTY_PIN, previous: EMPTY_PIN })).toBeNull()
  })

  it('checks a list written whole by the same rules, and its digests', () => {
    const { catalogue } = newThemeBehaviour()
    const index = indexOf(catalogue)
    const digest = catalogue.registry!.find(({ id }) => id === 'sendero')!.versions[0]!.digest
    const sendero = { themeId: 'sendero', themeVersion: '2.1.0', themeDigest: digest }
    const lienzo = { themeId: 'lienzo', themeVersion: '1.0.0', themeDigest: DIGEST }
    const free = { active: EMPTY_PIN, previous: null }
    const refusal = (before: ThemePin[], after: ThemePin[], held = free) =>
      refusalOfList(before, after, index, held)?.refusal ?? null

    expect(refusal([lienzo], [sendero, lienzo])).toBeNull()
    expect(refusal([lienzo, sendero], [sendero])).toBeNull()
    expect(refusal([lienzo], [], { ...free, active: lienzo })).toBe('themeActive')
    expect(refusal([], [lienzo])).toBe('themeUnknown')
    // The index holds the version, under another digest.
    expect(refusal([], [{ ...sendero, themeDigest: DIGEST }])).toBe('themeUnknown')
    expect(refusal([], [sendero, sendero])).toBe('themeRequestInvalid')
    expect(refusal([lienzo], [lienzo, lienzo])).toBe('themeRequestInvalid')
    expect(refusalOfList([], [lienzo], index, free)).toEqual({
      refusal: 'themeUnknown',
      pin: lienzo,
    })
    expect(changesOf([lienzo, sendero], [sendero, lienzo])).toEqual({ added: [], removed: [] })
    expect(changesOf([lienzo], [sendero])).toEqual({ added: [sendero], removed: [lienzo] })
  })

  it("joins the installed list with the frontend's pins, and says unknown of a pin the status does not report", () => {
    const sendero = { themeId: 'sendero', themeVersion: '2.1.0', themeDigest: DIGEST }
    const reported = { id: 'sendero', version: '2.1.0', digest: DIGEST }
    const failed = { state: 'failed', reason: 'the slot check failed', retryable: false }
    const unknown = { pin: sendero, state: 'unknown', reason: null, retryable: false }
    const read = (pins: unknown) => parseThemeStatus({ ...statusOf(), pins })

    expect(withStates([sendero], read([{ ...reported, ...failed }]))).toEqual([
      { pin: sendero, ...failed },
    ])
    expect(withStates([sendero], null)).toEqual([unknown])
    // A frontend before bogd3v/micelio#1033 sends no pins; another digest is another package.
    expect(statusOf()).not.toHaveProperty('pins')
    expect(parseThemeStatus(statusOf())).not.toHaveProperty('pins')
    expect(withStates([sendero], statusOf())).toEqual([unknown])
    const others = [{ ...reported, digest: 'sha256:other', ...failed }]
    expect(withStates([sendero], read(others))).toEqual([unknown])
    // An entry of another shape is left out.
    expect(read([7, { ...reported, state: 'ready' }, { id: 'sendero' }])?.pins).toEqual([])
    expect(read([{ ...reported, state: 'installed' }])?.pins).toEqual([
      { ...reported, state: 'installed', reason: null, retryable: false },
    ])

    expect(installedFrom({ installed: [{ id: 4, ...sendero }] })).toEqual([sendero])
    expect(installedFrom({ installed: null })).toEqual([])
    expect(installedFrom(null)).toEqual([])
  })
})
