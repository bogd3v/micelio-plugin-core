# How the repository is laid out

The long descriptions of the subsystems that `AGENTS.md` summarises. Read the section of the area you change; `AGENTS.md` keeps the rules and the pointers.

## Preview

`preview/` is the preview (ADR-0019, section 3): `credentials.ts` makes and checks the preview token, grant and system grant (pure functions, no Strapi import: random, hashed, bound, 60 s, 15 min and 60 s; `bindingOf` copies a token's binding, its theme and accent overrides as given included, to the grant the exchange issues), `access.ts` finds a draft and checks that an admin user's abilities may read it, `draft-query.ts` is the draft read: an allowlist for its query (only `populate`; a relation goes one level, except the reusable block a grant bound to a reference serves, whose `fields` and `blocks` (as a zone of the document) may be populated, within the API token's abilities, a media attribute only `fields`), a related entry read as published (the reusable block a system grant bound to a reference names, as its draft, in a published page), `keep-to-site.ts` keeps its populated relations to the grant's site, `revocation.ts` revokes on logout, before the logout answers, `permissions.ts` registers `plugin::micelio.preview`, `shortcut.ts` answers Strapi's own "Open preview" button with the admin page, unless the host configured `admin.preview`. The `preview` service stores the credentials in the internal type `preview-credential` (`content-types/`, hidden from the Content Manager) behind `POST /micelio/preview/token` (admin) and `POST /api/micelio/preview/exchange` and `GET /api/micelio/preview/draft` (content API, the frontend's API token). A system grant has no admin user and holds the draft's version, or, bound to a reference, a reusable block and the version of its draft: only plugin code mints one (`issueSystemGrant`, for the budget at publish), no route does. `docs/operate/preview.md` is the flow and what the frontend needs.

## Page weight budget

`budget/` is the page weight budget (ADR-0019, amendment of 2026-10-25): `rules.ts` (pure: the budget of a page type and site, the excess, the report's schema, which types are measured), `weight-client.ts` (the request to the frontend's weight route with a system grant: no redirect, bounded retries on `429`, fail closed). The `budget` service measures a draft and `performTransition` calls it on every publish of a type that `budgets.contentTypes` lists (by default `api::page.page` and `api::article.article`, the types the frontend previews; the default is applied in code, not in the config's defaults, since Strapi merges arrays index by index) and that is site-scoped, editorial and has a dynamic zone, refusing with `pageOverBudget` or `previewUnavailable`. The publish of a reusable block has it measure, two at a time, each published page that shows the block with the block's draft in place, through a system grant bound to the reference (`assertPagesWithinBudget`), and refuse naming the page; `POST /micelio/budget/measure` (`controllers/budget.ts`) serves the cost meter with the report the admin read from the frontend with the editor's own grant, and mints no grant. The budgets are `budgets` in the plugin's config. `docs/operate/budgets.md` is the how-to.

## Page settings and redirects

`page-settings/` is what a host's page type gains with `withPageSettings`
(bogd3v/micelio-plugin-core#52, [the guide](../guide/pages.md)): `index.ts` adds `pageType` and
the `visibility` component (`components/page/`, category `micelio-page`, registered like the
editorial one), `redirects.ts` is pure (what a change of address does to the redirects of a
page: write one, point the older ones at the new address, drop the one from an address the page
returns to) and `record.ts` writes them through the document service. `performTransition` calls
`record.ts` inside one `strapi.db.transaction` with the publish, so a redirect that cannot be
written leaves the page at its live address. `plugin::micelio.redirect`
(`content-types/redirect/`, visible in the Content Manager, exported as `redirects.json` and not as a content type) is keyed by site;
its `rule` is `slug-change` (`createdBy` is Strapi's own audit relation).
`controllers/redirects.ts` answers the content API list with its `ETag`.
`documents.ts` is the document service middleware that refuses a redirect whose `from` or `to`
is not a path of the site (`isSitePath` in `redirects.ts`: one `/`, no `//`, no backslash, no
scheme, no control character) on `create`, `update` and `clone`; the list never serves a row that fails it.

## SEO and social

`seo/` and `contract/seo.ts` are the SEO and social fields of a page (#53,
[the guide](../guide/seo.md)). `contract/seo.ts` imports nothing, so the server and the admin
share it: the limits, the derivations (`deriveMetaTitle`, `deriveMetaDescription`,
`firstParagraphOf`, and `heroFileOf`, the file a hero gives as the social image), the checks (`checkSeo`, `repeatsTitle`) and the structured data
(`structuredDataFor`, `structuredDataProblem`). `index.ts` knows a type with a `seo` component
(`hasSeo`) and lifts the `maxLength` that the host declares on `metaTitle` and `metaDescription`
at `register` (`liftSeoLimits`): Strapi enforces it on a draft too, and the counters must never
hold a save. `documents.ts` is the document service middleware on `create` and `update` of a page
type with page settings and a `seo` component: it fills the empty fields from the page
(`read.ts` reads the draft with the media of each block populated) and adds the `id` of the
stored component to the data, so the fields a write does not name are kept (it creates no component
when the host requires the description and none can be derived), and refuses structured
data that is not JSON-LD (`structuredDataInvalid`). `check.ts` is what `performTransition` runs
on a move out of `draft` (`seoInvalid`, and the warning `descriptionRepeatsTitle`).

The admin tab is `components/builder/SeoTab.tsx` (`SeoPreviews.tsx` draws the three previews,
`SeoFields.tsx` is its field and help styles): `utils/builder/seo.ts` reads the component and
draws no component; `Generate from title` fetches the frontend's card route with the editor's
preview grant (`cardRoute`) and uploads the PNG with the admin's own client; it never goes
through the server.

## Block settings

`block-settings/` is what a site manages of the catalogue (#51; `docs/operate/block-catalogue.md`).
`rules.ts` is pure: it checks a setting against the contract (`findSettingViolation`), merges a
site's defaults over the core's (`mergedOptions`), finds the catalogue blocks in the data of a
document wherever they sit (`blockIdsIn`: dynamic zones, component attributes and the parts
nested in a component) and decides which of them a save may not add (`findBlockNotAllowed`: an
addition is more of a block than the stored draft holds, of a block the site disabled, does not
allow on the page's type, or whose `module` in `contract/section-blocks.ts` the site's `modules` has off:
`moduleOffOf`). `check.ts` reads the site's settings, its `modules` (only when a block of the write
declares a `module`) and the stored draft for one write and is the one check behind both `documents.ts`, the document
service middleware on `create`, `update` and `clone`, and the dry run of an import
(`site-export/import-plan.ts`), so an archive is refused before anything is written. The same
middleware validates the writes to `plugin::micelio.block-setting`. `error.ts` has
`BlockNotAllowedError` and `BlockSettingError`, which the `site-scope` route middleware (content
API) and `controllers/block-settings.ts` (admin) answer as problem details. The `blockSettings`
service (`services/block-settings.ts`) reads and writes the rows through the document service,
builds the merged view of `GET /micelio/blocks?site=` and the Block catalogue page's view, and
scans the site's pages for the blocks they hold (database only). `permissions.ts` registers
`plugin::micelio.blocks.read` and `.manage`. The type has `export: never` and is hidden from the
Content Manager: the page is its editor.

## Page templates

`page-templates/` is what a template is made of (#54, [the guide](../guide/templates.md)).
`rules.ts` is pure: `shapeContent` keeps the options, the settings and, for `sample`, the text of a
block's stored content, never a file or a link, reading the component's attributes (applying it to
its own result changes nothing; the `currency` of a plan, a string by type, is one of the settings); `samplesOf` and `findSampleText` are the sample texts a page
copies and the blocks that still hold them; `costKbOf`, `thumbnailOf` and `parseTemplateDocument`
are the structure's weight, its thumbnail and the read of an exported file. `check.ts` reads a
draft for `performTransition`, which refuses `sampleTextPresent`. The `pageTemplates` service
(`services/page-templates.ts`) declares the service's types and hands each call to a module by job:
`read.ts` reads templates (the list, one template, the manage page and the pages made from each);
`write-checks.ts` is what a write passes first (`evaluate`: options, budget, scope over every site,
name; `validated` and `mustBeEditable`); `from-page.ts` inspects a page and saves it as a template;
`store.ts` writes the template through the document service (create, new version, retire,
duplicate); `create-page.ts` makes a page from one; `export-import.ts` is the JSON document; and
`offers.ts` is the Template tab (`offer`, `apply`, `switchTo`, `detach`).
`controllers/page-templates.ts` checks the permissions and answers the problem details.
What comes from outside the code is checked with `readAs` (`utils/shape.ts`), and `schemas.ts`
holds the shapes of a template row. A stored `blocks`, `history` or `pageTypes` that does not have
its shape, which only a database edit or another plugin can leave, answers 500 and is logged with
the template's `documentId` and the failing path; an empty `history` or `pageTypes` column keeps
its fallback. A page's `templateFixed` marks are not checked (`storedMarksOf` of `changes.ts`): a
hand-edited site archive can restore another shape, and the page is still saved.
`permissions.ts` registers `plugin::micelio.templates.manage`. A CMS-wide template is a row of the
site that saved it with `scope: cms`, so the type keeps `withSiteScope`. `withPageSettings` adds
`templateId`, `templateVersion` and the private `templateSamples` and `templateFixed` to a page
type. `changes.ts` (pure, #55) diffs two versions of a template (`diffTemplates`), applies an offer
to a page's zone (`applyOffer`), plans a switch (`planSwitch`) and finds a fixed block an edit
would remove or reorder (`findFixedViolation`) and moves the marks with their blocks
(`followFixed`); blocks are matched by catalogue id and occurrence, since a page keeps no id of
its template's blocks, and a fixed block in an edit by its row `id`. `documents.ts` is the
document service middleware that refuses that edit (`templateBlockFixed`); the plugin's own writes
run inside `asTemplateWrite`, and `templateFixed` is not writable from a route. It is kept per locale, like `templateId` (the marks name the blocks of one
locale's zone, and the attribute is hidden, so no sync copies it); detach acts on the locale it names. A template row keeps `retired` and its
`history`: every version with its blocks, which is what the offer diffs against. The service also
runs the manage page (`manage`, `update`, `retire`, `duplicate`) and the Template tab (`offer`,
`apply`, `switchTo`, `detach`). The admin has
`components/SaveTemplateDialog.tsx` (opened from the page settings drawer),
`pages/TemplatesGalleryPage.tsx` at `new/:uid` (opened by the create view's
`components/NewFromTemplateAction.tsx`) and `components/TemplateThumbnail.tsx`; the builder greys
the sample texts of `BuilderDocument.samples`, never the `currency` of a plan (`isCode` of
`utils/is-code.ts`, the rule `rules.ts` reads too), and locks the blocks of `BuilderDocument.fixed`.
`pages/TemplatesManagePage.tsx` (`templates`) is the Page templates page,
`pages/TemplateBuilderPage.tsx` (`templates/:id/edit`) the builder without the preview frame, on
`useTemplateDocument`, and `components/builder/TemplateTab.tsx` the Template tab of the drawer.

## Site export and import

`site-export/` writes and reads the site archive of `docs/export-format.md`, behind the `siteExport` service: `exporter.ts` (with its `scope`) and `importer.ts`, `dry-run.ts` (`preview`: what an import would do, written nowhere), `inspect.ts` (the decision for one document, shared by the import and its dry run), `keep-both.ts` (the policy that gives the archive's documents ids of their own), the types and documents they share (`model.ts`), the export names and policies a type declares (`names.ts`), each attribute to the archive and back (`serialise.ts`, `deserialise.ts`), what an import checks before it writes (`archive.ts`, `import-plan.ts`), the media bytes (`media.ts`, `store-media.ts`) and a ustar writer and reader (`tar.ts`).

## Admin

`admin/src/` — the admin entry (`index.ts`, exported as `./strapi-admin`), the **Micelio** menu
entry (no permission of its own; `pages/MicelioLayout.tsx`: the sub-navigation, with the core's
items from `navigation.ts`, each shown to a role with its permission, the number of pages in review next to
In review (`hooks/useInReviewCount.ts`, `countInReview` in `navigation.ts`: one `GET /micelio/review` per
move inside the section), and the pages of sibling plugins from `GET /micelio/admin-pages` and the components they provide through `pageRegistry.ts`),
the Sites page (`pages/SitesPage.tsx`, with the card, the fields and the section panel in `components/sites/`, `hooks/useSites.ts`, `hooks/useSiteEntry.ts`, `utils/sitesPage.ts`: a searchable table of the sites and, for the selected one, a card with the form of its five core fields (read and saved through the Content Manager's admin API, in Strapi's default locale) and the panel of each section the caller may read, which sibling plugins provide through `registerSitePanel` in `pageRegistry.ts`; `GET /micelio/sites` answers the sections and their `panel` names), the Customize page (`pages/CustomizePage.tsx`, #60, `components/customize/`, `hooks/useSiteCustomization.ts`, `hooks/useContrast.ts`, `utils/customize.ts`: the fields a site owner may change without touching the theme, read and saved through the Content Manager's admin API in the locale the page shows, with only those fields in the body; the AA result of each mode's accent from the frontend's `GET /_micelio/contrast`, asked with the editor's own preview grant for one page of the site, which a frame that is never shown gets as the cost meter does; `docs/guide/customize.md`), the customizer (`pages/CustomizerPage.tsx` at `customize/live?site=<slug>`, #61, with no item, and `components/customize/AccentPanel.tsx`, with its bar, column and helpers in `components/customize/customizerLayout.tsx`: the accent of each mode and the contrast matrix of the selected one beside a frame of the same page, whose token `usePreviewSource` asks with the candidates as `accentOverrides` once the editor stops typing; its save sends the site's `theme` alone, `accentsBodyOf` of `utils/customize.ts`; `docs/guide/customize.md`, "The live preview"), the status page (`pages/StatusPage.tsx`, with one file per section in `components/status/`), Export and import (`pages/TransferPage.tsx` with
`components/ExportPanel.tsx` and `ImportPanel.tsx`, `utils/transfer.ts`) and About
(`pages/AboutPage.tsx`, which shows what `GET /micelio/about` gathers), the preview page (ADR-0019;
`pages/PreviewPage.tsx` at `preview/:uid/:documentId`, which no menu item opens: the **Preview**
button of the Content Manager's edit view does, `components/PreviewHeaderAction.tsx`, registered in
`bootstrap` and shown by `utils/previewAction.ts` for a site-scoped type with a dynamic zone; with
`components/PreviewFrame.tsx`, which also tells the page when a loaded frame stayed silent
(`READY_WAIT_SECONDS`) for the notice and **Open in a new tab**, `hooks/useEntry.ts`,
`hooks/usePreviewSource.ts` (the token request, for the frame and for the new tab) and the pure
helpers of `utils/previewPane.ts`; `docs/operate/preview.md`), whose entry column carries the cost
meter (`components/CostMeter.tsx`, `hooks/useBudget.ts`, which reads the weight route of the site
once the frame holds the grant, the pure thresholds of `utils/costMeter.ts`), the cost line in the
edit view's side panel (`components/CostPanelAction.tsx`, registered in `bootstrap` with
`addEditViewSidePanel`, and `CostPanel.tsx`, which measures on demand, `docs/operate/budgets.md`),
and the review flow (#57: `components/builder/ReviewActions.tsx`, the builder's editorial buttons;
`components/builder/ReviewDialogs.tsx`, their dialogs, which the In review page and the edit view's
editorial panel (#164: `components/EditorialPanel.tsx`, registered in `bootstrap` with
`addEditViewSidePanel` before `CostPanel`, with the pure helpers of `utils/editorialPanel.ts`) use
too; `pages/ReviewPage.tsx`, the In review page; `hooks/useTransition.ts`, which asks
`POST /micelio/transitions` and shows a refusal or a warning as a notification with a link to the
block; the pure helpers of `utils/review.ts`, which read a budget refusal with `utils/refusal.ts`;
`docs/guide/review.md`), and its translations (`translations/en.json`, `es.json`; `messages.ts`
reads them). It imports the server's types (`server/src/types/`) type-only, and nothing from
`@strapi/icons`: that package cannot be required in Node (`components/MicelioIcon.tsx`, the mark of
the menu entry).

### Builder

The builder page (issue #49, [the guide](../guide/builder.md)) is `pages/BuilderPage.tsx` at
`builder/:uid/:documentId`. It is split by concern:

- `components/builder/` has one file for each panel: `Palette`, `BlockList`, `BlockPanel`,
  `Overlay` (what the admin draws over the frame), `BuilderHeader`, `layout` and `Motion`
  (the tokens of the Motion artboard), and `IslandBadge` (issue #56: the one mark of an island in
  the palette, the block list, the preview and the panel, in the design's `secondary` blue, which
  nothing else in the builder uses),
  `PageSettingsDrawer` (the General tab of the page
  settings, [the guide](../guide/pages.md)) and `controls` (the segmented choice and the icon
  button the panels share). The regions of the page are files too: `BuilderNotices` (a lost
  schedule, a conflict, a refused save), `BuilderSidebar` (the palette and the block list),
  `BuilderPreview` (the frame, or why there is none) and `PageDialogs` (the page settings drawer and
  Save as template). `BlockPanel` shows its fields with `TextInputs` (a `richtext` field with
  the Markdown toolbar of `MarkdownInput`, whose edits are `applyMarkdown` of
  `utils/builder/markdown.ts`), `IconInputs`, `MediaInputs`, `RelationInputs` (#208: a
  combobox of the entries `GET /micelio/entries` lists for the page's site and locale, read by
  `hooks/useRelationEntries.ts`, with the stored entry from the Content Manager's relations route;
  the value it writes is `relationChange` of `utils/builder/relations.ts`) and `PartInputs` (#401:
  each single component of a block or an item, a link, a hero's badge or an image credit, as a
  titled group, sorted by `partFieldsOf` and written by `withPartValue` of
  `utils/builder/parts.ts`; a link's `url` is `LinkAddress`, **Page** over the pages of
  `GET /micelio/entries?pages=true`, read by `hooks/usePages.ts`, or **Address**). Both selects are
  `SearchSelect`, the panel's combobox on the Design System's `Popover`. The `linkToDraft` warnings
  of the last dry run of send to review (`linkWarningsOf`) show under the link they name. And what an island
  costs the visitor with `IslandCost`. `MediaInputs` is the panel's media fields (#133): it opens
  the Media Library dialog the upload plugin registers as `components['media-library']` (read with
  `useStrapiApp`, the admin's public API) and writes an image's alternative text to the file with
  `PUT /upload/files/:id`; it never uploads. `fieldStyle` holds what the panel's fields share
  (the label, the text field).
- `hooks/useBuilderDocument.ts` reads the draft and autosaves it: each save names the version it
  read (`X-Micelio-Expected-Version`, checked by `server/src/document-version/`, see
  [Saving over a version](../api.md#saving-over-a-version)), and a block that lacks a required
  field holds the save. The answer of a save goes over the blocks the page holds when it arrives
  (`applyAnswer` of `utils/builder/model.ts`): a block or item the CMS no longer holds loses its
  Strapi id, then a block the save created takes its own, and a save that waited reads the result.
  The document an answer describes is read by `utils/builder/document.ts`, and the hook re-exports
  what other files import from it.
  `useBuilderCatalogue.ts` reads the site's merged
  catalogue (`GET /micelio/blocks?site=`) and the components of the Content Manager.
  `useBuilderFrame.ts` is the conversation with the frame (phase 2 of the protocol),
  `useBuilderEdits.ts` the changes, `useBuilderShortcuts.ts` the keyboard (issue #50: one window
  listener over the table of `shortcuts.ts`, which also feeds
  `components/builder/ShortcutSheet.tsx`), `useBlockLookup.ts` what the catalogue says of each block
  of the page, and `useRefusalNotice.ts` the notification of a refused save
  (the way to the block it names is a button in `BuilderNotices`). `saveSettings` of
  `useBuilderDocument` saves the page's slug, type and visibility over the same version, and
  `usePageSettings.ts` reads what the drawer shows around them: the site's page types
  (`GET /micelio/budget/page-types`), the live slug and the redirects (the Content Manager's
  routes for `plugin::micelio.redirect`). The state of the page itself is in hooks that
  `BuilderPage` calls in a fixed order, which is the order their effects run in:
  `useBuilderContent.ts` (the draft and the catalogue of its site), `useBuilderPreview.ts` (where
  the frame loads from, what it reported and what it weighs), `useBuilderPalette.ts` (the rows, the
  search and the recent blocks; `Palette` keeps which categories are open with
  `usePaletteOpen.ts`, in the browser's storage), `useRenderedBlocks.ts` (the blocks the frame shows, with the render
  mode of each island), `useWantedBlock.ts` (selects the block the address names) and `useNow.ts`
  (the clock of the saved time).
- `hooks/useLeaveGuard.ts` asks before an editor with unsaved changes is left: `beforeunload` for a
  reload, closing the tab and leaving the admin, and `useBlocker` of `react-router-dom` for a
  navigation inside the admin, which goes on by itself once the page is no longer dirty.
  `components/builder/LeaveDialog.tsx` is the dialog of that navigation. `BuilderPage` and
  `TemplateBuilderPage` use both, each with its own title and reason.
- `shortcuts.ts` (in `admin/src/`) is pure: the table of actions with their keys and scopes, and
  `matchShortcut`, which holds the rules (nothing fires in a field but save, undo and `Esc`; no
  key without a modifier in the preview). The regions the rules read are marked in the markup
  with `data-shortcut-region` (`preview`, `panel`), `data-block-key` and `data-option-control`.
- `utils/builder/` is pure: the document (`document.ts`), the model of its blocks, the fields of the panel, the palette, the
  overlay's geometry, the messages, the undo history (with redo), the reading of a refusal,
  `islands.ts`
  (what the badge and the panel say of a block's island, from `contract/islands.ts`) and `run.ts`
  (when a run of a Playground block is sent, and which open run an answer is for).
- The render mode of an island (issue #56) is state of the page, by block key, never saved:
  `useRenderedBlocks` sends `micelio:renderMode` when the island label's toggle changes it and again
  for each toggled block after the frame's next `ready`, as the amendment of ADR-0019
  (2026-11-04) says.
- The run of a Playground block (issue #134) is `usePlaygroundRun`: **Run here** (`RunHere.tsx`
  in the panel) waits for the autosave until the frame shows the saved version, sends
  `micelio:run` with the block's address and an id, and fills the field of the block's static
  alternative with the `micelio:runResult` that names an open id, through `fill` of
  `useBuilderEdits` (one step of the undo history). A `ready` of the frame fails every open run as
  `runtimeUnavailable`, and a run with no answer within 70 seconds fails, as the amendment of
  ADR-0019 (2026-11-06) says.
- `components/PreviewFrame.tsx` gives the page the messages of the frame in view
  (`onMessage`, with each `ready` of the page's draft), posts to it (`post`) and holds the overlay
  inside its stage.

A block is addressed by its position among the blocks of the zone at a version (`blocksAt` keeps
the blocks of each saved version, the ones the catalogue no longer lists included), so a message
is mapped through the version it names and not through the page's current list. The builder
composes the zone `sections` only, as the protocol addresses it.

## Icons

`packages/icons/` is `@micelio/icons`, a workspace next to the plugin at the root. `contract/icons.ts` pins the Tabler version and holds the alias table; `packages/icons/scripts/generate.ts` writes `contract/icons.names.json`, `contract/icons.schema.json` and the index from the installed `@tabler/icons`, and `scripts/build.ts` writes the normalised glyphs, which are not committed (`test/global-setup.ts` builds them for the suites). The plugin does not import the package yet: the picker and the sprite are later issues. `docs/icons.md` is the guide; the tests are `test/icons-contract.test.ts`, `packages/icons/test/` and the icons part of `test/package.test.ts`.

## The dev stack

`compose.dev.yml`, `docker/cms/` — the stack for testing by hand (`npm run dev:docker`, `scripts/dev-docker.mjs`, which writes the gitignored `.env.docker`): a clean Strapi 5 project (`docker/cms/`, with the seed in `src/index.js` and fixture types, `src/api/note/` (`withSiteScope`), `src/api/article/` (`withSiteScope` and `withEditorial`, with the attributes of the `article` of `micelio-cms` that the frontend populates, and `src/api/author/`; the seed creates a draft article with a cover and an author) and `src/api/page/` with `category` and `tag` (the shape of the `page` of `micelio-cms`, which the frontend previews; `dev.mjs` writes the sections' schemas into the gitignored `src/components/` from `test/fixtures/`, and the seed creates a draft landing with an island, and a draft whose two islands lack their static alternative)) that loads the working tree's `server/`, `admin/` and `contract/` mounted at `/plugin`, PostgreSQL and the frontend image (`FRONTEND_IMAGE`; the published one by default; the page budget needs one with the weight route). Three forwards (`docker/cms/forward.mjs`) make the site's `url` and the media URL, which are browser addresses, answer inside the containers: the CMS reaches the frontend through `dev.mjs`, the frontend reaches the CMS through the `media-forward` service, and with a `CMS_PORT` other than 1337 the CMS reaches itself, to read its media in an export, through `dev.mjs`. The frontend has a theme store (`MICELIO_THEME_STORE`, `/themes`) on the named volume `theme-store`, which each project has of its own and `down` deletes; the one-shot service `theme-store` gives that folder to the user of the frontend's image (`65532`) before the frontend starts, because Docker creates a named volume owned by root. The dynamic zones of the fixture `page` and `article` follow the block catalogue (`contract/blocks.ts`), with a few named extras: `test/dev-stack-zones.test.ts` fails when a zone lacks a block or holds one that is neither. Like `test/strapi/app/` it adds nothing of the distribution.

## TypeScript projects

`server/tsconfig.json` and `admin/tsconfig.json` are the two projects `npm run typecheck` and `strapi-plugin build` read, with the root `tsconfig.json` for the rest. Each extends `@micelio/tsconfig` first and Strapi's preset for its side second (`@strapi/typescript-utils/tsconfigs/server` and `.../admin`): when `extends` lists several files the last one wins, so Strapi's `lib` and `module` (the browser's, for the admin) replace the base's and the base adds the options Strapi's presets do not set. The other order lets the base's `lib` and `module` replace Strapi's, which breaks the admin's types and changes the server's declaration files. The two files carry no comment; the reason for the order lives here.

## Dependency overrides

`overrides` in `package.json` replaces a version a dependency pins. Its `vite` entry, `~6.4.6`, takes the one `vite` of the lockfile, which `@strapi/strapi` 5.60.0 pins at exactly `6.4.5` and every other tool shares (Vitest, `@strapi/sdk-plugin`, the admin build), out of the range of [GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7) (a critical advisory of Vite's development server, `>= 4.0.0, < 6.4.6`), which fails `npm audit --audit-level=critical` in CI. It is `~` and not exact so that a later Strapi that pins a newer 6.4 patch is not held below it. The entry goes in the pull request that raises `@strapi/*` to a release that pins `6.4.6` or later (5.66.0 does): `test/dependency-overrides.test.ts` fails while the lockfile resolves a `vite` below `6.4.6`, and while the override stays after `@strapi/strapi` no longer declares one.

## Tests

`test/` — the tests. `test/strapi/` boots a clean Strapi 5 on SQLite with only this plugin installed (`app/` is that Strapi; `harness.ts` starts and stops it; `services.ts` gives a suite Strapi's services typed, which Strapi answers as `any`). `test/package.test.ts` packs the package and loads both entries from the tarball, and packs `@micelio/icons` the same way. `test/export-format.test.ts` fails when a content type of its list has no row in `docs/export-format.md`, the site export format (a contract of section 6). The app adds fixture types made with the plugin's helpers, `app/src/api/note/` (`withSiteScope`) and `app/src/api/article/` (`withSiteScope` and `withEditorial`), `app/src/api/essay/` (the same, localised), `app/src/api/landing/` (the same, with the sections of `page`: the type the cost meter's browser suite measures), `app/src/api/guide/` (the same, made with `withPageSettings` too, localised, never exported: the page settings and redirects suites), `app/src/api/memo/` (editorial with a slug but no page settings: the type that writes no redirect), `app/src/api/showcase/` (the same, with the scene and the `playground` block: the type the islands' suites use), `app/src/api/post/` (draft and publish, with a cover, a component, a dynamic zone and relations, one to its own type: the draft read's populate; `label` has routes for the token that reads it), and three for the export and import suites (`story`, `label`, `guest`, with the components of `app/src/components/`; `strapi/site-archive.ts` builds their site), and a fixture plugin, `app/src/plugins/hook-recorder/`, that records every hook it receives, and another, `app/src/plugins/extension-fixture/` (server and admin), that registers one of each extension point. `test/admin/` runs the admin pages in Chromium (`npm run test:admin`, its own `vitest.admin.config.mts`): its setup builds the test app's admin, the suite boots the harness with `SERVE_ADMIN_PANEL=true`, logs in and runs axe on the page (WCAG 2.2 A and AA), in English and, as an admin user whose language is Spanish, in Spanish (`app/src/admin/app.js` enables `es` in the admin). `test/fixtures/` holds the component JSON of `micelio-cms` the catalogue is tested against, and the script that regenerates it from a tag; the plugin never registers it as a component (only the dev stack's `dev.mjs` writes it into its own host). `test/fixtures/micelio-populate.ts` holds the frontend's `ARTICLE_POPULATE` and `PAGE_POPULATE`, copied verbatim with the commit they come from; `test/preview-frontend-populate.test.ts` runs the draft read's allowlist on them, and the suite `strapi/preview-populate.test.ts` serves their `localizations`. `test/strapi/preview-site.ts` is the stub frontend of the preview suite: the real exchange and draft routes, a page that says `ready` and answers `load-draft`, a weight route, and a contrast route (`GET /_micelio/contrast`, whose matrix a suite sets per mode with `contrast`: the Customize page's suite and the customizer's), and the record of the `overrides` each exchange answered (`exchangedOverrides`: the customizer's suite reads which candidates a frame was loaded with); the app's `src/api/page/` is its fixture (editorial only under `MICELIO_TEST_EDITORIAL_PAGE`, which `strapi/reusable-block-budget.test.ts` sets, so the publish of a reusable block measures it). Its scheduler runs every second (`app/config/plugins.js`), and is off under `MICELIO_TEST_SCHEDULER_OFF`, which `strapi/reusable-block-budget.test.ts` sets too: that suite makes an entry already due and calls `publishDue` itself, which a tick would race. `test/strapi/weight-site.ts` is the stub's weight route (it redeems the system grant with the real CMS and answers a report you shape); `startWeightSite` is the whole stub frontend of `strapi/budget.test.ts` and of the export fixture, which publishes a story and so is measured.

The review suites (#57) add `app/src/api/brochure/` (editorial, with page settings, never exported,
whose sections hold `section.cta` and its `section.link`: the `linkToDraft` warning).

A suite creates its i18n locales before its first request, in its top `beforeAll`. On the test app
`strapi.plugin('i18n').service('locales').create` deletes and recreates the 65 localised permissions
of the super admin (the i18n `afterCreate` runs `syncSuperAdminPermissionsWithLocales`: about 990
SQLite queries in 131 transactions), and holds the event loop of the thread until it ends: about
1 s in a file run alone, 5 to 6 s for each locale in a full run of `npm run test` under load. The
HTTP server shares that thread: a keep-alive connection opened before is past the server's 5 s
`keepAliveTimeout` when the thread is free again, the server closes it as the client reuses it, and
the request fails with `read ECONNRESET` (#155). A test that needs a locale to be missing when it
starts (`site-import.test.ts`) creates it at its end, with a timeout of its own.
