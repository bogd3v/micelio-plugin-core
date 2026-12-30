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
import { installedFrom } from '../../server/src/themes/rules'
import type { ThemePin } from '../../server/src/types/themes'
import { cleanupStrapi, setupStrapi } from '../strapi/harness'
import { newThemeBehaviour, startThemeSite, type ThemeSite } from '../strapi/theme-site'
import type { AdminRoles, AdminUsers } from './admin-services'

const PASSWORD = 'Password1234'
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa']
const EMPTY = { themeId: null, themeVersion: null, themeDigest: null }
const HEADING = 'Themes in the registry'

/** `expect.poll` with the time of a read every three seconds. */
const eventually = <T>(read: () => Promise<T> | T) => expect.poll(read, { timeout: 20_000 })

describe('Install and Remove on the Themes page', () => {
  let strapi: Core.Strapi
  let base: string
  let site: ThemeSite
  let browser: Browser
  let documentId = ''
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

  async function setTheme(installed: ThemePin[], active: ThemePin = EMPTY): Promise<void> {
    await strapi
      .documents(SITE_UID as UID.ContentType)
      .update({ documentId, data: { theme: { ...active, installed } } as never })
  }

  /** The ids of the themes on the site's installed list, as the database holds it. */
  async function readList(): Promise<ThemePin[]> {
    const row = (await strapi.db.query(SITE_UID).findOne({
      where: { documentId },
      populate: { theme: { populate: { installed: true } } },
    })) as { theme: unknown }
    return installedFrom(row.theme)
  }
  const listedIds = async () => (await readList()).map(({ themeId }) => themeId)

  /** The Themes page for a new user of `roleId`, in a context of its own. */
  async function signIn(roleId: number): Promise<Page> {
    users += 1
    const email = `install-${users}@example.com`
    await (strapi.service('admin::user') as AdminUsers).create({
      email,
      firstname: 'Admin',
      lastname: 'Test',
      password: PASSWORD,
      roles: [roleId],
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
    await page.goto(`${base}/admin/plugins/micelio/themes`)
    return page
  }

  /** The registry tab of a super admin of its own: the list routes are rate limited for each user. */
  async function open(roleId = superAdminId): Promise<Page> {
    const page = await signIn(roleId)
    await showRegistry(page)
    return page
  }

  async function showRegistry(page: Page): Promise<void> {
    await page.getByRole('tab', { name: /^Available in the registry/ }).click()
    await page.locator('[data-installed-counter]').waitFor()
  }

  const card = (page: Page, label: string) => page.locator(`article[aria-label="${label}"]`)
  const badgeOf = (page: Page, label: string) => card(page, label).locator('[data-badge]')
  const counterOf = (page: Page) => page.locator('[data-installed-counter] p').first().textContent()
  const install = (page: Page, label: string) =>
    page.getByRole('button', { name: `Install ${label}`, exact: true })
  const remove = (page: Page, label: string) =>
    page.getByRole('button', { name: `Remove ${label}`, exact: true })
  const preview = (page: Page, label: string) =>
    card(page, label).getByRole('link', { name: /^Preview/ })
  const installToPreview = (page: Page, label: string) =>
    card(page, label).getByText('Install it to preview it on your pages.', { exact: true })
  const focused = (page: Page) => page.evaluate('document.activeElement.textContent')
  const alertsOf = (page: Page) => page.getByRole('main').getByRole('alert').allTextContents()

  /** Chooses another site in the picker, without waiting for its page to load. */
  async function choose(page: Page, slug: string): Promise<void> {
    await page.getByLabel('Site', { exact: true }).selectOption(slug)
    await page.waitForURL(new RegExp(`site=${slug}`))
  }

  /** Focuses the registry's tab, as someone on it would, and returns its text. */
  async function focusTab(page: Page): Promise<unknown> {
    await page.getByRole('tab', { name: /^Available in the registry/ }).focus()
    return focused(page)
  }

  /** Holds every Install and Remove sent from now on: the test answers each when it wants. */
  async function holdChanges(page: Page): Promise<Route[]> {
    const held: Route[] = []
    await page.route(/\/micelio\/themes\/(add|remove)$/, (route) => {
      held.push(route)
    })
    return held
  }

  /** Answers a held change, and gives the page ten seconds of its clock to do what it does with it. */
  async function answerLate(page: Page, answer: () => Promise<void>): Promise<void> {
    const response = page.waitForResponse(/\/micelio\/themes\/(add|remove)$/)
    await answer()
    await response
    await page.clock.runFor(10_000)
  }

  const refuse = (route: Route, detail: string) =>
    route.fulfill({
      status: 409,
      contentType: 'application/problem+json',
      json: { status: 409, detail, code: 'themeListFull' },
    })

  /** The text a button names with `aria-describedby`. */
  async function reasonOf(page: Page, button: Locator): Promise<string | null> {
    const id = await button.getAttribute('aria-describedby')
    return id ? page.locator(`[id="${id}"]`).textContent() : null
  }

  async function violationsOf(page: Page, scope = 'main'): Promise<unknown[]> {
    const results = await new AxeBuilder({ page }).include(scope).withTags(WCAG_TAGS).analyze()
    return results.violations.flatMap(({ id, nodes }) =>
      nodes.map(({ target, failureSummary }) => ({ id, target, failureSummary }))
    )
  }

  async function newRole(name: string, action: string): Promise<number> {
    const roles = strapi.service('admin::role') as AdminRoles
    const role = await roles.create({ name, description: name })
    await roles.assignPermissions(role.id, [
      { action, subject: null, properties: {}, conditions: [] },
    ])
    return role.id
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
      name: string
    }
    documentId = seeded.documentId
    siteName = seeded.name
    await sites.update({ documentId, data: { url: site.origin } as never })
    await sites.create({
      locale: 'en',
      data: {
        name: 'Second',
        slug: 'second',
        url: site.origin,
        modules: { support: false },
      } as never,
    })
    const superAdmin = (await strapi.db.query('admin::role').findOne({
      where: { code: 'strapi-super-admin' },
    })) as { id: number }
    superAdminId = superAdmin.id
    browser = await chromium.launch()
  })

  beforeEach(async () => {
    Object.assign(site.themes.behaviour, newThemeBehaviour(), {
      registry: undefined,
      isStatusDown: false,
    })
    // The frontend reads the list the CMS holds.
    site.themes.behaviour.readInstalled = readList
    await strapi.db.query(THEME_ACTIVATION_UID).deleteMany({ where: {} })
    await setTheme([])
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

  it('installs a registry theme from its card and follows it without a reload', async () => {
    const { behaviour } = site.themes
    behaviour.installs = {
      'sendero@2.1.0': { state: 'installing', reason: null, retryable: false },
    }
    const page = await open()
    const label = 'sendero 2.1.0'
    await expect(counterOf(page)).resolves.toBe('Themes from the registry on this site · 0 of 8')
    await expect(installToPreview(page, label).count()).resolves.toBe(1)
    await expect(preview(page, label).count()).resolves.toBe(0)
    await expect(remove(page, label).count()).resolves.toBe(0)
    await page.evaluate('window.stayed = true')

    await install(page, label).click()
    await eventually(() => badgeOf(page, label).textContent()).toBe('Installing')
    await expect(counterOf(page)).resolves.toBe('Themes from the registry on this site · 1 of 8')
    await expect(listedIds()).resolves.toEqual(['sendero'])
    // Nothing to press while it installs.
    await expect(card(page, label).getByRole('button').count()).resolves.toBe(0)
    await expect(installToPreview(page, label).count()).resolves.toBe(0)

    behaviour.installs = {}
    await eventually(() => badgeOf(page, label).textContent()).toBe('Installed')
    await eventually(() => preview(page, label).count()).toBe(1)
    await expect(remove(page, label).isEnabled()).resolves.toBe(true)
    await expect(install(page, label).count()).resolves.toBe(0)
    await expect(page.evaluate('window.stayed')).resolves.toBe(true)
  })

  it('offers only Remove on a theme whose install failed', async () => {
    await setTheme([sendero()])
    site.themes.behaviour.installs = {
      'sendero@2.1.0': { state: 'failed', reason: 'svg: slots/ThemeHero.svg', retryable: false },
    }
    const page = await open()
    const label = 'sendero 2.1.0'
    await eventually(() => badgeOf(page, label).textContent()).toBe('Install failed')
    await expect(card(page, label).getByRole('button').count()).resolves.toBe(1)
    await expect(remove(page, label).isEnabled()).resolves.toBe(true)
    await expect(card(page, label).getByRole('link').allTextContents()).resolves.toEqual([
      'What it ships',
    ])
    await expect(installToPreview(page, label).count()).resolves.toBe(0)
  })

  it('removes a theme from the list after its dialog', async () => {
    await setTheme([sendero()])
    const page = await open()
    const label = 'sendero 2.1.0'
    const dialog = page.getByRole('alertdialog')

    await remove(page, label).click()
    await expect(dialog.getByRole('heading').textContent()).resolves.toBe(
      `Remove sendero 2.1.0 from ${siteName}?`
    )
    await expect(dialog.locator('li').allTextContents()).resolves.toEqual([
      `The theme stops being available to preview or activate on ${siteName}.`,
      'No page, setting or override changes. The site keeps looking as it does now.',
      'You can install it again later from the registry.',
    ])
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await dialog.waitFor({ state: 'detached' })
    await expect(listedIds()).resolves.toEqual(['sendero'])
    await expect(counterOf(page)).resolves.toBe('Themes from the registry on this site · 1 of 8')

    await remove(page, label).click()
    await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
    await eventually(() => counterOf(page)).toBe('Themes from the registry on this site · 0 of 8')
    await expect(listedIds()).resolves.toEqual([])
    await expect(install(page, label).count()).resolves.toBe(1)
    await eventually(() => focused(page)).toBe(HEADING)

    // With the frontend down there is no registry card, and the card of the list still removes.
    await setTheme([pin('lienzo')])
    site.themes.behaviour.isDown = true
    await page.reload()
    await showRegistry(page)
    await expect(page.getByRole('button', { name: /^Install/ }).count()).resolves.toBe(0)
    await remove(page, 'lienzo 1.0.0').click()
    await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
    await card(page, 'lienzo 1.0.0').waitFor({ state: 'detached' })
    await expect(listedIds()).resolves.toEqual([])
    await eventually(() => focused(page)).toBe(HEADING)
  })

  it('shows the reason beside a disabled Remove for the active, the previous and a built-in theme', async () => {
    const previous = pin('lienzo')
    await setTheme([sendero(), previous], sendero())
    const row = (await strapi.db.query(SITE_UID).findOne({ where: { documentId } })) as {
      id: number
    }
    await strapi.db.query(THEME_ACTIVATION_UID).create({
      data: {
        site: row.id,
        action: 'activate',
        pinBefore: previous,
        pinAfter: sendero(),
        adminUserId: superAdminId,
      },
    })
    // The registry's newest starter is the one the image was built with.
    const starter = site.themes.behaviour.catalogue.registry!.find(({ id }) => id === 'starter')!
    starter.versions = starter.versions.filter(({ version }) => version === '1.2.0')
    const page = await open()
    for (const [label, reason] of [
      ['sendero 2.1.0', 'The site is using it. Activate another theme first.'],
      [
        'lienzo 1.0.0',
        '"Revert" goes back to it. It can be removed once another activation replaces it as the previous theme.',
      ],
      [
        'starter 1.2.0',
        'Comes with the image. It is not on the list, so there is nothing to remove.',
      ],
    ] as const) {
      const button = remove(page, label)
      await eventually(() => button.count()).toBe(1)
      await expect(button.isDisabled()).resolves.toBe(true)
      await expect(reasonOf(page, button)).resolves.toBe(reason)
      await expect(card(page, label).getByText(reason, { exact: true }).isVisible()).resolves.toBe(
        true
      )
      await expect(install(page, label).count()).resolves.toBe(0)
    }
  })

  it('disables Install when the list is full', async () => {
    await setTheme(Array.from({ length: 8 }, (_, index) => pin(`trama${index}`)))
    const page = await open()
    const button = install(page, 'sendero 2.1.0')
    await expect(button.isDisabled()).resolves.toBe(true)
    await expect(reasonOf(page, button)).resolves.toBe(
      'The list is full (8 of 8). Remove a theme to install another.'
    )
    await expect(installToPreview(page, 'sendero 2.1.0').count()).resolves.toBe(1)

    // What the frontend says it installs is said first.
    for (const [registry, reason] of [
      [
        { install: true, tiers: ['verified'] },
        'This frontend does not install themes of the official tier.',
      ],
      [{ install: false, tiers: [] }, 'This frontend installs no themes.'],
    ] as const) {
      site.themes.behaviour.registry = { install: registry.install, tiers: [...registry.tiers] }
      await page.reload()
      await showRegistry(page)
      await expect(button.isDisabled()).resolves.toBe(true)
      await expect(reasonOf(page, button)).resolves.toBe(reason)
    }
  })

  it('shows the buttons to a role with the themes permission, and no page to one without it', async () => {
    await setTheme([pin('lienzo')])
    const allowed = await newRole('Themes only', 'plugin::micelio.themes.manage')
    const page = await open(allowed)
    await expect(remove(page, 'lienzo 1.0.0').isEnabled()).resolves.toBe(true)
    await install(page, 'sendero 2.1.0').click()
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Installed')
    await expect(listedIds()).resolves.toEqual(['lienzo', 'sendero'])

    const other = await signIn(await newRole('Status only', 'plugin::micelio.status.read'))
    const navigation = other.getByRole('link', { name: 'Status', exact: true })
    await navigation.waitFor()
    await expect(other.getByRole('link', { name: 'Themes', exact: true }).count()).resolves.toBe(0)
    await expect(other.getByRole('heading', { name: 'Themes', exact: true }).count()).resolves.toBe(
      0
    )
    await expect(other.getByRole('button', { name: /^(Install|Remove)/ }).count()).resolves.toBe(0)
  })

  it("shows the server's refusal of a change in a notice", async () => {
    await setTheme([sendero()])
    const page = await open()
    const label = 'sendero 2.1.0'
    // Taken off the list behind the page's back.
    await setTheme([])
    await remove(page, label).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click()
    const alert = page.getByRole('main').getByRole('alert')
    await eventually(() => alert.textContent()).toBe(
      'sendero@2.1.0 is not an installed theme of this site.'
    )

    await page.reload()
    await showRegistry(page)
    // One route for both answers: a second `page.route` after a spent one may miss its request.
    const answers: ((route: Route) => Promise<void>)[] = [
      (route) =>
        route.fulfill({
          status: 429,
          contentType: 'application/problem+json',
          json: {
            type: 'about:blank',
            title: 'Too Many Requests',
            status: 429,
            detail: 'Change the theme again in 30 seconds.',
            code: 'themeChangeLimited',
          },
        }),
      (route) => route.abort(),
    ]
    await page.route('**/micelio/themes/add', (route) => answers.shift()!(route))
    await install(page, label).click()
    await eventually(() => alert.textContent()).toBe(
      'Too many theme changes in a minute. Try again in a minute.'
    )

    await install(page, label).click()
    await eventually(() => alert.textContent()).toBe(
      'The list of themes could not be changed. Reload the page to see what was saved.'
    )
    await expect(listedIds()).resolves.toEqual([])
  })

  it('disables the buttons of every card while one change is sent', async () => {
    await setTheme([pin('lienzo')])
    const page = await open()
    let answer = () => {}
    const held = new Promise<void>((resolve) => (answer = resolve))
    await page.route('**/micelio/themes/add', async (route) => {
      await held
      await route.fulfill({
        status: 409,
        contentType: 'application/problem+json',
        json: { status: 409, detail: 'The list is full.', code: 'themeListFull' },
      })
    })
    await install(page, 'sendero 2.1.0').click()
    await eventually(() => install(page, 'sendero 2.1.0').isDisabled()).toBe(true)
    await expect(install(page, 'starter 1.3.0').isDisabled()).resolves.toBe(true)
    await expect(remove(page, 'lienzo 1.0.0').isDisabled()).resolves.toBe(true)

    answer()
    const alert = page.getByRole('main').getByRole('alert')
    await eventually(() => alert.textContent()).toBe('The list is full.')
    for (const button of [
      install(page, 'sendero 2.1.0'),
      install(page, 'starter 1.3.0'),
      remove(page, 'lienzo 1.0.0'),
    ]) {
      await expect(button.isEnabled()).resolves.toBe(true)
    }
  })

  it('says when the list could not be read again after a change', async () => {
    // A theme that installs keeps the page reading on its own.
    await setTheme([pin('lienzo')])
    site.themes.behaviour.installs = {
      'lienzo@1.0.0': { state: 'installing', reason: null, retryable: false },
    }
    const page = await open()
    await eventually(() => badgeOf(page, 'lienzo 1.0.0').textContent()).toBe('Installing')
    const isRead = (url: URL) => url.pathname.endsWith('/micelio/themes')
    let failed = 0
    await page.route(isRead, async (route) => {
      await route.abort()
      failed += 1
    })
    const alert = page.getByRole('main').getByRole('alert')
    // A read that no change asked for fails without a word.
    await eventually(() => failed).toBeGreaterThan(0)
    await expect(alert.count()).resolves.toBe(0)

    await install(page, 'sendero 2.1.0').click()
    await eventually(() => alert.allTextContents()).toEqual([
      'The change was saved, but the page could not read the themes again, so what it shows may be out of date. Reload the page.',
    ])
    await expect(listedIds()).resolves.toEqual(['lienzo', 'sendero'])

    // The next read that answers takes the notice away.
    await page.unroute(isRead)
    await eventually(() => alert.count()).toBe(0)
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Installed')
  })

  it('gives the focus to the heading after an install and after a refused remove', async () => {
    await setTheme([pin('lienzo')])
    const page = await open()
    await install(page, 'sendero 2.1.0').click()
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Installed')
    await eventually(() => focused(page)).toBe(HEADING)

    // Taken off the list behind the page's back: the server refuses the Remove.
    await setTheme([sendero()])
    await remove(page, 'lienzo 1.0.0').click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click()
    await eventually(() => page.getByRole('main').getByRole('alert').textContent()).toBe(
      'lienzo@1.0.0 is not an installed theme of this site.'
    )
    await eventually(() => focused(page)).toBe(HEADING)
  })

  it("keeps a refusal that arrives after a change of site off the other site's page", async () => {
    const page = await open()
    await page.clock.install()
    const held = await holdChanges(page)
    await install(page, 'sendero 2.1.0').click()
    await eventually(() => held.length).toBe(1)
    await choose(page, 'second')
    await showRegistry(page)
    const onTab = await focusTab(page)

    await answerLate(page, () => refuse(held[0]!, 'The list is full.'))
    expect({ alerts: await alertsOf(page), focus: await focused(page) }).toEqual({
      alerts: [],
      focus: onTab,
    })
  })

  it('keeps a refused Remove that is answered after a change of site off the page', async () => {
    await setTheme([sendero()])
    const page = await open()
    await page.clock.install()
    const held = await holdChanges(page)
    await remove(page, 'sendero 2.1.0').click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click()
    await eventually(() => held.length).toBe(1)
    await choose(page, 'second')
    await showRegistry(page)
    const onTab = await focusTab(page)

    await answerLate(page, () => refuse(held[0]!, 'It is active.'))
    expect({ alerts: await alertsOf(page), focus: await focused(page) }).toEqual({
      alerts: [],
      focus: onTab,
    })
  })

  it('keeps the state of a change on the new site when an answer for the old one arrives', async () => {
    const page = await open()
    await page.clock.install()
    const held = await holdChanges(page)
    const button = install(page, 'sendero 2.1.0')
    await button.click()
    await eventually(() => held.length).toBe(1)
    await choose(page, 'second')
    await showRegistry(page)
    await button.click()
    await eventually(() => held.length).toBe(2)
    expect(held.map((route) => route.request().postData())).toEqual([
      expect.stringContaining('"site":"default"'),
      expect.stringContaining('"site":"second"'),
    ])

    await answerLate(page, () => refuse(held[0]!, 'The first list is full.'))
    expect({ alerts: await alertsOf(page), isSending: await button.isDisabled() }).toEqual({
      alerts: [],
      isSending: true,
    })

    // The answer for the site on the page still shows, and moves the focus.
    await refuse(held[1]!, 'The second list is full.')
    await eventually(() => alertsOf(page)).toEqual(['The second list is full.'])
    await expect(button.isEnabled()).resolves.toBe(true)
    await eventually(() => focused(page)).toBe(HEADING)
  })

  it('offers to try again when the first read of the new site fails after a late answer', async () => {
    const page = await open()
    await page.clock.install()
    const held = await holdChanges(page)
    const reads: Route[] = []
    let isHeld = true
    await page.route(
      (url) => url.pathname === '/micelio/themes' && url.searchParams.get('site') === 'second',
      async (route) => {
        if (isHeld) reads.push(route)
        else await route.continue()
      }
    )
    await install(page, 'sendero 2.1.0').click()
    await eventually(() => held.length).toBe(1)
    await choose(page, 'second')
    await eventually(() => reads.length).toBe(1)

    // The server writes the change of the first site.
    await answerLate(page, () => held[0]!.continue())
    await expect(listedIds()).resolves.toEqual(['sendero'])
    isHeld = false
    for (const route of reads) await route.abort()
    const again = page.getByRole('button', { name: 'Try again' })
    await eventually(() => again.count()).toBe(1)
    expect(reads).toHaveLength(1)

    await again.click()
    await showRegistry(page)
    await expect(install(page, 'sendero 2.1.0').isEnabled()).resolves.toBe(true)
  })

  it('ignores an answer that arrives with the page back on its site', async () => {
    const page = await open()
    await page.clock.install()
    const held = await holdChanges(page)
    const reads: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/micelio/themes') reads.push(request.url())
    })
    const seen: unknown[] = []
    const wanted: unknown[] = []
    for (const answer of [
      (route: Route) => refuse(route, 'The list is full.'),
      (route: Route) => route.continue(),
    ]) {
      await install(page, 'sendero 2.1.0').click()
      await eventually(() => held.length).toBe(1)
      for (const slug of ['second', 'default']) {
        await choose(page, slug)
        await showRegistry(page)
      }
      const onTab = await focusTab(page)
      reads.length = 0
      await answerLate(page, () => answer(held.pop()!))
      seen.push({
        alerts: await alertsOf(page),
        focus: await focused(page),
        reads: reads.length,
      })
      wanted.push({ alerts: [], focus: onTab, reads: 0 })
    }
    expect(seen).toEqual(wanted)
    // The change was not cancelled: the site shows it when it is read again.
    await expect(listedIds()).resolves.toEqual(['sendero'])
    await page.reload()
    await showRegistry(page)
    await expect(badgeOf(page, 'sendero 2.1.0').textContent()).resolves.toBe('Installed')
  })

  it('follows the last change sent when the page is loaded again on the same site', async () => {
    // The notice of a frontend with no status loads the page again.
    site.themes.behaviour.isStatusDown = true
    const page = await open()
    await page.clock.install()
    const held = await holdChanges(page)
    const button = install(page, 'sendero 2.1.0')
    const text = (detail: string) => page.getByText(detail, { exact: true })
    const sendAndLoadAgain = async () => {
      const count = held.length
      await button.click()
      await eventually(() => held.length).toBe(count + 1)
      await page.getByRole('button', { name: 'Try again' }).click()
      await showRegistry(page)
    }

    // The site did not change: its answer shows.
    await sendAndLoadAgain()
    await answerLate(page, () => refuse(held[0]!, 'The list is full.'))
    await expect(text('The list is full.').count()).resolves.toBe(1)

    // Another change was sent since: the answer to the first leaves its state.
    await sendAndLoadAgain()
    await button.click()
    await eventually(() => held.length).toBe(3)
    await answerLate(page, () => refuse(held[1]!, 'The earlier answer.'))
    expect({
      isShown: (await text('The earlier answer.').count()) > 0,
      isSending: await button.isDisabled(),
    }).toEqual({ isShown: false, isSending: true })
    await answerLate(page, () => refuse(held[2]!, 'The last answer.'))
    await expect(text('The last answer.').count()).resolves.toBe(1)
  })

  it('shows no rebuild note on a built-in code theme while the status is not read', async () => {
    const { behaviour } = site.themes
    const starter = behaviour.catalogue.registry!.find(({ id }) => id === 'starter')!
    // The registry lists the code theme the image was built with, too.
    behaviour.catalogue.registry!.push({
      id: 'bogota',
      versions: [{ ...starter.versions[0]!, version: '1.0.0', code: true }],
    })
    behaviour.isStatusDown = true
    const page = await open()
    const note = (label: string) => card(page, label).getByText(/^It ships code this frontend/)
    const button = remove(page, 'bogota 1.0.0')
    await eventually(() => button.count()).toBe(1)
    await expect(reasonOf(page, button)).resolves.toBe(
      'Comes with the image. It is not on the list, so there is nothing to remove.'
    )
    await expect(note('bogota 1.0.0').count()).resolves.toBe(0)
    // A code theme that no built-in store holds keeps its note.
    await expect(note('mosaico 0.9.0').count()).resolves.toBe(1)
  })

  it('has no axe violation on the cards and in the Remove dialog', async () => {
    await setTheme([sendero(), pin('lienzo')], pin('lienzo'))
    const page = await open()
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Installed')
    await expect(violationsOf(page)).resolves.toEqual([])

    await remove(page, 'sendero 2.1.0').click()
    await page.getByRole('alertdialog').waitFor()
    await page.waitForFunction(
      'document.getAnimations().every((each) => each.playState !== "running")'
    )
    await expect(violationsOf(page, '[role="alertdialog"]')).resolves.toEqual([])
  })
})
