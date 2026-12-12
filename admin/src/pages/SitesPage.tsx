import {
  Box,
  Button,
  Flex,
  IconButton,
  LinkButton,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Typography,
} from '@strapi/design-system'
import { Layouts, Page, useAuth } from '@strapi/strapi/admin'
import { useEffect, useId, useRef, useState } from 'react'
import { NavLink } from 'react-router-dom'

import { can, CREATE_PERMISSION, SITE_UID } from '../components/sites/access'
import { PencilIcon, PlusIcon } from '../components/sites/icons'
import { SiteCard } from '../components/sites/SiteCard'
import { HeadRow, Input, Mono, Row } from '../components/sites/styles'
import { useSites } from '../hooks/useSites'
import { useMessages } from '../messages'
import { SITES_READ_PERMISSION } from '../permissions'
import { matchesSearch } from '../utils/sitesPage'

/**
 * The Sites page: the sites in a table, with a search, and the selected site's card: the form of
 * its core fields and, under it, the panel each plugin registered for the sections the caller may
 * read.
 */
export default function SitesPage() {
  const { t } = useMessages()
  return (
    <Page.Protect permissions={[SITES_READ_PERMISSION]}>
      <Page.Main>
        <Page.Title>{t('sites.title')}</Page.Title>
        <SitesContent />
      </Page.Main>
    </Page.Protect>
  )
}

function SitesContent() {
  const { t } = useMessages()
  const { state, reload, refresh } = useSites()
  const permissions = useAuth('SitesPage', (auth) => auth.permissions)
  const [chosen, setChosen] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [focusCount, setFocusCount] = useState(0)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const searchId = useId()

  // The edit button of a row moves focus to the card's title, once the card of that site is shown.
  useEffect(() => {
    if (focusCount > 0) titleRef.current?.focus()
  }, [focusCount])

  const header = (subtitle: string) => (
    <Layouts.Header
      title={t('sites.title')}
      subtitle={subtitle}
      primaryAction={
        can(permissions, CREATE_PERMISSION) ? (
          <LinkButton
            tag={NavLink}
            size="L"
            to={`/content-manager/collection-types/${SITE_UID}/create`}
            startIcon={<PlusIcon />}
          >
            {t('sites.create')}
          </LinkButton>
        ) : undefined
      }
    />
  )

  if (state.kind === 'loading') {
    return (
      <>
        {header('')}
        <Layouts.Content>
          <Page.Loading>{t('sites.loading')}</Page.Loading>
        </Layouts.Content>
      </>
    )
  }
  if (state.kind === 'error') {
    return (
      <>
        {header('')}
        <Layouts.Content>
          <Flex direction="column" alignItems="flex-start" gap={2}>
            <Typography textColor="neutral600">{t('sites.error')}</Typography>
            <Button variant="secondary" size="S" onClick={reload}>
              {t('status.retry')}
            </Button>
          </Flex>
        </Layouts.Content>
      </>
    )
  }
  const { sites, sections } = state.data
  const site = sites.find(({ documentId }) => documentId === chosen) ?? sites[0]
  const shown = sites.filter((candidate) => matchesSearch(candidate, query))
  return (
    <>
      {header(t('sites.subtitle', { count: sites.length }))}
      <Layouts.Content>
        <Flex direction="column" alignItems="stretch" gap={6}>
          <Box width="280px" maxWidth="100%">
            <Input
              id={searchId}
              type="search"
              value={query}
              aria-label={t('sites.search.label')}
              placeholder={t('sites.search.placeholder')}
              onChange={(event) => setQuery(event.target.value)}
            />
          </Box>
          <Box background="neutral0" hasRadius shadow="tableShadow" style={{ overflowX: 'auto' }}>
            <Table
              role="table"
              colCount={5}
              rowCount={shown.length + 1}
              aria-label={t('sites.table')}
              style={{ tableLayout: 'fixed', width: 'calc(100% + 48px)', marginInline: '-24px' }}
            >
              <Thead>
                <HeadRow>
                  <Th role="columnheader" style={{ width: '24%' }}>
                    <Typography variant="sigma">{t('sites.column.name')}</Typography>
                  </Th>
                  <Th role="columnheader" style={{ width: '14%' }}>
                    <Typography variant="sigma">{t('sites.column.slug')}</Typography>
                  </Th>
                  <Th role="columnheader" style={{ width: '28%' }}>
                    <Typography variant="sigma">{t('sites.column.hosts')}</Typography>
                  </Th>
                  <Th role="columnheader" style={{ width: '18%' }}>
                    <Typography variant="sigma">{t('sites.column.theme')}</Typography>
                  </Th>
                  <Th role="columnheader" style={{ width: '16%' }}>
                    <Typography variant="sigma">{t('sites.column.actions')}</Typography>
                  </Th>
                </HeadRow>
              </Thead>
              <Tbody>
                {shown.map((row) => (
                  <Row key={row.documentId} $isSelected={row.documentId === site?.documentId}>
                    <Td role="cell">
                      <Flex gap={2} alignItems="center" wrap="wrap">
                        <Typography fontWeight="bold">{row.name}</Typography>
                        {row.isDefault ? (
                          <Box
                            tag="span"
                            background="primary100"
                            hasRadius
                            paddingLeft={2}
                            paddingRight={2}
                          >
                            <Typography variant="sigma" textColor="primary600" tag="span">
                              {t('sites.default')}
                            </Typography>
                          </Box>
                        ) : null}
                      </Flex>
                    </Td>
                    <Td role="cell">
                      <Mono>{row.slug}</Mono>
                    </Td>
                    <Td role="cell">
                      {row.hosts.length > 0 ? (
                        row.hosts.map((host) => (
                          <Typography key={host} tag="div">
                            {host}
                          </Typography>
                        ))
                      ) : (
                        <Typography textColor="neutral600">{t('sites.none.value')}</Typography>
                      )}
                    </Td>
                    <Td role="cell">
                      {row.theme ? (
                        <>
                          <Typography tag="div">{row.theme.id}</Typography>
                          <Typography tag="div" textColor="neutral600">
                            {row.theme.version}
                          </Typography>
                        </>
                      ) : (
                        <Typography textColor="neutral600">{t('sites.none.value')}</Typography>
                      )}
                    </Td>
                    <Td role="cell">
                      <Flex justifyContent="flex-end">
                        <IconButton
                          label={t('sites.edit', { name: row.name })}
                          variant="tertiary"
                          onClick={() => {
                            setChosen(row.documentId)
                            setFocusCount((value) => value + 1)
                          }}
                        >
                          <PencilIcon />
                        </IconButton>
                      </Flex>
                    </Td>
                  </Row>
                ))}
              </Tbody>
            </Table>
            {shown.length === 0 ? (
              <Box padding={4}>
                <Typography role="status" textColor="neutral600">
                  {t('sites.search.empty')}
                </Typography>
              </Box>
            ) : null}
          </Box>
          {site ? (
            <SiteCard
              key={site.documentId}
              site={site}
              sections={sections}
              titleRef={titleRef}
              onSaved={refresh}
            />
          ) : (
            <Typography textColor="neutral600">{t('sites.none')}</Typography>
          )}
        </Flex>
      </Layouts.Content>
    </>
  )
}
