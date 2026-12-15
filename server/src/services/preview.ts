import type { Core } from '@strapi/strapi'
import { z } from 'zod'
import {
  PREVIEW_CREDENTIAL_RETENTION_SECONDS,
  PREVIEW_CREDENTIAL_UID,
  PREVIEW_PATH,
} from '../constants/preview'
import { SITE_UID } from '../constants/site'
import { abilityOf, readableDraft } from '../preview/access'
import {
  bindingOf,
  hashCredential,
  issueCredential,
  mayUseCredential,
  overridesOf,
} from '../preview/credentials'
import { reusableBlockDraftVersion } from '../reusable-blocks'
import type {
  PreviewBinding,
  PreviewCredentialKind,
  PreviewCredentialRecord,
  PreviewExpectation,
  PreviewGrantAnswer,
  PreviewResolvedGrant,
  PreviewReusableBlockVersion,
  PreviewSystemBinding,
  PreviewTarget,
  PreviewTokenAnswer,
} from '../types/preview'
import { withoutUndefined } from '../utils/without-undefined'

/** The `preview` service: `strapi.plugin('micelio').service('preview')`, behind the preview routes. */
export interface PreviewService {
  /**
   * Makes a preview token for a draft and the frontend URL that carries it.
   *
   * @remarks
   * The caller has already checked that the admin user may read the draft. The token is stored
   * hashed; expired credentials past their retention are removed on the way.
   *
   * @throws {@link PreviewUnavailableError} when the site has no `url`.
   */
  issueToken(binding: PreviewBinding): Promise<PreviewTokenAnswer>

  /**
   * Exchanges a preview token for a grant, and uses the token up.
   *
   * @returns The grant, or `null` for every refusal: the token is unknown, used, expired,
   * revoked or of another site, or the admin user may no longer read the draft.
   */
  exchange(token: string, siteDocumentId: string): Promise<PreviewGrantAnswer | null>

  /**
   * Makes a system grant for one version of a draft, or for a page's published version with one
   * version of a reusable block's draft in place of its reference, and returns its value once.
   *
   * @remarks
   * For plugin code that measures a draft at publish (ADR-0019, amendment of 2026-10-25), or a
   * page that shows a reusable block at the block's publish (`binding.reusableBlock`, amendment of
   * 2026-11-23); no route mints one. The grant lives 60 s, is used once, is bound to the site,
   * type, document, locale and `binding.entryVersion`, or to `binding.reusableBlock` instead of the
   * entry's version, and has no admin user. It is stored hashed; expired credentials past their
   * retention are removed on the way. The caller sends it to the frontend's weight route only,
   * never to a browser, and never logs it.
   */
  issueSystemGrant(binding: PreviewSystemBinding): Promise<string>

  /**
   * What a usable grant names and who it acts for, or `null` for every refusal.
   *
   * @remarks
   * An `admin` grant checks again that the admin user may read the draft; when they may not,
   * every grant of that user and draft is revoked. A `system` grant is claimed with one
   * conditional update, so of two checks at once one finds it spent, and it has no user to ask.
   * Whether the draft is still the version the system grant was minted for is for the caller to
   * check (`entryVersion`). A grant bound to a reference is refused, unspent, when the draft of its
   * reusable block, in its locale and site, is not the version it was minted for; whether the page
   * still references the block is for the caller to check (`reusableBlock`).
   */
  resolveGrant(grant: string, expected: PreviewExpectation): Promise<PreviewResolvedGrant | null>

  /**
   * Revokes every unexpired token and grant of an admin user, or only those of one draft.
   *
   * @remarks
   * System grants have no admin user, so this never touches one: 60 s and a single use bound them.
   */
  revoke(adminUser: number, entryDocumentId?: string): Promise<void>
}

/** The site of a preview has no frontend origin: the token route answers `409` `previewUnavailable`. */
export class PreviewUnavailableError extends Error {
  constructor(site: string) {
    super(`The site ${site} has no url, so there is no frontend to preview on`)
    this.name = 'PreviewUnavailableError'
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const moment = z.union([z.string(), z.date()])

// A stored credential. `null` is a column its kind does not use, or one added after it was stored.
const credentialRow = z.looseObject({
  id: z.number(),
  kind: z.enum(['token', 'grant', 'system']),
  hash: z.string(),
  siteDocumentId: z.string(),
  contentType: z.string(),
  entryDocumentId: z.string(),
  entryLocale: z.string().nullable(),
  adminUser: z.number().nullable(),
  adminOrigin: z.string().nullable(),
  entryVersion: z.string().nullable(),
  reusableBlockDocumentId: z.string().nullable(),
  reusableBlockVersion: z.string().nullable(),
  theme: z.looseObject({ id: z.string(), version: z.string() }).nullable(),
  accentOverrides: z.array(z.looseObject({ mode: z.string(), color: z.string() })).nullable(),
  expiresAt: moment,
  usedAt: moment.nullable(),
  revokedAt: moment.nullable(),
})

type CredentialRow = z.output<typeof credentialRow>

export default ({ strapi }: { strapi: Core.Strapi }): PreviewService => {
  const store = () => strapi.db.query(PREVIEW_CREDENTIAL_UID)

  async function save(record: PreviewCredentialRecord): Promise<void> {
    // The store is read through `strapi.db.query`, so only the create names the site.
    const site: unknown = await strapi.db
      .query(SITE_UID)
      .findOne({ where: { documentId: record.siteDocumentId }, select: ['id'] })
    await store().create({ data: { ...record, site: isRecord(site) ? site.id : undefined } })
  }

  /** The stored credential of a value; a row that does not have the shape of one is none, as an unknown value is. */
  async function find(
    kinds: PreviewCredentialKind[],
    value: string
  ): Promise<CredentialRow | null> {
    const row: unknown = await store().findOne({
      where: { hash: hashCredential(value), kind: { $in: kinds } },
    })
    return credentialRow.safeParse(row).data ?? null
  }

  async function removeExpired(): Promise<void> {
    await store().deleteMany({
      where: {
        expiresAt: { $lt: new Date(Date.now() - PREVIEW_CREDENTIAL_RETENTION_SECONDS * 1000) },
      },
    })
  }

  async function revoke(adminUser: number, entryDocumentId?: string): Promise<void> {
    await store().updateMany({
      where: {
        adminUser,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
        ...(entryDocumentId ? { entryDocumentId } : {}),
      },
      data: { revokedAt: new Date() },
    })
  }

  /** Whether the row's admin user may still read its draft; when not, revokes their credentials of that draft. */
  async function stillReadable(row: PreviewBinding): Promise<boolean> {
    const ability = await abilityOf(strapi, row.adminUser)
    const access = ability
      ? await readableDraft(strapi, ability, row.contentType, row.entryDocumentId, row.entryLocale)
      : null
    if (access?.status === 'ok' && access.draft.siteDocumentId === row.siteDocumentId) return true
    await revoke(row.adminUser, row.entryDocumentId)
    return false
  }

  return {
    async issueToken(binding) {
      const site: unknown = await strapi.db
        .query(SITE_UID)
        .findOne({ where: { documentId: binding.siteDocumentId }, select: ['url'] })
      const url = previewUrlOf(isRecord(site) ? site.url : undefined)
      if (!url) throw new PreviewUnavailableError(binding.siteDocumentId)
      await removeExpired()
      const { value, record } = issueCredential('token', binding)
      await save(record)
      url.searchParams.set('token', value)
      return { url: url.toString(), expiresAt: record.expiresAt.toISOString() }
    },

    async exchange(token, siteDocumentId) {
      const row = await find(['token'], token)
      if (!row || !mayUseCredential(toRecord(row), 'token', { siteDocumentId })) return null
      // The claim is one conditional update: of two exchanges at once, one finds no unused row.
      const claimed = await store().updateMany({
        where: { id: row.id, usedAt: null, revokedAt: null },
        data: { usedAt: new Date() },
      })
      if (claimed.count !== 1) return null
      // The grant is bound like the token, its override included.
      const binding = bindingOf(toRecord(row))
      if (!binding || !(await stillReadable(binding))) return null
      const { value, record } = issueCredential('grant', binding)
      await save(record)
      return {
        grant: value,
        expiresAt: record.expiresAt.toISOString(),
        adminOrigin: binding.adminOrigin,
        contentType: row.contentType,
        documentId: row.entryDocumentId,
        locale: row.entryLocale,
        ...(binding.overrides ? { overrides: binding.overrides } : {}),
      }
    },

    async issueSystemGrant(binding) {
      await removeExpired()
      const { value, record } = issueCredential('system', binding)
      await save(record)
      return value
    },

    async resolveGrant(grant, expected) {
      const row = await find(['grant', 'system'], grant)
      if (!row) return null
      const record = toRecord(row)
      const reusableBlock = referenceOf(record)
      const current = reusableBlock
        ? await reusableBlockDraftVersion(strapi, {
            documentId: reusableBlock.documentId,
            locale: record.entryLocale,
            siteDocumentId: record.siteDocumentId,
          })
        : undefined
      const asked = reusableBlock
        ? { ...expected, reusableBlockVersion: current ?? null }
        : expected
      if (!mayUseCredential(record, row.kind, asked)) return null
      if (row.kind === 'system') {
        // The claim is one conditional update: of two checks at once, one finds no unused row.
        const claimed = await store().updateMany({
          where: { id: row.id, usedAt: null, revokedAt: null },
          data: { usedAt: new Date() },
        })
        if (claimed.count !== 1) return null
        // A system grant is minted by plugin code, never from a body: it binds no override.
        return {
          ...targetOf(row),
          actor: 'system',
          entryVersion: row.entryVersion,
          reusableBlock,
          overrides: null,
        }
      }
      const binding = bindingOf(record)
      if (!binding || !(await stillReadable(binding))) return null
      return {
        ...targetOf(row),
        actor: 'admin',
        entryVersion: null,
        reusableBlock: null,
        overrides: overridesOf(record),
      }
    },

    revoke,
  }
}

/** `<url>/_preview` for a site's `url`, or `undefined` when it has none. */
function previewUrlOf(url: unknown): URL | undefined {
  if (typeof url !== 'string' || url === '') return undefined
  try {
    const target = new URL(url)
    target.pathname = `${target.pathname.replace(/\/+$/, '')}${PREVIEW_PATH}`
    target.search = ''
    target.hash = ''
    return target
  } catch {
    // The site's regex refuses such a value; a row that has one has no frontend origin.
    return undefined
  }
}

function targetOf(row: PreviewTarget): PreviewTarget {
  return {
    siteDocumentId: row.siteDocumentId,
    contentType: row.contentType,
    entryDocumentId: row.entryDocumentId,
    entryLocale: row.entryLocale,
  }
}

/** The reusable block and version a system grant bound to a reference names; `null` for any other credential. */
function referenceOf(record: PreviewCredentialRecord): PreviewReusableBlockVersion | null {
  if (record.kind !== 'system' || record.reusableBlockDocumentId === null) return null
  return { documentId: record.reusableBlockDocumentId, version: record.reusableBlockVersion ?? '' }
}

function toRecord(row: CredentialRow): PreviewCredentialRecord {
  return {
    ...targetOf(row),
    kind: row.kind,
    hash: row.hash,
    adminUser: row.adminUser,
    adminOrigin: row.adminOrigin,
    entryVersion: row.entryVersion,
    reusableBlockDocumentId: row.reusableBlockDocumentId,
    reusableBlockVersion: row.reusableBlockVersion,
    // A column without an override reads back as `null`; the record leaves the key out.
    ...withoutUndefined({
      theme: row.theme ?? undefined,
      accentOverrides: row.accentOverrides ?? undefined,
    }),
    expiresAt: new Date(row.expiresAt),
    usedAt: row.usedAt ? new Date(row.usedAt) : null,
    revokedAt: row.revokedAt ? new Date(row.revokedAt) : null,
  }
}
