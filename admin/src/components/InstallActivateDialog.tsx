import { Button, Dialog, Flex, Typography } from '@strapi/design-system'

import { MAX_INSTALLED_THEMES } from '../../../server/src/constants/themes'
import { useMessages } from '../messages'

/**
 * The Install and activate button and the dialog that says what it does before anything is sent (issue
 * #420), on a registry card and in the theme preview.
 */
export function InstallActivateDialog(props: {
  /** The theme by its name and version, as the dialog's title says it. */
  name: string
  /** The accessible name of the button, where a page has several; its text otherwise. */
  label?: string
  site: string
  /** How many themes the site's list has with this one; `null` when it is on the list already. */
  count: number | null
  size: 'M' | 'L'
  variant: 'default' | 'secondary'
  isDisabled: boolean
  /** The id of the text that says why the button is disabled. */
  reasonId: string | undefined
  onConfirm: () => void
}) {
  const { t } = useMessages()
  const { name, label, site, count, size, variant, isDisabled, reasonId, onConfirm } = props
  const points = [
    count === null
      ? null
      : t('themes.installActivate.joins', { site, count, max: MAX_INSTALLED_THEMES }),
    t('themes.installActivate.reads'),
    t('themes.installActivate.switches', { site }),
    t('themes.installActivate.fails', { site }),
  ].filter((point) => point !== null)
  return (
    <Dialog.Root>
      <Dialog.Trigger>
        <Button
          size={size}
          variant={variant}
          aria-label={label}
          aria-describedby={reasonId}
          disabled={isDisabled}
        >
          {t('themes.installActivate')}
        </Button>
      </Dialog.Trigger>
      <Dialog.Content>
        <Dialog.Header>{t('themes.installActivate.title', { theme: name })}</Dialog.Header>
        <Dialog.Body>
          <Flex tag="ol" direction="column" alignItems="stretch" gap={2}>
            {points.map((point) => (
              <Typography key={point} tag="li" textColor="neutral700">
                {point}
              </Typography>
            ))}
          </Flex>
        </Dialog.Body>
        <Dialog.Footer>
          <Dialog.Cancel>
            <Button variant="tertiary" fullWidth>
              {t('themes.installActivate.cancel')}
            </Button>
          </Dialog.Cancel>
          <Dialog.Action>
            <Button fullWidth onClick={onConfirm}>
              {t('themes.installActivate')}
            </Button>
          </Dialog.Action>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
