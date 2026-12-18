import { describe, expect, it } from 'vitest'
import { fieldsOf, isIncomplete, missingRequired } from '../admin/src/utils/builder/fields'
import {
  isLinkPart,
  linkPlaceOf,
  draftLinksOf,
  linkWarningsOf,
  matchesPattern,
  pagePathOf,
  partFieldsOf,
  partOf,
  withPartValue,
} from '../admin/src/utils/builder/parts'

// `section.link` and `shared.image-credit` as micelio-cms stores them (contract/block-parts.ts).
const URL_PATTERN = '^(https?://\\S+|mailto:\\S+|/\\S*)$'
const link = {
  uid: 'section.link',
  attributes: {
    label: { type: 'string', required: true },
    url: { type: 'string', required: true, regex: URL_PATTERN },
    icon: { type: 'customField', customField: 'plugin::micelio.icon' },
    iconPosition: { type: 'enumeration', enum: ['start', 'end', 'only'], default: 'start' },
    external: { type: 'boolean' },
    download: { type: 'boolean' },
  },
}
const credit = {
  uid: 'shared.image-credit',
  attributes: {
    kind: { type: 'enumeration', enum: ['photo', 'diagram'], default: 'photo', required: true },
    author: { type: 'string' },
    license: { type: 'enumeration', enum: ['cc0', 'other'], required: true },
  },
}

// The single parts of a block in the panel (#401).
describe('the parts of the panel', () => {
  it('offers every enumeration of a part, its booleans, the pattern of its text and its defaults', () => {
    const fields = partFieldsOf(link)
    expect(fields.text).toEqual([
      { name: 'label', multiline: false, required: true },
      { name: 'url', multiline: false, required: true, pattern: URL_PATTERN },
    ])
    expect(fields.options).toEqual([{ name: 'iconPosition', values: ['start', 'end', 'only'] }])
    expect(fields.icons).toEqual([{ name: 'icon', required: false }])
    expect(fields.toggles).toEqual([{ name: 'external' }, { name: 'download' }])
    expect(fields.defaults).toEqual({ iconPosition: 'start' })
    expect(partFieldsOf(credit).defaults).toEqual({ kind: 'photo' })
    // A part's enumeration that requires a value is marked, and counts as missing without one.
    expect(partFieldsOf(credit).options).toEqual([
      { name: 'kind', values: ['photo', 'diagram'], required: true },
      { name: 'license', values: ['cc0', 'other'], required: true },
    ])
    expect(missingRequired(partFieldsOf(credit), { kind: 'photo', author: 'Ana' })).toEqual([
      'license',
    ])
    expect(partFieldsOf(undefined)).toMatchObject({ text: [], toggles: [], defaults: {} })
  })

  it('writes nothing for an empty part until one of its fields has a value', () => {
    for (const empty of ['', null, undefined, false]) {
      expect(withPartValue(null, { iconPosition: 'start' }, 'label', empty)).toBeNull()
    }
    // A new part starts with the defaults of its enumerations.
    expect(withPartValue(null, { iconPosition: 'start' }, 'label', 'Start')).toEqual({
      iconPosition: 'start',
      label: 'Start',
    })
    // A stored part keeps its row id and its other fields, and an emptied field stays in it.
    const stored = { id: 4, label: 'Start', url: '/start' }
    expect(withPartValue(stored, {}, 'url', '')).toEqual({ id: 4, label: 'Start', url: '' })
    expect(withPartValue(stored, {}, 'external', true)).toEqual({ ...stored, external: true })
    expect(partOf({ primaryLink: stored, secondaryLink: null }, 'primaryLink')).toBe(stored)
    expect(partOf({ primaryLink: stored, secondaryLink: null }, 'secondaryLink')).toBeNull()
    expect(partOf({ items: [stored] }, 'items')).toBeNull()
  })

  it('tells a link, the path of a page and an address its pattern takes', () => {
    expect(isLinkPart('section.link')).toBe(true)
    expect(isLinkPart('section.hero-badge')).toBe(false)
    expect(pagePathOf('/get-started')).toBe('/get-started')
    for (const other of ['/', '/docs/start', '/start?x=1', '/start#top', 'https://example.com/x']) {
      expect(pagePathOf(other)).toBeUndefined()
    }
    expect(pagePathOf(undefined)).toBeUndefined()
    for (const valid of ['https://example.com', 'mailto:hello@example.com', '/pricing', '/']) {
      expect(matchesPattern(valid, URL_PATTERN)).toBe(true)
    }
    for (const invalid of ['pricing', 'https:', 'javascript:alert(1)', 'https://a b']) {
      expect(matchesPattern(invalid, URL_PATTERN)).toBe(false)
    }
    expect(matchesPattern('anything', undefined)).toBe(true)
    // A pattern the browser cannot read is the server's to check.
    expect(matchesPattern('anything', '(')).toBe(true)
  })

  it('holds the save for a part that lacks a required field, and not for an empty part', () => {
    const hero = fieldsOf(
      {
        uid: 'section.hero',
        attributes: {
          title: { type: 'string' },
          primaryLink: { type: 'component', component: 'section.link' },
          plans: { type: 'component', repeatable: true, component: 'section.plan' },
        },
      },
      {}
    )
    const plan = fieldsOf(
      {
        uid: 'section.plan',
        attributes: { link: { type: 'component', component: 'section.link' } },
      },
      {}
    )
    const parts = { 'section.link': partFieldsOf(link) }
    const check = (values: Record<string, unknown>) =>
      isIncomplete(hero, { plans: plan }, values, [], parts)
    expect(check({ primaryLink: null })).toBe(false)
    expect(check({ primaryLink: { label: 'Start', url: '/start' } })).toBe(false)
    expect(check({ primaryLink: { label: 'Start' } })).toBe(true)
    // One level down: the link of an item.
    expect(check({ plans: [{ link: { label: 'Buy', url: '/buy' } }] })).toBe(false)
    expect(check({ plans: [{ link: { url: '/buy' } }] })).toBe(true)
    // Without the part's fields, as before #401: nothing is checked in it.
    expect(isIncomplete(hero, { plans: plan }, { primaryLink: { label: 'Start' } })).toBe(false)
  })

  it('places a warning on the block it names, by the position of the dry run', () => {
    expect(linkPlaceOf('primaryLink')).toEqual({ kind: 'block', part: 'primaryLink' })
    expect(linkPlaceOf('plans[1].link')).toEqual({
      kind: 'item',
      field: 'plans',
      index: 1,
      part: 'link',
    })
    expect(linkPlaceOf('a.b.c')).toBeUndefined()
    const blocks = [{ key: 'b1' }, { key: 'b2' }]
    const page = { uid: 'api::guide.guide', documentId: 'x', title: 'Pricing' }
    const warnings = [
      { code: 'descriptionRepeatsTitle' },
      {
        code: 'linkToDraft',
        blocks: [
          {
            block: 'hero',
            zone: 'sections',
            position: 1,
            field: 'primaryLink',
            path: '/pricing',
            page,
          },
          {
            block: 'cta',
            zone: 'sections',
            position: 7,
            field: 'primaryLink',
            path: '/pricing',
            page,
          },
          { zone: 'sections', position: 0, field: 'plans[0].link', path: '/team', page: {} },
          'not a link',
        ],
      },
    ]
    expect(linkWarningsOf(warnings, blocks, 'sections')).toEqual([
      { key: 'b2', field: 'primaryLink', path: '/pricing', page: 'Pricing' },
      { key: 'b1', field: 'plans[0].link', path: '/team', page: '' },
    ])
    expect(linkWarningsOf([null, { code: 'linkToDraft' }], blocks, 'sections')).toEqual([])
  })

  it("leaves out a linkToDraft link of another dynamic zone than the builder's", () => {
    // A page with a second dynamic zone: its block at position 0 is not the first of `sections`.
    const warning = {
      code: 'linkToDraft',
      blocks: [
        { block: 'cta', zone: 'sidebar', position: 0, field: 'primaryLink', path: '/a', page: {} },
        {
          block: 'hero',
          zone: 'sections',
          position: 1,
          field: 'secondaryLink',
          path: '/b',
          page: {},
        },
      ],
    }
    const blocks = [{ key: 'b1' }, { key: 'b2' }]
    expect(linkWarningsOf([warning], blocks, 'sections')).toEqual([
      { key: 'b2', field: 'secondaryLink', path: '/b', page: '' },
    ])
    expect(draftLinksOf(warning, 'sections')).toEqual([
      { zone: 'sections', position: 1, field: 'secondaryLink', path: '/b', page: '' },
    ])
    expect(draftLinksOf(warning, 'sidebar').map(({ position }) => position)).toEqual([0])
    expect(draftLinksOf({ code: 'seoInvalid', blocks: warning.blocks }, 'sections')).toEqual([])
  })
})
