// The entries of the block catalogue stored in a `shared.*` component (ADR-0018, section 6). A new
// `shared.*` block goes here, last or where the palette should list it; `contract/blocks.ts` joins them.
import { z } from 'zod'
import { presentation, variant } from './block-options'
import {
  BLOCK_ID,
  ITSELF,
  SPRITE_ENTRY,
  changelogEntry,
  comparisonColumn,
  comparisonRow,
  imageCredit,
  step,
  tab,
  tableColumn,
  tableRow,
} from './block-parts'
import type { Block } from './block-types'
import {
  boolean,
  component,
  enumeration,
  iconFields,
  integer,
  json,
  media,
  part,
  richtext,
  string,
  text,
} from './fields'

/**
 * The languages the server's highlighter registers (the maintainer's decision on micelio-cms#448:
 * highlight.js, its core with these languages; `micelio` generates its list from the highlighter, and
 * `shared.code` of `micelio-cms` stores the same enumeration).
 */
const CODE_LANGUAGES = [
  'bash',
  'shell',
  'javascript',
  'typescript',
  'json',
  'yaml',
  'xml',
  'css',
  'python',
  'sql',
  'diff',
  'dockerfile',
  'ini',
  'markdown',
] as const

/** The article blocks, in the catalogue's order; `prose`, `code`, `table`, `callout`, `steps`, `tabs`, `toc`, `comparison`, `changelog` are allowed in a page too. */
export const ARTICLE_BLOCKS: readonly Block[] = [
  {
    id: 'prose',
    group: 'both',
    category: 'writing',
    synonyms: ['text', 'rich text', 'markdown', 'paragraph', 'texto', 'párrafo'],
    schema: part('shared.rich-text', {
      blockId: BLOCK_ID,
      body: richtext(),
    }),
    options: {},
    cost: { css: 1895, js: 610, island: null },
    static:
      'Itself: the block needs no JavaScript. A Mermaid diagram inside it is the `mermaid` island, ' +
      'and shows its source until it loads.',
  },
  {
    // Its text and attribution are the fields of `section.testimonial` (micelio-cms#459), which stays
    // a block of its own. Here none is required: a quote stored before them has none.
    id: 'quote',
    group: 'article',
    category: 'writing',
    synonyms: ['blockquote', 'citation', 'pull quote', 'cita'],
    schema: part('shared.quote', {
      blockId: BLOCK_ID,
      quote: text(),
      author: string(),
      role: string(),
      sourceUrl: string({ regex: '^https?://\\S+$' }),
    }),
    options: { ...presentation('quote', 'article', 'width', 'align') },
    cost: { css: 293, js: 259, island: null },
    static: ITSELF,
  },
  {
    id: 'media',
    group: 'article',
    category: 'media',
    synonyms: ['image', 'video', 'file', 'figure', 'imagen', 'vídeo', 'archivo'],
    schema: part('shared.media', {
      blockId: BLOCK_ID,
      file: media(['images', 'files', 'videos']),
      caption: text(),
      credit: component(imageCredit),
    }),
    options: { ...presentation('media', 'article', 'width', 'ratio') },
    cost: { css: 543, js: 1400, island: null },
    static: ITSELF,
  },
  {
    id: 'playground',
    group: 'article',
    category: 'media',
    synonyms: [
      'code runner',
      'sandbox',
      'interactive',
      'run code',
      'ejecutar código',
      'interactivo',
    ],
    schema: part('shared.playground', {
      blockId: BLOCK_ID,
      runtime: enumeration(['python', 'sql', 'javascript'], { required: true }),
      code: text({ required: true, maxLength: 5000 }),
      expectedOutput: text({ maxLength: 5000 }),
      setup: text({ maxLength: 20000 }),
      caption: text(),
    }),
    options: { ...presentation('playground', 'article', 'height') },
    cost: {
      css: 633,
      js: 1758,
      island: {
        id: 'playground',
        budget: 'playground',
        js: 67645,
        kind: 'runtime',
        loadKb: 406.7,
        alternative: ['expectedOutput'],
      },
    },
    static: 'The highlighted code and its expected output.',
  },
  {
    // Code with a file name, highlighted lines and a caption (micelio-cms#448), highlighted on the
    // server. Every field is optional and none has a default. At save a `highlight` line must fall
    // inside `code` (`codeHighlightInvalid`).
    id: 'code',
    group: 'both',
    category: 'writing',
    synonyms: ['snippet', 'source', 'syntax', 'código', 'fragmento'],
    schema: part('shared.code', {
      blockId: BLOCK_ID,
      code: text(),
      language: enumeration(CODE_LANGUAGES),
      filename: string(),
      highlight: json(z.array(z.int().min(1))),
      caption: text(),
    }),
    options: { ...presentation('code', 'both', 'width') },
    // Measured on micelio-cms#448's renderer: the row of 2026-12-02 of `docs/performance.md` of
    // `micelio`. `docs/blocks.md`, "Code".
    cost: { css: 1240, js: 867, island: null },
    static:
      'Itself: the code is highlighted on the server and needs no JavaScript. A copy button, if the ' +
      'theme offers one, is a progressive enhancement and is absent without JavaScript.',
  },
  {
    // A table of data with a caption and header cells (micelio-cms#449). Every field is optional and
    // none has a default. At save each row has one cell per column (`tableCellsInvalid`).
    id: 'table',
    group: 'both',
    category: 'writing',
    synonyms: ['spreadsheet', 'rows', 'columns', 'tabla', 'filas', 'columnas'],
    schema: part('shared.table', {
      blockId: BLOCK_ID,
      caption: text(),
      columns: component(tableColumn, { repeatable: true }),
      rows: component(tableRow, { repeatable: true }),
      headerColumn: boolean(),
    }),
    options: { ...presentation('table', 'both', 'density', 'width') },
    // Its own measure is not declared yet: the cost of `pricing` as measured on `v0.4.0`, whose `table`
    // variant renders a table too. `docs/blocks.md`, "Table".
    cost: { css: 805, js: 1186, island: null },
    static:
      'Itself: a `<table>` with its `<caption>` and `scope` on its header cells, which scrolls ' +
      'inside its own box at phone width and needs no JavaScript.',
  },
  {
    // A note, a tip or a warning that stands out from the text (micelio-cms#464). `kind` is its
    // variant, stored under that name. At save a heading in `body` is refused
    // (`calloutHeadingInvalid`).
    id: 'callout',
    group: 'both',
    category: 'writing',
    synonyms: ['note', 'tip', 'warning', 'danger', 'admonition', 'nota', 'consejo', 'aviso'],
    schema: part('shared.callout', {
      blockId: BLOCK_ID,
      title: string(),
      body: richtext({ required: true }),
      ...iconFields({
        required: false,
        defaults: {
          note: 'info-circle',
          tip: 'bulb',
          warning: 'alert-triangle',
          danger: 'alert-octagon',
        },
      }),
    }),
    options: {
      variant: { ...variant('note', 'tip', 'warning', 'danger'), storedAs: 'kind' },
      ...presentation('callout', 'both', 'width', 'iconStyle'),
    },
    // Not measured yet (the renderer is the third pull request of micelio-cms#464): the CSS and JS of
    // `prose`, whose Markdown its `body` is and whose measured CSS holds the callout's. One icon,
    // chosen or the default. `docs/blocks.md`, "Callout".
    cost: { css: 1895, js: 610, island: null, icons: SPRITE_ENTRY },
    static: ITSELF,
  },
  {
    // An ordered list of steps, sometimes dated: a procedure (`numbered`) or the history of a
    // project (`timeline`), one block (micelio-cms#466).
    id: 'steps',
    group: 'both',
    category: 'writing',
    synonyms: [
      'timeline',
      'procedure',
      'instructions',
      'history',
      'pasos',
      'procedimiento',
      'cronología',
      'línea de tiempo',
    ],
    schema: part('shared.steps', {
      blockId: BLOCK_ID,
      items: component(step, { repeatable: true, required: true, min: 1 }),
    }),
    options: {
      variant: variant('numbered', 'timeline'),
      ...presentation('steps', 'both', 'iconStyle'),
    },
    // Not measured yet (the renderer is the third pull request of micelio-cms#466): the CSS and JS of
    // `feature-grid` in the row of 2026-12-22 of `docs/performance.md` of `micelio`, whose `numbered`
    // variant has a counter, and an icon by name, on each item too. The icon of one step.
    // `docs/blocks.md`, "Steps".
    cost: { css: 861, js: 1920, island: null, icons: SPRITE_ENTRY },
    static: 'Itself: an `<ol>` numbered by CSS counters, which needs no JavaScript.',
  },
  {
    // The same content for several cases, one panel each: a procedure per platform, or the same code
    // per language (micelio-cms#465). At save a heading in a tab's `body` is refused
    // (`tabsHeadingInvalid`): its `label` is the heading of its panel.
    id: 'tabs',
    group: 'both',
    category: 'writing',
    synonyms: ['pills', 'panels', 'platforms', 'pestañas', 'paneles', 'plataformas'],
    schema: part('shared.tabs', {
      blockId: BLOCK_ID,
      items: component(tab, { repeatable: true, required: true, min: 1 }),
    }),
    options: {
      variant: variant('tabs', 'pills'),
      ...presentation('tabs', 'both', 'iconStyle'),
    },
    // Not measured yet (the renderer and the island are the third pull request of micelio-cms#465):
    // the CSS and JS of `prose`, whose Markdown each `body` is, and the bytes of `lightbox`, as
    // `pricing-toggle` declares. The icon of one tab. `docs/blocks.md`, "Tabs".
    cost: {
      css: 1895,
      js: 610,
      island: {
        id: 'tabs',
        budget: 'tabs',
        js: 1567,
        kind: 'data',
        loadKb: 1.5,
        alternative: ['items'],
      },
      icons: SPRITE_ENTRY,
    },
    static:
      'Every panel in order, each under its label as a heading. The row of tabs appears once the ' +
      'island loads.',
  },
  {
    // The table of contents of a long page or article (micelio-cms#456). It stores no list: the
    // renderer builds it from the headings of the page, down to `depth`. The builder's panel has no
    // input for an integer, so `depth` is set in the Content Manager.
    id: 'toc',
    group: 'both',
    category: 'writing',
    synonyms: [
      'table of contents',
      'contents',
      'index',
      'outline',
      'tabla de contenidos',
      'contenido',
      'índice',
    ],
    schema: part('shared.toc', {
      blockId: BLOCK_ID,
      title: string(),
      depth: integer({ required: true, min: 2, max: 3, default: 3 }),
    }),
    options: { ...presentation('toc', 'both', 'density') },
    // Not measured yet (the renderer is the third pull request of micelio-cms#456): the CSS and JS of
    // `post-list`, a list of links under a heading too. `docs/blocks.md`, "Table of contents".
    cost: { css: 375, js: 790, island: null },
    static:
      'Itself: a list of links to the headings of the page, built on the server, which needs no ' +
      'JavaScript. A heading without an anchor is not listed.',
  },
  {
    // Options side by side: one column per option, one row per feature (micelio-cms#457). At save each
    // row has one cell per column and a `text` cell has its text (`comparisonCellsInvalid`).
    id: 'comparison',
    group: 'both',
    category: 'writing',
    synonyms: ['compare', 'versus', 'matrix', 'comparación', 'comparativa', 'comparar'],
    schema: part('shared.comparison', {
      blockId: BLOCK_ID,
      columns: component(comparisonColumn, { repeatable: true, required: true, min: 1 }),
      rows: component(comparisonRow, { repeatable: true, required: true, min: 1 }),
    }),
    options: {
      variant: variant('table', 'cards'),
      ...presentation('comparison', 'both', 'width'),
    },
    // Not measured yet (the renderer is the third pull request of micelio-cms#457): the CSS and JS
    // `table` declares, a `<table>` too. The icons beside `yes`, `no` and `partial` are the core's, not
    // a field, so `cost.icons` is absent. `docs/blocks.md`, "Comparison".
    cost: { css: 805, js: 1186, island: null },
    static:
      'Itself: a `<table>` whose cells are text, with a decorative icon beside yes, no and partial. ' +
      'In `cards` the same table reflows by CSS at phone width. It needs no JavaScript.',
  },
  {
    // Release notes, one entry per version (micelio-cms#450). The entries are stored in the order the
    // editor wrote them; the renderer shows the newest first, by `date`. The builder's panel has no
    // input for a date or for a list inside an item, so `date` and `tags` are set in the Content Manager.
    id: 'changelog',
    group: 'both',
    category: 'writing',
    synonyms: [
      'release notes',
      'releases',
      'versions',
      "what's new",
      'notas de versión',
      'versiones',
      'novedades',
      'registro de cambios',
    ],
    schema: part('shared.changelog', {
      blockId: BLOCK_ID,
      entries: component(changelogEntry, { repeatable: true, required: true, min: 1 }),
    }),
    options: { ...presentation('changelog', 'both', 'density', 'width') },
    // Not measured yet (the renderer is the third pull request of micelio-cms#450): the CSS and JS of
    // `prose`, whose Markdown the `body` of each entry is. `docs/blocks.md`, "Changelog".
    cost: { css: 1895, js: 610, island: null },
    static:
      'Itself: the entries, newest first, each with its version, its date and its tags as text. It ' +
      'needs no JavaScript.',
  },
]
