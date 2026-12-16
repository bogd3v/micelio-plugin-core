import { Button, Field, IconButton, Modal, TextInput } from '@strapi/design-system'
import { useLayoutEffect, useRef, useState, type ComponentProps, type FormEvent } from 'react'
import styled, { useTheme } from 'styled-components'

import { useMessages } from '../../messages'
import {
  applyMarkdown,
  BLOCK_ACTIONS,
  isLinkAddress,
  ITEM_ACTIONS,
  type MarkdownAction,
  type TextSelection,
} from '../../utils/builder/markdown'
import { Textarea } from './fieldStyle'
import { BoldIcon, CodeIcon, HeadingIcon, ItalicIcon, LinkIcon } from './icons'

const Frame = styled.div`
  border: 1px solid ${({ theme }) => theme.colors.neutral200};
  border-radius: 4px;
  background: ${({ theme }) => theme.colors.neutral0};
  &:has(textarea[aria-invalid='true']) {
    border-color: ${({ theme }) => theme.colors.danger600};
  }
  &:focus-within {
    border-color: ${({ theme }) => theme.colors.primary600};
  }
`

const Toolbar = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px 6px;
  border-bottom: 1px solid ${({ theme }) => theme.colors.neutral150};
`

const Kind = styled.span`
  margin-left: auto;
  font-size: 11px;
  color: ${({ theme }) => theme.colors.neutral600};
`

// The frame draws the border: the text area inside has none.
const Area = styled(Textarea)`
  border: 0;
  border-radius: 0 0 4px 4px;
  &:focus {
    outline: none;
  }
`

const ICONS: Record<MarkdownAction, () => JSX.Element> = {
  bold: BoldIcon,
  italic: ItalicIcon,
  link: LinkIcon,
  heading2: () => <HeadingIcon level={2} />,
  heading3: () => <HeadingIcon level={3} />,
  code: CodeIcon,
}

/**
 * A `richtext` field: the text area under a row of Markdown buttons, with "Markdown" at its right.
 *
 * @remarks
 * Bold, italic and a link on every field; the headings and code only on a field of the block
 * itself, never of an item (the block owns its hierarchy). A button changes the text the field
 * stores, which stays Markdown, as typing it by hand does (`applyMarkdown`).
 */
export function MarkdownInput(
  props: Omit<ComponentProps<typeof Area>, 'onChange' | 'value' | 'ref'> & {
    id: string
    value: string
    /** A field of an item: the hint says why headings and code are absent. */
    isItem: boolean
    onChange: (value: string) => void
  }
) {
  const { t } = useMessages()
  const { colors } = useTheme()
  const { isItem, onChange, ...area } = props
  const ref = useRef<HTMLTextAreaElement>(null)
  // The selection to restore once the new text is rendered.
  const [pending, setPending] = useState<{ start: number; end: number }>()
  // The selection a link wraps, kept while its dialog asks for the address.
  const [linking, setLinking] = useState<TextSelection>()
  const [address, setAddress] = useState('')
  const [isAddressInvalid, setIsAddressInvalid] = useState(false)
  const actions = isItem ? ITEM_ACTIONS : BLOCK_ACTIONS

  useLayoutEffect(() => {
    if (!pending || !ref.current) return
    ref.current.focus()
    ref.current.setSelectionRange(pending.start, pending.end)
    setPending(undefined)
  }, [pending])

  const selection = (): TextSelection => ({
    value: props.value,
    start: ref.current?.selectionStart ?? props.value.length,
    end: ref.current?.selectionEnd ?? props.value.length,
  })

  const apply = (text: TextSelection, action: MarkdownAction, link?: string) => {
    const next = applyMarkdown(text, action, link)
    onChange(next.value)
    setPending({ start: next.start, end: next.end })
  }

  const confirmLink = (event: FormEvent) => {
    event.preventDefault()
    if (!linking) return
    if (!isLinkAddress(address)) {
      setIsAddressInvalid(true)
      return
    }
    apply(linking, 'link', address)
    setLinking(undefined)
  }

  const hintId = `${props.id}-markdown-hint`
  return (
    <>
      <Frame>
        <Toolbar role="toolbar" aria-label={t('builder.markdown.toolbar')}>
          {actions.map((action) => {
            const Glyph = ICONS[action]
            return (
              <IconButton
                key={action}
                type="button"
                variant="ghost"
                size="S"
                label={t(`builder.markdown.${action}`)}
                disabled={props.readOnly === true}
                onClick={() => {
                  if (action !== 'link') {
                    apply(selection(), action)
                    return
                  }
                  setAddress('')
                  setIsAddressInvalid(false)
                  setLinking(selection())
                }}
              >
                <Glyph />
              </IconButton>
            )
          })}
          <Kind>{t('builder.markdown.kind')}</Kind>
        </Toolbar>
        <Area
          {...area}
          ref={ref}
          aria-describedby={
            [area['aria-describedby'], isItem ? hintId : undefined].filter(Boolean).join(' ') ||
            undefined
          }
          onChange={(event) => onChange(event.target.value)}
        />
      </Frame>
      {isItem ? (
        <span
          id={hintId}
          style={{ fontSize: 12, color: colors.neutral600 }}
          data-testid="markdown-item-hint"
        >
          {t('builder.markdown.itemHint')}
        </span>
      ) : null}
      {linking ? (
        <Modal.Root
          open
          onOpenChange={(isOpen: boolean) => (isOpen ? undefined : setLinking(undefined))}
        >
          <Modal.Content style={{ width: 'min(420px, 100vw)' }}>
            <form onSubmit={confirmLink}>
              <Modal.Header closeLabel={t('builder.markdown.linkCancel')}>
                <Modal.Title>{t('builder.markdown.linkTitle')}</Modal.Title>
              </Modal.Header>
              <Modal.Body>
                <Field.Root
                  name="address"
                  hint={t('builder.markdown.linkHint')}
                  {...(isAddressInvalid ? { error: t('builder.markdown.linkInvalid') } : {})}
                >
                  <Field.Label>{t('builder.markdown.linkAddress')}</Field.Label>
                  <TextInput
                    autoFocus
                    value={address}
                    placeholder="https://"
                    onChange={(event: { target: { value: string } }) => {
                      setAddress(event.target.value)
                      setIsAddressInvalid(false)
                    }}
                  />
                  <Field.Hint />
                  <Field.Error />
                </Field.Root>
              </Modal.Body>
              <Modal.Footer>
                <Modal.Close>
                  <Button type="button" variant="tertiary">
                    {t('builder.markdown.linkCancel')}
                  </Button>
                </Modal.Close>
                <Button type="submit">{t('builder.markdown.linkInsert')}</Button>
              </Modal.Footer>
            </form>
          </Modal.Content>
        </Modal.Root>
      ) : null}
    </>
  )
}
