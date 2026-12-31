// The block catalogue (ADR-0018): the contract of the blocks a page is made of. An entry is edited in
// `contract/section-blocks.ts` or `contract/article-blocks.ts` (`reusable` below), its parts in
// `contract/block-parts.ts`; everything else imports the catalogue from here. `npm run
// blocks:generate` writes `contract/blocks.schema.json` and the reference in `docs/blocks.md` from
// it, and `npm run lint:blocks` fails when either drifts. Changing an entry follows ADR-0018,
// section 2.
import type { z } from 'zod'
import { ARTICLE_BLOCKS } from './article-blocks'
import { BLOCK_ID, GROUP } from './block-parts'
import type { Block, BlockOption } from './block-types'
import { enumeration, part, relation } from './fields'
import { OPTION_NAMES } from './options'
import { SECTION_BLOCKS } from './section-blocks'

export { ISLAND_KINDS } from './islands'
export { costBytes } from './cost'
export { BLOCK_CATEGORIES, SITE_MODULES } from './block-types'
export type { Block, BlockCategory, BlockOption, SiteModule } from './block-types'

/**
 * The block catalogue, read only: the blocks of ADR-0018, section 6 (`rich-text` left it for `prose`,
 * micelio-cms#445, and `slider` for the `slider` variant of `gallery`, micelio-cms#446), `reusable` of ADR-0022, section 1, `code` (micelio-cms#448), `table` (micelio-cms#449), `callout` (micelio-cms#464), `steps` (micelio-cms#466), `tabs` (micelio-cms#465), `toc` (micelio-cms#456), `comparison` (micelio-cms#457) and `changelog` (micelio-cms#450). Every page section may carry a `group` key.
 */
export const BLOCKS: readonly Block[] = [
  ...SECTION_BLOCKS,
  ...ARTICLE_BLOCKS,
  {
    // A reference to a reusable block of the page's site (ADR-0022, section 1). Its target keeps its
    // own options, so it has none; in a group it is a member like any other block.
    id: 'reusable',
    group: 'section',
    // The palette lists a reference under "Reusable on this site", never under its category (#201).
    category: 'structure',
    synonyms: ['shared', 'global', 'reutilizable', 'compartido'],
    schema: part('section.reusable', {
      blockId: BLOCK_ID,
      reusableBlock: relation('plugin::micelio.reusable-block'),
      group: GROUP,
    }),
    options: {},
    // Not measured yet (the renderer is micelio#896): the most a page section without an island adds,
    // `newsletter`'s CSS and JS, since the target is one of them. `docs/blocks.md`, "Reusable".
    cost: { css: 814, js: 1593, island: null },
    static:
      'The block it references, as that block renders with no JavaScript; nothing while the target ' +
      "has no published version in the page's locale.",
  },
]

/**
 * The options of a block as the content API answers them: each one's name with its values and
 * default, `variant` first (under the name that stores it, `storedAs`) and then the vocabulary's
 * order.
 */
export function optionsOf(block: Block): [string, BlockOption][] {
  return (['variant', ...OPTION_NAMES] as const).flatMap((name) => {
    const option = block.options[name]
    return option ? [[option.storedAs ?? name, option] as [string, BlockOption]] : []
  })
}

/** The content of one block as the content API answers it, options included, for validation. */
export function blockContentSchema(block: Block): z.ZodObject {
  const options = optionsOf(block)
  if (!options.length) return block.schema.fields
  return block.schema.fields.extend(
    Object.fromEntries(
      options.map(([name, option]) => [
        name,
        // `variant` is required in Strapi; the vocabulary's options are optional and have a default.
        enumeration(option.values, {
          required: option === block.options.variant,
          default: option.default,
        }),
      ])
    )
  )
}
