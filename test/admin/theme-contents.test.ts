import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { AddressInfo } from 'node:net'
import AxeBuilder from '@axe-core/playwright'
import type { Core, UID } from '@strapi/strapi'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'
import { SITE_UID } from '../../server/src/constants/site'
import type { CatalogueSlot } from '../../server/src/types/themes'
import { cleanupStrapi, setupStrapi } from '../strapi/harness'
import { newThemeBehaviour, startThemeSite, type ThemeSite } from '../strapi/theme-site'
import type { AdminRoles, AdminUsers } from './admin-services'
import type { PageElement } from './page-dom'

const PASSWORD = 'Password1234'
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa']

const SLOTS = [
  'ThemeMark',
  'ThemeHero',
  'ThemeDivider',
  'ThemeEmptyState',
  'ThemeIllustration',
  'ThemeProgressMarker',
  'ThemeSupportArt',
]

const svgUrl = (body: string) =>
  `data:image/svg+xml;base64,${Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${body}</svg>`
  ).toString('base64')}`
const DRAWN = svgUrl('<rect width="10" height="10"/>')
// Markup that would act if it were part of the admin's document.
const HOSTILE = svgUrl('<script>window.pwned = true</script><rect id="from-the-theme"/>')

const file = (name: string, bytes: number) => ({ file: `slots/${name}`, bytes })
/** Every form but `component`: 6.0 kB of drawings (6144 bytes) in five files, and a CSS file. */
const DATA_SLOTS: CatalogueSlot[] = [
  { slot: 'ThemeMark', form: 'drawing', files: [file('ThemeMark.svg', 1024)] },
  {
    slot: 'ThemeHero',
    form: 'drawing',
    files: [file('ThemeHero.compact.svg', 512), file('ThemeHero.svg', 2560)],
  },
  { slot: 'ThemeDivider', form: 'default', files: [] },
  { slot: 'ThemeEmptyState', form: 'drawing', files: [file('ThemeEmptyState.svg', 1024)] },
  { slot: 'ThemeIllustration', form: 'set', files: [file('ThemeIllustration/1.svg', 1024)] },
  { slot: 'ThemeProgressMarker', form: 'css', files: [file('ThemeProgressMarker.css', 307)] },
  { slot: 'ThemeSupportArt', form: 'default', files: [] },
]
const DRAWINGS = DATA_SLOTS.flatMap(({ slot, form, files }) =>
  form === 'css'
    ? []
    : files.map(({ file: path }) => ({
        slot,
        file: path,
        image: slot === 'ThemeMark' ? HOSTILE : DRAWN,
      }))
)

/** `expect.poll` with the time of a page load. */
const eventually = <T>(read: () => Promise<T> | T) => expect.poll(read, { timeout: 20_000 })

describe('what a theme ships, in the admin', () => {
  let strapi: Core.Strapi
  let base: string
  let site: ThemeSite
  let browser: Browser
  let documentId = ''
  let superAdminId = 0
  let users = 0
  const contexts: BrowserContext[] = []

  /** A logged-in page of a new user of `roleId`, in a context of its own. */
  async function signIn(roleId = superAdminId): Promise<Page> {
    users += 1
    const email = `contents-${users}@example.com`
    await (strapi.service('admin::user') as AdminUsers).create({
      email,
      firstname: 'Admin',
      lastname: 'Test',
      password: PASSWORD,
      roles: [roleId],
      isActive: true,
    })
    const context = await browser.newContext({
      viewport: { width: 1600, height: 1200 },
      bypassCSP: true,
    })
    contexts.push(context)
    const page = await context.newPage()
    await page.goto(`${base}/admin/auth/login`)
    await page.locator('input[name="email"]').fill(email)
    await page.locator('input[name="password"]').fill(PASSWORD)
    await page.getByRole('button', { name: 'Login' }).click()
    await page.waitForURL(/\/admin(?!\/auth)/)
    return page
  }

  const pathOf = (theme: string, version: string, slug = 'default') =>
    `${base}/admin/plugins/micelio/themes/contents?${new URLSearchParams({ site: slug, theme, version }).toString()}`

  async function open(theme: string, version: string): Promise<Page> {
    const page = await signIn()
    await show(page, theme, version)
    return page
  }

  /** Goes to the page of a theme and waits for its answer to be shown. */
  async function show(page: Page, theme: string, version: string): Promise<void> {
    await page.goto(pathOf(theme, version))
    await page.getByRole('heading', { level: 1, name: /^What (?!it ).+ ships$/ }).waitFor()
  }

  const headings = (page: Page) => page.getByRole('main').locator('h2').allTextContents()
  const chips = (page: Page) => page.locator('[data-header] [data-chip]').allTextContents()
  const meta = (page: Page) => page.locator('[data-header] p').first().textContent()
  const rows = (page: Page) => page.locator('[data-slot-row]')
  const row = (page: Page, slot: string) => page.locator(`[data-slot-row="${slot}"]`)
  const cell = (page: Page, slot: string, at: number) => row(page, slot).locator('td').nth(at)
  const lines = (page: Page) => page.locator('[data-line]').allTextContents()
  const part = (page: Page, key: string) => page.locator(`[data-part="${key}"] dd`).textContent()
  /** Each figure of the summary as "value label". */
  const figures = async (page: Page) =>
    (await page.locator('[data-figure]').allInnerTexts()).map((text) => text.replace(/\s+/g, ' '))
  const footer = (page: Page) => page.locator('[data-footer]').textContent()

  /** How far the slot table reaches past its card, in pixels. */
  const overflowOfSlots = (page: Page) =>
    page.evaluate<number>(
      "(() => { const table = document.querySelector('table'); return table.getBoundingClientRect().right - table.closest('section').getBoundingClientRect().right })()"
    )

  async function violationsOf(page: Page): Promise<unknown[]> {
    await page.waitForFunction(
      'document.getAnimations().every((each) => each.playState !== "running")'
    )
    const results = await new AxeBuilder({ page }).include('main').withTags(WCAG_TAGS).analyze()
    return results.violations.flatMap(({ id, nodes }) =>
      nodes.map(({ target, failureSummary }) => ({ id, target, failureSummary }))
    )
  }

  const catalogue = () => site.themes.behaviour.catalogue
  const starter = () => catalogue().installed.find(({ id }) => id === 'starter')!
  const reportOf = (id: string, version: string) =>
    catalogue().reports.find((report) => report.id === id && report.version === version)!

  /** `starter` as a data-only theme that fills five slots, with their drawings. */
  function drawStarter(): void {
    starter().slots = DATA_SLOTS
    site.themes.behaviour.contents['starter@1.2.0'] = {
      drawings: DRAWINGS,
      fonts: ['Fraunces', 'Inter'],
      languages: ['en', 'es'],
    }
  }

  beforeAll(async () => {
    process.env.SERVE_ADMIN_PANEL = 'true'
    strapi = await setupStrapi()
    const { port } = strapi.server.httpServer.address() as AddressInfo
    base = `http://127.0.0.1:${port}`
    site = await startThemeSite()
    const sites = strapi.documents(SITE_UID)
    const seeded = (await sites.findFirst({ filters: { isDefault: true } })) as unknown as {
      documentId: string
    }
    documentId = seeded.documentId
    await sites.update({ documentId, data: { url: site.origin } as never })
    const superAdmin = (await strapi.db.query('admin::role').findOne({
      where: { code: 'strapi-super-admin' },
    })) as { id: number }
    superAdminId = superAdmin.id
    browser = await chromium.launch()
  })

  beforeEach(async () => {
    Object.assign(site.themes.behaviour, newThemeBehaviour(), {
      isContentsDown: false,
    })
    await strapi
      .documents(SITE_UID as UID.ContentType)
      .update({ documentId, data: { theme: { installed: [] } } as never })
  })

  afterEach(async () => {
    for (const context of contexts.splice(0)) await context.close()
  })

  afterAll(async () => {
    await browser?.close()
    await site?.close()
    await cleanupStrapi()
    delete process.env.SERVE_ADMIN_PANEL
  })

  it('lists the seven slots of an installed theme with their forms, sizes and drawings', async () => {
    drawStarter()
    const page = await open('starter', '1.2.0')
    await expect(page.getByRole('heading', { level: 1 }).textContent()).resolves.toBe(
      'What Starter ships'
    )
    await expect(meta(page)).resolves.toBe('starter 1.2.0')
    await expect(chips(page)).resolves.toEqual([
      'data-only',
      'contract 2.3',
      '4 slots as drawings',
      'Admitted · AA · budgets pass',
    ])
    await expect(headings(page)).resolves.toEqual(['No code in this package', 'Slots', 'Structure'])
    await expect(figures(page)).resolves.toEqual([
      '0 components or scripts',
      '6.0 kB of drawings, in 5 files',
    ])

    const table = page.getByRole('grid', { name: 'Slots of the theme' })
    await expect(table.getByRole('columnheader').allTextContents()).resolves.toEqual([
      'Slot',
      'Drawing',
      'Form',
      'Size',
      'What the core does with it',
    ])
    await expect(
      rows(page).evaluateAll((all: PageElement[]) =>
        all.map((node) => node.getAttribute('data-slot-row'))
      )
    ).resolves.toEqual(SLOTS)
    const formOf = (slot: string) => cell(page, slot, 2).locator('[data-chip]').textContent()
    await expect(Promise.all(SLOTS.map(formOf))).resolves.toEqual([
      'Drawing (SVG)',
      'Drawing (SVG)',
      'Core default',
      'Drawing (SVG)',
      'Set of 1 drawing',
      'CSS',
      'Core default',
    ])
    const sizeOf = (slot: string) => cell(page, slot, 3).locator('[data-sizes]').textContent()
    await expect(Promise.all(SLOTS.map(sizeOf))).resolves.toEqual([
      '1.0 kB',
      '0.5 kB2.5 kB',
      '—',
      '1.0 kB',
      '1.0 kB',
      '0.3 kB',
      '—',
    ])
    // The file names are beside the drawings; only a file with no drawing is named under its form.
    await expect(cell(page, 'ThemeHero', 2).textContent()).resolves.toBe('Drawing (SVG)')
    await expect(cell(page, 'ThemeProgressMarker', 2).textContent()).resolves.toBe(
      'CSSThemeProgressMarker.css'
    )
    // The five columns fit the card at 1280 px: the last one is not scrolled out of sight.
    await page.setViewportSize({ width: 1280, height: 1200 })
    await eventually(() => overflowOfSlots(page)).toBeLessThanOrEqual(0)
    await expect(cell(page, 'ThemeDivider', 4).textContent()).resolves.toBe(
      "The theme ships none; the core's own is used."
    )
    await expect(cell(page, 'ThemeIllustration', 4).textContent()).resolves.toBe(
      'Picks one for each category.'
    )

    // Each drawing is an image of the answer's `data:` URL, beside its name, and nothing else.
    const images = table.locator('img')
    await expect(
      images.evaluateAll((all: PageElement[]) =>
        all.map((node) => [node.getAttribute('src'), node.getAttribute('alt')])
      )
    ).resolves.toEqual(DRAWINGS.map(({ image }) => [image, '']))
    await eventually(() =>
      images.evaluateAll((all) =>
        all.every((node) => (node as unknown as { naturalWidth: number }).naturalWidth > 0)
      )
    ).toBe(true)
    await expect(cell(page, 'ThemeHero', 1).textContent()).resolves.toBe(
      'ThemeHero.compact.svgThemeHero.svg'
    )
    await expect(page.locator('#from-the-theme').count()).resolves.toBe(0)
    await expect(page.evaluate('window.pwned')).resolves.toBeUndefined()
    await expect(
      page.getByText("Drawings are shown without the theme's own CSS.", { exact: true }).count()
    ).resolves.toBe(1)

    const structure = page.getByRole('grid', { name: 'Structure of the theme' })
    await expect(structure.locator('tbody tr').allTextContents()).resolves.toEqual([
      'Headercentered',
      'Homeindex',
      'Post listlist',
      'Articlecentered',
      'Footerminimal',
    ])
    await expect(part(page, 'modes')).resolves.toBe('light · dark')
    await expect(part(page, 'fonts')).resolves.toBe('Fraunces · Inter')
    await expect(part(page, 'languages')).resolves.toBe('en · es')
    await expect(part(page, 'package')).resolves.toBe(
      `${starter().packageDigest} · 20.0 kB (compressed package)`
    )
    await expect(footer(page)).resolves.toBe(
      'The sizes of the slot files are read from the installed package. The size of the package is the one its admission report gives.'
    )

    // Without a report the digest has no size, and the footer says nothing of it.
    catalogue().reports = []
    await page.reload()
    await rows(page).first().waitFor()
    await expect(part(page, 'package')).resolves.toBe(starter().packageDigest)
    await expect(footer(page)).resolves.toBe(
      'The sizes of the slot files are read from the installed package.'
    )
  })

  it('shows a theme that is not installed from its report, marked as declared by the registry', async () => {
    reportOf('sendero', '2.1.0').declarativeSlots = DATA_SLOTS.flatMap(({ slot, files }) =>
      files.map((each) => ({ slot, ...each }))
    )
    const listed = catalogue().registry!.find(({ id }) => id === 'sendero')!.versions[0]!
    const page = await open('sendero', '2.1.0')
    await expect(page.getByRole('heading', { level: 1 }).textContent()).resolves.toBe(
      'What sendero ships'
    )
    await expect(meta(page)).resolves.toBe('sendero 2.1.0 · MIT · tier official')
    await expect(chips(page)).resolves.toEqual([
      'data-only',
      'contract 2.3',
      '4 slots as drawings',
      'Admitted · AA · budgets pass',
      'declared by the registry',
    ])
    await expect(headings(page)).resolves.toEqual(['No code in this package', 'Slots'])
    await expect(rows(page).count()).resolves.toBe(7)
    await expect(page.getByRole('columnheader').allTextContents()).resolves.toEqual([
      'Slot',
      'Form',
      'Size',
      'What the core does with it',
    ])
    await expect(cell(page, 'ThemeHero', 1).textContent()).resolves.toBe(
      'Drawing (SVG)ThemeHero.compact.svgThemeHero.svg'
    )
    await expect(cell(page, 'ThemeProgressMarker', 1).textContent()).resolves.toBe(
      'CSSThemeProgressMarker.css'
    )
    await expect(cell(page, 'ThemeHero', 2).textContent()).resolves.toBe('0.5 kB2.5 kB')
    await expect(page.getByRole('main').locator('img').count()).resolves.toBe(0)
    await page.setViewportSize({ width: 1280, height: 1200 })
    await eventually(() => overflowOfSlots(page)).toBeLessThanOrEqual(0)
    await expect(lines(page)).resolves.toEqual(['Known once the theme is installed'])
    await expect(part(page, 'package')).resolves.toBe(
      `${listed.digest} · 20.0 kB (compressed package)`
    )
    await expect(page.locator('[data-part]').count()).resolves.toBe(1)
    await expect(footer(page)).resolves.toBe(
      'Sizes and counts come from the admission report, as declared by the registry.'
    )
  })

  it('says that a code theme ships code, installed or not', async () => {
    // As a frontend answers for a built-in theme: its contents, with no drawing.
    site.themes.behaviour.contents['bogota@1.0.0'] = { drawings: [], fonts: [], languages: [] }
    const page = await open('bogota', '1.0.0')
    await expect(chips(page)).resolves.toContain('code theme')
    await expect(headings(page)).resolves.toEqual(['This package ships code', 'Slots', 'Structure'])
    await expect(figures(page)).resolves.toEqual(['1 slot with a component'])
    await expect(cell(page, 'ThemeMark', 1).locator('[data-chip]').textContent()).resolves.toBe(
      'Component (code)'
    )
    await expect(cell(page, 'ThemeMark', 3).textContent()).resolves.toBe(
      "The theme's own component renders this slot."
    )

    // Not installed, with a report that lists drawn files and without one: no slot table.
    const unknown = 'It ships code, and the registry does not say which slots.'
    for (const hasReport of [true, false]) {
      if (!hasReport) catalogue().reports = []
      await show(page, 'mosaico', '0.9.0')
      await page.getByText(unknown, { exact: true }).waitFor()
      await expect(headings(page)).resolves.toEqual(['This package ships code', 'Slots'])
      await expect(rows(page).count()).resolves.toBe(0)
      await expect(figures(page)).resolves.toEqual([])
      await expect(lines(page)).resolves.toEqual([unknown, 'Known once the theme is installed'])
    }
  })

  it('opens from What it ships on a card, whose chip counts the slots', async () => {
    const page = await signIn()
    await page.goto(`${base}/admin/plugins/micelio/themes`)
    const card = (theme: string) => page.locator(`article[data-theme-card="${theme}"]`)
    const chip = (theme: string) => card(theme).locator('[data-chip="slots"]')
    const link = (theme: string) => card(theme).getByRole('link', { name: /^What it ships/ })
    await card('starter').waitFor()
    await expect(chip('starter').textContent()).resolves.toBe('data-only · 1 slot')
    await expect(chip('bogota').count()).resolves.toBe(0)
    await expect(link('bogota').count()).resolves.toBe(1)
    await page.getByRole('tab', { name: /^Updates/ }).click()
    await card('starter').waitFor()
    await expect(link('starter').count()).resolves.toBe(0)
    await expect(chip('starter').count()).resolves.toBe(0)

    await page.getByRole('tab', { name: /^Available in the registry/ }).click()
    await expect(chip('sendero').textContent()).resolves.toBe('data-only · 1 slot')
    await expect(chip('mosaico').count()).resolves.toBe(0)
    await expect(link('sendero').getAttribute('aria-label')).resolves.toBe(
      'What it ships: sendero 2.1.0'
    )
    // A code theme the image was not built with has this link alone.
    await expect(card('mosaico').locator('a, button').allTextContents()).resolves.toEqual([
      'What it ships',
    ])

    starter().slots = DATA_SLOTS
    await page.reload()
    await expect(chip('starter').textContent()).resolves.toBe('data-only · 5 slots')
    await link('starter').click()
    await page.waitForURL(/\/themes\/contents\?site=default&theme=starter&version=1\.2\.0$/)
    await page.getByRole('heading', { level: 1, name: 'What Starter ships' }).waitFor()
    await page.getByRole('link', { name: 'Back to themes' }).click()
    await page.waitForURL(/\/themes\?site=default$/)

    await page.getByRole('tab', { name: /^Available in the registry/ }).click()
    await link('mosaico').click()
    await page.getByRole('heading', { level: 1, name: 'What mosaico ships' }).waitFor()
  })

  it('has no What it ships on a card with no version or that no catalogue names', async () => {
    catalogue().installed.push({
      id: 'anon',
      version: '',
      packageDigest: `sha256:${'a'.repeat(64)}`,
      contract: '2.3',
      code: false,
      store: 'built-in',
    })
    // A theme of the list that no catalogue names: its install failed, and the index does not list it.
    const lienzo = {
      themeId: 'lienzo',
      themeVersion: '0.4.1',
      themeDigest: `sha256:${'c'.repeat(64)}`,
    }
    site.themes.behaviour.readInstalled = async () => [lienzo]
    site.themes.behaviour.installs = {
      'lienzo@0.4.1': { state: 'failed', reason: 'gone', retryable: false },
    }
    await strapi
      .documents(SITE_UID as UID.ContentType)
      .update({ documentId, data: { theme: { installed: [lienzo] } } as never })

    const page = await signIn()
    await page.goto(`${base}/admin/plugins/micelio/themes`)
    const card = (theme: string) => page.locator(`article[data-theme-card="${theme}"]`)
    const links = (theme: string) => card(theme).getByRole('link', { name: /^What it ships/ })
    await card('anon').waitFor()
    await expect(
      card('anon')
        .getByRole('link', { name: /^Preview/ })
        .count()
    ).resolves.toBe(1)
    await expect(links('anon').count()).resolves.toBe(0)
    await expect(links('starter').count()).resolves.toBe(1)

    await page.getByRole('tab', { name: /^Available in the registry/ }).click()
    await card('lienzo').waitFor()
    await expect(
      card('lienzo')
        .getByRole('button', { name: /^Remove/ })
        .count()
    ).resolves.toBe(1)
    await expect(links('lienzo').count()).resolves.toBe(0)
    await expect(links('sendero').count()).resolves.toBe(1)
  })

  it('shows no slot table for a registry theme with no report', async () => {
    catalogue().reports = []
    const page = await open('sendero', '2.1.0')
    await expect(meta(page)).resolves.toBe('sendero 2.1.0 · MIT · tier official')
    await expect(chips(page)).resolves.toEqual([
      'data-only',
      'contract 2.3',
      'No admission report',
      'declared by the registry',
    ])
    await expect(lines(page)).resolves.toEqual(['Known once the theme is installed'])
    await expect(headings(page)).resolves.toEqual([])
    await expect(page.locator('[data-summary], table').count()).resolves.toBe(0)
    await expect(page.locator('[data-footer]').count()).resolves.toBe(0)
  })

  it('says which parts the frontend does not answer, and shows a refusal, with Try again when the frontend is down', async () => {
    const unsaid = 'This frontend does not say'
    // A frontend before bogd3v/micelio#1018 and #1207, whose contents route does not answer.
    const installed = starter()
    delete installed.name
    delete installed.modes
    delete installed.layout
    delete installed.slots
    site.themes.behaviour.isContentsDown = true
    delete reportOf('starter', '1.2.0').packageBytes
    const page = await open('starter', '1.2.0')
    await expect(page.getByRole('heading', { level: 1 }).textContent()).resolves.toBe(
      'What starter ships'
    )
    await expect(lines(page)).resolves.toEqual([unsaid, unsaid])
    await expect(part(page, 'modes')).resolves.toBe(unsaid)
    await expect(part(page, 'fonts')).resolves.toBe(unsaid)
    await expect(part(page, 'languages')).resolves.toBe(unsaid)
    await expect(part(page, 'package')).resolves.toBe(installed.packageDigest)
    await expect(figures(page)).resolves.toEqual(['0 components or scripts'])
    await expect(page.locator('table, [data-footer]').count()).resolves.toBe(0)

    // A report without the files of the slots.
    delete reportOf('sendero', '2.1.0').declarativeSlots
    await show(page, 'sendero', '2.1.0')
    await expect(lines(page)).resolves.toEqual([unsaid, 'Known once the theme is installed'])

    // A drawing with no image shows its name alone.
    Object.assign(site.themes.behaviour, newThemeBehaviour(), { isContentsDown: false })
    drawStarter()
    site.themes.behaviour.contents['starter@1.2.0'] = {
      drawings: [{ slot: 'ThemeMark', file: 'slots/ThemeMark.svg' }],
      fonts: [],
      languages: [],
    }
    await show(page, 'starter', '1.2.0')
    await expect(cell(page, 'ThemeMark', 1).textContent()).resolves.toBe('ThemeMark.svg')
    await expect(page.getByRole('main').locator('img').count()).resolves.toBe(0)
    await expect(part(page, 'fonts')).resolves.toBe('None')

    const alert = page.getByRole('main').getByRole('alert')
    const retry = page.getByRole('button', { name: 'Try again' })
    await page.goto(pathOf('starter', '9.9.9'))
    await eventually(() => alert.textContent()).toBe('The frontend has no theme starter at 9.9.9.')
    await expect(retry.count()).resolves.toBe(0)
    await page.goto(pathOf('starter', ''))
    await eventually(() => alert.textContent()).toContain('The query needs id')
    await expect(retry.count()).resolves.toBe(0)
    await page.goto(pathOf('starter', '1.2.0', 'nowhere'))
    await eventually(() => alert.textContent()).toBe('There is no site "nowhere".')
    await expect(retry.count()).resolves.toBe(0)

    site.themes.behaviour.isDown = true
    await page.goto(pathOf('starter', '1.2.0'))
    await eventually(() => alert.textContent()).toBe(
      'The frontend of the site did not answer its theme catalogue.'
    )
    site.themes.behaviour.isDown = false
    await retry.click()
    await page.getByRole('heading', { level: 1, name: 'What Starter ships' }).waitFor()

    // No answer at all.
    await page.route(`${base}/micelio/themes/contents?*`, (route) => route.abort())
    await page.reload()
    await eventually(() => alert.textContent()).toBe('The theme could not be read.')
    await expect(retry.count()).resolves.toBe(1)
  })

  it('has no Drawing column when the frontend answers the slots and not their contents', async () => {
    drawStarter()
    site.themes.behaviour.isContentsDown = true
    const page = await open('starter', '1.2.0')
    await rows(page).first().waitFor()
    const table = page.getByRole('grid', { name: 'Slots of the theme' })
    await expect(table.getByRole('columnheader').allTextContents()).resolves.toEqual([
      'Slot',
      'Form',
      'Size',
      'What the core does with it',
    ])
    // The files are named under their form, as they are for a theme that is not installed.
    await expect(cell(page, 'ThemeMark', 1).textContent()).resolves.toBe(
      'Drawing (SVG)ThemeMark.svg'
    )
    await expect(page.getByRole('main').locator('img').count()).resolves.toBe(0)
    await expect(
      page.getByText("Drawings are shown without the theme's own CSS.", { exact: true }).count()
    ).resolves.toBe(0)
    await expect(part(page, 'fonts')).resolves.toBe('This frontend does not say')
  })

  it('shows no figure of drawings for a data-only theme with none', async () => {
    starter().slots = [
      {
        slot: 'ThemeProgressMarker',
        form: 'css',
        files: [{ file: 'slots/ThemeProgressMarker.css', bytes: 307 }],
      },
    ]
    const page = await open('starter', '1.2.0')
    await rows(page).first().waitFor()
    await expect(figures(page)).resolves.toEqual(['0 components or scripts'])
  })

  it('stands each drawing on a light box, also on the dark theme of the admin', async () => {
    drawStarter()
    const page = await signIn()
    const white = 'rgb(255, 255, 255)'
    for (const [theme, card] of [
      ['dark', 'rgb(33, 33, 52)'],
      ['light', white],
    ] as const) {
      await page.evaluate(`localStorage.setItem('STRAPI_THEME', '${theme}')`)
      await show(page, 'starter', '1.2.0')
      await rows(page).first().waitFor()
      // The card says which theme the admin is in.
      await expect(
        page.evaluate(
          "getComputedStyle(document.querySelector('table').closest('section')).backgroundColor"
        )
      ).resolves.toBe(card)
      await expect(
        page.evaluate(
          "[...document.querySelectorAll('[data-drawing] img')].map((image) => getComputedStyle(image.parentElement).backgroundColor)"
        )
      ).resolves.toEqual(DRAWINGS.map(() => white))
    }
  })

  it('has no Drawing column for a theme with no drawing', async () => {
    starter().slots = [
      {
        slot: 'ThemeProgressMarker',
        form: 'css',
        files: [{ file: 'slots/ThemeProgressMarker.css', bytes: 307 }],
      },
    ]
    site.themes.behaviour.contents['starter@1.2.0'] = { drawings: [], fonts: [], languages: [] }
    const page = await open('starter', '1.2.0')
    await rows(page).first().waitFor()
    // The frontend answered the contents: the theme draws nothing.
    await expect(part(page, 'fonts')).resolves.toBe('None')
    await expect(
      page
        .getByRole('grid', { name: 'Slots of the theme' })
        .getByRole('columnheader')
        .allTextContents()
    ).resolves.toEqual(['Slot', 'Form', 'Size', 'What the core does with it'])
    await expect(cell(page, 'ThemeProgressMarker', 1).textContent()).resolves.toBe(
      'CSSThemeProgressMarker.css'
    )
    await expect(
      page.getByText("Drawings are shown without the theme's own CSS.", { exact: true }).count()
    ).resolves.toBe(0)
  })

  it('has no axe violation', async () => {
    drawStarter()
    const page = await open('starter', '1.2.0')
    await rows(page).first().waitFor()
    await expect(violationsOf(page)).resolves.toEqual([])
    for (const [theme, version] of [
      ['bogota', '1.0.0'],
      ['sendero', '2.1.0'],
      ['mosaico', '0.9.0'],
    ] as const) {
      await show(page, theme, version)
      await expect(violationsOf(page)).resolves.toEqual([])
    }
    await page.goto(pathOf('starter', '9.9.9'))
    await page.getByRole('main').getByRole('alert').waitFor()
    await expect(violationsOf(page)).resolves.toEqual([])
    await page.goto(`${base}/admin/plugins/micelio/themes`)
    await page.locator('article[data-theme-card="starter"]').waitFor()
    await expect(violationsOf(page)).resolves.toEqual([])
  })

  it('shows the page only to a role with the themes permission', async () => {
    const roles = strapi.service('admin::role') as AdminRoles
    const newRole = async (name: string, action: string) => {
      const { id } = await roles.create({ name, description: name })
      await roles.assignPermissions(id, [{ action, subject: null, properties: {}, conditions: [] }])
      return id
    }
    const allowed = await signIn(await newRole('Themes', 'plugin::micelio.themes.manage'))
    await show(allowed, 'starter', '1.2.0')

    const other = await signIn(await newRole('Status', 'plugin::micelio.status.read'))
    const asked: string[] = []
    other.on('request', (request) => {
      if (request.url().startsWith(`${base}/micelio/themes`)) asked.push(request.url())
    })
    await other.goto(pathOf('starter', '1.2.0'))
    await other.getByRole('link', { name: 'Status', exact: true }).waitFor()
    await other.waitForLoadState('networkidle')
    await expect(other.getByRole('heading', { name: /ships/ }).count()).resolves.toBe(0)
    expect(asked).toEqual([])
  })
})
