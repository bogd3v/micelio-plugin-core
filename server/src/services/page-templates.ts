import type { Core } from '@strapi/strapi'
import { createPage } from '../page-templates/create-page'
import { exportTemplate, importTemplate } from '../page-templates/export-import'
import { inspectPage, saveFromPage } from '../page-templates/from-page'
import { applyToPage, detachPage, pageOffer, switchPage } from '../page-templates/offers'
import {
  getTemplate,
  listTemplates,
  manageTemplates,
  siteOf,
  templateDetail,
} from '../page-templates/read'
import { duplicateTemplate, retireTemplate, updateTemplate } from '../page-templates/store'
import type {
  BlockChoice,
  TemplateDocument,
  TemplateEditable,
  TemplateInspection,
  TemplateManaged,
  TemplateOffer,
  TemplateSummary,
  TemplateSwitchPlan,
} from '../types/page-templates'

/** The site a template belongs to or is made for. */
export interface TemplateSite {
  documentId: string
  slug: string
  /** Its name, when the site was read for a dialog; `null` for a site stored without one. */
  name?: string | null
}

/** What the dialog sends to save a page as a template, or to look at what that would do. */
export interface TemplateRequest {
  site: TemplateSite
  /** The page the template is made from. */
  uid: string
  documentId: string
  locale?: string | null
  name: string
  description?: string
  /** The page types the template is for; the page's own when empty. */
  pageTypes?: string[]
  scope: 'site' | 'cms'
  /** What is kept of each block of the catalogue the page holds, by position; every block as sample text, not fixed, when absent. */
  blocks?: BlockChoice[]
  /**
   * Whether the caller may read the page's draft in the Content Manager, or one `field` of it; the
   * route sets it.
   */
  mayRead?: (draft: Record<string, unknown>, field?: string) => boolean
  /** The name of the admin user who saves, for the template's history. */
  by?: string
}

/** The page the Template tab acts on. */
export interface PageTarget {
  uid: string
  documentId: string
  locale?: string | null
  /** Whether the caller may read the page's draft in the Content Manager; the route sets it. */
  mayRead?: (draft: Record<string, unknown>) => boolean
  /** Whether the caller may write the page's blocks in the Content Manager; the route sets it. */
  mayUpdate?: (draft: Record<string, unknown>, zone: string) => boolean
}

/** What the builder sends to save a new version of a template. */
interface TemplateEdit {
  /** The version the editor read; another one means someone saved first. */
  expectedVersion: number
  /** The blocks as `{ block, content, fixed, data }`. */
  blocks: unknown
}

/** What the gallery sends to make a page from a template. */
export interface PageRequest {
  /** The content type of the page: one made with `withPageSettings`. */
  uid: string
  /** The site the page is made on. */
  site: TemplateSite
  locale?: string
  /** The page's title; the template's name when absent. */
  title?: string
  /** What the Content Manager keeps of the page's data for the caller (its `sanitizeCreateInput`); the route sets it. */
  mayWrite?: (data: Record<string, unknown>) => Promise<Record<string, unknown>>
}

/** The `pageTemplates` service: `strapi.plugin('micelio').service('pageTemplates')`. */
export interface PageTemplatesService {
  /** The site with this `slug`, or `null` when there is none. */
  siteOf(slug: string): Promise<TemplateSite | null>

  /**
   * What the Save as template dialog shows for a page: its blocks with their options, what they
   * weigh and each check, passed or not. It writes nothing and refuses nothing.
   */
  inspect(request: Omit<TemplateRequest, 'name'> & { name?: string }): Promise<TemplateInspection>

  /**
   * Saves a page's blocks as a template at version 1.
   *
   * @throws {@link TemplateError} for a name the site already uses, a block the scope does not
   * allow (naming the site) or a budget the structure alone is over, and `BlockOptionError` for an
   * option the catalogue does not offer.
   */
  save(request: TemplateRequest): Promise<TemplateSummary>

  /** The templates a site may start a page from: its own and the CMS-wide ones that are not retired, by name. */
  list(site: TemplateSite): Promise<TemplateSummary[]>

  /**
   * Every template of a site, retired ones included, with the pages made from each and its history:
   * what the Page templates page lists.
   */
  /**
   * The templates the Page templates page lists, with where each is used.
   *
   * @param mayRead - Whether the caller may read the pages of a page type; the pages (and the count)
   * of a type it may not read are left out.
   */
  manage(site: TemplateSite, mayRead?: (uid: string) => boolean): Promise<TemplateManaged[]>

  /** A template as the builder edits it; `null` when there is none. */
  detail(documentId: string): Promise<TemplateEditable | null>

  /**
   * Saves the builder's blocks as the next version of a template, with what changed since the
   * version before. Nothing is written, and the version stays, when the blocks are the same.
   *
   * @throws {@link TemplateError} for a template of a theme (read-only), another version than the
   * one read, or a refusal of a save.
   */
  update(documentId: string, edit: TemplateEdit, by?: string): Promise<TemplateSummary>

  /** Hides a template from New page (or shows it again); the pages made from it are untouched. */
  retire(documentId: string, retired: boolean): Promise<TemplateSummary>

  /** A copy of a template on `site`, at version 1, under a name the site does not use. */
  duplicate(documentId: string, site: TemplateSite, by?: string): Promise<TemplateSummary>

  /** What the Template tab shows for a page: its template, what changed since, what is fixed. */
  offer(target: PageTarget): Promise<TemplateOffer>

  /**
   * Applies the structure changes of the page's template: adds the new blocks with their sample
   * text, changes an option only where the page kept the old default, and follows the fixed marks.
   * Content and the editor's own changes stay.
   */
  apply(target: PageTarget): Promise<TemplateOffer>

  /**
   * What switching the page to another template keeps, adds and drops; with `isDryRun` false it
   * does it.
   */
  switchTo(
    target: PageTarget,
    templateId: string,
    isDryRun: boolean
  ): Promise<{ plan: TemplateSwitchPlan; offer: TemplateOffer }>

  /** Lifts the page's fixed blocks and stops its offers: the page no longer records a template. */
  detach(target: PageTarget): Promise<TemplateOffer>

  /** The template `documentId`, or `null`. */
  get(documentId: string): Promise<TemplateSummary | null>

  /** The JSON document of a template, which {@link PageTemplatesService.import} reads back. */
  export(documentId: string): Promise<TemplateDocument>

  /**
   * Stores an exported template on a site, as the same template: its name, blocks and version. The
   * checks of a save apply to it.
   *
   * @param raw - The parsed JSON.
   * @param scope - Where it is available; the document's own when absent.
   * @throws {@link TemplateError} for a document that is not a template, or any refusal of a save.
   */
  import(
    raw: unknown,
    site: TemplateSite,
    scope?: 'site' | 'cms',
    by?: string
  ): Promise<TemplateSummary>

  /**
   * Creates a draft page that copies a template's blocks and options: its sample text is recorded so
   * that the page cannot be published until it is replaced, and the page names the template and its version.
   *
   * @throws {@link TemplateError} when the template is not available to the site, or the type cannot hold it.
   */
  createPage(
    templateId: string,
    request: PageRequest
  ): Promise<{ uid: string; documentId: string; locale: string | null }>
}

export default ({ strapi }: { strapi: Core.Strapi }): PageTemplatesService => ({
  siteOf: (slug) => siteOf(strapi, slug),
  inspect: (request) => inspectPage(strapi, request),
  save: (request) => saveFromPage(strapi, request),
  list: (site) => listTemplates(strapi, site),
  get: (documentId) => getTemplate(strapi, documentId),
  export: (documentId) => exportTemplate(strapi, documentId),
  import: (raw, site, scope, by) => importTemplate(strapi, raw, site, scope, by),
  manage: (site, mayRead) => manageTemplates(strapi, site, mayRead),
  detail: (documentId) => templateDetail(strapi, documentId),
  update: (documentId, edit, by) => updateTemplate(strapi, documentId, edit, by),
  retire: (documentId, retired) => retireTemplate(strapi, documentId, retired),
  duplicate: (documentId, site, by) => duplicateTemplate(strapi, documentId, site, by),
  offer: (target) => pageOffer(strapi, target),
  apply: (target) => applyToPage(strapi, target),
  switchTo: (target, templateId, isDryRun) => switchPage(strapi, target, templateId, isDryRun),
  detach: (target) => detachPage(strapi, target),
  createPage: (templateId, request) => createPage(strapi, templateId, request),
})
