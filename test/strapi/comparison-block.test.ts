import { Readable } from 'node:stream'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Core, UID } from '@strapi/strapi'
import { cleanupStrapi, setupStrapi } from './harness'
import { adminService, micelioService } from './services'
import { exportArchive, rewrite, tar, untar, type ContentFile } from './site-archive'

const SNIPPET = 'api::snippet.snippet' as UID.ContentType

const YES = { value: 'yes' }
const text = (value?: string | null) => ({ value: 'text', text: value })
const comparison = (...rows: unknown[]) => ({
  __component: 'shared.comparison',
  columns: [{ label: 'Cloud', highlighted: true }, { label: 'Your server' }],
  rows: rows.map((cells) => ({ feature: 'Backups', cells })),
})

// The `snippet` fixture is a page whose zone holds `shared.comparison`, with the fields micelio-cms
// stores since bogd3v/micelio-cms#659 and the `width` of the catalogue.
describe('the comparison block, at save', () => {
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
        name: 'comparison-block',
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

  const POPULATE = 'populate[blocks][on][shared.comparison][populate][rows][populate]=cells'
  const send = (method: string, path: string, blocks: unknown[]) =>
    fetch(
      `${base}/api/snippets${path}?status=draft&${POPULATE}` +
        '&populate[blocks][on][shared.comparison][populate][columns]=true',
      {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken}` },
        body: JSON.stringify({ data: { title: 'A snippet', blocks } }),
      }
    )
  const save = (...blocks: unknown[]) => send('POST', '', blocks)
  const count = () => strapi.documents(SNIPPET).count({ status: 'draft' })

  const PROBLEM = {
    type: 'about:blank',
    title: 'Bad Request',
    status: 400,
    code: 'comparisonCellsInvalid',
    zone: 'blocks',
    position: 1,
    block: 'comparison',
  }

  it('refuses a row whose cells do not match the columns', async () => {
    const before = await count()
    for (const [rows, row, cells] of [
      [[[YES, YES], [YES]], 1, 1],
      [[[YES, YES, YES]], 0, 3],
      [[[]], 0, 0],
      [[null], 0, 0],
      [[undefined], 0, 0],
    ] as const) {
      const response = await save({ __component: 'shared.code' }, comparison(...rows))
      expect(response.status, JSON.stringify(rows)).toBe(400)
      expect(response.headers.get('content-type')).toContain('application/problem+json')
      expect(await response.json()).toEqual({
        ...PROBLEM,
        detail: `The comparison block at blocks.1 has ${cells} cells in row ${row}, which is not its 2 columns`,
        row,
        reason: 'count',
        cells,
        columns: 2,
      })
    }
    expect(await count()).toBe(before)
  })

  it('refuses a text cell whose text is empty or missing', async () => {
    const before = await count()
    for (const value of ['', '  ', null, undefined]) {
      const response = await save(
        { __component: 'shared.code' },
        comparison([YES, YES], [YES, text(value)])
      )
      expect(response.status, JSON.stringify(value)).toBe(400)
      expect(response.headers.get('content-type')).toContain('application/problem+json')
      expect(await response.json()).toEqual({
        ...PROBLEM,
        detail:
          'The comparison block at blocks.1 has no text in cell 1 of row 1, whose value is text',
        row: 1,
        reason: 'text',
        cell: 1,
      })
    }
    expect(await count()).toBe(before)
  })

  it('refuses either on update and on clone, and leaves the stored rows as they were', async () => {
    const { documentId } = await strapi.documents(SNIPPET).create({
      data: { title: 'A snippet', blocks: [comparison([YES, YES])], site: siteDocumentId } as never,
    })
    const before = await count()
    for (const [cells, reason] of [
      [[YES], 'count'],
      [[YES, text('')], 'text'],
    ] as const) {
      const response = await send('PUT', `/${documentId}`, [comparison(cells)])
      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ code: 'comparisonCellsInvalid', reason })
      await expect(
        strapi
          .documents(SNIPPET)
          .clone({ documentId, data: { blocks: [comparison(cells)] } } as never)
      ).rejects.toMatchObject({
        name: 'ValidationError',
        details: { code: 'comparisonCellsInvalid', zone: 'blocks', position: 0, row: 0, reason },
      })
    }
    expect(await count()).toBe(before)
    expect(
      await strapi.documents(SNIPPET).findOne({
        documentId,
        populate: {
          blocks: { on: { 'shared.comparison': { populate: { rows: { populate: '*' } } } } },
        },
      } as never)
    ).toMatchObject({ blocks: [{ rows: [{ cells: [YES, YES] }] }] })
  })

  it('stores the variant, the columns and a cell of each value, and starts as a table', async () => {
    const cells = [{ value: 'no' }, text('Up to 10')]
    const response = await save(
      { ...comparison(cells, [{ value: 'partial' }, YES]), variant: 'cards', width: 'wide' },
      comparison()
    )
    expect(response.status).toBe(201)
    const { data } = (await response.json()) as { data: { blocks: object[] } }
    const itemId: unknown = expect.any(String)
    expect(data.blocks).toMatchObject([
      {
        variant: 'cards',
        width: 'wide',
        columns: [
          { label: 'Cloud', highlighted: true, itemId },
          { label: 'Your server', highlighted: false, itemId },
        ],
        rows: [
          { feature: 'Backups', itemId, cells },
          { feature: 'Backups', itemId, cells: [{ value: 'partial', text: null }, YES] },
        ],
      },
      { variant: 'table', width: 'prose', rows: [] },
    ])
  })

  it('refuses the archive of an import with either, in the dry run and in the import, and writes nothing', async () => {
    // The fixture is left out of every archive, which other suites count; this one needs it in.
    const pluginOptions = strapi.contentType(SNIPPET).pluginOptions as {
      micelio: { export: string }
    }
    pluginOptions.micelio.export = 'always'
    await strapi.documents(SNIPPET).create({
      data: { title: 'A snippet', blocks: [comparison([YES, YES])], site: siteDocumentId } as never,
    })
    const files = untar(await exportArchive(strapi))
    await strapi.db.query(SNIPPET).deleteMany({})
    const archiveWith = (cells: unknown[]) => {
      rewrite<ContentFile>(files, 'content/snippet.json', (content) => {
        for (const { versions } of content.documents) {
          for (const version of versions) version.data.blocks = [comparison([YES, YES], cells)]
        }
        return content
      })
      return tar(new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1))))
    }
    const service = micelioService(strapi, 'siteExport')
    for (const [cells, message] of [
      [[YES], 'The comparison block at blocks.0 has 1 cells in row 1'],
      [[YES, text('')], 'The comparison block at blocks.0 has no text in cell 1 of row 1'],
    ] as const) {
      const archive = archiveWith([...cells])
      for (const run of [
        () => service.preview(Readable.from([archive]), { into: 'default' }),
        () => service.import(Readable.from([archive]), { into: 'default' }),
      ]) {
        await expect(run()).rejects.toMatchObject({
          code: 'exportDocumentInvalid',
          message: expect.stringContaining(message) as unknown,
        })
      }
    }
    expect(await strapi.db.query(SNIPPET).count()).toBe(0)
    // The same archive with its cells complete goes in, so the cells are what refused it.
    await service.import(Readable.from([archiveWith([YES, text('Daily')])]), { into: 'default' })
    expect(await strapi.db.query(SNIPPET).count()).toBeGreaterThan(0)
  })
})
