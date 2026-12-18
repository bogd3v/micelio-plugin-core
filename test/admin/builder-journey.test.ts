import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { resolve } from 'node:path'
import type { UID } from '@strapi/strapi'
import type { Locator, Page } from 'playwright'
import { SITE_UID } from '../../server/src/constants/site'
import { BROCHURE_UID, eventually, useBuilderSession } from './builder-session'
import { solidPng } from '../strapi/png'

// The landing journey (issue #213): an editor makes a landing, from the page they start on to
// "Send to review", on roles and accessible names only, by pointer and by keyboard. It runs twice:
// on a new page and on a page stored in the shape of the last release. It records how long each
// step took and how many interactions it asked for (`docs/guide/landing-journey.md`); no time fails
// it. An issue that gives the editor something new to do adds its step to `compose`.
//
// One interaction is one click, one key press (a chord is one) or one text entered in a field.

const RESULTS = resolve('test-results/landing-journey.json')

type Input = 'pointer' | 'keyboard' | 'both'

interface StepRecord {
  step: string
  input: Input
  interactions: number
  seconds: number
}

interface StoredPage {
  documentId: string
  editorial: { state: string }
  sections: {
    __component: string
    id: number
    title: string
    text?: string | null
    variant?: string
    media?: { name: string; alternativeText: string | null } | null
    items?: { title: string }[]
  }[]
}

/** The page as a fixture holds it: what the CMS stores, without row ids. */
interface LastReleasePage {
  release: string
  title: string
  slug: string
  sections: object[]
}

// The fields of `section.link` in the test app of the last release.
const LINK_FIELDS = ['label', 'url']

const lastRelease = JSON.parse(
  readFileSync(resolve('test/fixtures/landing-last-release.json'), 'utf8')
) as LastReleasePage

const listPath = `/admin/content-manager/collection-types/${BROCHURE_UID}`
const viewport = { width: 1920, height: 1200 }

/** The hands of the editor: every method is what a person does, and is counted. */
function editorOn(page: Page) {
  let interactions = 0
  const press = async (key: string) => {
    interactions += 1
    await page.keyboard.press(key)
  }
  return {
    press,
    click: async (target: Locator) => {
      interactions += 1
      await target.click()
    },
    fill: async (target: Locator, text: string) => {
      interactions += 1
      await target.fill(text)
    },
    /** Presses `key` (Tab or Shift+Tab) until `target` has focus. */
    reach: async (target: Locator, key = 'Tab', limit = 80) => {
      for (let presses = 0; presses < limit; presses++) {
        const hasFocus = await target.evaluate(
          (element: { matches: (selector: string) => boolean }) => element.matches(':focus')
        )
        if (hasFocus) return
        await press(key)
      }
      throw new Error(`${key} did not reach ${String(target)} in ${limit} presses`)
    },
    taken: () => interactions,
  }
}

type Editor = ReturnType<typeof editorOn>

describe('the landing journey', () => {
  // Before the session's boot: the fixture type reads it when Strapi loads it.
  beforeAll(() => {
    process.env.MICELIO_TEST_LANDING_JOURNEY = 'true'
  })
  const session = useBuilderSession()
  const runs: Record<string, { steps: StepRecord[] }> = {}

  afterAll(() => {
    delete process.env.MICELIO_TEST_LANDING_JOURNEY
    mkdirSync(resolve('test-results'), { recursive: true })
    writeFileSync(RESULTS, `${JSON.stringify({ runs }, null, 2)}\n`)
  })

  const panel = (page: Page) => page.getByRole('complementary', { name: 'Selected block' })
  const nothingSelected = (page: Page) =>
    panel(page).getByText('Select a block in the page or in the list to edit it.').waitFor()
  const palette = (page: Page, name: string) =>
    page
      .getByRole('complementary', { name: 'Block palette' })
      .getByRole('button', { name: new RegExp(`^${name}`) })
  const rows = (page: Page) =>
    page.getByRole('region', { name: /^Page blocks/ }).getByRole('button')

  async function storedBy(title: string): Promise<StoredPage | undefined> {
    const [found] = (await session.strapi.documents(BROCHURE_UID as UID.ContentType).findMany({
      locale: 'en',
      status: 'draft',
      filters: { title },
      populate: {
        editorial: true,
        sections: {
          on: {
            'section.hero': { populate: ['media'] },
            'section.feature-grid': { populate: ['items'] },
            'section.cta': true,
          },
        },
      },
    } as never)) as unknown as StoredPage[]
    return found
  }

  /**
   * Puts an image nobody described yet in the Media Library, as the session's first admin: the
   * upload is what the journey starts from, not one of its steps. Call it after `signIn`.
   */
  async function uploadImage(name: string): Promise<void> {
    const login = await fetch(`${session.base}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'keys-1@example.com', password: 'Password1234' }),
    })
    const { data } = (await login.json()) as { data: { token: string } }
    const form = new FormData()
    form.append('files', new Blob([new Uint8Array(solidPng(8, 8))], { type: 'image/png' }), name)
    const response = await fetch(`${session.base}/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${data.token}` },
      body: form,
    })
    expect(response.status).toBe(201)
  }

  /** Runs one step of the journey and records what it took, its waits included. */
  function recorderOf(run: string, editor: Editor) {
    const steps: StepRecord[] = []
    runs[run] = { steps }
    return async (step: string, input: Input, act: () => Promise<void>) => {
      const before = editor.taken()
      const start = performance.now()
      await act()
      steps.push({
        step,
        input,
        interactions: editor.taken() - before,
        seconds: Math.round((performance.now() - start) / 10) / 100,
      })
    }
  }

  /** From the preview of the page, which the edit view's header opens, into the builder. */
  async function openTheBuilder(page: Page, editor: Editor): Promise<void> {
    await editor.click(page.getByRole('button', { name: 'Preview', exact: true }))
    await editor.click(page.getByRole('link', { name: 'Open in the builder' }))
    await page.getByRole('region', { name: /^Page blocks/ }).waitFor()
    await palette(page, 'Hero').waitFor()
  }

  /**
   * The steps both runs share: from the builder, open on a page with `before` blocks and nothing
   * selected, to the page in review.
   */
  async function compose(
    page: Page,
    editor: Editor,
    step: ReturnType<typeof recorderOf>,
    options: { title: string; image: string; before: number }
  ): Promise<StoredPage> {
    const { before } = options
    await eventually(() => rows(page).count()).toBe(before)

    await step('Insert a hero and write its title', 'pointer', async () => {
      await editor.click(palette(page, 'Hero'))
      await editor.fill(panel(page).getByRole('textbox', { name: 'Title' }), 'Grow with us')
      await eventually(() => rows(page).count()).toBe(before + 1)
    })

    await step('Insert a feature grid from the search', 'keyboard', async () => {
      await editor.press('Escape')
      await nothingSelected(page)
      await editor.press('/')
      const search = page.getByRole('searchbox', { name: 'Search blocks' })
      await editor.fill(search, 'Feature')
      await editor.reach(palette(page, 'Feature grid'))
      await editor.press('Enter')
      await panel(page).getByRole('heading', { name: 'Feature grid' }).waitFor()
    })

    await step('Add three items to the grid', 'both', async () => {
      for (const [index, title] of ['Soil', 'Water', 'Light'].entries()) {
        await editor.click(panel(page).getByRole('button', { name: '+ Add an item' }))
        await panel(page)
          .getByText(`Item ${index + 1}`, { exact: true })
          .waitFor()
        await editor.fill(panel(page).getByRole('textbox', { name: 'Title' }), title)
        await editor.press('Escape')
        await panel(page)
          .getByRole('button', { name: `Item ${index + 1}`, exact: true })
          .waitFor()
      }
    })

    await step('Insert a call to action and write its title', 'pointer', async () => {
      await editor.click(page.getByRole('button', { name: 'clear' }))
      await editor.click(palette(page, 'Cta'))
      await panel(page).getByRole('heading', { name: 'Cta' }).waitFor()
      await editor.fill(panel(page).getByRole('textbox', { name: 'Title' }), 'Join the garden')
      await eventually(() => rows(page).count()).toBe(before + 3)
    })

    await step('Move the call to action above the grid', 'keyboard', async () => {
      await editor.press('Escape')
      await nothingSelected(page)
      await editor.press(String(before + 3))
      await panel(page).getByRole('heading', { name: 'Cta' }).waitFor()
      await editor.press('Alt+ArrowUp')
      await eventually(async () => (await rows(page).allTextContents()).slice(before)).toEqual([
        expect.stringContaining('Hero'),
        expect.stringContaining('Cta'),
        expect.stringContaining('Feature grid'),
      ])
    })

    await step('Edit the text of the hero in the panel', 'pointer', async () => {
      await editor.click(rows(page).nth(before))
      await panel(page).getByRole('heading', { name: 'Hero' }).waitFor()
      await editor.fill(
        // The hero's own text comes before the text of its badge, a part (#401).
        panel(page).getByRole('textbox', { name: 'Text' }).first(),
        'A shared plot, open every Saturday.'
      )
    })

    await step('Set the variant of the hero', 'keyboard', async () => {
      const split = panel(page)
        .getByRole('group', { name: 'Variant' })
        .getByRole('button', { name: /^split$/i })
      await editor.reach(split, 'Shift+Tab')
      await editor.press('Space')
      await eventually(() => split.getAttribute('aria-pressed')).toBe('true')
    })

    await step('Add an image and its alternative text', 'both', async () => {
      const media = panel(page).getByRole('group', { name: 'Media', exact: true })
      await editor.click(media.getByRole('button', { name: 'Choose a file' }))
      const dialog = page.getByRole('dialog')
      await editor.click(dialog.getByRole('checkbox', { name: new RegExp(options.image) }))
      await editor.click(dialog.getByRole('button', { name: 'Finish' }))
      await dialog.waitFor({ state: 'hidden' })
      const alt = media.getByRole('textbox', { name: 'Alternative text' })
      await editor.fill(alt, 'Raised beds full of lettuce')
      // The text is the file's own, written when the field is left.
      const written = page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' && response.url().includes('/upload/files/')
      )
      await editor.press('Tab')
      expect((await written).status()).toBe(200)
    })

    await step('Save', 'keyboard', async () => {
      await editor.press('Control+s')
      await eventually(async () => {
        const stored = await storedBy(options.title)
        return stored?.sections.slice(before).map((section) => ({
          component: section.__component,
          title: section.title,
          text: section.text ?? null,
          variant: section.variant,
          media: section.media
            ? { name: section.media.name, alt: section.media.alternativeText }
            : null,
          items: section.items?.map(({ title }) => title),
        }))
      }).toEqual([
        {
          component: 'section.hero',
          title: 'Grow with us',
          text: 'A shared plot, open every Saturday.',
          variant: 'split',
          media: { name: options.image, alt: 'Raised beds full of lettuce' },
        },
        { component: 'section.cta', title: 'Join the garden', text: null, media: null },
        {
          component: 'section.feature-grid',
          media: null,
          title: null,
          text: null,
          items: ['Soil', 'Water', 'Light'],
        },
      ])
      await page
        .getByRole('status')
        .filter({ hasText: /^Saved$/ })
        .waitFor()
    })

    await step('Send to review', 'pointer', async () => {
      await editor.click(page.getByRole('button', { name: 'Send to review' }))
      const dialog = page.getByRole('dialog', { name: 'Send to review' })
      await editor.click(dialog.getByRole('button', { name: 'Send to review' }))
      await dialog.waitFor({ state: 'hidden' })
      await page.getByRole('main').getByText('In review', { exact: true }).waitFor()
    })

    const stored = await storedBy(options.title)
    expect(stored?.editorial.state).toBe('in_review')
    return stored!
  }

  it('makes a landing from New page to Send to review', async () => {
    const title = 'Community garden'
    const page = await session.signIn(listPath, { viewport })
    await uploadImage('garden-new.png')
    const editor = editorOn(page)
    const step = recorderOf('new-page', editor)

    await step('Start a new page', 'pointer', async () => {
      await editor.click(page.getByRole('link', { name: 'Create new entry' }).first())
      await editor.click(page.getByRole('button', { name: 'New page from a template…' }))
      // Strapi's create view counts as changed before anything is typed, and asks before leaving.
      await editor.click(
        page
          .getByRole('alertdialog', { name: 'Confirmation' })
          .getByRole('button', { name: 'Confirm' })
      )
      await page.getByRole('heading', { name: 'New page', exact: true }).waitFor()
      await editor.click(page.getByRole('radio', { name: /Empty page/ }))
      await editor.click(page.getByRole('button', { name: 'Create an empty page' }))
      await editor.fill(page.getByRole('textbox', { name: 'title' }), title)
      // Strapi proposes a slug of its own; the save needs it.
      await eventually(() => page.getByRole('textbox', { name: 'slug' }).inputValue()).not.toBe('')
      await editor.click(page.getByRole('combobox', { name: 'site' }))
      await editor.click(page.getByRole('option', { name: /Micelio/ }))
      await editor.click(page.getByRole('button', { name: 'Save', exact: true }))
      await openTheBuilder(page, editor)
    })

    await compose(page, editor, step, { title, image: 'garden-new.png', before: 0 })
  }, 240_000)

  it('makes the same landing on a page stored in the shape of the last release', async () => {
    const { title, slug, sections } = lastRelease
    const site = (await session.strapi.documents(SITE_UID).findFirst()) as { documentId: string }
    const documents = session.strapi.documents(BROCHURE_UID)
    const { documentId } = await documents.create({
      locale: 'en',
      // `width` is the host's default: the block does not expose it, so no write may name it.
      data: {
        title,
        slug,
        site: site.documentId,
        sections: JSON.parse(
          JSON.stringify(sections, (key, value: unknown) => (key === 'width' ? undefined : value))
        ) as object[],
      } as never,
    })
    const read = async () =>
      (
        (await documents.findOne({
          documentId,
          locale: 'en',
          status: 'draft',
          populate: {
            sections: {
              on: {
                // A link holds the fields of the last release: what #401 added to the test app's
                // `section.link` (its icon and booleans) is not read.
                'section.hero': {
                  populate: {
                    primaryLink: { fields: LINK_FIELDS },
                    secondaryLink: { fields: LINK_FIELDS },
                    media: true,
                    background: true,
                  },
                },
                'section.feature-grid': { populate: { items: { populate: ['icon'] } } },
                'section.cta': {
                  populate: {
                    primaryLink: { fields: LINK_FIELDS },
                    secondaryLink: { fields: LINK_FIELDS },
                  },
                },
              },
            },
          },
        } as never)) as unknown as { sections: object[] }
      ).sections
    const withoutRowIds = (value: unknown): unknown =>
      JSON.parse(JSON.stringify(value, (key, inner: unknown) => (key === 'id' ? undefined : inner)))
    // What the database holds is what the last release left in it, before the builder opens it.
    expect(withoutRowIds(await read())).toEqual(sections)

    const page = await session.signIn(listPath, { viewport })
    await uploadImage('garden-stored.png')
    const editor = editorOn(page)
    const step = recorderOf('last-release', editor)

    await step('Open the stored page', 'pointer', async () => {
      await editor.click(page.getByRole('gridcell', { name: title, exact: true }))
      await openTheBuilder(page, editor)
    })

    await compose(page, editor, step, {
      title,
      image: 'garden-stored.png',
      before: sections.length,
    })

    // The blocks the last release stored are still there, as it stored them.
    expect(withoutRowIds((await read()).slice(0, sections.length))).toEqual(sections)
  }, 240_000)
})
