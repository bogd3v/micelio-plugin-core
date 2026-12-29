import { Box, Flex, Typography } from '@strapi/design-system'
import styled from 'styled-components'

import type { ThemeContentsAnswer } from '../../../../server/src/types/themes'
import { useMessages } from '../../messages'
import { drawingTotals, slotRowsOf } from '../../utils/themeContents'

const Columns = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${({ theme }) => theme.spaces[6]};
`

const Lead = styled.div`
  flex: 1 1 24rem;
`

/**
 * The dark band of "What it ships": whether the package has code, and what the page adds up of it.
 *
 * @remarks
 * A theme that is not installed and names no report gets no band, unless it ships code.
 */
export function Summary({ answer }: { answer: ThemeContentsAnswer }) {
  const { t, kb } = useMessages()
  const { code } = answer.theme
  if (answer.source === 'registry' && !code && !answer.report) return null
  const rows = slotRowsOf(answer)
  const figures: { key: string; value: string; label: string }[] = []
  if (!code) {
    figures.push({ key: 'components', value: '0', label: t('themes.contents.summary.components') })
    const { files, bytes } = drawingTotals(rows ?? [])
    // A theme of CSS and tokens alone draws nothing: it gets no figure of zero drawings.
    if (files > 0) {
      figures.push({
        key: 'drawings',
        value: t('themes.contents.kb', { size: kb(bytes / 1024) }),
        label: t('themes.contents.summary.drawings', { count: files }),
      })
    }
  } else if (rows) {
    const count = rows.filter(({ form }) => form === 'component').length
    figures.push({
      key: 'codeSlots',
      value: String(count),
      label: t('themes.contents.summary.codeSlots', { count }),
    })
  }
  const kind = code ? 'code' : 'data'
  return (
    <Box tag="section" background="neutral800" hasRadius padding={5} data-summary>
      <Columns>
        <Lead>
          <Typography variant="delta" tag="h2" textColor="neutral0" fontWeight="semiBold">
            {t(`themes.contents.summary.${kind}.title`)}
          </Typography>
          <Typography tag="p" variant="pi" textColor="neutral200">
            {t(`themes.contents.summary.${kind}.body`)}
          </Typography>
        </Lead>
        {figures.map(({ key, value, label }) => (
          <Flex key={key} direction="column" alignItems="flex-start" data-figure={key}>
            <Typography variant="alpha" textColor="neutral0">
              {value}
            </Typography>
            <Typography variant="pi" textColor="neutral200">
              {label}
            </Typography>
          </Flex>
        ))}
      </Columns>
    </Box>
  )
}
