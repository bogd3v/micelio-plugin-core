// The presentation options vocabulary (ADR-0018, section 1; the Options vocabulary artboard): the
// eleven names a block or a part may expose and the closed set of values of each. `contract/blocks.ts` says which
// block exposes which; the reference in `docs/blocks.md` and the generated schema follow. Adding a name
// or a value is a MINOR of the block contract, removing or renaming one a MAJOR (ADR-0018, section 2).

/** One option of the vocabulary. */
interface VocabularyOption {
  /** Every value, in the order a theme and the editor list them. */
  values: readonly [string, ...string[]]
  /** The value of a block that does not set it: what the block renders today. */
  default: string
}

/** The vocabulary. Values are stored as Strapi enumerations. */
export const OPTIONS = {
  /** How the block arranges its parts; maps to the theme's layout variants (ADR-0005). */
  layout: { values: ['centered', 'split', 'stacked'], default: 'centered' },
  /** How wide the block is; `full` is refused on article pages. */
  width: { values: ['prose', 'wide', 'full'], default: 'prose' },
  /** Columns of its grid; collapses to one at phone width. `6` is only for `logo-cloud`. */
  columns: { values: ['2', '3', '4', '6'], default: '3' },
  /** Theme spacing steps, never pixels. */
  density: { values: ['comfortable', 'compact'], default: 'comfortable' },
  /** Where its text sits. There is no `end`: it would mean right or left depending on the language. */
  align: { values: ['start', 'center'], default: 'start' },
  /** The theme surface it sits on: `surface`, `surface-raised` and `accent-soft`. */
  tone: { values: ['default', 'raised', 'accent'], default: 'default' },
  /** The aspect ratio of its media; `auto` reserves no space. */
  ratio: { values: ['16:9', '4:3', '1:1', 'auto'], default: '16:9' },
  /** How tall it is; `full` is one viewport. An island keeps its static alternative at the same height. */
  height: { values: ['s', 'm', 'l', 'full'], default: 'm' },
  /**
   * The drawing of the block's icons, for all of them (ADR-0021, section 1); a name without a filled
   * drawing stays `outline`. Offered by every block with an icon field and by no other
   * (`iconIssues` in `contract/strapi.ts`): `hero`, `media-showcase`, `cta` and `pricing`, through
   * the icon of their links, `hero` through its badge's too, `media-showcase` through its bullets',
   * `pricing` through its plans' features', and `feature-grid` through its items'.
   */
  iconStyle: { values: ['outline', 'filled'], default: 'outline' },
  /**
   * Where a link's icon sits beside its label (ADR-0018, section 1, amendment A1): `only` shows the
   * icon alone, and the label, still required, is its accessible name (ADR-0021, section 1). A field
   * of the `section.link` part, not an option of a block.
   */
  iconPosition: { values: ['start', 'end', 'only'], default: 'start' },
  /**
   * How a mark is drawn (ADR-0018, section 1, amendment A1): `original` adds no rule of the core, so
   * the theme decides; `monochrome` draws it in shades of gray whatever the theme does. Only for
   * `logo-cloud`, whose logos stay images either way (ADR-0021, section 7).
   */
  treatment: { values: ['original', 'monochrome'], default: 'original' },
} as const satisfies Record<string, VocabularyOption>

/** The name of a presentation option of the vocabulary. */
export type OptionName = keyof typeof OPTIONS

/** The names of the vocabulary, in its order. */
export const OPTION_NAMES: readonly OptionName[] = Object.keys(OPTIONS).filter(isOptionName)

/**
 * The values of an option that only some blocks may offer: articles never take `width: full`, and
 * `columns: 6` is for `logo-cloud` alone.
 */
function isWithheld(
  name: OptionName,
  value: string,
  block: { id: string; group: string }
): boolean {
  if (name === 'width') return value === 'full' && block.group === 'article'
  if (name === 'columns') return value === '6' && block.id !== 'logo-cloud'
  return false
}

/** The values the vocabulary lets a block offer for an option, in the vocabulary's order. */
export function valuesFor(
  name: OptionName,
  block: { id: string; group: string }
): readonly [string, ...string[]] {
  const [first, ...rest] = OPTIONS[name].values.filter((value) => !isWithheld(name, value, block))
  if (first === undefined) throw new Error(`${block.id} offers no value of ${name}`)
  return [first, ...rest]
}

function isOptionName(name: string): name is OptionName {
  return Object.prototype.hasOwnProperty.call(OPTIONS, name)
}
