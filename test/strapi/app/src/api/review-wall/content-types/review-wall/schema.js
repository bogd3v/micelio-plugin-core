// A fixture type for the suites of the testimonial rating, of the SVG images and of the plan's
// currency: a site-scoped page of sections whose zone holds `section.testimonials`,
// `section.logo-cloud`, `section.feature-grid` and `section.pricing`. Other fixtures keep their zones,
// so their suites keep counting the same blocks. Like the others it adds nothing of the distribution.
// It is left out of the archive (`export: never`); the import suites of the first two turn that off
// for their own run.
const { withSiteScope } = require('../../../../../micelio.js')

module.exports = withSiteScope({
  kind: 'collectionType',
  collectionName: 'review_walls',
  info: { singularName: 'review-wall', pluralName: 'review-walls', displayName: 'Review wall' },
  options: { draftAndPublish: true },
  pluginOptions: { micelio: { export: 'never' } },
  attributes: {
    title: { type: 'string', required: true },
    sections: {
      type: 'dynamiczone',
      components: [
        'section.testimonials',
        'section.logo-cloud',
        'section.feature-grid',
        'section.pricing',
      ],
    },
  },
})
