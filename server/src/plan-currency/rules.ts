/** The component of the `pricing` block in the catalogue. */
const PRICING = 'section.pricing'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** A plan of a `pricing` block that has several prices and no currency. */
export interface MissingCurrency {
  /** The dynamic zone that holds the block. */
  zone: string
  /** The place of the block in the zone, from 0. */
  position: number
  /** The place of the plan in the block, from 0. */
  plan: number
  /** How many prices the plan has. */
  prices: number
}

/**
 * The plans of the zones' `pricing` blocks with more than one price whose `currency` is absent,
 * `null` or only whitespace.
 *
 * @remarks
 * Pure. No currency can be guessed (standard, principle 2), so the caller only warns: such a plan
 * renders each amount as written. The form of a `currency` that is set is the component's pattern,
 * which Strapi checks at publish.
 *
 * @param zones - The dynamic zones of a save, by name, each as the data carries it.
 */
export function findMissingCurrency(zones: Record<string, unknown[]>): MissingCurrency[] {
  return Object.entries(zones).flatMap(([zone, blocks]) =>
    blocks.flatMap((block, position) => {
      if (!isRecord(block) || block.__component !== PRICING || !Array.isArray(block.plans))
        return []
      return block.plans.flatMap((entry: unknown, plan) => {
        if (!isRecord(entry) || !Array.isArray(entry.prices) || entry.prices.length < 2) return []
        const { currency } = entry
        const filled = typeof currency === 'string' && currency.trim() !== ''
        return filled ? [] : [{ zone, position, plan, prices: entry.prices.length }]
      })
    })
  )
}
