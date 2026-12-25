import { Link } from '@strapi/design-system'
import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'

import type { CatalogueReport } from '../../../../server/src/types/themes'
import { useMessages } from '../../messages'
import { AdmissionChips } from '../ThemeCard'
import { ChangeList, ClosingNote, Side, SideGroup, SideHeading, SideNote } from './layout'

/**
 * The theme preview's side column (the artboard's "What changes"): what activating the candidate
 * takes, the checks of its admission, and how an activation is recorded and reverted, or that a static
 * site has none.
 *
 * @remarks
 * "If you activate" says what the data supports (issue #289): whether the activation needs a rebuild,
 * and the site's accent overrides of modes the candidate does not have.
 */
export function WhatChanges(props: {
  /** What activating the candidate takes (`activationRebuild`); `notRead` on a static site whose builds do not read its pin. */
  rebuild: 'none' | 'builtIn' | 'rebuild' | 'notRead'
  /** The candidate, as `id version`. */
  candidate: string
  /** The candidate's id, which the overrides item names. */
  candidateId: string
  /** The modes of the site's overrides the candidate does not have; none or `null` adds no item. */
  unapplied: string[] | null
  /** The Customize page of the site. */
  customizePath: string
  /** The candidate's admission report, when the catalogue names one. */
  report: CatalogueReport | undefined
  /** Whether the site is static, so that nothing is activated or reverted here. */
  isStatic: boolean
}) {
  const { t, rich } = useMessages()
  const strong = (chunks: ReactNode[]) => <strong>{chunks}</strong>
  return (
    <Side aria-label={t('themePreview.side')}>
      <SideGroup>
        <SideHeading>{t('themePreview.ifActivate')}</SideHeading>
        <ChangeList>
          <li data-change="rebuild">
            {props.rebuild === 'rebuild'
              ? rich('themePreview.ifActivate.rebuild', { b: strong, theme: props.candidate })
              : rich(`themePreview.ifActivate.${props.rebuild}`, { b: strong })}
          </li>
          {props.unapplied?.length ? (
            <li data-change="overrides">
              {rich('themePreview.ifActivate.overrides', {
                b: strong,
                count: props.unapplied.length,
                theme: props.candidateId,
                modes: props.unapplied.join(', '),
                link: (chunks: ReactNode[]) => (
                  <Link tag={NavLink} to={props.customizePath}>
                    {chunks}
                  </Link>
                ),
              })}
            </li>
          ) : null}
        </ChangeList>
      </SideGroup>
      <SideGroup>
        <SideHeading>{t('themePreview.checks')}</SideHeading>
        <AdmissionChips report={props.report} />
        <SideNote>{t('themePreview.checks.note')}</SideNote>
      </SideGroup>
      <ClosingNote>
        {t(props.isStatic ? 'themePreview.recorded.static' : 'themePreview.recorded')}
      </ClosingNote>
    </Side>
  )
}
