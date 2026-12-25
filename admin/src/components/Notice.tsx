import { Box, Flex, Typography } from '@strapi/design-system'
import type { ReactNode } from 'react'

/**
 * A notice on a page of the plugin, which a screen reader announces as `role` says: a warning box, or
 * with `tone="info"` a blue one with an information mark, for what is as it should be.
 */
export function Notice(props: {
  role: 'alert' | 'status'
  tone?: 'warning' | 'info'
  title?: string
  text: string
  children?: ReactNode
}) {
  const isInfo = props.tone === 'info'
  const body = (
    <>
      {props.title ? (
        <Typography fontWeight="bold" tag="p">
          {props.title}
        </Typography>
      ) : null}
      <Typography tag="p">{props.text}</Typography>
      {props.children ? <Box marginTop={3}>{props.children}</Box> : null}
    </>
  )
  return (
    <Box
      role={props.role}
      padding={3}
      marginBottom={2}
      background={isInfo ? 'secondary100' : 'warning100'}
      borderColor={isInfo ? 'secondary200' : 'warning200'}
      hasRadius
    >
      {isInfo ? (
        <Flex gap={3} alignItems="flex-start">
          <Box color="secondary700" shrink={0}>
            <InfoIcon />
          </Box>
          <Box>{body}</Box>
        </Flex>
      ) : (
        body
      )}
    </Box>
  )
}

function InfoIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5v.5" />
    </svg>
  )
}
