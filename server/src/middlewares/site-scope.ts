import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import { BlockOptionError, BLOCK_OPTION_INVALID } from '../block-options/error'
import { BlockGroupError } from '../block-groups/error'
import { BlockNotAllowedError } from '../block-settings/error'
import {
  BLOCK_GROUP_INVALID,
  BLOCK_NOT_ALLOWED,
  CALLOUT_HEADING_INVALID,
  PROSE_HEADING_INVALID,
  SCENE_BACKGROUND_LIMIT_CODE,
  SECTION_ANCHOR_INVALID,
  CODE_HIGHLIGHT_INVALID,
  COMPARISON_CELLS_INVALID,
  LOGO_SVG_INVALID,
  TABLE_CELLS_INVALID,
  TABS_HEADING_INVALID,
  CHANGELOG_HEADING_INVALID,
  CHANGELOG_TAGS_INVALID,
  TESTIMONIAL_RATING_INVALID,
} from '../constants/blocks'
import { ICON_INVALID } from '../constants/icons'
import { SITE_UID } from '../constants/site'
import { IconInvalidError } from '../icons/error'
import type { SiteScopeState } from '../site-scope'
import { CalloutHeadingError } from '../callout-headings/error'
import { ProseHeadingError } from '../prose-headings/error'
import { SectionAnchorError } from '../section-anchor/error'
import { CodeHighlightError } from '../code-highlight/error'
import { ComparisonCellsError } from '../comparison-cells/error'
import { LogoSvgError } from '../logo-svg/error'
import { TableCellsError } from '../table-cells/error'
import { TabsHeadingError } from '../tabs-headings/error'
import { ChangelogHeadingError, ChangelogTagsError } from '../changelog-entries/error'
import { TestimonialRatingError } from '../testimonial-rating/error'
import { SceneBackgroundLimitError } from '../islands/error'
import { TEMPLATE_CODES } from '../constants/page-templates'
import { FixedBlockError } from '../page-templates/error'
import { pickSite, type SiteSummary } from '../site-scope/resolve'
import { sendProblem } from '../utils/problem'
import { readAs } from '../utils/shape'
import { withoutUndefined } from '../utils/without-undefined'

const UNKNOWN_SITE_STATUS = 404
const BLOCK_OPTION_STATUS = 400

// What is read of a site's rows: `hosts` is read as it is.
const siteRows = z.array(
  z.looseObject({ documentId: z.string(), slug: z.string(), isDefault: z.boolean().nullish() })
)

/**
 * Resolves the site of a content API request and leaves it in `ctx.state.micelio.site`.
 *
 * @remarks
 * The site comes from the `site` query parameter (a slug), then from the host, then is the
 * default one. The parameter is removed before Strapi validates the query. A slug that no site
 * has answers a problem detail with the code `unknownSite`. A save the catalogue refuses for an
 * option a block does not allow answers `blockOptionInvalid`, naming the block, the option and the
 * values it allows, a value of a `micelio.icon` field that is not a name of the icon catalogue
 * answers `iconInvalid`, naming the field and its path, and one that adds a block the site disabled or does not allow on the page's type
 * answers `blockNotAllowed`, naming the block and why (the module, when the site has off the one the block needs). A zone with more background Scenes than a
 * page may hold answers `sceneBackgroundLimit`, naming the block, the count and the limit, and a section
 * anchor that is not a kebab-case slug or is used twice answers `sectionAnchorInvalid`, naming the position. A `prose` body whose headings open below `h2`, include an `h1` or skip a level
 * answers `proseHeadingInvalid`, naming the position and the heading, a heading in the body of a `callout` answers `calloutHeadingInvalid` in the same way, one in the body of a tab of a `tabs` answers `tabsHeadingInvalid`, naming the tab too, one in the body of an entry of a `changelog` answers `changelogHeadingInvalid`, naming the entry, a tag named twice in an entry answers `changelogTagsInvalid`, naming the entry and the tag, and a testimonial whose `rating` is not a whole number from 1 to 5
 * answers `testimonialRatingInvalid`, naming the block, the item and the rating. A row of a `comparison` whose cells are not its columns, or with a `text` cell without text, answers `comparisonCellsInvalid`, naming the row. A logo or a badge whose SVG image breaks a rule of ADR-0021
 * answers `logoSvgInvalid`, naming the block, the item, the badge and the rule. A group of blocks split into two runs, or whose
 * members set two tones, answers `blockGroupInvalid`, naming the block, the earlier member and, for a split, the block between.
 */
const siteScope: Core.MiddlewareFactory = (_config, { strapi }) => {
  return async (ctx, next) => {
    const { site: slug, ...query } = ctx.query as Record<string, unknown>
    if (slug !== undefined) ctx.query = query
    const site = pickSite(
      await loadSites(strapi),
      withoutUndefined({
        slug: slug === undefined ? undefined : textOf(slug),
        host: ctx.request.hostname,
      })
    )
    if (!site) {
      sendProblem(ctx, {
        type: 'about:blank',
        title: 'Not Found',
        status: UNKNOWN_SITE_STATUS,
        detail:
          slug === undefined ? 'There is no default site.' : `There is no site "${textOf(slug)}".`,
        code: 'unknownSite',
      })
      return
    }
    const state = ctx.state as SiteScopeState
    state.micelio = { ...state.micelio, site }
    try {
      await next()
    } catch (error) {
      if (error instanceof BlockNotAllowedError) {
        const { block, reason, pageType, module } = error.violation
        sendProblem(ctx, {
          type: 'about:blank',
          title: 'Bad Request',
          status: BLOCK_OPTION_STATUS,
          detail: error.message,
          code: BLOCK_NOT_ALLOWED,
          block,
          reason,
          ...(pageType === undefined ? {} : { pageType }),
          ...(module === undefined ? {} : { module }),
        })
        return
      }
      if (error instanceof IconInvalidError) {
        const { field, path } = error.violation
        sendProblem(ctx, {
          type: 'about:blank',
          title: 'Bad Request',
          status: BLOCK_OPTION_STATUS,
          detail: error.message,
          code: ICON_INVALID,
          field,
          path,
        })
        return
      }
      if (error instanceof FixedBlockError) {
        const { block, reason } = error.violation
        sendProblem(ctx, {
          type: 'about:blank',
          title: 'Bad Request',
          status: BLOCK_OPTION_STATUS,
          detail: error.message,
          code: TEMPLATE_CODES.blockFixed,
          block,
          reason,
        })
        return
      }
      if (error instanceof SceneBackgroundLimitError) {
        const { block, count, limit } = error.excess
        sendProblem(ctx, {
          type: 'about:blank',
          title: 'Bad Request',
          status: BLOCK_OPTION_STATUS,
          detail: error.message,
          code: SCENE_BACKGROUND_LIMIT_CODE,
          block,
          count,
          limit,
        })
        return
      }
      if (error instanceof SectionAnchorError) {
        sendProblem(ctx, {
          type: 'about:blank',
          title: 'Bad Request',
          status: BLOCK_OPTION_STATUS,
          detail: error.message,
          code: SECTION_ANCHOR_INVALID,
          ...error.violation,
        })
        return
      }
      if (error instanceof ProseHeadingError) {
        sendProblem(ctx, {
          type: 'about:blank',
          title: 'Bad Request',
          status: BLOCK_OPTION_STATUS,
          detail: error.message,
          code: PROSE_HEADING_INVALID,
          ...error.violation,
        })
        return
      }
      if (error instanceof CalloutHeadingError) {
        sendProblem(ctx, {
          type: 'about:blank',
          title: 'Bad Request',
          status: BLOCK_OPTION_STATUS,
          detail: error.message,
          code: CALLOUT_HEADING_INVALID,
          ...error.violation,
        })
        return
      }
      if (error instanceof TabsHeadingError) {
        sendProblem(ctx, {
          type: 'about:blank',
          title: 'Bad Request',
          status: BLOCK_OPTION_STATUS,
          detail: error.message,
          code: TABS_HEADING_INVALID,
          ...error.violation,
        })
        return
      }
      if (error instanceof ChangelogHeadingError) {
        sendProblem(ctx, {
          type: 'about:blank',
          title: 'Bad Request',
          status: BLOCK_OPTION_STATUS,
          detail: error.message,
          code: CHANGELOG_HEADING_INVALID,
          ...error.violation,
        })
        return
      }
      if (error instanceof ChangelogTagsError) {
        sendProblem(ctx, {
          type: 'about:blank',
          title: 'Bad Request',
          status: BLOCK_OPTION_STATUS,
          detail: error.message,
          code: CHANGELOG_TAGS_INVALID,
          ...error.violation,
        })
        return
      }
      if (error instanceof BlockGroupError) {
        sendProblem(ctx, {
          type: 'about:blank',
          title: 'Bad Request',
          status: BLOCK_OPTION_STATUS,
          detail: error.message,
          code: BLOCK_GROUP_INVALID,
          ...error.violation,
        })
        return
      }
      if (error instanceof CodeHighlightError) {
        sendProblem(ctx, {
          type: 'about:blank',
          title: 'Bad Request',
          status: BLOCK_OPTION_STATUS,
          detail: error.message,
          code: CODE_HIGHLIGHT_INVALID,
          ...error.violation,
        })
        return
      }
      if (error instanceof TableCellsError) {
        sendProblem(ctx, {
          type: 'about:blank',
          title: 'Bad Request',
          status: BLOCK_OPTION_STATUS,
          detail: error.message,
          code: TABLE_CELLS_INVALID,
          ...error.violation,
        })
        return
      }
      if (error instanceof ComparisonCellsError) {
        sendProblem(ctx, {
          type: 'about:blank',
          title: 'Bad Request',
          status: BLOCK_OPTION_STATUS,
          detail: error.message,
          code: COMPARISON_CELLS_INVALID,
          ...error.violation,
        })
        return
      }
      if (error instanceof TestimonialRatingError) {
        sendProblem(ctx, {
          type: 'about:blank',
          title: 'Bad Request',
          status: BLOCK_OPTION_STATUS,
          detail: error.message,
          code: TESTIMONIAL_RATING_INVALID,
          ...error.violation,
        })
        return
      }
      if (error instanceof LogoSvgError) {
        sendProblem(ctx, {
          type: 'about:blank',
          title: 'Bad Request',
          status: BLOCK_OPTION_STATUS,
          detail: error.message,
          code: LOGO_SVG_INVALID,
          ...error.violation,
        })
        return
      }
      if (!(error instanceof BlockOptionError)) throw error
      const { block, option, allowed } = error.violation
      sendProblem(ctx, {
        type: 'about:blank',
        title: 'Bad Request',
        status: BLOCK_OPTION_STATUS,
        detail: error.message,
        code: BLOCK_OPTION_INVALID,
        block,
        option,
        allowed,
      })
    }
  }
}

export default siteScope

async function loadSites(strapi: Core.Strapi): Promise<SiteSummary[]> {
  // One row per locale; the fields read here are not localised.
  const found: unknown = await strapi.db.query(SITE_UID).findMany({
    select: ['documentId', 'slug', 'hosts', 'isDefault'],
  })
  const rows = readAs(siteRows, found, 'the sites of the request')
  const sites = new Map<string, SiteSummary>()
  for (const row of rows) {
    sites.set(row.documentId, {
      documentId: row.documentId,
      slug: row.slug,
      hosts: Array.isArray(row.hosts) ? row.hosts.filter((host) => typeof host === 'string') : [],
      isDefault: row.isDefault === true,
    })
  }
  return [...sites.values()]
}

// A query parameter as text, as `String` writes it: a repeated one (`?site=a&site=b`) is a list, and
// one with brackets (`?site[a]=b`) an object.
function textOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(textOf).join(',')
  return Object.prototype.toString.call(value)
}
