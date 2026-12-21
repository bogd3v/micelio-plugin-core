import { Popover } from '@strapi/design-system'
import { useRef, useState, type KeyboardEvent } from 'react'
import styled, { useTheme } from 'styled-components'

import { Input, labelStyle } from './fieldStyle'

/** Whether the list of a {@link SearchSelect} is open, and what the editor typed in it. */
export interface SearchState {
  isOpen: boolean
  setIsOpen: (isOpen: boolean) => void
  query: string
  setQuery: (query: string) => void
}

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

/** The state of a {@link SearchSelect}: its owner reads the query to fetch the options. */
export function useSearchState(): SearchState {
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  return { isOpen, setIsOpen, query, setQuery }
}

/**
 * A searchable select of the block panel: a combobox of the Design System's `Popover` and the
 * panel's input. The Design System's `Combobox` hides the rest of the page from assistive
 * technology while its list is open (`aria-hidden` on everything around it), which the axe run
 * refuses (`aria-hidden-focus`). The relation select (#208) and the page select of a link (#401)
 * are made of it.
 *
 * @remarks
 * `Enter` or an arrow opens the list, typing filters it (the owner reads `state.query`), `Enter`
 * chooses, and `Esc` closes it and keeps the value: the key does not reach the builder's `parent`
 * shortcut while the list is open.
 *
 * @param keyOf - A key for each option, unique in the list; the current option has `currentKey`.
 * @param note - A line under the options: the list is loading, has no match or failed.
 */
export function SearchSelect<T>(props: {
  id: string
  label: string
  state: SearchState
  options: readonly T[]
  keyOf: (option: T) => string
  textOf: (option: T) => string
  currentKey: string
  currentText: string
  note: string | undefined
  placeholder: string
  isReadOnly: boolean
  /** The id of a hint under the select. */
  describedBy?: string
  onChoose: (option: T) => void
}) {
  const { colors } = useTheme()
  const { id, state, options, keyOf } = props
  const [active, setActive] = useState(0)
  const anchor = useRef<HTMLDivElement>(null)
  const optionId = (index: number) => `${id}-option-${index}`

  const open = () => {
    state.setQuery('')
    setActive(
      Math.max(
        0,
        options.findIndex((option) => keyOf(option) === props.currentKey)
      )
    )
    state.setIsOpen(true)
  }
  const choose = (option: T) => {
    props.onChoose(option)
    state.setIsOpen(false)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (props.isReadOnly) return
    switch (event.key) {
      case 'Enter': {
        event.preventDefault()
        const option = options[active]
        if (!state.isOpen) open()
        else if (option !== undefined) choose(option)
        return
      }
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault()
        if (!state.isOpen) {
          open()
          return
        }
        const step = event.key === 'ArrowDown' ? 1 : -1
        setActive((now) => Math.min(options.length - 1, Math.max(0, now + step)))
        return
      }
      case 'Escape': {
        // Closed, `Esc` belongs to the builder (it goes up one level); open, it only closes the list.
        if (!state.isOpen) return
        event.preventDefault()
        state.setIsOpen(false)
        return
      }
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <label htmlFor={id} style={labelStyle(colors.neutral800)}>
        {props.label}
      </label>
      <Popover.Root
        open={state.isOpen}
        onOpenChange={(next: boolean) => (next ? open() : state.setIsOpen(false))}
      >
        <Popover.Anchor>
          <div ref={anchor}>
            <Input
              id={id}
              role="combobox"
              autoComplete="off"
              aria-autocomplete="list"
              aria-expanded={state.isOpen}
              aria-controls={state.isOpen ? `${id}-list` : undefined}
              aria-activedescendant={state.isOpen ? optionId(active) : undefined}
              aria-describedby={props.describedBy}
              readOnly={props.isReadOnly}
              value={state.isOpen ? state.query : props.currentText}
              placeholder={state.isOpen ? props.placeholder : undefined}
              onKeyDown={onKeyDown}
              onClick={() => (state.isOpen || props.isReadOnly ? undefined : open())}
              onChange={(event) => {
                if (props.isReadOnly) return
                state.setQuery(event.target.value)
                setActive(0)
                if (!state.isOpen) state.setIsOpen(true)
              }}
            />
          </div>
        </Popover.Anchor>
        <List
          id={`${id}-list`}
          role="listbox"
          aria-label={props.label}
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
            {options.map((option, index) => (
              <Item
                key={keyOf(option) || 'none'}
                id={optionId(index)}
                role="option"
                aria-selected={keyOf(option) === props.currentKey}
                data-active={index === active}
                // The input keeps the focus.
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(option)}
              >
                {props.textOf(option)}
              </Item>
            ))}
            {props.note ? <Note role="presentation">{props.note}</Note> : null}
          </ul>
        </List>
      </Popover.Root>
    </div>
  )
}
