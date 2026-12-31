import { Readable } from 'node:stream'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Core, UID } from '@strapi/strapi'
import { cleanupStrapi, setupStrapi } from './harness'
import { adminService, micelioService } from './services'
import { exportArchive, rewrite, tar, untar, type ContentFile } from './site-archive'

const SNIPPET = 'api::snippet.snippet' as UID.ContentType

const entry = (extra: object = {}) => ({ version: '1.0.0', date: '2026-03-02', ...extra })
const tagged = (...values: (string | null)[]) => entry({ tags: values.map((value) => ({ value })) })
const changelog = (...entries: object[]) => ({ __component: 'shared.changelog', entries })

// The `snippet` fixture is a page whose zone holds `shared.changelog`, with the fields micelio-cms
// stores since bogd3v/micelio-cms#660 and the `density` and `width` of the catalogue.
describe('the changelog block, at save', () => {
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
        name: 'changelog-block',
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

  const send = (method: string, path: string, blocks: object[]) =>
    fetch(
      `${base}/api/snippets${path}?status=draft` +
        '&populate[blocks][on][shared.changelog][populate][entries][populate]=tags',
      {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken}` },
        body: JSON.stringify({ data: { title: 'A snippet', blocks } }),
      }
    )
  const save = (block: object) => send('POST', '', [{ __component: 'shared.changelog', ...block }])

  const count = () => strapi.documents(SNIPPET).count({ status: 'draft' })

  const entriesOf = async (documentId: string) => {
    const found = (await strapi.documents(SNIPPET).findOne({
      documentId,
      populate: {
        blocks: { on: { 'shared.changelog': { populate: { entries: { populate: '*' } } } } },
      },
    } as never)) as unknown as { blocks: { entries: object[] }[] }
    return found.blocks[0]?.entries
  }

  // Sends the entry on create, as the second one of the second block, and on update, and expects the
  // refusal and nothing written.
  const expectRefused = async (bad: object, problem: { detail: string; code: string }) => {
    const created = (await (await save(changelog(entry({ body: 'Text' })))).json()) as {
      data: { documentId: string }
    }
    const before = await count()
    const blocks = [{ __component: 'shared.code' }, changelog(entry(), bad)]
    for (const [method, path] of [
      ['POST', ''],
      ['PUT', `/${created.data.documentId}`],
    ] as const) {
      const response = await send(method, path, blocks)
      expect(response.status, method).toBe(400)
      expect(response.headers.get('content-type')).toContain('application/problem+json')
      expect(await response.json()).toEqual({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        zone: 'blocks',
        position: 1,
        block: 'changelog',
        item: 1,
        ...problem,
      })
    }
    expect(await count()).toBe(before)
    expect(await entriesOf(created.data.documentId)).toMatchObject([{ body: 'Text', tags: [] }])
  }

  // Clones a stored snippet writing the entry, and expects the refusal; the good one is written.
  const expectCloneRefused = async (bad: object, good: object, details: object) => {
    const source = await strapi.documents(SNIPPET).create({
      data: { title: 'A snippet', blocks: [changelog(entry())], site: siteDocumentId } as never,
    })
    const before = await count()
    const clone = (written: object) =>
      strapi.documents(SNIPPET).clone({
        documentId: source.documentId,
        data: { blocks: [changelog(entry(), written)] },
      } as never)
    await expect(clone(bad)).rejects.toMatchObject({
      name: 'ValidationError',
      details: { zone: 'blocks', position: 0, block: 'changelog', item: 1, ...details },
    })
    expect(await count()).toBe(before)
    await clone(good)
    expect(await count()).toBe(before + 1)
  }

  // Imports an archive whose snippets hold the entry, and expects the refusal; with the good one it
  // goes in, so the entry is what refused it.
  const expectArchiveRefused = async (bad: object, good: object, message: string) => {
    // The fixture is left out of every archive, which other suites count; this one needs it in.
    const pluginOptions = strapi.contentType(SNIPPET).pluginOptions as {
      micelio: { export: string }
    }
    pluginOptions.micelio.export = 'always'
    await strapi.documents(SNIPPET).create({
      data: { title: 'A snippet', blocks: [changelog(entry())], site: siteDocumentId } as never,
    })
    const files = untar(await exportArchive(strapi))
    await strapi.db.query(SNIPPET).deleteMany({})
    const archiveWith = (written: object) => {
      rewrite<ContentFile>(files, 'content/snippet.json', (content) => {
        for (const { versions } of content.documents) {
          for (const version of versions) version.data.blocks = [changelog(entry(), written)]
        }
        return content
      })
      return tar(new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1))))
    }
    const archive = archiveWith(bad)
    const service = micelioService(strapi, 'siteExport')
    for (const run of [
      () => service.preview(Readable.from([archive]), { into: 'default' }),
      () => service.import(Readable.from([archive]), { into: 'default' }),
    ]) {
      await expect(run()).rejects.toMatchObject({
        code: 'exportDocumentInvalid',
        message: expect.stringContaining(message) as unknown,
      })
    }
    expect(await strapi.db.query(SNIPPET).count()).toBe(0)
    await service.import(Readable.from([archiveWith(good)]), { into: 'default' })
    expect(await strapi.db.query(SNIPPET).count()).toBeGreaterThan(0)
  }

  it('stores the entries in the order written, each with its itemId, and the options', async () => {
    const older = { version: '1.0.0', date: '2026-03-02', title: 'First', body: 'It **works**.' }
    const newer = { version: '1.1.0', date: '2026-05-04' }
    const tags = [{ value: 'security' }, { value: 'added' }]
    const response = await save({ density: 'compact', entries: [{ ...older, tags }, newer] })
    expect(response.status).toBe(201)
    const { data } = (await response.json()) as { data: { blocks: unknown[] } }
    const itemId: unknown = expect.any(String)
    expect(data.blocks).toMatchObject([
      {
        blockId: expect.any(String) as unknown,
        density: 'compact',
        width: 'prose',
        entries: [
          { ...older, itemId, tags },
          { ...newer, itemId, title: null, body: null, tags: [] },
        ],
      },
    ])
  })

  it('refuses a density and a width the block does not offer, and writes nothing', async () => {
    const before = await count()
    for (const [option, allowed] of [
      ['density', ['comfortable', 'compact']],
      ['width', ['prose', 'wide', 'full']],
    ] as const) {
      const response = await save({ [option]: 'dense' })
      expect(response.status, option).toBe(400)
      expect(await response.json()).toMatchObject({
        code: 'blockOptionInvalid',
        block: 'changelog',
        option,
        allowed,
      })
    }
    expect(await count()).toBe(before)
  })

  it('refuses a heading inside the body of an entry', async () => {
    for (const [body, level, heading, line] of [
      ['## Careful\n\nText', 2, 'Careful', 1],
      ['Text\n\n###### Deep', 6, 'Deep', 3],
      ['**Careful**\n---\n\nText', 2, '**Careful**', 1],
    ] as const) {
      const problem = {
        code: 'changelogHeadingInvalid',
        detail: `The changelog block at blocks.1 has the h${level} "${heading}" on line ${line} of the body of item 1; the body of an entry has no headings`,
        level,
        heading,
        line,
      }
      await expectRefused(entry({ body }), problem)
    }
  })

  it('refuses a clone that writes a heading inside the body of an entry', async () => {
    await expectCloneRefused(entry({ body: '## Careful' }), entry({ body: '**Careful**' }), {
      code: 'changelogHeadingInvalid',
      level: 2,
      heading: 'Careful',
      line: 1,
    })
  })

  it('refuses the archive of an import with a heading inside the body of an entry, in the dry run and in the import, and writes nothing', async () => {
    await expectArchiveRefused(
      entry({ body: '## Careful' }),
      entry({ body: '**Careful**' }),
      'The changelog block at blocks.0 has the h2 "Careful" on line 1 of the body of item 1'
    )
  })

  it('refuses a tag named twice in one entry', async () => {
    const problem = {
      code: 'changelogTagsInvalid',
      detail:
        'The changelog block at blocks.1 names the tag "added" twice in item 1; an entry names each tag once',
      tag: 'added',
    }
    await expectRefused(tagged('added', 'fixed', 'added'), problem)
    // The same tag in two entries, and two rows of a draft with no value yet, are no repeat.
    const response = await save(changelog(tagged('added'), tagged('added'), tagged(null, null)))
    expect(response.status).toBe(201)
    const { data } = (await response.json()) as { data: { blocks: unknown[] } }
    expect(data.blocks).toMatchObject([
      {
        entries: [
          { tags: [{ value: 'added' }] },
          { tags: [{ value: 'added' }] },
          { tags: [{ value: null }, { value: null }] },
        ],
      },
    ])
  })

  it('refuses a clone that names a tag twice in one entry', async () => {
    await expectCloneRefused(tagged('fixed', 'fixed'), tagged('fixed', 'added'), {
      code: 'changelogTagsInvalid',
      tag: 'fixed',
    })
  })

  it('refuses the archive of an import with a tag named twice in one entry, in the dry run and in the import, and writes nothing', async () => {
    await expectArchiveRefused(
      tagged('fixed', 'fixed'),
      tagged('fixed', 'added'),
      'The changelog block at blocks.0 names the tag "fixed" twice in item 1'
    )
  })
})
