// The preview page: its frame, its toolbar, what it says when the site does not answer, and its
// Spanish strings. The cost meter is in `preview-page-cost.test.ts`.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Frame, Page } from 'playwright'
import en from '../../admin/src/translations/en.json'
import es from '../../admin/src/translations/es.json'
import { READY_WAIT_SECONDS } from '../../admin/src/utils/previewPane'
import type { PreviewSite } from '../strapi/preview-site'
import {
  eventually,
  LANDING_UID,
  PAGE_UID,
  READER_EMAIL,
  SPANISH_EMAIL,
  text,
  usePreviewSession,
} from './preview-session'
import type { PageElement } from './page-dom'

// What the admin sandbox attribute of the frame must be (ADR-0019, section 5).
const SANDBOX = 'allow-scripts allow-same-origin allow-forms'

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

  it('opens the landing, loads its draft in a sandboxed frame and keeps the token off the page', async () => {
    const page = await open()
    const frame = frameOf(page)
    await expect(frame.getByRole('heading', { level: 1 }).textContent()).resolves.toBe('Landing')
    await expect(frame.locator('[data-island="scene"]').count()).resolves.toBe(1)
    await expect(page.locator('iframe[title^="Preview of"]').getAttribute('sandbox')).resolves.toBe(
      SANDBOX
    )
    expect(site.exchanges).toBeGreaterThan(0)
    // The frame ends on the draft route, not on `/_preview?token=…`.
    const urls = page.frames().map((candidate) => candidate.url())
    expect(urls.some((url) => url.startsWith(`${site.origin}/drafts/pages/${documentId}`))).toBe(
      true
    )
    expect(urls.filter((url) => url.includes('token='))).toEqual([])
    await expect(violationsOf(page)).resolves.toEqual([])
  })

  it('switches to the static site and shows the alternative of the island, keeping one frame', async () => {
    const page = await open()
    await frameOf(page).locator('[data-island="scene"]').waitFor()
    await page.getByLabel('As static site').check()
    const alternative = frameOf(page).locator('[data-static-alternative] img')
    await expect(alternative.getAttribute('alt')).resolves.toBe('A spinning globe')
    await expect(frameOf(page).locator('[data-island]').count()).resolves.toBe(0)
    // The old frame leaves once the new one is in view.
    await eventually(() => page.locator('iframe[title^="Preview of"]').count()).toBe(1)
    await expect(violationsOf(page)).resolves.toEqual([])
    await page.getByLabel('As static site').uncheck()
    await frameOf(page).locator('[data-island="scene"]').waitFor()
  })

  it('reloads the preview once when the draft is saved, without asking for a new token', async () => {
    const page = await open()
    await frameOf(page).locator('[data-island="scene"]').waitFor()
    const loads = site.draftLoads
    const exchanges = site.exchanges
    await saveDraft('Landing, saved')
    await eventually(() => frameOf(page).getByRole('heading', { level: 1 }).textContent()).toBe(
      'Landing, saved'
    )
    // Read the entry once more and wait for the answer: a second reload would have started by then.
    const read = page.waitForResponse((response) =>
      response.url().includes(`/content-manager/collection-types/${PAGE_UID}/${documentId}`)
    )
    await page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    await read
    await page.evaluate('new Promise((resolve) => requestAnimationFrame(resolve))')
    expect(site.draftLoads - loads).toBe(1)
    expect(site.exchanges).toBe(exchanges)
    await saveDraft('Landing')
  })

  it('reloads once on the first save after a switch of locale', async () => {
    const page = await open()
    const heading = () => frameOf(page).getByRole('heading', { level: 1 }).textContent()
    await frameOf(page).locator('[data-island="scene"]').waitFor()
    try {
      // A save before the switch, so the page has handled one: the count of the other locale starts at 0.
      await saveDraft('Landing, saved')
      await eventually(heading).toBe('Landing, saved')
      await page.getByLabel('Locale').selectOption('es')
      await eventually(heading).toBe('Página de inicio')
      const loads = site.draftLoads
      await saveDraft('Página, guardada', 'es')
      await eventually(heading).toBe('Página, guardada')
      // Read the entry once more and wait for the answer: a second reload would have started by then.
      const read = page.waitForResponse((response) =>
        response.url().includes(`/content-manager/collection-types/${PAGE_UID}/${documentId}`)
      )
      await page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
      await read
      await page.evaluate('new Promise((resolve) => requestAnimationFrame(resolve))')
      expect(site.draftLoads - loads).toBe(1)
    } finally {
      await saveDraft('Landing')
      await saveDraft('Página de inicio', 'es')
    }
  })

  it('asks for a new token and loads the frame again before the grant ends', async () => {
    // The timers of the page are the clock's, so the 14 minutes pass at once.
    const page = await open(undefined, { beforePreview: (opened) => opened.clock.install() })
    await frameOf(page).locator('[data-island="scene"]').waitFor()
    const exchanges = site.exchanges
    await page.clock.fastForward('14:05')
    await eventually(() => site.exchanges).toBe(exchanges + 1)
    await eventually(() => page.locator('main iframe').count()).toBe(1)
    await frameOf(page).locator('[data-island="scene"]').waitFor()
  })

  describe('motion', () => {
    const fadeOf = (page: Page) =>
      page.evaluate(
        'getComputedStyle(document.querySelector(\'iframe[title^="Preview of"]\')).transitionDuration'
      )

    it('cross-fades in 320 ms', async () => {
      const page = await open()
      await frameOf(page).locator('[data-island="scene"]').waitFor()
      await expect(fadeOf(page)).resolves.toBe('0.32s')
    })

    it('cross-fades in 1 ms with prefers-reduced-motion', async () => {
      const page = await open(undefined, { reducedMotion: 'reduce' })
      await frameOf(page).locator('[data-island="scene"]').waitFor()
      await expect(fadeOf(page)).resolves.toBe('0.001s')
    })
  })

  describe('the toolbar', () => {
    it('sets the width of the frame with the buttons and with the shortcuts', async () => {
      const page = await open()
      await frameOf(page).locator('[data-island="scene"]').waitFor()
      const widthOf = () =>
        page
          .locator('iframe[title^="Preview of"]')
          .evaluate((element: PageElement) => element.getBoundingClientRect().width)
      await page.getByRole('button', { name: 'Phone' }).click()
      await eventually(widthOf).toBe(320)
      await page.getByRole('button', { name: 'Tablet' }).click()
      await eventually(widthOf).toBe(768)
      await page.keyboard.press('Control+Shift+Digit1')
      await expect(
        page.getByRole('button', { name: 'Phone' }).getAttribute('aria-pressed')
      ).resolves.toBe('true')
      await eventually(widthOf).toBe(320)
      await page.keyboard.press('Control+Shift+Digit3')
      await expect(
        page.getByRole('button', { name: 'Desktop' }).getAttribute('aria-pressed')
      ).resolves.toBe('true')
    })

    it('toggles the static site with its shortcut, and never inside a field', async () => {
      const page = await open()
      await frameOf(page).locator('[data-island="scene"]').waitFor()
      const toggle = page.getByLabel('As static site')
      await page.keyboard.press('Control+Shift+KeyS')
      await expect(toggle.isChecked()).resolves.toBe(true)
      await page.keyboard.press('Control+Shift+KeyS')
      await expect(toggle.isChecked()).resolves.toBe(false)
      // The locale select is a field: the keys belong to it.
      await page.getByLabel('Locale').focus()
      await page.keyboard.press('Control+Shift+KeyS')
      await page.keyboard.press('Control+Shift+Digit1')
      await expect(toggle.isChecked()).resolves.toBe(false)
      await expect(
        page.getByRole('button', { name: 'Phone' }).getAttribute('aria-pressed')
      ).resolves.toBe('false')
    })

    it('shows the other locale of the entry with a token of its own', async () => {
      const page = await open()
      await frameOf(page).locator('[data-island="scene"]').waitFor()
      const exchanges = site.exchanges
      await page.getByLabel('Locale').selectOption('es')
      await eventually(() => frameOf(page).getByRole('heading', { level: 1 }).textContent()).toBe(
        'Página de inicio'
      )
      expect(site.exchanges).toBe(exchanges + 1)
    })

    it('loads the preview again with a new token on Reload', async () => {
      const page = await open()
      await frameOf(page).locator('[data-island="scene"]').waitFor()
      const exchanges = site.exchanges
      await page.getByRole('button', { name: 'Reload' }).click()
      await eventually(() => site.exchanges).toBe(exchanges + 1)
      await eventually(() => page.locator('iframe[title^="Preview of"]').count()).toBe(1)
    })
  })

  describe('a frontend that speaks no version this plugin speaks', () => {
    it('says so, keeps a plain preview and loads it anew after a save', async () => {
      site.speaks = [2]
      try {
        const page = await open()
        await frameOf(page).locator('[data-island="scene"]').waitFor()
        const notice = page.getByRole('status').filter({ hasText: en['preview.upgrade.title'] })
        await expect(notice.textContent()).resolves.toContain('versions 2')
        const exchanges = site.exchanges
        await saveDraft('Landing, again')
        await eventually(() => frameOf(page).getByRole('heading', { level: 1 }).textContent()).toBe(
          'Landing, again'
        )
        // `load-draft` was not sent: the frame was loaded anew with a new token.
        expect(site.exchanges).toBe(exchanges + 1)
        await expect(violationsOf(page)).resolves.toEqual([])
      } finally {
        site.speaks = [1]
        await saveDraft('Landing')
      }
    })
  })

  describe('a ready that is not the frame of this page saying it has loaded this draft', () => {
    // The site speaks version 2 only, so the page shows the upgrade notice. A `ready` the page accepts
    // as a frame it can talk to (version 1) takes the notice away; one it drops leaves it in view.
    const upgradeNotice = (page: Page) =>
      page.getByRole('status').filter({ hasText: en['preview.upgrade.title'] })
    const ready = (payload: Record<string, unknown> = {}) => ({
      v: 1,
      type: 'ready',
      payload: { v: [1], documentId, locale: 'en', version: 'forged', ...payload },
    })
    const shownFrame = (page: Page) => page.mainFrame().childFrames().at(-1) as Frame

    /** Posts `message` to the page from `sender` and returns once the page has handled it and rendered. */
    async function deliver(page: Page, sender: Frame, message: unknown): Promise<void> {
      // Listeners run in the order they were added: the page's own handler is first.
      await page.evaluate(`(() => {
        window.handled = new Promise((resolve) => {
          window.addEventListener('message', function on(event) {
            if (!event.data || !event.data.barrier) return
            window.removeEventListener('message', on)
            resolve(true)
          })
        })
      })()`)
      await sender.evaluate(`(() => {
        window.parent.postMessage(${JSON.stringify(message)}, '*')
        window.parent.postMessage({ barrier: true }, '*')
      })()`)
      await page.evaluate('window.handled')
      await page.evaluate(
        'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))'
      )
    }

    async function openUpgrading(): Promise<Page> {
      const page = await open()
      await frameOf(page).locator('[data-island="scene"]').waitFor()
      await upgradeNotice(page).waitFor()
      return page
    }

    beforeAll(() => {
      site.speaks = [2]
    })
    afterAll(() => {
      site.speaks = [1]
    })

    it('is taken from the frame of the page, from the site, about this draft', async () => {
      const page = await openUpgrading()
      await deliver(page, shownFrame(page), ready())
      await expect(upgradeNotice(page).count()).resolves.toBe(0)
    })

    it('is dropped when it comes from another origin', async () => {
      const page = await openUpgrading()
      await page
        .context()
        .route('http://other.test/**', (route) =>
          route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>other</title>' })
        )
      const sender = shownFrame(page)
      await sender.goto('http://other.test/')
      await deliver(page, sender, ready())
      await expect(upgradeNotice(page).count()).resolves.toBe(1)
    })

    it('is dropped when it comes from a window that is not a frame of the page', async () => {
      const page = await openUpgrading()
      // The site's own origin, in a frame the preview did not open.
      await page.evaluate(
        `new Promise((resolve) => {
          const stranger = document.createElement('iframe')
          stranger.id = 'stranger'
          stranger.src = ${JSON.stringify(`${site.origin}/stranger`)}
          stranger.onload = () => resolve(true)
          document.body.append(stranger)
        })`
      )
      const sender = page.frames().find((frame) => frame.url() === `${site.origin}/stranger`)
      expect(sender).toBeDefined()
      await deliver(page, sender as Frame, ready())
      await expect(upgradeNotice(page).count()).resolves.toBe(1)
    })

    it('is dropped when it fails the schema', async () => {
      const page = await openUpgrading()
      // No `version`: the payload is not a `ready` of the schema.
      const payload = { v: [1], documentId, locale: 'en' }
      await deliver(page, shownFrame(page), { ...ready(), payload })
      await expect(upgradeNotice(page).count()).resolves.toBe(1)
    })

    it('is dropped when it is about another document', async () => {
      const page = await openUpgrading()
      await deliver(page, shownFrame(page), ready({ documentId: 'another-document' }))
      await expect(upgradeNotice(page).count()).resolves.toBe(1)
    })

    it('is dropped when it is about another locale', async () => {
      const page = await openUpgrading()
      await deliver(page, shownFrame(page), ready({ locale: 'es' }))
      await expect(upgradeNotice(page).count()).resolves.toBe(1)
    })
  })

  describe('when the frame never says ready', () => {
    const silentTitle = en['preview.silent.title']

    /** Lets `seconds` pass in the page, a second at a time so the timers it sets on the way run. */
    async function pass(page: Page, seconds: number): Promise<void> {
      for (let elapsed = 0; elapsed < seconds; elapsed++) {
        await page.clock.fastForward(1000)
        await page.waitForTimeout(100)
      }
    }

    /** Records the order of `window.open` and the token request, and what `window.open` was given. */
    const recordCalls = async (page: Page): Promise<void> => {
      await page.addInitScript(`(() => {
        window.calls = []
        const open = window.open
        window.open = function (...args) {
          window.calls.push(['open', args])
          return open.apply(this, args)
        }
        const request = window.fetch
        window.fetch = function (input, ...rest) {
          const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input)
          if (url.includes('/micelio/preview/token')) window.calls.push(['token'])
          return request.call(this, input, ...rest)
        }
        const send = XMLHttpRequest.prototype.send
        const begin = XMLHttpRequest.prototype.open
        XMLHttpRequest.prototype.open = function (method, url, ...rest) {
          this.isToken = String(url).includes('/micelio/preview/token')
          return begin.call(this, method, url, ...rest)
        }
        XMLHttpRequest.prototype.send = function (...args) {
          if (this.isToken) window.calls.push(['token'])
          return send.apply(this, args)
        }
      })()`)
    }

    async function silentPage(email?: string): Promise<Page> {
      site.isSilent = true
      const page = await open(email, {
        beforePreview: async (opened) => {
          await opened.clock.install()
          await recordCalls(opened)
        },
      })
      await frameOf(page).getByRole('heading', { level: 1 }).waitFor()
      return page
    }

    afterEach(() => {
      site.isSilent = false
      site.isRefused = false
    })

    /** Posts a `ready` for the landing from inside the shown frame, as a frontend that is late would. */
    async function sayReady(page: Page): Promise<void> {
      const message = {
        v: 1,
        type: 'ready',
        payload: { v: [1], documentId, locale: 'en', version: 'late' },
      }
      await page
        .mainFrame()
        .childFrames()
        .at(-1)!
        .evaluate(`window.parent.postMessage(${JSON.stringify(message)}, '*')`)
    }

    it('covers the frame with the notice and the button once the wait has passed', async () => {
      const page = await silentPage()
      await pass(page, READY_WAIT_SECONDS - 3)
      await expect(page.getByText(silentTitle).count()).resolves.toBe(0)
      await pass(page, 6)
      await page.getByText(silentTitle).waitFor()
      const notice = page.getByRole('status').filter({ hasText: silentTitle })
      await expect(notice.textContent()).resolves.toContain(en['preview.silent.body'])
      await expect(
        notice.getByRole('button', { name: en['preview.newTab'] }).count()
      ).resolves.toBe(1)
      // The notice covers the frame: its box is the frame's box.
      const [cover, stage] = await Promise.all([
        notice.locator('..').boundingBox(),
        page.locator('iframe[title^="Preview of"]').boundingBox(),
      ])
      expect(cover).toMatchObject({ x: stage?.x, y: stage?.y, width: stage?.width })
      await expect(violationsOf(page)).resolves.toEqual([])
    })

    it('keeps the frame out of the tab order and the accessibility tree while the notice covers it', async () => {
      const page = await silentPage()
      const iframe = page.locator('iframe[title^="Preview of"]')
      await expect(iframe.getAttribute('inert')).resolves.toBeNull()
      await pass(page, READY_WAIT_SECONDS + 1)
      await page.getByText(silentTitle).waitFor()
      await expect(iframe.getAttribute('inert')).resolves.not.toBeNull()
      await expect(iframe.getAttribute('aria-hidden')).resolves.toBe('true')
      const notice = page.getByRole('status').filter({ hasText: silentTitle })
      await notice.getByRole('button', { name: en['preview.newTab'] }).focus()
      for (let tabs = 0; tabs < 4; tabs++) {
        await page.keyboard.press('Tab')
        await expect(page.evaluate('document.activeElement?.tagName')).resolves.not.toBe('IFRAME')
      }
    })

    it('takes the notice away when the frame says ready late, and gives the frame back', async () => {
      const page = await silentPage()
      await pass(page, READY_WAIT_SECONDS + 1)
      await page.getByText(silentTitle).waitFor()
      await sayReady(page)
      await page.getByText(silentTitle).waitFor({ state: 'detached' })
      const iframe = page.locator('iframe[title^="Preview of"]')
      await expect(iframe.getAttribute('inert')).resolves.toBeNull()
      await expect(iframe.getAttribute('aria-hidden')).resolves.toBeNull()
      // A frame that has said `ready` is told about a save, not loaded anew with a new token.
      const exchanges = site.exchanges
      try {
        await saveDraft('Landing, late')
        await eventually(() => frameOf(page).getByRole('heading', { level: 1 }).textContent()).toBe(
          'Landing, late'
        )
        expect(site.exchanges).toBe(exchanges)
        await expect(page.getByText(silentTitle).count()).resolves.toBe(0)
      } finally {
        await saveDraft('Landing')
      }
    })

    it('takes the notice away when the frame says ready before the wait ends', async () => {
      const page = await silentPage()
      await pass(page, READY_WAIT_SECONDS - 3)
      await sayReady(page)
      await pass(page, 6)
      await expect(page.getByText(silentTitle).count()).resolves.toBe(0)
    })

    it('keeps the notice when a save loads the preview anew and the new frame is silent too', async () => {
      const page = await silentPage()
      await pass(page, READY_WAIT_SECONDS + 1)
      await page.getByText(silentTitle).waitFor()
      const exchanges = site.exchanges
      try {
        await saveDraft('Landing, silent save')
        await eventually(() => site.exchanges).toBe(exchanges + 1)
        await eventually(() => frameOf(page).getByRole('heading', { level: 1 }).textContent()).toBe(
          'Landing, silent save'
        )
        await expect(page.getByText(silentTitle).count()).resolves.toBe(1)
      } finally {
        await saveDraft('Landing')
      }
    })

    it('covers a frame the site refused to show, as WebKit gets it without the cookie', async () => {
      site.isRefused = true
      const page = await open(undefined, { beforePreview: (opened) => opened.clock.install() })
      // The refused document still fires `load` in the frame, which starts the wait.
      for (let seconds = 0; seconds < 30; seconds++) {
        if ((await page.getByText(silentTitle).count()) > 0) break
        await pass(page, 1)
      }
      await page.getByText(silentTitle).waitFor({ timeout: 1000 })
    })

    it('shows neither when the frame says ready', async () => {
      site.isSilent = false
      const page = await open(undefined, { beforePreview: (opened) => opened.clock.install() })
      await frameOf(page).locator('[data-island="scene"]').waitFor()
      await pass(page, READY_WAIT_SECONDS + 5)
      await expect(page.getByText(silentTitle).count()).resolves.toBe(0)
      // The toolbar keeps its button for any engine.
      await expect(page.getByRole('button', { name: en['preview.newTab'] }).count()).resolves.toBe(
        1
      )
    })

    it('says it in Spanish', async () => {
      const page = await silentPage(SPANISH_EMAIL)
      await pass(page, READY_WAIT_SECONDS + 1)
      await page.getByText(es['preview.silent.title']).waitFor()
      const shown = (await page.getByRole('main').textContent()) ?? ''
      expect(shown).toContain(es['preview.silent.body'])
      expect(shown).not.toContain(en['preview.silent.title'])
      await expect(violationsOf(page)).resolves.toEqual([])
    })

    it('opens the draft in a window from the notice', async () => {
      const page = await silentPage()
      await pass(page, READY_WAIT_SECONDS + 1)
      const notice = page.getByRole('status').filter({ hasText: silentTitle })
      const [popup] = await Promise.all([
        page.waitForEvent('popup'),
        notice.getByRole('button', { name: en['preview.newTab'] }).click(),
      ])
      await popup.waitForURL(`${site.origin}/drafts/pages/${documentId}*`)
      await expect(popup.getByRole('heading', { level: 1 }).textContent()).resolves.toBe('Landing')
    })

    describe('and the editor presses Open in a new tab', () => {
      const button = (page: Page) => page.getByRole('button', { name: en['preview.newTab'] })

      /** The requests the site gets, with the page that made each: listening starts before the click. */
      function trackRequests(page: Page): { url: string; page: Page }[] {
        const requested: { url: string; page: Page }[] = []
        page.context().on('request', (request) => {
          if (request.url().startsWith(`${site.origin}/_preview`)) {
            requested.push({ url: request.url(), page: request.frame().page() })
          }
        })
        return requested
      }

      it('opens one window in the click and sends it to the URL the token route answered', async () => {
        const page = await open(undefined, { beforePreview: recordCalls })
        await frameOf(page).locator('[data-island="scene"]').waitFor()
        await page.evaluate('window.calls.length = 0')
        const windows: Page[] = []
        page.context().on('page', (opened) => windows.push(opened))
        const requested = trackRequests(page)
        const answered = page.waitForResponse(
          (response) =>
            response.url().includes('/micelio/preview/token') &&
            response.request().method() === 'POST'
        )
        const [popup] = await Promise.all([page.waitForEvent('popup'), button(page).click()])
        const url = ((await (await answered).json()) as { data: { url: string } }).data.url
        await popup.waitForURL(`${site.origin}/drafts/pages/${documentId}*`)
        await expect(popup.getByRole('heading', { level: 1 }).textContent()).resolves.toBe(
          'Landing'
        )
        // The window opens first, with no feature that would hide it from the click; the token follows.
        const calls = await page.evaluate<[string, unknown[]?][]>('window.calls')
        expect(calls.map(([kind]) => kind)).toEqual(['open', 'token'])
        expect(calls[0]?.[1]).toEqual(['about:blank', '_blank'])
        expect(windows).toHaveLength(1)
        // The token travels in that window's address and nowhere in the admin's.
        expect(requested.some((item) => item.url === url && item.page === popup)).toBe(true)
        expect(page.url()).not.toContain('token=')
      })

      it('asks for the static alternatives when the toolbar says so', async () => {
        const page = await open()
        await frameOf(page).locator('[data-island="scene"]').waitFor()
        await page.getByLabel('As static site').check()
        await frameOf(page).locator('[data-static-alternative]').waitFor()
        const requested = trackRequests(page)
        const answered = page.waitForResponse(
          (response) =>
            response.url().includes('/micelio/preview/token') &&
            response.request().method() === 'POST'
        )
        const [popup] = await Promise.all([page.waitForEvent('popup'), button(page).click()])
        const url = new URL(((await (await answered).json()) as { data: { url: string } }).data.url)
        url.searchParams.set('mode', 'static')
        await popup.waitForURL(`${site.origin}/drafts/pages/${documentId}*mode=static*`)
        expect(requested.some((item) => item.url === url.toString() && item.page === popup)).toBe(
          true
        )
        await popup.locator('[data-static-alternative]').waitFor()
      })

      it('says so, and asks for no token, when the browser blocks the window', async () => {
        const page = await open(undefined, {
          beforePreview: async (opened) => {
            await opened.addInitScript('window.open = () => null')
          },
        })
        await frameOf(page).locator('[data-island="scene"]').waitFor()
        let tokens = 0
        page.on('request', (request) => {
          if (request.url().includes('/micelio/preview/token')) tokens += 1
        })
        await button(page).click()
        await page.getByRole('alert').filter({ hasText: en['preview.error.popup'] }).waitFor()
        expect(tokens).toBe(0)
      })

      it('closes the window and shows the pane error when the token request fails', async () => {
        const page = await open()
        await frameOf(page).locator('[data-island="scene"]').waitFor()
        await page.route('**/micelio/preview/token', (route) =>
          route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({ error: { status: 409, name: 'ApplicationError', message: '' } }),
          })
        )
        const [popup] = await Promise.all([page.waitForEvent('popup'), button(page).click()])
        // Polled: the window may close before the click settles, and `waitForEvent('close')` on a
        // page that has already closed never resolves.
        await expect.poll(() => popup.isClosed()).toBe(true)
        const alert = page.getByRole('alert').filter({ hasText: en['preview.error.unavailable'] })
        await alert.waitFor()
        // Nothing was sent to the site by the failed click.
        expect(popup.url()).toBe('about:blank')
      })
    })
  })

  describe('when the admin does not allow the site in frame-src', () => {
    it('says why the pane is empty instead of showing a broken frame', async () => {
      const page = await open(undefined, { bypassCSP: false })
      await page.getByText(en['preview.blocked.title']).waitFor()
      const origin = site.origin
      await expect(
        page.getByRole('alert').filter({ hasText: origin }).textContent()
      ).resolves.toContain('frame-src')
      await expect(page.locator('iframe[title^="Preview of"]').count()).resolves.toBe(0)
      await expect(violationsOf(page)).resolves.toEqual([])
    })
  })

  describe('an admin who may read the entry and not edit it', () => {
    it('opens it read-only, with the preview', async () => {
      const page = await open(READER_EMAIL)
      const frame = frameOf(page)
      await expect(frame.getByRole('heading', { level: 1 }).textContent()).resolves.toBe('Landing')
      await expect(
        page.getByText(en['preview.entry.readOnly'], { exact: true }).count()
      ).resolves.toBe(1)
      await expect(
        page.getByRole('link', { name: en['preview.entry.view'] }).count()
      ).resolves.toBe(1)
    })
  })

  describe('in Spanish', () => {
    async function openSpanish(): Promise<Page> {
      const spanish = await open(SPANISH_EMAIL)
      await spanish.getByRole('button', { name: es['preview.device.phone'] }).waitFor()
      return spanish
    }

    it('shows the Spanish strings and the draft', async () => {
      const spanish = await openSpanish()
      const frame = spanish.frameLocator(
        `iframe[title^="${es['preview.frame.title'].split('{')[0]}"]`
      )
      await expect(frame.getByRole('heading', { level: 1 }).textContent()).resolves.toBe('Landing')
      const main = spanish.getByRole('main')
      const shown = (await main.textContent()) ?? ''
      for (const id of [
        'preview.static',
        'preview.reload',
        'preview.entry.open',
        'preview.device.desktop',
      ]) {
        expect(shown, id).toContain(text(es, id))
      }
      // No English string of the page that has a Spanish one.
      for (const id of ['preview.static', 'preview.reload', 'preview.entry.open']) {
        expect(shown, id).not.toContain(text(en, id))
      }
    })

    it('shows the cost meter in Spanish', async () => {
      site.weight.baseKb = 100
      site.weight.blockKb = 60.05
      try {
        const spanish = await open(SPANISH_EMAIL, {
          path: `${base}/admin/plugins/micelio/preview/${LANDING_UID}/${landingId}`,
        })
        await expect(spanish.getByTestId('cost-line').textContent()).resolves.toBe(
          text(es, 'cost.line', { total: '120,1', budget: '120,0' })
        )
        await expect(spanish.getByTestId('cost-standing').textContent()).resolves.toBe(
          text(es, 'cost.level.over', { over: '0,1' })
        )
        const shown = (await spanish.getByRole('main').textContent()) ?? ''
        for (const id of ['cost.title', 'cost.details', 'cost.measureAgain']) {
          expect(shown, id).toContain(text(es, id))
          expect(shown, id).not.toContain(text(en, id))
        }
        await expect(violationsOf(spanish)).resolves.toEqual([])
      } finally {
        site.weight.baseKb = 10
        site.weight.blockKb = 5
      }
    })

    it('has no WCAG 2.2 A or AA violation', async () => {
      const spanish = await openSpanish()
      await frameOf(spanish).locator('[data-island="scene"]').waitFor()
      await expect(violationsOf(spanish)).resolves.toEqual([])
    })
  })
})
