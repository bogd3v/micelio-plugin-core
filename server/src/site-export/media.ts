// The original bytes of a stored file, wherever the upload provider keeps them.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import path from 'node:path'
import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import { readAs } from '../utils/shape'
import { ExportError } from './errors'

/** The fields of a stored file that locate its bytes. */
export interface LocatedFile {
  id: number
  url: string
  [key: string]: unknown
}

interface UploadProvider {
  isPrivate?: () => boolean | Promise<boolean>
  getSignedUrl?: (file: LocatedFile) => Promise<{ url: string }>
}

// The provider of the upload plugin, typed `any` by Strapi: an object whose two methods, when it
// has them, are functions.
const providerSchema = z.custom<UploadProvider>(
  (value) =>
    typeof value === 'object' &&
    value !== null &&
    ['isPrivate', 'getSignedUrl'].every((name) => {
      const method: unknown = Reflect.get(value, name)
      return method === undefined || typeof method === 'function'
    })
)

/**
 * A stored file with the URL that locates its bytes.
 *
 * @throws `ExportError` `exportMediaUnreadable` when the file has no URL.
 */
export function locate(file: { id: number; [key: string]: unknown }): LocatedFile {
  const { url } = file
  if (typeof url !== 'string') throw unreadable(file, 'it has no URL')
  return { ...file, url }
}

/**
 * Opens the original bytes of a stored file.
 *
 * @remarks
 * A relative URL is a file of the local provider, under the host's public folder. Any other URL is
 * fetched, signed first when the provider keeps its files private.
 *
 * @param signal - Stops a fetch that takes too long; without it, the fetch has no limit of its own.
 * @throws `ExportError` `exportMediaUnreadable` when the file cannot be read.
 */
export async function openFile(
  strapi: Core.Strapi,
  file: LocatedFile,
  signal?: AbortSignal
): Promise<AsyncIterable<Buffer>> {
  if (file.url.startsWith('/')) {
    const root = path.resolve(strapi.dirs.static.public)
    const location = path.resolve(root, `.${decodeURI(file.url)}`)
    if (!location.startsWith(`${root}${path.sep}`))
      throw unreadable(file, 'outside the public folder')
    return createReadStream(location)
  }
  const provider = readAs(providerSchema, strapi.plugin('upload').provider, 'the upload provider')
  const url = (await provider.isPrivate?.()) ? await signedUrl(provider, file) : file.url
  let response: Response
  try {
    response = await (signal ? fetch(url, { signal }) : fetch(url))
  } catch (error) {
    throw unreadable(file, error instanceof Error ? error.message : 'the request failed')
  }
  if (!response.ok || !response.body) throw unreadable(file, `answered ${response.status}`)
  return chunksOf(response.body)
}

/**
 * The chunks of a response's body; the body is cancelled when the reader stops before its end.
 *
 * @throws `TypeError` for a chunk that is not bytes.
 *
 * @remarks
 * Read with its reader, which both the DOM's and Node's types of a body declare alike.
 */
async function* chunksOf(body: NonNullable<Response['body']>): AsyncGenerator<Buffer> {
  const reader = body.getReader()
  let isDone = false
  try {
    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      // Node's types leave a chunk untyped; a fetched body is made of bytes.
      const chunk: unknown = read.value
      if (!(chunk instanceof Uint8Array)) throw new TypeError('A chunk of the body is not bytes')
      yield Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
    }
    isDone = true
  } finally {
    if (!isDone) await cancel(reader)
  }
}

/** The signed URL of a file of a private provider. */
async function signedUrl(provider: UploadProvider, file: LocatedFile): Promise<string> {
  if (!provider.getSignedUrl) throw unreadable(file, 'the private upload provider signs no URL')
  return (await provider.getSignedUrl(file)).url
}

// The body is left unread: a failure to cancel it changes nothing for the caller, whose own error
// is the one that stopped the read.
async function cancel(reader: { cancel(): Promise<void> }): Promise<void> {
  try {
    await reader.cancel()
  } catch {
    // Nothing to do: the stream is closed either way.
  }
}

/** The SHA-256 and the size of a stored file. */
export async function digestFile(
  strapi: Core.Strapi,
  file: LocatedFile
): Promise<{ sha256: string; bytes: number }> {
  const hash = createHash('sha256')
  let bytes = 0
  try {
    for await (const chunk of await openFile(strapi, file)) {
      hash.update(chunk)
      bytes += chunk.length
    }
  } catch (error) {
    if (error instanceof ExportError) throw error
    throw unreadable(file, error instanceof Error ? error.message : 'the read failed')
  }
  return { sha256: hash.digest('hex'), bytes }
}

// The URL stays out of the message: a signed URL is a credential.
function unreadable(file: { id: number }, why: string): ExportError {
  return new ExportError('exportMediaUnreadable', `Media file ${file.id} cannot be read: ${why}`)
}
