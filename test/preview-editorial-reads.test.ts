// What the preview, the editorial states and the budget read of Strapi is checked: a shape the code
// cannot use is refused, naming the source and the path and never a value, and every NULL the code
// tolerates stays accepted.
import type { Core } from '@strapi/strapi'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { PREVIEW_CREDENTIAL_UID } from '../server/src/constants/preview'
import { SITE_UID } from '../server/src/constants/site'
import { listInReview } from '../server/src/editorial/review'
import { publishDueEntries } from '../server/src/editorial/scheduler'
import { performTransition } from '../server/src/editorial/transitions'
import { recordSlugChange } from '../server/src/page-settings/record'
import { abilityOf, readableDraft } from '../server/src/preview/access'
import { readDraft } from '../server/src/preview/draft-query'
import budgetService from '../server/src/services/budget'
import previewService from '../server/src/services/preview'
import { readAs } from '../server/src/utils/shape'
import budgetController from '../server/src/controllers/budget'
import transitionsController from '../server/src/controllers/transitions'

const PAGE = 'api::page.page'
const AUTHOR = 'api::author.author'
const SITE = { documentId: 's1' }
const USER = { kind: 'user' as const, id: 7, roles: ['strapi-super-admin'] }

const scoped = { micelio: { siteScoped: true, editorial: true } }
const types = {
  [PAGE]: {
    uid: PAGE,
    info: { displayName: 'Page' },
    options: { draftAndPublish: true },
    pluginOptions: scoped,
    attributes: {
      site: { type: 'relation', target: SITE_UID },
      title: { type: 'string' },
      author: { type: 'relation', target: AUTHOR },
      card: { type: 'component', component: 'shared.card' },
      sections: { type: 'dynamiczone', components: ['shared.card'] },
    },
  },
  [AUTHOR]: {
    uid: AUTHOR,
    info: { displayName: 'Author' },
    options: {},
    pluginOptions: { micelio: { siteScoped: true } },
    attributes: { name: { type: 'string' } },
  },
}

type Answer = (params: Record<string, unknown>) => unknown

interface Stub {
  /** What `strapi.documents(uid).findOne` answers. */
  document?: Answer
  /** What `strapi.documents(uid).findMany` answers. */
  documents?: Answer
  /** What `strapi.db.query(uid).findOne` answers, by type. */
  row?: Record<string, unknown>
  /** What `strapi.db.query(uid).findMany` answers. */
  rows?: unknown[]
  permission?: unknown
}

/** A `strapi` with the two types above and the given answers, and nothing else. */
function strapiOf(stub: Stub) {
  const updateMany = vi.fn(() => Promise.resolve({ count: 1 }))
  const error = vi.fn()
  const findOne = vi.fn((params: Record<string, unknown>) =>
    Promise.resolve(stub.document?.(params) ?? null)
  )
  const write = vi.fn((_params: Record<string, unknown>) => Promise.resolve(null))
  const tables: Record<string, unknown> = {
    'admin::user': { id: 7, isActive: true },
    [SITE_UID]: { id: 1, url: 'https://site.test' },
    ...stub.row,
  }
  const services: Record<string, unknown> = {
    'permission-checker': { create: () => ({ cannot: { read: () => false } }) },
    budget: { applies: () => false },
  }
  const value = {
    contentTypes: types,
    contentType: (uid: string) => new Map(Object.entries(types)).get(uid),
    components: { 'shared.card': { attributes: { text: { type: 'string' } } } },
    contentAPI: { sanitize: { query: (query: unknown) => Promise.resolve(query) } },
    config: { get: () => ({ pageTypes: { standard: 100 }, contentTypes: [PAGE], sites: {} }) },
    log: { error },
    plugin: () => ({ service: (name: string) => services[name] }),
    service: () =>
      'permission' in stub
        ? stub.permission
        : { engine: { generateUserAbility: () => Promise.resolve({ can: () => true }) } },
    db: {
      query: (uid: string) => ({
        findOne: () => Promise.resolve(tables[uid] ?? null),
        findMany: () => Promise.resolve(uid === PAGE || uid === AUTHOR ? (stub.rows ?? []) : []),
        create: () => Promise.resolve({}),
        deleteMany: () => Promise.resolve({ count: 0 }),
        updateMany,
      }),
    },
    documents: () => ({
      findOne,
      findMany: (params: Record<string, unknown>) =>
        Promise.resolve(stub.documents?.(params) ?? []),
      delete: write,
      update: write,
      create: write,
    }),
  }
  const strapi = readAs(z.custom<Core.Strapi>(), value, 'the stub')
  return { strapi, updateMany, error, findOne, write }
}

const shape = (path: string) => new TypeError(`[micelio] unexpected shape of ${path}`)
const entryWith = (more: Record<string, unknown>) => () => ({ documentId: 'p1', ...more })

describe('the draft of a preview', () => {
  const read = (more: Record<string, unknown>, uid = PAGE) =>
    readableDraft(strapiOf({ document: entryWith(more) }).strapi, {}, uid, 'p1')

  it('refuses a draft whose site has a NULL documentId', async () => {
    await expect(read({ site: { documentId: null } })).rejects.toThrow(
      shape('the draft to preview: site.documentId')
    )
  })

  it.each([
    ['locale', { locale: 5 }],
    ['site', { site: 's1' }],
  ])('refuses a draft to preview with a %s of another type', async (field, more) => {
    await expect(read(more)).rejects.toThrow(shape(`the draft to preview: ${field}`))
  })

  it('finds no draft for an entry with no site', async () => {
    await expect(read({ site: null })).resolves.toEqual({ status: 'missing' })
  })

  it('accepts a NULL locale', async () => {
    await expect(read({ site: SITE, locale: null })).resolves.toEqual({
      status: 'ok',
      draft: { siteDocumentId: 's1', locale: null },
    })
  })

  it.each(['api::none.none', 'constructor'])('has no preview for the type %s', async (uid) => {
    await expect(read({ site: SITE }, uid)).resolves.toEqual({ status: 'not-site-scoped' })
  })

  it('refuses a permission service that makes no ability', async () => {
    const { strapi } = strapiOf({ permission: { engine: {} } })

    await expect(abilityOf(strapi, 7)).rejects.toThrow(shape('the permission service: engine'))
  })
})

describe('the entry of a transition', () => {
  const perform = (more: Record<string, unknown>) =>
    performTransition(strapiOf({ document: entryWith(more) }).strapi, {
      uid: PAGE,
      documentId: 'p1',
      to: 'in_review',
      dryRun: true,
      actor: USER,
    })

  it('refuses an entry whose site has a NULL documentId', async () => {
    await expect(perform({ site: { documentId: null } })).rejects.toThrow(
      shape('the entry of a transition: site.documentId')
    )
  })

  it.each([
    ['no site', { site: null }],
    ['no editorial component', { editorial: null }],
    ['NULL columns', { locale: null, editorial: { state: null, publishAt: null } }],
    ['NULL users', { editorial: { state: 'draft', reviewedBy: null, publishedBy: null } }],
  ])('accepts an entry with %s, as a draft', async (_case, more) => {
    await expect(perform(more)).resolves.toMatchObject({
      from: 'draft',
      to: 'in_review',
      locale: null,
      site: null,
    })
  })

  it.each([
    ['locale', { locale: 5 }],
    ['editorial.publishAt', { editorial: { publishAt: 5 } }],
    ['editorial', { editorial: 'draft' }],
    ['site', { site: 's1' }],
  ])('refuses an entry of a transition with a %s of another type', async (field, more) => {
    await expect(perform(more)).rejects.toThrow(shape(`the entry of a transition: ${field}`))
  })

  it('answers 409 for a state that is not text, and names it', async () => {
    await expect(perform({ editorial: { state: 5 } })).rejects.toMatchObject({
      status: 409,
      code: 'editorialTransitionInvalid',
      message: 'An entry cannot move from 5 to in_review',
    })
  })

  it('answers 409 for a state the machine does not know, and names it', async () => {
    await expect(perform({ editorial: { state: 'archived' } })).rejects.toMatchObject({
      status: 409,
      code: 'editorialTransitionInvalid',
      message: 'An entry cannot move from archived to in_review',
    })
  })
})

describe('the entries that are due', () => {
  it('logs a NULL documentId, and goes on with the next entry', async () => {
    const { strapi, error, findOne } = strapiOf({
      rows: [{ documentId: null }, { documentId: 'p2', locale: null }],
    })

    await expect(publishDueEntries(strapi)).resolves.toBe(0)
    expect(findOne.mock.calls.map(([params]) => params.documentId)).toEqual(['p2'])
    expect(error.mock.calls).toEqual([
      [
        `micelio: could not publish scheduled entry ${PAGE}: TypeError: [micelio] unexpected shape of a due entry: documentId`,
      ],
      [
        `micelio: could not publish scheduled entry ${PAGE} p2: TransitionError: There is no such entry`,
      ],
    ])
  })

  it('logs a due entry with a locale of another type, and goes on', async () => {
    const { strapi, error, findOne } = strapiOf({
      rows: [{ documentId: 'p1', locale: 5 }, { documentId: 'p2' }],
    })

    await expect(publishDueEntries(strapi)).resolves.toBe(0)
    expect(findOne.mock.calls.map(([params]) => params.documentId)).toEqual(['p2'])
    expect(error.mock.calls[0]).toEqual([
      `micelio: could not publish scheduled entry ${PAGE}: TypeError: [micelio] unexpected shape of a due entry: locale`,
    ])
  })

  it('logs an entry whose site has a NULL documentId, and goes on', async () => {
    const { strapi, error } = strapiOf({
      rows: [{ documentId: 'p1' }, { documentId: 'p2' }],
      document: ({ documentId }) =>
        documentId === 'p1' ? { documentId, site: { documentId: null } } : null,
    })

    await expect(publishDueEntries(strapi)).resolves.toBe(0)
    expect(error.mock.calls).toEqual([
      [expect.stringContaining('the entry of a transition: site.documentId')],
      [expect.stringContaining('p2: TransitionError: There is no such entry')],
    ])
  })
})

describe('the entries in review', () => {
  const list = (row: unknown) => listInReview(strapiOf({ rows: [row] }).strapi, () => true)

  it('refuses a draft with a NULL documentId', async () => {
    await expect(list({ documentId: null })).rejects.toThrow(
      shape(`the entries of ${PAGE} in review: 0.documentId`)
    )
  })

  it.each([
    ['locale', { locale: 5 }],
    ['updatedAt', { updatedAt: true }],
    ['editorial', { editorial: 'note' }],
    ['site', { site: 's1' }],
    ['site.documentId', { site: { documentId: 5 } }],
  ])('refuses an entry in review with a %s of another type', async (field, more) => {
    await expect(list({ documentId: 'p1', ...more })).rejects.toThrow(
      shape(`the entries of ${PAGE} in review: 0.${field}`)
    )
  })

  it('accepts every other NULL, of the entry and of its site', async () => {
    const row = {
      documentId: 'p1',
      locale: null,
      updatedAt: null,
      title: null,
      editorial: { note: null },
      site: { documentId: null, name: null, slug: null },
    }
    const entry = {
      uid: PAGE,
      kind: 'Page',
      documentId: 'p1',
      locale: null,
      title: 'p1',
      updatedAt: null,
      note: null,
    }

    await expect(list(row)).resolves.toEqual([
      { documentId: null, name: '', slug: '', entries: [entry] },
    ])
    await expect(list({ documentId: 'p1', editorial: null, site: null })).resolves.toEqual([
      { documentId: null, name: '', slug: '', entries: [entry] },
    ])
  })
})

describe('the draft to measure', () => {
  const report = {
    totalKb: 10,
    blocksKb: 4,
    frameworkKb: 6,
    onDemandKb: 0,
    htmlKb: 1,
    cssKb: 1,
    jsKb: 1,
    fontKb: 1,
    imagesKb: 0,
    blocks: [],
  }
  const standing = (more: Record<string, unknown>, uid = PAGE) =>
    budgetService({ strapi: strapiOf({ document: entryWith(more) }).strapi }).standing(
      { uid, documentId: 'p1' },
      report
    )

  it('refuses a draft whose site has a NULL documentId', async () => {
    await expect(standing({ site: { documentId: null } })).rejects.toThrow(
      shape('the draft to measure: site.documentId')
    )
  })

  it.each([
    ['locale', { locale: 5 }],
    ['updatedAt', { updatedAt: 5 }],
    ['site', { site: 's1' }],
    ['site.slug', { site: { documentId: 's1', slug: 5 } }],
    ['site.url', { site: { documentId: 's1', url: 5 } }],
  ])('refuses a draft to measure with a %s of another type', async (field, more) => {
    await expect(standing(more)).rejects.toThrow(shape(`the draft to measure: ${field}`))
  })

  it('refuses a type Strapi does not have', async () => {
    await expect(standing({}, 'api::none.none')).rejects.toThrow(
      shape('the type to measure: (value)')
    )
  })

  it.each([
    ['no site', { site: null }],
    ['NULL columns', { locale: null, updatedAt: null, pageType: null }],
    ['a site with NULL columns', { site: { documentId: 's1', slug: null, url: null } }],
  ])('accepts a draft with %s', async (_case, more) => {
    await expect(standing(more)).resolves.toMatchObject({ pageType: 'standard', blocksKb: 4 })
  })
})

describe('a stored preview credential', () => {
  const row = {
    id: 1,
    hash: 'hash',
    siteDocumentId: 's1',
    contentType: PAGE,
    entryDocumentId: 'p1',
    entryLocale: 'en',
    entryVersion: null,
    reusableBlockDocumentId: null,
    reusableBlockVersion: null,
    expiresAt: '2999-01-01T00:00:00.000Z',
    usedAt: null,
    revokedAt: null,
  }
  const person = { adminUser: 7, adminOrigin: 'https://admin.test' }
  const overrides = {
    theme: { id: 'sendero', version: '1.2.0' },
    accentOverrides: [{ mode: 'light', color: '#1A2B3C' }],
  }
  const token = { ...row, ...person, ...overrides, kind: 'token' }
  const grant = { ...token, kind: 'grant' }
  const system = {
    ...row,
    kind: 'system',
    adminUser: null,
    adminOrigin: null,
    theme: null,
    accentOverrides: null,
    entryVersion: '2026-12-14T00:00:00.000Z',
  }

  const use = async (stored: Record<string, unknown>) => {
    const { strapi, updateMany } = strapiOf({
      row: { [PREVIEW_CREDENTIAL_UID]: stored },
      document: entryWith({ site: SITE, locale: 'en' }),
    })
    const service = previewService({ strapi })
    const answer =
      stored.kind === 'token'
        ? await service.exchange('value', 's1')
        : await service.resolveGrant('value', { siteDocumentId: 's1' })
    return { answer, writes: updateMany.mock.calls.length }
  }

  it('keeps the override of a token, and of a grant', async () => {
    expect((await use(token)).answer).toMatchObject({ contentType: PAGE, overrides })
    expect((await use(grant)).answer).toMatchObject({ actor: 'admin', overrides })
  })

  it.each([token, grant])(
    'keeps one override alone, with no key for the other: $kind',
    async (stored) => {
      const { theme, accentOverrides } = overrides

      expect((await use({ ...stored, accentOverrides: null })).answer?.overrides).toStrictEqual({
        theme,
      })
      expect((await use({ ...stored, theme: null })).answer?.overrides).toStrictEqual({
        accentOverrides,
      })
    }
  )

  it('names no reusable block for a system grant that has none', async () => {
    expect((await use(system)).answer).toMatchObject({ actor: 'system', reusableBlock: null })
  })

  it.each([
    ['adminUser', system],
    ['adminOrigin', system],
    ['entryLocale', token],
    ['entryLocale', grant],
    ['entryVersion', token],
    ['entryVersion', grant],
    ['reusableBlockDocumentId', system],
    ['reusableBlockVersion', system],
    ['theme', token],
    ['theme', grant],
    ['accentOverrides', token],
    ['accentOverrides', grant],
    ['usedAt', token],
    ['revokedAt', grant],
  ])('accepts a NULL %s', async (column, stored) => {
    const { answer } = await use({ ...stored, [column]: null })

    expect(answer).toMatchObject({ contentType: PAGE })
  })

  it.each([
    ['siteDocumentId', token],
    ['contentType', token],
    ['entryDocumentId', token],
    ['expiresAt', token],
    ['siteDocumentId', system],
    ['contentType', system],
    ['entryDocumentId', system],
    ['expiresAt', system],
  ])('is none, and is not claimed, with a NULL %s', async (column, stored) => {
    await expect(use({ ...stored, [column]: null })).resolves.toEqual({ answer: null, writes: 0 })
  })

  it.each([
    ['theme', 'sendero'],
    ['theme', { id: 'sendero' }],
    ['accentOverrides', { mode: 'light', color: '#1A2B3C' }],
    ['accentOverrides', [{ mode: 'light' }]],
  ])('is none with a %s of another shape', async (column, value) => {
    await expect(use({ ...token, [column]: value })).resolves.toEqual({ answer: null, writes: 0 })
    await expect(use({ ...grant, [column]: value })).resolves.toEqual({ answer: null, writes: 0 })
  })

  it.each(['adminUser', 'adminOrigin'])(
    'gives no grant for a token with a NULL %s',
    async (column) => {
      expect((await use({ ...token, [column]: null })).answer).toBeNull()
      expect((await use({ ...grant, [column]: null })).answer).toBeNull()
    }
  )
})

describe('the entries a draft populates', () => {
  const read = (more: Record<string, unknown>, rows: unknown[] = [], related: unknown = null) =>
    readDraft(
      strapiOf({
        rows,
        document: ({ status }) => (status === 'draft' ? { documentId: 'p1', ...more } : related),
      }).strapi,
      {
        uid: PAGE,
        documentId: 'p1',
        locale: undefined,
        populate: { all: true, children: new Map() },
        siteDocumentId: 's1',
        auth: {},
      }
    )

  it.each([
    ['author', 'ana', 0],
    ['card', 'text', 0],
    ['sections', [{ __component: 'shared.card' }, 5], 1],
  ])('refuses a populated %s that is not an object', async (name, value, at) => {
    await expect(read({ [name]: value })).rejects.toThrow(
      shape(`the populated ${name} of a draft: ${at}`)
    )
  })

  it('refuses a row of the site with a NULL documentId', async () => {
    await expect(
      read({ author: { documentId: 'a1' } }, [{ documentId: null }], { documentId: 'a1' })
    ).rejects.toThrow(shape(`the entries of ${AUTHOR} in the site: 0.documentId`))
  })

  it('keeps an entry of the site, and NULL attributes', async () => {
    const author = { documentId: 'a1', name: 'Ana' }

    await expect(
      read({ author: { documentId: 'a1' }, card: null }, [{ documentId: 'a1' }], author)
    ).resolves.toEqual({ documentId: 'p1', author, card: null })
  })

  it('drops an entry of another site', async () => {
    await expect(read({ author: { documentId: 'a1' } }, [], { documentId: 'a1' })).resolves.toEqual(
      { documentId: 'p1', author: null }
    )
  })
})

it('reads a redirect with a NULL address as one that matches nothing', async () => {
  const { strapi, write } = strapiOf({
    documents: () => [{ documentId: 'r1', from: '/old', to: null }],
  })

  await recordSlugChange(strapi, { site: 's1', locale: null, from: 'old', to: 'new' })

  expect(write.mock.calls).toEqual([[{ documentId: 'r1', data: { to: '/new' } }]])
})

describe('the state of an admin request', () => {
  const perform = vi.fn((request: Record<string, unknown>) => Promise.resolve({ request }))
  const inReview = vi.fn(() => Promise.resolve([]))
  const services: Record<string, unknown> = {
    'permission-checker': { create: () => ({ cannot: { read: () => false } }) },
    transitions: { perform, inReview },
  }
  const strapi = readAs(
    z.custom<Core.Strapi>(),
    { plugin: () => ({ service: (name: string) => services[name] }) },
    'the stub'
  )
  const contextOf = (state: Record<string, unknown>, body: unknown = undefined) =>
    readAs(
      z.custom<Parameters<ReturnType<typeof transitionsController>['perform']>[0]>(),
      { state, request: { body }, body: undefined, status: 200, set: vi.fn() },
      'the stub'
    )
  const move = { uid: PAGE, documentId: 'p1', to: 'in_review' }
  const ability = { can: () => true }
  const actorOf = async (user: unknown) => {
    perform.mockClear()
    await transitionsController({ strapi }).perform(contextOf({ userAbility: ability, user }, move))
    const [request] = perform.mock.calls[0] ?? []
    return request?.actor
  }

  it('refuses an ability without can on the In review page', async () => {
    await expect(
      transitionsController({ strapi }).inReview(contextOf({ userAbility: {} }))
    ).rejects.toThrow(shape('the ability of the request: (value)'))
  })

  it('refuses a transition by an admin user whose id is not a number', async () => {
    await expect(actorOf({ id: '7' })).rejects.toThrow(shape('the admin user: id'))
    expect(perform).not.toHaveBeenCalled()
  })

  it('refuses a transition with no admin user', async () => {
    await expect(actorOf(undefined)).rejects.toThrow(shape('the admin user: (value)'))
  })

  it.each([
    ['text', 'strapi-editor'],
    ['a number', 5],
    ['null', null],
    ['an object whose code is not text', { code: 5 }],
    ['an object with no code', { name: 'Other' }],
  ])('leaves out of the transition a role that is %s', async (_case, role) => {
    await expect(actorOf({ id: 7, roles: [{ code: 'strapi-author' }, role] })).resolves.toEqual({
      kind: 'user',
      id: 7,
      roles: ['strapi-author'],
    })
  })

  it('gives the transition no roles for a user with none', async () => {
    await expect(actorOf({ id: 7, roles: null })).resolves.toEqual({
      kind: 'user',
      id: 7,
      roles: [],
    })
  })

  it('refuses a measurement with an ability without can', async () => {
    await expect(
      budgetController({ strapi }).measure(contextOf({ userAbility: {}, user: { id: 7 } }))
    ).rejects.toThrow(shape('the ability of the request: (value)'))
  })

  it.each([
    ['no ability', { user: { id: 7 } }],
    ['no admin user', { userAbility: ability }],
    ['an admin user that is text', { userAbility: ability, user: 'ana' }],
  ])('answers 403 to a measurement with %s', async (_case, state) => {
    const ctx = contextOf(state, {})
    await budgetController({ strapi }).measure(ctx)

    expect(ctx.status).toBe(403)
    expect(ctx.body).toMatchObject({ code: 'previewForbidden' })
  })
})
