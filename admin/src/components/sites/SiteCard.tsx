import { Box, Button, Flex, Link, LinkButton, Typography } from '@strapi/design-system'
import { Page, useAuth } from '@strapi/strapi/admin'
import { useId, useState, type FormEvent } from 'react'
import { NavLink } from 'react-router-dom'

import type { SiteSectionSummary, SiteWithSections } from '../../../../server/src/types/status'
import { useSiteEntry } from '../../hooks/useSiteEntry'
import { useMessages } from '../../messages'
import { SITES_UPDATE_PERMISSION, TRANSFER_PERMISSION } from '../../permissions'
import { refusalText, type SiteFormValues } from '../../utils/sitesPage'
import { can, entryPath } from './access'
import { SectionPanel } from './SectionPanel'
import { SiteFields } from './SiteFields'
import { CardHeader } from './styles'

/** The card of one site: the form of its core fields and the panels of its sections. */
export function SiteCard(props: {
  site: SiteWithSections
  sections: SiteSectionSummary[]
  titleRef: React.RefObject<HTMLHeadingElement>
  onSaved: () => void
}) {
  const { t } = useMessages()
  const { site, sections, titleRef, onSaved } = props
  const permissions = useAuth('SitesPage', (auth) => auth.permissions)
  const canWrite = can(permissions, SITES_UPDATE_PERMISSION)
  const canExport = can(permissions, TRANSFER_PERMISSION)
  const { state, save } = useSiteEntry(site.documentId)
  const formId = useId()
  const titleId = useId()
  const link = entryPath(site.documentId)
  const [isSaving, setIsSaving] = useState(false)
  const [outcome, setOutcome] = useState<{ ok: true } | { ok: false; text: string } | null>(null)
  const [values, setValues] = useState<SiteFormValues | null>(null)
  const current = values ?? (state.kind === 'ready' ? state.values : null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!current) return
    setIsSaving(true)
    setOutcome(null)
    const result = await save(current)
    setIsSaving(false)
    if (result.ok) {
      setOutcome({ ok: true })
      onSaved()
    } else {
      setOutcome({
        ok: false,
        text: result.refusal === '' ? t('sites.save.failed') : refusalText(result.refusal, t),
      })
    }
  }

  return (
    <Box
      tag="section"
      aria-labelledby={titleId}
      background="neutral0"
      hasRadius
      shadow="filterShadow"
    >
      <CardHeader
        justifyContent="space-between"
        alignItems="flex-start"
        gap={4}
        wrap="wrap"
        padding={6}
      >
        <Flex direction="column" alignItems="flex-start" gap={1} style={{ flex: '1 1 320px' }}>
          <Flex gap={3} alignItems="baseline" wrap="wrap">
            <Typography variant="beta" tag="h2" id={titleId} ref={titleRef} tabIndex={-1}>
              {site.name}
            </Typography>
            <Typography variant="pi">
              <Link tag={NavLink} to={link}>
                {t('sites.card.open')}
              </Link>
            </Typography>
          </Flex>
          <Typography variant="pi" textColor="neutral600">
            {t('sites.card.subtitle')}
          </Typography>
        </Flex>
        <Flex gap={2}>
          {canExport ? (
            <LinkButton
              tag={NavLink}
              variant="tertiary"
              size="L"
              to={`/plugins/micelio/_export-import?site=${encodeURIComponent(site.slug)}`}
            >
              {t('sites.export')}
            </LinkButton>
          ) : null}
          {canWrite && current ? (
            <Button type="submit" size="L" form={formId} loading={isSaving}>
              {t('sites.save')}
            </Button>
          ) : null}
        </Flex>
      </CardHeader>
      <Flex direction="column" alignItems="stretch" gap={6} padding={6}>
        {state.kind === 'loading' ? <Page.Loading>{t('sites.loading')}</Page.Loading> : null}
        {state.kind === 'error' ? (
          <Typography role="alert" textColor="danger600">
            {state.status === 404 ? t('sites.entry.missing') : t('sites.entry.error')}
          </Typography>
        ) : null}
        {current ? (
          <form id={formId} onSubmit={(event) => void submit(event)} aria-labelledby={titleId}>
            <Flex direction="column" alignItems="stretch" gap={6}>
              <SiteFields
                slug={site.slug}
                values={current}
                isReadOnly={!canWrite}
                onChange={setValues}
              />
              {outcome?.ok ? (
                <Typography role="status" textColor="success600">
                  {t('sites.save.done')}
                </Typography>
              ) : null}
              {outcome && !outcome.ok ? (
                <Typography role="alert" textColor="danger600">
                  {outcome.text}
                </Typography>
              ) : null}
            </Flex>
          </form>
        ) : null}
        {sections
          .filter(({ id }) => id in site.sections)
          .map((section) => (
            <SectionPanel
              key={section.id}
              site={site}
              section={section}
              canWrite={canWrite}
              link={link}
            />
          ))}
      </Flex>
    </Box>
  )
}
