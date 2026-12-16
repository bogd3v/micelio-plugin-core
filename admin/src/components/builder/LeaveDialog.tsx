import { Button, Dialog, Typography } from '@strapi/design-system'
import { useEffect, useRef } from 'react'

import { useMessages } from '../../messages'

/**
 * The question of a navigation inside the admin away from an editor with unsaved changes: why the
 * page is not saved, **Stay** (also `Esc`) and **Leave without saving**. Mounted only while it asks.
 */
export function LeaveDialog(props: {
  title: string
  /** One sentence: why the page is not saved. It follows the page's state. */
  reason: string
  onStay: () => void
  onLeave: () => void
}) {
  const { t } = useMessages()
  // The dialog has no trigger to give focus back to: it goes back to what had it.
  const opener = useRef(document.activeElement)
  useEffect(
    () => () => {
      const from = opener.current
      // The page unmounts the dialog at once, so its own return of focus can come not at all.
      if (from instanceof HTMLElement) setTimeout(() => from.focus(), 0)
    },
    []
  )
  return (
    <Dialog.Root open onOpenChange={(isOpen: boolean) => (isOpen ? undefined : props.onStay())}>
      <Dialog.Content>
        <Dialog.Header>{props.title}</Dialog.Header>
        <Dialog.Body>
          <Typography>{props.reason}</Typography>
        </Dialog.Body>
        <Dialog.Footer>
          <Dialog.Cancel>
            <Button variant="tertiary">{t('leave.stay')}</Button>
          </Dialog.Cancel>
          <Button variant="danger-light" onClick={props.onLeave}>
            {t('leave.leave')}
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
