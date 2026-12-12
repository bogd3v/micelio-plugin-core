import { useMessages } from '../../messages'
import type { IconField } from '../../utils/builder/fields'
import { IconPicker } from '../IconPicker'
import { fieldLabel } from './fieldStyle'
import { withoutUndefined } from '../../../../server/src/utils/without-undefined'

/** The fields `micelio.icon` of a block or an item: the picker, with the field's label. */
export function IconInputs(props: {
  fields: IconField[]
  values: Record<string, unknown>
  onChange: (name: string, value: string | null) => void
  isReadOnly: boolean
  site?: string
  missing: string[]
  idPrefix: string
}) {
  const { t } = useMessages()
  return (
    <>
      {props.fields.map((field) => {
        const stored = props.values[field.name]
        return (
          <IconPicker
            key={field.name}
            id={`${props.idPrefix}-${field.name}`}
            label={fieldLabel(field.name, t)}
            value={typeof stored === 'string' && stored !== '' ? stored : null}
            {...withoutUndefined({
              site: props.site,
              error: props.missing.includes(field.name) ? t('builder.panel.required') : undefined,
            })}
            required={field.required}
            disabled={props.isReadOnly}
            onChange={(value) => props.onChange(field.name, value)}
          />
        )
      })}
    </>
  )
}
