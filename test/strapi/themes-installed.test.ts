import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import type { Core, UID } from '@strapi/strapi'
import { SITE_UID } from '../../server/src/constants/site'
import { THEME_ACTIVATION_UID, THEMES_MANAGE_PERMISSION } from '../../server/src/constants/themes'
import { EMPTY_PIN } from '../../server/src/themes/rules'
import type { ThemePin } from '../../server/src/types/themes'
import type { ImportDetails, TransferRecord } from '../../server/src/types/transfer'
import modulesSchema from '../../server/src/components/site/modules.json'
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

// The guard of `theme.installed` on every way a site is written besides the actions of the Themes page,
// whose own suite is themes.test.ts: the Content Manager, an admin API token, a clone, an import.

const PASSWORD = 'Password1234'
const SITE = SITE_UID as UID.ContentType
const MODULES = Object.keys(modulesSchema.attributes)
const CM = `/content-manager/collection-types/${SITE_UID}`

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

  /** A user whose role has those permissions; `fields` are the ones of a site it may write. */
  async function userWith(actions: string[], fields: string[] = []) {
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
          properties: isContent ? { fields, locales: ['en'] } : {},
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

  const setTheme = (theme: Record<string, unknown> | null) =>
    strapi.documents(SITE).update({ documentId, data: { theme } as never })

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
    expect(await importAs(operator.token, without)).toMatchObject({ replaced: 1 })
    expect(await installedOf(documentId)).toEqual([starter])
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

  it('keeps the list alone when the archive has no theme settings and the caller may not change it, and writes nothing the second time', async () => {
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
    ).toMatchObject({ theme: { themeId: null, defaultMode: null, accentOverrides: [] } })
    expect(await importAsOperator()).toMatchObject({ replaced: 0, skipped: 1 })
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
