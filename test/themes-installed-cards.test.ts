import { describe, expect, it } from 'vitest'
import type { FrontendThemeStatus, InstalledTheme } from '../server/src/types/themes'
import {
  countListed,
  isPending,
  nextReadDelay,
  themeCards,
  withInstalledList,
} from '../admin/src/utils/themes'
import { newThemeBehaviour } from './strapi/theme-site'

// The status of a frontend before the list, which reports no `pins`, and of one with it.
const beforeList: FrontendThemeStatus = {
  active: { id: 'bogota', version: '1.0.0', digest: 'd', packageDigest: 'p' },
  requested: null,
  lastGood: null,
  error: null,
  available: { builtIn: [] },
}
const status: FrontendThemeStatus = { ...beforeList, pins: [] }

const entry = (
  id: string,
  version: string,
  state: InstalledTheme['state'],
  extra: Partial<InstalledTheme> = {}
): InstalledTheme => ({
  pin: { themeId: id, themeVersion: version, themeDigest: `sha256:${id}` },
  state,
  reason: null,
  retryable: false,
  ...extra,
})

describe('the cards of the installed list', () => {
  it('gives every theme of the list a card, with the state of the table', () => {
    const { catalogue } = newThemeBehaviour()
    const { registry } = themeCards(catalogue, status)
    const list = [
      // The registry's newest version: its card takes the state.
      entry('sendero', '2.1.0', 'installed'),
      // Not the newest of the registry, and in no catalogue: cards of their own.
      entry('starter', '1.2.0', 'installing'),
      entry('lienzo', '0.4.1', 'failed', { reason: 'slots/ThemeHero.svg: <script>' }),
      entry('trazo', '1.0.0', 'failed', { reason: 'answered 503', retryable: true }),
      entry('trama', '1.0.0', 'unknown'),
    ]
    const cards = withInstalledList(registry, list, status, catalogue)
    expect(
      cards.map(({ theme, listed }) => [theme.id, theme.version, listed?.state ?? null])
    ).toEqual([
      ['starter', '1.3.0', null],
      ['sendero', '2.1.0', 'installed'],
      ['mosaico', '0.9.0', null],
      ['starter', '1.2.0', 'installing'],
      ['lienzo', '0.4.1', 'failed'],
      ['trazo', '1.0.0', 'retrying'],
      ['trama', '1.0.0', 'waiting'],
    ])
    const [older, lienzo] = [cards[3]!, cards[4]!]
    expect(older).toMatchObject({
      name: 'Starter',
      contract: '2.3',
      license: 'MIT',
      listed: { isDescribed: true },
    })
    expect(lienzo).toMatchObject({
      name: 'lienzo',
      contract: '',
      code: false,
      listed: { isDescribed: false, reason: 'slots/ThemeHero.svg: <script>' },
    })
    expect(countListed(cards)).toEqual({
      installed: 1,
      installing: 1,
      failed: 1,
      retrying: 1,
      waiting: 1,
      unknown: 0,
    })
    expect(
      cards.flatMap(({ listed }) => (listed && isPending(listed.state) ? [listed.state] : []))
    ).toEqual(['installing', 'retrying', 'waiting'])

    // A frontend before the list reports no `pins`; one that is down answers neither.
    const unread = [entry('sendero', '2.1.0', 'unknown')]
    expect(withInstalledList(registry, unread, beforeList, catalogue)[1]!.listed!.state).toBe(
      'older'
    )
    const down = withInstalledList([], unread, null, null)
    expect(down).toMatchObject([
      { name: 'sendero', listed: { state: 'noAnswer', isDescribed: false } },
    ])
    expect(countListed(down).unknown).toBe(1)

    // Two pins of one version: each has a card.
    const twice = [entry('sendero', '2.1.0', 'installed'), entry('sendero', '2.1.0', 'unknown')]
    expect(
      withInstalledList(registry, twice, status, catalogue).filter(({ listed }) => listed)
    ).toHaveLength(2)
  })

  it('reads every 3 seconds for three minutes, then every 30', () => {
    expect([0, 179_999, 180_000, 3_600_000].map(nextReadDelay)).toEqual([
      3000, 3000, 30_000, 30_000,
    ])
    // Waiting for a frontend that gave no status, with no theme pending.
    expect(nextReadDelay(null)).toBe(30_000)
  })
})
