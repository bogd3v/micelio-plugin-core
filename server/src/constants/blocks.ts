/** The UID of the per-site settings of the block catalogue: one row per site and block. */
export const BLOCK_SETTING_UID = 'plugin::micelio.block-setting'

/** The admin permission that opens the Block catalogue page and reads its routes; the admin keeps its own copy. */
export const BLOCKS_READ_PERMISSION = 'plugin::micelio.blocks.read'

/** The admin permission that changes a site's settings of a block; it needs `BLOCKS_READ_PERMISSION` to reach the page. */
export const BLOCKS_MANAGE_PERMISSION = 'plugin::micelio.blocks.manage'

/** The `code` of the problem detail a save refused for a block the site disabled or does not allow on the page's type. */
export const BLOCK_NOT_ALLOWED = 'blockNotAllowed'

/** The `code` of the problem detail a refused setting (an unknown block or page type, a malformed label) answers. */
export const BLOCK_SETTING_INVALID = 'blockSettingInvalid'

/** The locales a block's label in the palette is kept in. */
export const LABEL_LOCALES = ['en', 'es'] as const

/** The longest label of a block in the palette, in characters. */
export const LABEL_MAX_LENGTH = 60

/** The `code` of the transition refused because a block's static alternative is not filled in. */
export const ISLAND_ALTERNATIVE_MISSING = 'islandAlternativeMissing'

/** The `code` of the problem detail a save with more background Scenes than a page may hold answers. */
export const SCENE_BACKGROUND_LIMIT_CODE = 'sceneBackgroundLimit'

/** How many `scene` blocks with `variant: background` one dynamic zone may hold. */
export const SCENE_BACKGROUND_LIMIT = 1

/** The `code` of the problem detail a save with an anchor that is not a kebab-case slug, or used twice in a page, answers. */
export const SECTION_ANCHOR_INVALID = 'sectionAnchorInvalid'

/** The `code` of the problem detail a save with a `prose` body whose heading levels break the rule answers. */
export const PROSE_HEADING_INVALID = 'proseHeadingInvalid'

/** The `code` of the problem detail a save with a heading in the body of a `callout` block answers. */
export const CALLOUT_HEADING_INVALID = 'calloutHeadingInvalid'

/** The `code` of the problem detail a save with a heading in the body of a tab of a `tabs` block answers. */
export const TABS_HEADING_INVALID = 'tabsHeadingInvalid'

/** The `code` of the problem detail a save with a heading in the body of an entry of a `changelog` block answers. */
export const CHANGELOG_HEADING_INVALID = 'changelogHeadingInvalid'

/** The `code` of the problem detail a save with a tag named twice in one entry of a `changelog` block answers. */
export const CHANGELOG_TAGS_INVALID = 'changelogTagsInvalid'

/** The `code` of the problem detail a save with a testimonial rating outside 1 to 5 answers. */
export const TESTIMONIAL_RATING_INVALID = 'testimonialRatingInvalid'

/** The lowest and the highest rating of a testimonial (`rating` of `section.testimonial`). */
export const TESTIMONIAL_RATING_RANGE = { min: 1, max: 5 } as const

/** The `code` of the problem detail a save with a highlighted line outside the code of a `code` block answers. */
export const CODE_HIGHLIGHT_INVALID = 'codeHighlightInvalid'

/** The `code` of the problem detail a save with a row of a `table` block whose cells are not its columns answers. */
export const TABLE_CELLS_INVALID = 'tableCellsInvalid'

/** The `code` of the problem detail a save with a row of a `comparison` block whose cells are not its columns, or with a `text` cell without text, answers. */
export const COMPARISON_CELLS_INVALID = 'comparisonCellsInvalid'

/** The `code` of the problem detail a save with a logo or a badge whose SVG image breaks a rule of ADR-0021, section 4, answers. */
export const LOGO_SVG_INVALID = 'logoSvgInvalid'

/** How long a save waits for the bytes of the SVG image of a logo or a badge, in milliseconds. */
export const LOGO_SVG_READ_TIMEOUT_MS = 10_000

/** The `code` of the problem detail a save with a group split into two runs, or with two tones, answers. */
export const BLOCK_GROUP_INVALID = 'blockGroupInvalid'
