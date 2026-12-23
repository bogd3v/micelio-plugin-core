import { Typography } from '@strapi/design-system'
import { useId } from 'react'
import styled, { useTheme } from 'styled-components'

import { useMessages } from '../../messages'
import { itemsOf, missingRequired, type BlockFields } from '../../utils/builder/fields'
import type { LinkWarning, PartFields } from '../../utils/builder/parts'
import type { PartChange } from '../../hooks/useBuilderEdits'
import type { BuilderBlock } from '../../utils/builder/model'
import { alternativeMark, type IslandInfo } from '../../utils/builder/islands'
import { Segment, Tool } from './controls'
import { fieldLabel, labelStyle } from './fieldStyle'
import { MediaInputs } from './MediaInputs'
import { ChevronRightIcon, DownIcon, DuplicateIcon, TrashIcon, UpIcon } from './icons'
import { IconInputs } from './IconInputs'
import { PartInputs } from './PartInputs'
import { RelationInputs } from './RelationInputs'
import { IslandBadge } from './IslandBadge'
import { IslandCost } from './IslandCost'
import { RunHere } from './RunHere'
import { TextInputs } from './TextInputs'
import type { RunPhase } from '../../utils/builder/run'
import { withoutUndefined } from '../../../../server/src/utils/without-undefined'

const Aside = styled.aside`
  flex: 0 1 320px;
  min-width: 260px;
  background: ${({ theme }) => theme.colors.neutral0};
  border-left: 1px solid ${({ theme }) => theme.colors.neutral150};
  display: flex;
  flex-direction: column;
`

const Head = styled.div`
  padding: 16px 20px;
  border-bottom: 1px solid ${({ theme }) => theme.colors.neutral150};
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`

const Body = styled.div`
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
`

const Heading = styled.h3`
  margin: 8px 0 0;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: ${({ theme }) => theme.colors.neutral600};
`

const ItemRow = styled.button`
  all: unset;
  box-sizing: border-box;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  font-size: 13px;
  border: 1px solid ${({ theme }) => theme.colors.neutral200};
  border-radius: 4px;
  cursor: pointer;
  &:hover {
    background: ${({ theme }) => theme.colors.neutral100};
  }
  &:focus-visible {
    outline: 2px solid ${({ theme }) => theme.colors.primary600};
    outline-offset: 1px;
  }
`

const AddItem = styled.button`
  all: unset;
  box-sizing: border-box;
  width: 100%;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px dashed ${({ theme }) => theme.colors.primary600};
  border-radius: 4px;
  background: ${({ theme }) => theme.colors.neutral100};
  color: ${({ theme }) => theme.colors.primary600};
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  &:focus-visible {
    outline: 2px solid ${({ theme }) => theme.colors.primary600};
    outline-offset: 1px;
  }
`

interface BlockPanelProps {
  block: BuilderBlock
  name: string
  position: number
  total: number
  /** The sorted attributes of the block's component. */
  fields: BlockFields
  /** The fields of the item component, by the field that holds the items. */
  itemFields: Record<string, BlockFields>
  /** The fields of each part of the block and its items (a link, a badge), by component UID. */
  partFields: Record<string, PartFields>
  /** The `linkToDraft` warnings of the last dry run of send to review on this block. */
  linkWarnings?: readonly LinkWarning[]
  /** The item selected, as the field that holds it and its position, or `undefined` for the block. */
  item: { field: string; index: number } | undefined
  /** What the block adds to the page; `undefined` for a block the site's catalogue no longer lists. */
  cost: { kb: number; isIsland: boolean } | undefined
  /** The island the block renders: its badge, what it costs the visitor and its static alternative. */
  island?: IslandInfo
  /** The sample texts of the page's template not replaced yet: greyed in the fields. */
  samples?: ReadonlySet<string>
  /** The page's template fixed the block: it can be edited but not moved or removed. */
  isFixed?: boolean
  /** The slug of the page's site: the icon picker shows the glyphs that site resolves. */
  site?: string
  /**
   * The page's site, by `documentId`, and its locale: the relation selects list that site's entries
   * in that locale, and a link's page select its pages. Without it (the template editor) the panel
   * shows no relation, and a link takes an address only.
   */
  related?: { site: string; locale: string | null }
  /**
   * The run of a Playground block in the preview: where it stands, and how to start one. A page
   * with no frame (the template editor) passes `canRun: false`.
   */
  run: { phase: RunPhase | undefined; canRun: boolean; onRun: () => void }
  isReadOnly: boolean
  onSetFields: (values: Record<string, unknown>, isStep?: boolean, part?: PartChange) => void
  onSetItem: (
    field: string,
    index: number,
    values: Record<string, unknown>,
    isStep?: boolean,
    part?: PartChange
  ) => void
  onAddItem: (field: string) => void
  onSelectItem: (item: { field: string; index: number } | undefined) => void
  onMove: (step: -1 | 1) => void
  onDuplicate: () => void
  onRemove: () => void
}

/**
 * The panel of the selected block (the Builder artboard): its presentation options from the
 * vocabulary, its text fields, its items one level down, and what it adds to the page.
 *
 * @remarks
 * It edits what the host's component stores and nothing it cannot show as text (a `richtext` with
 * its Markdown toolbar, `MarkdownInput`), as a choice, as files (`MediaInputs`), as an icon
 * (`IconInputs`, the picker), as an entry of the page's site (`RelationInputs`) or as a part, a
 * single component such as a link (`PartInputs`). A required
 * field that is empty is marked, and the save still goes through (a draft may be incomplete;
 * review and publish check).
 */
export function BlockPanel(props: BlockPanelProps) {
  const { colors } = useTheme()
  const { t } = useMessages()
  const id = useId()
  const { block, fields, item } = props
  const itemList = item ? itemsOf(block.fields, item.field) : []
  const current = item ? itemList[item.index] : undefined
  const currentFields = item ? props.itemFields[item.field] : undefined
  const itemComponent = fields.items.find(({ name }) => name === item?.field)?.component ?? ''
  const missing = missingRequired(
    item && currentFields ? currentFields : fields,
    current ?? block.fields
  )
  return (
    <Aside aria-label={t('builder.panel.label')} data-shortcut-region="panel" tabIndex={-1}>
      <Head>
        <div style={{ minWidth: 0 }}>
          <Typography variant="delta" tag="h2" fontWeight="bold">
            {props.name}
          </Typography>
          <div style={{ fontSize: 11, color: colors.neutral600 }}>
            <code>{block.component}</code> ·{' '}
            {t('builder.panel.position', { position: props.position + 1, total: props.total })}
          </div>
          {props.isFixed ? (
            <div style={{ marginTop: 6, fontSize: 12, color: colors.neutral600 }}>
              {t('builder.panel.fixed')}
            </div>
          ) : null}
          {props.island ? (
            <div style={{ marginTop: 6 }}>
              <IslandBadge island={props.island} variant="chip" />
            </div>
          ) : null}
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          <Tool
            type="button"
            aria-label={t('builder.panel.up')}
            aria-keyshortcuts="Alt+ArrowUp"
            disabled={props.isReadOnly || props.isFixed === true || props.position === 0}
            onClick={() => props.onMove(-1)}
          >
            <UpIcon />
          </Tool>
          <Tool
            type="button"
            aria-label={t('builder.panel.down')}
            aria-keyshortcuts="Alt+ArrowDown"
            disabled={
              props.isReadOnly || props.isFixed === true || props.position === props.total - 1
            }
            onClick={() => props.onMove(1)}
          >
            <DownIcon />
          </Tool>
          <Tool
            type="button"
            aria-label={t('builder.panel.duplicate')}
            aria-keyshortcuts="Control+D Meta+D"
            // A copy of a block the site no longer lists would be refused as an addition.
            disabled={props.isReadOnly || props.cost === undefined}
            onClick={props.onDuplicate}
          >
            <DuplicateIcon />
          </Tool>
          <Tool
            type="button"
            $isDanger
            aria-label={t('builder.panel.remove')}
            aria-keyshortcuts="Control+Backspace Meta+Backspace"
            disabled={props.isReadOnly || props.isFixed === true}
            onClick={props.onRemove}
          >
            <TrashIcon />
          </Tool>
        </div>
      </Head>
      <Body>
        {item ? (
          <nav aria-label={t('builder.panel.breadcrumb')} style={{ fontSize: 13 }}>
            <button
              type="button"
              onClick={() => props.onSelectItem(undefined)}
              style={{
                all: 'unset',
                cursor: 'pointer',
                color: colors.primary600,
                textDecoration: 'underline',
              }}
            >
              {props.name}
            </button>{' '}
            › <span aria-current="page">{t('builder.panel.item', { number: item.index + 1 })}</span>
            <div style={{ fontSize: 11, color: colors.neutral600 }}>
              <code>{itemComponent}</code> · {t('builder.panel.escUp')}
            </div>
          </nav>
        ) : null}
        {item && currentFields ? (
          <>
            <TextInputs
              component={itemComponent}
              fields={currentFields.text}
              values={current ?? {}}
              idPrefix={`${id}-item`}
              isReadOnly={props.isReadOnly}
              missing={missing}
              isItem
              {...withoutUndefined({ samples: props.samples })}
              onChange={(name, value) => props.onSetItem(item.field, item.index, { [name]: value })}
            />
            <MediaInputs
              fields={currentFields.media ?? []}
              values={current ?? {}}
              idPrefix={`${id}-item`}
              isReadOnly={props.isReadOnly}
              missing={missing}
              {...withoutUndefined({ alternative: props.island?.alternative })}
              onChange={(name, value, isStep) =>
                props.onSetItem(item.field, item.index, { [name]: value }, isStep)
              }
            />
            <IconInputs
              fields={currentFields.icons ?? []}
              values={current ?? {}}
              idPrefix={`${id}-item`}
              isReadOnly={props.isReadOnly}
              {...withoutUndefined({ site: props.site })}
              missing={missing}
              onChange={(name, value) => props.onSetItem(item.field, item.index, { [name]: value })}
            />
            {props.related && currentFields.relations ? (
              <RelationInputs
                fields={currentFields.relations}
                values={current ?? {}}
                scope={{
                  ...props.related,
                  component: itemComponent,
                  id: typeof current?.id === 'number' ? current.id : undefined,
                }}
                idPrefix={`${id}-item`}
                isReadOnly={props.isReadOnly}
                onChange={(name, value) =>
                  props.onSetItem(item.field, item.index, { [name]: value })
                }
              />
            ) : null}
            <PartInputs
              parts={currentFields.parts ?? []}
              partFields={props.partFields}
              values={current ?? {}}
              scopeKey={`${block.key}|${item.field}|${item.index}`}
              idPrefix={`${id}-item`}
              at={`${item.field}[${item.index}].`}
              isReadOnly={props.isReadOnly}
              {...withoutUndefined({ site: props.site, pages: props.related })}
              warnings={props.linkWarnings ?? []}
              onChange={(name, value, change) =>
                props.onSetItem(item.field, item.index, { [name]: value }, true, change)
              }
            />
          </>
        ) : (
          <>
            {props.island ? <IslandCost island={props.island} name={props.name} /> : null}
            {fields.options.length > 0 ? (
              <>
                <Heading>{t('builder.panel.presentation')}</Heading>
                {fields.options.map((option) => (
                  <div
                    key={option.name}
                    role="group"
                    aria-labelledby={`${id}-${option.name}`}
                    style={{ display: 'flex', flexDirection: 'column', gap: 4 }}
                  >
                    <span id={`${id}-${option.name}`} style={labelStyle(colors.neutral800)}>
                      {fieldLabel(option.name, t)}
                    </span>
                    <div style={{ display: 'flex' }} data-option-control>
                      {option.values.map((value) => (
                        <Segment
                          key={value}
                          type="button"
                          $isPressed={block.fields[option.name] === value}
                          aria-pressed={block.fields[option.name] === value}
                          disabled={props.isReadOnly}
                          onClick={() => props.onSetFields({ [option.name]: value })}
                        >
                          {value}
                        </Segment>
                      ))}
                    </div>
                  </div>
                ))}
                <Typography variant="pi" textColor="neutral600" tag="p">
                  {t('builder.panel.optionsNote')}
                </Typography>
              </>
            ) : null}
            {fields.text.length > 0 ||
            fields.items.length > 0 ||
            fields.media ||
            fields.icons ||
            fields.parts ||
            (props.related && fields.relations) ? (
              <Heading>{t('builder.panel.content')}</Heading>
            ) : null}
            <TextInputs
              component={block.component}
              fields={fields.text}
              values={block.fields}
              idPrefix={`${id}-field`}
              isReadOnly={props.isReadOnly}
              missing={missing}
              {...withoutUndefined({
                alternative: props.island?.alternative,
                samples: props.samples,
              })}
              onChange={(name, value) => props.onSetFields({ [name]: value })}
            />
            {props.island?.kind === 'runtime' ? (
              <RunHere {...props.run} isReadOnly={props.isReadOnly} />
            ) : null}
            <MediaInputs
              fields={fields.media ?? []}
              values={block.fields}
              idPrefix={`${id}-field`}
              isReadOnly={props.isReadOnly}
              missing={missing}
              {...withoutUndefined({ alternative: props.island?.alternative })}
              onChange={(name, value, isStep) => props.onSetFields({ [name]: value }, isStep)}
            />
            <IconInputs
              fields={fields.icons ?? []}
              values={block.fields}
              idPrefix={`${id}-field`}
              isReadOnly={props.isReadOnly}
              {...withoutUndefined({ site: props.site })}
              missing={missing}
              onChange={(name, value) => props.onSetFields({ [name]: value })}
            />
            {props.related && fields.relations ? (
              <RelationInputs
                fields={fields.relations}
                values={block.fields}
                scope={{ ...props.related, component: block.component, id: block.id }}
                idPrefix={`${id}-field`}
                isReadOnly={props.isReadOnly}
                onChange={(name, value) => props.onSetFields({ [name]: value })}
              />
            ) : null}
            <PartInputs
              parts={fields.parts ?? []}
              partFields={props.partFields}
              values={block.fields}
              scopeKey={block.key}
              idPrefix={`${id}-field`}
              at=""
              isReadOnly={props.isReadOnly}
              {...withoutUndefined({ site: props.site, pages: props.related })}
              warnings={props.linkWarnings ?? []}
              onChange={(name, value, change) => props.onSetFields({ [name]: value }, true, change)}
            />
            {fields.items.map((group) => {
              const list = itemsOf(block.fields, group.name)
              // A list can be an island's static alternative too (a gallery's `items`).
              const mark = alternativeMark(props.island, group.name, block.fields, missing)
              return (
                <div key={group.name} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <span style={labelStyle(colors.neutral800)}>
                    {fieldLabel(group.name, t)} ({list.length})
                    {group.required || mark.isAlternative ? (
                      <span aria-hidden="true"> *</span>
                    ) : null}
                  </span>
                  {mark.isRequiredToSave ? (
                    <span style={{ fontSize: 12, color: colors.danger700 }}>
                      {t('builder.panel.required')}
                    </span>
                  ) : null}
                  {mark.isMissing ? (
                    <span
                      data-testid="alternative-missing"
                      style={{ fontSize: 12, color: colors.danger700 }}
                    >
                      {t('builder.island.alternativeRequired')}
                    </span>
                  ) : null}
                  {list.map((_, index) => (
                    <ItemRow
                      key={index}
                      type="button"
                      onClick={() => props.onSelectItem({ field: group.name, index })}
                    >
                      <span>{t('builder.panel.item', { number: index + 1 })}</span>
                      <ChevronRightIcon />
                    </ItemRow>
                  ))}
                  {props.isReadOnly ? null : (
                    <AddItem type="button" onClick={() => props.onAddItem(group.name)}>
                      {t('builder.panel.addItem')}
                    </AddItem>
                  )}
                </div>
              )
            })}
          </>
        )}
        <Heading style={{ borderTop: `1px solid ${colors.neutral150}`, paddingTop: 12 }}>
          {t('builder.panel.thisBlock')}
        </Heading>
        {props.cost ? (
          <dl
            style={{
              margin: 0,
              display: 'grid',
              gridTemplateColumns: 'auto 1fr',
              gap: '4px 12px',
              fontSize: 13,
            }}
          >
            <dt style={{ color: colors.neutral600 }}>{t('builder.panel.cost')}</dt>
            <dd style={{ margin: 0 }}>
              {t(props.cost.isIsland ? 'builder.panel.costIsland' : 'builder.panel.costStatic', {
                kb: props.cost.kb,
              })}
            </dd>
          </dl>
        ) : (
          <Typography variant="pi" textColor="neutral600" tag="p">
            {t('builder.panel.unlisted')}
          </Typography>
        )}
      </Body>
    </Aside>
  )
}
