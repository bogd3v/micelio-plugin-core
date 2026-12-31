import { Box, Button, Flex, Tabs, Typography, VisuallyHidden } from '@strapi/design-system'
import { Layouts, Page } from '@strapi/strapi/admin'
import { useEffect, useId, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import styled from 'styled-components'

import type { ThemesAnswer } from '../../../server/src/types/themes'
import { InstalledCounter } from '../components/InstalledCounter'
import { Notice } from '../components/Notice'
import { ThemeCard } from '../components/ThemeCard'
import { ThemeChangeNotice } from '../components/ThemeChangeNotice'
import { useThemeList, type ThemeListChange } from '../hooks/useThemeList'
import { isChanging, useThemeChange, type ThemeChange } from '../hooks/useThemeChange'
import { useListPolling, useThemes } from '../hooks/useThemes'
import { useMessages } from '../messages'
import { THEMES_MANAGE_PERMISSION } from '../permissions'
import { PLUGIN_ID } from '../pluginId'
import {
  isActive,
  isBuiltIn,
  isPending,
  listedBadge,
  needsRebuild,
  offersPreview,
  saysInstallToPreview,
  staticThemeLabel,
  themeActions,
  themeCards,
  themeLabel,
  themeOfPin,
  withInstalledList,
  type ThemeCardKind,
  type ThemeCardModel,
} from '../utils/themes'

// Two cards a row, as the artboard lays them out; one on a narrow screen.
const Cards = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: ${({ theme }) => theme.spaces[4]};
  @media (max-width: 62rem) {
    grid-template-columns: minmax(0, 1fr);
  }
`

// The artboard's tabs: the Design System's, underlined, in sentence case and the body size.
const TabList = styled(Tabs.List)`
  gap: 0.4rem;
  border-bottom: 1px solid ${({ theme }) => theme.colors.neutral200};
`

const Tab = styled(Tabs.Trigger)`
  && {
    height: 4rem;
    padding-block: 0;
    padding-inline: 1.4rem;
    color: ${({ theme }) => theme.colors.neutral600};
  }
  && > span:first-of-type {
    font-size: 1.4rem;
    font-weight: 400;
    line-height: 1.5;
    text-transform: none;
    color: inherit;
  }
  &&[data-state='active'] {
    color: ${({ theme }) => theme.colors.primary600};
  }
  &&[data-state='active'] > span:first-of-type {
    font-weight: 600;
  }
`

const SiteSelect = styled.select`
  box-sizing: border-box;
  height: 4rem;
  padding: 0 1.2rem;
  border: 1px solid ${({ theme }) => theme.colors.neutral200};
  border-radius: ${({ theme }) => theme.borderRadius};
  background: ${({ theme }) => theme.colors.neutral0};
  color: ${({ theme }) => theme.colors.neutral800};
  font: inherit;
  font-size: 1.4rem;
`

const TAB_KINDS: ThemeCardKind[] = ['installed', 'registry', 'update']

/**
 * The Themes page (issues #59 and #288): for one site, the themes its frontend holds, those of the
 * registry and the updates, in three tabs, each card with its admission report; the way to the theme
 * preview and to the Customize page; revert. The registry tab also shows the site's installed list: its
 * counter and, on each theme of it, how far the frontend is (issue #419). It adds a theme to the list or
 * removes one (issue #292), and activates a theme, installed first when it is not (issue #420).
 *
 * @remarks
 * Everything comes from `GET /micelio/themes`, which reads the frontend on the server: the admin
 * never calls the frontend or the registry (decision D1 of 2026-11-25).
 */
export default function ThemesPage() {
  const { t } = useMessages()
  return (
    <Page.Protect permissions={[THEMES_MANAGE_PERMISSION]}>
      <Page.Main>
        <Page.Title>{t('themes.title')}</Page.Title>
        <ThemesContent />
      </Page.Main>
    </Page.Protect>
  )
}

function ThemesContent() {
  const { t, rich } = useMessages()
  const [searchParams, setSearchParams] = useSearchParams()
  const chosen = searchParams.get('site')
  const { state, reload, refresh, poll, reread, isUnread, reads } = useThemes(chosen)
  const data = state.kind === 'ready' ? state.data : undefined
  const { change, activate, installAndActivate, revert } = useThemeChange(
    data?.site.slug ?? chosen ?? '',
    { asked: chosen, data, reads, refresh, poll }
  )
  const noticeId = useId()
  const list = useThemeList(data?.site.slug ?? chosen ?? '', { asked: chosen, reread })
  const headingRef = useRef<HTMLHeadingElement>(null)
  const all = themeCards(data?.catalogue ?? null, data?.status ?? null)
  const cards = {
    ...all,
    registry: withInstalledList(
      all.registry,
      data?.installed ?? [],
      data?.status ?? null,
      data?.catalogue ?? null
    ),
  }
  useListPolling(
    cards.registry.some(({ listed }) => listed && isPending(listed.state)),
    reads,
    poll,
    // `useThemeChange` reads the answer itself while it waits.
    change.kind === 'waiting' || change.kind === 'installing',
    data,
    chosen
  )

  if (state.kind === 'loading') {
    return (
      <>
        <Layouts.Header title={t('themes.title')} />
        <Page.Loading>{t('themes.loading')}</Page.Loading>
      </>
    )
  }
  if (state.kind === 'error' || !data) {
    return (
      <>
        <Layouts.Header title={t('themes.title')} />
        <Layouts.Content>
          <Flex direction="column" alignItems="flex-start" gap={2}>
            <Typography textColor="neutral600">{t('themes.error')}</Typography>
            <Button variant="secondary" size="S" onClick={reload}>
              {t('status.retry')}
            </Button>
          </Flex>
        </Layouts.Content>
      </>
    )
  }

  const { site, status, catalogue } = data
  const changeNoticeId = isChanging(change) ? noticeId : undefined
  const isRegistryUnread = catalogue !== null && catalogue.registry === null
  const linksOf = (card: ThemeCardModel) => ({
    preview: `/plugins/${PLUGIN_ID}/themes/preview?${new URLSearchParams({
      site: site.slug,
      theme: card.theme.id,
      ...(card.theme.version ? { version: card.theme.version } : {}),
    })}`,
    customize: `/plugins/${PLUGIN_ID}/customize?${new URLSearchParams({ site: site.slug })}`,
    contents: `/plugins/${PLUGIN_ID}/themes/contents?${new URLSearchParams({
      site: site.slug,
      theme: card.theme.id,
      version: card.theme.version ?? '',
    })}`,
  })
  // The pressed button was disabled while the change was sent, and its card may be drawn again or
  // go: the focus moves to the heading above the cards, whatever the server answered.
  const focusHeading = () => headingRef.current?.focus()
  // An answer that arrives with another site on the page moves nothing there.
  const changeTo = async (sent: Promise<boolean>) => {
    if (await sent) focusHeading()
  }
  const listOf = (card: ThemeCardModel) => {
    const actions = themeActions(card, data)
    return {
      actions,
      isSending: list.change.kind === 'sending' && list.change.theme === themeLabel(card.theme),
      // One change at a time: a second one would replace what the first shows.
      isBusy: list.change.kind === 'sending',
      listCount: data.installed.length,
      changeNoticeId,
      isAwaited:
        change.kind === 'installing' && themeLabel(change.theme) === themeLabel(card.theme),
      offersPreview: offersPreview(card, catalogue, status),
      saysInstallToPreview: saysInstallToPreview(card, actions, catalogue),
      onInstall: () => void changeTo(list.add(card.theme)),
      onRemove: () => void changeTo(list.remove(card.theme)),
      onActivate: () =>
        void changeTo(
          isBuiltIn(card.theme, catalogue) ? activate(card.theme) : installAndActivate(card.theme)
        ),
      onInstallAndActivate: () => void changeTo(installAndActivate(card.theme)),
    }
  }
  const tabTitle: Record<ThemeCardKind, string> = {
    installed: t('themes.installed', { count: cards.installed.length }),
    registry: t('themes.registry', { count: cards.registry.length }),
    update: t('themes.updates', { count: cards.update.length }),
  }
  const empty: Record<ThemeCardKind, string> = {
    installed: t('themes.installed.none'),
    registry: t('themes.registry.empty'),
    update: t('themes.updates.none'),
  }

  return (
    <>
      <Layouts.Header
        title={t('themes.title')}
        subtitle={
          // A static site previews and activates nothing, and the notice names its theme.
          data.staticTheme ? null : (
            <Typography variant="epsilon" textColor="neutral600" tag="p">
              {status
                ? rich('themes.subtitle', {
                    site: site.name,
                    theme: themeLabel(status.active),
                    b: (chunks) => <strong>{chunks}</strong>,
                  })
                : t('themes.subtitle.unknown')}
            </Typography>
          )
        }
        primaryAction={
          <Flex gap={2} alignItems="center">
            <Typography variant="pi" fontWeight="semiBold" tag="label" htmlFor="themes-site">
              {t('themes.site')}
            </Typography>
            <SiteSelect
              id="themes-site"
              value={site.slug}
              onChange={(event) => setSearchParams({ site: event.target.value })}
            >
              {data.sites.map(({ slug, name }) => (
                <option key={slug} value={slug}>
                  {name}
                </option>
              ))}
            </SiteSelect>
          </Flex>
        }
      />
      <Layouts.Content>
        <Flex direction="column" alignItems="stretch">
          <Notices
            data={data}
            change={change}
            listChange={list.change}
            isUnread={isUnread}
            noticeId={noticeId}
            onRevert={() => void revert()}
            onRetry={reload}
          />
          <ListAnnouncer cards={cards.registry} />
          <Tabs.Root defaultValue="installed" variant="simple">
            <TabList aria-label={t('themes.tabs')}>
              {TAB_KINDS.map((kind) => (
                <Tab key={kind} value={kind}>
                  {tabTitle[kind]}
                </Tab>
              ))}
            </TabList>
            {TAB_KINDS.map((kind) => (
              <Tabs.Content key={kind} value={kind}>
                <Flex direction="column" alignItems="stretch" gap={4} paddingTop={6}>
                  {kind === 'registry' ? (
                    <Typography tag="h2" variant="delta" ref={headingRef} tabIndex={-1}>
                      {t('themes.registry.heading')}
                    </Typography>
                  ) : null}
                  {kind === 'registry' && catalogue?.registry ? (
                    <Typography tag="p" variant="pi" textColor="neutral600">
                      {t('themes.registry.note')}
                    </Typography>
                  ) : null}
                  {kind === 'registry' ? <InstalledCounter cards={cards.registry} /> : null}
                  {kind === 'registry' && isRegistryUnread ? (
                    <Typography textColor="neutral600">
                      {t('themes.registry.none', { reason: catalogue.reason ?? '—' })}
                    </Typography>
                  ) : null}
                  {cards[kind].length === 0 ? (
                    kind === 'registry' && isRegistryUnread ? null : (
                      <Typography textColor="neutral600">{empty[kind]}</Typography>
                    )
                  ) : (
                    <Cards>
                      {cards[kind].map((card) => (
                        <ThemeCard
                          key={`${card.theme.id}@${card.theme.version ?? ''}@${card.listed?.digest ?? ''}`}
                          card={card}
                          isActive={card.kind === 'installed' && isActive(card.theme, status)}
                          rebuild={needsRebuild({ ...card.theme, code: card.code }, status)}
                          site={site.name}
                          links={linksOf(card)}
                          status={status}
                          origin={site.origin}
                          {...(kind === 'registry' ? { list: listOf(card) } : {})}
                        />
                      ))}
                    </Cards>
                  )}
                </Flex>
              </Tabs.Content>
            ))}
          </Tabs.Root>
          <Box paddingTop={6}>
            <Typography tag="p" variant="pi" textColor="neutral600">
              {t('themes.footer')}
            </Typography>
          </Box>
        </Flex>
      </Layouts.Content>
    </>
  )
}

/**
 * Says, once, each theme of the list whose badge changed since the last read: nothing on the first
 * one, nor on a read with no change.
 */
function ListAnnouncer({ cards }: { cards: ThemeCardModel[] }) {
  const { t } = useMessages()
  const [text, setText] = useState('')
  const seenRef = useRef<Map<string, string> | null>(null)
  useEffect(() => {
    const now = new Map<string, string>()
    const changed: string[] = []
    for (const { theme, listed } of cards) {
      if (!listed) continue
      const key = `${themeLabel(theme)}@${listed.digest}`
      const badge = listedBadge(listed.state)
      now.set(key, badge)
      const before = seenRef.current?.get(key)
      if (before && before !== badge) {
        changed.push(`${themeLabel(theme)}: ${t(`themes.list.badge.${badge}`)}`)
      }
    }
    seenRef.current = now
    if (changed.length > 0) setText(changed.join('. '))
  })
  return (
    <VisuallyHidden>
      <span role="status" data-list-announcer>
        {text}
      </span>
    </VisuallyHidden>
  )
}

/**
 * What the artboard does not draw, above the tabs: a site that is not the default, a static site, a frontend
 * that does not answer or did not switch, a refused change of the installed list or a saved one the page
 * could not read back, the activation or revert under way, and the revert bar.
 */
function Notices(props: {
  data: ThemesAnswer
  change: ThemeChange
  listChange: ThemeListChange
  isUnread: boolean
  noticeId: string
  onRevert: () => void
  onRetry: () => void
}) {
  const { t } = useMessages()
  const { site, status, staticTheme } = props.data
  return (
    <Box>
      {site.isDefault || staticTheme ? null : (
        <Notice role="status" text={t('themes.notDefault', { site: site.name })} />
      )}
      {staticTheme ? (
        <Notice
          role="status"
          tone="info"
          title={t('themes.static.title', { site: site.name })}
          text={[
            t('themes.static.body', { theme: staticThemeLabel(staticTheme) }),
            // A build reads the pin of the default site alone (bogd3v/micelio#1013).
            t(site.isDefault ? 'themes.static.change' : 'themes.static.notDefault', {
              site: site.name,
            }),
          ].join(' ')}
        />
      ) : null}
      {status || staticTheme ? null : (
        <Notice
          role="alert"
          title={t('themes.frontend.title')}
          text={
            site.origin
              ? t('themes.frontend.body', { origin: site.origin })
              : t('themes.frontend.noUrl', { site: site.name })
          }
        >
          <Button variant="secondary" size="S" onClick={props.onRetry}>
            {t('status.retry')}
          </Button>
        </Notice>
      )}
      {status?.error ? (
        <Notice
          role="status"
          title={t('themes.switchError.title')}
          text={t('themes.switchError.body', {
            theme: status.error.requested ? themeLabel(status.error.requested) : '—',
            message: status.error.message,
          })}
        />
      ) : null}
      {props.listChange.kind === 'refused' ? (
        <Notice
          role="alert"
          text={
            props.listChange.code === 'themeChangeLimited'
              ? t('themes.change.limited')
              : (props.listChange.detail ?? t('themes.list.change.failed'))
          }
        />
      ) : null}
      {props.isUnread ? <Notice role="alert" text={t('themes.list.change.unread')} /> : null}
      <ThemeChangeNotice
        change={props.change}
        origin={site.origin}
        site={site.name}
        id={props.noticeId}
      />
      <RevertBar
        data={props.data}
        changeNoticeId={isChanging(props.change) ? props.noticeId : undefined}
        onRevert={props.onRevert}
      />
    </Box>
  )
}

function RevertBar(props: {
  data: ThemesAnswer
  changeNoticeId: string | undefined
  onRevert: () => void
}) {
  const { t } = useMessages()
  const { revert, site, staticTheme } = props.data
  // Nothing is activated on a static site, and it does not say which themes are installed.
  if (!revert || staticTheme) return null
  const previous = themeOfPin(revert.pin)
  const name = previous ? themeLabel(previous) : t('themes.default')
  return (
    <Box padding={3} marginBottom={2} background="neutral100" hasRadius>
      <Flex gap={3} alignItems="center" wrap="wrap">
        <Typography>{t('themes.revert.text', { theme: name, site: site.name })}</Typography>
        {revert.isInstalled ? (
          <Button
            variant="secondary"
            size="S"
            aria-describedby={props.changeNoticeId}
            disabled={props.changeNoticeId !== undefined}
            onClick={props.onRevert}
          >
            {t('themes.revert', { theme: name })}
          </Button>
        ) : (
          <Typography textColor="neutral600">{t('themes.revert.gone', { theme: name })}</Typography>
        )}
      </Flex>
    </Box>
  )
}
