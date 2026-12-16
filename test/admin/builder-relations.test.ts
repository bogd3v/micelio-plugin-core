import { beforeAll, describe, expect, it } from 'vitest'
import type { UID } from '@strapi/strapi'
import { SITE_UID } from '../../server/src/constants/site'
import { CATEGORY_UID } from '../../server/src/constants/taxonomy'
import type { AdminUsers } from './admin-services'
import { eventually, useBuilderSession } from './builder-session'

// The page of micelio-cms, with `section.post-list` (#208): its category and tag point at the core's.
const PAGE_UID = 'api::page.page'
const CATEGORY = CATEGORY_UID as UID.ContentType

const postList = (title: string) => ({
  __component: 'section.post-list',
  title,
  variant: 'cards',
  count: 3,
})

// The relation select of the block panel (#208): `GET /micelio/entries`, the value the Content
// Manager's form writes, and the keys.
describe('a relation in the block panel', () => {
  const session = useBuilderSession()
  let site = ''
  let other = ''
  let siteRow = 0
  let token = ''

  beforeAll(async () => {
    const sites = session.strapi.documents(SITE_UID)
    site = ((await sites.findFirst()) as { documentId: string }).documentId
    siteRow = (
      (await session.strapi.db.query(SITE_UID).findOne({ where: { documentId: site } })) as {
        id: number
      }
    ).id
    other = (await sites.create({ data: { name: 'Other', slug: 'other', modules: {} } as never }))
      .documentId
    // An admin of its own, to read and write through the Content Manager's API as its form does.
    const role = (await session.strapi.db
      .query('admin::role')
      .findOne({ where: { code: 'strapi-super-admin' } })) as { id: number }
    await (session.strapi.service('admin::user') as AdminUsers).create({
      email: 'relations@example.com',
      firstname: 'Admin',
      lastname: 'Relations',
      password: 'Password1234',
      roles: [role.id],
      isActive: true,
    })
    const login = await fetch(`${session.base}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'relations@example.com', password: 'Password1234' }),
    })
    token = ((await login.json()) as { data: { token: string } }).data.token
  })

  const cm = (path: string, init: RequestInit = {}) =>
    fetch(`${session.base}/content-manager${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    })

  async function category(name: string, locale = 'en', inSite = site): Promise<string> {
    // The site type is localized and has only `en` rows: another locale names its row by id.
    const owner = inSite === site && locale !== 'en' ? { connect: [{ id: siteRow }] } : inSite
    const created = await session.strapi.documents(CATEGORY).create({
      locale,
      data: { name, site: owner } as never,
    })
    return created.documentId
  }

  // The page's post list as the database holds it: its component row and its category.
  async function storedList(documentId: string) {
    const found = (await session.strapi.documents(PAGE_UID as UID.ContentType).findOne({
      documentId,
      locale: 'en',
      populate: { sections: { on: { 'section.post-list': { populate: ['category'] } } } },
    } as never)) as unknown as {
      sections: { id: number; category: { documentId: string } | null }[]
    }
    const [list] = found.sections
    return { id: list!.id, category: list!.category?.documentId ?? null }
  }

  // What the Content Manager's form reads of the relation: its relations route.
  async function cmCategory(component: number): Promise<string[]> {
    const answer = await cm(`/relations/section.post-list/${component}/category`)
    return ((await answer.json()) as { results: { name: string }[] }).results.map(
      ({ name }) => name
    )
  }

  async function openList(seedTitle: string, sections: object[]) {
    const documentId = await session.seed(PAGE_UID, sections, seedTitle, { slug: seedTitle })
    const page = await session.open(PAGE_UID, documentId)
    await page
      .getByRole('region', { name: /Page blocks/ })
      .locator('[data-block-key]', { hasText: /Post list/ })
      .first()
      .click()
    const select = page.getByRole('combobox', { name: 'Category' })
    await select.waitFor()
    return { page, documentId, select }
  }

  it('chooses a category for a post list and saves the value the Content Manager stores', async () => {
    const news = await category('News')
    await category('Guides')
    const { page, documentId, select } = await openList('chooses', [postList('Latest')])
    await expect(select.inputValue()).resolves.toBe('None')
    await select.focus()
    await page.keyboard.press('Enter')
    await page.getByRole('option', { name: 'News', exact: true }).click()
    await eventually(() => select.inputValue()).toBe('News')
    // The step can be undone, and the message says what changed.
    await page.getByText('Related entry changed').waitFor()
    await eventually(async () => (await storedList(documentId)).category).toBe(news)
    // The Content Manager's form reads the same relation back.
    const { id } = await storedList(documentId)
    await expect(cmCategory(id)).resolves.toEqual(['News'])
  })

  it('opens a relation saved in the Content Manager and clears it with None', async () => {
    const guides = await category('Kept guides')
    const documentId = await session.seed(PAGE_UID, [postList('Saved')], 'saved', {
      slug: 'saved',
    })
    // The Content Manager's form saves a relation of a component as connect and disconnect.
    const { id } = await storedList(documentId)
    const saved = await cm(`/collection-types/${PAGE_UID}/${documentId}?locale=en`, {
      method: 'PUT',
      body: JSON.stringify({
        sections: [
          {
            ...postList('Saved'),
            id,
            category: {
              connect: [
                { id: await rowOf(guides), documentId: guides, locale: 'en', isTemporary: true },
              ],
              disconnect: [],
            },
          },
        ],
      }),
    })
    expect(saved.status).toBe(200)
    expect((await storedList(documentId)).category).toBe(guides)

    const page = await session.open(PAGE_UID, documentId)
    await page
      .getByRole('region', { name: /Page blocks/ })
      .locator('[data-block-key]', { hasText: /Post list/ })
      .first()
      .click()
    const select = page.getByRole('combobox', { name: 'Category' })
    await eventually(() => select.inputValue()).toBe('Kept guides')
    await select.focus()
    await page.keyboard.press('Enter')
    await page.getByRole('option', { name: 'None', exact: true }).click()
    await eventually(() => select.inputValue()).toBe('None')
    await eventually(async () => (await storedList(documentId)).category).toBe(null)
    await expect(cmCategory((await storedList(documentId)).id)).resolves.toEqual([])
  })

  it("lists only the entries of the page's site and locale", async () => {
    await category('Ours')
    await category('Nuestra', 'es')
    await category('Theirs', 'en', other)
    const { page, select } = await openList('lists', [postList('Listed')])
    await select.focus()
    await page.keyboard.press('Enter')
    const listbox = page.getByRole('listbox')
    await listbox.getByRole('option', { name: 'Ours', exact: true }).waitFor()
    const names = await listbox.getByRole('option').allTextContents()
    expect(names).toContain('None')
    expect(names).toContain('Ours')
    expect(names).not.toContain('Nuestra')
    expect(names).not.toContain('Theirs')
    // Typing filters the list through the route.
    await page.keyboard.type('our')
    await eventually(() => listbox.getByRole('option').allTextContents()).toEqual(['None', 'Ours'])
    await page.keyboard.type('zz')
    await eventually(() => listbox.getByRole('option').allTextContents()).toEqual(['None'])
  })

  it('Esc closes the select and keeps the old value', async () => {
    await category('First choice')
    const second = await category('Second choice')
    const { page, documentId, select } = await openList('escape', [postList('Escaped')])
    await select.focus()
    await page.keyboard.press('Enter')
    await page.getByRole('option', { name: 'Second choice', exact: true }).click()
    await eventually(async () => (await storedList(documentId)).category).toBe(second)

    await select.focus()
    await page.keyboard.press('Enter')
    const listbox = page.getByRole('listbox')
    await listbox.waitFor()
    await page.keyboard.type('first')
    await listbox.getByRole('option', { name: 'First choice', exact: true }).waitFor()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Escape')
    await listbox.waitFor({ state: 'detached' })
    // The list closed, the value stayed, and the panel did not go up one level.
    await expect(select.inputValue()).resolves.toBe('Second choice')
    await expect(select.getAttribute('aria-expanded')).resolves.toBe('false')
    await expect(
      page.getByRole('heading', { level: 2, name: /Post list/ }).isVisible()
    ).resolves.toBe(true)
    // Nothing waits to be saved.
    await expect(page.getByText('Unsaved changes').count()).resolves.toBe(0)
    expect((await storedList(documentId)).category).toBe(second)
  })

  it('changes a relation again after a save, back to the stored entry and to None', async () => {
    const kept = await category('Stored again')
    const picked = await category('Picked again')
    const documentId = await session.seed(PAGE_UID, [postList('Again')], 'again', {
      slug: 'again',
    })
    const { id } = await storedList(documentId)
    const seeded = await cm(`/collection-types/${PAGE_UID}/${documentId}?locale=en`, {
      method: 'PUT',
      body: JSON.stringify({
        sections: [
          {
            ...postList('Again'),
            id,
            category: { connect: [{ documentId: kept, locale: 'en' }], disconnect: [] },
          },
        ],
      }),
    })
    expect(seeded.status).toBe(200)
    const page = await session.open(PAGE_UID, documentId)
    await page
      .getByRole('region', { name: /Page blocks/ })
      .locator('[data-block-key]', { hasText: /Post list/ })
      .first()
      .click()
    const select = page.getByRole('combobox', { name: 'Category' })
    await eventually(() => select.inputValue()).toBe('Stored again')
    const choose = async (name: string) => {
      await select.focus()
      await page.keyboard.press('Enter')
      await page.getByRole('option', { name, exact: true }).click()
      await eventually(() => select.inputValue()).toBe(name)
    }

    // Each choice is made after the previous one is saved: the change starts from what the CMS
    // holds then, not from what the panel read when it opened.
    await choose('Picked again')
    await eventually(async () => (await storedList(documentId)).category).toBe(picked)
    await choose('Stored again')
    await eventually(async () => (await storedList(documentId)).category).toBe(kept)
    await choose('Picked again')
    await eventually(async () => (await storedList(documentId)).category).toBe(picked)
    await choose('None')
    await eventually(async () => (await storedList(documentId)).category).toBe(null)
    await expect(cmCategory((await storedList(documentId)).id)).resolves.toEqual([])
  })

  async function rowOf(documentId: string): Promise<number> {
    return (
      (await session.strapi.db
        .query(CATEGORY_UID)
        .findOne({ where: { documentId, locale: 'en' } })) as { id: number }
    ).id
  }
})
