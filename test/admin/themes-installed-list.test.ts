import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { AddressInfo } from 'node:net'
import AxeBuilder from '@axe-core/playwright'
import type { Core, UID } from '@strapi/strapi'
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
  type Request,
  type Route,
} from 'playwright'
import { SITE_UID } from '../../server/src/constants/site'
import { THEME_ACTIVATION_UID } from '../../server/src/constants/themes'
import type { ThemePin } from '../../server/src/types/themes'
import { cleanupStrapi, setupStrapi } from '../strapi/harness'
import { newThemeBehaviour, startThemeSite, type ThemeSite } from '../strapi/theme-site'
import type { AdminUsers } from './admin-services'

const PASSWORD = 'Password1234'
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa']
const SCRIPT_REASON = 'svg: slots/ThemeHero.svg: line 2: the element <script> is not on the list'
const DOWN_REASON = 'micelio-themes<path>:sha256:abc answered 503'

/** `expect.poll` with the time of a read every three seconds. */
const eventually = <T>(read: () => Promise<T> | T) => expect.poll(read, { timeout: 20_000 })

describe('the installed themes on the Themes page', () => {
  let strapi: Core.Strapi
  let base: string
  let site: ThemeSite
  let browser: Browser
  let documentId = ''
  let siteName = ''
  let superAdminId = 0
  let admins = 0
  let list: ThemePin[] = []
  const contexts: BrowserContext[] = []

  /** The pin of a version the stub's registry lists, or of a theme it does not. */
  const pin = (themeId: string, themeVersion: string): ThemePin => ({
    themeId,
    themeVersion,
    themeDigest:
      newThemeBehaviour()
        .catalogue.registry!.find(({ id }) => id === themeId)
        ?.versions.find(({ version }) => version === themeVersion)?.digest ??
      `sha256:${'c'.repeat(64)}`,
  })

  async function setList(pins: ThemePin[]): Promise<void> {
    list = pins
    await strapi
      .documents(SITE_UID as UID.ContentType)
      .update({ documentId, data: { theme: { installed: pins } } as never })
  }

  /** The registry tab of a super admin of its own, in a context of its own. */
  async function open(prepare?: (page: Page) => Promise<void>): Promise<Page> {
    admins += 1
    const email = `installed-${admins}@example.com`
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
    await page.goto(`${base}/admin/plugins/micelio/themes`)
    await page.getByRole('tab', { name: /^Available in the registry/ }).click()
    await page.locator('[data-installed-counter]').waitFor()
    return page
  }

  const card = (page: Page, label: string) => page.locator(`article[aria-label="${label}"]`)
  const badgeOf = (page: Page, label: string) => card(page, label).locator('[data-badge]')
  const textOf = (page: Page, label: string) => card(page, label).locator('[data-listed-text]')
  const counterOf = (page: Page) => page.locator('[data-installed-counter] p').allTextContents()

  /** Every read of the themes the page asks for. */
  function readsOf(page: Page): { count: number } {
    const reads = { count: 0 }
    page.on('request', (request) => {
      if (request.url().endsWith('/micelio/themes')) reads.count += 1
    })
    return reads
  }

  const nextRead = (page: Page) =>
    page.waitForResponse((response) => response.url().endsWith('/micelio/themes'))

  const setHidden = (page: Page, isHidden: boolean) =>
    page.evaluate(
      `Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${isHidden} });
       document.dispatchEvent(new Event('visibilitychange'))`
    )

  async function violationsOf(page: Page): Promise<unknown[]> {
    const results = await new AxeBuilder({ page }).include('main').withTags(WCAG_TAGS).analyze()
    return results.violations.flatMap(({ id, nodes }) =>
      nodes.map(({ target, failureSummary }) => ({ id, target, failureSummary }))
    )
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
    const superAdmin = (await strapi.db.query('admin::role').findOne({
      where: { code: 'strapi-super-admin' },
    })) as { id: number }
    superAdminId = superAdmin.id
    browser = await chromium.launch()
  })

  beforeEach(() => {
    Object.assign(site.themes.behaviour, newThemeBehaviour(), { isOlder: false })
    // The frontend has read the list, unless a test says otherwise.
    site.themes.behaviour.readInstalled = async () => list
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

  it('shows a theme of the list waiting, installing and installed without a reload, and counts it', async () => {
    await setList([pin('sendero', '2.1.0')])
    const { behaviour } = site.themes
    behaviour.readInstalled = async () => []
    const page = await open()
    const label = 'sendero 2.1.0'
    await eventually(() => badgeOf(page, label).textContent()).toBe('Waiting')
    await expect(textOf(page, label).textContent()).resolves.toBe(
      'The frontend has not read the list yet: it reads it when it renders a page of the site, after up to a minute.'
    )
    await expect(
      card(page, label).getByRole('link', { name: 'Open the site' }).getAttribute('href')
    ).resolves.toBe(site.origin)
    await expect(counterOf(page)).resolves.toEqual([
      'Themes from the registry on this site · 1 of 8',
      '1 waiting',
    ])
    await page.evaluate('window.stayed = true')

    behaviour.installs = {
      'sendero@2.1.0': { state: 'installing', reason: null, retryable: false },
    }
    behaviour.readInstalled = async () => list
    await eventually(() => badgeOf(page, label).textContent()).toBe('Installing')
    await expect(
      page.getByRole('progressbar', { name: 'Installing sendero 2.1.0' }).count()
    ).resolves.toBe(1)
    await expect(textOf(page, label).textContent()).resolves.toBe(
      'The frontend is downloading and checking it. You can leave this page.'
    )
    await expect(counterOf(page)).resolves.toContain('1 installing')

    behaviour.installs = {}
    await eventually(() => badgeOf(page, label).textContent()).toBe('Installed')
    await expect(textOf(page, label).textContent()).resolves.toBe(
      'Not active: the site looks the same until it is activated.'
    )
    await expect(page.getByRole('progressbar').count()).resolves.toBe(0)
    await expect(counterOf(page)).resolves.toEqual([
      'Themes from the registry on this site · 1 of 8',
      '1 installed',
    ])
    await expect(page.evaluate('window.stayed')).resolves.toBe(true)

    // The theme the site renders says Installed and nothing else, and keeps its buttons.
    behaviour.readPin = async () => pin('sendero', '2.1.0')
    await page.reload()
    await page.getByRole('tab', { name: /^Available in the registry/ }).click()
    await eventually(() => badgeOf(page, label).textContent()).toBe('Installed')
    await expect(textOf(page, label).count()).resolves.toBe(0)
    await expect(
      card(page, label)
        .getByRole('link', { name: /^Preview/ })
        .count()
    ).resolves.toBe(1)
  })

  it("shows the frontend's reason for a failed theme, and says when it is tried again", async () => {
    await setList([pin('sendero', '2.1.0'), pin('lienzo', '0.4.1'), pin('trazo', '1.0.0')])
    site.themes.behaviour.installs = {
      'sendero@2.1.0': { state: 'failed', reason: SCRIPT_REASON, retryable: false },
      'lienzo@0.4.1': { state: 'failed', reason: DOWN_REASON, retryable: true },
      'trazo@1.0.0': { state: 'failed', reason: null, retryable: false },
    }
    const page = await open()
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Install failed')
    await expect(card(page, 'sendero 2.1.0').locator('[data-reason]').textContent()).resolves.toBe(
      SCRIPT_REASON
    )
    await expect(textOf(page, 'sendero 2.1.0').textContent()).resolves.toBe(
      'A refused package is not tried again.'
    )
    await expect(badgeOf(page, 'lienzo 0.4.1').textContent()).resolves.toBe('Trying again')
    await expect(card(page, 'lienzo 0.4.1').locator('[data-reason]').textContent()).resolves.toBe(
      DOWN_REASON
    )
    await expect(textOf(page, 'lienzo 0.4.1').textContent()).resolves.toBe(
      'The frontend tries again on its own.'
    )
    // A theme no catalogue describes: its id, version and kind, and no chips.
    await expect(
      card(page, 'lienzo 0.4.1').getByText('lienzo 0.4.1 · data-only', { exact: true }).count()
    ).resolves.toBe(1)
    await expect(card(page, 'lienzo 0.4.1').locator('[data-chip]').count()).resolves.toBe(0)
    await expect(counterOf(page)).resolves.toEqual([
      'Themes from the registry on this site · 3 of 8',
      '2 failed · 1 trying again',
    ])
    // A frontend that gives no reason: the text, and no empty box.
    await expect(badgeOf(page, 'trazo 1.0.0').textContent()).resolves.toBe('Install failed')
    await expect(card(page, 'trazo 1.0.0').locator('[data-reason]').count()).resolves.toBe(0)
  })

  it('says Unknown and never Installed while the frontend does not answer', async () => {
    await setList([pin('sendero', '2.1.0'), pin('starter', '1.2.0')])
    const { behaviour } = site.themes
    behaviour.isDown = true
    const page = await open()
    await page.getByRole('tab', { name: 'Available in the registry (2)' }).waitFor()
    for (const label of ['sendero 2.1.0', 'starter 1.2.0']) {
      await expect(badgeOf(page, label).textContent()).resolves.toBe('Unknown')
      await expect(textOf(page, label).textContent()).resolves.toBe(
        `On the list of ${siteName}; its state is not known right now.`
      )
    }
    await expect(page.locator('main article').count()).resolves.toBe(2)
    await expect(page.getByText('Installed', { exact: true }).count()).resolves.toBe(0)
    await expect(page.getByText('The frontend did not answer').count()).resolves.toBe(1)
    await expect(counterOf(page)).resolves.toContain('2 unknown')

    // A frontend before the list answers, and reports no pins.
    behaviour.isDown = false
    behaviour.isOlder = true
    await page.reload()
    await page.getByRole('tab', { name: /^Available in the registry/ }).click()
    await eventually(() => textOf(page, 'sendero 2.1.0').textContent()).toBe(
      'This frontend is older than the list.'
    )
    await expect(badgeOf(page, 'sendero 2.1.0').textContent()).resolves.toBe('Unknown')

    // A registry the frontend could not read keeps its reason above the cards of the list.
    behaviour.catalogue.registry = null
    behaviour.catalogue.reason = 'the registry answered 500'
    await page.reload()
    await page.getByRole('tab', { name: 'Available in the registry (2)' }).click()
    await page.getByText('The registry could not be read: the registry answered 500').waitFor()
    await expect(page.locator('main article').count()).resolves.toBe(2)
  })

  it('announces each state once, and keeps the page when a read fails', async () => {
    await setList([pin('sendero', '2.1.0')])
    const { behaviour } = site.themes
    behaviour.installs = {
      'sendero@2.1.0': { state: 'installing', reason: null, retryable: false },
    }
    const page = await open()
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Installing')
    const region = page.locator('[data-list-announcer]')
    await expect(region.getAttribute('role')).resolves.toBe('status')
    await page.evaluate(`
      window.said = []
      const region = document.querySelector('[data-list-announcer]')
      new MutationObserver(() => window.said.push(region.textContent))
        .observe(region, { childList: true, characterData: true, subtree: true })
    `)
    await nextRead(page)
    await expect(region.textContent()).resolves.toBe('')

    // One read that fails: the cards stay, and the page reads again.
    await page.route('**/micelio/themes', (route) => route.abort(), { times: 1 })
    await page.waitForEvent('requestfailed')
    await nextRead(page)
    await expect(badgeOf(page, 'sendero 2.1.0').textContent()).resolves.toBe('Installing')
    await expect(page.getByText('The themes could not be loaded.').count()).resolves.toBe(0)

    behaviour.installs = {
      'sendero@2.1.0': { state: 'failed', reason: DOWN_REASON, retryable: true },
    }
    await eventually(() => region.textContent()).toBe('sendero 2.1.0: Trying again')
    await nextRead(page)
    await nextRead(page)
    await expect(page.evaluate('window.said')).resolves.toEqual(['sendero 2.1.0: Trying again'])
  })

  it('does not read again while the tab is hidden', async () => {
    await setList([pin('sendero', '2.1.0')])
    site.themes.behaviour.installs = {
      'sendero@2.1.0': { state: 'installing', reason: null, retryable: false },
    }
    const page = await open((opened) => opened.clock.install())
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Installing')
    // The page's time now moves only when the test moves it.
    await page.clock.pauseAt(Date.now() + 1000)
    const reads = readsOf(page)
    await setHidden(page, true)
    await page.clock.runFor(60_000)
    await page.evaluate('document.title')
    expect(reads.count).toBe(0)

    // Back on the tab, it reads at once: within one second of page time, before the next three.
    await setHidden(page, false)
    for (let step = 0; step < 10 && reads.count === 0; step += 1) await page.clock.runFor(100)
    expect(reads.count).toBe(1)
  })

  it('reads once, not twice, while it also waits for the frontend to switch', async () => {
    await setList([pin('sendero', '2.1.0')])
    const { behaviour } = site.themes
    behaviour.installs = {
      'sendero@2.1.0': { state: 'installing', reason: null, retryable: false },
    }
    // The stub never renders the reverted pin, so the page keeps waiting.
    const page = await open((opened) => opened.clock.install())
    await page.route('**/micelio/themes/revert', (route) =>
      route.fulfill({
        json: {
          data: { site: 'default', before: pin('bogota', '1.0.0'), after: pin('nada', '1.0.0') },
        },
      })
    )
    const row = (await strapi.db.query(SITE_UID).findOne({ where: { documentId } })) as {
      id: number
    }
    await strapi.db.query(THEME_ACTIVATION_UID).create({
      data: {
        site: row.id,
        action: 'activate',
        pinBefore: pin('bogota', '1.0.0'),
        pinAfter: { themeId: null, themeVersion: null, themeDigest: null },
        adminUserId: superAdminId,
      },
    })
    await page.reload()
    await page.getByRole('tab', { name: /^Available in the registry/ }).click()
    const answered = nextRead(page)
    await page.getByRole('button', { name: /^Revert to/ }).click()
    await answered
    await page.getByText('Waiting for the frontend to switch', { exact: false }).waitFor()
    const reads = readsOf(page)
    const again = nextRead(page)
    await page.clock.runFor(3500)
    await again
    expect(reads.count).toBe(1)
  })

  it('counts an empty list, and says nothing of states', async () => {
    await setList([])
    const page = await open()
    await expect(counterOf(page)).resolves.toEqual([
      'Themes from the registry on this site · 0 of 8',
    ])
  })

  it('reads every 30 seconds after three minutes, and every 3 again once it starts over', async () => {
    await setList([pin('sendero', '2.1.0')])
    const { behaviour } = site.themes
    behaviour.installs = {
      'sendero@2.1.0': { state: 'installing', reason: null, retryable: false },
    }
    const page = await open((opened) => opened.clock.install())
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Installing')
    await page.clock.pauseAt(Date.now() + 1000)
    const reads = readsOf(page)
    /** Moves the page's time a second at a time until it reads again; how far it moved. */
    async function timeToRead(): Promise<number> {
      const before = reads.count
      const answered = nextRead(page)
      let moved = 0
      for (; moved < 60_000 && reads.count === before; moved += 1000) {
        await page.clock.runFor(1000)
      }
      await answered
      return moved
    }
    expect(await timeToRead()).toBeLessThanOrEqual(6000)

    const skipped = nextRead(page)
    await page.clock.fastForward(180_000)
    await skipped
    expect(await timeToRead()).toBeGreaterThanOrEqual(25_000)

    // Nothing is pending while the frontend does not answer: the three minutes start again.
    behaviour.isDown = true
    await timeToRead()
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Unknown')
    behaviour.isDown = false
    await page.getByRole('button', { name: 'Try again' }).click()
    await page.getByRole('tab', { name: /^Available in the registry/ }).click()
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Installing')
    expect(await timeToRead()).toBeLessThanOrEqual(6000)
  })

  /** A page on the registry tab with sendero installing, its time stopped. */
  async function openInstalling(): Promise<Page> {
    await setList([pin('sendero', '2.1.0')])
    site.themes.behaviour.installs = {
      'sendero@2.1.0': { state: 'installing', reason: null, retryable: false },
    }
    const page = await open((opened) => opened.clock.install())
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Installing')
    // The page's time now moves only when the test moves it.
    await page.clock.pauseAt(Date.now() + 1000)
    return page
  }

  /** Moves the page's time and lets what it started reach the test. */
  async function move(page: Page, milliseconds: number): Promise<void> {
    await page.clock.runFor(milliseconds)
    await page.evaluate('document.title')
  }

  /** The next read of an installing theme, which the frontend does not answer. */
  async function goDown(page: Page): Promise<void> {
    site.themes.behaviour.isDown = true
    const unanswered = nextRead(page)
    await page.clock.runFor(3000)
    await unanswered
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Unknown')
    await page.evaluate('document.title')
  }

  it('reads again on its own after the frontend fails to answer once during an install', async () => {
    const page = await openInstalling()
    await page.evaluate('window.stayed = true')
    await goDown(page)
    Object.assign(site.themes.behaviour, { isDown: false, installs: {} })
    const reads = readsOf(page)
    await move(page, 29_000)
    expect(reads.count).toBe(0)
    const answered = nextRead(page)
    await page.clock.runFor(1000)
    await answered
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Installed')
    await expect(page.evaluate('window.stayed')).resolves.toBe(true)
  })

  it('does not read on its own when it opens with the frontend down', async () => {
    await setList([pin('sendero', '2.1.0')])
    site.themes.behaviour.isDown = true
    const page = await open((opened) => opened.clock.install())
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Unknown')
    await page.clock.pauseAt(Date.now() + 1000)
    const reads = readsOf(page)
    await move(page, 120_000)
    expect(reads.count).toBe(0)
  })

  it('keeps reading every 30 seconds while the frontend is down, and not while the tab is hidden', async () => {
    const page = await openInstalling()
    await goDown(page)
    const reads = readsOf(page)
    /** Moves the page's time to the next read, due in 30 seconds and not before. */
    async function readsAfter30Seconds(): Promise<void> {
      const before = reads.count
      await move(page, 29_000)
      expect(reads.count).toBe(before)
      const answered = nextRead(page)
      await page.clock.runFor(1000)
      await answered
      expect(reads.count).toBe(before + 1)
      await page.evaluate('document.title')
    }
    await readsAfter30Seconds()
    await readsAfter30Seconds()

    await setHidden(page, true)
    await move(page, 90_000)
    expect(reads.count).toBe(2)
    const returned = nextRead(page)
    await setHidden(page, false)
    for (let step = 0; step < 10 && reads.count === 2; step += 1) await page.clock.runFor(100)
    await returned
    expect(reads.count).toBe(3)

    // Try again loads the page anew, and the frontend is still down.
    const retried = nextRead(page)
    await page.getByRole('button', { name: 'Try again' }).click()
    await retried
    await page.getByRole('tab', { name: /^Available in the registry/ }).click()
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Unknown')
    await page.evaluate('document.title')
    await readsAfter30Seconds()

    // The pending theme leaves the list: the page still waits for the frontend.
    await setList([])
    await readsAfter30Seconds()
    await expect(card(page, 'sendero 2.1.0').locator('[data-badge]').count()).resolves.toBe(0)
    await readsAfter30Seconds()
  })

  it('does not read on its own on another site, nor back on the first one', async () => {
    const sites = strapi.documents(SITE_UID)
    const other = await sites.create({
      locale: 'en',
      data: {
        name: 'Other',
        slug: 'other',
        url: site.origin,
        modules: { support: false },
      } as never,
    })
    try {
      const page = await openInstalling()
      site.themes.behaviour.isDown = true
      for (const slug of ['other', 'default']) {
        const loaded = page.waitForResponse((response) =>
          response.url().endsWith(`/micelio/themes?site=${slug}`)
        )
        await page.getByLabel('Site', { exact: true }).selectOption(slug)
        await loaded
        await page.getByText('The frontend did not answer').waitFor()
        await page.evaluate('document.title')
        const reads: string[] = []
        const count = (request: Request) => {
          if (request.url().includes('/micelio/themes')) reads.push(request.url())
        }
        page.on('request', count)
        await move(page, 120_000)
        expect(reads, slug).toEqual([])
        page.off('request', count)
      }
    } finally {
      await sites.delete({ documentId: other.documentId })
    }
  })

  /**
   * With a theme pending on the default site and the frontend down, chooses another site, whose read
   * `meet` answers or not, and goes back once `left` says the page is there. Then no read is due.
   */
  async function goBackFromAnotherSite(
    meet: (route: Route) => unknown,
    left: (page: Page) => Promise<unknown>
  ): Promise<void> {
    const sites = strapi.documents(SITE_UID)
    const other = await sites.create({
      locale: 'en',
      data: {
        name: 'Other',
        slug: 'other',
        url: site.origin,
        modules: { support: false },
      } as never,
    })
    try {
      const page = await openInstalling()
      await goDown(page)
      let asked = 0
      await page.route('**/micelio/themes?site=other', async (route) => {
        asked += 1
        await meet(route)
      })
      await page.getByLabel('Site', { exact: true }).selectOption('other')
      await eventually(() => asked).toBe(1)
      await left(page)
      const back = nextRead(page)
      await page.goBack()
      await back
      await page.getByRole('tab', { name: /^Available in the registry/ }).click()
      await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Unknown')
      await page.evaluate('document.title')
      const reads = readsOf(page)
      await move(page, 120_000)
      expect(reads.count).toBe(0)
    } finally {
      await sites.delete({ documentId: other.documentId })
    }
  }

  it('does not read on its own after going back while another site is still loading', async () => {
    // The read is never answered.
    await goBackFromAnotherSite(
      () => undefined,
      (page) => page.getByText('Loading the themes.').waitFor()
    )
  })

  it('does not read on its own after going back from another site that failed to load', async () => {
    await goBackFromAnotherSite(
      (route) => route.abort(),
      (page) => page.getByText('The themes could not be loaded.').waitFor()
    )
  })

  it('does not read on its own when Try again answers with another default site', async () => {
    const sites = strapi.documents(SITE_UID)
    const other = await sites.create({
      locale: 'en',
      data: {
        name: 'Other',
        slug: 'other',
        url: site.origin,
        modules: { support: false },
      } as never,
    })
    try {
      // The address has no `?site=`, so it asks for whichever site is the default.
      const page = await openInstalling()
      await goDown(page)
      await sites.update({ documentId: other.documentId, data: { isDefault: true } as never })
      const retried = nextRead(page)
      await page.getByRole('button', { name: 'Try again' }).click()
      await retried
      await page.getByText('The frontend did not answer').waitFor()
      await expect(page.getByLabel('Site', { exact: true }).inputValue()).resolves.toBe('other')
      await page.evaluate('document.title')
      const reads = readsOf(page)
      await move(page, 120_000)
      expect(reads.count).toBe(0)
    } finally {
      await sites.update({ documentId, data: { isDefault: true } as never })
      await sites.delete({ documentId: other.documentId })
    }
  })

  it('stops once the frontend answered and nothing is pending', async () => {
    const page = await openInstalling()
    await goDown(page)
    Object.assign(site.themes.behaviour, { isDown: false, installs: {} })
    const answered = nextRead(page)
    await page.clock.runFor(30_000)
    await answered
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Installed')

    // Down again: the page learns it from the read after a Remove.
    site.themes.behaviour.isDown = true
    const reread = nextRead(page)
    await page.getByRole('button', { name: 'Remove sendero 2.1.0', exact: true }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click()
    await reread
    await page.getByText('The frontend did not answer').waitFor()
    await page.evaluate('document.title')
    const reads = readsOf(page)
    await move(page, 120_000)
    expect(reads.count).toBe(0)
  })

  it('has no axe violation in any state', async () => {
    const pins = ['sendero', 'lienzo', 'trazo', 'trama', 'urdimbre'].map((id) =>
      pin(id, id === 'sendero' ? '2.1.0' : '1.0.0')
    )
    await setList(pins)
    const { behaviour } = site.themes
    behaviour.installs = {
      'lienzo@1.0.0': { state: 'installing', reason: null, retryable: false },
      'trazo@1.0.0': { state: 'failed', reason: SCRIPT_REASON, retryable: false },
      'trama@1.0.0': { state: 'failed', reason: DOWN_REASON, retryable: true },
    }
    behaviour.readInstalled = async () => pins.slice(0, 4)
    const page = await open()
    for (const [label, badge] of [
      ['sendero 2.1.0', 'Installed'],
      ['lienzo 1.0.0', 'Installing'],
      ['trazo 1.0.0', 'Install failed'],
      ['trama 1.0.0', 'Trying again'],
      ['urdimbre 1.0.0', 'Waiting'],
    ] as const) {
      await eventually(() => badgeOf(page, label).textContent()).toBe(badge)
    }
    await expect(violationsOf(page)).resolves.toEqual([])

    behaviour.isDown = true
    await eventually(() => badgeOf(page, 'sendero 2.1.0').textContent()).toBe('Unknown')
    await expect(violationsOf(page)).resolves.toEqual([])
  })
})
