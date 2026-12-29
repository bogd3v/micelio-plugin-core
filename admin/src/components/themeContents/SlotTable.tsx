import {
  Box,
  Flex,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
  Typography,
  VisuallyHidden,
} from '@strapi/design-system'
import styled from 'styled-components'

import type { ThemeDrawing } from '../../../../server/src/types/themes'
import { useMessages } from '../../messages'
import type { SlotRow } from '../../utils/themeContents'
import { ChipRow } from '../ThemeCard'

// The Design System's cells do not wrap, which would push the last column out of the card.
const Wrapping = styled.div`
  th,
  td {
    white-space: normal;
    padding-inline: ${({ theme }) => theme.spaces[2]};
  }
`

// A path of the package may be long.
const FileName = styled.code`
  overflow-wrap: break-word;
`

// A size never breaks between the number and its unit.
const Size = styled.span`
  white-space: nowrap;
`

const Frame = styled(Box)`
  width: 7.2rem;
  height: 4.4rem;
  display: flex;
  align-items: center;
  justify-content: center;
`

const Image = styled.img`
  max-width: 100%;
  max-height: 100%;
`

/** A package path without its `slots/` folder. */
const nameOf = (file: string) => file.replace(/^slots\//, '')

/** What the core does with a slot: of the theme's files by slot, of a component or of none. */
function useDescription() {
  const { t } = useMessages()
  return ({ slot, form }: SlotRow) =>
    t(`themes.contents.use.${form === 'component' || form === 'default' ? form : slot}`)
}

/**
 * The seven slots of a theme: the drawing, the form, the size and what the core does with each.
 *
 * @remarks
 * A drawing is the `data:` image the route answers, in an `<img>` beside its name: no markup of a
 * package is part of the admin's document. It stands on a box that is light in both themes of the
 * admin, because a drawing is in the text colour of its theme's first mode, dark for most themes.
 *
 * @param drawings - The drawings of an installed theme; `undefined` for a theme that is not installed, and
 * `null` when the frontend did not answer them. With neither, or with no drawing, there is no Drawing
 * column, which would be empty.
 */
export function SlotTable({
  rows,
  drawings,
}: {
  rows: SlotRow[]
  drawings: ThemeDrawing[] | null | undefined
}) {
  const { t, kb } = useMessages()
  const describeUse = useDescription()
  const hasDrawings = Boolean(drawings?.length)
  const columns = hasDrawings
    ? (['slot', 'drawing', 'form', 'size', 'use'] as const)
    : (['slot', 'form', 'size', 'use'] as const)
  return (
    <>
      <Wrapping>
        <Table colCount={columns.length} rowCount={rows.length + 1}>
          <VisuallyHidden tag="caption">{t('themes.contents.slots.caption')}</VisuallyHidden>
          <Thead>
            <Tr>
              {columns.map((column) => (
                <Th key={column} scope="col" role="columnheader">
                  <Typography variant="sigma">
                    {t(`themes.contents.slots.col.${column}`)}
                  </Typography>
                </Th>
              ))}
            </Tr>
          </Thead>
          <Tbody>
            {rows.map((row) => (
              <Tr key={row.slot} data-slot-row={row.slot}>
                <Td>
                  <Typography fontWeight="bold">{row.slot}</Typography>
                </Td>
                {hasDrawings ? (
                  <Td>
                    <Flex direction="column" alignItems="flex-start" gap={2}>
                      {(drawings ?? [])
                        .filter((drawing) => drawing.slot === row.slot)
                        .map(({ file, image }) => (
                          <Flex key={file} gap={2} alignItems="center" data-drawing={file}>
                            {image ? (
                              <Frame
                                background="buttonNeutral0"
                                borderColor="neutral200"
                                hasRadius
                                padding={1}
                              >
                                <Image src={image} alt="" />
                              </Frame>
                            ) : null}
                            <Typography variant="pi">
                              <FileName>{nameOf(file)}</FileName>
                            </Typography>
                          </Flex>
                        ))}
                    </Flex>
                  </Td>
                ) : null}
                <Td>
                  <Flex direction="column" alignItems="flex-start" gap={1}>
                    <ChipRow
                      chips={[
                        {
                          key: 'form',
                          tone: row.form === 'default' ? 'neutral' : 'success',
                          text: t(`themes.contents.form.${row.form}`, { count: row.files.length }),
                        },
                      ]}
                    />
                    {/* A file the Drawing column shows has its name there. */}
                    {row.files
                      .filter(({ file }) => !drawings?.some((drawing) => drawing.file === file))
                      .map(({ file }) => (
                        <Typography key={file} variant="pi" textColor="neutral600">
                          <FileName>{nameOf(file)}</FileName>
                        </Typography>
                      ))}
                  </Flex>
                </Td>
                <Td>
                  <Flex direction="column" alignItems="flex-start" data-sizes>
                    {row.files.length === 0 ? (
                      <Typography>—</Typography>
                    ) : (
                      row.files.map(({ file, bytes }) => (
                        <Typography key={file}>
                          <Size>{t('themes.contents.kb', { size: kb(bytes / 1024) })}</Size>
                        </Typography>
                      ))
                    )}
                  </Flex>
                </Td>
                <Td>
                  <Typography variant="pi">{describeUse(row)}</Typography>
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      </Wrapping>
      {hasDrawings ? (
        <Typography tag="p" variant="pi" textColor="neutral600">
          {t('themes.contents.slots.note')}
        </Typography>
      ) : null}
    </>
  )
}
