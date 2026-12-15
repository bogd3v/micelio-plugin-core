// The admin entry point Strapi loads through the `./strapi-admin` export. It registers the plugin,
// its pages and its translations.
import type { StrapiApp } from '@strapi/strapi/admin'
import type { ComponentType } from 'react'

import { Initializer } from './components/Initializer'
import { MicelioIcon } from './components/MicelioIcon'
import { registerPage, registerSitePanel } from './pageRegistry'
import { PLUGIN_ID } from './pluginId'
import { getTranslation } from './utils/getTranslation'
import { addToContentManager, translationsOf } from './utils/registration'

const plugin: StrapiApp['appPlugins'][string] = {
  register(app) {
    // The entry has no permission of its own: every admin user sees it, and the sub-navigation
    // shows each item only to a role that has the item's permission (About needs none).
    app.addMenuLink({
      to: `plugins/${PLUGIN_ID}`,
      icon: MicelioIcon,
      intlLabel: { id: getTranslation('plugin.name'), defaultMessage: 'Micelio' },
      permissions: [],
      Component: () => import('./pages/MicelioLayout'),
    })
    app.registerPlugin({
      id: PLUGIN_ID,
      initializer: Initializer,
      isReady: false,
      name: PLUGIN_ID,
      // For sibling plugins: `app.getPlugin('micelio').apis.registerPage(id, loader)`, and
      // `registerSitePanel(panel, loader)` for the panel of a site section.
      apis: { registerPage, registerSitePanel },
    })
    // The picker of `plugin::micelio.icon` (ADR-0021, section 5); the input is loaded when a form needs it.
    app.customFields.register({
      name: 'icon',
      pluginId: PLUGIN_ID,
      type: 'string',
      icon: MicelioIcon,
      intlLabel: { id: getTranslation('icon.customField.label'), defaultMessage: 'Icon' },
      intlDescription: {
        id: getTranslation('icon.customField.description'),
        defaultMessage: 'A name of the icon catalogue, picked from a list.',
      },
      components: {
        Input: async () => {
          const module = await import('./components/IconField')
          // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Strapi types the input with no props; the Content Manager passes it the field's
          return { default: module.IconField as unknown as ComponentType }
        },
      },
    })
  },

  bootstrap(app) {
    // Strapi does not wait for a plugin's bootstrap. The actions and panels are imported when the
    // Content Manager takes them: they import the admin, which `require` cannot load
    // (`test/package.test.ts`), as the pages above are.
    void addToContentManager(app, {
      async headerActions() {
        const { PreviewHeaderAction } = await import('./components/PreviewHeaderAction')
        const { NewFromTemplateAction } = await import('./components/NewFromTemplateAction')
        return [PreviewHeaderAction, NewFromTemplateAction]
      },
      // The editorial panel goes first: it is the first panel of the core in the side, and a
      // sibling plugin's panel, registered later, comes below it.
      async sidePanels() {
        const { EditorialPanel } = await import('./components/EditorialPanel')
        const { CostPanel } = await import('./components/CostPanelAction')
        return [EditorialPanel, CostPanel]
      },
    })
  },

  async registerTrads({ locales }) {
    return Promise.all(locales.map(translationsOf))
  },
}

export default plugin
