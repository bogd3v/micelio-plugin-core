// Stores the media of an archive in the target's library, or finds it there already
// (`docs/export-format.md`, "Media").
import { createReadStream, statSync } from 'node:fs'
import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import { readAs, withMethods } from '../utils/shape'
import type { StagedMedia } from './archive'
import { ExportError } from './errors'
import { digestFile } from './media'
import type { MediaEntry } from './types'

/** What storing the media did. */
export interface StoredMedia {
  /** The target's file for each digest of the archive. */
  files: Map<string, number>
  /** The files this import added, which a failed import removes. */
  uploaded: number[]
  reused: number
}

interface UploadSecurity {
  allowedTypes?: string[]
  deniedTypes?: string[]
}

type FileData = Record<string, unknown> & { getStream(): NodeJS.ReadableStream; filepath?: string }

interface ImageManipulation {
  isImage(file: FileData): Promise<boolean>
  isResizableImage(file: FileData): Promise<boolean>
  getDimensions(file: FileData): Promise<{ width?: number; height?: number }>
  generateThumbnail(file: FileData): Promise<FileData | null>
  generateResponsiveFormats(file: FileData): Promise<({ key: string; file: FileData } | null)[]>
}

interface UploadService {
  findOne(id: number): Promise<unknown>
  remove(file: unknown): Promise<unknown>
  formatFileInfo(
    file: { filename: string; type: string; size: number },
    info: Record<string, unknown>,
    metas: object
  ): Promise<Record<string, unknown>>
}

interface UploadProviderService {
  checkFileSize(file: FileData): Promise<void>
  upload(file: FileData): Promise<void>
}

interface FolderService {
  create(folder: { name: string; parent: number | null }): Promise<unknown>
}

const stored = z.looseObject({ id: z.number() })
const locatedFile = z.looseObject({ id: z.number(), url: z.string() })

const FILE_ATTRIBUTES = [
  'name',
  'alternativeText',
  'caption',
  'width',
  'height',
  'formats',
  'hash',
  'ext',
  'mime',
  'size',
  'url',
  'previewUrl',
  'provider',
  'provider_metadata',
  'folder',
  'folderPath',
]

/**
 * Finds or stores every media file of an archive.
 *
 * @remarks
 * A file whose name, type and SHA-256 the library already holds is reused. Any other is checked
 * against the target's upload rules (`security.deniedTypes` and `allowedTypes` on the type the
 * archive declares, which is the type it is served with, and `sizeLimit`) and stored as it is:
 * Strapi's optimisation of an uploaded image is not applied, so the digest survives a second
 * export. The thumbnail and the responsive formats are made by the target, as for an upload.
 *
 * @throws `ExportError` `exportMediaRefused` when the target refuses a file; the files stored
 * before it are removed.
 */
export async function storeMedia(strapi: Core.Strapi, media: StagedMedia[]): Promise<StoredMedia> {
  const result: StoredMedia = { files: new Map(), uploaded: [], reused: 0 }
  try {
    for (const entry of media) {
      const existing = await findStored(strapi, entry)
      if (existing !== undefined) {
        result.files.set(entry.sha256, existing)
        result.reused += 1
        continue
      }
      const id = await store(strapi, entry)
      result.files.set(entry.sha256, id)
      result.uploaded.push(id)
    }
  } catch (error) {
    await removeMedia(strapi, result.uploaded)
    throw error
  }
  return result
}

/**
 * The target's file for each media entry of an archive that the library already holds, by
 * SHA-256, without storing anything.
 */
export async function findMedia(
  strapi: Core.Strapi,
  media: MediaEntry[]
): Promise<Map<string, number>> {
  const found = new Map<string, number>()
  for (const entry of media) {
    const id = await findStored(strapi, entry)
    if (id !== undefined) found.set(entry.sha256, id)
  }
  return found
}

/** Removes files an import stored, when the import fails after storing them. */
export async function removeMedia(strapi: Core.Strapi, ids: number[]): Promise<void> {
  const upload = uploadService(strapi)
  for (const id of ids) {
    const file = await upload.findOne(id)
    if (file) await upload.remove(file)
  }
}

async function findStored(strapi: Core.Strapi, entry: MediaEntry): Promise<number | undefined> {
  const candidates: unknown[] = await strapi.db.query('plugin::upload.file').findMany({
    where: { name: entry.name, mime: entry.mime },
  })
  for (const candidate of candidates) {
    try {
      const file = readAs(locatedFile, candidate, 'a library file')
      if ((await digestFile(strapi, file)).sha256 === entry.sha256) return file.id
    } catch {
      // A library file that cannot be read is not the one the archive holds; another is stored.
    }
  }
  return undefined
}

async function store(strapi: Core.Strapi, entry: StagedMedia): Promise<number> {
  const filepath = entry.file
  const security = strapi.config.get('plugin::upload.security') ?? {}
  if (!isAllowed(entry.mime, security))
    throw refused(entry, `the type ${entry.mime} is not allowed`)
  const upload = strapi.plugin('upload')
  const folder = await folderOf(strapi, entry.folderPath)
  const info = await uploadService(strapi).formatFileInfo(
    { filename: entry.name, type: entry.mime, size: statSync(filepath).size },
    { name: entry.name, alternativeText: entry.alternativeText, caption: entry.caption, folder },
    {}
  )
  const fileData: FileData = {
    ...info,
    filepath,
    getStream: () => createReadStream(filepath),
  }
  const provider = readAs(
    withMethods<UploadProviderService>('checkFileSize', 'upload'),
    upload.service('provider'),
    'the upload provider service'
  )
  try {
    await provider.checkFileSize(fileData)
  } catch (error) {
    throw refused(entry, error instanceof Error ? error.message : 'it is too large')
  }
  const images = upload.service<ImageManipulation>('image-manipulation')
  const derived: [string, FileData][] = []
  if (await images.isImage(fileData)) {
    Object.assign(fileData, await images.getDimensions(fileData))
    if (await images.isResizableImage(fileData)) {
      const thumbnail = await images.generateThumbnail(fileData)
      if (thumbnail) derived.push(['thumbnail', thumbnail])
      for (const format of await images.generateResponsiveFormats(fileData)) {
        if (format) derived.push([format.key, format.file])
      }
    }
  }
  await provider.upload(fileData)
  const formats: Record<string, unknown> = {}
  for (const [key, file] of derived) {
    await provider.upload(file)
    formats[key] = withoutStreams(file)
  }
  const row: unknown = await strapi.db.query('plugin::upload.file').create({
    data: {
      ...Object.fromEntries(FILE_ATTRIBUTES.map((name) => [name, fileData[name]])),
      formats: derived.length > 0 ? formats : null,
      provider: strapi.config.get('plugin::upload.provider'),
    },
  })
  return readAs(stored, row, 'the stored media file').id
}

// Strapi's `folderPath` is made of folder ids; the archive's of folder names, created when missing.
async function folderOf(strapi: Core.Strapi, folderPath: string): Promise<number | null> {
  let parent: number | null = null
  for (const name of folderPath.split('/').filter(Boolean)) {
    const found: unknown = await strapi.db.query('plugin::upload.folder').findOne({
      where: { name, parent: parent === null ? { id: { $null: true } } : { id: parent } },
    })
    const folder: unknown = found ?? (await folderService(strapi).create({ name, parent }))
    parent = readAs(stored, folder, 'a folder of the media library').id
  }
  return parent
}

function uploadService(strapi: Core.Strapi): UploadService {
  return readAs(
    withMethods<UploadService>('findOne', 'remove', 'formatFileInfo'),
    strapi.plugin('upload').service('upload'),
    'the upload service'
  )
}

function folderService(strapi: Core.Strapi): FolderService {
  return readAs(
    withMethods<FolderService>('create'),
    strapi.plugin('upload').service('folder'),
    'the folder service of the media library'
  )
}

function isAllowed(mime: string, security: UploadSecurity): boolean {
  if (security.deniedTypes?.some((pattern) => matches(mime, pattern))) return false
  if (!Array.isArray(security.allowedTypes)) return true
  return security.allowedTypes.some((pattern) => matches(mime, pattern))
}

function matches(mime: string, pattern: string): boolean {
  if (pattern === '*' || pattern === '*/*') return true
  if (pattern.endsWith('/*')) return mime.startsWith(pattern.slice(0, -1))
  return mime === pattern
}

// What Strapi stores of a format: its fields, without the stream and path it was read from.
function withoutStreams(file: FileData): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(file).filter(
      ([key]) => !['getStream', 'filepath', 'stream', 'buffer'].includes(key)
    )
  )
}

function refused(entry: MediaEntry, why: string): ExportError {
  return new ExportError('exportMediaRefused', `Media file ${entry.name} is refused: ${why}`)
}
