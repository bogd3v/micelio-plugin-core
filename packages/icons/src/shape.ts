// The checks of what the package reads from its own files: `index.json` and `labels/es.json`, which
// `scripts/generate.ts` writes. A file of another shape is refused before a search or a glyph reads it.
import type { IconEntry, IconIndex, SpanishLabels } from './types.js'

/** Whether `value` is an `index.json`: every member {@link IconIndex} declares, each icon included. */
export function isIconIndex(value: unknown): value is IconIndex {
  return (
    isObject(value) &&
    value.set === 'tabler' &&
    typeof value.version === 'string' &&
    isTextList(value.categories) &&
    isTextRecord(value.aliases) &&
    Array.isArray(value.icons) &&
    value.icons.every(isIconEntry)
  )
}

/** Whether `value` is a `labels/es.json`: a Spanish text for each category and name it lists. */
export function isSpanishLabels(value: unknown): value is SpanishLabels {
  return isObject(value) && isTextRecord(value.categories) && isTextRecord(value.names)
}

function isIconEntry(value: unknown): value is IconEntry {
  return (
    isObject(value) &&
    typeof value.name === 'string' &&
    typeof value.label === 'string' &&
    typeof value.category === 'string' &&
    isTextList(value.aliases) &&
    typeof value.filled === 'boolean'
  )
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((member) => typeof member === 'string')
}

function isTextRecord(value: unknown): value is Record<string, string> {
  return isObject(value) && Object.values(value).every((member) => typeof member === 'string')
}
