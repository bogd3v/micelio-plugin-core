import { Readable } from 'node:stream'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Core, UID } from '@strapi/strapi'
import { SITE_UID } from '../../server/src/constants/site'
import { cleanupStrapi, setupStrapi } from './harness'
import { drawing, featureGrid, logoCloud, SOUND, uploadImage, WALL } from './logo-svg'
import { micelioService } from './services'
import {
  exportArchive,
  jsonOf,
  rewrite,
  sha256,
  tar,
  untar,
  type ContentFile,
  type Manifest,
} from './site-archive'

const FILE = 'plugin::upload.file'

// An import checks the SVG image of a logo like a save does, on the bytes the archive holds, and
// refuses the archive before it stores a file or writes a document, in the dry run too.
describe('the SVG image of a logo, in an import', () => {
  let strapi: Core.Strapi
  let exported: Map<string, Buffer>

  const service = () => micelioService(strapi, 'siteExport')

  // The archive with other bytes for its one image, renamed after them everywhere.
  const withImage = (source: string): Buffer => {
    const bytes = Buffer.from(source)
    const [name] = [...exported.keys()].filter((file) =>
      exported.get(file)!.equals(Buffer.from(SOUND))
    )
    const files = new Map(exported)
    const before = sha256(Buffer.from(SOUND))
    const renamed = name!.replace(before, sha256(bytes))
    files.delete(name!)
    files.set(renamed, bytes)
    const manifest = jsonOf<Manifest>(files, 'manifest.json')
    delete manifest.files[name!]
    manifest.files[renamed] = { sha256: sha256(bytes), bytes: bytes.length }
    manifest.media.bytes = bytes.length
    files.set('manifest.json', Buffer.from(JSON.stringify(manifest)))
    for (const file of ['content/review-wall.json', 'media/index.json']) {
      rewrite<object>(
        files,
        file,
        (value) =>
          JSON.parse(
            JSON.stringify(value)
              .replaceAll(before, sha256(bytes))
              .replace(/"bytes":\d+/, `"bytes":${bytes.length}`)
          ) as object
      )
    }
    return tar(new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1))))
  }

  beforeAll(async () => {
    strapi = await setupStrapi()
    // The fixture is left out of every archive, which other suites count; this one needs it in.
    const pluginOptions = strapi.contentType(WALL).pluginOptions as { micelio: { export: string } }
    pluginOptions.micelio.export = 'always'
    const site = await strapi.documents(SITE_UID as UID.ContentType).findFirst({
      filters: { slug: 'default' },
    })
    const { id } = await uploadImage(strapi, 'mark.svg', SOUND)
    await strapi.documents(WALL).create({
      data: { title: 'A wall', sections: [logoCloud(id)], site: site!.documentId } as never,
    })
    exported = untar(await exportArchive(strapi))
    await strapi.db.query(WALL).deleteMany({})
    await strapi.db.query(FILE).deleteMany({})
  })

  afterAll(async () => {
    await cleanupStrapi()
  })

  it('refuses an SVG image that breaks a rule, in the dry run and in the import, and writes nothing', async () => {
    const archive = withImage(drawing('<script>alert(1)</script>'))
    for (const run of [
      () => service().preview(Readable.from([archive]), { into: 'default' }),
      () => service().import(Readable.from([archive]), { into: 'default' }),
    ]) {
      await expect(run()).rejects.toMatchObject({
        code: 'exportDocumentInvalid',
        message: expect.stringContaining('The logo-cloud block at sections.0') as unknown,
      })
    }
    expect(await strapi.db.query(WALL).count()).toBe(0)
    expect(await strapi.db.query(FILE).count()).toBe(0)
  })

  it('refuses an archive whose badge has an SVG that breaks a rule', async () => {
    // The same archive, its one image in a badge of a feature grid and not in a logo.
    const inBadge = (source: string): Buffer => {
      const files = untar(withImage(source))
      rewrite<ContentFile>(files, 'content/review-wall.json', (content) => {
        for (const version of content.documents[0]!.versions) {
          version.data.sections = [
            featureGrid([
              { label: 'Named', icon: 'leaf' },
              { label: 'Mark', customIcon: { media: sha256(Buffer.from(source)) } },
            ]),
          ]
        }
        return content
      })
      return tar(files)
    }
    const archive = inBadge(drawing('<script>alert(1)</script>'))
    for (const run of [
      () => service().preview(Readable.from([archive]), { into: 'default' }),
      () => service().import(Readable.from([archive]), { into: 'default' }),
    ]) {
      await expect(run()).rejects.toMatchObject({
        code: 'exportDocumentInvalid',
        message: expect.stringContaining(
          'The feature-grid block at sections.0 has an SVG image in badge 1 of item 0'
        ) as unknown,
      })
    }
    expect(await strapi.db.query(WALL).count()).toBe(0)
    expect(await strapi.db.query(FILE).count()).toBe(0)
    // The rule is what refuses it: the dry run takes the same archive with a sound image.
    const sound = inBadge(drawing('<path d="M0 0h8v8z"/>'))
    await expect(
      service().preview(Readable.from([sound]), { into: 'default' })
    ).resolves.toBeDefined()
  })

  it('imports the same page with an SVG image that follows the rules', async () => {
    await service().import(Readable.from([withImage(drawing('<path d="M0 0h8v8z"/>'))]), {
      into: 'default',
    })
    expect(await strapi.db.query(WALL).count()).toBeGreaterThan(0)
    expect(await strapi.db.query(FILE).count()).toBe(1)
  })
})
