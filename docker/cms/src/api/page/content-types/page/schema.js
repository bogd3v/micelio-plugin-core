// A fixture type for the preview: a page made of sections, with the shape of the `page` of micelio-cms
// (the frontend previews `api::page.page` and asks the CMS for every section of the catalogue, so the
// zone lists them all; their schemas are written by dev.mjs from the fixture of the catalogue),
// site-scoped and editorial with the plugin's helpers (a page with blocks is measured against its budget
// when it is published, and a slug that changed redirects). Like the others it adds nothing of the distribution.
const { withEditorial, withPageSettings, withSiteScope } = require('../../../../../micelio.js')

const localized = { i18n: { localized: true } }

module.exports = withSiteScope(
  withEditorial(
    withPageSettings({
      kind: 'collectionType',
      collectionName: 'pages',
      info: { singularName: 'page', pluralName: 'pages', displayName: 'Page' },
      options: { draftAndPublish: true },
      pluginOptions: { i18n: { localized: true } },
      attributes: {
        title: { type: 'string', required: true, pluginOptions: localized },
        slug: {
          type: 'uid',
          targetField: 'title',
          required: true,
          regex: '^(?!\\.{1,2}$)[A-Za-z0-9-_.~]*$',
          pluginOptions: localized,
        },
        seo: {
          type: 'component',
          repeatable: false,
          component: 'shared.seo',
          pluginOptions: localized,
        },
        sections: {
          type: 'dynamiczone',
          components: [
            'section.hero',
            'section.feature-grid',
            'section.media-showcase',
            'section.stats',
            'section.logo-cloud',
            'section.testimonials',
            'section.pricing',
            'section.faq',
            'section.cta',
            'section.post-list',
            'section.newsletter',
            'section.rich-text',
            'section.gallery',
            'section.scene',
            // A reference to a reusable block of the site (ADR-0022, section 1).
            'section.reusable',
            // The Markdown block of both zones (`prose`); `section.rich-text` above is no block of the catalogue any more and stays until the cut-over.
            'shared.rich-text',
            'shared.code',
            'shared.table',
            'shared.callout',
            'shared.steps',
            'shared.tabs',
            'shared.toc',
            'shared.comparison',
            'shared.changelog',
            // An article block with an island of its own, here so the builder shows both kinds.
            'shared.playground',
          ],
          pluginOptions: localized,
        },
      },
    })
  )
)
