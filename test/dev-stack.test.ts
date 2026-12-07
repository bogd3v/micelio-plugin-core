import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// compose.dev.yml is read as text: no YAML parser is a dependency of the package.
const COMPOSE = fs.readFileSync(
  fileURLToPath(new URL('../compose.dev.yml', import.meta.url)),
  'utf8'
)

// What stays a number: the ports inside the containers (`PORT: 1337`, the `cms` healthcheck, the
// target of a published port and of the forward, 8080 of the frontend) and nothing on the host.
const CMS = '${CMS_PORT:-1337}'
const FRONTEND = '${FRONTEND_PORT:-3000}'

const lines = COMPOSE.split('\n').filter((line) => !line.trim().startsWith('#'))

// The body of the entry `name`, two spaces deep: a service. Comments and blank lines left out.
const service = (name: string): string => {
  const text = lines.filter((line) => line.trim() !== '').join('\n')
  return new RegExp(`^  ${name}:\\n((?: {4}.*(?:\\n|$))+)`, 'm').exec(text)?.[1] ?? ''
}

describe('compose.dev.yml', () => {
  it('publishes and names its host ports only through CMS_PORT and FRONTEND_PORT, with 1337 and 3000 as defaults', () => {
    // The published ports.
    const published = lines.filter((line) => /^\s*- '127\.0\.0\.1:/.test(line)).map((l) => l.trim())
    expect(published).toEqual([`- '127.0.0.1:${CMS}:1337'`, `- '127.0.0.1:${FRONTEND}:8080'`])

    // Every address of the host in an environment variable, and the forward of the CMS port.
    const origins = lines.filter((line) => /http:\/\/localhost/.test(line))
    expect(origins.length).toBeGreaterThanOrEqual(6)
    for (const line of origins) {
      expect(line).toMatch(/http:\/\/localhost:\$\{(CMS_PORT:-1337|FRONTEND_PORT:-3000)\}\s*$/)
    }
    expect(COMPOSE).toContain(`['node', '/forward.mjs', '${CMS}', 'cms:1337']`)

    // No other `localhost:<number>` or `127.0.0.1:<number>` outside the cms healthcheck, which runs
    // inside its container, and no bare host port once the two defaults are taken out.
    const stripped = lines
      .join('\n')
      .replaceAll(CMS, 'CMS')
      .replaceAll(FRONTEND, 'FRONTEND')
      .replace("fetch('http://127.0.0.1:1337/_health')", 'HEALTHCHECK')
    expect(stripped).not.toMatch(/(localhost|127\.0\.0\.1):\d/)
    expect(stripped).not.toMatch(/\b3000\b/)
    expect(stripped.match(/\b1337\b/g)).toHaveLength(3) // PORT, the published target, the forward target
  })

  it('keeps the default project name, which COMPOSE_PROJECT_NAME overrides', () => {
    expect(COMPOSE).toMatch(/^name: micelio-plugin-core-dev$/m)
  })

  it('gives the frontend a theme store on a volume of the project', () => {
    const frontend = service('frontend')
    expect(frontend).toMatch(/^ {6}MICELIO_THEME_STORE: \/themes$/m)
    expect(frontend).toMatch(/^ {6}- theme-store:\/themes$/m)

    // Declared with no body: a fixed `name:` would share one store between two stacks.
    const volumes = COMPOSE.slice(COMPOSE.search(/^volumes:$/m))
    expect(volumes).toMatch(/^ {2}theme-store:$(?!\n {4})/m)
  })

  it("gives the volume to the frontend's user before the frontend starts", () => {
    expect(service('frontend')).toMatch(
      /^ {6}theme-store:\n {8}condition: service_completed_successfully$/m
    )

    const store = service('theme-store')
    const image = /^ {4}image: .*$/m.exec(service('media-forward'))?.[0]
    expect(image).toBeDefined()
    expect(store.split('\n')).toContain(image)
    expect(store).toMatch(/^ {4}user: '0'$/m)
    expect(store).toContain(
      `command: ['node', '-e', "require('fs').chownSync('/themes', 65532, 65532)"]`
    )
    // The volume and nothing else.
    expect(/^ {4}volumes:\n((?: {6}.*(?:\n|$))+)/m.exec(store)?.[1]?.trim()).toBe(
      '- theme-store:/themes'
    )
  })
})
