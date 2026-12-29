import { Box, Button, Flex, Link, Typography } from '@strapi/design-system'
import { Layouts, Page } from '@strapi/strapi/admin'
import { NavLink, useSearchParams } from 'react-router-dom'

import type { ThemeContentsAnswer } from '../../../server/src/types/themes'
import { admissionChipsOf, ChipRow, type Chip } from '../components/ThemeCard'
import { Card, Line } from '../components/themeContents/Card'
import { Details } from '../components/themeContents/Details'
import { SlotTable } from '../components/themeContents/SlotTable'
import { Summary } from '../components/themeContents/Summary'
import { useThemeContents } from '../hooks/useThemeContents'
import { useMessages } from '../messages'
import { THEMES_MANAGE_PERMISSION } from '../permissions'
import { PLUGIN_ID } from '../pluginId'
import { drawnSlotCount, slotRowsOf } from '../utils/themeContents'

/**
 * What one theme ships (issue #293), at `themes/contents?site=&theme=&version=`: its slots, structure,
 * modes, fonts, languages and package, from `GET /micelio/themes/contents`. A theme that is not
 * installed shows what its admission report says, marked as declared by the registry.
 */
export default function ThemeContentsPage() {
  const { t } = useMessages()
  return (
    <Page.Protect permissions={[THEMES_MANAGE_PERMISSION]}>
      <Page.Main>
        <Page.Title>{t('themes.contents.link')}</Page.Title>
        <Contents />
      </Page.Main>
    </Page.Protect>
  )
}

function Contents() {
  const { t } = useMessages()
  const [searchParams] = useSearchParams()
  const site = searchParams.get('site') ?? ''
  const { state, reload } = useThemeContents(
    new URLSearchParams({
      site,
      id: searchParams.get('theme') ?? '',
      version: searchParams.get('version') ?? '',
    }).toString()
  )
  const back = (
    <Link tag={NavLink} to={`/plugins/${PLUGIN_ID}/themes?${new URLSearchParams({ site })}`}>
      {t('themes.contents.back')}
    </Link>
  )

  if (state.kind === 'loading') {
    return (
      <>
        <Layouts.Header title={t('themes.contents.link')} navigationAction={back} />
        <Page.Loading>{t('themes.contents.loading')}</Page.Loading>
      </>
    )
  }
  if (state.kind === 'refused') {
    // A refusal that another try cannot change (400, 404) offers none.
    const canRetry = state.code === undefined || state.code === 'themesFrontendUnavailable'
    return (
      <>
        <Layouts.Header title={t('themes.contents.link')} navigationAction={back} />
        <Layouts.Content>
          <Flex direction="column" alignItems="flex-start" gap={2}>
            <Typography textColor="neutral600" role="alert">
              {state.detail ?? t('themes.contents.error')}
            </Typography>
            {canRetry ? (
              <Button variant="secondary" size="S" onClick={reload}>
                {t('status.retry')}
              </Button>
            ) : null}
          </Flex>
        </Layouts.Content>
      </>
    )
  }
  return <Answer answer={state.data} back={back} />
}

function Answer({ answer, back }: { answer: ThemeContentsAnswer; back: JSX.Element }) {
  const { t } = useMessages()
  const { theme, report } = answer
  const isDeclared = answer.source === 'registry'
  const name = answer.source === 'installed' ? (answer.theme.name ?? theme.id) : theme.id
  const rows = slotRowsOf(answer)

  const meta = [
    `${theme.id} ${theme.version}`,
    ...(answer.source === 'registry'
      ? [answer.theme.license, t('themes.contents.tier', { tier: answer.theme.tier })]
      : []),
  ]
  const chips: Chip[] = [
    { key: 'kind', tone: 'neutral', text: t(theme.code ? 'themes.kind.code' : 'themes.kind.data') },
    { key: 'contract', tone: 'neutral', text: t('themes.contract', { contract: theme.contract }) },
  ]
  const drawn = rows ? drawnSlotCount(rows) : 0
  if (drawn) {
    chips.push({
      key: 'drawings',
      tone: 'success',
      text: t('themes.contents.chip.drawings', { count: drawn }),
    })
  }
  chips.push(...admissionChipsOf(report ?? undefined, t))
  if (isDeclared) {
    chips.push({ key: 'declared', tone: 'alternative', text: t('themes.contents.declared') })
  }

  // The footer says where the sizes shown come from; the size of the package is the report's alone.
  const footer: string[] = []
  if (answer.source === 'installed') {
    if (rows) footer.push(t('themes.contents.footer.installed'))
    if (typeof report?.packageBytes === 'number') footer.push(t('themes.contents.footer.package'))
  } else if (rows || typeof report?.packageBytes === 'number') {
    footer.push(t('themes.contents.footer.registry'))
  }

  // A theme that is not installed and names no report has the one line of `Details` for its slots too.
  const hasSlots = answer.source === 'installed' || theme.code || report !== null
  let slots: JSX.Element
  if (rows) {
    slots = (
      <SlotTable
        rows={rows}
        drawings={answer.source === 'installed' ? (answer.contents?.drawings ?? null) : undefined}
      />
    )
  } else {
    const isCodeUnknown = answer.source === 'registry' && theme.code
    slots = (
      <Line
        text={t(isCodeUnknown ? 'themes.contents.summary.code.unknown' : 'themes.contents.unsaid')}
      />
    )
  }

  return (
    <>
      <Layouts.Header
        title={t('themes.contents.title', { name })}
        navigationAction={back}
        subtitle={
          <Flex direction="column" alignItems="flex-start" gap={2} data-header>
            <Typography variant="epsilon" textColor="neutral600" tag="p">
              {meta.join(' · ')}
            </Typography>
            <ChipRow chips={chips} />
          </Flex>
        }
      />
      <Layouts.Content>
        <Flex direction="column" alignItems="stretch" gap={6}>
          <Summary answer={answer} />
          {hasSlots ? (
            <Card
              title={t('themes.contents.slots.heading')}
              {...(rows ? { intro: t('themes.contents.slots.intro') } : {})}
            >
              {slots}
            </Card>
          ) : null}
          <Details answer={answer} />
          {footer.length ? (
            <Box>
              <Typography tag="p" variant="pi" textColor="neutral600" data-footer>
                {footer.join(' ')}
              </Typography>
            </Box>
          ) : null}
        </Flex>
      </Layouts.Content>
    </>
  )
}
