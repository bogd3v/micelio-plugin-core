import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isIconIndex, isSpanishLabels } from '../src/shape'

const read = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'))

const ENTRY = {
  name: 'map-pin',
  label: 'Map pin',
  category: 'Map',
  aliases: ['place'],
  filled: true,
}
const INDEX = { set: 'tabler', version: '3.51.0', categories: ['Map'], aliases: {}, icons: [ENTRY] }

describe('the files the package reads', () => {
  it('takes the index.json and labels/es.json it ships', () => {
    expect(isIconIndex(read('index.json'))).toBe(true)
    expect(isSpanishLabels(read('labels/es.json'))).toBe(true)
  })

  it('refuses an index of another set, or with an icon that lacks a member', () => {
    expect(isIconIndex(INDEX)).toBe(true)
    expect(isIconIndex({ ...INDEX, set: 'feather' })).toBe(false)
    expect(isIconIndex({ ...INDEX, icons: [{ ...ENTRY, label: undefined }] })).toBe(false)
    expect(isIconIndex({ ...INDEX, icons: [{ ...ENTRY, aliases: [911] }] })).toBe(false)
    expect(isIconIndex({ ...INDEX, aliases: { old: 1 } })).toBe(false)
    expect(isIconIndex([INDEX])).toBe(false)
  })

  it('refuses labels whose text is not a string', () => {
    expect(
      isSpanishLabels({ categories: { Map: 'Mapa' }, names: { 'map-pin': 'Chincheta' } })
    ).toBe(true)
    expect(isSpanishLabels({ categories: { Map: 'Mapa' }, names: { 'map-pin': null } })).toBe(false)
    expect(isSpanishLabels({ categories: { Map: 'Mapa' } })).toBe(false)
  })
})
