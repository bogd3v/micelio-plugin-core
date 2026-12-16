import { describe, expect, it } from 'vitest'
import {
  applyMarkdown,
  BLOCK_ACTIONS,
  isLinkAddress,
  ITEM_ACTIONS,
} from '../admin/src/utils/builder/markdown'
import {
  isRelationChange,
  relationChange,
  relationChoiceOf,
} from '../admin/src/utils/builder/relations'

// The pure parts of the relation select and the Markdown toolbar of the block panel (#208).
describe('a relation of the panel', () => {
  it('tells a change of a relation from a file', () => {
    expect(isRelationChange({ connect: [], disconnect: [{ documentId: 'a' }] })).toBe(true)
    // A file, the files of a field, no file, and the Content Manager's read of a relation.
    for (const value of [{ id: 1, url: '/a.png' }, [{ id: 1 }], null, { count: 1 }]) {
      expect(isRelationChange(value)).toBe(false)
    }
  })

  it('reads what the field holds: the stored entry, a chosen one or none', () => {
    // The Content Manager reads a relation of a component as a count, and an untouched one as empty lists.
    expect(relationChoiceOf({ count: 1 })).toEqual({ kind: 'stored' })
    expect(relationChoiceOf({ connect: [], disconnect: [] })).toEqual({ kind: 'stored' })
    expect(relationChoiceOf(undefined)).toEqual({ kind: 'stored' })
    expect(relationChoiceOf({ connect: [{ documentId: 'b' }], disconnect: [] })).toEqual({
      kind: 'entry',
      documentId: 'b',
    })
    expect(relationChoiceOf({ connect: [], disconnect: [{ documentId: 'a' }] })).toEqual({
      kind: 'none',
    })
  })

  it('writes a choice as the Content Manager form does: connect the new, disconnect the stored', () => {
    expect(relationChange(['a'], 'b', 'en')).toEqual({
      connect: [{ documentId: 'b', locale: 'en' }],
      disconnect: [{ documentId: 'a', locale: 'en' }],
    })
    expect(relationChange([], 'b', null)).toEqual({
      connect: [{ documentId: 'b' }],
      disconnect: [],
    })
    // None disconnects the stored entry; None on a relation that holds none changes nothing.
    expect(relationChange(['a'], null, 'en')).toEqual({
      connect: [],
      disconnect: [{ documentId: 'a', locale: 'en' }],
    })
    expect(relationChange([], null, 'en')).toEqual({ connect: [], disconnect: [] })
  })

  it('disconnects every entry a save in between may have left, and connects the one chosen', () => {
    // Read `a` when the panel opened, connected `b` and saved: back to `a` leaves `b` behind.
    expect(relationChange(['a', 'b', 'b'], 'a', 'en')).toEqual({
      connect: [{ documentId: 'a', locale: 'en' }],
      disconnect: [{ documentId: 'b', locale: 'en' }],
    })
    expect(relationChange(['a', 'b'], null, null)).toEqual({
      connect: [],
      disconnect: [{ documentId: 'a' }, { documentId: 'b' }],
    })
    // An entry chosen again is connected: an empty change would read back as the entry first read.
    expect(relationChange(['b'], 'b', null)).toEqual({
      connect: [{ documentId: 'b' }],
      disconnect: [],
    })
  })
})

describe('the Markdown toolbar', () => {
  it('wraps the selection, or puts the caret between the markers', () => {
    const text = { value: 'Run it here', start: 4, end: 6 }
    expect(applyMarkdown(text, 'bold')).toEqual({ value: 'Run **it** here', start: 6, end: 8 })
    expect(applyMarkdown(text, 'italic')).toEqual({ value: 'Run _it_ here', start: 5, end: 7 })
    expect(applyMarkdown(text, 'code')).toEqual({ value: 'Run `it` here', start: 5, end: 7 })
    expect(applyMarkdown(text, 'link', ' https://example.com ')).toEqual({
      value: 'Run [it](https://example.com) here',
      start: 5,
      end: 7,
    })
    expect(applyMarkdown({ value: 'ab', start: 1, end: 1 }, 'bold')).toEqual({
      value: 'a****b',
      start: 3,
      end: 3,
    })
  })

  it('makes each line the selection touches a heading, in place of its heading marker', () => {
    const value = 'One\n# Two\nThree'
    expect(applyMarkdown({ value, start: 5, end: 9 }, 'heading2')).toEqual({
      value: 'One\n## Two\nThree',
      start: 4,
      end: 10,
    })
    expect(applyMarkdown({ value, start: 1, end: 6 }, 'heading3')).toEqual({
      value: '### One\n### Two\nThree',
      start: 0,
      end: 15,
    })
  })

  it('takes a link to https, mailto or a path of the site, and nothing else', () => {
    for (const address of ['https://example.com/a', 'mailto:hello@example.com', '/pricing', '/']) {
      expect(isLinkAddress(address)).toBe(true)
    }
    for (const address of [
      'http://example.com',
      'javascript:alert(1)',
      'example.com',
      '',
      'https://',
    ]) {
      expect(isLinkAddress(address)).toBe(false)
    }
  })

  it('offers headings and code on a field of the block and not on one of an item', () => {
    expect(BLOCK_ACTIONS).toEqual(['bold', 'italic', 'link', 'heading2', 'heading3', 'code'])
    expect(ITEM_ACTIONS).toEqual(['bold', 'italic', 'link'])
  })
})
