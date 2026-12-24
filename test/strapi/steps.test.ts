import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Core, UID } from '@strapi/strapi'
import { cleanupStrapi, setupStrapi } from './harness'
import { adminService } from './services'

const SNIPPET = 'api::snippet.snippet' as UID.ContentType

const step = (title: string, extra: object = {}) => ({ title, text: `${title}.`, ...extra })

// The `snippet` fixture is a page whose zone holds `shared.steps`, with the fields micelio-cms
// stores since bogd3v/micelio-cms#656.
describe('the steps block, at save', () => {
  let strapi: Core.Strapi
  let base: string
  let apiToken: string

  beforeAll(async () => {
    strapi = await setupStrapi()
    const { port } = strapi.server.httpServer.address() as AddressInfo
    base = `http://127.0.0.1:${port}`
    apiToken = (
      (await adminService(strapi, 'admin::api-token').create({
        name: 'steps',
        type: 'full-access',
        lifespan: null,
      })) as { accessKey: string }
    ).accessKey
  })

  afterAll(async () => {
    await cleanupStrapi()
  })

  const save = (block: object) =>
    fetch(`${base}/api/snippets?status=draft&populate[blocks][populate]=*`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken}` },
      body: JSON.stringify({
        data: { title: 'A snippet', blocks: [{ __component: 'shared.steps', ...block }] },
      }),
    })

  it('stores the steps in their order, each with its date as written, its icon and an itemId', async () => {
    const response = await save({
      variant: 'timeline',
      iconStyle: 'filled',
      items: [step('Second', { date: '2024-02-29', icon: 'map-pin' }), step('First')],
    })
    expect(response.status).toBe(201)
    const { data } = (await response.json()) as { data: { blocks: Record<string, unknown>[] } }
    expect(data.blocks).toMatchObject([
      {
        variant: 'timeline',
        iconStyle: 'filled',
        items: [
          { title: 'Second', text: 'Second.', date: '2024-02-29', icon: 'map-pin' },
          { title: 'First', text: 'First.', date: null, icon: null },
        ],
      },
    ])
    const ids = (data.blocks[0]?.items as { itemId: string }[]).map(({ itemId }) => itemId)
    expect(ids).toEqual([expect.any(String), expect.any(String)])
    expect(new Set(ids).size).toBe(2)
  })

  it('takes a draft with no steps, or a step without its text, and refuses to publish it', async () => {
    for (const [items, message] of [
      [[], 'at least 1'],
      [[{ title: 'First' }], 'text must be'],
    ] as const) {
      const response = await save({ items })
      expect(response.status, message).toBe(201)
      const { data } = (await response.json()) as { data: { documentId: string } }
      await expect(
        strapi.documents(SNIPPET).publish({ documentId: data.documentId })
      ).rejects.toThrow(message)
    }
  })

  it('refuses a value an option does not offer, and writes nothing', async () => {
    const before = await strapi.documents(SNIPPET).count({ status: 'draft' })
    for (const [option, value, allowed] of [
      ['variant', 'horizontal', ['numbered', 'timeline']],
      ['iconStyle', 'duotone', ['outline', 'filled']],
    ] as const) {
      const response = await save({ items: [step('First')], [option]: value })
      expect(response.status, option).toBe(400)
      expect(await response.json()).toMatchObject({
        code: 'blockOptionInvalid',
        block: 'steps',
        option,
        allowed,
      })
    }
    expect(await strapi.documents(SNIPPET).count({ status: 'draft' })).toBe(before)
  })
})
