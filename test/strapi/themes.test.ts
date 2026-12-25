import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AddressInfo } from 'node:net'
import type { Core, UID } from '@strapi/strapi'
import { SITE_UID } from '../../server/src/constants/site'
import { THEME_ACTIVATION_UID, THEMES_MANAGE_PERMISSION } from '../../server/src/constants/themes'
import type {
  ThemeInstallActivationAnswer,
  ThemeListAnswer,
  ThemesAnswer,
  ThemePin,
} from '../../server/src/types/themes'
import { closedOrigin } from './frontend'
import { cleanupStrapi, setupStrapi } from './harness'
import {
  buildFileOf,
  newThemeBehaviour,
  servingFile,
  startThemeSite,
  type ThemeBehaviour,
  type ThemeSite,
} from './theme-site'
import { adminService } from './services'

const PASSWORD = 'Password1234'

type Role = 'strapi-super-admin' | 'strapi-editor'

interface SiteRow {
  id: number
  documentId: string
  theme: (ThemePin & { defaultMode?: string | null; accentOverrides?: unknown[] }) | null
}

describe('the themes routes', () => {
  let strapi: Core.Strapi
  let base: string
  let frontend: ThemeSite
  let unreachable: string
  const tokens = {} as Record<Role, string>

  let admins = 0
  let superAdminEmail = ''

  /** Logs in a new user of the role; for the super admin, the user `call` sends as from now on. */
  async function login(role: Role): Promise<void> {
    const roleRow = (await strapi.db.query('admin::role').findOne({ where: { code: role } })) as {
      id: number
    }
    admins += 1
    // The two write routes allow five changes a minute per admin user: a test starts with a new one.
    const email = role === 'strapi-editor' ? `${role}@example.com` : `admin-${admins}@example.com`
    if (role === 'strapi-super-admin') superAdminEmail = email
    await adminService(strapi, 'admin::user').create({
      email,
      firstname: role,
      lastname: 'Test',
      password: PASSWORD,
      roles: [roleRow.id],
      isActive: true,
    })
    const response = await fetch(`${base}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: PASSWORD }),
    })
    tokens[role] = ((await response.json()) as { data: { token: string } }).data.token
  }

  function call(path: string, body?: unknown, role: Role = 'strapi-super-admin') {
    return fetch(`${base}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: `Bearer ${tokens[role]}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  }

  async function siteRow(slug: string): Promise<SiteRow> {
    return (await strapi.db.query(SITE_UID).findOne({
      where: { slug },
      populate: { theme: { populate: { accentOverrides: true } } },
    })) as SiteRow
  }

  async function pinOf(slug: string): Promise<ThemePin> {
    const { theme } = await siteRow(slug)
    return {
      themeId: theme?.themeId ?? null,
      themeVersion: theme?.themeVersion ?? null,
      themeDigest: theme?.themeDigest ?? null,
    }
  }

  async function installedOf(slug: string): Promise<ThemePin[]> {
    const row = (await strapi.db.query(SITE_UID).findOne({
      where: { slug },
      populate: { theme: { populate: { installed: true } } },
    })) as { theme: { installed: ThemePin[] } | null }
    return (row.theme?.installed ?? []).map(({ themeId, themeVersion, themeDigest }) => ({
      themeId,
      themeVersion,
      themeDigest,
    }))
  }

  /** The pin the stub's registry gives a theme. */
  function registryPin(id: string): ThemePin {
    const { version, digest } = frontend.themes.behaviour.catalogue.registry!.find(
      (theme) => theme.id === id
    )!.versions[0]!
    return { themeId: id, themeVersion: version, themeDigest: digest }
  }

  const read = async () =>
    ((await (await call('/micelio/themes')).json()) as { data: ThemesAnswer }).data

  async function setPin(slug: string, theme: Record<string, unknown> | null): Promise<void> {
    const { documentId } = await siteRow(slug)
    await strapi
      .documents(SITE_UID as UID.ContentType)
      .update({ documentId, data: { theme } as never })
  }

  const logRows = async () =>
    (await strapi.db.query(THEME_ACTIVATION_UID).findMany({
      orderBy: { id: 'asc' },
      populate: { site: true },
    })) as {
      action: string
      pinBefore: ThemePin
      pinAfter: ThemePin
      adminUserId: number | null
      createdAt: string
      site: { slug: string } | null
    }[]

  beforeAll(async () => {
    strapi = await setupStrapi()
    const { port } = strapi.server.httpServer.address() as AddressInfo
    base = `http://127.0.0.1:${port}`
    const behaviour = newThemeBehaviour()
    // The stub's switch reads the default site's pin, as the frontend reads its site settings.
    behaviour.readPin = async () => pinOf('default')
    behaviour.readInstalled = async () => installedOf('default')
    frontend = await startThemeSite(behaviour)
    unreachable = await closedOrigin()
    const sites = strapi.documents(SITE_UID)
    const defaultSite = (await sites.findFirst({ filters: { isDefault: true } })) as {
      documentId: string
    }
    await sites.update({
      documentId: defaultSite.documentId,
      data: { url: `${frontend.origin}/` } as never,
    })
    await sites.create({
      data: {
        name: 'The shop',
        slug: 'shop',
        hosts: ['shop.example.com'],
        isDefault: false,
        defaultLocale: 'en',
        modules: {},
        url: unreachable,
      } as never,
    })
    await login('strapi-editor')
  })

  beforeEach(async () => {
    await login('strapi-super-admin')
    frontend.themes.behaviour.isDown = false
    await strapi.db.query(THEME_ACTIVATION_UID).deleteMany({})
    await setPin('default', null)
  })

  // The list is cleared here, before the next test empties the log: clearing it is a change it records.
  afterEach(async () => {
    frontend.themes.behaviour.installs = {}
    await setPin('default', null)
  })

  afterAll(async () => {
    await frontend?.close()
    await cleanupStrapi()
  })

  it("answers the frontend's status and catalogue for a site, and says so when the frontend does not answer", async () => {
    const response = await call('/micelio/themes')
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    const { data } = (await response.json()) as { data: ThemesAnswer }
    expect(data.sites.map(({ slug, isDefault }) => [slug, isDefault])).toEqual([
      ['default', true],
      ['shop', false],
    ])
    expect(data.site).toMatchObject({ slug: 'default', isDefault: true, origin: frontend.origin })
    expect(data.pin).toEqual({ themeId: null, themeVersion: null, themeDigest: null })
    expect(data.status?.active.id).toBe('bogota')
    expect(data.status?.requested).toBeNull()
    expect(data.status?.available.builtIn.map(({ id, code }) => [id, code])).toEqual([
      ['bogota', true],
      ['starter', false],
    ])
    expect(data.catalogue?.installed.map(({ id, version, store }) => [id, version, store])).toEqual(
      [
        ['bogota', '1.0.0', 'built-in'],
        ['starter', '1.2.0', 'built-in'],
      ]
    )
    expect(data.catalogue?.registry?.map(({ id }) => id)).toEqual(['starter', 'sendero', 'mosaico'])
    expect(data.catalogue?.updates).toMatchObject([
      { id: 'starter', from: '1.2.0', version: '1.3.0' },
    ])
    expect(data.catalogue?.reports).toHaveLength(5)
    expect(data.revert).toBeNull()
    expect(Array.isArray(data.pages)).toBe(true)

    // A site whose frontend refuses the connection, and one that answers 503: the answer says so, no failure.
    const shop = (await (await call('/micelio/themes?site=shop')).json()) as { data: ThemesAnswer }
    expect(shop.data.site).toMatchObject({ slug: 'shop', isDefault: false })
    expect([shop.data.status, shop.data.catalogue]).toEqual([null, null])
    frontend.themes.behaviour.isDown = true
    const down = await call('/micelio/themes?site=default')
    expect(down.status).toBe(200)
    const { data: downData } = (await down.json()) as { data: ThemesAnswer }
    expect([downData.status, downData.catalogue]).toEqual([null, null])

    const missing = await call('/micelio/themes?site=nowhere')
    expect(missing.status).toBe(404)
    expect(await missing.json()).toMatchObject({ code: 'themeSiteNotFound' })
  })

  it("passes on each installed theme's name, modes and layout and each report's checks, and answers without them for a frontend that has none", async () => {
    const read = async () =>
      ((await (await call('/micelio/themes')).json()) as { data: ThemesAnswer }).data.catalogue
    const catalogue = await read()
    expect(catalogue?.installed.find(({ id }) => id === 'bogota')).toMatchObject({
      name: 'Bogotá',
      modes: [
        { id: 'claro', scheme: 'light' },
        { id: 'oscuro', scheme: 'dark' },
      ],
      layout: {
        header: 'bar',
        home: 'showcase',
        postList: 'list',
        article: 'aside',
        footer: 'minimal',
      },
    })
    expect(catalogue?.installed.find(({ id }) => id === 'starter')).toMatchObject({
      name: 'Starter',
      modes: [
        { id: 'light', scheme: 'light' },
        { id: 'dark', scheme: 'dark' },
      ],
    })
    expect(catalogue?.reports.find(({ id }) => id === 'bogota')).toMatchObject({
      checks: { static: 'passed', quality: 'passed', performance: 'passed' },
      accessibility: { status: 'passed', current: true, date: '2026-10-18' },
    })
    expect(catalogue?.reports.find(({ id }) => id === 'mosaico')).toMatchObject({
      checks: { static: 'passed', quality: 'failed', performance: 'passed' },
      accessibility: null,
    })

    const stub = frontend.themes.behaviour.catalogue
    const { installed, reports } = stub
    const optional = ['name', 'modes', 'layout', 'checks', 'accessibility']
    const keysOf = (each: object) => Object.keys(each).filter((key) => optional.includes(key))
    try {
      // A frontend that predates bogd3v/micelio#1018 answers none of them: neither does the route.
      stub.installed = installed.map(
        ({ name: _name, modes: _modes, layout: _layout, ...rest }) => rest
      )
      stub.reports = reports.map(
        ({ checks: _checks, accessibility: _accessibility, ...rest }) => rest
      )
      const older = await read()
      expect(older?.installed.map(({ id }) => id)).toEqual(['bogota', 'starter'])
      expect([...(older?.installed ?? []), ...(older?.reports ?? [])].flatMap(keysOf)).toEqual([])

      // One of another shape is left out, and the rest of the entry kept.
      stub.installed = [
        { ...installed[0]!, name: 7, modes: 'claro', layout: { header: 'bar' } } as never,
        installed[1]!,
      ]
      stub.reports = [
        {
          ...reports[0]!,
          checks: { static: 'green' },
          accessibility: { status: 'passed' },
        } as never,
        ...reports.slice(1),
      ]
      const malformed = await read()
      expect(keysOf(malformed?.installed[0] ?? {})).toEqual([])
      expect(keysOf(malformed?.reports[0] ?? {})).toEqual([])
      expect(malformed?.installed[0]).toMatchObject({ id: 'bogota', version: '1.0.0', code: true })
      expect(malformed?.installed[1]).toMatchObject({ name: 'Starter' })
    } finally {
      stub.installed = installed
      stub.reports = reports
    }
  })

  it('answers in pages the newest draft of each page type of the site', async () => {
    const guides = strapi.documents('api::guide.guide')
    const { documentId: siteId } = await siteRow('default')
    const { documentId: shopId } = await siteRow('shop')
    const make = async (title: string, pageType: string, site: string) =>
      (
        await guides.create({
          locale: 'en',
          data: { title, slug: title.toLowerCase().replace(/ /g, '-'), pageType, site } as never,
        })
      ).documentId
    try {
      const older = await make('Older standard', 'standard', siteId)
      const longRead = await make('A long read', 'long-read', siteId)
      await make('Shop landing', 'landing', shopId)
      const newer = await make('Newer standard', 'standard', siteId)
      const { data } = (await (await call('/micelio/themes')).json()) as { data: ThemesAnswer }
      // One entry per page type, the newest draft of each, newest first; another site's page is not one.
      expect(data.pages).toEqual([
        {
          uid: 'api::guide.guide',
          documentId: newer,
          locale: 'en',
          title: 'Newer standard',
          pageType: 'standard',
        },
        {
          uid: 'api::guide.guide',
          documentId: longRead,
          locale: 'en',
          title: 'A long read',
          pageType: 'long-read',
        },
      ])
      expect(data.pages.map(({ documentId }) => documentId)).not.toContain(older)
      const shop = (await (await call('/micelio/themes?site=shop')).json()) as {
        data: ThemesAnswer
      }
      expect(shop.data.pages.map(({ title, pageType }) => [title, pageType])).toEqual([
        ['Shop landing', 'landing'],
      ])
    } finally {
      await strapi.db.query('api::guide.guide').deleteMany({})
    }
  })

  it("activates a built-in theme by writing its id alone to the site's pin, and records the activation", async () => {
    // The fields of the component the page does not change are kept.
    await setPin('default', {
      themeId: 'bogota',
      defaultMode: 'dark',
      accentOverrides: [{ mode: 'light', color: '#123456' }],
    })
    const info = vi.spyOn(strapi.log, 'info')
    const response = await call('/micelio/themes/activate', { id: 'starter', version: '1.2.0' })
    expect(response.status).toBe(200)
    // One line of the log, with the user's id and no name or email.
    const lines = info.mock.calls
      .map(([line]) => String(line as unknown))
      .filter((line) => line.includes('theme'))
    info.mockRestore()
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(
      /^\[micelio\] activated theme starter on site default \(was theme bogota\), admin user \d+$/
    )
    const before = { themeId: 'bogota', themeVersion: null, themeDigest: null }
    const after = { themeId: 'starter', themeVersion: null, themeDigest: null }
    expect(await response.json()).toEqual({ data: { site: 'default', before, after } })
    expect(await pinOf('default')).toEqual(after)
    const { theme } = await siteRow('default')
    expect(theme?.defaultMode).toBe('dark')
    expect(theme?.accentOverrides).toMatchObject([{ mode: 'light', color: '#123456' }])

    const superAdmin = (await strapi.db
      .query('admin::user')
      .findOne({ where: { email: superAdminEmail } })) as { id: number }
    const rows = await logRows()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      action: 'activate',
      pinBefore: before,
      pinAfter: after,
      adminUserId: superAdmin.id,
      site: { slug: 'default' },
    })
    expect(Number.isNaN(Date.parse(rows[0]!.createdAt))).toBe(false)

    // The frontend switches to it, and the page reads it from the status.
    const { data } = (await (await call('/micelio/themes')).json()) as { data: ThemesAnswer }
    expect(data.status?.active.id).toBe('starter')
    expect(data.status?.lastGood?.id).toBe('bogota')
    expect(data.revert).toEqual({ pin: before, isInstalled: true })

    // A data-only theme of the registry: the version and the digest the catalogue lists.
    const sendero = frontend.themes.behaviour.catalogue.registry!.find(
      ({ id }) => id === 'sendero'
    )!
    const next = await call('/micelio/themes/activate', {
      site: 'default',
      id: 'sendero',
      version: '2.1.0',
    })
    expect(next.status).toBe(200)
    expect(await pinOf('default')).toEqual({
      themeId: 'sendero',
      themeVersion: '2.1.0',
      themeDigest: sendero.versions[0]!.digest,
    })
    expect((await logRows()).map(({ action }) => action)).toEqual(['activate', 'activate'])

    // The log is an internal type: hidden from the Content Manager and the Content-Type Builder, never exported.
    const schema = strapi.contentType(THEME_ACTIVATION_UID)
    expect(schema.pluginOptions?.['content-manager']).toEqual({ visible: false })
    expect(schema.pluginOptions?.['content-type-builder']).toEqual({ visible: false })
    expect(schema.pluginOptions?.micelio).toMatchObject({ export: 'never', siteScoped: true })
    expect(schema.attributes.site).toMatchObject({ type: 'relation', target: SITE_UID })

    // A body outside the pin's grammar, and a theme the frontend does not know, from another admin
    // user: this one made two changes, and each of these counts too.
    await login('strapi-super-admin')
    for (const body of [
      {},
      { id: 'Not A Slug' },
      { id: 'starter', version: '1.2' },
      { id: 'starter', site: 3 },
    ]) {
      const refused = await call('/micelio/themes/activate', body)
      expect(refused.status, JSON.stringify(body)).toBe(400)
      expect(await refused.json()).toMatchObject({ code: 'themeRequestInvalid' })
    }
    const unknown = await call('/micelio/themes/activate', { id: 'nadie', version: '1.0.0' })
    expect(unknown.status).toBe(404)
    expect(await unknown.json()).toMatchObject({ code: 'themeUnknown' })
    expect(await logRows()).toHaveLength(2)
  })

  it('refuses to activate a code theme the frontend was not built with, with themeRebuildRequired, and writes nothing', async () => {
    await setPin('default', { themeId: 'starter' })
    const response = await call('/micelio/themes/activate', { id: 'mosaico', version: '0.9.0' })
    expect(response.status).toBe(409)
    expect(response.headers.get('content-type')).toContain('application/problem+json')
    expect(await response.json()).toMatchObject({ status: 409, code: 'themeRebuildRequired' })
    expect(await pinOf('default')).toEqual({
      themeId: 'starter',
      themeVersion: null,
      themeDigest: null,
    })
    expect(await logRows()).toEqual([])

    // A frontend that does not answer its status decides nothing either.
    frontend.themes.behaviour.isDown = true
    const down = await call('/micelio/themes/activate', { id: 'bogota' })
    expect(down.status).toBe(502)
    expect(await down.json()).toMatchObject({ code: 'themesFrontendUnavailable' })
    expect(await pinOf('default')).toEqual({
      themeId: 'starter',
      themeVersion: null,
      themeDigest: null,
    })
    expect(await logRows()).toEqual([])
  })

  it('reverts to the pin the last activation replaced while that theme is installed, and refuses when it is not', async () => {
    // Nothing to revert yet.
    const none = await call('/micelio/themes/revert', {})
    expect(none.status).toBe(409)
    expect(await none.json()).toMatchObject({ code: 'themeRevertUnavailable' })

    await setPin('default', { themeId: 'bogota' })
    expect(
      (await call('/micelio/themes/activate', { id: 'starter', version: '1.2.0' })).status
    ).toBe(200)
    const reverted = await call('/micelio/themes/revert', { site: 'default' })
    expect(reverted.status).toBe(200)
    const bogota = { themeId: 'bogota', themeVersion: null, themeDigest: null }
    const starter = { themeId: 'starter', themeVersion: null, themeDigest: null }
    expect(await reverted.json()).toEqual({
      data: { site: 'default', before: starter, after: bogota },
    })
    expect(await pinOf('default')).toEqual(bogota)
    const rows = await logRows()
    expect(rows.map(({ action, pinBefore, pinAfter }) => [action, pinBefore, pinAfter])).toEqual([
      ['activate', bogota, starter],
      ['revert', starter, bogota],
    ])
    // A revert is not reverted: the last change was one.
    const again = await call('/micelio/themes/revert', {})
    expect(again.status).toBe(409)
    expect((await logRows()).length).toBe(2)

    // A theme the image no longer holds: the revert is refused and writes nothing. Another admin user:
    // this one made five changes.
    await login('strapi-super-admin')
    const sendero = {
      themeId: 'sendero',
      themeVersion: '2.1.0',
      themeDigest: `sha256:${'b'.repeat(64)}`,
    }
    await setPin('default', sendero)
    expect(
      (await call('/micelio/themes/activate', { id: 'starter', version: '1.2.0' })).status
    ).toBe(200)
    const { data } = (await (await call('/micelio/themes')).json()) as { data: ThemesAnswer }
    expect(data.revert).toEqual({ pin: sendero, isInstalled: false })
    const refused = await call('/micelio/themes/revert', {})
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ code: 'themeRevertUnavailable' })
    expect(await pinOf('default')).toEqual(starter)

    // A pin changed in the Content Manager after the activation is not overwritten by a revert.
    expect((await call('/micelio/themes/activate', { id: 'bogota' })).status).toBe(200)
    await setPin('default', { themeId: 'starter' })
    expect((await call('/micelio/themes/revert', {})).status).toBe(409)
    expect(await pinOf('default')).toEqual(starter)
  })

  it('answers 403 to an admin user without plugin::micelio.themes.manage on the three routes', async () => {
    const editor = (await strapi.db
      .query('admin::user')
      .findOne({ where: { email: 'strapi-editor@example.com' }, populate: { roles: true } })) as {
      roles: { code: string }[]
    }
    expect(editor.roles.map(({ code }) => code)).toEqual(['strapi-editor'])
    for (const [path, body] of [
      ['/micelio/themes', undefined],
      ['/micelio/themes/activate', { id: 'starter' }],
      ['/micelio/themes/revert', {}],
    ] as const) {
      const response = await call(path, body, 'strapi-editor')
      expect(response.status, path).toBe(403)
      expect(response.headers.get('content-type')).toContain('application/problem+json')
      expect(await response.json()).toMatchObject({ code: 'themesForbidden' })
    }
    expect(await pinOf('default')).toEqual({ themeId: null, themeVersion: null, themeDigest: null })
    expect(await logRows()).toEqual([])
    // The permission is registered, for a role to be given it in Settings → Roles; the super admin has it.
    const actions = adminService(strapi, 'admin::permission').actionProvider.values() as {
      actionId: string
    }[]
    expect(actions.map(({ actionId }) => actionId)).toContain(THEMES_MANAGE_PERMISSION)
    // Without an admin token, Strapi's 401.
    expect((await fetch(`${base}/micelio/themes`)).status).toBe(401)
  })

  it('answers 429 with Retry-After to the sixth activate or revert of an admin user in a minute, and writes nothing', async () => {
    await setPin('default', { themeId: 'bogota' })
    for (const [path, body] of [
      ['/micelio/themes/activate', { id: 'starter', version: '1.2.0' }],
      ['/micelio/themes/revert', {}],
      ['/micelio/themes/activate', { id: 'starter', version: '1.2.0' }],
      ['/micelio/themes/revert', {}],
      ['/micelio/themes/activate', { id: 'starter', version: '1.2.0' }],
    ] as const) {
      expect((await call(path, body)).status, path).toBe(200)
    }
    const rows = (await logRows()).length
    expect(rows).toBe(5)
    // The sixth, over the two routes together.
    for (const [path, body] of [
      ['/micelio/themes/revert', {}],
      ['/micelio/themes/activate', { id: 'bogota' }],
    ] as const) {
      const refused = await call(path, body)
      expect(refused.status, path).toBe(429)
      expect(refused.headers.get('content-type')).toContain('application/problem+json')
      const wait = Number(refused.headers.get('retry-after'))
      expect(wait, path).toBeGreaterThan(0)
      expect(wait, path).toBeLessThanOrEqual(60)
      expect(await refused.json()).toMatchObject({ status: 429, code: 'themeChangeLimited' })
    }
    expect(await pinOf('default')).toEqual({
      themeId: 'starter',
      themeVersion: null,
      themeDigest: null,
    })
    expect(await logRows()).toHaveLength(rows)
    // Another admin user is not held back by the first one's count.
    await login('strapi-super-admin')
    expect((await call('/micelio/themes/revert', {})).status).toBe(200)
    expect(await logRows()).toHaveLength(rows + 1)
  })

  it("adds a data-only theme of the registry to the site's installed list as a Super Admin, records it, and reads it with the state the frontend reports", async () => {
    await setPin('default', {
      themeId: 'bogota',
      defaultMode: 'dark',
      accentOverrides: [{ mode: 'light', color: '#123456' }],
    })
    const sendero = registryPin('sendero')
    frontend.themes.behaviour.installs['sendero@2.1.0'] = {
      state: 'installing',
      reason: null,
      retryable: false,
    }
    const info = vi.spyOn(strapi.log, 'info')
    const response = await call('/micelio/themes/add', { id: 'sendero', version: '2.1.0' })
    const lines = info.mock.calls
      .map(([line]) => String(line as unknown))
      .filter((line) => line.includes('theme'))
    info.mockRestore()
    expect(response.status).toBe(200)
    expect(((await response.json()) as { data: ThemeListAnswer }).data).toEqual({
      site: 'default',
      pin: sendero,
      installed: [sendero],
    })
    expect(await installedOf('default')).toEqual([sendero])
    // Nothing else of the component changes: the theme is installed, not activated.
    const { theme } = await siteRow('default')
    expect(theme).toMatchObject({
      themeId: 'bogota',
      defaultMode: 'dark',
      accentOverrides: [{ mode: 'light', color: '#123456' }],
    })

    // Who, when and which pin.
    const superAdmin = (await strapi.db
      .query('admin::user')
      .findOne({ where: { email: superAdminEmail } })) as { id: number }
    const empty = { themeId: null, themeVersion: null, themeDigest: null }
    const rows = await logRows()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      action: 'add',
      pinBefore: empty,
      pinAfter: sendero,
      adminUserId: superAdmin.id,
      site: { slug: 'default' },
    })
    expect(Number.isNaN(Date.parse(rows[0]!.createdAt))).toBe(false)
    expect(lines).toEqual([
      `[micelio] added theme sendero@2.1.0 to the installed themes of site default, admin user ${superAdmin.id}`,
    ])

    // The read joins the list with what the frontend reports, whatever it is.
    expect((await read()).installed).toEqual([
      { pin: sendero, state: 'installing', reason: null, retryable: false },
    ])
    const failed = { state: 'failed', reason: 'the registry did not answer', retryable: true }
    frontend.themes.behaviour.installs['sendero@2.1.0'] = failed as never
    expect((await read()).installed).toEqual([{ pin: sendero, ...failed }])
    frontend.themes.behaviour.installs = {}
    expect((await read()).installed).toMatchObject([{ pin: sendero, state: 'installed' }])

    // A theme already on the list: the same answer, nothing written.
    const again = await call('/micelio/themes/add', { id: 'sendero', version: '2.1.0' })
    expect(((await again.json()) as { data: ThemeListAnswer }).data.installed).toEqual([sendero])
    expect(await logRows()).toHaveLength(1)

    const removed = await call('/micelio/themes/remove', { id: 'sendero', version: '2.1.0' })
    expect(((await removed.json()) as { data: ThemeListAnswer }).data).toEqual({
      site: 'default',
      pin: sendero,
      installed: [],
    })
    expect(await installedOf('default')).toEqual([])
    expect((await logRows())[1]).toMatchObject({
      action: 'remove',
      pinBefore: sendero,
      pinAfter: empty,
      adminUserId: superAdmin.id,
    })
  })

  it('refuses each change of the installed list the rules forbid with its code, and writes nothing', async () => {
    const refused = async (path: string, body: unknown, status: number, code: string) => {
      const list = await installedOf('default')
      const rows = (await logRows()).length
      const response = await call(path, body)
      expect([response.status, code], JSON.stringify(body)).toEqual([status, code])
      expect(response.headers.get('content-type')).toContain('application/problem+json')
      expect(await response.json()).toMatchObject({ status, code })
      expect(await installedOf('default')).toEqual(list)
      expect(await logRows()).toHaveLength(rows)
    }
    const add = '/micelio/themes/add'
    const remove = '/micelio/themes/remove'
    await refused(add, { id: 'mosaico', version: '0.9.0' }, 409, 'themeRebuildRequired')
    await refused(add, { id: 'sendero', version: '9.9.9' }, 404, 'themeUnknown')
    await refused(add, { id: 'starter', version: '1.2.0' }, 409, 'themeBuiltIn')
    await refused(remove, { id: 'sendero', version: '2.1.0' }, 404, 'themeNotListed')
    await refused(
      add,
      { site: 'nowhere', id: 'sendero', version: '2.1.0' },
      404,
      'themeSiteNotFound'
    )
    for (const body of [
      {},
      { id: 'sendero' },
      { id: 'Sendero', version: '2.1.0' },
      { id: 'sendero', version: '^2.1.0' },
      { id: 'sendero', version: '2.1.0', site: 3 },
    ]) {
      await refused(add, body, 400, 'themeRequestInvalid')
    }

    // The list is full: eight pins, and the ninth refused.
    await login('strapi-super-admin')
    const eight = Array.from({ length: 8 }, (_, position) => ({
      themeId: `theme-${position}`,
      themeVersion: '1.0.0',
      themeDigest: `sha256:${String(position).repeat(64)}`,
    }))
    await setPin('default', { installed: eight })
    await refused(add, { id: 'sendero', version: '2.1.0' }, 409, 'themeListFull')

    // The active theme, then the one a revert goes back to; once neither, it leaves.
    const sendero = registryPin('sendero')
    await setPin('default', { ...sendero, installed: [sendero] })
    await refused(remove, { id: 'sendero', version: '2.1.0' }, 409, 'themeActive')
    expect((await call('/micelio/themes/activate', { id: 'bogota' })).status).toBe(200)
    expect(await installedOf('default')).toEqual([sendero])
    await refused(remove, { id: 'sendero', version: '2.1.0' }, 409, 'themePrevious')
    // A change of the list is not an activation: the revert is still offered, and the theme still held.
    expect((await call(add, { id: 'starter', version: '1.3.0' })).status).toBe(200)
    expect((await read()).revert?.pin).toEqual(sendero)
    await refused(remove, { id: 'sendero', version: '2.1.0' }, 409, 'themePrevious')
    expect((await call('/micelio/themes/activate', { id: 'starter' })).status).toBe(200)
    expect((await call(remove, { id: 'sendero', version: '2.1.0' })).status).toBe(200)
    expect(await installedOf('default')).toEqual([registryPin('starter')])
  })

  it('answers 403 to an Editor and 401 to a full-access API token on add and remove, and stores nothing', async () => {
    const sendero = registryPin('sendero')
    await setPin('default', { installed: [sendero] })
    const rows = (await logRows()).length
    const { accessKey } = (await adminService(strapi, 'admin::api-token').create({
      name: 'full',
      type: 'full-access',
      lifespan: null,
    })) as { accessKey: string }
    for (const [path, body] of [
      ['/micelio/themes/add', { id: 'starter', version: '1.3.0' }],
      ['/micelio/themes/remove', { id: 'sendero', version: '2.1.0' }],
      ['/micelio/themes/install-and-activate', { id: 'sendero', version: '2.1.0' }],
    ] as const) {
      const editor = await call(path, body, 'strapi-editor')
      expect(editor.status, path).toBe(403)
      expect(await editor.json()).toMatchObject({ code: 'themesForbidden' })
      const token = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      expect(token.status, path).toBe(401)
    }

    // The content API reads sites with that token, and has no route that writes one.
    const { documentId } = await siteRow('default')
    const headers = { Authorization: `Bearer ${accessKey}`, 'Content-Type': 'application/json' }
    expect((await fetch(`${base}/api/micelio/sites`, { headers })).status).toBe(200)
    for (const [method, path] of [
      ['POST', '/api/micelio/sites'],
      ['PUT', `/api/micelio/sites/${documentId}`],
      ['DELETE', `/api/micelio/sites/${documentId}`],
    ] as const) {
      const response = await fetch(`${base}${path}`, {
        method,
        headers,
        ...(method === 'DELETE' ? {} : { body: JSON.stringify({ data: { theme: null } }) }),
      })
      expect([404, 405], `${method} ${path}`).toContain(response.status)
    }
    const writes = strapi.plugin('micelio').routes as unknown as Record<
      string,
      { type: string; routes: { method: string; handler: unknown }[] }
    >
    expect(
      Object.values(writes)
        .filter(({ type }) => type === 'content-api')
        .flatMap(({ routes }) => routes)
        .filter(({ method, handler }) => method !== 'GET' && String(handler).startsWith('site.'))
    ).toEqual([])

    expect(await installedOf('default')).toEqual([sendero])
    expect(await pinOf('default')).toEqual({ themeId: null, themeVersion: null, themeDigest: null })
    expect(await logRows()).toHaveLength(rows)
  })

  it('refuses a Content Manager save by an Editor that changes the installed list, and stores nothing', async () => {
    const sendero = registryPin('sendero')
    const { documentId } = await siteRow('default')
    await setPin('default', { themeId: 'bogota', installed: [sendero] })
    const rows = (await logRows()).length
    // An Editor who may edit every field of a site: what stops the save is the list, not the role.
    const role = (await strapi.db
      .query('admin::role')
      .findOne({ where: { code: 'strapi-editor' } })) as { id: number }
    const fields = [
      'name',
      'theme.themeId',
      'theme.defaultMode',
      'theme.accentOverrides.mode',
      'theme.accentOverrides.color',
      'theme.installed.themeId',
      'theme.installed.themeVersion',
      'theme.installed.themeDigest',
    ]
    const created: { id: number }[] = []
    for (const action of ['read', 'update']) {
      created.push(
        (await strapi.db.query('admin::permission').create({
          data: {
            action: `plugin::content-manager.explorer.${action}`,
            subject: SITE_UID,
            properties: { fields, locales: ['en'] },
            conditions: [],
            actionParameters: {},
            role: role.id,
          },
        })) as { id: number }
      )
    }
    const save = (data: Record<string, unknown>) =>
      fetch(`${base}/content-manager/collection-types/${SITE_UID}/${documentId}?locale=en`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${tokens['strapi-editor']}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      })
    try {
      // The list as stored, and a save that names none: both kept, and the rest of the save written.
      for (const theme of [
        { themeId: 'bogota', defaultMode: 'dark', installed: [sendero] },
        { themeId: 'bogota', defaultMode: 'light' },
      ]) {
        expect((await save({ theme })).status).toBe(200)
        expect((await siteRow('default')).theme?.defaultMode).toBe(theme.defaultMode)
        expect(await installedOf('default')).toEqual([sendero])
      }
      const lienzo = { ...sendero, themeId: 'lienzo' }
      for (const theme of [
        { themeId: 'bogota', defaultMode: 'dark', installed: [] },
        { themeId: 'bogota', defaultMode: 'dark', installed: [sendero, registryPin('starter')] },
        { themeId: 'bogota', defaultMode: 'dark', installed: [lienzo] },
        { themeId: 'bogota', defaultMode: 'dark', installed: [sendero, sendero] },
        null,
      ]) {
        const response = await save({ theme })
        expect(response.status, JSON.stringify(theme)).toBe(403)
        expect(await response.json()).toMatchObject({
          error: { details: { code: 'themesForbidden' } },
        })
        expect(await installedOf('default')).toEqual([sendero])
        expect((await siteRow('default')).theme?.defaultMode).toBe('light')
      }
      expect(await logRows()).toHaveLength(rows)
    } finally {
      await strapi.db
        .query('admin::permission')
        .deleteMany({ where: { id: { $in: created.map(({ id }) => id) } } })
    }
  })

  it('installs and activates a registry theme: adds the pin and switches only once the frontend reports it installed', async () => {
    await setPin('default', { themeId: 'bogota' })
    const sendero = registryPin('sendero')
    const bogota = { themeId: 'bogota', themeVersion: null, themeDigest: null }
    const run = async () => {
      const response = await call('/micelio/themes/install-and-activate', {
        id: 'sendero',
        version: '2.1.0',
      })
      expect(response.status).toBe(200)
      return ((await response.json()) as { data: ThemeInstallActivationAnswer }).data
    }
    // The frontend reports a pin only after it was added: the first call cannot switch.
    expect(await run()).toEqual({
      site: 'default',
      theme: { pin: sendero, state: 'unknown', reason: null, retryable: false },
      isActivated: false,
    })
    expect(await installedOf('default')).toEqual([sendero])
    expect(await pinOf('default')).toEqual(bogota)

    const failed = { state: 'failed', reason: 'the registry did not answer', retryable: true }
    for (const install of [{ state: 'installing', reason: null, retryable: false }, failed]) {
      frontend.themes.behaviour.installs['sendero@2.1.0'] = install as never
      expect(await run()).toEqual({
        site: 'default',
        theme: { pin: sendero, ...install },
        isActivated: false,
      })
      expect(await pinOf('default')).toEqual(bogota)
    }
    expect((await logRows()).map(({ action }) => action)).toEqual(['add'])

    frontend.themes.behaviour.installs = {}
    expect(await run()).toMatchObject({ theme: { state: 'installed' }, isActivated: true })
    expect(await pinOf('default')).toEqual(sendero)
    expect(await installedOf('default')).toEqual([sendero])
    const data = await read()
    expect(data.status?.active.id).toBe('sendero')
    expect(data.revert).toEqual({ pin: bogota, isInstalled: true })
    // Already active: nothing is written, and the revert still goes back to the theme before it.
    expect(await run()).toMatchObject({ isActivated: true })
    const rows = await logRows()
    expect(rows.map(({ action, pinAfter }) => [action, pinAfter])).toEqual([
      ['add', sendero],
      ['activate', sendero],
    ])
    expect(rows[1]!.adminUserId).toBe(rows[0]!.adminUserId)
  })

  it('with the frontend down, reads every installed pin as unknown, still adds and removes, and refuses activate with themesFrontendUnavailable', async () => {
    // The frontend answered its catalogue once: the CMS keeps the index it checks a pin against.
    expect((await read()).installed).toEqual([])
    frontend.themes.behaviour.isDown = true
    const sendero = registryPin('sendero')
    const starter = registryPin('starter')
    for (const { themeId: id, themeVersion: version } of [sendero, starter]) {
      expect((await call('/micelio/themes/add', { id, version })).status).toBe(200)
    }
    const unknown = { state: 'unknown', reason: null, retryable: false }
    const data = await read()
    expect([data.status, data.catalogue]).toEqual([null, null])
    expect(data.installed).toEqual([
      { pin: sendero, ...unknown },
      { pin: starter, ...unknown },
    ])
    // The rules hold without the frontend too.
    const code = await call('/micelio/themes/add', { id: 'mosaico', version: '0.9.0' })
    expect(await code.json()).toMatchObject({ code: 'themeRebuildRequired' })
    expect((await call('/micelio/themes/remove', { id: 'starter', version: '1.3.0' })).status).toBe(
      200
    )
    expect(await installedOf('default')).toEqual([sendero])

    const rows = (await logRows()).length
    for (const [path, body] of [
      ['/micelio/themes/activate', { id: 'sendero', version: '2.1.0' }],
      ['/micelio/themes/install-and-activate', { id: 'starter', version: '1.3.0' }],
    ] as const) {
      const refused = await call(path, body)
      expect(refused.status, path).toBe(502)
      expect(await refused.json()).toMatchObject({ code: 'themesFrontendUnavailable' })
    }
    expect(await installedOf('default')).toEqual([sendero])
    expect(await pinOf('default')).toEqual({ themeId: null, themeVersion: null, themeDigest: null })
    expect(await logRows()).toHaveLength(rows)

    // A site whose frontend never answered an index: no pin can be checked, so none is added.
    const shop = await call('/micelio/themes/add', {
      site: 'shop',
      id: 'sendero',
      version: '2.1.0',
    })
    expect(shop.status).toBe(502)
    expect(await shop.json()).toMatchObject({ code: 'themeIndexUnavailable' })
  })

  it('answers the theme of a static site from the file its build publishes, and null for any other answer', async () => {
    const { behaviour } = frontend.themes
    const packageDigest = buildFileOf('sendero', '2.1.0').theme.packageDigest
    try {
      behaviour.buildFile = servingFile(buildFileOf('sendero', '2.1.0'))
      // A frontend that answers its status is never asked for the file.
      const asked = behaviour.buildFileAsked
      const dynamic = await read()
      expect(dynamic.status?.active.id).toBe('bogota')
      expect(dynamic.staticTheme).toBeNull()
      expect(behaviour.buildFileAsked).toBe(asked)

      behaviour.isDown = true
      const data = await read()
      expect([data.status, data.catalogue]).toEqual([null, null])
      // The fields of the file the page has no use for are not passed on.
      expect(data.staticTheme).toEqual({ id: 'sendero', version: '2.1.0', packageDigest })
      expect(behaviour.buildFileAsked).toBe(asked + 1)
      behaviour.buildFile = servingFile(buildFileOf('bogota', null))
      expect((await read()).staticTheme).toMatchObject({ id: 'bogota', version: null })

      // Nothing is activated there, and the refused request does not ask for the file.
      const before = behaviour.buildFileAsked
      const refused = await call('/micelio/themes/activate', { id: 'bogota' })
      expect(refused.status).toBe(502)
      expect(await refused.json()).toMatchObject({ code: 'themesFrontendUnavailable' })
      expect(await pinOf('default')).toEqual({
        themeId: null,
        themeVersion: null,
        themeDigest: null,
      })
      expect(behaviour.buildFileAsked).toBe(before)

      const file = JSON.stringify(buildFileOf('sendero', '2.1.0'))
      const others: [string, ThemeBehaviour['buildFile']][] = [
        ['no file', undefined],
        ['a page of HTML', (response) => response.writeHead(200).end('<!doctype html><p>Hi</p>')],
        ['the file with a 503', (response) => response.writeHead(503).end(file)],
        ['cut JSON', (response) => response.writeHead(200).end(file.slice(0, -2))],
        ['no body', (response) => response.writeHead(200).end()],
        ['a list', servingFile([buildFileOf('sendero', '2.1.0')])],
        ['no theme', servingFile({})],
        ['an id that is markup', servingFile(buildFileOf('<img>', '2.1.0'))],
        ['a closed connection', (response) => response.destroy()],
      ]
      for (const [name, buildFile] of others) {
        behaviour.buildFile = buildFile
        const answered = await call('/micelio/themes')
        expect(answered.status, name).toBe(200)
        const { data: other } = (await answered.json()) as { data: ThemesAnswer }
        expect(other.staticTheme, name).toBeNull()
      }
      // A site whose origin refuses the connection.
      const shop = await call('/micelio/themes?site=shop')
      expect(((await shop.json()) as { data: ThemesAnswer }).data.staticTheme).toBeNull()
    } finally {
      behaviour.buildFile = undefined
    }
  })

  it('reads no build file that is too large or too slow, and follows a redirect to it', async () => {
    const { behaviour } = frontend.themes
    const target = await startThemeSite()
    const file = buildFileOf('sendero', '2.1.0')
    const padded = (bytes: number) => {
      const text = JSON.stringify({ ...file, pad: '' })
      return { ...file, pad: 'x'.repeat(bytes - text.length) }
    }
    let late: NodeJS.Timeout | undefined
    try {
      behaviour.isDown = true
      behaviour.buildFile = servingFile(padded(64 * 1024))
      expect((await read()).staticTheme?.id).toBe('sendero')
      behaviour.buildFile = servingFile(padded(64 * 1024 + 1))
      expect((await read()).staticTheme).toBeNull()

      // The headers in time and the body late: the two seconds are for both.
      behaviour.buildFile = (response) => {
        response.writeHead(200).flushHeaders()
        late = setTimeout(() => response.end(JSON.stringify(file)), 5000)
      }
      expect((await read()).staticTheme).toBeNull()

      target.themes.behaviour.buildFile = servingFile(file)
      behaviour.buildFile = (response) =>
        response.writeHead(302, { Location: `${target.origin}/_micelio.json` }).end()
      expect((await read()).staticTheme?.id).toBe('sendero')
    } finally {
      clearTimeout(late)
      behaviour.buildFile = undefined
      await target.close()
    }
  })

  it('answers the same callers alike on activate, revert, add, remove and install-and-activate', async () => {
    const sendero = { id: 'sendero', version: '2.1.0' }
    // In this order each is a change the state before it allows.
    const requests = [
      ['activate', { id: 'starter' }],
      ['revert', {}],
      ['add', sendero],
      ['remove', sendero],
      ['install-and-activate', sendero],
    ] as const
    const send = (token: string | null, action: string, body: object) =>
      fetch(`${base}/micelio/themes/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify(body),
      })

    const adminToken = (await (
      await call('/admin/admin-tokens', {
        name: 'themes',
        lifespan: null,
        adminPermissions: [
          { action: THEMES_MANAGE_PERMISSION, subject: null, properties: {}, conditions: [] },
        ],
      })
    ).json()) as { data: { accessKey: string } }
    const contentToken = (await adminService(strapi, 'admin::api-token').create({
      name: 'themes-full',
      type: 'full-access',
      lifespan: null,
    })) as { accessKey: string }
    // The admin token is good: it reads the themes with that permission.
    const readByToken = await fetch(`${base}/micelio/themes`, {
      headers: { Authorization: `Bearer ${adminToken.data.accessKey}` },
    })
    expect(readByToken.status).toBe(200)

    await setPin('default', { themeId: 'bogota' })
    const pin = await pinOf('default')
    for (const [caller, token, status] of [
      ['an Editor', tokens['strapi-editor'], 403],
      ['an admin API token with the permission', adminToken.data.accessKey, 403],
      ['a full-access API token', contentToken.accessKey, 401],
      ['nobody', null, 401],
    ] as const) {
      // Twice each, so above both limits: the caller is checked before the count, the body and the site.
      for (const [action, body] of [...requests, ...requests]) {
        for (const sent of [body, { site: 'nowhere', id: 7 }]) {
          const refused = await send(token, action, sent)
          expect(refused.status, `${caller}, ${action}`).toBe(status)
          if (status !== 403) continue
          expect(refused.headers.get('content-type')).toContain('application/problem+json')
          expect(await refused.json()).toMatchObject({ status: 403, code: 'themesForbidden' })
        }
      }
    }
    expect(await pinOf('default')).toEqual(pin)
    expect(await installedOf('default')).toEqual([])
    expect(await logRows()).toEqual([])

    // A Super Admin (who owns the admin token, and whose count its requests did not use), and a role that
    // was given the permission.
    const role = await adminService(strapi, 'admin::role').create({
      name: 'Theme keeper',
      description: 'Holds the themes permission alone',
    })
    await strapi.db.query('admin::permission').create({
      data: {
        action: THEMES_MANAGE_PERMISSION,
        subject: null,
        properties: {},
        conditions: [],
        actionParameters: {},
        role: role.id,
      },
    })
    const keeper = { email: 'theme-keeper@example.com', password: PASSWORD }
    await adminService(strapi, 'admin::user').create({
      ...keeper,
      firstname: 'Theme',
      lastname: 'Keeper',
      roles: [role.id],
      isActive: true,
    })
    const login = await fetch(`${base}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(keeper),
    })
    const { data } = (await login.json()) as { data: { token: string } }
    for (const [caller, token] of [
      ['a Super Admin', tokens['strapi-super-admin']],
      ['a role with the permission', data.token],
    ] as const) {
      await setPin('default', { themeId: 'bogota', installed: [] })
      await strapi.db.query(THEME_ACTIVATION_UID).deleteMany({})
      for (const [action, body] of requests) {
        expect((await send(token, action, body)).status, `${caller}, ${action}`).toBe(200)
      }
      expect((await logRows()).map(({ action }) => action)).toEqual([
        'activate',
        'revert',
        'add',
        'remove',
        'add',
      ])
    }
  })
})
