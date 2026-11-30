import { describe, expect, it } from 'vitest'
import type { FrontendThemeStatus } from '../server/src/types/themes'
import {
  activationRebuild,
  installedTheme,
  themeName,
  unappliedOverrides,
} from '../admin/src/utils/themes'
import { newThemeBehaviour } from './strapi/theme-site'

// What the theme preview's side column says (issue #289), from the stub frontend's catalogue.
const { builtIn, catalogue } = newThemeBehaviour()
const status: FrontendThemeStatus = {
  active: { id: 'bogota', version: '1.0.0', digest: 'd', packageDigest: 'p' },
  requested: null,
  lastGood: null,
  error: null,
  available: { builtIn },
}

describe('what the theme preview says of a candidate', () => {
  it('says whether activating it needs a rebuild: none for a data-only theme, none for a code theme the image has, one for a code theme it lacks', () => {
    expect(activationRebuild({ id: 'starter', version: '1.2.0', code: false }, status)).toBe('none')
    expect(activationRebuild({ id: 'bogota', version: '1.0.0', code: true }, status)).toBe(
      'builtIn'
    )
    expect(activationRebuild({ id: 'mosaico', version: '0.9.0', code: true }, status)).toBe(
      'rebuild'
    )
    // Without the frontend's status nothing says the image has it.
    expect(activationRebuild({ id: 'bogota', version: '1.0.0', code: true }, null)).toBe('rebuild')
  })

  it("lists the modes of the site's overrides the candidate does not have, and nothing when the catalogue lists no modes", () => {
    const starter = installedTheme({ id: 'starter', version: '1.2.0' }, catalogue)
    const overrides = { claro: '#aa3300', light: '#112233', oscuro: '#ffaa66' }
    expect(unappliedOverrides(overrides, starter?.modes)).toEqual(['claro', 'oscuro'])
    const bogota = installedTheme({ id: 'bogota', version: '1.0.0' }, catalogue)
    expect(unappliedOverrides({ claro: '#aa3300', oscuro: '#ffaa66' }, bogota?.modes)).toEqual([])
    expect(unappliedOverrides({}, starter?.modes)).toEqual([])
    // sendero is in no store: the catalogue lists no modes for it.
    const sendero = installedTheme({ id: 'sendero', version: '2.1.0' }, catalogue)
    expect(sendero).toBeUndefined()
    expect(unappliedOverrides(overrides, sendero?.modes)).toBeNull()
  })

  it('finds an installed theme only at its version, and names a theme by its name or its id', () => {
    expect(installedTheme({ id: 'starter', version: '1.3.0' }, catalogue)).toBeUndefined()
    expect(installedTheme({ id: 'starter' }, catalogue)?.version).toBe('1.2.0')
    expect(themeName('starter', catalogue)).toBe('Starter')
    expect(themeName('mosaico', catalogue)).toBe('mosaico')
    expect(themeName('starter', null)).toBe('starter')
  })
})
