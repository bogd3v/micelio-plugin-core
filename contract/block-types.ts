// The types of the block catalogue (ADR-0018, section 1): what an entry declares. They are imported
// from `contract/blocks.ts`, which re-exports the public ones; only its own modules import this file.
import type { Part } from './fields'
import type { IslandKind } from './islands'
import type { OptionName } from './options'

/** A presentation option: a closed set of values from the theme contract and its default. */
export interface BlockOption {
  /** The values an editor may pick, in the order a theme lists them. */
  values: readonly [string, ...string[]]
  default: string
  /**
   * Only on a `variant`: the attribute of the component that stores it, when it is not `variant`
   * (`kind` of `callout`). The content, the save's check and a site's defaults use that name.
   */
  storedAs?: string
}

/** The heavy island a block renders (`app/islands/lib/constants.ts` in `micelio`). */
interface BlockIsland {
  /** Its `id` in the heavy island registry. */
  id: string
  /** Its key in `scripts/perf/budgets.json` of `micelio`. */
  budget: string
  /** Gzip bytes of the JS the island loads once it is used, as its budget measures it. */
  js: number
  /** What kind of island it is: the badge the editor sees. */
  kind: IslandKind
  /**
   * What the island loads once it is used, in kB, as its budget measures it: its script and the
   * runtime's files. Content the editor picks, such as a 3D model, is not counted. Above
   * `ON_CLICK_ABOVE_KB` (`contract/islands.ts`) it loads on a click, otherwise when it scrolls into view.
   */
  loadKb: number
  /**
   * The fields of the block's `schema` its static alternative is made of: each must be filled before
   * a page is sent to review (`islandAlternativeMissing`). The block's `static` says what they become.
   */
  alternative: readonly [string, ...string[]]
}

/**
 * What a block adds to a page (ADR-0018, section 1), in gzip bytes.
 *
 * @remarks
 * Measured on `micelio` in the `bogota` and `starter` themes, on `v0.4.0` or, for a block measured
 * again since, as its row of `docs/performance.md` of `micelio` records; the declared value is the
 * larger of the two. HTML bytes are not part of it. `docs/blocks.md` has the method and the numbers.
 */
interface BlockCost {
  /** Its CSS: the core's rules for the block and the theme's. */
  css: number
  /** Its JS in the page bundle: its components and the code only they use. */
  js: number
  /** The heavy island it renders, or `null` when it renders none. */
  island: BlockIsland | null
  /**
   * The bytes of the sprite entries its icon fields add to a page, gzip (ADR-0021, section 3):
   * declared by a block with an icon field (`icon` in `contract/fields.ts`) and by no other. A sprite
   * entry is measured as `docs/performance.md` of `micelio` measures it; `docs/blocks.md`, "Icons",
   * has the rule. Every total of a block's cost adds it: {@link costBytes}.
   */
  icons?: number
}

/** The keys of the `modules` component of a site (`server/src/components/site/modules.json`). */
export const SITE_MODULES = [
  'newsletter',
  'comments',
  'accounts',
  'drafts',
  'fediverse',
  'search',
  'support',
] as const

/** A module a site turns on or off. */
export type SiteModule = (typeof SITE_MODULES)[number]

/**
 * The categories of the catalogue, in the order the builder's palette lists them (#210): where an
 * editor looks for a block, whatever zone it is allowed in.
 */
export const BLOCK_CATEGORIES = [
  'structure',
  'writing',
  'media',
  'data',
  'conversion',
  'people',
] as const

/** The category of a block: one of {@link BLOCK_CATEGORIES}. */
export type BlockCategory = (typeof BLOCK_CATEGORIES)[number]

/**
 * A block of the catalogue: `{ id, schema, options, cost, static }` (ADR-0018, section 1).
 *
 * @remarks
 * A block that offers an icon declares it in its `schema` (or a part's) as an icon field,
 * `icon({ required })` of `contract/fields.ts`, and, where the icon stands alone, with a required
 * `label` beside it (`iconFields({ required, alone: true })`; ADR-0021, section 1). It then offers
 * `iconStyle` and declares `cost.icons` (`iconIssues` in `contract/strapi.ts`). The core's icon for
 * an empty field, one per value of the variant, is the declaration's `defaults`.
 */
export interface Block {
  /** Stable and kebab-case: stored content, themes and the visual editor refer to the block by it. */
  id: string
  /** Where the block lives today: a page section, an article and About block, or both. */
  group: BlockGroup
  /**
   * Where the palette lists the block: one category per block, whatever its zone. Required; a new
   * block's entry sets its own.
   */
  category: BlockCategory
  /**
   * Other words for the block, in English and Spanish, that the palette's search also matches
   * ("carousel" and "carrusel" find `gallery`). Lower case; optional.
   */
  synonyms?: readonly string[]
  /** The Strapi component that stores the block's content, with its parts nested. */
  schema: Part
  /**
   * The presentation options the block exposes: `variant` and names of the vocabulary
   * (`contract/options.ts`). Each is stored inside the component (ADR-0018).
   */
  options: BlockOptions
  cost: BlockCost
  /**
   * The module of `site.modules` the block needs (`newsletter`, `comments`, `accounts`, `drafts`,
   * `fediverse`, `search` or `support`). A site that has it off is not offered the block and cannot
   * add it to a page (`moduleOff`); a page that already holds it keeps rendering.
   */
  module?: SiteModule
  /** What the block renders with no JavaScript: before hydration, and always in static builds. */
  static: string
}

/** The options a block exposes, by name. */
export type BlockOptions = { variant?: BlockOption } & { [Name in OptionName]?: BlockOption }

/** Where a block can be used today: the page zone, the article zone or both (`prose`). */
export type BlockGroup = 'section' | 'article' | 'both'
