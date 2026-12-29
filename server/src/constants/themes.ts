/** The admin permission that opens the Themes page, the theme preview and their routes; the admin keeps its own copy. */
export const THEMES_MANAGE_PERMISSION = 'plugin::micelio.themes.manage'

/** The most pins a site's list of installed themes holds (ADR-0009 of `micelio`); the schema's `max` is the same. */
export const MAX_INSTALLED_THEMES = 8

/** The UID of the log of theme changes: one row per activation and revert of a site's pin, and per pin added to or removed from its installed list. */
export const THEME_ACTIVATION_UID = 'plugin::micelio.theme-activation'

/** The slots of a theme's contract, in its order: `SLOT_NAMES` of `modules/theme/constants.ts` of `micelio`. */
export const THEME_SLOTS = [
  'ThemeMark',
  'ThemeHero',
  'ThemeDivider',
  'ThemeEmptyState',
  'ThemeIllustration',
  'ThemeProgressMarker',
  'ThemeSupportArt',
] as const
