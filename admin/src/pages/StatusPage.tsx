import { Box, Button, Flex, LinkButton, Typography, useNotifyAT } from '@strapi/design-system'
import { Layouts, Page, useAuth } from '@strapi/strapi/admin'
import type { ReactNode } from 'react'
import { useIntl } from 'react-intl'
import { NavLink } from 'react-router-dom'

import type { StatusReport } from '../../../server/src/types/status'
import { ContractsSection } from '../components/status/ContractsSection'
import { DiagnosticsButton } from '../components/status/DiagnosticsButton'
import { FrontendsSection } from '../components/status/FrontendsSection'
import { HostCheckSection } from '../components/status/HostCheckSection'
import { PluginChecksSections } from '../components/status/PluginChecksSections'
import { Section } from '../components/status/parts'
import { SiblingsSection } from '../components/status/SiblingsSection'
import { SitesSection } from '../components/status/SitesSection'
import { StatCards } from '../components/status/StatCards'
import { useHostCheckRun } from '../hooks/useHostCheckRun'
import { useStatus } from '../hooks/useStatus'
import { useMessages } from '../messages'
import { SITES_READ_PERMISSION, STATUS_READ_PERMISSION } from '../permissions'
import { PLUGIN_ID } from '../pluginId'
import { relativeTime } from '../utils/relativeTime'

/** The Micelio page of the admin: what runs, what is reachable and what failed (issue #8). */
export default function StatusPage() {
  const { t } = useMessages()
  return (
    <Page.Protect permissions={[STATUS_READ_PERMISSION]}>
      <Page.Main>
        <Page.Title>{t('status.title')}</Page.Title>
        <StatusContent />
      </Page.Main>
    </Page.Protect>
  )
}

function StatusContent() {
  const { t } = useMessages()
  const { resource, reload, refresh } = useStatus()
  const header = (action?: ReactNode) => (
    <Layouts.Header
      title={t('status.title')}
      subtitle={t('status.subtitle')}
      primaryAction={action}
    />
  )
  if (resource.kind === 'loading') {
    return (
      <>
        {header()}
        <Layouts.Content>
          <Page.Loading>{t('status.loading')}</Page.Loading>
        </Layouts.Content>
      </>
    )
  }
  if (resource.kind === 'error') {
    return (
      <>
        {header()}
        <Layouts.Content>
          <Section title={t('status.error.title')}>
            <Flex direction="column" alignItems="flex-start" gap={2}>
              <Typography textColor="neutral600">{t('status.error')}</Typography>
              <Button variant="secondary" size="S" onClick={reload}>
                {t('status.retry')}
              </Button>
            </Flex>
          </Section>
        </Layouts.Content>
      </>
    )
  }
  return <LoadedStatus report={resource.data} refresh={refresh} header={header} />
}

function LoadedStatus({
  report,
  refresh,
  header,
}: {
  report: StatusReport
  refresh: () => Promise<void>
  header: (action?: ReactNode) => ReactNode
}) {
  const { t } = useMessages()
  const { locale } = useIntl()
  const { notifyStatus, notifyAlert } = useNotifyAT()
  const canReadSites = useAuth('StatusPage', (auth) => auth.permissions).some(
    ({ action, subject }) =>
      action === SITES_READ_PERMISSION.action && subject === SITES_READ_PERMISSION.subject
  )
  // The run lives here, not in the card: its button is in the page header.
  const hostCheck = useHostCheckRun(report.hostCheck)
  const runHostCheck = async () => {
    const answer = await hostCheck.run()
    // The table changes without a focus move: say what the run found.
    // The plugins' checks ran with it: load their results.
    if (answer) await refresh()
    if (answer) {
      notifyStatus(
        `${t(answer.ok ? 'status.hostCheck.ok' : 'status.hostCheck.failed')} ${t(
          'status.hostCheck.checkedAt',
          {
            time: relativeTime(answer.checkedAt, Date.now(), locale),
            environment: answer.environment,
          }
        )}.`
      )
    } else notifyAlert(t('status.hostCheck.runFailed'))
  }
  return (
    <>
      {header(
        <Flex gap={2}>
          <Button variant="tertiary" size="L" loading={hostCheck.isRunning} onClick={runHostCheck}>
            {t(hostCheck.isRunning ? 'status.hostCheck.running' : 'status.hostCheck.run')}
          </Button>
          {canReadSites ? (
            <LinkButton tag={NavLink} size="L" to={`/plugins/${PLUGIN_ID}/sites`}>
              {t('status.manageSites')}
            </LinkButton>
          ) : null}
        </Flex>
      )}
      <Layouts.Content>
        <Flex direction="column" alignItems="stretch" gap={6}>
          <StatCards report={report} />
          <HostCheckSection run={hostCheck} />
          <Flex gap={6} alignItems="stretch" wrap="wrap">
            <Box flex="1" minWidth="320px" display="flex">
              <SiblingsSection siblings={report.siblings} />
            </Box>
            <Box flex="1" minWidth="320px" display="flex">
              <ContractsSection report={report} />
            </Box>
          </Flex>
          <PluginChecksSections report={report} />
          <FrontendsSection frontends={report.frontends} />
          <SitesSection sites={report.sites} />
          <DiagnosticsButton report={report} />
        </Flex>
      </Layouts.Content>
    </>
  )
}
