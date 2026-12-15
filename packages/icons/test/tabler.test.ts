import type * as NodeFs from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

// The installed `icons.json`, or the one a test puts in its place.
const files = vi.hoisted(() => ({ icons: undefined as string | undefined }))

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof NodeFs>()
  return {
    ...fs,
    readFileSync: (file: string, encoding: BufferEncoding) =>
      files.icons !== undefined && file.endsWith('icons.json')
        ? files.icons
        : fs.readFileSync(file, encoding),
  }
})

const { tablerEntries } = await import('../scripts/tabler')

describe("Tabler's icons.json", () => {
  it('is read with the tags that are numbers or null', () => {
    files.icons = undefined
    const entries = tablerEntries()
    expect(entries.ambulance?.tags).toContain(911)
    expect(entries['number-0']?.tags).toContain(null)
  })

  it('stops the script when an entry has another shape, naming the file and the entry', () => {
    files.icons = JSON.stringify({ 'map-pin': { name: 'map-pin', category: 'Map', tags: [] } })
    expect(() => tablerEntries()).toThrow(/@tabler\/icons\/icons\.json[\s\S]*map-pin[\s\S]*styles/)
    files.icons = undefined
  })
})
