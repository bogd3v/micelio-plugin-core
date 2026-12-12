import { costBytes } from '../../../../contract/cost'
import type { IslandKind } from '../../../../contract/islands'

import { formatKb } from '../costMeter'

/** A block of the site's catalogue as `GET /micelio/blocks?site=` answers it, reduced to what the builder reads. */
export interface CatalogueEntry {
  /** The block's catalogue id, such as `feature-grid`. */
  id: string
  /** Where the block lives: a page's sections, the article and About blocks, or both (`prose`). */
  group: 'section' | 'article' | 'both'
  /** The component that stores it, such as `section.feature-grid`. */
  component: string
  /** The presentation options the block exposes, as the site merges them. */
  options: Record<string, { values: readonly string[]; default: string }>
  /** The site's label of the block by locale; `{}` when it set none. */
  label: Partial<Record<string, string>>
  /** The page types the block may be inserted in. */
  pageTypes: string[]
  /** `false` when the site has off the module the block needs (`reason: 'moduleOff'`): the palette leaves it out. */
  offered?: boolean
  cost: {
    css: number
    js: number
    /** The sprite entries its icon fields add, gzip bytes; absent for a block without one. */
    icons?: number
    /** The heavy island the block renders; `null` for a block that renders none. */
    island: {
      js: number
      kind: IslandKind
      /** What it loads once used, in kB: above 1024 it loads on a click, below it in view. */
      loadKb: number
      /** The fields of the block its static alternative is made of. */
      alternative: readonly string[]
    } | null
  }
}

/**
 * The entries of the merged view the palette lists: a block whose module the site has off
 * (`offered: false`) stays out, every other entry stays.
 */
export function offeredEntries<T extends Pick<CatalogueEntry, 'offered'>>(entries: T[]): T[] {
  return entries.filter((entry) => entry.offered !== false)
}

/**
 * The catalogue `id` of a reference to a reusable block (ADR-0022, section 1): a bare reference has
 * no target, so the palette never lists it among the catalogue's groups.
 */
const REUSABLE = 'reusable'

/** Why a row of the palette is not a plain one. */
export type RowState = 'ok' | 'notAllowed' | 'overBudget'

/** A row of the palette. */
export interface PaletteRow {
  entry: CatalogueEntry
  name: string
  /** The weight the block adds to a page, in kB, one decimal. */
  costKb: number
  isIsland: boolean
  state: RowState
}

/** A group of rows, in the order the palette lists them. */
export interface PaletteGroup {
  /** `recent`, `results`, `section`, `article` or `overBudget`. */
  id: 'recent' | 'results' | 'section' | 'article' | 'overBudget'
  rows: PaletteRow[]
}

/**
 * What the note of an over-budget row says about the page: the room left, or how far over it is.
 *
 * @param leftKb - The budget minus the blocks' weight, in kB; negative when the page is over.
 * @param locale - The editor's locale, for the decimal mark.
 * @returns A message id of `translations/en.json` and its values, with the weight in one decimal.
 */
export function budgetNote(
  leftKb: number,
  locale: string
): { id: 'builder.palette.overBudget' | 'builder.palette.pageOver'; values: { left: string } } {
  return {
    // Decided on the tenths that are printed, so "0.0 kB over" never reads.
    id: Math.round(leftKb * 10) < 0 ? 'builder.palette.pageOver' : 'builder.palette.overBudget',
    values: { left: formatKb(Math.abs(leftKb), locale) },
  }
}

/** The weight a block adds to a page, in kB with one decimal (gzip bytes of CSS, JS and its icons' sprite entries; an island's on-demand script is apart). */
export function costKbOf(entry: Pick<CatalogueEntry, 'cost'>): number {
  return Math.round((costBytes(entry.cost) / 1024) * 10) / 10
}

/** The name an editor sees for a block: the site's label in the locale, else the title-cased `id`. */
export function nameOf(entry: Pick<CatalogueEntry, 'id' | 'label'>, locale: string): string {
  const label = entry.label[locale.startsWith('es') ? 'es' : 'en'] ?? entry.label.en
  if (label) return label
  const words = entry.id.replaceAll('-', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * The state of a block for a page: not allowed when the site's list for the block leaves the page
 * type out, over the budget when it costs more than what is left on the page.
 *
 * @param leftKb - What the page's budget has left, in kB, or `undefined` while it is not measured.
 */
export function stateOf(
  entry: CatalogueEntry,
  pageType: string,
  leftKb: number | undefined
): RowState {
  if (!entry.pageTypes.includes(pageType)) return 'notAllowed'
  return leftKb !== undefined && costKbOf(entry) > leftKb ? 'overBudget' : 'ok'
}

/** Whether a search matches a row: the name or the `id` contains it, ignoring case. */
export function matches(row: PaletteRow, search: string): boolean {
  const needle = search.trim().toLowerCase()
  return needle === '' || row.name.toLowerCase().includes(needle) || row.entry.id.includes(needle)
}

/** Splits a name around the first match of a search, so the match can be set in bold. */
export function highlight(
  name: string,
  search: string
): { before: string; match: string; after: string } {
  const needle = search.trim().toLowerCase()
  const at = needle === '' ? -1 : name.toLowerCase().indexOf(needle)
  if (at < 0) return { before: name, match: '', after: '' }
  return {
    before: name.slice(0, at),
    match: name.slice(at, at + needle.length),
    after: name.slice(at + needle.length),
  }
}

/**
 * The rows the palette lists, which its groups and both of its counts are made from: every one but
 * the `reusable` entry, since a reference is inserted from the site's reusable blocks, never from
 * the catalogue.
 */
export function listedRows(rows: PaletteRow[]): PaletteRow[] {
  return rows.filter((row) => row.entry.id !== REUSABLE)
}

/**
 * The groups of the palette: with a search, one group of results; without, the recently used
 * blocks and then the catalogue's own groups, "Sections" and "Shared", and last the blocks that
 * cost more than what is left on the page, apart from the rest. Only the rows of
 * {@link listedRows} are in them.
 *
 * @param recent - The `id`s the editor inserted last, newest first.
 */
export function groupRows(allRows: PaletteRow[], search: string, recent: string[]): PaletteGroup[] {
  const rows = listedRows(allRows)
  if (search.trim() !== '')
    return [{ id: 'results', rows: rows.filter((row) => matches(row, search)) }]
  const within = rows.filter((row) => row.state !== 'overBudget')
  const used = recent.flatMap((id) => within.filter((row) => row.entry.id === id))
  const groups: PaletteGroup[] = [
    { id: 'recent', rows: used },
    // A block of both zones (`prose`) is a page's section too, so it is listed with them.
    { id: 'section', rows: within.filter((row) => row.entry.group !== 'article') },
    { id: 'article', rows: within.filter((row) => row.entry.group === 'article') },
    { id: 'overBudget', rows: rows.filter((row) => row.state === 'overBudget') },
  ]
  return groups.filter((group) => group.rows.length > 0)
}

/** The ids with `id` first, without a repeat, at most `limit` of them. */
export function pushRecent(recent: string[], id: string, limit = 3): string[] {
  return [id, ...recent.filter((other) => other !== id)].slice(0, limit)
}
