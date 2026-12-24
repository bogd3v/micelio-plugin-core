import { describe, expect, it } from 'vitest'
import type {
  FrontendThemeStatus,
  InstalledTheme,
  ThemePin,
  ThemesAnswer,
} from '../server/src/types/themes'
import {
  offersPreview,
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
    })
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
