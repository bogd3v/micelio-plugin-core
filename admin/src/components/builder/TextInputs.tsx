import { useTheme } from 'styled-components'

import { isCode } from '../../../../server/src/utils/is-code'
import { useMessages } from '../../messages'
import type { TextField } from '../../utils/builder/fields'
import { fieldLabel, Input, labelStyle, Textarea } from './fieldStyle'
import { MarkdownInput } from './MarkdownInput'

/** The text fields of a block or an item, each marked when it is missing or holds a sample text. */
export function TextInputs(props: {
  /** The UID of the component the fields belong to: a plan's currency is never a sample text. */
  component: string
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
  /** The fields of an item: a Markdown field offers no headings and no code. */
  isItem?: boolean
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
        const isSample =
          props.samples?.has(value.trim()) === true &&
          value.trim() !== '' &&
          !isCode(props.component, field.name)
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
            {field.isMarkdown ? (
              <MarkdownInput
                {...common}
                isItem={props.isItem === true}
                onChange={(next) => props.onChange(field.name, next)}
              />
            ) : field.multiline ? (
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
