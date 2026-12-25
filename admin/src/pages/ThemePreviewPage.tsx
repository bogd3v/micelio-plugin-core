import { Button, Flex, Typography } from '@strapi/design-system'
import { Page } from '@strapi/strapi/admin'
import { useId, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'

import { MAX_INSTALLED_THEMES } from '../../../server/src/constants/themes'
import type { PreviewThemeOverride } from '../../../server/src/types/preview'
import { ChevronLeftIcon } from '../components/builder/icons'
import { Shell } from '../components/builder/layout'
import { Close } from '../components/customize/customizerLayout'
import { InstallActivateDialog } from '../components/InstallActivateDialog'
import { Notice } from '../components/Notice'
import { ThemeChangeNotice } from '../components/ThemeChangeNotice'
import {
  Band,
  Body,
  Controls,
  DESKTOP_FRAME_PX,
  Notices,
  PageSelect,
  PHONE_FRAME_PX,
  PREVIEW_VIEWS,
  TitleBlock,
  TopBar,
  ViewButton,
  ViewGroup,
  type PreviewView,
} from '../components/themePreview/layout'
import { FrameLabel, ThemeFrame } from '../components/themePreview/ThemeFrame'
import { WhatChanges } from '../components/themePreview/WhatChanges'
import { useSiteCustomization } from '../hooks/useSiteCustomization'
import { useSites } from '../hooks/useSites'
import { isChanging, useThemeChange } from '../hooks/useThemeChange'
import { useThemes } from '../hooks/useThemes'
import { useMessages } from '../messages'
import { THEMES_MANAGE_PERMISSION } from '../permissions'
import { PLUGIN_ID } from '../pluginId'
import type { PreviewMode } from '../utils/previewPane'
import { DEFAULT_LOCALES } from '../utils/sitesPage'
import {
  activationRebuild,
  installedTheme,
  isActive,
  isInstalled,
  needsRebuild,
  previewActivation,
  reportOf,
  staticThemeLabel,
  themeLabel,
  themeName,
  unappliedOverrides,
  type ThemeRef,
} from '../utils/themes'

/**
 * The theme preview (issues #59 and #289): a page of the site in its active theme and in a candidate,
 * side by side, each frame with a token of its own; the candidate's token carries the theme (ADR-0019
 * of `micelio`, amendment of 2026-11-25), never its URL. Opened from the Themes page with `?site=`,
 * `?theme=` and `?version=`, full screen (`MicelioLayout` renders it without the sub-navigation), laid
 * out as the artboard `ThemePreview.dc.html`: a top bar, the comparison in three views and the side
 * column "What changes". A data-only theme of the registry that is not installed is installed first, after
 * a dialog (issue #420).
 */
export default function ThemePreviewPage() {
  const { t } = useMessages()
  return (
    <Page.Protect permissions={[THEMES_MANAGE_PERMISSION]}>
      <Page.Main>
        <Page.Title>{t('themePreview.title')}</Page.Title>
        <ThemePreviewContent />
      </Page.Main>
    </Page.Protect>
  )
}

function ThemePreviewContent() {
  const { t } = useMessages()
  const selectId = useId()
  const noticeId = useId()
  const reasonId = useId()
  const [searchParams] = useSearchParams()
  const slug = searchParams.get('site')
  const candidate: ThemeRef = {
    id: searchParams.get('theme') ?? '',
    ...(searchParams.get('version') ? { version: searchParams.get('version') ?? '' } : {}),
  }
  const { state, reload, refresh, poll, reads } = useThemes(slug)
  const data = state.kind === 'ready' ? state.data : undefined
  const siteSlug = data?.site.slug ?? slug ?? ''
  const unapplied = useSiteOverrides(data ? siteSlug : null)
  const [pageKey, setPageKey] = useState<string | null>(null)
  const [mode, setMode] = useState<PreviewMode>('live')
  const [view, setView] = useState<PreviewView>('compare')
  // The page and mode the current theme's frame has loaded: the candidate's asks for its token after it.
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const { change, activate, installAndActivate } = useThemeChange(siteSlug, {
    asked: slug,
    data,
    reads,
    refresh,
    poll,
  })
  const siteQuery = slug ? `?site=${encodeURIComponent(slug)}` : ''
  const backPath = `/plugins/${PLUGIN_ID}/themes${siteQuery}`
  const back = (
    <Close to={backPath} aria-label={t('themePreview.back')}>
      <ChevronLeftIcon />
    </Close>
  )

  if (state.kind === 'loading') return <Page.Loading>{t('themes.loading')}</Page.Loading>
  if (state.kind === 'error' || !data) {
    return (
      <Shell>
        <TopBar>
          {back}
          <Typography variant="delta" tag="h1">
            {t('themePreview.title')}
          </Typography>
        </TopBar>
        <Notices>
          <Flex direction="column" alignItems="flex-start" gap={2}>
            <Typography textColor="neutral600">{t('themes.error')}</Typography>
            <Button variant="secondary" size="S" onClick={reload}>
              {t('status.retry')}
            </Button>
          </Flex>
        </Notices>
      </Shell>
    )
  }

  const { site, status, catalogue, staticTheme, pages } = data
  const keyOf = (page: (typeof pages)[number]) =>
    `${page.uid}:${page.documentId}:${page.locale ?? ''}`
  const page = pages.find((each) => keyOf(each) === pageKey) ?? pages[0]
  const installed = isInstalled(candidate, catalogue)
  const candidateVersion =
    candidate.version ??
    catalogue?.installed.find(({ id }) => id === candidate.id)?.version ??
    status?.available.builtIn.find(({ id }) => id === candidate.id)?.version
  const candidateRef = {
    id: candidate.id,
    ...(candidateVersion ? { version: candidateVersion } : {}),
  }
  const override: PreviewThemeOverride | undefined =
    installed && candidateVersion ? { id: candidate.id, version: candidateVersion } : undefined
  const listed =
    catalogue?.installed.find(
      ({ id, version }) => id === candidate.id && version === candidateVersion
    ) ??
    catalogue?.registry
      ?.find(({ id }) => id === candidate.id)
      ?.versions.find(({ version }) => version === candidateVersion)
  const code = listed?.code ?? false
  const tier =
    catalogue?.registry
      ?.find(({ id }) => id === candidate.id)
      ?.versions.find(({ version }) => version === candidateVersion)?.tier ?? ''
  const report = reportOf(listed?.report, catalogue)
  const rebuild = needsRebuild({ ...candidateRef, code }, status)
  const activation = previewActivation(candidateRef, data)
  // A build reads the pin of the default site alone (bogd3v/micelio#1013): for another site nothing here
  // says that the next build uses it.
  const isUnreadStatic = staticTheme !== null && !site.isDefault
  const reason =
    activation.reason === 'static' && isUnreadStatic ? 'staticNotDefault' : activation.reason
  const takes = activationRebuild({ ...candidateRef, code }, status)
  const hasButton = !rebuild && !isActive(candidateRef, status)
  const isDisabled = isChanging(change) || activation.reason !== null
  const describedBy = isChanging(change) ? noticeId : activation.reason ? reasonId : undefined
  const loadKey = page ? `${keyOf(page)}:${mode}` : ''
  const frameWidth = view === 'phone' ? PHONE_FRAME_PX : DESKTOP_FRAME_PX
  const candidateLabel = t('themePreview.candidate', { theme: themeLabel(candidateRef) })
  const themeLabelled = [themeName(candidate.id, catalogue), candidateVersion]
    .filter(Boolean)
    .join(' ')
  const title = t('themePreview.heading', { theme: themeLabelled, site: site.name })

  return (
    <Shell>
      <TopBar>
        {back}
        <TitleBlock>
          <Typography variant="delta" tag="h1" fontWeight="bold">
            {title}
          </Typography>
          <Typography variant="pi" textColor="neutral600">
            {t('themePreview.subtitle')}
          </Typography>
        </TitleBlock>
        <Controls>
          <Flex gap={2} alignItems="center">
            <Typography tag="label" htmlFor={selectId} variant="pi" fontWeight="bold">
              {t('themePreview.page')}
            </Typography>
            <PageSelect
              id={selectId}
              value={page ? keyOf(page) : ''}
              onChange={(event) => setPageKey(event.target.value)}
            >
              {pages.map((each) => (
                <option key={keyOf(each)} value={keyOf(each)}>
                  {t('themePreview.page.option', { title: each.title, type: each.pageType })}
                </option>
              ))}
            </PageSelect>
          </Flex>
          <ViewGroup role="group" aria-label={t('themePreview.view')}>
            {PREVIEW_VIEWS.map((each) => (
              <ViewButton
                key={each}
                type="button"
                aria-pressed={view === each}
                onClick={() => setView(each)}
              >
                {t(`themePreview.view.${each}`)}
              </ViewButton>
            ))}
          </ViewGroup>
          <Flex tag="label" gap={2} alignItems="center">
            <input
              type="checkbox"
              checked={mode === 'static'}
              onChange={(event) => setMode(event.target.checked ? 'static' : 'live')}
            />
            <Typography variant="pi">{t('preview.static')}</Typography>
          </Flex>
          {hasButton && activation.isInstall ? (
            <InstallActivateDialog
              name={themeLabelled}
              site={site.name}
              count={activation.isListed ? null : data.installed.length + 1}
              size="L"
              variant="default"
              isDisabled={isDisabled}
              reasonId={describedBy}
              onConfirm={() => void installAndActivate(candidateRef)}
            />
          ) : null}
          {hasButton && !activation.isInstall ? (
            <Button
              size="L"
              disabled={isDisabled}
              aria-describedby={describedBy}
              onClick={() =>
                void (activation.route === 'install'
                  ? installAndActivate(candidateRef)
                  : activate(candidateRef))
              }
            >
              {t('themePreview.activate', { site: site.name })}
            </Button>
          ) : null}
        </Controls>
      </TopBar>
      <Notices>
        {site.isDefault ? null : (
          <Notice
            role="status"
            text={t(isUnreadStatic ? 'themes.static.notDefault' : 'themes.notDefault', {
              site: site.name,
            })}
          />
        )}
        {rebuild ? (
          <Notice
            role="status"
            title={t('themes.rebuild.title')}
            text={t('themePreview.rebuild', { theme: themeLabel(candidateRef) })}
          />
        ) : null}
        {hasButton && reason ? (
          <Typography tag="p" textColor="neutral600" id={reasonId}>
            {t(`themes.actions.reason.${reason}`, {
              max: MAX_INSTALLED_THEMES,
              tier,
            })}
          </Typography>
        ) : null}
        <ThemeChangeNotice change={change} origin={site.origin} site={site.name} id={noticeId} />
      </Notices>
      <Body>
        <Band aria-label={t('themePreview.comparison')} $columns={view === 'candidate' ? 1 : 2}>
          {page ? (
            <>
              <ThemeFrame
                label={t('themePreview.current', {
                  theme: status
                    ? themeLabel(status.active)
                    : staticTheme
                      ? staticThemeLabel(staticTheme)
                      : '—',
                })}
                page={page}
                mode={mode}
                width={frameWidth}
                isHidden={view === 'candidate'}
                onLoaded={() => setLoadedKey(loadKey)}
              />
              {override ? (
                <ThemeFrame
                  label={candidateLabel}
                  page={page}
                  mode={mode}
                  width={frameWidth}
                  theme={override}
                  isWaiting={loadedKey !== loadKey}
                  isCandidate
                />
              ) : (
                <NotInstalled label={candidateLabel}>
                  <Notice
                    role="alert"
                    title={t('themePreview.notInstalled.title')}
                    text={t(
                      staticTheme
                        ? 'themePreview.notInstalled.static'
                        : 'themePreview.notInstalled',
                      { theme: themeLabel(candidateRef) }
                    )}
                  />
                </NotInstalled>
              )}
            </>
          ) : (
            <Typography textColor="neutral600">
              {t('themePreview.noPage', { site: site.name })}
            </Typography>
          )}
        </Band>
        <WhatChanges
          rebuild={isUnreadStatic && takes === 'none' ? 'notRead' : takes}
          candidate={themeLabel(candidateRef)}
          candidateId={candidate.id}
          unapplied={unapplied(installedTheme(candidateRef, catalogue)?.modes)}
          customizePath={`/plugins/${PLUGIN_ID}/customize${siteQuery}`}
          report={report}
          isStatic={staticTheme !== null}
        />
      </Body>
    </Shell>
  )
}

/** The candidate's column when no store of the frontend holds it: its label over the reason. */
function NotInstalled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Flex direction="column" alignItems="stretch" gap={2}>
      <FrameLabel label={label} isCandidate />
      {children}
    </Flex>
  )
}

/**
 * The site's accent overrides, read as the Customize page reads them (`useSiteCustomization`), as a
 * function of a theme's modes: the modes of the overrides it does not have (`unappliedOverrides`).
 * It answers `null`, and the page says nothing of the overrides, while the site's entry loads or when
 * it cannot be read.
 */
function useSiteOverrides(
  slug: string | null
): (modes: Parameters<typeof unappliedOverrides>[1]) => string[] | null {
  const { state: sites } = useSites()
  const site =
    slug && sites.kind === 'ready' ? sites.data.sites.find((each) => each.slug === slug) : undefined
  // The overrides are not localised: any locale of the site's entry holds them.
  const { state } = useSiteCustomization(site?.documentId, DEFAULT_LOCALES[0] ?? 'en')
  return (modes) =>
    state.kind === 'ready' ? unappliedOverrides(state.values.accents, modes) : null
}
