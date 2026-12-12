// How an entry of the block catalogue declares its presentation options (ADR-0018, section 1): its
// own `variant`, and names of the vocabulary. A new option or value goes in `contract/options.ts`.
import type { BlockGroup, BlockOption, BlockOptions } from './block-types'
import { OPTIONS, valuesFor, type OptionName } from './options'

/** The `variant` option of a block: its own values, the first one the default. */
export function variant(...values: [string, ...string[]]): BlockOption {
  return { values, default: values[0] }
}

/**
 * The vocabulary's options a block exposes, with the values the vocabulary lets this block offer and
 * its default.
 */
export function presentation(id: string, group: BlockGroup, ...names: OptionName[]): BlockOptions {
  return Object.fromEntries(
    names.map((name) => [
      name,
      { values: valuesFor(name, { id, group }), default: OPTIONS[name].default },
    ])
  )
}
