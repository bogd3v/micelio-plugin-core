import { Button } from '@strapi/design-system'
import type { Dispatch, SetStateAction } from 'react'

import type { BuilderState, BuilderDocument } from '../../hooks/useBuilderDocument'
import type { Selection } from '../../hooks/useBuilderEdits'
import { useMessages } from '../../messages'
import type { BuilderBlock } from '../../utils/builder/model'
import { Notice } from '../Notice'

/** What the page tells the editor above its columns: a lost schedule, a conflict, a refused save. */
export function BuilderNotices(props: {
  state: BuilderState
  doc: BuilderDocument | undefined
  /** The block the last refusal names, when the page still holds it. */
  refusedBlock: BuilderBlock | undefined
  select: (next: Selection | undefined) => void
  /** Raised by one to open the schedule dialog of the editorial buttons. */
  setScheduleRequest: Dispatch<SetStateAction<number>>
  isReadOnly: boolean
}) {
  const { t } = useMessages()
  const { state, doc, refusedBlock, select, setScheduleRequest, isReadOnly } = props
  return (
    <>
      {state.scheduleResets > 0 && doc?.editorial?.state === 'draft' ? (
        <Notice role="status" title={t('review.reset.title')} text={t('review.reset.body')}>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setScheduleRequest((count) => count + 1)}
          >
            {t('review.reset.again')}
          </Button>
        </Notice>
      ) : null}
      {doc?.editorial?.state === 'draft' && doc.editorial.note && state.scheduleResets === 0 ? (
        <Notice role="status" title={t('review.sentBack.title')} text={doc.editorial.note} />
      ) : null}
      {state.status === 'conflict' ? (
        <Notice role="alert" title={t('builder.conflict.title')} text={t('builder.conflict.body')}>
          <Button type="button" variant="secondary" onClick={state.loadTheirs}>
            {t('builder.conflict.theirs')}
          </Button>{' '}
          {state.isDirty ? (
            <Button type="button" variant="tertiary" onClick={state.keepMine}>
              {t('builder.conflict.mine')}
            </Button>
          ) : null}
        </Notice>
      ) : null}
      {state.status === 'failed' && state.refusal ? (
        <Notice
          role="alert"
          title={t('builder.refusal.title')}
          text={state.refusal.detail || t('builder.refusal.failed')}
        >
          {refusedBlock ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => select({ key: refusedBlock.key, item: undefined })}
            >
              {t('builder.refusal.link')}
            </Button>
          ) : null}
        </Notice>
      ) : null}
      {isReadOnly ? <Notice role="status" text={t('builder.readOnly')} /> : null}
    </>
  )
}
