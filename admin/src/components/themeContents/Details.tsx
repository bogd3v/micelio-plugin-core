import {
  Box,
  Flex,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
  Typography,
  VisuallyHidden,
} from '@strapi/design-system'
import styled from 'styled-components'

import type { CatalogueLayout, ThemeContentsAnswer } from '../../../../server/src/types/themes'
import { useMessages } from '../../messages'
import { packageOf } from '../../utils/themeContents'
import { modeNames } from '../../utils/themes'
import { Card, Line } from './Card'

const REGIONS = ['header', 'home', 'postList', 'article', 'footer'] as const

// A digest is one long word.
const Value = styled.span`
  overflow-wrap: anywhere;
`

const Grid = styled.dl`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
  gap: ${({ theme }) => theme.spaces[5]};
  margin: 0;
  dd {
    margin: 0;
  }
`

/** The variant the theme picked for each region. */
function Structure({ layout }: { layout: CatalogueLayout | undefined }) {
  const { t } = useMessages()
  return (
    <Card
      title={t('themes.contents.structure.heading')}
      intro={t('themes.contents.structure.intro')}
    >
      {layout ? (
        <Table colCount={2} rowCount={REGIONS.length + 1}>
          <VisuallyHidden tag="caption">{t('themes.contents.structure.caption')}</VisuallyHidden>
          <Thead>
            <Tr>
              {(['region', 'variant'] as const).map((column) => (
                <Th key={column} scope="col" role="columnheader">
                  <Typography variant="sigma">
                    {t(`themes.contents.structure.col.${column}`)}
                  </Typography>
                </Th>
              ))}
            </Tr>
          </Thead>
          <Tbody>
            {REGIONS.map((region) => (
              <Tr key={region}>
                <Td>
                  <Typography fontWeight="bold">{t(`themes.contents.region.${region}`)}</Typography>
                </Td>
                <Td>
                  <Typography>
                    <code>{layout[region]}</code>
                  </Typography>
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      ) : (
        <Line text={t('themes.contents.unsaid')} />
      )}
    </Card>
  )
}

/**
 * The structure, and the row of modes, fonts, languages and package. A theme that is not installed has
 * a single line for all but the package: the registry knows none of them.
 */
export function Details({ answer }: { answer: ThemeContentsAnswer }) {
  const { t, kb } = useMessages()
  const { digest, bytes } = packageOf(answer)
  const unsaid = t('themes.contents.unsaid')
  const listed = (values: string[] | undefined) => {
    if (!values) return unsaid
    return values.length ? values.join(' · ') : t('themes.contents.also.none')
  }
  const parts: { key: string; value: string }[] =
    answer.source === 'installed'
      ? [
          { key: 'modes', value: listed(answer.theme.modes && modeNames(answer.theme.modes)) },
          { key: 'fonts', value: listed(answer.contents?.fonts) },
          { key: 'languages', value: listed(answer.contents?.languages) },
        ]
      : []
  parts.push({
    key: 'package',
    value:
      bytes === undefined
        ? digest
        : `${digest} · ${t('themes.contents.also.compressed', { size: kb(bytes / 1024) })}`,
  })
  return (
    <>
      {answer.source === 'installed' ? (
        <Structure layout={answer.theme.layout} />
      ) : (
        <Box background="neutral0" hasRadius shadow="tableShadow" padding={5}>
          <Line text={t('themes.contents.once')} />
        </Box>
      )}
      <Box
        tag="section"
        aria-label={t('themes.contents.also.label')}
        background="neutral0"
        hasRadius
        shadow="tableShadow"
        padding={5}
      >
        <Grid>
          {parts.map(({ key, value }) => (
            <Flex key={key} direction="column" alignItems="flex-start" data-part={key}>
              <dt>
                <Typography variant="sigma" textColor="neutral600">
                  {t(`themes.contents.also.${key}`)}
                </Typography>
              </dt>
              <dd>
                <Typography variant="pi">
                  <Value>{value}</Value>
                </Typography>
              </dd>
            </Flex>
          ))}
        </Grid>
      </Box>
    </>
  )
}
