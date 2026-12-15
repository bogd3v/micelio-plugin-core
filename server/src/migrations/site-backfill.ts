import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import { readAs } from '../utils/shape'

// Self-contained on purpose (standard, section 6): it keeps its own constants, so it keeps working
// after the rest of the plugin changes.
const SITE_UID = 'plugin::micelio.site'
const SITE_ATTRIBUTE = 'site'
const BACKFILLED = ['plugin::micelio.category', 'plugin::micelio.tag']

// What is read of a row: its id.
const row = z.looseObject({ id: z.number() })

/**
 * Gives every category and tag with no site the default site.
 *
 * @remarks
 * The rows `micelio-cms` 0.5 wrote have no `site`, because that version had no sites. Every locale
 * of an entry is a row of its own, and each one is linked. Idempotent: a row that has a site is
 * never touched, so a second run changes nothing, and a site the admin panel chose is kept. Run it
 * after the default site exists; without a default site there is nothing to give.
 *
 * @returns How many rows got the default site.
 * @throws `TypeError` when a row it reads has no numeric `id`: the boot stops, as it did.
 */
export async function backfillSite(strapi: Core.Strapi): Promise<number> {
  const found: unknown = await strapi.db.query(SITE_UID).findOne({
    where: { isDefault: true },
    select: ['id'],
  })
  const site = readAs(row.nullable(), found, 'the default site')
  if (!site) return 0

  let linked = 0
  for (const uid of BACKFILLED) {
    const unlinked: unknown = await strapi.db.query(uid).findMany({
      where: { [SITE_ATTRIBUTE]: null },
      select: ['id'],
    })
    const rows = readAs(z.array(row), unlinked, `the rows of ${uid} with no site`)
    for (const { id } of rows) {
      await strapi.db.query(uid).update({ where: { id }, data: { [SITE_ATTRIBUTE]: site.id } })
    }
    linked += rows.length
  }
  return linked
}
