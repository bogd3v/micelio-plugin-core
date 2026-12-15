// Where the pinned `@tabler/icons` is installed. Its `exports` only open `icons/*`, so the root is
// found from a file it does open.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { z } from 'zod'
import type { TablerEntry } from './index-build'

const require = createRequire(import.meta.url)

// What is read of Tabler's files; a file of another shape stops the script, naming it.
const manifest = z.looseObject({ version: z.string() })
const entries: z.ZodType<Record<string, TablerEntry>> = z.record(
  z.string(),
  z.looseObject({
    name: z.string(),
    category: z.string(),
    tags: z.array(z.union([z.string(), z.number(), z.null()])),
    styles: z.looseObject({
      outline: z.unknown().exactOptional(),
      filled: z.unknown().exactOptional(),
    }),
  })
)

/** The folder of the installed `@tabler/icons`. */
export const TABLER_ROOT = path.resolve(
  path.dirname(require.resolve('@tabler/icons/outline/a-b-2.svg')),
  '..',
  '..'
)

/** The installed version. */
export function tablerVersion(): string {
  return readTabler('package.json', manifest).version
}

/** Tabler's `icons.json`: every name with its category and tags. */
export function tablerEntries(): Record<string, TablerEntry> {
  return readTabler('icons.json', entries)
}

function readTabler<Schema extends z.ZodType>(file: string, schema: Schema): z.output<Schema> {
  const read = schema.safeParse(JSON.parse(readFileSync(path.join(TABLER_ROOT, file), 'utf8')))
  if (!read.success) throw new TypeError(`@tabler/icons/${file}: ${z.prettifyError(read.error)}`)
  return read.data
}
