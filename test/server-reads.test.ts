// What the rest of the server reads of Strapi, the database and a request is checked (#356): a shape
// the code cannot use is refused, naming the source and the path and never a value, and the NULLs the
// code tolerates stay accepted. A theme index kept in another shape is no index.
import type { Core, Modules } from '@strapi/strapi'
import type { Context } from 'koa'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { readAbout } from '../server/src/about/read'
import { registerBlocksPermissions } from '../server/src/block-settings/permissions'
import { registerComponents } from '../server/src/components'
import { SITE_UID } from '../server/src/constants/site'
import aboutController from '../server/src/controllers/about'
import previewController from '../server/src/controllers/preview'
import redirectsController from '../server/src/controllers/redirects'
import statusController from '../server/src/controllers/status'
import { registerReviewPermission } from '../server/src/editorial/permissions'
import { createExtensionRegistry } from '../server/src/extensions/registry'
import { ensureSiteSections } from '../server/src/extensions/site-sections'
import { readHostFacts } from '../server/src/host-check/facts'
import siteScope from '../server/src/middlewares/site-scope'
import { renameLegacyUids } from '../server/src/migrations/rename-legacy-uids'
import { backfillSite } from '../server/src/migrations/site-backfill'
import { registerPreviewPermission } from '../server/src/preview/permissions'
import register from '../server/src/register'
import { namedSites, siteScopeDocuments } from '../server/src/site-scope/documents'
import { siteCreatedHook } from '../server/src/sites/hooks'
import { siteRules } from '../server/src/sites/rules'
import { registerStatusPermission } from '../server/src/status/permissions'
import { readSites } from '../server/src/status/read'
import { themeDocuments } from '../server/src/themes/documents'
import { registerThemesPermission } from '../server/src/themes/permissions'
import { readSiteThemes, readThemes, readThemeSite, revertTarget } from '../server/src/themes/read'
import { EMPTY_PIN } from '../server/src/themes/rules'
import { registerTransferPermissions } from '../server/src/transfers/permissions'
import { readAs } from '../server/src/utils/shape'

type DocumentContext = Parameters<Modules.Documents.Middleware.Middleware>[0]
type DocumentNext = Parameters<Modules.Documents.Middleware.Middleware>[1]
type RouteMiddleware = (ctx: Context, next: () => Promise<void>) => Promise<void>

/** The rest of a document middleware's chain, answering `value`. */
const nextOf = (value: unknown): DocumentNext =>
  readAs(z.custom<DocumentNext>(), () => Promise.resolve(value), 'the stub')
/** The `site-scope` route middleware of `strapi`. */
const siteScopeOf = (strapi: Core.Strapi): RouteMiddleware =>
  readAs(z.custom<RouteMiddleware>(), siteScope({}, { strapi }), 'the middleware')

const PAGE = 'api::page.page'

/** A `strapi` with only what the test gives it. */
const strapiOf = (value: object): Core.Strapi => readAs(z.custom<Core.Strapi>(), value, 'the stub')
const contextOf = (value: object): Context => readAs(z.custom<Context>(), value, 'the stub')
const documentContextOf = (value: object): DocumentContext =>
  readAs(z.custom<DocumentContext>(), value, 'the stub')

const shape = (source: string) => `[micelio] unexpected shape of ${source}`

/** A `db.query` whose `findMany` and `findOne` answer the rows given for each UID, `[]` and `null` otherwise. */
function queryOf(rows: Record<string, unknown>, one: Record<string, unknown> = {}) {
  return (uid: string) => ({
    findMany: () => Promise.resolve(rows[uid] ?? []),
    findOne: () => Promise.resolve(one[uid] ?? null),
    count: () => Promise.resolve(0),
    update: () => Promise.resolve({}),
    updateMany: () => Promise.resolve({ count: 0 }),
    delete: () => Promise.resolve({}),
  })
}

/** The services of `strapi.plugin(name).service(name)`, by name, whatever the plugin. */
function pluginOf(services: Record<string, unknown>) {
  return () => ({ service: (name: string) => services[name] })
}

const locales = { getDefaultLocale: () => Promise.resolve('en') }

describe('what Strapi hands the plugin', () => {
  it.each([
    registerBlocksPermissions,
    registerReviewPermission,
    registerPreviewPermission,
    registerStatusPermission,
    registerThemesPermission,
    registerTransferPermissions,
  ])('refuses a permission service without registerMany (%o)', async (registerPermission) => {
    const strapi = strapiOf({ service: () => ({ actionProvider: {} }) })
    await expect(registerPermission(strapi)).rejects.toThrow(
      `${shape('the permission service')}: actionProvider`
    )
  })

  it('refuses a component registry without add', () => {
    const strapi = strapiOf({ get: () => ({}) })
    expect(() => registerComponents(strapi)).toThrow(shape('the component registry'))
  })

  it('refuses a content type registry without extend', () => {
    const strapi = strapiOf({
      components: { 'acme.box': {} },
      db: { metadata: { has: () => false } },
      get: () => ({}),
    })
    const registry = createExtensionRegistry(strapi)
    expect(() =>
      registry.registerSiteSection({
        id: 'acme',
        component: 'acme.box',
        label: { en: 'Acme', es: 'Acme' },
        panel: 'acme.panel',
        permission: 'plugin::acme.read',
      })
    ).toThrow(shape('the content type registry'))
  })

  it('refuses a beforeSync hook without register', () => {
    // Every other call of the register phase gets a function that answers itself.
    const anything: object = new Proxy(() => undefined, {
      get: (_target, name) => (name === 'then' ? undefined : anything),
      apply: () => anything,
    })
    const strapi = strapiOf(
      new Proxy(
        { hook: () => ({}), contentTypes: {}, components: {} },
        {
          get: (target, name): unknown => {
            const own: unknown = Reflect.get(target, name)
            return Reflect.has(target, name) ? own : anything
          },
        }
      )
    )
    expect(() => register({ strapi })).toThrow(shape('the hook strapi::content-types.beforeSync'))
  })
})

describe('the state of an admin request', () => {
  it('refuses an ability without can on the status page', async () => {
    const strapi = strapiOf({})
    const ctx = contextOf({ state: { userAbility: {} } })
    await expect(statusController({ strapi }).find(ctx)).rejects.toThrow(
      shape('the ability of the request')
    )
  })

  it('refuses a refresh of the About page with no admin user', async () => {
    const strapi = strapiOf({})
    const ctx = contextOf({ state: {} })
    await expect(aboutController({ strapi }).refresh(ctx)).rejects.toThrow(shape('the admin user'))
  })
})

describe('the migrations', () => {
  // Every table exists, and only the one named answers rows.
  const legacyStrapi = (uid: string, rows: unknown[]) =>
    strapiOf({
      contentTypes: {},
      log: { info: vi.fn() },
      db: {
        metadata: { has: () => true, get: () => ({ tableName: 'table' }) },
        getSchemaConnection: () => ({ hasTable: () => Promise.resolve(true) }),
        query: queryOf({ [uid]: rows }),
      },
    })

  it.each([
    [
      'plugin::users-permissions.permission',
      { id: 1, action: 7 },
      'the permissions of plugin::users-permissions.permission: 0.action',
    ],
    [
      'admin::permission',
      { id: 1, action: 'read', role: { id: '2' } },
      'the permissions of the admin roles: 0.role.id',
    ],
    ['strapi::core-store', { id: 1, key: null }, 'the content manager layouts: 0.key'],
  ])('refuses a row of %s it could not move', async (uid, row, source) => {
    await expect(renameLegacyUids(legacyStrapi(uid, [row]))).rejects.toThrow(shape(source))
  })

  it('refuses a default site whose id is not a number', async () => {
    const strapi = strapiOf({ db: { query: queryOf({}, { [SITE_UID]: { id: '1' } }) } })
    await expect(backfillSite(strapi)).rejects.toThrow(`${shape('the default site')}: id`)
  })

  it('refuses a category with no site whose id is not a number', async () => {
    const strapi = strapiOf({
      db: {
        query: queryOf({ 'plugin::micelio.category': [{ id: null }] }, { [SITE_UID]: { id: 1 } }),
      },
    })
    await expect(backfillSite(strapi)).rejects.toThrow(
      shape('the rows of plugin::micelio.category with no site')
    )
  })
})

describe('the rows of the sites', () => {
  const site = { documentId: 's1', slug: 'main', isDefault: true, locale: 'en' }
  const sitesStrapi = (rows: unknown[], more: object = {}) =>
    strapiOf({
      plugin: pluginOf({ locales }),
      db: { query: queryOf({ [SITE_UID]: rows }) },
      ...more,
    })

  it.each([
    ['documentId', { ...site, documentId: null }],
    ['slug', { ...site, slug: null }],
  ])('refuses a site with a NULL %s on the status page', async (path, row) => {
    await expect(readSites(sitesStrapi([row]))).rejects.toThrow(
      `${shape('the rows of the sites')}: 0.${path}`
    )
  })

  it('accepts a site with NULL name, url, locale and isDefault', async () => {
    const row = {
      documentId: 's1',
      slug: 'main',
      name: null,
      url: null,
      locale: null,
      isDefault: null,
    }
    await expect(readSites(sitesStrapi([row]))).resolves.toEqual([
      { documentId: 's1', name: 'main', slug: 'main', hosts: [], isDefault: false, origin: null },
    ])
  })

  it('refuses a default site with a NULL slug on the About page', async () => {
    const strapi = sitesStrapi([{ ...site, slug: null }], {
      config: { get: (_key: string, fallback?: unknown) => fallback },
      contentTypes: {},
      db: {
        config: { connection: { client: 'sqlite' } },
        connection: { raw: () => Promise.reject(new Error('no database')) },
        query: queryOf({ [SITE_UID]: [{ ...site, slug: null }] }),
      },
    })
    await expect(readAbout(strapi, undefined)).rejects.toThrow(
      `${shape('the default site')}: 0.slug`
    )
  })

  it('refuses a site with a NULL documentId in the sites of a content API request', async () => {
    const strapi = sitesStrapi([{ ...site, documentId: null }])
    const middleware = siteScopeOf(strapi)
    const ctx = contextOf({ query: {}, request: { hostname: 'main.test' }, state: {} })
    await expect(middleware(ctx, () => Promise.resolve())).rejects.toThrow(
      `${shape('the sites of the request')}: 0.documentId`
    )
  })

  it('refuses a site with a NULL documentId when it gives the sites their sections', async () => {
    const extensions = { siteSections: () => [{ id: 'acme' }], siteSectionAttribute: () => 'acme' }
    const strapi = strapiOf({
      plugin: pluginOf({ locales, extensions }),
      db: { query: queryOf({ [SITE_UID]: [{ documentId: null, locale: 'en' }] }) },
    })
    await expect(ensureSiteSections(strapi)).rejects.toThrow(
      `${shape('the rows of the sites in the default locale')}: 0.documentId`
    )
  })

  it('refuses a site address that is not text in the host check', async () => {
    const strapi = strapiOf({
      config: { get: (_key: string, fallback?: unknown) => fallback },
      dirs: { app: { root: '/nonexistent' } },
      plugin: () => undefined,
      db: { query: queryOf({ [SITE_UID]: [{ url: 7 }] }) },
    })
    await expect(readHostFacts(strapi)).rejects.toThrow(
      `${shape('the addresses of the sites')}: 0.url`
    )
  })

  it('refuses the hosts of other sites that are not rows', async () => {
    const strapi = strapiOf({ db: { query: queryOf({ [SITE_UID]: ['main.test'] }) } })
    const context = documentContextOf({
      uid: SITE_UID,
      action: 'create',
      params: { data: { hosts: ['other.test'] } },
    })
    await expect(siteRules(strapi)(context, nextOf({}))).rejects.toThrow(
      shape('the hosts of the other sites')
    )
  })
})

describe('the site of a localised document', () => {
  const scoped = {
    pluginOptions: { micelio: { siteScoped: true }, i18n: { localized: true } },
    attributes: {},
  }
  const documentStrapi = (rows: unknown[], one: Record<string, unknown> = {}) =>
    strapiOf({
      contentType: () => scoped,
      requestContext: { get: () => undefined },
      db: { query: queryOf({ [PAGE]: rows }, one) },
    })

  it('refuses another locale whose site has a NULL documentId', async () => {
    const strapi = documentStrapi([{ locale: 'fr', site: { id: 1, documentId: null } }])
    const context = documentContextOf({
      uid: PAGE,
      action: 'update',
      params: { documentId: 'p1', locale: 'en', data: { title: 'A' } },
    })
    await expect(siteScopeDocuments(strapi)(context, nextOf({}))).rejects.toThrow(
      `${shape(`the locales of a document of ${PAGE}`)}: 0.site.documentId`
    )
  })

  it('refuses a row it repairs whose id is not a number', async () => {
    const strapi = documentStrapi([{ id: '1', locale: 'en', site: null }])
    const context = documentContextOf({
      uid: PAGE,
      action: 'publish',
      params: { documentId: 'p1', locale: 'en' },
    })
    await expect(siteScopeDocuments(strapi)(context, nextOf({}))).rejects.toThrow(
      `${shape(`the rows of a document of ${PAGE}`)}: 0.id`
    )
  })

  it('refuses a site named by id whose documentId is not text', async () => {
    const strapi = documentStrapi([], { [SITE_UID]: { documentId: 7 } })
    await expect(namedSites(strapi, 7)).rejects.toThrow(
      `${shape('the site a relation names')}: documentId`
    )
  })
})

describe('a created site', () => {
  it('refuses the answer of a create that is no site', async () => {
    const strapi = strapiOf({})
    const context = documentContextOf({ uid: SITE_UID, action: 'create', params: {} })
    await expect(siteCreatedHook(strapi)(context, nextOf(null))).rejects.toThrow(
      shape('the created site')
    )
  })
})

describe('the routes of the content API', () => {
  const ctxOf = (more: object) =>
    contextOf({
      get: () => '',
      set: vi.fn(),
      state: { micelio: { site: { documentId: 's1' } } },
      ...more,
    })

  it('refuses a redirect whose locale is not text', async () => {
    const strapi = strapiOf({
      documents: () => ({
        findMany: () => Promise.resolve([{ from: '/a', to: '/b', entryLocale: 7 }]),
      }),
    })
    await expect(redirectsController({ strapi }).find(ctxOf({}))).rejects.toThrow(
      `${shape('the redirects of the site')}: 0.entryLocale`
    )
  })

  const grant = {
    contentType: PAGE,
    entryDocumentId: 'p1',
    entryLocale: null,
    entryVersion: '2026-01-01T00:00:00.000Z',
    siteDocumentId: 's1',
    actor: 'system',
  }
  const previewStrapi = (binding: object, findOne: () => Promise<unknown>) =>
    strapiOf({
      plugin: pluginOf({ preview: { resolveGrant: () => Promise.resolve(binding) } }),
      contentTypes: { [PAGE]: { uid: PAGE, attributes: {}, options: {}, pluginOptions: {} } },
      contentType: () => ({ uid: PAGE, attributes: {}, options: {}, pluginOptions: {} }),
      contentAPI: { sanitize: { query: (query: unknown) => Promise.resolve(query) } },
      documents: () => ({ findOne }),
      db: { query: queryOf({}) },
    })
  const draftCtx = () => ctxOf({ get: () => 'grant', query: { documentId: 'p1' } })

  it('refuses a preview grant of a type the host does not have', async () => {
    const strapi = previewStrapi({ ...grant, contentType: 'api::none.none' }, () =>
      Promise.resolve(null)
    )
    await expect(previewController({ strapi }).draft(draftCtx())).rejects.toThrow(
      shape('the type of the preview grant')
    )
  })

  it('refuses a draft of a system grant whose version is not a date', async () => {
    const findOne = vi
      .fn()
      .mockResolvedValueOnce({ id: 1, documentId: 'p1' })
      .mockResolvedValueOnce({ updatedAt: true })
    const strapi = previewStrapi(grant, findOne)
    await expect(previewController({ strapi }).draft(draftCtx())).rejects.toThrow(
      `${shape('the version of the draft to preview')}: updatedAt`
    )
  })
})

describe('the themes of a site', () => {
  const siteRow = {
    id: 1,
    documentId: 's1',
    slug: 'main',
    isDefault: true,
    locale: 'en',
    theme: null,
  }
  const site = {
    id: 1,
    documentId: 's1',
    locale: 'en',
    slug: 'main',
    name: 'main',
    isDefault: true,
    origin: null,
    theme: null,
  }

  it('refuses a site with a NULL slug', async () => {
    const strapi = strapiOf({
      db: { query: queryOf({ [SITE_UID]: [{ ...siteRow, slug: null }] }) },
    })
    await expect(readThemeSite(strapi, 'main')).rejects.toThrow(
      `${shape('the site of the themes')}: 0.slug`
    )
  })

  it('refuses a stored site with a NULL slug when a write changes it', async () => {
    const strapi = strapiOf({
      requestContext: { get: () => undefined },
      db: { query: queryOf({}, { [SITE_UID]: { id: 1, slug: null, theme: null } }) },
    })
    const context = documentContextOf({
      uid: SITE_UID,
      action: 'update',
      params: { documentId: 's1', data: {} },
    })
    await expect(themeDocuments(strapi)(context, nextOf({}))).rejects.toThrow(
      `${shape('the stored site')}: slug`
    )
  })

  it('refuses a last activation that is not a row', async () => {
    const strapi = strapiOf({
      db: { query: queryOf({}, { 'plugin::micelio.theme-activation': 'activate' }) },
    })
    await expect(revertTarget(strapi, site, EMPTY_PIN)).rejects.toThrow(
      shape('the last activation of the site')
    )
  })

  it('refuses a draft with a NULL documentId among the pages of the preview', async () => {
    const pageType = {
      uid: PAGE,
      attributes: { title: { type: 'string' } },
      pluginOptions: { micelio: { siteScoped: true, pageSettings: true } },
    }
    const strapi = strapiOf({
      plugin: pluginOf({ locales }),
      contentTypes: { [PAGE]: pageType },
      store: { get: () => Promise.resolve(null), set: vi.fn() },
      db: {
        query: queryOf({
          [SITE_UID]: [siteRow],
          [PAGE]: [{ documentId: null, updatedAt: '2026-01-01T00:00:00.000Z' }],
        }),
      },
    })
    await expect(readThemes(strapi, 'main')).rejects.toThrow(
      `${shape(`the drafts of ${PAGE}`)}: 0.documentId`
    )
  })

  it('reads a kept index in another shape as no index', async () => {
    const strapi = strapiOf({
      store: { get: () => Promise.resolve({ builtIn: 'theme-a', themes: [] }), set: vi.fn() },
    })
    await expect(readSiteThemes(strapi, { documentId: 's1', origin: null })).resolves.toEqual({
      status: null,
      catalogue: null,
      index: null,
    })
  })

  it('keeps a kept index in the shape of one', async () => {
    const index = {
      builtIn: [{ id: 'theme-a', version: '1.0.0' }],
      themes: [
        {
          id: 'theme-b',
          versions: [
            { version: '1.0.0', digest: 'sha256:b', status: 'passed', code: false, runs: true },
          ],
        },
      ],
    }
    const strapi = strapiOf({ store: { get: () => Promise.resolve(index), set: vi.fn() } })
    await expect(readSiteThemes(strapi, { documentId: 's1', origin: null })).resolves.toEqual({
      status: null,
      catalogue: null,
      index,
    })
  })
})
