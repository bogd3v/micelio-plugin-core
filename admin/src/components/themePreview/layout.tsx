import styled from 'styled-components'

import { Bar } from '../customize/customizerLayout'

/** The views of the theme preview: both frames, the candidate's alone, or both at a phone's width. */
export type PreviewView = 'compare' | 'candidate' | 'phone'

/** The views in the order the View group lists them. */
export const PREVIEW_VIEWS: PreviewView[] = ['compare', 'candidate', 'phone']

/** The widest each frame lays the page out at, in pixels; a frame never grows past its column. */
export const DESKTOP_FRAME_PX = 1280

/** The width of each frame the Phone view shows, in pixels. */
export const PHONE_FRAME_PX = 390

/**
 * The theme preview's top bar (the artboard's): the customizer's, with a `neutral200` border. The
 * title takes what the controls leave, so the bar is one row at 1280 px.
 */
export const TopBar = styled(Bar)`
  border-bottom-color: ${({ theme }) => theme.colors.neutral200};
`

/** The title and subtitle of the top bar: it shrinks before the controls wrap. */
export const TitleBlock = styled.div`
  flex: 1 1 16rem;
  min-width: 0;
  display: flex;
  flex-direction: column;
`

/** The controls on the right of the top bar. */
export const Controls = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-left: auto;
`

/** The Page select, as the artboard draws it. */
export const PageSelect = styled.select`
  box-sizing: border-box;
  height: 38px;
  max-width: 24rem;
  padding: 0 12px;
  border-radius: 4px;
  border: 1px solid ${({ theme }) => theme.colors.neutral200};
  background: ${({ theme }) => theme.colors.neutral0};
  color: ${({ theme }) => theme.colors.neutral800};
  font-size: 13px;
`

/** The View group: three buttons joined in one bordered box. */
export const ViewGroup = styled.div`
  display: inline-flex;
  border: 1px solid ${({ theme }) => theme.colors.neutral200};
  border-radius: 4px;
  overflow: hidden;
  background: ${({ theme }) => theme.colors.neutral0};
`

/** One button of the View group; the pressed one in the primary colour. */
export const ViewButton = styled.button`
  height: 38px;
  padding: 0 12px;
  border: 0;
  background: ${({ theme }) => theme.colors.neutral0};
  color: ${({ theme }) => theme.colors.neutral800};
  font-size: 13px;
  cursor: pointer;
  & + & {
    border-left: 1px solid ${({ theme }) => theme.colors.neutral200};
  }
  &[aria-pressed='true'] {
    background: ${({ theme }) => theme.colors.primary100};
    color: ${({ theme }) => theme.colors.primary600};
    font-weight: 600;
  }
  &:focus-visible {
    outline: 2px solid ${({ theme }) => theme.colors.primary600};
    outline-offset: -2px;
  }
`

/** What the page says under the top bar (the notices of #59); nothing when it says nothing. */
export const Notices = styled.div`
  padding: 12px 24px 0;
  &:empty {
    display: none;
  }
`

/** The comparison and the side column, side by side where they fit. */
export const Body = styled.div`
  flex-grow: 1;
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
`

/** The grey band of the frames: two equal columns, or one for the candidate alone. */
export const Band = styled.section<{ $columns: 1 | 2 }>`
  flex: 999 1 560px;
  min-width: 0;
  box-sizing: border-box;
  padding: 20px 24px;
  background: ${({ theme }) => theme.colors.neutral150};
  display: grid;
  grid-template-columns: repeat(${({ $columns }) => $columns}, minmax(0, 1fr));
  gap: 16px;
  align-content: start;
`

/** One column of the band: its label row over its frame. A hidden one keeps its frame loaded. */
export const Column = styled.section`
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  &[hidden] {
    display: none;
  }
`

/**
 * The box of a frame: 6 px radius and a shadow, the candidate's outlined in the primary colour, at
 * most `$width` wide and centred in its column. Its height fills the window under the top bar, never
 * under 560 px.
 */
export const FrameBox = styled.div<{ $isCandidate?: boolean; $width: number }>`
  position: relative;
  box-sizing: border-box;
  width: min(${({ $width }) => $width}px, 100%);
  margin-inline: auto;
  height: max(560px, calc(100vh - 140px));
  border-radius: 6px;
  box-shadow: 0 2px 12px rgba(33, 33, 52, 0.18);
  overflow: hidden;
  outline: ${({ $isCandidate, theme }) =>
    $isCandidate ? `2px solid ${theme.colors.primary600}` : 'none'};
  outline-offset: 2px;
`

/** The side column, "What changes": 320 px, white, with a border on its left. */
export const Side = styled.aside`
  flex: 0 1 320px;
  min-width: 0;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 20px;
  background: ${({ theme }) => theme.colors.neutral0};
  border-left: 1px solid ${({ theme }) => theme.colors.neutral200};
`

/** A group of the side column: its heading over its content. */
export const SideGroup = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`

/** A heading of the side column: 12 px, in capitals, `neutral600`. */
export const SideHeading = styled.h2`
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.5;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: ${({ theme }) => theme.colors.neutral600};
`

/** The list of "If you activate". */
export const ChangeList = styled.ul`
  margin: 0;
  padding-left: 16px;
  list-style: disc;
  font-size: 13px;
  line-height: 1.5;
  color: ${({ theme }) => theme.colors.neutral800};
  display: flex;
  flex-direction: column;
  gap: 6px;
`

/** A small note of the side column. */
export const SideNote = styled.p`
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: ${({ theme }) => theme.colors.neutral600};
`

/** The closing note, at the bottom of the side column on `neutral100`. */
export const ClosingNote = styled.p`
  margin: auto 0 0 0;
  padding: 12px 14px;
  border-radius: 4px;
  background: ${({ theme }) => theme.colors.neutral100};
  font-size: 12px;
  line-height: 1.5;
  color: ${({ theme }) => theme.colors.neutral600};
`
