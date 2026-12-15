import type { Core, Schema, UID } from '@strapi/strapi'
import { z } from 'zod'
import { isSiteScoped, SITE_ATTRIBUTE } from '../site-scope'
import { readAs } from '../utils/shape'

/** An entry as the document service answers it. */
export type Entry = Record<string, unknown>

// What is read of the document service and of the database.
const entriesSchema = z.array(z.looseObject({}))
const rowsSchema = z.array(z.looseObject({ documentId: z.string() }))

/**
 * The entries a populated attribute of a draft holds, one or many, each the object itself.
 *
 * @throws `TypeError` when one is not an object, so that no value is served without the walk.
 */
export function entriesOf(name: string, value: unknown): Entry[] {
  const held: unknown[] = Array.isArray(value) ? value : [value]
  return readAs(entriesSchema, held, `the populated ${name} of a draft`)
}

/**
 * The schema of a component that an attribute names.
 *
 * @remarks
 * Strapi does not boot when an attribute names one that is not registered, so a missing one is a
 * bug: `reduce` throws a `TypeError` on the empty list.
 */
export function componentOf(strapi: Core.Strapi, uid: string | undefined): Schema.Component {
  const components: Partial<Record<string, Schema.Component>> = { ...strapi.components }
  return [components[String(uid)]]
    .filter((component) => component !== undefined)
    .reduce((component) => component)
}

/** Receives the entries a relation holds and answers the ones to keep. */
type Visitor = (target: UID.ContentType, entries: Entry[]) => Promise<Entry[]>

/**
 * Removes from a draft the populated entries that belong to another site, at any depth.
 *
 * @remarks
 * The grant names one document of one site (ADR-0019, section 3), and a `populate` may follow its
 * relations to entries of any site, which the document service middleware does not filter. An
 * entry of a site-scoped type stays only when its published version belongs to `siteDocumentId`;
 * an entry whose site cannot be told (a `fields` that left out the `documentId`) and a polymorphic
 * relation go too. Entries of types that are not site-scoped (media, users) are not touched here:
 * what a token may read of them is the sanitising's.
 *
 * @param entry - The draft as the document service read it; changed in place.
 */
export async function keepToSite(
  strapi: Core.Strapi,
  entry: Entry,
  schema: Schema.ContentType,
  siteDocumentId: string
): Promise<void> {
  const found = new Map<UID.ContentType, Set<string>>()
  await walk(strapi, entry, schema, async (target, entries) => {
    if (!isSiteScoped(strapi.contentType(target))) return entries
    const ids = found.get(target) ?? new Set<string>()
    for (const { documentId } of entries) if (typeof documentId === 'string') ids.add(documentId)
    found.set(target, ids)
    return entries
  })
  if (found.size === 0) return

  const owned = new Map<UID.ContentType, Set<string>>()
  for (const [target, ids] of found) {
    // A related entry is served as published: its published row decides the site.
    const published = strapi.contentType(target).options?.draftAndPublish === true
    const held: unknown = await strapi.db.query(target).findMany({
      select: ['documentId'],
      where: {
        documentId: { $in: [...ids] },
        [SITE_ATTRIBUTE]: { documentId: siteDocumentId },
        ...(published ? { publishedAt: { $notNull: true } } : {}),
      },
    })
    const rows = readAs(rowsSchema, held, `the entries of ${target} in the site`)
    owned.set(target, new Set(rows.map((row) => row.documentId)))
  }
  await walk(strapi, entry, schema, async (target, entries) => {
    const ids = owned.get(target)
    if (!isSiteScoped(strapi.contentType(target))) return entries
    return entries.filter(
      ({ documentId }) => typeof documentId === 'string' && ids?.has(documentId) === true
    )
  })
}

/** Goes through the relations of an entry, in its components and dynamic zones too, depth first. */
async function walk(
  strapi: Core.Strapi,
  entry: Entry,
  schema: Schema.ContentType | Schema.Component,
  visit: Visitor
): Promise<void> {
  for (const [name, attribute] of Object.entries(schema.attributes)) {
    const value = entry[name]
    if (value === undefined || value === null) continue
    if (attribute.type === 'relation') {
      // A polymorphic relation has no target to look the site up in.
      if (!('target' in attribute) || typeof attribute.target !== 'string') {
        delete entry[name]
        continue
      }
      const target = attribute.target
      const many = Array.isArray(value)
      const kept = await visit(target, entriesOf(name, value))
      for (const child of kept) await walk(strapi, child, strapi.contentType(target), visit)
      entry[name] = many ? kept : (kept[0] ?? null)
    } else if (attribute.type === 'component') {
      const component = componentOf(strapi, attribute.component)
      for (const child of entriesOf(name, value)) {
        await walk(strapi, child, component, visit)
      }
    } else if (attribute.type === 'dynamiczone') {
      const components: Partial<Record<string, Schema.Component>> = { ...strapi.components }
      for (const child of entriesOf(name, value)) {
        const component = components[String(child.__component)]
        if (component) await walk(strapi, child, component, visit)
      }
    }
  }
}
