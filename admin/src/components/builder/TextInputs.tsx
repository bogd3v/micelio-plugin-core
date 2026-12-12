import styled, { useTheme } from 'styled-components'

import { useMessages } from '../../messages'
import type { TextField } from '../../utils/builder/fields'
import { fieldLabel, Input, labelStyle } from './fieldStyle'

const Textarea = styled.textarea`
  width: 100%;
  min-height: 96px;
  box-sizing: border-box;
  padding: 10px 12px;
  font: inherit;
  font-size: 14px;
  color: ${({ theme }) => theme.colors.neutral800};
  background: ${({ theme }) => theme.colors.neutral0};
  border: 1px solid ${({ theme }) => theme.colors.neutral200};
  border-radius: 4px;
  resize: vertical;
  &[aria-invalid='true'] {
    border-color: ${({ theme }) => theme.colors.danger600};
  }
  &[data-sample='true'] {
    color: ${({ theme }) => theme.colors.neutral500};
    font-style: italic;
  }
`

/** The text fields of a block or an item, each marked when it is missing or holds a sample text. */
export function TextInputs(props: {
  fields: TextField[]
  values: Record<string, unknown>
  onChange: (name: string, value: string) => void
  isReadOnly: boolean
  idPrefix: string
  missing: string[]
  /** The fields of the block's island alternative: required before the page goes to review. */
  alternative?: readonly string[]
  /** The sample texts of the page's template that the editor has not replaced: shown greyed. */
  samples?: ReadonlySet<string>
}) {
  const { colors } = useTheme()
  const { t } = useMessages()
  return (
    <>
      {props.fields.map((field) => {
        const id = `${props.idPrefix}-${field.name}`
        const value =
          typeof props.values[field.name] === 'string' ? (props.values[field.name] as string) : ''
        const isInvalid = props.missing.includes(field.name)
        const isAlternative = props.alternative?.includes(field.name) === true
        const isAlternativeMissing = isAlternative && !isInvalid && value.trim() === ''
        const isRequired = field.required || isAlternative
        const isSample = props.samples?.has(value.trim()) === true && value.trim() !== ''
        const common = {
          'data-sample': isSample ? 'true' : undefined,
          id,
          value,
          readOnly: props.isReadOnly,
          required: field.required,
          'aria-invalid': isInvalid,
          'aria-describedby': isInvalid
            ? `${id}-error`
            : isAlternativeMissing
              ? `${id}-alternative`
              : isSample
                ? `${id}-sample`
                : undefined,
          placeholder: isRequired ? undefined : t('builder.panel.optional'),
        }
        return (
          <div key={field.name} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label htmlFor={id} style={labelStyle(colors.neutral800)}>
              {fieldLabel(field.name, t)}
              {isRequired ? <span aria-hidden="true"> *</span> : null}
            </label>
            {field.multiline ? (
              <Textarea
                {...common}
                onChange={(event) => props.onChange(field.name, event.target.value)}
              />
            ) : (
              <Input
                {...common}
                onChange={(event) => props.onChange(field.name, event.target.value)}
              />
            )}
            {isInvalid ? (
              <span id={`${id}-error`} style={{ fontSize: 12, color: colors.danger700 }}>
                {t('builder.panel.required')}
              </span>
            ) : null}
            {isSample ? (
              <span
                id={`${id}-sample`}
                data-testid="sample-text"
                style={{ fontSize: 12, color: colors.neutral600 }}
              >
                {t('builder.sample.hint')}
              </span>
            ) : null}
            {isAlternativeMissing ? (
              <span
                id={`${id}-alternative`}
                data-testid="alternative-missing"
                style={{ fontSize: 12, color: colors.danger700 }}
              >
                {t('builder.island.alternativeRequired')}
              </span>
            ) : null}
          </div>
        )
      })}
    </>
  )
}
