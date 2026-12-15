// What the site export and the Export and import page read of Strapi is checked: a shape the code
// cannot use is refused, naming the source and the path and never a value, and every NULL the code
// tolerates stays accepted (#354).
import { createHash } from 'node:crypto'
import { Writable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import type { Core } from '@strapi/strapi'
import type { Context } from 'koa'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { REDIRECT_UID } from '../server/src/constants/page-settings'
import { SITE_UID } from '../server/src/constants/site'
import { TRANSFER_UID } from '../server/src/constants/transfer'
import transfersController from '../server/src/controllers/transfers'
import transfersService, { type Operator } from '../server/src/services/transfers'
import { ExportError } from '../server/src/site-export/errors'
import { exportSite } from '../server/src/site-export/exporter'
import { digestFile, openFile } from '../server/src/site-export/media'
import { attributesOf, siteRowsOf, type ExportedType } from '../server/src/site-export/model'
import { redirectsOf } from '../server/src/site-export/redirects'
import {
  serialiseData,
  toTimestamp,
  type Attributes,
  type SerialiseContext,
} from '../server/src/site-export/serialise'
import { countSite } from '../server/src/transfers/summary'
import { readAs } from '../server/src/utils/shape'

const shape = (path: string) => new TypeError(`[micelio] unexpected shape of ${path}`)
const asStrapi = (value: unknown) => readAs(z.custom<Core.Strapi>(), value, 'the stub')

const SITE_TYPE = {
  uid: SITE_UID,
  info: { singularName: 'site' },
  options: {},
  pluginOptions: {},
  attributes: { name: { type: 'string' }, slug: { type: 'string' }, logo: { type: 'media' } },
}
const SITE_ROW = { id: 1, documentId: 's1', slug: 'default', name: 'Default', logo: null }

interface ExportStub {
  /** The rows of the site, of the folders and of the redirects. */
  site?: unknown[]
  folders?: unknown[]
  redirects?: unknown[]
  /** The upload provider. */
  provider?: unknown
  /** What `strapi.plugin('i18n').service(name)` answers, by name; no i18n without it. */
  i18n?: Record<string, unknown>
}

/** A `strapi` with the site type alone, no export section, and the given answers. */
function exportStrapi(stub: ExportStub = {}) {
  const tables: Record<string, unknown[]> = {
    [SITE_UID]: stub.site ?? [SITE_ROW],
    'plugin::upload.folder': stub.folders ?? [],
    [REDIRECT_UID]: stub.redirects ?? [],
  }
  const plugins: Record<string, unknown> = {
    micelio: { service: () => ({ exportSections: () => [] }) },
    upload: { provider: stub.provider },
    ...(stub.i18n ? { i18n: { service: (name: string) => stub.i18n?.[name] } } : {}),
  }
  return asStrapi({
    contentTypes: { [SITE_UID]: SITE_TYPE },
    contentType: (uid: string) => (uid === SITE_UID ? SITE_TYPE : undefined),
    components: {},
    config: { get: () => '5.0.0' },
    dirs: { static: { public: '/nowhere' } },
    log: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
    plugin: (name: string) => plugins[name],
    db: {
      query: (uid: string) => ({ findMany: () => Promise.resolve(tables[uid] ?? []) }),
    },
  })
}

const sink = () =>
  new Writable({
    write(_chunk, _encoding, done) {
      done()
    },
  })
const exportOf = (stub: ExportStub) => exportSite(exportStrapi(stub), { site: 'default' }, sink())

describe('the site an export is made of', () => {
  it('writes the archive of a site with no media, folder or redirect', async () => {
    await expect(exportOf({})).resolves.toMatchObject({
      site: { documentId: 's1', slug: 'default' },
      theme: null,
    })
  })

  it('refuses a site whose documentId is NULL', async () => {
    await expect(exportOf({ site: [{ ...SITE_ROW, documentId: null }] })).rejects.toThrow(
      shape('the site "default": 0.documentId')
    )
  })

  it('refuses a site whose theme is not a component', async () => {
    await expect(exportOf({ site: [{ ...SITE_ROW, theme: 'aurora' }] })).rejects.toThrow(
      shape('the site "default": 0.theme')
    )
  })

  it('writes the pin of a site whose theme has NULL fields', async () => {
    const theme = { themeId: 'aurora', themeVersion: null, themeDigest: null }
    await expect(exportOf({ site: [{ ...SITE_ROW, theme }] })).resolves.toMatchObject({
      theme: { id: 'aurora', version: null, digest: null },
    })
  })

  it('refuses a media folder whose path is not text', async () => {
    await expect(exportOf({ folders: [{ path: 5, name: 'articles' }] })).rejects.toThrow(
      shape('the media folders: 0.path')
    )
  })

  it('names no folder with a NULL path or name', async () => {
    const folders = [
      { path: null, name: 'articles' },
      { path: '/1', name: null },
    ]
    await expect(exportOf({ folders })).resolves.toMatchObject({ media: { count: 0 } })
  })

  it('answers exportMediaUnreadable for a file with no URL', async () => {
    const logo = { id: 3, name: 'logo.png' }
    await expect(exportOf({ site: [{ ...SITE_ROW, logo }] })).rejects.toThrow(
      new ExportError('exportMediaUnreadable', 'Media file 3 cannot be read: it has no URL')
    )
  })

  it('refuses a redirect whose from is NULL', async () => {
    await expect(
      exportOf({ redirects: [{ from: null, to: '/b', entryLocale: null }] })
    ).rejects.toThrow(shape('the redirects of the site: 0.from'))
  })
})

describe('the locales of an export', () => {
  const localized = { isLocalizedContentType: () => false }

  it('refuses an i18n without its content types service', async () => {
    await expect(exportOf({ i18n: { 'content-types': {} } })).rejects.toThrow(
      shape('the content types service of i18n: (value)')
    )
  })

  it('refuses a locales service without find', async () => {
    const locales = { getDefaultLocale: () => Promise.resolve('en') }
    await expect(exportOf({ i18n: { 'content-types': localized, locales } })).rejects.toThrow(
      shape('the locales service: (value)')
    )
  })

  it('refuses a locale whose code is NULL', async () => {
    const locales = {
      getDefaultLocale: () => Promise.resolve('en'),
      find: () => Promise.resolve([{ code: null, name: 'English' }]),
    }
    await expect(exportOf({ i18n: { 'content-types': localized, locales } })).rejects.toThrow(
      shape('the locales: 0.code')
    )
  })

  it('writes a locale whose name is NULL with name: null', async () => {
    const locales = {
      getDefaultLocale: () => Promise.resolve('en'),
      find: () => Promise.resolve([{ code: 'en', name: null }]),
    }
    await expect(
      exportOf({ i18n: { 'content-types': localized, locales } })
    ).resolves.toMatchObject({ locales: [{ code: 'en', name: null, isDefault: true }] })
  })

  it('writes the default locale while none is stored', async () => {
    const locales = {
      getDefaultLocale: () => Promise.resolve(null),
      find: () => Promise.resolve([{ code: 'en', name: 'English' }]),
    }
    await expect(
      exportOf({ i18n: { 'content-types': localized, locales } })
    ).resolves.toMatchObject({ locales: [] })
  })
})

describe('the redirects of a site', () => {
  it('writes a redirect with no locale', async () => {
    const strapi = exportStrapi({ redirects: [{ from: '/a', to: '/b' }] })
    await expect(redirectsOf(strapi, 's1')).resolves.toEqual([
      { from: '/a', to: '/b', entryLocale: null },
    ])
  })
})

describe('the rows of a type', () => {
  const TYPE: ExportedType = {
    uid: 'api::page.page',
    name: 'page',
    attributes: {},
    isLocalized: false,
    hasDrafts: false,
  }
  const context: SerialiseContext = {
    componentAttributes: () => ({}),
    exportNameOf: () => undefined,
    mediaRef: () => null,
    personal: false,
  }
  const rowsOf = (owned: unknown[], rows: unknown[] = []) => {
    const findMany = vi.fn((params: { select?: unknown }) =>
      Promise.resolve(params.select ? owned : rows)
    )
    const strapi = asStrapi({ db: { query: () => ({ findMany }) } })
    return { read: siteRowsOf(strapi, TYPE, { documentId: 's1' }, context), findMany }
  }

  it('refuses an owned row whose documentId is not text', async () => {
    await expect(rowsOf([{ documentId: 5 }]).read).rejects.toThrow(
      shape('the documents of api::page.page: 0.documentId')
    )
  })

  it('asks for the documents of owned rows with a NULL documentId, as before', async () => {
    const { read, findMany } = rowsOf([{ documentId: null }, { documentId: 'p1' }])
    await expect(read).resolves.toEqual([])
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { documentId: { $in: [null, 'p1'] } } })
    )
  })

  it('refuses a row of a document without its documentId', async () => {
    await expect(rowsOf([{ documentId: 'p1' }], [{ locale: 'en' }]).read).rejects.toThrow(
      shape('the rows of api::page.page: 0.documentId')
    )
  })

  it('refuses the attributes of a type the host does not have', () => {
    const strapi = asStrapi({ contentTypes: {}, contentType: () => undefined })
    expect(() => attributesOf(strapi, 'api::none.none')).toThrow(
      shape('the attributes of api::none.none: (value)')
    )
  })
})

describe('the data of a version', () => {
  const context: SerialiseContext = {
    componentAttributes: () => ({ text: { type: 'string' } }),
    exportNameOf: (uid) => (uid === 'api::author.author' ? 'author' : undefined),
    mediaRef: (file) => ({ media: `file-${String(file.id)}` }),
    personal: false,
  }
  const one = (attributes: Attributes, row: Record<string, unknown>) =>
    serialiseData(attributes, row, context)

  it('refuses a text attribute that holds an object', () => {
    expect(() => one({ title: { type: 'string' } }, { title: { a: 1 } })).toThrow(
      new Error('A stored value of the attribute type "string" is not text')
    )
  })

  it('writes a big integer the database answers as a number as text', () => {
    expect(one({ views: { type: 'biginteger' } }, { views: 5 })).toEqual({ views: '5' })
  })

  it('names the type of a date and time that is no scalar', () => {
    expect(() => toTimestamp({})).toThrow(new Error('"object" is not a date and time'))
  })

  it('refuses a JSON attribute that holds no JSON', () => {
    expect(() => one({ data: { type: 'json' } }, { data: 5n })).toThrow(
      shape('a json attribute: (value)')
    )
  })

  it.each([
    ['component', { type: 'component', component: 'shared.text' }, 'text'],
    ['component', { type: 'component', component: 'shared.text', repeatable: true }, ['text']],
    ['dynamiczone', { type: 'dynamiczone', components: ['shared.text'] }, ['text']],
  ])('refuses a %s attribute whose item is not an object', (kind, attribute, value) => {
    expect(() => one({ part: attribute }, { part: value })).toThrow(
      shape(`a ${kind} attribute: (value)`)
    )
  })

  it('refuses a related row without its documentId', () => {
    const author = { type: 'relation', relation: 'manyToOne', target: 'api::author.author' }
    expect(() => one({ author }, { author: { id: 1 } })).toThrow(
      shape('a relation to api::author.author: 0.documentId')
    )
  })

  it('writes a related row with a NULL documentId as before', () => {
    const author = { type: 'relation', relation: 'manyToOne', target: 'api::author.author' }
    expect(one({ author }, { author: { documentId: null } })).toEqual({
      author: { ref: 'author', documentId: 'null' },
    })
  })

  it('refuses a media file without a numeric id', () => {
    expect(() => one({ logo: { type: 'media' } }, { logo: { id: '3' } })).toThrow(
      shape('a media file: id')
    )
  })
})

describe('the file a provider keeps', () => {
  const strapiWith = (provider: unknown) => exportStrapi({ provider })
  const FILE = { id: 1, url: 'https://cdn.test/a.png' }

  it('refuses an upload plugin without a provider', async () => {
    await expect(openFile(strapiWith(undefined), FILE)).rejects.toThrow(
      shape('the upload provider: (value)')
    )
  })

  it('answers exportMediaUnreadable for a private provider that signs no URL', async () => {
    await expect(openFile(strapiWith({ isPrivate: () => true }), FILE)).rejects.toThrow(
      new ExportError(
        'exportMediaUnreadable',
        'Media file 1 cannot be read: the private upload provider signs no URL'
      )
    )
  })
})

describe('the bytes of a file a provider serves', () => {
  const FILE = { id: 1, url: 'https://cdn.test/a.png' }
  const chunks = [Buffer.alloc(70_000, 1), Buffer.alloc(70_000, 2), Buffer.from('end')]

  /** A `fetch` that answers the chunks for `url` and 404 for any other, and the body's cancel. */
  function serve(url: string) {
    const cancel = vi.fn()
    const fetch = vi.fn((asked: string) => {
      const queue = [...chunks]
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          const next = queue.shift()
          if (next) controller.enqueue(new Uint8Array(next))
          else controller.close()
        },
        cancel,
      })
      return Promise.resolve(
        asked === url ? new Response(body) : new Response(null, { status: 404 })
      )
    })
    vi.stubGlobal('fetch', fetch)
    return { cancel, fetch }
  }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads every chunk of a public file', async () => {
    serve(FILE.url)
    const whole = Buffer.concat(chunks)
    await expect(digestFile(exportStrapi({ provider: {} }), FILE)).resolves.toEqual({
      sha256: createHash('sha256').update(whole).digest('hex'),
      bytes: whole.length,
    })
  })

  it('reads a private file at its signed URL', async () => {
    const { fetch } = serve('https://cdn.test/a.png?signed')
    const provider = {
      isPrivate: () => true,
      getSignedUrl: () => Promise.resolve({ url: 'https://cdn.test/a.png?signed' }),
    }
    await expect(digestFile(exportStrapi({ provider }), FILE)).resolves.toMatchObject({
      bytes: Buffer.concat(chunks).length,
    })
    expect(fetch).toHaveBeenCalledWith('https://cdn.test/a.png?signed')
  })

  it('cancels the body when the reader stops before its end', async () => {
    const { cancel } = serve(FILE.url)
    for await (const chunk of await openFile(exportStrapi({ provider: {} }), FILE)) {
      expect(chunk).toEqual(chunks[0])
      break
    }
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('answers exportMediaUnreadable for a body whose chunk is not bytes', async () => {
    const body = new ReadableStream<string>({
      start(controller) {
        controller.enqueue('text')
        controller.close()
      },
    })
    // A `Response` takes no body of text chunks: an object with what `openFile` reads of one.
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: true, status: 200, body }))
    await expect(digestFile(exportStrapi({ provider: {} }), FILE)).rejects.toThrow(
      new ExportError(
        'exportMediaUnreadable',
        'Media file 1 cannot be read: A chunk of the body is not bytes'
      )
    )
  })

  it('answers exportMediaUnreadable for a file the provider does not serve', async () => {
    serve('https://cdn.test/other.png')
    await expect(digestFile(exportStrapi({ provider: {} }), FILE)).rejects.toThrow(
      new ExportError('exportMediaUnreadable', 'Media file 1 cannot be read: answered 404')
    )
  })
})

describe('the counts of the Export and import page', () => {
  it('refuses a site whose documentId is NULL', async () => {
    const strapi = exportStrapi({ site: [{ documentId: null }] })
    await expect(countSite(strapi, 'default')).rejects.toThrow(
      shape('the site "default": 0.documentId')
    )
  })
})

const OPERATOR: Operator = { id: 7, name: 'Ada', can: () => true }
const TRANSFER = {
  id: 1,
  kind: 'export',
  status: 'ready',
  siteSlug: 'default',
  name: 'default.micelio.tar.gz',
  operator: 'Ada',
  operatorId: 7,
  downloadToken: 'token',
  options: null,
  summary: { scope: {}, personal: false, include: [] },
  bytes: '10',
  error: null,
  hasFile: true,
  expiresAt: '2999-01-01T00:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
}

/**
 * The `transfers` service on a store that holds `rows`, past their time `due`, and a site whose
 * row is `site`.
 */
function serviceOf(rows: unknown[], site: unknown = { id: 1 }, due: unknown[] = []) {
  const store = {
    // The sweep asks for the files past their time.
    findMany: (params: { where: { hasFile?: unknown } }) =>
      Promise.resolve(params.where.hasFile ? due : rows),
    findOne: () => Promise.resolve(rows[0] ?? null),
    count: () => Promise.resolve(0),
    create: () => Promise.resolve(rows[0]),
    update: () => Promise.resolve(rows[0]),
  }
  const strapi = asStrapi({
    config: { get: () => undefined },
    plugin: () => ({ service: () => ({ exportSections: () => [] }) }),
    db: {
      query: (uid: string) =>
        uid === TRANSFER_UID ? store : { findOne: () => Promise.resolve(site) },
    },
  })
  return transfersService({ strapi })
}

describe('the rows of the transfers', () => {
  it('lists a transfer as the store holds it', async () => {
    await expect(serviceOf([TRANSFER]).list('default', undefined, OPERATOR)).resolves.toEqual([
      expect.objectContaining({ id: 1, bytes: 10, downloadToken: 'token', isAvailable: true }),
    ])
  })

  it('refuses a transfer without its kind', async () => {
    const service = serviceOf([{ ...TRANSFER, kind: null }])
    await expect(service.list('default', undefined, OPERATOR)).rejects.toThrow(
      shape('the transfers of site "default": 0.kind')
    )
  })

  it('refuses a transfer past its time without its id', async () => {
    const service = serviceOf([TRANSFER], { id: 1 }, [{ ...TRANSFER, id: null }])
    await expect(service.list('default', undefined, OPERATOR)).rejects.toThrow(
      shape('the transfers past their time: 0.id')
    )
  })

  it('refuses a transfer to download whose file is not a boolean', async () => {
    const service = serviceOf([{ ...TRANSFER, hasFile: 1 }])
    await expect(service.fileOf('token', OPERATOR)).rejects.toThrow(shape('a transfer: hasFile'))
  })

  it('refuses the details of a transfer that are not an object', async () => {
    const service = serviceOf([{ ...TRANSFER, summary: 'ready' }])
    await expect(service.list('default', undefined, OPERATOR)).rejects.toThrow(
      shape('the details of transfer 1: (value)')
    )
  })

  it('refuses the download of an export whose sections are not a list', async () => {
    const service = serviceOf([{ ...TRANSFER, summary: { personal: false, include: 'forms' } }])
    await expect(service.fileOf('token', OPERATOR)).rejects.toThrow(
      shape('the details of transfer 1: include')
    )
  })

  it('refuses a transfer for a site whose id is not a number', async () => {
    const options = {
      site: 'default',
      scope: { content: true, media: true, settings: true, drafts: true },
      personal: false,
      include: [],
    }
    await expect(serviceOf([TRANSFER], { id: '1' }).startExport(options, OPERATOR)).rejects.toThrow(
      shape('the site "default": id')
    )
  })

  it.each([
    ['no preview', { existing: 'skip', preview: null, report: null }],
    ['no dry run it can read', null],
  ])('answers importNotConfirmed for an import with %s', async (_case, options) => {
    const service = serviceOf([{ ...TRANSFER, kind: 'import', status: 'staged', options }])
    await expect(service.apply(1, 'skip', OPERATOR)).rejects.toMatchObject({
      code: 'importNotConfirmed',
    })
  })
})

/** The routes of the page, with a `transfers` service that records its calls. */
function routesOf() {
  const calls = { list: vi.fn(), fileOf: vi.fn(), stageImport: vi.fn() }
  const service = {
    list: (...args: unknown[]) => {
      calls.list(...args)
      return Promise.resolve([])
    },
    fileOf: (...args: unknown[]) => {
      calls.fileOf(...args)
      return Promise.resolve({ path: fileURLToPath(import.meta.url), name: 'a.micelio.tar.gz' })
    },
    stageImport: (...args: unknown[]) => {
      calls.stageImport(...args)
      return Promise.resolve({ id: 1 })
    },
  }
  const strapi = asStrapi({
    log: { warn: vi.fn() },
    plugin: () => ({ service: () => service }),
  })
  return { routes: transfersController({ strapi }), calls }
}

/** A request of an admin user with every permission, with `more` over it. */
function contextOf(more: Record<string, unknown> = {}): Context {
  return readAs(
    z.custom<Context>(),
    {
      state: { userAbility: { can: () => true }, user: { id: 7, firstname: 'Ada' } },
      query: {},
      params: {},
      request: { body: {} },
      set: vi.fn(),
      ...more,
    },
    'the request'
  )
}

describe('the requests of the Export and import page', () => {
  it('refuses an ability without can', async () => {
    const ctx = contextOf({ state: { userAbility: {}, user: { id: 7 } } })
    await expect(routesOf().routes.list(ctx)).rejects.toThrow(
      shape('the ability of the request: (value)')
    )
  })

  it('refuses an admin user without a numeric id', async () => {
    const ctx = contextOf({ state: { userAbility: { can: () => true }, user: { id: '7' } } })
    await expect(routesOf().routes.list(ctx)).rejects.toThrow(shape('the admin user: id'))
  })

  it.each([
    ['a text', 'default', 'default'],
    ['a repeated one', ['default', 'other'], 'default,other'],
    ['an object', { slug: 'default' }, ''],
  ])('reads a ?site= that is %s', async (_case, site, read) => {
    const { routes, calls } = routesOf()
    await routes.list(contextOf({ query: { site } }))
    expect(calls.list).toHaveBeenCalledWith(read, undefined, expect.anything())
  })

  it.each([
    ['a list', ['default']],
    ['a text', 'default'],
  ])('answers exportSiteRequired for a body that is %s', async (_case, body) => {
    const ctx = contextOf({ request: { body } })
    await routesOf().routes.exportSite(ctx)
    expect(ctx.status).toBe(400)
    expect(ctx.body).toMatchObject({ code: 'exportSiteRequired' })
  })

  it('asks for the file of an empty token when the path has none', async () => {
    const { routes, calls } = routesOf()
    await routes.download(contextOf({ params: {} }))
    expect(calls.fileOf).toHaveBeenCalledWith('', expect.anything())
  })

  it('refuses an upload without its path', async () => {
    const { routes, calls } = routesOf()
    const ctx = contextOf({ request: { body: { site: 'default' }, files: { file: { size: 1 } } } })
    await expect(routes.dryRun(ctx)).rejects.toThrow(shape('the upload: filepath'))
    expect(calls.stageImport).not.toHaveBeenCalled()
  })

  it('answers importFileRequired for a request without a site, whatever its upload', async () => {
    const ctx = contextOf({ request: { body: {}, files: { file: { size: 1 } } } })
    await routesOf().routes.dryRun(ctx)
    expect(ctx.status).toBe(400)
    expect(ctx.body).toMatchObject({ code: 'importFileRequired' })
  })
})
