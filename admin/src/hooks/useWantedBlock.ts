import { useEffect, useRef } from 'react'

import type { BuilderBlock } from '../utils/builder/model'
import type { BuilderContent } from './useBuilderContent'
import type { BuilderFrame } from './useBuilderFrame'

/** Selects, once, the block that the address of the builder names. */
export function useWantedBlock(
  ctx: {
    searchParams: URLSearchParams
    blocks: BuilderBlock[]
  } & Pick<BuilderContent, 'catalogue' | 'entryOf'> &
    Pick<BuilderFrame, 'select'>
): void {
  const { searchParams, catalogue, blocks, entryOf, select } = ctx
  // A link "Go to the block" of a refusal opens the builder with `?block=<id>&position=<n>`: that
  // block is selected once the page and the catalogue are read, the one at the place first.
  const wanted = searchParams.get('block')
  const wantedAt = Number(searchParams.get('position'))
  const isWantedDone = useRef(false)
  useEffect(() => {
    if (!wanted || isWantedDone.current || !catalogue || blocks.length === 0) return
    isWantedDone.current = true
    const atPlace = blocks[wantedAt]
    const found =
      atPlace && entryOf(atPlace)?.id === wanted
        ? atPlace
        : blocks.find((block) => entryOf(block)?.id === wanted)
    if (found) select({ key: found.key, item: undefined })
  }, [wanted, wantedAt, catalogue, blocks, entryOf, select])
}
