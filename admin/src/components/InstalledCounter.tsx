import { Box, Flex, Typography } from '@strapi/design-system'

import { MAX_INSTALLED_THEMES } from '../../../server/src/constants/themes'
import { useMessages } from '../messages'
import { countListed, LISTED_BADGES, type ThemeCardModel } from '../utils/themes'

/**
 * The counter above the cards of the registry tab (issue #419): how many themes the site's installed
 * list holds of the most it may, and how many are in each state.
 *
 * @param cards - The cards of the tab; those of the list carry `listed`.
 */
export function InstalledCounter({ cards }: { cards: ThemeCardModel[] }) {
  const { t } = useMessages()
  const counts = countListed(cards)
  const total = cards.filter(({ listed }) => listed).length
  const tally = LISTED_BADGES.filter((badge) => counts[badge] > 0).map((badge) =>
    t(`themes.list.tally.${badge}`, { count: counts[badge] })
  )
  return (
    <Box data-installed-counter background="neutral0" padding={4} hasRadius shadow="tableShadow">
      <Flex direction="column" alignItems="flex-start" gap={2}>
        <Typography tag="p" variant="pi" fontWeight="semiBold">
          {t('themes.list.counter', { count: total, max: MAX_INSTALLED_THEMES })}
        </Typography>
        {/* The sentence above says it: the segments are for the eye. */}
        <Flex gap={1} width="26rem" maxWidth="100%" aria-hidden="true">
          {Array.from({ length: MAX_INSTALLED_THEMES }, (_, index) => (
            <Box
              key={index}
              flex="1"
              height="0.6rem"
              hasRadius
              background={index < total ? 'primary600' : 'neutral200'}
            />
          ))}
        </Flex>
        {tally.length > 0 ? (
          <Typography tag="p" variant="pi" textColor="neutral600">
            {tally.join(' · ')}
          </Typography>
        ) : null}
      </Flex>
    </Box>
  )
}
