// What the entries of the block catalogue share (ADR-0018, section 1): the fields every block or
// section has, and the parts nested in them. A part of a new block goes here, and the entry that
// nests it in `contract/section-blocks.ts` or `contract/article-blocks.ts`.
import { z } from 'zod'
import {
  boolean,
  component,
  enumeration,
  iconFields,
  integer,
  json,
  media,
  part,
  richtext,
  string,
  text,
} from './fields'
import { OPTIONS } from './options'

/** The text of a `static` alternative for a block that needs no JavaScript. */
export const ITSELF = 'Itself: the block needs no JavaScript.'

// The instance fields (ADR-0018, section 1; micelio-cms#440): the server fills them on save and the
// builder hides them. Optional in the content API, as they are for a stored row that has none yet.
/** The `blockId` field every block has; optional. */
export const BLOCK_ID = string()
const ITEM_ID = string()
/** The short line above a section's heading (`SectionHead`); optional. */
export const EYEBROW = string()
/**
 * The id a link or a table of contents points at a section by (`SectionHead`); optional. Explicit,
 * never derived from the title. At save it must be a kebab-case slug, unique in the page.
 */
export const ANCHOR = string()

/**
 * The group key of a page section (ADR-0022, section 2): consecutive blocks that share a `groupId`
 * form one band on the surface of its `tone`. Optional; one level, so a member is never a group. At
 * save a group must be one run with one `tone`; a member's own `tone` option is ignored, not refused.
 */
export const GROUP = component(
  part('section.group', {
    groupId: string({ required: true }),
    tone: enumeration(OPTIONS.tone.values, { required: true }),
  })
)

/**
 * The gzip bytes of one sprite entry, as `docs/performance.md` of `micelio` ("Icons: the cost of a
 * sprite entry") measures the specimen's: 1 549 bytes for 16 entries, wrapper included. Declared per
 * icon a block can hold (a link's, the hero badge's). The link icons are measured (micelio-cms#462):
 * 95 B each, 95.3 in some builds, under the 97 declared. Only the hero's badge is still not measured.
 */
export const SPRITE_ENTRY = 97

// Parts (ADR-0018, section 6, "Parts and fields"): they are nested in the blocks that use them and
// are never entries of the catalogue.
/**
 * A call to action (micelio-cms#462). Its icon is decorative beside the `label`, at `iconPosition`;
 * with `only` it shows alone and the `label`, still required, is its accessible name (ADR-0021,
 * section 1). `external` and `download` have no default: `null` reads as `false`. The frontend sets
 * `rel` from `external` and the `download` attribute from `download`; nothing sets `target`.
 */
export const link = part('section.link', {
  label: string({ required: true }),
  url: string({ required: true, regex: '^(https?://\\S+|mailto:\\S+|/\\S*)$' }),
  ...iconFields({ required: false }),
  iconPosition: enumeration(OPTIONS.iconPosition.values, { default: OPTIONS.iconPosition.default }),
  external: boolean(),
  download: boolean(),
})
/**
 * The badge above a hero's title (micelio-cms#460): it renders only with a `text`, and its icon is
 * decorative beside it.
 */
export const heroBadge = part('section.hero-badge', {
  text: string(),
  ...iconFields({ required: false }),
})
/** One item of a `feature-grid`. */
export const featureItem = part('section.feature-item', {
  itemId: ITEM_ID,
  icon: media(['images']),
  title: string({ required: true }),
  text: text(),
})
/** One question of a `faq`, with its answer. */
export const faqItem = part('section.faq-item', {
  itemId: ITEM_ID,
  question: string({ required: true }),
  answer: richtext({ required: true }),
  defaultOpen: boolean({ default: false }),
})
/**
 * One logo of a `logo-cloud`. Its `image` is the brand's own mark, so it has no `customIcon`
 * (ADR-0021, section 7); an SVG one is checked at save (`logoSvgInvalid`).
 */
export const logo = part('section.logo', {
  itemId: ITEM_ID,
  image: media(['images'], { required: true }),
  name: string({ required: true }),
  url: string({ regex: '^https?://\\S+$' }),
})
/** One plan of a `pricing`. */
export const plan = part('section.plan', {
  itemId: ITEM_ID,
  name: string({ required: true }),
  price: string({ required: true }),
  period: string(),
  features: text({ description: 'One feature per line' }),
  link: component(link),
  recommended: boolean({ default: false }),
})
/** One figure of a `stats`. */
export const stat = part('section.stat', {
  itemId: ITEM_ID,
  value: string({ required: true }),
  label: string({ required: true }),
})
/** One quote of a `testimonials`. */
export const testimonial = part('section.testimonial', {
  itemId: ITEM_ID,
  quote: text({ required: true }),
  author: string({ required: true }),
  role: string(),
  avatar: media(['images']),
  sourceUrl: string({ regex: '^https?://\\S+$' }),
  logo: media(['images']),
  rating: integer({ min: 1, max: 5 }),
})
/** Who made an image, where it comes from and its licence. */
export const imageCredit = part('shared.image-credit', {
  kind: enumeration(['photo', 'illustration', 'diagram', 'screenshot'], {
    required: true,
    default: 'photo',
  }),
  author: string(),
  authorUrl: string({ regex: '^https?://\\S+$' }),
  source: string(),
  sourceUrl: string({ regex: '^https?://\\S+$' }),
  license: enumeration(
    [
      'own-work',
      'cc0',
      'public-domain',
      'cc-by-4.0',
      'cc-by-sa-4.0',
      'cc-by-nc-4.0',
      'unsplash',
      'permission',
      'other',
    ],
    { required: true }
  ),
  licenseUrl: string({ regex: '^https?://\\S+$' }),
  modifications: string(),
})
/** One image of a `gallery`, with its caption and credit. */
export const slide = part('shared.slide', {
  itemId: ITEM_ID,
  file: media(['images'], { required: true }),
  caption: text(),
  credit: component(imageCredit),
})
// The column and the row of a `table` (micelio-cms#449): a row holds one string per column, in the
// order of the columns; at save a row with another number of cells is refused (`tableCellsInvalid`).
/** One column of a `table`. */
export const tableColumn = part('shared.table-column', {
  itemId: ITEM_ID,
  label: string(),
  align: enumeration(['start', 'center']),
})
/** One row of a `table`, a string per column. */
export const tableRow = part('shared.table-row', {
  itemId: ITEM_ID,
  cells: json(z.array(z.string())),
})
