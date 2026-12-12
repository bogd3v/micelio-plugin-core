import { Typography } from '@strapi/design-system'
import type { ReactNode, RefObject } from 'react'

import type { PreviewMessage } from '../../../../contract/preview'
import type { BuilderDocument } from '../../hooks/useBuilderDocument'
import type { BuilderPreviewState } from '../../hooks/useBuilderPreview'
import { useMessages } from '../../messages'
import { Notice } from '../Notice'
import { PreviewFrame, type PreviewFrameHandle } from '../PreviewFrame'
import { BuilderPane, StageBox } from './layout'

/** The middle column: the frame that renders the page, or why there is none. */
export function BuilderPreview(props: {
  preview: BuilderPreviewState
  frame: RefObject<PreviewFrameHandle>
  documentId: string
  doc: BuilderDocument | undefined
  title: string
  /** The width of the device, in pixels. */
  width: number
  onMessage: (message: PreviewMessage) => void
  /** What the admin draws over the frame. */
  children: ReactNode
}) {
  const { t } = useMessages()
  const { preview, frame, documentId, doc, title, width, onMessage, children } = props
  const { source, origin, newTab, isBlocked, setIsBlocked, frameState, setFrameState } = preview
  const isSilent = frameState.isSilent && !isBlocked && source.kind === 'ready'
  return (
    <BuilderPane aria-label={t('preview.pane')} data-shortcut-region="preview">
      <Typography variant="pi" textColor="neutral600" tag="p">
        {t('builder.live', { host: origin ? new URL(origin).host : '' })}
      </Typography>
      {source.kind === 'error' ? (
        <Notice role="alert" text={t(`preview.error.${source.reason}`)} />
      ) : null}
      {newTab.error ? <Notice role="alert" text={t(`preview.error.${newTab.error}`)} /> : null}
      {isBlocked ? (
        <Notice
          role="alert"
          title={t('preview.blocked.title')}
          text={t('preview.blocked.body', { origin: origin ?? '' })}
        />
      ) : null}
      {frameState.protocol === 'upgrade' ? (
        <Notice
          role="status"
          title={t('preview.upgrade.title')}
          text={t('preview.upgrade.body', { versions: frameState.versions.join(', ') })}
        />
      ) : null}
      {isSilent ? (
        <Notice role="status" title={t('preview.silent.title')} text={t('preview.silent.body')} />
      ) : null}
      <StageBox>
        {isBlocked || source.kind === 'error' ? null : (
          <PreviewFrame
            ref={frame}
            src={source.kind === 'ready' ? source.src : undefined}
            origin={origin}
            documentId={documentId}
            locale={doc?.locale ?? null}
            title={t('preview.frame.title', { title })}
            width={width}
            onChange={setFrameState}
            onBlocked={() => setIsBlocked(true)}
            isCovered={isSilent}
            onMessage={onMessage}
          >
            {children}
          </PreviewFrame>
        )}
      </StageBox>
    </BuilderPane>
  )
}
