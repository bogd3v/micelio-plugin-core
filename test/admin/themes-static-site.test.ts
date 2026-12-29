import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { AddressInfo } from 'node:net'
import AxeBuilder from '@axe-core/playwright'
import type { Core, UID } from '@strapi/strapi'
import { chromium, type Browser, type BrowserContext, type Locator, type Page } from 'playwright'
import { SITE_UID } from '../../server/src/constants/site'
import { THEME_ACTIVATION_UID } from '../../server/src/constants/themes'
import { installedFrom } from '../../server/src/themes/rules'
import type { ThemePin } from '../../server/src/types/themes'
import { cleanupStrapi, setupStrapi } from '../strapi/harness'
import {
  buildFileOf,
  newThemeBehaviour,
  servingFile,
  startThemeSite,
  type ThemeSite,
} from '../strapi/theme-site'
import type { AdminUsers } from './admin-services'

const PASSWORD = 'Password1234'
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa']
const EMPTY: ThemePin = { themeId: null, themeVersion: null, themeDigest: null }
const GUIDE_UID = 'api::guide.guide'
const NO_ANSWER = 'The frontend did not answer'
const HAS_THEME =
  'The published site has sendero 2.1.0, the theme it was built with, so there is nothing to install or activate here.'
const NEXT_BUILD =
  'To change it, set the pin in Content Manager → Site → Theme: the next build uses it, and the published site keeps its theme until then.'
const NOT_READ =
  "Today's builds read the theme of the default site only, so a build of Landing does not read its pin yet."
const NO_STORE =
  "trazo 1.0.0 is in none of the frontend's theme stores, so it cannot be previewed: a preview installs nothing."
const NOT_RECORDED =
  'A static site keeps the theme it was built with: nothing is activated or reverted here.'
const RECORDED =
  'Activation is recorded (who, when, from which version) and can be reverted from Themes in one click while the previous theme stays installed.'
const PINNED =
  "The site's pin or its last activation holds it. To remove it, first change the pin in Content Manager → Site → Theme."

/** `expect.poll` with the time of a read of the frontend and of its file. */
const eventually = <T>(read: () => Promise<T> | T) => expect.poll(read, { timeout: 20_000 })

const pin = (themeId: string): ThemePin => ({
  themeId,
  themeVersion: '1.0.0',
  themeDigest: `sha256:${'c'.repeat(64)}`,
})

describe('the Themes page of a static site', () => {
  let strapi: Core.Strapi
  let base: string
  let site: ThemeSite
  let browser: Browser
  let documentId = ''
  let siteName = ''
  let landingId = ''
  let superAdminId = 0
  let users = 0
  const contexts: BrowserContext[] = []

  async function setTheme(id: string, installed: ThemePin[], active = EMPTY): Promise<void> {
    await strapi
      .documents(SITE_UID as UID.ContentType)
      .update({ documentId: id, data: { theme: { ...active, installed } } as never })
  }

  async function listedIds(): Promise<(string | null)[]> {
    const row = (await strapi.db.query(SITE_UID).findOne({
      where: { documentId },
      populate: { theme: { populate: { installed: true } } },
    })) as { theme: unknown }
    return installedFrom(row.theme).map(({ themeId }) => themeId)
  }

  /** A page of a super admin of its own, at `path`, in `language`. */
  async function open(path: string, language = 'en'): Promise<Page> {
    users += 1
    const email = `static-${users}@example.com`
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
    await page.evaluate(`localStorage.setItem('strapi-admin-language', '${language}')`)
    await page.goto(`${base}/admin/plugins/micelio/${path}`)
    return page
  }

  /** The tab of the registry, where the cards of the site's list are. */
  async function openRegistry(path = 'themes'): Promise<Page> {
    const page = await open(path)
    await page.getByRole('tab', { name: /^Available in the registry/ }).click()
    await page.locator('[data-installed-counter]').waitFor()
    return page
  }

  const notice = (page: Page, title: string) =>
    page.locator('main [role="status"]').filter({ hasText: title })
  const card = (page: Page, label: string) => page.locator(`article[aria-label="${label}"]`)
  const remove = (page: Page, label: string) =>
    page.getByRole('button', { name: `Remove ${label}`, exact: true })
  const installsOrActivates = (page: Page) =>
    page.locator('main').getByRole('button', { name: /^(Install|Activate)/ })

  /** The text a button names with `aria-describedby`. */
  async function reasonOf(page: Page, target: Locator): Promise<string | null> {
    const id = await target.getAttribute('aria-describedby')
    return id ? page.locator(`[id="${id}"]`).textContent() : null
  }

  /** Why the theme preview shows no frame of a candidate no store holds. */
  const storeNote = (page: Page) => page.locator('main [role="alert"] p').last().textContent()
  /** The last text of the preview's side column. */
  const closingNote = (page: Page) =>
    page.locator('main aside').locator('> :last-child').textContent()

  /** Reads a text of the theme preview on the default site and on Landing, and in Spanish. */
  async function expectInPreviews(
    read: (page: Page) => Promise<string | null>,
    text: string,
    spanish: string
  ): Promise<void> {
    const preview = 'themes/preview?theme=trazo&version=1.0.0'
    const page = await open(preview)
    await expect(read(page)).resolves.toBe(text)
    await page.goto(`${base}/admin/plugins/micelio/${preview}&site=landing`)
    await expect(read(page)).resolves.toBe(text)
    await page.evaluate("localStorage.setItem('strapi-admin-language', 'es')")
    await page.reload()
    await expect(read(page)).resolves.toBe(spanish)
  }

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
    const seeded = (await sites.findFirst({
      filters: { isDefault: true } as never,
    })) as unknown as { documentId: string; name: string }
    documentId = seeded.documentId
    siteName = seeded.name
    await sites.update({ documentId, data: { url: site.origin } as never })
    const landing = await sites.create({
      locale: 'en',
      data: {
        name: 'Landing',
        slug: 'landing',
        url: site.origin,
        modules: { support: false },
      } as never,
    })
    landingId = landing.documentId
    for (const [id, slug] of [
      [documentId, 'field-notes'],
      [landingId, 'landing-notes'],
    ]) {
      await strapi.documents(GUIDE_UID as UID.ContentType).create({
        locale: 'en',
        data: {
          title: 'Field notes',
          slug,
          site: id,
          sections: [{ __component: 'shared.rich-text', body: 'Notes on software.' }],
        } as never,
      })
    }
    const superAdmin = (await strapi.db.query('admin::role').findOne({
      where: { code: 'strapi-super-admin' },
    })) as { id: number }
    superAdminId = superAdmin.id
    browser = await chromium.launch()
  })

  // Both sites are on one static host: no theme route, and the file of the build.
  beforeEach(async () => {
    Object.assign(site.themes.behaviour, newThemeBehaviour(), {
      isDown: true,
      buildFile: servingFile(buildFileOf('sendero', '2.1.0')),
    })
    await strapi.db.query(THEME_ACTIVATION_UID).deleteMany({ where: {} })
    await setTheme(documentId, [])
    await setTheme(landingId, [])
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

  it('says a static site has nothing to install and offers neither Install nor Activate', async () => {
    await setTheme(documentId, [pin('lienzo'), pin('trazo')])
    const page = await openRegistry()
    const said = notice(page, `${siteName} is a static site`)
    await expect(said.locator('p').allTextContents()).resolves.toEqual([
      `${siteName} is a static site`,
      `${HAS_THEME} ${NEXT_BUILD}`,
    ])
    await expect(page.getByText(NO_ANSWER).count()).resolves.toBe(0)
    await expect(page.getByText(/before activating it/).count()).resolves.toBe(0)
    for (const label of ['lienzo 1.0.0', 'trazo 1.0.0']) {
      await expect(card(page, label).locator('[data-badge]').textContent()).resolves.toBe('Unknown')
    }
    await expect(installsOrActivates(page).count()).resolves.toBe(0)

    // The list can still be emptied.
    for (const label of ['lienzo 1.0.0', 'trazo 1.0.0']) {
      await remove(page, label).click()
      const dialog = page.getByRole('alertdialog')
      await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
      await card(page, label).waitFor({ state: 'detached' })
    }
    await expect(listedIds()).resolves.toEqual([])
    await expect(said.count()).resolves.toBe(1)
  })

  it('has no What it ships on a card of a static site, whose version no catalogue names', async () => {
    await setTheme(documentId, [pin('lienzo')])
    const page = await openRegistry()
    await card(page, 'lienzo 1.0.0').waitFor()
    await expect(page.getByRole('link', { name: /What it ships/ }).count()).resolves.toBe(0)
  })

  it('still says the frontend did not answer when it publishes no build file', async () => {
    await setTheme(documentId, [pin('lienzo')])
    site.themes.behaviour.buildFile = undefined
    const page = await openRegistry()
    await expect(page.getByRole('alert').filter({ hasText: NO_ANSWER }).count()).resolves.toBe(1)
    await expect(page.getByText('is a static site').count()).resolves.toBe(0)
    await expect(page.getByRole('button', { name: 'Try again' }).count()).resolves.toBe(1)
    const activate = page.getByRole('button', { name: 'Activate lienzo 1.0.0' })
    await expect(activate.isDisabled()).resolves.toBe(true)
    await expect(reasonOf(page, activate)).resolves.toBe(
      'The frontend is not answering, so no theme can be activated now.'
    )

    // The build is published, and then the frontend answers: each load says what is there.
    site.themes.behaviour.buildFile = servingFile(buildFileOf('bogota', null))
    await page.getByRole('button', { name: 'Try again' }).click()
    await notice(page, 'The published site has bogota, the theme').waitFor()
    site.themes.behaviour.isDown = false
    await page.reload()
    await page.getByText(`${siteName} runs bogota 1.0.0`).waitFor()
    await expect(page.getByText('is a static site').count()).resolves.toBe(0)
  })

  it('says how the pinned theme leaves the list, and shows no revert', async () => {
    await setTheme(documentId, [pin('lienzo'), pin('trazo')], pin('lienzo'))
    const row = (await strapi.db.query(SITE_UID).findOne({ where: { documentId } })) as {
      id: number
    }
    await strapi.db.query(THEME_ACTIVATION_UID).create({
      data: {
        site: row.id,
        action: 'activate',
        pinBefore: pin('trazo'),
        pinAfter: pin('lienzo'),
        adminUserId: superAdminId,
      },
    })
    const page = await openRegistry()
    for (const label of ['lienzo 1.0.0', 'trazo 1.0.0']) {
      await expect(remove(page, label).isDisabled()).resolves.toBe(true)
      await expect(reasonOf(page, remove(page, label))).resolves.toBe(PINNED)
    }
    await expect(page.getByText(/The last activation on/).count()).resolves.toBe(0)
    await expect(page.getByRole('button', { name: /^Revert/ }).count()).resolves.toBe(0)

    // As the reason says: another pin frees both.
    await setTheme(documentId, [pin('lienzo'), pin('trazo')])
    await page.reload()
    await page.getByRole('tab', { name: /^Available in the registry/ }).click()
    for (const label of ['lienzo 1.0.0', 'trazo 1.0.0']) {
      await eventually(() => remove(page, label).isEnabled()).toBe(true)
    }
  })

  it('disables the button of the theme preview on a static site, with its reason', async () => {
    await setTheme(documentId, [pin('lienzo')])
    const page = await open('themes/preview?theme=lienzo&version=1.0.0')
    const button = page.getByRole('button', { name: 'Install and activate', exact: true })
    await button.waitFor()
    await expect(button.isDisabled()).resolves.toBe(true)
    await expect(reasonOf(page, button)).resolves.toBe(
      'This is a static site: its theme changes with the next build. Set the pin in Content Manager → Site → Theme.'
    )
    await expect(
      page.locator('section[aria-label="Current · sendero 2.1.0"]').count()
    ).resolves.toBe(1)
    await expect(page.locator('[data-change="rebuild"]').textContent()).resolves.toContain(
      'the static build picks it up on the next publish'
    )
  })

  it('says in the theme preview of a static site why no frame shows, and not that activating installs the theme', async () => {
    await expectInPreviews(
      storeNote,
      NO_STORE,
      'trazo 1.0.0 no está en ningún almacén de temas del frontend, así que no se puede previsualizar: una vista previa no instala nada.'
    )
  })

  it('closes the theme preview of a static site saying that nothing is activated or reverted there', async () => {
    await expectInPreviews(
      closingNote,
      NOT_RECORDED,
      'Un sitio estático conserva el tema con el que se construyó: aquí no se activa ni se revierte nada.'
    )
  })

  it('keeps both texts of the theme preview for a site that is down and for one whose frontend answers', async () => {
    site.themes.behaviour.buildFile = undefined
    const page = await open('themes/preview?theme=trazo&version=1.0.0')
    for (const isDown of [true, false]) {
      site.themes.behaviour.isDown = isDown
      await page.reload()
      await expect(storeNote(page)).resolves.toBe(
        `${NO_STORE} Activating a data-only theme installs it.`
      )
      await expect(closingNote(page)).resolves.toBe(RECORDED)
    }
  })

  it('says of a site that is not the default that a build does not read its pin yet, and never that the next one uses it', async () => {
    await setTheme(landingId, [pin('lienzo'), pin('trazo')], pin('lienzo'))
    const page = await openRegistry('themes?site=landing')
    await expect(
      notice(page, 'Landing is a static site').locator('p').allTextContents()
    ).resolves.toEqual(['Landing is a static site', `${HAS_THEME} ${NOT_READ}`])
    await expect(reasonOf(page, remove(page, 'lienzo 1.0.0'))).resolves.toBe(PINNED)
    const says = async () => (await page.locator('main').textContent()) ?? ''
    await expect(says()).resolves.not.toMatch(/next build|next publish|Today's frontend/)

    await page.goto(
      `${base}/admin/plugins/micelio/themes/preview?site=landing&theme=trazo&version=1.0.0`
    )
    const button = page.getByRole('button', { name: 'Install and activate', exact: true })
    await button.waitFor()
    await expect(button.isDisabled()).resolves.toBe(true)
    await expect(reasonOf(page, button)).resolves.toBe(
      'This is a static site: it keeps the theme it was built with.'
    )
    await expect(notice(page, NOT_READ).count()).resolves.toBe(1)
    await expect(page.locator('[data-change="rebuild"]').textContent()).resolves.toBe(
      "Nothing yet: today's builds read the theme of the default site only."
    )
    await expect(says()).resolves.not.toMatch(/next build|next publish|Today's frontend/)
  })

  it('shows the notice in Spanish', async () => {
    const page = await open('themes', 'es')
    await notice(page, `${siteName} es un sitio estático`).waitFor()
    await expect(
      notice(page, 'es un sitio estático').locator('p').last().textContent()
    ).resolves.toBe(
      'El sitio publicado tiene sendero 2.1.0, el tema con el que se construyó, así que aquí no hay nada que instalar ni activar. Para cambiarlo, fija el tema en Content Manager → Site → Theme: la próxima construcción lo usa, y hasta entonces el sitio publicado conserva el que tiene.'
    )
    await page.goto(`${base}/admin/plugins/micelio/themes?site=landing`)
    await notice(page, 'Landing es un sitio estático').waitFor()
    await expect(
      notice(page, 'Landing es un sitio estático').locator('p').last().textContent()
    ).resolves.toContain(
      'Las construcciones de hoy solo leen el tema del sitio predeterminado, así que una de Landing aún no lee el tema que tiene fijado.'
    )
  })

  it('has no axe violation', async () => {
    await setTheme(landingId, [pin('lienzo'), pin('trazo')], pin('lienzo'))
    const page = await openRegistry('themes?site=landing')
    await notice(page, 'Landing is a static site').waitFor()
    await expect(violationsOf(page)).resolves.toEqual([])
  })
})
