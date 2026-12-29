import { describe, expect, it } from 'vitest'
import { themeCards, withInstalledList } from '../admin/src/utils/themes'
import { declarativeSlotCount, formOfSlot } from '../admin/src/utils/themeContents'
import { THEME_SLOTS } from '../server/src/constants/themes'
import type { CatalogueSlot } from '../server/src/types/themes'
import { newThemeBehaviour } from './strapi/theme-site'

const slot = (form: CatalogueSlot['form'], name = 'ThemeHero'): CatalogueSlot => ({
  slot: name,
  form,
  files: [],
})

describe('what a theme ships, as the admin works it out', () => {
  it("names the seven slots in the order of the frontend's SLOT_NAMES", () => {
    // `SLOT_NAMES` of `modules/theme/constants.ts` of `micelio`, as the issue lists it.
    expect(THEME_SLOTS).toEqual([
      'ThemeMark',
      'ThemeHero',
      'ThemeDivider',
      'ThemeEmptyState',
      'ThemeIllustration',
      'ThemeProgressMarker',
      'ThemeSupportArt',
    ])
  })

  it("works out the form of a report's files as the frontend does", () => {
    expect(formOfSlot('ThemeHero', [])).toBe('default')
    expect(formOfSlot('ThemeProgressMarker', ['slots/ThemeProgressMarker.css'])).toBe('css')
    expect(formOfSlot('ThemeIllustration', ['slots/ThemeIllustration/1.svg'])).toBe('set')
    expect(formOfSlot('ThemeHero', ['slots/ThemeHero.svg', 'slots/ThemeHero.compact.svg'])).toBe(
      'drawing'
    )
  })

  it('counts the drawing, set and CSS slots of a card, or the different slots of a report', () => {
    const slots = [slot('drawing'), slot('set'), slot('css'), slot('component'), slot('default')]
    const declared = [
      { slot: 'ThemeHero', file: 'slots/ThemeHero.svg', bytes: 1 },
      { slot: 'ThemeHero', file: 'slots/ThemeHero.compact.svg', bytes: 1 },
      { slot: 'ThemeMark', file: 'slots/ThemeMark.svg', bytes: 1 },
    ]
    expect(declarativeSlotCount(slots, declared)).toBe(3)
    expect(declarativeSlotCount(undefined, declared)).toBe(2)
    expect(declarativeSlotCount(undefined, undefined)).toBeUndefined()

    // A card: none for a theme with code, nor for one with no slot filled.
    const { catalogue } = newThemeBehaviour()
    const cards = themeCards(catalogue, null)
    const countOf = (list: typeof cards.installed, id: string) =>
      list.find((card) => card.theme.id === id)!.slots
    expect(countOf(cards.installed, 'starter')).toBe(1)
    expect(countOf(cards.installed, 'bogota')).toBeUndefined()
    expect(countOf(cards.registry, 'sendero')).toBe(1)
    expect(countOf(cards.registry, 'mosaico')).toBeUndefined()
    const [, starter] = catalogue.installed
    starter!.slots = [slot('default')]
    expect(countOf(themeCards(catalogue, null).installed, 'starter')).toBeUndefined()

    // A listed version with a card of its own takes the installed theme's slots.
    catalogue.installed.push({
      ...starter!,
      id: 'lienzo',
      version: '1.0.0',
      slots: [slot('drawing'), slot('css', 'ThemeProgressMarker')],
    })
    const listed = withInstalledList(
      [],
      [
        {
          pin: { themeId: 'lienzo', themeVersion: '1.0.0', themeDigest: 'sha256:0' },
          state: 'installed',
          reason: null,
          retryable: false,
        },
      ],
      null,
      catalogue
    )
    expect(listed[0]!.slots).toBe(2)
  })
})
