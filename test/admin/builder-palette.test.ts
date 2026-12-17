// The palette by category (#210): the groups, their counts and the categories a page type hides,
// the search by synonym, and the categories an editor opens and closes with the keys, kept by the
// browser. Each test opens the builder in a new browser, whose palette keeps no category open.

import { describe, expect, it } from 'vitest'
import type { Page } from 'playwright'
import type { BlockSettingsService } from '../../server/src/services/block-settings'
import {
  LANDING_UID,
  eventually,
  selectedRow,
  tabTo,
  useBuilderSession,
  violationsOf,
} from './builder-session'
import type { PageElement } from './page-dom'
import { PALETTE_OPEN_KEY } from './palette-open'

/** The headers of the palette's categories: name, count and whether each is open. */
const headers = (page: Page) =>
  page
    .getByRole('complementary', { name: 'Block palette' })
    .locator('button[aria-expanded]')
    .evaluateAll((buttons: PageElement[]) =>
      buttons.map((button) => [button.textContent, button.getAttribute('aria-expanded')])
    )

/** The catalogue id of the element in focus, as `data-block` or `data-category` names it. */
const focusedId = (page: Page) =>
  page.evaluate<string | undefined>(
    'document.activeElement?.dataset.block ?? document.activeElement?.dataset.category'
  )

const PROSE = { __component: 'shared.rich-text', body: 'One' }

describe('the palette by category', () => {
  const session = useBuilderSession()

  it('groups the blocks by category with their counts and hides a category with none allowed', async () => {
    const settings = session.strapi.plugin('micelio').service<BlockSettingsService>('blockSettings')
    const site = await settings.siteOf('default')
    if (!site) throw new Error('no default site')
    // The landing's zone holds five blocks: `logo-cloud` is the one of Conversion.
    await settings.save(site, 'logo-cloud', { allowedPageTypes: ['long-read'] })
    try {
      const documentId = await session.seed(LANDING_UID, [PROSE], 'Categories')
      const page = await session.open(LANDING_UID, documentId, { isPaletteNew: true })
      await eventually(() => headers(page)).toEqual([
        ['Structure 1', 'false'],
        ['Writing 1', 'false'],
        ['Media 2', 'false'],
      ])
      // Closed, a category's rows are not shown; no group of zones is left.
      expect(await page.locator('[data-block="prose"]').isVisible()).toBe(false)
      expect(await page.getByText('Sections', { exact: true }).count()).toBe(0)
      expect(await violationsOf(page)).toEqual([])

      await page.getByRole('button', { name: 'Media 2' }).click()
      await page.locator('[data-block="scene"]').waitFor()
      await page.locator('[data-block="media"]').waitFor()
      expect(
        await page.getByRole('region', { name: 'Media 2' }).locator('[data-block]').count()
      ).toBe(2)
      expect(await violationsOf(page)).toEqual([])

      // Allowed again, Conversion is back with its one block.
      await settings.reset(site, 'logo-cloud')
      await page.reload()
      await eventually(() => headers(page)).toEqual([
        ['Structure 1', 'false'],
        ['Writing 1', 'false'],
        ['Media 2', 'true'],
        ['Conversion 1', 'false'],
      ])
    } finally {
      await settings.reset(site, 'logo-cloud')
    }
  })

  it('a search matches a Spanish synonym and flattens the groups into results', async () => {
    const documentId = await session.seed(LANDING_UID, [PROSE], 'Synonyms')
    const page = await session.open(LANDING_UID, documentId, { isPaletteNew: true })
    await page.getByRole('button', { name: 'Structure 1' }).waitFor()
    // "ventajas" is a synonym of Feature grid, not in its name or id.
    await page.getByLabel('Search blocks').fill('Ventajas')
    await page.getByText('1 of 5 match "Ventajas"').waitFor()
    const results = page.getByRole('region', { name: 'Results' })
    expect(
      await results
        .locator('[data-block]')
        .evaluateAll((rows: PageElement[]) => rows.map((row) => row.getAttribute('data-block')))
    ).toEqual(['feature-grid'])
    // One list: no category header while the search holds.
    expect(await headers(page)).toEqual([])
    // Another block of another category, by a synonym with its accent left out.
    await page.getByLabel('Search blocks').fill('parrafo')
    await results.locator('[data-block="prose"]').waitFor()
    await page.getByRole('button', { name: 'clear' }).click()
    await page.getByRole('button', { name: 'Structure 1' }).waitFor()
  })

  it('opens and closes a category from the keyboard and remembers it', async () => {
    const documentId = await session.seed(LANDING_UID, [PROSE], 'Keys')
    const page = await session.open(LANDING_UID, documentId, { isPaletteNew: true })
    const writing = page.getByRole('button', { name: 'Writing 1' })
    await writing.waitFor()
    await page.getByLabel('Search blocks').focus()
    await tabTo(page, `(el) => el?.dataset.category === 'structure'`)
    // ↓ goes to the next header, past the rows of a closed category.
    await page.keyboard.press('ArrowDown')
    expect(await focusedId(page)).toBe('writing')
    await page.keyboard.press('ArrowRight')
    expect(await writing.getAttribute('aria-expanded')).toBe('true')
    await page.locator('[data-block="prose"]').waitFor()
    await page.keyboard.press('ArrowDown')
    expect(await focusedId(page)).toBe('prose')
    await page.keyboard.press('ArrowUp')
    expect(await focusedId(page)).toBe('writing')
    // The palette's arrows are its own: no block of the page was selected by them.
    expect(await selectedRow(page)).toBeUndefined()
    expect(await page.evaluate<string | null>(`localStorage.getItem('${PALETTE_OPEN_KEY}')`)).toBe(
      '["writing"]'
    )

    // Kept by the browser: open after a reload, and ← from a row closes it again.
    await page.reload()
    await page.locator('[data-block="prose"]').waitFor()
    expect(await writing.getAttribute('aria-expanded')).toBe('true')
    expect(
      await page.getByRole('button', { name: 'Structure 1' }).getAttribute('aria-expanded')
    ).toBe('false')
    await page.getByLabel('Search blocks').focus()
    await tabTo(page, `(el) => el?.dataset.block === 'prose'`)
    await page.keyboard.press('ArrowLeft')
    expect(await writing.getAttribute('aria-expanded')).toBe('false')
    expect(await focusedId(page)).toBe('writing')
    await page.reload()
    await writing.waitFor()
    expect(await writing.getAttribute('aria-expanded')).toBe('false')
    expect(await violationsOf(page)).toEqual([])
  })

  it('opens the category of the block inserted last while the editor chose none, and opens one when storage throws', async () => {
    const documentId = await session.seed(LANDING_UID, [PROSE], 'Last inserted')
    const page = await session.open(LANDING_UID, documentId, { isPaletteNew: true })
    await page.getByRole('button', { name: 'Media 2' }).waitFor()
    await page.getByLabel('Search blocks').fill('scene')
    await page.locator('[data-block="scene"]').click()
    await page.getByRole('button', { name: 'clear' }).click()
    await eventually(() => headers(page)).toEqual([
      ['Structure 1', 'false'],
      ['Writing 1', 'false'],
      ['Media 2', 'true'],
      ['Conversion 1', 'false'],
    ])

    // Storage that throws: the palette still opens and closes a category.
    await page.evaluate(`Storage.prototype.setItem = () => { throw new Error('blocked') }`)
    const writing = page.getByRole('button', { name: 'Writing 1' })
    await writing.click()
    expect(await writing.getAttribute('aria-expanded')).toBe('true')
    await writing.click()
    expect(await writing.getAttribute('aria-expanded')).toBe('false')
  })
})
