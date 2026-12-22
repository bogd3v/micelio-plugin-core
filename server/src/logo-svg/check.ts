// Reads the images of the logos and of the badges of a save, or of an archive, and checks the SVG ones.
import { createReadStream } from 'node:fs'
import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import { LOGO_SVG_READ_TIMEOUT_MS } from '../constants/blocks'
import type { StagedMedia } from '../site-export/archive'
import { locate, openFile } from '../site-export/media'
import { readAs } from '../utils/shape'
import { imagesIn, svgRuleOf, type LogoSvgRule, type LogoSvgViolation } from './rules'

const FILE_UID = 'plugin::upload.file'
const SVG_MIME = 'image/svg+xml'

const fileRows = z.array(z.looseObject({ id: z.number(), mime: z.string().nullish() }))

const isSvg = (mime: string | null | undefined): boolean =>
  mime?.split(';')[0]?.trim().toLowerCase() === SVG_MIME

/**
 * The first logo of the `logo-cloud` blocks, or badge of the `feature-grid` blocks, of a save whose
 * image breaks a rule, or `null`.
 *
 * @param zones - The dynamic zones of the save by attribute name, each a list of components.
 * @param ruleOf - Reads the file an `image` names and answers the rule it breaks; `null` for a file
 * that keeps them all, one that is no SVG, and no file.
 */
export async function findLogoSvgViolation(
  zones: Readonly<Record<string, readonly unknown[]>>,
  ruleOf: (image: unknown) => Promise<LogoSvgRule | null>
): Promise<LogoSvgViolation | null> {
  const checked = await Promise.all(
    imagesIn(zones).map(async ({ place, image }) => ({ place, rule: await ruleOf(image) }))
  )
  for (const { place, rule } of checked) {
    if (rule) return { ...place, rule }
  }
  return null
}

/**
 * The rule the file of the media library that an `image` names breaks.
 *
 * @remarks
 * The type is the stored one: a `mime` sent with the image is not read. A file whose bytes cannot
 * be read is `unreadable`, with the cause in one `warn` line.
 */
export async function storedSvgRule(
  strapi: Core.Strapi,
  image: unknown
): Promise<LogoSvgRule | null> {
  const { ids, documentIds } = referencesIn(image)
  if (ids.length + documentIds.length === 0) return null
  const found: unknown = await strapi.db.query(FILE_UID).findMany({
    where: { $or: [{ id: { $in: ids } }, { documentId: { $in: documentIds } }] },
  })
  for (const file of readAs(fileRows, found, 'the image of a logo or a badge')) {
    if (!isSvg(file.mime)) continue
    let source: string
    try {
      const signal = AbortSignal.timeout(LOGO_SVG_READ_TIMEOUT_MS)
      source = await textOf(await openFile(strapi, locate(file), signal))
    } catch (error) {
      const cause = error instanceof Error ? error.message : 'the read failed'
      strapi.log.warn(
        `[micelio] the SVG image ${file.id} of a logo or a badge was not checked: ${cause}`
      )
      return 'unreadable'
    }
    const rule = svgRuleOf(source)
    if (rule) return rule
  }
  return null
}

/** The rule a media file of an archive breaks, read where the import staged it. */
export async function stagedSvgRule(media: StagedMedia | undefined): Promise<LogoSvgRule | null> {
  return media && isSvg(media.mime) ? svgRuleOf(await textOf(createReadStream(media.file))) : null
}

// Every file a media value names, in each form the document service takes: an id, a `documentId`,
// an object with either, a list of them, and `set` or `connect`.
function referencesIn(value: unknown): { ids: number[]; documentIds: string[] } {
  if (typeof value === 'number')
    return { ids: Number.isSafeInteger(value) ? [value] : [], documentIds: [] }
  if (typeof value === 'string') {
    return { ids: /^\d{1,15}$/.test(value) ? [Number(value)] : [], documentIds: [value] }
  }
  const nested: unknown[] = Array.isArray(value)
    ? value
    : typeof value === 'object' && value !== null
      ? ['id', 'documentId', 'set', 'connect'].map((name): unknown => Reflect.get(value, name))
      : []
  const found = nested.map(referencesIn)
  return {
    ids: found.flatMap(({ ids }) => ids),
    documentIds: found.flatMap(({ documentIds }) => documentIds),
  }
}

// Read as UTF-8 whatever the file declares: `svgRuleOf` refuses a declared encoding in which that
// could move the markup, and a UTF-16 file has no `<svg` to read.
async function textOf(chunks: AsyncIterable<Buffer | string>): Promise<string> {
  const read: Buffer[] = []
  for await (const chunk of chunks) read.push(Buffer.from(chunk))
  return new TextDecoder().decode(Buffer.concat(read))
}
