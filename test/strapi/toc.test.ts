import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Core, UID } from '@strapi/strapi'
import { cleanupStrapi, setupStrapi } from './harness'
import { adminService } from './services'

const SNIPPET = 'api::snippet.snippet' as UID.ContentType

// The `snippet` fixture is a page whose zone holds `shared.toc`, with the fields micelio-cms stores
// since bogd3v/micelio-cms#658 and the `density` of the catalogue.
describe('the toc block, at save', () => {
  let strapi: Core.Strapi
  let base: string
  let apiToken: string

  beforeAll(async () => {
    strapi = await setupStrapi()
    const { port } = strapi.server.httpServer.address() as AddressInfo
    base = `http://127.0.0.1:${port}`
    apiToken = (
      (await adminService(strapi, 'admin::api-token').create({
        name: 'toc',
        type: 'full-access',
        lifespan: null,
      })) as { accessKey: string }
    ).accessKey
  })

  afterAll(async () => {
    await cleanupStrapi()
  })

  const save = (...blocks: object[]) =>
    fetch(`${base}/api/snippets?status=draft&populate[blocks][populate]=*`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken}` },
      body: JSON.stringify({
        data: {
          title: 'A snippet',
          blocks: blocks.map((block) => ({ __component: 'shared.toc', ...block })),
        },
      }),
    })

  it('stores the title, the depth and the density, and depth 3 when none is sent', async () => {
    const response = await save({ title: 'On this page', depth: 2, density: 'compact' }, {})
    expect(response.status).toBe(201)
    const { data } = (await response.json()) as { data: { blocks: unknown[] } }
    const stored: Record<string, unknown> = {
      __component: 'shared.toc',
      id: expect.any(Number),
      blockId: expect.any(String),
    }
    expect(data.blocks).toEqual([
      { ...stored, title: 'On this page', depth: 2, density: 'compact' },
      { ...stored, title: null, depth: 3, density: 'comfortable' },
    ])
  })

  it('takes a draft with a depth below 2 or none, and refuses to publish it', async () => {
    for (const depth of [1, null]) {
      const response = await save({ depth })
      expect(response.status, String(depth)).toBe(201)
      const { data } = (await response.json()) as { data: { documentId: string } }
      await expect(
        strapi.documents(SNIPPET).publish({ documentId: data.documentId })
      ).rejects.toThrow('depth must be')
    }
    expect((await save({ depth: 4 })).status).toBe(400)
  })

  it('refuses a density the block does not offer, and writes nothing', async () => {
    const before = await strapi.documents(SNIPPET).count({ status: 'draft' })
    const response = await save({ density: 'dense' })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({
      code: 'blockOptionInvalid',
      block: 'toc',
      option: 'density',
      allowed: ['comfortable', 'compact'],
    })
    expect(await strapi.documents(SNIPPET).count({ status: 'draft' })).toBe(before)
  })
})
