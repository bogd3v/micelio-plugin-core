import { Checkbox, Flex, Typography } from '@strapi/design-system'
import { useId, type ReactNode } from 'react'

import { useMessages } from '../../messages'
import { DEFAULT_LOCALES, type SiteFormValues } from '../../utils/sitesPage'
import { Fields, Input, Select } from './styles'

function Field(props: {
  id: string
  label: string
  help?: string
  isRequired?: boolean
  children: ReactNode
}) {
  return (
    <Flex direction="column" alignItems="stretch" gap={2}>
      <label htmlFor={props.id}>
        <Typography variant="pi" fontWeight="bold" tag="span">
          {props.label}
        </Typography>
        {props.isRequired ? (
          <Typography variant="pi" textColor="danger600" tag="span" aria-hidden="true">
            {' *'}
          </Typography>
        ) : null}
      </label>
      {props.children}
      {props.help ? (
        <Typography variant="pi" textColor="neutral600" id={`${props.id}-help`}>
          {props.help}
        </Typography>
      ) : null}
    </Flex>
  )
}

/** The form fields of the five core fields of a site. */
export function SiteFields(props: {
  slug: string
  values: SiteFormValues
  isReadOnly: boolean
  onChange: (values: SiteFormValues) => void
}) {
  const { t } = useMessages()
  const { values, isReadOnly, onChange } = props
  const id = useId()
  const set = (patch: Partial<SiteFormValues>) => onChange({ ...values, ...patch })
  return (
    <Fields>
      <Field id={`${id}-name`} label={t('sites.field.name')} isRequired>
        <Input
          id={`${id}-name`}
          value={values.name}
          required
          readOnly={isReadOnly}
          onChange={(event) => set({ name: event.target.value })}
        />
      </Field>
      <Field
        id={`${id}-slug`}
        label={t('sites.field.slug')}
        help={t('sites.field.slug.help', { slug: props.slug })}
        isRequired
      >
        <Input
          id={`${id}-slug`}
          $isMono
          value={values.slug}
          required
          readOnly={isReadOnly}
          aria-describedby={`${id}-slug-help`}
          onChange={(event) => set({ slug: event.target.value })}
        />
      </Field>
      <Field id={`${id}-hosts`} label={t('sites.field.hosts')} help={t('sites.field.hosts.help')}>
        <Input
          id={`${id}-hosts`}
          value={values.hosts}
          readOnly={isReadOnly}
          aria-describedby={`${id}-hosts-help`}
          onChange={(event) => set({ hosts: event.target.value })}
        />
      </Field>
      <Field id={`${id}-locale`} label={t('sites.field.defaultLocale')} isRequired>
        <Select
          id={`${id}-locale`}
          value={values.defaultLocale}
          required
          disabled={isReadOnly}
          onChange={(event) => set({ defaultLocale: event.target.value })}
        >
          {DEFAULT_LOCALES.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </Select>
      </Field>
      <Flex
        direction="column"
        alignItems="stretch"
        gap={1}
        role="group"
        aria-labelledby={`${id}-default`}
      >
        <Typography variant="pi" fontWeight="bold" tag="span" id={`${id}-default`}>
          {t('sites.field.isDefault')}
        </Typography>
        <Checkbox
          checked={values.isDefault}
          disabled={isReadOnly}
          onCheckedChange={(checked: boolean | 'indeterminate') =>
            set({ isDefault: checked === true })
          }
        >
          {t('sites.field.isDefault.label')}
        </Checkbox>
      </Flex>
    </Fields>
  )
}
