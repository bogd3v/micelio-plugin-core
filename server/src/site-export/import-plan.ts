// What an import checks and resolves before it writes anything (`docs/export-format.md`,
// "Integrity" and "Import").
import type { Core, UID } from '@strapi/strapi'
import { z } from 'zod'
import { BlockGroupError } from '../block-groups/error'
import { findGroupViolation } from '../block-groups/rules'
import { findBlockOptionViolation } from '../block-options/rules'
import { findBackgroundSceneExcess } from '../islands/rules'
import { CalloutHeadingError } from '../callout-headings/error'
import { findCalloutHeadingViolation } from '../callout-headings/rules'
import { ProseHeadingError } from '../prose-headings/error'
import { findProseHeadingViolation } from '../prose-headings/rules'
import { SectionAnchorError } from '../section-anchor/error'
import { CodeHighlightError } from '../code-highlight/error'
import { findHighlightViolation } from '../code-highlight/rules'
import { findLogoSvgViolation, stagedSvgRule } from '../logo-svg/check'
import { LogoSvgError } from '../logo-svg/error'
import { TableCellsError } from '../table-cells/error'
import { findCellsViolation } from '../table-cells/rules'
import { ComparisonCellsError } from '../comparison-cells/error'
import { findComparisonViolation } from '../comparison-cells/rules'
import { TabsHeadingError } from '../tabs-headings/error'
import { findTabsHeadingViolation } from '../tabs-headings/rules'
import { ChangelogHeadingError, ChangelogTagsError } from '../changelog-entries/error'
import {
  findChangelogHeadingViolation,
  findChangelogTagsViolation,
} from '../changelog-entries/rules'
import { TestimonialRatingError } from '../testimonial-rating/error'
import { findRatingViolation } from '../testimonial-rating/rules'
import { findAnchorViolation } from '../section-anchor/rules'
import { findBlockNotAllowedIn } from '../block-settings/check'
import { EDITORIAL_ATTRIBUTE } from '../constants/editorial'
import { REUSABLE_BLOCK_UID } from '../constants/reusable-blocks'
import { SITE_UID } from '../constants/site'
import { isEditorial } from '../editorial'
import { reusableBlocksOfSite } from '../reusable-blocks'
import type { StagedArchive } from './archive'
import { deserialiseData, type DeserialiseContext, type RefState } from './deserialise'
import { ExportError } from './errors'
import type { ExistingPolicy, ImportRequest } from './importer'
import { keepBoth } from './keep-both'
import { componentAttributesOf, exportedTypes, type ExportedType } from './model'
import { mayChangeTheme } from '../themes/documents'
import { isContentTypeUid } from '../page-templates/read'
import type { ExportDocument, ExportValue, ExportVersion } from './types'
import { readAs, withMethods } from '../utils/shape'
import { withoutUndefined } from '../utils/without-undefined'

/** A type of the target that the archive holds, with the archive's documents of it. */
export interface ArchivedType extends ExportedType {
  uid: UID.ContentType
  documents: ExportDocument[]
}

/** The target's site, as an import resolves it. */
interface TargetSite {
  documentId: string
  slug: string
  isNew: boolean
}

interface LocalesService {
  getDefaultLocale(): Promise<unknown>
  find(): Promise<unknown>
}

// Strapi stores no default locale until it has one.
const defaultLocaleSchema = z.string().nullish()
// What a row only compares may be `null`: an import goes on without it.
const localeRows = z.array(z.looseObject({ code: z.string().nullish() }))
const roleRows = z.array(z.looseObject({ code: z.string().nullish() }))
const documentRows = z.array(z.looseObject({ documentId: z.string() }))
// An empty column of another site stops no import; the site an import writes to needs both.
const siteRows = z.array(
  z.looseObject({ documentId: z.string().nullish(), slug: z.string().nullish() })
)
const targetSchema = z.looseObject({
  documentId: z.string(),
  slug: z.string(),
  isNew: z.boolean(),
})
/** What an import found out before writing: the archive, its types, the site and what exists. */
export interface Plan {
  staged: StagedArchive
  types: ArchivedType[]
  site: TargetSite
  existing: ExistingPolicy
  /** An existing site keeps its identity: the import does not rewrite its name, hosts or url. */
  keepIdentity: boolean
  /** The site keeps its theme pin and its installed themes, whatever the archive says: the caller may not change them. */
  keepTheme: boolean
  /** Whether the caller may publish a type; unset, nothing is held back. */
  canPublish: ((uid: string) => boolean) | undefined
  defaultLocale: string | null | undefined
  /** `<export name>:<documentId>` of every document the target or the archive holds. */
  targetHas: Set<string>
  inArchive: Set<string>
}

/**
 * Checks the archive against the target and resolves its site, before any write.
 *
 * @throws `ExportError` `exportLocaleMissing`, `exportEditorialInconsistent`,
 * `exportSiteNotFound`, `exportSiteSlugTaken`, `exportHostTaken` or `exportDocumentInvalid`.
 * @throws `TypeError` when the stored `documentId` or `slug` of the site it writes to is `null`.
 */
export async function planImport(
  strapi: Core.Strapi,
  staged: StagedArchive,
  request: ImportRequest
): Promise<Plan> {
  const archived = archivedSite(staged)
  const i18n = strapi.plugin('i18n')
  const service = i18n
    ? readAs(
        withMethods<LocalesService>('getDefaultLocale', 'find'),
        i18n.service('locales'),
        'the locales service'
      )
    : undefined
  const defaultLocale = readAs(
    defaultLocaleSchema,
    await service?.getDefaultLocale(),
    'the default locale'
  )
  const stored = readAs(localeRows, (await service?.find()) ?? [], 'the locales')
  const locales = new Set(stored.map((locale) => locale.code))
  const missing = new Set<string>()
  for (const type of archivedTypes(strapi, staged)) {
    for (const document of type.documents) {
      for (const version of document.versions) {
        if (type.isLocalized && version.locale && !locales.has(version.locale)) {
          missing.add(version.locale)
        }
      }
      if (isEditorial(strapi.contentType(type.uid))) {
        checkEditorial(type, document)
      }
    }
  }
  if (missing.size > 0) {
    throw new ExportError(
      'exportLocaleMissing',
      `The target has no locale ${[...missing].sort().join(', ')}: add it before importing`
    )
  }

  const site = await targetSite(strapi, archived, request)
  const existing = request.existing ?? 'update'
  const written = existing === 'keep-both' ? keepBoth(staged, site) : staged
  const types = archivedTypes(strapi, written)
  const plan: Plan = {
    staged: written,
    types,
    site,
    existing,
    keepIdentity: request.keepIdentity === true,
    keepTheme: !mayChangeTheme(strapi),
    canPublish: request.canPublish,
    defaultLocale,
    targetHas: new Set(),
    inArchive: new Set(),
  }
  const referenced = new Map<string, Set<string>>()
  for (const type of types) {
    for (const document of type.documents) {
      plan.inArchive.add(`${type.name}:${document.documentId}`)
      add(referenced, type.name, document.documentId)
      for (const version of document.versions) collectRefs(version.data, referenced)
    }
  }
  for (const type of all(types, strapi)) {
    const ids = [...(referenced.get(type.name) ?? [])]
    if (ids.length === 0) continue
    const found: unknown = await strapi.db.query(type.uid).findMany({
      select: ['documentId'],
      where: { documentId: { $in: ids } },
    })
    const rows = readAs(documentRows, found, `the documents of ${type.name}`)
    for (const row of rows) plan.targetHas.add(`${type.name}:${row.documentId}`)
  }
  return plan
}

/** The types of the target that the archive holds, in the archive's order, each with its documents. */
function archivedTypes(strapi: Core.Strapi, staged: StagedArchive): ArchivedType[] {
  return exportedTypes(strapi, true).flatMap((type) => {
    const content = staged.contents.get(type.name)
    const { uid } = type
    return content && isContentTypeUid(strapi, uid)
      ? [{ ...type, uid, documents: content.documents }]
      : []
  })
}

/** The one site of an archive and the data of its first version. */
function archivedSite(staged: StagedArchive): {
  documentId: string
  data: Record<string, ExportValue>
} {
  const [site, ...others] = staged.contents.get('site')?.documents ?? []
  if (!site?.versions[0] || others.length > 0) {
    throw new ExportError('exportDocumentInvalid', 'An archive holds exactly one site')
  }
  return { documentId: site.documentId, data: site.versions[0].data }
}

/** Every type of the target, so that a reference to a document the archive does not hold resolves. */
export function all(types: ExportedType[], strapi: Core.Strapi): ExportedType[] {
  const known = new Set(types.map((type) => type.name))
  return [...types, ...exportedTypes(strapi, true).filter((type) => !known.has(type.name))]
}

/**
 * The site an import writes to: the one `into` names, else the archive's own, new or not.
 *
 * @throws `TypeError` when its stored `documentId` or `slug` is `null`.
 */
async function targetSite(
  strapi: Core.Strapi,
  archived: ReturnType<typeof archivedSite>,
  request: ImportRequest
): Promise<TargetSite> {
  // A slug that is not a text is refused later, against its attribute, with the document it is in.
  const slug: unknown = archived.data.slug
  const stored: unknown = await strapi.db.query(SITE_UID).findMany({
    select: ['documentId', 'slug', 'hosts', 'isDefault'],
  })
  const rows = readAs(siteRows, stored, 'the sites')
  const sites = [...new Map(rows.map((row) => [row.documentId, row])).values()]
  let site: z.output<typeof siteRows>[number] & { isNew: boolean }
  if (request.into) {
    const found = sites.find((row) => row.slug === request.into)
    if (!found) throw new ExportError('exportSiteNotFound', `There is no site "${request.into}"`)
    site = { ...found, isNew: false }
  } else {
    const found = sites.find((row) => row.documentId === archived.documentId)
    if (!found && sites.some((row) => row.slug === slug)) {
      throw new ExportError(
        'exportSiteSlugTaken',
        `Another site has the slug "${String(slug)}": import into it with \`into\``
      )
    }
    site = found
      ? { ...found, isNew: false }
      : { documentId: archived.documentId, slug: String(slug), isNew: true }
  }
  // Only a site the import writes takes the archive's hosts: with `skip`, `keep-both` and
  // `keepIdentity` an existing site keeps its own.
  const writesHosts =
    site.isNew || ((request.existing ?? 'update') === 'update' && request.keepIdentity !== true)
  const hosts = new Set(
    writesHosts ? asStrings(archived.data.hosts).map((host) => host.toLowerCase()) : []
  )
  for (const other of sites) {
    if (other.documentId === site.documentId) continue
    const shared = asStrings(other.hosts).find((host) => hosts.has(host.toLowerCase()))
    if (shared) throw new ExportError('exportHostTaken', `Another site has the host ${shared}`)
  }
  return readAs(targetSchema, site, 'the site the import writes to')
}

function checkEditorial(type: ExportedType, document: ExportDocument): void {
  const locales = new Set(document.versions.map((version) => version.locale))
  for (const locale of locales) {
    const versions = document.versions.filter((version) => version.locale === locale)
    const draft = versions.find((version) => version.status === 'draft')
    const isPublished = versions.some((version) => version.status === 'published')
    const editorial: unknown = draft?.data[EDITORIAL_ATTRIBUTE]
    const { state }: { state?: unknown } = editorial ?? {}
    if (!draft || (state === 'published') !== isPublished) {
      throw new ExportError(
        'exportEditorialInconsistent',
        `${type.name} ${document.documentId} (${locale ?? 'no locale'}) is in state ` +
          `"${String(state)}" ${isPublished ? 'with' : 'without'} a published version`
      )
    }
  }
}

/**
 * A dry run of the deserialisation of every version, so that a version that does not fit the
 * target's schema refuses the archive before any write.
 *
 * @returns The references that resolve nowhere.
 * @throws `ExportError` `exportDocumentInvalid`, also for a block the target's site disabled or
 * does not allow on the page's type (`blockNotAllowed` at save), and for a reference to a reusable
 * block of another site of the target (`reusableBlockOtherSite` at save).
 */
export async function validate(strapi: Core.Strapi, plan: Plan): Promise<number> {
  // No file is stored yet: a media value is the position of its file in the archive's index.
  const positions = new Map(plan.staged.media.map((entry, index) => [entry.sha256, index]))
  const context = deserialiseContext(strapi, plan, positions, undefined)
  const foreign = await foreignReusableBlocks(strapi, plan)
  let missing = 0
  for (const type of plan.types) {
    for (const document of type.documents) {
      for (const version of document.versions) {
        const where = `${type.name} ${document.documentId} (${version.locale ?? 'no locale'})`
        const refs = new Map<string, Set<string>>()
        collectRefs(version.data, refs)
        for (const [name, ids] of refs) {
          const other = [...ids].find((id) => foreign.has(`${name}:${id}`))
          if (other) {
            throw new ExportError(
              'exportDocumentInvalid',
              `${where}: the reusable block ${other} belongs to another site of the target`
            )
          }
        }
        const result = deserialiseData(type.attributes, version.data, context, where)
        missing += result.missing
        checkBlockOptions(type, result.data, where)
        await checkSvgImages(plan, type, result.data, where)
        await checkBlocksAllowed(strapi, plan, type, document, version, result.data, where)
      }
    }
  }
  return missing
}

// The references to reusable blocks the archive does not hold and the target holds under another
// site, as `<export name>:<documentId>`: a page references only its own site's (ADR-0022).
async function foreignReusableBlocks(strapi: Core.Strapi, plan: Plan): Promise<Set<string>> {
  const name = all(plan.types, strapi).find((type) => type.uid === REUSABLE_BLOCK_UID)?.name
  if (!name) return new Set()
  const ids = [...plan.targetHas]
    .filter((key) => key.startsWith(`${name}:`) && !plan.inArchive.has(key))
    .map((key) => key.slice(name.length + 1))
  const own = await reusableBlocksOfSite(strapi, ids, plan.site.documentId)
  return new Set(ids.filter((id) => !own.has(id)).map((id) => `${name}:${id}`))
}

// The save of the importer refuses an option the catalogue does not allow (ADR-0018); checking it
// here refuses the archive before any write instead of halfway through.
function checkBlockOptions(type: ExportedType, data: Record<string, unknown>, where: string): void {
  const zones: Record<string, unknown[]> = {}
  for (const [name, attribute] of Object.entries(type.attributes)) {
    const zone = data[name]
    if ((attribute as { type?: string }).type !== 'dynamiczone' || !Array.isArray(zone)) continue
    zones[name] = zone
    const excess = findBackgroundSceneExcess(zone)
    if (excess) {
      throw new ExportError(
        'exportDocumentInvalid',
        `${where}.${name}: the page holds ${excess.count} ${excess.block} blocks with variant ` +
          `background and may hold ${excess.limit}`
      )
    }
    const violation = findBlockOptionViolation(zone)
    if (!violation) continue
    const allowed = violation.allowed.length ? `; allowed: ${violation.allowed.join(', ')}` : ''
    throw new ExportError(
      'exportDocumentInvalid',
      `${where}.${name}: the ${violation.block} block does not allow that value for ` +
        `${violation.option}${allowed}`
    )
  }
  // The same rule as the save: an anchor that is not a kebab-case slug, or that two blocks of the page share.
  const anchor = findAnchorViolation(zones)
  if (anchor) {
    throw new ExportError(
      'exportDocumentInvalid',
      `${where}: ${new SectionAnchorError(anchor).message}`
    )
  }
  // And the heading rule of a `prose` body.
  const heading = findProseHeadingViolation(zones)
  if (heading) {
    throw new ExportError(
      'exportDocumentInvalid',
      `${where}: ${new ProseHeadingError(heading).message}`
    )
  }
  // And the body of a `callout`, which takes no heading.
  const calloutHeading = findCalloutHeadingViolation(zones)
  if (calloutHeading) {
    throw new ExportError(
      'exportDocumentInvalid',
      `${where}: ${new CalloutHeadingError(calloutHeading).message}`
    )
  }
  // And the body of each tab of a `tabs`, which takes none either.
  const tabsHeading = findTabsHeadingViolation(zones)
  if (tabsHeading) {
    throw new ExportError(
      'exportDocumentInvalid',
      `${where}: ${new TabsHeadingError(tabsHeading).message}`
    )
  }
  // And the entries of a `changelog`: no heading in a body, and each tag once.
  const changelogHeading = findChangelogHeadingViolation(zones)
  if (changelogHeading) {
    throw new ExportError(
      'exportDocumentInvalid',
      `${where}: ${new ChangelogHeadingError(changelogHeading).message}`
    )
  }
  const changelogTags = findChangelogTagsViolation(zones)
  if (changelogTags) {
    throw new ExportError(
      'exportDocumentInvalid',
      `${where}: ${new ChangelogTagsError(changelogTags).message}`
    )
  }
  // And the rating of a testimonial.
  const rating = findRatingViolation(zones)
  if (rating) {
    throw new ExportError(
      'exportDocumentInvalid',
      `${where}: ${new TestimonialRatingError(rating).message}`
    )
  }
  // And a highlighted line of a `code` block.
  const highlight = findHighlightViolation(zones)
  if (highlight) {
    throw new ExportError(
      'exportDocumentInvalid',
      `${where}: ${new CodeHighlightError(highlight).message}`
    )
  }
  // And the cells of each row of a `table` block, one per column.
  const cells = findCellsViolation(zones)
  if (cells) {
    throw new ExportError(
      'exportDocumentInvalid',
      `${where}: ${new TableCellsError(cells).message}`
    )
  }
  // And the cells of each row of a `comparison` block, with the text of a `text` one.
  const comparison = findComparisonViolation(zones)
  if (comparison) {
    throw new ExportError(
      'exportDocumentInvalid',
      `${where}: ${new ComparisonCellsError(comparison).message}`
    )
  }
  // And the groups of ADR-0022: one run each, with one tone.
  const group = findGroupViolation(zones)
  if (group) {
    throw new ExportError(
      'exportDocumentInvalid',
      `${where}: ${new BlockGroupError(group).message}`
    )
  }
}

// The save of the importer refuses a logo or a badge whose SVG image breaks a rule of ADR-0021, section 4
// (`logoSvgInvalid`); here the image is read from the archive, before its media is stored.
async function checkSvgImages(
  plan: Plan,
  type: ArchivedType,
  data: Record<string, unknown>,
  where: string
): Promise<void> {
  const zones: Record<string, unknown[]> = {}
  for (const [name, attribute] of Object.entries(type.attributes)) {
    const zone = data[name]
    if (attribute.type === 'dynamiczone' && Array.isArray(zone)) zones[name] = zone
  }
  const { media } = plan.staged
  const violation = await findLogoSvgViolation(zones, (image) =>
    stagedSvgRule(typeof image === 'number' ? media[image] : undefined)
  )
  if (violation) {
    throw new ExportError(
      'exportDocumentInvalid',
      `${where}: ${new LogoSvgError(violation).message}`
    )
  }
}

// The save of the importer refuses a block the target's site disabled or does not allow on the
// page's type, or whose module it has off (`blockNotAllowed`); checking it here refuses the archive
// before any write. A site the import creates has no settings, but it brings its `modules`, and so
// does an `update` of an existing one: their pages are checked against the archive's. A document the policy leaves alone is not written.
async function checkBlocksAllowed(
  strapi: Core.Strapi,
  plan: Plan,
  type: ArchivedType,
  document: ExportDocument,
  version: ExportVersion,
  data: Record<string, unknown>,
  where: string
): Promise<void> {
  if (type.uid === SITE_UID) return
  const isThere = plan.targetHas.has(`${type.name}:${document.documentId}`)
  if (isThere && plan.existing === 'skip') return
  const violation = await findBlockNotAllowedIn(
    strapi,
    withoutUndefined({
      uid: type.uid,
      action: isThere && plan.existing === 'update' ? 'update' : 'create',
      site: { documentId: plan.site.documentId, slug: plan.site.slug },
      documentId: document.documentId,
      locale: version.locale ?? undefined,
      data,
      // The site's modules are the archive's when the import creates the site or rewrites it
      // (`update`, which writes the site document before the pages); else the stored ones.
      ...(plan.site.isNew || plan.existing === 'update' ? { modules: siteData(plan).modules } : {}),
    })
  )
  if (!violation) return
  throw new ExportError(
    'exportDocumentInvalid',
    `${where}: the ${violation.block} block ` +
      (violation.reason === 'moduleOff'
        ? `needs the ${violation.module} module, which is off on the target site`
        : violation.reason === 'disabled'
          ? 'is disabled on the target site'
          : `is not allowed on ${violation.pageType} pages of the target site`)
  )
}

/**
 * How references and media resolve on the target.
 *
 * @param written - The documents written so far; without it, every document of the archive counts
 * as there, for {@link validate}.
 */
export function deserialiseContext(
  strapi: Core.Strapi,
  plan: Plan,
  files: Map<string, number>,
  written: Set<string> | undefined
): DeserialiseContext {
  const names = new Map(all(plan.types, strapi).map((type) => [type.uid, type.name]))
  const media = new Set(plan.staged.media.map((entry) => entry.sha256))
  return {
    componentAttributes: (uid) => componentAttributesOf(strapi, uid),
    exportNameOf: (uid) => names.get(uid),
    // Without `written`, a check before any write: every document of the archive counts as there.
    refState(name, documentId): RefState {
      const key = `${name}:${documentId}`
      if (written?.has(key) || (plan.targetHas.has(key) && !plan.inArchive.has(key))) {
        return 'present'
      }
      if (plan.inArchive.has(key)) return written ? 'later' : 'present'
      return 'missing'
    },
    fileOf: (sha256) => files.get(sha256),
    hasMedia: (sha256) => media.has(sha256),
  }
}

/** The data of the archive's site, in its first version. */
export function siteData(plan: Plan): Record<string, ExportValue> {
  return archivedSite(plan.staged).data
}

/** The role codes of a site's `editorialPolicy` that no admin role of the target has. */
export async function unknownRoles(
  strapi: Core.Strapi,
  site: Record<string, unknown>
): Promise<string[]> {
  const policy = site.editorialPolicy
  if (!policy || typeof policy !== 'object') return []
  const codes = new Set(Object.values(policy).flatMap((roles: unknown) => asStrings(roles)))
  const found: unknown = await strapi.db.query('admin::role').findMany({ select: ['code'] })
  const roles = readAs(roleRows, found, 'the admin roles')
  const known = new Set(roles.map((role) => role.code))
  return [...codes].filter((code) => !known.has(code)).sort()
}

function collectRefs(value: unknown, refs: Map<string, Set<string>>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectRefs(item, refs)
  } else if (value && typeof value === 'object') {
    const { ref, documentId } = value as { ref?: unknown; documentId?: unknown }
    if (typeof ref === 'string' && typeof documentId === 'string') add(refs, ref, documentId)
    else for (const item of Object.values(value)) collectRefs(item, refs)
  }
}

function add(map: Map<string, Set<string>>, key: string, value: string): void {
  map.set(key, (map.get(key) ?? new Set()).add(value))
}

function asStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}
