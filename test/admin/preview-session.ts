// The two suites of the preview page, `preview-page-frame.test.ts` and `preview-page-cost.test.ts`,
// share this setup: a clean Strapi with its admin, the stub frontend, a landing page with a scene and
// a priced landing, and the admin users. Each suite file boots its own.

import { afterAll, afterEach, beforeAll, expect } from 'vitest'
import fs from 'node:fs'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import type { Core, UID } from '@strapi/strapi'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'
import { PREVIEW_PERMISSION } from '../../server/src/constants/preview'
import { SITE_UID } from '../../server/src/constants/site'
import { cleanupStrapi, setupStrapi } from '../strapi/harness'
import { startPreviewSite, type PreviewSite } from '../strapi/preview-site'
import type {
  AdminApiTokens,
  AdminRoles,
  AdminUsers,
  LocalesService,
  UploadService,
} from './admin-services'

/** The fixture page type the preview page opens by default. */
export const PAGE_UID = 'api::page.page'
/** An editorial page with sections: publishing it is measured against its budget. */
export const LANDING_UID = 'api::landing.landing'
const PASSWORD = 'Password1234'
const EMAIL = 'admin@example.com'
/** A super admin whose interface language is Spanish. */
export const SPANISH_EMAIL = 'admin-es@example.com'
/** An admin who may preview and read pages, and not edit them. */
export const READER_EMAIL = 'reader@example.com'
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa']
// A 1×1 PNG, the poster of the scene.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

/** `expect.poll` with the time a frame takes to load and swap in. */
export const eventually = <T>(read: () => Promise<T> | T) => expect.poll(read, { timeout: 15_000 })

/** A message of `messages` with its `{values}` filled in. */
export const text = (
  messages: Record<string, string>,
  id: string,
  values: Record<string, string> = {}
) =>
  Object.entries(values).reduce(
    (result, [key, value]) => result.replace(`{${key}}`, value),
    messages[id] ?? id
  )

/** How `open` opens a page. */
interface PreviewOpenOptions {
  bypassCSP?: boolean
  reducedMotion?: 'reduce' | 'no-preference'
  /** Runs once the admin user is logged in, before the preview page opens. */
  beforePreview?: (page: Page) => Promise<void>
  /** The page to open instead of the preview of the landing page. */
  path?: string
}

/** What a suite of the preview page reads and calls; the values are set by its `beforeAll`. */
export interface PreviewSession {
  readonly base: string
  /** The stub frontend. */
  readonly site: PreviewSite
  /** The document id of the page with a scene. */
  readonly documentId: string
  /** The document id of the priced landing. */
  readonly landingId: string
  /** A logged-in page of a context of its own; the stub site is let through the admin's CSP unless asked not to. */
  open: (email?: string, options?: PreviewOpenOptions) => Promise<Page>
  /** The newest preview frame of the page. */
  frameOf: (page: Page) => ReturnType<Page['frameLocator']>
  /** Saves a title as the Content Manager's form does, on the page with a scene unless told. */
  saveDraft: (
    title: string,
    locale?: string,
    target?: { uid: string; documentId: string }
  ) => Promise<void>
  /** What axe finds in the page's main region. */
  violationsOf: (page: Page) => Promise<unknown[]>
}

/**
 * Registers the hooks of a suite of the preview page and gives its helpers. Call it inside
 * `describe`, before any `beforeAll` that reads from it.
 */
export function usePreviewSession(): PreviewSession {
  let strapi: Core.Strapi
  let base: string
  let site: PreviewSite
  let browser: Browser
  let documentId: string
  let landingId = ''
  const contexts: BrowserContext[] = []

  const previewPath = () => `${base}/admin/plugins/micelio/preview/${PAGE_UID}/${documentId}`

  async function open(email?: string, options: PreviewOpenOptions = {}): Promise<Page> {
    // The token route is rate limited for each admin user: a page gets one of its own.
    email ??= await newSuperAdmin()
    const context = await browser.newContext({
      // Wide enough for the tablet width to fit in the column beside the entry.
      viewport: { width: 1920, height: 1080 },
      bypassCSP: options.bypassCSP ?? true,
      reducedMotion: options.reducedMotion ?? 'no-preference',
    })
    contexts.push(context)
    const page = await context.newPage()
    await page.goto(`${base}/admin/auth/login`)
    await page.locator('input[name="email"]').fill(email)
    await page.locator('input[name="password"]').fill(PASSWORD)
    await page.getByRole('button', { name: 'Login' }).click()
    await page.waitForURL(/\/admin(?!\/auth)/)
    await options.beforePreview?.(page)
    await page.goto(options.path ?? previewPath())
    return page
  }

  // The newest frame: while a new render loads, the old one is still in view under it.
  const frameOf = (page: Page) => page.frameLocator('main iframe >> nth=-1')

  // One login for the suite: the login route is rate limited.
  let editorToken: string | undefined
  async function saveDraft(
    title: string,
    locale = 'en',
    target: { uid: string; documentId: string } = { uid: PAGE_UID, documentId }
  ): Promise<void> {
    if (!editorToken) {
      const login = await fetch(`${base}/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
      })
      const { data } = (await login.json()) as { data: { token: string } }
      editorToken = data.token
    }
    // The request the Content Manager's form makes when an editor saves.
    const saved = await fetch(
      `${base}/content-manager/collection-types/${target.uid}/${target.documentId}?locale=${locale}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${editorToken}` },
        body: JSON.stringify({ title }),
      }
    )
    expect(saved.status).toBe(200)
  }

  async function violationsOf(page: Page): Promise<unknown[]> {
    const results = await new AxeBuilder({ page }).include('main').withTags(WCAG_TAGS).analyze()
    return results.violations.flatMap(({ id, nodes }) =>
      nodes.map(({ target, failureSummary }) => ({ id, target, failureSummary }))
    )
  }

  async function upload(name: string, mimetype: string, bytes: Buffer): Promise<number> {
    const filepath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'micelio-preview-')), name)
    fs.writeFileSync(filepath, bytes)
    const [file] = (await strapi
      .plugin('upload')
      .service<UploadService>('upload')
      .upload({
        data: { fileInfo: { name, alternativeText: `Alt of ${name}` } },
        files: { filepath, originalFilename: name, mimetype, size: bytes.length },
      })) as { id: number }[]
    return file!.id
  }

  async function createUser(email: string, roleId: number, preferedLanguage: string | null) {
    await (strapi.service('admin::user') as AdminUsers).create({
      email,
      firstname: 'Admin',
      lastname: 'Test',
      password: PASSWORD,
      roles: [roleId],
      isActive: true,
      preferedLanguage,
    })
  }

  let admins = 0
  let superAdminId = 0
  async function newSuperAdmin(): Promise<string> {
    admins += 1
    const email = `admin-${admins}@example.com`
    await createUser(email, superAdminId, null)
    return email
  }

  beforeAll(async () => {
    process.env.SERVE_ADMIN_PANEL = 'true'
    strapi = await setupStrapi()
    // The pages this suite measures are the landings; the config of the test app lists `story` only.
    strapi.config.set('plugin::micelio.budgets', {
      ...strapi.config.get<Record<string, unknown>>('plugin::micelio.budgets'),
      contentTypes: [LANDING_UID],
    })
    const { port } = strapi.server.httpServer.address() as AddressInfo
    base = `http://127.0.0.1:${port}`
    site = await startPreviewSite()
    const sites = strapi.documents(SITE_UID)
    const defaultSite = (await sites.findFirst()) as { documentId: string }
    await sites.update({ documentId: defaultSite.documentId, data: { url: site.origin } as never })
    const apiToken = await (strapi.service('admin::api-token') as AdminApiTokens).create({
      name: 'preview-pane-test',
      type: 'custom',
      lifespan: null,
      permissions: ['plugin::micelio.preview.exchange', 'plugin::micelio.preview.draft'],
    })
    site.connect({ base, apiToken: apiToken.accessKey, adminOrigin: base })

    // The "landing": a page with a text section and a scene, a heavy island whose poster is its
    // static alternative (the dev stack of compose.dev.yml seeds the same).
    await strapi
      .plugin('i18n')
      .service<LocalesService>('locales')
      .create({ code: 'es', name: 'Spanish (es)' })
    const pages = strapi.documents(PAGE_UID)
    const created = await pages.create({
      locale: 'en',
      data: {
        title: 'Landing',
        slug: 'landing',
        site: defaultSite.documentId,
        sections: [
          { __component: 'shared.rich-text', body: 'Welcome to the landing.' },
          {
            __component: 'section.scene',
            variant: 'inline',
            model: await upload('scene.glb', 'model/gltf-binary', Buffer.from('glTF')),
            poster: await upload('poster.png', 'image/png', PNG),
            alt: 'A spinning globe',
            title: 'Globe',
          },
        ],
      } as never,
    })
    documentId = created.documentId
    landingId = (
      await strapi.documents(LANDING_UID as UID.ContentType).create({
        locale: 'en',
        data: {
          title: 'Priced landing',
          site: defaultSite.documentId,
          sections: [
            { __component: 'shared.rich-text', body: 'Welcome.' },
            { __component: 'section.scene', variant: 'inline', alt: 'A globe', title: 'Globe' },
          ],
        } as never,
      })
    ).documentId
    // The Spanish version is written straight to the database: the Document Service cannot connect a
    // site that has no `es` version, and a site-scoped entry without a site is not previewable.
    const siteRow = (await strapi.db
      .query(SITE_UID)
      .findOne({ where: { documentId: defaultSite.documentId } })) as { id: number }
    await strapi.db.query(PAGE_UID).create({
      data: {
        documentId,
        locale: 'es',
        title: 'Página de inicio',
        slug: 'inicio',
        publishedAt: null,
        site: siteRow.id,
      },
    })

    const superAdmin = (await strapi.db.query('admin::role').findOne({
      where: { code: 'strapi-super-admin' },
    })) as { id: number }
    superAdminId = superAdmin.id
    await createUser(EMAIL, superAdmin.id, null)
    await createUser(SPANISH_EMAIL, superAdmin.id, 'es')
    // A role that may preview and read pages, and not edit them.
    const reader = await (strapi.service('admin::role') as AdminRoles).create({
      name: 'Reader',
      code: 'reader',
    })
    await (strapi.service('admin::role') as AdminRoles).addPermissions(reader.id, [
      { action: PREVIEW_PERMISSION, subject: null, conditions: [], properties: {} },
      {
        action: 'plugin::content-manager.explorer.read',
        subject: PAGE_UID,
        conditions: [],
        properties: { fields: ['title', 'slug', 'sections', 'site'], locales: ['en', 'es'] },
      },
    ])
    await createUser(READER_EMAIL, reader.id, null)

    browser = await chromium.launch()
  })

  // A page left open polls the entry and reloads its frame on a save, which the next test would count.
  afterEach(async () => {
    for (const context of contexts.splice(0)) await context.close()
  })

  afterAll(async () => {
    await browser?.close()
    await site?.close()
    await cleanupStrapi()
    delete process.env.SERVE_ADMIN_PANEL
  })

  return {
    get base() {
      return base
    },
    get site() {
      return site
    },
    get documentId() {
      return documentId
    },
    get landingId() {
      return landingId
    },
    open,
    frameOf,
    saveDraft,
    violationsOf,
  }
}
