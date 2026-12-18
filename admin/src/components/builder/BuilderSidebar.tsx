import type { Dispatch, RefObject, SetStateAction } from 'react'

import type { BuilderContent } from '../../hooks/useBuilderContent'
import type { BuilderEdits, Selection } from '../../hooks/useBuilderEdits'
import type { BuilderPalette } from '../../hooks/useBuilderPalette'
import type { useBuilderShortcuts } from '../../hooks/useBuilderShortcuts'
import { isIncomplete } from '../../utils/builder/fields'
import { islandOf } from '../../utils/builder/islands'
import type { BuilderBlock } from '../../utils/builder/model'
import { BlockList } from './BlockList'
import { LeftColumn } from './layout'
import { Palette } from './Palette'
import { withoutUndefined } from '../../../../server/src/utils/without-undefined'

/** The left column: the palette and, under it, the list of the page's blocks. */
export function BuilderSidebar(props: {
  content: BuilderContent
  palette: BuilderPalette
  edits: BuilderEdits
  pageType: string
  /** What the page may still weigh, in kB; `undefined` while it is not measured. */
  leftKb: number | undefined
  /** The name of a block in the editor's language. */
  nameFor: (block: BuilderBlock) => string
  /** The blocks the page's template fixed, by key. */
  lockedKeys: ReadonlySet<string>
  selectedKey: string | undefined
  select: (next: Selection | undefined) => void
  searchInput: RefObject<HTMLInputElement>
  /** The block the keyboard is moving. */
  carrying: ReturnType<typeof useBuilderShortcuts>['carrying']
  isReadOnly: boolean
  setIsSheetOpen: Dispatch<SetStateAction<boolean>>
}) {
  const { pageType, leftKb, nameFor, lockedKeys, selectedKey, select, searchInput } = props
  const { carrying, isReadOnly, setIsSheetOpen } = props
  const { state, entryOf, fieldsFor, itemFieldsFor, partFieldsFor } = props.content
  const { blocks } = state
  const { rows, groups, matched, search, setSearch, recent } = props.palette
  const { drag, setDrag, listGap, setListGap, endDrag, dropAtPosition } = props.edits
  const { insertEntry, afterSelection } = props.edits
  return (
    <LeftColumn>
      <Palette
        groups={groups}
        pageTypeName={pageType}
        leftKb={leftKb}
        search={search}
        onSearch={setSearch}
        total={rows.length}
        matched={matched}
        inputRef={searchInput}
        draggingId={drag?.kind === 'new' ? drag.id : undefined}
        onInsert={(row) => insertEntry(row.entry, afterSelection())}
        onDragStart={(row) => setDrag({ kind: 'new', id: row.entry.id, name: row.name })}
        onDragEnd={endDrag}
        isReadOnly={isReadOnly}
        lastInserted={recent[0]}
        onShowShortcuts={() => setIsSheetOpen(true)}
      />
      <BlockList
        blocks={blocks.map((block) => ({
          key: block.key,
          name: nameFor(block),
          hasProblem: isIncomplete(
            fieldsFor(block),
            itemFieldsFor(block),
            block.fields,
            islandOf(entryOf(block))?.alternative,
            partFieldsFor(block)
          ),
          ...withoutUndefined({ island: islandOf(entryOf(block)) }),
          isFixed: lockedKeys.has(block.key),
        }))}
        selectedKey={selectedKey}
        onSelect={(key) => select({ key, item: undefined })}
        draggingKey={drag?.kind === 'move' ? drag.key : undefined}
        isDragging={drag !== undefined}
        onDragStart={(key) => setDrag({ kind: 'move', key })}
        onDragEnd={endDrag}
        onDropAt={dropAtPosition}
        onHoverGap={setListGap}
        hoveredGap={listGap}
        {...withoutUndefined({ carrying })}
        isReadOnly={isReadOnly}
      />
    </LeftColumn>
  )
}
