// The cost meter: on the preview page and in the cost line of the edit view. The rest of the preview
// page is in `preview-page-frame.test.ts`.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Page } from 'playwright'
import en from '../../admin/src/translations/en.json'
import es from '../../admin/src/translations/es.json'
import type { PreviewSite } from '../strapi/preview-site'
import {
  eventually,
  LANDING_UID,
  PAGE_UID,
  SPANISH_EMAIL,
  text,
  usePreviewSession,
} from './preview-session'
import { entryOf } from '../element'

describe('the preview page in the admin', () => {
  const session = usePreviewSession()
  const { open, frameOf, saveDraft, violationsOf } = session
  let base: string
  let site: PreviewSite
  let documentId: string
  let landingId: string

  // Added after the session's own `beforeAll`, so it runs after it.
  beforeAll(() => {
    ;({ base, site, documentId, landingId } = session)
  })

  describe('the cost meter', () => {
    // `api::landing.landing` (test/strapi/app/src/api/landing/) is editorial, so it is measured at
    // publish. It has two sections; the budget of a page without a page type is 120 kB.
    const BUDGET = 120
    const landingPath = () => `${base}/admin/plugins/micelio/preview/${LANDING_UID}/${landingId}`
    const openLanding = (email?: string) => open(email, { path: landingPath() })
    const meterOf = (page: Page) => page.getByTestId('cost-meter')
    const measureAgain = async (page: Page) => {
      await page.getByRole('button', { name: en['cost.measureAgain'] }).click()
    }

    function weigh(each: number, base = 100): void {
      site.weight.baseKb = base
      site.weight.blockKb = each
    }

    afterEach(() => {
      site.weight.baseKb = 10
      site.weight.blockKb = 5
      site.weight.onDemandKb = undefined
      site.weight.queue = []
      site.weight.beforeRead = undefined
    })

    it('shows the weight against the budget when the page opens', async () => {
      weigh(5, 90)
      const page = await openLanding()
      await expect(page.getByTestId('cost-line').textContent()).resolves.toBe('10.0 kB of 120.0 kB')
      await expect(meterOf(page).getAttribute('data-level')).resolves.toBe('ok')
      await expect(page.getByTestId('cost-standing').textContent()).resolves.toBe(
        en['cost.level.ok']
      )
    })

    it.each([
      // [kB of each of the two blocks, the weight, the level]: the colour changes at 90 % (108 kB) and
      // past 100 % (120 kB), and a page exactly on its budget publishes.
      [53.95, '107.9', 'ok'],
      [54, '108.0', 'near'],
      [60, '120.0', 'near'],
      [60.05, '120.1', 'over'],
    ] as const)('with blocks of %d kB the blocks weigh %s kB: %s', async (each, total, level) => {
      weigh(each)
      const page = await openLanding()
      await eventually(() => meterOf(page).getAttribute('data-level')).toBe(level)
      await expect(page.getByTestId('cost-line').textContent()).resolves.toBe(
        `${total} kB of ${BUDGET}.0 kB`
      )
      await expect(violationsOf(page)).resolves.toEqual([])
    })

    it('turns at 90 % and past 100 % when the page is measured again, and not along the way', async () => {
      weigh(5)
      const page = await openLanding()
      const seen: string[] = []
      for (const [each, level] of [
        [53.95, 'ok'],
        [54, 'near'],
        [59, 'near'],
        [60.05, 'over'],
        [1, 'ok'],
      ] as const) {
        weigh(each)
        await measureAgain(page)
        await eventually(async () => {
          const current = await meterOf(page).getAttribute('data-level')
          const total = await page.getByTestId('cost-line').textContent()
          return `${current}:${total}`
        }).toBe(`${level}:${(each * 2).toFixed(1)} kB of ${BUDGET}.0 kB`)
        seen.push(level)
      }
      expect(seen).toEqual(['ok', 'near', 'near', 'over', 'ok'])
    })

    it('says in words that a page over its budget cannot be published', async () => {
      weigh(60.05)
      const page = await openLanding()
      await expect(page.getByTestId('cost-standing').textContent()).resolves.toBe(
        text(en, 'cost.level.over', { over: '0.1' })
      )
    })

    it('keeps the framework and the on-demand weight apart from the weight of the blocks', async () => {
      weigh(5, 90)
      site.weight.onDemandKb = { scene: 600 }
      const page = await openLanding()
      await expect(page.getByTestId('cost-line').textContent()).resolves.toBe('10.0 kB of 120.0 kB')
      await expect(meterOf(page).getAttribute('data-level')).resolves.toBe('ok')
      await expect(page.getByTestId('cost-framework').textContent()).resolves.toBe(
        text(en, 'cost.framework', { kb: '90.0' })
      )
      await expect(page.getByTestId('cost-on-demand').textContent()).resolves.toBe(
        text(en, 'cost.onDemand', { kb: '600.0' })
      )
    })

    it('lists the weight of each block on expand', async () => {
      weigh(5)
      site.weight.onDemandKb = { scene: 600 }
      const page = await openLanding()
      const details = page.locator('details', { hasText: en['cost.details'] })
      await details.locator('summary').click()
      const rows = details.locator('tbody tr')
      await expect(rows.count()).resolves.toBe(2)
      await expect(rows.nth(0).innerText()).resolves.toMatch(/1\s+prose\s+5\.0\s+–/)
      await expect(rows.nth(1).innerText()).resolves.toMatch(/2\s+scene\s+5\.0\s+600\.0/)
      await expect(violationsOf(page)).resolves.toEqual([])
    })

    it('measures again after a save', async () => {
      weigh(5)
      const page = await openLanding()
      await page.getByTestId('cost-line').waitFor()
      const before = site.weight.requests.length
      weigh(6)
      await saveDraft('Landing, saved for the meter', 'en', {
        uid: LANDING_UID,
        documentId: landingId,
      })
      try {
        await eventually(() => page.getByTestId('cost-line').textContent()).toBe(
          '12.0 kB of 120.0 kB'
        )
        expect(site.weight.requests.length).toBeGreaterThan(before)
      } finally {
        await saveDraft('Priced landing', 'en', { uid: LANDING_UID, documentId: landingId })
      }
    })

    it('stops asking for a type the CMS does not measure, also after a save', async () => {
      const answers: number[] = []
      const page = await open(undefined, {
        beforePreview: async (loggedIn) => {
          loggedIn.on('response', (response) => {
            if (response.url().includes('/micelio/budget/measure')) answers.push(response.status())
          })
        },
      })
      await frameOf(page).locator('[data-island="scene"]').waitFor()
      await eventually(() => answers).toEqual([400])
      const asked = site.weight.requests.length
      await saveDraft('Landing, saved for the meter')
      try {
        await eventually(() => frameOf(page).getByRole('heading', { level: 1 }).textContent()).toBe(
          'Landing, saved for the meter'
        )
        // Read the entry again, which gives the hook a new version, and wait for the answer.
        const read = page.waitForResponse((response) =>
          response.url().includes(`/content-manager/collection-types/${PAGE_UID}/${documentId}`)
        )
        await page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
        await read
        await page.evaluate('new Promise((resolve) => requestAnimationFrame(resolve))')
        await page.evaluate('new Promise((resolve) => requestAnimationFrame(resolve))')
        expect(site.weight.requests.length).toBe(asked)
        expect(answers).toEqual([400])
      } finally {
        await saveDraft('Landing')
      }
    })

    it('gives up on a frontend that never answers the weight route and says it cannot measure', async () => {
      weigh(5, 90)
      // The bound is 30 s; the page keeps the real timer and shortens it, as a clock would.
      site.weight.beforeRead = () => new Promise((resolve) => setTimeout(resolve, 5000))
      const page = await open(undefined, {
        path: landingPath(),
        beforePreview: async (loggedIn) => {
          await loggedIn.addInitScript(`(() => {
            const timeout = AbortSignal.timeout.bind(AbortSignal)
            AbortSignal.timeout = (ms) => timeout(Math.min(ms, 400))
          })()`)
        },
      })
      const alert = page.getByRole('alert').filter({ hasText: en['cost.error.unavailable'] })
      await eventually(() => alert.count()).toBe(1)
      await expect(page.getByTestId('cost-line').count()).resolves.toBe(0)
    })

    it('says so when the frontend cannot measure, and measures again on request', async () => {
      weigh(5, 90)
      site.weight.queue = [{ status: 500 }]
      const page = await openLanding()
      const alert = page.getByRole('alert').filter({ hasText: en['cost.error.unavailable'] })
      await eventually(() => alert.count()).toBe(1)
      await expect(violationsOf(page)).resolves.toEqual([])
      await measureAgain(page)
      await eventually(() => page.getByTestId('cost-line').textContent()).toBe(
        '10.0 kB of 120.0 kB'
      )
    })

    it('asks the weight route with the editor’s own grant, in the dynamic mode and the locale of the entry', async () => {
      weigh(5)
      site.weight.requests.length = 0
      const page = await openLanding()
      await page.getByTestId('cost-line').waitFor()
      const [seen] = site.weight.requests
      expect(seen?.query).toEqual({ mode: 'dynamic', locale: 'en' })
      // The grant the frame exchanged, in the cookie: the plugin minted none for the meter.
      expect(seen?.via).toBe('cookie')
      expect(seen?.grant).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(site.weight.requests.every((request) => request.via === 'cookie')).toBe(true)
      // The cookie is HttpOnly: the admin never holds the grant.
      expect(await page.content()).not.toContain(seen?.grant ?? 'no grant')
    })

    it('sends the grant to the frontend’s weight route and nowhere else, and the admin’s token not at all', async () => {
      weigh(5)
      const sent: { url: string; authorization: string | undefined }[] = []
      const page = await open(undefined, {
        path: landingPath(),
        beforePreview: async (opened) => {
          opened.on('request', (request) => {
            if (request.url().startsWith(`${site.origin}/api/preview/`)) {
              sent.push({ url: request.url(), authorization: request.headers().authorization })
            }
          })
        },
      })
      await page.getByTestId('cost-line').waitFor()
      expect(sent.length).toBeGreaterThan(0)
      expect(sent.every((request) => request.authorization === undefined)).toBe(true)
    })
  })

  describe('CostMeter', () => {
    const landingPath = () => `${base}/admin/plugins/micelio/preview/${LANDING_UID}/${landingId}`

    afterEach(() => {
      site.weight.co2Mg = undefined
    })

    it('shows the carbon estimate when the report carries it', async () => {
      site.weight.co2Mg = 123.46
      const page = await open(undefined, { path: landingPath() })
      await eventually(() => page.getByTestId('cost-co2').textContent()).toBe(
        text(en, 'cost.co2', { mg: '123.5' })
      )
      expect(en['cost.co2']).toContain('Estimate')
      await expect(violationsOf(page)).resolves.toEqual([])
      // Reported only: the weight and its standing are what they were.
      await expect(page.getByTestId('cost-standing').textContent()).resolves.toBe(
        en['cost.level.ok']
      )
      // A third Spanish login would trip the admin's login rate limit; the Spanish text is checked here.
      expect(es['cost.co2']).toMatch(/^Estimación: \{mg\} mg de CO2e/)
    })

    it('shows nothing when the report has no co2Mg', async () => {
      const page = await open(undefined, { path: landingPath() })
      await page.getByTestId('cost-line').waitFor()
      await expect(page.getByTestId('cost-co2').count()).resolves.toBe(0)
      await expect(page.getByText(en['cost.error.unavailable']).count()).resolves.toBe(0)
    })

    it('shows the estimate in the cost line of the edit view after Measure', async () => {
      site.weight.co2Mg = 80
      const page = await open(undefined, {
        path: `${base}/admin/content-manager/collection-types/${LANDING_UID}/${landingId}?plugins[i18n][locale]=en`,
      })
      await page.getByRole('button', { name: en['cost.panel.measure'] }).click()
      await eventually(() => page.getByTestId('cost-co2').textContent()).toBe(
        text(en, 'cost.co2', { mg: '80' })
      )
    })
  })

  describe('the cost line in the edit view', () => {
    const editPath = () =>
      `${base}/admin/content-manager/collection-types/${LANDING_UID}/${landingId}?plugins[i18n][locale]=en`
    const BUDGET = 120
    const lineOf = (page: Page) => page.getByTestId('cost-line')
    const measureButton = (page: Page, strings: Record<string, string> = en) =>
      page.getByRole('button', { name: entryOf(strings, 'cost.panel.measure') })

    /** Opens the edit view and presses **Measure**; the number is on the page when it returns. */
    async function measured(): Promise<Page> {
      const page = await open(undefined, { path: editPath() })
      await measureButton(page).click()
      await lineOf(page).waitFor()
      return page
    }

    function weigh(each: number, base = 10): void {
      site.weight.baseKb = base
      site.weight.blockKb = each
    }

    afterEach(() => {
      site.weight.baseKb = 10
      site.weight.blockKb = 5
      site.weight.queue = []
    })

    it('renders nothing on the frontend and asks for no token until Measure is pressed', async () => {
      weigh(5)
      site.weight.requests.length = 0
      const asked: string[] = []
      const page = await open(undefined, {
        path: editPath(),
        beforePreview: async (opened) => {
          opened.on('request', (request) => {
            const url = request.url()
            if (url.includes('/micelio/preview/token') || url.startsWith(site.origin)) {
              asked.push(url)
            }
          })
        },
      })
      await measureButton(page).waitFor()
      await page.waitForLoadState('networkidle')
      await expect(page.getByTestId('cost-never').textContent()).resolves.toBe(
        en['cost.panel.never']
      )
      await expect(lineOf(page).count()).resolves.toBe(0)
      await expect(page.locator('iframe').count()).resolves.toBe(0)
      expect(asked).toEqual([])
      expect(site.weight.requests).toEqual([])
    })

    it('shows what the saved draft weighs against its budget and when it was measured, after Measure', async () => {
      weigh(5)
      const page = await measured()
      await expect(lineOf(page).textContent()).resolves.toBe('10.0 kB of 120.0 kB')
      await expect(lineOf(page).getAttribute('data-level')).resolves.toBe('ok')
      // The time carries the seconds, so a second measurement reads as new.
      await expect(page.getByTestId('cost-measured-at').textContent()).resolves.toMatch(
        /^Measured .+\d:\d\d:\d\d.* Of the saved draft\.$/
      )
      await expect(violationsOf(page)).resolves.toEqual([])
    })

    it('asks the weight route with the editor’s grant, from a frame that is never shown and is gone after', async () => {
      weigh(5)
      site.weight.requests.length = 0
      const tokens: string[] = []
      const page = await open(undefined, {
        path: editPath(),
        beforePreview: async (opened) => {
          opened.on('request', (request) => {
            if (request.url().includes('/micelio/preview/token')) tokens.push(request.url())
          })
        },
      })
      await measureButton(page).click()
      await lineOf(page).waitFor()
      expect(tokens).toHaveLength(1)
      expect(site.weight.requests.length).toBeGreaterThan(0)
      expect(site.weight.requests.every((request) => request.via === 'cookie')).toBe(true)
      expect(site.weight.requests[0]?.query).toEqual({ mode: 'dynamic', locale: 'en' })
      // Nothing of the panel is in view, and once it has the number the frame is dropped.
      await expect(page.locator('iframe:visible').count()).resolves.toBe(0)
      await eventually(() => page.locator('iframe').count()).toBe(0)
    })

    it('turns at 90 % of the budget and past 100 %', async () => {
      for (const [each, level, total] of [
        [53.95, 'ok', '107.9'],
        [54, 'near', '108.0'],
        [60.05, 'over', '120.1'],
      ] as const) {
        weigh(each, 10)
        const page = await measured()
        await expect(lineOf(page).getAttribute('data-level')).resolves.toBe(level)
        await expect(lineOf(page).textContent()).resolves.toBe(`${total} kB of ${BUDGET}.0 kB`)
      }
    })

    it('keeps the last measurement after a save, says it is of an earlier save and measures again on request', async () => {
      weigh(5)
      const page = await measured()
      const first = await page.getByTestId('cost-measured-at').textContent()
      weigh(6)
      site.weight.requests.length = 0
      await page.getByRole('textbox', { name: 'title' }).fill('Landing, saved in the edit view')
      await page.getByRole('button', { name: 'Save', exact: true }).click()
      try {
        const stale = page.getByTestId('cost-measured-at')
        await eventually(() => stale.textContent()).toContain(en['cost.panel.stale'])
        // The save did not render the draft on the site by itself.
        await expect(lineOf(page).textContent()).resolves.toBe('10.0 kB of 120.0 kB')
        expect(site.weight.requests).toEqual([])
        // The line shows the server's time of the measurement to the second: the server's clock
        // (this process's `Date`, still running) moves on, so the second measurement is told apart
        // from the first however fast the save and the request are.
        vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true })
        vi.advanceTimersByTime(2000)
        await page.getByRole('button', { name: en['cost.measureAgain'] }).click()
        await eventually(() => lineOf(page).textContent()).toBe('12.0 kB of 120.0 kB')
        const second = await stale.textContent()
        expect(second).not.toBe(first)
        expect(second).toContain(en['cost.panel.saved'])
      } finally {
        vi.useRealTimers()
        await saveDraft('Priced landing', 'en', { uid: LANDING_UID, documentId: landingId })
      }
    })

    it('says a measurement made while the draft was saved elsewhere is of an earlier save', async () => {
      weigh(5)
      const page = await open(undefined, { path: editPath() })
      // The draft changes while the site renders it; the entry in this view still has the old save.
      site.weight.onRender = async () => {
        site.weight.onRender = undefined
        await saveDraft('Landing, saved while measuring', 'en', {
          uid: LANDING_UID,
          documentId: landingId,
        })
      }
      try {
        await measureButton(page).click()
        await lineOf(page).waitFor()
        await expect(page.getByTestId('cost-measured-at').textContent()).resolves.toContain(
          en['cost.panel.stale']
        )
      } finally {
        site.weight.onRender = undefined
        await saveDraft('Priced landing', 'en', { uid: LANDING_UID, documentId: landingId })
      }
    })

    it('links to the preview page, which has the whole meter', async () => {
      weigh(5)
      const page = await open(undefined, { path: editPath() })
      await page.getByRole('link', { name: en['cost.panel.open'] }).click()
      await page.waitForURL(/\/plugins\/micelio\/preview\//)
      await page.getByTestId('cost-meter').waitFor()
    })

    it('says so when the frontend cannot measure the page, and Measure tries again', async () => {
      weigh(5)
      site.weight.queue = [{ status: 500 }]
      const page = await open(undefined, { path: editPath() })
      await measureButton(page).click()
      const alert = page.getByRole('alert').filter({ hasText: en['cost.error.unavailable'] })
      await eventually(() => alert.count()).toBe(1)
      await page.getByRole('button', { name: en['cost.measureAgain'] }).click()
      await lineOf(page).waitFor()
      await expect(alert.count()).resolves.toBe(0)
    })

    it('says a previewed type has no budget when Measure finds it is not measured', async () => {
      const page = await open(undefined, {
        path: `${base}/admin/content-manager/collection-types/${PAGE_UID}/${documentId}?plugins[i18n][locale]=en`,
      })
      await measureButton(page).click()
      const notice = page.getByText(en['cost.panel.unsupported'])
      await eventually(() => notice.count()).toBe(1)
      await expect(lineOf(page).count()).resolves.toBe(0)
    })

    it('is in Spanish for an admin whose language is Spanish', async () => {
      weigh(60.05, 10)
      const spanish = await open(SPANISH_EMAIL, { path: editPath() })
      await expect(spanish.getByTestId('cost-never').textContent()).resolves.toBe(
        es['cost.panel.never']
      )
      await measureButton(spanish, es).click()
      await lineOf(spanish).waitFor()
      await expect(lineOf(spanish).textContent()).resolves.toBe(
        text(es, 'cost.line', { total: '120,1', budget: '120,0' })
      )
      const stamp = (await spanish.getByTestId('cost-measured-at').textContent()) ?? ''
      expect(stamp).toContain(text(es, 'cost.panel.saved'))
      await expect(violationsOf(spanish)).resolves.toEqual([])
    })
  })
})
