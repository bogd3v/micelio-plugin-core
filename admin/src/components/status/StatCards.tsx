import { Box, Flex, Typography } from '@strapi/design-system'
import type { ReactNode } from 'react'

import type { StatusReport } from '../../../../server/src/types/status'
import { useMessages } from '../../messages'
import { Dot, SmallLabel } from './parts'

/** One of the four cards on top: a label, a figure and a line under it. */
function StatCard({ label, value, note }: { label: string; value: ReactNode; note: ReactNode }) {
  return (
    <Box
      tag="li"
      flex="1"
      minWidth="200px"
      background="neutral0"
      hasRadius
      shadow="filterShadow"
      padding={6}
      // 20px above and below the text: the artboard's cards are 124px high, the theme's 24px make 126.
      paddingTop={5}
      paddingBottom={5}
      style={{ listStyle: 'none' }}
    >
      <Flex tag="dl" direction="column" alignItems="flex-start" gap={1} margin={0}>
        <SmallLabel variant="sigma" textColor="neutral600" tag="dt">
          {label}
        </SmallLabel>
        <Typography fontSize={6} fontWeight="bold" lineHeight={1} tag="dd">
          {value}
        </Typography>
        <Typography variant="omega" textColor="neutral600" tag="dd">
          {note}
        </Typography>
      </Flex>
    </Box>
  )
}

/** The plugin core, the default site's frontend, the sites and the block catalogue, from the report. */
export function StatCards({ report }: { report: StatusReport }) {
  const { t } = useMessages()
  const defaultSite = report.sites.find((site) => site.isDefault)
  const frontend = report.frontends.find((candidate) => candidate.origin === defaultSite?.origin)
  const hosts = report.sites.reduce((sum, site) => sum + site.hosts.length, 0)
  return (
    <Flex
      tag="ul"
      aria-label={t('status.cards.label')}
      gap={4}
      wrap="wrap"
      alignItems="stretch"
      margin={0}
      padding={0}
    >
      <StatCard
        label={t('status.card.plugin')}
        value={report.plugin.version}
        note={t('status.card.plugin.line', { line: report.plugin.coreLine })}
      />
      <StatCard
        label={t('status.card.frontend')}
        value={
          frontend ? (frontend.version ?? <span aria-hidden="true">–</span>) : t('status.card.none')
        }
        note={
          frontend ? (
            <Flex tag="span" gap={1} alignItems="center">
              {frontend.version === undefined && frontend.health === 'reachable' ? (
                <span>{`${t('status.card.frontend.noVersion')} · `}</span>
              ) : null}
              <Dot color={frontend.health === 'reachable' ? 'success600' : 'neutral500'} />
              <Typography
                variant="omega"
                textColor={frontend.health === 'reachable' ? 'success700' : 'neutral600'}
              >
                {t(`status.card.frontend.${frontend.health}`)}
              </Typography>
            </Flex>
          ) : (
            t('status.card.frontend.none')
          )
        }
      />
      <StatCard
        label={t('status.card.sites')}
        value={report.sites.length}
        note={t('status.card.sites.note', {
          n: report.sites.filter((site) => site.isDefault).length,
          hosts,
        })}
      />
      <StatCard
        label={t('status.card.blocks')}
        value={report.blocks.count}
        note={t('status.card.blocks.note')}
      />
    </Flex>
  )
}
