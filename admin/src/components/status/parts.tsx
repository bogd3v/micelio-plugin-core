import { Badge, Box, Flex, Typography } from '@strapi/design-system'
import type { ReactNode } from 'react'
import { styled } from 'styled-components'

/** What a result looks like: a Design System token pair and a dot colour. */
export type Tone = 'success' | 'danger' | 'warning' | 'neutral'

/**
 * Token pairs instead of the Badge variants: the `danger` variant's text is 3.9:1 on its
 * background, below the 4.5:1 of WCAG AA for its size.
 *
 * The dot has a colour of its own: it is decorative, the word beside it carries the result, so
 * it does not need the 4.5:1 of the text and can be the tone's mid colour, as the artboard draws it.
 */
export const TONES: Record<Tone, { backgroundColor: string; textColor: string; dotColor: string }> =
  {
    success: { backgroundColor: 'success100', textColor: 'success700', dotColor: 'success600' },
    danger: { backgroundColor: 'danger100', textColor: 'danger700', dotColor: 'danger600' },
    // warning700 on warning100 is 4.0:1, below the 4.5:1 of WCAG AA: the text stays dark and the
    // orange is carried by the dot.
    warning: { backgroundColor: 'warning100', textColor: 'neutral800', dotColor: 'warning600' },
    neutral: { backgroundColor: 'neutral150', textColor: 'neutral700', dotColor: 'neutral500' },
  }

/** A card of the page: a title and its content. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box tag="section" background="neutral0" hasRadius shadow="filterShadow" padding={6} flex="1">
      <Flex direction="column" alignItems="stretch" gap={4}>
        <Typography variant="delta" fontWeight="bold" tag="h2">
          {title}
        </Typography>
        {children}
      </Flex>
    </Box>
  )
}

/** A badge in the colours of a tone. */
export function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  const { backgroundColor, textColor } = TONES[tone]
  return (
    <Badge backgroundColor={backgroundColor} textColor={textColor}>
      {children}
    </Badge>
  )
}

/** The dot before a result: decorative, the word beside it carries the result. */
export function Dot({ color }: { color: string }) {
  return (
    <Box
      tag="span"
      aria-hidden
      width="0.6rem"
      height="0.6rem"
      background={color}
      style={{ borderRadius: '50%' }}
    />
  )
}

/** A result of a check: a dot and the word in sentence case, on the tone's background. */
export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <Flex
      tag="span"
      display="inline-flex"
      width="fit-content"
      gap={2}
      alignItems="center"
      hasRadius
      paddingLeft={2}
      paddingRight={2}
      paddingTop={1}
      paddingBottom={1}
      background={TONES[tone].backgroundColor}
    >
      <Dot color={TONES[tone].dotColor} />
      <Typography variant="pi" fontWeight="bold" textColor={TONES[tone].textColor}>
        {children}
      </Typography>
    </Flex>
  )
}

/** A label and its value, as a term and its definition. */
export function Fact({ label, value }: { label: string; value: string | number }) {
  return (
    <Flex direction="column" alignItems="flex-start" gap={1}>
      <Typography variant="sigma" textColor="neutral600" tag="dt">
        {label}
      </Typography>
      <Typography tag="dd">{value}</Typography>
    </Flex>
  )
}

/**
 * The small uppercase label of a stat card and of a host check column: the theme's `sigma` at
 * `fontSizes[1]` and with tracking, as the artboard draws it. The letter-spacing is the one literal
 * value: the theme has no letter-spacing token.
 */
export const SmallLabel = styled(Typography)`
  font-size: ${({ theme }) => theme.fontSizes[1]};
  font-weight: ${({ theme }) => theme.fontWeights.bold};
  letter-spacing: 0.08em;
  text-transform: uppercase;
`
