import { useEffect, useState, type RefObject } from 'react'

import type { RenderMode } from '../../../contract/preview'
import { alternativeName } from '../components/builder/IslandBadge'
import type { RenderedBlock } from '../components/builder/Overlay'
import type { FrameState, PreviewFrameHandle } from '../components/PreviewFrame'
import { useMessages } from '../messages'
import { isIncomplete } from '../utils/builder/fields'
import { islandOf } from '../utils/builder/islands'
import { renderModeMessage } from '../utils/builder/messages'
import type { BuilderBlock } from '../utils/builder/model'
import type { BuilderContent } from './useBuilderContent'
import type { BuilderFrame } from './useBuilderFrame'

/** What the rendered blocks need from the page. */
interface RenderedContext
  extends
    Pick<BuilderContent, 'entryOf' | 'fieldsFor' | 'itemFieldsFor' | 'partFieldsFor'>,
    Pick<BuilderFrame, 'report' | 'renderedAt' | 'addressOf'> {
  blocks: BuilderBlock[]
  /** The name of a block in the editor's language. */
  nameFor: (block: BuilderBlock) => string
  frame: RefObject<PreviewFrameHandle>
  frameState: FrameState
}

/**
 * The blocks the frame shows, as the overlay marks them, and the switch of an island between its
 * live render and its static alternative.
 */
export function useRenderedBlocks(ctx: RenderedContext): {
  rendered: RenderedBlock[]
  /** Switches the island at a position of the frame to its static alternative, or back. */
  toggleStatic: (index: number) => void
} {
  const { blocks, entryOf, fieldsFor, itemFieldsFor, partFieldsFor, nameFor } = ctx
  const { frame, frameState, report, renderedAt, addressOf } = ctx
  const { t } = useMessages()
  // The render mode the editor chose for an island, by block key. It is the frame's state, never
  // saved: a reload of the frame forgets it, and the effect below sends it again (ADR-0019).
  const [modes, setModes] = useState<Record<string, RenderMode>>({})
  const rendered: RenderedBlock[] = renderedAt(report?.version ?? frameState.version ?? '').flatMap(
    (shown, index) => {
      const block = blocks.find(({ key }) => key === shown.key)
      if (!block) return [{ index, name: shown.component }]
      const island = islandOf(entryOf(block))
      const isMissing = isIncomplete(
        fieldsFor(block),
        itemFieldsFor(block),
        block.fields,
        island?.alternative,
        partFieldsFor(block)
      )
      return [
        {
          index,
          name: nameFor(block),
          problem: isMissing ? t('builder.overlay.needsContent') : undefined,
          island,
          isStatic: modes[block.key] === 'static',
          alternative: island ? alternativeName(t, island.alternative[0]) : undefined,
        },
      ]
    }
  )

  // Tell the frame the mode of each island the editor toggled, again after it reloads (a new version).
  useEffect(() => {
    for (const [key, mode] of Object.entries(modes)) {
      const address = addressOf(key)
      if (address) frame.current?.post(renderModeMessage(address, mode))
    }
  }, [modes, addressOf, frameState.version])
  const toggleStatic = (index: number) => {
    const shown = renderedAt(report?.version ?? frameState.version ?? '')[index]
    if (!shown) return
    setModes((current) => ({
      ...current,
      [shown.key]: current[shown.key] === 'static' ? 'dynamic' : 'static',
    }))
  }
  return { rendered, toggleStatic }
}
