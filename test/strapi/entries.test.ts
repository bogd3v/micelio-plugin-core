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
