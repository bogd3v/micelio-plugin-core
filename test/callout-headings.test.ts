import { describe, expect, it } from 'vitest'
import { findCalloutHeadingViolation } from '../server/src/callout-headings/rules'

describe('findCalloutHeadingViolation', () => {
  const callout = (body: unknown) => ({ __component: 'shared.callout', body })

  it('finds the first heading of any level across zones, ATX or setext', () => {
    expect(
      findCalloutHeadingViolation({
        sections: [callout('Text\n\n- a list')],
        blocks: [{ __component: 'shared.quote' }, callout('Text\n\n###### Six\n\n# One')],
      })
    ).toEqual({
      zone: 'blocks',
      position: 1,
      block: 'callout',
      level: 6,
      heading: 'Six',
      line: 3,
    })
    expect(findCalloutHeadingViolation({ blocks: [callout('Title\n---')] })).toMatchObject({
      level: 2,
      heading: 'Title',
      line: 1,
    })
  })

  it.each([
    ['**Careful**\n---\n\nText', 2, '**Careful**'],
    ['`npm ci`\n---', 2, '`npm ci`'],
    ['2 things\n===', 1, '2 things'],
    ['_Mind_ the gap\n---', 2, '_Mind_ the gap'],
    ['~~Old~~\n---', 2, '~~Old~~'],
    ['#tag\n---', 2, '#tag'],
  ])('finds a setext heading that starts with markup or a digit: %j', (body, level, heading) => {
    expect(findCalloutHeadingViolation({ blocks: [callout(body)] })).toMatchObject({
      level,
      heading,
      line: 1,
    })
  })

  it.each([
    '- item\n---',
    '* item\n---',
    '+ item\n---',
    '1. item\n---',
    '2) item\n---',
    '> quote\n---',
    '| a |\n---',
    '***\n---',
    '* * *\n---',
    '___\n---',
    '```\ncode\n```\n---',
    '~~~\ncode\n~~~\n---',
    '**Bold**\n\n---',
  ])('takes the rule under what is no paragraph as a rule: %j', (body) => {
    expect(findCalloutHeadingViolation({ blocks: [callout(body)] })).toBeNull()
  })

  it('accepts a body with no heading, a fenced `#` line, and leaves other blocks alone', () => {
    expect(
      findCalloutHeadingViolation({
        blocks: [
          callout('**Bold**, `# code`\n\n```\n# not one\n```'),
          callout(''),
          callout(null),
          callout(3),
          { __component: 'shared.rich-text', body: '## Fine there' },
          null,
          'text',
        ],
      })
    ).toBeNull()
  })

  it('checks nothing against a catalogue without the callout', () => {
    expect(findCalloutHeadingViolation({ blocks: [callout('# bad')] }, [])).toBeNull()
  })
})
