import { Box, Button, Typography } from '@strapi/design-system'
import { Page, useAuth } from '@strapi/strapi/admin'
import { useMemo, useRef, useState } from 'react'
import { useTheme } from 'styled-components'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { BlockPanel } from '../components/builder/BlockPanel'
import { BuilderHeader } from '../components/builder/BuilderHeader'
import { BuilderNotices } from '../components/builder/BuilderNotices'
import { BuilderPreview } from '../components/builder/BuilderPreview'
import { BuilderSidebar } from '../components/builder/BuilderSidebar'
import { LeaveDialog } from '../components/builder/LeaveDialog'
import { BUILDER_COLUMNS_PX, Columns, Shell, Toast } from '../components/builder/layout'
import { Motion } from '../components/builder/Motion'
import { PageDialogs } from '../components/builder/PageDialogs'
import type { SettingsTab } from '../components/builder/PageSettingsDrawer'
import { ReviewActions } from '../components/builder/ReviewActions'
import { Overlay, type Pointed } from '../components/builder/Overlay'
import { ShortcutSheet } from '../components/builder/ShortcutSheet'
import type { PreviewFrameHandle } from '../components/PreviewFrame'
import { useBuilderContent } from '../hooks/useBuilderContent'
import { useBuilderEdits } from '../hooks/useBuilderEdits'
import { useLeaveGuard } from '../hooks/useLeaveGuard'
import { useNow } from '../hooks/useNow'
import { useRefusalNotice } from '../hooks/useRefusalNotice'
import { useRenderedBlocks } from '../hooks/useRenderedBlocks'
import { useTransition } from '../hooks/useTransition'
import { useBuilderFrame } from '../hooks/useBuilderFrame'
import { useBuilderPalette } from '../hooks/useBuilderPalette'
import { useBuilderPreview } from '../hooks/useBuilderPreview'
import { usePageSettings } from '../hooks/usePageSettings'
import { usePlaygroundRun } from '../hooks/usePlaygroundRun'
import { useBuilderShortcuts } from '../hooks/useBuilderShortcuts'
import { useWantedBlock } from '../hooks/useWantedBlock'
import { useMessages } from '../messages'
import { PREVIEW_PERMISSION, TEMPLATES_MANAGE_PERMISSION } from '../permissions'
import { ZONE, type BuilderBlock } from '../utils/builder/model'
import { linkPlaceOf, linkWarningsOf, type LinkWarning } from '../utils/builder/parts'
import { refusedBlockOf } from '../utils/builder/refusal'
import { costKbOf, nameOf } from '../utils/builder/palette'
import { islandOf } from '../utils/builder/islands'
import { lockedKeysOf } from '../utils/templateFixed'
import { DEVICES, type DeviceId, type PreviewMode } from '../utils/previewPane'
import { useIntl } from 'react-intl'
import { withoutUndefined } from '../../../server/src/utils/without-undefined'

/** The builder (issue #49): compose a page from the palette while the frontend renders it. */
export default function BuilderPage() {
  return (
    <Page.Protect permissions={[PREVIEW_PERMISSION]}>
      <Builder />
    </Page.Protect>
  )
}

function Builder() {
  const { colors } = useTheme()
  const { t } = useMessages()
  const { locale: language } = useIntl()
  const { uid = '', documentId = '' } = useParams()
  const [searchParams] = useSearchParams()
  const locale = searchParams.get('locale')
  const permissions = useAuth('BuilderPage', (state) => state.permissions)
  const canEdit = permissions.some(
    ({ action, subject }) => action === 'plugin::content-manager.explorer.update' && subject === uid
  )
  const content = useBuilderContent(uid, documentId, locale)
  const { state, doc, catalogue, catalogueResource } = content
  const { byComponent, entryOf, fieldsFor, itemFieldsFor, partFieldsFor } = content
  const { blocks } = state

  const [device, setDevice] = useState<DeviceId>('desktop')
  const [mode, setMode] = useState<PreviewMode>('live')
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [isTemplateOpen, setIsTemplateOpen] = useState(false)
  const [scheduleRequest, setScheduleRequest] = useState(0)
  const [reviewRequest, setReviewRequest] = useState(0)
  const [isSheetOpen, setIsSheetOpen] = useState(false)
  // The links to draft pages the last dry run of send to review found, on the blocks they name.
  const [linkWarnings, setLinkWarnings] = useState<LinkWarning[]>([])
  const navigate = useNavigate()
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general')
  const frame = useRef<PreviewFrameHandle>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const entryPath = `/content-manager/collection-types/${uid}/${documentId}${
    doc?.locale ? `?plugins[i18n][locale]=${doc.locale}` : ''
  }`

  const preview = useBuilderPreview({ uid, documentId, locale, doc, mode, state })
  const { reload, newTab, frameState, budget } = preview
  const pageSettings = usePageSettings({
    isOpen: isSettingsOpen,
    uid,
    documentId,
    locale: doc ? doc.locale : locale,
    site: doc?.site,
    version: state.version,
  })
  const canOpenSettings = doc?.hasPageSettings === true
  const canSaveTemplate = permissions.some(
    ({ action }) => action === TEMPLATES_MANAGE_PERMISSION.action
  )
  const leftKb =
    budget.kind === 'ready' ? budget.measurement.budgetKb - budget.measurement.blocksKb : undefined

  const nameFor = (block: BuilderBlock): string => {
    const entry = entryOf(block)
    return entry ? nameOf(entry, language) : block.component
  }
  const pageType = doc?.pageType ?? 'standard'
  const samples = useMemo(() => new Set(doc?.samples ?? []), [doc?.samples])

  const palette = useBuilderPalette({ catalogue, language, pageType, leftKb })

  // The blocks the frame renders, by position, as of the version it shows.
  const { selection, select, report, hovered, addressOf, renderedAt, onFrameMessage } =
    useBuilderFrame({
      state,
      catalogue,
      byComponent,
      fieldsFor,
      frame,
      frameState,
      reload,
    })
  const selectedKey = selection?.key
  const { rendered, toggleStatic } = useRenderedBlocks({
    blocks,
    entryOf,
    fieldsFor,
    itemFieldsFor,
    partFieldsFor,
    nameFor,
    frame,
    frameState,
    report,
    renderedAt,
    addressOf,
  })

  useRefusalNotice(state)
  const refusedBlock = refusedBlockOf(blocks, state.refusal?.block, entryOf)
  const page = useMemo(
    () => (doc ? { uid, documentId, locale: doc.locale } : undefined),
    [uid, documentId, doc?.locale]
  )
  const transition = useTransition(page)

  useWantedBlock({ searchParams, catalogue, blocks, entryOf, select })
  const now = useNow()

  const selectedBlock = blocks.find((block) => block.key === selectedKey)
  const isReadOnly = !canEdit
  // The blocks the page's template fixed stay where they are until the page is detached.
  const lockedKeys = useMemo(
    () =>
      lockedKeysOf(
        blocks,
        doc?.held ?? [],
        doc?.fixed ?? [],
        (block) => byComponent.get(block.component)?.id
      ),
    [blocks, doc?.held, doc?.fixed, byComponent]
  )
  const edits = useBuilderEdits({
    state,
    catalogue,
    language,
    selection,
    select,
    selectedBlock,
    lockedKeys,
    fieldsFor,
    addressOf,
    renderedAt,
    reportVersion: report?.version,
    frameVersion: frameState.version,
    frame,
    recent: palette.recent,
    setRecent: palette.setRecent,
  })
  const {
    drag,
    target,
    toast,
    positionOfGap,
    dropAtPosition,
    onTarget,
    move,
    copy,
    remove,
    setValues,
    setItem,
    addItem,
    goBack,
  } = edits
  // A Playground block runs in the frame, and its output fills the field of its static alternative.
  const playgroundRun = usePlaygroundRun({
    frame,
    frameState,
    state,
    addressOf,
    fill: (key, output) => {
      const block = blocks.find((candidate) => candidate.key === key)
      const field = islandOf(block ? entryOf(block) : undefined)?.alternative[0]
      if (field) edits.fill(key, { [field]: output }, t('builder.toast.filled'))
    },
  })

  const leaving = useLeaveGuard(state.isDirty)

  const { carrying } = useBuilderShortcuts({
    blocks,
    selection,
    select,
    itemFieldsOf: (block) => Object.keys(itemFieldsFor(block)),
    edits,
    isReadOnly,
    canDuplicate: selectedBlock !== undefined && entryOf(selectedBlock) !== undefined,
    save: state.saveNow,
    undo: state.undo,
    redo: state.redo,
    setDevice,
    setMode,
    openSettings: canOpenSettings ? () => setIsSettingsOpen(true) : undefined,
    openSheet: () => setIsSheetOpen(true),
    requestReview: doc?.editorial ? () => setReviewRequest((count) => count + 1) : undefined,
    openPage: () => void newTab.open(),
    backToEntry: () => navigate(entryPath),
    focusSearch: () => searchInput.current?.focus(),
  })

  const leaveDialog = leaving.isAsking ? (
    <LeaveDialog
      title={t('leave.page.title')}
      reason={
        state.status === 'conflict'
          ? t('leave.page.conflict')
          : state.status === 'incomplete'
            ? t('leave.page.incomplete')
            : state.status === 'failed'
              ? state.refusal?.detail || t('builder.refusal.failed')
              : t('leave.page.saving')
      }
      onStay={leaving.stay}
      onLeave={leaving.leave}
    />
  ) : null

  const problem =
    state.resource.kind === 'error'
      ? t(state.resource.status === 404 ? 'preview.error.missing' : 'preview.error.entry')
      : doc && !doc.site
        ? t('builder.error.site')
        : catalogueResource.kind === 'error'
          ? t(`builder.error.${catalogueResource.reason}`)
          : undefined
  if (problem) {
    return (
      <Page.Main>
        <Page.Title>{t('builder.title')}</Page.Title>
        <Box padding={6}>
          <Typography role="alert">{problem}</Typography>
        </Box>
        {leaveDialog}
      </Page.Main>
    )
  }

  const width = DEVICES.find((item) => item.id === device)?.width ?? 1280
  const title = doc?.title ?? t('builder.title')
  const savedAgo = state.savedAt
    ? t('builder.save.ago', { seconds: Math.max(0, Math.round((now - state.savedAt) / 1000)) })
    : undefined
  const selectedIndex = selectedKey
    ? renderedAt(report?.version ?? frameState.version ?? '').findIndex(
        (block) => block.key === selectedKey
      )
    : -1
  const pointedSelected: Pointed | undefined =
    selection && selectedIndex >= 0
      ? { index: selectedIndex, item: selection.item?.index ?? null }
      : undefined
  const selectedEntry = selectedBlock ? entryOf(selectedBlock) : undefined
  const position = selectedBlock ? blocks.indexOf(selectedBlock) : -1

  return (
    <Motion>
      <Page.Main>
        <Page.Title>{t('builder.page', { title })}</Page.Title>
        <Shell $from={BUILDER_COLUMNS_PX}>
          <BuilderHeader
            title={title}
            document={doc}
            kind={uid.split('.').pop() ?? uid}
            entryPath={entryPath}
            status={state.status}
            isDirty={state.isDirty}
            savedAgo={savedAgo}
            device={device}
            onDevice={setDevice}
            mode={mode}
            onMode={setMode}
            budget={budget}
            onSave={state.saveNow}
            isReadOnly={isReadOnly}
            onOpenSettings={canOpenSettings ? () => setIsSettingsOpen(true) : undefined}
            isSettingsOpen={isSettingsOpen}
          >
            {doc?.editorial ? (
              <ReviewActions
                page={{ uid, documentId, locale: doc.locale }}
                state={doc.editorial.state}
                isBusy={state.isDirty || state.status === 'saving' || state.status === 'conflict'}
                isIncomplete={state.status === 'incomplete'}
                site={doc.siteName ?? doc.site ?? ''}
                budget={budget}
                pageType={pageType}
                perform={transition.perform}
                notify={transition.notify}
                onMoved={() => void state.adopt()}
                scheduleRequest={scheduleRequest}
                reviewRequest={reviewRequest}
                onWarnings={(warnings) => setLinkWarnings(linkWarningsOf(warnings, blocks, ZONE))}
                onShowLink={({ zone, position: at, field }) => {
                  // Only a link of the builder's zone names one of its blocks.
                  const block = zone === ZONE ? blocks[at] : undefined
                  const place = linkPlaceOf(field)
                  if (!block || !place) return
                  select({
                    key: block.key,
                    item:
                      place.kind === 'item'
                        ? { field: place.field, index: place.index }
                        : undefined,
                  })
                }}
              />
            ) : null}
          </BuilderHeader>
          <BuilderNotices
            state={state}
            doc={doc}
            refusedBlock={refusedBlock}
            isReadOnly={isReadOnly}
            select={select}
            setScheduleRequest={setScheduleRequest}
          />
          <Columns>
            <BuilderSidebar
              content={content}
              palette={palette}
              edits={edits}
              pageType={pageType}
              leftKb={leftKb}
              nameFor={nameFor}
              lockedKeys={lockedKeys}
              selectedKey={selectedKey}
              select={select}
              searchInput={searchInput}
              carrying={carrying}
              isReadOnly={isReadOnly}
              setIsSheetOpen={setIsSheetOpen}
            />
            <BuilderPreview
              preview={preview}
              frame={frame}
              documentId={documentId}
              doc={doc}
              title={title}
              width={width}
              onMessage={(message) => {
                onFrameMessage(message)
                playgroundRun.onFrameMessage(message)
              }}
            >
              <Overlay
                report={report}
                rendered={rendered}
                selected={pointedSelected}
                hovered={hovered}
                isDragging={drag !== undefined}
                target={target}
                onTarget={onTarget}
                onDrop={(gap) => dropAtPosition(positionOfGap(gap))}
                onMove={move}
                onDuplicate={copy}
                canDuplicate={selectedEntry !== undefined}
                onToggleStatic={toggleStatic}
                onAddAtEnd={() => {
                  select(undefined)
                  searchInput.current?.focus()
                }}
                isReadOnly={isReadOnly}
              />
            </BuilderPreview>
            {selectedBlock ? (
              <BlockPanel
                block={selectedBlock}
                name={nameFor(selectedBlock)}
                position={position}
                total={blocks.length}
                fields={fieldsFor(selectedBlock)}
                itemFields={itemFieldsFor(selectedBlock)}
                partFields={partFieldsFor(selectedBlock)}
                linkWarnings={linkWarnings.filter(({ key }) => key === selectedBlock.key)}
                item={selection?.item}
                cost={
                  selectedEntry
                    ? { kb: costKbOf(selectedEntry), isIsland: selectedEntry.cost.island !== null }
                    : undefined
                }
                {...withoutUndefined({ island: islandOf(selectedEntry) })}
                samples={samples}
                isFixed={lockedKeys.has(selectedBlock.key)}
                {...withoutUndefined({
                  site: doc?.site,
                  related: doc?.siteId ? { site: doc.siteId, locale: doc.locale } : undefined,
                })}
                run={{
                  phase: playgroundRun.phaseOf(selectedBlock.key),
                  canRun: playgroundRun.canRun,
                  onRun: () => playgroundRun.run(selectedBlock.key),
                }}
                isReadOnly={isReadOnly}
                onSetFields={setValues}
                onSetItem={setItem}
                onAddItem={addItem}
                onSelectItem={(item) => select({ key: selectedBlock.key, item })}
                onMove={move}
                onDuplicate={copy}
                onRemove={remove}
              />
            ) : (
              <Box
                tag="aside"
                aria-label={t('builder.panel.label')}
                data-shortcut-region="panel"
                tabIndex={-1}
                padding={5}
                background="neutral0"
                style={{ flex: '0 1 320px', borderLeft: `1px solid ${colors.neutral150}` }}
              >
                <Typography textColor="neutral600">{t('builder.panel.none')}</Typography>
              </Box>
            )}
          </Columns>
        </Shell>
        {leaveDialog}
        {isSheetOpen ? <ShortcutSheet onClose={() => setIsSheetOpen(false)} /> : null}
        <PageDialogs
          uid={uid}
          documentId={documentId}
          content={content}
          preview={preview}
          pageSettings={pageSettings}
          isReadOnly={isReadOnly}
          canSaveTemplate={canSaveTemplate}
          isSettingsOpen={isSettingsOpen}
          setIsSettingsOpen={setIsSettingsOpen}
          settingsTab={settingsTab}
          setSettingsTab={setSettingsTab}
          isTemplateOpen={isTemplateOpen}
          setIsTemplateOpen={setIsTemplateOpen}
        />
        {toast ? (
          <Toast key={toast.id} role="status">
            <span>{toast.text}</span>
            {state.canUndo ? (
              <Button type="button" size="S" variant="tertiary" onClick={goBack}>
                {t('builder.toast.undo')}
              </Button>
            ) : null}
          </Toast>
        ) : null}
      </Page.Main>
    </Motion>
  )
}
