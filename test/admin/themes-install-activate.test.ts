import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { AddressInfo } from 'node:net'
import AxeBuilder from '@axe-core/playwright'
import type { Core, UID } from '@strapi/strapi'
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
  type Route,
} from 'playwright'
import { SITE_UID } from '../../server/src/constants/site'
import { THEME_ACTIVATION_UID } from '../../server/src/constants/themes'
import { installedFrom, pinFrom } from '../../server/src/themes/rules'
import type { ThemePin } from '../../server/src/types/themes'
import { cleanupStrapi, setupStrapi } from '../strapi/harness'
import { startPreviewSite, type PreviewSite } from '../strapi/preview-site'
import { newThemeBehaviour, startThemeSite, type ThemeSite } from '../strapi/theme-site'
import type { AdminApiTokens, AdminUsers } from './admin-services'

// A page type made with `withPageSettings`: the theme preview shows the site's pages of such types.
const GUIDE_UID = 'api::guide.guide'
const PASSWORD = 'Password1234'
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa']
const EMPTY: ThemePin = { themeId: null, themeVersion: null, themeDigest: null }
const LABEL = 'sendero 2.1.0'
const PREVIEW = 'themes/preview?site=default&theme=sendero&version=2.1.0'
const HEADING = 'Themes in the registry'
const NO_STATUS = 'The frontend is not answering, so no theme can be activated now.'
const INSTALLING = { state: 'installing', reason: null, retryable: false } as const

/** `expect.poll` with the time of a read every three seconds. */
const eventually = <T>(read: () => Promise<T> | T) => expect.poll(read, { timeout: 20_000 })

describe('Install and activate, and Activate, on the Themes page and the theme preview', () => {
  let strapi: Core.Strapi
  let base: string
  let site: PreviewSite
  let landing: ThemeSite
  let browser: Browser
  let documentId = ''
  let landingId = ''
  let siteName = ''
  let superAdminId = 0
  let users = 0
  const contexts: BrowserContext[] = []

  /** The pin of a version the stub's registry lists, or of a theme it does not. */
  const pin = (themeId: string, themeVersion = '1.0.0'): ThemePin => ({
    themeId,
    themeVersion,
    themeDigest:
      newThemeBehaviour()
        .catalogue.registry!.find(({ id }) => id === themeId)
        ?.versions.find(({ version }) => version === themeVersion)?.digest ??
      `sha256:${'c'.repeat(64)}`,
  })
  const sendero = () => pin('sendero', '2.1.0')

  async function setTheme(installed: ThemePin[], active = EMPTY, id = documentId): Promise<void> {
    await strapi
      .documents(SITE_UID as UID.ContentType)
      .update({ documentId: id, data: { theme: { ...active, installed } } as never })
  }

  /** The `theme` of a site, as the database holds it. */
  async function themeOf(id: string): Promise<unknown> {
    const row = (await strapi.db.query(SITE_UID).findOne({
      where: { documentId: id },
      populate: { theme: { populate: { installed: true } } },
    })) as { theme: unknown }
    return row.theme
  }
  const readPin = async (id = documentId) => pinFrom(await themeOf(id))
  const readList = async (id = documentId) => installedFrom(await themeOf(id))
  const listedIds = async (id = documentId) => (await readList(id)).map(({ themeId }) => themeId)

  /** A page of a super admin of its own, at `path`: the routes are rate limited for each user. */
  async function open(path: string, prepare?: (page: Page) => Promise<void>): Promise<Page> {
    users += 1
    const email = `install-activate-${users}@example.com`
    await (strapi.service('admin::user') as AdminUsers).create({
      email,
      firstname: 'Admin',
      lastname: 'Test',
      password: PASSWORD,
      roles: [superAdminId],
      isActive: true,
    })
    const context = await browser.newContext({
      viewport: { width: 1600, height: 1000 },
      bypassCSP: true,
    })
    contexts.push(context)
    const page = await context.newPage()
    await page.goto(`${base}/admin/auth/login`)
    await page.locator('input[name="email"]').fill(email)
    await page.locator('input[name="password"]').fill(PASSWORD)
    await page.getByRole('button', { name: 'Login' }).click()
    await page.waitForURL(/\/admin(?!\/auth)/)
    await prepare?.(page)
    await page.goto(`${base}/admin/plugins/micelio/${path}`)
    return page
  }

  async function showRegistry(page: Page): Promise<void> {
    await page.getByRole('tab', { name: /^Available in the registry/ }).click()
    await page.locator('[data-installed-counter]').waitFor()
  }

  /** The registry tab of the Themes page of the default site. */
  async function openRegistry(prepare?: (page: Page) => Promise<void>): Promise<Page> {
    const page = await open('themes', prepare)
    await showRegistry(page)
    return page
  }

  /**
   * What the browser sends, in order. The stand-in frontend cannot tell the two requests from the
   * reads: the server asks it for its status and catalogue on each.
   */
  function record(page: Page): string[] {
    const sent: string[] = []
    page.on('request', (request) => {
      const [, route] = /\/micelio\/themes(?:\/([\w-]+))?$/.exec(
        new URL(request.url()).pathname
      ) ?? ['', null]
      if (route !== null && route !== 'contents') sent.push(route ?? 'read')
    })
    return sent
  }
  const requestsIn = (sent: string[]) => sent.filter((each) => each !== 'read')
  const readsIn = (sent: string[]) => sent.filter((each) => each === 'read').length

  /** Waits for `count` more reads of the themes. */
  async function reads(sent: string[], count: number): Promise<void> {
    const before = readsIn(sent)
    await eventually(() => readsIn(sent) - before).toBeGreaterThanOrEqual(count)
  }

  const card = (page: Page, label: string) => page.locator(`article[aria-label="${label}"]`)
  const badgeOf = (page: Page, label: string) => card(page, label).locator('[data-badge]')
  const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
  const dialogOf = (page: Page) => page.getByRole('alertdialog')
  const change = (page: Page) => page.locator('[data-theme-change]')
  const focused = (page: Page) => page.evaluate('document.activeElement.textContent')
  const candidateFrame = (page: Page) =>
    page.locator(`section[aria-label="Candidate · ${LABEL}"] iframe`)

  /** Opens the dialog with `name` and confirms it. */
  async function installAndActivate(page: Page, name = `Install and activate ${LABEL}`) {
    await button(page, name).click()
    await dialogOf(page).getByRole('button', { name: 'Install and activate' }).click()
    await dialogOf(page).waitFor({ state: 'detached' })
  }

  /** The text a button names with `aria-describedby`, which must be visible. */
  async function reasonOf(page: Page, target: Locator): Promise<string | null> {
    const id = await target.getAttribute('aria-describedby')
    if (!id) return null
    const text = page.locator(`[id="${id}"]`)
    return (await text.isVisible()) ? text.textContent() : null
  }

  async function violationsOf(page: Page, scope: string): Promise<unknown[]> {
    // A dialog fades in. The bar of a card that installs never ends, so only the scope counts.
    await page.waitForFunction(
      `document.querySelector('${scope}').getAnimations({ subtree: true }).every((each) => each.playState !== "running")`
    )
    const results = await new AxeBuilder({ page }).include(scope).withTags(WCAG_TAGS).analyze()
    return results.violations.flatMap(({ id, nodes }) =>
      nodes.map(({ target, failureSummary }) => ({ id, target, failureSummary }))
    )
  }

  beforeAll(async () => {
    process.env.SERVE_ADMIN_PANEL = 'true'
    strapi = await setupStrapi()
    const { port } = strapi.server.httpServer.address() as AddressInfo
    base = `http://127.0.0.1:${port}`
    site = await startPreviewSite()
    landing = await startThemeSite()
    const sites = strapi.documents(SITE_UID)
    const seeded = (await sites.findFirst({
      filters: { isDefault: true } as never,
    })) as unknown as { documentId: string; name: string }
    documentId = seeded.documentId
    siteName = seeded.name
    await sites.update({ documentId, data: { url: site.origin } as never })
    const created = await sites.create({
      locale: 'en',
      data: {
        name: 'Landing',
        slug: 'landing',
        url: landing.origin,
        modules: { support: false },
      } as never,
    })
    landingId = created.documentId
    const apiToken = await (strapi.service('admin::api-token') as AdminApiTokens).create({
      name: 'themes-install-activate-test',
      type: 'custom',
      lifespan: null,
      permissions: ['plugin::micelio.preview.exchange', 'plugin::micelio.preview.draft'],
    })
    site.connect({ base, apiToken: apiToken.accessKey, adminOrigin: base })
    await strapi.documents(GUIDE_UID as UID.ContentType).create({
      locale: 'en',
      data: {
        title: 'Field notes',
        slug: 'field-notes',
        site: documentId,
        sections: [{ __component: 'shared.rich-text', body: 'Notes on software and the city.' }],
      } as never,
    })
    const superAdmin = (await strapi.db.query('admin::role').findOne({
      where: { code: 'strapi-super-admin' },
    })) as { id: number }
    superAdminId = superAdmin.id
    browser = await chromium.launch()
  })

  beforeEach(async () => {
    // Each frontend reads the pin and the list its site has in the CMS.
    for (const [{ themes }, id] of [
      [site, documentId],
      [landing, landingId],
    ] as const) {
      Object.assign(themes.behaviour, newThemeBehaviour(), {
        registry: undefined,
        isStatusDown: false,
        readPin: () => readPin(id),
        readInstalled: () => readList(id),
      })
      await setTheme([], EMPTY, id)
    }
    await strapi.db.query(THEME_ACTIVATION_UID).deleteMany({ where: {} })
  })

  afterEach(async () => {
    for (const context of contexts.splice(0)) await context.close()
  })

  afterAll(async () => {
    await browser?.close()
    await site?.close()
    await landing?.close()
    await cleanupStrapi()
    delete process.env.SERVE_ADMIN_PANEL
  })

  it('installs a registry theme from its preview and switches the site only once it is installed', async () => {
    const { behaviour } = site.themes
    behaviour.installs = { 'sendero@2.1.0': INSTALLING }
    const page = await open(PREVIEW)
    const sent = record(page)
    const trigger = button(page, 'Install and activate')
    await trigger.click()
    const dialog = dialogOf(page)
    await expect(dialog.getByRole('heading').textContent()).resolves.toBe(
      'Install and activate sendero 2.1.0?'
    )
    await expect(dialog.locator('li').allTextContents()).resolves.toEqual([
      `It joins the themes of ${siteName} (1 of 8).`,
      'The frontend downloads and checks it. It reads the settings of the site when it renders a page, so this can take up to a minute.',
      `${siteName} switches when the theme is installed, while this page stays open. If you leave before, the theme stays on the list and you can activate it from its card.`,
      `If the install fails, ${siteName} stays on its theme.`,
    ])
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await dialog.waitFor({ state: 'detached' })
    expect(requestsIn(sent)).toEqual([])

    await installAndActivate(page, 'Install and activate')
    await page.getByText(/^Waiting for the frontend to install sendero 2\.1\.0/).waitFor()
    await expect(
      page.getByRole('link', { name: /^Open the site/ }).getAttribute('href')
    ).resolves.toBe(site.origin)
    await reads(sent, 2)
    // On the list, and the site keeps its theme: one request so far.
    expect(requestsIn(sent)).toEqual(['install-and-activate'])
    await expect(listedIds()).resolves.toEqual(['sendero'])
    await expect(readPin()).resolves.toEqual(EMPTY)
    await expect(trigger.isDisabled()).resolves.toBe(true)
    await expect(candidateFrame(page).count()).resolves.toBe(0)

    behaviour.installs = {}
    await page.getByText('The frontend now renders sendero 2.1.0.', { exact: true }).waitFor()
    expect(requestsIn(sent)).toEqual(['install-and-activate', 'install-and-activate'])
    await expect(readPin()).resolves.toEqual(sendero())
    await expect(listedIds()).resolves.toEqual(['sendero'])
    // A store holds it now, so the preview shows it.
    await eventually(() =>
      candidateFrame(page).last().contentFrame().locator('html').getAttribute('data-theme')
    ).toBe('sendero')
  })

  it('installs and activates an available theme from its card, and says why when it cannot', async () => {
    const { behaviour } = site.themes
    behaviour.installs = { 'sendero@2.1.0': INSTALLING }
    const page = await openRegistry()
    const sent = record(page)
    await button(page, `Install and activate ${LABEL}`).click()
    await expect(dialogOf(page).getByRole('heading').textContent()).resolves.toBe(
      'Install and activate sendero 2.1.0?'
    )
    await expect(dialogOf(page).locator('li').first().textContent()).resolves.toBe(
      `It joins the themes of ${siteName} (1 of 8).`
    )
    await dialogOf(page).getByRole('button', { name: 'Install and activate' }).click()
    await eventually(() => badgeOf(page, LABEL).textContent()).toBe('Installing')
    await eventually(() => focused(page)).toBe(HEADING)
    // The card does not say that the page can be left, as it does for an Install.
    await expect(card(page, LABEL).locator('[data-listed-text]').textContent()).resolves.toBe(
      'The frontend is downloading and checking it. Keep this page open: the site switches once it is installed.'
    )
    await reads(sent, 2)
    expect(requestsIn(sent)).toEqual(['install-and-activate'])
    await expect(readPin()).resolves.toEqual(EMPTY)
    behaviour.installs = {}
    await page.getByText('The frontend now renders sendero 2.1.0.', { exact: true }).waitFor()
    expect(requestsIn(sent)).toEqual(['install-and-activate', 'install-and-activate'])
    await expect(readPin()).resolves.toEqual(sendero())

    // Install's own reasons, then the frontend that gives no status, where Install stays offered.
    await setTheme(Array.from({ length: 8 }, (_, index) => pin(`trama${index}`)))
    const target = button(page, `Install and activate ${LABEL}`)
    const installs = button(page, `Install ${LABEL}`)
    const check = async (reason: string, isInstallDisabled: boolean) => {
      await page.reload()
      await showRegistry(page)
      await expect(target.isDisabled()).resolves.toBe(true)
      await expect(reasonOf(page, target)).resolves.toBe(reason)
      await expect(installs.isDisabled()).resolves.toBe(isInstallDisabled)
      // Once on the card, though both buttons name it.
      await expect(card(page, LABEL).getByText(reason, { exact: true }).count()).resolves.toBe(1)
    }
    await check('The list is full (8 of 8). Remove a theme to install another.', true)
    await setTheme([])
    behaviour.registry = { install: true, tiers: ['verified'] }
    await check('This frontend does not install themes of the official tier.', true)
    behaviour.registry = { install: false, tiers: [] }
    await check('This frontend installs no themes.', true)
    behaviour.isStatusDown = true
    await check(NO_STATUS, false)

    // The preview says the same.
    await page.goto(`${base}/admin/plugins/micelio/${PREVIEW}`)
    const preview = button(page, 'Install and activate')
    await preview.waitFor()
    await expect(preview.isDisabled()).resolves.toBe(true)
    await expect(reasonOf(page, preview)).resolves.toBe(NO_STATUS)
    behaviour.isStatusDown = false
    await page.reload()
    await preview.waitFor()
    await expect(preview.isDisabled()).resolves.toBe(true)
    await expect(reasonOf(page, preview)).resolves.toBe('This frontend installs no themes.')
  })

  it("keeps the site's theme when the install fails, and says why", async () => {
    const before = { ...EMPTY, themeId: 'starter' }
    await setTheme([], before)
    const { behaviour } = site.themes
    behaviour.installs = { 'sendero@2.1.0': INSTALLING }
    const page = await open(PREVIEW)
    const sent = record(page)
    await installAndActivate(page, 'Install and activate')
    await reads(sent, 1)
    const reason = 'svg: slots/ThemeHero.svg: line 2: the element <script> is not allowed'
    behaviour.installs = { 'sendero@2.1.0': { state: 'failed', reason, retryable: false } }
    const alert = page.getByRole('main').getByRole('alert').filter({ hasText: 'keeps its theme' })
    await eventually(() => alert.allTextContents()).toEqual([
      `${siteName} keeps its theme: the frontend did not install sendero 2.1.0. Reason: ${reason}`,
    ])
    await expect(readPin()).resolves.toEqual(before)
    await expect(site.themes.active()).resolves.toMatchObject({ id: 'starter' })
    expect(requestsIn(sent)).toEqual(['install-and-activate'])

    // Asked again, the first answer says already that it failed: nothing waits.
    await installAndActivate(page, 'Install and activate')
    await eventually(() => alert.count()).toBe(1)
    expect(requestsIn(sent)).toEqual(['install-and-activate', 'install-and-activate'])
    await expect(readPin()).resolves.toEqual(before)
  })

  it('stops waiting on a failure that may pass and after three minutes, and keeps the theme on the list', async () => {
    const { behaviour } = site.themes
    behaviour.installs = { 'sendero@2.1.0': INSTALLING }
    const page = await openRegistry((opened) => opened.clock.install())
    const sent = record(page)
    await installAndActivate(page)
    await eventually(() => badgeOf(page, LABEL).textContent()).toBe('Installing')
    behaviour.installs = {
      'sendero@2.1.0': { state: 'failed', reason: 'the registry answered 503', retryable: true },
    }
    await eventually(() => change(page).textContent()).toBe(
      `${siteName} keeps its theme: sendero 2.1.0 could not be installed yet. The frontend tries again on its own; once it is installed, activate it from its card. Reason: the registry answered 503`
    )
    const activate = button(page, `Activate ${LABEL}`)
    await expect(activate.count()).resolves.toBe(0)
    // The frontend tried again: the site does not switch, and the card offers it.
    behaviour.installs = {}
    await eventually(() => activate.count()).toBe(1)
    expect(requestsIn(sent)).toEqual(['install-and-activate'])
    await expect(readPin()).resolves.toEqual(EMPTY)
    await expect(listedIds()).resolves.toEqual(['sendero'])

    await setTheme([])
    behaviour.installs = { 'sendero@2.1.0': INSTALLING }
    await page.reload()
    await showRegistry(page)
    await installAndActivate(page)
    await eventually(() => badgeOf(page, LABEL).textContent()).toBe('Installing')
    await page.clock.fastForward('03:01')
    await eventually(() => change(page).locator('p').allTextContents()).toEqual([
      `${siteName} keeps its theme: this page stopped waiting for sendero 2.1.0 to install. It stays on the list; once it is installed, activate it from its card.`,
    ])
    behaviour.installs = {}
    await page.clock.fastForward('00:31')
    await eventually(() => activate.count()).toBe(1)
    expect(requestsIn(sent)).toEqual(['install-and-activate', 'install-and-activate'])
    await expect(readPin()).resolves.toEqual(EMPTY)
    await expect(listedIds()).resolves.toEqual(['sendero'])
  })

  it('does not switch the site when the read that says installed comes back after three minutes', async () => {
    const { behaviour } = site.themes
    behaviour.installs = { 'sendero@2.1.0': INSTALLING }
    const page = await openRegistry((opened) => opened.clock.install())
    const sent = record(page)
    await installAndActivate(page)
    await eventually(() => badgeOf(page, LABEL).textContent()).toBe('Installing')
    // The machine is suspended with a read on its way: its answer is of after the three minutes.
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    let isHeld = false
    await page.route(
      (url) => url.pathname === '/micelio/themes',
      async (route) => {
        isHeld = true
        await held
        await route.continue()
      }
    )
    await eventually(() => isHeld).toBe(true)
    behaviour.installs = {}
    await page.clock.fastForward('03:01')
    release()
    await eventually(() => change(page).getAttribute('data-theme-change')).not.toBe('installing')
    expect(requestsIn(sent)).toEqual(['install-and-activate'])
    await expect(change(page).locator('p').allTextContents()).resolves.toEqual([
      `${siteName} keeps its theme: this page stopped waiting for sendero 2.1.0 to install. It stays on the list; once it is installed, activate it from its card.`,
    ])
    // Nothing is sent later either, and the card offers it.
    await page.clock.runFor(10_000)
    await eventually(() => button(page, `Activate ${LABEL}`).isEnabled()).toBe(true)
    expect(requestsIn(sent)).toEqual(['install-and-activate'])
    await expect(readPin()).resolves.toEqual(EMPTY)
    await expect(listedIds()).resolves.toEqual(['sendero'])
  })

  it('does not say that a theme joins the list when it is on it', async () => {
    const { behaviour } = site.themes
    await setTheme([sendero()])
    const page = await open(PREVIEW)
    const states = [
      INSTALLING,
      { state: 'failed', reason: 'a script', retryable: false },
      { state: 'failed', reason: 'the registry answered 503', retryable: true },
    ] as const
    const firstPoint = async () => {
      await button(page, 'Install and activate').click()
      const points = await dialogOf(page).locator('li').allTextContents()
      expect(points).toHaveLength(3)
      return points[0]
    }
    const reading = /^The frontend downloads and checks it\./
    for (const state of states) {
      behaviour.installs = { 'sendero@2.1.0': state }
      await page.reload()
      await expect(firstPoint()).resolves.toMatch(reading)
    }
    // Waiting: the frontend has not read the list yet.
    behaviour.readInstalled = async () => []
    await page.reload()
    await expect(firstPoint()).resolves.toMatch(reading)
  })

  it('sends nothing more and shows nothing on another site chosen while a theme installs', async () => {
    const { behaviour } = site.themes
    behaviour.installs = { 'sendero@2.1.0': INSTALLING }
    const page = await openRegistry((opened) => opened.clock.install())
    const sent = record(page)
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    // One route for the three requests: the first is refused late, the second answered late.
    const answers: ((route: Route) => Promise<void>)[] = [
      async (route) => {
        await held
        await route.fulfill({
          status: 409,
          contentType: 'application/problem+json',
          json: { status: 409, detail: 'The list is full.', code: 'themeListFull' },
        })
      },
      (route) => route.continue(),
    ]
    await page.route('**/micelio/themes/install-and-activate', (route) =>
      (answers.shift() ?? ((each: Route) => each.continue()))(route)
    )
    const choose = async (slug: string) => {
      await page.getByLabel('Site', { exact: true }).selectOption(slug)
      await page.waitForURL(new RegExp(`site=${slug}`))
      await showRegistry(page)
    }
    const tab = page.getByRole('tab', { name: /^Available in the registry/ })

    // The answer arrives with the other site on the page.
    await installAndActivate(page)
    await eventually(() => requestsIn(sent).length).toBe(1)
    await choose('landing')
    await tab.focus()
    const onTab = await focused(page)
    const late = page.waitForResponse('**/micelio/themes/install-and-activate')
    release()
    await late
    await page.clock.runFor(10_000)
    await expect(change(page).count()).resolves.toBe(0)
    await expect(page.getByText('The list is full.').count()).resolves.toBe(0)
    await expect(focused(page)).resolves.toBe(onTab)

    // The site changes while the theme installs, which then ends.
    await choose('default')
    await installAndActivate(page)
    await page.getByText(/^Waiting for the frontend to install/).waitFor()
    await choose('landing')
    behaviour.installs = {}
    await page.clock.runFor(10_000)
    await expect(change(page).count()).resolves.toBe(0)
    expect(requestsIn(sent)).toEqual(['install-and-activate', 'install-and-activate'])
    await expect(readPin()).resolves.toEqual(EMPTY)
    await expect(readPin(landingId)).resolves.toEqual(EMPTY)
    await expect(listedIds(landingId)).resolves.toEqual([])

    // Back on the first site, nothing waits: its card offers Activate.
    await choose('default')
    await eventually(() => button(page, `Activate ${LABEL}`).count()).toBe(1)
    await expect(change(page).count()).resolves.toBe(0)
  })

  it('activates an installed theme from its card, and not without the frontend', async () => {
    await setTheme([sendero(), pin('lienzo')])
    // The registry's newest starter is the one the image was built with.
    const starter = site.themes.behaviour.catalogue.registry!.find(({ id }) => id === 'starter')!
    starter.versions = starter.versions.filter(({ version }) => version === '1.2.0')
    const page = await openRegistry()
    const sent = record(page)
    await button(page, `Activate ${LABEL}`).click()
    await page.getByText('The frontend now renders sendero 2.1.0.', { exact: true }).waitFor()
    expect(requestsIn(sent)).toEqual(['install-and-activate'])
    await expect(readPin()).resolves.toEqual(sendero())
    await expect(focused(page)).resolves.toBe(HEADING)
    // The active one has no Activate; the others do, and the one of the image goes by its id.
    await eventually(() => button(page, `Activate ${LABEL}`).count()).toBe(0)
    await expect(button(page, 'Activate lienzo 1.0.0').isEnabled()).resolves.toBe(true)
    await button(page, 'Activate starter 1.2.0').click()
    await page.getByText('The frontend now renders starter.', { exact: true }).waitFor()
    expect(requestsIn(sent)).toEqual(['install-and-activate', 'activate'])
    await expect(readPin()).resolves.toEqual({ ...EMPTY, themeId: 'starter' })
    await expect(button(page, 'Activate starter 1.2.0').count()).resolves.toBe(0)

    site.themes.behaviour.isDown = true
    await page.reload()
    await showRegistry(page)
    for (const label of [LABEL, 'lienzo 1.0.0']) {
      const target = button(page, `Activate ${label}`)
      await expect(badgeOf(page, label).textContent()).resolves.toBe('Unknown')
      await expect(target.isDisabled()).resolves.toBe(true)
      await expect(reasonOf(page, target)).resolves.toBe(NO_STATUS)
    }
  })

  it('leaves an activated registry theme on the list of the site', async () => {
    // A store of the frontend holds it, as after an activation by its pin alone, and the list lacks it.
    const { behaviour } = site.themes
    behaviour.catalogue.installed.push({
      id: 'sendero',
      version: '2.1.0',
      packageDigest: sendero().themeDigest!,
      contract: '2.3',
      code: false,
      store: 'deployment',
    })
    const page = await open(PREVIEW)
    const sent = record(page)
    await button(page, `Activate on ${siteName}`).click()
    await expect(dialogOf(page).count()).resolves.toBe(0)
    await page.getByText('The frontend now renders sendero 2.1.0.', { exact: true }).waitFor()
    // The first request adds it, and the second switches once the frontend has read the list.
    expect(requestsIn(sent)).toEqual(['install-and-activate', 'install-and-activate'])
    await expect(readPin()).resolves.toEqual(sendero())
    await expect(readList()).resolves.toEqual([sendero()])
  })

  it('has no axe violation in the dialog', async () => {
    const page = await openRegistry()
    await button(page, `Install and activate ${LABEL}`).click()
    await dialogOf(page).waitFor()
    await expect(violationsOf(page, '[role="alertdialog"]')).resolves.toEqual([])

    // The notice of the wait, too.
    site.themes.behaviour.installs = { 'sendero@2.1.0': INSTALLING }
    await dialogOf(page).getByRole('button', { name: 'Install and activate' }).click()
    await page.getByText(/^Waiting for the frontend to install/).waitFor()
    await expect(violationsOf(page, '[data-theme-change]')).resolves.toEqual([])

    await setTheme([])
    await page.goto(`${base}/admin/plugins/micelio/${PREVIEW}`)
    await button(page, 'Install and activate').click()
    await dialogOf(page).waitFor()
    await expect(violationsOf(page, '[role="alertdialog"]')).resolves.toEqual([])
  })

  it("shows the server's refusal and changes nothing", async () => {
    const page = await openRegistry()
    const alert = page.getByRole('main').getByRole('alert')
    // The list fills behind the page's back.
    const full = Array.from({ length: 8 }, (_, index) => pin(`trama${index}`))
    await setTheme(full)
    await installAndActivate(page)
    await eventually(() => alert.allTextContents()).toEqual([
      'The site already has 8 installed themes: remove one before adding sendero@2.1.0.',
    ])
    await expect(readList()).resolves.toEqual(full)
    await expect(readPin()).resolves.toEqual(EMPTY)

    // The registry takes the version back behind the page's back.
    await setTheme([])
    await page.reload()
    await showRegistry(page)
    const { registry } = site.themes.behaviour.catalogue
    registry!.find(({ id }) => id === 'sendero')!.versions[0]!.status = 'yanked'
    await installAndActivate(page)
    await eventually(() => alert.allTextContents()).toEqual([
      "The registry's index holds no published sendero@2.1.0 that this core runs.",
    ])

    const answers: ((route: Route) => Promise<void>)[] = [
      (route) =>
        route.fulfill({
          status: 429,
          contentType: 'application/problem+json',
          json: {
            status: 429,
            detail: 'Change the theme again in 30 seconds.',
            code: 'themeChangeLimited',
          },
        }),
      (route) => route.abort(),
    ]
    await page.route('**/micelio/themes/install-and-activate', (route) => answers.shift()!(route))
    await installAndActivate(page)
    await eventually(() => alert.allTextContents()).toEqual([
      'Too many theme changes in a minute. Try again in a minute.',
    ])
    await installAndActivate(page)
    await eventually(() => alert.allTextContents()).toEqual([
      'The request got no answer. Reload the page to see what was saved.',
    ])
    await expect(readList()).resolves.toEqual([])
    await expect(readPin()).resolves.toEqual(EMPTY)
  })

  it('keeps the theme on the list and the site on its theme when the page closes', async () => {
    const { behaviour } = site.themes
    behaviour.installs = { 'sendero@2.1.0': INSTALLING }
    const page = await openRegistry()
    const sent = record(page)
    await installAndActivate(page)
    await reads(sent, 1)
    const again = await page.context().newPage()
    await page.close()
    behaviour.installs = {}
    await again.goto(`${base}/admin/plugins/micelio/themes`)
    await showRegistry(again)
    await expect(badgeOf(again, LABEL).textContent()).resolves.toBe('Installed')
    await expect(button(again, `Activate ${LABEL}`).isEnabled()).resolves.toBe(true)
    expect(requestsIn(sent)).toEqual(['install-and-activate'])
    await expect(readPin()).resolves.toEqual(EMPTY)
    await expect(listedIds()).resolves.toEqual(['sendero'])
  })

  it('stops waiting when the theme leaves the list', async () => {
    // The frontend has not read the list: the card waits, and offers Remove.
    site.themes.behaviour.readInstalled = async () => []
    const page = await openRegistry()
    const sent = record(page)
    await installAndActivate(page)
    await eventually(() => badgeOf(page, LABEL).textContent()).toBe('Waiting')
    await button(page, `Remove ${LABEL}`).click()
    await dialogOf(page).getByRole('button', { name: 'Remove', exact: true }).click()
    await eventually(() => change(page).textContent()).toBe(
      `${siteName} keeps its theme: sendero 2.1.0 is no longer on the list.`
    )
    expect(requestsIn(sent)).toEqual(['install-and-activate', 'remove'])
    await expect(readPin()).resolves.toEqual(EMPTY)
    await expect(button(page, `Install and activate ${LABEL}`).isEnabled()).resolves.toBe(true)
  })

  it('disables the buttons that change the theme during a change, and names the notice on them', async () => {
    await setTheme([pin('lienzo')], { ...EMPTY, themeId: 'starter' })
    const row = (await strapi.db.query(SITE_UID).findOne({ where: { documentId } })) as {
      id: number
    }
    await strapi.db.query(THEME_ACTIVATION_UID).create({
      data: {
        site: row.id,
        action: 'activate',
        pinBefore: EMPTY,
        pinAfter: { ...EMPTY, themeId: 'starter' },
        adminUserId: superAdminId,
      },
    })
    site.themes.behaviour.installs = { 'sendero@2.1.0': INSTALLING }
    const page = await openRegistry()
    const theirs = [
      button(page, 'Activate lienzo 1.0.0'),
      button(page, 'Install and activate starter 1.3.0'),
      page.getByRole('button', { name: /^Revert to/ }),
    ]
    for (const each of theirs) await expect(each.isEnabled()).resolves.toBe(true)
    await installAndActivate(page)
    await page.getByText(/^Waiting for the frontend to install/).waitFor()
    for (const each of theirs) {
      await expect(each.isDisabled()).resolves.toBe(true)
      await expect(reasonOf(page, each)).resolves.toMatch(
        /^Waiting for the frontend to install sendero 2\.1\.0/
      )
    }
    await expect(button(page, 'Install starter 1.3.0').isEnabled()).resolves.toBe(true)
    await expect(button(page, 'Remove lienzo 1.0.0').isEnabled()).resolves.toBe(true)
  })
})
