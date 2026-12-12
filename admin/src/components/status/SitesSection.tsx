import { Badge, Flex, Table, Tbody, Td, Th, Thead, Tr, Typography } from '@strapi/design-system'

import type { StatusSite } from '../../../../server/src/types/status'
import { useMessages } from '../../messages'
import { Section } from './parts'

/** The sites, with their slug, hosts and origin. */
export function SitesSection({ sites }: { sites: StatusSite[] }) {
  const { t } = useMessages()
  return (
    <Section title={t('status.sites.title')}>
      <Table colCount={4} rowCount={sites.length + 1}>
        <Thead>
          <Tr>
            <Th>
              <Typography variant="sigma">{t('status.sites.column.name')}</Typography>
            </Th>
            <Th>
              <Typography variant="sigma">{t('status.sites.column.slug')}</Typography>
            </Th>
            <Th>
              <Typography variant="sigma">{t('status.sites.column.hosts')}</Typography>
            </Th>
            <Th>
              <Typography variant="sigma">{t('status.sites.column.url')}</Typography>
            </Th>
          </Tr>
        </Thead>
        <Tbody>
          {sites.map((site) => (
            <Tr key={site.documentId}>
              <Td>
                <Flex gap={2}>
                  <Typography>{site.name}</Typography>
                  {site.isDefault ? <Badge>{t('status.sites.default')}</Badge> : null}
                </Flex>
              </Td>
              <Td>
                <Typography>{site.slug}</Typography>
              </Td>
              <Td>
                <Typography>
                  {site.hosts.length > 0 ? site.hosts.join(', ') : t('status.sites.noHosts')}
                </Typography>
              </Td>
              <Td>
                <Typography>{site.origin ?? t('status.sites.noUrl')}</Typography>
              </Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
    </Section>
  )
}
