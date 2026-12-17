import { useState } from 'react'

import type { BlockCategory } from '../../../contract/blocks'
import { openCategories } from '../utils/builder/palette'

/** Where the browser keeps the categories of the palette the editor left open. */
const OPEN_KEY = 'micelio.builder.palette.open'

function readOpen(): unknown {
  try {
    return JSON.parse(window.localStorage.getItem(OPEN_KEY) ?? 'null')
  } catch {
    // Storage that is blocked or holds something else: nothing kept, the fallback applies.
    return null
  }
}

/**
 * Which categories of the palette are open, kept by the browser for the editor (#210).
 *
 * @param lastCategory - The category of the block the editor inserted last: while the browser keeps
 * nothing, it is the one open category.
 * @returns The open categories and the toggle of one, which the browser keeps when it can.
 */
export function usePaletteOpen(lastCategory: BlockCategory | undefined): {
  open: BlockCategory[]
  toggle: (category: BlockCategory, isOpen: boolean) => void
} {
  const [stored, setStored] = useState<unknown>(readOpen)
  const open = openCategories(stored, lastCategory)
  const toggle = (category: BlockCategory, isOpen: boolean): void => {
    const next = isOpen
      ? [...open.filter((id) => id !== category), category]
      : open.filter((id) => id !== category)
    setStored(next)
    try {
      window.localStorage.setItem(OPEN_KEY, JSON.stringify(next))
    } catch {
      // Storage that is blocked: the choice holds until the page is left.
    }
  }
  return { open, toggle }
}
