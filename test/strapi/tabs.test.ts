import { Readable } from 'node:stream'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Core, UID } from '@strapi/strapi'
import { cleanupStrapi, setupStrapi } from './harness'
import { adminService, micelioService } from './services'
import { exportArchive, rewrite, tar, untar, type ContentFile } from './site-archive'

const SNIPPET = 'api::snippet.snippet' as UID.ContentType

const tab = (body: string, extra: object = {}) => ({ label: 'Linux', body, ...extra })
const tabs = (...items: object[]) => ({ __component: 'shared.tabs', items })

// The `snippet` fixture is a page whose zone holds `shared.tabs`, with the fields micelio-cms
// stores since bogd3v/micelio-cms#657.
describe('the tabs block, at save', () => {
  let strapi: Core.Strapi
  let base: string
  let apiToken: string
  let siteDocumentId: string

  beforeAll(async () => {
    strapi = await setupStrapi()
    const { port } = strapi.server.httpServer.address() as AddressInfo
    base = `http://127.0.0.1:${port}`
    apiToken = (
      (await adminService(strapi, 'admin::api-token').create({
        name: 'tabs',
        type: 'full-access',
        lifespan: null,
      })) as { accessKey: string }
    ).accessKey
    siteDocumentId = (
      (await strapi.db.query('plugin::micelio.site').findOne({ where: {} })) as {
        documentId: string
      }
    ).documentId
  })

  afterAll(async () => {
    await cleanupStrapi()
  })

  const send = (method: string, path: string, blocks: unknown[]) =>
    fetch(`${base}/api/snippets${path}?status=draft&populate[blocks][populate]=*`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken}` },
      body: JSON.stringify({ data: { title: 'A snippet', blocks } }),
    })
  const save = (blocks: unknown[]) => send('POST', '', blocks)

  const count = () => strapi.documents(SNIPPET).count({ status: 'draft' })

  it('refuses a heading inside the body of a tab', async () => {
    const before = await count()
    for (const [body, level, heading, line] of [
      ['## Careful\n\nText', 2, 'Careful', 1],
      ['Text\n\n###### Deep', 6, 'Deep', 3],
      ['**Careful**\n---\n\nText', 2, '**Careful**', 1],
    ] as const) {
      const response = await save([{ __component: 'shared.code' }, tabs(tab('Text'), tab(body))])
      expect(response.status, body).toBe(400)
      expect(response.headers.get('content-type')).toContain('application/problem+json')
      expect(await response.json()).toEqual({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        code: 'tabsHeadingInvalid',
        detail: `The tabs block at blocks.1 has the h${level} "${heading}" on line ${line} of the body of item 1; the body of a tab has no headings`,
        zone: 'blocks',
        position: 1,
        block: 'tabs',
        item: 1,
        level,
        heading,
        line,
      })
    }
    expect(await count()).toBe(before)
  })

  it('refuses it on update, and leaves the stored tabs as they were', async () => {
    const created = (await (await save([tabs(tab('Text'))])).json()) as {
      data: { documentId: string }
    }
    const response = await send('PUT', `/${created.data.documentId}`, [tabs(tab('# Title'))])
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ code: 'tabsHeadingInvalid', item: 0 })
    expect(
      await strapi.documents(SNIPPET).findOne({
        documentId: created.data.documentId,
        populate: { blocks: { on: { 'shared.tabs': { populate: '*' } } } },
      } as never)
    ).toMatchObject({ blocks: [{ items: [{ body: 'Text' }] }] })
  })

  it('refuses a clone that writes a heading inside the body of a tab', async () => {
    const source = await strapi.documents(SNIPPET).create({
      data: { title: 'A snippet', blocks: [tabs(tab('Text'))], site: siteDocumentId } as never,
    })
    const before = await count()
    const clone = (body: string) =>
      strapi.documents(SNIPPET).clone({
        documentId: source.documentId,
        data: { blocks: [tabs(tab('Text'), tab(body))] },
      } as never)
    await expect(clone('## Careful')).rejects.toMatchObject({
      name: 'ValidationError',
      details: { code: 'tabsHeadingInvalid', zone: 'blocks', position: 0, item: 1, level: 2 },
    })
    expect(await count()).toBe(before)
    await clone('**Careful**')
    expect(await count()).toBe(before + 1)
  })

  it('stores the tabs in their order, each with its label, body, icon and an itemId', async () => {
    const response = await save([
      {
        ...tabs(tab('Run `npm ci`.', { icon: 'map-pin' }), tab('Text', { label: 'macOS' })),
        variant: 'pills',
        iconStyle: 'filled',
      },
      tabs(tab('Text')),
    ])
    expect(response.status).toBe(201)
    const { data } = (await response.json()) as { data: { blocks: { items: object[] }[] } }
    const itemId: unknown = expect.any(String)
    expect(data.blocks).toMatchObject([
      {
        variant: 'pills',
        iconStyle: 'filled',
        items: [
          { label: 'Linux', body: 'Run `npm ci`.', icon: 'map-pin', itemId },
          { label: 'macOS', body: 'Text', icon: null, itemId },
        ],
      },
      { variant: 'tabs', iconStyle: 'outline' },
    ])
  })

  it('refuses the archive of an import with a heading inside the body of a tab, in the dry run and in the import, and writes nothing', async () => {
    // The fixture is left out of every archive, which other suites count; this one needs it in.
    const pluginOptions = strapi.contentType(SNIPPET).pluginOptions as {
      micelio: { export: string }
    }
    pluginOptions.micelio.export = 'always'
    await strapi.documents(SNIPPET).create({
      data: { title: 'A snippet', blocks: [tabs(tab('Text'))], site: siteDocumentId } as never,
    })
    const files = untar(await exportArchive(strapi))
    await strapi.db.query(SNIPPET).deleteMany({})
    const archiveWith = (body: string) => {
      rewrite<ContentFile>(files, 'content/snippet.json', (content) => {
        for (const { versions } of content.documents) {
          for (const version of versions) version.data.blocks = [tabs(tab('Text'), tab(body))]
        }
        return content
      })
      return tar(new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1))))
    }
    const archive = archiveWith('## Careful')
    const service = micelioService(strapi, 'siteExport')
    for (const run of [
      () => service.preview(Readable.from([archive]), { into: 'default' }),
      () => service.import(Readable.from([archive]), { into: 'default' }),
    ]) {
      await expect(run()).rejects.toMatchObject({
        code: 'exportDocumentInvalid',
        message: expect.stringContaining(
          'The tabs block at blocks.0 has the h2 "Careful" on line 1 of the body of item 1'
        ) as unknown,
      })
    }
    expect(await strapi.db.query(SNIPPET).count()).toBe(0)
    // The same archive without the heading goes in, so the heading is what refused it.
    await service.import(Readable.from([archiveWith('**Careful**')]), { into: 'default' })
    expect(await strapi.db.query(SNIPPET).count()).toBeGreaterThan(0)
  })
})
