// The browser suites written before the palette had categories (#210) click its rows, which a new
// browser keeps closed: they open every category first, as an editor who left them open would.

import type { BrowserContext } from 'playwright'
import { BLOCK_CATEGORIES } from '../../contract/blocks'

/** Where the admin keeps the open categories (`admin/src/hooks/usePaletteOpen.ts`). */
export const PALETTE_OPEN_KEY = 'micelio.builder.palette.open'

/** Keeps every category of the palette open in the pages of `context`, unless one was chosen there. */
export async function openEveryCategory(context: BrowserContext): Promise<void> {
  await context.addInitScript(
    ([key, open]) => {
      try {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, open)
      } catch {
        // A document with no storage of its own (`about:blank`): nothing to keep.
      }
    },
    [PALETTE_OPEN_KEY, JSON.stringify(BLOCK_CATEGORIES)] as const
  )
}
