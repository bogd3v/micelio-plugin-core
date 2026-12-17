import { Popover } from '@strapi/design-system'
import { useRef, useState, type KeyboardEvent } from 'react'
import styled, { useTheme } from 'styled-components'

import { knownEntry, useEntries, useStoredEntry } from '../../hooks/useRelationEntries'
import { useMessages } from '../../messages'
import type { RelationField } from '../../utils/builder/fields'
import {
  relationChange,
  relationChoiceOf,
  type RelationChange,
} from '../../utils/builder/relations'
import { fieldLabel, Input, labelStyle } from './fieldStyle'
import type { EntryOption } from '../../../../server/src/types/entries'

/** Where the relations of a block or an item are stored, and the page they are listed for. */
interface RelationScope {
  /** The UID of the block's or item's component. */
  component: string
  /** The component's row; `undefined` until it is saved. */
  id: number | undefined
  /** The `documentId` of the page's site: only its entries are offered. */
  site: string
  /** The page's locale; `null` for a type that is not localized. */
  locale: string | null
}

// An option: an entry, or **None** (`null`).
type Option = EntryOption | null

const List = styled(Popover.Content)`
  box-sizing: border-box;
  width: var(--radix-popover-trigger-width);
  max-height: min(280px, var(--radix-popover-content-available-height));
  overflow-y: auto;
  margin: 0;
  padding: 4px;
  list-style: none;
  background: ${({ theme }) => theme.colors.neutral0};
  border: 1px solid ${({ theme }) => theme.colors.neutral150};
  border-radius: 4px;
  box-shadow: ${({ theme }) => theme.shadows.popupShadow};
`

const Item = styled.li`
  padding: 8px 10px;
  border-radius: 4px;
  font-size: 13px;
  color: ${({ theme }) => theme.colors.neutral800};
  cursor: pointer;
  &[data-active='true'] {
    background: ${({ theme }) => theme.colors.primary100};
  }
  &[aria-selected='true'] {
    font-weight: 600;
  }
`

const Note = styled.li`
  padding: 8px 10px;
  font-size: 13px;
  color: ${({ theme }) => theme.colors.neutral600};
`

/**
 * The relations of a block or an item: a searchable select each, of the entries of the page's site
 * and locale (`GET /micelio/entries`), with **None**.
 */
export function RelationInputs(props: {
  fields: readonly RelationField[]
  values: Record<string, unknown>
  scope: RelationScope
  isReadOnly: boolean
  idPrefix: string
  onChange: (name: string, value: RelationChange) => void
}) {
  return (
    <>
      {props.fields.map((field) => (
        <RelationSelect
          key={`${props.scope.component}|${props.scope.id ?? ''}|${field.name}`}
          field={field}
          value={props.values[field.name]}
          scope={props.scope}
          isReadOnly={props.isReadOnly}
          id={`${props.idPrefix}-${field.name}`}
          onChange={(value) => props.onChange(field.name, value)}
        />
      ))}
    </>
  )
}

/**
 * A combobox of the Design System's `Popover` and the panel's input. The Design System's `Combobox`
 * hides the rest of the page from assistive technology while its list is open (`aria-hidden` on
 * everything around it), which the axe run refuses (`aria-hidden-focus`).
 *
 * `Enter` or an arrow opens the list, typing filters it through the route, `Enter` chooses, and
 * `Esc` closes it and keeps the value: the key does not reach the builder's `parent` shortcut while
 * the list is open.
 */
function RelationSelect(props: {
  field: RelationField
  value: unknown
  scope: RelationScope
  isReadOnly: boolean
  id: string
  onChange: (value: RelationChange) => void
}) {
  const { t } = useMessages()
  const { colors } = useTheme()
  const { field, scope, id } = props
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const anchor = useRef<HTMLDivElement>(null)
  // The entries this select connected: a save in between makes the CMS hold one of them.
  const connected = useRef(new Set<string>())
  const entries = useEntries(field.target, scope.site, scope.locale, isOpen ? query : '')
  const answer =
    entries.kind === 'ready'
      ? entries.answer
      : entries.kind === 'loading'
        ? entries.previous
        : undefined
  const stored = useStoredEntry(
    field.target,
    { component: scope.component, id: scope.id, field: field.name },
    answer?.meta.mainField
  )
  const choice = relationChoiceOf(props.value)
  const currentId =
    choice.kind === 'entry'
      ? choice.documentId
      : choice.kind === 'none'
        ? null
        : (stored?.documentId ?? null)
  const current: Option = currentId
    ? (knownEntry(field.target, currentId) ??
      (stored?.documentId === currentId ? stored : undefined) ?? {
        documentId: currentId,
        label: currentId,
        status: null,
      })
    : null
  const options: Option[] = [null, ...(answer?.data ?? [])]
  const textOf = (entry: Option) =>
    entry === null
      ? t('builder.relation.none')
      : entry.status
        ? t('builder.relation.option', {
            label: entry.label,
            status: t(`builder.relation.status.${entry.status}`),
          })
        : entry.label
  const optionId = (index: number) => `${id}-option-${index}`

  const open = () => {
    setQuery('')
    setActive(
      Math.max(
        0,
        options.findIndex((entry) => (entry?.documentId ?? null) === currentId)
      )
    )
    setIsOpen(true)
  }
  const choose = (entry: Option) => {
    const chosen = entry?.documentId ?? null
    if (chosen !== currentId) {
      const held = [
        ...(stored ? [stored.documentId] : []),
        ...connected.current,
        ...(currentId ? [currentId] : []),
      ]
      if (chosen) connected.current.add(chosen)
      props.onChange(relationChange(held, chosen, scope.locale))
    }
    setIsOpen(false)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (props.isReadOnly) return
    switch (event.key) {
      case 'Enter': {
        event.preventDefault()
        const entry = options[active]
        if (!isOpen) open()
        else if (entry !== undefined) choose(entry)
        return
      }
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault()
        if (!isOpen) {
          open()
          return
        }
        const step = event.key === 'ArrowDown' ? 1 : -1
        setActive((now) => Math.min(options.length - 1, Math.max(0, now + step)))
        return
      }
      case 'Escape': {
        // Closed, `Esc` belongs to the builder (it goes up one level); open, it only closes the list.
        if (!isOpen) return
        event.preventDefault()
        setIsOpen(false)
        return
      }
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <label htmlFor={id} style={labelStyle(colors.neutral800)}>
        {fieldLabel(field.name, t)}
      </label>
      <Popover.Root
        open={isOpen}
        onOpenChange={(next: boolean) => (next ? open() : setIsOpen(false))}
      >
        <Popover.Anchor>
          <div ref={anchor}>
            <Input
              id={id}
              role="combobox"
              autoComplete="off"
              aria-autocomplete="list"
              aria-expanded={isOpen}
              aria-controls={isOpen ? `${id}-list` : undefined}
              aria-activedescendant={isOpen ? optionId(active) : undefined}
              readOnly={props.isReadOnly}
              value={isOpen ? query : textOf(current)}
              placeholder={isOpen ? t('builder.relation.placeholder') : undefined}
              onKeyDown={onKeyDown}
              onClick={() => (isOpen || props.isReadOnly ? undefined : open())}
              onChange={(event) => {
                if (props.isReadOnly) return
                setQuery(event.target.value)
                setActive(0)
                if (!isOpen) setIsOpen(true)
              }}
            />
          </div>
        </Popover.Anchor>
        <List
          id={`${id}-list`}
          role="listbox"
          aria-label={fieldLabel(field.name, t)}
          // Focus stays in the input: the list is read through `aria-activedescendant`.
          onOpenAutoFocus={(event: Event) => event.preventDefault()}
          onCloseAutoFocus={(event: Event) => event.preventDefault()}
          // `Esc` is the input's: here it would close the list before the input could keep the key.
          onEscapeKeyDown={(event: Event) => event.preventDefault()}
          onInteractOutside={(event: Event) => {
            if (event.target instanceof Node && anchor.current?.contains(event.target)) {
              event.preventDefault()
            }
          }}
        >
          <ul style={{ margin: 0, padding: 0, listStyle: 'none' }} role="presentation">
            {options.map((entry, index) => (
              <Item
                key={entry?.documentId ?? 'none'}
                id={optionId(index)}
                role="option"
                aria-selected={(entry?.documentId ?? null) === currentId}
                data-active={index === active}
                // The input keeps the focus.
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(entry)}
              >
                {textOf(entry)}
              </Item>
            ))}
            {entries.kind === 'error' ? (
              <Note role="presentation">{t('builder.relation.error')}</Note>
            ) : entries.kind === 'loading' && !entries.previous ? (
              <Note role="presentation">{t('builder.relation.loading')}</Note>
            ) : answer && answer.data.length === 0 ? (
              <Note role="presentation">{t('builder.relation.noResults')}</Note>
            ) : null}
          </ul>
        </List>
      </Popover.Root>
    </div>
  )
}
