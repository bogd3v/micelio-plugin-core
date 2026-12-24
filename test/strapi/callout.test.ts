import { Readable } from 'node:stream'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Core, UID } from '@strapi/strapi'
import { cleanupStrapi, setupStrapi } from './harness'
import { adminService, micelioService } from './services'
import { exportArchive, rewrite, tar, untar, type ContentFile } from './site-archive'

const SNIPPET = 'api::snippet.snippet' as UID.ContentType

const callout = (body: string, extra: object = {}) => ({
  __component: 'shared.callout',
  kind: 'warning',
  body,
  ...extra,
})

// The `snippet` fixture is a page whose zone holds `shared.callout`, with the fields micelio-cms
// stores since bogd3v/micelio-cms#655.
describe('the callout block, at save', () => {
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
        name: 'callout',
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

  const save = (blocks: unknown[]) =>
    fetch(`${base}/api/snippets?status=draft&populate=blocks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken}` },
      body: JSON.stringify({ data: { title: 'A snippet', blocks } }),
    })

  const count = () => strapi.documents(SNIPPET).count({ status: 'draft' })

  it('refuses a heading inside the body', async () => {
    const before = await count()
    for (const [body, level, heading, line] of [
      ['## Careful\n\nText', 2, 'Careful', 1],
      ['Text\n\n###### Deep', 6, 'Deep', 3],
      ['Title\n=====', 1, 'Title', 1],
      ['**Careful**\n---\n\nText', 2, '**Careful**', 1],
    ] as const) {
      const response = await save([{ __component: 'shared.code' }, callout(body)])
      expect(response.status, body).toBe(400)
      expect(response.headers.get('content-type')).toContain('application/problem+json')
      expect(await response.json()).toMatchObject({
        status: 400,
        code: 'calloutHeadingInvalid',
        detail: `The callout block at blocks.1 has the h${level} "${heading}" on line ${line} of its body; a callout has no headings`,
        zone: 'blocks',
        position: 1,
        block: 'callout',
        level,
        heading,
        line,
      })
    }
    expect(await count()).toBe(before)
  })

  it('stores a callout with its kind, title, icon and icon style', async () => {
    const response = await save([
      callout('**Mind** the gap.', { title: 'Mind', icon: 'map-pin', iconStyle: 'filled' }),
      { __component: 'shared.callout', body: 'Text' },
    ])
    expect(response.status).toBe(201)
    const { data } = (await response.json()) as { data: { blocks: Record<string, unknown>[] } }
    expect(data.blocks).toMatchObject([
      { kind: 'warning', title: 'Mind', icon: 'map-pin', iconStyle: 'filled' },
      { kind: 'note', title: null, icon: null, iconStyle: 'outline' },
    ])
  })

  it('refuses the archive of an import that holds one, in the dry run and in the import, and writes nothing', async () => {
    // The fixture is left out of every archive, which other suites count; this one needs it in.
    const pluginOptions = strapi.contentType(SNIPPET).pluginOptions as {
      micelio: { export: string }
    }
    pluginOptions.micelio.export = 'always'
    await strapi.documents(SNIPPET).create({
      data: { title: 'A snippet', blocks: [callout('Text')], site: siteDocumentId } as never,
    })
    const files = untar(await exportArchive(strapi))
    await strapi.db.query(SNIPPET).deleteMany({})
    rewrite<ContentFile>(files, 'content/snippet.json', (content) => {
      for (const { versions } of content.documents) {
        for (const version of versions) version.data.blocks = [callout('## Careful')]
      }
      return content
    })
    const archive = tar(new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1))))
    const service = micelioService(strapi, 'siteExport')
    for (const run of [
      () => service.preview(Readable.from([archive]), { into: 'default' }),
      () => service.import(Readable.from([archive]), { into: 'default' }),
    ]) {
      await expect(run()).rejects.toMatchObject({
        code: 'exportDocumentInvalid',
        message: expect.stringContaining(
          'The callout block at blocks.0 has the h2 "Careful" on line 1 of its body'
        ) as unknown,
      })
    }
    expect(await strapi.db.query(SNIPPET).count()).toBe(0)
  })
})
