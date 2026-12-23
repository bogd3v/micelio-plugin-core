import { Button, Checkbox } from '@strapi/design-system'
import styled, { useTheme } from 'styled-components'

import type { PagesScope } from '../../hooks/usePages'
import type { PartChange } from '../../hooks/useBuilderEdits'
import { useMessages } from '../../messages'
import { missingRequired, type PartField } from '../../utils/builder/fields'
import {
  isLinkPart,
  partOf,
  withPartValue,
  type LinkWarning,
  type PartFields,
} from '../../utils/builder/parts'
import { Segment } from './controls'
import { fieldLabel, labelStyle } from './fieldStyle'
import { IconInputs } from './IconInputs'
import { LinkAddress } from './LinkAddress'
import { MediaInputs } from './MediaInputs'
import { TextInputs } from './TextInputs'
import { withoutUndefined } from '../../../../server/src/utils/without-undefined'

const Fieldset = styled.fieldset`
  margin: 0;
  padding: 12px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  border: 1px solid ${({ theme }) => theme.colors.neutral200};
  border-radius: 4px;
`

const Legend = styled.legend`
  padding: 0 4px;
  font-size: 13px;
  font-weight: 600;
  color: ${({ theme }) => theme.colors.neutral800};
`

/** The text of the button that empties a part, by its component. */
function removeText(component: string): string {
  if (isLinkPart(component)) return 'builder.part.removeLink'
  if (component.endsWith('.hero-badge')) return 'builder.part.removeBadge'
  if (component.endsWith('.image-credit')) return 'builder.part.removeCredit'
  return 'builder.part.remove'
}

/**
 * The parts of a block or an item (#401): each single component (a link, a hero's badge, an image
 * credit) as a titled group of the fields its component holds, with the panel's inputs and a
 * checkbox for each boolean. The panel writes the part the Content Manager's form writes: the
 * component's fields, its row `id` kept, or `null` once it is removed.
 *
 * @remarks
 * An empty part is not written until one of its fields has a value (`withPartValue`), and only a
 * part that holds a value is checked for its required fields. A link's `url` is `LinkAddress`. A
 * `linkToDraft` warning of the last dry run shows under the link it names, while the link still
 * stores the path the warning read.
 *
 * @param at - What the server's `field` of a link starts with at this level: `''` for the block,
 * `items[1].` for an item.
 */
export function PartInputs(props: {
  parts: readonly PartField[]
  partFields: Record<string, PartFields>
  values: Record<string, unknown>
  /** Changes with the block and the item, so a link's mode is chosen again for each. */
  scopeKey: string
  idPrefix: string
  at: string
  isReadOnly: boolean
  site?: string
  pages?: PagesScope
  warnings: readonly LinkWarning[]
  onChange: (name: string, value: Record<string, unknown> | null, change: PartChange) => void
}) {
  const { t } = useMessages()
  const { colors } = useTheme()
  return (
    <>
      {props.parts.map((part) => {
        const fields = props.partFields[part.component]
        if (!fields) return null
        const value = partOf(props.values, part.name)
        const label = fieldLabel(part.name, t)
        const id = `${props.idPrefix}-${part.name}`
        const set = (name: string, next: unknown, isTyping: boolean) => {
          const updated = withPartValue(value, fields.defaults, name, next)
          if (updated === null) return
          props.onChange(part.name, updated, { field: name, isTyping, label })
        }
        const missing = value ? missingRequired(fields, value) : []
        const url = isLinkPart(part.component)
          ? fields.text.find(({ name }) => name === 'url')
          : undefined
        const stored = typeof value?.url === 'string' ? value.url : ''
        const warnings = props.warnings.filter(
          (warning) => warning.field === `${props.at}${part.name}` && warning.path === stored
        )
        return (
          <Fieldset key={`${props.scopeKey}|${part.name}`} data-part={part.name}>
            <Legend>{label}</Legend>
            <TextInputs
              component={part.component}
              fields={fields.text.filter((field) => field !== url)}
              values={value ?? {}}
              idPrefix={id}
              isReadOnly={props.isReadOnly}
              missing={missing}
              onChange={(name, next) => set(name, next, true)}
            />
            {url ? (
              <LinkAddress
                id={`${id}-url`}
                url={stored}
                pattern={url.pattern}
                isRequired={url.required}
                isMissing={missing.includes(url.name)}
                pages={props.pages}
                isReadOnly={props.isReadOnly}
                onChange={(next, isTyping) => set(url.name, next, isTyping)}
              />
            ) : null}
            {warnings.map((warning) => (
              <span
                key={warning.path}
                data-testid="link-warning"
                style={{ fontSize: 12, color: colors.warning700 }}
              >
                {t('builder.link.draft', { page: warning.page, path: warning.path })}
              </span>
            ))}
            {fields.options.map((option) => (
              <div
                key={option.name}
                role="group"
                aria-labelledby={`${id}-${option.name}`}
                style={{ display: 'flex', flexDirection: 'column', gap: 4 }}
              >
                <span id={`${id}-${option.name}`} style={labelStyle(colors.neutral800)}>
                  {fieldLabel(option.name, t)}
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap' }}>
                  {option.values.map((each) => (
                    <Segment
                      key={each}
                      type="button"
                      $isPressed={value?.[option.name] === each}
                      aria-pressed={value?.[option.name] === each}
                      disabled={props.isReadOnly}
                      onClick={() => set(option.name, each, false)}
                    >
                      {each}
                    </Segment>
                  ))}
                </div>
                {missing.includes(option.name) ? (
                  <span style={{ fontSize: 12, color: colors.danger700 }}>
                    {t('builder.panel.required')}
                  </span>
                ) : null}
              </div>
            ))}
            <IconInputs
              fields={fields.icons ?? []}
              values={value ?? {}}
              idPrefix={id}
              isReadOnly={props.isReadOnly}
              {...withoutUndefined({ site: props.site })}
              missing={missing}
              onChange={(name, next) => set(name, next, false)}
            />
            <MediaInputs
              fields={fields.media ?? []}
              values={value ?? {}}
              idPrefix={id}
              isReadOnly={props.isReadOnly}
              missing={missing}
              // A file's alternative text is typed: it merges as typing does.
              onChange={(name, next, isStep) => set(name, next, isStep === false)}
            />
            {fields.toggles.map((toggle) => (
              <Checkbox
                key={toggle.name}
                checked={value?.[toggle.name] === true}
                disabled={props.isReadOnly}
                onCheckedChange={(checked: boolean | 'indeterminate') =>
                  set(toggle.name, checked === true, false)
                }
              >
                {fieldLabel(toggle.name, t)}
              </Checkbox>
            ))}
            {value && !props.isReadOnly ? (
              <div>
                <Button
                  type="button"
                  size="S"
                  variant="danger-light"
                  onClick={() =>
                    props.onChange(part.name, null, { field: part.name, isTyping: false, label })
                  }
                >
                  {t(removeText(part.component))}
                </Button>
              </div>
            ) : null}
          </Fieldset>
        )
      })}
    </>
  )
}
