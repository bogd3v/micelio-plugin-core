import { Typography } from '@strapi/design-system'
import { useEffect, useRef, useState } from 'react'

import type { PreviewThemeOverride } from '../../../../server/src/types/preview'
import type { ThemePreviewPage as PreviewablePage } from '../../../../server/src/types/themes'
import { usePreviewSource } from '../../hooks/usePreviewSource'
import { useMessages } from '../../messages'
import type { PreviewMode } from '../../utils/previewPane'
import { Notice } from '../Notice'
import { PreviewFrame, type FrameState } from '../PreviewFrame'
import { Column, FrameBox } from './layout'
import { withoutUndefined } from '../../../../server/src/utils/without-undefined'

/**
 * One frame of the theme preview's comparison: its label row over the page, with its own token, in
 * the site's theme or in `theme`.
 *
 * @remarks
 * The frontend keeps one preview grant per browser, in one cookie of its origin, so two frames that
 * exchange their tokens at once can each render with the other's grant. The candidate's frame waits
 * (`isWaiting`) until the current one has loaded (`onLoaded`: its `ready`, or no answer, a refusal or a
 * frame the admin's CSP blocks), and asks for its token then. Neither asks for a new token before
 * its grant expires: a frame loads again only when the page or the mode changes. `width` and
 * `isHidden` (the views) change the frame's box only: they load nothing.
 */
export function ThemeFrame(props: {
  /** The section's name and the label row's text: `Current · <theme>` or `Candidate · <theme>`. */
  label: string
  page: PreviewablePage
  mode: PreviewMode
  /** The candidate theme the token carries; none for the site's own. */
  theme?: PreviewThemeOverride
  onLoaded?: () => void
  isWaiting?: boolean
  /** The candidate's frame: its label and outline in the primary colour. */
  isCandidate?: boolean
  /** The widest the frame's box gets, in pixels. */
  width: number
  /** Out of view (the Candidate only view): the frame stays loaded. */
  isHidden?: boolean
}) {
  const { t } = useMessages()
  const { page, mode, theme, isWaiting } = props
  const { source } = usePreviewSource(
    isWaiting ? undefined : { uid: page.uid, documentId: page.documentId, locale: page.locale },
    mode,
    theme,
    // No new token on a timer: each frame would load again on its own, in no fixed order.
    { refreshGrant: false }
  )
  const [isBlocked, setIsBlocked] = useState(false)
  const [frameState, setFrameState] = useState<FrameState | undefined>()
  const onLoadedRef = useRef(props.onLoaded)
  onLoadedRef.current = props.onLoaded
  useEffect(() => {
    if (source.kind === 'error' || isBlocked || frameState?.isSilent) onLoadedRef.current?.()
  }, [source.kind, isBlocked, frameState?.isSilent])
  return (
    <Column aria-label={props.label} hidden={props.isHidden}>
      <FrameLabel label={props.label} {...withoutUndefined({ isCandidate: props.isCandidate })} />
      {source.kind === 'error' ? (
        <Notice role="alert" text={t(`preview.error.${source.reason}`)} />
      ) : null}
      {isBlocked ? (
        <Notice
          role="alert"
          title={t('preview.blocked.title')}
          text={t('preview.blocked.body', {
            origin: source.kind === 'ready' ? source.origin : '',
          })}
        />
      ) : null}
      {frameState?.isSilent ? <Notice role="status" text={t('themePreview.silent')} /> : null}
      {isWaiting && source.kind === 'loading' ? (
        <Typography role="status" textColor="neutral600">
          {t('themePreview.waiting')}
        </Typography>
      ) : null}
      <FrameBox
        {...withoutUndefined({ $isCandidate: props.isCandidate })}
        $width={props.width}
        data-frame-box
      >
        {isBlocked || source.kind === 'error' ? null : (
          <PreviewFrame
            src={source.kind === 'ready' ? source.src : undefined}
            origin={source.kind === 'ready' ? source.origin : undefined}
            documentId={page.documentId}
            locale={page.locale}
            title={t('themePreview.frame', { title: page.title, theme: props.label })}
            width={props.width}
            onChange={setFrameState}
            onBlocked={() => setIsBlocked(true)}
            onMessage={(message) => {
              if (message.type === 'ready') onLoadedRef.current?.()
            }}
          />
        )}
      </FrameBox>
    </Column>
  )
}

/** The label row of a column: `neutral800` for the current theme, `primary600` for the candidate. */
export function FrameLabel(props: { label: string; isCandidate?: boolean }) {
  return (
    <Typography
      variant="pi"
      fontWeight="bold"
      tag="h2"
      textColor={props.isCandidate ? 'primary600' : 'neutral800'}
    >
      {props.label}
    </Typography>
  )
}
