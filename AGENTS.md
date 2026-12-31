# AGENTS.md

Instructions for coding agents working in this repository. Micelio's core as a Strapi 5 plugin: sites, blocks, the editorial workflow, hooks and the host check. It is published as `@micelio/strapi-plugin-core` and registers in Strapi as the plugin `micelio`.

## Engineering standard

The rules shared by every Micelio repository live in [`docs/engineering-standard.md`](docs/engineering-standard.md). This repository follows standard version 2.5 (`standard: 2.5`; `npm run lint:standard` checks the copy against the hashes bundled in `@micelio/eslint-config`). This file adds what is specific to this repository and never relaxes the standard. The copy is kept in step by the Micelio bot's `docs(standard): sync to X.Y` pull requests: review and merge them, do not edit the file by hand.

## The factory

Work moves through the gates of the Micelio factory: [`docs/factory.md`](https://github.com/bogd3v/micelio-engineering/blob/main/docs/factory.md) in `micelio-engineering`. An `express` or `normal` issue does not run the steps on the stack below ([Lanes](https://github.com/bogd3v/micelio-engineering/blob/main/docs/factory.md#lanes) of `docs/factory.md`; `## Lanes` below sets the lane of a path). In a `full` issue the worker proves each acceptance criterion, and the verifier re-creates the run, on this repository's Docker: `compose.dev.yml` (`npm run dev:docker`, `docs/operate/manual-testing.md`) comes up from the branch, and `npm run check` runs in the `node:22` image (`.nvmrc`) on a clean copy of the worktree. On the factory host that stack runs on rootless Podman behind the same `docker compose` (the agent's start command, `herdr/factory-agent.sh enter` of `micelio-engineering`, sets `DOCKER_HOST` to `podman.sock` and the agent's slice: `herdr/master.md` of `micelio-engineering`, "The host's runtime"; ADR-0002 of `micelio-engineering`); CI stays on Docker (the `Compose stack` job of `.github/workflows/ci.yml` builds `compose.dev.yml` on every pull request). The lines below name the form for each engine where they differ:

- `npm run test:admin` runs in the image CI runs it in, `mcr.microsoft.com/playwright:v<playwright-core>-noble` (`scripts/ci/playwright-image.sh` prints the tag the lockfile asks for; run it from the repository root, it reads `./package-lock.json`): Chromium and its libraries come preinstalled. CI runs it on the `.nvmrc` Node 22, which `actions/setup-node` installs inside that image (the `admin-shards` job of `.github/workflows/ci.yml`, three shards, `npm run test:admin -- --shard=<i>/3`, under the verdict job `admin`); a run by hand with `docker run` gets the Node the image ships instead (26 in `v1.64.1`), where the suite passes too. Install the copy there with its own `npm ci`: a `node_modules` installed on another Node is not reused, and `better-sqlite3` then downloads its prebuilt binary for the image's Node (the image has no `make` to build one). The slim `node:22` image lacks them; use it only for `npm run check`, or install them there as the last bullet says.
- The copy needs git for one step: `lint:ee` reads `git ls-files`, so run `git init -q && git add -A` in the copy (a bare `git init` tracks nothing, and the step then checks no file) before `npm run check`; nothing else calls git. Copy the files without `node_modules`, `dist/` or `.env.docker`; mount the copy with `:z` (or `--security-opt label=disable`) on SELinux. The browser is JavaScript, and `eslint .` lints a browser it finds inside the copy, so `HOME` must lie outside it: on Podman the container runs as root (next bullet) and its `HOME` is `/root`, inside the container and outside the copy, so no mount or `HOME` is needed; on a Docker host that runs as your user, set `HOME` to a writable folder in a mount of its own.
- Ownership of the copy. On Podman (the factory host) run the container as root and with no `--user`: rootless, root in the container is the host user, so the copy stays owned by you (`find <copy> ! -user "$(id -u)" | wc -l` prints `0` afterwards); `--user "$(id -u):$(id -g)"` without `--userns=keep-id` cannot write to the mounted copy, and `docker run` refuses `--userns=keep-id` (`podman run --userns=keep-id --user "$(id -u):$(id -g)"` is the other form: `herdr/master.md`, "The host's runtime"). On Docker, run the container as the host user (`--user "$(id -u):$(id -g)"`, with the `HOME` of the previous bullet), or the copy fills with files owned by root; on a rootless Docker, which behaves like Podman, run without `--user` as above, since `--user` fails there with `EACCES` on the mounted copy. To run `npm run test:admin` in the slim image instead, install the browser and its libraries as root first (`npx playwright install --with-deps chromium`), then give the copy back to your user (on Podman, as root, nothing to give back). Keep the browser outside the copy (`PLAYWRIGHT_BROWSERS_PATH`) or run `test:admin` after `check`: `eslint .` lints a browser installed under the copy's `HOME`.
  A run that was killed leaves `test/strapi/app/.tmp` in the copy, and the next boot fails on
  SQLite with `disk I/O error`: delete that folder.
- Keep the browser tool's output out of the worktree: the Playwright MCP writes `.playwright-mcp/` (snapshots, screenshots, console logs) into the current directory. Run it from a folder under `~/.cache`, or delete the folder before handing the worktree back; a stray copy is linted and committed by `git add -A`.
- The dev stack's host ports come from `CMS_PORT` and `FRONTEND_PORT` (port numbers, defaults `1337` and `3000`; `compose.dev.yml` binds both to `127.0.0.1`, and `scripts/dev-docker.mjs` refuses a value that is not a port number, such as `127.0.0.1:1368`) and its project name from `name:` in `compose.dev.yml`, which `COMPOSE_PROJECT_NAME` overrides, so a second stack runs next to the first without editing the file: `COMPOSE_PROJECT_NAME=micelio-plugin-core-dev-2 CMS_PORT=1347 FRONTEND_PORT=3010 npm run dev:docker`, and the same variables with `-- down` remove it (`docs/operate/manual-testing.md`, "A second stack"). Check `docker ps` first (on Podman it lists the Podman containers, `DOCKER_HOST` being set) and never stop another stack's containers.
- Engines differ; a note here, never a compose change for one engine. On a rootless Docker and on Podman the host user is root inside the container: the stack's `user: HOST_UID:HOST_GID` then fails with `EACCES` (`mkdir '/plugin/docker/cms/public/uploads'`, the CMS exits 1 and `npm run dev:docker` with it) on `docker/cms/`, so bring the stack up with `HOST_UID=0 HOST_GID=0 npm run dev:docker`; on Podman the containers of the stack are in the pane's slice (`cat /proc/<pid>/cgroup` of each, `<pid>` from `podman inspect --format '{{.State.Pid}}' <container>`, contains `$FACTORY_SLICE`). On Podman an `up` that has to recreate the `frontend` container of a running stack fails (`has dependent containers`: `media-forward` lives in its network): run `npm run dev:docker -- down` first. To add a second `-f` file to a running stack and keep its data, run `docker compose -f compose.dev.yml --env-file .env.docker rm -sf media-forward` and then `docker compose -f compose.dev.yml -f <file> --env-file .env.docker up -d --wait frontend media-forward`, both with the variables the stack was started with (`HOST_UID`, `HOST_GID`, the ports, the project name and `FRONTEND_IMAGE`). When the default `docker buildx` builder is a `docker-container` one (`docker buildx ls`), its BuildKit container resolves names on its own and the build of the `cms` image can fail before it starts (`failed to resolve source metadata for docker.io/library/node:22-slim`, `server misbehaving`): `COMPOSE_BAKE=false DOCKER_BUILDKIT=0 npm run dev:docker` builds it with the engine's own builder, which uses the host's network. `npm run test:admin` in the Playwright image is killed (exit 137) inside a 10G memory slice unless it is given `-- --maxWorkers=4`. For `npm run check` in the `node:22` image, pass the worker limit into the container (`-e VITEST_MAX_WORKERS=2`, or the value `factory-slot.sh run` sets): without it vitest takes every core.
- `npm ci && npm run check`, then `npm run dev:docker -- down` to remove the stack and its volumes. `.env.docker` holds throwaway secrets: never print or commit it.

`.claude/agents/{planner,master,worker,reviewer,verifier}.md`, the skills `ship-pr`, `blind-review` and `verify-pr` and `.github/pull_request_template.md` are copies of `micelio-engineering/template/`: fix them there.

## Lanes

The globs `factory-tools lint-lane` reads to set an issue's lane (`docs/factory.md` of `micelio-engineering`, "Lanes"). `stack:` is the dev stack (`compose.dev.yml`, what it mounts and runs, and the script that resolves the images the stack and the browser suites run in); `contract:` is where a contract of section 6 of the standard lives in this repository (the block and icon catalogues (and `docs/icons.md`, which describes the icons), the preview messages and the SEO limits, the hooks and extension points, the editorial states and transitions, the content types, components, routes and response shapes, the operator interface (the environment variables, `.env.example`, the Node version of the stack, and the operator documentation in `docs/operate/`), the boot migrations, the site export format, and the permissions); `express:` is Markdown that instructs no agent and records no decision. Anything that matches no glob is `normal`.

```text
stack: compose.dev.yml, docker/, .dockerignore, .nvmrc, scripts/dev-docker.mjs, scripts/ci/
contract: contract/, .env.example, packages/icons/index.json, server/src/content-types/, server/src/components/, server/src/routes/, server/src/migrations/, server/src/site-export/, server/src/site-scope/, server/src/middlewares/, server/src/config/, server/src/controllers/preview.ts, server/src/controllers/redirects.ts, server/src/types/preview.ts, server/src/about/update-check.ts, server/src/types/hooks.ts, server/src/types/extensions.ts, server/src/types/editorial.ts, server/src/editorial/machine.ts, server/src/policies/, server/src/*/permissions.ts, admin/src/permissions.ts, docs/api.md, docs/blocks.md, docs/export-format.md, docs/hooks.md, docs/icons.md, docs/operate/
express: README.md, CONTRIBUTING.md, THIRD-PARTY.md, docs/*.md, docs/architecture/, docs/guide/, docs/plugins/
```

## Decisions

Why this repository exists and what it will hold is [ADR-0017](https://github.com/bogd3v/micelio/blob/main/docs/adr/0017-distribution-plugins-multisite-editorial.md) of `micelio`: Micelio's capabilities as Strapi plugins, `micelio-cms` as the reference distribution that installs them, several sites per CMS and an editorial workflow of Micelio's own. The block contract is [ADR-0018](https://github.com/bogd3v/micelio/blob/main/docs/adr/0018-blocks-as-a-contract.md). Product decisions are recorded in `micelio`; decisions only about this plugin go in `docs/adr/` here.

The plan is epic #1 and its milestone. Until its theme and fediverse milestones close, two rules hold:

- A content type of `micelio-cms` moves into the core one type at a time, in the release where the core ships it, under the UID, table and routes that `micelio-cms` already stores, with its migration (ADR-0017, amendment of 2026-10-26, D8). Today that is `category` and `tag`; the rest follow a plan of this repository. The attribute that targets a type of the host (the inverse `articles`) stays out: the distribution adds it (D5).
- Nothing here touches `app/`, `modules/theme/` or `themes/` of `micelio` until bogd3v/micelio#402 closes.

## Commands

```bash
npm ci
npm run check            # typecheck, lint, format:check, test:coverage, lint:licenses, lint:ee, lint:standard, lint:reference and lint:unused
npm run test:coverage    # npm run test with the coverage floor of vitest.config.mts (lines and branches)
npm run lint:unused      # knip (knip.json): fails on an export nothing imports
npm run dev:docker       # compose.dev.yml: a clean Strapi with the plugin, PostgreSQL and the frontend, seeded (docs/operate/manual-testing.md)
npm run build            # strapi-plugin build: dist/server and dist/admin
npm run dev              # strapi-plugin watch
npm run verify           # strapi-plugin verify: the package.json and the build a host will load
npm run test:admin       # the admin pages in Chromium, with an axe run (once: npx playwright install chromium; CI uses the Playwright image)
npm run reference        # regenerate docs/hooks.md from the TSDoc of server/src/types/hooks.ts
npm run blocks:generate  # contract/blocks.schema.json and the reference in docs/blocks.md
npm run preview:generate # contract/preview.schema.json, from contract/preview.ts
npm run icons:generate   # contract/icons.names.json, contract/icons.schema.json and packages/icons/index.json, from contract/icons.ts and the pinned @tabler/icons
npm run build -w @micelio/icons  # the glyphs, NOTICE and LICENSES of @micelio/icons (not committed; `npm run test` builds them)
```

`npm run test` builds the plugin first (`test/global-setup.ts`): the suites load `dist/`, as a host does. That build carries an inline source map, for the coverage; `npm run build` writes none.

## Structure

- `server/src/` — the server entry (`index.ts`, exported as `./strapi-server`): lifecycle phases, config, content types, controllers, services, routes, policies and middlewares, one folder each.
  - `content-types/site/` is `plugin::micelio.site`, one row per site (ADR-0017, section 4). Its components live in `components/site/` and register in `register.ts` under the category `micelio-site`: Strapi loads components only from the host, and `micelio-cms` 0.6 already owns `site.*`.
  - `migrations/` holds the boot steps: idempotent, name-based, run from `bootstrap.ts` (`default-site.ts` creates the default site on an empty instance; `block-catalogue.ts` compares the catalogue with the previous boot's and runs `blockCatalogueChanged`).
  - `site-scope/` is what makes a type site-scoped: `withSiteScope` (the required `site` relation), the `site-scope` route middleware in `middlewares/` (resolves the site of a content API request, answers `unknownSite`), and the document service middleware that filters and guards by site. `sites/rules.ts` keeps `hosts` and the single default site consistent. `docs/api.md` describes the behaviour.
  - `editorial/` is the editorial workflow (ADR-0017, section 5): `withEditorial` (the component
    and draft and publish), the state machine and default policy (`machine.ts`),
    `performTransition` (behind the `transitions` service and `POST /micelio/transitions`), the
    scheduler (`scheduler.ts`, a cron job on `scheduledPublishRule`), and the guard that refuses
    every other route to `publishedAt` and moves an edited `scheduled` entry back to `draft`
    (`guard.ts`). `links.ts` finds the `linkToDraft` warning of a transition, `review.ts` the
    entries `GET /micelio/review` lists for the In review page (permission
    `plugin::micelio.review.read`, `permissions.ts`). Its component, with the `note` of the last
    transition, lives in `components/editorial/`; `docs/guide/review.md` is the guide.
  - `host-check/` is the host check (ADR-0017, section 7): the checks as pure functions of the facts (`checks.ts`), what it reads from the running host (`facts.ts`) and the report (`report.ts`). The `hostCheck` service runs it from `bootstrap`; `docs/operate/host-check.md` lists the checks.
  - `status/` gathers what the status page shows (`read.ts`, behind the `status` service and `GET /micelio/status`; `siblings.ts` reads the `@micelio/*` plugins next to the core, tells what each registered by the plugin of the registration's `permission`, and gathers the contracts the page lists; the service also runs the host check again for `POST /micelio/status/host-check`, one run at a time) and registers its admin permission, `plugin::micelio.status.read` (`permissions.ts`). `docs/operate/status-page.md` describes the page.
  - `preview/` is the preview (ADR-0019, section 3): `credentials.ts`, `access.ts`, the draft read and the `preview` service behind the token, exchange and draft routes. A system grant has no admin user and only plugin code mints one (`issueSystemGrant`), no route does. Details: [docs/architecture/structure.md](docs/architecture/structure.md#preview); the flow is `docs/operate/preview.md`.
  - `page-settings/` is what a host's page type gains with `withPageSettings` (#52): `pageType` and
    the `visibility` component, and the redirects `performTransition` writes in the transaction
    of a publish that changes the live slug (`redirects.ts` pure, `record.ts` the writes).
    `plugin::micelio.redirect` is keyed by site and travels in the site archive (`redirects.json`);
    `GET /api/micelio/redirects?site=` serves it with an `ETag` (`controllers/redirects.ts`,
    permission `plugin::micelio.redirects.find`), and `GET /micelio/budget/page-types` lists the
    page types for the drawer. Details:
    [docs/architecture/structure.md](docs/architecture/structure.md#page-settings-and-redirects);
    the guide is `docs/guide/pages.md`.
  - `seo/` is the SEO and social fields of a page (#53): `documents.ts` (the document service middleware that
    fills an empty `seo.metaTitle`, `metaDescription` and `metaImage` from the page at save and refuses
    structured data that is not JSON-LD), `check.ts` (what `performTransition` runs out of `draft`:
    `seoInvalid`, and the warning `descriptionRepeatsTitle`), `read.ts` and `index.ts`
    (`liftSeoLimits`, which takes the host's `maxLength` off the title and description). The pure part
    is `contract/seo.ts`, shared with the admin. Details:
    [docs/architecture/structure.md](docs/architecture/structure.md#seo-and-social); the guide is `docs/guide/seo.md`.
  - `budget/` is the page weight budget (ADR-0019): `rules.ts`, `weight-client.ts` and the `budget` service, which `performTransition` calls on every publish of a measured type. Details: [docs/architecture/structure.md](docs/architecture/structure.md#page-weight-budget); how-to: `docs/operate/budgets.md`.
  - `extensions/` is the registry behind the `extensions` service (ADR-0017): the four extension points a sibling plugin registers (`registerAdminPage`, `registerSiteSection`, `registerStatusChecks`, `registerExportSection`), declared in `types/extensions.ts`, a contract (section 6). `validate.ts` checks a registration, `checks.ts` runs a plugin's status checks, `site-sections.ts` gives every site an instance of each section. `controllers/extensions.ts` serves `GET /micelio/admin-pages` and `GET /micelio/sites`; `status/refresh.ts` is the daily cron job; `site-export/sections.ts` writes and reads the archive's `plugins/<id>/` folders. `docs/plugins/extension-points.md` is the how-to.
  - `block-options/` is the validation of a block's presentation options at save (ADR-0018): `rules.ts` (pure: the first option of a dynamic zone that its block does not expose or whose value is outside the block's set), `documents.ts` (the document service middleware, on `create`, `update` and `clone`) and `error.ts` (`BlockOptionError`, which the `site-scope` route middleware answers as the problem detail `blockOptionInvalid`). `docs/blocks.md` describes the options.
  - `section-anchor/` is the validation of a section's `anchor` at save (micelio-cms#441): `rules.ts` (pure: the first anchor of a page that is not a kebab-case slug or that an earlier block uses) and `error.ts` (`SectionAnchorError`, which the `site-scope` route middleware answers as the problem detail `sectionAnchorInvalid`, naming the zone and position); the `block-options` document service middleware runs it. `docs/blocks.md`, "Eyebrow and anchor".
  - `block-groups/` is the groups of ADR-0022, section 2 (#201): `rules.ts` (pure: the first `groupId` of a page in two separate runs, or whose members set two `tone`s) and `error.ts` (`BlockGroupError`, which the `site-scope` route middleware answers as the problem detail `blockGroupInvalid`, naming the position and the earlier member); the `block-options` document service middleware runs it. `docs/blocks.md`, "Groups".
  - `block-ids/` is the instance ids of ADR-0018, section 1 (micelio-cms#440): `rules.ts` (pure: `assignIds` settles the ids of one list, stored ids first) and `documents.ts` (the document service middleware that gives a block without `blockId` an id unique in its zone and an item without `itemId` one unique in its parent block, on `create`, `update` and `clone`, and keeps the stored id on `update`). `docs/blocks.md`, "Instance ids".
  - `newsletter-consent/` is the warning at save of a `newsletter` block without `consentText` (micelio-cms#443): `rules.ts` (pure: the blocks of the zones with no text) and `documents.ts` (the document service middleware, on `create`, `update` and `clone`, which logs one `warn` line per block and never refuses). `docs/blocks.md`, "Newsletter consent".
  - `plan-currency/` is the warning at save of a plan with more than one price and no `currency` (micelio-cms#469): `rules.ts` (pure: the plans of the zones' `pricing` blocks that lack it) and `documents.ts` (the document service middleware, on `create`, `update` and `clone`, which logs one `warn` line per plan and never refuses). `docs/blocks.md`, "Pricing".
  - `prose-headings/` is the heading rule of the `prose` block (micelio-cms#445): `rules.ts` (pure: the first heading of a
    `shared.rich-text` body that does not open at `h2`, is an `h1` or skips a level, `proseHeadingInvalid`) and `error.ts`
    (`ProseHeadingError`, which the `site-scope` route middleware answers as the problem detail, naming the zone, position and
    heading); the `block-options` document service middleware and the dry run of an import run it. `docs/blocks.md`, "Prose".
  - `callout-headings/` is the body of the `callout` block at save (micelio-cms#464): `rules.ts` (pure: the first heading, of any
    level, in the `body` of a `shared.callout`, read with `headingsOf` of `prose-headings/` and a wider setext rule of its own) and `error.ts` (`CalloutHeadingError`,
    which the `site-scope` route middleware answers as the problem detail `calloutHeadingInvalid`, naming the zone, position and
    heading); the `block-options` document service middleware and the dry run of an import run it. `docs/api.md`, `docs/blocks.md`, "Callout".
  - `tabs-headings/` is the same check on the body of each tab of a `tabs` block (micelio-cms#465): `rules.ts` (pure: the first
    heading in the `body` of an item of a `shared.tabs`, read with `firstHeadingIn` of `callout-headings/`) and `error.ts`
    (`TabsHeadingError`, which the `site-scope` route middleware answers as the problem detail `tabsHeadingInvalid`, naming the
    tab too); the `block-options` document service middleware and the dry run of an import run it. `docs/api.md`, `docs/blocks.md`, "Tabs".
  - `changelog-entries/` is the entries of a `changelog` block at save (micelio-cms#450): `rules.ts` (pure: the first heading in the
    `body` of an entry of a `shared.changelog`, read with `firstHeadingIn` of `callout-headings/`, and the first tag an entry names twice)
    and `error.ts` (`ChangelogHeadingError` and `ChangelogTagsError`, which the `site-scope` route middleware answers as the problem
    details `changelogHeadingInvalid` and `changelogTagsInvalid`, naming the entry); the `block-options` document service middleware and
    the dry run of an import run them. `docs/api.md`, `docs/blocks.md`, "Changelog".
  - `testimonial-rating/` is the rating of a testimonial at save (micelio-cms#451): `rules.ts` (pure: the first `rating` of a `testimonials` item that is not a whole number from 1 to 5) and `error.ts` (`TestimonialRatingError`, which the `site-scope` route middleware answers as the problem detail `testimonialRatingInvalid`, naming the position and the rating); the `block-options` document service middleware and the dry run of an import run it. `docs/api.md`, `docs/blocks.md`.
  - `code-highlight/` is the highlighted lines of the `code` block at save (micelio-cms#448): `rules.ts` (pure: the first `highlight` line of a `shared.code` block that is not a whole number from 1 to the lines of its `code`) and `error.ts` (`CodeHighlightError`, which the `site-scope` route middleware answers as the problem detail `codeHighlightInvalid`, naming the position and the line); the `block-options` document service middleware and the dry run of an import run it. `docs/api.md`, `docs/blocks.md`, "Code".
  - `table-cells/` is the cells of the `table` block at save (micelio-cms#449): `rules.ts` (pure: the first row of a `shared.table` block whose number of `cells` is not the number of its `columns`) and `error.ts` (`TableCellsError`, which the `site-scope` route middleware answers as the problem detail `tableCellsInvalid`, naming the position and the row); the `block-options` document service middleware and the dry run of an import run it. `docs/api.md`, `docs/blocks.md`, "Table".
  - `comparison-cells/` is the cells of the `comparison` block at save (micelio-cms#457): `rules.ts` (pure: the first row of a `shared.comparison` block whose number of `cells` is not the number of its `columns`, or with a cell of `value` `text` and no `text`; and `withoutEmptyTextCell`, which `page-templates/` calls for a cleared cell) and `error.ts` (`ComparisonCellsError`, which the `site-scope` route middleware answers as the problem detail `comparisonCellsInvalid`, naming the position, the row and the `reason`); the `block-options` document service middleware and the dry run of an import run it. `docs/api.md`, `docs/blocks.md`, "Comparison".
  - `logo-svg/` is the SVG image of a logo, or of a badge of a feature grid (#414), at save (micelio-cms#455): `rules.ts` (pure: `svgRuleOf`, the first element rule of ADR-0021, section 4, an SVG file breaks, and `imagesIn`, the logos of the `logo-cloud` blocks and the badges of the `feature-grid` ones), `check.ts` (reads the file from the media library, or from the archive in an import) and `error.ts` (`LogoSvgError`, which the `site-scope` route middleware answers as the problem detail `logoSvgInvalid`, naming the position, the logo (or the item and its badge) and the rule); the `block-options` document service middleware and the dry run of an import run it. `docs/api.md`, `docs/blocks.md`, "Logo cloud".
  - `islands/` is the rule of the islands (#56): `rules.ts` (pure: the island blocks of a zone whose
    static alternative lacks a field, `islandAlternativeMissing`, and a zone with more than one
    `scene` of `variant: background`, `sceneBackgroundLimit`), `check.ts` (reads a draft's zones
    with the media and components of the island blocks populated) and `error.ts`. `performTransition` refuses a
    move out of `draft`, and a publish or republish, with `islandAlternativeMissing`; the
    `block-options` document service middleware and the dry run of an import refuse the second
    background Scene.
  - `page-templates/` is the page templates (#54): `plugin::micelio.page-template` (hidden, `export:
never`; a CMS-wide one is a row of its owner site with `scope: cms`), the `pageTemplates` service
    (save a page as a template, the checks, export and import as JSON, make a page from one), the
    permission `plugin::micelio.templates.manage` and the check `performTransition` runs: a page
    made from a template is refused with `sampleTextPresent` while it holds a copied sample text.
    `withPageSettings` records `templateId`, `templateVersion` and the private `templateSamples`
    and `templateFixed`. `changes.ts` (#55) diffs versions, applies an offer and plans a switch;
    `documents.ts` refuses an edit that removes or reorders a fixed block; the template keeps its
    `history` and `retired`; the page templates page, the template editor (no preview frame) and
    the Template tab of the drawer are its admin.
    Details: [docs/architecture/structure.md](docs/architecture/structure.md#page-templates); the
    guide is `docs/guide/templates.md`.
  - `reusable-blocks/` is the reusable blocks (#200, ADR-0022 section 1):
    `plugin::micelio.reusable-block` (site-scoped and editorial; `fillReusableBlockZone` fills its
    zone at `register` with the page blocks of the catalogue the host registers), `rules.ts` (pure:
    the fields that reference it, found from the schemas and never from a page UID, and the rule of
    its one block), `index.ts` (`pagesUsing`: the pages of its site that reference one),
    `documents.ts` (the document service middleware: `reusableBlockInvalid`, a reference to another
    site's refused at save and dropped from a scoped read, a referenced one never deleted), the
    `reusableBlocks` service (`usedOn`, and `republish`, the handler of `afterPublish` and
    `afterUnpublish`, which writes nothing), the read-only routes `/api/reusable-blocks`
    (`routes/reusable-blocks.ts`) and the admin route `GET /micelio/reusable-blocks/:documentId/used-on`
    (`controllers/reusable-blocks.ts`). Its publish measures the published pages that show it
    (`budget.assertPagesWithinBudget`, called by `performTransition`). The site archive writes it first and refuses a reference to
    another site's (`site-export/model.ts`, `import-plan.ts`). `docs/api.md`, "Reusable blocks";
    the guide is `docs/guide/reusable-blocks.md`.
  - `block-settings/` is what a site manages of the catalogue (#51):
    `plugin::micelio.block-setting` (hidden, `export: never`), the `blockSettings` service,
    `GET /micelio/blocks?site=` (the merged view the palette reads) and the checks at save:
    a block the site disabled, does not allow on the page's type or has the `module` of (a key of
    `site.modules`, declared by the block in `contract/section-blocks.ts`) off is refused with `blockNotAllowed`
    on every write path, the dry run of an import included, and a default outside the contract
    with `blockOptionInvalid`. Permissions `plugin::micelio.blocks.read` and `.manage`.
    Details: [docs/architecture/structure.md](docs/architecture/structure.md#block-settings).
  - `icons/` is the custom field `micelio.icon` (#197, ADR-0021, section 5): `register.ts` (the field, a string), `rules.ts` (pure: the first value of an `icon` field in a save that is not a pinned name or alias), `documents.ts` (the document service middleware, on `create`, `update` and `clone`) and `error.ts` (`IconInvalidError`, which the `site-scope` route middleware answers as the problem detail `iconInvalid`, naming the field), and `read.ts`, behind `GET /micelio/icons?site=` (`controllers/icons.ts`: the entries of the sprite a site resolves, read from `@micelio/icons`, the plugin's one runtime dependency besides `zod`; `sourceOf` is where a theme's glyph will win in step 2). The `icons` service holds the catalogue a save is checked against. `docs/icons.md`, "The custom field"; the guide is `docs/guide/icons.md`.
  - `entries/` is what `GET /micelio/entries` reads (#208, `controllers/entries.ts`): one page of the entries of a site-scoped type in one site and locale, through the document service with an explicit filter on `site`, labelled by the type's main field and, with draft and publish, with their state (`read.ts`). The relation select of the builder's panel lists them. With `pages=true` it answers the pages of a site instead (#401, `readPages`): the entries of every page type the caller may read, each with its `path`, for the **Page** choice of a link. `docs/api.md`, "Entries of a site".
  - `document-version/` is the version check of a save (#49): the document service middleware that refuses an `update` whose `X-Micelio-Expected-Version` is not the draft's `updatedAt` (`versionConflict`), one `update` of a document at a time. `docs/api.md`, "Saving over a version".
  - `hooks/` is the hooks registry behind `strapi.plugin('micelio').hooks` and the `hooks` service: registration, ordering and running a hook. The hooks and their payloads are declared in `types/hooks.ts`, a contract (section 6); `docs/hooks.md` is generated from its TSDoc and from that of `types/extensions.ts`. `performTransition` runs the transition hooks, so every path that publishes runs them; `sites/hooks.ts` runs `siteCreated`.
  - `transfers/` and the `transfers` service are the Export and import page's jobs (#58): `permissions.ts` registers `plugin::micelio.transfer` and `.transfer.personal`, `summary.ts` counts a site for the page, and the service queues exports (one at a time, in the background), keeps an uploaded archive for its dry run and applies it only with the policy of the last dry run, with the caller's own abilities: the maker alone downloads an export (by a token), a type the caller may not publish arrives as drafts, and an existing site keeps its identity. Both live 24 hours as files in `transfersDirectory`; the history is the internal type `transfer` (hidden, `export: never`). `controllers/transfers.ts` checks the permissions. `docs/operate/transfer-page.md` describes the page.
  - `themes/` is the Themes page and the theme preview (#59): `rules.ts` (pure: the frontend's
    status and catalogue read as `unknown`, `planActivation` (the pin an activation writes: `themeId`
    alone for a theme of `available.builtIn`, the three fields for a data-only theme, `rebuild` for a
    code theme the image lacks) and whether a pin is still installed), `read.ts` (behind
    `GET /micelio/themes?site=`: the site's `GET /api/theme/status` and `/api/theme/catalogue`, at most two
    seconds each, read on the server, never by the admin; without a status, the `/_micelio.json` of a static
    site, `staticTheme` (#421: such a site offers Remove alone); the revert target; the pages the preview
    offers; behind `GET /micelio/themes/contents?site=&id=&version=`, what one theme ships, from the catalogue
    and `GET /api/theme/contents`, its pure part in `contents.ts`), `activate.ts` (`POST /micelio/themes/activate` and `/revert`: the site's pin, a row of the
    hidden `plugin::micelio.theme-activation` (`export: never`) and one `info` line; `themeRebuildRequired`),
    `installed.ts` (the installed list of a site, `theme.installed`, #291: `POST /micelio/themes/add`,
    `/remove` and `/install-and-activate`, checked by the pure `planAddition` and `refusalOfRemoval` of
    `rules.ts` against the last registry index the frontend answered, which `readSiteThemes` keeps in
    Strapi's store), `documents.ts` (the one rule for who changes the theme of a site, its pin and that
    list alike, `mayChangeTheme`: in a request, an admin session with the permission, anyone else gets
    `themesForbidden`; the document service middleware that holds every write of a site to it, and logs
    the changes of the list; the routes and the import of an archive follow it too)
    and `permissions.ts` (`plugin::micelio.themes.manage`, the Super Admin's only by default,
    ADR-0009 of `micelio`, section 3). `controllers/themes.ts` checks the permission and limits
    activate and revert to 5 a minute per admin user, and the changes of the list to 10 (`createRateLimiter`, `themeChangeLimited`);
    `docs/operate/themes-page.md` describes the page.
  - `about/` is what the About page shows (#58): `read.ts` gathers versions and writes the diagnostics text, `update-check.ts` reads the release feed only while `MICELIO_UPDATE_CHECK` is not `false`. The `about` service keeps the last checks in memory and refreshes them at boot, with the daily status job and on `POST /micelio/about/refresh`; `GET /micelio/about` never makes a request. `docs/operate/about-page.md` describes it.
  - `site-export/` writes and reads the site archive of `docs/export-format.md`, behind the `siteExport` service: `exporter.ts` (with its `scope`), `importer.ts` and `dry-run.ts` (`preview`), with the decision for one document in `inspect.ts` and the policy `keep-both` in `keep-both.ts`. Details: [docs/architecture/structure.md](docs/architecture/structure.md#site-export-and-import).
  - `content-types/category/` and `tag/` are `plugin::micelio.category` and `plugin::micelio.tag`, taken over from `micelio-cms` 0.5 with the same UIDs, tables, attributes and routes (`routes/taxonomy.ts`, `prefix: ''`, so `/api/categories` and `/api/tags`), made with `withSiteScope`, minus the inverse `articles`. `migrations/rename-legacy-uids.ts` moves the grants, admin subjects and layouts of `api::category.category` and `api::tag.tag` to them, registered in `register()` on `strapi::content-types.beforeSync`; `migrations/site-backfill.ts` gives the rows no site the default one in `bootstrap`. `test/fixtures/micelio-cms-v0.5.0-taxonomy-schemas.json` is what the suite compares the types with.
  - `utils/` holds pure helpers with no Strapi import (`problem.ts`, the problem details of section 4 of the standard; `block-catalogue.ts`, the fingerprint of the catalogue and its diff; `rate-limit.ts`, a fixed-window limiter kept in the process; `is-code.ts`, whether a field is the `currency` of a plan, which a page template never counts as a sample text; `without-undefined.ts`, the copy of an object that leaves out its `undefined` fields, for a type whose optional fields are absent when they have no value; `shape.ts`, `readAs`, which hands back a value from outside the code typed by a zod schema or throws naming the source and the failing paths, never the value, and `withMethods`, the schema of a service a library types as `any`; `admin-request.ts`, the ability and the admin user an admin request carries, read through `readAs`).
  - `constants/<domain>.ts` holds the constants shared by several files (`site.ts`: the UID,
    the component category; `taxonomy.ts`: the category and tag UIDs and `READ_ACTIONS`;
    `status.ts`: the status permission; `preview.ts`: the permission, the credential type,
    the lifetimes and rate limits; `budget.ts`: the default budgets and the retry bounds;
    `blocks.ts`: the block setting's UID, its two permissions and the problem codes; `themes.ts`:
    the themes permission, the UID of the activation log and `THEME_SLOTS`, the seven slots of a theme).
    With `types/<domain>.ts` (`host-check.ts`: the report the status page renders; `status.ts`:
    what `GET /micelio/status` answers; `preview.ts`:
    what a preview credential is bound to and what the routes answer; `hooks.ts`:
    the hooks API and its payloads; `budget.ts`: a measurement; `blocks.ts`:
    a site's settings of a block and a page that holds one; `themes.ts`: the frontend's theme status
    and catalogue, a pin and what the themes routes answer) it is the shared folder of section 4 of
    the standard.
- `contract/` — the block catalogue (ADR-0018) and the icon catalogue (ADR-0021: `icons.ts`, the pinned Tabler version, its names and the alias table; `icons.names.json` and `icons.schema.json` generated, the schema published as `./icons.schema.json`): `seo.ts` (the SEO and social limits, derivations and
  checks the server and the admin share), `blocks.ts` (`BLOCKS`, the 26 entries, `code`, `table`, `callout`, `steps`, `tabs`, `toc`, `comparison`, `changelog`, `reusable`, `gallery` in both zones and the `group` key of a page section among them; everything imports the catalogue from it),
  `section-blocks.ts` and `article-blocks.ts` (the entries it joins: a new block goes in one of them, by its component, `section.*` or `shared.*`),
  `block-parts.ts` (the parts and the fields the entries share), `block-options.ts` (`variant` and `presentation`, which declare an entry's options) and `block-types.ts`,
  `islands.ts` (what the catalogue and the admin share about islands: the five kinds, the 1 MB
  rule that decides the trigger, and what counts as a filled field), `options.ts` (the
  presentation options vocabulary: eleven names,
  their values and what articles withhold), `fields.ts` (the zod field builders),
  `strapi.ts` (a block's JSON Schema read back as Strapi attributes) and the generated
  `blocks.schema.json`, published as `./blocks.schema.json`.
  `GET /micelio/blocks` serves it (`?site=` merges a site's settings);
  `docs/blocks.md` has the reference and how `cost` is measured. Next to it,
  `preview.ts` holds the zod schemas of the messages between the admin and the preview frame
  (`micelio:renderMode` among them: an island's render mode, never saved; and `micelio:run` with
  its answer `micelio:runResult`: the frame runs a Playground block and the output fills its
  expected output)
  (ADR-0019, section 4) and the generated `preview.schema.json`,
  published as `./preview.schema.json`.
- `packages/icons/` — `@micelio/icons` (ADR-0021), the second package of this repository, an npm workspace (`workspaces` in the root `package.json`; the plugin stays at the root), with its own `version` and `license`. `scripts/normalise.ts` (pure: Tabler's SVG to the glyph), `scripts/index-build.ts` (pure: the index), `scripts/build.ts` (the glyphs, `NOTICE` and `LICENSES/`, from the pinned `@tabler/icons`; not committed), `scripts/generate.ts` (behind `icons:generate` and `lint:icons`), `src/` (what ships: `loadIndex`, `readGlyph`, `searchIcons`), `labels/es.json` and `labels/core-names.ts` (the Spanish labels). The pin is `contract/icons.ts`. `docs/icons.md` describes the set, how to raise it and how to add a Spanish label.
- `admin/src/` — the admin entry (`index.ts`, exported as `./strapi-admin`),
  the **Micelio** menu entry (`pages/MicelioLayout.tsx`: the sub-navigation from `navigation.ts`,
  each item shown to a role with its permission, and the pages of sibling plugins),
  the pages (`StatusPage` (its sections are in `components/status/`), `SitesPage` (the table of sites, the card with the form of the core fields, saved through the Content Manager's admin API, and the panels sibling plugins register for their site sections with `apis.registerSitePanel`, `pageRegistry.ts`; the card, its fields and the section panel are in `components/sites/`), `TransferPage` with `ExportPanel` and `ImportPanel`, `AboutPage`,
  `PreviewPage`, `CustomizePage` at `customize` (#60: identity, the accent of each mode with its AA
  result, display font, default mode, modules and social links of one site in one locale, saved
  through the Content Manager's admin API by `hooks/useSiteCustomization.ts`; the AA result comes
  from the frontend's `GET /_micelio/contrast` with the editor's preview grant, `hooks/useContrast.ts`;
  the pure part, `customizeBodyOf` and `accentResult`, is `utils/customize.ts`; its cards are in
  `components/customize/`; the guide is `docs/guide/customize.md`), `CustomizerPage` at
  `customize/live?site=<slug>` (#61, no item, opened by the Customize page's "Open with live
  preview": the accent of each mode with its contrast matrix, `components/customize/AccentPanel.tsx` (its bar, column, preview pane and frame box in `customizerLayout.tsx`),
  beside a frame of the site loaded with a token bound to the candidates, `usePreviewSource`'s
  option `accentOverrides`, one token per pause; Save writes only the site's `theme`,
  `accentsBodyOf`), `BlocksPage` with `BlockDrawer`, `TemplatesGalleryPage` at `new/:uid` with the
  Save as template dialog, `ReviewPage` (the In review page), `ThemesPage` at `themes` (#288: three tabs of
  cards, `components/ThemeCard.tsx`, built by `themeCards` of `utils/themes.ts`; the registry tab also shows the site's
  installed list (#419): `withInstalledList` joins it with the registry cards, `components/ListedTheme.tsx` and
  `InstalledCounter.tsx` show the states, and `useListPolling` of `hooks/useThemes.ts` reads the answer again while one
  can change, and after that while the frontend gives no status; its registry cards install and remove (#292): `themeActions` of `utils/themes.ts` says which buttons a card
  has, `components/ThemeListActions.tsx` draws them with the Remove dialog and `hooks/useThemeList.ts` sends `add` and
  `remove`; they also activate, and install and activate (#420): `components/InstallActivateDialog.tsx` asks first, on a
  card and in the preview, and `hooks/useThemeChange.ts` sends `install-and-activate`, reads the list until the theme is
  installed and sends it again to switch, while the page stays on that site), `ThemeContentsPage` at
  `themes/contents?site=&theme=&version=` (#293, no item, opened by "What it ships" on a card: what one theme ships, from
  `GET /micelio/themes/contents` by `hooks/useThemeContents.ts`; the pure part, the form of a report's files among it, is
  `utils/themeContents.ts`, its cards are in `components/themeContents/`, and a drawing is only ever the `data:` image of an
  `<img>`) and `ThemePreviewPage` at
  `themes/preview` (#59: two `PreviewFrame`s, the candidate's token with `theme`; `hooks/useThemes.ts`,
  `hooks/useThemeChange.ts`, `utils/themes.ts`, whose `previewActivation` says what its button does; #289: full screen, `MicelioLayout` renders it without
  the sub-navigation, its top bar, views and side column in `components/themePreview/`), `TemplatesManagePage` at `templates`
  and `TemplateBuilderPage` at `templates/:id/edit`; the SEO and social tab of the page settings is
  `components/builder/SeoTab.tsx`, with `SeoPreviews.tsx` and `SeoFields.tsx`),
  the editorial panel in the side of the Content Manager's edit view (`components/EditorialPanel.tsx`,
  #164, registered in `bootstrap` before `CostPanel`; its dialogs are `components/builder/ReviewDialogs.tsx`),
  the icon picker (`components/IconPicker.tsx`, #197: the field row and its dialog; `components/IconField.tsx` is the input the Content Manager shows for `micelio.icon`, registered in `index.ts`; `hooks/useIcons.ts` reads `GET /micelio/icons`; the builder panel offers it for a field of that type through `fieldsOf`, `utils/builder/fields.ts`),
  the cost meter and its translations (`translations/en.json`, `es.json`; `messages.ts` reads them).
  The builder, the template editor and the customizer share `components/builder/layout.tsx`: while
  its columns sit side by side (`Shell`'s `$from`), an editor fills the admin's main area and each
  column scrolls on its own; narrower, the columns wrap and the page scrolls.
  The builder (`pages/BuilderPage.tsx` at `builder/:uid/:documentId`, #49): its panels in
  `components/builder/`, its hooks (`useBuilderDocument`, `useBuilderCatalogue`,
  `useBuilderFrame`, `useBuilderEdits`, `useBlockLookup`, `usePageSettings`, `useTransition`,
  `usePlaygroundRun`, and the state of the page itself: `useBuilderContent`, `useBuilderPreview`,
  `useBuilderPalette`, `useRenderedBlocks`, `useWantedBlock`, `useNow`) and
  pure helpers in `utils/builder/` (`document.ts` reads an answer of the Content Manager); the page's
  regions are `BuilderNotices`, `BuilderSidebar`, `BuilderPreview` and `PageDialogs`, and the inputs of
  `BlockPanel` are `TextInputs` (with `MarkdownInput`, the Markdown toolbar of a `richtext` field), `MediaInputs`, `IconInputs`, `RelationInputs` (the relation select, #208) and `PartInputs` (a link, a badge or a credit, #401, with `LinkAddress`; both selects are `SearchSelect`), with `IslandCost`; the editorial buttons (`ReviewActions`, #57, their dialogs in `ReviewDialogs`,
  `docs/guide/review.md`) follow Save; the gear next to the title opens `PageSettingsDrawer` (#52,
  `docs/guide/pages.md`); it talks to the
  frame with the phase 2 messages of `contract/preview.ts`. The keyboard (#50) is the table of
  `admin/src/shortcuts.ts` (actions, keys, scopes, and the rules of `matchShortcut`), run by
  `hooks/useBuilderShortcuts.ts` and listed by `components/builder/ShortcutSheet.tsx`
  (`?`): a new key goes in the table, never in a handler of its own. Details:
  [docs/architecture/structure.md](docs/architecture/structure.md#builder), guide
  `docs/guide/builder.md`.
  It imports the server's types (`server/src/types/`) type-only, and nothing from `@strapi/icons`:
  that package cannot be required in Node. Details:
  [docs/architecture/structure.md](docs/architecture/structure.md#admin).
- `bin/micelio.js` — the package's `micelio` binary: `micelio doctor` loads the host project and
  prints the host check; `micelio export` writes a site archive and `micelio import` reads one
  (`docs/operate/export.md`); `micelio template export|import` moves a page template as JSON
  (`docs/guide/templates.md`).
- `compose.dev.yml`, `docker/cms/` — the stack for testing by hand (`npm run dev:docker`, `scripts/dev-docker.mjs`, which writes the gitignored `.env.docker`): a clean Strapi 5 project that loads the working tree mounted at `/plugin`, PostgreSQL and the frontend image (`FRONTEND_IMAGE`). Like `test/strapi/app/` it adds nothing of the distribution. Details: [docs/architecture/structure.md](docs/architecture/structure.md#the-dev-stack).
- `strapi-server.js`, `strapi-admin.js` — the same entries as files, for tools that do not read the `exports` of `package.json`.
- `test/` — the tests. `test/strapi/` boots a clean Strapi 5 on SQLite with only this plugin installed (`app/` is that Strapi; `harness.ts` starts and stops it, `site-archive.ts` builds the export fixtures; `services.ts` types the services a suite reads: `adminService`, `micelioService`, `localesService`, `uploadService`); `test/admin/` runs the admin pages in Chromium with axe (`npm run test:admin`); `test/package.test.ts` packs the package; `test/export-format.test.ts` fails when a content type has no row in `docs/export-format.md`. A suite that publishes a measured type needs a frontend that answers the weight route (`strapi/weight-site.ts`). Details: [docs/architecture/structure.md](docs/architecture/structure.md#tests).
- `scripts/` — `check-licenses.mjs` (`npm run lint:licenses`), `hooks-reference.mjs` (`npm run reference` and `lint:reference`), `release/version.mjs` (the release plan, read by the Release workflow), `blocks/` (`generate.ts`, behind `blocks:generate` and `lint:blocks`; `cost.mjs`, which measures `cost` on a build of `micelio`) and `preview/generate.ts` (behind `preview:generate` and `lint:preview`). `ci/playwright-image.sh` resolves the Playwright image CI runs the admin pages in: the tag of the lockfile's `playwright-core`, pinned by digest (the same script as `micelio`'s).
- `.github/workflows/` — `ci.yml`, `release.yml`, `pr-labels.yml` and `issue-ready.yml` (the check of a new or edited issue, a call to the reusable workflow of `micelio-engineering`); CI calls the reusable workflows of `micelio-engineering`, and runs `test:admin` in three shards (`Admin pages (i/3)`) under the verdict `Admin pages`, the required status, which passes only when every shard did (`test/ci-workflow.test.ts` checks both) (in the official Playwright image, `mcr.microsoft.com/playwright:v<playwright-core>-noble` pinned by digest in the `playwright-image` job: browsers and libraries come preinstalled, no download; `playwright` is pinned exactly in `package.json`, so a bump moves the image with the lockfile, and the job fails in seconds when the tag does not exist yet; every browser job has a `timeout-minutes`) and the `compose` job (the stack of `compose.dev.yml` must come up) in jobs of their own.

| Item                               | Convention                     | Example                                 |
| ---------------------------------- | ------------------------------ | --------------------------------------- |
| Plugin name, UID prefix            | `micelio`                      | `plugin::micelio.site`                  |
| Folders and files in `server/src/` | kebab-case                     | `content-types/site/schema.json`        |
| React components in `admin/src/`   | PascalCase                     | `components/Initializer.tsx`            |
| Other admin modules                | camelCase, as the SDK scaffold | `utils/getTranslation.ts`               |
| Tests                              | kebab-case, `.test.ts`         | `test/strapi/plugin-registered.test.ts` |

## Rules

- Hard limits: `.claude/TEAM.md`. Never push, merge, tag, release or deploy without the human's approval, and never read secrets.
- `micelio` in `package.json` is the release line of the core this version supports (section 7). Raise it in the pull request that adopts a new line.
- Regenerate `package-lock.json` with npm 11 (`npx npm@11 install --package-lock-only` in the `node:22` image), never by hand: the lockfile carries `libc` fields that npm 10, the npm of `node:22`, drops, and the diff fills with noise. `npm ci` with npm 10 reads it as is.
- Content types are declared visible in the Content Manager and routes get an explicit prefix (ADR-0017, trade-offs); a test covers each. An internal store that holds no content and is never edited by hand (`preview-credential`, hashes only) is hidden instead, with `visible: false` tested.
- Every content type is made with `withSiteScope`, and its content API routes carry the `plugin::micelio.site-scope` middleware (ADR-0017, section 4).
- A publishable type is made with `withEditorial` and is published only through the `transitions` service. The states, the transitions and their default policy are a contract (section 6): adding one is a MINOR, renaming or removing one or changing a default is a MAJOR.
- The extension points are a contract too (section 6, "Plugin hooks API"): adding one is a MINOR, renaming or removing one or changing what a registration means is a MAJOR. A change to `server/src/types/extensions.ts` regenerates `docs/hooks.md` in the same pull request.
- The hooks are a contract too: adding one is a MINOR, renaming or removing one or changing a payload is a MAJOR. A payload is plain data, never a Strapi entity. A change to `server/src/types/hooks.ts` regenerates `docs/hooks.md` (`npm run reference`) in the same pull request; `lint:reference` fails otherwise.
- The block catalogue is a contract (section 6; ADR-0018, section 2): a change to `contract/blocks.ts` or to the modules it joins (`docs/blocks.md`, "Where it lives") regenerates its schema and reference in the same pull request (`lint:blocks` fails otherwise), and a new tag of `micelio-cms` regenerates the fixture. The preview messages are one too (ADR-0019, section 4): a change to `contract/preview.ts` regenerates `preview.schema.json` in the same pull request (`lint:preview` fails otherwise); a breaking change raises the envelope `v`.
- Blue, the design's `secondary` token, is for islands and nothing else in the builder
  (`IslandBadge` and the island marks of `Overlay`, `Palette` and `BlockPanel`); Strapi's
  `variant="secondary"` on a button is a different thing and is not it.
- A site-scoped, editorial type with a dynamic zone that `budgets.contentTypes` lists is measured by the frontend when it is published (any other publishes as before, except a reusable block, whose publish measures the published pages of those types that show it), and the publish is refused above its budget or without the measurement (`budget/`): nothing publishes it outside the `transitions` service (the import of a site archive is the one deliberate exception: it restores what was published), and the frontend's API token needs `plugin::micelio.preview.draft`. The test app lists `api::story.story` by default; a suite that needs another lists it while it runs (the browser suite of the cost meter `api::landing.landing`, the page-settings suites `api::guide.guide`, the suite of a reusable block's publish `api::page.page`). A suite that publishes such a type needs a frontend that answers the weight route (`strapi/weight-site.ts`).
- The icon catalogue is a contract too (section 6; ADR-0021, section 6): a change to `contract/icons.ts` regenerates `contract/icons.names.json`, `contract/icons.schema.json` and `packages/icons/index.json` in the same pull request (`lint:icons` fails otherwise). Raising the pinned Tabler version when it only adds names is a MINOR of the block contract; a rename keeps the old name in `ICON_ALIASES`; dropping an alias is a MAJOR. The set is never loaded from a CDN or an icon API. `@micelio/icons` has its own version and is published by hand: the Release workflow publishes the plugin only (`docs/icons.md`, "Releasing the package").
- Every user-facing string of the admin lands in `en` and `es` in the same pull request.
- The suites run on the clean Strapi of `test/strapi/app/`: Strapi's defaults and no other plugin (users-permissions is not installed by default; only `test/strapi/taxonomy-takeover.test.ts` turns it on, with `MICELIO_TEST_USERS_PERMISSIONS`, because the public role's grants are what the takeover keeps; likewise only `test/strapi/reusable-block-budget.test.ts` makes the `page` fixture editorial, with `MICELIO_TEST_EDITORIAL_PAGE`, and turns the every-second scheduler off, with `MICELIO_TEST_SCHEDULER_OFF`; and only `test/admin/builder-journey.test.ts` adds the hero and the feature grid to the sections of the `brochure` fixture, with `MICELIO_TEST_LANDING_JOURNEY`). What the distribution adds (security middlewares, CSP, uploads provider) is never added there; the host check (#7) is what verifies it.
- Before 1.0.0 a breaking change raises `y` and everything else raises `z` (section 7). The bump is made by a `chore(release)` pull request before the tag.
