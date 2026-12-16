// What the Markdown toolbar of a `richtext` field does to its text (#208).

/** A button of the toolbar. */
export type MarkdownAction = 'bold' | 'italic' | 'link' | 'heading2' | 'heading3' | 'code'

/** The actions of a field of the block itself, in the order of the toolbar. */
export const BLOCK_ACTIONS: readonly MarkdownAction[] = [
  'bold',
  'italic',
  'link',
  'heading2',
  'heading3',
  'code',
]

/** The actions of a field of an item: no headings and no code (the block owns its hierarchy). */
export const ITEM_ACTIONS: readonly MarkdownAction[] = ['bold', 'italic', 'link']

/** A text and its selection, as a `<textarea>` holds them. */
export interface TextSelection {
  value: string
  start: number
  end: number
}

/** The address a link may take: `https://…`, `mailto:…` or `/…` (#208). */
const LINK_ADDRESS = /^(https:\/\/\S+|mailto:\S+|\/\S*)$/

const MARKERS: Record<'bold' | 'italic' | 'code', string> = {
  bold: '**',
  italic: '_',
  code: '`',
}

const HEADINGS: Record<'heading2' | 'heading3', string> = { heading2: '## ', heading3: '### ' }

/** Whether `address` may be the address of a link of the toolbar. */
export function isLinkAddress(address: string): boolean {
  return LINK_ADDRESS.test(address.trim())
}

/**
 * The text after a button of the toolbar, and what it selects.
 *
 * @remarks
 * Bold, italic, code and a link wrap the selection and keep it selected; with no selection they
 * insert the markers with the caret between them. A heading puts its `## ` or `### ` before each
 * line the selection touches, in place of a heading marker the line has.
 *
 * @param address - The address of a link; required by `link`, read by nothing else.
 */
export function applyMarkdown(
  text: TextSelection,
  action: MarkdownAction,
  address = ''
): TextSelection {
  const start = Math.min(text.start, text.end)
  const end = Math.max(text.start, text.end)
  const before = text.value.slice(0, start)
  const selected = text.value.slice(start, end)
  const after = text.value.slice(end)
  switch (action) {
    case 'bold':
    case 'italic':
    case 'code': {
      const marker = MARKERS[action]
      return {
        value: `${before}${marker}${selected}${marker}${after}`,
        start: start + marker.length,
        end: end + marker.length,
      }
    }
    case 'link':
      return {
        value: `${before}[${selected}](${address.trim()})${after}`,
        start: start + 1,
        end: end + 1,
      }
    case 'heading2':
    case 'heading3': {
      const lineStart = text.value.lastIndexOf('\n', start - 1) + 1
      const nextBreak = text.value.indexOf('\n', end)
      const lineEnd = nextBreak === -1 ? text.value.length : nextBreak
      const lines = text.value
        .slice(lineStart, lineEnd)
        .split('\n')
        .map((line) => `${HEADINGS[action]}${line.replace(/^#{1,6} /, '')}`)
        .join('\n')
      const value = `${text.value.slice(0, lineStart)}${lines}${text.value.slice(lineEnd)}`
      const moved = value.length - text.value.length
      return { value, start: lineStart, end: lineEnd + moved }
    }
  }
}
