import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Core, UID } from '@strapi/strapi'
import { SITE_UID } from '../../server/src/constants/site'
import { CATEGORY_UID, TAG_UID } from '../../server/src/constants/taxonomy'
import { cleanupStrapi, setupStrapi } from './harness'
import { adminService, localesService } from './services'

// The page fixture has draft and publish and is not editorial: the document service publishes it.
const PAGE = 'api::page.page' as UID.ContentType
const CATEGORY = CATEGORY_UID as UID.ContentType
const TAG = TAG_UID as UID.ContentType
// Page types of the test app: site-scoped and made with `withPageSettings`; a leaflet is editorial.
const HANDOUT = 'api::handout.handout' as UID.ContentType
const LEAFLET = 'api::leaflet.leaflet' as UID.ContentType
const READ = 'plugin::content-manager.explorer.read'
const PASSWORD = 'Password1234'

// `GET /micelio/entries` (#208): what the relation select of the block panel lists.
describe('the entries of a site-scoped type', () => {
  let strapi: Core.Strapi
  let base: string
  let site: string
  let other: string
  const tokens: Record<string, string> = {}

  async function createUser(email: string, subjects: string[] | 'super'): Promise<void> {
    const roles = adminService(strapi, 'admin::role')
    const role =
      subjects === 'super'
        ? ((await strapi.db
            .query('admin::role')
            .findOne({ where: { code: 'strapi-super-admin' } })) as { id: number })
        : await roles.create({ name: email, description: email })
    if (subjects !== 'super') {
      await roles.assignPermissions(
        role.id,
        subjects.map((subject) => ({ action: READ, subject, properties: {}, conditions: [] }))
      )
    }
    await adminService(strapi, 'admin::user').create({
      email,
      firstname: 'Editor',
      lastname: email.split('@')[0],
      password: PASSWORD,
      roles: [role.id],
      isActive: true,
    })
    const response = await fetch(`${base}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: PASSWORD }),
    })
    tokens[email] = ((await response.json()) as { data: { token: string } }).data.token
  }

  const entries = (query: Record<string, string>, who = 'root@example.com') =>
    fetch(`${base}/micelio/entries?${new URLSearchParams(query).toString()}`, {
      headers: { Authorization: `Bearer ${tokens[who]}` },
    })

  const labels = async (query: Record<string, string>) =>
    ((await (await entries(query)).json()) as { data: { label: string }[] }).data.map(
      ({ label }) => label
    )

  beforeAll(async () => {
    strapi = await setupStrapi()
    const { port } = strapi.server.httpServer.address() as AddressInfo
    base = `http://127.0.0.1:${port}`
    await localesService(strapi).create({ code: 'es', name: 'Spanish (es)' })
    const sites = strapi.documents(SITE_UID)
    site = (await sites.findFirst({}))!.documentId
    other = (await sites.create({ data: { name: 'Other', slug: 'other', modules: {} } as never }))
      .documentId
    await createUser('root@example.com', 'super')
    await createUser('pages-only@example.com', [PAGE])
  })

  afterAll(async () => {
    await cleanupStrapi()
  })

  it('lists the entries of one site and locale by their main field, filtered by q', async () => {
    const categories = strapi.documents(CATEGORY)
    for (const name of ['Gamma', 'Alpha', 'Beta']) {
      await categories.create({ locale: 'en', data: { name, site } as never })
    }
    // The site type is localized and has no `es` row: the relation names its row by id.
    const row = (await strapi.db.query(SITE_UID).findOne({ where: { documentId: site } })) as {
      id: number
    }
    const siteInEnglish = { connect: [{ id: row.id }] }
    await categories.create({ locale: 'es', data: { name: 'Alfa', site: siteInEnglish } as never })
    await categories.create({
      locale: 'en',
      data: { name: 'Alpha elsewhere', site: other } as never,
    })

    const answer = await entries({ uid: CATEGORY, site, locale: 'en' })
    expect(answer.status).toBe(200)
    expect(answer.headers.get('cache-control')).toBe('private, no-store')
    const body = (await answer.json()) as {
      data: { documentId: string; label: string; status: unknown }[]
      meta: unknown
    }
    // Another site's entry and another locale's are not listed; a type without draft and publish has no state.
    expect(body.data.map(({ label, status }) => ({ label, status }))).toEqual([
      { label: 'Alpha', status: null },
      { label: 'Beta', status: null },
      { label: 'Gamma', status: null },
    ])
    expect(body.data.every(({ documentId }) => typeof documentId === 'string')).toBe(true)
    expect(body.meta).toEqual({
      mainField: 'name',
      pagination: { page: 1, pageSize: 20, pageCount: 1, total: 3 },
    })
    expect(await labels({ uid: CATEGORY, site, locale: 'en', q: 'AL' })).toEqual(['Alpha'])
    expect(await labels({ uid: CATEGORY, site, locale: 'es' })).toEqual(['Alfa'])
    expect(await labels({ uid: CATEGORY, site: other, locale: 'en', q: 'al' })).toEqual([
      'Alpha elsewhere',
    ])

    // 20 a page.
    const tags = strapi.documents(TAG)
    for (let index = 1; index <= 21; index += 1) {
      const name = `Tag ${String(index).padStart(2, '0')}`
      await tags.create({ locale: 'en', data: { name, slug: `tag-${index}`, site } as never })
    }
    const second = (await (await entries({ uid: TAG, site, locale: 'en', page: '2' })).json()) as {
      data: { label: string }[]
      meta: { pagination: unknown }
    }
    expect(second.data.map(({ label }) => label)).toEqual(['Tag 21'])
    expect(second.meta.pagination).toEqual({ page: 2, pageSize: 20, pageCount: 2, total: 21 })
  })

  it('answers the state of an entry of a type with draft and publish', async () => {
    const pages = strapi.documents(PAGE)
    const create = async (title: string) =>
      (await pages.create({ locale: 'en', data: { title, slug: title, site } as never })).documentId
    const draft = await create('draft')
    const published = await create('published')
    const modified = await create('modified')
    await pages.publish({ documentId: published, locale: 'en' } as never)
    await pages.publish({ documentId: modified, locale: 'en' } as never)
    // A save of the draft after the publish: `updatedAt` moves on by at least a millisecond.
    await new Promise((resolve) => setTimeout(resolve, 5))
    await pages.update({ documentId: modified, locale: 'en', data: { title: 'modified' } as never })

    const answer = (await (await entries({ uid: PAGE, site, locale: 'en' })).json()) as {
      data: unknown[]
      meta: { mainField: string }
    }
    expect(answer.meta.mainField).toBe('title')
    expect(answer.data).toEqual([
      { documentId: draft, label: 'draft', status: 'draft' },
      { documentId: modified, label: 'modified', status: 'modified' },
      { documentId: published, label: 'published', status: 'published' },
    ])
  })

  it('lists the pages of the site and locale with their path', async () => {
    // Two page types (site-scoped, made with `withPageSettings`): one without the workflow, so the
    // document service publishes it, and one editorial, whose pages stay drafts here.
    const handouts = strapi.documents(HANDOUT)
    const leaflets = strapi.documents(LEAFLET)
    const started = (
      await handouts.create({
        locale: 'en',
        data: { title: 'Get started', slug: 'get-started', site } as never,
      })
    ).documentId
    await handouts.publish({ documentId: started, locale: 'en' } as never)
    const pricing = (
      await leaflets.create({
        locale: 'en',
        data: { title: 'Pricing', slug: 'pricing', site } as never,
      })
    ).documentId
    const row = (await strapi.db.query(SITE_UID).findOne({ where: { documentId: site } })) as {
      id: number
    }
    await leaflets.create({
      locale: 'es',
      data: { title: 'Precios', slug: 'precios', site: { connect: [{ id: row.id }] } } as never,
    })
    await handouts.create({
      locale: 'en',
      data: { title: 'Elsewhere', slug: 'elsewhere', site: other } as never,
    })

    const answer = await entries({ pages: 'true', site, locale: 'en' })
    expect(answer.status).toBe(200)
    expect(answer.headers.get('cache-control')).toBe('private, no-store')
    const body = (await answer.json()) as { data: unknown[]; meta: unknown }
    // Another site's page and another locale's are not listed, and `api::page.page`, made without
    // `withPageSettings`, is not a page type.
    expect(body.data).toEqual([
      {
        uid: HANDOUT,
        documentId: started,
        path: '/get-started',
        label: 'Get started',
        status: 'published',
      },
      { uid: LEAFLET, documentId: pricing, path: '/pricing', label: 'Pricing', status: 'draft' },
    ])
    expect(body.meta).toEqual({ pagination: { page: 1, pageSize: 20, pageCount: 1, total: 2 } })
    // `q` matches the title or the slug.
    const found = async (q: string) =>
      (
        (await (await entries({ pages: 'true', site, locale: 'en', q })).json()) as {
          data: { path: string }[]
        }
      ).data.map(({ path }) => path)
    await expect(found('PRIC')).resolves.toEqual(['/pricing'])
    await expect(found('get-st')).resolves.toEqual(['/get-started'])
    const spanish = (await (await entries({ pages: 'true', site, locale: 'es' })).json()) as {
      data: { path: string }[]
    }
    expect(spanish.data.map(({ path }) => path)).toEqual(['/precios'])

    // A caller lists only the page types it may read; `uid` and `pages` together are refused.
    const none = (await (
      await entries({ pages: 'true', site, locale: 'en' }, 'pages-only@example.com')
    ).json()) as { data: unknown[] }
    expect(none.data).toEqual([])
    for (const query of [
      { pages: 'true', uid: HANDOUT, site },
      { pages: 'yes', site },
      { pages: 'true' },
    ]) {
      const invalid = await entries(query)
      expect(invalid.status).toBe(400)
      expect(await invalid.json()).toMatchObject({ code: 'entriesRequestInvalid' })
    }
  })

  it('reads more than one page of pages with no entry twice and none left out', async () => {
    // 25 pages of the other site across both page types, hyphenated slugs among them: in a
    // collation that ignores a hyphen (PostgreSQL's) their order is not JavaScript's.
    const slugs = Array.from({ length: 25 }, (_, n) =>
      n % 2 === 0 ? `p-${String(n).padStart(2, '0')}` : `p${String(n).padStart(2, '0')}`
    )
    for (const [n, slug] of slugs.entries()) {
      await strapi.documents(n % 3 === 0 ? LEAFLET : HANDOUT).create({
        locale: 'en',
        data: { title: `Page ${slug}`, slug, site: other } as never,
      })
    }
    const read = async (page: number) =>
      (await (
        await entries({ pages: 'true', site: other, locale: 'en', page: String(page) })
      ).json()) as {
        data: { path: string }[]
        meta: { pagination: { total: number; pageCount: number } }
      }
    const first = await read(1)
    const second = await read(2)
    // `elsewhere`, made by the case above, is a page of the other site too.
    expect(first.meta.pagination).toMatchObject({ total: 26, pageCount: 2 })
    expect(first.data).toHaveLength(20)
    expect(second.data).toHaveLength(6)
    const paths = [...first.data, ...second.data].map(({ path }) => path)
    expect(new Set(paths).size).toBe(26)
    expect(paths.toSorted()).toEqual(['/elsewhere', ...slugs.map((slug) => `/${slug}`)].toSorted())
  })

  it('refuses a type that is not site-scoped and a caller who cannot read the type', async () => {
    for (const uid of ['admin::user', 'plugin::upload.file', 'api::nothing.nothing']) {
      const answer = await entries({ uid, site })
      expect(answer.status).toBe(400)
      expect(answer.headers.get('content-type')).toContain('application/problem+json')
      expect(await answer.json()).toMatchObject({ status: 400, code: 'entriesTypeInvalid' })
    }
    const forbidden = await entries({ uid: CATEGORY, site }, 'pages-only@example.com')
    expect(forbidden.status).toBe(403)
    expect(forbidden.headers.get('content-type')).toContain('application/problem+json')
    expect(await forbidden.json()).toMatchObject({ status: 403, code: 'entriesForbidden' })
    // The type the caller may read is listed.
    expect((await entries({ uid: PAGE, site }, 'pages-only@example.com')).status).toBe(200)
    // A request without uid or site, or with a page that is not a whole number from 1.
    for (const query of [{ site }, { uid: CATEGORY }, { uid: CATEGORY, site, page: '0' }]) {
      const invalid = await entries(query)
      expect(invalid.status).toBe(400)
      expect(await invalid.json()).toMatchObject({ code: 'entriesRequestInvalid' })
    }
    expect((await fetch(`${base}/micelio/entries?uid=${CATEGORY}&site=${site}`)).status).toBe(401)
  })
})
