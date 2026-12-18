import { useEffect, useRef, useState } from 'react'
import { useTheme } from 'styled-components'

import { knownPage, usePages, type PagesScope } from '../../hooks/usePages'
import { useMessages } from '../../messages'
import { matchesPattern, pagePathOf } from '../../utils/builder/parts'
import { Segment } from './controls'
import { Input, labelStyle } from './fieldStyle'
import { SearchSelect, useSearchState } from './SearchSelect'
import type { PageOption } from '../../../../server/src/types/entries'

type Mode = 'page' | 'address'

const NO_PAGES: PagesScope = { site: '', locale: null }

/**
 * The `url` of a link (#401): **Page**, a select of the pages of the page's site and locale that
 * writes the page's path, or **Address**, the text of the `url`, checked against the part's
 * pattern. The value stays a string (`contract/block-parts.ts`): a path keeps working after a slug
 * change through the redirect a publish writes.
 *
 * @remarks
 * A stored `url` that is the path of a page opens on **Page**, any other on **Address**, and an
 * empty one on **Page**. Without `pages` (the template editor, which belongs to no site) only
 * **Address** is offered. An address that does not match the pattern is not written: the field
 * says so and the last valid one is kept.
 */
export function LinkAddress(props: {
  id: string
  url: string
  pattern: string | undefined
  isRequired: boolean
  isMissing: boolean
  pages: PagesScope | undefined
  isReadOnly: boolean
  onChange: (url: string, isTyping: boolean) => void
}) {
  const { t } = useMessages()
  const { colors } = useTheme()
  const { id, pages } = props
  const path = pagePathOf(props.url)
  const [mode, setMode] = useState<Mode | undefined>(() =>
    !pages ? 'address' : props.url === '' ? 'page' : path ? undefined : 'address'
  )
  // Whether the stored path names a page of the site: read once, before the field opens.
  const lookup = usePages(pages ?? NO_PAGES, path?.slice(1) ?? '', mode === undefined)
  useEffect(() => {
    if (mode !== undefined || lookup.kind === 'idle' || lookup.kind === 'loading') return
    const isPage = lookup.kind === 'ready' && lookup.answer.data.some((page) => page.path === path)
    setMode(isPage ? 'page' : 'address')
  }, [lookup, mode, path])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span id={`${id}-to`} style={labelStyle(colors.neutral800)}>
        {t('builder.link.to')}
        {props.isRequired ? <span aria-hidden="true"> *</span> : null}
      </span>
      {pages ? (
        <div role="group" aria-labelledby={`${id}-to`} style={{ display: 'flex' }}>
          {(['page', 'address'] as const).map((each) => (
            <Segment
              key={each}
              type="button"
              $isPressed={mode === each}
              aria-pressed={mode === each}
              disabled={props.isReadOnly || mode === undefined}
              onClick={() => setMode(each)}
            >
              {t(`builder.link.${each}`)}
            </Segment>
          ))}
        </div>
      ) : null}
      {mode === 'page' && pages ? (
        <PageSelect {...props} pages={pages} />
      ) : mode === 'address' ? (
        <AddressInput {...props} />
      ) : null}
      {props.isMissing ? (
        <span style={{ fontSize: 12, color: colors.danger700 }}>{t('builder.panel.required')}</span>
      ) : null}
    </div>
  )
}

function PageSelect(props: {
  id: string
  url: string
  pages: PagesScope
  isReadOnly: boolean
  onChange: (url: string, isTyping: boolean) => void
}) {
  const { t } = useMessages()
  const { colors } = useTheme()
  const search = useSearchState()
  const listing = usePages(props.pages, search.isOpen ? search.query : '', true)
  const answer =
    listing.kind === 'ready'
      ? listing.answer
      : listing.kind === 'loading'
        ? listing.previous
        : undefined
  const current = props.url
    ? (knownPage(props.pages, props.url) ?? answer?.data.find((page) => page.path === props.url))
    : undefined
  const textOf = (page: PageOption) =>
    page.status
      ? t('builder.link.option', {
          path: page.path,
          label: page.label,
          status: t(`builder.relation.status.${page.status}`),
        })
      : t('builder.link.optionPlain', { path: page.path, label: page.label })
  const hint = `${props.id}-page-hint`
  return (
    <>
      <SearchSelect
        id={`${props.id}-page`}
        label={t('builder.link.page')}
        state={search}
        options={answer?.data ?? []}
        keyOf={(page) => page.path}
        textOf={textOf}
        currentKey={props.url}
        currentText={current ? textOf(current) : props.url}
        note={
          listing.kind === 'error'
            ? t('builder.link.error')
            : listing.kind === 'loading' && !listing.previous
              ? t('builder.link.loading')
              : answer && answer.data.length === 0
                ? t('builder.link.noResults')
                : undefined
        }
        placeholder={t('builder.link.placeholder')}
        isReadOnly={props.isReadOnly}
        describedBy={hint}
        onChoose={(page) => {
          if (page.path !== props.url) props.onChange(page.path, false)
        }}
      />
      <span id={hint} style={{ fontSize: 12, color: colors.neutral600 }}>
        {t('builder.link.hint')}
      </span>
    </>
  )
}

function AddressInput(props: {
  id: string
  url: string
  pattern: string | undefined
  isRequired: boolean
  isMissing: boolean
  isReadOnly: boolean
  onChange: (url: string, isTyping: boolean) => void
}) {
  const { t } = useMessages()
  const { colors } = useTheme()
  const [text, setText] = useState(props.url)
  // The value written last: a change from elsewhere (an undo, a page chosen) replaces the text.
  const written = useRef(props.url)
  useEffect(() => {
    if (props.url !== written.current) {
      written.current = props.url
      setText(props.url)
    }
  }, [props.url])
  const isInvalid = text !== '' && !matchesPattern(text, props.pattern)
  const id = `${props.id}-address`
  return (
    <>
      <label htmlFor={id} style={labelStyle(colors.neutral800)}>
        {t('builder.link.address')}
      </label>
      <Input
        id={id}
        value={text}
        readOnly={props.isReadOnly}
        required={props.isRequired}
        inputMode="url"
        autoComplete="off"
        aria-invalid={isInvalid || props.isMissing}
        aria-describedby={`${id}-hint`}
        placeholder={t('builder.link.addressHint')}
        onChange={(event) => {
          const next = event.target.value
          setText(next)
          if (next === '' || matchesPattern(next, props.pattern)) {
            written.current = next
            props.onChange(next, true)
          }
        }}
      />
      <span
        id={`${id}-hint`}
        style={{ fontSize: 12, color: isInvalid ? colors.danger700 : colors.neutral600 }}
      >
        {t(isInvalid ? 'builder.link.invalid' : 'builder.link.addressHint')}
      </span>
    </>
  )
}
