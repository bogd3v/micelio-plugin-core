// A TCP forward: `node forward.mjs <listen port> <host:port>` listens on 127.0.0.1 and passes every
// connection to the target. compose.dev.yml uses it where a service must reach another at the address
// a browser uses (`localhost:<port>`), which inside a container is the container itself.

import net from 'node:net'

/**
 * Listens on `127.0.0.1:<listenPort>` and forwards each connection to `<host>:<port>`.
 *
 * @param {number} listenPort
 * @param {string} target - `host:port`
 */
export function forward(listenPort, target) {
  const [host, port] = target.split(':')
  return net
    .createServer((client) => {
      const upstream = net.connect(Number(port), host)
      client.pipe(upstream).pipe(client)
      client.on('error', () => upstream.destroy())
      upstream.on('error', () => client.destroy())
    })
    .listen(listenPort, '127.0.0.1')
}

/**
 * The forward the CMS needs to reach itself at its public address: from the port of
 * `CMS_PUBLIC_URL`, which is the host's, to the port it listens on, `PORT`.
 *
 * @param {Readonly<Record<string, string | undefined>>} env
 * @returns {{ listenPort: number, target: string } | null} `null` when the two ports are the same
 *   or `CMS_PUBLIC_URL` is not set.
 */
export function ownPortForward(env) {
  if (!env.CMS_PUBLIC_URL) return null
  // A URL leaves out the default port of its scheme, and compose.dev.yml builds an http one.
  const listenPort = Number(new URL(env.CMS_PUBLIC_URL).port || 80)
  if (listenPort === Number(env.PORT)) return null
  return { listenPort, target: `127.0.0.1:${env.PORT}` }
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  forward(Number(process.argv[2]), process.argv[3])
}
