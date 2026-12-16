import { once } from 'node:events'
import http from 'node:http'
import net from 'node:net'
import { pathToFileURL, fileURLToPath } from 'node:url'
import type { Core } from '@strapi/strapi'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { openFile } from '../server/src/site-export/media'
import { readAs } from '../server/src/utils/shape'

// The forward of compose.dev.yml that lets the CMS reach itself on its host port. No container
// starts: the CMS is a local HTTP server.

type Env = Readonly<Record<string, string | undefined>>
type OwnPortForward = (env: Env) => { listenPort: number; target: string } | null
type Forward = (listenPort: number, target: string) => net.Server

const isFunction = (value: unknown) => typeof value === 'function'

async function load(): Promise<{ forward: Forward; ownPortForward: OwnPortForward }> {
  const path = fileURLToPath(new URL('../docker/cms/forward.mjs', import.meta.url))
  const exports: unknown = await import(/* @vite-ignore */ pathToFileURL(path).href)
  return readAs(
    z.object({
      forward: z.custom<Forward>(isFunction),
      ownPortForward: z.custom<OwnPortForward>(isFunction),
    }),
    exports,
    'docker/cms/forward.mjs'
  )
}

const servers: net.Server[] = []

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(async (server) => {
      server.close()
      await once(server, 'close')
    })
  )
})

function portOf(server: net.Server): number {
  return readAs(z.object({ port: z.number() }), server.address(), 'the server address').port
}

/** A port nothing listens on: one the system gave, released again. */
async function freePort(): Promise<number> {
  const server = net.createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = portOf(server)
  server.close()
  await once(server, 'close')
  return port
}

describe('docker/cms/forward.mjs', () => {
  it('forwards the port of CMS_PUBLIC_URL to the port the CMS listens on', async () => {
    const { ownPortForward } = await load()
    expect(ownPortForward({ CMS_PUBLIC_URL: 'http://localhost:1347', PORT: '1337' })).toEqual({
      listenPort: 1347,
      target: '127.0.0.1:1337',
    })
    // A URL drops the default port of its scheme.
    expect(ownPortForward({ CMS_PUBLIC_URL: 'http://localhost:80', PORT: '1337' })).toEqual({
      listenPort: 80,
      target: '127.0.0.1:1337',
    })
  })

  it('forwards nothing when both ports are the same or CMS_PUBLIC_URL is not set', async () => {
    const { ownPortForward } = await load()
    expect(ownPortForward({ CMS_PUBLIC_URL: 'http://localhost:1337', PORT: '1337' })).toBeNull()
    expect(ownPortForward({ PORT: '1337' })).toBeNull()
    expect(ownPortForward({ CMS_PUBLIC_URL: '', PORT: '1337' })).toBeNull()
  })

  it('lets the export read a media file whose URL has another port than the CMS', async () => {
    const { forward, ownPortForward } = await load()
    const cms = http.createServer((request, response) => {
      const found = request.url === '/uploads/a.png'
      response.writeHead(found ? 200 : 404, { connection: 'close' }).end(found ? 'pixels' : '')
    })
    servers.push(cms.listen(0, '127.0.0.1'))
    await once(cms, 'listening')
    const publicPort = await freePort()
    const file = { id: 1, url: `http://127.0.0.1:${publicPort}/uploads/a.png` }
    // What `openFile` reads of Strapi for a URL that is not relative: a provider that is not private.
    const strapi = { plugin: () => ({ provider: {} }) } as unknown as Core.Strapi

    await expect(openFile(strapi, file)).rejects.toMatchObject({ code: 'exportMediaUnreadable' })

    const own = ownPortForward({
      CMS_PUBLIC_URL: `http://localhost:${publicPort}`,
      PORT: String(portOf(cms)),
    })
    if (!own) throw new Error('No forward for two different ports')
    const server = forward(own.listenPort, own.target)
    servers.push(server)
    await once(server, 'listening')

    const chunks: Buffer[] = []
    for await (const chunk of await openFile(strapi, file)) chunks.push(chunk)
    expect(Buffer.concat(chunks).toString()).toBe('pixels')
  })
})
