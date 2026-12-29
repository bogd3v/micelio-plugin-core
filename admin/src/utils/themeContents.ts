// What the page "What it ships" (issue #293) and the chip of a card work out of an answer: no React.

import { THEME_SLOTS } from '../../../server/src/constants/themes'
import type {
  CatalogueReportSlot,
  CatalogueSlot,
  ThemeContentsAnswer,
} from '../../../server/src/types/themes'
import { withoutUndefined } from '../../../server/src/utils/without-undefined'

/** How a theme fills a slot, as the frontend's catalogue names it. */
export type SlotForm = CatalogueSlot['form']

/** One of the seven slots of the contract. */
type ThemeSlot = (typeof THEME_SLOTS)[number]

/** One row of the slot table. */
export interface SlotRow {
  slot: ThemeSlot
  form: SlotForm
  files: CatalogueSlot['files']
}

/**
 * How the files of a report fill a slot, as the frontend works it out (`formOf` of
 * `server/lib/themeSwitch/boot.ts` of `micelio`, for a theme without code): no file is the core's
 * default, a `.css` file is CSS, the illustrations are a set and any other is a drawing.
 */
export function formOfSlot(slot: string, files: string[]): SlotForm {
  if (files.length === 0) return 'default'
  if (files.some((file) => file.endsWith('.css'))) return 'css'
  return slot === 'ThemeIllustration' ? 'set' : 'drawing'
}

/** The seven rows of an installed theme, from its `slots`: a slot it does not list is the core's. */
function installedSlotRows(slots: CatalogueSlot[]): SlotRow[] {
  return THEME_SLOTS.map((slot) => {
    const listed = slots.find((each) => each.slot === slot)
    return { slot, form: listed?.form ?? 'default', files: listed?.files ?? [] }
  })
}

/** The seven rows of a theme that is not installed, from the files its admission report lists. */
function reportSlotRows(declared: CatalogueReportSlot[]): SlotRow[] {
  return THEME_SLOTS.map((slot) => {
    const files = declared.filter((each) => each.slot === slot)
    return {
      slot,
      form: formOfSlot(
        slot,
        files.map(({ file }) => file)
      ),
      files: files.map(({ file, bytes }) => ({ file, bytes })),
    }
  })
}

/**
 * The slot rows of an answer: `null` when the frontend does not say them, and for a theme with code
 * that is not installed, whose report lists only the files that fill a slot without a component.
 */
export function slotRowsOf(answer: ThemeContentsAnswer): SlotRow[] | null {
  if (answer.source === 'installed') {
    return answer.theme.slots ? installedSlotRows(answer.theme.slots) : null
  }
  if (answer.theme.code || !answer.report?.declarativeSlots) return null
  return reportSlotRows(answer.report.declarativeSlots)
}

/**
 * The slots a card's chip counts: the drawings, sets and CSS of an installed theme, or the different
 * slots its admission report lists; `undefined` when the catalogue says neither.
 */
export function declarativeSlotCount(
  slots: CatalogueSlot[] | undefined,
  declared: CatalogueReportSlot[] | undefined
): number | undefined {
  if (slots) {
    return slots.filter(({ form }) => form === 'drawing' || form === 'set' || form === 'css').length
  }
  return declared ? new Set(declared.map(({ slot }) => slot)).size : undefined
}

/** How many of the rows are drawn: one drawing, or a set of them. */
export function drawnSlotCount(rows: SlotRow[]): number {
  return rows.filter(({ form }) => form === 'drawing' || form === 'set').length
}

/** The files of the drawn rows and what they weigh together, in bytes. */
export function drawingTotals(rows: SlotRow[]): { files: number; bytes: number } {
  const files = rows
    .filter(({ form }) => form === 'drawing' || form === 'set')
    .flatMap((row) => row.files)
  return { files: files.length, bytes: files.reduce((sum, { bytes }) => sum + bytes, 0) }
}

/** The package the answer names: its digest, and its size when the admission report gives one. */
export function packageOf(answer: ThemeContentsAnswer): { digest: string; bytes?: number } {
  const digest = answer.source === 'installed' ? answer.theme.packageDigest : answer.theme.digest
  return { digest, ...withoutUndefined({ bytes: answer.report?.packageBytes ?? undefined }) }
}
