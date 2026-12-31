import { describe, expect, it } from 'vitest'
import { BLOCKS, blockContentSchema, optionsOf, type Block } from '../contract/blocks'
import catalogueSchema from '../contract/blocks.schema.json'
import { OPTIONS, OPTION_NAMES, valuesFor, type OptionName } from '../contract/options'
import { findBlockOptionViolation } from '../server/src/block-options/rules'
import { catalogueFingerprint, diffFingerprints } from '../server/src/utils/block-catalogue'
import { entryOf } from './element'

const featureGrid = block('feature-grid')

// The fourteen components of `page.sections`: each offers `tone` and `align`.
// `reusable` is a page section with no presentation options of its own (ADR-0022, section 1).
// The page sections, by component: `gallery` is one in both zones (micelio-cms#446).
const PAGE_SECTIONS = BLOCKS.filter(
  (entry) =>
    entry.group !== 'article' &&
    entry.schema.component.startsWith('section.') &&
    entry.id !== 'reusable'
).map((entry) => entry.id)

function block(id: string): Block {
  const found = BLOCKS.find((entry) => entry.id === id)
  if (!found) throw new Error(`no block ${id}`)
  return found
}

describe('the options vocabulary', () => {
  it('has the eleven names, and no others', () => {
    expect([...OPTION_NAMES]).toEqual([
      'layout',
      'width',
      'columns',
      'density',
      'align',
      'tone',
      'ratio',
      'height',
      'iconStyle',
      'iconPosition',
      'treatment',
    ])
  })

  it('has the values of the artboard, in its order, with the pressed one as the default', () => {
    expect(
      Object.fromEntries(Object.entries(OPTIONS).map(([name, o]) => [name, [o.values, o.default]]))
    ).toEqual({
      layout: [['centered', 'split', 'stacked'], 'centered'],
      width: [['prose', 'wide', 'full'], 'prose'],
      columns: [['2', '3', '4', '6'], '3'],
      density: [['comfortable', 'compact'], 'comfortable'],
      align: [['start', 'center'], 'start'],
      tone: [['default', 'raised', 'accent'], 'default'],
      ratio: [['16:9', '4:3', '1:1', 'auto'], '16:9'],
      height: [['s', 'm', 'l', 'full'], 'm'],
      iconStyle: [['outline', 'filled'], 'outline'],
      iconPosition: [['start', 'end', 'only'], 'start'],
      treatment: [['original', 'monochrome'], 'original'],
    })
  })

  it('the vocabulary has iconStyle with outline and filled, default outline', () => {
    expect(OPTIONS.iconStyle.values).toEqual(['outline', 'filled'])
    expect(OPTIONS.iconStyle.default).toBe('outline')
  })

  it('the vocabulary has iconPosition with start, end and only, default start', () => {
    expect(OPTIONS.iconPosition.values).toEqual(['start', 'end', 'only'])
    expect(OPTIONS.iconPosition.default).toBe('start')
  })

  it('the vocabulary has treatment with original and monochrome, default original', () => {
    expect(OPTIONS.treatment.values).toEqual(['original', 'monochrome'])
    expect(OPTIONS.treatment.default).toBe('original')
  })

  // Through the icon of their links (micelio-cms#462) and of the features (micelio-cms#461); a
  // callout and the items of steps and tabs have their own (micelio-cms#464, micelio-cms#466,
  // micelio-cms#465).
  it('hero, feature-grid, media-showcase, cta, pricing, callout, steps and tabs offer iconStyle, and no other block', () => {
    expect(BLOCKS.filter((entry) => entry.options.iconStyle).map((entry) => entry.id)).toEqual([
      'hero',
      'feature-grid',
      'media-showcase',
      'pricing',
      'cta',
      'callout',
      'steps',
      'tabs',
    ])
  })

  // A field of the `section.link` part, never an option of a block.
  it('no block offers iconPosition', () => {
    expect(BLOCKS.filter((entry) => entry.options.iconPosition)).toEqual([])
  })

  it.each(Object.entries(OPTIONS))('%s is a closed set holding its default', (_, option) => {
    expect(new Set(option.values).size).toBe(option.values.length)
    expect(option.values).toContain(option.default)
  })

  it('has no align: end', () => {
    expect(OPTIONS.align.values).not.toContain('end')
  })

  it('withholds width: full from articles only', () => {
    expect(valuesFor('width', { id: 'gallery', group: 'section' })).toContain('full')
    expect(valuesFor('width', { id: 'media', group: 'article' })).toEqual(['prose', 'wide'])
  })

  it('withholds columns: 6 from every block but logo-cloud', () => {
    expect(valuesFor('columns', { id: 'logo-cloud', group: 'section' })).toContain('6')
    expect(valuesFor('columns', { id: 'feature-grid', group: 'section' })).toEqual(['2', '3', '4'])
  })
})

describe('the options of the catalogue', () => {
  it.each(BLOCKS.map((entry) => [entry.id, entry] as const))(
    '%s exposes only options of the vocabulary, with its default',
    (_, entry) => {
      for (const [name, option] of optionsOf(entry)) {
        // `variant`, or the name that stores it (`kind` of `callout`).
        if (option === entry.options.variant) continue
        const vocabulary = OPTIONS[name as OptionName]
        expect(vocabulary, `${name} is in the vocabulary`).toBeDefined()
        expect(option.default).toBe(vocabulary.default)
        expect(option.values).toContain(option.default)
        for (const value of option.values) expect(vocabulary.values).toContain(value)
      }
      expect(['variant', ...OPTION_NAMES]).toEqual(
        expect.arrayContaining(Object.keys(entry.options))
      )
    }
  )

  // The artboard's "blocks shown" for each option.
  it.each<[OptionName, string[]]>([
    ['layout', ['hero', 'cta', 'testimonials']],
    ['width', ['media', 'quote', 'gallery', 'code', 'table', 'callout', 'comparison', 'changelog']],
    ['columns', ['feature-grid', 'stats', 'pricing', 'logo-cloud', 'testimonials', 'post-list']],
    [
      'density',
      [
        'feature-grid',
        'gallery',
        'logo-cloud',
        'testimonials',
        'faq',
        'post-list',
        'table',
        'toc',
        'changelog',
      ],
    ],
    ['align', ['quote', ...PAGE_SECTIONS]],
    ['tone', PAGE_SECTIONS],
    ['ratio', ['media', 'media-showcase']],
    ['height', ['scene', 'playground', 'hero']],
    ['treatment', ['logo-cloud']],
  ])('%s is exposed by the blocks of the artboard and no others', (name, ids) => {
    expect(
      BLOCKS.filter((entry) => entry.options[name])
        .map((entry) => entry.id)
        .sort()
    ).toEqual([...ids].sort())
  })

  it('offers width: full to no article block, and to a section block that exposes width', () => {
    const articles = BLOCKS.filter((entry) => entry.group === 'article' && entry.options.width)
    expect(articles.map((entry) => entry.id)).toEqual(['quote', 'media'])
    for (const entry of articles) expect(entry.options.width?.values).not.toContain('full')
    expect(block('gallery').options.width?.values).toContain('full')
  })

  it('offers columns: 6 to logo-cloud only', () => {
    const six = BLOCKS.filter((entry) => entry.options.columns?.values.includes('6'))
    expect(six.map((entry) => entry.id)).toEqual(['logo-cloud'])
  })

  it('lists each option of each block in the generated schema, with its default', () => {
    interface Property {
      enum?: string[]
      default?: string
      anyOf?: Property[]
    }
    const defs = catalogueSchema.$defs as unknown as Record<
      string,
      { properties: Record<string, Property> }
    >
    for (const entry of BLOCKS) {
      for (const [name, option] of optionsOf(entry)) {
        const declared = entryOf(entryOf(defs, entry.id).properties, name)
        // An optional field is `anyOf: [field, { type: 'null' }]`.
        const property = declared.anyOf?.find((candidate) => candidate.enum) ?? declared
        expect(property.enum, `${entry.id}.${name}`).toEqual([...option.values])
        expect(property.default).toBe(option.default)
      }
    }
  })

  it("keeps today's content valid: a block with no option set parses", () => {
    const content = { title: 'Welcome' }
    expect(
      blockContentSchema(block('hero')).safeParse({ ...content, variant: 'centered' }).success
    ).toBe(true)
  })

  it('refuses a value outside the set in the content schema', () => {
    const schema = blockContentSchema(featureGrid)
    const content = { variant: 'grid', items: [] }
    expect(schema.safeParse({ ...content, columns: '3' }).error?.issues ?? []).not.toContainEqual(
      expect.objectContaining({ path: ['columns'] })
    )
    expect(schema.safeParse({ ...content, columns: '6' }).error?.issues).toContainEqual(
      expect.objectContaining({ path: ['columns'] })
    )
  })
})

describe('findBlockOptionViolation', () => {
  it('checks the kind of a callout as its variant, and refuses a variant on it', () => {
    const callout = (extra: Record<string, unknown>) => ({
      __component: 'shared.callout',
      body: 'Text',
      ...extra,
    })
    for (const extra of [{}, { kind: null }, { kind: 'danger', iconStyle: 'filled' }]) {
      expect(findBlockOptionViolation([callout(extra)]), JSON.stringify(extra)).toBeNull()
    }
    expect(findBlockOptionViolation([callout({ kind: 'info' })])).toEqual({
      block: 'callout',
      option: 'kind',
      value: 'info',
      allowed: ['note', 'tip', 'warning', 'danger'],
    })
    expect(findBlockOptionViolation([callout({ variant: 'note' })])).toMatchObject({
      option: 'variant',
      allowed: [],
    })
  })

  const grid = (extra: Record<string, unknown>) => ({
    __component: 'section.feature-grid',
    ...extra,
  })

  it('accepts columns: 3, as a number or as stored', () => {
    expect(findBlockOptionViolation([grid({ columns: 3 })])).toBeNull()
    expect(findBlockOptionViolation([grid({ columns: '3' })])).toBeNull()
  })

  it('refuses columns: 6 and names the block, the option and the allowed values', () => {
    expect(findBlockOptionViolation([grid({ columns: 6 })])).toEqual({
      block: 'feature-grid',
      option: 'columns',
      value: 6,
      allowed: ['2', '3', '4'],
    })
  })

  it('accepts columns: 6 on logo-cloud only', () => {
    expect(findBlockOptionViolation([{ __component: 'section.logo-cloud', columns: 6 }])).toBeNull()
    expect(findBlockOptionViolation([{ __component: 'section.stats', columns: 6 }])).not.toBeNull()
  })

  it('refuses an option the block does not expose, with no allowed value', () => {
    expect(findBlockOptionViolation([grid({ ratio: '16:9' })])).toEqual({
      block: 'feature-grid',
      option: 'ratio',
      value: '16:9',
      allowed: [],
    })
  })

  it('refuses width: full on an article block and accepts it on a section block', () => {
    expect(
      findBlockOptionViolation([{ __component: 'shared.media', width: 'full' }])
    ).toMatchObject({
      block: 'media',
      option: 'width',
      allowed: ['prose', 'wide'],
    })
    expect(findBlockOptionViolation([{ __component: 'section.gallery', width: 'full' }])).toBeNull()
  })

  it('refuses tone or align on a scene of variant background', () => {
    for (const option of ['tone', 'align']) {
      const value = option === 'tone' ? 'raised' : 'center'
      for (const variant of ['background', undefined]) {
        expect(
          findBlockOptionViolation([{ __component: 'section.scene', variant, [option]: value }])
        ).toEqual({
          block: 'scene',
          option,
          value,
          allowed: [option === 'tone' ? 'default' : 'start'],
        })
      }
      expect(
        findBlockOptionViolation([
          { __component: 'section.scene', variant: 'inline', [option]: value },
        ])
      ).toBeNull()
    }
    expect(
      findBlockOptionViolation([
        { __component: 'section.scene', variant: 'background', tone: null },
      ])
    ).toBeNull()
  })

  it('accepts the defaults of tone and align on a scene of variant background', () => {
    expect(
      findBlockOptionViolation([
        { __component: 'section.scene', variant: 'background', tone: 'default', align: 'start' },
      ])
    ).toBeNull()
  })

  it('refuses align: end', () => {
    expect(findBlockOptionViolation([{ __component: 'section.cta', align: 'end' }])).toMatchObject({
      block: 'cta',
      option: 'align',
      allowed: ['start', 'center'],
    })
  })

  it("refuses a variant outside the block's set, and one on a block with none", () => {
    expect(findBlockOptionViolation([grid({ variant: 'diagonal' })])).toMatchObject({
      option: 'variant',
    })
    expect(findBlockOptionViolation([{ __component: 'shared.quote', variant: 'x' }])).toMatchObject(
      { block: 'quote', option: 'variant', allowed: [] }
    )
  })

  it('refuses a value that is not a string or a number', () => {
    expect(findBlockOptionViolation([grid({ columns: { a: 1 } })])).not.toBeNull()
    expect(findBlockOptionViolation([grid({ columns: true })])).not.toBeNull()
  })

  it('takes absent and null options as their default, and skips what is not a block', () => {
    expect(findBlockOptionViolation([grid({ columns: null, density: undefined })])).toBeNull()
    expect(
      findBlockOptionViolation([{ __component: 'host.own', columns: 99 }, null, 'x'])
    ).toBeNull()
  })

  it('takes a field of the block named like an option as content: the columns of a table', () => {
    const table = {
      __component: 'shared.table',
      columns: [{ label: 'Plan' }, { label: 'Price' }],
      rows: [{ cells: ['Basic', '1'] }],
    }
    expect(findBlockOptionViolation([table])).toBeNull()
    // A block without such a field is still refused the option it does not expose.
    expect(findBlockOptionViolation([{ __component: 'shared.code', columns: '3' }])).toMatchObject({
      block: 'code',
      option: 'columns',
    })
  })

  it('reports the first violation of the zone', () => {
    expect(
      findBlockOptionViolation([grid({ columns: '3' }), grid({ columns: 6 }), grid({ ratio: 'x' })])
    ).toMatchObject({ option: 'columns' })
  })
})

describe('the catalogue fingerprint and the options', () => {
  const current = catalogueFingerprint(BLOCKS)
  const changed = (change: (entry: Block) => Block) =>
    diffFingerprints(
      current,
      catalogueFingerprint(BLOCKS.map((entry) => (entry.id === 'hero' ? change(entry) : entry)))
    )

  it('sees a block as changed when it exposes one more option', () => {
    expect(
      changed((entry) => ({
        ...entry,
        options: {
          ...entry.options,
          density: { values: ['comfortable', 'compact'], default: 'comfortable' },
        },
      }))
    ).toEqual({ added: [], changed: ['hero'], removed: [] })
  })

  it('sees a block as changed when the vocabulary gives one of its options a new value', () => {
    expect(
      changed((entry) => ({
        ...entry,
        options: {
          ...entry.options,
          tone: {
            values: [...(entry.options.tone?.values ?? []), 'vivid'] as never,
            default: 'default',
          },
        },
      }))
    ).toEqual({ added: [], changed: ['hero'], removed: [] })
  })
})
