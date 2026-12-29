import { Box, Flex, Typography } from '@strapi/design-system'
import type { ReactNode } from 'react'

/** A white card of the page "What it ships", with its `h2` and a sentence under it. */
export function Card({
  title,
  intro,
  children,
}: {
  title: string
  intro?: string
  children: ReactNode
}) {
  return (
    <Box tag="section" background="neutral0" hasRadius shadow="tableShadow" padding={5}>
      <Flex direction="column" alignItems="stretch" gap={3}>
        <Flex direction="column" alignItems="flex-start">
          <Typography variant="delta" tag="h2" fontWeight="semiBold">
            {title}
          </Typography>
          {intro ? (
            <Typography tag="p" variant="pi" textColor="neutral600">
              {intro}
            </Typography>
          ) : null}
        </Flex>
        {children}
      </Flex>
    </Box>
  )
}

/** The one line that takes the place of a part the answer does not have. */
export function Line({ text }: { text: string }) {
  return (
    <Typography tag="p" textColor="neutral600" data-line>
      {text}
    </Typography>
  )
}
