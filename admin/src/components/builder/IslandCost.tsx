import { useTheme } from 'styled-components'

import { useMessages } from '../../messages'
import { weightText, type IslandInfo } from '../../utils/builder/islands'
import { alternativeName } from './IslandBadge'

/** What the island costs the visitor, and when (the Heavy island artboard): in the design's blue. */
export function IslandCost(props: { island: IslandInfo; name: string }) {
  const { colors } = useTheme()
  const { t } = useMessages()
  const { island } = props
  const weight = weightText(island.loadKb)
  return (
    <section
      aria-label={t('builder.island.cost.title')}
      data-testid="island-cost"
      style={{
        padding: 12,
        borderRadius: 4,
        background: colors.secondary100,
        border: `1px solid ${colors.secondary200}`,
        fontSize: 13,
      }}
    >
      <strong style={{ display: 'block', marginBottom: 4 }}>
        {t('builder.island.cost.title')}
      </strong>
      {t(`builder.island.cost.${island.trigger}`, {
        weight: t(`builder.island.${weight.unit}`, { value: weight.value }),
        alternative: alternativeName(t, island.alternative[0]),
      })}
    </section>
  )
}
