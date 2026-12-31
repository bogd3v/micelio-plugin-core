import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  BLOCKS,
  ISLAND_KINDS,
  SITE_MODULES,
  blockContentSchema,
  optionsOf,
  type Block,
} from '../contract/blocks'
import { ICON_KEYWORD, component, icon, iconFields, part, string, text } from '../contract/fields'
import { STRAPI_KEYWORD } from '../contract/fields'
import { OPTION_NAMES } from '../contract/options'
import { OPTIONS } from '../contract/options'
import { strapiComponents, type StrapiAttributes } from '../contract/strapi'
import { blockJsonSchema, iconFieldsOf, iconIssues, type JsonSchema } from '../contract/strapi'
import { costBytes } from '../contract/blocks'
import { resolveIconName } from '../contract/icons'
import { triggerOf } from '../contract/islands'
import { DEFAULT_NAMES } from '../packages/icons/labels/core-names'
import { findMissingAlternatives } from '../server/src/islands/rules'
import modulesComponent from '../server/src/components/site/modules.json'
import fixture from './fixtures/micelio-cms-components-with-ids.json'
import { entryOf } from './element'

// The first catalogue, as ADR-0018, section 6, lists it: id, component and `variant`, default first.
const CATALOGUE: [string, string, string[]][] = [
  ['hero', 'section.hero', ['centered', 'split', 'full-bleed']],
  ['feature-grid', 'section.feature-grid', ['grid', 'list', 'bento', 'numbered']],
  ['media-showcase', 'section.media-showcase', ['left', 'right', 'stacked']],
  ['stats', 'section.stats', ['row', 'cards']],
  ['logo-cloud', 'section.logo-cloud', ['row', 'marquee']],
  ['testimonials', 'section.testimonials', ['single', 'grid']],
  ['pricing', 'section.pricing', ['cards', 'table']],
  ['faq', 'section.faq', ['list', 'two-columns']],
  ['cta', 'section.cta', ['banner', 'card']],
  ['post-list', 'section.post-list', ['cards', 'list', 'featured']],
  ['newsletter', 'section.newsletter', ['inline', 'card']],
  ['gallery', 'section.gallery', ['grid', 'masonry', 'slider']],
  ['scene', 'section.scene', ['background', 'inline']],
  ['prose', 'shared.rich-text', []],
  ['quote', 'shared.quote', []],
  ['media', 'shared.media', []],
  ['playground', 'shared.playground', []],
  // micelio-cms#448: code with a file name, highlighted lines and a caption.
  ['code', 'shared.code', []],
  // micelio-cms#449: a table of data with a caption and header cells.
  ['table', 'shared.table', []],
  // micelio-cms#464: a note, a tip or a warning; its variant is stored as `kind`.
  ['callout', 'shared.callout', ['note', 'tip', 'warning', 'danger']],
  // micelio-cms#466: an ordered list of steps, numbered or as a timeline.
  ['steps', 'shared.steps', ['numbered', 'timeline']],
  // micelio-cms#465: one panel per platform or language, behind a row of tabs or pills.
  ['tabs', 'shared.tabs', ['tabs', 'pills']],
  // micelio-cms#456: a table of contents, built from the headings when the page renders.
  ['toc', 'shared.toc', []],
  // micelio-cms#457: options side by side, as a table or as cards at phone width.
  ['comparison', 'shared.comparison', ['table', 'cards']],
  // micelio-cms#450: release notes, one entry per version.
  ['changelog', 'shared.changelog', []],
  // ADR-0022, section 1: a reference to a reusable block.
  ['reusable', 'section.reusable', []],
]

// "Parts and fields": each part and the blocks it is nested in. `section.link` reaches `pricing`
// through `section.plan` and `feature-grid` through `section.feature-item`; `shared.image-credit` reaches `gallery` through `shared.slide`.
const PARTS: Record<string, string[]> = {
  'section.link': ['hero', 'feature-grid', 'media-showcase', 'cta', 'pricing'],
  'section.hero-badge': ['hero'],
  'section.feature-item': ['feature-grid'],
  'shared.badge': ['feature-grid'],
  'section.media-bullet': ['media-showcase'],
  'section.faq-item': ['faq'],
  'section.logo': ['logo-cloud'],
  'section.plan': ['pricing'],
  'section.plan-feature': ['pricing'],
  'section.plan-price': ['pricing'],
  'section.stat': ['stats'],
  'section.testimonial': ['testimonials'],
  'shared.slide': ['gallery'],
  'shared.step': ['steps'],
  'shared.tab': ['tabs'],
  'shared.comparison-column': ['comparison'],
  'shared.comparison-row': ['comparison'],
  'shared.comparison-cell': ['comparison'],
  'shared.changelog-entry': ['changelog'],
  'shared.changelog-tag': ['changelog'],
  'shared.image-credit': ['media', 'gallery'],
}

// Fields of a content type, not of a block: they are in no block's schema.
const FIELDS = ['shared.seo', 'shared.meta-social', 'shared.reference', 'shared.tech-item']

const ISLANDS: Record<string, { id: string; budget: string }> = {
  pricing: { id: 'pricing-toggle', budget: 'pricing-toggle' },
  gallery: { id: 'lightbox', budget: 'lightbox' },
  scene: { id: 'scene', budget: 'scene' },
  playground: { id: 'playground', budget: 'playground' },
  tabs: { id: 'tabs', budget: 'tabs' },
}

const KEBAB_CASE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
const BYTES = z.int().positive()

// The shape of an entry (ADR-0018, section 1), beyond what its TypeScript type says.
const ENTRY = z.object({
  id: z.string().regex(KEBAB_CASE),
  group: z.enum(['section', 'article', 'both']),
  options: z.object({
    variant: z
      .object({ values: z.array(z.string().regex(KEBAB_CASE)).min(2), default: z.string() })
      .refine((variant) => variant.default === variant.values[0], 'the default goes first')
      .optional(),
  }),
  cost: z.object({
    css: BYTES,
    js: BYTES,
    island: z.object({ id: z.string(), budget: z.string(), js: BYTES }).nullable(),
  }),
  static: z.string().trim().min(1),
})

const components = fixture.components as Record<string, { attributes: StrapiAttributes }>

// Fields micelio-cms keeps for one release after the catalogue drops them, emptied and closed to
// writes: in no block's schema, as `section.rich-text` is in no block (micelio-cms#446).
const RETIRED: Record<string, string[]> = { 'section.gallery': ['images'] }

// What micelio-cms still stores where the catalogue is ahead of it. The fixture must hold exactly
// this. The fourth pull request of micelio-cms#461 retypes the icon and adds `numbered`, so the
// update that brings that change fails here until those entries go. The fourth of micelio-cms#459
// retires a quote's `title` and `body` (emptied, closed to writes) and leaves them in the schema, so
// nothing may fail here: move the `shared.quote` entry to `RETIRED` by hand with that update. It
// goes when the follow-up deletes the two fields. The fourth of micelio-cms#469 does the same with a
// plan's `price` (no longer required then, so this fails), `period` and `features`: same move.
const STORED_BEFORE: Record<string, StrapiAttributes> = {
  'section.feature-grid': {
    variant: {
      type: 'enumeration',
      enum: ['grid', 'list', 'bento'],
      default: 'grid',
      required: true,
    },
  },
  'section.feature-item': { icon: { type: 'media', multiple: false, allowedTypes: ['images'] } },
  'shared.quote': { title: { type: 'string' }, body: { type: 'text' } },
  'section.plan': {
    price: { type: 'string', required: true },
    period: { type: 'string' },
    features: { type: 'text', description: 'One feature per line' },
  },
}

describe('the block catalogue', () => {
  it('has exactly the 26 blocks of the catalogue (ADR-0018, section 6, less `rich-text` and `slider`, and `reusable` of ADR-0022, `code`, `table`, `callout`, `steps`, `tabs`, `toc`, `comparison` and `changelog`), in its order', () => {
    expect(BLOCKS.map((block) => [block.id, block.schema.component])).toEqual(
      CATALOGUE.map(([id, component]) => [id, component])
    )
  })

  it.each(BLOCKS.map((block) => [block.id, block] as const))('%s is a valid entry', (_, block) => {
    expect(ENTRY.safeParse(block).error?.issues ?? []).toEqual([])
  })

  it("a block entry's module is a key of site.modules, and newsletter declares newsletter", () => {
    const keys = Object.keys(modulesComponent.attributes)
    expect([...SITE_MODULES].toSorted()).toEqual(keys.toSorted())
    for (const block of BLOCKS) {
      if (block.module !== undefined) expect(keys).toContain(block.module)
    }
    expect(blockOf('newsletter').module).toBe('newsletter')
    expect(BLOCKS.filter((block) => block.module).map((block) => block.id)).toEqual(['newsletter'])
  })

  it("every page section offers tone and align with the vocabulary's defaults", () => {
    // `reusable` has no presentation options of its own (ADR-0022, section 1); `gallery` is a page
    // section in both zones (micelio-cms#446).
    const sections = BLOCKS.filter(
      (block) =>
        block.group !== 'article' &&
        block.schema.component.startsWith('section.') &&
        block.id !== 'reusable'
    )
    expect(sections.map((block) => block.id)).toEqual(CATALOGUE.slice(0, 13).map(([id]) => id))
    for (const block of sections) {
      expect(block.options.tone, `${block.id}.tone`).toEqual({
        values: ['default', 'raised', 'accent'],
        default: 'default',
      })
      expect(block.options.align, `${block.id}.align`).toEqual({
        values: ['start', 'center'],
        default: 'start',
      })
    }
  })

  it.each(CATALOGUE)('%s offers the variants of the ADR, default first', (id, _, variants) => {
    const variant = blockOf(id).options.variant
    expect(variant?.values ?? []).toEqual(variants)
    expect(variant?.default).toBe(variants[0])
  })

  it.each(CATALOGUE)('%s offers the variants of its component in micelio-cms', (id, component) => {
    const variant = blockOf(id).options.variant
    const stored = components[component]?.attributes[variant?.storedAs ?? 'variant']
    const before = STORED_BEFORE[component]?.variant
    expect(before?.enum ?? variant?.values).toEqual(stored?.enum)
    expect(variant?.default).toBe(stored?.default)
  })

  it.each(CATALOGUE)('%s keeps variant out of its schema', (id) => {
    expect(Object.keys(blockOf(id).schema.fields.shape)).not.toContain('variant')
  })

  it.each(CATALOGUE)(
    '%s matches %s of the micelio-cms components fixture, with every part it nests',
    (id, component) => {
      const described = withoutVocabulary(strapiComponents(blockOf(id)).components, component)
      expect(described[component]).toBeDefined()
      for (const [uid, attributes] of Object.entries(described)) {
        expect(components[uid], `${uid} is in the fixture`).toBeDefined()
        const stored = Object.fromEntries(
          Object.entries(entryOf(components, uid).attributes).filter(
            ([name]) => !(RETIRED[uid] ?? []).includes(name)
          )
        )
        const expected = { ...attributes, ...STORED_BEFORE[uid] }
        expect(normalized(expected), uid).toEqual(normalized(stored))
      }
    }
  )

  it.each(Object.entries(PARTS))('nests %s in the blocks the ADR names', (uid, ids) => {
    const nesting = BLOCKS.filter((block) => uid in strapiComponents(block).components)
    expect(nesting.map((block) => block.id).sort()).toEqual([...ids].sort())
  })

  it('makes no entry of a part or a field', () => {
    const entries = BLOCKS.map((block) => block.schema.component)
    for (const uid of [...Object.keys(PARTS), ...FIELDS]) expect(entries).not.toContain(uid)
    for (const block of BLOCKS) {
      for (const uid of FIELDS)
        expect(Object.keys(strapiComponents(block).components)).not.toContain(uid)
    }
  })

  // `section.rich-text` and `shared.slider` are left out with their blocks; they stay components of the
  // host until they are retired.
  it('accounts for the 56 components of the fixture', () => {
    const described = new Set(
      BLOCKS.flatMap((block) => Object.keys(strapiComponents(block).components))
    )
    expect(Object.keys(components)).toHaveLength(56)
    expect(
      Object.keys(components)
        .filter((uid) => !described.has(uid))
        .sort()
    ).toEqual([...FIELDS, 'section.rich-text', 'shared.slider'].sort())
  })

  it('the reusable block has one relation and no presentation options', () => {
    const reusable = blockOf('reusable')
    expect(reusable.group).toBe('section')
    expect(reusable.options).toEqual({})
    expect(optionsOf(reusable)).toEqual([])
    const attributes = entryOf(strapiComponents(reusable).components, 'section.reusable')
    const relations = Object.entries(attributes).filter(([, field]) => field.type === 'relation')
    expect(relations).toEqual([
      [
        'reusableBlock',
        { type: 'relation', relation: 'oneToOne', target: 'plugin::micelio.reusable-block' },
      ],
    ])
    // Its other fields are the instance id and the group key, as on every page section.
    expect(Object.keys(attributes).sort()).toEqual(['blockId', 'group', 'reusableBlock'])
    expect(reusable.cost.island).toBeNull()
  })

  it('gives every page section an optional group key with a required groupId and tone, and no default', () => {
    for (const block of BLOCKS) {
      const { component, components: own } = strapiComponents(block)
      // By component: `section.gallery` keeps its key in both zones (micelio-cms#446).
      if (!component.startsWith('section.')) {
        expect(entryOf(own, component).group, block.id).toBeUndefined()
        continue
      }
      expect(entryOf(own, component).group, block.id).toEqual({
        type: 'component',
        repeatable: false,
        component: 'section.group',
      })
      expect(own['section.group'], block.id).toEqual({
        groupId: { type: 'string', required: true },
        tone: { type: 'enumeration', enum: [...OPTIONS.tone.values], required: true },
      })
    }
  })

  it('gives a faq item an optional defaultOpen that is false by default and no default to the options', () => {
    const faq = blockOf('faq')
    const item = entryOf(strapiComponents(faq).components, 'section.faq-item')
    expect(item.defaultOpen).toEqual({ type: 'boolean', default: false })
    expect(entryOf(item, 'defaultOpen').required).toBeUndefined()
    const schema = blockContentSchema(faq)
    const content = { variant: 'list', items: [{ question: 'q', answer: 'a' }] }
    expect(schema.safeParse(content).success).toBe(true)
    expect(
      schema.safeParse({ ...content, items: [{ question: 'q', answer: 'a', defaultOpen: true }] })
        .success
    ).toBe(true)
    expect(
      schema.safeParse({ ...content, items: [{ question: 'q', answer: 'a', defaultOpen: 'yes' }] })
        .success
    ).toBe(false)
  })

  it('has no entry for rich-text, and puts prose in both zones', () => {
    expect(BLOCKS.map((block) => block.id)).not.toContain('rich-text')
    expect(BLOCKS.map((block) => block.schema.component)).not.toContain('section.rich-text')
    expect(blockOf('prose')).toMatchObject({
      group: 'both',
      schema: { component: 'shared.rich-text' },
    })
  })

  it('declares an island for pricing, gallery, scene, playground and tabs only, with their registry id and budget', () => {
    const islands = BLOCKS.filter((block) => block.cost.island)
    expect(Object.fromEntries(islands.map((block) => [block.id, pick(block)]))).toEqual(ISLANDS)
  })

  it('gives each island a kind, a load weight and the fields of its static alternative', () => {
    const islands = BLOCKS.flatMap((block) =>
      block.cost.island ? [{ block, island: block.cost.island }] : []
    )
    expect(
      Object.fromEntries(
        islands.map(({ block, island }) => [
          block.id,
          { kind: island.kind, loadKb: island.loadKb, alternative: island.alternative },
        ])
      )
    ).toEqual({
      pricing: { kind: 'data', loadKb: 1.5, alternative: ['plans'] },
      gallery: { kind: 'media', loadKb: 1.5, alternative: ['items'] },
      scene: { kind: '3d', loadKb: 151.3, alternative: ['poster', 'alt'] },
      playground: { kind: 'runtime', loadKb: 406.7, alternative: ['expectedOutput'] },
      tabs: { kind: 'data', loadKb: 1.5, alternative: ['items'] },
    })
    for (const { block, island } of islands) {
      expect(ISLAND_KINDS).toContain(island.kind)
      // The alternative is made of fields of the block's own schema.
      for (const field of island.alternative) {
        expect(block.schema.fields.shape).toHaveProperty(field)
      }
    }
  })

  it('validates content as the content API answers it', () => {
    const schema = blockContentSchema(blockOf('hero'))
    const content = {
      variant: 'split',
      title: 'Welcome',
      text: null,
      primaryLink: { label: 'Start', url: '/start' },
      secondaryLink: null,
      media: { url: '/uploads/a.png', mime: 'image/png', name: 'a.png' },
    }
    expect(schema.safeParse(content).success).toBe(true)
    expect(schema.safeParse({ ...content, title: undefined }).success).toBe(false)
    expect(schema.safeParse({ ...content, variant: 'diagonal' }).success).toBe(false)
    expect(
      schema.safeParse({ ...content, primaryLink: { label: 'x', url: 'javascript:x' } }).success
    ).toBe(false)
  })
})

// micelio-cms#460: the badge, and a background apart from the media.
describe('the hero block', () => {
  it('hero takes badge and background, and full-bleed reads background', () => {
    const hero = blockOf('hero')
    const { components: own } = strapiComponents(hero)
    expect(entryOf(own, 'section.hero').badge).toEqual({
      type: 'component',
      repeatable: false,
      component: 'section.hero-badge',
    })
    expect(own['section.hero-badge']).toEqual({
      text: { type: 'string' },
      icon: { type: 'customField', customField: 'plugin::micelio.icon' },
    })
    expect(iconFieldsOf(hero)[0]).toEqual({
      path: 'badge.icon',
      declaration: { required: false, alone: false },
    })
    const file = { type: 'media', multiple: false, allowedTypes: ['images', 'videos'] }
    expect(entryOf(own, 'section.hero').background).toEqual(file)
    expect(entryOf(own, 'section.hero').media).toEqual(file)

    // Which variant reads which field: the description in the generated schema.
    const properties = blockJsonSchema(hero).properties
    expect(nonNull(properties?.media).description).toBe(
      'The image or video of the `centered` and `split` variants'
    )
    expect(nonNull(properties?.background).description).toBe(
      'The background of the `full-bleed` variant'
    )

    const schema = blockContentSchema(hero)
    const image = { url: '/uploads/a.png', mime: 'image/png' }
    const content = { variant: 'full-bleed', title: 'Welcome' }
    // A hero stored before `background` has only `media`: it stays valid.
    for (const fields of [{ background: image }, { media: image }, {}]) {
      expect(schema.safeParse({ ...content, ...fields }).success).toBe(true)
    }
    expect(schema.safeParse({ ...content, background: 'a.png' }).success).toBe(false)
    const badge = { text: 'v0.7 released', icon: 'rocket' }
    expect(schema.safeParse({ ...content, badge }).success).toBe(true)
    expect(schema.safeParse({ ...content, badge: { icon: 'rocket' } }).success).toBe(true)
    expect(schema.safeParse({ ...content, badge: { ...badge, icon: 'Not A Name' } }).success).toBe(
      false
    )
  })
})

// micelio-cms#446: `gallery` absorbs `slider`, takes `items` of `shared.slide` in place of `images`
// and declares the `lightbox` island.
describe('the gallery block', () => {
  const file = { url: '/uploads/a.png', mime: 'image/png', name: 'a.png' }

  it('gallery offers the variants grid, masonry and slider and takes items', () => {
    const gallery = blockOf('gallery')
    expect(gallery.options.variant).toEqual({
      values: ['grid', 'masonry', 'slider'],
      default: 'grid',
    })
    expect(gallery.group).toBe('both')
    expect(BLOCKS.map((block) => block.id)).not.toContain('slider')
    const { components: own } = strapiComponents(gallery)
    expect(entryOf(own, 'section.gallery').items).toEqual({
      type: 'component',
      repeatable: true,
      component: 'shared.slide',
      required: true,
    })
    expect(entryOf(own, 'section.gallery').images).toBeUndefined()
    expect(entryOf(own, 'shared.slide').file).toMatchObject({ type: 'media', required: true })
    expect(Object.keys(entryOf(own, 'shared.slide')).sort()).toEqual([
      'caption',
      'credit',
      'file',
      'itemId',
    ])

    const schema = blockContentSchema(gallery)
    const content = {
      variant: 'slider',
      items: [{ file, caption: 'A caption', credit: { kind: 'photo', license: 'cc0' } }],
    }
    expect(schema.safeParse(content).success).toBe(true)
    expect(schema.safeParse({ ...content, variant: 'carousel' }).success).toBe(false)
    expect(schema.safeParse({ variant: 'grid', images: [file] }).success).toBe(false)
    expect(schema.safeParse({ ...content, items: [{ caption: 'No file' }] }).success).toBe(false)
  })

  it('gallery declares the lightbox island with its budget key and the link to the file as its alternative', () => {
    const gallery = blockOf('gallery')
    expect(gallery.cost).toEqual({
      css: 1970,
      js: 3888,
      island: {
        id: 'lightbox',
        budget: 'lightbox',
        js: 1567,
        kind: 'media',
        loadKb: 1.5,
        alternative: ['items'],
      },
    })
    // Small enough to load when it scrolls into view, never on a click.
    expect(triggerOf(gallery.cost.island?.loadKb ?? 0)).toBe('view')
    // The alternative is the items, each with its required file: the link to the image file.
    expect(
      entryOf(entryOf(strapiComponents(gallery).components, 'shared.slide'), 'file').required
    ).toBe(true)
    expect(gallery.static).toContain('link to its file')
    expect(findMissingAlternatives([{ __component: 'section.gallery', items: [] }])).toEqual([
      { block: 'gallery', position: 0, fields: ['items'] },
    ])
    expect(
      findMissingAlternatives([{ __component: 'section.gallery', items: [{ file }] }])
    ).toEqual([])
  })
})

// The link's icon is the first of the four step-1 fields (micelio-cms#462); the others land with
// their block's line of the plan, so these cases build an entry of their own (ADR-0021, section 1).
describe('an icon field', () => {
  it('an icon field maps to the micelio.icon custom field and is optional unless declared required', () => {
    const entry = iconBlock({
      itemId: string(),
      icon: icon({ required: false }),
      title: string({ required: true }),
    })
    const item = entryOf(strapiComponents(entry).components, 'section.icon-item')
    expect(item.icon).toEqual({ type: 'customField', customField: 'plugin::micelio.icon' })
    const schema = blockContentSchema(entry)
    const content = { variant: 'grid', items: [{ title: 'Fast' }] }
    expect(schema.safeParse(content).success).toBe(true)
    expect(schema.safeParse({ ...content, items: [{ title: 'Fast', icon: null }] }).success).toBe(
      true
    )
    expect(
      schema.safeParse({ ...content, items: [{ title: 'Fast', icon: 'map-pin' }] }).success
    ).toBe(true)
    expect(
      schema.safeParse({ ...content, items: [{ title: 'Fast', icon: '/uploads/a.svg' }] }).success
    ).toBe(false)

    const required = iconBlock({ icon: icon({ required: true }), title: string() })
    expect(entryOf(strapiComponents(required).components, 'section.icon-item').icon).toEqual({
      type: 'customField',
      customField: 'plugin::micelio.icon',
      required: true,
    })
    expect(
      blockContentSchema(required).safeParse({ variant: 'grid', items: [{ title: 'Fast' }] })
        .success
    ).toBe(false)
    expect(iconFieldsOf(required)).toEqual([
      { path: 'items[].icon', declaration: { required: true, alone: false } },
    ])
  })

  it('an icon that stands alone requires a label in the schema', () => {
    const alone = iconBlock({
      url: string({ required: true }),
      ...iconFields({ required: false, alone: true }),
    })
    const item = nonNull(blockJsonSchema(alone).properties?.items).items
    expect(item?.required).toContain('label')
    expect(item?.properties?.icon?.anyOf?.[0]?.[ICON_KEYWORD]).toEqual({
      required: false,
      alone: true,
    })
    expect(entryOf(strapiComponents(alone).components, 'section.icon-item').label).toEqual({
      type: 'string',
      required: true,
    })
    const schema = blockContentSchema(alone)
    const content = {
      variant: 'grid',
      items: [{ url: '/a', icon: 'brand-mastodon', label: 'Mastodon' }],
    }
    expect(schema.safeParse(content).success).toBe(true)
    expect(
      schema.safeParse({ ...content, items: [{ url: '/a', icon: 'brand-mastodon' }] }).success
    ).toBe(false)
    expect(iconIssues(alone)).toEqual([])

    // Decorative, beside text: no label is asked.
    const decorative = iconBlock({
      title: string({ required: true }),
      ...iconFields({ required: false }),
    })
    expect(Object.keys(decorative.schema.fields.shape)).not.toContain('label')
    expect(iconIssues(decorative)).toEqual([])

    // A part that makes the label of an icon that stands alone optional breaks the rule.
    const unnamed = iconBlock({ icon: icon({ required: false, alone: true }), label: string() })
    expect(iconIssues(unnamed)).toEqual([
      'icon-grid: the icon items[].icon stands alone and needs a required label beside it',
    ])
  })

  it('the generated schema describes an icon field with its iconStyle option', () => {
    const schema = blockJsonSchema(iconBlock({ title: text(), ...iconFields({ required: false }) }))
    expect(nonNull(schema.properties?.iconStyle)).toMatchObject({
      type: 'string',
      enum: ['outline', 'filled'],
      default: 'outline',
    })
    expect(schema.required ?? []).not.toContain('iconStyle')
    const field = nonNull(nonNull(schema.properties?.items).items?.properties?.icon)
    expect(field).toMatchObject({
      type: 'string',
      pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
      'x-strapi': { type: 'customField', customField: 'plugin::micelio.icon' },
      [ICON_KEYWORD]: { required: false, alone: false },
    })
    expect(field?.description).toContain('iconStyle')
  })

  it('a block with an icon field offers iconStyle and declares cost.icons, and no other block does', () => {
    for (const block of BLOCKS) expect(iconIssues(block), block.id).toEqual([])
    const fields = { title: string(), ...iconFields({ required: false }) }
    const withoutStyle = iconBlock(fields)
    delete withoutStyle.options.iconStyle
    expect(iconIssues(withoutStyle)).toEqual([
      'icon-grid: a block with an icon field offers iconStyle',
    ])
    const plain = iconBlock({ title: string() })
    expect(iconIssues(plain)).toEqual([
      'icon-grid: iconStyle is offered with no icon field',
      'icon-grid: cost.icons is declared with no icon field',
    ])
    const withoutCost = iconBlock(fields)
    delete withoutCost.cost.icons
    expect(iconIssues(withoutCost)).toEqual([
      'icon-grid: a block with an icon field declares cost.icons',
    ])
  })
})

describe('the cost of a block', () => {
  it("a block's cost total adds the bytes of its icons' sprite entries to its CSS and JS", () => {
    const withIcons = iconBlock({ title: string(), ...iconFields({ required: false }) })
    expect(costBytes(withIcons.cost)).toBe(1 + 1 + 97)
    for (const block of BLOCKS) {
      expect(costBytes(block.cost), block.id).toBe(
        block.cost.css + block.cost.js + (block.cost.icons ?? 0)
      )
    }
  })

  it('a block declares one sprite entry per icon it can hold, pricing two per plan, media-showcase its link and one bullet, and feature-grid those of one item', () => {
    const icons = BLOCKS.filter((block) => block.cost.icons !== undefined)
    expect(Object.fromEntries(icons.map((block) => [block.id, block.cost.icons]))).toEqual({
      hero: 3 * 97,
      // Per item: its icon, its link's and one badge's.
      'feature-grid': 3 * 97,
      // Its link's and one bullet's.
      'media-showcase': 2 * 97,
      // Per plan: its link's and one feature's.
      pricing: 2 * 97,
      cta: 2 * 97,
      // Its own, chosen or the default of its kind.
      callout: 97,
      // Per step.
      steps: 97,
      // Per tab.
      tabs: 97,
    })
  })

  it('the measured blocks declare the CSS and JavaScript of their row in docs/performance.md', () => {
    const measured = [
      'hero',
      'media-showcase',
      'cta',
      'pricing',
      'post-list',
      'code',
      'newsletter',
      'gallery',
    ]
    expect(
      Object.fromEntries(
        measured.map((id) => [id, [blockOf(id).cost.css, blockOf(id).cost.js]] as const)
      )
    ).toEqual({
      hero: [737, 1580],
      'media-showcase': [214, 1398],
      cta: [483, 931],
      pricing: [805, 1297],
      'post-list': [375, 790],
      code: [1240, 867],
      newsletter: [814, 1593],
      gallery: [1970, 3888],
    })
  })

  it('reusable declares the most a page section without an island adds', () => {
    const sections = BLOCKS.filter(
      (block) => block.group === 'section' && !block.cost.island && block.id !== 'reusable'
    )
    const { css, js } = blockOf('reusable').cost
    expect({ css, js }).toEqual({
      css: Math.max(...sections.map((block) => block.cost.css)),
      js: Math.max(...sections.map((block) => block.cost.js)),
    })
  })
})

// ADR-0021, section 7: a logo's image already is the brand's own mark, so a second upload is not offered.
describe('the logo part', () => {
  it('logo offers image and no customIcon', () => {
    const attributes = entryOf(strapiComponents(blockOf('logo-cloud')).components, 'section.logo')
    expect(Object.keys(attributes)).toEqual(['itemId', 'image', 'name', 'url'])
    expect(attributes.image).toMatchObject({ type: 'media', allowedTypes: ['images'] })
  })
})

// micelio-cms#461: a feature takes its icon by name, a link and badges.
describe('the feature-grid block', () => {
  const file = { url: '/uploads/mark.svg', mime: 'image/svg+xml' }
  const grid = (item: Record<string, unknown>) => ({
    variant: 'numbered',
    iconStyle: 'filled',
    items: [{ title: 'Fast', ...item }, { title: 'Small' }, { title: 'Yours' }],
  })
  const accepts = (item: Record<string, unknown>) =>
    blockContentSchema(blockOf('feature-grid')).safeParse(grid(item)).success

  it('feature-item offers icon but never customIcon, and a badge offers icon or customIcon, not both', () => {
    const { components: own } = strapiComponents(blockOf('feature-grid'))
    const item = entryOf(own, 'section.feature-item')
    const icon = { type: 'customField', customField: 'plugin::micelio.icon' }
    expect(item.icon).toEqual(icon)
    expect(item).not.toHaveProperty('customIcon')
    const badge = entryOf(own, 'shared.badge')
    expect(badge.icon).toEqual(icon)
    expect(badge.customIcon).toEqual({ type: 'media', multiple: false, allowedTypes: ['images'] })

    // No icon is required, and an empty one is `null`.
    for (const fields of [
      {},
      { icon: 'rocket' },
      { badges: [{ label: 'Nuxt' }] },
      { badges: [{ label: 'Nuxt', icon: 'leaf', customIcon: null }] },
      { badges: [{ label: 'Nuxt', icon: null, customIcon: file }] },
    ]) {
      expect(accepts(fields), JSON.stringify(fields)).toBe(true)
    }
    expect(accepts({ icon: file })).toBe(false)
    expect(accepts({ badges: [{ label: 'Nuxt', icon: 'leaf', customIcon: file }] })).toBe(false)

    // The generated schema says it too: `not` both, each with a value.
    const items = nonNull(blockJsonSchema(blockOf('feature-grid')).properties?.items).items
    expect(nonNull(items?.properties?.badges).items?.not).toEqual({
      required: ['icon', 'customIcon'],
      properties: { icon: { type: 'string' }, customIcon: { type: 'object' } },
    })
  })

  it('a feature takes a link and badges, each badge with a required label and an optional address', () => {
    expect(iconFieldsOf(blockOf('feature-grid')).map(({ path }) => path)).toEqual([
      'items[].icon',
      'items[].link.icon',
      'items[].badges[].icon',
    ])
    const link = { label: 'Read more', url: '/docs' }
    expect(accepts({ link, badges: [{ label: 'Nuxt', url: 'https://example.com' }] })).toBe(true)
    expect(accepts({ link: { url: '/docs' } })).toBe(false)
    expect(accepts({ badges: [{ url: '/docs' }] })).toBe(false)
    expect(accepts({ badges: [{ label: 'Nuxt', url: 'javascript:x' }] })).toBe(false)
  })
})

// micelio-cms#463: a media showcase takes an eyebrow and a list of points.
describe('the media-showcase block', () => {
  const accepts = (content: Record<string, unknown>) =>
    blockContentSchema(blockOf('media-showcase')).safeParse({
      variant: 'left',
      media: { url: '/uploads/a.png', mime: 'image/png' },
      ...content,
    }).success

  it('takes an eyebrow and bullets, each with an optional decorative icon, and no anchor', () => {
    const { components: own } = strapiComponents(blockOf('media-showcase'))
    const fields = Object.keys(blockOf('media-showcase').schema.fields.shape)
    expect(fields).toEqual([
      'blockId',
      'eyebrow',
      'title',
      'text',
      'bullets',
      'media',
      'link',
      'group',
    ])
    expect(Object.keys(entryOf(own, 'section.media-bullet'))).toEqual(['itemId', 'text', 'icon'])
    expect(iconFieldsOf(blockOf('media-showcase'))).toEqual([
      { path: 'bullets[].icon', declaration: { required: false, alone: false } },
      { path: 'link.icon', declaration: { required: false, alone: false } },
    ])
  })

  it('stays valid without the new fields, and asks each bullet for its text', () => {
    for (const content of [
      {},
      { eyebrow: null, bullets: null },
      { bullets: [] },
      { eyebrow: 'Why', bullets: [{ text: 'Fast' }, { text: 'Yours', icon: 'lock' }] },
    ]) {
      expect(accepts(content), JSON.stringify(content)).toBe(true)
    }
    for (const bullet of [
      {},
      { icon: 'lock' },
      { text: null },
      { text: 'Fast', icon: 'No name' },
    ]) {
      expect(accepts({ bullets: [bullet] }), JSON.stringify(bullet)).toBe(false)
    }
  })
})

// micelio-cms#470: a call to action takes an illustration.
describe('the cta block', () => {
  const image = { url: '/uploads/a.png', mime: 'image/png' }
  const accepts = (content: Record<string, unknown>) =>
    blockContentSchema(blockOf('cta')).safeParse({ variant: 'banner', title: 'Join', ...content })
      .success

  it('the cta offers an optional media of one image', () => {
    const own = entryOf(strapiComponents(blockOf('cta')).components, 'section.cta')
    expect(own.media).toEqual({ type: 'media', multiple: false, allowedTypes: ['images'] })
    for (const content of [{}, { media: null }, { media: image }]) {
      expect(accepts(content), JSON.stringify(content)).toBe(true)
    }
    expect(accepts({ media: [image] })).toBe(false)
  })
})

// micelio-cms#464: a note, a tip or a warning that stands out from the text.
describe('the callout block', () => {
  const callout = () => blockOf('callout')
  const accepts = (content: Record<string, unknown>) =>
    blockContentSchema(callout()).safeParse({ kind: 'note', body: 'Text', ...content }).success

  it('is allowed in both zones and offers kind as its variant, with width and iconStyle', () => {
    expect(callout().group).toBe('both')
    expect(optionsOf(callout())).toEqual([
      ['kind', { values: ['note', 'tip', 'warning', 'danger'], default: 'note', storedAs: 'kind' }],
      ['width', { values: ['prose', 'wide', 'full'], default: 'prose' }],
      ['iconStyle', { values: ['outline', 'filled'], default: 'outline' }],
    ])
    const { properties, required } = blockJsonSchema(callout())
    expect(Object.keys(properties ?? {})).not.toContain('variant')
    expect(required?.toSorted()).toEqual(['body', 'kind'])
  })

  it('takes an optional title and icon, and requires its kind and body', () => {
    for (const content of [{}, { title: null, icon: null }, { title: 'Mind', icon: 'map-pin' }]) {
      expect(accepts(content), JSON.stringify(content)).toBe(true)
    }
    for (const content of [{ kind: 'info' }, { kind: null }, { body: null }]) {
      expect(accepts(content), JSON.stringify(content)).toBe(false)
    }
  })

  it('declares a core default icon for each kind, a name of the catalogue', () => {
    const [field, ...others] = iconFieldsOf(callout())
    expect(others).toEqual([])
    expect(field?.path).toBe('icon')
    expect(field?.declaration).toMatchObject({ required: false, alone: false })
    const defaults = field?.declaration.defaults ?? {}
    expect(Object.keys(defaults)).toEqual(callout().options.variant?.values)
    for (const name of Object.values(defaults)) {
      expect(resolveIconName(name), name).toBe(name)
      // The names that must have a Spanish label.
      expect(DEFAULT_NAMES).toContain(name)
    }
  })
})

// micelio-cms#466: an ordered list of steps, sometimes dated: a procedure or a project's history.
describe('the steps block', () => {
  const steps = () => blockOf('steps')
  const accepts = (step: Record<string, unknown>, content: Record<string, unknown> = {}) =>
    blockContentSchema(steps()).safeParse({
      variant: 'timeline',
      items: [{ title: 'Install', text: 'Run it.', ...step }],
      ...content,
    }).success

  it('is allowed in both zones and offers numbered and timeline, with iconStyle', () => {
    expect(steps().group).toBe('both')
    expect(optionsOf(steps())).toEqual([
      ['variant', { values: ['numbered', 'timeline'], default: 'numbered' }],
      ['iconStyle', { values: ['outline', 'filled'], default: 'outline' }],
    ])
    expect(iconFieldsOf(steps())).toEqual([
      { path: 'items[].icon', declaration: { required: false, alone: false } },
    ])
  })

  it('asks for at least one step, each with a title and a text', () => {
    expect(accepts({})).toBe(true)
    expect(accepts({ icon: null, date: null })).toBe(true)
    expect(accepts({ title: null })).toBe(false)
    expect(accepts({ text: null })).toBe(false)
    expect(accepts({}, { items: [] })).toBe(false)
    expect(accepts({}, { items: null })).toBe(false)
  })

  it("takes a step's date as a calendar day, in both variants", () => {
    for (const variant of ['numbered', 'timeline']) {
      expect(accepts({ date: '2024-02-29' }, { variant })).toBe(true)
    }
    for (const date of ['2023-02-29', '2024-02-29T00:00:00.000Z', '29/02/2024', '', 2024]) {
      expect(accepts({ date }), String(date)).toBe(false)
    }
    const items = nonNull(blockJsonSchema(steps()).properties?.items).items
    expect(nonNull(items?.properties?.date)).toMatchObject({
      type: 'string',
      format: 'date',
      [STRAPI_KEYWORD]: { type: 'date' },
    })
  })
})

// micelio-cms#465: one panel per platform or language, with an island for the row of tabs.
describe('the tabs block', () => {
  const tabs = () => blockOf('tabs')
  const accepts = (tab: Record<string, unknown>, content: Record<string, unknown> = {}) =>
    blockContentSchema(tabs()).safeParse({
      variant: 'pills',
      items: [{ label: 'Linux', body: 'Run `npm ci`.', ...tab }],
      ...content,
    }).success

  it('is allowed in both zones and offers tabs and pills, with iconStyle', () => {
    expect(tabs().group).toBe('both')
    expect(optionsOf(tabs())).toEqual([
      ['variant', { values: ['tabs', 'pills'], default: 'tabs' }],
      ['iconStyle', { values: ['outline', 'filled'], default: 'outline' }],
    ])
    expect(iconFieldsOf(tabs())).toEqual([
      { path: 'items[].icon', declaration: { required: false, alone: false } },
    ])
  })

  it('asks for at least one tab, each with a label and a body', () => {
    expect(accepts({})).toBe(true)
    expect(accepts({ icon: 'map-pin' })).toBe(true)
    expect(accepts({ icon: null })).toBe(true)
    expect(accepts({ label: null })).toBe(false)
    expect(accepts({ body: null })).toBe(false)
    expect(accepts({}, { items: [] })).toBe(false)
    expect(accepts({}, { items: null })).toBe(false)
  })

  it('declares the tabs island with its budget key and the panels as its alternative', () => {
    expect(tabs().cost.island).toMatchObject({ id: 'tabs', budget: 'tabs', alternative: ['items'] })
    expect(triggerOf(tabs().cost.island?.loadKb ?? 0)).toBe('view')
  })
})

// micelio-cms#456: a table of contents that stores no list.
describe('the toc block', () => {
  const toc = () => blockOf('toc')
  const accepts = (content: Record<string, unknown>) =>
    blockContentSchema(toc()).safeParse(content).success

  it('is allowed in both zones and offers density alone, with no island', () => {
    expect(toc().group).toBe('both')
    expect(optionsOf(toc())).toEqual([
      ['density', { values: ['comfortable', 'compact'], default: 'comfortable' }],
    ])
    expect(toc().cost.island).toBeNull()
  })

  it('stores an optional title and a depth of 2 or 3, 3 by default, and no list', () => {
    expect(strapiComponents(toc()).components).toEqual({
      'shared.toc': {
        blockId: { type: 'string' },
        title: { type: 'string' },
        depth: { type: 'integer', min: 2, max: 3, default: 3, required: true },
        density: { type: 'enumeration', enum: ['comfortable', 'compact'], default: 'comfortable' },
      },
    })
    expect(accepts({ depth: 2 })).toBe(true)
    expect(accepts({ depth: 3, title: null, density: 'compact' })).toBe(true)
    for (const depth of [1, 4, 2.5, '2', null])
      expect(accepts({ depth }), String(depth)).toBe(false)
  })
})

// micelio-cms#457: options side by side, the meaning of each cell in text.
describe('the comparison block', () => {
  const comparison = () => blockOf('comparison')
  const accepts = (cell: Record<string, unknown>, content: Record<string, unknown> = {}) =>
    blockContentSchema(comparison()).safeParse({
      variant: 'cards',
      columns: [{ label: 'Self-hosted', highlighted: true }],
      rows: [{ feature: 'Backups', cells: [cell] }],
      ...content,
    }).success

  it('is allowed in both zones and offers table and cards, with width and no island', () => {
    expect(comparison().group).toBe('both')
    expect(optionsOf(comparison())).toEqual([
      ['variant', { values: ['table', 'cards'], default: 'table' }],
      ['width', { values: ['prose', 'wide', 'full'], default: 'prose' }],
    ])
    expect(comparison().cost.island).toBeNull()
    expect(iconFieldsOf(comparison())).toEqual([])
  })

  it('asks for a column and a row, each with its name, and for the value of each cell', () => {
    for (const value of ['yes', 'no', 'partial']) expect(accepts({ value }), value).toBe(true)
    expect(accepts({ value: 'text', text: 'From 10 users' })).toBe(true)
    for (const value of ['maybe', true, null]) expect(accepts({ value }), String(value)).toBe(false)
    const row = { feature: 'Backups', cells: [{ value: 'yes' }] }
    expect(accepts({}, { rows: [row] })).toBe(true)
    for (const content of [
      { columns: [] },
      { columns: [{ label: null }] },
      { rows: [] },
      { rows: [{ ...row, feature: null }] },
      { rows: [{ ...row, cells: [] }] },
    ]) {
      expect(accepts({ value: 'yes' }, content), JSON.stringify(content)).toBe(false)
    }
  })
})

// micelio-cms#450: release notes, one entry per version.
describe('the changelog block', () => {
  const changelog = () => blockOf('changelog')
  const accepts = (entry: Record<string, unknown>) =>
    blockContentSchema(changelog()).safeParse({ entries: [entry] }).success

  it('is allowed in both zones and offers density and width, with no variant and no island', () => {
    expect(changelog().group).toBe('both')
    expect(optionsOf(changelog())).toEqual([
      ['width', { values: ['prose', 'wide', 'full'], default: 'prose' }],
      ['density', { values: ['comfortable', 'compact'], default: 'comfortable' }],
    ])
    expect(changelog().cost.island).toBeNull()
  })

  it('asks for an entry with its version and its day, and takes only the five tags', () => {
    const entry = { version: '1.0.0', date: '2026-03-02' }
    expect(accepts(entry)).toBe(true)
    expect(accepts({ ...entry, title: null, body: null, tags: [] })).toBe(true)
    const tags = ['added', 'changed', 'fixed', 'removed', 'security'].map((value) => ({ value }))
    expect(accepts({ ...entry, title: 'First', body: 'It **works**.', tags })).toBe(true)
    expect(blockContentSchema(changelog()).safeParse({ entries: [] }).success).toBe(false)
    for (const fields of [
      { version: null },
      { date: null },
      { date: 'last May' },
      { tags: [{ value: 'deprecated' }] },
      { tags: [{}] },
    ]) {
      expect(accepts({ ...entry, ...fields }), JSON.stringify(fields)).toBe(false)
    }
  })
})

// micelio-cms#459: `quote` takes the field set of a testimonial in place of `title` and `body`.
describe('the quote block', () => {
  it('quote and testimonial name their text field quote, with author, role and sourceUrl', () => {
    const quote = entryOf(strapiComponents(blockOf('quote')).components, 'shared.quote')
    const testimonial = entryOf(
      strapiComponents(blockOf('testimonials')).components,
      'section.testimonial'
    )
    for (const name of ['quote', 'author', 'role', 'sourceUrl']) {
      // A testimonial requires its text and author; a quote stored before the fields has neither.
      expect({ ...entryOf(quote, name), required: true }, name).toEqual({
        ...entryOf(testimonial, name),
        required: true,
      })
      expect(entryOf(quote, name), name).not.toHaveProperty('required')
    }
    expect(quote.quote).toEqual({ type: 'text' })
    // `title` and `body` are gone, and the block keeps its two options.
    const fields = ['blockId', 'quote', 'author', 'role', 'sourceUrl']
    expect(Object.keys(quote)).toEqual([...fields, 'width', 'align'])
    expect(Object.keys(blockOf('quote').options)).toEqual(['width', 'align'])
  })

  it('takes an http or https source, and no field is required', () => {
    const accepts = (content: Record<string, unknown>) =>
      blockContentSchema(blockOf('quote')).safeParse(content).success
    const quote = { quote: 'It works', author: 'Ana', role: 'Editor' }
    expect(accepts({ ...quote, sourceUrl: 'https://example.com/talk' })).toBe(true)
    expect(accepts({ quote: null, author: null, role: null, sourceUrl: null })).toBe(true)
    expect(accepts({})).toBe(true)
    for (const sourceUrl of ['javascript:x', '/talk', 'example.com']) {
      expect(accepts({ ...quote, sourceUrl }), sourceUrl).toBe(false)
    }
  })
})

// micelio-cms#469: a plan lists its features and has a price per period, in place of `features`,
// `price` and `period`, and the block declares the `pricing-toggle` island.
describe('the pricing block', () => {
  const accepts = (plan: Record<string, unknown>) =>
    blockContentSchema(blockOf('pricing')).safeParse({
      variant: 'cards',
      plans: [{ name: 'Team', ...plan }],
    }).success

  it('a plan takes featureItems, prices, currency, priceNote and highlightLabel, and no features, price or period', () => {
    const { components: own } = strapiComponents(blockOf('pricing'))
    const plan = entryOf(own, 'section.plan')
    expect(Object.keys(plan)).toEqual([
      'itemId',
      'name',
      'link',
      'recommended',
      'featureItems',
      'prices',
      'currency',
      'priceNote',
      'highlightLabel',
    ])
    // No currency is a default, and none is required.
    expect(plan.currency).not.toHaveProperty('default')
    expect(plan.currency).not.toHaveProperty('required')
    expect(entryOf(own, 'section.plan-feature').included).toEqual({
      type: 'boolean',
      default: true,
    })
  })

  it('checks the text of a feature, the period and amount of a price and the form of a currency', () => {
    const month = { period: 'month', amount: '10' }
    for (const plan of [
      {},
      { featureItems: [{ text: 'Backups' }, { text: 'SSO', included: false, icon: 'lock' }] },
      { prices: [month, { period: 'year', amount: '100' }, { period: 'once', amount: 'Free' }] },
      { prices: [month], currency: 'COP', priceNote: 'from', highlightLabel: 'Most chosen' },
      { featureItems: null, prices: null, currency: null, priceNote: null, highlightLabel: null },
    ]) {
      expect(accepts(plan), JSON.stringify(plan)).toBe(true)
    }
    for (const plan of [
      { featureItems: [{ included: true }] },
      { prices: [{ period: 'week', amount: '10' }] },
      { prices: [{ period: 'month' }] },
      { prices: [{ amount: '10' }] },
      { currency: 'cop' },
      { currency: '$' },
    ]) {
      expect(accepts(plan), JSON.stringify(plan)).toBe(false)
    }
  })

  it('declares the pricing-toggle island with its budget key and the plans as its alternative', () => {
    const pricing = blockOf('pricing')
    expect(pricing.cost.island).toMatchObject({ id: 'pricing-toggle', budget: 'pricing-toggle' })
    // Small enough to load when it scrolls into view, never on a click.
    expect(triggerOf(pricing.cost.island?.loadKb ?? 0)).toBe('view')
    expect(pricing.static).toContain('all its prices, each labelled by its period')
    const block = { __component: 'section.pricing' }
    expect(findMissingAlternatives([{ ...block, plans: [] }])).toEqual([
      { block: 'pricing', position: 0, fields: ['plans'] },
    ])
    expect(findMissingAlternatives([{ ...block, plans: [{ name: 'Team' }] }])).toEqual([])
  })
})

// micelio-cms#462: a call to action gains an icon, its position, external and download.
describe('the link part', () => {
  const hero = (link: Record<string, unknown>) => ({
    variant: 'centered',
    title: 'Welcome',
    primaryLink: link,
  })

  it('has an optional decorative icon, iconPosition (start, end, only; default start), external and download', () => {
    const attributes = entryOf(strapiComponents(blockOf('hero')).components, 'section.link')
    expect(normalized(attributes)).toEqual(
      normalized(entryOf(components, 'section.link').attributes)
    )
    expect(attributes.icon).toEqual({ type: 'customField', customField: 'plugin::micelio.icon' })
    expect(attributes.iconPosition).toEqual({
      type: 'enumeration',
      enum: ['start', 'end', 'only'],
      default: 'start',
    })
    expect(attributes.external).toEqual({ type: 'boolean' })
    expect(attributes.download).toEqual({ type: 'boolean' })
    expect(iconFieldsOf(blockOf('cta'))).toEqual([
      { path: 'primaryLink.icon', declaration: { required: false, alone: false } },
      { path: 'secondaryLink.icon', declaration: { required: false, alone: false } },
    ])
    expect(iconFieldsOf(blockOf('pricing'))).toEqual([
      { path: 'plans[].link.icon', declaration: { required: false, alone: false } },
      { path: 'plans[].featureItems[].icon', declaration: { required: false, alone: false } },
    ])
  })

  it('with iconPosition only the label stays required, as the accessible name', () => {
    const schema = blockContentSchema(blockOf('hero'))
    const only = { label: 'Download the report', url: '/report.pdf', icon: 'download' }
    expect(schema.safeParse(hero({ ...only, iconPosition: 'only' })).success).toBe(true)
    const unnamed = { url: only.url, icon: only.icon, iconPosition: 'only' }
    expect(schema.safeParse(hero(unnamed)).success).toBe(false)
    expect(entryOf(strapiComponents(blockOf('hero')).components, 'section.link').label).toEqual({
      type: 'string',
      required: true,
    })
    expect(schema.safeParse(hero({ ...only, iconPosition: 'top' })).success).toBe(false)
  })

  it('a link without the new fields is valid as before, and null reads as unset', () => {
    const schema = blockContentSchema(blockOf('hero'))
    expect(schema.safeParse(hero({ label: 'Start', url: '/start' })).success).toBe(true)
    expect(
      schema.safeParse(
        hero({
          label: 'Start',
          url: '/start',
          icon: null,
          iconPosition: null,
          external: null,
          download: null,
        })
      ).success
    ).toBe(true)
    expect(
      schema.safeParse(
        hero({ label: 'Docs', url: 'https://example.com/docs', external: true, download: false })
      ).success
    ).toBe(true)
    expect(schema.safeParse(hero({ label: 'x', url: '/x', external: 'yes' })).success).toBe(false)
  })
})

// An optional field is `anyOf: [field, { type: 'null' }]`.
function nonNull(schema: JsonSchema | undefined): JsonSchema {
  return schema?.anyOf?.find((option) => option.type !== 'null') ?? schema ?? {}
}

// An entry with one repeatable part, `section.icon-item`, of the given fields: test data, never a
// block of the catalogue.
function iconBlock(fields: Parameters<typeof part>[1]): Block {
  return {
    id: 'icon-grid',
    group: 'section',
    category: 'structure',
    schema: part('section.icon-grid', {
      items: component(part('section.icon-item', fields), { repeatable: true }),
    }),
    options: {
      variant: { values: ['grid', 'list'], default: 'grid' },
      iconStyle: { values: OPTIONS.iconStyle.values, default: OPTIONS.iconStyle.default },
    },
    cost: { css: 1, js: 1, island: null, icons: 97 },
    static: 'Itself.',
  }
}

// The options of the vocabulary (contract/options.ts) are new in the catalogue: the components of
// micelio-cms v0.4.0 (the base of the fixture) have only `variant`, and micelio-cms adds the rest in its own change (standard,
// section 6: CMS first). test/block-options.test.ts covers them; everything else is compared as is,
// a field of the block's own that has a name of the vocabulary (`table`'s `columns`) included.
function withoutVocabulary(
  components: Record<string, StrapiAttributes>,
  uid: string
): Record<string, StrapiAttributes> {
  const names = new Set<string>(OPTION_NAMES)
  return {
    ...components,
    [uid]: Object.fromEntries(
      Object.entries(entryOf(components, uid)).filter(
        ([name, attribute]) => !names.has(name) || attribute.type !== 'enumeration'
      )
    ),
  }
}

function blockOf(id: string): Block {
  const block = BLOCKS.find((entry) => entry.id === id)
  if (!block) throw new Error(`no block ${id}`)
  return block
}

function pick(block: Block): { id: string; budget: string } | undefined {
  return block.cost.island
    ? { id: block.cost.island.id, budget: block.cost.island.budget }
    : undefined
}

// Strapi's defaults left out (`required: false`), and a pattern compared as a regular expression:
// JSON Schema keeps it as `RegExp#source`, which escapes `/`.
function normalized(attributes: StrapiAttributes): StrapiAttributes {
  return Object.fromEntries(
    Object.entries(attributes).map(([name, { required, regex, ...attribute }]) => [
      name,
      {
        ...attribute,
        ...(required === true && { required }),
        ...(typeof regex === 'string' && { regex: new RegExp(regex).source }),
      },
    ])
  )
}

describe('the JSON Schema of a block', () => {
  it('is refused when a field carries an annotation Strapi does not know, naming the block and the path', () => {
    const entry = iconBlock({ shape: z.string().meta({ [STRAPI_KEYWORD]: { type: 'geometry' } }) })
    expect(() => blockJsonSchema(entry)).toThrow(TypeError)
    expect(() => blockJsonSchema(entry)).toThrow(
      /block icon-grid .* properties\.items\.anyOf\.0\.items\.properties\.shape\.x-strapi/
    )
  })
})
