// The entries of the block catalogue stored in a `section.*` component (ADR-0018, section 6). A new
// `section.*` block goes here, last or where the palette should list it; `contract/blocks.ts` joins them.
import { presentation, variant } from './block-options'
import {
  ANCHOR,
  BLOCK_ID,
  EYEBROW,
  GROUP,
  ITSELF,
  SPRITE_ENTRY,
  faqItem,
  featureItem,
  heroBadge,
  link,
  logo,
  mediaBullet,
  plan,
  slide,
  stat,
  testimonial,
} from './block-parts'
import type { Block } from './block-types'
import {
  boolean,
  component,
  enumeration,
  integer,
  media,
  part,
  relation,
  richtext,
  string,
  text,
} from './fields'

/** The page sections, in the catalogue's order; `gallery` is allowed in an article too. */
export const SECTION_BLOCKS: readonly Block[] = [
  {
    id: 'hero',
    group: 'section',
    category: 'structure',
    synonyms: ['header', 'masthead', 'banner', 'cabecera', 'portada', 'encabezado'],
    schema: part('section.hero', {
      blockId: BLOCK_ID,
      eyebrow: EYEBROW,
      badge: component(heroBadge),
      anchor: ANCHOR,
      title: string({ required: true }),
      text: text(),
      primaryLink: component(link),
      secondaryLink: component(link),
      media: media(['images', 'videos'], {
        description: 'The image or video of the `centered` and `split` variants',
      }),
      background: media(['images', 'videos'], {
        description: 'The background of the `full-bleed` variant',
      }),
      group: GROUP,
    }),
    options: {
      variant: variant('centered', 'split', 'full-bleed'),
      ...presentation('hero', 'section', 'layout', 'align', 'tone', 'height', 'iconStyle'),
    },
    // Two links and the badge, one sprite entry each.
    cost: { css: 737, js: 1580, island: null, icons: 3 * SPRITE_ENTRY },
    static: ITSELF,
  },
  {
    id: 'feature-grid',
    group: 'section',
    category: 'structure',
    synonyms: [
      'features',
      'benefits',
      'cards',
      'características',
      'ventajas',
      'beneficios',
      'tarjetas',
    ],
    schema: part('section.feature-grid', {
      blockId: BLOCK_ID,
      eyebrow: EYEBROW,
      anchor: ANCHOR,
      title: string(),
      text: text(),
      items: component(featureItem, { repeatable: true, min: 3, max: 6 }),
      group: GROUP,
    }),
    options: {
      variant: variant('grid', 'list', 'bento', 'numbered'),
      ...presentation(
        'feature-grid',
        'section',
        'columns',
        'density',
        'align',
        'tone',
        'iconStyle'
      ),
    },
    // Per item, as `pricing` counts per plan: its icon, its link's and one badge's. The CSS and JS are
    // those of `v0.4.0` until the renderer of micelio-cms#461 is measured.
    cost: { css: 643, js: 1350, island: null, icons: 3 * SPRITE_ENTRY },
    static: ITSELF,
  },
  {
    id: 'media-showcase',
    group: 'section',
    category: 'structure',
    synonyms: ['image and text', 'video', 'spotlight', 'imagen y texto', 'destacado'],
    schema: part('section.media-showcase', {
      blockId: BLOCK_ID,
      eyebrow: EYEBROW,
      title: string(),
      text: richtext(),
      bullets: component(mediaBullet, { repeatable: true }),
      media: media(['images', 'videos'], { required: true }),
      link: component(link),
      group: GROUP,
    }),
    options: {
      variant: variant('left', 'right', 'stacked'),
      ...presentation('media-showcase', 'section', 'align', 'tone', 'ratio', 'iconStyle'),
    },
    // Its link's icon and one bullet's (`docs/blocks.md`, "Icons"). The CSS and JS are those measured
    // before the eyebrow and the bullets, until their renderer is (micelio-cms#463).
    cost: { css: 214, js: 1398, island: null, icons: 2 * SPRITE_ENTRY },
    static: 'Itself: the block needs no JavaScript, and a video shows its native controls.',
  },
  {
    id: 'stats',
    group: 'section',
    category: 'data',
    synonyms: [
      'numbers',
      'metrics',
      'figures',
      'kpi',
      'cifras',
      'estadísticas',
      'métricas',
      'números',
    ],
    schema: part('section.stats', {
      blockId: BLOCK_ID,
      eyebrow: EYEBROW,
      anchor: ANCHOR,
      title: string(),
      items: component(stat, { repeatable: true, min: 2, max: 4 }),
      group: GROUP,
    }),
    options: {
      variant: variant('row', 'cards'),
      ...presentation('stats', 'section', 'columns', 'align', 'tone'),
    },
    cost: { css: 527, js: 540, island: null },
    static: ITSELF,
  },
  {
    id: 'logo-cloud',
    group: 'section',
    category: 'conversion',
    synonyms: [
      'logos',
      'clients',
      'partners',
      'brands',
      'sponsors',
      'clientes',
      'marcas',
      'patrocinadores',
    ],
    schema: part('section.logo-cloud', {
      blockId: BLOCK_ID,
      eyebrow: EYEBROW,
      anchor: ANCHOR,
      title: string(),
      logos: component(logo, { repeatable: true, min: 1 }),
      group: GROUP,
    }),
    options: {
      variant: variant('row', 'marquee'),
      ...presentation('logo-cloud', 'section', 'columns', 'density', 'align', 'tone', 'treatment'),
    },
    cost: { css: 497, js: 1446, island: null },
    static:
      'Itself: the marquee is CSS only, and it stops under reduced motion and when a logo is a link.',
  },
  {
    id: 'testimonials',
    group: 'section',
    category: 'people',
    synonyms: ['reviews', 'quotes', 'customers', 'opiniones', 'testimonios', 'reseñas'],
    schema: part('section.testimonials', {
      blockId: BLOCK_ID,
      eyebrow: EYEBROW,
      anchor: ANCHOR,
      title: string(),
      items: component(testimonial, { repeatable: true, min: 1 }),
      group: GROUP,
    }),
    options: {
      variant: variant('single', 'grid'),
      ...presentation('testimonials', 'section', 'layout', 'columns', 'density', 'align', 'tone'),
    },
    cost: { css: 599, js: 1482, island: null },
    static: ITSELF,
  },
  {
    id: 'pricing',
    group: 'section',
    category: 'conversion',
    synonyms: ['plans', 'prices', 'tiers', 'precios', 'planes', 'tarifas'],
    schema: part('section.pricing', {
      blockId: BLOCK_ID,
      eyebrow: EYEBROW,
      anchor: ANCHOR,
      title: string(),
      text: text(),
      plans: component(plan, { repeatable: true, min: 1 }),
      group: GROUP,
    }),
    options: {
      variant: variant('cards', 'table'),
      ...presentation('pricing', 'section', 'columns', 'align', 'tone', 'iconStyle'),
    },
    // Per plan: its link's icon and one feature's (`docs/blocks.md`, "Icons"). The island is not
    // measured yet (micelio's third pull request of micelio-cms#469 writes it): it declares the bytes
    // of `lightbox`, the one small island measured. `docs/blocks.md`, "Pricing".
    cost: {
      css: 805,
      js: 1297,
      island: {
        id: 'pricing-toggle',
        budget: 'pricing-toggle',
        js: 1567,
        kind: 'data',
        loadKb: 1.5,
        alternative: ['plans'],
      },
      icons: 2 * SPRITE_ENTRY,
    },
    static:
      'Every plan with all its prices, each labelled by its period. The toggle between the monthly ' +
      'and the yearly price appears once the island loads.',
  },
  {
    id: 'faq',
    group: 'section',
    category: 'conversion',
    synonyms: [
      'accordion',
      'questions',
      'answers',
      'preguntas frecuentes',
      'preguntas',
      'acordeón',
    ],
    schema: part('section.faq', {
      blockId: BLOCK_ID,
      eyebrow: EYEBROW,
      anchor: ANCHOR,
      title: string(),
      items: component(faqItem, { repeatable: true, min: 1 }),
      group: GROUP,
    }),
    options: {
      variant: variant('list', 'two-columns'),
      ...presentation('faq', 'section', 'density', 'align', 'tone'),
    },
    cost: { css: 527, js: 525, island: null },
    static: 'Itself: the answers open and close with the native `<details>` element.',
  },
  {
    id: 'cta',
    group: 'section',
    category: 'conversion',
    synonyms: ['call to action', 'button', 'llamada a la acción', 'botón'],
    schema: part('section.cta', {
      blockId: BLOCK_ID,
      eyebrow: EYEBROW,
      anchor: ANCHOR,
      title: string({ required: true }),
      text: text(),
      primaryLink: component(link),
      secondaryLink: component(link),
      media: media(['images']),
      group: GROUP,
    }),
    options: {
      variant: variant('banner', 'card'),
      ...presentation('cta', 'section', 'layout', 'align', 'tone', 'iconStyle'),
    },
    // Two links, one sprite entry each. The CSS and JS are those measured before the image, until its
    // renderer is (micelio-cms#470).
    cost: { css: 483, js: 931, island: null, icons: 2 * SPRITE_ENTRY },
    static: ITSELF,
  },
  {
    id: 'post-list',
    group: 'section',
    category: 'data',
    synonyms: ['blog', 'articles', 'posts', 'news', 'entradas', 'artículos', 'noticias'],
    schema: part('section.post-list', {
      blockId: BLOCK_ID,
      eyebrow: EYEBROW,
      anchor: ANCHOR,
      title: string(),
      category: relation('plugin::micelio.category'),
      tag: relation('plugin::micelio.tag'),
      count: integer({ required: true, min: 1, max: 12, default: 3 }),
      showExcerpt: boolean({ default: true }),
      sort: enumeration(['newest', 'oldest', 'alphabetical'], { default: 'newest' }),
      group: GROUP,
    }),
    options: {
      variant: variant('cards', 'list', 'featured'),
      ...presentation('post-list', 'section', 'columns', 'density', 'align', 'tone'),
    },
    cost: { css: 375, js: 790, island: null },
    static: 'Itself: the posts are rendered with the page.',
  },
  {
    id: 'newsletter',
    group: 'section',
    category: 'conversion',
    synonyms: ['subscribe', 'email', 'sign up', 'mailing list', 'suscripción', 'boletín', 'correo'],
    schema: part('section.newsletter', {
      blockId: BLOCK_ID,
      eyebrow: EYEBROW,
      anchor: ANCHOR,
      title: string(),
      text: text(),
      buttonLabel: string(),
      consentText: text(),
      successMessage: string(),
      placeholder: string(),
      group: GROUP,
    }),
    options: {
      variant: variant('inline', 'card'),
      ...presentation('newsletter', 'section', 'align', 'tone'),
    },
    module: 'newsletter',
    cost: { css: 814, js: 1593, island: null },
    static:
      'In static builds, the static form (`MycNewsletterStatic`). In dynamic mode the form submits ' +
      'only once hydrated (a known limitation, `docs/blocks.md`). Nothing when the `newsletter` ' +
      'module is off.',
  },
  {
    // Images with their captions and credits, in a page and in an article (micelio-cms#446): it
    // absorbs `slider`, whose layout is its `slider` variant. `items` replaces the bare `images` list.
    id: 'gallery',
    group: 'both',
    category: 'media',
    synonyms: [
      'carousel',
      'slider',
      'images',
      'photos',
      'lightbox',
      'carrusel',
      'galería',
      'fotos',
      'imágenes',
    ],
    schema: part('section.gallery', {
      blockId: BLOCK_ID,
      eyebrow: EYEBROW,
      anchor: ANCHOR,
      title: string(),
      items: component(slide, { repeatable: true, required: true }),
      group: GROUP,
    }),
    options: {
      variant: variant('grid', 'masonry', 'slider'),
      ...presentation('gallery', 'both', 'width', 'density', 'align', 'tone'),
    },
    // Measured: the History row of 2026-12-09 of `docs/performance.md` of micelio (micelio-cms#446,
    // measured again on 2026-12-10): JS 3884 (`bogota`) and 3888 (`starter`), the larger declared;
    // the island is the `lightbox` budget's 1567 B. The CSS stays the estimate of the old `gallery`
    // and `slider` added (425 + 1545): the row's 1413 is the core's rules alone, the same in both
    // themes, not the quantity of the first measure, as `hero`, `cta` and `pricing` keep theirs.
    // `docs/blocks.md`, "Gallery" and "Measured again since".
    cost: {
      css: 425 + 1545,
      js: 3888,
      island: {
        id: 'lightbox',
        budget: 'lightbox',
        js: 1567,
        kind: 'media',
        loadKb: 1.5,
        alternative: ['items'],
      },
    },
    static:
      'Every image as a link to its file, with its caption and credit; the `slider` variant shows ' +
      'its first slide, and its controls work once hydrated. The lightbox opens from a thumbnail ' +
      'once the island loads.',
  },
  {
    id: 'scene',
    group: 'section',
    category: 'media',
    synonyms: ['3d', 'model', 'modelo', 'escena'],
    schema: part('section.scene', {
      blockId: BLOCK_ID,
      eyebrow: EYEBROW,
      anchor: ANCHOR,
      model: media(['files'], { required: true }),
      poster: media(['images'], { required: true }),
      alt: string({ required: true }),
      title: string(),
      text: text(),
      group: GROUP,
    }),
    options: {
      variant: variant('background', 'inline'),
      ...presentation('scene', 'section', 'align', 'tone', 'height'),
    },
    cost: {
      css: 601,
      js: 1303,
      island: {
        id: 'scene',
        budget: 'scene',
        js: 154900,
        kind: '3d',
        loadKb: 151.3,
        alternative: ['poster', 'alt'],
      },
    },
    static: 'The required poster, with the alt text of the scene.',
  },
]
