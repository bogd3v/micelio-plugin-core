import { Readable } from 'node:stream'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Core, UID } from '@strapi/strapi'
import { SITE_UID } from '../../server/src/constants/site'
import type { SiteExportService } from '../../server/src/services/site-export'
import type { ImportRequest } from '../../server/src/site-export/importer'
import { cleanupStrapi, setupStrapi } from './harness'
import {
  ADMIN_EMAIL,
  buildFixtureSite,
  exportArchive,
  rewrite,
  tar,
  untar,
  type ContentFile,
  type FixtureSite,
} from './site-archive'

const POST = 'api::post.post' as UID.ContentType

// What an import does with data of another shape than its own: a site row of the target with an
// empty column, a theme that is no component, a document with a published version alone (#353).
describe('an import and the shape of what it reads', () => {
  let strapi: Core.Strapi
  let fixture: FixtureSite
  let archive: Buffer
  let second: string

  const service = () => strapi.plugin('micelio').service<SiteExportService>('siteExport')
  const runs = (body: Buffer, request: ImportRequest = {}): (() => Promise<unknown>)[] => [
    () => service().preview(Readable.from([body]), request),
    () => service().import(Readable.from([body]), request),
  ]

  function variant(name: string, change: (content: ContentFile) => ContentFile): Buffer {
    const files = untar(archive)
    rewrite<ContentFile>(files, name, change)
    return tar(new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1))))
  }

  async function snapshot(): Promise<unknown[]> {
    const rows: unknown[] = []
    for (const uid of ['api::story.story', 'api::note.note', POST, SITE_UID]) {
      rows.push([uid, await strapi.db.query(uid).findMany({ orderBy: { id: 'asc' } })])
    }
    return rows
  }

  /** Runs `work` with columns of a site emptied behind Strapi's back, and puts them back. */
  async function withEmpty(slug: string, columns: string[], work: () => Promise<void>) {
    const query = strapi.db.query(SITE_UID)
    const rows = (await query.findMany({ where: { slug } })) as Record<string, unknown>[]
    const empty = Object.fromEntries(columns.map((column) => [column, null]))
    for (const row of rows) await query.update({ where: { id: row.id }, data: empty })
    try {
      await work()
    } finally {
      for (const row of rows) {
        const held = Object.fromEntries(columns.map((column) => [column, row[column]]))
        await query.update({ where: { id: row.id }, data: held })
      }
    }
  }

  beforeAll(async () => {
    strapi = await setupStrapi()
    fixture = await buildFixtureSite(strapi)
    second = (
      await strapi
        .documents(SITE_UID as UID.ContentType)
        .create({ data: { name: 'Second', slug: 'second', modules: {} } as never })
    ).documentId
    const posts = strapi.documents(POST)
    const { documentId } = await posts.create({
      data: { title: 'Out now', site: fixture.site } as never,
    })
    await posts.publish({ documentId })
    archive = await exportArchive(strapi)
  })

  afterAll(async () => {
    await cleanupStrapi()
  })

  it('refuses to write into a site whose slug is empty, naming the field, and writes nothing', async () => {
    await withEmpty('default', ['slug'], async () => {
      const before = await snapshot()
      for (const run of runs(archive, { existing: 'skip' })) {
        await expect(run()).rejects.toThrow(
          new TypeError('[micelio] unexpected shape of the site the import writes to: slug')
        )
      }
      expect(await snapshot()).toEqual(before)
    })
  })

  it('answers 500 on the route for a site whose documentId is empty, and writes nothing', async () => {
    const base = `http://127.0.0.1:${(strapi.server.httpServer.address() as AddressInfo).port}`
    const login = await fetch(`${base}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: 'Password1234' }),
    })
    const { data } = (await login.json()) as { data: { token: string } }
    await withEmpty('second', ['documentId'], async () => {
      const before = await snapshot()
      const form = new FormData()
      form.append('file', new Blob([archive]), 'site.micelio.tar.gz')
      form.append('site', 'second')
      form.append('existing', 'skip')
      const response = await fetch(`${base}/micelio/imports/dry-run`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${data.token}` },
        body: form,
      })
      expect(response.status).toBe(500)
      expect(await response.text()).not.toContain('documentId')
      await expect(
        service().import(Readable.from([archive]), { into: 'second', existing: 'skip' })
      ).rejects.toThrow(
        new TypeError('[micelio] unexpected shape of the site the import writes to: documentId')
      )
      expect(await snapshot()).toEqual(before)
    })
  })

  it('imports while another site of the target has an empty slug and documentId', async () => {
    await withEmpty('other', ['slug', 'documentId'], async () => {
      for (const run of runs(archive, { existing: 'skip' })) {
        await expect(run()).resolves.toMatchObject({
          site: { documentId: fixture.site, slug: 'default' },
        })
      }
    })
  })

  it.each<[string, unknown]>([
    ['a text', 'aurora'],
    ['a list', [{ themeId: 'aurora' }]],
    ['a component whose installed themes are no list', { installed: 'aurora' }],
  ])(
    'refuses a site whose theme is %s, before it compares it with the target',
    async (_, theme) => {
      const wrong = variant('content/site.json', (content) => {
        for (const version of content.documents[0]!.versions) version.data.theme = theme
        return content
      })
      const before = await snapshot()
      for (const run of runs(wrong)) {
        await expect(run()).rejects.toMatchObject({ code: 'exportDocumentInvalid' })
      }
      expect(await snapshot()).toEqual(before)
    }
  )

  it('writes a published version without a draft as a draft for who may not publish, and published for who may', async () => {
    const published = variant('content/post.json', (content) => {
      const [document] = content.documents
      document!.versions = document!.versions.filter(({ status }) => status === 'published')
      return content
    })
    const rowsOfSecond = async () =>
      (await strapi.db.query(POST).findMany({
        where: { site: { documentId: second } },
        orderBy: { id: 'asc' },
      })) as { documentId: string; publishedAt: string | null }[]
    const request: ImportRequest = { into: 'second', existing: 'keep-both' }
    const held = { ...request, canPublish: () => false }
    const plan = await service().preview(Readable.from([published]), held)
    expect(plan.types.post).toMatchObject({ create: 1, asDraft: 1 })
    await service().import(Readable.from([published]), held)
    const drafts = await rowsOfSecond()
    expect(drafts.map((row) => row.publishedAt)).toEqual([null])

    await strapi.documents(POST).delete({ documentId: drafts[0]!.documentId })
    await service().import(Readable.from([published]), request)
    const restored = await rowsOfSecond()
    expect(restored.map((row) => row.publishedAt !== null).sort()).toEqual([false, true])
  })

  it('unpublishes and publishes again a type that is not localised, with the versions of the archive', async () => {
    const draft = variant('content/post.json', (content) => {
      const [document] = content.documents
      document!.versions = document!.versions.filter(({ status }) => status === 'draft')
      document!.versions[0]!.data.title = 'Not out yet'
      return content
    })
    const versions = async () => {
      const rows = (await strapi.db.query(POST).findMany({
        where: { site: { documentId: fixture.site } },
        orderBy: { id: 'asc' },
      })) as { title: string; publishedAt: string | null }[]
      return rows
        .map((row) => `${row.publishedAt === null ? 'draft' : 'published'}: ${row.title}`)
        .sort()
    }
    await service().import(Readable.from([draft]))
    expect(await versions()).toEqual(['draft: Not out yet'])
    await service().import(Readable.from([archive]))
    expect(await versions()).toEqual(['draft: Out now', 'published: Out now'])
  })
})
