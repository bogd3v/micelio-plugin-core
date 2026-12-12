import { Box, Flex, Table, Tbody, Td, Th, Thead, Tr, Typography } from '@strapi/design-system'
import { useIntl } from 'react-intl'
import { styled } from 'styled-components'

import type { HostCheckResult } from '../../../../server/src/types/host-check'
import { hasMessage, useMessages } from '../../messages'
import { type HostCheckRun } from '../../hooks/useHostCheckRun'
import { checkText, type Text } from '../../utils/checkText'
import { relativeTime } from '../../utils/relativeTime'
import { Pill, SmallLabel, TONES, type Tone } from './parts'

/** What a host check result shows as: a failed check that is not required is a warning. */
type CheckResult = 'pass' | 'warn' | 'fail' | 'skip'

const CHECK_TONES: Record<CheckResult, Tone> = {
  pass: 'success',
  warn: 'warning',
  fail: 'danger',
  skip: 'neutral',
}

function resultOf(check: HostCheckResult): CheckResult {
  if (check.status === 'fail') return check.required ? 'fail' : 'warn'
  return check.status
}

/** An outline triangle with an exclamation mark, as the artboard's banner shows. */
const WarningMark = () => (
  <svg
    width="1.6rem"
    height="1.6rem"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
    style={{ flexShrink: 0 }}
  >
    <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
    <path d="M12 9v4M12 17h.01" />
  </svg>
)

/**
 * The table of a card: the card is its frame, so the table's own shadow and corners are taken off.
 * The Design System insets a table's rows by 24px; the table takes them back (`marginInline` in
 * `HostCheckSection`), so the rules run to the card's edges, and the first and last cell keep the
 * 24px: the first column starts where the card's title does and the last ends where the badge
 * above it does, with its words on the right.
 */
const FlatTable = styled.div`
  & > div {
    box-shadow: none;
    border: 0;
    border-radius: 0;
  }
  && td {
    white-space: normal;
  }
  thead {
    background: ${({ theme }) => theme.colors.neutral100};
  }
  && th {
    height: ${({ theme }) => theme.spaces[8]};
    padding-top: 0;
    padding-bottom: 0;
  }
  && th:first-of-type,
  && td:first-of-type {
    padding-left: ${({ theme }) => theme.spaces[6]};
  }
  && th:last-of-type,
  && td:last-of-type {
    padding-right: ${({ theme }) => theme.spaces[6]};
  }
`

/** The host check: its results as a table and a note for each warning or failure. */
export function HostCheckSection({ run }: { run: HostCheckRun }) {
  const { t, rich, date } = useMessages()
  const { locale } = useIntl()
  const { report, hasFailed } = run
  const say = (text: Text) => ('messageId' in text ? t(text.messageId) : text.text)
  const results = report ? report.results.map((check) => ({ check, result: resultOf(check) })) : []
  const warnings = results.filter(({ result }) => result === 'warn')
  const failures = results.filter(({ result }) => result === 'fail')
  const flagged = results.filter(({ result }) => result === 'warn' || result === 'fail')
  const counts = [
    failures.length > 0 ? t('status.hostCheck.badge.failures', { count: failures.length }) : null,
    warnings.length > 0 ? t('status.hostCheck.badge.warnings', { count: warnings.length }) : null,
  ].filter(Boolean)

  const header = (
    <Flex gap={4} wrap="wrap" justifyContent="space-between" alignItems="flex-start">
      <Flex direction="column" alignItems="flex-start" gap={1}>
        <Typography variant="delta" fontWeight="bold" tag="h2">
          {t('status.hostCheck.title')}
        </Typography>
        <Typography textColor="neutral600" variant="pi">
          {report
            ? rich('status.hostCheck.checkedAt', {
                time: (
                  <time dateTime={report.checkedAt} title={date(report.checkedAt)}>
                    {relativeTime(report.checkedAt, Date.now(), locale)}
                  </time>
                ),
                environment: report.environment,
              })
            : t('status.hostCheck.notRun')}
          {' · '}
          {t('status.hostCheck.alsoAs')}{' '}
          <Box
            tag="code"
            background="neutral150"
            hasRadius
            paddingLeft={1}
            paddingRight={1}
            style={{ fontFamily: 'monospace' }}
          >
            npx micelio doctor
          </Box>
        </Typography>
      </Flex>
      {counts.length > 0 ? (
        <Pill tone={failures.length > 0 ? 'danger' : 'warning'}>{counts.join(' · ')}</Pill>
      ) : null}
    </Flex>
  )
  const failure = hasFailed ? (
    <Typography textColor="danger700">{t('status.hostCheck.runFailed')}</Typography>
  ) : null

  return (
    <Box
      tag="section"
      background="neutral0"
      hasRadius
      shadow="filterShadow"
      style={{ overflow: 'hidden' }}
    >
      <Flex direction="column" alignItems="stretch" gap={4}>
        <Box padding={6} paddingBottom={0}>
          <Flex direction="column" alignItems="stretch" gap={4}>
            {header}
            {failure}
          </Flex>
        </Box>
        {report ? (
          <FlatTable>
            <Table
              colCount={3}
              rowCount={results.length + 1}
              style={{ width: 'calc(100% + 48px)', marginInline: '-24px' }}
            >
              <Thead>
                <Tr>
                  <Th>
                    <SmallLabel variant="sigma">{t('status.hostCheck.column.check')}</SmallLabel>
                  </Th>
                  <Th>
                    <SmallLabel variant="sigma">{t('status.hostCheck.column.found')}</SmallLabel>
                  </Th>
                  <Th>
                    <Flex justifyContent="flex-end" width="100%">
                      <SmallLabel variant="sigma">{t('status.hostCheck.column.status')}</SmallLabel>
                    </Flex>
                  </Th>
                </Tr>
              </Thead>
              <Tbody>
                {results.map(({ check, result }) => {
                  const title = checkText(check, 'title', hasMessage)
                  return (
                    <Tr key={check.id}>
                      <Td>
                        <Flex direction="column" alignItems="flex-start" gap={1}>
                          <Typography fontWeight="regular">
                            {title ? say(title) : check.id}
                          </Typography>
                          <Typography variant="pi" textColor="neutral600">
                            {t(
                              check.required
                                ? 'status.hostCheck.required'
                                : 'status.hostCheck.optional'
                            )}
                          </Typography>
                        </Flex>
                      </Td>
                      <Td>
                        <Typography textColor="neutral800">{check.detail}</Typography>
                      </Td>
                      <Td>
                        <Flex justifyContent="flex-end">
                          <Pill tone={CHECK_TONES[result]}>
                            {t(`status.hostCheck.status.${result}`)}
                          </Pill>
                        </Flex>
                      </Td>
                    </Tr>
                  )
                })}
              </Tbody>
            </Table>
          </FlatTable>
        ) : null}
        {flagged.map(({ check, result }) => {
          const title = checkText(check, 'title', hasMessage)
          const fix = checkText(check, 'fix', hasMessage)
          return (
            <Flex
              key={check.id}
              tag="div"
              role="note"
              gap={3}
              alignItems="flex-start"
              padding={4}
              paddingLeft={6}
              paddingRight={6}
              background={TONES[CHECK_TONES[result]].backgroundColor}
            >
              <Box color="neutral800">
                <WarningMark />
              </Box>
              <Typography textColor="neutral800">
                <strong>{`${title ? say(title) : check.id}.`}</strong> {fix ? say(fix) : ''}
              </Typography>
            </Flex>
          )
        })}
      </Flex>
    </Box>
  )
}
