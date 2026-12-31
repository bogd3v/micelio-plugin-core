# Content API

How the plugin's content API routes behave. Routes keep Strapi's content API format (section 4 of the engineering standard); only the errors the plugin adds are problem details. Every route needs an API token: the plugin grants nothing to the public role.

## Routes

| Method | Path                     | Answers                                             |
| ------ | ------------------------ | --------------------------------------------------- |
| `GET`  | `/api/micelio/sites`     | The sites, in Strapi's list format (`data`, `meta`) |
| `GET`  | `/api/micelio/sites/:id` | One site by `documentId`                            |
| `GET`  | `/api/micelio/redirects` | The site's 301 redirects, with an `ETag`            |

The prefix `/micelio` is set explicitly, so a host's own `/api/sites` does not collide with it. The preview routes ([Preview](#preview)) are content API routes too. The two taxonomy types answer at the paths `micelio-cms` already serves ([Category and tag](#category-and-tag)), and the reusable blocks at `/api/reusable-blocks` ([Reusable blocks](#reusable-blocks)).
The redirects of the page settings ([Redirects](#redirects)) are a content API route too.

## Scoping the routes of a type

A route file of a site-scoped type puts `SITE_SCOPE_MIDDLEWARE` in the `config` of each of its actions. Give every action its own config object:

```js
const scoped = () => ({ middlewares: [SITE_SCOPE_MIDDLEWARE] })

module.exports = factories.createCoreRouter('api::note.note', {
  config: {
    find: scoped(),
    findOne: scoped(),
    create: scoped(),
    update: scoped(),
    delete: scoped(),
  },
})
```

Do not write `const scoped = { middlewares: [...] }` and pass it to all five. Strapi writes each route's `auth.scope` into the config object it is given, so a shared one ends up with the scope of the first action (`api::note.note.find`) on every route, and a custom API token that may only `find` can also `POST`, `PUT` and `DELETE`.

## Which site a request is for

Every content type of a Micelio plugin belongs to one site (ADR-0017, section 4). On the routes of such a type, the site of a request is, in this order:

1. The one whose `slug` the `site` query parameter names: `/api/notes?site=example`.
2. The one whose `hosts` list the host name the request was made to (`X-Forwarded-Host` counts only when the host sets `server.proxy`).
3. The default site (`isDefault`), which keeps a frontend that names no site working unchanged.

Reads answer only that site's entries; reading, changing or deleting another site's entry by its id answers `404`, as if it did not exist; and an entry created through the content API belongs to that site.

A locale added to an entry (by the Content Manager, the content API or an import) that names no site, or leaves the relation as it is, takes the site of the entry's other locales, and is refused with `400` and `site is required` when those locales belong to different sites or none has one. A locale added to an entry that names another site than the one its other locales share is refused with `400` and `site must be the site of the other locales`, as a removal of the site is. The site of a locale that exists may change only when no other locale of the entry stays on another site; otherwise the update is refused with `400` and `site cannot change while other locales of the document stay on another site`, and an entry of a single locale moves freely. Publishing a locale, or discarding the changes of its draft, keeps the site on the version Strapi rebuilds. A request scoped to a site is answered `404` for an entry of another site before any of this.

## Category and tag

The plugin owns `plugin::micelio.category` and `plugin::micelio.tag`, under the UIDs, tables (`categories`, `tags`) and attributes that `micelio-cms` 0.5 already stores (ADR-0017, amendment of 2026-10-26). Their routes have no `/micelio` prefix, so the frontend's requests keep working:

| Method                         | Path                    | Answers                                 |
| ------------------------------ | ----------------------- | --------------------------------------- |
| `GET`                          | `/api/categories`       | The categories of the site, localised   |
| `GET`                          | `/api/categories/:id`   | One category by `documentId`            |
| `POST`, `PUT`, `DELETE`        | `/api/categories[/:id]` | Create, update, delete, with the grants |
| `GET`, `POST`, `PUT`, `DELETE` | `/api/tags[/:id]`       | The same for tags                       |

Both types are site-scoped like any other ([Which site a request is for](#which-site-a-request-is-for)): `?site=<slug>` names the site, and an unknown one answers `unknownSite`. A row a database already holds with no site (the ones `micelio-cms` 0.5 wrote) is given the default site on boot.

- **Grants.** The plugin grants nothing. `READ_ACTIONS` (`plugin::micelio.category.find` and `plugin::micelio.tag.find`), exported by `@micelio/strapi-plugin-core/strapi-server`, is what a host spreads into its token lists; the roles and tokens stay the host's, because plugins bootstrap in no fixed order (ADR-0017, amendment of 2026-10-23). `CATEGORY_UID` and `TAG_UID` are exported too.
- **Older UIDs.** On boot, before any plugin bootstraps, the grants of roles and API tokens, the admin permissions and the Content Manager layouts stored under `api::category.category` and `api::tag.tag` move to the plugin's UIDs, only where the legacy UID is the whole UID (`api::tag.tag-group` is another type's and stays); a second boot changes nothing.
- **A host with its own `/api/categories`** keeps its route: host routes register first, so the plugin's answers nothing on that path.
- **The plugin owns the tables `categories` and `tags`.** A host type on either (a `collectionName` of `categories` or `tags`, which is the default of a type named `category` or `tag`) stops booting with `DB table "categories" already exists`, and changing its `collectionName` alone loses its data: Strapi moves no rows, so the plugin's type takes the old table and drops the columns it does not know. Back up and move the tables first ([below](#a-host-type-on-categories-or-tags)), or remove the type if it is `micelio-cms`' own. A host type that keeps the UID `api::category.category` or `api::tag.tag` keeps its grants and layouts: the migration leaves a UID that is still registered alone.
- **The inverse `articles` relation** is not in the plugin: a plugin's type cannot target a type of the host. The distribution adds it to both types through `src/extensions/micelio/strapi-server` (ADR-0017, amendment of 2026-10-26, D5).

### A host type on `categories` or `tags`

Before the first boot with this version, with the host stopped:

1. Back up the database (`pg_dump -Fc`).
2. Change the type's `collectionName` to a free name, here `host_categories`.
3. Rename every table the type owns, and the indexes, constraints and sequences that carry the old name, in one transaction. A table renamed alone fails the boot with `relation "categories_documents_idx" already exists`. Strapi 5 gives a collection type its own table (`<collectionName>`) and these, all starting with `<collectionName>_` (`@strapi/database` 5.58, `utils/identifiers/index.js` and `metadata/relations.js`; `@strapi/core` `utils/transform-content-types-to-models.js`):
   - `<collectionName>_<attribute>_lnk`, one per relation the type owns.
   - `<collectionName>_cmps`, for all its components and dynamic zones.
   - `<collectionName>_<attribute>_mph`, one per `morphToMany` attribute. A `morphToOne` attribute is two columns of the type's own table.
   - Media is a row of `files_related_mph` keyed by the type's UID, which does not change. A localised type has no table of its own: its locales are rows of the same table.

   The SQL renames every table that starts with `categories_`, so it covers all of them. Before the first boot with this version they are all the host's; check with `\dt categories*` that none belongs to another type. Set `old_name` and `new_name` at the top of the script.

```sql
BEGIN;
DO $$
DECLARE
  old_name constant text := 'categories';
  new_name constant text := 'host_categories';
  schema_oid constant oid := (SELECT oid FROM pg_namespace WHERE nspname = current_schema());
  r record;
BEGIN
  FOR r IN SELECT c.relname FROM pg_class c
           WHERE c.relkind = 'r' AND c.relnamespace = schema_oid
             AND (c.relname = old_name OR left(c.relname, length(old_name) + 1) = old_name || '_') LOOP
    EXECUTE format('ALTER TABLE %I RENAME TO %I', r.relname, new_name || substr(r.relname, length(old_name) + 1));
  END LOOP;
  FOR r IN SELECT t.relname AS tbl, k.conname FROM pg_constraint k JOIN pg_class t ON t.oid = k.conrelid
           WHERE t.relnamespace = schema_oid
             AND (t.relname = new_name OR left(t.relname, length(new_name) + 1) = new_name || '_')
             AND left(k.conname, length(old_name)) = old_name LOOP
    EXECUTE format('ALTER TABLE %I RENAME CONSTRAINT %I TO %I', r.tbl, r.conname, new_name || substr(r.conname, length(old_name) + 1));
  END LOOP;
  FOR r IN SELECT indexname FROM pg_indexes
           WHERE schemaname = current_schema()
             AND (tablename = new_name OR left(tablename, length(new_name) + 1) = new_name || '_')
             AND left(indexname, length(old_name)) = old_name LOOP
    EXECUTE format('ALTER INDEX %I RENAME TO %I', r.indexname, new_name || substr(r.indexname, length(old_name) + 1));
  END LOOP;
  FOR r IN SELECT s.relname FROM pg_class s
             JOIN pg_depend d ON d.objid = s.oid AND d.classid = 'pg_class'::regclass AND d.deptype IN ('a', 'i')
             JOIN pg_class t ON t.oid = d.refobjid
           WHERE s.relkind = 'S' AND t.relnamespace = schema_oid
             AND (t.relname = new_name OR left(t.relname, length(new_name) + 1) = new_name || '_')
             AND left(s.relname, length(old_name)) = old_name LOOP
    EXECUTE format('ALTER SEQUENCE %I RENAME TO %I', r.relname, new_name || substr(r.relname, length(old_name) + 1));
  END LOOP;
END $$;
COMMIT;
```

4. After the boot, `\dt host_categories*` lists the type's tables with their rows, and the plugin's `categories` and `categories_site_lnk` are new and empty.

Repeat with `tags` and `host_tags` for a type on `tags`. The SQL is for PostgreSQL in the schema the connection uses (`current_schema()`); the steps were run on 18, with a link, a component, a dynamic zone, a media and a `morphToMany` attribute. MySQL and SQLite hosts are unproven: they move the same tables with their own tools, and on SQLite, where index names are global, drop the indexes that carry the old name and let Strapi recreate them. Strapi shortens a name over 55 characters with a hash, so check that a name longer than that, with `host_` added, is the one Strapi expects.

## Reusable blocks

`plugin::micelio.reusable-block` is one block of the catalogue, written once and shown on every page of its site that references it (ADR-0022, section 1; the guide is [guide/reusable-blocks.md](guide/reusable-blocks.md)). It is site-scoped, localised and editorial: it is published through the transitions like a page. Its attributes are `name` (internal, never rendered) and `blocks`, a dynamic zone of exactly one page block of the catalogue that the host registers. `REUSABLE_BLOCK_UID` is exported by `@micelio/strapi-plugin-core/strapi-server`.

| Method | Path                       | Answers                                              |
| ------ | -------------------------- | ---------------------------------------------------- |
| `GET`  | `/api/reusable-blocks`     | The reusable blocks of the site, localised           |
| `GET`  | `/api/reusable-blocks/:id` | One reusable block by `documentId`, in its site only |

The routes are read-only and scoped like any other ([Which site a request is for](#which-site-a-request-is-for)); writes go through the admin. A page reads its references by populating them, `populate[sections][on][section.reusable][populate]=reusableBlock`, and Strapi resolves a relation only for a token that may `find` its target: a host adds `plugin::micelio.reusable-block.find` to its read token, as it does `READ_ACTIONS`.

A page references a reusable block through a component of one of its dynamic zones with a relation to the type (`section.reusable` in `micelio-cms`). The plugin finds those fields from the schemas, in every site-scoped type, and never from a page UID. The rules, all refused with `400` and a `ValidationError` whose `details.code` says which:

- **One block, one level** (`reusableBlockInvalid`). A save of a reusable block with more than one block, with a block that references a reusable block, or with a block that carries a `group` key is refused, with `details.reason` `count`, `reference` or `group`. A draft may have no block; its publish is refused until it has one.
- **Per site** (`reusableBlockOtherSite`). A save of a page that references a reusable block of another site is refused, with its `documentId`, and so is a move of a page to another site while it references one of its old site's. A content API read scoped to a site answers `null` for a reference to another site's reusable block, so a block that moved site after the page referenced it is never resolved. A site archive is checked the same way ([export-format.md](export-format.md#reusable-blocks)).
- **Delete** (`reusableBlockInUse`). A delete of a reusable block that pages of its site reference, in the locale deleted, is refused, and `details.pages` lists them: `uid`, `documentId`, `locale`, `title` and `published` (the page has a published version in that locale).

**Used on.** `strapi.plugin('micelio').service('reusableBlocks').usedOn({ documentId, locale })` answers the pages of the block's site that reference it, in every locale, draft or published, one per page and locale; with `locale`, only those that reference that locale of the block.

The admin route `GET /micelio/reusable-blocks/:documentId/used-on?locale=` answers it for the builder's publish dialog: `{ "data": [{ uid, documentId, locale, title, published }], "meta": { "total": n } }`, with `Cache-Control: private, no-store`. It needs an authenticated admin user with `plugin::content-manager.explorer.read` on `plugin::micelio.reusable-block` (else `403` `reusableBlockForbidden`); `data` lists only the pages of the types the caller may read in the Content Manager, and `total` counts all of them. `locale` is optional (every locale when omitted); an empty one is `400` `reusableBlockRequestInvalid`.

**Budget.** Publishing a reusable block (`in_review → published`, `published → published`, and the scheduler's `scheduled → published`) has the site's frontend measure each page that shows it in the locale published, when the page's published version references the block and its type is measured ([Editorial transitions](#editorial-transitions)): the page's published version with the block's draft in place, through a system grant bound to the reference ([Draft by grant](#draft-by-grant)). It is refused with `pageOverBudget` at the first page over its budget, and with `previewUnavailable` when a page cannot be measured, each with the member `page` ([Errors](#errors-1) of the transitions). A page with a draft only is measured at its own publish; with no page to measure, the publish is not measured. Unpublishing a reusable block measures nothing. The pages are read, never written. How long it can take is in [docs/operate/budgets.md](operate/budgets.md#a-reusable-block).

**Republish.** Publishing, republishing or unpublishing a reusable block fires `afterPublish` or `afterUnpublish` for the reusable block only ([hooks.md](hooks.md#afterpublish)). The plugin's own handler of both lists the pages that show it (`republish`, which logs them) and writes nothing: the pages are not edited, keep their state and fire no hook, and a second run for the same `documentId` and locale changes nothing. In dynamic mode the next render of a page shows the change; in static mode the build's `afterPublish` handler asks `usedOn` and rebuilds those pages, not the site.

## Errors

A `site` that names no site answers `404` with `application/problem+json` (RFC 9457):

```json
{
  "type": "about:blank",
  "title": "Not Found",
  "status": 404,
  "detail": "There is no site \"missing\".",
  "code": "unknownSite"
}
```

A client branches on `code`, never on `detail`. The same code answers when the request names no site and no site is the default.

A save whose blocks carry an option the catalogue does not allow (`create` or `update` of a type with a dynamic zone, on a route that has the `site-scope` middleware) answers `400` with `application/problem+json` and the code `blockOptionInvalid`; it writes nothing:

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "detail": "The feature-grid block does not allow that value for columns; allowed: 2, 3, 4",
  "code": "blockOptionInvalid",
  "block": "feature-grid",
  "option": "columns",
  "allowed": ["2", "3", "4"]
}
```

`allowed` is empty when the block does not expose the option. Where a route has no `site-scope` middleware (the Content Manager's, for one), Strapi answers its own `ValidationError` with the same members in `error.details`.

A save that adds a block the site disabled, does not allow on the page's type, or needs a module
the site has off, answers `400`
with the code `blockNotAllowed`; it writes nothing:

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "detail": "The feature-grid block is disabled on this site",
  "code": "blockNotAllowed",
  "block": "feature-grid",
  "reason": "disabled"
}
```

`reason` is `disabled`, `pageType` with the page's `pageType` beside it, or `moduleOff` with the
`module` beside it: the block needs a module of `site.modules` that the site has off (the detail
reads "The newsletter block needs the newsletter module, which is off on this site"). The module
check does not depend on a stored setting: it refuses the block on every path that writes, like the
others, and a page that already holds the block keeps saving. Like
`blockOptionInvalid`, it is the problem detail where the route has the `site-scope` middleware and
Strapi's `ValidationError` (the code in `error.details`) where it has not.

A save whose dynamic zone holds more `scene` blocks with `variant: background` than a page may (one)
answers `400` with the code `sceneBackgroundLimit`, naming the `block`, the `count` it holds and the
`limit`; it writes nothing. It is checked on `create`, `update` and `clone`, and by the dry run of
an import. A Scene that sets no `variant` takes its default, `background`, and is counted. Like `blockOptionInvalid`, it is the
problem detail where the route has the `site-scope` middleware and Strapi's `ValidationError` (the
code in `error.details`) where it has not.

A save whose blocks carry a section `anchor` (the optional field of the twelve sections whose heading is a `SectionHead`, `docs/blocks.md`) that is not a kebab-case slug (lowercase letters and digits joined by single hyphens) or that an earlier block of the page already uses answers `400` with the code `sectionAnchorInvalid`; it writes nothing. The problem detail names the `reason` (`format` or `duplicate`), the `zone` and `position` of the block, its `block`, the `anchor` as written and, for a duplicate, the `firstUse` (`zone` and `position`); `detail` reads "The scene block at sections.2 has the anchor \"intro\", which sections.0 already uses". `null`, an absent field and an empty string are no anchor. Uniqueness is across the zones the save names. It is checked on `create`, `update` and `clone`, only for what the save writes. The dry run and the apply of an import check it too and refuse the archive before any write with `exportDocumentInvalid`, naming the document, the position and the anchor. Like `blockOptionInvalid`, it is the problem detail where the route has the `site-scope` middleware and Strapi's `ValidationError` (the code in `error.details`) where it has not.

A save whose blocks carry a `prose` body (`shared.rich-text`, in a page's zone or in an article's) whose heading levels break the rule of [`docs/blocks.md`](blocks.md#prose) answers `400` with the code `proseHeadingInvalid`; it writes nothing. The rule: the first heading is an `h2`, there is no `h1` after it, and no heading is more than one level below the one before it. The problem detail names the `reason` (`opensWithH1`, `opensBelowH2`, `h1` or `skipsLevel`), the `zone` and `position` of the block, its `block` (`prose`), the `level` and text (`heading`) of the offending heading and its `line` in the body (from 1) and, for `skipsLevel`, the `previousLevel`; `detail` reads "The prose block at sections.2 has the h4 \"Details\" on line 5 of its body, which skips from h2". An absent, `null` or empty body has no headings. `section.rich-text` is not checked. It is checked on `create`, `update` and `clone`, only for what the save writes. The dry run and the apply of an import check it too and refuse the archive before any write with `exportDocumentInvalid`, naming the document, the position and the heading. Like `blockOptionInvalid`, it is the problem detail where the route has the `site-scope` middleware and Strapi's `ValidationError` (the code in `error.details`) where it has not.

A save whose blocks carry a `callout` (`shared.callout`, in a page's zone or in an article's) with a heading of any level in its `body` answers `400` with the code `calloutHeadingInvalid`; it writes nothing. The problem detail names the `zone` and `position` of the block, its `block` (`callout`) and the first heading: its `level`, its text (`heading`) and its `line` in the body (from 1); `detail` reads "The callout block at blocks.1 has the h2 \"Careful\" on line 1 of its body; a callout has no headings". What counts as a heading is in [`docs/blocks.md`](blocks.md#callout). It is checked on `create`, `update` and `clone`, only for what the save writes; the dry run and the apply of an import check it too and refuse the archive before any write with `exportDocumentInvalid`. Like `blockOptionInvalid`, it is the problem detail where the route has the `site-scope` middleware and Strapi's `ValidationError` where it has not.

A save whose blocks carry a `tabs` (`shared.tabs`, in a page's zone or in an article's) with a heading of any level in the `body` of a tab answers `400` with the code `tabsHeadingInvalid`; it writes nothing. The problem detail names the `zone` and `position` of the block, its `block` (`tabs`), the `item` that holds the heading (the tab, from 0) and the first heading: its `level`, its text (`heading`) and its `line` in the body of that tab (from 1); `detail` reads "The tabs block at blocks.1 has the h2 \"Careful\" on line 1 of the body of item 1; the body of a tab has no headings". What counts as a heading is what counts for a `callout`. It is checked on `create`, `update` and `clone`, only for what the save writes; the dry run and the apply of an import check it too and refuse the archive before any write with `exportDocumentInvalid`. Like `blockOptionInvalid`, it is the problem detail where the route has the `site-scope` middleware and Strapi's `ValidationError` where it has not.

A save whose blocks carry a `changelog` (`shared.changelog`, in a page's zone or in an article's) with a heading of any level in the `body` of an entry answers `400` with the code `changelogHeadingInvalid`, and one with an entry that names the same tag twice answers `400` with the code `changelogTagsInvalid`; neither writes anything. Both problem details name the `zone` and `position` of the block, its `block` (`changelog`) and the `item` (the entry, from 0). `changelogHeadingInvalid` adds the first heading: its `level`, its text (`heading`) and its `line` in the body of that entry (from 1); `detail` reads "The changelog block at blocks.1 has the h2 \"Careful\" on line 1 of the body of item 1; the body of an entry has no headings". What counts as a heading is what counts for a `callout`. `changelogTagsInvalid` adds the repeated `tag`; `detail` reads "The changelog block at blocks.1 names the tag \"added\" twice in item 1; an entry names each tag once". The same tag in two entries is accepted, and a tag with no `value` is not a repeat. Both are checked on `create`, `update` and `clone`, only for what the save writes; the dry run and the apply of an import check them too and refuse the archive before any write with `exportDocumentInvalid`. Like `blockOptionInvalid`, each is the problem detail where the route has the `site-scope` middleware and Strapi's `ValidationError` where it has not.

A save whose `testimonials` blocks carry an item with a `rating` that is not a whole number from 1 to 5 answers `400` with the code `testimonialRatingInvalid`; it writes nothing. `null` and an absent `rating` are no rating and are accepted. Strapi checks the field's `max` on every save and its `min` on publish only, so this check is what refuses a draft below 1. The problem detail names the `zone` and `position` of the block, its `block` (`testimonials`), the `item` (from 0), the `rating` as written and the `min` and `max`; `detail` reads "The testimonials block at sections.2 has the rating 6 in item 1, which is not a whole number from 1 to 5". It is checked on `create`, `update` and `clone`, only for what the save writes. The dry run and the apply of an import check it too and refuse the archive before any write with `exportDocumentInvalid`. Like `blockOptionInvalid`, it is the problem detail where the route has the `site-scope` middleware and Strapi's `ValidationError` (the code in `error.details`) where it has not.

A save whose `code` blocks carry a `highlight` with a line outside the code (not a whole number from 1 to the number of lines of `code`, or a `highlight` that is not a list) answers `400` with the code `codeHighlightInvalid`; it writes nothing. The problem detail names the `zone` and `position` of the block, its `block` (`code`), the `line` as written and the `lines` the code has; `detail` reads "The code block at blocks.1 highlights 4, which is not a line from 1 to 3 of its code". `null` and an absent `highlight` are accepted. It is checked on `create`, `update` and `clone`, only for what the save writes; the dry run and the apply of an import check it too and refuse the archive before any write with `exportDocumentInvalid`. Like `blockOptionInvalid`, it is the problem detail where the route has the `site-scope` middleware and Strapi's `ValidationError` where it has not.

A save whose `table` blocks carry a row with another number of cells than the block has columns answers `400` with the code `tableCellsInvalid`; it writes nothing. A `cells` that is `null`, absent or not a list is a row of no cells. The problem detail names the `zone` and `position` of the block, its `block` (`table`), the `row` (from 0), the `cells` it has and the `columns` of the block; `detail` reads "The table block at blocks.1 has 1 cells in row 1, which is not its 2 columns". A block with no rows is accepted. It is checked on `create`, `update` and `clone`, only for what the save writes; the dry run and the apply of an import check it too and refuse the archive before any write with `exportDocumentInvalid`. Like `blockOptionInvalid`, it is the problem detail where the route has the `site-scope` middleware and Strapi's `ValidationError` where it has not.

A save whose `comparison` blocks (`shared.comparison`, in a page's zone or in an article's) carry a row with another number of cells than the block has columns, or a cell whose `value` is `text` and whose `text` is absent, `null` or blank, answers `400` with the code `comparisonCellsInvalid`; it writes nothing. A `cells` that is `null`, absent or not a list is a row of no cells. The problem detail names the `zone` and `position` of the block, its `block` (`comparison`), the `row` (from 0) and the `reason`: `count`, with the `cells` the row has and the `columns` of the block (`detail` reads "The comparison block at blocks.1 has 1 cells in row 1, which is not its 2 columns"), or `text`, with the `cell` (from 0; "The comparison block at blocks.1 has no text in cell 1 of row 1, whose value is text"). It names the first row that breaks either; within a row the count goes first. A block with no rows is accepted. It is checked on `create`, `update` and `clone`, only for what the save writes; the dry run and the apply of an import check it too and refuse the archive before any write with `exportDocumentInvalid`. Like `blockOptionInvalid`, it is the problem detail where the route has the `site-scope` middleware and Strapi's `ValidationError` where it has not.

A save whose `logo-cloud` blocks carry a logo whose `image`, or whose `feature-grid` blocks carry a badge whose `customIcon`, is an SVG (stored type `image/svg+xml`) that breaks an element rule of ADR-0021, section 4, answers `400` with the code `logoSvgInvalid`; it writes nothing. The problem detail names the `zone` and `position` of the block, its `block` (`logo-cloud` or `feature-grid`), the `item` (the logo, or the item that has the badge, from 0), for a badge alone the `badge` (its place in the item, from 0), and the `rule`: `script`, `style`, `image`, `foreignObject`, `a`, `externalUse`, `eventAttribute`, `xlinkHref`, `dataUrl`, `id`, `notSvg` or `unreadable` ([`docs/blocks.md`](blocks.md#logo-cloud) says what each is); `detail` reads "The logo-cloud block at sections.1 has an SVG image in logo 0 that is not allowed: it has a <script> element", and for a badge "The feature-grid block at sections.1 has an SVG image in badge 0 of item 2 that is not allowed: it has a <script> element". A raster image, a logo with no image and a badge with no `customIcon` are accepted; a badge with both an `icon` and a `customIcon` has its image checked too. It is checked on `create`, `update` and `clone`, only for what the save writes; the dry run and the apply of an import check it too, on the files of the archive, and refuse the archive before any write with `exportDocumentInvalid`. Like `blockOptionInvalid`, it is the problem detail where the route has the `site-scope` middleware and Strapi's `ValidationError` where it has not.

A save whose blocks break a group (ADR-0022, section 2; [`docs/blocks.md`](blocks.md#groups)) answers `400` with the code `blockGroupInvalid`; it writes nothing. A block is a member of a group when its `group` key has a `groupId`; the members of a group are consecutive and repeat one `tone`. The problem detail names the `reason`, `split` (the `groupId` comes back after a block outside the group) or `tone` (a member's `group.tone` is not the group's), the `zone` and `position` of the refused block, its `block`, the `groupId` and the earlier `member` (`zone`, `position`, `block`: for `split` the last member before the gap, for `tone` the first of the group) and, for `split`, the first block `between` them (absent when the run ended with its zone), for `tone` the `groupTone` and the `tone`; `detail` reads "Not saved: the group \"band\" would be split. The cta block at sections.2, outside it, sits between sections.1 and sections.4". A group of one is valid, a member's own `tone` option is ignored and never refused, and a `groupId` in two zones is two runs. It is checked on `create`, `update` and `clone`, only for what the save writes. The dry run and the apply of an import check it too and refuse the archive before any write with `exportDocumentInvalid`, naming the document and the position. Like `blockOptionInvalid`, it is the problem detail where the route has the `site-scope` middleware and Strapi's `ValidationError` (the code in `error.details`) where it has not.

A save whose field `micelio.icon` (the custom field `plugin::micelio.icon`, a string) holds a value that is neither a pinned name of the icon catalogue (`contract/icons.ts`) nor one of its aliases answers `400` with the code `iconInvalid`, naming the `field` and its `path` from the root of the data; it writes nothing. `null` is the empty state and is accepted; an empty string, a number or an unknown name is refused. An alias is accepted and stored as written. It is checked on `create`, `update` and `clone`, in the type's own fields, in its components and in the blocks of its dynamic zones, and only for what the save writes. Like `blockOptionInvalid`, it is the problem detail where the route has the `site-scope` middleware and Strapi's `ValidationError` (the code in `error.details`) where it has not:

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "detail": "The field sections.1.icon holds \"flash-light\", which is not a name of the icon catalogue",
  "code": "iconInvalid",
  "field": "icon",
  "path": "sections.1.icon"
}
```

## Sites

- `hosts` is a list of host names, stored in lower case: no scheme, port or path. Two sites cannot share a host name.
- Exactly one site is the default. Making a site the default takes it from the previous one; the default site can be neither unset nor deleted, so make another site the default first.
- A fresh instance starts with one neutral site, `default`.

## Editorial transitions

An admin API route, for the admin panel and admin users; it is not part of the content API.

| Method | Path                   | Answers                                                |
| ------ | ---------------------- | ------------------------------------------------------ |
| `POST` | `/micelio/transitions` | `{ "data": { uid, documentId, locale, from, to, … } }` |
| `GET`  | `/micelio/review`      | `{ "data": [{ documentId, name, slug, entries }] }`    |

`POST /micelio/transitions` answers `{ uid, documentId, locale, from, to, site, warnings }`.

The body names the entry and where it goes: `{ "uid": "api::article.article", "documentId": "…", "to": "in_review" }`, with an optional `locale` (publishing is per locale, and so is the editorial state: each locale of an entry moves on its own) and, to schedule, `publishAt` as an ISO 8601 date in the future.

Two more members are optional. `note` (at most 1000 characters) is stored as the `note` of the
`editorial` component: the editor's note for the reviewer, or why a reviewer sends the entry back.
It stays until the next transition, which stores its own note or clears it. The attribute is
private: the content API never returns it, and the Content Manager and the In review page show it.
`dryRun: true` runs
every check of the transition, the measurement included, and answers what it would do, without
writing anything or running the hooks: the builder's send to review dialog lists its warnings before
the editor sends.

`warnings` lists what the transition let through but the editor should know, each in the shape of a
problem detail with no `status`. Today there is one, `linkToDraft`: a move of a user's entry to any
state but `draft` looks for links of its draft (the `url` of a part whose component ends in `.link`,
such as `section.link`, when it is a path like `/pricing`) to a page of the same site and locale, of
a type made with `withPageSettings`, at `/<slug>`, that has no published version. Its `blocks` names
each one as `{ block, position, field, path, zone, page: { uid, documentId, title } }`, `position`
from 0. A link to a published page, to another address or to a page that does not exist is not
reported.

`GET /micelio/review` lists the entries awaiting review (`in_review`), by site, the sites by name
and the oldest entry first: `{ uid, kind, documentId, locale, title, updatedAt, note }`. It needs
the admin permission `plugin::micelio.review.read` (`403` `reviewForbidden` otherwise) and lists
only the entries the user may read in the Content Manager, with the conditions of that permission:
an Author with the review permission sees its own entries, a role limited to some locales those
locales. The fields follow that permission too: `title` is the first of `title`, `name` and `slug`
the user may read, or the `documentId` when it may read none, and `note` is `null` when it may not
read the `editorial.note` field. It decides nothing: the In review page
(`docs/guide/review.md`) approves and sends back through `POST /micelio/transitions`.

Entries of a type made with `withEditorial` move through these transitions (ADR-0017, section 5), and no other route publishes or unpublishes them, the Content Manager included:

| Transition              | Who may perform it by default               | Strapi permission it also needs |
| ----------------------- | ------------------------------------------- | ------------------------------- |
| `draft → in_review`     | Author, Editor, Super Admin                 | update                          |
| `in_review → draft`     | Author, Editor, Super Admin                 | update                          |
| `in_review → published` | Editor, Super Admin                         | publish                         |
| `draft → scheduled`     | Editor, Super Admin                         | update                          |
| `scheduled → draft`     | Editor, Super Admin                         | update                          |
| `scheduled → published` | The plugin's scheduler only, at `publishAt` |                                 |
| `published → draft`     | Editor, Super Admin                         | publish                         |
| `published → published` | Editor, Super Admin                         | publish                         |

A site replaces the default for a transition with its `editorialPolicy`, a map from `from->to` to role codes: `{ "draft->in_review": ["strapi-editor"] }`. The Strapi permission is checked as the Content Manager checks it, so an Author moves only their own entries.

`in_review → published`, `scheduled → published` and `published → published` are the transitions that publish the entry in Strapi, and `published → draft` the one that unpublishes it.

`published → published` is the republish: an edit of a live entry sits in Strapi's draft while the published version stays live, and the republish puts it live with one `publish` of the document service, never an unpublish first, so the content API answers the previous version until the republish and the new one after it, with no moment in between when it answers none. `state` stays `published`, `publishedAt` becomes the time of the republish, `publishedBy` becomes the person who republished and `reviewedBy` is not touched: a republish skips review, so whoever may republish decides alone. Publishing an already published entry in the Content Manager stays refused. It fires `afterTransition` with `published` as `from` and `to`, and `afterPublish`.

The scheduler, a cron job of the plugin, performs `scheduled → published` for every entry whose `publishAt` has passed: every minute by default (`scheduledPublishRule`, README; `false` turns it off), with an empty `publishedBy`. An entry it cannot publish is logged and stays scheduled for the next run. Leaving `in_review` records the user in `reviewedBy`; publishing records them in `publishedBy`.

Every transition, the scheduler's included, runs the hooks of [docs/hooks.md](hooks.md): other plugins react to it there, and a `beforeTransition` handler may refuse it.

An edit of a `scheduled` entry moves it back to `draft` and clears its `publishAt`, through the
Content Manager, the content API and the document service alike: what was scheduled is not what
would publish, so it is scheduled again. The edit is not a transition: it needs no role of the
site's policy and fires no hook. Until 0.3 a scheduled entry stayed scheduled through an edit.

A transition that publishes (`in_review → published`, `scheduled → published`, `published → published`) an entry of a measured type first has the site's frontend measure the draft ([docs/operate/budgets.md](operate/budgets.md)). It is refused above its budget (`pageOverBudget`) and whenever it could not be measured (`previewUnavailable`); it is never published without the measurement. A measured type is one that `budgets.contentTypes` lists (by default `api::page.page` and `api::article.article`, the types the frontend previews) and that is site-scoped, editorial and has a dynamic zone; any other type publishes as before, with no measurement, except a reusable block, whose publish measures the published pages of measured types that show it ([Reusable blocks](#reusable-blocks)). This is in the transition itself, so the admin route, the `transitions` service and the scheduler all hold it, and Strapi's own publish stays refused as before.

A transition out of `draft` (`draft → in_review`, `draft → scheduled`), and a publish or
republish (`in_review → published`, `published → published`), also needs the static alternative of
every island block of the draft filled in: the fields its `alternative` lists in its entry of
`contract/section-blocks.ts` or `contract/article-blocks.ts` (a Scene's `poster` and `alt`, a Playground's `expectedOutput`, a Gallery's
`items`, a Pricing's `plans`). A field that is absent, `null`, blank or an empty list counts as empty. It is refused with `islandAlternativeMissing` before
anything is written or measured. Moving back to `draft` and the scheduler's
`scheduled → published` are not checked.

A transition that publishes or schedules (`draft → scheduled`, `in_review → published`,
`scheduled → published`, `published → published`) a page created from a template
([Page templates](#page-templates)) first checks that none of the sample texts it copied is left
in its draft: a text of a field that still equals one of them. It is refused with
`sampleTextPresent`, before anything is written or measured. The scheduler's
`scheduled → published` runs the check again: a page whose draft holds a sample text stays
scheduled, and the scheduler logs it. Moving to review and moving back to `draft` are not checked.

A page type with a `seo` component (`shared.seo`, [SEO and social](guide/seo.md)) moved out of
`draft` (`draft → in_review`, `draft → scheduled`, `in_review → published`, `published →
published`) first has its SEO fields checked: a meta title of at most 60 characters, a meta
description of 50 to 160 and a social image of 1200 by 630 pixels. It is refused with `seoInvalid`
before anything is written or measured. A description that only says again the title is the
warning `descriptionRepeatsTitle` in `warnings`. Moving back to `draft` and the scheduler's
`scheduled → published` are not checked.

### Errors

Every refusal answers `application/problem+json`:

| Status | `code`                         | When                                                  |
| ------ | ------------------------------ | ----------------------------------------------------- |
| 400    | `editorialRequestInvalid`      | The body lacks `uid`, `documentId` or a valid `to`    |
| 400    | `editorialTypeInvalid`         | The type was not made with `withEditorial`            |
| 400    | `editorialPublishAtInvalid`    | `scheduled` without a `publishAt` in the future       |
| 403    | `editorialTransitionForbidden` | The site's policy or the user's permissions refuse it |
| 404    | `editorialEntryNotFound`       | No such entry in that locale                          |
| 409    | `editorialTransitionInvalid`   | The state machine has no such transition              |
| 409    | `editorialTransitionRefused`   | A `beforeTransition` handler of a plugin refused it   |
| 409    | `islandAlternativeMissing`     | An island of the draft lacks its static alternative   |
| 409    | `pageOverBudget`               | The blocks of the draft weigh more than its budget    |
| 409    | `sampleTextPresent`            | The page still holds a sample text of its template    |
| 409    | `seoInvalid`                   | The SEO fields are over a limit or lack the image     |
| 409    | `previewUnavailable`           | The draft could not be measured; see below            |

A `note` over 1000 characters is `editorialRequestInvalid` too.

`seoInvalid` carries `problems`: each as `{ code }`, one of `metaTitleMissing`,
`metaTitleTooLong`, `metaDescriptionMissing`, `metaDescriptionTooShort`,
`metaDescriptionTooLong`, `metaImageMissing` and `metaImageSize`.

A save (`create` and `update` of the document service, so the Content Manager, the drawer and
the code) whose `seo.structuredData` is not a JSON-LD object, or a list of them, is refused with
`structuredDataInvalid` (`400`, `field: structuredData`).

`sampleTextPresent` carries `blocks` the same way, each as `{ block, position, fields, zone }`;
`fields` names the text fields that still hold a sample, such as `title` or `items[2].text`.

`islandAlternativeMissing` carries, besides the usual members, `blocks`: each block that lacks its
alternative as `{ block, position, fields, zone }`, `position` counted from 0 in the zone and
`fields` the empty ones.

`pageOverBudget` carries, besides the usual members, `pageType`, `budgetKb`, `blocksKb` (the sum of the blocks' shares, what the budget is measured against), `frameworkKb` and `totalKb` (the page's whole weight, which is `frameworkKb + blocksKb`) and `overByKb` (kB as the frontend sends them, one decimal) and `blocks`: every block of the page as `{ position, id, kb }`, heaviest first, so the editor sees where the weight is:

```json
{
  "type": "about:blank",
  "title": "Conflict",
  "status": 409,
  "code": "pageOverBudget",
  "detail": "The blocks of the page weigh 170 kB and the budget of a standard page is 120 kB, 50 kB over",
  "pageType": "standard",
  "budgetKb": 120,
  "blocksKb": 170,
  "frameworkKb": 270,
  "totalKb": 440,
  "overByKb": 50,
  "blocks": [
    { "position": 1, "id": "scene", "kb": 120 },
    { "position": 2, "id": "rich-text", "kb": 50 }
  ]
}
```

`previewUnavailable` is also what a publish answers when the site has no `url`, the frontend cannot be reached, answers anything but a report (after the retries of a `429`), redirects, takes more than the time the plugin gives it, or when the draft was saved between the measurement and the publish. The `detail` of a frontend that failed is one fixed sentence; the cause is in the server's log, since it can name hosts of the CMS's network. The `detail` of a site with no `url` and of a draft saved meanwhile says so. The entry stays as it was.

When the publish of a reusable block is refused on a page that shows it, `pageOverBudget` and `previewUnavailable` carry one more member, `page`, which names that page: `{ "uid": "api::page.page", "documentId": "…", "locale": "en", "title": "Home" }`. The other members of `pageOverBudget` describe that page's measurement. A page's own publish carries no `page`. A reusable block saved while its pages were measured is refused with `previewUnavailable`, as a page saved meanwhile is.

## Page weight

An admin API route, for the cost meter of the preview page ([docs/operate/budgets.md](operate/budgets.md)); it is not part of the content API. It mints no grant and calls no frontend: the admin reads the weight report from the frontend with the editor's own preview grant and sends it here to be placed against the budget.

| Method | Path                      | Answers                                                                                                                                                                |
| ------ | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/micelio/budget/measure` | `{ "data": { pageType, budgetKb, blocksKb, frameworkKb, totalKb, overByKb, onDemandKb, htmlKb, cssKb, jsKb, fontKb, imagesKb, co2Mg?, blocks, measuredAt, version } }` |

The body is `{ "uid", "documentId", "locale", "report" }`: the first three as for the preview token, and `report` the body of the frontend's weight route (`{ "data": … }`) in the dynamic mode, as the admin got it. The plugin reads the report, finds the page type and budget of the saved draft and answers both together. The report is shown and never trusted: a publish measures the draft itself, so what is sent here cannot let a page through. A page over its budget is a `200` here: the refusal is the publish's. `blocks` is every block as `{ position, id, kb, onDemandKb }` in the page's order; `onDemandKb` is the script its islands load only once used and is never part of `totalKb`; `version` is the `updatedAt` that was measured. The answer is `private, no-store`. It needs the permission to preview drafts and the permission to read the entry.

| Status | `code`                   | When                                                                                                                       |
| ------ | ------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| 400    | `budgetRequestInvalid`   | The body lacks `uid` or `documentId`, `locale` is not a string, or `report` is not a weight report of the dynamic mode     |
| 400    | `budgetTypeInvalid`      | The type is not measured: `budgets.contentTypes` does not list it, or it is not site-scoped, editorial with a dynamic zone |
| 403    | `previewForbidden`       | The role lacks the preview permission, or may not read the entry                                                           |
| 404    | `editorialEntryNotFound` | No such entry                                                                                                              |

## Redirects

A page type made with `withPageSettings` ([docs/guide/pages.md](guide/pages.md)) keeps its
visitor-facing addresses. When a transition publishes a page whose `slug` differs from the live
one (the `published → published` republish is where it happens), the plugin writes a
`plugin::micelio.redirect` from `/<old slug>` to `/<new slug>` in the same transaction as the
publish: both stand or neither does. A draft's slug changes no address, a page that was not live
has none to keep, and a page that returns to an address it left loses the redirect from it. A
redirect that led to the old address is pointed at the new one, so a visitor never follows a
chain.

`GET /api/micelio/redirects?site=<slug>` is a content API route for the site's frontend. It
needs an API token with `plugin::micelio.redirects.find` and names its site as every content API
route does ([Which site a request is for](#which-site-a-request-is-for)).

```json
{ "data": [{ "from": "/open-source-explained", "to": "/open-source", "locale": "en" }] }
```

The list is sorted by `from`. The answer carries a strong `ETag` and
`Cache-Control: public, max-age=60`. A request whose `If-None-Match` names the tag, or is `*`,
gets `304` with no body. An unknown `site` is the problem detail `unknownSite`. `locale` is the
locale of the page, or `null`; the paths are the slugs without a locale prefix. The frontend
answers the redirects (bogd3v/micelio#733).

A redirect's `from` and `to` are paths of the site: they start with one `/`, never `//`, and
hold no scheme, backslash, space or control character. Any write that breaks it (`create`, `update`
and the Content Manager's duplicate) is refused with `400` and the detail code `redirectInvalid`, and the list
never serves a row that fails it, so a redirect cannot lead a visitor off the site.

The redirects are listed and removed with the Content Manager's own routes for the type, which
the role's permissions on `plugin::micelio.redirect` guard; the builder's drawer uses them. The
type travels with the site archive from format `1.2`
([Redirects](export-format.md#redirects)).

An admin API route lists the page types of a site for the drawer:

| Method | Path                         | Answers                                                |
| ------ | ---------------------------- | ------------------------------------------------------ |
| `GET`  | `/micelio/budget/page-types` | `{ "data": [{ "id": "landing", "budgetKb": 60 }, …] }` |

`?site=<slug>` names the site whose own budgets apply. The list is every page type the budgets
name, custom ones included, with the budget a page of that type is held to
([docs/operate/budgets.md](operate/budgets.md)). It is `private, no-store` and needs an admin
user.

## Saving over a version

The Content Manager's `PUT /content-manager/collection-types/<uid>/<documentId>` has no version
check of its own. A request that sends `X-Micelio-Expected-Version: <updatedAt>`, the `updatedAt`
of the draft it read, is saved only when the draft still has that `updatedAt`; otherwise it answers
`400` with Strapi's `ValidationError` and `error.details.code` `versionConflict`, and writes
nothing. The check and the write run in one turn per document, so two saves that cross are
decided: the second is refused. A value that is not a date is refused with a `ValidationError`.
A request without the header saves as before. The turns are kept in the Strapi process; with
several processes on one database the window is a database round trip.

The header is not one of the request headers that Strapi's default CORS list allows
(`Content-Type`, `Authorization`, `Origin`, `Accept`). The admin is served by Strapi itself and
calls it from the same origin, so nothing changes there; a host that serves the admin from another
origin must add `X-Micelio-Expected-Version` to `headers` in the `strapi::cors` middleware, or the
preflight of every builder save is refused.

## Page templates

Admin API routes, for the Save as template dialog and the New page gallery
([the guide](guide/templates.md)). A template is stored in `plugin::micelio.page-template`, one
row per template, owned by a site and available to it (`scope: site`) or to every site
(`scope: cms`); the type is hidden from the Content Manager, is never exported in a site archive and
has no content API route. `site=<slug>` names the site in every route but export.

- `GET /micelio/templates/sites?uid=<type>`: `{ "data": [{ slug, name, isDefault }] }`, for the
  gallery's site select.
- `GET /micelio/templates?site=<slug>&uid=<type>`: the templates the site may start a page from,
  its own and the CMS-wide ones, by name, as `{ id, name, description, pageTypes, scope, origin,
version, kb, site, blocks, thumbnail }`. Both need the permission to create `<type>` in the
  Content Manager.
- `POST /micelio/templates/<id>/pages` with `{ uid, site, title?, locale? }`: creates a draft page
  of `<uid>` that copies the template and answers `201` with `{ uid, documentId, locale }`. It
  records `templateId`, `templateVersion` and the sample texts, and goes through the same checks
  as any save of that site (`blockNotAllowed`). It needs the same permission as the two above, and
  the grant must cover the fields the page writes (the zone, `title`, `slug` and `pageType`): what
  the Content Manager would strip for the role is refused with `templatesForbidden`, not dropped.
  The create grant is checked against the page's `locale` (the default locale when the body names
  none), so a role limited to some locales is refused `templatesForbidden` in another, before
  anything is written. It answers `templateNotFound` for a template the site may not use.
- `POST /micelio/templates/inspect?site=<slug>`: the checks of a template, run and never refused:
  the body of the next route, without `name` if the dialog has none yet, answers the page's
  blocks, their weight in kB and each check as `{ id, ok, detail }`. It answers only what the role
  may read: the page's `title` is the first of `title`, `name` and `slug` it may read, or the
  `documentId` when it may read none, and its `pageType` is `standard` when it may not read that
  field. Saving takes the page's type by the same rule when `pageTypes` is empty, and the history
  names the page by that title.
- `POST /micelio/templates?site=<slug>` with `{ uid, documentId, locale?, name, description?,
pageTypes?, scope, blocks? }`, `blocks` being `[{ content: "sample" | "clear", fixed }]` for the
  blocks of the catalogue the saved draft holds, in order: stores the template at version 1 and
  answers `201` with it.
- `GET /micelio/templates/<id>/export`: the JSON document of the template.
- `GET /micelio/templates/manage?site=<slug>`: every template of the site, retired ones included,
  each with `retired`, `usage` (`{ count, pages }`: the pages still linked to it, with their type,
  `documentId`, title, the version they started from and `draft` or `published`) and `history`
  (`{ version, at, by, cause, source?, changes }`, newest first). The pages of a page type the
  caller may not read in the Content Manager are left out of `usage.pages` and of `usage.count`.
  `GET /micelio/templates/sites` without `uid` lists the sites for it.
- `GET /micelio/templates/<id>`: the template as the builder edits it, with the `data` of each
  block. `PUT /micelio/templates/<id>` with `{ expectedVersion, blocks }`, `blocks` being
  `[{ block, content, fixed, data }]`, stores them as the next version and records what changed in
  its history (`added`, `removed`, `fixed`, `unfixed`, `option`); the same blocks change nothing.
  Another `expectedVersion` is `templateVersionConflict` (409).
- `POST /micelio/templates/<id>/retire` with `{ retired }` hides the template from the gallery and
  from new pages (`templateRetired`, 409); pages made from it are untouched.
  `POST /micelio/templates/<id>/duplicate?site=<slug>` stores a copy at version 1 as
  `<name> (copy)`. A template with `origin: theme` is read-only (`templateReadOnly`, 409): edit
  and retire refuse it, duplicate does not.
- `GET /micelio/templates/offer?uid=&documentId=&locale=`: what the Template tab shows for a page:
  `{ isLinked, template, version, startedAt, changes, fixed }`. It needs the permission to read the
  page. `POST /micelio/templates/apply` with `{ uid, documentId, locale? }` applies the structure
  changes: it adds the blocks the page lacks, after the block that precedes them in the template,
  changes an option only where the page still holds the old value, follows the fixed marks and
  never removes a block or touches a text. It needs the permission to update the page's blocks.
  `POST /micelio/templates/switch` with the same body and `{ to, dryRun }` (a dry run unless
  `dryRun` is `false`) answers `{ plan: { keeps, adds, drops }, offer }`: the page's blocks the new
  template has keep their content, the others arrive with sample text, the rest are dropped.
  `POST /micelio/templates/detach` clears `templateId`, `templateVersion` and the fixed marks, and
  needs `plugin::micelio.templates.manage` and the permission to update the page.
- `POST /micelio/templates/import?site=<slug>[&scope=site|cms]` with that document: stores it as
  the same template and answers `201`.

Inspecting, saving, exporting, importing, listing for the manage page, editing, retiring,
duplicating and detaching need `plugin::micelio.templates.manage`; inspecting
and saving also need the permission to read the page's type in the Content Manager, and to read
each dynamic zone of the page that holds a block of the catalogue, as the Content Manager checks a
field: a grant whose `fields` leave the zone out is refused with `templatesForbidden`. A page of
another site is `templateNotFound` before that. A refusal is a problem detail with one of these
codes:

- `templateInvalid` (400) with `field`: a malformed body or document, an unknown page type or an
  `origin` other than `site`.
- `blockOptionInvalid` (400): an option the catalogue does not offer, as for a block setting.
- `templateOverBudget` (400) with `pageType`, `budgetKb` and `kb`: the structure alone weighs more
  than the budget of the page type.
- `templateBlockNotAllowed` (400) with `site`, `block` and `reason`: a block is disabled, or not
  allowed on the page type, on that site. With `scope: cms` every site is checked and `site` names
  the first that refuses (by slug).
- `templateNameTaken` (409): the site has a template of that name, compared without case.
- `templateNotFound` (404) and `templatesForbidden` (403).
- `templateVersionConflict`, `templateRetired` and `templateReadOnly` (409), above.
- `templateBlockFixed` (400) with `block` and `reason` (`removed` or `moved`): a save of a page
  removes a block its template fixed, or reorders the fixed blocks. A fixed block is the stored
  row (its component and `id`): a new block of the same type, or a block sent without its `id`,
  is not it, and a save that shifts the occurrence of a fixed block moves its mark with it. The
  plugin's own writes (apply, switch, detach, an import) are not checked; naming `templateFixed`
  in a request lifts nothing, and the attribute is not writable from a route.

The exported document is `{ format: 1, name, description, pageTypes, scope, origin, version,
blocks }`; each block is `{ block, component, content, fixed, data }`, `data` holding the
options and settings, and the text when `content` is `sample`. The `currency` of a plan is a
setting, not a text: it is kept as stored with `sample` and with `clear`, and `sampleTextPresent`
never counts it. A change of the document's shape raises `format`.

## Block catalogue

Admin API routes, for the admin panel and its builder. The catalogue itself is the core's and read
only; what a site manages on top of it is stored in `plugin::micelio.block-setting`, one row per
site and block, and is written only by the routes below (the type is hidden from the Content
Manager and has no content API route).

| Method   | Path                                                | Needs                           | Answers                                             |
| -------- | --------------------------------------------------- | ------------------------------- | --------------------------------------------------- |
| `GET`    | `/micelio/blocks`                                   | any admin user                  | The catalogue, unmerged                             |
| `GET`    | `/micelio/blocks?site=<slug>`                       | any admin user                  | The catalogue as the site sees it (the merged view) |
| `GET`    | `/micelio/block-settings/sites`                     | `plugin::micelio.blocks.read`   | `{ "data": [{ slug, name, isDefault }] }`           |
| `GET`    | `/micelio/block-settings?site=<slug>`               | `plugin::micelio.blocks.read`   | The Block catalogue page's view of the site         |
| `GET`    | `/micelio/block-settings/<block>/usage?site=<slug>` | `plugin::micelio.blocks.read`   | The pages with the block that you may read          |
| `PUT`    | `/micelio/block-settings/<block>?site=<slug>`       | `plugin::micelio.blocks.manage` | Stores the site's settings of the block             |
| `DELETE` | `/micelio/block-settings/<block>?site=<slug>`       | `plugin::micelio.blocks.manage` | Removes them: `204`, the core's defaults again      |

The usage route lists a page only when the caller may read it in the Content Manager (its type,
its locale and the conditions of the caller's role), so a role with `blocks.read` alone gets an
empty list. A page's `title` is the first of its `title`, `name` and `slug` fields that the role
may read; when it may read none, the title is the page's `documentId`. The `used` count of the view does not depend on the caller.

`GET /micelio/blocks` answers `{ "data": [{ id, group, category, synonyms?, component, schema,
options, cost, static, module? }] }`:
one entry per block of the catalogue, in its order. `group` is `section` (a page's), `article` or `both` (`prose`, `gallery`, `code`, `table`, `callout`, `steps`, `tabs`, `toc`, `comparison` and `changelog`, allowed in a page and in an article). `options` is keyed by `variant` and the names of the vocabulary; a `variant` stored under another name says it in `storedAs` (`kind` of `callout`). `category` is where the builder's palette lists the block (`structure`, `writing`, `media`, `data`, `conversion` or `people`) and `synonyms` the other words its search matches ([`docs/blocks.md`](blocks.md#categories)). `schema` is the block's JSON Schema, the one
under `$defs` in `contract/blocks.schema.json`; [`docs/blocks.md`](blocks.md) describes the fields
and the reference of every block.

### The merged view

`GET /micelio/blocks?site=<slug>` is what the palette of the builder reads. It answers the same
entries for the blocks the site has not disabled, so a disabled block is not in it, with three
changes:

- `options` is keyed by the name that stores each one (`kind`, not `variant`, for `callout`), and each
  entry is `{ values, default, coreDefault }`: `default` is what a new block of
  this site starts with (the site's choice, else the core's) and `coreDefault` the contract's;
- `label` holds the site's label of the block in the palette by locale (`en`, `es`), `{}` when it
  set none;
- `pageTypes` lists the page types the block may be inserted in: the site's choice, else every
  page type the site knows (the keys of `budgets.pageTypes`, and the site's own under
  `budgets.sites`);
- `offered` is `true` for a block the site's editors may insert. A block with a `module` (a key of
  `site.modules`, such as `newsletter`) whose module the site has off stays in the answer with
  `offered: false`, `reason: "moduleOff"`, the `module` and an empty `pageTypes`, so a client can say
  why it is missing; the palette leaves it out. The same block is `offered: true` on a site that has
  the module on (the view is keyed by site). A module is off when the site's `modules` component
  holds `false` for it.

An unknown `site` answers `unknownSite`. The answer is `Cache-Control: private, no-store`, since a
role change or a toggle must show at once. The plugin applies no default itself: a block saved
without an option keeps what the content API stores for it (the contract's default), so the palette
is what makes a new block start with the site's.

### The settings

`PUT` takes any of these fields and leaves the others as they are (a body with another key is
refused):

| Field              | Value                                                                            |
| ------------------ | -------------------------------------------------------------------------------- |
| `enabled`          | `false` hides the block from the merged view and refuses it at save              |
| `allowedPageTypes` | A list of the site's page types, or `null` for the core's default (every one)    |
| `defaultOptions`   | The value a new block starts with, by option name; `null` or `{}` for the core's |
| `labels`           | `{ "en": "…", "es": "…" }`, at most 60 characters each; an empty text removes it |

A default must be a value the block offers (`columns: 6` is refused for `feature-grid`, `2` is
accepted): the answer is `400` `blockOptionInvalid` with the block, the option and the values it
allows, and nothing is stored. The same check guards every write to the type, not only the route.
A block that is not in the catalogue, a page type the site does not have, a label of another locale
or over the limit, and a second setting for the same block answer `400` `blockSettingInvalid` with
the `field`.

The reading routes answer `403` `blocksForbidden` without their permission, the writing ones
without `plugin::micelio.blocks.manage`. Both are registered at boot, so a role can be given them
in Settings → Roles; the super admin has them at once. Both are global, as Strapi's roles are
(ADR-0017, trade-offs): a role holding `.read` reads the settings of every site and one holding
`.manage` changes the settings of every site, so neither is limited to one site. `.manage` changes
what every editor of a site may insert, so give it to whoever owns the catalogues, not to every
editor.

### What a disabled block does

A disabled block, one outside the page types a site allows, or one whose module the site has off cannot be **added** to a page. Every
path that writes content is checked, because they all go through the document service: the content
API, the Content Manager, other plugins, the Content Manager's duplicate and the import of a site
archive. The save is refused with `blockNotAllowed` (below) and writes nothing; the dry run of an
import refuses the archive before any write.

Only an addition is refused. A page that already uses the block can still be saved, edited and
reordered, and keeps rendering: the check compares the save with the stored draft, and a block the
draft already holds is not an addition. A second block of a kind the draft holds once is. A
duplicate carries every attribute of its source that the request does not replace, so it is checked
in full: the source's draft with the request laid over it, whether or not the request names blocks.
A block whose `module` the site has off (`moduleOff`) follows the same rule: a page that already
holds it keeps saving and rendering, and only adding another is refused. A page moved to another site (a `site` the page does not have) is new there, so all of its blocks
are checked against that site's settings. Moving a page to another page type is not checked: only
the blocks a save adds are. The page type is the page's `pageType` when the budgets list it, else
`standard` (`docs/operate/budgets.md`), after the save.

## Icons

`GET /micelio/icons` is an admin API route, for the icon picker of the admin ([docs/guide/icons.md](guide/icons.md)) and for any tool that shows the catalogue. It needs any admin user. It answers the sprite entries a site resolves: for each name of the pinned set the glyph its active theme redraws, else the core's drawing (ADR-0021, section 5). No theme redraws a glyph in step 1, so every entry is the core's (`source: "core"`).

| Query      | Meaning                                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `site`     | The slug of a site; an unknown one answers `404` with the code `unknownSite`. Without it the entries are the core's own.             |
| `q`        | Words to find: every word must be in the name, a label (English or Spanish), the category (either language) or an alias. Best first. |
| `name`     | One name, or an alias, resolved: the entry a stored value shows.                                                                     |
| `category` | One category, by its English name.                                                                                                   |
| `locale`   | `es` for the Spanish labels, else `en`. The search matches both languages; a name with no Spanish label answers its English one.     |
| `limit`    | At most this many entries: 120 by default, 500 at most.                                                                              |
| `offset`   | Matches to skip.                                                                                                                     |

```json
{
  "data": {
    "set": "tabler",
    "version": "3.51.0",
    "total": 5233,
    "count": 1,
    "categories": [{ "name": "Design", "label": "Diseño" }],
    "entries": [
      {
        "name": "bolt",
        "label": "Rayo",
        "category": "Design",
        "aliases": ["lightning", "flash"],
        "filled": true,
        "source": "core",
        "glyph": "<svg …>…</svg>"
      }
    ]
  }
}
```

`total` is every name of the catalogue and `count` the names the query matches, whatever `limit` is. `glyph` is the normalised SVG of [`@micelio/icons`](icons.md#a-glyph), drawn with `currentColor`. The answer is `Cache-Control: private, no-store`.

## Entries of a site

`GET /micelio/entries` is an admin API route, for the relation select and the link field of the builder's block panel ([docs/guide/builder.md](guide/builder.md#the-selected-block)). It answers the entries of one site-scoped content type that belong to one site, 20 a page, ordered by the type's main field. It reads through the document service with an explicit filter on `site`: the Content Manager's own relation route (`GET /content-manager/relations/:model/:targetField`) reads the database directly, and no site filter reaches it, so the builder never uses it to list entries.

| Query    | Meaning                                                                                                                        |
| -------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `uid`    | A site-scoped content type (made with `withSiteScope`), such as `plugin::micelio.category`. Required, unless `pages` is given. |
| `pages`  | `true`, instead of `uid`: the pages of the site (below).                                                                       |
| `site`   | Required. The `documentId` of the site. An unknown one lists nothing.                                                          |
| `locale` | The locale to list, read only when the type is localized; the default locale without it.                                       |
| `q`      | Text the main field contains, in any case.                                                                                     |
| `page`   | The page, a whole number from 1; 1 by default.                                                                                 |

```json
{
  "data": [{ "documentId": "lhpjvthsrot3q1sanve8qdly", "label": "News", "status": null }],
  "meta": {
    "mainField": "name",
    "pagination": { "page": 1, "pageSize": 20, "pageCount": 1, "total": 1 }
  }
}
```

`label` is the main field (the `mainField` of the type's Content Manager configuration, when it is a text field), else the `documentId`; `meta.mainField` names it, so a client that reads an entry elsewhere labels it the same way. For a type with draft and publish the entries are its drafts, and `status` is `draft` (never published), `published` or `modified` (the draft was saved after the publish), as the Content Manager tells them; a type without draft and publish answers `null`. The answer is `Cache-Control: private, no-store`.

| Status | Code                    | When                                                                                                                      |
| ------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 400    | `entriesRequestInvalid` | `site`, or both or neither of `uid` and `pages=true`, a parameter is given twice, or `page` is not a whole number from 1. |
| 400    | `entriesTypeInvalid`    | `uid` is not a site-scoped content type.                                                                                  |
| 403    | `entriesForbidden`      | The caller may not read `uid` in the Content Manager (`plugin::content-manager.explorer.read`).                           |

Each refusal is a problem detail (`application/problem+json`).

With `pages=true` instead of `uid` the route answers the pages of the site and locale, for the **Page** choice of a link's address: the entries of every page type (a site-scoped type made with `withPageSettings`) that the caller may read in the Content Manager, a type it may not read left out (a caller who may read none gets an empty list), and only the entries with a slug. They are ordered by path, 20 a page across the types: each type's pages in the database's order (its collation, so PostgreSQL's may put `/a-c` between `/ab` and `/ad`), the types merged, so every page of the answer goes on where the previous one ended, and `q` matches the main field or the slug. Each has the `uid` of its type and its `path`, `/` and its slug: what a link to it stores in its `url`, and the address the `linkToDraft` warning of a transition matches. `meta` has the `pagination` alone, since each type has its own main field.

```json
{
  "data": [
    {
      "uid": "api::page.page",
      "documentId": "x2k9tq0d4v1mz8b7c6n5l3hp",
      "path": "/get-started",
      "label": "Get started",
      "status": "published"
    }
  ],
  "meta": { "pagination": { "page": 1, "pageSize": 20, "pageCount": 1, "total": 1 } }
}
```

## Status

Admin API routes, behind the status page of the admin ([docs/operate/status-page.md](operate/status-page.md)). It needs the admin permission `plugin::micelio.status.read` (Settings → Roles → Plugins → Micelio); the super admin has it.

| Method | Path                         | Answers                                                                                     |
| ------ | ---------------------------- | ------------------------------------------------------------------------------------------- |
| `GET`  | `/micelio/status`            | `{ "data": { plugin, sites, frontends, hostCheck, blocks, siblings, contracts, plugins } }` |
| `POST` | `/micelio/status/host-check` | `{ "data": HostCheckReport }`                                                               |

- `plugin`: `version` (the package's) and `coreLine` (`micelio` in its `package.json`).
- `sites`: `documentId`, `name` (in the default locale when the site has it), `slug`, `hosts`, `isDefault` and `origin`, the origin of the site's `url` or `null`. The default site comes first.
- `frontends`: one per distinct `origin`, with the `sites` (slugs) behind it, `health` and `version`. The route asks each one for `GET <origin>/_health` on every call, at most two seconds each: `reachable` with the `version` of its answer when it gave one, `unavailable` when it answered outside `2xx` or not at all. `unavailable` is not an error: a frontend may not serve the endpoint yet.
- `hostCheck`: the latest run of the host check (`HostCheckReport`, [docs/operate/host-check.md](operate/host-check.md)), `null` if it has not run since the boot. `GET` does not run it again.
- `blocks`: `count`, the number of blocks in the catalogue.
- `siblings`: the `@micelio/*` plugins the host enabled next to the core, by package `name`, each with its `version` and the ids of what it registered: `adminPages`, `siteSections`, `statusChecks` and `exportSections` (empty lists for a plugin that registered nothing). A registration belongs to the plugin its `permission` (`plugin::<plugin>.<action>`) names. Only the ids whose `permission` the caller holds are listed, and `hidden` is `true` when at least one was left out (`false` for a plugin that registered nothing). Nothing is requested: it reads Strapi's list of enabled plugins (`enabledPlugins`, dependency plugins included, with the version of each) and the extension registry; no file is read.
- `contracts`: what this core exposes, read from the code that defines it: `blocks` (the number of blocks in the catalogue), `editorialStates`, `hooks` (the hook names) and `extensionPoints` (the four `register…` methods of the `extensions` service).
- `plugins`: by plugin `id`, the latest checks of each sibling plugin that registered some (`registerStatusChecks`, [extension points](plugins/extension-points.md)) and whose `permission` the caller has: `label`, `ranAt` (ISO 8601, `null` until the checks first run) and `checks`, each a `Check` with the `site` (`documentId`) it ran for. `GET` never runs them.

`POST /micelio/status/host-check` runs the host check again and the checks of sibling plugins for every site, keeps their results as the latest (what `GET` answers afterwards) and answers the host check's report. The checks also run every day (`statusRefreshRule`, README). It takes no body. It runs the check as `micelio doctor` reports it: a failed required check is in the report, and nothing is logged or stopped. A request made while a run is in progress gets that run's report instead of starting another.

The shape is `StatusReport` in `server/src/types/status.ts`. On both routes, a role without the permission gets `403` with the `code` `statusForbidden`, as `application/problem+json`; a request without an admin token gets Strapi's `401`.

## Themes

Admin API routes behind the Themes page and the theme preview ([docs/operate/themes-page.md](operate/themes-page.md)). They need the admin permission `plugin::micelio.themes.manage` (Settings → Roles → Plugins → Micelio); Strapi gives it to the super admin only. The five `POST` routes need it in an admin session: an admin API token that has it reads with `GET` and changes nothing.

| Method | Path                                   | Answers                                                                                                                            |
| ------ | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/micelio/themes`                      | `?site=<slug>` (the default site without it): `{ "data": ThemesAnswer }`, `private, no-store`                                      |
| `GET`  | `/micelio/themes/contents`             | `?site=<slug>&id=<id>&version=<version>`: what one theme ships, `{ "data": ThemeContentsAnswer }`, `private, no-store`             |
| `POST` | `/micelio/themes/activate`             | Body `{ site?, id, version? }`: writes the site's theme pin. `{ "data": { site, before, after } }`                                 |
| `POST` | `/micelio/themes/revert`               | Body `{ site? }`: writes back the pin the last activation replaced. The same answer                                                |
| `POST` | `/micelio/themes/add`                  | Body `{ site?, id, version }`: adds a theme to the site's installed list. `{ "data": { site, pin, installed } }`                   |
| `POST` | `/micelio/themes/remove`               | The same body: takes the theme off the list. The same answer                                                                       |
| `POST` | `/micelio/themes/install-and-activate` | The same body: adds the theme, and activates it once the frontend reports it installed. `{ "data": { site, theme, isActivated } }` |

- `GET` asks the site's frontend for `GET <origin>/api/theme/status` and `GET <origin>/api/theme/catalogue` (bogd3v/micelio#403 and #993) on every call, at most two seconds each, and answers them as `status` and `catalogue`; each is `null` when the frontend did not answer it, answered outside `2xx` or answered another shape, and the route still answers `200`. The catalogue's optional fields of bogd3v/micelio#1018 (an installed theme's `name`, `modes` and `layout`, a report's `checks` and `accessibility`) and of bogd3v/micelio#1207 (an installed theme's `slots`, a report's `declarativeSlots` and `packageBytes`) are passed on when the frontend answers them, and left out when it answers none or one of another shape. It also answers `sites` (slug, name, isDefault; the default first), `site` (with the `origin` of its `url`), `pin` (`themeId`, `themeVersion`, `themeDigest` of the site's `theme` component, `null` when empty), `installed` (below), `revert` (below) and `pages`: the newest draft of each page type (`pageType`, `standard` when it has none) of the site's types made with `withPageSettings`, one entry per page type, newest first (`uid`, `documentId`, `locale`, `title`, `pageType`), which the theme preview opens. The browser never calls the frontend.
- `staticTheme` is the theme of a static or landing site, which has no server to answer a status: `{ id, version, packageDigest }` of the `theme` in `<origin>/_micelio.json`, the file a static build of `micelio` publishes (bogd3v/micelio#315), with `version: null` for a theme that has none. The file is asked for only when the frontend gives no status, after the two reads above and with two seconds of its own, so `GET` may take four. It is read as untrusted: `staticTheme` is `null` when there is no such file, for an answer outside `2xx`, over 64 KB or of another shape, and always when the frontend answers its status. A redirect is followed, as in the other two reads. On such a site `activate` and `install-and-activate` answer `502` `themesFrontendUnavailable`, as with a frontend that is down; so does `revert` when there is an activation to revert, and `409` `themeRevertUnavailable` when there is none. `remove` works.
- `status.available.registry` is what the frontend says it installs from the registry: `install`, whether it installs a data-only theme it does not hold, and `tiers`, the tiers it installs. It is left out when the frontend does not say or answers another shape, which the Themes page takes as a frontend that installs every tier.
- `GET /micelio/themes/contents` is what one theme ships, for a site (the default one without `site`). `id` and `version` are required, in the grammar of the pin. It reads `GET <origin>/api/theme/catalogue` and, for an installed theme alone, `GET <origin>/api/theme/contents?id=&version=` (bogd3v/micelio#1208), at most two seconds each. It reads no status and writes nothing. It answers one of:
  - `{ source: "installed", theme, report, contents }` for a theme of one of the frontend's stores (the first the catalogue lists at that version, the built-in one first): `theme` is its entry in `catalogue.installed`, with `slots` (`{ slot, form, files: [{ file, bytes }] }`, `form` being `drawing`, `set`, `css`, `component` or `default`); `report` is the admission report the entry names; `contents` is `{ drawings: [{ slot, file, image }], fonts, languages }`, or `null` when the frontend did not answer the contents, answered outside `2xx` or answered another shape. `image` is passed on only when it is `data:image/svg+xml;base64,` followed by base64, and is left out otherwise; the plugin never decodes it.
  - `{ source: "registry", theme, report }` for a theme no store holds and the registry's index lists: `theme` is the version of the index with the theme's `id`, and `report` is its admission report, whose `declarativeSlots` (`{ slot, file, bytes }`) and `packageBytes` say what the package fills and weighs, as declared by the registry. It has no drawing, structure, modes, fonts or languages, because a report has none, and no `contents` key.
  - `report` is `null` when the theme names none or the frontend did not read it: it reads the reports of each installed version and of the newest `published` version of each theme, at most 50, so an older version of the registry has none.
  - Its refusals are `400` `themeRequestInvalid` (`id` or `version` missing or outside the grammar, or `site` given twice), `403` `themesForbidden`, `404` `themeSiteNotFound`, `404` `themeUnknown` (no store holds the theme and the index does not list it, or the frontend has not read the index) and `502` `themesFrontendUnavailable` (the catalogue did not answer, or the site has no `url`). A built-in theme whose `theme.json` has no `version` cannot be asked for.
- `activate` reads the frontend's status and catalogue first. A theme of `status.available.builtIn` at the `version` asked, or with none, is pinned by `themeId` alone; a data-only theme of the deployment store or of the registry, at `version`, is pinned with `themeId`, `themeVersion` and `themeDigest`, the package digest the catalogue lists, and the frontend installs it at runtime (ADR-0009 of `micelio`, sections 3 and 5). The other fields of the `theme` component (`defaultMode`, `accentOverrides`, `displayFont`) are kept. A code theme that is not built in is refused with `409` `themeRebuildRequired` (ADR-0009, section 4); a theme the frontend neither holds nor lists at that version, or a version the registry says does not run on this core, with `404` `themeUnknown`.
- `revert` writes back `pinBefore` of the site's newest activation, while the site still holds the pin that activation wrote and that activation was not itself a revert, and while the frontend still holds that theme (built in, or its `active` or `lastGood` package). Otherwise `409` `themeRevertUnavailable`. `GET` answers the same as `revert: { pin, isInstalled }`, or `null` when there is nothing to revert.
- A site's installed list is `installed` of its `theme` component: at most 8 pins (`themeId`, `themeVersion`, `themeDigest`, all required) of data-only themes of the registry that its frontend installs and keeps without activating them (ADR-0009 of `micelio`, amendment of 2026-12-01). `GET` answers it as `installed`: `{ pin, state, reason, retryable }` per pin, joined with `status.pins` (bogd3v/micelio#1033). `state` is `installed`, `installing` or `failed` as the frontend reports it, with its one-line `reason` or `null`, and `retryable`, whether the frontend tries again on its own. It is `unknown` when the frontend does not answer, has not read the list since the pin was added, or is older than bogd3v/micelio#1033 and reports no `pins`: the list alone never means installed.
- `add` and `remove` change only the list and do not need the frontend: it reads the list with the site settings. `add` takes the digest from the registry's index in the frontend's catalogue; the CMS keeps the last one each site's frontend answered (in Strapi's store), and checks against it while the frontend is down. Adding a theme that is on the list answers the list and writes nothing.
- `install-and-activate` adds the theme when the list lacks it and writes the site's pin only if the status it has just read reports the theme `installed`; `isActivated` says so, and `theme` is the pin with its state. Nothing waits in the background: a caller reads `GET` until the theme is `installed` and sends the request again. It needs the frontend, as `activate` does.
- The refusals of the list, each of which writes nothing: `409` `themeRebuildRequired` (a code theme), `404` `themeUnknown` (a version the index does not hold as `published`, such as a yanked one, or that does not run on this core), `409` `themeBuiltIn` (built into the frontend's image at that version, which needs no entry), `409` `themeListFull` (a ninth pin), `502` `themeIndexUnavailable` (the site's frontend never answered an index, so nothing can be checked), `404` `themeNotListed` (to remove), `409` `themeActive` (the site's active theme is not removed) and `409` `themePrevious` (nor the one a revert goes back to).
- One rule says who changes the theme of a site, its pin (`themeId`, `themeVersion`, `themeDigest`) and its installed list alike, on these routes and on the fields, whatever writes the site: in a request, only an admin session with `plugin::micelio.themes.manage`. Any other save through the Content Manager that would (an edit, a new site with a pin or installed themes, or a copy of one) is refused with `403`, `error.details.code` `themesForbidden`, in Strapi's own error format, and stores nothing. An API token never changes either: a content API token gets `401` on these routes and the content API has no route that writes a site; an admin API token, which has its owner's permissions, gets `403` `themesForbidden`. A write outside a request (a boot step of the host, `micelio import`) is the system's and is not checked.
- The other fields of `theme` (`defaultMode`, `displayFont`, `accentOverrides`) need only the permission to edit the site. A pin equal to the stored one is no change, and a `theme` saved without a field of the pin by a caller who may not change the theme keeps the stored one. An import by such a caller keeps the pin and the list the target's site has ([docs/operate/transfer-page.md](operate/transfer-page.md)).
- A change of the list made in the Content Manager with the permission keeps the rules above: `400`, with the same codes in `error.details.code`, and `themeRequestInvalid` for a theme written twice. A `theme` saved without `installed` keeps the list.
- Each activation and revert writes a row of `plugin::micelio.theme-activation` (`action`, `pinBefore`, `pinAfter`, `adminUserId`, the site and `createdAt`) and one `info` line of the log. Each pin added to or removed from the list, by any of the ways above, writes one too, with `action` `add` (an empty `pinBefore`) or `remove` (an empty `pinAfter`); `adminUserId` is `null` for a change made outside a request, such as `micelio import`. Neither waits for the frontend: the page reads `GET` until `status.active` is the theme asked for, or `status.error` says why not.
- `activate` and `revert` are rate limited: 5 requests a minute per admin user, over the two routes together; `add`, `remove` and `install-and-activate` have a count of their own, 10 a minute. Above it the answer is `429` `themeChangeLimited` with `Retry-After` (seconds), and nothing is read or written.
- Errors are problem details: `400` `themeRequestInvalid` (an `id` outside the grammar of `themeId`, a `version` that is not an exact SemVer version, a `site` that is not a string), `404` `themeSiteNotFound`, `502` `themesFrontendUnavailable` when the frontend did not answer its status (nothing is written; `GET /micelio/themes/contents`, above, answers it for the catalogue instead), and `403` `themesForbidden` without the permission or, on the `POST` routes, outside an admin session. A request without an admin token gets Strapi's `401`.

The shapes are in `server/src/types/themes.ts`.

## Export, import and About

Admin API routes behind the Export and import page ([docs/operate/transfer-page.md](operate/transfer-page.md)) and the About page ([docs/operate/about-page.md](operate/about-page.md)). The transfer routes need the admin permission `plugin::micelio.transfer`; an export that holds personal data also needs `plugin::micelio.transfer.personal` and, for each section of a sibling plugin it names, the permission that section registered. The About routes are open to every admin user.

| Method | Path                               | Answers                                                                                                                                                        |
| ------ | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/micelio/transfers/sites`         | `{ "data": [{ slug, name, isDefault }] }`                                                                                                                      |
| `GET`  | `/micelio/transfers/options`       | `?site=<slug>`: the counts of a default export and the personal sections the caller may add                                                                    |
| `GET`  | `/micelio/transfers`               | `?site=<slug>&kind=export\|import`: the history, newest first, at most 50 rows                                                                                 |
| `POST` | `/micelio/exports`                 | `202` with the queued record. Body: `{ site, scope?, personal?, include? }`                                                                                    |
| `GET`  | `/micelio/exports/:token/download` | The archive, as `application/gzip`, for 24 hours, to the user who made it (the record's `downloadToken`); `404` for anyone else; `410` `transferExpired` after |
| `POST` | `/micelio/imports/dry-run`         | Multipart `file`, `site` and `existing`: keeps the archive 24 hours and answers its dry run                                                                    |
| `POST` | `/micelio/imports/:id/dry-run`     | `{ existing }`: the dry run again with another policy                                                                                                          |
| `POST` | `/micelio/imports/:id/apply`       | `{ existing }`: imports the staged archive, only with the policy of its last dry run                                                                           |
| `GET`  | `/micelio/about`                   | `{ "data": AboutReport }`: versions, the last checks and the diagnostics text; no request                                                                      |
| `POST` | `/micelio/about/refresh`           | Checks the frontends now, the feed if the last read is over 24 hours old; at most five a minute per user (`429` `aboutRefreshLimited`)                         |

- `scope` is `{ content, media, settings, drafts }`, each on unless `false`. An archive without a part is still whole: `media: false` leaves out the files and the attributes that point to them, `settings: false` keeps the site's identity and modules, `drafts: false` keeps the documents that have a published version.
- An export runs in the background, one at a time, and a record moves `queued`, `running`, `ready` or `failed`. A restart marks the ones it interrupted `failed`. Past 24 hours the file is removed and the record stays in the history.
- `existing` is `skip`, `update` or `keep-both` (`docs/operate/export.md`). The dry run answers a record whose `details.preview` holds `types` (`inFile`, `create`, `update`, `skip` per export name), `media`, `theme`, and what the import would leave out. `apply` answers the record with `details.report`, the import's report. An apply with a policy other than the last dry run's, or whose stored dry run cannot be read, is refused with `importNotConfirmed`, and one after the file expired with `transferExpired`.
- An import is made with the caller's abilities: a type the user may not publish arrives as drafts, published or scheduled entries included (`asDraft` in the dry run), an existing site keeps its name, hosts and `url`, and an archive over `transferMaxBytes` is refused with `exportArchiveCorrupt`. A user keeps at most three staged uploads (`429` `importQueueFull`), and another user's import answers `404` `transferNotFound`.
- Errors are problem details. A caller without the permission gets `403` `transferForbidden`, or `transferPersonalForbidden`; an archive the import refuses answers with its code (`exportArchiveCorrupt`, `exportLocaleMissing`, …) and `422`, or `404` and `409` for the site codes. An archive whose documents another site holds is staged with `details.conflict` instead of a `preview`: only `keep-both` imports it.

The shapes are in `server/src/types/transfer.ts`, `server/src/types/about.ts` and `ImportPreview` in `server/src/site-export/dry-run.ts`.

## Preview

Three routes carry a draft from the admin to the frontend's iframe without a long-lived credential (ADR-0019, section 3). [docs/operate/preview.md](operate/preview.md) sets it up and says what the frontend does with them. Every answer to a credential is `private, no-store`, and tokens and grants appear in no log, problem detail or message.

| Method | Path                            | Who calls it                                   | Answers                                                                                                                                                                                          |
| ------ | ------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST` | `/micelio/preview/token`        | The admin page, with the admin's token         | `{ "data": { "url", "expiresAt" } }`                                                                                                                                                             |
| `POST` | `/api/micelio/preview/exchange` | The frontend, with its API token               | `{ "data": { "grant", "expiresAt", "adminOrigin", "contentType", "documentId", "locale" } }`; a token with an override adds `overrides`                                                          |
| `GET`  | `/api/micelio/preview/draft`    | The frontend, with its API token and the grant | `{ "data": <the draft>, "meta": { "actor": "admin" \| "system" } }`; a grant bound to a reference adds `measure` and `reusableBlock` to `meta`, an admin grant with an override adds `overrides` |

### Preview token

`POST /micelio/preview/token` is an admin route. It needs the admin permission `plugin::micelio.preview` (Settings → Roles → Plugins → Micelio; the super admin has it) and the permission to read the entry. The body is `{ "uid", "documentId", "locale" }`, and optionally `theme` and `accentOverrides` ([Preview overrides](#preview-overrides)): `uid` is a content type made with `withSiteScope`, and `locale` is a string or `null`, or omitted for the default one.

`url` is `<site.url>/_preview?token=<token>` and `expiresAt` an ISO 8601 date 60 seconds ahead. The token is random and opaque, used once, and bound to the calling admin user, the site, the content type, the `documentId`, the locale of the draft found (the default locale when the request names none; `null` for a type that is not localised) and the admin's origin (the `Origin` header of the request). Only its hash is stored. A user may ask 20 times a minute.

### Preview overrides

A token may also carry what the frame renders with instead of the site's own theme and accents (ADR-0019, amendment of 2026-11-25): the Themes page previews a candidate theme, and the customizer candidate accents, before anything is saved. Two optional fields of the token's body, alone or together:

```json
{
  "uid": "api::page.page",
  "documentId": "…",
  "theme": { "id": "sendero", "version": "2.1.0" },
  "accentOverrides": [
    { "mode": "light", "color": "#1A2B3C" },
    { "mode": "dark", "color": "#FFEEDD" }
  ]
}
```

- `theme` is `{ id, version }`, with the grammar of `themeId` and `themeVersion` of the site's theme component (`server/src/components/site/theme.json`): a lowercase slug and an exact SemVer version. No digest.
- `accentOverrides` is a list of at most 16 `{ mode, color }`, with the grammar of the site's accent override (`server/src/components/site/accent-override.json`): `mode` a lowercase slug, unique in the list, and `color` `#RRGGBB`.

Any other key under them, or a value outside that grammar, is refused with `400` `previewRequestInvalid`, and no token is made. The CMS checks only the grammar: whether the frontend holds the theme, whether the theme has the mode and whether an accent passes contrast are the frontend's to decide. Asking for an override needs what any token needs, the permission `plugin::micelio.preview` and the right to read the entry, and it changes no content and no setting of the site.

The override is stored as given, not hashed, in the token's row of `plugin::micelio.preview-credential` (`theme` and `accentOverrides`), and the exchange copies it to the grant. A token and its grant carry the same override for their whole life; another override is another token. The exchange and the draft read answer it as `overrides: { theme?, accentOverrides? }` (below); a token asked without one answers no `overrides` key at all. A system grant never carries one.

### Grant exchange

`POST /api/micelio/preview/exchange?site=<slug>` takes `{ "token" }` and the frontend's API token. The token must be a full-access one or a custom one that allows `plugin::micelio.preview.exchange`: a read-only token is refused by Strapi with `403`. The `site` parameter works as for every content API route ([Which site a request is for](#which-site-a-request-is-for)).

The plugin marks the token used, checks again that the admin user may read the draft and answers a grant: opaque, valid for 15 minutes, bound like the token and stored hashed. `adminOrigin` is the admin origin bound in the grant: the frontend compares it with its own configured admin origin and refuses the grant on a mismatch (ADR-0019, section 5). An API token may exchange 60 times a minute. When the token carries an override, `data` also holds `overrides`, with the fields it was asked with:

```json
{
  "data": {
    "grant": "…",
    "expiresAt": "…",
    "adminOrigin": "https://admin.example.com",
    "contentType": "api::page.page",
    "documentId": "…",
    "locale": "en",
    "overrides": { "theme": { "id": "sendero", "version": "2.1.0" } }
  }
}
```

### Draft by grant

`GET /api/micelio/preview/draft?site=<slug>&documentId=<id>[&locale=<code>]` takes the frontend's API token (it must allow `plugin::micelio.preview.draft`) and the grant in the header `X-Micelio-Preview-Grant`. It serves the **draft** of the one document the grant names, in Strapi's content API format; `documentId` and `locale` must be the grant's. The only other parameter is `populate`: the route serves one document and nothing a query could use to learn about another, so `fields`, `filters`, `sort`, `pagination` and any other key answer `400` with the code `previewRequestInvalid`, and so does an invalid `populate`. The `populate`:

- may name the attributes of the draft's type and, inside its components and dynamic zones, their attributes, at any depth; `*` is the first level, and cannot be mixed with names. A `populate` of a name that is not an attribute, of a private attribute, of an unknown dynamic zone component, or of a relation to an admin user or to no single type (a polymorphic relation) is refused.
- goes one level through a relation: the `fields` of the related entry and, as its `populate`, the related entry's media attributes with `fields` only (`author: { fields: ['name'], populate: { avatar: { fields: ['url'] } } }`). A relation, a component or a dynamic zone under a relation, `*` under it, and `filters`, `sort`, `pagination`, `count` or `on` are refused. The one exception is the reusable block of a grant bound to a reference (below).
- goes no further than `fields` through a media attribute, so the file's `related` entries are never reached.
- returns a related entry as its **published** version, with the `fields` asked for, never its draft: the grant serves the draft of the one document it names. A related entry that was never published is left out.
- returns only entries of the grant's site: an entry of a site-scoped type that belongs to another site is left out.
- is still within the API token's permissions: a populated relation to a type the token may not `find` is left out, as on any content API route. The token's permissions on other routes are not touched.

The frontend's `populate` of an article (cover, author and its avatar, category, tags, blocks, references, localizations) and of a page is served whole.

`meta.actor` says whose grant it was: `admin` for the grant of an admin user (above, and its `meta` adds the grant's `overrides` next to `actor` when it carries one: `{ "actor": "admin", "overrides": { … } }`, on every read of the grant), `system` for a **system grant**, the credential the plugin mints for itself to measure one draft at publish (ADR-0019, amendment of 2026-10-25). No route mints a system grant, and no response carries one. It is bound to the site, content type, `documentId`, locale and the `updatedAt` of the draft at minting, lives 60 seconds and is used once: the first request that finds it unused claims it, and a second gets `previewRefused`, as does one that finds the draft saved since (another `updatedAt`). It has no admin user, so nothing is checked about one, logging out revokes nothing of it, and the exchange refuses it as a token. A frontend accepts `system` only on the route that measures a draft and refuses it everywhere else.

A system grant may instead be **bound to a reference** (ADR-0019, amendment of 2026-11-23), to measure a published page with a reusable block's draft in its place when the block is published. It is bound to the site, the page's content type, `documentId` and locale, and the reusable block's `documentId` and the `updatedAt` of the block's draft in that locale at minting; the page's own version is not bound. Its draft read answers the page's **published** version in the grant's locale, with every reference to that block resolved to the block's **draft** in that locale (every other related entry stays published), and `meta` names the block and the version it resolved (below). For this grant only, a `populate` that reaches the relation to `plugin::micelio.reusable-block` may name the block's `fields` and its `blocks`, with the rules of a dynamic zone of the page itself (`reusableBlock: { fields: ['name'], populate: { blocks: { on: { 'section.cta': true } } } }`: `on`, components and zones at any depth, one level through a relation of a block, media with `fields` only), so the frontend renders the block from the answer. The weight request that carries such a grant is marked `measure=reference` (`GET /api/preview/<uid>/<documentId>/weight?mode=dynamic&locale=…&measure=reference`), so the frontend knows to send the block's `populate` in its one read; the marker is no credential and names no document or version, and a request for a page's own publish carries none. At the block's level `*`, `site`, `localizations` and every other attribute are refused with `400` `previewRequestInvalid`, and the block's populate is sanitised for the API token's abilities, as the page's is. Every other grant, every other relation and every other route keep the rules above. Its `meta`:

```json
{
  "actor": "system",
  "measure": "reference",
  "reusableBlock": { "documentId": "…", "version": "2026-11-23T09:00:00.000Z" }
}
```

It answers `previewRefused` when the page has no published version in the locale, when that version no longer references the block, when the block's draft was saved since it was minted (checked before the grant is claimed and again after the page is read), when the block belongs to another site, and like any system grant when it is spent or expired or names another page or locale. The `meta` of every other grant stays `{ "actor": "admin" }` (with `overrides` for an admin grant that carries one) or `{ "actor": "system" }`. Like the other system grant it lives 60 seconds, is used once, is minted only by plugin code (`issueSystemGrant` with `reusableBlock`), and is refused by the exchange.

Each use of an `admin` grant checks again that the admin user is active and may read the draft. Logging out of the admin revokes every token and grant of that user at once; losing the right to read a draft revokes the grants of that user and draft at the next exchange or draft request, and giving the right back does not bring them back.

### Errors

Every refusal is `application/problem+json`:

| Status | `code`                  | When                                                                                                                                                                                                                                                                                                                                              |
| ------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `previewRequestInvalid` | The body, the grant header or `documentId` is missing or malformed, or an override is outside its grammar; on the draft route, a query the allowlist above refuses                                                                                                                                                                                |
| 400    | `previewTypeInvalid`    | The type does not belong to a site                                                                                                                                                                                                                                                                                                                |
| 403    | `previewForbidden`      | The role lacks the preview permission, or may not read the entry                                                                                                                                                                                                                                                                                  |
| 404    | `previewEntryNotFound`  | The token route found no such entry                                                                                                                                                                                                                                                                                                               |
| 404    | `previewRefused`        | A token or grant that is unknown, used, expired, revoked, or of another site, document or locale; a system grant that is spent or whose draft was saved since it was minted; a system grant bound to a reference whose page has no published version or no longer references the block, or whose block was saved since or belongs to another site |
| 409    | `previewUnavailable`    | The entry's site has no `url`, so there is no frontend to preview on                                                                                                                                                                                                                                                                              |
| 429    | `previewRateLimited`    | Over the rate limit; `Retry-After` says when to try again                                                                                                                                                                                                                                                                                         |

`previewRefused` is one answer for every reason, so it names nothing. A request without an admin token (token route) or without a valid API token (the other two) gets Strapi's `401`.

The rate limits are counted by each process of the host separately, so with several processes the limit is multiplied.

The messages between the admin and the frame are in `contract/preview.ts`;
its JSON Schema, `contract/preview.schema.json`,
is published as `@micelio/strapi-plugin-core/preview.schema.json`.
Phase 1 has `ready` (frame → admin: the `v` values the frame speaks, `documentId`, `locale`,
`version`) and `load-draft` (admin → frame: `documentId`, `locale`),
in the envelope `{ "v": 1, "type", "payload" }`.
Phase 2 adds the block messages of the amendment of 2026-11-02 (bogd3v/micelio#732),
whose `type` carries the namespace `micelio:`:
`select`, `hover`, `insertGap` and `patch` (admin → frame), and `blocks`, `selected` and `hovered`
(frame → admin).
A block is addressed by `{ zone, index, block, version }`, never by Strapi's component id.
A receiver drops any other `v`, any `type` it does not know, and any payload that fails the
schema (ADR-0019, section 4).

## Extension points

Admin API routes behind the [extension points](plugins/extension-points.md); both need an admin token.

| Method | Path                   | Answers                                                                        |
| ------ | ---------------------- | ------------------------------------------------------------------------------ |
| `GET`  | `/micelio/admin-pages` | `{ "data": [{ id, group, label, to }] }`                                       |
| `GET`  | `/micelio/sites`       | `{ "data": [{ documentId, name, slug, hosts, isDefault, origin, sections }] }` |

### Sites in the admin

`GET /micelio/sites` needs the Content Manager permission to read the `Site` type; without it the answer is `403` with the `code` `sitesForbidden`. Each site has `sections`, an object keyed by the `id` of every site section whose `permission` the caller has, holding that site's instance of the section's component (`null` if it has none); a section the caller may not read is not a key. The default site comes first, then by slug. Each site also has `theme`: `{ id, version }` from the `themeId` and `themeVersion` of its `theme` component, or `null` when it has none.

The answer also has `meta.sections`: one `{ id, label, panel }` for each section the caller may read (the same ones that are keys of `sections`, in registration order). The Sites page of the admin renders the panel each `panel` names in the card of the selected site, under its form ([extension-points.md](plugins/extension-points.md#a-section-on-every-site)).

### Pages

`GET /micelio/admin-pages` lists the pages sibling plugins registered whose `permission` the caller has, in registration order. The `to` is relative to `/plugins/micelio/`.
