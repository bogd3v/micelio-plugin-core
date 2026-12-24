import { Button, Dialog, Flex, Typography } from '@strapi/design-system'
import { useId, type ReactNode } from 'react'

import { MAX_INSTALLED_THEMES } from '../../../server/src/constants/themes'
import { useMessages } from '../messages'
import { themeLabel, type ThemeActions, type ThemeCardModel } from '../utils/themes'
import { InstallActivateDialog } from './InstallActivateDialog'

/** What the buttons of a card send. */
export interface ThemeListHandlers {
  onInstall: () => void
  onRemove: () => void
  onActivate: () => void
  onInstallAndActivate: () => void
}

/**
 * The row of buttons of a registry card (issues #292 and #420): its links (`children`), Activate,
 * Install, Install and activate and Remove as `themeActions` says, and above them, as text, why a
 * disabled one is disabled, which the button names with `aria-describedby`. Install and activate and
 * Remove ask in a dialog first. While a change of any card's place on the list is being sent, no button
 * can be pressed; while the site's theme changes, those that activate cannot.
 */
export function ThemeListActions(
  props: ThemeListHandlers & {
    card: ThemeCardModel
    actions: ThemeActions
    site: string
    /** Whether a change of this theme is being sent. */
    isSending: boolean
    /** Whether a change of the list is being sent, of this theme or another. */
    isBusy: boolean
    /** How many themes the site's list has. */
    listCount: number
    /** The id of the notice that says which change of the site's theme is under way, while one is. */
    changeNoticeId: string | undefined
    children?: ReactNode
  }
) {
  const { t } = useMessages()
  const { card, actions, site, isSending, isBusy, onInstall, onRemove, children } = props
  const { listCount, changeNoticeId, onActivate, onInstallAndActivate } = props
  const { install, remove, activate, installAndActivate } = actions
  const theme = themeLabel(card.theme)
  const installReason = useId()
  const removeReason = useId()
  const activateReason = useId()
  // Install and activate has Install's reason, or that of the frontend that does not answer.
  const isWithoutStatus = [activate, installAndActivate].some(
    (action) => action.kind === 'disabled' && action.reason === 'noStatus'
  )
  return (
    <Flex direction="column" alignItems="stretch" gap={2}>
      {install.kind === 'disabled' ? (
        <Typography tag="p" variant="pi" textColor="neutral600" id={installReason}>
          {t(`themes.actions.reason.${install.reason}`, {
            max: MAX_INSTALLED_THEMES,
            tier: card.tier ?? '',
          })}
        </Typography>
      ) : null}
      {isWithoutStatus ? (
        <Typography tag="p" variant="pi" textColor="neutral600" id={activateReason}>
          {t('themes.actions.reason.noStatus')}
        </Typography>
      ) : null}
      {remove.kind === 'disabled' ? (
        <Typography tag="p" variant="pi" textColor="neutral600" id={removeReason}>
          {t(`themes.actions.reason.${remove.reason}`)}
        </Typography>
      ) : null}
      <Flex gap={2} wrap="wrap">
        {children}
        {activate.kind === 'absent' ? null : (
          <Button
            size="M"
            aria-label={t('themes.actions.activate.label', { theme })}
            aria-describedby={activate.kind === 'disabled' ? activateReason : changeNoticeId}
            disabled={activate.kind === 'disabled' || isBusy || changeNoticeId !== undefined}
            onClick={onActivate}
          >
            {t('themes.actions.activate')}
          </Button>
        )}
        {install.kind === 'absent' ? null : (
          <Button
            size="M"
            aria-label={t('themes.actions.install.label', { theme })}
            aria-describedby={install.kind === 'disabled' ? installReason : undefined}
            disabled={install.kind === 'disabled' || isBusy}
            loading={isSending}
            onClick={onInstall}
          >
            {t('themes.actions.install')}
          </Button>
        )}
        {installAndActivate.kind === 'absent' ? null : (
          <InstallActivateDialog
            name={`${card.name} ${card.theme.version ?? ''}`}
            label={t('themes.installActivate.label', { theme })}
            site={site}
            count={listCount + 1}
            size="M"
            variant="secondary"
            isDisabled={
              installAndActivate.kind === 'disabled' || isBusy || changeNoticeId !== undefined
            }
            reasonId={
              installAndActivate.kind === 'offered'
                ? changeNoticeId
                : installAndActivate.reason === 'noStatus'
                  ? activateReason
                  : installReason
            }
            onConfirm={onInstallAndActivate}
          />
        )}
        {remove.kind === 'offered' ? (
          <RemoveDialog
            name={`${card.name} ${card.theme.version ?? ''}`}
            theme={theme}
            site={site}
            isSending={isSending}
            isBusy={isBusy}
            onRemove={onRemove}
          />
        ) : null}
        {remove.kind === 'disabled' ? (
          <Button
            variant="danger-light"
            size="M"
            aria-label={t('themes.actions.remove.label', { theme })}
            aria-describedby={removeReason}
            disabled
          >
            {t('themes.actions.remove')}
          </Button>
        ) : null}
      </Flex>
    </Flex>
  )
}

/** The Remove button and the dialog that asks before the theme leaves the list. */
function RemoveDialog(props: {
  name: string
  theme: string
  site: string
  isSending: boolean
  isBusy: boolean
  onRemove: () => void
}) {
  const { t } = useMessages()
  const { name, theme, site, isSending, isBusy, onRemove } = props
  return (
    <Dialog.Root>
      <Dialog.Trigger>
        <Button
          variant="danger-light"
          size="M"
          aria-label={t('themes.actions.remove.label', { theme })}
          disabled={isBusy}
          loading={isSending}
        >
          {t('themes.actions.remove')}
        </Button>
      </Dialog.Trigger>
      <Dialog.Content>
        <Dialog.Header>{t('themes.remove.title', { theme: name, site })}</Dialog.Header>
        <Dialog.Body>
          <Flex tag="ul" direction="column" alignItems="stretch" gap={2}>
            {(['preview', 'site', 'again'] as const).map((point) => (
              <Typography key={point} tag="li" textColor="neutral700">
                {t(`themes.remove.${point}`, { site })}
              </Typography>
            ))}
          </Flex>
        </Dialog.Body>
        <Dialog.Footer>
          <Dialog.Cancel>
            <Button variant="tertiary" fullWidth>
              {t('themes.remove.cancel')}
            </Button>
          </Dialog.Cancel>
          <Dialog.Action>
            <Button variant="danger-light" fullWidth onClick={onRemove}>
              {t('themes.actions.remove')}
            </Button>
          </Dialog.Action>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
