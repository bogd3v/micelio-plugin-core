import { Box, Flex, Link, Typography } from '@strapi/design-system'
import { Page } from '@strapi/strapi/admin'
import { Suspense, lazy, type ComponentType } from 'react'
import { useIntl } from 'react-intl'
import { NavLink } from 'react-router-dom'

import type { SiteSectionSummary, SiteWithSections } from '../../../../server/src/types/status'
import { useMessages } from '../../messages'
import { sitePanelLoaderOf, type SitePanelProps } from '../../pageRegistry'
import { localised } from '../../utils/localised'

// One lazy component per panel name: it is created when a panel is first rendered, so no module is
// fetched for a section the caller cannot read, and a re-render does not load it again.
const lazyPanels = new Map<string, ComponentType<SitePanelProps>>()
function panelComponent(name: string): ComponentType<SitePanelProps> | null {
  const known = lazyPanels.get(name)
  if (known) return known
  const loader = sitePanelLoaderOf(name)
  if (!loader) return null
  const component = lazy(loader)
  lazyPanels.set(name, component)
  return component
}

/** The panel a plugin registered for one section of a site, or a link to the entry when its module is not loaded. */
export function SectionPanel(props: {
  site: SiteWithSections
  section: SiteSectionSummary
  canWrite: boolean
  link: string
}) {
  const { t } = useMessages()
  const { locale } = useIntl()
  const { site, section, canWrite, link } = props
  const Component = panelComponent(section.panel)
  return (
    <Box tag="section" background="neutral100" hasRadius borderColor="neutral200" padding={4}>
      <Flex direction="column" alignItems="stretch" gap={3}>
        <Typography variant="epsilon" fontWeight="bold" tag="h3">
          {localised(section.label, locale)}
        </Typography>
        {Component ? (
          <Suspense fallback={<Page.Loading>{t('sites.loading')}</Page.Loading>}>
            <Component
              site={{ documentId: site.documentId, slug: site.slug }}
              section={site.sections[section.id] ?? null}
              canWrite={canWrite}
            />
          </Suspense>
        ) : (
          <Typography textColor="neutral600">
            {t('sites.panel.unavailable')}{' '}
            <Link tag={NavLink} to={link}>
              {t('sites.panel.open')}
            </Link>
          </Typography>
        )}
      </Flex>
    </Box>
  )
}
