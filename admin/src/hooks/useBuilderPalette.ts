import { useMemo, useState, type Dispatch, type SetStateAction } from 'react'

import {
  costKbOf,
  groupRows,
  listedRows,
  matches,
  nameOf,
  stateOf,
  type PaletteRow,
} from '../utils/builder/palette'
import type { BuilderCatalogue } from './useBuilderCatalogue'
import { RECENT_KEY } from './useBuilderEdits'

/** What the page gets from {@link useBuilderPalette}. */
export interface BuilderPalette {
  /** Every block the palette lists. */
  rows: PaletteRow[]
  /** The rows the search leaves, by category. */
  groups: ReturnType<typeof groupRows>
  /** How many rows the search leaves. */
  matched: number
  search: string
  setSearch: Dispatch<SetStateAction<string>>
  /** The catalogue ids of the blocks the editor inserted last, kept by the browser. */
  recent: string[]
  setRecent: Dispatch<SetStateAction<string[]>>
}

function readRecent(): string[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []
  } catch {
    // Storage that is blocked or holds something else: the palette starts without recent blocks.
    return []
  }
}

/** The palette's blocks, what the editor searches for among them and the ones inserted last. */
export function useBuilderPalette(ctx: {
  catalogue: BuilderCatalogue | undefined
  language: string
  pageType: string
  /** What the page may still weigh, in kB; `undefined` while it is not measured. */
  leftKb: number | undefined
}): BuilderPalette {
  const { catalogue, language, pageType, leftKb } = ctx
  const [search, setSearch] = useState('')
  const [recent, setRecent] = useState<string[]>(readRecent)

  // Palette: the blocks the site offers that this page type's zone accepts.
  const rows = useMemo<PaletteRow[]>(
    () =>
      listedRows(
        (catalogue?.entries ?? [])
          .filter((entry) => catalogue?.zoneComponents.includes(entry.component))
          .map((entry) => ({
            entry,
            name: nameOf(entry, language),
            costKb: costKbOf(entry),
            isIsland: entry.cost.island !== null,
            state: stateOf(entry, pageType, leftKb),
          }))
      ),
    [catalogue, language, pageType, leftKb]
  )
  const groups = groupRows(rows, search, recent)
  const matched = rows.filter((row) => matches(row, search)).length
  return { rows, groups, matched, search, setSearch, recent, setRecent }
}
