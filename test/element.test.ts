import { describe, expect, it } from 'vitest'
import { elementAt, entryOf } from './element'

describe('elementAt', () => {
  it('returns the element at the index, a falsy one too', () => {
    expect(elementAt(['a', 'b'], 1)).toBe('b')
    expect(elementAt([0], 0)).toBe(0)
    expect(elementAt([null], 0)).toBeNull()
  })

  it('fails with the index and the length when there is no element', () => {
    expect(() => elementAt(['a'], 1)).toThrow('No element at index 1 of a list of 1')
  })
})

describe('entryOf', () => {
  it('returns the value at the key, a falsy one too', () => {
    expect(entryOf({ a: '' }, 'a')).toBe('')
    expect(entryOf({ a: null }, 'a')).toBeNull()
  })

  it('fails with the key and the keys of the record when there is no entry', () => {
    expect(() => entryOf({ a: 1, b: 2 }, 'c')).toThrow('No entry "c" among: a, b')
  })
})
