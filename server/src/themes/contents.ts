// What `GET /micelio/themes/contents` answers of the frontend's two answers (issue #422). No Strapi import.

import type {
  CatalogueInstalledTheme,
  CatalogueReport,
  CatalogueVersion,
  FrontendThemeCatalogue,
  FrontendThemeContents,
  ThemeDrawing,
} from '../types/themes'
import { withoutUndefined } from '../utils/without-undefined'
import { isRecord, isString } from './rules'

// The only image passed on (bogd3v/micelio#1208): the server never decodes it into markup.
const SVG_DATA_URL_PREFIX = 'data:image/svg+xml;base64,'
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

/**
 * What an installed theme ships, or `null` when the body is not that. Entries of another shape are
 * left out, and so is the `image` of a drawing that is not a base64 SVG data URL.
 */
export function parseThemeContents(body: unknown): FrontendThemeContents | null {
  if (
    !isRecord(body) ||
    !Array.isArray(body.drawings) ||
    !Array.isArray(body.fonts) ||
    !Array.isArray(body.languages)
  ) {
    return null
  }
  return {
    drawings: body.drawings.flatMap(drawingOf),
    fonts: body.fonts.filter(isString),
    languages: body.languages.filter(isString),
  }
}

/**
 * Where the catalogue has `theme` at its version: in a store (the first one it lists, as the
 * frontend's contents route picks), or only in the registry's index; `null` when in neither. `report`
 * is the admission report the theme names, when the catalogue holds it.
 */
export function contentsSourceOf(
  theme: { id: string; version: string },
  catalogue: FrontendThemeCatalogue
):
  | { source: 'installed'; theme: CatalogueInstalledTheme; report: CatalogueReport | null }
  | {
      source: 'registry'
      theme: CatalogueVersion & { id: string }
      report: CatalogueReport | null
    }
  | null {
  const reportOf = (digest: string | undefined) =>
    catalogue.reports.find((report) => report.digest === digest) ?? null
  const installed = catalogue.installed.find(
    ({ id, version }) => id === theme.id && version === theme.version
  )
  if (installed) {
    return { source: 'installed', theme: installed, report: reportOf(installed.report) }
  }
  const listed = catalogue.registry
    ?.find(({ id }) => id === theme.id)
    ?.versions.find(({ version }) => version === theme.version)
  if (!listed) return null
  return { source: 'registry', theme: { id: theme.id, ...listed }, report: reportOf(listed.report) }
}

function drawingOf(value: unknown): ThemeDrawing[] {
  if (!isRecord(value) || !isString(value.slot) || !isString(value.file)) return []
  return [
    withoutUndefined({ slot: value.slot, file: value.file, image: svgDataUrlOf(value.image) }),
  ]
}

function svgDataUrlOf(value: unknown): string | undefined {
  if (!isString(value) || !value.startsWith(SVG_DATA_URL_PREFIX)) return undefined
  const data = value.slice(SVG_DATA_URL_PREFIX.length)
  return data.length % 4 === 0 && BASE64.test(data) ? value : undefined
}
