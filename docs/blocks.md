# Block catalogue

The blocks a page is made of, as a contract ([ADR-0018](https://github.com/bogd3v/micelio/blob/main/docs/adr/0018-blocks-as-a-contract.md)): each block has a stable `id`, the `schema` of the Strapi component that stores its content, its presentation `options`, its `cost`, its `static` alternative and its `category`, and optionally the `module` of `site.modules` it needs and the `synonyms` the palette's search matches ([Categories](#categories)). The catalogue is the builder's palette and the theme creator's reference.

The first catalogue was the 19 blocks of ADR-0018, section 6, read from `micelio-cms` `v0.4.0`; it has 26 now: `rich-text` (`section.rich-text`, the page's Markdown section) left it and `prose` (`shared.rich-text`) is the one block for running Markdown text, allowed in a page and in an article ([Prose](#prose), micelio-cms#445), `slider` (`shared.slider`) left it for the `slider` variant of `gallery`, which takes captions and credits and is allowed in both zones ([Gallery](#gallery), micelio-cms#446), `reusable` (`section.reusable`) references a reusable block ([Reusable](#reusable), ADR-0022), `code` (`shared.code`) shows code with a file name, highlighted lines and a caption ([Code](#code), micelio-cms#448), `table` (`shared.table`) is a table of data with a caption and header cells ([Table](#table), micelio-cms#449), `callout` (`shared.callout`) is a note, a tip or a warning that stands out from the text ([Callout](#callout), micelio-cms#464), `steps` (`shared.steps`) is an ordered list of steps, a procedure or a project's history ([Steps](#steps), micelio-cms#466), `tabs` (`shared.tabs`) shows one panel per platform or language ([Tabs](#tabs), micelio-cms#465), `toc` (`shared.toc`) is a table of contents ([Table of contents](#table-of-contents), micelio-cms#456), `comparison` (`shared.comparison`) shows options side by side ([Comparison](#comparison), micelio-cms#457), and `changelog` (`shared.changelog`) is release notes, one entry per version ([Changelog](#changelog), micelio-cms#450). It changes no block's content: the components stay in `micelio-cms` until the cut-over of release line 0.7. The presentation options of the vocabulary ([below](#presentation-options)) are the one addition.

## Where it lives

| File                          | What it is                                                                                                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `contract/blocks.ts`          | The catalogue, the source of truth: `BLOCKS` joins the entries of the next two files and holds `reusable`, its last one. Everything else imports the catalogue from here       |
| `contract/section-blocks.ts`  | The entries stored in a `section.*` component, `gallery` included                                                                                                              |
| `contract/article-blocks.ts`  | The entries stored in a `shared.*` component, the ones allowed in both zones (`prose`, `code`, `table`, `callout`, `steps`, `tabs`, `toc`, `comparison`, `changelog`) included |
| `contract/block-parts.ts`     | What the entries share: the parts (`section.link`, `shared.image-credit`) and the fields every block or section has (`blockId`, `eyebrow`, `anchor`, `group`)                  |
| `contract/block-options.ts`   | `variant` and `presentation`, with which an entry declares its options                                                                                                         |
| `contract/block-types.ts`     | The types of an entry, the modules of a site and the categories of the palette ([Categories](#categories))                                                                     |
| `contract/fields.ts`          | The builders the fields are written with (zod)                                                                                                                                 |
| `contract/options.ts`         | The presentation options vocabulary: the eleven names and their values                                                                                                         |
| `contract/blocks.schema.json` | Generated: the JSON Schema of each block's content as the content API answers it, published as `./blocks.schema.json`                                                          |
| `docs/blocks.md`              | This file. The reference below the marker is generated; the rest is written by hand                                                                                            |
| `GET /micelio/blocks`         | The catalogue for the admin panel, with each block's JSON Schema ([`docs/api.md`](api.md))                                                                                     |

```bash
npm run blocks:generate   # rewrite contract/blocks.schema.json and the reference below
npm run lint:blocks       # fail when either drifts from contract/blocks.ts (part of npm run lint)
```

When an instance boots with a catalogue that differs from the one it last booted with, the plugin runs the `blockCatalogueChanged` hook with the ids of the blocks added, changed and removed ([`docs/hooks.md`](hooks.md)); a fresh instance announces every block as added.

**Where a new block goes.** Its entry goes in the list of its component's category: `contract/section-blocks.ts` for `section.*`, `contract/article-blocks.ts` for `shared.*`, last in the list or where the palette and the reference should show it. Its `group` says the zones, not the file: a block allowed in both has `both`. Then:

- its parts (nested components) go in `contract/block-parts.ts`, each with its documentation comment;
- its options are declared in the entry: `variant(...)` for its own, `presentation(...)` for names of the vocabulary. A new name or value goes in `contract/options.ts`;
- its `category` is set in the entry, and its `synonyms` if it has other names ([Categories](#categories));
- `npm run blocks:generate` writes the schema and the reference, in the same pull request.

A change to the catalogue follows ADR-0018, section 2: a new block, option, option value or optional field is a MINOR; removing or renaming one, or a new required field without a content migration, is a MAJOR (before 1.0.0, a `0.y`).

## Categories

Every entry has a `category`, where the builder's palette lists it whatever zone it is allowed in (#210): one of `structure`, `writing`, `media`, `data`, `conversion` and `people`, in the order the palette shows them (`BLOCK_CATEGORIES`, `contract/block-types.ts`). `group` stays the zone a block is allowed in. An entry may add `synonyms`: other words for the block, in English and Spanish and in lower case, that the palette's search matches as it matches the name ("carousel" and "carrusel" find `gallery`, "accordion" finds `faq`); the search ignores case and accents. Both are metadata of the entry, not content: neither is in `contract/blocks.schema.json`, which describes what a block stores, nor in the fingerprint `blockCatalogueChanged` compares, so they change no stored block. `GET /micelio/blocks` answers them ([`docs/api.md`](api.md)) and the reference below lists them. Adding them was a MINOR of the contract (ADR-0018, section 2); a new block's entry sets its own `category`.

| Category     | Blocks                                                                                          |
| ------------ | ----------------------------------------------------------------------------------------------- |
| `structure`  | `hero`, `feature-grid`, `media-showcase`, `reusable`                                            |
| `writing`    | `prose`, `quote`, `code`, `table`, `callout`, `steps`, `tabs`, `toc`, `comparison`, `changelog` |
| `media`      | `media`, `gallery`, `scene`, `playground`                                                       |
| `data`       | `stats`, `post-list`                                                                            |
| `conversion` | `cta`, `pricing`, `newsletter`, `faq`, `logo-cloud`                                             |
| `people`     | `testimonials`                                                                                  |

`reusable` has a category because every entry has one, but the palette never lists it under it: a reference is inserted from the site's reusable blocks ([Reusable](#reusable)).

## Presentation options

A block's `options` are a closed set of presentation values (ADR-0018, section 1). `variant` is the block's own set. It is stored as `variant`, except in `callout`, whose set is stored as `kind`: the entry says so (`storedAs`), and the content, the save, a site's defaults and the problem details use that name. The rest come from one vocabulary, `contract/options.ts`: eleven names with short value sets, each with a default (in bold below) that keeps today's content valid. A block declares which names it exposes (the reference below lists them per block) and offers all of a name's values, less the two withheld below. The vocabulary is the only place a value is written; a theme styles each value and may restyle it, and how it does so is in `docs/themes/` of `micelio`.

| Option         | Values, in the artboard's order (default in bold) | Exposed by                                                                                                                               |
| -------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `layout`       | **`centered`**, `split`, `stacked`                | `hero`, `cta`, `testimonials`                                                                                                            |
| `width`        | **`prose`**, `wide`, `full`                       | `callout`, `changelog`, `code`, `comparison`, `gallery`, `media`, `quote`, `table`                                                       |
| `columns`      | `2`, **`3`**, `4`, `6`                            | `feature-grid`, `stats`, `pricing`, `logo-cloud`, `testimonials`, `post-list`                                                            |
| `density`      | **`comfortable`**, `compact`                      | `feature-grid`, `gallery`, `logo-cloud`, `testimonials`, `faq`, `post-list`, `table`, `toc`, `changelog`                                 |
| `align`        | **`start`**, `center` (there is no `end`)         | `quote` and the thirteen page sections other than `reusable`                                                                             |
| `tone`         | **`default`**, `raised`, `accent`                 | the thirteen page sections other than `reusable`                                                                                         |
| `ratio`        | **`16:9`**, `4:3`, `1:1`, `auto`                  | `media`, `media-showcase`                                                                                                                |
| `height`       | `s`, **`m`**, `l`, `full`                         | `hero`, `scene`, `playground`                                                                                                            |
| `iconStyle`    | **`outline`**, `filled`                           | every block with an icon field ([Icons](#icons)): `hero`, `feature-grid`, `media-showcase`, `pricing`, `cta`, `callout`, `steps`, `tabs` |
| `iconPosition` | **`start`**, `end`, `only`                        | no block: a field of the `section.link` part ([Link](#link))                                                                             |
| `treatment`    | **`original`**, `monochrome`                      | `logo-cloud` ([Logo cloud](#logo-cloud))                                                                                                 |

`tone` and `align` are on the thirteen page sections (`page.sections`) that have options: `reusable` has none of its own ([Reusable](#reusable)). A `scene` offers them only in its `inline` variant: its `background` variant paints its own poster, and a save that sets either on it (a `scene` with no `variant` takes `background`) is refused with `blockOptionInvalid` unless the value is the option's default, the only value allowed (the content API stores both on a `scene`). The builder leaves both out of a new `background` scene, so a site's default of either never reaches it.

Two values are withheld: `width: full` from the article blocks (`media`, `quote`) and `columns: 6` from every block but `logo-cloud`; the reference lists the values each block offers.

Each is stored in the block's component (`iconPosition` in the link's) as an optional Strapi `enumeration` with its default, so content saved before the option existed stays valid and renders as the default. The default is the value the block renders today, so content saved before keeps its look. Values are strings: `columns: 3` and `columns: "3"` are the same value, and a number outside the set is refused.

**Validation at save.** On `create`, `update` and `clone` (the Content Manager's duplicate) of any type with a dynamic zone, the plugin checks every option in the blocks the data names and refuses the save with `blockOptionInvalid` ([`docs/api.md`](api.md#errors)) when a block does not expose the option or the value is not one the block offers: the problem detail names the block, the option and the allowed values. The exception is a field of the block's own schema that has an option's name: it is content, never checked as an option (`columns` of `table`, [Table](#table)). An absent or `null` option takes its default. Stored content is not re-checked, and a component that is not a block of the catalogue is left alone. The components must declare the attributes (the host's, or `micelio-cms`'s once it adds them: the components of `v0.4.0` store only `variant`), or Strapi refuses the unknown key first.

**What a site manages.** The catalogue is the core's and read only; a site manages a layer on top
of it (the Block catalogue page, [`docs/operate/block-catalogue.md`](operate/block-catalogue.md)):
whether a block is enabled, the page types it is allowed in, the options a new block starts with
and its label in the palette. A default is checked against this file's values when it is saved and
is refused with `blockOptionInvalid` if the block does not offer it, so a site cannot make a block
start with something the save would refuse. A stored default that a later release withdraws falls
back to the core's.
The merged view is `GET /micelio/blocks?site=` ([`docs/api.md`](api.md#block-catalogue)).

Adding an option to a block, or a value to an option, changes the block's fingerprint, so `blockCatalogueChanged` runs with the block in `changed` on the next boot.

## Instance ids

Every block has a `blockId` and every repeatable item an `itemId`, less the badges of a feature ([Feature grid](#feature-grid)), the prices of a plan ([Pricing](#pricing)), the cells of a comparison ([Comparison](#comparison)) and the tags of a changelog's entry ([Changelog](#changelog)) (ADR-0018, section 1; the catalogue `id` names a kind of block, these name one instance of it). `id` is reserved by Strapi, hence the names. Both are opaque strings (a UUID when the plugin makes one) and optional in the schema, so content saved before them stays valid; `micelio-cms` fills the stored content in a boot migration.

**Generation at save.** On `create`, `update` and `clone` of any type with a dynamic zone, the plugin gives a block of the data that has no `blockId` one that is unique in its zone, and an item directly under a block that has no `itemId` one that is unique in its parent block; the ids of a list inside an item (the features of a plan) are not filled in. On `update` the ids stored in the draft win over what the save writes: an edit that sends another id at a block's or item's place keeps the stored one, a save that omits them keeps them, and a reorder moves each id with its block. An id that no stored entry holds is kept only when it is unique, so an import or a duplicate restores the ids it carries. A component that does not declare the field is left alone. A page template keeps neither id, so a page made from one gets its own. The builder hides both fields: editors never see them, its duplicate of a block carries neither id, and it takes in the ids a save answers, so a block added in a session keeps its id when it is moved and saved again.

## Eyebrow and anchor

The twelve sections whose renderer uses `SectionHead` (`hero`, `feature-grid`, `stats`, `logo-cloud`, `testimonials`, `pricing`, `faq`, `cta`, `post-list`, `newsletter`, `gallery`, `scene`) have two optional strings next to `blockId`: `eyebrow`, a short line above the heading, and `anchor`, the id a link or a table of contents points at the section by. The anchor is explicit and never derived from the title, so an edited title breaks no link. Adding them is a MINOR of the contract; a section without them renders as before. `media-showcase` has the `eyebrow` alone: it does not use `SectionHead`, so it takes no `anchor` ([Media showcase](#media-showcase)).

**Validation at save.** On `create`, `update` and `clone` the plugin refuses a save whose `anchor` is not a kebab-case slug (lowercase letters and digits joined by single hyphens), or that an earlier block of the page already uses, with `sectionAnchorInvalid` ([`docs/api.md`](api.md#errors)): the problem detail names the zone and position of the block. An absent, `null` or empty anchor is no anchor. Stored content is not re-checked.

## Hero

`hero` has two media fields, and the variant says which one it reads (micelio-cms#460): `centered` and `split` read `media`, their image or video; `full-bleed` reads `background`. Both are optional in every variant and the save checks neither against the variant, so a `full-bleed` hero stored with only `media` stays valid; a later release of `micelio-cms` moves that file to `background`.

`badge` (`section.hero-badge`) is a short label above the title: a `text` and an optional `icon`, decorative beside it ([Icons](#icons)). Both are optional, and the badge renders only with a `text`. Adding `badge` and `background` is a MINOR of the contract.

The renderer is the third pull request of micelio-cms#460, in `micelio`: until it ships, `badge` and `background` are stored and not rendered, and `full-bleed` paints `media`.

## Feature grid

`feature-grid` (`section.feature-grid`) holds three to six `section.feature-item` entries (micelio-cms#461). Beside `title` and `text` each has three optional fields:

- `icon`, a name of the icon catalogue ([Icons](#icons)), decorative beside the title and drawn in the block's `iconStyle`. It was an upload before; retyping it is a MAJOR of the contract (before 1.0.0, a `0.y`). A feature has no `customIcon`: its icon is decorative (ADR-0021, section 7).
- `link`, a [link](#link).
- `badges`, a list of `shared.badge`: a required `label`, an optional `url` (the addresses a link takes) and an `icon` or a `customIcon`, an uploaded image, never both. A technology mark is a brand's own mark, which is why a badge takes an upload. The JSON Schema says the exclusion as `not`. The plugin does not check it at save; `micelio-cms` refuses a badge with both. An SVG uploaded as a `customIcon` is checked at save against the element rules of ADR-0021, section 4, as a logo's is ([SVG images at save](#logo-cloud)). A badge has no `itemId`.

The variant `numbered` joins `grid` (the default), `list` and `bento`. The builder's panel edits an item's icon and link but not its `badges`, a list inside an item: they are edited in the Content Manager, and a save of the builder keeps them.

The change is made in four pull requests, and this catalogue is the second: `micelio-cms` stores `link` and `badges`, and still stores `icon` as an upload, with neither `numbered` nor `iconStyle`, until its fourth, whose boot migration drops the uploads. The renderer is the third, in `micelio`: until it ships, `link` and `badges` are stored and not rendered.

## Media showcase

`media-showcase` (`section.media-showcase`) is an image or a video with a title and a Markdown `text`. Two optional fields add to them (micelio-cms#463):

- `eyebrow`, a short line above the title. The block takes no `anchor`: it does not use `SectionHead` ([Eyebrow and anchor](#eyebrow-and-anchor)).
- `bullets`, a list of `section.media-bullet`: the `text` of the point (required; Strapi checks it when the page is published, not when a draft is saved) and an optional `icon`, a name of the icon catalogue ([Icons](#icons)), decorative beside the text and drawn in the block's `iconStyle`. The plugin fills each bullet's `itemId` at save ([Instance ids](#instance-ids)).

Adding them is a MINOR of the contract; a block without them renders as before. The renderer is the third pull request of micelio-cms#463, in `micelio`: until it ships, both are stored and not rendered, and the block keeps the CSS and JS measured without them.

## Call to action

`cta` (`section.cta`) is a title with a text and up to two links ([Link](#link)). `media` adds one optional image, an illustration (micelio-cms#470); its alternative text is the one the media library stores. The field declares images only, no video, but Strapi does not check the type of the file at save.

Adding it is a MINOR of the contract; a block without it renders as before. The renderer is the third pull request of micelio-cms#470, in `micelio`: until it ships, the image is stored and not rendered, and the block keeps the CSS and JS measured without it.

## Logo cloud

`logo-cloud` (`section.logo-cloud`) holds `section.logo` entries: an `image`, a `name` and an optional `url`. The image is the brand's own mark, an SVG or a raster file, so a logo has no `customIcon` (ADR-0021, section 7). `treatment` says how the marks are drawn (micelio-cms#455): `original` adds no rule of the core, so the theme decides (`bogota` draws them gray at rest), and `monochrome` draws them in shades of gray whatever the theme does. Adding it is a MINOR of the contract; a block without it renders as before. The renderer is the third pull request of micelio-cms#455, in `micelio`; a `micelio` without it draws `monochrome` as `original`.

**SVG images at save.** On `create`, `update` and `clone` of any type with a dynamic zone, the plugin reads the file of each logo of a `logo-cloud`, and of the `customIcon` of each badge of a [`feature-grid`](#feature-grid), in the data whose stored type is `image/svg+xml`, and refuses the save with `logoSvgInvalid` ([`docs/api.md`](api.md#errors)) when it breaks an element rule of ADR-0021, section 4: the problem detail names the zone, the position, the block, the logo (or the item and its badge) and the `rule`. A raster image is not read. The rules of a glyph (its `viewBox`, its colours, its size) are not those of these images. The check refuses a save that was accepted before, so adding it is a breaking change (before 1.0.0, a `0.y`).

| `rule`           | What the file has                                                                                                                                                                                          |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `script`         | A `<script>` element                                                                                                                                                                                       |
| `style`          | A `<style>` element or an `xml-stylesheet` instruction; a `style` attribute is allowed                                                                                                                     |
| `image`          | An `<image>` element                                                                                                                                                                                       |
| `foreignObject`  | A `<foreignObject>` element                                                                                                                                                                                |
| `a`              | An `<a>` element                                                                                                                                                                                           |
| `externalUse`    | A `<use>` whose `href` is not a fragment (`#name`) of the file                                                                                                                                             |
| `eventAttribute` | An attribute whose name starts with `on`                                                                                                                                                                   |
| `xlinkHref`      | An `xlink:href` attribute, whatever its prefix                                                                                                                                                             |
| `dataUrl`        | A `data:` URL in an attribute                                                                                                                                                                              |
| `id`             | An `id` or `xml:id` attribute; drawing tools write one on layers, so export the image without them; a mark that needs one, for a gradient, goes in as a raster image                                       |
| `notSvg`         | Markup that does not parse as SVG, or that cannot be checked: a compressed file, an encoding other than UTF-8, US-ASCII or ISO-8859-1, a document type with declarations, a root without the SVG namespace |
| `unreadable`     | Nothing: the file could not be read from the media library (missing, or no answer from the storage in 10 seconds); the server log has the cause                                                            |

Stored content is not re-checked: an image stored before the rule keeps rendering, as an `<img>`, which runs no script, until a save writes its block again. A file replaced in the media library is checked at the next such save. The dry run and the apply of an import check the files of the archive too.

## Newsletter consent

`newsletter` (`section.newsletter`) has three optional fields beside `title`, `text` and `buttonLabel`: `consentText`, the legal sentence a visitor accepts beside a checkbox (Ley 1581, GDPR), and `successMessage` and `placeholder`, the sentence after a subscription and the hint of the address field. There is no default for any of them: a consent text is a node's own wording, and an empty `successMessage` or `placeholder` leaves the frontend's own string. Adding them is a MINOR of the contract; a newsletter without them renders as before.

**Warning at save.** On `create`, `update` and `clone` of any type with a dynamic zone, a `newsletter` block of the data whose `consentText` is absent, `null` or blank gets one line of the server log at `warn`, naming the type, the zone and the position (`[micelio] the newsletter block at api::page.page sections.2 has no consentText; ...`). The save is never refused and the text is never filled in. Stored content is not re-checked.

## FAQ

`faq` (`section.faq`) holds `section.faq-item` entries (`question`, `answer`, and the optional `defaultOpen`). `defaultOpen` is a boolean, `false` by default: a `true` item renders its native `<details>` open. An item stored before the field existed returns `null` until it is saved again, and the frontend reads `null` as closed. Adding it is a MINOR of the contract. `variant` (`list`, `two-columns`), `density`, `align` and `tone` were already in the entry.

## Prose

`prose` (`shared.rich-text`) is the one block for running Markdown text, allowed in a page's zone and in an article's (its `group` is `both`). It replaces `rich-text` (`section.rich-text`), which left the catalogue: the component stays registered in `micelio-cms` for one release, and a page that holds one keeps rendering, but the plugin no longer knows it as a block (it takes no block setting, has no cost line and its body is not checked).

**Heading levels at save.** A page already has its `h1`, so a `prose` body is validated by position: its first heading is an `h2` (a body that opens with an `h1` fails, as one that opens at `h3` or below does), there is no `h1` after it, and a heading is at most one level below the one before it (`h2` to `h4` fails; going back up, `h4` to `h2`, does not). Headings are ATX (`## Title`) or setext (`Title` over `---`) and a heading inside a fenced code block is not one. A body with no heading is sound, and so is an absent, `null` or empty one. On `create`, `update` and `clone` the plugin refuses a save that breaks it with `proseHeadingInvalid` ([`docs/api.md`](api.md#errors)): the problem detail names the zone and position of the block and the heading, with its level and its line in the body. The dry run and the apply of an import check it too. Stored content is not re-checked.

## Quote

`quote` (`shared.quote`) is a quotation in an article's or the About page's zone, with the text and attribution fields of a testimonial (`section.testimonial`): `quote` (the text), `author`, `role` and `sourceUrl`, the `http` or `https` address it was taken from (micelio-cms#459). They stay two blocks. In a testimonial `quote` and `author` are required; here every field is optional and none has a default. The pattern of `sourceUrl` is an attribute of the component, so Strapi checks it when the article is published, not when a draft is saved. Its presentation options are `width` and `align`.

The four fields replace `title` and `body`: `body` was the quotation and `title` its author. Renaming a field is a MAJOR of the contract (ADR-0018, section 2). `micelio-cms` stores both sets. The boot migration of the last pull request of micelio-cms#459 copies `body` to `quote` and `title` to `author` and retires the old fields: they stay in the schema for one release, empty and closed to writes, and are deleted after it. Until the migration a stored quote may have only `title` and `body`, so an integration that reads quotes reads both sets.

## Groups

Every page section (the blocks whose `group` is `section`, `reusable` included, and `gallery`, a `section.*` component in both zones) has an optional `group` key, the part `section.group` with two required fields: `groupId`, an opaque string unique in the page, and `tone`, a value of the `tone` option (`default`, `raised`, `accent`) with no default (ADR-0022, section 2). Consecutive blocks that share a `groupId` form one band on the surface of its `tone`; the sequence stays one flat list, so a block keeps its `blockId` and position (ADR-0019 is unaffected). Groups are one level: a block has one key, so a member is never a group. The article blocks, `prose`, `code`, `table`, `callout`, `steps`, `tabs`, `toc`, `comparison` and `changelog` take no key; `gallery` keeps its key in an article too, since it is one component. Adding it is a MINOR of the contract; a block without it renders as before.

**Validation at save.** On `create`, `update` and `clone` the plugin refuses with `blockGroupInvalid` ([`docs/api.md`](api.md#errors)) a save where a `groupId` appears in two separate runs (a block of another group, of none, or a host's own component sits between its members, or it is in two zones) or two members of one `groupId` set different `tone`s; the problem detail names the position of the refused block and the earlier member. A key that is absent, `null` or has an empty `groupId` makes no member. A group of one is valid, so removing a block never makes a save fail. A member's own `tone` option is ignored while it is in the group, not refused: it keeps its value. The dry run and the apply of an import check it too. Stored content is not re-checked.

## Code

`code` (`shared.code`) shows code with a file name, highlighted lines and a caption, allowed in a page's zone and in an article's (its `group` is `both`; micelio-cms#448). Every field is optional and none has a default. `language` enumerates the languages the server's highlighter registers (highlight.js, run on the server only): `bash`, `shell`, `javascript`, `typescript`, `json`, `yaml`, `xml`, `css`, `python`, `sql`, `diff`, `dockerfile`, `ini` and `markdown`. `highlight` is a list of line numbers, counted from 1; an editor may type a range (`2-3, 7`), but what is stored is the list. Its one presentation option is `width`, with the values of the vocabulary: because the block is in both zones, an article is offered `full` too.

**Highlighted lines at save.** On `create`, `update` and `clone`, and in the dry run and the apply of an import, the plugin refuses with `codeHighlightInvalid` ([`docs/api.md`](api.md#errors)) a `highlight` that is not a list or has an entry that is not a whole number from 1 to the number of lines of `code`. A final line break does not open another line, and a `highlight` with a line and no `code` is refused. `null`, an absent `highlight` and an empty list are no lines and are accepted.

Its `cost` is measured on the renderer of micelio-cms#448, as the row of 2026-12-02 of `docs/performance.md` of `micelio` records ([How cost is measured](#how-cost-is-measured)).

## Table

`table` (`shared.table`) is a table of data with a caption and header cells, allowed in a page's zone and in an article's (its `group` is `both`; micelio-cms#449). Every field is optional and none has a default. `columns` is a repeatable `shared.table-column`, each with the header `label` of its column and the `align` of its cells (`start` or `center`); `rows` is a repeatable `shared.table-row`, whose `cells` is a list of strings, one per column, in the order of the columns. `headerColumn` makes the first column a header. Its presentation options are `width` and `density`, with the values of the vocabulary: because the block is in both zones, an article is offered `width: full` too. Its `columns` field has the name of the vocabulary's `columns` option, which the block does not expose: a field the block's own schema declares is content, so the save does not check it as an option, a page template keeps it as items and the builder sends it.

**Cells at save.** On `create`, `update` and `clone`, and in the dry run and the apply of an import, the plugin refuses with `tableCellsInvalid` ([`docs/api.md`](api.md#errors)) a row whose number of cells is not the number of the block's columns, naming the row. A `cells` that is `null`, absent or not a list is a row of no cells, and a block with no `columns` has none. A block with no rows, or with no `rows` at all, is accepted.

Its own measure is not declared yet: it declares the cost of `pricing` as measured on `v0.4.0`, whose `table` variant renders a table too.

## Callout

`callout` (`shared.callout`) is a note, a tip or a warning that stands out from the text, allowed in a page's zone and in an article's (its `group` is `both`; micelio-cms#464). `kind` (`note`, `tip`, `warning`, `danger`; `note` by default) is its variant, stored under that name ([Presentation options](#presentation-options)): required, like the `variant` of a section, and shown as text, so the meaning never rests on colour. `body` is Markdown and required; `title` is optional. Strapi checks the two required fields when the page is published, not when a draft is saved. Its other options are `width`, which `micelio-cms` does not store yet and an article is offered with `full` too, because the block is in both zones, and `iconStyle`.

`icon` is an optional name of the icon catalogue ([Icons](#icons)), decorative beside the text. While it is empty the frontend draws the core's icon for the `kind`, which the entry declares and nothing stores: `info-circle` for a `note`, `bulb` for a `tip`, `alert-triangle` for a `warning` and `alert-octagon` for a `danger`.

**No heading in the body, at save.** A callout sits inside the text and opens no section of the page. On `create`, `update` and `clone`, and in the dry run and the apply of an import, the plugin refuses with `calloutHeadingInvalid` ([`docs/api.md`](api.md#errors)) a `body` with a heading of any level, naming the first one with its level and its line. Headings are ATX (`## Title`) or setext (`Title` over `---` or `===`, also when the title starts with markup or a digit, as `**Careful**`), and one inside a fenced code block is not a heading. The check reads the body line by line, so it does not find a heading inside a quote or a list, one written as HTML, or a setext one whose title starts with `<` or `|`. It also takes a `---` right under a continuation line of a list or a quote for a heading, and refuses it: leave a blank line before the `---`. An absent, `null` or empty body has none. Stored content is not re-checked.

Adding the block is a MINOR of the contract. The renderer is the third pull request of micelio-cms#464, in `micelio`: until it ships, a callout is stored and not rendered. Its cost is not measured until then: it declares the CSS and JS of `prose`, whose Markdown its `body` is and whose measured CSS holds the callout's rules.

## Steps

`steps` (`shared.steps`) is an ordered list of steps, sometimes dated: a procedure or the history of a project, allowed in a page's zone and in an article's (its `group` is `both`; micelio-cms#466). `variant` is `numbered` (the default) or `timeline`; its other option is `iconStyle`. `items` is a repeatable `shared.step`, at least one, in the order the page shows them; Strapi checks that minimum and the required fields when the page is published, not when a draft is saved. Each step has:

- `title` and `text`, both required and plain text;
- `icon`, an optional name of the icon catalogue ([Icons](#icons)), decorative beside the title: an empty one draws none;
- `date`, an optional calendar day (`2026-01-31`), with no time. It is stored in both variants and rendered only in `timeline`. Nothing sorts the steps by it. The builder's panel has no input for it: the Content Manager's form does, and a save in the builder keeps it. A page template never keeps it.

The plugin fills each step's `itemId` at save ([Instance ids](#instance-ids)). The block has no `HowTo` structured data: search engines withdrew it.

Adding the block is a MINOR of the contract. The renderer is the third pull request of micelio-cms#466, in `micelio`: until it ships, the block is stored and not rendered. Its cost is not measured until then: it declares the CSS and JS of `feature-grid` as the row of 2026-12-22 of `docs/performance.md` of `micelio` records them (861 B and 1920 B), because its `numbered` variant has a counter, and an icon by name, on each item too.

## Tabs

`tabs` (`shared.tabs`) is the same content for several cases, one panel each: a procedure per platform, or the same code in several languages. It is allowed in a page's zone and in an article's (its `group` is `both`; micelio-cms#465). `variant` is `tabs` (the default) or `pills`; its other option is `iconStyle`. `items` is a repeatable `shared.tab`, at least one, in the order the page shows them; Strapi checks that minimum and the required fields when the page is published, not when a draft is saved. Each tab has:

- `label`, required: the name of the tab, and the heading of its panel in the static alternative;
- `body`, required: the panel, in Markdown with no headings;
- `icon`, an optional name of the icon catalogue ([Icons](#icons)), decorative beside the label: an empty one draws none.

The plugin fills each tab's `itemId` at save ([Instance ids](#instance-ids)). A tab holds no blocks: Strapi does not nest dynamic zones (ADR-0022).

**No heading in a body, at save.** A tab's `label` is the heading of its panel, so a heading inside the `body` would break the outline of the page. On `create`, `update` and `clone`, and in the dry run and the apply of an import, the plugin refuses with `tabsHeadingInvalid` ([`docs/api.md`](api.md#errors)) a `body` with a heading of any level, naming the first one with its tab (`item`, from 0), its level and its line in that body. What counts as a heading is what counts in the body of a [callout](#callout), with the same limits. Stored content is not re-checked.

It declares the `tabs` island (budget `tabs`, kind `data`), which builds the row of tabs. Its static alternative is `items`: without JavaScript, and until the island loads, the page shows every panel in order, each under its label as a heading. A page whose `tabs` block has no items is refused at send to review, publish and republish with `islandAlternativeMissing` ([Islands](#islands)).

Adding the block is a MINOR of the contract. The renderer and the island are the third pull request of micelio-cms#465, in `micelio`: until it ships, the block is stored and not rendered. Its cost is not measured until then: it declares the CSS and JS of `prose`, whose Markdown each `body` is, and for the island the 1567 B (1.5 kB, so it loads in view) of `lightbox`, as [Pricing](#pricing) does. The update that declares the measured bytes adds `tabs: 'tabs'` to the `ISLAND_BUDGETS` of `scripts/blocks/cost.mjs`, since the entry stops the script on a build of `micelio` without that budget.

## Table of contents

`toc` (`shared.toc`) is the table of contents of a long page or article, allowed in a page's zone and in an article's (its `group` is `both`; micelio-cms#456). It stores no list: the renderer builds it on the server from the headings of the page, so it cannot drift from them. A heading without an anchor is not listed, and nothing follows the scroll. Beside `blockId` it has two fields:

- `title`, an optional heading for the list;
- `depth`, the deepest heading level to list: `2` or `3`, required, `3` by default. It is a number, as the `count` of a `post-list` is. The builder's panel has no input for it: the Content Manager's form does, and a save in the builder keeps it.

Strapi checks the maximum of `depth` on every save, but its minimum and that it is set only when the page is published, so a draft may hold a `depth` below 2 or `null`: a renderer that shows drafts reads either as `3`. Its presentation option is `density`, which `micelio-cms` does not store yet.

Adding the block is a MINOR of the contract. The renderer is the third pull request of micelio-cms#456, in `micelio`: until it ships, the block is stored and not rendered. Its cost is not measured until then: it declares the CSS and JS of `post-list` (375 B and 790 B, [Measured again since](#measured-again-since)), which is a list of links under a heading too.

## Comparison

`comparison` (`shared.comparison`) shows options side by side, one column per option and one row per feature, allowed in a page's zone and in an article's (its `group` is `both`; micelio-cms#457). `variant` is `table` (the default) or `cards`, the same table that reflows at phone width; its other option is `width`, which `micelio-cms` does not store yet. Beside `blockId` it has two lists, each with at least one entry:

- `columns`, a list of `shared.comparison-column`: the `label` of the option (required) and `highlighted` (`false` by default), an option that stands out;
- `rows`, a list of `shared.comparison-row`: the `feature` (required) and its `cells`, one per column, in the order of the columns.

A cell (`shared.comparison-cell`) has a required `value`: `yes`, `no`, `partial` or `text`, and with `text` the short text to show in its `text` field. The page shows each as text, so the meaning never rests on an icon or a colour. The `text` of a cell with another value is stored and not shown. Its `columns` field is content, not the vocabulary's `columns` option, as in a [table](#table). Strapi checks the required fields and the minimums when the page is published, not when a draft is saved, so a draft may hold a cell with no `value`.

**Cells at save.** On `create`, `update` and `clone`, and in the dry run and the apply of an import, the plugin refuses with `comparisonCellsInvalid` ([`docs/api.md`](api.md#errors)) a row whose number of cells is not the number of the block's columns, and a cell whose `value` is `text` and whose `text` is absent, `null` or blank, naming the row and, for a text, the cell. A `cells` that is `null`, absent or not a list is a row of no cells, and a block with no `columns` has none. A block with no rows is accepted. Stored content is not re-checked.

The plugin fills the `itemId` of a column and of a row at save ([Instance ids](#instance-ids)); a cell has none. A page template that clears the block keeps its columns, its rows and its cells: a `yes`, `no` or `partial` keeps its `value`, and a `text` cell loses it with its text, since a save would refuse the one without the other. The builder's panel edits the `label` of a column and the `feature` of a row but neither `highlighted` nor the `cells`, a list inside an item: they are edited in the Content Manager, and a save of the builder keeps them.

Adding the block is a MINOR of the contract. The renderer is the third pull request of micelio-cms#457, in `micelio`: until it ships, the block is stored and not rendered. Its cost is not measured until then: it declares the CSS and JS of [Table](#table) (805 B and 1186 B), which renders a `<table>` too. It has no icon field, so it declares no `cost.icons`: the icons beside `yes`, `no` and `partial` are the core's.

## Changelog

`changelog` (`shared.changelog`) is release notes, one entry per version, allowed in a page's zone and in an article's (its `group` is `both`; micelio-cms#450). Its options are `density` and `width`, which `micelio-cms` does not store yet; because the block is in both zones, an article is offered `width: full` too. Beside `blockId` it has `entries`, a list of `shared.changelog-entry` with at least one. Each entry has:

- `version`, required: a text, so any numbering fits;
- `date`, required: a calendar day (`2026-01-31`), with no time;
- `title`, optional;
- `body`, optional: the notes, in Markdown with no headings;
- `tags`, a list of `shared.changelog-tag`, which may be empty: the `value` of each is `added`, `changed`, `fixed`, `removed` or `security`, shown as text.

The entries are stored and served in the order the editor wrote them: showing the newest first is the renderer's work, by `date`. Strapi refuses a `value` outside the five and a `date` that is not a day on every save; it checks the required fields and the minimum when the page is published, not when a draft is saved.

**No heading in a body, and each tag once, at save.** The notes belong to their entry and open no section of the page, as in a callout, and a second time the same tag says nothing more. On `create`, `update` and `clone`, and in the dry run and the apply of an import, the plugin refuses with `changelogHeadingInvalid` ([`docs/api.md`](api.md#errors)) a `body` with a heading of any level, naming the first one with its entry (`item`, from 0), its level and its line in that body, and with `changelogTagsInvalid` an entry that names a tag twice, naming the entry and the `tag`. What counts as a heading is what counts in the body of a [callout](#callout), with the same limits. Two entries may name the same tag, and a tag with no `value` yet is not a repeat. Stored content is not re-checked.

The plugin fills each entry's `itemId` at save ([Instance ids](#instance-ids)); a tag has none. The builder's panel edits the `version`, the `title` and the `body` of an entry but neither its `date` nor its `tags`: they are edited in the Content Manager, and a save of the builder keeps them. A page template never keeps a `date`, and one that clears the block keeps its entries with their `tags` alone.

Adding the block is a MINOR of the contract. The renderer is the third pull request of micelio-cms#450, in `micelio`: until it ships, the block is stored and not rendered. Its cost is not measured until then: it declares the CSS and JS of `prose` (1895 B and 610 B), whose Markdown each `body` is. It has no island and no icon field.

## Pricing

`pricing` (`section.pricing`) holds `plans`, each a `section.plan`: a `name`, an optional `link`, `recommended`, and five optional fields (micelio-cms#469):

- `featureItems`, a list of `section.plan-feature`: the `text` of the feature (required), `included` (`true` by default; `false` is a feature the plan does not have) and an optional `icon`, decorative beside the text.
- `prices`, a list of `section.plan-price`, one per billing period: `period` (`month`, `year` or `once`) and `amount`, a text shown as written; both are required.
- `currency`, an ISO 4217 code. It has no default and nothing fills it in: a plan without one renders each `amount` as written. Its pattern checks the form, three capital letters, not the list of codes, and Strapi checks it when the page is published, not when a draft is saved.
- `priceNote` ("from") and `highlightLabel` ("Most chosen"), shown when set.

A feature has an `itemId`, as `micelio-cms` stores it, but the plugin fills the ids of the items directly under a block only, not of a list inside an item: a feature's stays empty unless the save brings one, so a renderer cannot key the list by it.

**The fields they replace.** `featureItems` replaces `features`, a text with one feature per line, and `prices` replaces `price` and `period`. Removing a field is a MAJOR of the contract (ADR-0018, section 2). `micelio-cms` stores both sets. The boot migration of the last pull request of micelio-cms#469 moves the old values and retires the old fields: they stay in the schema for one release, empty and closed to writes, and are deleted after it. Until the migration a stored plan may have only the old ones, so an integration that reads plans reads both sets, and `micelio-cms` still requires `price` to publish.

**Warning at save.** On `create`, `update` and `clone` of any type with a dynamic zone, a plan of the data with more than one price whose `currency` is absent, `null` or blank gets one line of the server log at `warn`, naming the type, the zone, the position and the plan (`[micelio] the plan at api::page.page sections.2.plans.0 has 2 prices and no currency; ...`). The save is never refused. Stored content is not re-checked.

It declares the `pricing-toggle` island (budget `pricing-toggle`, kind `data`), which switches between the monthly and the yearly price. Its static alternative is `plans`: the page always holds every price of each plan, labelled by its period. A page whose pricing has no plans is refused at send to review, publish and republish with `islandAlternativeMissing` ([Islands](#islands)).

The island is not measured yet: the third pull request of micelio-cms#469 writes it, in `micelio`, with its renderer and its budget. Until then it declares the 1567 B (1.5 kB, so it loads in view) of `lightbox`, the one small island that is measured, and the block keeps the CSS and JS of its renderer of today. `scripts/blocks/cost.mjs` does not report the island yet: the update that declares the measured bytes adds `pricing: 'pricing-toggle'` to its `ISLAND_BUDGETS`, since the entry stops the script on a build of `micelio` without that budget.

## Gallery

`gallery` (`section.gallery`) is images with their captions and credits, allowed in a page's zone and in an article's (its `group` is `both`; micelio-cms#446). It absorbs `slider` (`shared.slider`), which left the catalogue: its layout is the `slider` variant (`grid`, `masonry`, `slider`; default `grid`). `items` replaces the bare `images` list: a required, repeatable `shared.slide`, each with a required image `file`, a `caption` and a `credit` (`shared.image-credit`). `shared.slider` and `images` stay registered in `micelio-cms` for one release, emptied by its boot migration, and the plugin no longer knows them (no block setting, cost line or palette entry for `slider`). Removing a block and replacing a field is a MAJOR of the contract (ADR-0018, section 2).

It renders the `lightbox` island (budget `lightbox`, kind `media`), opened from a thumbnail. Its static alternative is `items`: every image is a link to its file, with its caption and credit, so the page is complete without JavaScript, and the `slider` variant shows its first slide until its controls are hydrated. A page whose gallery has no items is refused at send to review, publish and republish with `islandAlternativeMissing` ([Islands](#islands)).

Its `cost` is measured: the row of 2026-12-09 of `docs/performance.md` of `micelio` (the third pull request of micelio-cms#446, measured again on the final diff on 2026-12-10, two builds of each theme) gives CSS 1413 B in both themes, JS 3884 B (`bogota`) and 3888 B (`starter`), and 1567 B for the island, the 1.53 KB of the `lightbox` budget. It declares the larger JS, 3888 B, and the island's 1567 B (1.5 kB, so it loads in view). The CSS stays 1970 B, the old `gallery` and `slider` added: the row's CSS is the core's rules alone, not the quantity of the first table ([Measured again since](#measured-again-since)).

## Reusable

`reusable` (`section.reusable`) is a reference to a reusable block of the page's site (ADR-0022, section 1; [`docs/api.md`](api.md#reusable-blocks)): its one relation, `reusableBlock`, targets `plugin::micelio.reusable-block`. It has no presentation options of its own: the block it points to keeps its own. Like any page section it may carry a `group` key, and in a group it is a member like any other. The palette of the builder does not list it among the catalogue's groups: a reference is made from a reusable block of the site, never empty from the catalogue.

Its `cost` is not measured yet (the renderer is bogd3v/micelio#896, the measurement bogd3v/micelio#981). Until then it declares the most a page section without an island adds, the CSS and JS of `newsletter`, since its target is one page section; its target's own cost is what the page budget measures at publish.

## Modules

A block may declare `module`, one of the keys of the site's `modules` component (`newsletter`,
`comments`, `accounts`, `drafts`, `fediverse`, `search`, `support`); today only `newsletter`
declares one. A site that has the module off is not offered the block (`GET /micelio/blocks?site=`
marks it `offered: false` with the reason `moduleOff`) and a save that adds it is refused with
`blockNotAllowed` naming the module; pages that already hold it keep rendering and saving
([`docs/api.md`](api.md#the-merged-view)). `module` is optional, so adding it to a block is a MINOR
(ADR-0018, section 2). The reference below lists it as **Module** on the blocks that declare it.

## Islands

A block that loads script once it is used declares `cost.island`: its `id` in the heavy island
registry, its `budget`, the `js` it loads, and three more things the editor sees and the engine
checks (the badge of [the builder](guide/builder.md)):

- **`kind`**: `3d`, `runtime`, `media`, `diagram` or `data`, one icon each. Today `scene` is
  `3d`, `playground` is `runtime`, `gallery` is `media` (its `lightbox`), and `pricing` (its
  `pricing-toggle`) and `tabs` are `data`; `diagram` is in the vocabulary and no block declares it yet.
- **`loadKb`**: what the island loads once it is used, in kB (its script and the runtime's files; a
  model the editor picks is content and not counted). Above 1024 kB (`ON_CLICK_ABOVE_KB`) the island
  loads on a click, below it when it scrolls into view. The frontend applies the rule
  (bogd3v/micelio#735); the catalogue only declares the weight, and the admin names the trigger.
- **`alternative`**: the fields of the block's schema its `static` alternative is made of. A page
  with one of them empty is refused at send to review, publish and republish with
  `islandAlternativeMissing` ([`docs/api.md`](api.md#errors)): the visitor of a static build and a
  feed gets that alternative.

A page holds one `scene` with `variant: background`: a second one is refused
at save with `sceneBackgroundLimit` ([`docs/api.md`](api.md#errors)).

Pages saved before this release may hold what these rules refuse; they are not changed, and the
first move out of `draft` of one that lacks an alternative is refused until the editor fills it.

## Icons

An icon in a block is a **name** of the icon catalogue ([`docs/icons.md`](icons.md), ADR-0021 of `micelio`), never a file: `icon: 'map-pin'`. The fields of this section are the contract side every icon field uses; the link's icon was the first ([Link](#link)).

**The declaration.** A block declares an icon as `icon: { required: boolean }` (ADR-0021, section 1), written in its `schema`, or a part's, with the field kind `icon({ required })` of `contract/fields.ts`. It is the custom field `micelio.icon` (`plugin::micelio.icon`, a string), so the save checks the name against the pinned set (`iconInvalid`, [`docs/api.md`](api.md#errors)). An icon is never required on an existing block (ADR-0021, section 6): adding one is an optional field, a MINOR of the contract.

- **Beside text** (`iconFields({ required: false })`): the icon is decorative and no label is asked.
- **Standing alone**, with no text beside it (a social link, an icon-only button: `iconFields({ required: false, alone: true })`): the part also requires a `label`, which the frontend renders as the icon's accessible name.

The generated schema marks the field with `x-micelio-icon`, the declaration (`{ required, alone }`, and `defaults` where an empty field draws an icon of the core: one name per value of the block's variant, today only [Callout](#callout)), next to its `x-strapi` (`{ type: customField, customField: plugin::micelio.icon }`), and describes the value as a kebab-case name of `icons.schema.json`.

**`iconStyle`.** A block with an icon field offers the `iconStyle` option ([above](#presentation-options)), which draws all of its icons, and a block without one does not. `iconIssues` in `contract/strapi.ts` checks it, with the label of an icon that stands alone and the cost below; `npm run blocks:generate` and `lint:blocks` stop on an entry that breaks one of them.

**Cost.** An icon is delivered in one sprite inlined in the page, never as a request (ADR-0021, section 3), so a block with an icon field declares `cost.icons`: the gzip bytes of the sprite entries its icons add, as `docs/performance.md` of `micelio` ("Icons: the cost of a sprite entry") measures an entry. Raw, an entry is 340 bytes at the median and 562 at the 90th percentile of the set; the 16 entries of the specimen's sprite are 1 549 bytes gzip, wrapper included, 97 per entry. The blocks that hold a link declare 97 bytes per icon they can hold (`hero` 291, for its two links and its badge, `cta` 194). `media-showcase` declares 194: its link's icon and one bullet's, as if every bullet had the same icon, so each different one adds 97 more. `pricing` declares 194 **per plan**: its link's icon and one feature's. `feature-grid` declares 291 **per item**: its icon, its link's and one badge's. The links are measured (micelio-cms#462, the row of 2026-12-03 of `docs/performance.md` of `micelio`): 95 B per entry, 95.3 in some builds, under the 97 declared. Seven are declared and not measured: the hero badge's, those of a feature, which the `micelio` pull request of micelio-cms#461 measures, that of a bullet, which the one of micelio-cms#463 does, that of a plan's feature, which the one of micelio-cms#469 does, that of a callout (97, chosen or the core's), which the one of micelio-cms#464 does, that of a step (97 **per step**), which the one of micelio-cms#466 does, and that of a tab (97 **per tab**), which the one of micelio-cms#465 does. The reference below adds the number to the block's **Cost** line. A block without an icon field declares none. Every total of a block's cost adds it to the CSS and JS (`costBytes`, `contract/cost.ts`): the palette and the block panel of the builder, `costKb` of the Block catalogue page (`GET /micelio/block-settings?site=`) and the weight of a page template.

**The fields that take one.** The block catalogue plan of `micelio` (`docs/architecture/block-catalogue-plan.md`, "Icons") picks four fields for step 1, each `required: false`. Each lands with its block's line of the plan, with the change of `micelio-cms` that adds the field to the component:

| Block          | Field               | Beside text or alone                                              | Plan line |
| -------------- | ------------------- | ----------------------------------------------------------------- | --------- |
| `feature-grid` | `feature-item.icon` | Beside text: decorative                                           | 17        |
| every link     | `link.icon`         | Beside its label; with `iconPosition: only`, the `label` names it | 18        |
| `stats`        | `stat.icon`         | Beside text: decorative                                           | 33        |
| `pricing`      | `plan-feature.icon` | Beside text: decorative                                           | 41        |

A brand's own mark is the one exception, `customIcon` (an upload, ADR-0021, section 7), offered only by `shared.badge`, the badges of a feature, and never with `icon` on the same badge ([Feature grid](#feature-grid)); none of the four does. A `logo` has none: its `image` already is the mark ([Logo cloud](#logo-cloud)).

Of the plan's later icons, five are in: the hero's `badge.icon` ([Hero](#hero), plan line 16), `media-bullet.icon`, one for each point of a `media-showcase` ([Media showcase](#media-showcase), plan line 23), the `icon` of a `callout`, with a default per `kind` ([Callout](#callout), plan line 25), `step.icon`, one for each step of a `steps` ([Steps](#steps), plan line 28), and `tab.icon`, one for each tab of a `tabs` ([Tabs](#tabs), plan line 27). All are beside text: decorative.

## Link

`section.link` is every call to action: the two links of `hero` and `cta`, the one of `media-showcase`, the one of each `pricing` plan (micelio-cms#462) and the one of each feature of `feature-grid` (micelio-cms#461). Beside `label` and `url` it has four optional fields, and a link saved without them renders as before:

- `icon`, a name of the icon catalogue ([Icons](#icons)), decorative beside the label (`alone: false`), drawn in its block's `iconStyle`.
- `iconPosition`, `start` (the default), `end` or `only`, a name of the vocabulary ([Presentation options](#presentation-options), ADR-0018 amendment A1). With `only` the icon shows alone and `label`, still required, is the link's accessible name (ADR-0021, section 1).
- `external` and `download`, booleans with no default: `null` reads as `false`. The frontend sets `rel="noopener noreferrer"` from `external` and the `download` attribute from `download`. No field sets `target`: the frontend never sets it from content.

## How a schema maps to Strapi

Each block's JSON Schema describes its content as the content API answers it, its options included (it is an option, and ADR-0018 keeps it stored inside the component until a migration moves it). An optional field may be absent or `null`; a field Strapi requires is in `required`. What JSON Schema cannot say about the Strapi attribute is in the `x-strapi` keyword of the field:

| `x-strapi.type`                                         | JSON Schema                                                                     |
| ------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `string`, `text`                                        | `string`, with `pattern`, `minLength` and `maxLength`                           |
| `richtext`                                              | `string` with `contentMediaType: text/markdown`                                 |
| `integer`, `boolean`                                    | `integer` with `minimum` and `maximum`, `boolean`                               |
| `enumeration`                                           | `string` with `enum`                                                            |
| `date`                                                  | `string` with `format: date` and its `pattern`                                  |
| `json`                                                  | The value's own schema (`highlight`: a list of integers from 1)                 |
| `media`, with `multiple` and `allowedTypes`             | An uploaded file (`url`, `mime` and more), or a list of them                    |
| `relation`, with `relation` and `target`                | An entry with its `documentId`                                                  |
| `component`, with `component` and `repeatable`          | The part's object, or a list of them with `minItems`, `maxItems`                |
| `customField`, with `customField: plugin::micelio.icon` | A string: a name of the icon catalogue, with `x-micelio-icon` ([Icons](#icons)) |

`default` is Strapi's default, filled in when an entry is created. `test/blocks.test.ts` reads every schema back as Strapi attributes (`contract/strapi.ts`) and compares them, less the options of the vocabulary that `v0.4.0` does not store yet, the field `micelio-cms` keeps retired for one release (`images` of `section.gallery`), what it stores until its next change of `feature-grid` (the upload `icon` of `section.feature-item`, and `variant` without `numbered`), `title` and `body` of `shared.quote`, which its migration of the quotes retires and a later release deletes ([Quote](#quote)), and `features`, `price` and `period` of `section.plan`, which its migration of the plans retires the same way ([Pricing](#pricing)), with the component JSON of `micelio-cms` in `test/fixtures/micelio-cms-components-with-ids.json`: the components of `v0.4.0` plus the `blockId` and `itemId` attributes as `micelio-cms` stores them since #477 (its `source` names the commit and the tag it derives from). That fixture is test data, never registered as a component; a catalogue update regenerates it from the new tag in the same pull request:

```bash
node test/fixtures/micelio-cms-components.mjs <micelio-cms checkout> <tag>
```

## Known limitations

- **`newsletter` in dynamic mode.** The form submits only once the page is hydrated, so it needs JavaScript there. Static and landing builds render the static form (`MycNewsletterStatic`), which works with no JavaScript. Closing the gap is a change to the frontend, out of the scope of the catalogue.

## How cost is measured

`cost` follows ADR-0018, section 1: the gzip bytes of the block's CSS and JS on a page, and, for an island, the JS it loads once used. HTML bytes are not part of it, except the sprite entries of a block's icons (`cost.icons`, [Icons](#icons)). It was first measured on `micelio` `v0.4.0` (`ef5c979`), the frontend of release line 0.4 that pairs with `micelio-cms` `v0.4.0`, in the `bogota` and `starter` themes; the catalogue declares the larger of the two. A block whose renderer changed since is measured again in `micelio`, which records it in its `docs/performance.md` ([the second table](#measured-again-since) below).

- **JS** is the minified code that the client source maps attribute to the block's component and to the components and helpers only blocks use (`SectionHead`, `SectionLink`, `SectionMedia`, the icon component `MycIcon` and the sprite's composable `useIconSprite`, the newsletter form, the figure credit), gzipped on its own. What every page loads anyway is not counted: `SectionRenderer` and `BlocksRenderer`, the button, `useStrapi`, the post card of the blog.
- **CSS** is every rule of the built CSS whose selector names the block (`[data-section=<id>]` and the block's own classes, `scripts/blocks/cost.mjs` lists them) in the core's stylesheets and the theme's, gzipped together. A rule that names two blocks counts for both; the rules every section shares (`.myc-section`, `.myc-section-head`, the item grid) are not counted.
- **An island** takes its bytes from its budget in `scripts/perf/budgets.json` of `micelio`: `scriptGzKb` as `scripts/perf/measure.mjs` measures it in dynamic mode, the same in both themes. `scene` (budget `scene`) loads 151.27 KB of JS in 2 requests; `playground` (budget `playground`, the SQL runtime) loads 66.06 KB of JS and 340.64 KB of WebAssembly in 4 requests. Its other runtimes have their own budgets: `playground:python` 266.48 KB of JS and 2,676.82 KB of WebAssembly, `playground:javascript` 18.75 KB and 194.35 KB.

The commands of the first measurement, from a checkout of `micelio` at `v0.4.0` (Node 22 or later), once per theme. The script now also lists files that `v0.4.0` does not have (the icon component, the sprite's composable, the files of `code` and the slider and helpers of `gallery`), so it stops on such a build: a block is measured on a later `micelio`.

```bash
npm ci
printf '\nsourcemap.client=true\n' >> .nuxtrc  # client source maps; the output is otherwise the same. It starts with a line break: .nuxtrc may end without one
NUXT_PUBLIC_THEME=bogota npx nuxt build
NUXT_PUBLIC_THEME=bogota node scripts/perf/measure.mjs --serve --pages , --theme bogota --out islands-bogota.json
cp -r .output/public ../build-bogota      # then the same with starter
```

`--pages ,` measures no page, only the heavy islands. Then, from this repository:

```bash
node scripts/blocks/cost.mjs --build bogota=../build-bogota --build starter=../build-starter \
  --islands bogota=islands-bogota.json --islands starter=islands-starter.json
```

The measurement of 2026-10-23, in gzip bytes:

| Block            | CSS, `bogota` | CSS, `starter` | JS, `bogota` | JS, `starter` |
| ---------------- | ------------- | -------------- | ------------ | ------------- |
| `hero`           | 737           | 580            | 1546         | 1556          |
| `feature-grid`   | 643           | 405            | 1344         | 1350          |
| `media-showcase` | 214           | 214            | 1404         | 1423          |
| `stats`          | 527           | 340            | 540          | 540           |
| `logo-cloud`     | 497           | 452            | 1446         | 1446          |
| `testimonials`   | 599           | 397            | 1474         | 1482          |
| `pricing`        | 805           | 590            | 1181         | 1186          |
| `faq`            | 527           | 367            | 525          | 525           |
| `cta`            | 483           | 254            | 798          | 803           |
| `post-list`      | 376           | 233            | 768          | 768           |
| `newsletter`     | 763           | 735            | 1810         | 1822          |
| `gallery`        | 425           | 220            | 1242         | 1251          |
| `scene`          | 601           | 434            | 1299         | 1303          |
| `prose`          | 1895          | 1895           | 610          | 609           |
| `quote`          | 293           | 293            | 258          | 259           |
| `media`          | 543           | 543            | 1395         | 1400          |
| `slider`         | 1545          | 1545           | 2601         | 2615          |
| `playground`     | 633           | 633            | 1757         | 1758          |

`prose` carries the Markdown styles (`.myc-prose`, code blocks, callouts), which an article page loads anyway. `slider` is no block any more ([Gallery](#gallery)); its row is that measurement. A higher declared cost is a PATCH with the reason and the numbers (ADR-0018, section 2).

### Measured again since

The measurements behind the values declared since then, in gzip bytes, from the rows of `docs/performance.md` of `micelio`, each on a build of `bogota` and one of `starter`. A dash is a number the row does not give: for the four blocks with links it records only the larger of the two themes.

| Block            | Date       | CSS  | JS, `bogota` | JS, `starter` | JS, the larger |
| ---------------- | ---------- | ---- | ------------ | ------------- | -------------- |
| `hero`           | 2026-12-03 | 580  | -            | -             | 1580           |
| `media-showcase` | 2026-12-03 | 214  | -            | -             | 1398           |
| `cta`            | 2026-12-03 | 316  | -            | -             | 931            |
| `pricing`        | 2026-12-03 | 719  | -            | -             | 1297           |
| `post-list`      | 2026-11-30 | 375  | 789          | 790           | 790            |
| `code`           | 2026-12-02 | 1240 | 867          | 865           | 867            |
| `newsletter`     | 2026-11-20 | 814  | 1584         | 1593          | 1593           |
| `gallery`        | 2026-12-09 | 1413 | 3884         | 3888          | 3888           |

The CSS of 2026-12-03 is the core's rules alone: the theme's own file is no longer in the bundle, so it is not the quantity of the first table, and `hero`, `cta` and `pricing` keep the CSS they declared. So is the CSS of `gallery` of 2026-12-09, the same in both themes: `gallery` keeps the CSS it declared, as `hero`, `cta` and `pricing` do.

<!-- blocks:reference:start (npm run blocks:generate) -->

## Blocks

| id               | Component                | Category     | `variant` (default first)                             | Other options                                      | CSS (B gzip) | JS (B gzip) | Island                  |
| ---------------- | ------------------------ | ------------ | ----------------------------------------------------- | -------------------------------------------------- | ------------ | ----------- | ----------------------- |
| `hero`           | `section.hero`           | `structure`  | `centered`, `split`, `full-bleed`                     | `layout`, `align`, `tone`, `height`, `iconStyle`   | 737          | 1580        | No                      |
| `feature-grid`   | `section.feature-grid`   | `structure`  | `grid`, `list`, `bento`, `numbered`                   | `columns`, `density`, `align`, `tone`, `iconStyle` | 643          | 1350        | No                      |
| `media-showcase` | `section.media-showcase` | `structure`  | `left`, `right`, `stacked`                            | `align`, `tone`, `ratio`, `iconStyle`              | 214          | 1398        | No                      |
| `stats`          | `section.stats`          | `data`       | `row`, `cards`                                        | `columns`, `align`, `tone`                         | 527          | 540         | No                      |
| `logo-cloud`     | `section.logo-cloud`     | `conversion` | `row`, `marquee`                                      | `columns`, `density`, `align`, `tone`, `treatment` | 497          | 1446        | No                      |
| `testimonials`   | `section.testimonials`   | `people`     | `single`, `grid`                                      | `layout`, `columns`, `density`, `align`, `tone`    | 599          | 1482        | No                      |
| `pricing`        | `section.pricing`        | `conversion` | `cards`, `table`                                      | `columns`, `align`, `tone`, `iconStyle`            | 805          | 1297        | `pricing-toggle` (data) |
| `faq`            | `section.faq`            | `conversion` | `list`, `two-columns`                                 | `density`, `align`, `tone`                         | 527          | 525         | No                      |
| `cta`            | `section.cta`            | `conversion` | `banner`, `card`                                      | `layout`, `align`, `tone`, `iconStyle`             | 483          | 931         | No                      |
| `post-list`      | `section.post-list`      | `data`       | `cards`, `list`, `featured`                           | `columns`, `density`, `align`, `tone`              | 375          | 790         | No                      |
| `newsletter`     | `section.newsletter`     | `conversion` | `inline`, `card`                                      | `align`, `tone`                                    | 814          | 1593        | No                      |
| `gallery`        | `section.gallery`        | `media`      | `grid`, `masonry`, `slider`                           | `width`, `density`, `align`, `tone`                | 1970         | 3888        | `lightbox` (media)      |
| `scene`          | `section.scene`          | `media`      | `background`, `inline`                                | `align`, `tone`, `height`                          | 601          | 1303        | `scene` (3d)            |
| `prose`          | `shared.rich-text`       | `writing`    |                                                       |                                                    | 1895         | 610         | No                      |
| `quote`          | `shared.quote`           | `writing`    |                                                       | `width`, `align`                                   | 293          | 259         | No                      |
| `media`          | `shared.media`           | `media`      |                                                       | `width`, `ratio`                                   | 543          | 1400        | No                      |
| `playground`     | `shared.playground`      | `media`      |                                                       | `height`                                           | 633          | 1758        | `playground` (runtime)  |
| `code`           | `shared.code`            | `writing`    |                                                       | `width`                                            | 1240         | 867         | No                      |
| `table`          | `shared.table`           | `writing`    |                                                       | `width`, `density`                                 | 805          | 1186        | No                      |
| `callout`        | `shared.callout`         | `writing`    | `note`, `tip`, `warning`, `danger` (stored as `kind`) | `width`, `iconStyle`                               | 1895         | 610         | No                      |
| `steps`          | `shared.steps`           | `writing`    | `numbered`, `timeline`                                | `iconStyle`                                        | 861          | 1920        | No                      |
| `tabs`           | `shared.tabs`            | `writing`    | `tabs`, `pills`                                       | `iconStyle`                                        | 1895         | 610         | `tabs` (data)           |
| `toc`            | `shared.toc`             | `writing`    |                                                       | `density`                                          | 375          | 790         | No                      |
| `comparison`     | `shared.comparison`      | `writing`    | `table`, `cards`                                      | `width`                                            | 805          | 1186        | No                      |
| `changelog`      | `shared.changelog`       | `writing`    |                                                       | `width`, `density`                                 | 1895         | 610         | No                      |
| `reusable`       | `section.reusable`       | `structure`  |                                                       |                                                    | 814          | 1593        | No                      |

### `hero`

- **Component:** `section.hero` (page sections)
- **Category:** `structure`; the palette's search also finds it by "header", "masthead", "banner", "cabecera", "portada", "encabezado"
- **Options:**
  - `variant`: `centered`, `split`, `full-bleed`; default `centered`
  - `layout`: `centered`, `split`, `stacked`; default `centered`
  - `align`: `start`, `center`; default `start`
  - `tone`: `default`, `raised`, `accent`; default `default`
  - `height`: `s`, `m`, `l`, `full`; default `m`
  - `iconStyle`: `outline`, `filled`; default `outline`
- **Cost:** 737 B of CSS and 1580 B of JS, gzip; its icons add 291 B of sprite entries, gzip
- **Static:** Itself: the block needs no JavaScript.

| Field           | Type                   | Required | Details                                                   |
| --------------- | ---------------------- | -------- | --------------------------------------------------------- |
| `blockId`       | string                 | No       |                                                           |
| `eyebrow`       | string                 | No       |                                                           |
| `badge`         | `section.hero-badge`   | No       |                                                           |
| `anchor`        | string                 | No       |                                                           |
| `title`         | string                 | Yes      |                                                           |
| `text`          | text                   | No       |                                                           |
| `primaryLink`   | `section.link`         | No       |                                                           |
| `secondaryLink` | `section.link`         | No       |                                                           |
| `media`         | media (images, videos) | No       | The image or video of the `centered` and `split` variants |
| `background`    | media (images, videos) | No       | The background of the `full-bleed` variant                |
| `group`         | `section.group`        | No       |                                                           |

### `feature-grid`

- **Component:** `section.feature-grid` (page sections)
- **Category:** `structure`; the palette's search also finds it by "features", "benefits", "cards", "características", "ventajas", "beneficios", "tarjetas"
- **Options:**
  - `variant`: `grid`, `list`, `bento`, `numbered`; default `grid`
  - `columns`: `2`, `3`, `4`; default `3`
  - `density`: `comfortable`, `compact`; default `comfortable`
  - `align`: `start`, `center`; default `start`
  - `tone`: `default`, `raised`, `accent`; default `default`
  - `iconStyle`: `outline`, `filled`; default `outline`
- **Cost:** 643 B of CSS and 1350 B of JS, gzip; its icons add 291 B of sprite entries, gzip
- **Static:** Itself: the block needs no JavaScript.

| Field     | Type                               | Required | Details               |
| --------- | ---------------------------------- | -------- | --------------------- |
| `blockId` | string                             | No       |                       |
| `eyebrow` | string                             | No       |                       |
| `anchor`  | string                             | No       |                       |
| `title`   | string                             | No       |                       |
| `text`    | text                               | No       |                       |
| `items`   | `section.feature-item`, repeatable | No       | at least 3; at most 6 |
| `group`   | `section.group`                    | No       |                       |

### `media-showcase`

- **Component:** `section.media-showcase` (page sections)
- **Category:** `structure`; the palette's search also finds it by "image and text", "video", "spotlight", "imagen y texto", "destacado"
- **Options:**
  - `variant`: `left`, `right`, `stacked`; default `left`
  - `align`: `start`, `center`; default `start`
  - `tone`: `default`, `raised`, `accent`; default `default`
  - `ratio`: `16:9`, `4:3`, `1:1`, `auto`; default `16:9`
  - `iconStyle`: `outline`, `filled`; default `outline`
- **Cost:** 214 B of CSS and 1398 B of JS, gzip; its icons add 194 B of sprite entries, gzip
- **Static:** Itself: the block needs no JavaScript, and a video shows its native controls.

| Field     | Type                               | Required | Details |
| --------- | ---------------------------------- | -------- | ------- |
| `blockId` | string                             | No       |         |
| `eyebrow` | string                             | No       |         |
| `title`   | string                             | No       |         |
| `text`    | richtext                           | No       |         |
| `bullets` | `section.media-bullet`, repeatable | No       |         |
| `media`   | media (images, videos)             | Yes      |         |
| `link`    | `section.link`                     | No       |         |
| `group`   | `section.group`                    | No       |         |

### `stats`

- **Component:** `section.stats` (page sections)
- **Category:** `data`; the palette's search also finds it by "numbers", "metrics", "figures", "kpi", "cifras", "estadísticas", "métricas", "números"
- **Options:**
  - `variant`: `row`, `cards`; default `row`
  - `columns`: `2`, `3`, `4`; default `3`
  - `align`: `start`, `center`; default `start`
  - `tone`: `default`, `raised`, `accent`; default `default`
- **Cost:** 527 B of CSS and 540 B of JS, gzip
- **Static:** Itself: the block needs no JavaScript.

| Field     | Type                       | Required | Details               |
| --------- | -------------------------- | -------- | --------------------- |
| `blockId` | string                     | No       |                       |
| `eyebrow` | string                     | No       |                       |
| `anchor`  | string                     | No       |                       |
| `title`   | string                     | No       |                       |
| `items`   | `section.stat`, repeatable | No       | at least 2; at most 4 |
| `group`   | `section.group`            | No       |                       |

### `logo-cloud`

- **Component:** `section.logo-cloud` (page sections)
- **Category:** `conversion`; the palette's search also finds it by "logos", "clients", "partners", "brands", "sponsors", "clientes", "marcas", "patrocinadores"
- **Options:**
  - `variant`: `row`, `marquee`; default `row`
  - `columns`: `2`, `3`, `4`, `6`; default `3`
  - `density`: `comfortable`, `compact`; default `comfortable`
  - `align`: `start`, `center`; default `start`
  - `tone`: `default`, `raised`, `accent`; default `default`
  - `treatment`: `original`, `monochrome`; default `original`
- **Cost:** 497 B of CSS and 1446 B of JS, gzip
- **Static:** Itself: the marquee is CSS only, and it stops under reduced motion and when a logo is a link.

| Field     | Type                       | Required | Details    |
| --------- | -------------------------- | -------- | ---------- |
| `blockId` | string                     | No       |            |
| `eyebrow` | string                     | No       |            |
| `anchor`  | string                     | No       |            |
| `title`   | string                     | No       |            |
| `logos`   | `section.logo`, repeatable | No       | at least 1 |
| `group`   | `section.group`            | No       |            |

### `testimonials`

- **Component:** `section.testimonials` (page sections)
- **Category:** `people`; the palette's search also finds it by "reviews", "quotes", "customers", "opiniones", "testimonios", "reseñas"
- **Options:**
  - `variant`: `single`, `grid`; default `single`
  - `layout`: `centered`, `split`, `stacked`; default `centered`
  - `columns`: `2`, `3`, `4`; default `3`
  - `density`: `comfortable`, `compact`; default `comfortable`
  - `align`: `start`, `center`; default `start`
  - `tone`: `default`, `raised`, `accent`; default `default`
- **Cost:** 599 B of CSS and 1482 B of JS, gzip
- **Static:** Itself: the block needs no JavaScript.

| Field     | Type                              | Required | Details    |
| --------- | --------------------------------- | -------- | ---------- |
| `blockId` | string                            | No       |            |
| `eyebrow` | string                            | No       |            |
| `anchor`  | string                            | No       |            |
| `title`   | string                            | No       |            |
| `items`   | `section.testimonial`, repeatable | No       | at least 1 |
| `group`   | `section.group`                   | No       |            |

### `pricing`

- **Component:** `section.pricing` (page sections)
- **Category:** `conversion`; the palette's search also finds it by "plans", "prices", "tiers", "precios", "planes", "tarifas"
- **Options:**
  - `variant`: `cards`, `table`; default `cards`
  - `columns`: `2`, `3`, `4`; default `3`
  - `align`: `start`, `center`; default `start`
  - `tone`: `default`, `raised`, `accent`; default `default`
  - `iconStyle`: `outline`, `filled`; default `outline`
- **Cost:** 805 B of CSS and 1297 B of JS, gzip; its icons add 194 B of sprite entries, gzip; the `pricing-toggle` island (budget `pricing-toggle`) loads 1567 B of JS, gzip, once used
- **Island:** `data`; loads 1.5 kB once used, when it scrolls into view
- **Static alternative needs:** `plans`, filled in before the page is sent to review
- **Static:** Every plan with all its prices, each labelled by its period. The toggle between the monthly and the yearly price appears once the island loads.

| Field     | Type                       | Required | Details    |
| --------- | -------------------------- | -------- | ---------- |
| `blockId` | string                     | No       |            |
| `eyebrow` | string                     | No       |            |
| `anchor`  | string                     | No       |            |
| `title`   | string                     | No       |            |
| `text`    | text                       | No       |            |
| `plans`   | `section.plan`, repeatable | No       | at least 1 |
| `group`   | `section.group`            | No       |            |

### `faq`

- **Component:** `section.faq` (page sections)
- **Category:** `conversion`; the palette's search also finds it by "accordion", "questions", "answers", "preguntas frecuentes", "preguntas", "acordeón"
- **Options:**
  - `variant`: `list`, `two-columns`; default `list`
  - `density`: `comfortable`, `compact`; default `comfortable`
  - `align`: `start`, `center`; default `start`
  - `tone`: `default`, `raised`, `accent`; default `default`
- **Cost:** 527 B of CSS and 525 B of JS, gzip
- **Static:** Itself: the answers open and close with the native `<details>` element.

| Field     | Type                           | Required | Details    |
| --------- | ------------------------------ | -------- | ---------- |
| `blockId` | string                         | No       |            |
| `eyebrow` | string                         | No       |            |
| `anchor`  | string                         | No       |            |
| `title`   | string                         | No       |            |
| `items`   | `section.faq-item`, repeatable | No       | at least 1 |
| `group`   | `section.group`                | No       |            |

### `cta`

- **Component:** `section.cta` (page sections)
- **Category:** `conversion`; the palette's search also finds it by "call to action", "button", "llamada a la acción", "botón"
- **Options:**
  - `variant`: `banner`, `card`; default `banner`
  - `layout`: `centered`, `split`, `stacked`; default `centered`
  - `align`: `start`, `center`; default `start`
  - `tone`: `default`, `raised`, `accent`; default `default`
  - `iconStyle`: `outline`, `filled`; default `outline`
- **Cost:** 483 B of CSS and 931 B of JS, gzip; its icons add 194 B of sprite entries, gzip
- **Static:** Itself: the block needs no JavaScript.

| Field           | Type            | Required | Details |
| --------------- | --------------- | -------- | ------- |
| `blockId`       | string          | No       |         |
| `eyebrow`       | string          | No       |         |
| `anchor`        | string          | No       |         |
| `title`         | string          | Yes      |         |
| `text`          | text            | No       |         |
| `primaryLink`   | `section.link`  | No       |         |
| `secondaryLink` | `section.link`  | No       |         |
| `media`         | media (images)  | No       |         |
| `group`         | `section.group` | No       |         |

### `post-list`

- **Component:** `section.post-list` (page sections)
- **Category:** `data`; the palette's search also finds it by "blog", "articles", "posts", "news", "entradas", "artículos", "noticias"
- **Options:**
  - `variant`: `cards`, `list`, `featured`; default `cards`
  - `columns`: `2`, `3`, `4`; default `3`
  - `density`: `comfortable`, `compact`; default `comfortable`
  - `align`: `start`, `center`; default `start`
  - `tone`: `default`, `raised`, `accent`; default `default`
- **Cost:** 375 B of CSS and 790 B of JS, gzip
- **Static:** Itself: the posts are rendered with the page.

| Field         | Type                                   | Required | Details                                              |
| ------------- | -------------------------------------- | -------- | ---------------------------------------------------- |
| `blockId`     | string                                 | No       |                                                      |
| `eyebrow`     | string                                 | No       |                                                      |
| `anchor`      | string                                 | No       |                                                      |
| `title`       | string                                 | No       |                                                      |
| `category`    | relation to `plugin::micelio.category` | No       |                                                      |
| `tag`         | relation to `plugin::micelio.tag`      | No       |                                                      |
| `count`       | integer                                | Yes      | at least 1; at most 12; default `3`                  |
| `showExcerpt` | boolean                                | No       | default `true`                                       |
| `sort`        | enumeration                            | No       | `newest`, `oldest`, `alphabetical`; default `newest` |
| `group`       | `section.group`                        | No       |                                                      |

### `newsletter`

- **Component:** `section.newsletter` (page sections)
- **Category:** `conversion`; the palette's search also finds it by "subscribe", "email", "sign up", "mailing list", "suscripción", "boletín", "correo"
- **Options:**
  - `variant`: `inline`, `card`; default `inline`
  - `align`: `start`, `center`; default `start`
  - `tone`: `default`, `raised`, `accent`; default `default`
- **Cost:** 814 B of CSS and 1593 B of JS, gzip
- **Module:** `newsletter`; not offered on a site that has it off in `site.modules`
- **Static:** In static builds, the static form (`MycNewsletterStatic`). In dynamic mode the form submits only once hydrated (a known limitation, `docs/blocks.md`). Nothing when the `newsletter` module is off.

| Field            | Type            | Required | Details |
| ---------------- | --------------- | -------- | ------- |
| `blockId`        | string          | No       |         |
| `eyebrow`        | string          | No       |         |
| `anchor`         | string          | No       |         |
| `title`          | string          | No       |         |
| `text`           | text            | No       |         |
| `buttonLabel`    | string          | No       |         |
| `consentText`    | text            | No       |         |
| `successMessage` | string          | No       |         |
| `placeholder`    | string          | No       |         |
| `group`          | `section.group` | No       |         |

### `gallery`

- **Component:** `section.gallery` (page sections, and article and About blocks)
- **Category:** `media`; the palette's search also finds it by "carousel", "slider", "images", "photos", "lightbox", "carrusel", "galería", "fotos", "imágenes"
- **Options:**
  - `variant`: `grid`, `masonry`, `slider`; default `grid`
  - `width`: `prose`, `wide`, `full`; default `prose`
  - `density`: `comfortable`, `compact`; default `comfortable`
  - `align`: `start`, `center`; default `start`
  - `tone`: `default`, `raised`, `accent`; default `default`
- **Cost:** 1970 B of CSS and 3888 B of JS, gzip; the `lightbox` island (budget `lightbox`) loads 1567 B of JS, gzip, once used
- **Island:** `media`; loads 1.5 kB once used, when it scrolls into view
- **Static alternative needs:** `items`, filled in before the page is sent to review
- **Static:** Every image as a link to its file, with its caption and credit; the `slider` variant shows its first slide, and its controls work once hydrated. The lightbox opens from a thumbnail once the island loads.

| Field     | Type                       | Required | Details |
| --------- | -------------------------- | -------- | ------- |
| `blockId` | string                     | No       |         |
| `eyebrow` | string                     | No       |         |
| `anchor`  | string                     | No       |         |
| `title`   | string                     | No       |         |
| `items`   | `shared.slide`, repeatable | Yes      |         |
| `group`   | `section.group`            | No       |         |

### `scene`

- **Component:** `section.scene` (page sections)
- **Category:** `media`; the palette's search also finds it by "3d", "model", "modelo", "escena"
- **Options:**
  - `variant`: `background`, `inline`; default `background`
  - `align`: `start`, `center`; default `start`
  - `tone`: `default`, `raised`, `accent`; default `default`
  - `height`: `s`, `m`, `l`, `full`; default `m`
- **Cost:** 601 B of CSS and 1303 B of JS, gzip; the `scene` island (budget `scene`) loads 154900 B of JS, gzip, once used
- **Island:** `3d`; loads 151.3 kB once used, when it scrolls into view
- **Static alternative needs:** `poster`, `alt`, filled in before the page is sent to review
- **Static:** The required poster, with the alt text of the scene.

| Field     | Type            | Required | Details |
| --------- | --------------- | -------- | ------- |
| `blockId` | string          | No       |         |
| `eyebrow` | string          | No       |         |
| `anchor`  | string          | No       |         |
| `model`   | media (files)   | Yes      |         |
| `poster`  | media (images)  | Yes      |         |
| `alt`     | string          | Yes      |         |
| `title`   | string          | No       |         |
| `text`    | text            | No       |         |
| `group`   | `section.group` | No       |         |

### `prose`

- **Component:** `shared.rich-text` (page sections, and article and About blocks)
- **Category:** `writing`; the palette's search also finds it by "text", "rich text", "markdown", "paragraph", "texto", "párrafo"
- **Options:** none
- **Cost:** 1895 B of CSS and 610 B of JS, gzip
- **Static:** Itself: the block needs no JavaScript. A Mermaid diagram inside it is the `mermaid` island, and shows its source until it loads.

| Field     | Type     | Required | Details |
| --------- | -------- | -------- | ------- |
| `blockId` | string   | No       |         |
| `body`    | richtext | No       |         |

### `quote`

- **Component:** `shared.quote` (article and About blocks)
- **Category:** `writing`; the palette's search also finds it by "blockquote", "citation", "pull quote", "cita"
- **Options:**
  - `width`: `prose`, `wide`; default `prose`
  - `align`: `start`, `center`; default `start`
- **Cost:** 293 B of CSS and 259 B of JS, gzip
- **Static:** Itself: the block needs no JavaScript.

| Field       | Type   | Required | Details                    |
| ----------- | ------ | -------- | -------------------------- |
| `blockId`   | string | No       |                            |
| `quote`     | text   | No       |                            |
| `author`    | string | No       |                            |
| `role`      | string | No       |                            |
| `sourceUrl` | string | No       | matches `^https?:\/\/\S+$` |

### `media`

- **Component:** `shared.media` (article and About blocks)
- **Category:** `media`; the palette's search also finds it by "image", "video", "file", "figure", "imagen", "vídeo", "archivo"
- **Options:**
  - `width`: `prose`, `wide`; default `prose`
  - `ratio`: `16:9`, `4:3`, `1:1`, `auto`; default `16:9`
- **Cost:** 543 B of CSS and 1400 B of JS, gzip
- **Static:** Itself: the block needs no JavaScript.

| Field     | Type                          | Required | Details |
| --------- | ----------------------------- | -------- | ------- |
| `blockId` | string                        | No       |         |
| `file`    | media (images, files, videos) | No       |         |
| `caption` | text                          | No       |         |
| `credit`  | `shared.image-credit`         | No       |         |

### `playground`

- **Component:** `shared.playground` (article and About blocks)
- **Category:** `media`; the palette's search also finds it by "code runner", "sandbox", "interactive", "run code", "ejecutar código", "interactivo"
- **Options:**
  - `height`: `s`, `m`, `l`, `full`; default `m`
- **Cost:** 633 B of CSS and 1758 B of JS, gzip; the `playground` island (budget `playground`) loads 67645 B of JS, gzip, once used
- **Island:** `runtime`; loads 406.7 kB once used, when it scrolls into view
- **Static alternative needs:** `expectedOutput`, filled in before the page is sent to review
- **Static:** The highlighted code and its expected output.

| Field            | Type        | Required | Details                       |
| ---------------- | ----------- | -------- | ----------------------------- |
| `blockId`        | string      | No       |                               |
| `runtime`        | enumeration | Yes      | `python`, `sql`, `javascript` |
| `code`           | text        | Yes      | at most 5000 characters       |
| `expectedOutput` | text        | No       | at most 5000 characters       |
| `setup`          | text        | No       | at most 20000 characters      |
| `caption`        | text        | No       |                               |

### `code`

- **Component:** `shared.code` (page sections, and article and About blocks)
- **Category:** `writing`; the palette's search also finds it by "snippet", "source", "syntax", "código", "fragmento"
- **Options:**
  - `width`: `prose`, `wide`, `full`; default `prose`
- **Cost:** 1240 B of CSS and 867 B of JS, gzip
- **Static:** Itself: the code is highlighted on the server and needs no JavaScript. A copy button, if the theme offers one, is a progressive enhancement and is absent without JavaScript.

| Field       | Type        | Required | Details                                                                                                                             |
| ----------- | ----------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `blockId`   | string      | No       |                                                                                                                                     |
| `code`      | text        | No       |                                                                                                                                     |
| `language`  | enumeration | No       | `bash`, `shell`, `javascript`, `typescript`, `json`, `yaml`, `xml`, `css`, `python`, `sql`, `diff`, `dockerfile`, `ini`, `markdown` |
| `filename`  | string      | No       |                                                                                                                                     |
| `highlight` | json        | No       |                                                                                                                                     |
| `caption`   | text        | No       |                                                                                                                                     |

### `table`

- **Component:** `shared.table` (page sections, and article and About blocks)
- **Category:** `writing`; the palette's search also finds it by "spreadsheet", "rows", "columns", "tabla", "filas", "columnas"
- **Options:**
  - `width`: `prose`, `wide`, `full`; default `prose`
  - `density`: `comfortable`, `compact`; default `comfortable`
- **Cost:** 805 B of CSS and 1186 B of JS, gzip
- **Static:** Itself: a `<table>` with its `<caption>` and `scope` on its header cells, which scrolls inside its own box at phone width and needs no JavaScript.

| Field          | Type                              | Required | Details |
| -------------- | --------------------------------- | -------- | ------- |
| `blockId`      | string                            | No       |         |
| `caption`      | text                              | No       |         |
| `columns`      | `shared.table-column`, repeatable | No       |         |
| `rows`         | `shared.table-row`, repeatable    | No       |         |
| `headerColumn` | boolean                           | No       |         |

### `callout`

- **Component:** `shared.callout` (page sections, and article and About blocks)
- **Category:** `writing`; the palette's search also finds it by "note", "tip", "warning", "danger", "admonition", "nota", "consejo", "aviso"
- **Options:**
  - `kind`: `note`, `tip`, `warning`, `danger`; default `note`
  - `width`: `prose`, `wide`, `full`; default `prose`
  - `iconStyle`: `outline`, `filled`; default `outline`
- **Default icons:** while `icon` is empty, `info-circle` for `note`, `bulb` for `tip`, `alert-triangle` for `warning`, `alert-octagon` for `danger`
- **Cost:** 1895 B of CSS and 610 B of JS, gzip; its icons add 97 B of sprite entries, gzip
- **Static:** Itself: the block needs no JavaScript.

| Field     | Type                  | Required | Details                                                        |
| --------- | --------------------- | -------- | -------------------------------------------------------------- |
| `blockId` | string                | No       |                                                                |
| `title`   | string                | No       |                                                                |
| `body`    | richtext              | Yes      |                                                                |
| `icon`    | icon (`micelio.icon`) | No       | a name of the icon catalogue, drawn in the block's `iconStyle` |

### `steps`

- **Component:** `shared.steps` (page sections, and article and About blocks)
- **Category:** `writing`; the palette's search also finds it by "timeline", "procedure", "instructions", "history", "pasos", "procedimiento", "cronología", "línea de tiempo"
- **Options:**
  - `variant`: `numbered`, `timeline`; default `numbered`
  - `iconStyle`: `outline`, `filled`; default `outline`
- **Cost:** 861 B of CSS and 1920 B of JS, gzip; its icons add 97 B of sprite entries, gzip
- **Static:** Itself: an `<ol>` numbered by CSS counters, which needs no JavaScript.

| Field     | Type                      | Required | Details    |
| --------- | ------------------------- | -------- | ---------- |
| `blockId` | string                    | No       |            |
| `items`   | `shared.step`, repeatable | Yes      | at least 1 |

### `tabs`

- **Component:** `shared.tabs` (page sections, and article and About blocks)
- **Category:** `writing`; the palette's search also finds it by "pills", "panels", "platforms", "pestañas", "paneles", "plataformas"
- **Options:**
  - `variant`: `tabs`, `pills`; default `tabs`
  - `iconStyle`: `outline`, `filled`; default `outline`
- **Cost:** 1895 B of CSS and 610 B of JS, gzip; its icons add 97 B of sprite entries, gzip; the `tabs` island (budget `tabs`) loads 1567 B of JS, gzip, once used
- **Island:** `data`; loads 1.5 kB once used, when it scrolls into view
- **Static alternative needs:** `items`, filled in before the page is sent to review
- **Static:** Every panel in order, each under its label as a heading. The row of tabs appears once the island loads.

| Field     | Type                     | Required | Details    |
| --------- | ------------------------ | -------- | ---------- |
| `blockId` | string                   | No       |            |
| `items`   | `shared.tab`, repeatable | Yes      | at least 1 |

### `toc`

- **Component:** `shared.toc` (page sections, and article and About blocks)
- **Category:** `writing`; the palette's search also finds it by "table of contents", "contents", "index", "outline", "tabla de contenidos", "contenido", "índice"
- **Options:**
  - `density`: `comfortable`, `compact`; default `comfortable`
- **Cost:** 375 B of CSS and 790 B of JS, gzip
- **Static:** Itself: a list of links to the headings of the page, built on the server, which needs no JavaScript. A heading without an anchor is not listed.

| Field     | Type    | Required | Details                            |
| --------- | ------- | -------- | ---------------------------------- |
| `blockId` | string  | No       |                                    |
| `title`   | string  | No       |                                    |
| `depth`   | integer | Yes      | at least 2; at most 3; default `3` |

### `comparison`

- **Component:** `shared.comparison` (page sections, and article and About blocks)
- **Category:** `writing`; the palette's search also finds it by "compare", "versus", "matrix", "comparación", "comparativa", "comparar"
- **Options:**
  - `variant`: `table`, `cards`; default `table`
  - `width`: `prose`, `wide`, `full`; default `prose`
- **Cost:** 805 B of CSS and 1186 B of JS, gzip
- **Static:** Itself: a `<table>` whose cells are text, with a decorative icon beside yes, no and partial. In `cards` the same table reflows by CSS at phone width. It needs no JavaScript.

| Field     | Type                                   | Required | Details    |
| --------- | -------------------------------------- | -------- | ---------- |
| `blockId` | string                                 | No       |            |
| `columns` | `shared.comparison-column`, repeatable | Yes      | at least 1 |
| `rows`    | `shared.comparison-row`, repeatable    | Yes      | at least 1 |

### `changelog`

- **Component:** `shared.changelog` (page sections, and article and About blocks)
- **Category:** `writing`; the palette's search also finds it by "release notes", "releases", "versions", "what's new", "notas de versión", "versiones", "novedades", "registro de cambios"
- **Options:**
  - `width`: `prose`, `wide`, `full`; default `prose`
  - `density`: `comfortable`, `compact`; default `comfortable`
- **Cost:** 1895 B of CSS and 610 B of JS, gzip
- **Static:** Itself: the entries, newest first, each with its version, its date and its tags as text. It needs no JavaScript.

| Field     | Type                                 | Required | Details    |
| --------- | ------------------------------------ | -------- | ---------- |
| `blockId` | string                               | No       |            |
| `entries` | `shared.changelog-entry`, repeatable | Yes      | at least 1 |

### `reusable`

- **Component:** `section.reusable` (page sections)
- **Category:** `structure`; the palette's search also finds it by "shared", "global", "reutilizable", "compartido"
- **Options:** none
- **Cost:** 814 B of CSS and 1593 B of JS, gzip
- **Static:** The block it references, as that block renders with no JavaScript; nothing while the target has no published version in the page's locale.

| Field           | Type                                         | Required | Details |
| --------------- | -------------------------------------------- | -------- | ------- |
| `blockId`       | string                                       | No       |         |
| `reusableBlock` | relation to `plugin::micelio.reusable-block` | No       |         |
| `group`         | `section.group`                              | No       |         |

## Parts

Nested components: each exists only inside the `schema` of the blocks listed with it.

### `section.faq-item`

Nested in `faq`.

| Field         | Type     | Required | Details         |
| ------------- | -------- | -------- | --------------- |
| `itemId`      | string   | No       |                 |
| `question`    | string   | Yes      |                 |
| `answer`      | richtext | Yes      |                 |
| `defaultOpen` | boolean  | No       | default `false` |

### `section.feature-item`

Nested in `feature-grid`.

| Field    | Type                       | Required | Details                                                        |
| -------- | -------------------------- | -------- | -------------------------------------------------------------- |
| `itemId` | string                     | No       |                                                                |
| `icon`   | icon (`micelio.icon`)      | No       | a name of the icon catalogue, drawn in the block's `iconStyle` |
| `title`  | string                     | Yes      |                                                                |
| `text`   | text                       | No       |                                                                |
| `link`   | `section.link`             | No       |                                                                |
| `badges` | `shared.badge`, repeatable | No       |                                                                |

### `section.group`

Nested in `hero`, `feature-grid`, `media-showcase`, `stats`, `logo-cloud`, `testimonials`, `pricing`, `faq`, `cta`, `post-list`, `newsletter`, `gallery`, `scene`, `reusable`.

| Field     | Type        | Required | Details                       |
| --------- | ----------- | -------- | ----------------------------- |
| `groupId` | string      | Yes      |                               |
| `tone`    | enumeration | Yes      | `default`, `raised`, `accent` |

### `section.hero-badge`

Nested in `hero`.

| Field  | Type                  | Required | Details                                                        |
| ------ | --------------------- | -------- | -------------------------------------------------------------- |
| `text` | string                | No       |                                                                |
| `icon` | icon (`micelio.icon`) | No       | a name of the icon catalogue, drawn in the block's `iconStyle` |

### `section.link`

Nested in `hero`, `feature-grid`, `media-showcase`, `pricing`, `cta`.

| Field          | Type                  | Required | Details                                                        |
| -------------- | --------------------- | -------- | -------------------------------------------------------------- |
| `label`        | string                | Yes      |                                                                |
| `url`          | string                | Yes      | matches `^(https?:\/\/\S+\|mailto:\S+\|\/\S*)$`                |
| `icon`         | icon (`micelio.icon`) | No       | a name of the icon catalogue, drawn in the block's `iconStyle` |
| `iconPosition` | enumeration           | No       | `start`, `end`, `only`; default `start`                        |
| `external`     | boolean               | No       |                                                                |
| `download`     | boolean               | No       |                                                                |

### `section.logo`

Nested in `logo-cloud`.

| Field    | Type           | Required | Details                    |
| -------- | -------------- | -------- | -------------------------- |
| `itemId` | string         | No       |                            |
| `image`  | media (images) | Yes      |                            |
| `name`   | string         | Yes      |                            |
| `url`    | string         | No       | matches `^https?:\/\/\S+$` |

### `section.media-bullet`

Nested in `media-showcase`.

| Field    | Type                  | Required | Details                                                        |
| -------- | --------------------- | -------- | -------------------------------------------------------------- |
| `itemId` | string                | No       |                                                                |
| `text`   | string                | Yes      |                                                                |
| `icon`   | icon (`micelio.icon`) | No       | a name of the icon catalogue, drawn in the block's `iconStyle` |

### `section.plan`

Nested in `pricing`.

| Field            | Type                               | Required | Details                                                 |
| ---------------- | ---------------------------------- | -------- | ------------------------------------------------------- |
| `itemId`         | string                             | No       |                                                         |
| `name`           | string                             | Yes      |                                                         |
| `link`           | `section.link`                     | No       |                                                         |
| `recommended`    | boolean                            | No       | default `false`                                         |
| `featureItems`   | `section.plan-feature`, repeatable | No       |                                                         |
| `prices`         | `section.plan-price`, repeatable   | No       |                                                         |
| `currency`       | string                             | No       | matches `^[A-Z]{3}$`; ISO 4217 code, such as COP or EUR |
| `priceNote`      | string                             | No       |                                                         |
| `highlightLabel` | string                             | No       |                                                         |

### `section.plan-feature`

Nested in `pricing`.

| Field      | Type                  | Required | Details                                                        |
| ---------- | --------------------- | -------- | -------------------------------------------------------------- |
| `itemId`   | string                | No       |                                                                |
| `text`     | string                | Yes      |                                                                |
| `included` | boolean               | No       | default `true`                                                 |
| `icon`     | icon (`micelio.icon`) | No       | a name of the icon catalogue, drawn in the block's `iconStyle` |

### `section.plan-price`

Nested in `pricing`.

| Field    | Type        | Required | Details                 |
| -------- | ----------- | -------- | ----------------------- |
| `period` | enumeration | Yes      | `month`, `year`, `once` |
| `amount` | string      | Yes      |                         |

### `section.stat`

Nested in `stats`.

| Field    | Type   | Required | Details |
| -------- | ------ | -------- | ------- |
| `itemId` | string | No       |         |
| `value`  | string | Yes      |         |
| `label`  | string | Yes      |         |

### `section.testimonial`

Nested in `testimonials`.

| Field       | Type           | Required | Details                    |
| ----------- | -------------- | -------- | -------------------------- |
| `itemId`    | string         | No       |                            |
| `quote`     | text           | Yes      |                            |
| `author`    | string         | Yes      |                            |
| `role`      | string         | No       |                            |
| `avatar`    | media (images) | No       |                            |
| `sourceUrl` | string         | No       | matches `^https?:\/\/\S+$` |
| `logo`      | media (images) | No       |                            |
| `rating`    | integer        | No       | at least 1; at most 5      |

### `shared.badge`

Nested in `feature-grid`.

| Field        | Type                  | Required | Details                                                        |
| ------------ | --------------------- | -------- | -------------------------------------------------------------- |
| `label`      | string                | Yes      |                                                                |
| `icon`       | icon (`micelio.icon`) | No       | a name of the icon catalogue, drawn in the block's `iconStyle` |
| `customIcon` | media (images)        | No       |                                                                |
| `url`        | string                | No       | matches `^(https?:\/\/\S+\|mailto:\S+\|\/\S*)$`                |

### `shared.changelog-entry`

Nested in `changelog`.

| Field     | Type                               | Required | Details |
| --------- | ---------------------------------- | -------- | ------- |
| `itemId`  | string                             | No       |         |
| `version` | string                             | Yes      |         |
| `date`    | date                               | Yes      |         |
| `title`   | string                             | No       |         |
| `body`    | richtext                           | No       |         |
| `tags`    | `shared.changelog-tag`, repeatable | No       |         |

### `shared.changelog-tag`

Nested in `changelog`.

| Field   | Type        | Required | Details                                            |
| ------- | ----------- | -------- | -------------------------------------------------- |
| `value` | enumeration | Yes      | `added`, `changed`, `fixed`, `removed`, `security` |

### `shared.comparison-cell`

Nested in `comparison`.

| Field   | Type        | Required | Details                        |
| ------- | ----------- | -------- | ------------------------------ |
| `value` | enumeration | Yes      | `yes`, `no`, `partial`, `text` |
| `text`  | string      | No       |                                |

### `shared.comparison-column`

Nested in `comparison`.

| Field         | Type    | Required | Details         |
| ------------- | ------- | -------- | --------------- |
| `itemId`      | string  | No       |                 |
| `label`       | string  | Yes      |                 |
| `highlighted` | boolean | No       | default `false` |

### `shared.comparison-row`

Nested in `comparison`.

| Field     | Type                                 | Required | Details    |
| --------- | ------------------------------------ | -------- | ---------- |
| `itemId`  | string                               | No       |            |
| `feature` | string                               | Yes      |            |
| `cells`   | `shared.comparison-cell`, repeatable | Yes      | at least 1 |

### `shared.image-credit`

Nested in `gallery`, `media`.

| Field           | Type        | Required | Details                                                                                                            |
| --------------- | ----------- | -------- | ------------------------------------------------------------------------------------------------------------------ |
| `kind`          | enumeration | Yes      | `photo`, `illustration`, `diagram`, `screenshot`; default `photo`                                                  |
| `author`        | string      | No       |                                                                                                                    |
| `authorUrl`     | string      | No       | matches `^https?:\/\/\S+$`                                                                                         |
| `source`        | string      | No       |                                                                                                                    |
| `sourceUrl`     | string      | No       | matches `^https?:\/\/\S+$`                                                                                         |
| `license`       | enumeration | Yes      | `own-work`, `cc0`, `public-domain`, `cc-by-4.0`, `cc-by-sa-4.0`, `cc-by-nc-4.0`, `unsplash`, `permission`, `other` |
| `licenseUrl`    | string      | No       | matches `^https?:\/\/\S+$`                                                                                         |
| `modifications` | string      | No       |                                                                                                                    |

### `shared.slide`

Nested in `gallery`.

| Field     | Type                  | Required | Details |
| --------- | --------------------- | -------- | ------- |
| `itemId`  | string                | No       |         |
| `file`    | media (images)        | Yes      |         |
| `caption` | text                  | No       |         |
| `credit`  | `shared.image-credit` | No       |         |

### `shared.step`

Nested in `steps`.

| Field    | Type                  | Required | Details                                                        |
| -------- | --------------------- | -------- | -------------------------------------------------------------- |
| `itemId` | string                | No       |                                                                |
| `title`  | string                | Yes      |                                                                |
| `text`   | text                  | Yes      |                                                                |
| `icon`   | icon (`micelio.icon`) | No       | a name of the icon catalogue, drawn in the block's `iconStyle` |
| `date`   | date                  | No       |                                                                |

### `shared.tab`

Nested in `tabs`.

| Field    | Type                  | Required | Details                                                        |
| -------- | --------------------- | -------- | -------------------------------------------------------------- |
| `itemId` | string                | No       |                                                                |
| `label`  | string                | Yes      |                                                                |
| `body`   | richtext              | Yes      |                                                                |
| `icon`   | icon (`micelio.icon`) | No       | a name of the icon catalogue, drawn in the block's `iconStyle` |

### `shared.table-column`

Nested in `table`.

| Field    | Type        | Required | Details           |
| -------- | ----------- | -------- | ----------------- |
| `itemId` | string      | No       |                   |
| `label`  | string      | No       |                   |
| `align`  | enumeration | No       | `start`, `center` |

### `shared.table-row`

Nested in `table`.

| Field    | Type   | Required | Details |
| -------- | ------ | -------- | ------- |
| `itemId` | string | No       |         |
| `cells`  | json   | No       |         |

<!-- blocks:reference:end -->
