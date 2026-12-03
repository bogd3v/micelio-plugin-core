import {
  isFilled,
  triggerOf,
  type IslandKind,
  type IslandTrigger,
} from '../../../../contract/islands'
import type { CatalogueEntry } from './palette'

/** What the badge and the panel say of a block's island. */
export interface IslandInfo {
  kind: IslandKind
  /** What it loads once used, in kB. */
  loadKb: number
  trigger: IslandTrigger
  /** The fields of the block its static alternative is made of. */
  alternative: readonly string[]
}

/** The island a catalogue entry renders; `undefined` for a block that renders none. */
export function islandOf(entry: CatalogueEntry | undefined): IslandInfo | undefined {
  const island = entry?.cost.island
  return island
    ? {
        kind: island.kind,
        loadKb: island.loadKb,
        trigger: triggerOf(island.loadKb),
        alternative: island.alternative,
      }
    : undefined
}

/** A weight for the badge: kB with one decimal, and MB from 1024 kB up. */
export function weightText(kb: number): { unit: 'kb' | 'mb'; value: number } {
  const round = (value: number) => Math.round(value * 10) / 10
  return kb >= 1024 ? { unit: 'mb', value: round(kb / 1024) } : { unit: 'kb', value: round(kb) }
}

/**
 * How the panel marks a field of a block that may be part of its island's static alternative (a
 * gallery's `items`, a list of parts). A field of the alternative is required before the page goes
 * to review, not to save (the builder's save skips it, `missingRequired`), so while it is empty the
 * panel says that, and never that the save waits for it, even when its component requires it.
 *
 * @param missing - The fields the component requires that are empty (`missingRequired`).
 */
export function alternativeMark(
  island: IslandInfo | undefined,
  name: string,
  values: Record<string, unknown>,
  missing: readonly string[]
): { isAlternative: boolean; isMissing: boolean; isRequiredToSave: boolean } {
  const isAlternative = island?.alternative.includes(name) === true
  return {
    isAlternative,
    isMissing: isAlternative && !isFilled(values[name]),
    isRequiredToSave: !isAlternative && missing.includes(name),
  }
}

/** The fields of an island's static alternative that the block's values leave empty. */
export function missingAlternative(island: IslandInfo, values: Record<string, unknown>): string[] {
  return island.alternative.filter((field) => !isFilled(values[field]))
}
