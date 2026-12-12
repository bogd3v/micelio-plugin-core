import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'

import type { FrameState } from '../components/PreviewFrame'
import { weightRoute } from '../utils/costMeter'
import type { PreviewMode } from '../utils/previewPane'
import { useBudget, type BudgetResource } from './useBudget'
import type { BuilderDocument } from './useBuilderDocument'
import { useNewTab, usePreviewSource, type PreviewSource } from './usePreviewSource'

/** What the page gets from {@link useBuilderPreview}. */
export interface BuilderPreviewState {
  source: PreviewSource
  /** Loads the preview again with a new token. */
  reload: () => void
  /** The origin of the site once the source is ready. */
  origin: string | undefined
  newTab: ReturnType<typeof useNewTab>
  frameState: FrameState
  setFrameState: Dispatch<SetStateAction<FrameState>>
  /** Whether the browser refused to load the frame; `false` again when the origin changes. */
  isBlocked: boolean
  setIsBlocked: Dispatch<SetStateAction<boolean>>
  /** The weight of the saved draft, measured once the frame has loaded. */
  budget: BudgetResource
}

const NO_FRAME: FrameState = {
  protocol: 'waiting',
  versions: [],
  version: undefined,
  isBusy: false,
  isSilent: false,
}

/** The preview of the page: where its frame loads from, what the frame reported and what it weighs. */
export function useBuilderPreview(ctx: {
  uid: string
  documentId: string
  /** The locale of the address, used until the document is read. */
  locale: string | null
  doc: BuilderDocument | undefined
  mode: PreviewMode
  state: { version: string | undefined }
}): BuilderPreviewState {
  const { uid, documentId, locale, doc, mode, state } = ctx
  const [frameState, setFrameState] = useState<FrameState>(NO_FRAME)
  const [isBlocked, setIsBlocked] = useState(false)
  const { source, reload } = usePreviewSource(
    doc ? { uid, documentId, locale: doc.locale } : undefined,
    mode
  )
  const origin = source.kind === 'ready' ? source.origin : undefined
  const newTab = useNewTab(doc ? { uid, documentId, locale: doc.locale } : undefined, mode)
  useEffect(() => setIsBlocked(false), [origin])
  const weightUrl =
    source.kind === 'ready' && frameState.protocol === 'ok'
      ? weightRoute(source.src, uid, documentId, doc ? doc.locale : locale)
      : undefined
  const { resource: budget } = useBudget(
    uid,
    documentId,
    doc ? doc.locale : locale,
    state.version,
    weightUrl
  )
  return {
    source,
    reload,
    origin,
    newTab,
    frameState,
    setFrameState,
    isBlocked,
    setIsBlocked,
    budget,
  }
}
