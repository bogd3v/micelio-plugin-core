import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest'
import type { Core, UID } from '@strapi/strapi'
import { cleanupStrapi, setupStrapi } from './harness'

const WALL = 'api::review-wall.review-wall' as UID.ContentType

const MONTH = { period: 'month', amount: '10' }
const YEAR = { period: 'year', amount: '100' }

// The `review-wall` fixture holds `section.pricing`, with the plan `micelio-cms` stores (micelio-cms#469).
describe('the currency of a plan with several prices, at save', () => {
  let strapi: Core.Strapi
  let siteDocumentId: string
  let warn: MockInstance<(message: string) => void>

  beforeAll(async () => {
    strapi = await setupStrapi()
    siteDocumentId = (
      (await strapi.db.query('plugin::micelio.site').findOne({ where: {} })) as {
        documentId: string
      }
    ).documentId
  })

  afterAll(async () => {
    await cleanupStrapi()
  })

  beforeEach(() => {
    warn = vi.spyOn(strapi.log, 'warn')
  })

  const pricing = (...plans: object[]) => ({
    __component: 'section.pricing',
    variant: 'cards',
    plans: plans.map((plan) => ({ name: 'Team', price: '10', ...plan })),
  })

  const save = (...sections: object[]) =>
    strapi.documents(WALL).create({
      data: { title: 'Plans', site: siteDocumentId, sections } as never,
      status: 'draft',
    })

  const warned = () =>
    warn.mock.calls.map(([line]) => String(line)).filter((line) => line.includes('currency'))

  it('warns when a plan with more than one price has no currency, and saves', async () => {
    const created = await save(
      { __component: 'section.testimonials', items: [{ quote: 'Good', author: 'Ana' }] },
      pricing({ prices: [MONTH] }, { prices: [MONTH, YEAR] })
    )
    expect(warned()).toHaveLength(1)
    expect(warned()[0]).toContain('api::review-wall.review-wall sections.1.plans.1 has 2 prices')
    const stored = (await strapi.documents(WALL).findOne({
      documentId: created.documentId,
      status: 'draft',
      populate: {
        sections: { on: { 'section.pricing': { populate: { plans: { populate: '*' } } } } },
      } as never,
    })) as unknown as { sections: { plans: Record<string, unknown>[] }[] }
    const plan = stored.sections.find((block) => 'plans' in block)?.plans[1]
    expect(plan).toMatchObject({ prices: [MONTH, YEAR] })
    // Never filled in.
    expect(plan?.currency ?? null).toBeNull()
  })

  it('warns for a null, an empty and a blank currency, once for each plan', async () => {
    const prices = [MONTH, YEAR]
    await save(
      pricing({ prices, currency: null }, { prices, currency: '' }),
      pricing({ prices, currency: '  ' })
    )
    expect(warned().map((line) => /sections\.\d\.plans\.\d/.exec(line)?.[0])).toEqual([
      'sections.0.plans.0',
      'sections.0.plans.1',
      'sections.1.plans.0',
    ])
  })

  it('says nothing for a plan with a currency, with one price, or with the price and period of before', async () => {
    await save(
      pricing({ prices: [MONTH, YEAR], currency: 'COP' }, { prices: [MONTH] }, { prices: [] }),
      pricing({ price: '10', period: 'month' })
    )
    expect(warned()).toEqual([])
  })

  it('warns on an update that writes a second price without a currency', async () => {
    const created = await save(pricing({ prices: [MONTH] }))
    expect(warned()).toEqual([])
    await strapi.documents(WALL).update({
      documentId: created.documentId,
      data: { sections: [pricing({ prices: [MONTH, YEAR] })] } as never,
    })
    expect(warned()).toHaveLength(1)
  })
})
