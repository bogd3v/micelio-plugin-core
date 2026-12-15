import { createRequire } from 'node:module'
import path from 'node:path'
import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import packageJson from '../../../package.json'
import { SITE_UID } from '../constants/site'
import { SANITISERS, type FrontendFacts, type HostFacts } from './checks'
import { readAs } from '../utils/shape'
import { withoutUndefined } from '../utils/without-undefined'

type MiddlewareEntry = string | { name?: string; config?: Record<string, unknown> }

// A health answer that takes longer than this counts as unreachable: the check runs at boot.
const FRONTEND_TIMEOUT_MS = 2000

// HTML a sanitiser must defuse to pass the probe.
const SANITISER_PROBE = '<p>ok</p><img src="x" onerror="alert(1)"><script>alert(1)</script>'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/**
 * Reads what the host check needs from the running host.
 *
 * @remarks
 * Call it in `bootstrap` or later: it reads the sites from the database. It asks each site's
 * frontend for `/_health`, at most two seconds each, and keeps only origins, never full URLs.
 * @throws `TypeError` when the `url` of a site is not text.
 */
export async function readHostFacts(strapi: Core.Strapi): Promise<HostFacts> {
  const middlewares = strapi.config.get<MiddlewareEntry[]>('middlewares', [])
  const siteOrigins = await readSiteOrigins(strapi)
  return withoutUndefined({
    environment: strapi.config.get<string>('environment', process.env.NODE_ENV ?? 'development'),
    nodeVersion: process.versions.node,
    engines: packageJson.engines.node,
    coreLine: packageJson.micelio,
    databaseClient: strapi.config.get<string>('database.connection.client', 'unknown'),
    middlewares: middlewares.map(middlewareName),
    csp: readCsp(middlewares),
    uploadProvider: readUploadProvider(strapi),
    sanitiser: probeSanitisers(strapi.dirs.app.root),
    siteOrigins,
    frontends: await Promise.all(siteOrigins.map(readFrontend)),
  })
}

function middlewareName(entry: MiddlewareEntry): string {
  return typeof entry === 'string' ? entry : (entry.name ?? '')
}

/** The admin's CSP directives, as helmet would build them from the `strapi::security` config. */
function readCsp(middlewares: MiddlewareEntry[]): Record<string, string[]> | false {
  const security = middlewares.find((entry) => middlewareName(entry) === 'strapi::security')
  if (!security) return false
  const config = typeof security === 'string' ? undefined : security.config
  const csp = config?.contentSecurityPolicy
  if (csp === false) return false
  const options = isRecord(csp) ? csp : {}
  // Strapi turns on helmet's defaults, whose `default-src` is `'self'`.
  const directives: Record<string, string[]> =
    options.useDefaults === false ? {} : { 'default-src': ["'self'"] }
  for (const [name, value] of Object.entries(
    isRecord(options.directives) ? options.directives : {}
  )) {
    const key = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
    if (value === null) delete directives[key]
    else if (Array.isArray(value)) directives[key] = value.map(String)
    else if (typeof value === 'string') directives[key] = value.split(/\s+/)
  }
  return directives
}

function readUploadProvider(strapi: Core.Strapi): string | undefined {
  const upload: unknown = strapi.plugin('upload')
  const provider = isRecord(upload) ? upload.provider : undefined
  if (!isRecord(provider) || typeof provider.delete !== 'function') return undefined
  if (typeof provider.upload !== 'function' && typeof provider.uploadStream !== 'function') {
    return undefined
  }
  // Only the name: the options hold credentials.
  return strapi.config.get<string>('plugin::upload.provider', 'local')
}

/** The first sanitiser the host can load that strips a script and an event handler. */
function probeSanitisers(appRoot: string): string | undefined {
  const requireFromHost = createRequire(path.join(appRoot, 'package.json'))
  for (const name of SANITISERS) {
    let output: unknown
    try {
      const loaded = requireFromHost(name) as unknown
      output = runSanitiser(loaded, SANITISER_PROBE)
    } catch {
      // Not installed in the host, or it threw on the probe: try the next one.
      continue
    }
    if (typeof output === 'string' && output.includes('ok') && !/<script|onerror/i.test(output)) {
      return name
    }
  }
  return undefined
}

function runSanitiser(loaded: unknown, html: string): unknown {
  // sanitize-html exports a function; isomorphic-dompurify an object with `sanitize`.
  const sanitize = typeof loaded === 'function' ? loaded : isRecord(loaded) && loaded.sanitize
  if (typeof sanitize !== 'function') return undefined
  // Called with no `this`, whatever the host's module declares.
  const output: unknown = Reflect.apply(sanitize, undefined, [html])
  return output
}

async function readSiteOrigins(strapi: Core.Strapi): Promise<string[]> {
  const found: unknown = await strapi.db.query(SITE_UID).findMany({ select: ['url'] })
  const sites = readAs(
    z.array(z.looseObject({ url: z.string().nullish() })),
    found,
    'the addresses of the sites'
  )
  const origins = new Set<string>()
  for (const { url } of sites) {
    if (!url) continue
    try {
      // The origin drops any credentials, path and query.
      origins.add(new URL(url).origin)
    } catch {
      // The site's own regex refuses such a value; a row that has one is skipped, not fatal.
    }
  }
  return [...origins].sort()
}

/**
 * Asks a frontend for `GET <origin>/_health`, at most two seconds.
 *
 * @returns `reachable: false` for an answer outside `2xx`, a timeout or a refused connection; the
 * `version` when a `2xx` answer has one in its JSON body.
 */
export async function readFrontend(origin: string): Promise<FrontendFacts> {
  try {
    const response = await fetch(`${origin}/_health`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(FRONTEND_TIMEOUT_MS),
    })
    if (!response.ok) return { origin, reachable: false }
    let version: unknown
    try {
      const body: unknown = await response.json()
      version = isRecord(body) ? body.version : undefined
    } catch {
      // A health answer without a JSON body: reachable, with no version to compare.
    }
    return withoutUndefined({
      origin,
      reachable: true,
      version: typeof version === 'string' ? version : undefined,
    })
  } catch {
    // Refused, timed out or not resolvable: the check reports it as not reachable.
    return { origin, reachable: false }
  }
}
