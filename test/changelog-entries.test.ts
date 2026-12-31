import { describe, expect, it } from 'vitest'
import {
  findChangelogHeadingViolation,
  findChangelogTagsViolation,
} from '../server/src/changelog-entries/rules'

const changelog = (...entries: unknown[]) => ({ __component: 'shared.changelog', entries })
const tagged = (...values: unknown[]) => ({
  version: '1.0.0',
  tags: values.map((value) => ({ value })),
})

describe('findChangelogHeadingViolation', () => {
  it('finds the first heading of any level across zones, blocks and entries, and names the entry', () => {
    expect(
      findChangelogHeadingViolation({
        sections: [changelog({ body: 'Text\n\n- a list' }, { body: '**Bold**' })],
        blocks: [
          { __component: 'shared.quote' },
          changelog({ body: 'Text' }, { body: 'Text\n\n###### Six\n\n# One' }),
        ],
      })
    ).toEqual({
      zone: 'blocks',
      position: 1,
      block: 'changelog',
      item: 1,
      level: 6,
      heading: 'Six',
      line: 3,
    })
  })

  it('accepts bodies with no heading, and leaves malformed entries and other blocks alone', () => {
    expect(
      findChangelogHeadingViolation({
        blocks: [
          changelog({ body: '```\n# not one\n```' }, { body: null }, { body: 3 }, {}, '## x', null),
          { __component: 'shared.changelog' },
          { __component: 'shared.steps', entries: [{ body: '## Fine there' }] },
          null,
          'text',
        ],
      })
    ).toBeNull()
  })
})

describe('findChangelogTagsViolation', () => {
  it('finds the first tag an entry repeats, next to its first use or not, and names the entry', () => {
    expect(
      findChangelogTagsViolation({
        sections: [changelog(tagged('added'))],
        blocks: [changelog(tagged('added'), tagged('fixed', 'added', 'changed', 'added', 'fixed'))],
      })
    ).toEqual({ zone: 'blocks', position: 0, block: 'changelog', item: 1, tag: 'added' })
  })

  it('accepts a tag shared by two entries, rows with no value, and lists that are not one', () => {
    expect(
      findChangelogTagsViolation({
        blocks: [
          changelog(tagged('added', 'fixed'), tagged('added')),
          changelog(tagged(null, null, undefined, undefined, '', '')),
          changelog({ tags: null }, { tags: 'added' }, { tags: [null, null, 'added', 'added'] }),
        ],
      })
    ).toBeNull()
  })
})

it('checks nothing against a catalogue without the changelog', () => {
  const zones = { blocks: [changelog({ body: '# bad' }, tagged('added', 'added'))] }
  expect(findChangelogHeadingViolation(zones, [])).toBeNull()
  expect(findChangelogTagsViolation(zones, [])).toBeNull()
})
