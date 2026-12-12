import { Flex, Table, Tbody, Td, Th, Thead, Tr, Typography } from '@strapi/design-system'
import { useIntl } from 'react-intl'

import type {
  PluginChecksResult,
  StatusReport,
  StatusSite,
} from '../../../../server/src/types/status'
import { useMessages } from '../../messages'
import { localised } from '../../utils/localised'
import { Section, StatusBadge, type Tone } from './parts'

const PLUGIN_TONES: Record<'ok' | 'warn' | 'fail', Tone> = {
  ok: 'success',
  warn: 'warning',
  fail: 'danger',
}

/** One card per sibling plugin that registered status checks (`registerStatusChecks`). */
export function PluginChecksSections({ report }: { report: StatusReport }) {
  return (
    <>
      {Object.entries(report.plugins).map(([id, result]) => (
        <PluginChecksCard key={id} result={result} sites={report.sites} />
      ))}
    </>
  )
}

function PluginChecksCard({ result, sites }: { result: PluginChecksResult; sites: StatusSite[] }) {
  const { t, date } = useMessages()
  const { locale } = useIntl()
  const slugOf = (documentId: string) =>
    sites.find((site) => site.documentId === documentId)?.slug ?? documentId
  return (
    <Section title={localised(result.label, locale)}>
      <Typography textColor="neutral600">
        {result.ranAt === null
          ? t('status.plugins.notRun')
          : t('status.plugins.ranAt', { date: date(result.ranAt) })}
      </Typography>
      {result.ranAt !== null && result.checks.length === 0 ? (
        <Typography textColor="neutral600">{t('status.plugins.empty')}</Typography>
      ) : null}
      {result.checks.length > 0 ? (
        <Table colCount={4} rowCount={result.checks.length + 1}>
          <Thead>
            <Tr>
              <Th>
                <Typography variant="sigma">{t('status.plugins.column.site')}</Typography>
              </Th>
              <Th>
                <Typography variant="sigma">{t('status.plugins.column.check')}</Typography>
              </Th>
              <Th>
                <Typography variant="sigma">{t('status.plugins.column.status')}</Typography>
              </Th>
              <Th>
                <Typography variant="sigma">{t('status.plugins.column.found')}</Typography>
              </Th>
            </Tr>
          </Thead>
          <Tbody>
            {result.checks.map((check) => (
              <Tr key={`${check.site}:${check.id}`}>
                <Td>
                  <Typography>{slugOf(check.site)}</Typography>
                </Td>
                <Td>
                  <Typography fontWeight="bold">{localised(check.title, locale)}</Typography>
                </Td>
                <Td>
                  <StatusBadge tone={PLUGIN_TONES[check.status]}>
                    {t(`status.plugins.status.${check.status}`)}
                  </StatusBadge>
                </Td>
                <Td>
                  <Flex direction="column" alignItems="flex-start" gap={1}>
                    {check.detail ? (
                      <Typography textColor="neutral800">
                        {localised(check.detail, locale)}
                      </Typography>
                    ) : null}
                    {check.fix ? (
                      <Typography variant="pi" textColor="neutral800">
                        <strong>{t('status.plugins.fix')}:</strong> {localised(check.fix, locale)}
                      </Typography>
                    ) : null}
                  </Flex>
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      ) : null}
    </Section>
  )
}
