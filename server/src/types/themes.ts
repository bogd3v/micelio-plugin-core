// What the Themes page reads and writes (issue #59), and what `GET /micelio/themes/contents` answers
// (#422). The frontend's shapes are copies of `ThemeStatus`, `ThemeCatalogue` and `ThemeContents` of
// `app/interfaces/theme.ts` of `micelio`: this plugin reads them over HTTP and never imports the
// frontend.

/** What the site settings ask for, as the frontend's status names it: an id alone, or an exact version and its digest. */
export interface RequestedTheme {
  id: string
  version?: string
  digest?: string
}

/** A theme the frontend holds, as its status names it. */
export interface ThemeIdentity {
  id: string
  version?: string
  /** The `<digest>` of the frontend's `/_t/<digest>/`. */
  digest: string
  /** `sha256:` of the package; the value `themeDigest` pins. */
  packageDigest: string
}

/** A pin of the site's installed list as the frontend's status reports it (ADR-0009 of `micelio`, amendment of 2026-12-01, point 4). */
export interface FrontendInstalledPin {
  id: string
  version: string
  /** `sha256:` of the package. */
  digest: string
  state: 'installed' | 'installing' | 'failed'
  /** Why the install failed, one line; `null` otherwise. */
  reason: string | null
  /** Whether the frontend tries a failed install again on its own. */
  retryable: boolean
}

/** What `GET <site.url>/api/theme/status` answers (ADR-0009 of `micelio`, section 6). */
export interface FrontendThemeStatus {
  active: ThemeIdentity
  /** What the site settings name now; `null` when they name none and the instance's default applies. */
  requested: RequestedTheme | null
  /** The theme that was active before the last switch. */
  lastGood: ThemeIdentity | null
  /** Why the last switch failed, until a later one succeeds. */
  error: { rule: string; message: string; at: string; requested: RequestedTheme | null } | null
  available: {
    /** The themes compiled into the image: a code theme activates only from here. */
    builtIn: { id: string; version?: string; code: boolean }[]
    /**
     * Whether the frontend installs a data-only theme of the registry, and the tiers it installs
     * (`ThemeStatus` of `micelio`); absent on a frontend that does not say, taken as one that installs.
     */
    registry?: { install: boolean; tiers: string[] }
  }
  /** The pins of the site's installed list; absent on a frontend before bogd3v/micelio#1033. */
  pins?: FrontendInstalledPin[]
}

/** A theme of one of the frontend's stores. */
export interface CatalogueInstalledTheme {
  id: string
  version: string
  packageDigest: string
  /** The contract the theme declares, as `major.minor`. */
  contract: string
  /** Whether the theme ships slots, which only an image built with it runs (ADR-0009 of `micelio`, section 4). */
  code: boolean
  store: 'built-in' | 'deployment'
  /** The digest of its admission report, when the registry's index names one. */
  report?: string
  /** The `name` of its `theme.json`; absent when it has none or the frontend predates bogd3v/micelio#1018. */
  name?: string
  /** The modes of its `theme.json`, in its order (the first is the default); absent on an older frontend. */
  modes?: CatalogueMode[]
  /** The variant of each region; absent on an older frontend. */
  layout?: CatalogueLayout
  /** How the theme fills each slot; absent on a frontend that predates bogd3v/micelio#1207. */
  slots?: CatalogueSlot[]
}

/** A file of a theme package that fills a slot. */
interface CatalogueSlotFile {
  /** Its path in the package, such as `slots/ThemeHero.svg`. */
  file: string
  /** Its size in the package. */
  bytes: number
}

/**
 * How an installed theme fills one slot.
 *
 * @remarks
 * `drawing`: one SVG file, or the hero and its compact file; `set`: several drawings; `css`: CSS
 * alone; `component`: a Vue component; `default`: the theme has no file for the slot.
 */
export interface CatalogueSlot {
  slot: string
  form: 'drawing' | 'set' | 'css' | 'component' | 'default'
  /** The files that fill the slot; empty for `default`. */
  files: CatalogueSlotFile[]
}

/** A file that fills a slot without a component, as an admission report lists it. */
export interface CatalogueReportSlot extends CatalogueSlotFile {
  slot: string
}

/** A mode of a theme, as its `theme.json` declares it. */
export interface CatalogueMode {
  id: string
  scheme: 'light' | 'dark'
  /** Its label; the page shows the id when it has none. */
  name?: string
}

/** The layout variant a theme picked for each region (ADR-0005 of `micelio`). */
export interface CatalogueLayout {
  header: string
  home: string
  postList: string
  article: string
  footer: string
}

/** One version of a theme of the registry's index. */
export interface CatalogueVersion {
  version: string
  /** `sha256:` of the package: the `themeDigest` a data-only theme is pinned with. */
  digest: string
  contract: string
  license: string
  tier: string
  status: string
  code: boolean
  report?: string
  /** Whether this core runs the version. */
  runs: boolean
}

/** A theme of the registry's index, its versions newest first. */
interface CatalogueTheme {
  id: string
  versions: CatalogueVersion[]
}

/** A newer version of an installed theme. */
interface CatalogueUpdate {
  id: string
  /** The installed version. */
  from: string
  store: CatalogueInstalledTheme['store']
  version: string
  digest: string
}

/** The result of an admission report. */
export interface CatalogueReport {
  id: string
  version: string
  /** The report's digest, which `report` of a theme names. */
  digest: string
  /** Whether admission found no error. */
  ok: boolean
  /** The Markdown summary of the report. */
  summary: string
  /** The results of its automatic checks; absent on a frontend that predates bogd3v/micelio#1018. */
  checks?: CatalogueChecks
  /** Its manual accessibility check; `null` when the report has none, absent on an older frontend. */
  accessibility?: CatalogueAccessibility | null
  /** The files that fill a slot without a component; absent on a frontend that predates bogd3v/micelio#1207. */
  declarativeSlots?: CatalogueReportSlot[]
  /** The size of the package the report admitted; `null` when it has none, absent on an older frontend. */
  packageBytes?: number | null
}

/** The result of one check of an admission report; `missing`: the job that should have run it did not. */
export type CatalogueCheckStatus = 'passed' | 'failed' | 'skipped' | 'missing'

/** The results of the automatic checks of an admission report. */
export interface CatalogueChecks {
  /** `theme:check`. */
  static: CatalogueCheckStatus
  /** Visual regression and axe. */
  quality: CatalogueCheckStatus
  /** The worst of the performance runs. */
  performance: CatalogueCheckStatus
}

/** The manual accessibility check of an admission report. */
export interface CatalogueAccessibility {
  status: 'passed' | 'passed-with-core-failures' | 'partial' | 'failed'
  /** Whether the record is for the version the report admitted. */
  current: boolean
  /** When the checklist was run (`YYYY-MM-DD`); `null` when the record has none. */
  date: string | null
}

/** What `GET <site.url>/api/theme/catalogue` answers (bogd3v/micelio#993). */
export interface FrontendThemeCatalogue {
  installed: CatalogueInstalledTheme[]
  /** The themes of the registry's index; `null` when it has not been read or did not verify. */
  registry: CatalogueTheme[] | null
  /** Why there is no registry, one line; `null` after a read that succeeded. */
  reason: string | null
  updates: CatalogueUpdate[]
  reports: CatalogueReport[]
}

/** The pin of a site's `theme` component; `null` fields are empty. */
export interface ThemePin {
  themeId: string | null
  themeVersion: string | null
  themeDigest: string | null
}

/**
 * A pin of a site's installed list with the state its frontend reports.
 *
 * @remarks
 * `unknown`: the frontend did not answer, or its status does not name the pin (one that has not read
 * the site settings since the pin was added, or one before bogd3v/micelio#1033).
 */
export interface InstalledTheme {
  pin: ThemePin
  state: FrontendInstalledPin['state'] | 'unknown'
  reason: string | null
  retryable: boolean
}

/** What the CMS keeps of the last registry index a site's frontend answered: enough to decide what may be added. */
export interface ThemeIndex {
  /** The themes of the frontend's image. */
  builtIn: { id: string; version: string }[]
  themes: {
    id: string
    versions: Pick<CatalogueVersion, 'version' | 'digest' | 'status' | 'code' | 'runs'>[]
  }[]
}

/** A page of a site the theme preview can show: the newest draft of one page type. */
export interface ThemePreviewPage {
  uid: string
  documentId: string
  locale: string | null
  /** Its `title`, or its `documentId` when the type has no title. */
  title: string
  /** Its `pageType` (`withPageSettings`); `standard` when it has none. */
  pageType: string
}

/**
 * The theme a static or landing site was built with, from the `/_micelio.json` its build publishes
 * (`auditResolvedTheme` of `modules/theme/built-in-store.ts` of `micelio`; bogd3v/micelio#315).
 */
export interface StaticTheme {
  id: string
  /** `null` for a theme that has none. */
  version: string | null
  /** `sha256:` of the package. */
  packageDigest: string
}

/** What `GET /micelio/themes?site=` answers. */
export interface ThemesAnswer {
  /** The sites the page can switch to, the default one first. */
  sites: { slug: string; name: string; isDefault: boolean }[]
  /** The site the answer is for. */
  site: { slug: string; name: string; isDefault: boolean; origin: string | null }
  /** The site's own pin, as its `theme` component holds it; `null` fields when it has none. */
  pin: ThemePin
  /** The site's installed list, in its order, each pin with the state the frontend reports. */
  installed: InstalledTheme[]
  /** The frontend's status; `null` when it did not answer within two seconds, or answered something else. */
  status: FrontendThemeStatus | null
  /** The frontend's catalogue; `null` when it did not answer within two seconds, or answered something else. */
  catalogue: FrontendThemeCatalogue | null
  /**
   * The theme the published site was built with, when the frontend gives no status and the site has the
   * file a static build publishes; `null` otherwise. A static site installs and activates nothing.
   */
  staticTheme: StaticTheme | null
  /**
   * The pin the last activation of the site replaced, which `POST /micelio/themes/revert` writes back;
   * `null` when there is none to revert to. `isInstalled` says whether the frontend still holds it.
   */
  revert: { pin: ThemePin; isInstalled: boolean } | null
  /** The newest draft of each page type of the site, newest first: the pages the theme preview shows. */
  pages: ThemePreviewPage[]
}

/** One drawing of an installed theme. */
export interface ThemeDrawing {
  slot: string
  /** Its path in the package. */
  file: string
  /** A `data:image/svg+xml;base64,` URL; absent when the frontend answered anything else. */
  image?: string
}

/** What `GET <site.url>/api/theme/contents` answers of an installed theme (bogd3v/micelio#1208). */
export interface FrontendThemeContents {
  drawings: ThemeDrawing[]
  /** The font families of the theme. */
  fonts: string[]
  /** The locales of the theme's messages. */
  languages: string[]
}

/**
 * What `GET /micelio/themes/contents?site=&id=&version=` answers: a theme of one of the frontend's
 * stores, or one only the registry's index lists. `report` is `null` when the theme names none or
 * the frontend did not read it.
 */
export type ThemeContentsAnswer =
  | {
      source: 'installed'
      theme: CatalogueInstalledTheme
      report: CatalogueReport | null
      /** `null` when the frontend did not answer the contents. */
      contents: FrontendThemeContents | null
    }
  | {
      source: 'registry'
      theme: CatalogueVersion & { id: string }
      report: CatalogueReport | null
    }

/** What `POST /micelio/themes/activate` and `POST /micelio/themes/revert` answer. */
export interface ThemeActivationAnswer {
  site: string
  before: ThemePin
  after: ThemePin
}

/** What `POST /micelio/themes/add` and `POST /micelio/themes/remove` answer. */
export interface ThemeListAnswer {
  site: string
  /** The pin the request named. */
  pin: ThemePin
  /** The site's installed list after the change. */
  installed: ThemePin[]
}

/** What `POST /micelio/themes/install-and-activate` answers. */
export interface ThemeInstallActivationAnswer {
  site: string
  /** The theme, on the list now, with the state the frontend reports. */
  theme: InstalledTheme
  /** Whether the site's pin names the theme now; `false` while the frontend does not report it `installed`. */
  isActivated: boolean
}
