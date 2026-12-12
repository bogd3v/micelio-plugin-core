import { Flex, Table, Tbody, Td, Th, Thead, Tr, Typography } from '@strapi/design-system'

import type { StatusFrontend } from '../../../../server/src/types/status'
import { useMessages } from '../../messages'
import { Section, StatusBadge } from './parts'

/** The frontends the sites point at, with their health and version. */
export function FrontendsSection({ frontends }: { frontends: StatusFrontend[] }) {
  const { t } = useMessages()
  if (frontends.length === 0) {
    return (
      <Section title={t('status.frontends.title')}>
        <Typography textColor="neutral600">{t('status.frontends.none')}</Typography>
      </Section>
    )
  }
  return (
    <Section title={t('status.frontends.title')}>
      <Table colCount={4} rowCount={frontends.length + 1}>
        <Thead>
          <Tr>
            <Th>
              <Typography variant="sigma">{t('status.frontends.column.origin')}</Typography>
            </Th>
            <Th>
              <Typography variant="sigma">{t('status.frontends.column.sites')}</Typography>
            </Th>
            <Th>
              <Typography variant="sigma">{t('status.frontends.column.health')}</Typography>
            </Th>
            <Th>
              <Typography variant="sigma">{t('status.frontends.column.version')}</Typography>
            </Th>
          </Tr>
        </Thead>
        <Tbody>
          {frontends.map((frontend) => (
            <Tr key={frontend.origin}>
              <Td>
                <Typography>{frontend.origin}</Typography>
              </Td>
              <Td>
                <Typography>{frontend.sites.join(', ')}</Typography>
              </Td>
              <Td>
                <Flex direction="column" alignItems="flex-start" gap={1}>
                  <StatusBadge tone={frontend.health === 'reachable' ? 'success' : 'neutral'}>
                    {t(`status.frontends.health.${frontend.health}`)}
                  </StatusBadge>
                  {frontend.health === 'unavailable' ? (
                    <Typography variant="pi" textColor="neutral600">
                      {t('status.frontends.unavailable')}
                    </Typography>
                  ) : null}
                </Flex>
              </Td>
              <Td>
                <Typography>{frontend.version ?? t('status.frontends.noVersion')}</Typography>
              </Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
    </Section>
  )
}
