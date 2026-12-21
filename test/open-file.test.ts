import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Core } from '@strapi/strapi'
import { describe, expect, it } from 'vitest'
import { openFile } from '../server/src/site-export/media'

describe('openFile', () => {
  it('stops waiting for a storage that does not answer when its signal aborts', async () => {
    const silent = createServer(() => {})
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve))
    const { port } = silent.address() as AddressInfo
    const strapi = { plugin: () => ({ provider: {} }) } as unknown as Core.Strapi
    try {
      const file = { id: 1, url: `http://127.0.0.1:${port}/a.svg` }
      await expect(openFile(strapi, file, AbortSignal.timeout(50))).rejects.toMatchObject({
        code: 'exportMediaUnreadable',
      })
    } finally {
      silent.closeAllConnections()
      silent.close()
    }
  }, 5_000)
})
