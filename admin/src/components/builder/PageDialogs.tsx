import { useNotification } from '@strapi/strapi/admin'
import type { Dispatch, SetStateAction } from 'react'
import { useIntl } from 'react-intl'

import type { BuilderContent } from '../../hooks/useBuilderContent'
import type { BuilderPreviewState } from '../../hooks/useBuilderPreview'
import type { PageSettingsData } from '../../hooks/usePageSettings'
import { useMessages } from '../../messages'
import { nameOf } from '../../utils/builder/palette'
import { cardRoute } from '../../utils/builder/seo'
import { SaveTemplateDialog } from '../SaveTemplateDialog'
import { PageSettingsDrawer, type SettingsTab } from './PageSettingsDrawer'
import { withoutUndefined } from '../../../../server/src/utils/without-undefined'

/** The page settings drawer and the Save as template dialog it opens. */
export function PageDialogs(props: {
  uid: string
  documentId: string
  content: BuilderContent
  preview: BuilderPreviewState
  pageSettings: PageSettingsData
  isReadOnly: boolean
  /** Whether the role may save a page as a template. */
  canSaveTemplate: boolean
  isSettingsOpen: boolean
  setIsSettingsOpen: Dispatch<SetStateAction<boolean>>
  settingsTab: SettingsTab
  setSettingsTab: Dispatch<SetStateAction<SettingsTab>>
  isTemplateOpen: boolean
  setIsTemplateOpen: Dispatch<SetStateAction<boolean>>
}) {
  const { t } = useMessages()
  const { locale: language } = useIntl()
  const { toggleNotification } = useNotification()
  const { uid, documentId, pageSettings, isReadOnly, canSaveTemplate } = props
  const { isSettingsOpen, setIsSettingsOpen, settingsTab, setSettingsTab } = props
  const { isTemplateOpen, setIsTemplateOpen } = props
  const { state, doc, catalogue } = props.content
  const { blocks } = state
  const { source, origin, frameState } = props.preview
  return (
    <>
      {isSettingsOpen && doc ? (
        <PageSettingsDrawer
          document={doc}
          host={origin ? new URL(origin).host : ''}
          data={pageSettings}
          isReadOnly={isReadOnly}
          onSave={state.saveSettings}
          {...withoutUndefined({
            onSaveAsTemplate: canSaveTemplate ? () => setIsTemplateOpen(true) : undefined,
          })}
          isDirty={state.isDirty || state.status === 'saving'}
          blockName={(id) => {
            const entry = catalogue?.entries.find((candidate) => candidate.id === id)
            return entry ? nameOf(entry, language) : id
          }}
          page={{ uid, documentId, locale: doc.locale, site: doc.site ?? '' }}
          onTemplateChanged={state.loadTheirs}
          blocks={blocks}
          cardUrl={
            source.kind === 'ready' && frameState.protocol === 'ok'
              ? cardRoute(source.src, uid, documentId)
              : undefined
          }
          tab={settingsTab}
          onTab={setSettingsTab}
          onClose={() => setIsSettingsOpen(false)}
        />
      ) : null}
      {isTemplateOpen && doc?.site ? (
        <SaveTemplateDialog
          page={{ uid, documentId, locale: doc.locale, site: doc.site }}
          entries={catalogue?.entries ?? []}
          pageTypes={pageSettings.pageTypes}
          onClose={() => setIsTemplateOpen(false)}
          onSaved={(name) =>
            toggleNotification({
              type: 'success',
              message: t('template.save.saved', { name }),
            })
          }
        />
      ) : null}
    </>
  )
}
