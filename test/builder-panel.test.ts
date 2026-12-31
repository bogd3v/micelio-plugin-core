import { describe, expect, it } from 'vitest'
import en from '../admin/src/translations/en.json'
import es from '../admin/src/translations/es.json'
import {
  fieldsOf,
  filesOf,
  isIncomplete,
  itemsOf,
  missingRequired,
  startingFields,
} from '../admin/src/utils/builder/fields'
import { GRID_COLUMNS, moveInGrid } from '../admin/src/utils/icons'
import {
  GAP_HEIGHT,
  gapsOf,
  nearestGap,
  reportedAt,
  toRect,
} from '../admin/src/utils/builder/geometry'
import { gapMessage, patchMessage, selectMessage } from '../admin/src/utils/builder/messages'
import {
  budgetNote,
  costKbOf,
  groupRows,
  highlight,
  matches,
  nameOf,
  offeredEntries,
  openCategories,
  pushRecent,
  stateOf,
  type CatalogueEntry,
  type PaletteRow,
} from '../admin/src/utils/builder/palette'
import { filterBlocks, type CatalogueBlock } from '../admin/src/utils/blocks'
import { parsePreviewMessage } from '../contract/preview'
import { entryOf } from './element'

const grid = {
  uid: 'section.feature-grid',
  attributes: {
    title: { type: 'string' },
    text: { type: 'text', required: true },
    columns: { type: 'enumeration', enum: ['2', '3', '4', '6'] },
    width: { type: 'enumeration', enum: ['prose', 'wide'] },
    cover: { type: 'media' },
    items: { type: 'component', repeatable: true, component: 'section.feature-item' },
  },
}

describe('the fields of the panel', () => {
  // The blocks that hold a link offer iconStyle (micelio-cms#462): its label is translated.
  it('labels the iconStyle option in en and es', () => {
    expect(en['builder.field.iconStyle']).toBe('Icon style')
    expect(es['builder.field.iconStyle']).toBe('Estilo de los iconos')
  })

  it('labels the treatment option in en and es', () => {
    expect(en['builder.field.treatment']).toBe('Treatment')
    expect(es['builder.field.treatment']).toBe('Tratamiento')
  })

  it('labels the background of a hero in en and es', () => {
    expect(en['builder.field.background']).toBe('Background')
    expect(es['builder.field.background']).toBe('Fondo')
  })

  it('names the rows of a comparison and their feature in both languages', () => {
    expect(en['builder.field.rows']).toBe('Rows')
    expect(es['builder.field.rows']).toBe('Filas')
    expect(en['builder.field.feature']).toBe('Feature')
    expect(es['builder.field.feature']).toBe('Característica')
  })

  it('names the entries of a changelog and their version in both languages', () => {
    expect(en['builder.field.entries']).toBe('Entries')
    expect(es['builder.field.entries']).toBe('Entradas')
    expect(en['builder.field.version']).toBe('Version')
    expect(es['builder.field.version']).toBe('Versión')
  })

  it('sorts a component into options, text and items, offering only what the host stores', () => {
    const fields = fieldsOf(grid, { columns: ['2', '3', '4'], tone: ['default'] })
    // `6` is not in the contract’s set for this site; `width` is not exposed; `tone` is not in the host.
    expect(fields.options).toEqual([{ name: 'columns', values: ['2', '3', '4'] }])
    expect(fields.text).toEqual([
      { name: 'title', multiline: false, required: false },
      { name: 'text', multiline: true, required: true },
    ])
    expect(fields.items).toEqual([
      { name: 'items', component: 'section.feature-item', required: false },
    ])
    // A value of the contract that the host's enumeration lacks is not offered either.
    expect(fieldsOf(grid, { width: ['prose', 'wide', 'full'] }).options).toEqual([
      { name: 'width', values: ['prose', 'wide'] },
    ])
    expect(fieldsOf(undefined, {})).toEqual({ options: [], text: [], items: [] })
  })

  it('sorts a relation into relations, with its target', () => {
    const postList = {
      uid: 'section.post-list',
      attributes: {
        title: { type: 'string' },
        category: { type: 'relation', relation: 'oneToOne', target: 'plugin::micelio.category' },
        tag: { type: 'relation', relation: 'oneToOne', target: 'plugin::micelio.tag' },
      },
    }
    const fields = fieldsOf(postList, {})
    expect(fields.relations).toEqual([
      { name: 'category', target: 'plugin::micelio.category' },
      { name: 'tag', target: 'plugin::micelio.tag' },
    ])
    expect(fields.text.map(({ name }) => name)).toEqual(['title'])
    // Absent for a component that has none, as media and icons are.
    expect(fieldsOf(grid, {})).not.toHaveProperty('relations')
  })

  it('sorts a single part into parts and leaves group out', () => {
    // The hero of micelio-cms (contract/block-parts.ts): two links, a badge and the group key.
    const hero = {
      uid: 'section.hero',
      attributes: {
        title: { type: 'string', required: true },
        badge: { type: 'component', repeatable: false, component: 'section.hero-badge' },
        primaryLink: { type: 'component', repeatable: false, component: 'section.link' },
        secondaryLink: { type: 'component', component: 'section.link' },
        group: { type: 'component', repeatable: false, component: 'section.group' },
        items: { type: 'component', repeatable: true, component: 'section.feature-item' },
      },
    }
    const fields = fieldsOf(hero, {})
    expect(fields.parts).toEqual([
      { name: 'badge', component: 'section.hero-badge' },
      { name: 'primaryLink', component: 'section.link' },
      { name: 'secondaryLink', component: 'section.link' },
    ])
    // A repeatable component stays a list of items.
    expect(fields.items).toEqual([
      { name: 'items', component: 'section.feature-item', required: false },
    ])
    // Absent for a component that has none, as relations are.
    expect(fieldsOf(grid, {})).not.toHaveProperty('parts')
  })

  it('marks a richtext field as Markdown, and no other text', () => {
    const prose = {
      uid: 'shared.rich-text',
      attributes: { body: { type: 'richtext' }, title: { type: 'string' }, note: { type: 'text' } },
    }
    expect(fieldsOf(prose, {}).text).toEqual([
      { name: 'body', multiline: true, required: false, isMarkdown: true },
      { name: 'title', multiline: false, required: false },
      { name: 'note', multiline: true, required: false },
    ])
  })

  it('hides the blockId of a block and the itemId of an item', () => {
    const withIds = { ...grid, attributes: { blockId: { type: 'string' }, ...grid.attributes } }
    expect(fieldsOf(withIds, {}).text.map(({ name }) => name)).toEqual(['title', 'text'])
    const item = {
      uid: 'section.feature-item',
      attributes: { itemId: { type: 'string' }, title: { type: 'string' } },
    }
    expect(fieldsOf(item, {}).text.map(({ name }) => name)).toEqual(['title'])
  })

  it('names the required text a block lacks, blank text included', () => {
    const fields = fieldsOf(grid, {})
    expect(missingRequired(fields, { title: '', text: '  ' })).toEqual(['text'])
    expect(missingRequired(fields, { text: 'Hello' })).toEqual([])
  })

  it('names a required list of items that has none, and an item that lacks its required text', () => {
    const required = {
      uid: 'section.faq',
      attributes: {
        items: { type: 'component', repeatable: true, component: 'x', required: true },
      },
    }
    const fields = fieldsOf(required, {})
    expect(missingRequired(fields, {})).toEqual(['items'])
    expect(missingRequired(fields, { items: [{ q: 'a' }] })).toEqual([])
    const inner = fieldsOf({ uid: 'x', attributes: { q: { type: 'string', required: true } } }, {})
    // The block is complete only when every item has its own required text too.
    expect(isIncomplete(fields, { items: inner }, { items: [{ q: '' }] })).toBe(true)
    expect(isIncomplete(fields, { items: inner }, { items: [{ q: 'Why?' }] })).toBe(false)
    expect(isIncomplete(fields, { items: inner }, {})).toBe(true)
  })

  it('starts a block with the site’s default of each option the host stores', () => {
    expect(startingFields(grid, { columns: '4', width: 'wide', tone: 'accent' })).toEqual({
      columns: '4',
      width: 'wide',
    })
    // A default the host’s enumeration lacks is not written.
    expect(startingFields(grid, { columns: '9' })).toEqual({})
  })

  it('leaves tone and align out of a new scene that starts in its background variant', () => {
    const scene = {
      attributes: {
        variant: { type: 'enumeration', enum: ['background', 'inline'], default: 'background' },
        tone: { type: 'enumeration', enum: ['default', 'raised', 'accent'] },
        align: { type: 'enumeration', enum: ['start', 'center'] },
      },
    } as unknown as Parameters<typeof startingFields>[0]
    const site = { variant: 'background', tone: 'raised', align: 'center' }
    expect(startingFields(scene, site, 'section.scene')).toEqual({ variant: 'background' })
    // The variant of the schema counts when the defaults name none.
    expect(startingFields(scene, { tone: 'raised' }, 'section.scene')).toEqual({})
    // Inline keeps them, and so does any other block.
    expect(startingFields(scene, { ...site, variant: 'inline' }, 'section.scene')).toEqual({
      variant: 'inline',
      tone: 'raised',
      align: 'center',
    })
    expect(startingFields(scene, site, 'section.hero')).toEqual({
      variant: 'background',
      tone: 'raised',
      align: 'center',
    })
  })

  it('lists the items of a field and tolerates anything else', () => {
    expect(itemsOf({ items: [{ title: 'a' }, 1, null] }, 'items')).toEqual([{ title: 'a' }])
    expect(itemsOf({}, 'items')).toEqual([])
  })
})

const entry = (id: string, over: Partial<CatalogueEntry> = {}): CatalogueEntry => ({
  id,
  group: 'section',
  category: 'structure',
  component: `section.${id}`,
  options: {},
  label: {},
  pageTypes: ['standard', 'landing'],
  cost: { css: 1024, js: 1024, island: null },
  ...over,
})
const row = (e: CatalogueEntry, state: PaletteRow['state'] = 'ok'): PaletteRow => ({
  entry: e,
  name: nameOf(e, 'en'),
  costKb: costKbOf(e),
  isIsland: e.cost.island !== null,
  state,
})

describe('the palette', () => {
  it('names a block by the site’s label in the editor’s language, else its id made readable', () => {
    expect(nameOf(entry('feature-grid'), 'en')).toBe('Feature grid')
    expect(nameOf(entry('hero', { label: { es: 'Portada' } }), 'es-ES')).toBe('Portada')
    expect(nameOf(entry('hero', { label: { en: 'Hero' } }), 'es')).toBe('Hero')
  })

  it('leaves out a block whose module the site has off and keeps every other entry', () => {
    const entries = [
      entry('newsletter', { offered: false }),
      entry('hero', { offered: true }),
      entry('faq'),
    ]
    expect(offeredEntries(entries).map(({ id }) => id)).toEqual(['hero', 'faq'])
  })

  it('weighs a block in kB with one decimal, an island’s on-demand script apart', () => {
    expect(costKbOf(entry('a', { cost: { css: 737, js: 1556, island: null } }))).toBe(2.2)
    expect(
      costKbOf(
        entry('b', {
          cost: {
            css: 0,
            js: 0,
            island: { js: 99999, kind: '3d', loadKb: 151.3, alternative: ['poster'] },
          },
        })
      )
    ).toBe(0)
  })

  it('weighs a block with icons with the bytes of their sprite entries', () => {
    expect(costKbOf(entry('c', { cost: { css: 737, js: 1556, icons: 512, island: null } }))).toBe(
      2.7
    )
  })

  it('refuses a block the page type’s catalogue excludes and flags one over the remaining budget', () => {
    const landing = entry('hero', { pageTypes: ['landing'] })
    expect(stateOf(landing, 'standard', 100)).toBe('notAllowed')
    expect(stateOf(landing, 'landing', 100)).toBe('ok')
    expect(stateOf(landing, 'landing', 1.9)).toBe('overBudget')
    expect(stateOf(landing, 'landing', 2)).toBe('ok')
    expect(stateOf(landing, 'landing', undefined)).toBe('ok')
  })

  it('searches by name or id and sets the match in bold', () => {
    const gallery = row(entry('gallery'))
    expect(matches(gallery, 'GAL')).toBe(true)
    expect(matches(gallery, 'carousel')).toBe(false)
    expect(matches(gallery, '  ')).toBe(true)
    expect(highlight('Gallery', 'gal')).toEqual({ before: '', match: 'Gal', after: 'lery' })
    expect(highlight('Gallery', 'zzz')).toEqual({ before: 'Gallery', match: '', after: '' })
  })

  it('groups recently used first, then the catalogue’s groups; a search is one group of results', () => {
    const rows = [
      row(entry('hero')),
      row(entry('quote', { group: 'article', category: 'writing' })),
      row(entry('gallery')),
    ]
    expect(
      groupRows(rows, '', ['gallery']).map((g) => [g.id, g.rows.map((r) => r.entry.id)])
    ).toEqual([
      ['recent', ['gallery']],
      ['structure', ['hero', 'gallery']],
      ['writing', ['quote']],
    ])
    expect(groupRows(rows, 'gal', ['gallery']).map((g) => [g.id, g.rows.length])).toEqual([
      ['results', 1],
    ])
    expect(groupRows(rows, 'carousel', [])[0]!.rows).toEqual([])
    // A block that costs more than what is left leaves its group for one of its own, listed last.
    const heavy = [
      row(entry('hero')),
      row(entry('scene'), 'overBudget'),
      row(entry('quote', { group: 'article', category: 'writing' })),
    ]
    expect(groupRows(heavy, '', []).map((g) => [g.id, g.rows.map((r) => r.entry.id)])).toEqual([
      ['structure', ['hero']],
      ['writing', ['quote']],
      ['overBudget', ['scene']],
    ])
    // A search keeps it among the results, with its note.
    expect(groupRows(heavy, 'scene', [])[0]!.rows.map((r) => r.entry.id)).toEqual(['scene'])
    expect(pushRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c'])
    expect(pushRecent(['a', 'b', 'c'], 'd')).toEqual(['d', 'a', 'b'])
  })

  it('lists a block of both zones once, in its category', () => {
    const rows = [
      row(entry('hero')),
      row(entry('prose', { group: 'both', category: 'writing' })),
      row(entry('quote', { group: 'article', category: 'writing' })),
    ]
    expect(groupRows(rows, '', []).map((g) => [g.id, g.rows.map((r) => r.entry.id)])).toEqual([
      ['structure', ['hero']],
      ['writing', ['prose', 'quote']],
    ])
  })

  it('lists the categories in the catalogue’s order and leaves out one with no block allowed', () => {
    const rows = [
      row(entry('testimonials', { category: 'people' })),
      row(entry('quote', { group: 'article', category: 'writing' }), 'notAllowed'),
      row(entry('stats', { category: 'data' }), 'notAllowed'),
      row(entry('hero')),
      row(entry('table', { group: 'both', category: 'data' })),
    ]
    expect(groupRows(rows, '', []).map((g) => [g.id, g.rows.map((r) => r.entry.id)])).toEqual([
      ['structure', ['hero']],
      // A category keeps a block it does not allow while another of its blocks is allowed.
      ['data', ['stats', 'table']],
      ['people', ['testimonials']],
    ])
    // A search still finds the block of a category that is not shown, with its note.
    expect(groupRows(rows, 'quote', [])[0]!.rows.map((r) => r.entry.id)).toEqual(['quote'])
  })

  it('matches a synonym in English or Spanish, ignoring case and accents', () => {
    const gallery = row(entry('gallery', { synonyms: ['carousel', 'carrusel', 'galería'] }))
    expect(matches(gallery, 'Carrusel')).toBe(true)
    expect(matches(gallery, 'carousel')).toBe(true)
    expect(matches(gallery, 'galeria')).toBe(true)
    expect(matches(gallery, 'acordeon')).toBe(false)
    const faq = row(entry('faq', { synonyms: ['acordeón'] }))
    expect(matches(faq, 'ACORDEON')).toBe(true)
  })

  it('opens the categories the browser kept, else the category of the block inserted last', () => {
    expect(openCategories(['people', 'writing', 'nothing'], 'media')).toEqual(['writing', 'people'])
    expect(openCategories([], 'media')).toEqual([])
    expect(openCategories(null, 'media')).toEqual(['media'])
    expect(openCategories({ writing: true }, undefined)).toEqual([])
  })

  it('lists the reusable entry in no group, a search included', () => {
    const rows = [
      row(entry('hero')),
      row(entry('reusable')),
      row(entry('quote', { group: 'article', category: 'writing' })),
    ]
    expect(
      groupRows(rows, '', ['reusable']).map((g) => [g.id, g.rows.map((r) => r.entry.id)])
    ).toEqual([
      ['structure', ['hero']],
      ['writing', ['quote']],
    ])
    expect(groupRows(rows, 'reus', [])).toEqual([{ id: 'results', rows: [] }])
  })

  it('keeps a block of both zones in the page family and in the article family', () => {
    const block = (id: string, group: CatalogueBlock['group']) =>
      ({
        id,
        group,
        component: `x.${id}`,
        labels: {},
        isIsland: false,
        enabled: true,
      }) as CatalogueBlock
    const blocks = [block('hero', 'section'), block('quote', 'article'), block('prose', 'both')]
    const filters = { search: '', islandsOnly: false, disabledOnly: false }
    const ids = (family: 'all' | 'section' | 'article') =>
      filterBlocks(blocks, { ...filters, family }).map((entry) => entry.id)
    expect(ids('all')).toEqual(['hero', 'quote', 'prose'])
    expect(ids('section')).toEqual(['hero', 'prose'])
    expect(ids('article')).toEqual(['quote', 'prose'])
  })
})

const report = {
  version: 'v1',
  scroll: { x: 0, y: 100 },
  viewport: { width: 1000, height: 800 },
  blocks: [
    {
      address: { zone: 'sections' as const, index: 0, block: 'hero', version: 'v1' },
      box: { x: 0, y: 100, width: 1000, height: 200 },
      items: [],
    },
    {
      address: { zone: 'sections' as const, index: 1, block: 'cta', version: 'v1' },
      box: { x: 0, y: 300, width: 1000, height: 150 },
      items: [],
    },
  ],
}

describe('the overlay’s geometry', () => {
  it('turns a box of the document into a rectangle of the window, scroll taken off', () => {
    expect(toRect({ x: 10, y: 300, width: 5, height: 6 }, { x: 4, y: 100 })).toEqual({
      top: 200,
      left: 6,
      width: 5,
      height: 6,
    })
  })

  it('has one gap above the first block and one under each, on the boundary', () => {
    const gaps = gapsOf(report)
    expect(gaps.map((g) => [g.after, g.position])).toEqual([
      [null, 0],
      [0, 1],
      [1, 2],
    ])
    // The line is centred on the boundary: the top of the page, then the bottom of each block.
    expect(gaps.map((g) => g.rect.top + GAP_HEIGHT / 2)).toEqual([0, 200, 350])
    expect(gapsOf({ ...report, blocks: [] })).toEqual([])
  })

  it('finds the gap nearest to the pointer', () => {
    const gaps = gapsOf(report)
    expect(nearestGap(gaps, 190)?.position).toBe(1)
    expect(nearestGap(gaps, 9999)?.position).toBe(2)
    expect(nearestGap([], 10)).toBeUndefined()
    expect(reportedAt(report, 1)?.address.block).toBe('cta')
    expect(reportedAt(undefined, 0)).toBeUndefined()
  })
})

describe('the messages the builder sends', () => {
  const address = { zone: 'sections' as const, index: 1, block: 'cta', version: 'v1' }

  it('are messages of the contract, in the envelope of version 1', () => {
    const messages = [
      selectMessage(address, null, true),
      selectMessage(null, null, false),
      gapMessage('v1', null, 120),
      patchMessage(address, { title: 'New' }, [{ index: 0, content: { text: null } }]),
    ]
    for (const message of messages) expect(parsePreviewMessage(message)).toEqual(message)
    expect(messages.map((m) => m.v)).toEqual([1, 1, 1, 1])
  })
})

describe('the media fields of the panel', () => {
  const gallery = {
    uid: 'section.gallery',
    attributes: {
      title: { type: 'string' },
      images: { type: 'media', multiple: true, allowedTypes: ['images'], required: true },
      cover: { type: 'media', multiple: false },
    },
  }
  const image = { id: 4, name: 'a.png', mime: 'image/png', size: 1.2, alternativeText: null }

  it('lists the media of a component with what the Media Library dialog needs', () => {
    expect(fieldsOf(gallery, {}).media).toEqual([
      { name: 'images', multiple: true, allowedTypes: ['images'], required: true },
      { name: 'cover', multiple: false, allowedTypes: [], required: false },
    ])
  })

  it('reads the files of a single or a multiple field and skips what is not a file', () => {
    expect(filesOf({ images: [image, null, 3] }, 'images')).toEqual([image])
    expect(filesOf({ cover: image }, 'cover')).toEqual([image])
    expect(filesOf({ cover: null }, 'cover')).toEqual([])
    expect(filesOf({}, 'images')).toEqual([])
  })

  it('counts a required media field with no file as missing, which holds the save', () => {
    const fields = fieldsOf(gallery, {})
    expect(missingRequired(fields, { images: [] })).toEqual(['images'])
    expect(missingRequired(fields, { images: null })).toEqual(['images'])
    expect(missingRequired(fields, { images: [image] })).toEqual([])
    // An optional one never does.
    expect(missingRequired(fields, { images: [image], cover: null })).toEqual([])
    expect(isIncomplete(fields, {}, { images: [] })).toBe(true)
    expect(isIncomplete(fields, {}, { images: [image] })).toBe(false)
  })

  it('leaves an island’s static alternative out of the save: a Scene without a poster saves', () => {
    const scene = fieldsOf(
      {
        uid: 'section.scene',
        attributes: {
          poster: { type: 'media', multiple: false, allowedTypes: ['images'], required: true },
          alt: { type: 'string', required: true },
        },
      },
      {}
    )
    const alternative = ['poster', 'alt']
    expect(missingRequired(scene, {})).toEqual(['alt', 'poster'])
    expect(missingRequired(scene, {}, alternative)).toEqual([])
    expect(isIncomplete(scene, {}, {}, alternative)).toBe(false)
  })

  it('still holds the save for a Gallery without images, with an island’s fields skipped', () => {
    const fields = fieldsOf(gallery, {})
    expect(missingRequired(fields, { images: [] }, ['poster'])).toEqual(['images'])
    expect(isIncomplete(fields, {}, { images: [] }, ['poster'])).toBe(true)
  })

  it('counts an item’s required media in the page’s check', () => {
    const outer = fieldsOf(grid, {})
    const inner = fieldsOf(
      { uid: 'section.feature-item', attributes: { icon: { type: 'media', required: true } } },
      {}
    )
    const items = (icon: unknown) => ({ text: 'x', items: [{ icon }] })
    expect(isIncomplete(outer, { items: inner }, items(null))).toBe(true)
    expect(isIncomplete(outer, { items: inner }, items(image))).toBe(false)
  })
})

describe('the note of an over-budget palette row', () => {
  /** What the editor reads: the note's message of the locale, filled as the palette fills it. */
  const noteIn = (leftKb: number, locale: 'en' | 'es') => {
    const messages = (locale === 'en' ? en : es) as Record<string, string>
    const { id, values } = budgetNote(leftKb, locale)
    return entryOf(messages, id).replace('{left}', values.left)
  }

  it('prints the room left with one decimal, whatever the rounding error of the float', () => {
    expect(noteIn(79.19999999999999, 'en')).toMatch(/^79\.2 kB left on this page\./)
    expect(noteIn(0, 'en')).toMatch(/^0\.0 kB left on this page\./)
  })

  it('says by how much a page is over its budget, not a negative amount left', () => {
    const note = noteIn(-79.19999999999999, 'en')
    expect(note).toMatch(/^This page is 79\.2 kB over its budget\./)
    expect(note).not.toContain('-')
    expect(note).not.toContain('left')
  })

  it('decides on the tenth it prints: a remainder that rounds to 0.0 is not over', () => {
    expect(noteIn(-0.04, 'en')).toMatch(/^0\.0 kB left on this page\./)
    expect(noteIn(-0.06, 'en')).toMatch(/^This page is 0\.1 kB over its budget\./)
  })

  it('writes the decimal mark of the editor’s locale', () => {
    expect(noteIn(79.19999999999999, 'es')).toMatch(/^Quedan 79,2 kB en esta página\./)
    expect(noteIn(-79.19999999999999, 'es')).toMatch(
      /^Esta página está 79,2 kB por encima de su presupuesto\./
    )
  })
})

describe('the icon fields of the panel', () => {
  const card = {
    uid: 'fixture.icon-card',
    attributes: {
      title: { type: 'string' },
      icon: { type: 'string', customField: 'plugin::micelio.icon', required: true },
      other: { type: 'string', customField: 'plugin::another.field' },
    },
  }

  it('lists a field micelio.icon as an icon, never as text', () => {
    const fields = fieldsOf(card, {})
    expect(fields.icons).toEqual([{ name: 'icon', required: true }])
    expect(fields.text.map(({ name }) => name)).toEqual(['title', 'other'])
    expect(fieldsOf({ uid: 'x', attributes: { title: { type: 'string' } } }, {}).icons).toBe(
      undefined
    )
  })

  it('counts a required icon that is empty or none as missing', () => {
    const fields = fieldsOf(card, {})
    expect(missingRequired(fields, { icon: null })).toEqual(['icon'])
    expect(missingRequired(fields, { icon: '' })).toEqual(['icon'])
    expect(missingRequired(fields, {})).toEqual(['icon'])
    expect(missingRequired(fields, { icon: 'bolt' })).toEqual([])
  })
})

describe('the keys of the icon picker grid', () => {
  it('moves by one, by a row, to the ends, and leaves upwards from the first row', () => {
    expect(GRID_COLUMNS).toBe(6)
    expect(moveInGrid('ArrowRight', 0, 20)).toBe(1)
    expect(moveInGrid('ArrowRight', 19, 20)).toBe(19)
    expect(moveInGrid('ArrowLeft', 0, 20)).toBe(0)
    expect(moveInGrid('ArrowDown', 2, 20)).toBe(8)
    expect(moveInGrid('ArrowDown', 17, 20)).toBe(19)
    expect(moveInGrid('ArrowUp', 8, 20)).toBe(2)
    expect(moveInGrid('ArrowUp', 5, 20)).toBe(-1)
    expect(moveInGrid('Home', 7, 20)).toBe(0)
    expect(moveInGrid('End', 7, 20)).toBe(19)
    expect(moveInGrid('a', 7, 20)).toBeUndefined()
  })
})
