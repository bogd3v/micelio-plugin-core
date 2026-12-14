// The module `@micelio/icons` is read through a variable specifier, so it arrives typed `any`: a
// version without one of the functions the server calls is refused when it is loaded.
import { describe, expect, it, vi } from 'vitest'
import { readIcons } from '../server/src/icons/read'

vi.mock('@micelio/icons', () => ({
  loadIndex: () => Promise.resolve({ set: 'tabler', icons: [], categories: ['x'], aliases: {} }),
  loadSpanishLabels: () => Promise.resolve({}),
  readGlyph: () => Promise.resolve(undefined),
  searchIcons: () => [],
  labelOf: () => '',
  categoryLabelOf: undefined,
}))

describe('the icons module', () => {
  it('is refused when it lacks a function the server calls', async () => {
    await expect(readIcons(undefined)).rejects.toThrow(
      new TypeError('[micelio] unexpected shape of @micelio/icons: (value)')
    )
  })
})
