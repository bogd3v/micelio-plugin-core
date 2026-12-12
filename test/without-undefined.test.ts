import { describe, expect, it } from 'vitest'
import { withoutUndefined } from '../server/src/utils/without-undefined'

describe('withoutUndefined', () => {
  it('leaves out the fields that are undefined, the key included', () => {
    const cut = withoutUndefined({ documentId: 'abc', locale: undefined, published: true })
    expect(Object.keys(cut)).toEqual(['documentId', 'published'])
  })

  it('keeps every other empty value', () => {
    const value = { locale: null, name: '', limit: 0, dryRun: false, blocks: [] }
    expect(withoutUndefined(value)).toStrictEqual(value)
  })

  it('answers a copy', () => {
    const value = { locale: undefined }
    expect(withoutUndefined(value)).not.toBe(value)
    expect('locale' in value).toBe(true)
  })
})
