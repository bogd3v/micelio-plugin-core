import { describe, expect, it } from 'vitest'
import { BLOCKS } from '../contract/blocks'
import { alternativeMark, alternativeName, islandOf } from '../admin/src/utils/builder/islands'
import type { CatalogueEntry } from '../admin/src/utils/builder/palette'
import en from '../admin/src/translations/en.json'
import es from '../admin/src/translations/es.json'

// micelio-cms#446: a gallery's static alternative is its `items`, a list of parts, which the block
// panel marks as it marks a Scene's poster or a Playground's expected output.
describe("the builder panel and a gallery's static alternative", () => {
  const gallery = BLOCKS.find((block) => block.id === 'gallery')
  const island = islandOf({ cost: gallery?.cost } as CatalogueEntry)

  it("marks a gallery's items as its static alternative, missing while the list is empty", () => {
    expect(alternativeMark(island, 'items', { items: [] }, [])).toEqual({
      isAlternative: true,
      isMissing: true,
      isRequiredToSave: false,
    })
    expect(alternativeMark(island, 'items', {}, [])).toMatchObject({ isMissing: true })
    expect(alternativeMark(island, 'items', { items: [{ file: { id: 1 } }] }, [])).toEqual({
      isAlternative: true,
      isMissing: false,
      isRequiredToSave: false,
    })
    expect(alternativeMark(island, 'title', { title: '' }, [])).toEqual({
      isAlternative: false,
      isMissing: false,
      isRequiredToSave: false,
    })
  })

  it('says an empty required list of the alternative is needed before review, never to save', () => {
    // `items` is required by its component, so `missingRequired` lists it; the save skips it.
    expect(alternativeMark(island, 'items', { items: [] }, ['items'])).toEqual({
      isAlternative: true,
      isMissing: true,
      isRequiredToSave: false,
    })
    // A required field outside the alternative still holds the save.
    expect(alternativeMark(island, 'title', {}, ['title'])).toEqual({
      isAlternative: false,
      isMissing: false,
      isRequiredToSave: true,
    })
  })

  it("names a gallery's items in English and in Spanish", () => {
    expect((en as Record<string, string>)['builder.island.alternative.items']).toBe('images')
    expect((es as Record<string, string>)['builder.island.alternative.items']).toBe('imágenes')
  })

  it("names a pricing's plans in English and in Spanish", () => {
    expect((en as Record<string, string>)['builder.island.alternative.plans']).toBe('plans')
    expect((es as Record<string, string>)['builder.island.alternative.plans']).toBe('planes')
  })

  // The `items` of a gallery are images and those of a `tabs` are panels (micelio-cms#465).
  it("names a tabs' items panels, and a gallery's images still", () => {
    const nameIn = (messages: Record<string, string>, id: string) => {
      const entry = BLOCKS.find((block) => block.id === id) as unknown as CatalogueEntry
      return alternativeName((key) => messages[key] ?? key, islandOf(entry)!)
    }
    expect(nameIn(en, 'tabs')).toBe('panels')
    expect(nameIn(es, 'tabs')).toBe('paneles')
    expect(nameIn(en, 'gallery')).toBe('images')
    expect(nameIn(es, 'pricing')).toBe('planes')
  })
})
