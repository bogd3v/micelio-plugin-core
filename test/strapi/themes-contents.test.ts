import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { AddressInfo } from 'node:net'
import type { Core } from '@strapi/strapi'
import { SITE_UID } from '../../server/src/constants/site'
import type { ThemeContentsAnswer } from '../../server/src/types/themes'
import { closedOrigin } from './frontend'
import { cleanupStrapi, setupStrapi } from './harness'
import { adminService } from './services'
import { newThemeBehaviour, startThemeSite, type ThemeSite } from './theme-site'

const PASSWORD = 'Password1234'

type Role = 'strapi-super-admin' | 'strapi-editor'

const SVG = `data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`

describe('GET /micelio/themes/contents', () => {
  let strapi: Core.Strapi
  let base: string
  let frontend: ThemeSite
  const tokens = {} as Record<Role, string>

  async function login(role: Role): Promise<void> {
    const roleRow = (await strapi.db.query('admin::role').findOne({ where: { code: role } })) as {
      id: number
    }
    const email = `${role}@example.com`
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

  const call = (query: string, role: Role = 'strapi-super-admin') =>
    fetch(`${base}/micelio/themes/contents${query}`, {
      headers: { Authorization: `Bearer ${tokens[role]}` },
    })

  async function read(query: string): Promise<ThemeContentsAnswer> {
    const response = await call(query)
    expect(response.status, query).toBe(200)
    return ((await response.json()) as { data: ThemeContentsAnswer }).data
  }

  const installedOf = async (query: string) => {
    const data = await read(query)
    if (data.source !== 'installed') throw new Error(`${query}: ${data.source}`)
    return data
  }

  const catalogue = () => frontend.themes.behaviour.catalogue
  const reportOf = (id: string, version: string) =>
    catalogue().reports.find((report) => report.id === id && report.version === version)!

  beforeAll(async () => {
    strapi = await setupStrapi()
    const { port } = strapi.server.httpServer.address() as AddressInfo
    base = `http://127.0.0.1:${port}`
    frontend = await startThemeSite()
    const sites = strapi.documents(SITE_UID)
    const defaultSite = (await sites.findFirst({ filters: { isDefault: true } })) as {
      documentId: string
    }
    await sites.update({
      documentId: defaultSite.documentId,
      data: { url: `${frontend.origin}/` } as never,
    })
    for (const [slug, url] of [
      ['shop', await closedOrigin()],
      ['bare', null],
    ]) {
      await sites.create({
        data: {
          name: slug,
          slug,
          hosts: [`${slug}.example.com`],
          isDefault: false,
          defaultLocale: 'en',
          modules: {},
          url,
        } as never,
      })
    }
    await login('strapi-super-admin')
    await login('strapi-editor')
  })

  // Each test changes the stub's answers: the next one starts from the same ones.
  beforeEach(() => {
    const { catalogue, contents } = newThemeBehaviour()
    Object.assign(frontend.themes.behaviour, {
      catalogue,
      contents,
      contentsAsked: [],
      isDown: false,
      isContentsDown: false,
    })
  })

  afterAll(async () => {
    await frontend?.close()
    await cleanupStrapi()
  })

  it('answers the slots, drawings, fonts and languages of an installed theme', async () => {
    const response = await call('?site=default&id=starter&version=1.2.0')
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    const theme = catalogue().installed.find(({ id }) => id === 'starter')!
    expect(await response.json()).toStrictEqual({
      data: {
        source: 'installed',
        theme,
        report: reportOf('starter', '1.2.0'),
        contents: {
          drawings: [{ slot: 'ThemeEmptyState', file: 'slots/ThemeEmptyState.svg', image: SVG }],
          fonts: ['Fraunces'],
          languages: ['en', 'es'],
        },
      },
    })
    expect(theme.slots?.map(({ slot, form }) => [slot, form])).toEqual([
      ['ThemeMark', 'default'],
      ['ThemeEmptyState', 'drawing'],
    ])
    expect(frontend.themes.behaviour.contentsAsked).toEqual(['starter@1.2.0'])
    // Without `site`, or with an empty one, the default site is read.
    expect((await installedOf('?id=starter&version=1.2.0')).contents).not.toBeNull()
    expect((await installedOf('?site=&id=starter&version=1.2.0')).contents).not.toBeNull()

    // A theme of the deployment store: its entry, with no report named and no slot listed.
    catalogue().installed.push({
      id: 'lienzo',
      version: '1.0.0',
      packageDigest: `sha256:${'a'.repeat(64)}`,
      contract: '2.6',
      code: false,
      store: 'deployment',
    })
    frontend.themes.behaviour.contents['lienzo@1.0.0'] = { drawings: [], fonts: [], languages: [] }
    const deployed = await installedOf('?id=lienzo&version=1.0.0')
    expect(deployed.theme.store).toBe('deployment')
    expect(deployed.theme).not.toHaveProperty('slots')
    expect(deployed.report).toBeNull()
    expect(deployed.contents).toEqual({ drawings: [], fonts: [], languages: [] })

    // The contents alone do not answer, do not list the theme or answer another shape: 200 without.
    frontend.themes.behaviour.isContentsDown = true
    const without = await installedOf('?id=starter&version=1.2.0')
    expect(without.contents).toBeNull()
    expect(without.theme.slots).toHaveLength(2)
    frontend.themes.behaviour.isContentsDown = false
    expect((await installedOf('?id=bogota&version=1.0.0')).contents).toBeNull()
    for (const shape of [null, 'text', { drawings: [], fonts: [] }]) {
      frontend.themes.behaviour.contents['starter@1.2.0'] = shape
      expect((await installedOf('?id=starter&version=1.2.0')).contents).toBeNull()
    }

    // A frontend without the fields of bogd3v/micelio#1207 answers none of them.
    for (const installed of catalogue().installed) delete installed.slots
    for (const report of catalogue().reports) {
      delete report.declarativeSlots
      delete report.packageBytes
    }
    const older = await installedOf('?id=starter&version=1.2.0')
    expect(older.theme).not.toHaveProperty('slots')
    expect(older.report).not.toHaveProperty('declarativeSlots')
    expect(older.report).not.toHaveProperty('packageBytes')
  })

  it('answers a registry theme that is not installed from its admission report, as declared by the registry', async () => {
    const listed = catalogue().registry!.find(({ id }) => id === 'sendero')!.versions[0]!
    const data = await read('?id=sendero&version=2.1.0')
    expect(data).toStrictEqual({
      source: 'registry',
      theme: { id: 'sendero', ...listed },
      report: reportOf('sendero', '2.1.0'),
    })
    expect(data.report?.declarativeSlots).toEqual([
      { slot: 'ThemeHero', file: 'slots/ThemeHero.svg', bytes: 1204 },
    ])
    expect(data.report?.packageBytes).toBe(20480)
    // The contents are of installed themes: a report has no drawing, so none is asked for.
    expect(frontend.themes.behaviour.contentsAsked).toEqual([])

    // A version whose report the frontend did not read.
    catalogue().reports = []
    expect((await read('?id=sendero&version=2.1.0')).report).toBeNull()
  })

  it('leaves out an image that is not a base64 SVG data URL', async () => {
    const data = SVG.slice(SVG.indexOf(',') + 1)
    const refused = [
      'data:image/svg+xml,<svg/>',
      'https://example.com/hero.svg',
      `data:image/png;base64,${data}`,
      'data:image/svg+xml;base64,',
      'data:image/svg+xml;base64,<svg/>==',
      `data:image/svg+xml;base64,${data}A`,
      `data:image/svg+xml;base64,${data}" onload="x`,
      7,
    ]
    frontend.themes.behaviour.contents['starter@1.2.0'] = {
      drawings: [
        ...refused.map((image, position) => ({
          slot: 'ThemeIllustration',
          file: `slots/${position}.svg`,
          image,
        })),
        { slot: 'ThemeHero', file: 'slots/ThemeHero.svg', image: SVG },
        // Not a drawing at all.
        { slot: 'ThemeHero', image: SVG },
        null,
      ],
      fonts: ['Fraunces', 7],
      languages: [null, 'en'],
    }
    const { contents } = await installedOf('?id=starter&version=1.2.0')
    expect(contents).toStrictEqual({
      drawings: [
        ...refused.map((_, position) => ({
          slot: 'ThemeIllustration',
          file: `slots/${position}.svg`,
        })),
        { slot: 'ThemeHero', file: 'slots/ThemeHero.svg', image: SVG },
      ],
      fonts: ['Fraunces'],
      languages: ['en'],
    })
  })

  it('refuses a caller without the permission, an unknown theme and a frontend that does not answer, each with its code', async () => {
    const refused = async (query: string, status: number, code: string, role?: Role) => {
      const response = await call(query, role)
      expect(response.status, query).toBe(status)
      expect(response.headers.get('content-type')).toContain('application/problem+json')
      expect(await response.json()).toMatchObject({ status, code })
    }
    const starter = 'id=starter&version=1.2.0'

    await refused(`?${starter}`, 403, 'themesForbidden', 'strapi-editor')
    expect((await fetch(`${base}/micelio/themes/contents?${starter}`)).status).toBe(401)
    for (const query of [
      '',
      '?id=starter',
      '?version=1.2.0',
      '?id=Starter&version=1.2.0',
      '?id=starter&version=^1.2.0',
      `?${starter}&id=bogota`,
      `?${starter}&version=1.0.0`,
      `?${starter}&site=default&site=shop`,
    ]) {
      await refused(query, 400, 'themeRequestInvalid')
    }
    await refused(`?site=nowhere&${starter}`, 404, 'themeSiteNotFound')

    await refused('?id=nadie&version=1.0.0', 404, 'themeUnknown')
    await refused('?id=starter&version=9.9.9', 404, 'themeUnknown')
    // The registry's index was not read: only the stores are known.
    catalogue().registry = null
    await refused('?id=sendero&version=2.1.0', 404, 'themeUnknown')

    await refused(`?site=shop&${starter}`, 502, 'themesFrontendUnavailable')
    await refused(`?site=bare&${starter}`, 502, 'themesFrontendUnavailable')
    frontend.themes.behaviour.isDown = true
    await refused(`?${starter}`, 502, 'themesFrontendUnavailable')
  })
})
