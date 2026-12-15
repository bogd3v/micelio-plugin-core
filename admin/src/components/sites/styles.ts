import { Flex, Tr } from '@strapi/design-system'
import styled, { css, type DefaultTheme } from 'styled-components'

/** The text input of the site form and of the search box. */
export const Input = styled.input<{ $isMono?: boolean }>`
  box-sizing: border-box;
  width: 100%;
  height: 40px;
  padding: 0 ${({ theme }) => theme.spaces[4]};
  font: inherit;
  font-size: ${({ theme }) => theme.fontSizes[2]};
  font-family: ${({ $isMono }) => ($isMono ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : 'inherit')};
  color: ${({ theme }) => theme.colors.neutral800};
  background: ${({ theme }) => theme.colors.neutral0};
  border: 1px solid ${({ theme }) => theme.colors.neutral200};
  border-radius: ${({ theme }) => theme.borderRadius};

  &:read-only,
  &:disabled {
    color: ${({ theme }) => theme.colors.neutral600};
    background: ${({ theme }) => theme.colors.neutral100};
  }
`

/** The select of the site form. */
export const Select = styled.select`
  box-sizing: border-box;
  width: 100%;
  height: 40px;
  padding: 0 ${({ theme }) => theme.spaces[3]};
  font: inherit;
  font-size: ${({ theme }) => theme.fontSizes[2]};
  color: ${({ theme }) => theme.colors.neutral800};
  background: ${({ theme }) => theme.colors.neutral0};
  border: 1px solid ${({ theme }) => theme.colors.neutral200};
  border-radius: ${({ theme }) => theme.borderRadius};

  &:disabled {
    color: ${({ theme }) => theme.colors.neutral600};
    background: ${({ theme }) => theme.colors.neutral100};
  }
`

/** The header of a site's card, with a rule under it. */
export const CardHeader = styled(Flex)`
  border-bottom: 1px solid ${({ theme }: { theme: DefaultTheme }) => theme.colors.neutral150};
`

/** A value in the monospace stack, such as a slug. */
export const Mono = styled.span`
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: ${({ theme }) => theme.fontSizes[1]};
`

/** The grid of the fields of the site form. */
export const Fields = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
  gap: ${({ theme }) => theme.spaces[6]};
`

/* The Design System's table insets its rows by 24px; the artboard's run to the card's edges, with the
   first and the last cell keeping the 24px. */
const tableEdges = css`
  && td:first-of-type,
  && th:first-of-type {
    padding-left: ${({ theme }) => theme.spaces[6]};
  }

  && td:last-of-type,
  && th:last-of-type {
    padding-right: ${({ theme }) => theme.spaces[6]};
  }
`

/** A row of the table of sites, highlighted while it is the selected site. */
export const Row = styled(Tr)<{ $isSelected: boolean }>`
  background: ${({ $isSelected, theme }) => ($isSelected ? theme.colors.primary100 : 'transparent')};
  ${tableEdges}
`

/** The table's head row. */
export const HeadRow = styled(Tr)`
  background: ${({ theme }: { theme: DefaultTheme }) => theme.colors.neutral100};
  ${tableEdges}

  && th {
    height: 4.2rem;
  }

  && th:last-of-type > * {
    justify-content: flex-end;
  }
`
