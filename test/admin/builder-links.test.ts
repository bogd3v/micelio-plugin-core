import { beforeAll, describe, expect, it } from 'vitest'
import type { UID } from '@strapi/strapi'
import type { Locator, Page } from 'playwright'
import { SITE_UID } from '../../server/src/constants/site'
import type { AdminUsers } from './admin-services'
import { BROCHURE_UID, LANDING_UID, eventually, useBuilderSession } from './builder-session'

// The page types of the test app (site-scoped, made with `withPageSettings`): a leaflet holds a hero,
// a handout is published by the document service, a brochure holds a call to action.
const LEAFLET = 'api::leaflet.leaflet'
const HANDOUT = 'api::handout.handout'

type Row = Record<string, unknown>

const hero = (extra: Row = {}) => ({
  __component: 'section.hero',
  variant: 'centered',
  title: 'Welcome',
  ...extra,
})

// The parts of a block in the panel (#401): a link, a hero's badge and an image credit, written as
// the Content Manager's form writes them, and a link's address chosen from the pages of the site.
describe('links, badges and credits in the block panel', () => {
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
      email: 'links@example.com',
      firstname: 'Admin',
      lastname: 'Links',
      password: 'Password1234',
      roles: [role.id],
      isActive: true,
    })
    const login = await fetch(`${session.base}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'links@example.com', password: 'Password1234' }),
    })
    token = ((await login.json()) as { data: { token: string } }).data.token
  })

  const cm = (path: string, init: RequestInit = {}) =>
    fetch(`${session.base}/content-manager${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    })

  /** The first block of a page as the Content Manager's form reads it, its row ids left out. */
  async function cmBlock(uid: string, documentId: string): Promise<Row> {
    const answer = (await (
      await cm(`/collection-types/${uid}/${documentId}?locale=en`)
    ).json()) as { data: { sections: Row[] } }
    return JSON.parse(
      JSON.stringify(answer.data.sections[0], (key, value: unknown) =>
        key === 'id' ? undefined : value
      )
    ) as Row
  }

  /** A page of a page type, in the site, with a slug. */
  async function pageOf(uid: string, title: string, slug: string, extra: Row = {}) {
    const documents = session.strapi.documents(uid as UID.ContentType)
    return (
      await documents.create({
        locale: 'en',
        data: { title, slug, site, ...extra } as never,
      })
    ).documentId
  }

  async function open(uid: string, documentId: string, name: RegExp): Promise<Page> {
    const page = await session.open(uid, documentId)
    await page
      .getByRole('region', { name: /Page blocks/ })
      .locator('[data-block-key]', { hasText: name })
      .first()
      .click()
    await page.getByRole('heading', { level: 2, name }).waitFor()
    return page
  }

  const group = (page: Page, name: string): Locator =>
    page.getByRole('group', { name, exact: true })

  it("edits a hero's primary link and saves the part the Content Manager stores", async () => {
    const documentId = await session.seed(LEAFLET, [hero()], 'Link edit', { slug: 'link-edit' })
    const page = await open(LEAFLET, documentId, /Hero/)
    const primary = group(page, 'Primary link')
    // An empty link opens on Page; the editor types an address instead.
    await expect(
      primary.getByRole('button', { name: 'Page' }).getAttribute('aria-pressed')
    ).resolves.toBe('true')
    await primary.getByRole('textbox', { name: 'Label' }).fill('Start now')
    await primary.getByRole('button', { name: 'Address' }).click()
    const address = primary.getByRole('textbox', { name: 'Address' })
    // An address the pattern refuses is not written: the field says so.
    await address.fill('example.com/start')
    await primary.getByText(/Not an address/).waitFor()
    await address.fill('https://example.com/start')
    await primary.getByRole('checkbox', { name: 'External site' }).click()
    await primary.getByRole('button', { name: /^end$/i }).click()
    await page.getByText('Primary link changed').waitFor()

    // The Content Manager's form reads the same part back, and the empty links were not saved.
    await eventually(async () => (await cmBlock(LEAFLET, documentId)).primaryLink).toEqual({
      label: 'Start now',
      url: 'https://example.com/start',
      icon: null,
      iconPosition: 'end',
      external: true,
      download: null,
    })
    const stored = await cmBlock(LEAFLET, documentId)
    expect(stored.secondaryLink).toBeNull()
    expect(stored.badge).toBeNull()

    // A link saved in the Content Manager opens in the builder, and Remove link clears it.
    const raw = (await (
      await cm(`/collection-types/${LEAFLET}/${documentId}?locale=en`)
    ).json()) as { data: { sections: Row[] } }
    const [block] = raw.data.sections
    const saved = await cm(`/collection-types/${LEAFLET}/${documentId}?locale=en`, {
      method: 'PUT',
      body: JSON.stringify({
        sections: [
          { ...block, secondaryLink: { label: 'Write to us', url: 'mailto:team@example.com' } },
        ],
      }),
    })
    expect(saved.status).toBe(200)
    const again = await open(LEAFLET, documentId, /Hero/)
    const secondary = group(again, 'Secondary link')
    await eventually(() => secondary.getByRole('textbox', { name: 'Address' }).inputValue()).toBe(
      'mailto:team@example.com'
    )
    await expect(secondary.getByRole('textbox', { name: 'Label' }).inputValue()).resolves.toBe(
      'Write to us'
    )
    await group(again, 'Primary link').getByRole('button', { name: 'Remove link' }).click()
    await eventually(async () => (await cmBlock(LEAFLET, documentId)).primaryLink).toBeNull()
    expect((await cmBlock(LEAFLET, documentId)).secondaryLink).toMatchObject({
      url: 'mailto:team@example.com',
    })
  })

  it('chooses a page for a link and writes its path', async () => {
    const started = await pageOf(HANDOUT, 'Get started', 'get-started')
    await session.strapi
      .documents(HANDOUT as UID.ContentType)
      .publish({ documentId: started, locale: 'en' } as never)
    await pageOf(LEAFLET, 'Pricing', 'pricing')
    // Another site's page and another locale's are not offered.
    await session.strapi.documents(LEAFLET as UID.ContentType).create({
      locale: 'en',
      data: { title: 'Theirs', slug: 'theirs', site: other } as never,
    })
    await session.strapi.documents(LEAFLET as UID.ContentType).create({
      locale: 'es',
      data: { title: 'Precios', slug: 'precios', site: { connect: [{ id: siteRow }] } } as never,
    })
    const documentId = await session.seed(LEAFLET, [hero()], 'Chooses', { slug: 'chooses' })
    const page = await open(LEAFLET, documentId, /Hero/)
    const primary = group(page, 'Primary link')
    await primary.getByRole('textbox', { name: 'Label' }).fill('Begin')
    const select = primary.getByRole('combobox', { name: 'Page' })
    await expect(
      primary.getByText(/Linking a draft warns at send to review\./).count()
    ).resolves.toBe(1)
    await select.focus()
    await page.keyboard.press('Enter')
    const listbox = page.getByRole('listbox', { name: 'Page' })
    await listbox.getByRole('option', { name: '/get-started · Get started (published)' }).waitFor()
    const options = await listbox.getByRole('option').allTextContents()
    // Each page shows its path, its title and its state; a draft is marked.
    expect(options).toContain('/pricing · Pricing (draft)')
    expect(options).toContain('/chooses · Chooses (draft)')
    expect(options.some((option) => /theirs|precios/.test(option))).toBe(false)
    // Typing narrows the list through the route, by title or slug.
    await page.keyboard.type('get-st')
    await eventually(() => listbox.getByRole('option').allTextContents()).toEqual([
      '/get-started · Get started (published)',
    ])
    await page.keyboard.press('Enter')
    await eventually(() => select.inputValue()).toBe('/get-started · Get started (published)')
    await eventually(async () => (await cmBlock(LEAFLET, documentId)).primaryLink).toMatchObject({
      label: 'Begin',
      url: '/get-started',
    })
  })

  it('opens a stored path on Page and any other address on Address', async () => {
    await pageOf(LEAFLET, 'Known page', 'known-page')
    const documentId = await session.seed(
      LEAFLET,
      [
        hero({
          primaryLink: { label: 'Known', url: '/known-page' },
          secondaryLink: { label: 'Nowhere', url: '/nowhere' },
        }),
      ],
      'Stored paths',
      { slug: 'stored-paths' }
    )
    const page = await open(LEAFLET, documentId, /Hero/)
    const pressed = (name: string, segment: string) =>
      group(page, name)
        .getByRole('button', { name: segment, exact: true })
        .getAttribute('aria-pressed')
    await eventually(() => pressed('Primary link', 'Page')).toBe('true')
    await expect(
      group(page, 'Primary link').getByRole('combobox', { name: 'Page' }).inputValue()
    ).resolves.toBe('/known-page · Known page (draft)')
    // A path no page of the site has, and a full address, open on Address.
    await eventually(() => pressed('Secondary link', 'Address')).toBe('true')
    await expect(
      group(page, 'Secondary link').getByRole('textbox', { name: 'Address' }).inputValue()
    ).resolves.toBe('/nowhere')

    const external = await session.seed(
      LEAFLET,
      [hero({ primaryLink: { label: 'Out', url: 'https://example.com/out' } })],
      'External link',
      { slug: 'external-link' }
    )
    const second = await open(LEAFLET, external, /Hero/)
    const primary = group(second, 'Primary link')
    await eventually(() =>
      primary.getByRole('button', { name: 'Address', exact: true }).getAttribute('aria-pressed')
    ).toBe('true')
    await expect(primary.getByRole('textbox', { name: 'Address' }).inputValue()).resolves.toBe(
      'https://example.com/out'
    )
    // Switching to Page shows the select, and back keeps the address.
    await primary.getByRole('button', { name: 'Page', exact: true }).click()
    await primary.getByRole('combobox', { name: 'Page' }).waitFor()
    await primary.getByRole('button', { name: 'Address', exact: true }).click()
    await expect(primary.getByRole('textbox', { name: 'Address' }).inputValue()).resolves.toBe(
      'https://example.com/out'
    )
  })

  it('shows linkToDraft under the link after the dry run of send to review', async () => {
    await pageOf(BROCHURE_UID, 'Team', 'team')
    const documentId = await session.seed(
      BROCHURE_UID,
      [
        { __component: 'shared.rich-text', body: 'Who we are.' },
        {
          __component: 'section.cta',
          title: 'Meet us',
          primaryLink: { label: 'The team', url: '/team' },
        },
      ],
      'About us',
      { slug: 'about-us' }
    )
    const page = await session.open(BROCHURE_UID, documentId)
    await page.getByRole('button', { name: 'Send to review' }).click()
    const dialog = page.getByRole('dialog', { name: 'Send to review' })
    await dialog.getByText(/1 link points to a draft page \(Team\)/).waitFor()
    // Selecting the link closes the dialog and selects its block.
    await dialog.getByRole('button', { name: 'Show the link of block 2: primaryLink' }).click()
    await dialog.waitFor({ state: 'detached' })
    await page.getByRole('heading', { level: 2, name: /call to action|cta/i }).waitFor()
    const warning = group(page, 'Primary link').getByTestId('link-warning')
    await expect(warning.textContent()).resolves.toBe(
      'Links to “Team”, a draft: /team answers 404 until it is published. · linkToDraft'
    )
    // Once the link no longer stores that path, the warning goes.
    await group(page, 'Primary link').getByRole('button', { name: 'Address', exact: true }).click()
    await group(page, 'Primary link').getByRole('textbox', { name: 'Address' }).fill('/elsewhere')
    await eventually(() => warning.count()).toBe(0)
  })

  it("edits a hero's badge and an image credit", async () => {
    const documentId = await session.seed(
      LANDING_UID,
      [{ __component: 'shared.media', caption: 'A garden' }],
      'Credits'
    )
    const page = await open(LANDING_UID, documentId, /media/i)
    const credit = group(page, 'Credit')
    await credit.getByRole('textbox', { name: 'Author', exact: true }).fill('Ana')
    // A credit needs its licence: the page waits for it before it saves.
    await credit.getByText('This field is required. The page is saved once it has text.').waitFor()
    await credit.getByRole('button', { name: /^cc0$/i }).click()
    await eventually(async () => (await cmBlock(LANDING_UID, documentId)).credit).toMatchObject({
      kind: 'photo',
      author: 'Ana',
      license: 'cc0',
    })
    await credit.getByRole('button', { name: 'Remove credit' }).click()
    await eventually(async () => (await cmBlock(LANDING_UID, documentId)).credit).toBeNull()

    const withBadge = await session.seed(LEAFLET, [hero()], 'Badge', { slug: 'badge' })
    const second = await open(LEAFLET, withBadge, /Hero/)
    const badge = group(second, 'Badge')
    await badge.getByRole('textbox', { name: 'Text' }).fill('New')
    await eventually(async () => (await cmBlock(LEAFLET, withBadge)).badge).toEqual({
      text: 'New',
      icon: null,
    })
    await badge.getByRole('button', { name: 'Remove badge' }).click()
    await eventually(async () => (await cmBlock(LEAFLET, withBadge)).badge).toBeNull()
  })
})
