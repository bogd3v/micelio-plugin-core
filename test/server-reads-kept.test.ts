// What #356 keeps of `main` where it narrows what the server reads: these pass before and after it.
import type { Core, Modules } from '@strapi/strapi'
import type { Context } from 'koa'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { SITE_UID } from '../server/src/constants/site'
import { createHookRegistry } from '../server/src/hooks'
import siteScope from '../server/src/middlewares/site-scope'
import { siteCreatedHook } from '../server/src/sites/hooks'
import { readAs } from '../server/src/utils/shape'

type DocumentContext = Parameters<Modules.Documents.Middleware.Middleware>[0]
type DocumentNext = Parameters<Modules.Documents.Middleware.Middleware>[1]
type RouteMiddleware = (ctx: Context, next: () => Promise<void>) => Promise<void>

/** The rest of a document middleware's chain, answering `value`. */
const nextOf = (value: unknown): DocumentNext =>
  readAs(z.custom<DocumentNext>(), () => Promise.resolve(value), 'the stub')
/** The `site-scope` route middleware of `strapi`. */
const siteScopeOf = (strapi: Core.Strapi): RouteMiddleware =>
  readAs(z.custom<RouteMiddleware>(), siteScope({}, { strapi }), 'the middleware')

const strapiOf = (value: object): Core.Strapi => readAs(z.custom<Core.Strapi>(), value, 'the stub')

describe('the site a content API request names', () => {
  const strapi = strapiOf({
    db: {
      query: () => ({
        findMany: () =>
          Promise.resolve([{ documentId: 's1', slug: 'main', hosts: null, isDefault: true }]),
      }),
    },
  })

  it.each([
    [['a', 'b'], 'a,b'],
    [{ a: 'b' }, '[object Object]'],
  ])('answers unknownSite for the site %o, written as %s', async (site, text) => {
    const ctx = readAs(
      z.custom<Context>(),
      { query: { site }, request: { hostname: 'main.test' }, state: {}, set: vi.fn() },
      'the stub'
    )
    await siteScopeOf(strapi)(ctx, () => Promise.resolve())
    expect(ctx.status).toBe(404)
    expect(ctx.body).toMatchObject({ code: 'unknownSite', detail: `There is no site "${text}".` })
  })

  it('takes a site with a NULL isDefault as one that is not the default', async () => {
    const ctx = readAs(
      z.custom<Context>(),
      { query: {}, request: { hostname: 'other.test' }, state: {}, set: vi.fn() },
      'the stub'
    )
    const nulls = strapiOf({
      db: {
        query: () => ({
          findMany: () =>
            Promise.resolve([{ documentId: 's1', slug: 'main', hosts: [], isDefault: null }]),
        }),
      },
    })
    await siteScopeOf(nulls)(ctx, () => Promise.resolve())
    expect(ctx.status).toBe(404)
    expect(ctx.body).toMatchObject({ code: 'unknownSite', detail: 'There is no default site.' })
  })
})

it('runs siteCreated for a created site the answer gives no slug, as before (D1)', async () => {
  const runAfter = vi.fn(() => Promise.resolve())
  const strapi = strapiOf({ plugin: () => ({ service: () => ({ runAfter }) }) })
  const context = readAs(
    z.custom<DocumentContext>(),
    { uid: SITE_UID, action: 'create', params: {} },
    'the stub'
  )
  await siteCreatedHook(strapi)(context, nextOf({ documentId: 's1' }))
  expect(runAfter).toHaveBeenCalledWith('siteCreated', {
    site: 's1',
    slug: undefined,
    isDefault: false,
  })
})

it('removes every registration of a handler when it unsubscribes', async () => {
  const registry = createHookRegistry({ error: vi.fn() })
  const handler = vi.fn()
  const off = registry.on('siteCreated', handler)
  registry.on('siteCreated', handler)
  off()
  await registry.runAfter('siteCreated', { site: 's1', slug: 'main', isDefault: false })
  expect(handler).not.toHaveBeenCalled()
})
