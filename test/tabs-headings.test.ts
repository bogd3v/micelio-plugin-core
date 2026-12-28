import { describe, expect, it } from 'vitest'
import { findTabsHeadingViolation } from '../server/src/tabs-headings/rules'

describe('findTabsHeadingViolation', () => {
  const tabs = (...bodies: unknown[]) => ({
    __component: 'shared.tabs',
    items: bodies.map((body) => ({ label: 'Linux', body })),
  })

  it('finds the first heading of any level across zones, blocks and tabs, and names the tab', () => {
    expect(
      findTabsHeadingViolation({
        sections: [tabs('Text\n\n- a list', '**Bold**')],
        blocks: [{ __component: 'shared.quote' }, tabs('Text', 'Text\n\n###### Six\n\n# One')],
      })
    ).toEqual({
      zone: 'blocks',
      position: 1,
      block: 'tabs',
      item: 1,
      level: 6,
      heading: 'Six',
      line: 3,
    })
  })

  it("reads a setext heading as the callout's check does", () => {
    expect(findTabsHeadingViolation({ blocks: [tabs('**Careful**\n---\n\nText')] })).toMatchObject({
      item: 0,
      level: 2,
      heading: '**Careful**',
      line: 1,
    })
    expect(findTabsHeadingViolation({ blocks: [tabs('- item\n---')] })).toBeNull()
  })

  it('accepts bodies with no heading, a fenced `#` line, and leaves other blocks alone', () => {
    expect(
      findTabsHeadingViolation({
        blocks: [
          tabs('**Bold**, `# code`\n\n```\n# not one\n```', '', null, 3),
          tabs(),
          { __component: 'shared.tabs' },
          { __component: 'shared.tabs', items: ['## text', null] },
          { __component: 'shared.steps', items: [{ body: '## Fine there' }] },
          null,
          'text',
        ],
      })
    ).toBeNull()
  })

  it('checks nothing against a catalogue without the tabs', () => {
    expect(findTabsHeadingViolation({ blocks: [tabs('# bad')] }, [])).toBeNull()
  })
})
