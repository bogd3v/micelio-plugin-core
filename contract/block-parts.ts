// What the entries of the block catalogue share (ADR-0018, section 1): the fields every block or
// section has, and the parts nested in them. A part of a new block goes here, and the entry that
// nests it in `contract/section-blocks.ts` or `contract/article-blocks.ts`.
import { z } from 'zod'
import {
  boolean,
  component,
  date,
  enumeration,
  iconFields,
  integer,
  json,
  media,
  part,
  richtext,
  string,
  text,
  withOneIcon,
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
 * icon a block can hold (a link's, the hero badge's, a feature's). The link icons are measured
 * (micelio-cms#462): 95 B each, 95.3 in some builds, under the 97 declared. The hero badge's, the
 * ones of a feature and its badges, the one of a media showcase's bullet, the one of a plan's
 * feature, a callout's, a step's and a tab's are not measured yet.
 */
export const SPRITE_ENTRY = 97

/** The addresses a link and a badge take: `http(s)`, `mailto:` or a path of the site. */
const ADDRESS = '^(https?://\\S+|mailto:\\S+|/\\S*)$'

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
  url: string({ required: true, regex: ADDRESS }),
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
/**
 * A short label with an optional address (micelio-cms#461). A technology mark is a brand's own mark,
 * so a badge offers `customIcon` beside `icon`, one or the other (ADR-0021, section 7); an SVG one is
 * checked at save (`logoSvgInvalid`). It has no `itemId`: `micelio-cms` stores none.
 */
const badge = withOneIcon(
  part('shared.badge', {
    label: string({ required: true }),
    ...iconFields({ required: false }),
    customIcon: media(['images']),
    url: string({ regex: ADDRESS }),
  })
)
/**
 * One item of a `feature-grid`. Its icon is a name, decorative beside the title, so it never offers
 * `customIcon` (ADR-0021, section 7).
 */
export const featureItem = part('section.feature-item', {
  itemId: ITEM_ID,
  ...iconFields({ required: false }),
  title: string({ required: true }),
  text: text(),
  link: component(link),
  badges: component(badge, { repeatable: true }),
})
/** One point of a `media-showcase` (micelio-cms#463). Its icon is decorative beside the `text`. */
export const mediaBullet = part('section.media-bullet', {
  itemId: ITEM_ID,
  text: string({ required: true }),
  ...iconFields({ required: false }),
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
/**
 * One feature of a plan (micelio-cms#469). Its icon is decorative beside the `text`; `included` says
 * whether the plan has it.
 */
const planFeature = part('section.plan-feature', {
  itemId: ITEM_ID,
  text: string({ required: true }),
  included: boolean({ default: true }),
  ...iconFields({ required: false }),
})
/** The price of a plan for one billing period; `amount` is a text, shown as written. */
const planPrice = part('section.plan-price', {
  period: enumeration(['month', 'year', 'once'], { required: true }),
  amount: string({ required: true }),
})
/**
 * One plan of a `pricing`. `currency` has no default and is not required: a save of a plan with
 * several prices and none only warns (`server/src/plan-currency/`).
 */
export const plan = part('section.plan', {
  itemId: ITEM_ID,
  name: string({ required: true }),
  link: component(link),
  recommended: boolean({ default: false }),
  featureItems: component(planFeature, { repeatable: true }),
  prices: component(planPrice, { repeatable: true }),
  currency: string({
    regex: '^[A-Z]{3}$',
    description: 'ISO 4217 code, such as COP or EUR',
  }),
  priceNote: string(),
  highlightLabel: string(),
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
/**
 * One step of a `steps` (micelio-cms#466). Its icon is decorative beside the `title`; `date` is
 * stored in both variants and the frontend renders it only in `timeline`.
 */
export const step = part('shared.step', {
  itemId: ITEM_ID,
  title: string({ required: true }),
  text: text({ required: true }),
  ...iconFields({ required: false }),
  date: date(),
})
/**
 * One tab of a `tabs` (micelio-cms#465): its `label`, a heading in the static alternative, and the
 * Markdown of its panel. Its icon is decorative beside the `label`. At save a heading in `body` is
 * refused (`tabsHeadingInvalid`).
 */
export const tab = part('shared.tab', {
  itemId: ITEM_ID,
  label: string({ required: true }),
  body: richtext({ required: true }),
  ...iconFields({ required: false }),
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
// The column, the row and the cell of a `comparison` (micelio-cms#457): a row holds one cell per
// column, in the order of the columns; at save a row with another number of cells, or with a `text`
// cell that has no text, is refused (`comparisonCellsInvalid`).
/** One column of a `comparison`: an option, by its name, and whether it stands out. */
export const comparisonColumn = part('shared.comparison-column', {
  itemId: ITEM_ID,
  label: string({ required: true }),
  highlighted: boolean({ default: false }),
})
/**
 * One cell of a row: `yes`, `no`, `partial`, or the short text written in `text`. The page shows each
 * as text, never as an icon or a colour alone. It has no `itemId`: `micelio-cms` stores none.
 */
const comparisonCell = part('shared.comparison-cell', {
  value: enumeration(['yes', 'no', 'partial', 'text'], { required: true }),
  text: string(),
})
/** One row of a `comparison`: a feature, with a cell per column. */
export const comparisonRow = part('shared.comparison-row', {
  itemId: ITEM_ID,
  feature: string({ required: true }),
  cells: component(comparisonCell, { repeatable: true, required: true, min: 1 }),
})
/**
 * One kind of change a version brings, shown as text. It has no `itemId`: `micelio-cms` stores none.
 * At save the same tag twice in one entry is refused (`changelogTagsInvalid`).
 */
const changelogTag = part('shared.changelog-tag', {
  value: enumeration(['added', 'changed', 'fixed', 'removed', 'security'], { required: true }),
})
/**
 * One version of a `changelog` (micelio-cms#450): its number, a text, its day, and optionally a
 * title, its notes in Markdown and its tags. At save a heading in `body` is refused
 * (`changelogHeadingInvalid`).
 */
export const changelogEntry = part('shared.changelog-entry', {
  itemId: ITEM_ID,
  version: string({ required: true }),
  date: date({ required: true }),
  title: string(),
  body: richtext(),
  tags: component(changelogTag, { repeatable: true }),
})
