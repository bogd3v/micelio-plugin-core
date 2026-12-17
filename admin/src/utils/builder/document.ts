import type { EditorialState } from '../review'
import { visibilityOf, type Visibility } from './pageSettings'
import { seoOf, type SeoValues } from './seo'

/** The document as the Content Manager's API answers it, reduced to what the builder shows. */
export interface BuilderDocument {
  title: string
  /** `null` for a type that is not localised. */
  locale: string | null
  /** The page type (`landing`, `standard`, …) when the type has the attribute, else `undefined`. */
  pageType: string | undefined
  /** Whether the content type was made with `withPageSettings`: it has a page type and a visibility. */
  hasPageSettings: boolean
  /** The page's slug, `''` when it has none. */
  slug: string
  /** Where the page shows up; the defaults while the component was never saved. */
  visibility: Visibility
  /** Whether the content type has the `seo` component: it has the SEO and social tab. */
  hasSeo: boolean
  /** The page's `shared.seo` as stored; empty values while it was never saved. */
  seo: SeoValues
  /** The slug of the page's site, when the answer names it. */
  site: string | undefined
  /** The `documentId` of the page's site: the relation fields list that site's entries. */
  siteId: string | undefined
  /** The name of the page's site, for the texts an editor reads; its slug when it has no name. */
  siteName: string | undefined
  /** The sample texts the page copied from its template and has not replaced yet; empty for a page that has none. */
  samples: string[]
  /** The blocks the page's template fixed: `{ block, nth }`, the nth block of that catalogue id. */
  fixed: { block: string; nth: number }[]
  /** The blocks of the zone as the page was loaded: a mark is read against these, by row. */
  held: { component: string; id?: number }[]
  /** `draft` while no version is published, `published` or `modified` after. */
  state: 'draft' | 'published' | 'modified'
  /** Where the page is in the editorial workflow; `undefined` for a type made without `withEditorial`. */
  editorial: EditorialFacts | undefined
}

/** The editorial component of the draft, as the builder shows it (issue #57). */
export interface EditorialFacts {
  state: EditorialState
  /** When a scheduled page publishes, as an ISO 8601 date. */
  publishAt: string | null
  /** The note of the last transition: for the reviewer, or why the page was sent back. */
  note: string | null
}

const EDITORIAL_STATES: readonly EditorialState[] = ['draft', 'in_review', 'scheduled', 'published']

// An array too, as before: its members are read as those of an object.
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/**
 * The editorial component of an answer of the Content Manager, when the type has one: `undefined`
 * for a type made without `withEditorial`. A component that is empty counts as a draft. The edit
 * view's editorial panel reads an entry the same way.
 */
export function editorialOf(data: Record<string, unknown>): EditorialFacts | undefined {
  if (!('editorial' in data)) return undefined
  const component = isObject(data.editorial) ? data.editorial : undefined
  const state = component?.state
  return {
    state: EDITORIAL_STATES.find((each) => each === state) ?? 'draft',
    publishAt: text(component?.publishAt) ?? null,
    note: text(component?.note) ?? null,
  }
}

/** An answer of the Content Manager about one document: its fields and the state of its other version. */
export interface CmAnswer {
  data: Record<string, unknown>
  meta?: { availableStatus?: { updatedAt?: unknown }[] }
}

/** A field of an answer as text; `undefined` when it is empty or not text. */
export const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

/**
 * The document an answer describes, for the builder.
 *
 * @remarks
 * `held` is empty: each caller, the first read and `adopt`, fills it from the blocks of the same
 * answer, which its `fixed` marks are read against.
 *
 * @param documentId - The title of a page that has no title, name or slug.
 */
export function toDocument(answer: CmAnswer, documentId: string): BuilderDocument {
  const { data, meta } = answer
  const site = isObject(data.site) ? data.site : undefined
  const other = meta?.availableStatus?.[0]
  const published = typeof other?.updatedAt === 'string' ? other.updatedAt : undefined
  const updatedAt = text(data.updatedAt)
  return {
    title: text(data.title) ?? text(data.name) ?? text(data.slug) ?? documentId,
    locale: text(data.locale) ?? null,
    pageType: text(data.pageType) ?? ('pageType' in data ? 'standard' : undefined),
    hasPageSettings: 'pageType' in data,
    slug: text(data.slug) ?? '',
    visibility: visibilityOf(data.visibility),
    hasSeo: 'seo' in data,
    seo: seoOf(data.seo),
    site: text(site?.slug),
    siteId: text(site?.documentId),
    siteName: text(site?.name) ?? text(site?.slug),
    samples: Array.isArray(data.templateSamples)
      ? data.templateSamples.filter((sample): sample is string => typeof sample === 'string')
      : [],
    fixed: Array.isArray(data.templateFixed)
      ? data.templateFixed.filter(
          (mark: unknown): mark is { block: string; nth: number } =>
            isObject(mark) && typeof mark.block === 'string' && typeof mark.nth === 'number'
        )
      : [],
    held: [],
    state:
      meta?.availableStatus === undefined || meta.availableStatus.length === 0
        ? 'draft'
        : published && updatedAt && new Date(updatedAt) > new Date(published)
          ? 'modified'
          : 'published',
    editorial: editorialOf(data),
  }
}

/** The settings the Content Manager's answer to a save carries, over what the page showed. */
export function settingsOf(
  saved: Record<string, unknown>,
  now: BuilderDocument
): Partial<BuilderDocument> {
  return {
    slug: text(saved.slug) ?? now.slug,
    pageType: text(saved.pageType) ?? now.pageType,
    visibility: 'visibility' in saved ? visibilityOf(saved.visibility) : now.visibility,
    seo: 'seo' in saved ? seoOf(saved.seo) : now.seo,
    editorial: editorialOf(saved) ?? now.editorial,
  }
}
