import { describe, expect, it } from 'vitest'
import type {
  FrontendThemeStatus,
  InstalledTheme,
  ThemePin,
  ThemesAnswer,
} from '../server/src/types/themes'
import {
  offersPreview,
  previewActivation,
  saysInstallToPreview,
  themeActions,
  themeCards,
  withInstalledList,
  type ThemeCardModel,
} from '../admin/src/utils/themes'
import { newThemeBehaviour } from './strapi/theme-site'

const EMPTY: ThemePin = { themeId: null, themeVersion: null, themeDigest: null }

const status: FrontendThemeStatus = {
  active: { id: 'bogota', version: '1.0.0', digest: 'd', packageDigest: 'p' },
  requested: null,
  lastGood: null,
  error: null,
  available: { builtIn: [], registry: { install: true, tiers: ['official'] } },
  pins: [],
}

const pinOf = (themeId: string, themeVersion: string): ThemePin => ({
  themeId,
  themeVersion,
  themeDigest: `sha256:${themeId}`,
})

const entry = (
  id: string,
  state: InstalledTheme['state'] = 'installed',
  version = '2.1.0'
): InstalledTheme => ({ pin: pinOf(id, version), state, reason: null, retryable: false })

type Answer = Pick<ThemesAnswer, 'installed' | 'pin' | 'revert' | 'status' | 'catalogue'>

const answerOf = (changes: Partial<Answer> = {}): Answer => ({
  installed: [],
  pin: EMPTY,
  revert: null,
  status,
  catalogue: newThemeBehaviour().catalogue,
  ...changes,
})

/** The card of `id` at `version` on the registry tab, as the page builds it from `answer`. */
function cardOf(answer: Answer, id: string, version = '2.1.0'): ThemeCardModel {
  const { registry } = themeCards(answer.catalogue, answer.status)
  return withInstalledList(registry, answer.installed, answer.status, answer.catalogue).find(
    ({ theme }) => theme.id === id && theme.version === version
  )!
}

/** `[install, remove]` in short: `-` absent, `+` offered, else the reason it is disabled. */
function buttonsOf(answer: Answer, id = 'sendero', version = '2.1.0'): string[] {
  const { install, remove } = themeActions(cardOf(answer, id, version), answer)
  return [install, remove].map((action) =>
    action.kind === 'disabled' ? action.reason : action.kind === 'offered' ? '+' : '-'
  )
}

/** A list of `count` themes that does not hold `sendero`. */
const others = (count: number) => Array.from({ length: count }, (_, index) => entry(`t${index}`))

/** The stub's catalogue with `sendero`'s only registry version changed. */
function withSendero(changes: Record<string, unknown>) {
  const { catalogue } = newThemeBehaviour()
  Object.assign(catalogue.registry!.find(({ id }) => id === 'sendero')!.versions[0]!, changes)
  return catalogue
}

/** The stub's catalogue with `sendero` 2.1.0 in one of its stores. */
function holding(store: 'built-in' | 'deployment') {
  const { catalogue } = newThemeBehaviour()
  catalogue.installed.push({
    id: 'sendero',
    version: '2.1.0',
    packageDigest: 'sha256:sendero',
    contract: '2.3',
    code: false,
    store,
  })
  return catalogue
}

const registry = (install: boolean, tiers: string[]): FrontendThemeStatus => ({
  ...status,
  available: { builtIn: [], registry: { install, tiers } },
})

describe('the buttons of a registry card', () => {
  it('says for each case whether Install and Remove are offered, and why not', () => {
    // Data-only, published, runs, not on the list.
    expect(buttonsOf(answerOf())).toEqual(['+', '-'])
    expect(buttonsOf(answerOf({ installed: others(7) }))).toEqual(['+', '-'])

    // The list has 8 themes.
    expect(buttonsOf(answerOf({ installed: others(8) }))).toEqual(['full', '-'])

    // The frontend installs nothing, or not this tier; each says itself before the full list.
    const full = { installed: others(8) }
    expect(buttonsOf(answerOf({ ...full, status: registry(false, ['official']) }))).toEqual([
      'off',
      '-',
    ])
    expect(buttonsOf(answerOf({ ...full, status: registry(true, ['verified']) }))).toEqual([
      'tier',
      '-',
    ])
    // A frontend that does not say installs, and so does one that did not answer its status.
    expect(buttonsOf(answerOf({ status: { ...status, available: { builtIn: [] } } }))).toEqual([
      '+',
      '-',
    ])
    expect(buttonsOf(answerOf({ status: null }))).toEqual(['+', '-'])

    // Code theme, a version that does not run here, one that is not published.
    expect(buttonsOf(answerOf(), 'mosaico', '0.9.0')).toEqual(['-', '-'])
    expect(buttonsOf(answerOf({ catalogue: withSendero({ runs: false }) }))).toEqual(['-', '-'])
    expect(buttonsOf(answerOf({ catalogue: withSendero({ status: 'yanked' }) }))).toEqual([
      '-',
      '-',
    ])

    // On the list, in every state but installing.
    for (const state of ['installed', 'failed', 'unknown'] as const) {
      expect(buttonsOf(answerOf({ installed: [entry('sendero', state)] }))).toEqual(['-', '+'])
    }
    const retrying = { ...entry('sendero', 'failed'), retryable: true }
    expect(buttonsOf(answerOf({ installed: [retrying] }))).toEqual(['-', '+'])
    expect(buttonsOf(answerOf({ installed: [entry('sendero', 'installing')] }))).toEqual(['-', '-'])

    // The site's active theme and the one a revert goes back to, by the whole pin.
    const listed = { installed: [entry('sendero')] }
    const pin = pinOf('sendero', '2.1.0')
    expect(buttonsOf(answerOf({ ...listed, pin }))).toEqual(['-', 'active'])
    expect(buttonsOf(answerOf({ ...listed, revert: { pin, isInstalled: false } }))).toEqual([
      '-',
      'previous',
    ])
    const otherPackage = { ...pin, themeDigest: 'sha256:other' }
    expect(buttonsOf(answerOf({ ...listed, pin: otherPackage }))).toEqual(['-', '+'])

    // Built into the image at that version, whether the theme ships code or not.
    expect(buttonsOf(answerOf({ catalogue: holding('built-in') }))).toEqual(['-', 'builtIn'])
    expect(buttonsOf(answerOf({ catalogue: holding('deployment') }))).toEqual(['+', '-'])
    const code = holding('built-in')
    Object.assign(code.registry!.find(({ id }) => id === 'sendero')!.versions[0]!, { code: true })
    expect(buttonsOf(answerOf({ catalogue: code }))).toEqual(['-', 'builtIn'])
    // On the list too, after an image built with it: the list wins.
    expect(buttonsOf(answerOf({ ...listed, catalogue: holding('built-in') }))).toEqual(['-', '+'])

    // A card of another tab has neither.
    const { installed } = themeCards(newThemeBehaviour().catalogue, status)
    expect(themeActions(installed[0]!, answerOf())).toEqual({
      install: { kind: 'absent' },
      remove: { kind: 'absent' },
      activate: { kind: 'absent' },
      installAndActivate: { kind: 'absent' },
    })
  })

  it('says for each case whether Activate and Install and activate are offered, and why not', () => {
    const read = (answer: Answer, id = 'sendero', version = '2.1.0') => {
      const { activate, installAndActivate } = themeActions(cardOf(answer, id, version), answer)
      return [activate, installAndActivate].map((action) =>
        action.kind === 'disabled' ? action.reason : action.kind === 'offered' ? '+' : '-'
      )
    }
    const pin = pinOf('sendero', '2.1.0')
    const down = { status: null }

    // Not on the list: Install's own answer, and the frontend must answer too.
    expect(read(answerOf())).toEqual(['-', '+'])
    expect(read(answerOf(down))).toEqual(['-', 'noStatus'])
    expect(read(answerOf({ installed: others(8) }))).toEqual(['-', 'full'])
    expect(read(answerOf({ ...down, installed: others(8) }))).toEqual(['-', 'full'])
    expect(read(answerOf({ status: registry(false, []) }))).toEqual(['-', 'off'])
    expect(read(answerOf({ status: registry(true, ['verified']) }))).toEqual(['-', 'tier'])
    expect(read(answerOf(), 'mosaico', '0.9.0')).toEqual(['-', '-'])
    expect(read(answerOf({ catalogue: withSendero({ runs: false }) }))).toEqual(['-', '-'])
    expect(read(answerOf({ catalogue: withSendero({ status: 'yanked' }) }))).toEqual(['-', '-'])
    // A store holds it and the list lacks it: it joins the list, unless the site uses it already.
    const held = { catalogue: holding('deployment') }
    expect(read(answerOf(held))).toEqual(['-', '+'])
    expect(read(answerOf({ ...held, pin }))).toEqual(['-', '-'])
    expect(buttonsOf(answerOf({ ...held, pin }))).toEqual(['+', '-'])

    // On the list: only an installed one, or one whose frontend does not answer.
    const listed = { installed: [entry('sendero')] }
    expect(read(answerOf(listed))).toEqual(['+', '-'])
    expect(read(answerOf({ ...listed, revert: { pin, isInstalled: true } }))).toEqual(['+', '-'])
    expect(read(answerOf({ ...listed, pin }))).toEqual(['-', '-'])
    const unknown = { installed: [entry('sendero', 'unknown')] }
    expect(read(answerOf({ ...unknown, ...down }))).toEqual(['noStatus', '-'])
    expect(read(answerOf({ ...unknown, ...down, pin }))).toEqual(['-', '-'])
    expect(read(answerOf(unknown))).toEqual(['-', '-'])
    const older = { ...status }
    delete older.pins
    expect(read(answerOf({ ...unknown, status: older }))).toEqual(['-', '-'])
    expect(read(answerOf({ installed: [entry('sendero', 'installing')] }))).toEqual(['-', '-'])
    expect(read(answerOf({ installed: [entry('sendero', 'failed')] }))).toEqual(['-', '-'])
    const retrying = { ...entry('sendero', 'failed'), retryable: true }
    expect(read(answerOf({ installed: [retrying] }))).toEqual(['-', '-'])

    // Built into the image: by the pin's id, or with no pin by what the site renders.
    const image = { catalogue: holding('built-in') }
    expect(read(answerOf(image))).toEqual(['+', '-'])
    expect(read(answerOf({ ...image, ...down }))).toEqual(['noStatus', '-'])
    const idAlone = { themeId: 'sendero', themeVersion: null, themeDigest: null }
    expect(read(answerOf({ ...image, pin: idAlone }))).toEqual(['-', '-'])
    // An id alone names the version of the image, not a newer one of the registry.
    const starter = { themeId: 'starter', themeVersion: null, themeDigest: null }
    expect(read(answerOf({ pin: starter }), 'starter', '1.3.0')).toEqual(['-', '+'])
    const rendered = { ...status, active: { ...status.active, id: 'sendero', version: '2.1.0' } }
    expect(read(answerOf({ ...image, status: rendered }))).toEqual(['-', '-'])
    expect(read(answerOf({ ...image, ...listed }))).toEqual(['+', '-'])
    expect(read(answerOf({ ...image, ...listed, pin: idAlone }))).toEqual(['-', '-'])
  })

  it('says for each candidate of the preview which route activates it, and why it cannot', () => {
    const theme = { id: 'sendero', version: '2.1.0' }
    const read = (answer: Answer, candidate: { id: string; version?: string } = theme) =>
      previewActivation(candidate, answer)
    const asked = { route: 'install', isInstall: true, isListed: false, reason: null }
    const plain = { route: 'activate', isInstall: false, isListed: false, reason: null }
    const down = { status: null }

    expect(read(answerOf())).toEqual(asked)
    expect(read(answerOf(down))).toEqual({ ...asked, reason: 'noStatus' })
    expect(read(answerOf({ installed: others(8) }))).toEqual({ ...asked, reason: 'full' })
    expect(read(answerOf({ status: registry(false, []) }))).toEqual({ ...asked, reason: 'off' })
    expect(read(answerOf({ status: registry(true, []) }))).toEqual({ ...asked, reason: 'tier' })

    // Held by a store, on the list or not: no dialog, and it is always on the list after.
    expect(read(answerOf({ catalogue: holding('deployment') }))).toEqual({
      ...asked,
      isInstall: false,
    })
    // On the list already: neither the count nor the tier matters.
    for (const state of ['unknown', 'installing', 'failed'] as const) {
      const installed = [entry('sendero', state), ...others(7)]
      expect(read(answerOf({ installed }))).toEqual({ ...asked, isListed: true })
    }
    expect(read(answerOf({ installed: [entry('sendero')] }))).toEqual({
      ...asked,
      isInstall: false,
      isListed: true,
    })

    // Built in by the catalogue or by the status, and a theme nothing names.
    expect(read(answerOf({ catalogue: holding('built-in') }))).toEqual(plain)
    const builtIn = [{ id: 'sendero', version: '2.1.0', code: false }]
    expect(read(answerOf({ status: { ...status, available: { builtIn } } }))).toEqual(plain)
    expect(read(answerOf(), { id: 'nada', version: '1.0.0' })).toEqual(plain)
    expect(read(answerOf(down), { id: 'nada' })).toEqual({ ...plain, reason: 'noStatus' })
  })

  it('offers only Remove on a static site, and says why the pinned and the previous theme stay', () => {
    const pin = pinOf('sendero', '2.1.0')
    const built = {
      status: null,
      staticTheme: { id: 'bogota', version: null, packageDigest: 'sha256:b' },
    }
    const read = (changes: Partial<Answer>, isStatic = true) => {
      const answer = answerOf({ status: null, ...changes })
      return themeActions(cardOf(answer, 'sendero'), isStatic ? { ...answer, ...built } : answer)
    }
    const absent = { kind: 'absent' }
    const none = { install: absent, remove: absent, activate: absent, installAndActivate: absent }
    const listed = { installed: [entry('sendero', 'unknown')], catalogue: null }

    expect(read(listed)).toEqual({ ...none, remove: { kind: 'offered' } })
    const kept = { ...none, remove: { kind: 'disabled', reason: 'pinned' } }
    expect(read({ ...listed, pin })).toEqual(kept)
    expect(read({ ...listed, revert: { pin, isInstalled: false } })).toEqual(kept)
    // Another digest is another package.
    const other = { ...pin, themeDigest: 'sha256:other' }
    expect(read({ ...listed, pin: other })).toEqual({ ...none, remove: { kind: 'offered' } })
    // A registry card, should a catalogue answer beside the file.
    expect(read({})).toEqual(none)
    // The same answers without the file offer more, or give a reason that a static site does not have.
    expect(read(listed, false).activate).toEqual({ kind: 'disabled', reason: 'noStatus' })
    expect(read({}, false).install).toEqual({ kind: 'offered' })
  })

  it("disables the preview's button on a static site, with its own reason", () => {
    const staticTheme = { id: 'bogota', version: '1.0.0', packageDigest: 'sha256:b' }
    const theme = { id: 'sendero', version: '2.1.0' }
    for (const changes of [
      { catalogue: null },
      { catalogue: null, installed: [entry('sendero', 'unknown')] },
      // The list is full: that is not why.
      { installed: others(8) },
    ]) {
      const answer = answerOf({ status: null, ...changes })
      expect(previewActivation(theme, { ...answer, staticTheme }).reason).toBe('static')
      expect(previewActivation(theme, { ...answer, staticTheme: null }).reason).not.toBe('static')
    }
  })

  it('offers the preview of a registry theme only when a store holds it', () => {
    const held = holding('deployment')
    const read = (answer: Answer, id = 'sendero', version = '2.1.0') => {
      const card = cardOf(answer, id, version)
      return [
        offersPreview(card, answer.catalogue, answer.status),
        saysInstallToPreview(card, themeActions(card, answer), answer.catalogue),
      ]
    }
    expect(read(answerOf())).toEqual([false, true])
    // A disabled Install is still there to say it of.
    expect(read(answerOf({ installed: others(8) }))).toEqual([false, true])
    expect(read(answerOf({ catalogue: held }))).toEqual([true, false])
    // No Install, no sentence: it does not run here, or it is on the list already.
    expect(read(answerOf({ catalogue: withSendero({ runs: false }) }))).toEqual([false, false])
    expect(read(answerOf({ installed: [entry('sendero', 'failed')] }))).toEqual([false, false])
    // A code theme the image was not built with has neither, even in a store.
    expect(read(answerOf(), 'mosaico', '0.9.0')).toEqual([false, false])
    const code = holding('deployment')
    code.installed.at(-1)!.code = true
    Object.assign(code.registry!.find(({ id }) => id === 'sendero')!.versions[0]!, { code: true })
    expect(read(answerOf({ catalogue: code }))).toEqual([false, false])
  })
})
