import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import type { Core, UID } from '@strapi/strapi'
import { SITE_UID } from '../../server/src/constants/site'
import { THEME_ACTIVATION_UID, THEMES_MANAGE_PERMISSION } from '../../server/src/constants/themes'
import { EMPTY_PIN, pinFrom } from '../../server/src/themes/rules'
import type { ThemePin } from '../../server/src/types/themes'
import type { ImportDetails, TransferRecord } from '../../server/src/types/transfer'
import modulesSchema from '../../server/src/components/site/modules.json'
import { customizationOf, customizeBodyOf } from '../../admin/src/utils/customize'
import { cleanupStrapi, setupStrapi } from './harness'
import {
  exportArchive,
  jsonOf,
  rewrite,
  tar,
  untar,
  type ContentFile,
  type Manifest,
} from './site-archive'
import { newThemeBehaviour, startThemeSite, type ThemeSite } from './theme-site'

// The guard of a site's theme pin and of `theme.installed` on every way a site is written besides the
// actions of the Themes page, whose own suite is themes.test.ts: the Content Manager, an admin API token,
// a clone, an import.

const PASSWORD = 'Password1234'
const SITE = SITE_UID as UID.ContentType
const MODULES = Object.keys(modulesSchema.attributes)
const CM = `/content-manager/collection-types/${SITE_UID}`
const PIN_FIELDS = ['theme.themeId', 'theme.themeVersion', 'theme.themeDigest']
const LOOK_FIELDS = [
  'theme.defaultMode',
  'theme.displayFont',
  'theme.accentOverrides.mode',
  'theme.accentOverrides.color',
]
const LIST_FIELDS = ['themeId', 'themeVersion', 'themeDigest'].map(
  (name) => `theme.installed.${name}`
)
/** What a role writes of a site besides its theme. */
const SITE_FIELDS = [
  'name',
  'slug',
  'defaultLocale',
  'isDefault',
  'author.name',
  'author.url',
  ...MODULES.map((name) => `modules.${name}`),
]
const EXPLORER = ['read', 'create', 'update'].map(
  (action) => `plugin::content-manager.explorer.${action}`
)

/** The body of a new site, or of a copy of one. */
const siteBody = (slug: string, theme?: unknown) => ({
  name: slug,
  slug,
  isDefault: false,
  defaultLocale: 'en',
  modules: Object.fromEntries(MODULES.map((name) => [name, false])),
  ...(theme === undefined ? {} : { theme }),
})

describe("the guard of a site's installed themes", () => {
  let strapi: Core.Strapi
  let base: string
  let frontend: ThemeSite
  let documentId = ''
  let superRole = 0
  let users = 0
  let admin = { id: 0, token: '' }
  let heldSave: Promise<void> | null = null
  let releaseSave = (): void => undefined
  let onSiteRead = (): void => undefined

  async function newUser(role: number): Promise<{ id: number; token: string }> {
    users += 1
    const email = `user-${users}@example.com`
    const { id } = (await strapi.service('admin::user').create({
      email,
      firstname: 'User',
      lastname: 'Test',
      password: PASSWORD,
      roles: [role],
      isActive: true,
    })) as { id: number }
    const response = await fetch(`${base}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: PASSWORD }),
    })
    return { id, token: ((await response.json()) as { data: { token: string } }).data.token }
  }

  /** A user whose role has those permissions; `fields` are the ones of a site it may write, and read. */
  async function userWith(actions: string[], fields: string[] = [], readable = fields) {
    const name = `role-${users}`
    const role = (await strapi.service('admin::role').create({ name, description: name })) as {
      id: number
    }
    for (const action of actions) {
      const isContent = action.startsWith('plugin::content-manager')
      await strapi.db.query('admin::permission').create({
        data: {
          action,
          subject: isContent ? SITE_UID : null,
          properties: isContent
            ? { fields: action.endsWith('.read') ? readable : fields, locales: ['en', 'es'] }
            : {},
          conditions: [],
          actionParameters: {},
          role: role.id,
        },
      })
    }
    return newUser(role.id)
  }

  const send = (token: string, path: string, method: string, body?: unknown) =>
    fetch(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })

  async function installedOf(site: string, locale?: string): Promise<ThemePin[]> {
    const row = (await strapi.db.query(SITE_UID).findOne({
      where: { documentId: site, ...(locale ? { locale } : {}) },
      populate: { theme: { populate: { installed: true } } },
    })) as { theme: { installed: ThemePin[] } | null } | null
    return (row?.theme?.installed ?? []).map(({ themeId, themeVersion, themeDigest }) => ({
      themeId,
      themeVersion,
      themeDigest,
    }))
  }

  const themeOf = async (site = documentId) =>
    (
      (await strapi.db.query(SITE_UID).findOne({
        where: { documentId: site },
        populate: { theme: { populate: { accentOverrides: true } } },
      })) as { theme: Record<string, unknown> | null }
    ).theme

  const pinOf = async (site = documentId) => pinFrom(await themeOf(site))

  const setTheme = (theme: Record<string, unknown> | null) =>
    strapi.documents(SITE).update({ documentId, data: { theme } as never })

  /** Copies the default site, whose mode is `dark`, and answers the installed themes of the copy. */
  async function copy(token: string, slug: string, theme?: unknown): Promise<ThemePin[]> {
    const clone = `${CM}/clone/${documentId}?locale=en`
    const response = await send(token, clone, 'POST', siteBody(slug, theme))
    expect(response.status, slug).toBe(200)
    const { data } = (await response.json()) as { data: { documentId: string } }
    expect((await themeOf(data.documentId))?.defaultMode, slug).toBe('dark')
    return installedOf(data.documentId)
  }

  const registryPin = (id: string): ThemePin => {
    const { version, digest } = frontend.themes.behaviour.catalogue.registry!.find(
      (theme) => theme.id === id
    )!.versions[0]!
    return { themeId: id, themeVersion: version, themeDigest: digest }
  }

  const log = async () =>
    (
      (await strapi.db.query(THEME_ACTIVATION_UID as UID.ContentType).findMany({
        orderBy: { id: 'asc' },
      })) as { action: string; pinBefore: ThemePin; pinAfter: ThemePin; adminUserId: number }[]
    ).map(({ action, pinBefore, pinAfter, adminUserId }) => [
      action,
      pinBefore.themeId ?? pinAfter.themeId,
      adminUserId,
    ])

  /** Imports an archive over the default site, outside a request, as `micelio import` does. */
  async function importSite(files: Map<string, Buffer>): Promise<unknown> {
    const report = (await strapi
      .plugin('micelio')
      .service('siteExport')
      .import(Readable.from([tar(files)]), { into: 'default', existing: 'update' })) as {
      types: Record<string, unknown>
    }
    return report.types.site
  }

  /**
   * Holds the next save of the site until `requests` requests read it twice: before they asked the frontend
   * and after it answered, when a change that took no turn would go on with what it read.
   */
  function holdFirstSave(requests: number): void {
    let reads = 0
    heldSave = new Promise((resolve) => {
      releaseSave = resolve
    })
    onSiteRead = () => {
      reads += 1
      if (reads === requests * 2) releaseSave()
    }
  }

  /** Holds the next status the frontend is asked for: `asked` once it was, until `answer` is called. */
  function holdStatus(): { asked: Promise<void>; answer: () => void } {
    const { behaviour } = frontend.themes
    let isAsked = (): void => undefined
    let answer = (): void => undefined
    const asked = new Promise<void>((resolve) => {
      isAsked = resolve
    })
    const answered = new Promise<void>((resolve) => {
      answer = resolve
    })
    behaviour.readInstalled = async () => {
      behaviour.readInstalled = async () => []
      isAsked()
      await answered
      return []
    }
    return { asked, answer }
  }

  beforeAll(async () => {
    strapi = await setupStrapi()
    base = `http://127.0.0.1:${(strapi.server.httpServer.address() as AddressInfo).port}`
    frontend = await startThemeSite(newThemeBehaviour())
    strapi.db.lifecycles.subscribe({ models: [SITE_UID], afterFindMany: () => onSiteRead() })
    strapi.documents.use(async (context, next) => {
      if (heldSave && context.uid === SITE && context.action === 'update') {
        const held = heldSave
        heldSave = null
        await held
      }
      return next()
    })
    await strapi.plugin('i18n').service('locales').create({ code: 'es', name: 'Spanish (es)' })
    documentId = (await strapi.documents(SITE).findFirst({}))!.documentId
    await strapi.documents(SITE).update({ documentId, data: { url: frontend.origin } as never })
    superRole = (
      (await strapi.db.query('admin::role').findOne({ where: { code: 'strapi-super-admin' } })) as {
        id: number
      }
    ).id
  })

  beforeEach(async () => {
    // The routes allow a few changes a minute per admin user: a test starts with a new one.
    admin = await newUser(superRole)
    // A test that failed may have left a save held, which would hold the next one's.
    releaseSave()
    heldSave = null
    onSiteRead = () => undefined
    frontend.themes.behaviour.readInstalled = async () => []
    await setTheme(null)
    await strapi.db.query(THEME_ACTIVATION_UID as UID.ContentType).deleteMany({})
  })

  afterAll(async () => {
    await frontend?.close()
    await cleanupStrapi()
  })

  it('refuses an admin API token with the themes permission, on the actions and on a save of the site', async () => {
    const sendero = registryPin('sendero')
    const permission = (action: string, fields?: string[]) => ({
      action,
      subject: fields ? SITE_UID : null,
      properties: fields ? { fields, locales: ['en'] } : {},
      conditions: [],
    })
    const created = await send(admin.token, '/admin/admin-tokens', 'POST', {
      name: 'theme-token',
      lifespan: null,
      adminPermissions: [
        permission(THEMES_MANAGE_PERMISSION),
        ...['read', 'update'].map((action) =>
          permission(`plugin::content-manager.explorer.${action}`, [
            'theme.defaultMode',
            'theme.installed.themeId',
            'theme.installed.themeVersion',
            'theme.installed.themeDigest',
          ])
        ),
      ],
    })
    expect(created.status).toBe(201)
    const token = ((await created.json()) as { data: { accessKey: string } }).data.accessKey
    // The token is good: it reads the themes with that permission.
    expect((await send(token, '/micelio/themes', 'GET')).status).toBe(200)
    for (const action of ['add', 'remove', 'install-and-activate']) {
      const refused = await send(token, `/micelio/themes/${action}`, 'POST', {
        id: 'sendero',
        version: '2.1.0',
      })
      expect(refused.status, action).toBe(403)
      expect(await refused.json()).toMatchObject({ code: 'themesForbidden' })
    }
    const path = `${CM}/${documentId}?locale=en`
    expect((await send(token, path, 'PUT', { theme: { defaultMode: 'dark' } })).status).toBe(200)
    const save = await send(token, path, 'PUT', { theme: { installed: [sendero] } })
    expect(save.status).toBe(403)
    expect(await save.json()).toMatchObject({ error: { details: { code: 'themesForbidden' } } })
    expect(await installedOf(documentId)).toEqual([])
    expect(await log()).toEqual([])
  })

  it('holds a Content Manager save by a Super Admin to the rules of the list, and records it', async () => {
    const sendero = registryPin('sendero')
    const starter = registryPin('starter')
    const save = (theme: unknown) =>
      send(admin.token, `${CM}/${documentId}?locale=en`, 'PUT', { theme })
    expect((await save({ ...sendero, installed: [sendero] })).status).toBe(200)
    expect(await installedOf(documentId)).toEqual([sendero])
    expect(await log()).toEqual([['add', 'sendero', admin.id]])

    const mosaico = registryPin('mosaico')
    for (const [installed, code] of [
      [[sendero, mosaico], 'themeRebuildRequired'],
      [[sendero, { ...starter, themeDigest: `sha256:${'f'.repeat(64)}` }], 'themeUnknown'],
      [[sendero, sendero], 'themeRequestInvalid'],
      [[starter], 'themeActive'],
    ] as const) {
      const refused = await save({ ...sendero, installed })
      expect(refused.status, code).toBe(400)
      expect(await refused.json()).toMatchObject({ error: { details: { code } } })
      expect(await installedOf(documentId)).toEqual([sendero])
    }
    expect(await log()).toHaveLength(1)

    expect((await save({ ...sendero, installed: [starter, sendero] })).status).toBe(200)
    // The order alone is no change, and a save of another field is none either.
    expect((await save({ ...sendero, installed: [sendero, starter] })).status).toBe(200)
    expect((await save({ themeId: 'bogota', installed: [sendero, starter] })).status).toBe(200)
    expect((await save({ themeId: 'bogota', installed: [starter] })).status).toBe(200)
    expect(await installedOf(documentId)).toEqual([starter])
    expect(await log()).toEqual([
      ['add', 'sendero', admin.id],
      ['add', 'starter', admin.id],
      ['remove', 'sendero', admin.id],
    ])
  })

  it('refuses a new site and a copy of a site with installed themes to a role without the permission', async () => {
    const sendero = registryPin('sendero')
    await setTheme({ installed: [sendero] })
    const fields = [
      'name',
      'slug',
      'defaultLocale',
      'isDefault',
      'author.name',
      'author.url',
      ...MODULES.map((name) => `modules.${name}`),
      'theme.defaultMode',
      'theme.installed.themeId',
      'theme.installed.themeVersion',
      'theme.installed.themeDigest',
    ]
    const explorer = ['read', 'create', 'update'].map(
      (action) => `plugin::content-manager.explorer.${action}`
    )
    const editor = await userWith(explorer, fields)
    const site = (slug: string, theme?: unknown) => ({
      name: slug,
      slug,
      isDefault: false,
      defaultLocale: 'en',
      modules: Object.fromEntries(MODULES.map((name) => [name, false])),
      ...(theme === undefined ? {} : { theme }),
    })
    const count = () => strapi.db.query(SITE_UID).count()
    const before = await count()
    const refusedCreate = await send(
      editor.token,
      `${CM}?locale=en`,
      'POST',
      site('with-list', { installed: [sendero] })
    )
    expect(refusedCreate.status).toBe(403)
    const clone = `${CM}/clone/${documentId}?locale=en`
    for (const theme of [undefined, { defaultMode: 'dark' }, { installed: [sendero] }]) {
      const refused = await send(editor.token, clone, 'POST', site('copy', theme))
      expect(refused.status, JSON.stringify(theme)).toBe(403)
      expect(await refused.json()).toMatchObject({
        error: { details: { code: 'themesForbidden' } },
      })
    }
    expect(await count()).toBe(before)
    // Without the list both are the role's to make.
    const plain = await send(editor.token, `${CM}?locale=en`, 'POST', site('plain'))
    expect(plain.status).toBe(201)
    const bare = await send(editor.token, clone, 'POST', site('bare', { installed: [] }))
    expect(bare.status).toBe(200)

    // A Super Admin copies the list with the site, and the copy's log says so.
    await strapi.db.query(THEME_ACTIVATION_UID as UID.ContentType).deleteMany({})
    const copied = await send(admin.token, clone, 'POST', site('copied'))
    expect(copied.status).toBe(200)
    const { data } = (await copied.json()) as { data: { documentId: string } }
    expect(await installedOf(data.documentId)).toEqual([sendero])
    expect(await log()).toEqual([['add', 'sendero', admin.id]])
    // A site with no frontend yet has no index to check a theme against.
    const early = await send(
      admin.token,
      `${CM}?locale=en`,
      'POST',
      site('early', { installed: [sendero] })
    )
    expect(early.status).toBe(400)
    expect(await early.json()).toMatchObject({
      error: { details: { code: 'themeIndexUnavailable' } },
    })
  })

  it('loses no change when several themes are added at once', async () => {
    const { registry } = frontend.themes.behaviour.catalogue
    const version = registry!.find(({ id }) => id === 'sendero')!.versions[0]!
    const extra = Array.from({ length: 6 }, (_, position) => ({
      id: `demo-${position}`,
      versions: [{ ...version, digest: `sha256:${String(position).repeat(64)}` }],
    }))
    registry!.push(...extra)
    try {
      // The index is kept first, so that no request waits for another's write of it.
      expect((await send(admin.token, '/micelio/themes', 'GET')).status).toBe(200)
      holdFirstSave(extra.length)
      const responses = await Promise.all(
        extra.map(({ id }) =>
          send(admin.token, '/micelio/themes/add', 'POST', { id, version: version.version })
        )
      )
      expect(responses.map(({ status }) => status)).toEqual(extra.map(() => 200))
      const installed = await installedOf(documentId)
      expect(installed.map(({ themeId }) => themeId).sort()).toEqual(extra.map(({ id }) => id))
      expect((await log()).map(([action]) => action)).toEqual(extra.map(() => 'add'))
    } finally {
      registry!.splice(-extra.length)
    }
  })

  it('records each of several activations at once with the pin it replaced', async () => {
    const asked = ['starter', 'bogota', 'sendero', 'starter', 'bogota'].map((id) =>
      id === 'sendero' ? { id, version: '2.1.0' } : { id }
    )
    holdFirstSave(asked.length)
    const responses = await Promise.all(
      asked.map((body) => send(admin.token, '/micelio/themes/activate', 'POST', body))
    )
    expect(responses.map(({ status }) => status)).toEqual(asked.map(() => 200))
    const rows = (await strapi.db.query(THEME_ACTIVATION_UID as UID.ContentType).findMany({
      orderBy: { id: 'asc' },
    })) as { pinBefore: ThemePin; pinAfter: ThemePin }[]
    expect(rows).toHaveLength(asked.length)
    expect(rows.map(({ pinBefore }) => pinBefore)).toEqual([
      EMPTY_PIN,
      ...rows.slice(0, -1).map(({ pinAfter }) => pinAfter),
    ])
  })

  it('activates and reverts from the site as it is once the frontend answered, not as it was before', async () => {
    const themeOf = async () =>
      (
        (await strapi.documents(SITE).findOne({ documentId, populate: ['theme'] })) as unknown as {
          theme: { themeId: string | null; defaultMode: string | null }
        }
      ).theme
    const change = (action: string, body: object = {}) =>
      send(admin.token, `/micelio/themes/${action}`, 'POST', body)

    const activation = holdStatus()
    const activated = change('activate', { id: 'starter' })
    await activation.asked
    await setTheme({ themeId: 'bogota', defaultMode: 'dark' })
    activation.answer()
    expect(await (await activated).json()).toMatchObject({
      data: { before: { themeId: 'bogota' }, after: { themeId: 'starter' } },
    })
    expect(await themeOf()).toMatchObject({ themeId: 'starter', defaultMode: 'dark' })

    // Another activation while the revert waits: what it replaced is the target now.
    const reversion = holdStatus()
    const reverted = change('revert')
    await reversion.asked
    expect((await change('activate', { id: 'sendero', version: '2.1.0' })).status).toBe(200)
    reversion.answer()
    expect(await (await reverted).json()).toMatchObject({
      data: { before: { themeId: 'sendero' }, after: { themeId: 'starter' } },
    })

    // A change by hand while it waits: there is no activation to revert any more.
    expect((await change('activate', { id: 'bogota' })).status).toBe(200)
    const late = holdStatus()
    const refused = change('revert')
    await late.asked
    await setTheme({ themeId: 'sendero' })
    late.answer()
    expect((await refused).status).toBe(409)
    expect((await themeOf()).themeId).toBe('sendero')
  })

  it('leaves a theme that is not an object to the validation of Strapi, and keeps the list', async () => {
    const sendero = registryPin('sendero')
    await setTheme({ installed: [sendero] })
    for (const theme of ['starter', 7, true, [{ installed: [] }]]) {
      const refused = await send(admin.token, `${CM}/${documentId}?locale=en`, 'PUT', { theme })
      expect(refused.status, JSON.stringify(theme)).toBe(400)
      expect(await refused.json()).toMatchObject({ error: { name: 'ValidationError' } })
    }
    expect(await installedOf(documentId)).toEqual([sendero])
  })

  it('answers 429 with Retry-After to the eleventh change of the list of an admin user in a minute, and writes nothing', async () => {
    const change = (action: string) =>
      send(admin.token, `/micelio/themes/${action}`, 'POST', { id: 'sendero', version: '2.1.0' })
    for (let round = 0; round < 5; round += 1) {
      expect((await change('add')).status).toBe(200)
      expect((await change('remove')).status).toBe(200)
    }
    for (const action of ['add', 'remove', 'install-and-activate']) {
      const refused = await change(action)
      expect(refused.status, action).toBe(429)
      expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0)
      expect(await refused.json()).toMatchObject({ code: 'themeChangeLimited' })
    }
    expect(await log()).toHaveLength(10)
    expect(await installedOf(documentId)).toEqual([])
    // Activating has a count of its own.
    const activated = await send(admin.token, '/micelio/themes/activate', 'POST', { id: 'starter' })
    expect(activated.status).toBe(200)
  })

  it('exports the list with the site, without the ids of this database, and imports it only for who may change it', async () => {
    const sendero = registryPin('sendero')
    const starter = registryPin('starter')
    // A theme this registry does not list: an import restores it all the same.
    const lienzo = { ...sendero, themeId: 'lienzo' }
    await setTheme({ themeId: 'bogota', installed: [sendero, lienzo] })
    const files = untar(await exportArchive(strapi))
    const site = jsonOf<ContentFile>(files, 'content/site.json').documents[0]!.versions[0]!
    expect(site.data.theme).toMatchObject({
      themeId: 'bogota',
      installed: [sendero, lienzo],
    })
    expect((site.data.theme as { installed: object[] }).installed.map(Object.keys)).toEqual([
      ['themeId', 'themeVersion', 'themeDigest'],
      ['themeId', 'themeVersion', 'themeDigest'],
    ])
    const without = new Map(files)
    rewrite<ContentFile>(without, 'content/site.json', (content) => {
      content.documents[0]!.versions[0]!.data.theme = null
      return content
    })

    async function importAs(token: string, archive: Map<string, Buffer>) {
      const form = new FormData()
      form.append('file', new Blob([tar(archive)]), 'site.micelio.tar.gz')
      form.append('site', 'default')
      form.append('existing', 'update')
      const staged = await fetch(`${base}/micelio/imports/dry-run`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      })
      expect(staged.status).toBe(200)
      const { id } = ((await staged.json()) as { data: TransferRecord }).data
      const applied = await send(token, `/micelio/imports/${id}/apply`, 'POST', {
        existing: 'update',
      })
      expect(applied.status).toBe(200)
      const { details } = ((await applied.json()) as { data: TransferRecord }).data
      return (details as ImportDetails).report!.types.site
    }

    // The target has another list: a role that may import, not change themes, leaves it.
    await setTheme({ themeId: 'starter', installed: [starter] })
    await strapi.db.query(THEME_ACTIVATION_UID as UID.ContentType).deleteMany({})
    const operator = await userWith(['plugin::micelio.transfer'])
    expect(await importAs(operator.token, files)).toMatchObject({ replaced: 1 })
    expect(await installedOf(documentId)).toEqual([starter])
    expect(await pinOf()).toEqual({ ...EMPTY_PIN, themeId: 'starter' })
    // With the pin and the list kept, the site is what that import left: nothing to write.
    expect(await importAs(operator.token, without)).toMatchObject({ replaced: 0, skipped: 1 })
    expect(await installedOf(documentId)).toEqual([starter])
    expect(await pinOf()).toEqual({ ...EMPTY_PIN, themeId: 'starter' })
    expect(await log()).toEqual([])

    // A restore: a Super Admin gets the archive's list without a frontend to check it against.
    frontend.themes.behaviour.isDown = true
    try {
      expect(await importAs(admin.token, files)).toMatchObject({ replaced: 1 })
    } finally {
      frontend.themes.behaviour.isDown = false
    }
    expect(await installedOf(documentId)).toEqual([sendero, lienzo])
    expect(await log()).toEqual([
      ['remove', 'starter', admin.id],
      ['add', 'sendero', admin.id],
      ['add', 'lienzo', admin.id],
    ])
  })

  it('leaves the list to an archive of format 1.3, which names none, and writes nothing the second time', async () => {
    await setTheme({ themeId: 'bogota', installed: [registryPin('sendero')] })
    const files = untar(await exportArchive(strapi))
    rewrite<Manifest>(files, 'manifest.json', (manifest) => ({ ...manifest, formatVersion: '1.3' }))
    rewrite<ContentFile>(files, 'content/site.json', (content) => {
      delete (content.documents[0]!.versions[0]!.data.theme as { installed?: unknown }).installed
      return content
    })
    for (const installed of [[registryPin('starter')], []]) {
      await setTheme({ themeId: 'starter', installed })
      expect(await importSite(files)).toMatchObject({ replaced: 1, skipped: 0 })
      expect(await installedOf(documentId)).toEqual(installed)
      expect(await importSite(files)).toMatchObject({ replaced: 0, skipped: 1 })
    }
  })

  it('keeps the list and the pin alone when the archive has no theme settings and the caller may not change it, and writes nothing the second time', async () => {
    await setTheme(null)
    const files = untar(await exportArchive(strapi))
    const { data } = jsonOf<ContentFile>(files, 'content/site.json').documents[0]!.versions[0]!
    expect(data.theme).toBeNull()
    const starter = registryPin('starter')
    await setTheme({
      themeId: 'starter',
      defaultMode: 'dark',
      accentOverrides: [{ mode: 'dark', color: '#ff0000' }],
      installed: [starter],
    })
    // A request whose caller has no permission on the themes.
    const importAsOperator = () =>
      strapi.requestContext.run(
        { state: {}, request: { headers: {} } } as never,
        () => importSite(files) as Promise<void>
      )
    expect(await importAsOperator()).toMatchObject({ replaced: 1, skipped: 0 })
    expect(await installedOf(documentId)).toEqual([starter])
    expect(
      await strapi.documents(SITE).findOne({
        documentId,
        populate: { theme: { populate: { accentOverrides: true } } } as never,
      })
    ).toMatchObject({ theme: { themeId: 'starter', defaultMode: null, accentOverrides: [] } })
    expect(await importAsOperator()).toMatchObject({ replaced: 0, skipped: 1 })
  })

  it('holds the pin to the rule of the installed themes on create, update and clone', async () => {
    const sendero = registryPin('sendero')
    const starter = registryPin('starter')
    await setTheme({ ...sendero, defaultMode: 'light' })
    const fields = [...SITE_FIELDS, ...PIN_FIELDS, ...LOOK_FIELDS]
    // Who may write every field of a site: what stops the write is the pin, not the role.
    const editor = await userWith(EXPLORER, fields)
    const created = await send(admin.token, '/admin/admin-tokens', 'POST', {
      name: 'pin-token',
      lifespan: null,
      adminPermissions: [
        { action: THEMES_MANAGE_PERMISSION, subject: null, properties: {}, conditions: [] },
        ...EXPLORER.map((action) => ({
          action,
          subject: SITE_UID,
          properties: { fields, locales: ['en'] },
          conditions: [],
        })),
      ],
    })
    expect(created.status).toBe(201)
    const token = ((await created.json()) as { data: { accessKey: string } }).data.accessKey

    const update = `${CM}/${documentId}?locale=en`
    const create = `${CM}?locale=en`
    const clone = `${CM}/clone/${documentId}?locale=en`
    const stored = async () => ({
      count: await strapi.db.query(SITE_UID).count(),
      name: (await strapi.documents(SITE).findOne({ documentId }))!.name,
      theme: await themeOf(),
      log: await log(),
    })
    const before = await stored()
    for (const [caller, key] of [
      ['a role without the permission', editor.token],
      ['an admin API token with it', token],
    ] as const) {
      for (const [path, method, body] of [
        [update, 'PUT', { name: 'Changed', theme: starter }],
        [update, 'PUT', { name: 'Changed', theme: { themeId: 'bogota' } }],
        [update, 'PUT', { name: 'Changed', theme: { themeVersion: '2.2.0' } }],
        [update, 'PUT', { name: 'Changed', theme: { ...sendero, themeDigest: 'sha256:0' } }],
        [update, 'PUT', { name: 'Changed', theme: { ...EMPTY_PIN, defaultMode: 'dark' } }],
        [update, 'PUT', { name: 'Changed', theme: null }],
        [create, 'POST', siteBody('new', sendero)],
        [create, 'POST', siteBody('new', { themeId: 'bogota' })],
        // A value that is no text is a change too, not an empty field.
        [create, 'POST', siteBody('new', { themeId: 7 })],
        // A copy brings the pin of its source unless it says otherwise.
        [clone, 'POST', siteBody('copy')],
        [clone, 'POST', siteBody('copy', { defaultMode: 'dark' })],
        [clone, 'POST', siteBody('copy', starter)],
      ] as const) {
        const refused = await send(key, path, method, body)
        const what = `${caller}, ${method} ${path} ${JSON.stringify(body.theme)}`
        expect(refused.status, what).toBe(403)
        expect(await refused.json(), what).toMatchObject({
          error: { details: { code: 'themesForbidden' } },
        })
      }
    }
    expect(await stored()).toEqual(before)

    // Without a pin, a new site and a copy are the role's to make.
    const documentOf = async (response: Response) =>
      ((await response.json()) as { data: { documentId: string } }).data.documentId
    const plain = await send(
      editor.token,
      create,
      'POST',
      siteBody('pin-none', { defaultMode: 'dark' })
    )
    expect(plain.status).toBe(201)
    expect(await themeOf(await documentOf(plain))).toMatchObject({
      ...EMPTY_PIN,
      defaultMode: 'dark',
    })
    const bare = await send(editor.token, clone, 'POST', siteBody('pin-bare', EMPTY_PIN))
    expect(bare.status).toBe(200)
    expect(await pinOf(await documentOf(bare))).toEqual(EMPTY_PIN)

    // A Super Admin, and a role that was given the permission, change the pin in each of the three ways.
    const keeper = await userWith([...EXPLORER, THEMES_MANAGE_PERMISSION], fields)
    for (const [caller, key] of [
      ['admin', admin.token],
      ['keeper', keeper.token],
    ] as const) {
      await setTheme({ ...sendero, defaultMode: 'light' })
      const made = await send(key, create, 'POST', siteBody(`pin-new-${caller}`, starter))
      expect(made.status, caller).toBe(201)
      expect(await pinOf(await documentOf(made))).toEqual(starter)
      const copied = await send(key, clone, 'POST', siteBody(`pin-copy-${caller}`))
      expect(copied.status, caller).toBe(200)
      expect(await pinOf(await documentOf(copied))).toEqual(sendero)
      expect((await send(key, update, 'PUT', { theme: starter })).status, caller).toBe(200)
      expect(await pinOf()).toEqual(starter)
      expect((await send(key, update, 'PUT', { theme: null })).status, caller).toBe(200)
      expect(await pinOf()).toEqual(EMPTY_PIN)
    }
  })

  it('stores in a copy of a site the list of installed themes that the rule was checked against', async () => {
    const sendero = registryPin('sendero')
    const starter = registryPin('starter')
    await setTheme({ defaultMode: 'dark', installed: [sendero, starter] })
    await strapi.db.query(THEME_ACTIVATION_UID as UID.ContentType).deleteMany({})
    // Without the themes permission, a copy has no list.
    const editor = await userWith(EXPLORER, [...SITE_FIELDS, ...LOOK_FIELDS, ...LIST_FIELDS])
    expect(await copy(editor.token, 'list-empty', { installed: [] })).toEqual([])
    const looks = await userWith(EXPLORER, [...SITE_FIELDS, ...LOOK_FIELDS])
    expect(await copy(looks.token, 'list-not-writable')).toEqual([])
    expect(await log()).toEqual([])

    // With it, the copy has the list sent, and the log says so.
    expect(await copy(admin.token, 'list-none', { installed: [] })).toEqual([])
    expect(await log()).toEqual([])
    expect(await copy(admin.token, 'list-shorter', { installed: [starter] })).toEqual([starter])
    expect(await log()).toEqual([['add', 'starter', admin.id]])
    // The source keeps its own.
    expect(await installedOf(documentId)).toEqual([sendero, starter])
  })

  it('copies no installed theme from a value that is no list, whatever the source has', async () => {
    const starter = registryPin('starter')
    const editor = await userWith(EXPLORER, [...SITE_FIELDS, ...LOOK_FIELDS, ...LIST_FIELDS])
    await setTheme({ defaultMode: 'dark', installed: [] })
    await strapi.db.query(THEME_ACTIVATION_UID as UID.ContentType).deleteMany({})
    for (const [slug, installed] of [
      ['list-object', { 0: starter }],
      ['list-object-length', { 0: starter, length: 1 }],
    ] as const) {
      expect(await copy(editor.token, slug, { installed }), slug).toEqual([])
      expect(await copy(admin.token, `${slug}-admin`, { installed }), slug).toEqual([])
    }
    expect(await log()).toEqual([])
    expect(await copy(admin.token, 'list-first', { installed: [starter] })).toEqual([starter])
    await setTheme(null)
    const look = { defaultMode: 'dark' }
    expect(await copy(editor.token, 'theme-none', { ...look, installed: { 0: starter } })).toEqual(
      []
    )
    expect(await copy(admin.token, 'theme-first', { ...look, installed: [starter] })).toEqual([
      starter,
    ])
    expect(await log()).toEqual([
      ['add', 'starter', admin.id],
      ['add', 'starter', admin.id],
    ])
  })

  it('holds a create that adds a locale to a site to the theme of that site', async () => {
    const sendero = registryPin('sendero')
    const starter = registryPin('starter')
    const theme = {
      ...sendero,
      defaultMode: 'dark',
      accentOverrides: [{ mode: 'dark', color: '#112233' }],
      installed: [starter],
    }
    const newSite = async (slug: string) => {
      const { documentId: made } = await strapi
        .documents(SITE)
        .create({ locale: 'en', data: siteBody(slug, theme) as never })
      await strapi.db.query(THEME_ACTIVATION_UID as UID.ContentType).deleteMany({})
      return made
    }
    const themesOf = async (id: string) =>
      (
        (await strapi.db.query(SITE_UID).findMany({
          where: { documentId: id },
          populate: { theme: { populate: { accentOverrides: true, installed: true } } },
          orderBy: { locale: 'asc' },
        })) as { locale: string; theme: object | null }[]
      ).map((row) => [row.locale, row.theme])
    const addLocale = (token: string, id: string, slug: string, sent?: unknown) =>
      send(token, `${CM}?locale=es`, 'POST', {
        ...siteBody(slug, sent),
        documentId: id,
        locale: 'es',
      })
    const editor = await userWith(EXPLORER, [
      ...SITE_FIELDS,
      ...PIN_FIELDS,
      ...LOOK_FIELDS,
      ...LIST_FIELDS,
    ])

    // What the role may not change stays in every locale, with a theme that does not name it and with none.
    for (const [slug, sent, expected] of [
      ['locale-none', undefined, theme],
      ['locale-look', { defaultMode: 'light' }, { ...sendero, defaultMode: 'light' }],
    ] as const) {
      const id = await newSite(slug)
      expect((await addLocale(editor.token, id, slug, sent)).status, slug).toBe(201)
      const kept = expect.objectContaining({
        ...expected,
        accentOverrides:
          expected === theme ? [expect.objectContaining(theme.accentOverrides[0]!)] : [],
        installed: [expect.objectContaining(starter)],
      }) as unknown
      expect(await themesOf(id), slug).toEqual([
        ['en', kept],
        ['es', kept],
      ])
      expect(await log(), slug).toEqual([])
    }

    const id = await newSite('locale-refused')
    const before = await themesOf(id)
    for (const sent of [null, { ...EMPTY_PIN }, { themeId: 'bogota' }, { installed: [] }]) {
      const refused = await addLocale(editor.token, id, 'locale-refused', sent)
      expect(refused.status, JSON.stringify(sent)).toBe(403)
      expect(await refused.json()).toMatchObject({
        error: { details: { code: 'themesForbidden' } },
      })
    }
    expect(await themesOf(id)).toEqual(before)
    expect(await log()).toEqual([])

    // With the themes permission it is a change of the site's theme, and the log says so.
    const changed = await addLocale(admin.token, id, 'locale-refused', { installed: [] })
    expect(changed.status).toBe(201)
    expect(await installedOf(id, 'en')).toEqual([])
    expect(await installedOf(id, 'es')).toEqual([])
    expect(await log()).toEqual([['remove', 'starter', admin.id]])
  })

  it('keeps the pin when a role without the themes permission saves the other fields of the theme', async () => {
    const sendero = registryPin('sendero')
    const starter = registryPin('starter')
    const path = `${CM}/${documentId}?locale=en`
    // The role may write the pin's fields, one of them, or none: Strapi removes from the body what it may not.
    for (const pinFields of [PIN_FIELDS, PIN_FIELDS.slice(0, 1), []]) {
      await setTheme({ ...sendero, installed: [starter] })
      const role = `may write [${pinFields.join()}]`
      const editor = await userWith(
        EXPLORER,
        [...pinFields, ...LOOK_FIELDS],
        [...PIN_FIELDS, ...LOOK_FIELDS]
      )

      // The body of the Customize page, with the pin as it was read.
      const { data } = (await (await send(editor.token, path, 'GET')).json()) as {
        data: Record<string, unknown>
      }
      const values = customizationOf(data)
      expect(values.pin, role).toEqual(sendero)
      const { theme } = customizeBodyOf({
        ...values,
        accents: { dark: '#112233' },
        displayFont: 'fraunces',
        defaultMode: 'dark',
      })
      expect((await send(editor.token, path, 'PUT', { theme })).status, role).toBe(200)
      expect(await themeOf(), role).toMatchObject({
        ...sendero,
        defaultMode: 'dark',
        displayFont: 'fraunces',
        accentOverrides: [{ mode: 'dark', color: '#112233' }],
      })

      // And without the pin.
      const bare = { defaultMode: 'light', displayFont: null, accentOverrides: [] }
      expect((await send(editor.token, path, 'PUT', { theme: bare })).status, role).toBe(200)
      expect(await themeOf(), role).toMatchObject({ ...sendero, ...bare })
      expect(await installedOf(documentId), role).toEqual([starter])
    }
    expect((await log()).filter(([action]) => action !== 'add')).toEqual([])
  })

  it('imports the pin of an archive only for who may change the theme, and writes nothing the second time', async () => {
    const sendero = registryPin('sendero')
    const starter = registryPin('starter')
    await setTheme({ ...starter, defaultMode: 'dark' })
    const withPin = untar(await exportArchive(strapi))
    const withoutTheme = new Map(withPin)
    rewrite<ContentFile>(withoutTheme, 'content/site.json', (content) => {
      content.documents[0]!.versions[0]!.data.theme = null
      return content
    })

    /** Imports over the default site through the page's routes: what the dry run counts and the import did. */
    async function importBy(token: string, archive: Map<string, Buffer>) {
      const form = new FormData()
      form.append('file', new Blob([tar(archive)]), 'site.micelio.tar.gz')
      form.append('site', 'default')
      form.append('existing', 'update')
      const staged = await fetch(`${base}/micelio/imports/dry-run`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      })
      expect(staged.status).toBe(200)
      const dryRun = ((await staged.json()) as { data: TransferRecord }).data
      const applied = await send(token, `/micelio/imports/${dryRun.id}/apply`, 'POST', {
        existing: 'update',
      })
      expect(applied.status).toBe(200)
      const { details } = ((await applied.json()) as { data: TransferRecord }).data
      const counted = (dryRun.details as ImportDetails).preview!.types.site!
      const { replaced, skipped } = (details as ImportDetails).report!.types.site!
      return { counted: [counted.update, counted.skip], done: [replaced, skipped] }
    }
    const written = { counted: [1, 0], done: [1, 0] }
    const nothing = { counted: [0, 1], done: [0, 1] }

    const operator = await userWith(['plugin::micelio.transfer'])
    for (const [archive, defaultMode] of [
      [withPin, 'dark'],
      [withoutTheme, null],
    ] as const) {
      // With an empty list, so that the pin alone is what is kept.
      await setTheme({ ...sendero, defaultMode: 'light' })
      expect(await importBy(operator.token, archive)).toEqual(written)
      expect(await themeOf()).toMatchObject({ ...sendero, defaultMode })
      expect(await importBy(operator.token, archive)).toEqual(nothing)
      expect(await pinOf()).toEqual(sendero)
    }
    // A target with no theme settings gets the archive's, without the pin.
    await setTheme(null)
    expect(await importBy(operator.token, withPin)).toEqual(written)
    expect(await themeOf()).toMatchObject({ ...EMPTY_PIN, defaultMode: 'dark' })
    expect(await importBy(operator.token, withPin)).toEqual(nothing)

    // A Super Admin restores it.
    expect(await importBy(admin.token, withPin)).toEqual(written)
    expect(await pinOf()).toEqual(starter)
    expect(await importBy(admin.token, withPin)).toEqual(nothing)

    // A site the import creates gets no pin from a caller who may not change the theme. The page imports over
    // a site that exists, so this is the service in such a caller's request.
    const asNew = new Map(withPin)
    rewrite<Manifest>(asNew, 'manifest.json', (manifest) => ({
      ...manifest,
      site: { documentId: 'importednewsite0000000000', slug: 'imported' },
    }))
    rewrite<ContentFile>(asNew, 'content/site.json', (content) => {
      const [document] = content.documents
      document!.documentId = 'importednewsite0000000000'
      Object.assign(document!.versions[0]!.data, { slug: 'imported', hosts: [] })
      return content
    })
    const importNew = () =>
      strapi.requestContext.run({ state: {}, request: { headers: {} } } as never, async () => {
        const report = (await strapi
          .plugin('micelio')
          .service('siteExport')
          .import(Readable.from([tar(asNew)]), {})) as { types: Record<string, unknown> }
        return report.types.site as never
      })
    expect(await importNew()).toMatchObject({ created: 1 })
    expect(await themeOf('importednewsite0000000000')).toMatchObject({
      ...EMPTY_PIN,
      defaultMode: 'dark',
    })
    expect(await importNew()).toMatchObject({ created: 0, replaced: 0, skipped: 1 })
    expect(await log()).toEqual([])
  })

  // Last: the default site keeps the row of the other locale.
  it('keeps the list in every locale of the site when a save of another locale names none', async () => {
    const sendero = registryPin('sendero')
    await setTheme({ installed: [sendero] })
    await strapi.documents(SITE).update({
      documentId,
      locale: 'es',
      data: { name: 'Sitio', theme: { defaultMode: 'dark' } } as never,
    })
    expect(await installedOf(documentId, 'es')).toEqual([sendero])
    expect(await installedOf(documentId, 'en')).toEqual([sendero])
  })
})
