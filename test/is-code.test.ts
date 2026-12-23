import { describe, expect, it } from 'vitest'
import { isCode } from '../server/src/utils/is-code'

describe('the code fields of a page template', () => {
  it('are the currency of a plan and no other field', () => {
    expect(isCode('section.plan', 'currency')).toBe(true)
    expect(isCode('section.plan', 'name')).toBe(false)
    expect(isCode('host.offer', 'currency')).toBe(false)
  })
})
