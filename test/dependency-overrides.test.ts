import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

// The `vite` entry of `overrides` in package.json (docs/architecture/structure.md, "Dependency
// overrides"): it lifts the `vite` that `@strapi/strapi` pins out of the range of GHSA-p4f5-76q4-ffq7,
// and goes with the Strapi raise that pins a fixed `vite` itself. Both tests read only the two files.

const ROOT = fileURLToPath(new URL('..', import.meta.url))

/** The first release of the 6.4 line that GHSA-p4f5-76q4-ffq7 does not cover. */
const FIXED_VITE = '6.4.6'

const VITE_PATH = /(^|\/)node_modules\/vite$/

const manifestSchema = z.object({ overrides: z.record(z.string(), z.unknown()).optional() })

const lockfileSchema = z.object({
  packages: z.record(
    z.string(),
    z.object({
      version: z.string().optional(),
      dependencies: z.record(z.string(), z.string()).optional(),
    })
  ),
})

const manifest = manifestSchema.parse(readJson('package.json'))
const lockfile = lockfileSchema.parse(readJson('package-lock.json'))

describe('dependency overrides', () => {
  it('resolves no vite below 6.4.6', () => {
    const resolved = Object.entries(lockfile.packages).filter(([key]) => VITE_PATH.test(key))
    expect(resolved.length).toBeGreaterThan(0)
    const below = resolved
      .filter(([, entry]) => isBelow(entry.version ?? '', FIXED_VITE))
      .map(([key, entry]) => `${key}@${entry.version ?? ''}`)
    expect(below).toEqual([])
  })

  it('keeps the vite override only while @strapi/strapi pins a vite below 6.4.6', () => {
    const declared = lockfile.packages['node_modules/@strapi/strapi']?.dependencies?.vite
    const strapiPinsVulnerable = declared !== undefined && isBelow(declared, FIXED_VITE)
    expect({ declared, override: manifest.overrides?.vite !== undefined }).toEqual({
      declared,
      override: strapiPinsVulnerable,
    })
  })
})

function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(`${ROOT}${file}`, 'utf8'))
}

/**
 * Whether the lowest version `spec` admits is below `version`: the first `x.y.z` of the spec, which
 * is the version itself for an exact pin and the floor for `^` and `~`. A spec with no `x.y.z` is not.
 */
function isBelow(spec: string, version: string): boolean {
  const lowest = /(\d+)\.(\d+)\.(\d+)/.exec(spec)
  if (lowest === null) return false
  const target = version.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const part = Number(lowest[i + 1])
    const other = target[i] ?? 0
    if (part !== other) return part < other
  }
  return false
}
