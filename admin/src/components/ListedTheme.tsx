import { Box, Flex, Link, Typography } from '@strapi/design-system'
import styled, { keyframes } from 'styled-components'

import { useMessages } from '../messages'
import type { ListedPin } from '../utils/themes'

const slide = keyframes`
  from { transform: translateX(-100%); }
  to { transform: translateX(250%); }
`

// A progress of unknown length: a part of the bar that crosses it; still when motion is reduced.
const Bar = styled.div`
  height: 0.6rem;
  overflow: hidden;
  border-radius: ${({ theme }) => theme.borderRadius};
  background: ${({ theme }) => theme.colors.neutral200};
  &::after {
    content: '';
    display: block;
    width: 40%;
    height: 100%;
    background: ${({ theme }) => theme.colors.primary600};
    animation: ${slide} 1.4s linear infinite;
  }
  @media (prefers-reduced-motion: reduce) {
    &::after {
      animation: none;
    }
  }
`

// The frontend's reason may hold a long digest.
const Reason = styled.code`
  overflow-wrap: anywhere;
`

/**
 * What the card of a theme of the installed list says under its chips (issue #419): the progress of
 * an install, the frontend's reason of a failure and the text of its state. An installed theme the
 * site renders says nothing.
 *
 * @param origin - The site's frontend, which a waiting theme links to: it reads the list when it
 * renders a page.
 * @param isAwaited - Whether this page waits for the install to switch the site: it must stay open.
 */
export function ListedTheme(props: {
  listed: ListedPin
  theme: string
  site: string
  isActive: boolean
  origin: string | null
  isAwaited: boolean
}) {
  const { t } = useMessages()
  const { listed, theme, site, isActive, origin, isAwaited } = props
  const { state, reason } = listed
  if (state === 'installed' && isActive) return null
  return (
    <Flex direction="column" alignItems="stretch" gap={2}>
      {state === 'installing' ? (
        <Bar role="progressbar" aria-label={t('themes.list.progress', { theme })} />
      ) : null}
      {(state === 'failed' || state === 'retrying') && reason ? (
        <Box
          padding={3}
          hasRadius
          background={state === 'failed' ? 'danger100' : 'warning100'}
          data-reason
        >
          <Typography variant="pi">
            <Reason>{reason}</Reason>
          </Typography>
        </Box>
      ) : null}
      <Typography tag="p" variant="pi" textColor="neutral600" data-listed-text>
        {state === 'installing' && isAwaited
          ? t('themes.list.text.awaited')
          : t(`themes.list.text.${state}`, { site })}
      </Typography>
      {state === 'waiting' && origin ? (
        <Link href={origin} isExternal>
          {t('themes.change.open')}
        </Link>
      ) : null}
    </Flex>
  )
}
