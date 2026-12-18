import { useRef } from 'react'

import { knownEntry, useEntries, useStoredEntry } from '../../hooks/useRelationEntries'
import { useMessages } from '../../messages'
import type { RelationField } from '../../utils/builder/fields'
import {
  relationChange,
  relationChoiceOf,
  type RelationChange,
} from '../../utils/builder/relations'
import { fieldLabel } from './fieldStyle'
import { SearchSelect, useSearchState } from './SearchSelect'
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
 * The select of one relation, a {@link SearchSelect} of the entries of the page's site and locale.
 * Choosing writes the change the Content Manager's form writes (`relationChange`).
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
  const { field, scope } = props
  const search = useSearchState()
  // The entries this select connected: a save in between makes the CMS hold one of them.
  const connected = useRef(new Set<string>())
  const entries = useEntries(
    field.target,
    scope.site,
    scope.locale,
    search.isOpen ? search.query : ''
  )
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

  const choose = (entry: Option) => {
    const chosen = entry?.documentId ?? null
    if (chosen === currentId) return
    const held = [
      ...(stored ? [stored.documentId] : []),
      ...connected.current,
      ...(currentId ? [currentId] : []),
    ]
    if (chosen) connected.current.add(chosen)
    props.onChange(relationChange(held, chosen, scope.locale))
  }

  return (
    <SearchSelect
      id={props.id}
      label={fieldLabel(field.name, t)}
      state={search}
      options={options}
      keyOf={(entry) => entry?.documentId ?? ''}
      textOf={textOf}
      currentKey={currentId ?? ''}
      currentText={textOf(current)}
      note={
        entries.kind === 'error'
          ? t('builder.relation.error')
          : entries.kind === 'loading' && !entries.previous
            ? t('builder.relation.loading')
            : answer && answer.data.length === 0
              ? t('builder.relation.noResults')
              : undefined
      }
      placeholder={t('builder.relation.placeholder')}
      isReadOnly={props.isReadOnly}
      onChoose={choose}
    />
  )
}
