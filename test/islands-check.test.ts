import { describe, expect, it } from 'vitest'
import type { Core } from '@strapi/strapi'
import { findMissingAlternativesIn } from '../server/src/islands/check'
import { entryOf } from './element'

// The attributes of the stack's `section.gallery` and `section.scene`, as far as the check reads them.
const COMPONENTS: Record<string, { attributes: Record<string, { type: string }> }> = {
  'section.gallery': {
    attributes: { title: { type: 'string' }, items: { type: 'component' } },
  },
  'section.scene': {
    attributes: { alt: { type: 'string' }, poster: { type: 'media' } },
  },
}

/**
 * A Strapi that holds one draft whose `blocks` zone is `stored`, and answers a read as Strapi does:
 * a component of the zone populated with `true` comes back without its media and components, and
 * one populated with a list comes back with those.
 */
function strapiWith(stored: Record<string, unknown>[]): Core.Strapi {
  const read = (populate: Record<string, { on: Record<string, unknown> }>) =>
    stored.map((block) => {
      const asked = entryOf(populate, 'blocks').on[String(block.__component)]
      const listed =
        typeof asked === 'object' && asked !== null
          ? (asked as { populate: string[] }).populate
          : []
      const attributes = COMPONENTS[String(block.__component)]?.attributes ?? {}
      return Object.fromEntries(
        Object.entries(block).filter(([name]) => {
          const type = attributes[name]?.type
          return (type !== 'media' && type !== 'component') || listed.includes(name)
        })
      )
    })
  return {
    components: COMPONENTS,
    contentType: () => ({
      attributes: {
        blocks: { type: 'dynamiczone', components: ['section.gallery', 'section.scene'] },
      },
    }),
    documents: () => ({
      findOne: async ({
        populate,
      }: {
        populate: Record<string, { on: Record<string, unknown> }>
      }) => ({
        blocks: read(populate),
      }),
    }),
  } as unknown as Core.Strapi
}

describe('the island check of a draft', () => {
  it("reads a gallery's items, so a gallery with items is not refused and one without is", async () => {
    const target = { uid: 'api::article.article' as const, documentId: 'a' }
    const file = { id: 1, url: '/uploads/a.png' }
    const withItems = strapiWith([{ __component: 'section.gallery', items: [{ file }] }])
    expect(await findMissingAlternativesIn(withItems, target as never)).toEqual([])

    const without = strapiWith([{ __component: 'section.gallery', items: [] }])
    expect(await findMissingAlternativesIn(without, target as never)).toEqual([
      { block: 'gallery', position: 0, fields: ['items'], zone: 'blocks' },
    ])
  })
})
