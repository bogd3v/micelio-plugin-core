import fs from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Core } from '@strapi/strapi'
import { cleanupStrapi, setupStrapi } from './harness'
import { drawing, featureGrid, logoCloud, SOUND, uploadImage, WALL } from './logo-svg'
import { solidPng } from './png'
import { adminService } from './services'

interface Problem {
  status: number
  code: string
  detail: string
}

// The `review-wall` fixture is a page whose zone holds `section.logo-cloud`, with the fields of
// `section.logo` of micelio-cms, and `section.feature-grid`, with those of its `shared.badge`.
describe('the SVG image of a logo, at save', () => {
  let strapi: Core.Strapi
  let base: string
  let apiToken: string
  let siteDocumentId: string

  beforeAll(async () => {
    strapi = await setupStrapi()
    const { port } = strapi.server.httpServer.address() as AddressInfo
    base = `http://127.0.0.1:${port}`
    apiToken = (
      await adminService(strapi, 'admin::api-token').create({
        name: 'logo-svg',
        type: 'full-access',
        lifespan: null,
      })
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

  const save = (sections: unknown[], documentId?: string) =>
    fetch(`${base}/api/review-walls${documentId ? `/${documentId}` : ''}?status=draft`, {
      method: documentId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken}` },
      body: JSON.stringify({ data: { title: 'A wall', sections } }),
    })

  const count = () => strapi.documents(WALL).count({ status: 'draft' })
  const problemOf = async (response: Response) => (await response.json()) as Problem

  it('refuses a logo whose SVG image has a script, a style, an event attribute or a data: URL, naming the rule', async () => {
    const before = await count()
    const sound = await uploadImage(strapi, 'sound.svg', SOUND)
    const refused = [
      ['script', drawing('<script>alert(1)</script>')],
      ['style', drawing('<style>path{fill:red}</style>')],
      ['eventAttribute', drawing('<path d="M0 0" onclick="alert(1)"/>')],
      ['dataUrl', drawing('<path fill="url(data:image/svg+xml,x)" d="M0 0"/>')],
    ] as const
    for (const [rule, source] of refused) {
      const { id } = await uploadImage(strapi, `${rule}.svg`, source)
      const response = await save([logoCloud(sound.id), logoCloud(sound.id, id)])
      expect(response.status, rule).toBe(400)
      expect(response.headers.get('content-type')).toContain('application/problem+json')
      const problem = await problemOf(response)
      expect(problem).toMatchObject({
        status: 400,
        code: 'logoSvgInvalid',
        zone: 'sections',
        position: 1,
        block: 'logo-cloud',
        item: 1,
        rule,
      })
      expect(problem.detail).toContain('sections.1')
      expect(problem.detail).toContain('logo 1')
    }
    expect(await count()).toBe(before)
  })

  it('accepts a raster logo and an SVG logo that follows the rules', async () => {
    const png = await uploadImage(strapi, 'raster.png', solidPng(8, 8), 'image/png')
    const svg = await uploadImage(strapi, 'mark.svg', SOUND)
    expect(png.mime).toBe('image/png')
    expect(svg.mime).toBe('image/svg+xml')
    const response = await save([{ ...logoCloud(png.id, svg.id), treatment: 'monochrome' }])
    expect(response.status).toBe(201)
    const { data } = (await response.json()) as { data: { documentId: string } }
    const stored = (await strapi.documents(WALL).findOne({
      documentId: data.documentId,
      status: 'draft',
      populate: {
        sections: { on: { 'section.logo-cloud': { populate: { logos: { populate: '*' } } } } },
      },
    })) as unknown as { sections: { treatment: string; logos: { image: { id: number } }[] }[] }
    expect(stored.sections[0]!.treatment).toBe('monochrome')
    expect(stored.sections[0]!.logos.map(({ image }) => image.id)).toEqual([png.id, svg.id])
  })

  it('refuses the image in every form the document service takes, whatever mime is sent with it', async () => {
    const { id, documentId } = await uploadImage(strapi, 'forms.svg', drawing('<script/>'))
    const forms = [
      id,
      String(id),
      { id },
      { id, mime: 'image/png' },
      { documentId },
      [id],
      { set: [{ id }] },
      { set: [id] },
      { connect: [{ id }] },
      { connect: [{ documentId }] },
    ]
    for (const image of forms) {
      const saved = strapi.documents(WALL).create({
        data: { title: 'A wall', site: siteDocumentId, sections: [logoCloud(image)] } as never,
        status: 'draft',
      })
      await expect(saved, JSON.stringify(image)).rejects.toMatchObject({
        name: 'ValidationError',
        details: { code: 'logoSvgInvalid', rule: 'script' },
      })
    }
  })

  it('accepts a logo with no image yet', async () => {
    expect((await save([logoCloud(null, undefined)])).status).toBe(201)
    expect((await save([{ __component: 'section.logo-cloud' }])).status).toBe(201)
  })

  it('keeps a stored logo that breaks a rule until its blocks are saved again', async () => {
    const { id, url } = await uploadImage(strapi, 'stored.svg', SOUND)
    const created = await save([logoCloud(id)])
    const { data } = (await created.json()) as { data: { documentId: string } }
    // The file as an entry stored before the check would have it.
    fs.writeFileSync(path.join(strapi.dirs.static.public, url), drawing('<style/>'))

    const renamed = await fetch(`${base}/api/review-walls/${data.documentId}?status=draft`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken}` },
      body: JSON.stringify({ data: { title: 'Renamed' } }),
    })
    expect(renamed.status).toBe(200)

    const response = await save([logoCloud(id)], data.documentId)
    expect(response.status).toBe(400)
    expect(await problemOf(response)).toMatchObject({ code: 'logoSvgInvalid', rule: 'style' })
  })

  it('reads the image where a remote upload provider keeps it', async () => {
    const storage = createServer((request, response) => {
      const isGone = request.url === '/gone.svg'
      response.writeHead(isGone ? 404 : 200, { 'Content-Type': 'image/svg+xml' })
      response.end(isGone ? '' : request.url === '/sound.svg' ? SOUND : drawing('<style/>'))
    })
    await new Promise<void>((resolve) => storage.listen(0, '127.0.0.1', resolve))
    try {
      const origin = `http://127.0.0.1:${(storage.address() as AddressInfo).port}`
      const { id } = await uploadImage(strapi, 'remote.svg', SOUND)
      const at = (name: string) =>
        strapi.db.query('plugin::upload.file').update({
          where: { id },
          data: { url: `${origin}/${name}` },
        })
      await at('sound.svg')
      expect((await save([logoCloud(id)])).status).toBe(201)
      await at('styled.svg')
      expect(await problemOf(await save([logoCloud(id)]))).toMatchObject({ rule: 'style' })
      await at('gone.svg')
      expect(await problemOf(await save([logoCloud(id)]))).toMatchObject({ rule: 'unreadable' })
    } finally {
      storage.close()
    }
  })

  it('refuses an SVG image whose file cannot be read', async () => {
    const { id, url } = await uploadImage(strapi, 'gone.svg', SOUND)
    fs.rmSync(path.join(strapi.dirs.static.public, url))
    const response = await save([logoCloud(id)])
    expect(response.status).toBe(400)
    expect(await problemOf(response)).toMatchObject({ code: 'logoSvgInvalid', rule: 'unreadable' })
  })

  it('refuses a badge whose customIcon is an SVG with a script, naming the item, the badge and the rule', async () => {
    const before = await count()
    const sound = await uploadImage(strapi, 'sound.svg', SOUND)
    const scripted = await uploadImage(strapi, 'secret-name.svg', drawing('<script/>'))
    const grid = featureGrid(
      [{ label: 'Sound', customIcon: sound.id }],
      [
        { label: 'Named', icon: 'leaf' },
        { label: 'Scripted', customIcon: scripted.id },
      ]
    )
    const response = await save([logoCloud(sound.id), grid])
    expect(response.status).toBe(400)
    expect(response.headers.get('content-type')).toContain('application/problem+json')
    const problem = await problemOf(response)
    expect(problem).toEqual({
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      detail:
        'The feature-grid block at sections.1 has an SVG image in badge 1 of item 1 that is not allowed: it has a <script> element',
      code: 'logoSvgInvalid',
      zone: 'sections',
      position: 1,
      block: 'feature-grid',
      item: 1,
      badge: 1,
      rule: 'script',
    })
    expect(await count()).toBe(before)
  })

  it('refuses a badge with both an icon and an SVG customIcon that breaks a rule', async () => {
    const sound = await uploadImage(strapi, 'sound.svg', SOUND)
    const scripted = await uploadImage(strapi, 'scripted.svg', drawing('<script/>'))
    const both = (customIcon: number) =>
      save([featureGrid([{ label: 'Both', icon: 'leaf', customIcon }])])
    const response = await both(scripted.id)
    expect(response.status).toBe(400)
    expect(await problemOf(response)).toMatchObject({
      code: 'logoSvgInvalid',
      block: 'feature-grid',
      item: 0,
      badge: 0,
      rule: 'script',
    })
    // The image is what refuses it: the plugin leaves the exclusion of the two to `micelio-cms`.
    expect((await both(sound.id)).status).toBe(201)
  })

  it('accepts a badge with a raster customIcon, with an SVG that follows the rules and with an icon by name', async () => {
    const png = await uploadImage(strapi, 'raster.png', solidPng(8, 8), 'image/png')
    const svg = await uploadImage(strapi, 'mark.svg', SOUND)
    const badges = [
      { label: 'Raster', customIcon: png.id },
      { label: 'Sound', customIcon: svg.id },
      { label: 'Named', icon: 'leaf' },
      { label: 'Plain' },
    ]
    const response = await save([
      featureGrid(badges, []),
      { __component: 'section.feature-grid', items: [{ title: 'No badges' }] },
      { __component: 'section.feature-grid' },
    ])
    expect(response.status).toBe(201)
    const { data } = (await response.json()) as { data: { documentId: string } }
    const stored = (await strapi.documents(WALL).findOne({
      documentId: data.documentId,
      status: 'draft',
      populate: {
        sections: {
          on: {
            'section.feature-grid': {
              populate: { items: { populate: { badges: { populate: '*' } } } },
            },
          },
        },
      },
    })) as unknown as {
      sections: {
        items: { badges: { icon: string | null; customIcon: { id: number } | null }[] }[]
      }[]
    }
    const [grid] = stored.sections
    expect(grid!.items[0]!.badges.map(({ icon, customIcon }) => [icon, customIcon?.id])).toEqual([
      [null, png.id],
      [null, svg.id],
      ['leaf', undefined],
      [null, undefined],
    ])
  })
})
