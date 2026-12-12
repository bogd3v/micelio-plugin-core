import { Flex, Typography } from '@strapi/design-system'

import type { StatusSibling } from '../../../../server/src/types/status'
import { useMessages } from '../../messages'
import { Section } from './parts'

const REGISTERED = ['adminPages', 'siteSections', 'statusChecks', 'exportSections'] as const

/**
 * The Micelio plugins next to the core, each with its version and what it registered: "registers no
 * extension point" only for a plugin that registered nothing, and a line of its own for one with
 * registrations the role may not see (`hidden`).
 */
export function SiblingsSection({ siblings }: { siblings: StatusSibling[] }) {
  const { t } = useMessages()
  return (
    <Section title={t('status.siblings.title')}>
      {siblings.length === 0 ? (
        <Typography textColor="neutral600">{t('status.siblings.none')}</Typography>
      ) : (
        <Flex tag="ul" direction="column" alignItems="stretch" gap={4} margin={0} padding={0}>
          {siblings.map((sibling) => {
            const registered = REGISTERED.filter((kind) => sibling[kind].length > 0)
            return (
              <li key={sibling.name} style={{ listStyle: 'none' }}>
                <Typography fontWeight="bold">{`${sibling.name} ${sibling.version}`}</Typography>
                {registered.length === 0 && !sibling.hidden ? (
                  <Typography tag="p" textColor="neutral600">
                    {t('status.siblings.registersNothing')}
                  </Typography>
                ) : null}
                {registered.length > 0 ? (
                  <Flex tag="dl" direction="column" alignItems="flex-start" gap={1}>
                    {registered.map((kind) => (
                      <Flex key={kind} gap={2} wrap="wrap">
                        <Typography tag="dt" variant="pi" textColor="neutral600">
                          {t(`status.siblings.${kind}`)}
                        </Typography>
                        <Typography tag="dd" variant="pi">
                          {sibling[kind].join(', ')}
                        </Typography>
                      </Flex>
                    ))}
                  </Flex>
                ) : null}
                {sibling.hidden ? (
                  <Typography tag="p" textColor="neutral600">
                    {t('status.siblings.hidden')}
                  </Typography>
                ) : null}
              </li>
            )
          })}
        </Flex>
      )}
    </Section>
  )
}
