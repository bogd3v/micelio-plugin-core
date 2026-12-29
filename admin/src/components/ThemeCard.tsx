import { Box, Button, Dialog, Flex, LinkButton, Typography } from '@strapi/design-system'
import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import styled from 'styled-components'

import type { CatalogueReport, FrontendThemeStatus } from '../../../server/src/types/themes'
import { useMessages } from '../messages'
import {
  admissionPasses,
  isActive as isRendered,
  layoutVariants,
  listedBadge,
  manualCheckDate,
  modeNames,
  themeLabel,
  versionChange,
  type ListedBadge,
  type ThemeActions,
  type ThemeCardModel,
} from '../utils/themes'
import { ListedTheme } from './ListedTheme'
import { ThemeListActions, type ThemeListHandlers } from './ThemeListActions'

type Tone = 'neutral' | 'success' | 'danger' | 'warning' | 'secondary' | 'alternative'

/** One chip of a card, or of the header of "What it ships". */
export type Chip = { key: string; tone: Tone; text: string }

// The active theme's card has a border in the success colour; the others keep the same space.
const CardBox = styled(Box)<{ $isActive: boolean }>`
  border: 2px solid
    ${({ $isActive, theme }) => ($isActive ? theme.colors.success600 : 'transparent')};
`

// The artboard's chips and badges: the Design System's colours, in its sentence case (its `Badge`
// sets the text in capitals). A warning's text is `neutral800`: `warning700` on `warning100` is
// 4.0:1, under the 4.5:1 of WCAG AA.
const Tag = styled.span<{ $tone: Tone; $size: 'chip' | 'badge' }>`
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.2rem 0.8rem;
  border-radius: ${({ theme }) => theme.borderRadius};
  font-size: ${({ $size }) => ($size === 'chip' ? '1.1rem' : '1.2rem')};
  line-height: 1.5;
  white-space: nowrap;
  ${({ $tone, theme }) =>
    $tone === 'neutral'
      ? `background: ${theme.colors.neutral100};
         border: 1px solid ${theme.colors.neutral200};
         color: ${theme.colors.neutral800};`
      : `background: ${theme.colors[`${$tone}100`]};
         color: ${$tone === 'warning' ? theme.colors.neutral800 : theme.colors[`${$tone}700`]};`}
  font-weight: ${({ $tone, $size }) => ($tone === 'neutral' && $size === 'chip' ? 400 : 600)};
`

const Dot = styled.span`
  width: 0.6rem;
  height: 0.6rem;
  border-radius: 50%;
  background: ${({ theme }) => theme.colors.success600};
`

// The summary is the report's Markdown, shown as written: the page renders no Markdown.
const Summary = styled.pre`
  margin: 0;
  text-align: start;
  white-space: pre-wrap;
  font: inherit;
`

/** Where a card's buttons go: the paths of the pages they open. */
export interface ThemeCardLinks {
  /** The theme preview of a version. */
  preview: string
  /** The Customize page of the site. */
  customize: string
  /** The page "What it ships" of the version. */
  contents: string
}

/**
 * One card of the Themes page (issue #288): the theme's name and meta line with its badge, its chips
 * (modes, variants, admission, accessibility, rebuild), the note of a registry code theme the image
 * was not built with or of an update, and its buttons. A theme of the site's installed list has the badge and the text of its state
 * (issue #419). A registry card adds the theme to that list or removes it, and offers Preview only
 * when a store holds the theme (issue #292); it also activates the theme (issue #420). An installed or
 * update card does not: there a theme is activated from its preview.
 */
export function ThemeCard(props: {
  card: ThemeCardModel
  isActive: boolean
  rebuild: boolean
  site: string
  links: ThemeCardLinks
  /** The frontend's status and origin, for a theme of the installed list. */
  status?: FrontendThemeStatus | null
  origin?: string | null
  /** What a registry card does with the installed list; absent on the other tabs. */
  list?: ThemeListHandlers & {
    actions: ThemeActions
    isSending: boolean
    isBusy: boolean
    listCount: number
    changeNoticeId: string | undefined
    /** Whether the page waits for this theme to install, to switch the site to it. */
    isAwaited: boolean
    offersPreview: boolean
    saysInstallToPreview: boolean
  }
}) {
  const { t } = useMessages()
  const { card, isActive, rebuild, site, links, status = null, origin = null, list } = props
  const label = themeLabel(card.theme)
  // Without the frontend's status every code theme reads as one the image lacks; the catalogue
  // still says which are built in, and those do not get the note that says the opposite.
  const isBuiltIn =
    list?.actions.remove.kind === 'disabled' && list.actions.remove.reason === 'builtIn'
  const isUpdate = card.kind === 'update'
  const meta = isUpdate
    ? [
        t('themes.update.from', { from: card.from ?? '' }),
        t(`themes.bump.${versionChange(card.from ?? '', card.theme.version ?? '')}`),
        card.contract ? t('themes.contract', { contract: card.contract }) : '',
      ]
    : [
        label,
        card.contract ? t('themes.contract', { contract: card.contract }) : '',
        t(card.code ? 'themes.kind.code' : 'themes.kind.data'),
        card.license ?? '',
      ]
  return (
    <CardBox
      tag="article"
      aria-label={label}
      data-theme-card={card.theme.id}
      background="neutral0"
      paddingTop={4}
      paddingBottom={4}
      paddingLeft={5}
      paddingRight={5}
      hasRadius
      shadow="tableShadow"
      $isActive={isActive}
    >
      <Flex direction="column" alignItems="stretch" gap="1rem">
        <Flex justifyContent="space-between" alignItems="center" gap={2}>
          <Flex direction="column" alignItems="flex-start">
            <Typography variant="delta" tag="h3" fontWeight="semiBold">
              {isUpdate ? `${card.name} ${card.theme.version ?? ''}` : card.name}
            </Typography>
            <Typography variant="pi" textColor="neutral600">
              {meta.filter(Boolean).join(' · ')}
            </Typography>
          </Flex>
          <CardBadge card={card} isActive={isActive} />
        </Flex>
        {isUpdate || card.listed?.isDescribed === false ? null : (
          <Chips card={card} rebuild={rebuild} />
        )}
        {card.listed ? (
          <ListedTheme
            listed={card.listed}
            theme={label}
            site={site}
            isActive={isRendered(card.theme, status)}
            origin={origin}
            isAwaited={list?.isAwaited ?? false}
          />
        ) : null}
        {card.kind === 'registry' && rebuild && !isBuiltIn ? (
          <Typography tag="p" variant="pi" textColor="neutral600">
            {t('themes.registry.code')}
          </Typography>
        ) : null}
        {list?.saysInstallToPreview ? (
          <Typography tag="p" variant="pi" textColor="neutral600">
            {t('themes.registry.installToPreview')}
          </Typography>
        ) : null}
        {isUpdate ? (
          <Typography tag="p" variant="pi" textColor="neutral600">
            {t('themes.update.body', { from: card.from ?? '', version: card.theme.version ?? '' })}
          </Typography>
        ) : null}
        {list ? (
          <ThemeListActions
            card={card}
            actions={list.actions}
            site={site}
            isSending={list.isSending}
            isBusy={list.isBusy}
            listCount={list.listCount}
            changeNoticeId={list.changeNoticeId}
            onInstall={list.onInstall}
            onRemove={list.onRemove}
            onActivate={list.onActivate}
            onInstallAndActivate={list.onInstallAndActivate}
          >
            {list.offersPreview ? <PreviewLink card={card} site={site} to={links.preview} /> : null}
            <ContentsLink card={card} to={links.contents} />
          </ThemeListActions>
        ) : (
          <Flex gap={2} wrap="wrap">
            {isActive ? (
              <LinkButton tag={NavLink} to={links.customize} variant="tertiary" size="M">
                {t('themes.customize')}
              </LinkButton>
            ) : (
              <PreviewLink card={card} site={site} to={links.preview} />
            )}
            <ContentsLink card={card} to={links.contents} />
            {card.kind === 'installed' && card.report ? (
              <ReportDialog report={card.report} theme={label} />
            ) : null}
          </Flex>
        )}
      </Flex>
    </CardBox>
  )
}

const LISTED_TONES: Record<ListedBadge, Tone> = {
  installed: 'success',
  installing: 'secondary',
  failed: 'danger',
  retrying: 'warning',
  waiting: 'alternative',
  unknown: 'neutral',
}

function CardBadge({ card, isActive }: { card: ThemeCardModel; isActive: boolean }) {
  const { t } = useMessages()
  if (isActive) {
    return (
      <Tag $tone="success" $size="badge" data-badge="active">
        <Dot aria-hidden="true" />
        {t('themes.badge.active')}
      </Tag>
    )
  }
  if (card.listed) {
    const badge = listedBadge(card.listed.state)
    return (
      <Tag $tone={LISTED_TONES[badge]} $size="badge" data-badge={badge}>
        {t(`themes.list.badge.${badge}`)}
      </Tag>
    )
  }
  if (card.kind === 'registry') {
    return (
      <Tag $tone="alternative" $size="badge">
        {t('themes.badge.registry', { tier: card.tier ?? '' })}
      </Tag>
    )
  }
  if (card.kind === 'update') {
    return (
      <Tag $tone="secondary" $size="badge">
        {t('themes.badge.update')}
      </Tag>
    )
  }
  return (
    <Tag $tone="neutral" $size="badge">
      {t('themes.badge.installed')}
    </Tag>
  )
}

function Chips({ card, rebuild }: { card: ThemeCardModel; rebuild: boolean }) {
  const { t } = useMessages()
  const chips: Chip[] = []
  if (card.modes?.length) {
    chips.push({ key: 'modes', tone: 'neutral', text: modeNames(card.modes).join(' · ') })
  }
  if (card.layout) {
    chips.push({ key: 'layout', tone: 'neutral', text: layoutVariants(card.layout).join(' · ') })
  }
  chips.push(...admissionChipsOf(card.report, t))
  if (card.slots) {
    chips.push({
      key: 'slots',
      tone: 'neutral',
      text: t('themes.slots.chip', { count: card.slots }),
    })
  }
  if (!card.code) chips.push({ key: 'rebuild', tone: 'secondary', text: t('themes.noRebuild') })
  else if (rebuild) chips.push({ key: 'rebuild', tone: 'warning', text: t('themes.needsImage') })
  if (!card.runs) chips.push({ key: 'runs', tone: 'neutral', text: t('themes.runs.not') })
  return <ChipRow chips={chips} />
}

/**
 * The admission chips of a theme, as its card on the Themes page shows them: the admission result
 * and, when the report records one for that version, the manual accessibility check. The theme
 * preview shows them under "Checks".
 */
export function AdmissionChips({ report }: { report: CatalogueReport | undefined }) {
  const { t } = useMessages()
  return <ChipRow chips={admissionChipsOf(report, t)} />
}

/** A row of chips, in the Design System's colours. */
export function ChipRow({ chips }: { chips: Chip[] }) {
  return (
    <Flex gap="0.6rem" wrap="wrap">
      {chips.map(({ key, tone, text }) => (
        <Tag key={key} $tone={tone} $size="chip" data-chip={key}>
          {text}
        </Tag>
      ))}
    </Flex>
  )
}

/** The chips of an admission report: its result and its manual accessibility check. */
export function admissionChipsOf(
  report: CatalogueReport | undefined,
  t: (id: string, values?: Record<string, string | number>) => string
): Chip[] {
  const chips: Chip[] = []
  if (!report) {
    chips.push({ key: 'admission', tone: 'neutral', text: t('themes.report.none') })
  } else if (!report.ok) {
    chips.push({ key: 'admission', tone: 'danger', text: t('themes.report.failed') })
  } else {
    const { aa, budgets } = admissionPasses(report)
    const text = [
      t('themes.report.ok'),
      aa ? t('themes.report.aa') : '',
      budgets ? t('themes.report.budgets') : '',
    ]
    chips.push({ key: 'admission', tone: 'success', text: text.filter(Boolean).join(' · ') })
  }
  const checked = manualCheckDate(report)
  if (checked !== null) {
    chips.push({
      key: 'a11y',
      tone: 'success',
      text: checked ? t('themes.a11y', { date: checked }) : t('themes.a11y.undated'),
    })
  }
  return chips
}

function PreviewLink(props: { card: ThemeCardModel; site: string; to: string }) {
  const { t } = useMessages()
  const { card, site, to } = props
  const theme = themeLabel(card.theme)
  const isUpdate = card.kind === 'update'
  return (
    <LinkButton
      tag={NavLink}
      to={to}
      variant={card.kind === 'registry' ? 'tertiary' : 'default'}
      size="M"
      aria-label={
        isUpdate
          ? t('themes.preview.update.label', { theme })
          : t('themes.preview.label', { theme, site })
      }
    >
      {isUpdate ? t('themes.preview.update') : t('themes.preview', { site })}
    </LinkButton>
  )
}

/**
 * "What it ships" (issue #293), on an installed or registry card of a version a catalogue names: the
 * route refuses any other.
 */
function ContentsLink({ card, to }: { card: ThemeCardModel; to: string }) {
  const { t } = useMessages()
  if (card.kind === 'update' || !card.theme.version || card.listed?.isDescribed === false) {
    return null
  }
  return (
    <LinkButton
      tag={NavLink}
      to={to}
      variant="tertiary"
      size="M"
      aria-label={t('themes.contents.link.label', { theme: themeLabel(card.theme) })}
    >
      {t('themes.contents.link')}
    </LinkButton>
  )
}

/** The Admission report button and the dialog with the report's summary that it opens. */
function ReportDialog({ report, theme }: { report: CatalogueReport; theme: string }): ReactNode {
  const { t } = useMessages()
  return (
    <Dialog.Root>
      <Dialog.Trigger>
        <Button variant="tertiary" size="M" aria-label={t('themes.report.label', { theme })}>
          {t('themes.report.open')}
        </Button>
      </Dialog.Trigger>
      <Dialog.Content>
        <Dialog.Header>{t('themes.report.title', { theme })}</Dialog.Header>
        <Dialog.Body>
          <Typography textColor="neutral700">
            <Summary>{report.summary || t('themes.report.empty')}</Summary>
          </Typography>
        </Dialog.Body>
        <Dialog.Footer>
          <Dialog.Cancel>
            <Button variant="tertiary" fullWidth>
              {t('themes.report.close')}
            </Button>
          </Dialog.Cancel>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
