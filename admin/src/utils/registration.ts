// What the admin entry (`admin/src/index.ts`) registers besides its pages: the translations of each
// locale and the Content Manager's header actions and side panels. The entry passes the components;
// this module imports none, so that a suite loads it in Node.
import { getTranslation } from './getTranslation'

type Translations = Record<string, string>

/** What the Content Manager's `apis` take a list of: header actions, side panels. */
type Adder = (entries: unknown[]) => void

/** What {@link addToContentManager} reads of the admin app: the Content Manager's `apis`. */
export interface ContentManagerHost {
  getPlugin(name: 'content-manager'): { apis: Record<string, unknown> }
}

/** The components the edit view gains, each list loaded when the Content Manager takes it. */
export interface EditViewAdditions {
  headerActions(): Promise<unknown[]>
  sidePanels(): Promise<unknown[]>
}

// The translations of each locale the plugin has; another locale has none.
const TRANSLATIONS: Record<string, () => Promise<{ default: Translations }>> = {
  en: () => import('../translations/en.json'),
  es: () => import('../translations/es.json'),
}

/**
 * The translations of `locale`, their keys prefixed with the plugin's id: none for a locale the
 * plugin has no file for, or whose file does not load.
 */
export async function translationsOf(
  locale: string
): Promise<{ data: Translations; locale: string }> {
  const load = Object.hasOwn(TRANSLATIONS, locale) ? TRANSLATIONS[locale] : undefined
  if (!load) return { data: {}, locale }
  try {
    const { default: data } = await load()
    const prefixed: Translations = {}
    for (const [key, value] of Object.entries(data)) {
      prefixed[getTranslation(key)] = value
    }
    return { data: prefixed, locale }
  } catch {
    return { data: {}, locale }
  }
}

/**
 * Adds the header actions and then the side panels to the Content Manager's edit view.
 *
 * @remarks
 * The Content Manager registers after the plugins have registered, so its API is reached in
 * `bootstrap`. A Content Manager that offers no header actions gets nothing, and one that offers no
 * side panels gets the actions alone. The lists are loaded only when they are added.
 */
export async function addToContentManager(
  app: ContentManagerHost,
  additions: EditViewAdditions
): Promise<void> {
  const { apis } = app.getPlugin('content-manager')
  const add = apis.addDocumentHeaderAction
  if (!isAdder(add)) return
  add(await additions.headerActions())
  const addPanel = apis.addEditViewSidePanel
  if (!isAdder(addPanel)) return
  addPanel(await additions.sidePanels())
}

// A function: what it takes is the Content Manager's to check.
function isAdder(value: unknown): value is Adder {
  return typeof value === 'function'
}
