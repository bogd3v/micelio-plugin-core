import { Flex } from '@strapi/design-system'

import type { StatusReport } from '../../../../server/src/types/status'
import { hasMessage, useMessages } from '../../messages'
import { Fact, Section } from './parts'

/** What this core promises plugins, frontends and themes: the contracts of the standard, section 6. */
export function ContractsSection({ report }: { report: StatusReport }) {
  const { t } = useMessages()
  const { contracts } = report
  return (
    <Section title={t('status.contracts.title')}>
      <Flex tag="dl" direction="column" alignItems="stretch" gap={3}>
        <Fact label={t('status.blocks.count')} value={contracts.blocks} />
        <Fact
          label={t('status.contracts.editorialStates')}
          value={contracts.editorialStates
            .map((state) =>
              hasMessage(`builder.state.${state}`) ? t(`builder.state.${state}`) : state
            )
            .join(', ')}
        />
        <Fact label={t('status.contracts.hooks')} value={contracts.hooks.join(', ')} />
        <Fact
          label={t('status.contracts.extensionPoints')}
          value={contracts.extensionPoints.join(', ')}
        />
      </Flex>
    </Section>
  )
}
