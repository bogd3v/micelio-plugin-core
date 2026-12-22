// What the suites of the SVG images share: files of the media library, and blocks that show them.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Core, UID } from '@strapi/strapi'
import { uploadService } from './services'

export const WALL = 'api::review-wall.review-wall' as UID.ContentType

/** An SVG drawing with `body` in its root. */
export const drawing = (body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8">${body}</svg>`

/** A drawing that follows every rule: a colour and a size are a logo's own. */
export const SOUND = drawing('<circle cx="4" cy="4" r="3" fill="#5a5a5a"/>')

/** Puts a file in the media library and answers its row. */
export async function uploadImage(
  strapi: Core.Strapi,
  name: string,
  bytes: Buffer | string,
  mimetype = 'image/svg+xml'
): Promise<{ id: number; documentId: string; url: string; mime: string }> {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'micelio-logo-'))
  const filepath = path.join(folder, name)
  fs.writeFileSync(filepath, bytes)
  try {
    const [file] = (await uploadService(strapi).upload({
      data: { fileInfo: { name, alternativeText: name } },
      files: { filepath, originalFilename: name, mimetype, size: Buffer.byteLength(bytes) },
    })) as { id: number; documentId: string; url: string; mime: string }[]
    return file!
  } finally {
    fs.rmSync(folder, { recursive: true, force: true })
  }
}

/** A `logo-cloud` block with one logo for each image. */
export const logoCloud = (...images: unknown[]) => ({
  __component: 'section.logo-cloud',
  logos: images.map((image, index) => ({ name: `Mark ${index}`, image })),
})

/** A `feature-grid` block with one item for each list of badges. */
export const featureGrid = (...items: object[][]) => ({
  __component: 'section.feature-grid',
  items: items.map((badges, index) => ({ title: `Feature ${index}`, badges })),
})
