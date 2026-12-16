// Leaving the builder with unsaved changes (issue #322): the dialog of a navigation inside the admin
// and the browser's own question on a reload.

import { describe, expect, it } from 'vitest'
import AxeBuilder from '@axe-core/playwright'
import type { UID } from '@strapi/strapi'
import type { Page } from 'playwright'
import en from '../../admin/src/translations/en.json'
import es from '../../admin/src/translations/es.json'
import type { BlockSettingsService } from '../../server/src/services/block-settings'
import {
  eventually,
  focused,
  LANDING_UID,
  listed,
  useBuilderSession,
  WCAG_TAGS,
} from './builder-session'

const REFUSAL = 'The logo-cloud block is disabled on this site'

describe('leaving the builder', () => {
  const session = useBuilderSession()

  const newPage = () =>
    session.seed(LANDING_UID, [{ __component: 'shared.rich-text', body: 'One' }])
  const open = async (documentId: string, language?: 'es') => {
    const page = await session.open(LANDING_UID, documentId, language ? { language } : {})
    await page.locator('[data-block-key]').first().waitFor()
    return page
  }
  const bodiesOf = async (documentId: string): Promise<unknown[]> => {
    const draft = (await session.strapi.documents(LANDING_UID as UID.ContentType).findOne({
      documentId,
      locale: 'en',
      populate: ['sections'],
    })) as unknown as { sections: { body?: unknown }[] }
    return draft.sections.map(({ body }) => body)
  }

  const dialogOf = (page: Page) => page.getByRole('alertdialog')
  const arrow = (page: Page) => page.getByRole('link', { name: en['builder.back'] })
  const entryUrl = (documentId: string) =>
    `**/admin/content-manager/collection-types/${LANDING_UID}/${documentId}*`
  const selectProse = (page: Page) => page.locator('[data-block-key]').first().click()
  const emptyTheBody = async (page: Page) => {
    await selectProse(page)
    await page.getByLabel('Body').fill('')
    await page.getByTestId('save-status').getByText(en['builder.save.incomplete']).waitFor()
  }

  /** Holds every save of the page until `release`; `sent` resolves once the first is on its way. */
  async function holdSaves(page: Page) {
    let release = () => {}
    const released = new Promise<void>((resolve) => (release = resolve))
    let markSent = () => {}
    const sent = new Promise<void>((resolve) => (markSent = resolve))
    await page.route('**/content-manager/collection-types/**', async (route) => {
      if (route.request().method() !== 'PUT') return route.fallback()
      markSent()
      await released
      await route.continue()
    })
    return { sent, release }
  }

  /** Runs `run` while the site has the logo cloud disabled, so the server refuses a save with one. */
  async function withLogoCloudDisabled(run: () => Promise<void>): Promise<void> {
    const settings = session.strapi.plugin('micelio').service<BlockSettingsService>('blockSettings')
    const site = await settings.siteOf('default')
    if (!site) throw new Error('the test app has no default site')
    await settings.save(site, 'logo-cloud', { enabled: false })
    try {
      await run()
    } finally {
      await settings.reset(site, 'logo-cloud')
    }
  }

  /** Asks the browser to reload, and dismisses the question it asks first; fails if none comes. */
  async function reloadAndStay(page: Page): Promise<void> {
    const asked = page.waitForEvent('dialog', { timeout: 10_000 })
    await page.evaluate('setTimeout(() => location.reload())')
    const question = await asked
    expect(question.type()).toBe('beforeunload')
    await question.dismiss()
  }

  it('leaves a saved page at once, by the arrow, by the keyboard and by a reload', async () => {
    const documentId = await newPage()
    const page = await open(documentId)
    const builderUrl = page.url()
    await selectProse(page)
    await page.getByLabel('Body').fill('Two')
    await eventually(() => page.getByTestId('save-status').textContent()).toContain(
      en['builder.save.saved']
    )

    await arrow(page).click()
    await page.waitForURL(entryUrl(documentId))
    expect(await dialogOf(page).count()).toBe(0)

    await page.goto(builderUrl)
    await page.locator('[data-block-key]').first().waitFor()
    await page.getByRole('heading', { level: 1, name: 'Keyboard page' }).click()
    await page.keyboard.press('Control+Shift+ArrowLeft')
    await page.waitForURL(entryUrl(documentId))
    expect(await dialogOf(page).count()).toBe(0)

    await page.goto(builderUrl)
    // A click first: the browser asks on an unload only of a page the user has touched.
    await selectProse(page)
    const questions: string[] = []
    page.on('dialog', (dialog) => {
      questions.push(dialog.type())
      void dialog.accept()
    })
    await page.reload()
    await page.locator('[data-block-key]').first().waitFor()
    expect(questions).toEqual([])
  })

  it('asks before leaving while a required field is empty, and Stay keeps the edit', async () => {
    const documentId = await newPage()
    const page = await open(documentId)
    const builderUrl = page.url()
    await emptyTheBody(page)

    // The same path and the same query is no departure.
    await page.evaluate(`new Promise((resolve) => {
      history.pushState({ ...history.state, idx: history.state.idx + 1 }, '', location.href)
      addEventListener('popstate', () => requestAnimationFrame(() => requestAnimationFrame(resolve)), { once: true })
      history.back()
    })`)
    expect(await dialogOf(page).count()).toBe(0)

    await arrow(page).click()
    const dialog = dialogOf(page)
    await dialog.getByText(en['leave.page.incomplete']).waitFor()
    await dialog.getByText(en['leave.page.title']).waitFor()
    expect(page.url()).toBe(builderUrl)
    // The focus goes into the dialog.
    await eventually(() =>
      page.evaluate<boolean>('Boolean(document.activeElement?.closest(\'[role="alertdialog"]\'))')
    ).toBe(true)
    await dialog.getByRole('button', { name: en['leave.stay'] }).click()
    await dialog.waitFor({ state: 'detached' })
    await eventually(() => focused(page)).toBe(en['builder.back'])
    // Nothing changed: the page, its selection and the edit.
    expect(page.url()).toBe(builderUrl)
    expect(await page.getByLabel('Body').inputValue()).toBe('')
    expect(await bodiesOf(documentId)).toEqual(['One'])

    // Esc is Stay.
    await arrow(page).click()
    await dialog.waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    await eventually(() => focused(page)).toBe(en['builder.back'])
    expect(page.url()).toBe(builderUrl)

    // The page goes on saving once the field has text.
    await page.getByLabel('Body').fill('Filled again')
    await eventually(() => bodiesOf(documentId)).toEqual(['Filled again'])
  })

  it("asks before leaving after a refused save, with the server's words, and leaves where the editor was going", async () => {
    const documentId = await newPage()
    const page = await open(documentId)
    // The palette has read the catalogue: the site disables the block afterwards.
    await page.locator('[data-block="logo-cloud"]').waitFor()
    await withLogoCloudDisabled(async () => {
      await page.locator('[data-block="logo-cloud"]').click()
      await page.getByRole('button', { name: en['builder.refusal.link'] }).waitFor()

      await page.getByRole('link', { name: en['status.title'], exact: true }).click()
      const dialog = dialogOf(page)
      await dialog.getByText(REFUSAL, { exact: false }).waitFor()
      await dialog.getByRole('button', { name: en['leave.leave'] }).click()
      await page.waitForURL(/\/admin\/plugins\/micelio(\/status)?$/)
      expect(await bodiesOf(documentId)).toEqual(['One'])
    })
  })

  it('asks before leaving when someone else saved the page', async () => {
    const documentId = await newPage()
    const page = await open(documentId)
    await selectProse(page)
    await session.strapi
      .documents(LANDING_UID as UID.ContentType)
      .update({ documentId, locale: 'en', data: { title: 'Saved by the other session' } as never })
    await page.getByLabel('Body').fill('My edit')
    await page.getByText(en['builder.conflict.title']).waitFor()

    await arrow(page).click()
    await dialogOf(page).getByText(en['leave.page.conflict']).waitFor()
    await dialogOf(page).getByRole('button', { name: en['leave.stay'] }).click()
    await dialogOf(page).waitFor({ state: 'detached' })
    expect(await page.getByLabel('Body').inputValue()).toBe('My edit')
    expect(await bodiesOf(documentId)).toEqual(['One'])
  })

  it('asks before leaving when their version could not be read', async () => {
    const documentId = await newPage()
    const page = await open(documentId)
    await selectProse(page)
    await session.strapi
      .documents(LANDING_UID as UID.ContentType)
      .update({ documentId, locale: 'en', data: { title: 'Saved by the other session' } as never })
    await page.getByLabel('Body').fill('My edit')
    await page.getByText(en['builder.conflict.title']).waitFor()

    await page.route('**/content-manager/collection-types/**', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
    )
    await page.getByRole('button', { name: en['builder.conflict.theirs'] }).click()
    await page.getByRole('alert').getByText(en['preview.error.entry']).waitFor()

    await page.getByRole('link', { name: en['status.title'], exact: true }).click()
    await dialogOf(page).getByRole('button', { name: en['leave.leave'] }).click()
    await page.waitForURL(/\/admin\/plugins\/micelio(\/status)?$/)
  })

  it('leaves by itself once a save in flight is answered, and the CMS holds the change', async () => {
    const documentId = await newPage()
    const page = await open(documentId)
    const builderUrl = page.url()
    const saves = await holdSaves(page)
    await selectProse(page)
    await page.getByLabel('Body').fill('Kept')
    await saves.sent

    await arrow(page).click()
    await dialogOf(page).getByText(en['leave.page.saving']).waitFor()
    expect(page.url()).toBe(builderUrl)

    saves.release()
    await page.waitForURL(entryUrl(documentId))
    expect(await dialogOf(page).count()).toBe(0)
    expect(await bodiesOf(documentId)).toEqual(['Kept'])
  })

  it('stays and says why when the save in flight is refused', async () => {
    const documentId = await newPage()
    const page = await open(documentId)
    const builderUrl = page.url()
    const saves = await holdSaves(page)
    await page.locator('[data-block="logo-cloud"]').waitFor()
    await withLogoCloudDisabled(async () => {
      await page.locator('[data-block="logo-cloud"]').click()
      await saves.sent

      await arrow(page).click()
      const dialog = dialogOf(page)
      await dialog.getByText(en['leave.page.saving']).waitFor()

      saves.release()
      await dialog.getByText(REFUSAL, { exact: false }).waitFor()
      expect(await dialog.getByText(en['leave.page.saving']).count()).toBe(0)
      expect(page.url()).toBe(builderUrl)
      await dialog.getByRole('button', { name: en['leave.stay'] }).click()
      await dialog.waitFor({ state: 'detached' })
      await eventually(async () => (await listed(page)).length).toBe(2)
    })
  })

  it("asks on the browser's Back, and the browser asks on a reload, with unsaved changes", async () => {
    const documentId = await newPage()
    const page = await open(documentId)
    // An entry of the admin behind the builder, so that Back is a navigation inside it.
    await page.goto(
      `${session.base}/admin/plugins/micelio/preview/${encodeURIComponent(LANDING_UID)}/${documentId}?locale=en`
    )
    await page.getByRole('link', { name: en['preview.entry.builder'] }).click()
    await page.waitForURL(/\/plugins\/micelio\/builder\//)
    await page.locator('[data-block-key]').first().waitFor()
    const builderUrl = page.url()
    await emptyTheBody(page)

    await reloadAndStay(page)
    expect(page.url()).toBe(builderUrl)
    expect(await page.getByLabel('Body').inputValue()).toBe('')

    await page.evaluate('history.back()')
    const dialog = dialogOf(page)
    await dialog.getByText(en['leave.page.incomplete']).waitFor()
    await dialog.getByRole('button', { name: en['leave.leave'] }).click()
    await page.waitForURL(/\/plugins\/micelio\/preview\//)
  })

  it('the dialog has no accessibility violation, in English and in Spanish', async () => {
    for (const [language, texts] of [
      [undefined, en],
      ['es', es],
    ] as const) {
      const page = await open(await newPage(), language)
      await selectProse(page)
      await page.getByLabel(texts['builder.field.body']).fill('')
      await page.getByTestId('save-status').getByText(texts['builder.save.incomplete']).waitFor()
      await page.getByRole('link', { name: texts['builder.back'] }).click()
      const dialog = dialogOf(page)
      await dialog.getByText(texts['leave.page.title']).waitFor()
      await dialog.getByText(texts['leave.page.incomplete']).waitFor()
      await dialog.getByRole('button', { name: texts['leave.stay'] }).waitFor()
      await dialog.getByRole('button', { name: texts['leave.leave'] }).waitFor()
      // The dialog fades in, and axe reads the colours as they are.
      await page.evaluate(
        'Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))).then(() => undefined)'
      )
      const results = await new AxeBuilder({ page })
        .include('[role="alertdialog"]')
        .withTags(WCAG_TAGS)
        .analyze()
      expect(
        results.violations.flatMap(({ id, nodes }) => nodes.map(({ target }) => ({ id, target })))
      ).toEqual([])
    }
  })
})
