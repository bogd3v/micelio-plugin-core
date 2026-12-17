import { describe, expect, it } from 'vitest'
import type { UID } from '@strapi/strapi'
import type { Locator } from 'playwright'
import { eventually, useBuilderSession } from './builder-session'

// The page of micelio-cms: `shared.rich-text` (prose) has a Markdown `body`, and the items of
// `section.faq` a Markdown `answer` (#208).
const PAGE_UID = 'api::page.page'

const BLOCK_BUTTONS = ['Bold', 'Italic', 'Link', 'Heading 2', 'Heading 3', 'Code']

// Selects `text` inside a field of one line, with the keyboard, as an editor does.
async function selectText(field: Locator, text: string): Promise<void> {
  const start = (await field.inputValue()).indexOf(text)
  await field.focus()
  const keyboard = field.page().keyboard
  await keyboard.press('Control+Home')
  for (let step = 0; step < start; step += 1) await keyboard.press('ArrowRight')
  for (let step = 0; step < text.length; step += 1) await keyboard.press('Shift+ArrowRight')
}

// The Markdown toolbar of a `richtext` field (#208).
describe('the Markdown toolbar in the block panel', () => {
  const session = useBuilderSession()

  const storedBody = async (documentId: string) => {
    const found = (await session.strapi.documents(PAGE_UID as UID.ContentType).findOne({
      documentId,
      locale: 'en',
      populate: { sections: true },
    } as never)) as unknown as { sections: { body?: string }[] }
    return found.sections[0]?.body
  }

  it('wraps the selection in bold, italic and a link and saves the Markdown', async () => {
    const documentId = await session.seed(
      PAGE_UID,
      [{ __component: 'shared.rich-text', body: 'Run it on your machine' }],
      'markdown',
      { slug: 'markdown' }
    )
    const page = await session.open(PAGE_UID, documentId)
    await page
      .getByRole('region', { name: /Page blocks/ })
      .locator('[data-block-key]')
      .first()
      .click()
    const body = page.getByRole('textbox', { name: 'Body' })
    const toolbar = page.getByRole('toolbar', { name: 'Markdown formatting' })
    await toolbar.getByText('Markdown', { exact: true }).waitFor()

    await selectText(body, 'Run')
    await toolbar.getByRole('button', { name: 'Bold' }).click()
    await eventually(() => body.inputValue()).toBe('**Run** it on your machine')
    await selectText(body, 'machine')
    await toolbar.getByRole('button', { name: 'Italic' }).click()
    await eventually(() => body.inputValue()).toBe('**Run** it on your _machine_')

    await selectText(body, 'it')
    await toolbar.getByRole('button', { name: 'Link' }).click()
    const dialog = page.getByRole('dialog', { name: 'Insert a link' })
    const address = dialog.getByRole('textbox', { name: 'Address' })
    // Only https, mailto and a path of the site.
    await address.fill('javascript:alert(1)')
    await dialog.getByRole('button', { name: 'Insert' }).click()
    await dialog.getByText('The address starts with https://, mailto: or /.').waitFor()
    await address.fill('https://example.com/run')
    await dialog.getByRole('button', { name: 'Insert' }).click()
    await dialog.waitFor({ state: 'detached' })
    await eventually(() => body.inputValue()).toBe(
      '**Run** [it](https://example.com/run) on your _machine_'
    )

    // With nothing selected, the markers go in with the caret between them; typing still works.
    await body.focus()
    await page.keyboard.press('Control+End')
    await page.keyboard.type(' now ')
    await toolbar.getByRole('button', { name: 'Bold' }).click()
    await page.keyboard.type('fast')
    await eventually(() => body.inputValue()).toBe(
      '**Run** [it](https://example.com/run) on your _machine_ now **fast**'
    )
    await eventually(() => storedBody(documentId)).toBe(
      '**Run** [it](https://example.com/run) on your _machine_ now **fast**'
    )
  })

  it("offers headings and code on a block's field and not on an item's", async () => {
    const documentId = await session.seed(
      PAGE_UID,
      [
        { __component: 'shared.rich-text', body: 'Intro' },
        {
          __component: 'section.faq',
          title: 'Questions',
          variant: 'list',
          items: [{ question: 'Why?', answer: 'Because.' }],
        },
      ],
      'levels',
      { slug: 'levels' }
    )
    const page = await session.open(PAGE_UID, documentId)
    const list = page.getByRole('region', { name: /Page blocks/ }).locator('[data-block-key]')
    await list.first().click()
    const blockToolbar = page.getByRole('toolbar', { name: 'Markdown formatting' })
    await blockToolbar.waitFor()
    await expect(blockToolbar.getByRole('button').count()).resolves.toBe(6)
    for (const name of BLOCK_BUTTONS) {
      await expect(blockToolbar.getByRole('button', { name, exact: true }).count()).resolves.toBe(1)
    }
    await expect(page.getByTestId('markdown-item-hint').count()).resolves.toBe(0)
    await selectText(page.getByRole('textbox', { name: 'Body' }), 'Intro')
    await blockToolbar.getByRole('button', { name: 'Heading 2' }).click()
    await eventually(() => page.getByRole('textbox', { name: 'Body' }).inputValue()).toBe(
      '## Intro'
    )

    await list.nth(1).click()
    await page.getByRole('button', { name: 'Item 1' }).click()
    const itemToolbar = page.getByRole('toolbar', { name: 'Markdown formatting' })
    await itemToolbar.waitFor()
    await expect(itemToolbar.getByRole('button').count()).resolves.toBe(3)
    for (const name of BLOCK_BUTTONS) {
      const count = ['Bold', 'Italic', 'Link'].includes(name) ? 1 : 0
      await expect(itemToolbar.getByRole('button', { name, exact: true }).count()).resolves.toBe(
        count
      )
    }
    await expect(page.getByTestId('markdown-item-hint').textContent()).resolves.toBe(
      'Headings and code are not offered inside an item (the block owns its hierarchy).'
    )
    // The hint describes the field to assistive technology.
    const describedBy = await page
      .getByRole('textbox', { name: 'Answer' })
      .getAttribute('aria-describedby')
    expect(describedBy).toContain(await page.getByTestId('markdown-item-hint').getAttribute('id'))
  })
})
