import { Typography } from '@strapi/design-system'
import { useId, type KeyboardEvent, type RefObject } from 'react'
import { useIntl } from 'react-intl'
import styled, { useTheme, type DefaultTheme } from 'styled-components'

import { BLOCK_CATEGORIES } from '../../../../contract/blocks'
import { usePaletteOpen } from '../../hooks/usePaletteOpen'
import { useMessages } from '../../messages'
import { setGhost } from '../../utils/builder/ghost'
import {
  budgetNote,
  highlight,
  isCategory,
  type PaletteGroup,
  type PaletteRow,
} from '../../utils/builder/palette'
import { BlockGlyph, ChevronRightIcon, DownIcon } from './icons'
import { IslandBadge } from './IslandBadge'
import { islandOf, weightText } from '../../utils/builder/islands'

const Aside = styled.aside`
  flex: 0 1 264px;
  min-width: 220px;
  background: ${({ theme }) => theme.colors.neutral0};
  border-right: 1px solid ${({ theme }) => theme.colors.neutral150};
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
`

const Search = styled.input<{ $isActive: boolean }>`
  height: 36px;
  width: 100%;
  box-sizing: border-box;
  padding: 0 10px;
  font: inherit;
  font-size: 14px;
  color: ${({ theme }) => theme.colors.neutral800};
  background: ${({ theme }) => theme.colors.neutral0};
  border: 1px solid
    ${({ $isActive, theme }) => ($isActive ? theme.colors.primary600 : theme.colors.neutral200)};
  border-radius: 4px;
  box-shadow: ${({ $isActive, theme }) => ($isActive ? `0 0 0 2px ${theme.colors.primary200}` : 'none')};
  transition:
    border-color var(--m-fast) var(--m-ease-out),
    box-shadow var(--m-fast) var(--m-ease-out);
`

const GroupLabel = styled.h3`
  margin: 8px 0 4px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: ${({ theme }) => theme.colors.neutral600};
`

const List = styled.ul`
  list-style: none;
  margin: 0;
  padding: 0;
`

/** The rows of an open category: indented, with a 24 px glyph (the Palette by category artboard). */
const CategoryList = styled(List)`
  padding-left: 10px;
  & > li > button {
    padding: 6px 8px;
  }
  & > li > button > span:first-child {
    width: 24px;
    height: 24px;
  }
  & > li > p {
    padding-left: 42px;
  }
`

/** The header of a category: a disclosure button with a chevron, the name and the count. */
const CategoryButton = styled.button`
  all: unset;
  box-sizing: border-box;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px;
  border-top: 1px solid ${({ theme }) => theme.colors.neutral150};
  font-size: 12px;
  font-weight: 600;
  color: ${({ theme }) => theme.colors.neutral800};
  cursor: pointer;
  &:hover {
    background: ${({ theme }) => theme.colors.neutral100};
  }
  &:focus-visible {
    outline: 2px solid ${({ theme }) => theme.colors.primary600};
    outline-offset: -2px;
  }
`

const Count = styled.span`
  font-weight: 400;
  color: ${({ theme }) => theme.colors.neutral600};
`

const Item = styled.li<{ $isDragging: boolean }>`
  opacity: ${({ $isDragging }) => ($isDragging ? 0.5 : 1)};
`

const RowButton = styled.button<{ $state: PaletteRow['state'] }>`
  all: unset;
  box-sizing: border-box;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px;
  border-radius: 4px;
  font-size: 13px;
  color: ${({ $state, theme }) => ($state === 'notAllowed' ? theme.colors.neutral400 : theme.colors.neutral800)};
  cursor: ${({ $state }) => ($state === 'notAllowed' ? 'not-allowed' : 'grab')};
  transition: background var(--m-fast) var(--m-ease-out);
  &:hover:not([aria-disabled='true']) {
    background: ${({ theme }) => theme.colors.neutral100};
  }
  &:focus-visible {
    outline: 2px solid ${({ theme }) => theme.colors.primary600};
    outline-offset: -2px;
    background: ${({ theme }) => theme.colors.primary100};
  }
`

const ShortcutsLink = styled.button`
  all: unset;
  cursor: pointer;
  margin-top: 8px;
  color: ${({ theme }) => theme.colors.primary600};
  text-decoration: underline;
  font-size: 12px;
  &:focus-visible {
    outline: 2px solid ${({ theme }) => theme.colors.primary600};
    outline-offset: 2px;
  }
`

const iconBox = (c: DefaultTheme['colors']) => ({
  ok: `background:${c.neutral100};border:1px solid ${c.neutral200};`,
  overBudget: `background:${c.danger100};border:1px solid ${c.danger200};color:${c.danger700};`,
  notAllowed: `background:${c.neutral100};border:1px dashed ${c.neutral200};color:${c.neutral400};`,
})

const IconBox = styled.span<{ $kind: keyof ReturnType<typeof iconBox> }>`
  flex: none;
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  ${({ $kind, theme }) => iconBox(theme.colors)[$kind]}
`

const Cost = styled.span<{ $color: string; $weight: number }>`
  font-size: 11px;
  font-weight: ${({ $weight }) => $weight};
  color: ${({ $color }) => $color};
  white-space: nowrap;
`

const Note = styled.p`
  margin: 0 0 4px;
  padding-left: 46px;
  font-size: 11px;
  color: ${({ theme }) => theme.colors.neutral600};
`

const Empty = styled.div`
  padding: 14px;
  font-size: 12px;
  background: ${({ theme }) => theme.colors.neutral100};
  border-radius: 4px;
`

const Foot = styled.div`
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid ${({ theme }) => theme.colors.neutral150};
  font-size: 11px;
  color: ${({ theme }) => theme.colors.neutral600};
  kbd {
    font: inherit;
    padding: 0 4px;
    border: 1px solid ${({ theme }) => theme.colors.neutral200};
    border-radius: 3px;
    background: ${({ theme }) => theme.colors.neutral100};
  }
`

interface PaletteProps {
  groups: PaletteGroup[]
  /** The page type's name, shown at the head. */
  pageTypeName: string
  /** What the page's budget has left in kB, when measured. */
  leftKb: number | undefined
  search: string
  onSearch: (search: string) => void
  /** How many blocks the palette holds in all, for the placeholder. */
  total: number
  /** How many rows match the search. */
  matched: number
  inputRef: RefObject<HTMLInputElement>
  /** The `key` of the row being dragged. */
  draggingId: string | undefined
  onInsert: (row: PaletteRow) => void
  onDragStart: (row: PaletteRow) => void
  onDragEnd: () => void
  /** The editor may not edit this page: the rows do nothing. */
  isReadOnly: boolean
  /** The catalogue `id` of the block the editor inserted last, whose category opens by default. */
  lastInserted: string | undefined
  /**
   * Opens the sheet of keyboard shortcuts, the pointer's way to what `?` opens. The template
   * editor has no keyboard layer, so it passes none and the link is not drawn.
   */
  onShowShortcuts?: () => void
}

function Name({ name, search }: { name: string; search: string }) {
  const { before, match, after } = highlight(name, search)
  return (
    <span style={{ flexGrow: 1 }}>
      {before}
      {match ? <b>{match}</b> : null}
      {after}
    </span>
  )
}

/**
 * The block palette (the Palette states artboard): the site's blocks for the page type, in groups,
 * with their cost and an island badge. A row inserts its block after the selection (click, or Enter
 * on the focused button) or is dragged into a gap of the page.
 */
export function Palette(props: PaletteProps) {
  const { colors } = useTheme()
  const { t } = useMessages()
  const { locale } = useIntl()
  const id = useId()
  const { groups, search, onSearch, matched, total } = props
  const isSearching = search.trim() !== ''
  const note = budgetNote(props.leftKb ?? 0, locale)
  const last = groups
    .flatMap((group) => group.rows)
    .find((row) => row.entry.id === props.lastInserted)
  const { open, toggle } = usePaletteOpen(last?.entry.category)
  // The arrows move across the headers and rows that are shown; → opens a category, ← closes it.
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const target = event.target instanceof HTMLElement ? event.target : null
    if (!target?.matches('[data-palette-nav]')) return
    const category = target.closest('section')?.querySelector<HTMLElement>('[data-category]')
    const name = BLOCK_CATEGORIES.find((id) => id === category?.dataset.category)
    const isHeader = target === category
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const shown = [
        ...event.currentTarget.querySelectorAll<HTMLElement>('[data-palette-nav]'),
      ].filter((element) => element.closest('[hidden]') === null)
      const at = shown.indexOf(target)
      shown[event.key === 'ArrowDown' ? at + 1 : at - 1]?.focus()
    } else if (event.key === 'ArrowRight' && isHeader && name) {
      if (!open.includes(name)) toggle(name, true)
    } else if (event.key === 'ArrowLeft' && category && name) {
      if (open.includes(name)) toggle(name, false)
      category.focus()
    } else return
    // Handled here: the builder's own keys (`shortcuts.ts`) leave a key that is prevented alone.
    event.preventDefault()
  }
  return (
    <Aside aria-label={t('builder.palette.label')} onKeyDown={onKeyDown}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Typography variant="sigma" tag="h2" textColor="neutral600">
          {t('builder.palette.title')}
        </Typography>
        <Typography variant="pi" textColor="neutral600">
          {t('builder.palette.pageType', { type: props.pageTypeName })}
        </Typography>
      </div>
      <label htmlFor={`${id}-search`} style={visuallyHidden}>
        {t('builder.palette.search')}
      </label>
      <Search
        id={`${id}-search`}
        ref={props.inputRef}
        type="search"
        $isActive={isSearching}
        value={search}
        placeholder={t('builder.palette.placeholder', { count: total })}
        onChange={(event) => onSearch(event.target.value)}
        onKeyDown={(event) => {
          // Esc clears a search first; with nothing typed it goes up a level (`shortcuts.ts`).
          if (event.key === 'Escape' && search !== '') {
            event.stopPropagation()
            onSearch('')
          }
        }}
      />
      {isSearching ? (
        <Typography variant="pi" textColor="neutral600" role="status">
          {t('builder.palette.matches', { matched, total, search: search.trim() })}{' '}
          <button
            type="button"
            onClick={() => onSearch('')}
            style={{
              all: 'unset',
              cursor: 'pointer',
              color: colors.primary600,
              textDecoration: 'underline',
            }}
          >
            {t('builder.palette.clear')}
          </button>
        </Typography>
      ) : null}
      {isSearching && matched === 0 ? (
        <Empty role="status">
          <p style={{ margin: 0 }}>{t('builder.palette.empty', { search: search.trim() })}</p>
          <p style={{ margin: '4px 0 0', color: colors.neutral600 }}>
            {t('builder.palette.emptyHint')}
          </p>
        </Empty>
      ) : null}
      {groups
        .filter((group) => group.rows.length > 0)
        .map((group) => {
          const rows = (
            <>
              {group.rows.map((row) => {
                const rowId = `${id}-${group.id}-${row.entry.id}`
                const kind = row.state === 'ok' ? 'ok' : row.state
                const costColor =
                  row.state === 'overBudget'
                    ? colors.danger700
                    : row.isIsland
                      ? colors.secondary600
                      : colors.neutral600
                const isDisabled = row.state === 'notAllowed'
                const island = islandOf(row.entry)
                // An island shows what it loads once used; the page's own weight is the budget's.
                const costText = (item: PaletteRow) => {
                  if (!island) return t('builder.palette.cost', { kb: item.costKb })
                  const weight = weightText(island.loadKb)
                  return t('builder.palette.costIsland', {
                    weight: t(`builder.island.${weight.unit}`, { value: weight.value }),
                  })
                }
                return (
                  <Item
                    key={row.entry.id}
                    $isDragging={props.draggingId === row.entry.id}
                    draggable={!isDisabled && !props.isReadOnly}
                    onDragStart={(event) => {
                      event.dataTransfer.setData('application/x-micelio-block', row.entry.id)
                      event.dataTransfer.effectAllowed = 'copy'
                      setGhost(event.dataTransfer, row.name, costText(row), {
                        card: colors.neutral0,
                        text: colors.neutral800,
                        muted: colors.neutral600,
                        accent: colors.primary600,
                        tint: colors.primary100,
                      })
                      props.onDragStart(row)
                    }}
                    onDragEnd={props.onDragEnd}
                  >
                    <RowButton
                      type="button"
                      $state={row.state}
                      aria-disabled={isDisabled || props.isReadOnly}
                      aria-describedby={row.state === 'ok' ? undefined : `${rowId}-note`}
                      data-block={row.entry.id}
                      data-palette-nav=""
                      onClick={() => {
                        if (!isDisabled && !props.isReadOnly) props.onInsert(row)
                      }}
                    >
                      {island ? (
                        <IslandBadge island={island} variant="box" />
                      ) : (
                        <IconBox $kind={kind}>
                          <BlockGlyph isIsland={false} />
                        </IconBox>
                      )}
                      <Name name={row.name} search={search} />
                      <Cost $color={costColor} $weight={row.state === 'overBudget' ? 600 : 400}>
                        {costText(row)}
                      </Cost>
                    </RowButton>
                    {row.state === 'notAllowed' ? (
                      <Note id={`${rowId}-note`}>
                        {t('builder.palette.notAllowed', { type: props.pageTypeName })}
                      </Note>
                    ) : null}
                    {row.state === 'overBudget' ? (
                      <Note id={`${rowId}-note`}>{t(note.id, note.values)}</Note>
                    ) : null}
                  </Item>
                )
              })}
            </>
          )
          if (!isCategory(group.id)) {
            return (
              <section key={group.id} aria-labelledby={`${id}-${group.id}`}>
                <GroupLabel id={`${id}-${group.id}`}>
                  {t(`builder.palette.group.${group.id}`)}
                </GroupLabel>
                <List>{rows}</List>
              </section>
            )
          }
          const category = group.id
          const isOpen = open.includes(category)
          return (
            <section key={group.id} aria-labelledby={`${id}-${group.id}`}>
              <h3 style={{ margin: 0 }}>
                <CategoryButton
                  type="button"
                  id={`${id}-${group.id}`}
                  aria-expanded={isOpen}
                  aria-controls={`${id}-${group.id}-rows`}
                  data-palette-nav=""
                  data-category={category}
                  onClick={() => toggle(category, !isOpen)}
                >
                  <span aria-hidden="true" style={{ display: 'inline-flex' }}>
                    {isOpen ? <DownIcon /> : <ChevronRightIcon />}
                  </span>
                  <span style={{ flexGrow: 1 }}>{t(`builder.palette.category.${category}`)}</span>{' '}
                  <Count>{group.rows.length}</Count>
                </CategoryButton>
              </h3>
              <CategoryList id={`${id}-${group.id}-rows`} hidden={!isOpen}>
                {rows}
              </CategoryList>
            </section>
          )
        })}
      <Foot>
        <p style={{ margin: '0 0 8px', fontSize: 12 }}>
          {t('builder.palette.help.before')} <kbd>{t('builder.palette.help.key')}</kbd>{' '}
          {t('builder.palette.help.after')}
        </p>
        <div>
          <kbd>⌥↑</kbd> <kbd>⌥↓</kbd> {t('builder.palette.keys.move')}
        </div>
        <div>
          {/* `/` is a key of the builder's keyboard, which a page without the sheet lacks. */}
          {props.onShowShortcuts ? (
            <>
              <kbd>/</kbd> {t('builder.palette.keys.search')} ·{' '}
            </>
          ) : null}
          <kbd>→</kbd> {t('builder.palette.keys.open')} · <kbd>←</kbd>{' '}
          {t('builder.palette.keys.close')}
        </div>
        {props.onShowShortcuts ? (
          <ShortcutsLink type="button" onClick={props.onShowShortcuts}>
            {t('builder.palette.shortcuts')}
          </ShortcutsLink>
        ) : null}
      </Foot>
    </Aside>
  )
}

const visuallyHidden = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
} as const
