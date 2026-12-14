// What the block modules read of the database is checked: a shape Strapi cannot answer is refused
// with the source and the failing path, and every NULL the code tolerates stays accepted.
import type { Core, Modules } from '@strapi/strapi'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { blockIdsDocuments } from '../server/src/block-ids/documents'
import { findBlockNotAllowedIn } from '../server/src/block-settings/check'
import { blockSettingsDocuments } from '../server/src/block-settings/documents'
import { BLOCK_SETTING_UID } from '../server/src/constants/blocks'
import { REUSABLE_BLOCK_UID } from '../server/src/constants/reusable-blocks'
import { SITE_UID } from '../server/src/constants/site'
import {
  pagesUsing,
  reusableBlockDraftVersion,
  reusableBlocksOfSite,
  storedReferences,
} from '../server/src/reusable-blocks'
import { reusableBlockDocuments } from '../server/src/reusable-blocks/documents'
import blockSettingsService from '../server/src/services/block-settings'
import { readAs } from '../server/src/utils/shape'

const PAGE = 'api::page.page'
const SITE = { documentId: 's1', slug: 'default' }

interface Query {
  populate?: unknown
}

type Answer = (params: Query) => unknown

/** What `strapi.db.query(uid)` answers in a test. */
interface Table {
  findOne?: Answer
  findMany?: Answer
}

const pageType = {
  pluginOptions: { micelio: { siteScoped: true } },
  options: {},
  attributes: {
    title: { type: 'string' },
    sections: { type: 'dynamiczone', components: ['section.hero', 'section.reusable'] },
  },
}

const components = {
  'section.hero': {
    attributes: {
      blockId: { type: 'string' },
      items: { type: 'component', repeatable: true, component: 'shared.item' },
    },
  },
  'shared.item': { attributes: { itemId: { type: 'string' } } },
  'section.reusable': {
    attributes: { reusableBlock: { type: 'relation', target: REUSABLE_BLOCK_UID } },
  },
}

/** A `strapi` with a page type and the given answers of the database, and nothing else. */
function strapiOf(tables: Record<string, Table>): Core.Strapi {
  const stub = {
    db: {
      query: (uid: string) => ({
        findOne: (params: Query) => Promise.resolve(tables[uid]?.findOne?.(params) ?? null),
        findMany: (params: Query) => Promise.resolve(tables[uid]?.findMany?.(params) ?? []),
        count: () => Promise.resolve(0),
      }),
    },
    contentTypes: { [PAGE]: pageType },
    contentType: () => pageType,
    components,
    config: { get: () => ({ pageTypes: { standard: 100 }, sites: {} }) },
    documents: () => ({ findOne: () => Promise.resolve(null) }),
    plugin: () => undefined,
    requestContext: { get: () => undefined },
  }
  return readAs(z.custom<Core.Strapi>(), stub, 'the stub')
}

type Middleware = Modules.Documents.Middleware.Middleware

/** Runs a document service middleware over one call; resolves to `'written'` when it lets it by. */
async function write(
  middleware: Middleware,
  uid: string,
  action: 'create' | 'update',
  params: Record<string, unknown>
): Promise<string> {
  const context = readAs(
    z.custom<Parameters<Middleware>[0]>(),
    { uid, action, params },
    'the context'
  )
  let written = 'refused'
  await middleware(context, () => {
    written = 'written'
    return Promise.resolve(null)
  })
  return written
}

const shape = (path: string) => new TypeError(`[micelio] unexpected shape of ${path}`)

describe('the block settings reads', () => {
  const service = (tables: Record<string, Table>) =>
    blockSettingsService({ strapi: strapiOf(tables) })

  it('refuses a site row with a NULL documentId', async () => {
    const found = service({
      [SITE_UID]: { findOne: () => ({ documentId: null, slug: 'default' }) },
    })

    await expect(found.siteOf('default')).rejects.toThrow(shape('the site: documentId'))
  })

  it('refuses a setting row with a NULL documentId', async () => {
    const rows = service({
      [BLOCK_SETTING_UID]: { findMany: () => [{ documentId: null, block: 'hero' }] },
    })

    await expect(rows.merged(SITE)).rejects.toThrow(shape('the block settings: 0.documentId'))
  })

  it('takes the defaults of a setting row whose other columns are NULL', async () => {
    const rows = service({
      [BLOCK_SETTING_UID]: {
        findMany: () => [{ documentId: 'b1', block: null, enabled: null, labels: null }],
      },
    })

    await expect(rows.merged(SITE)).resolves.not.toHaveLength(0)
  })

  it('refuses a settings row that is no object in the check of a write', async () => {
    const strapi = strapiOf({ [BLOCK_SETTING_UID]: { findMany: () => [null] } })
    const check = findBlockNotAllowedIn(strapi, {
      uid: PAGE,
      action: 'create',
      site: SITE,
      data: { sections: [{ __component: 'section.hero' }] },
    })

    await expect(check).rejects.toThrow(shape('the block settings: 0'))
  })

  const settings = (tables: Record<string, Table>) => blockSettingsDocuments(strapiOf(tables))

  it('refuses a named site with a NULL documentId', async () => {
    const middleware = settings({ [SITE_UID]: { findOne: () => ({ documentId: null }) } })

    await expect(write(middleware, PAGE, 'create', { data: { site: 's1' } })).rejects.toThrow(
      shape('the site a write names: documentId')
    )
  })

  it('refuses a stored document whose site has a NULL documentId', async () => {
    const middleware = settings({ [PAGE]: { findOne: () => ({ site: { documentId: null } }) } })

    await expect(write(middleware, PAGE, 'update', { documentId: 'p1', data: {} })).rejects.toThrow(
      shape('the stored document: site.documentId')
    )
  })

  it('refuses a stored setting whose site has a NULL documentId', async () => {
    const middleware = settings({
      [BLOCK_SETTING_UID]: {
        findOne: () => ({ block: 'hero', site: { documentId: null } }),
      },
    })

    await expect(
      write(middleware, BLOCK_SETTING_UID, 'update', { documentId: 'b1', data: {} })
    ).rejects.toThrow(shape('the stored block setting: site.documentId'))
  })

  it('accepts a site with a NULL slug', async () => {
    const middleware = settings({
      [PAGE]: { findOne: () => ({ site: { documentId: 's1', slug: null } }) },
    })
    const data = { sections: [{ __component: 'section.hero' }] }

    await expect(write(middleware, PAGE, 'update', { documentId: 'p1', data })).resolves.toBe(
      'written'
    )
  })

  it('accepts a stored setting with no site, and names a NULL block as before', async () => {
    const middleware = settings({
      [BLOCK_SETTING_UID]: { findOne: () => ({ block: null, site: null }) },
    })

    await expect(
      write(middleware, BLOCK_SETTING_UID, 'update', { documentId: 'b1', data: {} })
    ).rejects.toThrow('The catalogue has no block ""')
  })
})

describe('the reusable block reads', () => {
  const rules = (tables: Record<string, Table>) => reusableBlockDocuments(strapiOf(tables))
  const sections = (reusableBlock: unknown) => [{ __component: 'section.reusable', reusableBlock }]

  it('refuses a referenced reusable block with a NULL documentId', async () => {
    const middleware = rules({ [REUSABLE_BLOCK_UID]: { findOne: () => ({ documentId: null }) } })

    await expect(
      write(middleware, PAGE, 'create', { data: { sections: sections(7) } })
    ).rejects.toThrow(shape('a referenced reusable block: documentId'))
  })

  it('refuses a stored page whose site has a NULL documentId', async () => {
    const middleware = rules({ [PAGE]: { findMany: () => [{ site: { documentId: null } }] } })

    await expect(
      write(middleware, PAGE, 'update', { documentId: 'p1', data: { sections: sections('r1') } })
    ).rejects.toThrow(shape('the sites of the stored document: 0.site.documentId'))
  })

  it('refuses a row of a site with a NULL documentId', async () => {
    const strapi = strapiOf({
      [REUSABLE_BLOCK_UID]: { findMany: () => [{ documentId: null }] },
    })

    await expect(reusableBlocksOfSite(strapi, ['r1'], 's1')).rejects.toThrow(
      shape(`the documents of ${REUSABLE_BLOCK_UID} in a site: 0.documentId`)
    )
  })

  it('refuses a reusable block whose site has a NULL documentId', async () => {
    const strapi = strapiOf({
      [REUSABLE_BLOCK_UID]: { findMany: () => [{ site: { documentId: null } }] },
    })

    await expect(pagesUsing(strapi, { documentId: 'r1' })).rejects.toThrow(
      shape('the sites of a reusable block: 0.site.documentId')
    )
  })

  const version = (row: unknown) =>
    reusableBlockDraftVersion(strapiOf({ [REUSABLE_BLOCK_UID]: { findOne: () => row } }), {
      documentId: 'r1',
      locale: null,
      siteDocumentId: 's1',
    })

  it('refuses a draft whose updatedAt is no date', async () => {
    await expect(version({ updatedAt: {} })).rejects.toThrow(
      shape('the draft of a reusable block: updatedAt')
    )
  })

  it('answers no version for a draft with a NULL updatedAt', async () => {
    await expect(version({ updatedAt: null })).resolves.toBeUndefined()
  })

  const fields = [
    { uid: PAGE, zone: 'sections', component: 'section.reusable', attribute: 'reusableBlock' },
  ]

  it('refuses a stored row that is no object in the references of a page', async () => {
    const strapi = strapiOf({ [PAGE]: { findMany: () => [null] } })

    await expect(storedReferences(strapi, PAGE, fields, { documentId: 'p1' })).rejects.toThrow(
      shape(`the stored references of ${PAGE}: 0`)
    )
  })

  it('leaves out a reference whose documentId is NULL', async () => {
    const strapi = strapiOf({
      [PAGE]: { findMany: () => [{ sections: sections({ documentId: null }) }] },
    })

    await expect(storedReferences(strapi, PAGE, fields, { documentId: 'p1' })).resolves.toEqual([])
  })

  // The site of the reusable block, then the pages of that site, then those pages with their zones.
  const using = (page: Record<string, unknown>) =>
    pagesUsing(
      strapiOf({
        [REUSABLE_BLOCK_UID]: { findMany: () => [{ site: { documentId: 's1' } }] },
        [PAGE]: {
          findMany: (params) => (params.populate ? [page] : [{ documentId: 'p1' }]),
        },
      }),
      { documentId: 'r1' }
    )

  it('refuses a page row with a NULL documentId', async () => {
    await expect(
      using({ documentId: null, sections: sections({ documentId: 'r1' }) })
    ).rejects.toThrow(shape(`the pages of ${PAGE}: 0.documentId`))
  })

  it('lists a page with NULL columns and a title that is no text', async () => {
    const page = {
      documentId: 'p1',
      locale: null,
      publishedAt: null,
      slug: null,
      title: 5,
      sections: sections({ documentId: 'r1' }),
    }

    await expect(using(page)).resolves.toEqual([
      { uid: PAGE, documentId: 'p1', locale: null, title: '5', published: false },
    ])
  })
})

describe('the stored blocks of a page', () => {
  const update = (row: unknown) =>
    write(blockIdsDocuments(strapiOf({ [PAGE]: { findOne: () => row } })), PAGE, 'update', {
      documentId: 'p1',
      data: { sections: [{ __component: 'section.hero', blockId: 'b1', items: [{}] }] },
    })

  it('refuses a stored document that is no object', async () => {
    await expect(update('a row')).rejects.toThrow(shape(`the stored document of ${PAGE}: (value)`))
  })

  it('refuses a stored zone with an entry that is no object', async () => {
    await expect(update({ sections: [null] })).rejects.toThrow(
      shape(`the stored sections of ${PAGE}: 0`)
    )
  })

  it('refuses a stored item that is no object', async () => {
    const block = { __component: 'section.hero', blockId: 'b1', items: [null] }

    await expect(update({ sections: [block] })).rejects.toThrow(
      shape('the stored items of a block: 0')
    )
  })

  it.each([
    ['no row', null],
    ['a NULL zone', { sections: null }],
    ['NULL items', { sections: [{ __component: 'section.hero', blockId: 'b1', items: null }] }],
  ])('accepts %s', async (_case, row) => {
    await expect(update(row)).resolves.toBe('written')
  })
})
