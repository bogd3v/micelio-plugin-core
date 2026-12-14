import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { mkdirSync, readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import type { Core, UID } from '@strapi/strapi'
import { chromium, type Browser, type BrowserContext, type Locator, type Page } from 'playwright'
import { SITE_UID } from '../../server/src/constants/site'
import { cleanupStrapi, setupStrapi } from '../strapi/harness'
import { startPreviewSite, type PreviewSite } from '../strapi/preview-site'
import type { AdminApiTokens, AdminUsers } from './admin-services'
import type { PageElement } from './page-dom'

// The theme preview laid out as the artboard `ThemePreview.dc.html` (issue #289), at its 1280 × 980.
// `test/admin/themes-page.test.ts` covers what #59 built: the tokens, their order and the notices.

// A page type made with `withPageSettings`: the theme preview offers the site's pages of such types.
const GUIDE_UID = 'api::guide.guide'
const PASSWORD = 'Password1234'
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa']
const STARTER = 'themes/preview?site=default&theme=starter&version=1.2.0'

// The Design System's light tokens the artboard is drawn with.
const NEUTRAL_0 = 'rgb(255, 255, 255)'
const NEUTRAL_100 = 'rgb(246, 246, 249)'
const NEUTRAL_150 = 'rgb(234, 234, 239)'
const NEUTRAL_200 = 'rgb(220, 220, 228)'
const NEUTRAL_600 = 'rgb(102, 102, 135)'
const NEUTRAL_800 = 'rgb(50, 50, 77)'
const PRIMARY_600 = 'rgb(73, 69, 255)'

/** `expect.poll` with the time a frame takes to load. */
const eventually = <T>(read: () => Promise<T> | T) => expect.poll(read, { timeout: 20_000 })

describe('the theme preview in the admin', () => {
  let strapi: Core.Strapi
  let base: string
  let site: PreviewSite
  let browser: Browser
  let siteName = ''
  const contexts: BrowserContext[] = []

  let admins = 0
  let superAdminId = 0
  /** A super admin of its own: the token route is rate limited for each admin user. */
  async function newSuperAdmin(): Promise<string> {
    admins += 1
    const email = `theme-preview-${admins}@example.com`
    await (strapi.service('admin::user') as AdminUsers).create({
      email,
      firstname: 'Admin',
      lastname: 'Test',
      password: PASSWORD,
      roles: [superAdminId],
      isActive: true,
    })
    return email
  }

  /** A logged-in page at 1280 × 980, of a context of its own, at `path`; `prepare` runs before it opens. */
  async function open(path: string, prepare?: (page: Page) => void): Promise<Page> {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 980 },
      bypassCSP: true,
    })
    contexts.push(context)
    const page = await context.newPage()
    await page.goto(`${base}/admin/auth/login`)
    await page.locator('input[name="email"]').fill(await newSuperAdmin())
    await page.locator('input[name="password"]').fill(PASSWORD)
    await page.getByRole('button', { name: 'Login' }).click()
    await page.waitForURL(/\/admin(?!\/auth)/)
    prepare?.(page)
    await page.goto(`${base}/admin/plugins/micelio/${path}`)
    return page
  }

  /** Records the bodies of the token requests and the draft pages the frames load. */
  function recordPreview(page: Page): { tokens: Record<string, unknown>[]; drafts: string[] } {
    const tokens: Record<string, unknown>[] = []
    const drafts: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/micelio/preview/token')) {
        tokens.push(request.postDataJSON() as Record<string, unknown>)
      }
    })
    page.on('response', (response) => {
      if (response.url().startsWith(`${site.origin}/drafts/`)) drafts.push(response.url())
    })
    return { tokens, drafts }
  }

  const column = (page: Page, label: string) => page.locator(`section[aria-label="${label}"]`)
  const frameOf = (page: Page, label: string) =>
    page.frameLocator(`section[aria-label="${label}"] iframe >> nth=-1`)

  /** Waits until both frames of starter's preview render their theme. */
  async function bothLoaded(page: Page): Promise<void> {
    await eventually(() =>
      frameOf(page, 'Current · bogota 1.0.0').locator('html').getAttribute('data-theme')
    ).toBe('bogota')
    await eventually(() =>
      frameOf(page, 'Candidate · starter 1.2.0').locator('html').getAttribute('data-theme')
    ).toBe('starter')
  }

  const styleOf = (target: Locator, properties: string[]) =>
    target.evaluate((node: PageElement, names) => {
      const style = node.ownerDocument.defaultView!.getComputedStyle(node)
      return Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name)]))
    }, properties)

  async function boxOf(
    target: Locator
  ): Promise<{ x: number; y: number; width: number; height: number }> {
    const box = await target.boundingBox()
    if (!box) throw new Error('not in view')
    return box
  }

  async function violationsOf(page: Page): Promise<unknown[]> {
    const results = await new AxeBuilder({ page }).include('main').withTags(WCAG_TAGS).analyze()
    return results.violations.flatMap(({ id, nodes }) =>
      nodes.map(({ target, failureSummary }) => ({ id, target, failureSummary }))
    )
  }

  async function defaultSite(): Promise<{ documentId: string }> {
    return (await strapi.db.query(SITE_UID).findOne({ where: { isDefault: true } })) as {
      documentId: string
    }
  }

  /** Writes the default site's `theme` component: bogota, with these accent overrides. */
  async function setOverrides(overrides: { mode: string; color: string }[]): Promise<void> {
    const { documentId } = await defaultSite()
    await strapi.documents(SITE_UID as UID.ContentType).update({
      documentId,
      data: { theme: { themeId: 'bogota', accentOverrides: overrides } } as never,
    })
  }

  beforeAll(async () => {
    process.env.SERVE_ADMIN_PANEL = 'true'
    strapi = await setupStrapi()
    const { port } = strapi.server.httpServer.address() as AddressInfo
    base = `http://127.0.0.1:${port}`
    site = await startPreviewSite()
    const sites = strapi.documents(SITE_UID)
    const seeded = (await sites.findFirst({ filters: { isDefault: true } })) as unknown as {
      documentId: string
      name: string
    }
    siteName = seeded.name
    await sites.update({ documentId: seeded.documentId, data: { url: site.origin } as never })
    await setOverrides([])
    const apiToken = await (strapi.service('admin::api-token') as AdminApiTokens).create({
      name: 'theme-preview-test',
      type: 'custom',
      lifespan: null,
      permissions: ['plugin::micelio.preview.exchange', 'plugin::micelio.preview.draft'],
    })
    site.connect({ base, apiToken: apiToken.accessKey, adminOrigin: base })
    // Two drafts of the page type `standard`, the newer one last, and one of `landing`.
    const guides = strapi.documents(GUIDE_UID)
    const pages: [string, string, string | undefined][] = [
      ['Old notes', 'old-notes', undefined],
      ['Field notes', 'field-notes', undefined],
      ['Open source', 'open-source', 'landing'],
    ]
    for (const [title, slug, pageType] of pages) {
      await guides.create({
        locale: 'en',
        data: {
          title,
          slug,
          site: seeded.documentId,
          ...(pageType ? { pageType } : {}),
          sections: [{ __component: 'shared.rich-text', body: `${title} of the site.` }],
        } as never,
      })
      // Each draft newer than the one before, to the millisecond the database keeps.
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    const superAdmin = (await strapi.db.query('admin::role').findOne({
      where: { code: 'strapi-super-admin' },
    })) as { id: number }
    superAdminId = superAdmin.id
    browser = await chromium.launch()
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

  it('opens full screen, without the sub-navigation, with a top bar that leads back to Themes', async () => {
    const page = await open(STARTER)
    const title = page.getByRole('heading', { level: 1 })
    await title.waitFor()
    // Strapi's main navigation stays; the Micelio sub-navigation and the layout's header do not.
    await expect(page.getByRole('link', { name: 'Content Manager' }).isVisible()).resolves.toBe(
      true
    )
    await expect(page.getByRole('navigation', { name: 'Micelio sections' }).count()).resolves.toBe(
      0
    )
    await expect(page.getByRole('heading', { level: 1 }).count()).resolves.toBe(1)
    const bar = page.locator('main header').filter({ has: title })
    await expect(bar.count()).resolves.toBe(1)
    await expect(
      styleOf(bar, ['background-color', 'border-bottom-color', 'border-bottom-width'])
    ).resolves.toEqual({
      'background-color': NEUTRAL_0,
      'border-bottom-color': NEUTRAL_200,
      'border-bottom-width': '1px',
    })
    const barBox = await boxOf(bar)
    expect(barBox.height).toBeGreaterThanOrEqual(64)
    // At the top of the main area, the full width of it.
    const mainBox = await boxOf(page.locator('main'))
    expect(barBox.y).toBe(mainBox.y)
    expect(barBox.width).toBe(mainBox.width)

    const back = page.getByRole('link', { name: 'Back to themes', exact: true })
    const backBox = await boxOf(back)
    expect([backBox.width, backBox.height]).toEqual([40, 40])
    await expect(back.getAttribute('href')).resolves.toBe(
      '/admin/plugins/micelio/themes?site=default'
    )
    // One row: every control's middle on the back link's.
    const controls = [
      back,
      page.getByLabel('Page', { exact: true }),
      page.getByRole('group', { name: 'View' }),
      page.getByLabel('As static site'),
      page.getByRole('button', { name: `Activate on ${siteName}` }),
    ]
    const middle = backBox.y + backBox.height / 2
    for (const control of controls) {
      const box = await boxOf(control)
      expect(Math.abs(box.y + box.height / 2 - middle)).toBeLessThanOrEqual(2)
      expect(box.y + box.height).toBeLessThanOrEqual(barBox.y + barBox.height)
    }
    const activate = await boxOf(controls[4]!)
    // Activate is the primary button, last on the right.
    await expect(styleOf(controls[4]!, ['background-color'])).resolves.toEqual({
      'background-color': PRIMARY_600,
    })
    expect(activate.x + activate.width).toBeGreaterThan(barBox.x + barBox.width - 24)

    await back.click()
    await page.waitForURL(/\/plugins\/micelio\/themes\?site=default$/)
    await page.getByRole('heading', { level: 1, name: 'Themes' }).waitFor()
    await page.getByRole('navigation', { name: 'Micelio sections' }).waitFor()
  })

  it("titles the page with the candidate's name and version and the site, and lists the newest draft of each page type in the Page select", async () => {
    const page = await open(STARTER)
    const title = page.getByRole('heading', {
      level: 1,
      name: `Preview Starter 1.2.0 on ${siteName}`,
      exact: true,
    })
    await title.waitFor()
    await expect(styleOf(title, ['font-size', 'font-weight'])).resolves.toEqual({
      'font-size': '16px',
      'font-weight': '600',
    })
    await page
      .getByText(
        'Your content, rendered by the frontend in the candidate theme. Nothing changes until you activate.',
        { exact: true }
      )
      .waitFor()
    const select = page.getByLabel('Page', { exact: true })
    // One option per page type, its newest draft: `Old notes` is older than `Field notes`.
    const options = await select.locator('option').allTextContents()
    expect([...options].sort()).toEqual(['Field notes · standard', 'Open source · landing'])
    await expect(page.getByLabel('Page type').count()).resolves.toBe(0)
    // The page chosen is the one both frames show.
    await select.selectOption({ label: 'Field notes · standard' })
    for (const label of ['Current · bogota 1.0.0', 'Candidate · starter 1.2.0']) {
      await eventually(() =>
        frameOf(page, label).getByRole('heading', { level: 1 }).textContent()
      ).toBe('Field notes')
    }
    await select.selectOption({ label: 'Open source · landing' })
    for (const label of ['Current · bogota 1.0.0', 'Candidate · starter 1.2.0']) {
      await eventually(() =>
        frameOf(page, label).getByRole('heading', { level: 1 }).textContent()
      ).toBe('Open source')
    }
  })

  it('compares the two frames in two equal columns on the grey band, the candidate labelled and outlined in the primary colour', async () => {
    const page = await open(STARTER)
    await bothLoaded(page)
    const band = page.getByRole('region', { name: 'Comparison', exact: true })
    await expect(
      styleOf(band, [
        'background-color',
        'padding-top',
        'padding-right',
        'padding-bottom',
        'padding-left',
      ])
    ).resolves.toEqual({
      'background-color': NEUTRAL_150,
      'padding-top': '20px',
      'padding-right': '24px',
      'padding-bottom': '20px',
      'padding-left': '24px',
    })
    const current = column(page, 'Current · bogota 1.0.0')
    const candidate = column(page, 'Candidate · starter 1.2.0')
    const [bandBox, currentBox, candidateBox] = await Promise.all([
      boxOf(band),
      boxOf(current),
      boxOf(candidate),
    ])
    // Two equal columns side by side, filling the band inside its padding.
    expect(Math.abs(currentBox.width - candidateBox.width)).toBeLessThanOrEqual(1)
    expect(currentBox.y).toBe(candidateBox.y)
    expect(currentBox.x).toBeCloseTo(bandBox.x + 24, 0)
    expect(candidateBox.x + candidateBox.width).toBeCloseTo(bandBox.x + bandBox.width - 24, 0)
    expect(candidateBox.x).toBeGreaterThan(currentBox.x + currentBox.width)

    const labelStyle = ['color', 'font-weight', 'font-size']
    await expect(styleOf(current.getByRole('heading', { level: 2 }), labelStyle)).resolves.toEqual({
      color: NEUTRAL_800,
      'font-weight': '600',
      'font-size': '12px',
    })
    await expect(
      styleOf(candidate.getByRole('heading', { level: 2 }), labelStyle)
    ).resolves.toEqual({ color: PRIMARY_600, 'font-weight': '600', 'font-size': '12px' })

    const frameStyle = [
      'border-radius',
      'box-shadow',
      'outline-style',
      'outline-width',
      'outline-color',
      'outline-offset',
    ]
    const currentFrame = current.locator('[data-frame-box]')
    const candidateFrame = candidate.locator('[data-frame-box]')
    await expect(styleOf(currentFrame, frameStyle)).resolves.toMatchObject({
      'border-radius': '6px',
      'box-shadow': 'rgba(33, 33, 52, 0.18) 0px 2px 12px 0px',
      'outline-style': 'none',
    })
    await expect(styleOf(candidateFrame, frameStyle)).resolves.toEqual({
      'border-radius': '6px',
      'box-shadow': 'rgba(33, 33, 52, 0.18) 0px 2px 12px 0px',
      'outline-style': 'solid',
      'outline-width': '2px',
      'outline-color': PRIMARY_600,
      'outline-offset': '2px',
    })
    for (const frame of [currentFrame, candidateFrame]) {
      const box = await boxOf(frame)
      expect(box.height).toBeGreaterThanOrEqual(560)
    }
  })

  it('shows the candidate alone with Candidate only and both frames 390 px wide with Phone, asking for no token again', async () => {
    const page = await open(STARTER)
    const { tokens, drafts } = recordPreview(page)
    await bothLoaded(page)
    await eventually(() => drafts.length).toBe(2)
    expect(tokens).toHaveLength(2)
    const view = page.getByRole('group', { name: 'View' })
    const pressed = () =>
      view
        .getByRole('button')
        .evaluateAll((all: PageElement[]) =>
          all.map((node) => `${node.textContent}:${node.getAttribute('aria-pressed')}`)
        )
    await expect(pressed()).resolves.toEqual([
      'Compare:true',
      'Candidate only:false',
      'Phone:false',
    ])
    const band = page.getByRole('region', { name: 'Comparison', exact: true })
    const current = column(page, 'Current · bogota 1.0.0')
    const candidate = column(page, 'Candidate · starter 1.2.0')

    await view.getByRole('button', { name: 'Candidate only' }).click()
    await expect(pressed()).resolves.toEqual([
      'Compare:false',
      'Candidate only:true',
      'Phone:false',
    ])
    await expect(current.isVisible()).resolves.toBe(false)
    const [bandBox, aloneBox, aloneFrame] = await Promise.all([
      boxOf(band),
      boxOf(candidate),
      boxOf(candidate.locator('[data-frame-box]')),
    ])
    // The candidate takes the band's width, inside its padding.
    expect(aloneBox.width).toBeCloseTo(bandBox.width - 48, 0)
    expect(aloneFrame.width).toBeCloseTo(aloneBox.width, 0)

    await view.getByRole('button', { name: 'Phone' }).click()
    await expect(current.isVisible()).resolves.toBe(true)
    for (const each of [current, candidate]) {
      const [columnBox, frameBox] = await Promise.all([
        boxOf(each),
        boxOf(each.locator('[data-frame-box]')),
      ])
      expect(frameBox.width).toBe(390)
      // Centred in its column.
      expect(frameBox.x - columnBox.x).toBeCloseTo(
        columnBox.x + columnBox.width - (frameBox.x + frameBox.width),
        0
      )
    }

    await view.getByRole('button', { name: 'Compare' }).click()
    const [currentBox, candidateBox] = await Promise.all([boxOf(current), boxOf(candidate)])
    expect(Math.abs(currentBox.width - candidateBox.width)).toBeLessThanOrEqual(1)
    // No view loaded a frame again or asked for a token.
    await expect(
      page.waitForRequest((request) => request.url().endsWith('/micelio/preview/token'), {
        timeout: 2000,
      })
    ).rejects.toThrow()
    expect(tokens).toHaveLength(2)
    expect(drafts).toHaveLength(2)
    await expect(
      frameOf(page, 'Candidate · starter 1.2.0').locator('html').getAttribute('data-theme')
    ).resolves.toBe('starter')
  })

  it('says in If you activate whether the candidate needs a rebuild', async () => {
    const rebuildItem = (page: Page) =>
      page.getByRole('complementary', { name: 'What changes' }).locator('li[data-change="rebuild"]')
    // A data-only theme.
    let page = await open(STARTER)
    await expect(rebuildItem(page).textContent()).resolves.toBe(
      'No rebuild: data-only theme, switches at runtime for the dynamic site; the static build picks it up on the next publish.'
    )
    await expect(rebuildItem(page).locator('strong').textContent()).resolves.toBe('No rebuild')
    // A code theme the frontend's image was built with.
    page = await open('themes/preview?site=default&theme=bogota&version=1.0.0')
    await expect(rebuildItem(page).textContent()).resolves.toBe(
      "No rebuild: the frontend's image is built with it."
    )
    // A code theme the image lacks.
    page = await open('themes/preview?site=default&theme=mosaico&version=0.9.0')
    await expect(rebuildItem(page).textContent()).resolves.toBe(
      "Needs a rebuild: mosaico 0.9.0 ships code the frontend's image was not built with: the preview shows it on the core's default slots, and activating it needs an image built with it."
    )
    await expect(rebuildItem(page).locator('strong').textContent()).resolves.toBe('Needs a rebuild')
  })

  it("counts in If you activate the site's accent overrides of modes the candidate does not have, with a link to Customize, and none when every mode exists", async () => {
    const changes = (page: Page) =>
      page.getByRole('complementary', { name: 'What changes' }).locator('li')
    const overridesItem = (page: Page) => page.locator('li[data-change="overrides"]')
    try {
      // bogota's modes, which starter (`light`, `dark`) does not have.
      await setOverrides([
        { mode: 'claro', color: '#aa3300' },
        { mode: 'oscuro', color: '#ffaa66' },
      ])
      let page = await open(STARTER)
      await overridesItem(page).waitFor()
      await expect(overridesItem(page).textContent()).resolves.toBe(
        '2 overrides do not apply: starter has no mode claro, oscuro. Revisit them in Customize.'
      )
      await expect(overridesItem(page).locator('strong').textContent()).resolves.toBe(
        '2 overrides do not apply'
      )
      const link = overridesItem(page).getByRole('link', { name: 'Customize', exact: true })
      await expect(link.getAttribute('href')).resolves.toBe(
        '/admin/plugins/micelio/customize?site=default'
      )
      await link.click()
      await page.waitForURL(/\/plugins\/micelio\/customize\?site=default$/)

      // Only the override of a mode starter lacks counts.
      await setOverrides([
        { mode: 'light', color: '#aa3300' },
        { mode: 'oscuro', color: '#ffaa66' },
      ])
      page = await open(STARTER)
      await overridesItem(page).waitFor()
      await expect(overridesItem(page).textContent()).resolves.toBe(
        '1 override does not apply: starter has no mode oscuro. Revisit them in Customize.'
      )

      // Every mode exists in bogota: no item.
      await setOverrides([
        { mode: 'claro', color: '#aa3300' },
        { mode: 'oscuro', color: '#ffaa66' },
      ])
      page = await openRead('themes/preview?site=default&theme=bogota&version=1.0.0')
      await expect(changes(page).count()).resolves.toBe(1)
      await expect(overridesItem(page).count()).resolves.toBe(0)

      // The catalogue lists no modes for sendero, which no store holds: nothing can be said.
      page = await openRead('themes/preview?site=default&theme=sendero&version=2.1.0')
      await expect(changes(page).count()).resolves.toBe(1)
    } finally {
      await setOverrides([])
    }
  })

  it('shows the checks and the closing note in a side column 320 px wide', async () => {
    const page = await open(STARTER)
    const side = page.getByRole('complementary', { name: 'What changes' })
    await side.locator('[data-chip]').first().waitFor()
    await expect(
      styleOf(side, [
        'background-color',
        'border-left-color',
        'border-left-width',
        'padding-top',
        'padding-left',
      ])
    ).resolves.toEqual({
      'background-color': NEUTRAL_0,
      'border-left-color': NEUTRAL_200,
      'border-left-width': '1px',
      'padding-top': '20px',
      'padding-left': '20px',
    })
    const [sideBox, bandBox] = await Promise.all([
      boxOf(side),
      boxOf(page.getByRole('region', { name: 'Comparison', exact: true })),
    ])
    expect(sideBox.width).toBe(320)
    // Beside the band, on its right, the same height.
    expect(sideBox.x).toBeCloseTo(bandBox.x + bandBox.width, 0)
    expect(sideBox.y).toBe(bandBox.y)

    const headings = side.getByRole('heading', { level: 2 })
    await expect(headings.allTextContents()).resolves.toEqual(['If you activate', 'Checks'])
    for (const heading of await headings.all()) {
      await expect(
        styleOf(heading, ['font-size', 'text-transform', 'color', 'font-weight'])
      ).resolves.toEqual({
        'font-size': '12px',
        'text-transform': 'uppercase',
        color: NEUTRAL_600,
        'font-weight': '600',
      })
    }
    // The admission chips of starter's card on the Themes page.
    await expect(side.locator('[data-chip]').allTextContents()).resolves.toEqual([
      'Admitted · AA · budgets pass',
    ])
    await side
      .getByText('Contrast and axe were proven at admission; they do not depend on content.', {
        exact: true,
      })
      .waitFor()
    const note = side.getByText(
      'Activation is recorded (who, when, from which version) and can be reverted from Themes in one click while the previous theme stays installed.',
      { exact: true }
    )
    await expect(styleOf(note, ['background-color'])).resolves.toEqual({
      'background-color': NEUTRAL_100,
    })
    // At the bottom of the column, inside its padding.
    const noteBox = await boxOf(note)
    expect(noteBox.y + noteBox.height).toBeCloseTo(sideBox.y + sideBox.height - 20, 0)
  })

  it('has no axe violation in Compare, Candidate only and Phone', async () => {
    const page = await open(STARTER)
    await bothLoaded(page)
    const view = page.getByRole('group', { name: 'View' })
    for (const name of ['Compare', 'Candidate only', 'Phone']) {
      await view.getByRole('button', { name, exact: true }).click()
      await view.getByRole('button', { name, exact: true, pressed: true }).waitFor()
      await expect(violationsOf(page)).resolves.toEqual([])
    }
  })

  it('saves a screenshot of each view at 1280 × 980 when MICELIO_SCREENSHOTS is set', async ({
    skip,
  }) => {
    // Skipped without the variable: the screenshots are for the maintainer, not for CI.
    if (!process.env.MICELIO_SCREENSHOTS) skip()
    const folder = process.env.MICELIO_SCREENSHOTS ?? ''
    mkdirSync(folder, { recursive: true })
    const files: string[] = []
    let page = await open(STARTER)
    await bothLoaded(page)
    const view = page.getByRole('group', { name: 'View' })
    const shots: [string, string][] = [
      ['preview-compare.png', 'Compare'],
      ['preview-candidate-only.png', 'Candidate only'],
      ['preview-phone.png', 'Phone'],
    ]
    for (const [file, name] of shots) {
      await view.getByRole('button', { name, exact: true }).click()
      await view.getByRole('button', { name, exact: true, pressed: true }).waitFor()
      await settled(page)
      await page.screenshot({ path: join(folder, file) })
      files.push(file)
    }
    try {
      await setOverrides([
        { mode: 'claro', color: '#aa3300' },
        { mode: 'oscuro', color: '#ffaa66' },
      ])
      page = await open(STARTER)
      await page.locator('li[data-change="overrides"]').waitFor()
      await bothLoaded(page)
      await settled(page)
      await page.screenshot({ path: join(folder, 'preview-overrides.png') })
      files.push('preview-overrides.png')
    } finally {
      await setOverrides([])
    }
    for (const file of files) {
      // The width and height of a PNG are the first two fields of its IHDR chunk.
      const png = readFileSync(join(folder, file))
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1280, 980])
    }
  })

  /** Opens `path` and waits until the page has read the site's entry, its overrides, and the current frame has loaded. */
  async function openRead(path: string): Promise<Page> {
    let read: Promise<unknown> | undefined
    const page = await open(path, (each) => {
      read = each.waitForResponse((response) =>
        response.url().includes(`/content-manager/collection-types/${SITE_UID}/`)
      )
    })
    await read
    await eventually(() =>
      frameOf(page, 'Current · bogota 1.0.0').locator('html').getAttribute('data-theme')
    ).toBe('bogota')
    return page
  }

  /** Waits for the page's animations and transitions to end: a frame's width moves with the view. */
  const settled = (page: Page) =>
    page.waitForFunction('document.getAnimations().every((each) => each.playState !== "running")')
})
