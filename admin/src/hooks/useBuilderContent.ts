import { useEffect, useState } from 'react'

import { isIncomplete } from '../utils/builder/fields'
import { islandOf } from '../utils/builder/islands'
import { withoutHiddenOptions } from '../utils/builder/model'
import { useBlockLookup } from './useBlockLookup'
import {
  useBuilderCatalogue,
  type BuilderCatalogue,
  type CatalogueResource,
} from './useBuilderCatalogue'
import { useBuilderDocument, type BuilderDocument, type BuilderState } from './useBuilderDocument'

/** What the page gets from {@link useBuilderContent}, with what the catalogue says of each block. */
export interface BuilderContent extends ReturnType<typeof useBlockLookup> {
  state: BuilderState
  /** The document once it is read. */
  doc: BuilderDocument | undefined
  /** The catalogue once it is read; `undefined` while it loads or when the read failed. */
  catalogue: BuilderCatalogue | undefined
  catalogueResource: CatalogueResource
}

/**
 * The draft of the page and the catalogue of its site. The two need each other: the catalogue is
 * read for the site the draft names, and the draft is saved by what the catalogue says of its blocks.
 */
export function useBuilderContent(
  uid: string,
  documentId: string,
  locale: string | null
): BuilderContent {
  const [catalogue, setCatalogue] = useState<BuilderCatalogue>()
  const { byComponent, entryOf, fieldsFor, itemFieldsFor, partFieldsFor } =
    useBlockLookup(catalogue)
  const state = useBuilderDocument(
    uid,
    documentId,
    locale,
    (block) => withoutHiddenOptions(block, catalogue?.entries),
    (block) =>
      isIncomplete(
        fieldsFor(block),
        itemFieldsFor(block),
        block.fields,
        islandOf(entryOf(block))?.alternative,
        partFieldsFor(block)
      ),
    catalogue?.schemas
  )
  const doc = state.resource.kind === 'ready' ? state.resource.document : undefined
  const catalogueResource = useBuilderCatalogue(uid, doc?.site)
  useEffect(() => {
    setCatalogue(catalogueResource.kind === 'ready' ? catalogueResource.catalogue : undefined)
  }, [catalogueResource])
  return {
    state,
    doc,
    catalogue,
    catalogueResource,
    byComponent,
    entryOf,
    fieldsFor,
    itemFieldsFor,
    partFieldsFor,
  }
}
