# Test the plugin by hand

How to run the plugin in a Strapi, next to the Micelio frontend, on Docker. It is for whoever works on this plugin: a clean Strapi 5 with only this plugin installed (as `test/strapi/app/` is, for the suites), PostgreSQL and the Micelio frontend. It is not a deployment and nothing here is meant for production.

You need Docker with Compose v2, Node 22 (`.nvmrc`) and free ports 1337 and 3000 (`CMS_PORT` and `FRONTEND_PORT` change them; [A second stack](#a-second-stack)).

## Bring it up

```bash
npm run dev:docker
```

The first run writes `.env.docker` (gitignored) with new throwaway secrets, builds the CMS image (a few minutes: it installs the plugin's dependencies), starts the services of `compose.dev.yml` and waits until they are healthy or running and `theme-store`, which runs once, has ended. Then it prints:

| What     | Where                         | Notes                                                                                          |
| -------- | ----------------------------- | ---------------------------------------------------------------------------------------------- |
| Admin    | `http://localhost:1337/admin` | Strapi asks for the first admin's name, email and password on the first visit; use any values. |
| Frontend | `http://localhost:3000`       | The published image `ghcr.io/bogd3v/micelio:edge`, or the one `FRONTEND_IMAGE` names.          |

The seed (`docker/cms/src/index.js`) runs on every boot and is idempotent. It gives the default site the name "Example Site", the host `localhost` and the `url` `http://localhost:3000`, creates a custom API token for the frontend (every `find` and `findOne`, which a read-only token has, plus the two preview routes it needs to exchange preview tokens and read drafts) and another, with only the two preview routes, for trying the preview with `curl`, and creates a draft **Page**, "Open source, in plain words", with a text section and a scene (each seeded page has a social image of 1200 by 630, which the checks before review ask for: [Try the SEO and social tab](#try-the-seo-and-social-tab)), a heavy island (a one-triangle model) whose poster is its static alternative, a second one, "A heavy page", over the stack's page budget ([Try the page budget](#try-the-page-budget)), and a third, "Islands without their alternative" ([Try the islands](#try-the-islands)). The seed stores the two files' URLs with `CMS_PUBLIC_URL` (`http://localhost:1337`) and the frontend lists it as `NUXT_MEDIA_URL`: the frontend prefixes a relative media URL (what Strapi stores for an upload in the admin, `/uploads/...`) with `NUXT_PUBLIC_STRAPI_URL`, which is `http://localhost:1337` in `compose.dev.yml` so that your browser can resolve it. Inside the frontend's container that address is the container itself; the `media-forward` service shares its network and forwards the port to the `cms` service, so the frontend's own calls reach the CMS too. `docker/cms/src/api/note/` is a fixture type made with `withSiteScope`, so there is something to preview with `curl`; `docker/cms/src/api/page/` has the shape of the `page` of `micelio-cms`, because the frontend previews `api::page.page` and asks the CMS for every section of the catalogue. `docker/cms/dev.mjs` writes those sections' schemas into `docker/cms/src/components/` (gitignored) from `test/fixtures/micelio-cms-components-with-ids.json`. Like the rest of the stack, none of it is the distribution's.

The plugin owns **Category** and **Tag** (`/api/categories` and `/api/tags`, as in `micelio-cms`; the fixture article and the `post-list` section point at them, and `docker/cms/src/extensions/micelio/` adds the inverse `articles` as the distribution does), so the frontend's category requests answer. The frontend's request for the site settings (`GET /api/site-setting`) is answered by the fixture `docker/cms/src/api/site-setting/`, as the alias of release line 0.7 will answer it (the distribution's, which this stack never installs): from the default site, with the fields of `micelio-cms` v0.6.0. The site's name, tagline, description, `url`, logo, author, social links, `modules` and `theme` come from the site, so the pages show "Example Site", and a new name is saved on **Content Manager → Site** (or the Customize page, [Try the Customize page](#try-the-customize-page)) and shows on `/` after a reload (the frontend keeps the answer for up to 60 seconds); a site with no `modules` or `theme` answers them empty, and the frontend uses its own defaults. The `theme` holds the site's pin (`themeId`, `themeVersion`, `themeDigest`), so the frontend switches to what [the Themes page](#try-the-themes-page) activates, and `installed`, the site's installed list, so the frontend installs those themes. The seed gives the frontend's token `find` on it, as on every other fixture: a database seeded before this fixture needs `down -v` for the token to get it. The rest of the content types of `micelio-cms` still wait for the cut-over of release line 0.7. Use the admin to see what the plugin does: the **Micelio** status page, the Content Manager and the Content-Type Builder.

The preview needs a frontend that has the preview route (bogd3v/micelio#729). If the `edge` image predates it, build one from the `main` branch of `micelio` and name it: `docker build -t micelio:preview <micelio checkout>`, then `FRONTEND_IMAGE=micelio:preview npm run dev:docker`.

## Try the preview pane

The admin's preview page shows a draft beside its form, rendered by the real frontend. Nothing here is played with `curl`.

1. Bring the stack up with a frontend that has the preview route (above), open `http://localhost:1337/admin` and create the first admin (any values).
2. In Content Manager → Page, open "Open source, in plain words" and copy its `documentId` from the URL. The entry's header has a **Preview** button (an eye): press it, or open `http://localhost:1337/admin/plugins/micelio/preview/api::page.page/<documentId>`. The entry's column is on the left and the frame on the right, showing the draft: the title, the text and the scene (`<micelio-scene>`), inside the frontend's own page.
3. Tick **As static site**: the frame loads again with `mode=static`, and the scene is replaced by its poster, a blue panel (scroll the frame down to it: images load when they come into view). Untick it: the scene is back. While it loads, the old render stays and the two cross-fade.
4. Press **Phone**, **Tablet** and **Desktop**, then Ctrl+Shift+1, 2 and 3: the frame takes 320, 768 and 1280 px, never wider than its column. Ctrl+Shift+S toggles the static site.
5. Press **Open in the Content Manager, in a new tab**, change the title there and **Save**. Within about four seconds, on the preview page's tab, the frame loads the draft again once, with the new title, and the page's own title changes. In the browser's network panel, a document request to `localhost:3000/drafts/pages/…` and none to `/_preview`: the page sent `load-draft`, not a new token.
6. Press **Reload**: the network panel shows `/_preview?token=…` (a new token, 303 to the draft).
7. Turn on reduced motion in your operating system and reload the page: the cross-fade of step 3 is instantaneous.
8. In Settings → Administration Panel → Roles, create a role with **Preview drafts on the frontend** and read permission on Page (all fields, all locales), and no other; invite a user with it and open the page as them: the entry's column says **Read-only**, and the preview shows.
9. Set the language of your profile (the avatar menu → Profile) to Español and reload: the page is in Spanish.
10. In `docker/cms/config/middlewares.js` remove the `frame-src` line, save, wait for Strapi to restart and reload the page: the pane does not show a broken frame; it says the admin does not allow `http://localhost:3000` in a frame and what to change. The **Micelio** status page says the same under the host check, `frame-src for the preview`. Put the line back.
11. The stack's admin (`localhost:1337`) and frontend (`localhost:3000`) are one site to a browser, which ignores ports, so the frame is expected to show in every engine here. To see what WebKit does when the admin and the site are two sites, put the two behind names under different registrable domains with `https` (the cookie is `__Host-`), and set `CMS_PUBLIC_URL`, `FRONTEND_ORIGIN`, `NUXT_PUBLIC_SITE_URL`, `NUXT_PREVIEW_ADMIN_ORIGIN` and `NUXT_MEDIA_URL` in `compose.dev.yml` to match. WebKit then sends no cookie in the frame, which shows the site's 404 page. About 10 seconds after it loads, the pane covers it with **The preview did not start in this browser** and a button, **Open in a new tab**, which is also in the toolbar. Press it: a tab opens on the draft, and the address of the admin's tab never holds a token. Save the entry and reload the tab to see the change; after 15 minutes press the button again.

## Try the builder

The builder composes a page from the palette beside the frontend's own render.
It needs a frontend that speaks phase 2 of the preview protocol (bogd3v/micelio#732),
so use an `edge` image that has it, or build one: see "Use a local build of the frontend".
Without it the page still previews, and the builder shows no outline over it.

1. Bring the stack up and create the first admin, as above.
   In Content Manager → Page, open "Open source, in plain words" and copy its `documentId`.
   Open `http://localhost:1337/admin/plugins/micelio/preview/api::page.page/<documentId>`
   and press **Open in the builder**, or open
   `http://localhost:1337/admin/plugins/micelio/builder/api::page.page/<documentId>` directly.
2. The toolbar shows the title, **Draft**, and the page weight meter.
   The palette lists the blocks of the site's catalogue that the Page type accepts, by category
   (Structure, Writing, Media, Data, Conversion, People, each with its count; closed in a new
   browser), each with its cost, and a blue badge with the kind's icon on the heavy ones.
   Click the search box and type `scene`: the match is in bold and the count reads "1 of N match".
   Type `carrusel` instead: **Gallery** is the one result, found by its Spanish synonym.
3. Click the "Open source, in plain words" text in the frame: it gets a solid outline,
   a label with its name and position, and up, down and duplicate buttons.
   The panel on the right shows its fields.
   Change the text: the frame shows it as you type, and about a second later the toolbar says
   _Saved_ and the frame loads the draft once.
4. Select a block in **Page blocks**, open **Writing** in the palette and click **Prose**:
   it is inserted after the selection, selected, and saved.
   Press `⌥↑` (`Alt+ArrowUp`) with the new block selected: it moves up in the list and the frame.
5. Drag a row of the palette into the frame: the gaps between blocks appear,
   the one under the pointer says _DROP HERE_ and the frame opens a space there.
   Drop it: the block is inserted at that gap. The dragged card is not tilted.
6. **Remove** the new block, then press **Undo** in the message at the bottom:
   it comes back. Reload the page: the saved state is the one you left.
7. Open the same builder URL in a second tab and change a block's text there.
   In the first tab, change another text: within a few seconds it shows
   _This page was saved somewhere else_, and **Content Manager** shows the second tab's text,
   not the first's. **Load their version** shows theirs.
8. Turn on reduced motion in your operating system and reload:
   the cross-fade after a save and the outline appear at once.
9. Check the Axe result with a block selected (the browser's accessibility tools): no violations.
10. Set the language of your profile to Español and reload: the page is in Spanish.
11. Insert a **Hero** block and leave its title empty: the toolbar says
    _Not saved: a required field is empty_ and the Content Manager shows no new block.
    Type some text: it saves.
12. A role that may read the page but not edit it (Roles → _Update_ off on Page) opens the
    builder read-only, with a notice, and the palette does nothing.
13. At 1280 × 800 and 1920 × 1080, select a block and scroll the palette to the end of
    **Page blocks**, then scroll the block panel to its last field (a Scene's is long): each
    scrolls on its own, the frame and the toolbar stay in view, and the page does not scroll.
    In a window 800 px wide the columns wrap and the page scrolls.

The builder does not offer **Send to review** until bogd3v/micelio-plugin-core#57.

### Try the keyboard of the builder

Open the builder on "Open source, in plain words", as above, and put the mouse aside.

1. Press `?`: the sheet of keyboard shortcuts opens, in groups, with ⌘ on a Mac and `Ctrl`
   elsewhere. `Esc` closes it and focus returns to where it was.
2. Press `/` and type `scene`; press `Esc`: the search clears. Press `2`, then `↓` and `↑`: the
   selection moves in the list and the frame. `⌘1` focuses the panel, `⌘2` the frame.
3. With a block selected press `Enter`: focus goes to the palette's search. `Tab` to a category,
   press `→` (it opens; `←` closes it), `↓` to a row and press `Enter`: the block is inserted after
   the selection. Reload: the category you left open is still open.
4. Press `⌥↑` and `⌥↓`: the block moves. Press `⌘D`, then `⌘⌫`, then `⌘Z` and `⇧⌘Z`: the copy
   appears, goes, comes back and goes again.
5. Focus a row of **Page blocks** (`Tab`), press `Space`, then `↓` (the sentence under the list is
   read by a screen reader and the row is outlined), then `Space`: the block is in its new place.
   `Esc` instead of the last `Space` puts it back.
6. Select a block that has options (a Feature grid), focus a value of **Columns** and press `→`
   and `←`: the value changes and goes round. Press `⌥⌫`: the options are the defaults.
7. Click in a text field of the panel and press `1`, `/` and `?`: they are typed, nothing else
   happens. `⌘Z` undoes the typing. `Esc` goes up from the field.
8. Press `⌘⇧1`, `⌘⇧2`, `⌘⇧3` and `⌘⇧S`: the width and **As static site** change.
   `⌘S` saves at once. `⌘↵` opens **Send to review** on a draft. `⌘⇧←` goes back to the entry.
9. Compose and publish a page with the keyboard alone: add blocks, fill them, `⌘↵`, `Tab` to
   **Send to review**, `Enter`, then `Tab` to **Publish** and `Enter`.

### Try the media fields of the builder

Open the builder on "Open source, in plain words", as above, with two images at hand to upload.

1. Open **Media** in the palette and click **Gallery**. The panel on the right shows **Images \***, **+ Add files**
   and _A file is required_. The toolbar says _Not saved: a required field is empty_, the block is
   marked _Needs content_ in the list, and the Content Manager's Page shows no gallery.
2. Press **+ Add files**. Strapi's own Media Library opens (the one the Content Manager opens):
   **Add more assets**, upload the two images, select them and press **Finish**. Each file shows
   its thumbnail, name and size, **Replace**, **Remove** and two arrows, and under it **Alternative
   text \*** with _Required by the accessibility check_ and **Decorative, no text needed**.
   About a second later the toolbar says _Saved_, and the frame shows both images.
3. Press the down arrow of the first image: the order changes in the panel and, after the save,
   in the frame. Press **Remove** on one: it goes from the panel and the frame. In the Content
   Manager the gallery holds the one that is left.
4. Type a text in **Alternative text** and leave the field: the frame shows it as the image's
   `alt` after the save, and the Media Library (Media Library → the file → Alternative text) holds
   the same text. Tick **Decorative, no text needed** on the other: the field is disabled and the
   Media Library's text for that file is empty.
5. Press **Replace** on the image that is left and pick another file: it is replaced, the block's
   other fields stay, and the message says _Files changed_. Press **Undo**: the first file is back,
   and the frame shows it after the save.
6. Select a **Feature grid**, add an item and open it: if its component has an **Icon**, it shows
   **Choose a file**. Pick a file, press **Replace**, pick another, then **Undo**: the item keeps
   its title and its place.
7. Open the same builder in a second tab and save a change there. In the first, change the
   gallery's order and press **Keep my version**: the images are still the ones you left.
8. Turn on reduced motion and set the language to Español, and reload: the labels are in Spanish.

### Try the relations and the Markdown toolbar of the builder

Create two categories of the default site first: **Content Manager → Category → Create new
entry**, a **Name** and the **Site** "Example Site", in English, twice ("News" and "Guides"), and
one in Español ("Noticias").

1. Open the builder on "Open source, in plain words" and add a **Post list** from the palette. The
   panel shows **Category** and **Tag**, each reading _None_.
2. Select **Category** and press `Enter`: the list shows _None_, "News" and "Guides", and not
   "Noticias" (another locale) nor a category of another site. Type `gu`: only "Guides" is left.
   Press `Enter` to choose it; about a second later the toolbar says _Saved_.
3. Open the page in the Content Manager and expand the post list in **Sections**: its **Category**
   is "Guides". Change it there to "News" and save, reload the builder and select the post list:
   **Category** reads "News".
4. Select **Category**, press `Enter`, move down with the arrows and press `Esc`: the list closes,
   **Category** still reads "News", and the block stays selected. `Esc` again goes up one level.
   Choose _None_: after the save the Content Manager shows no category.
5. Select the text section (Prose). **Body** has a toolbar: bold, italic, link, heading 2, heading
   3 and code, and "Markdown" at its right. Select a word and press bold: it becomes `**word**`.
   Press link with a word selected: the dialog refuses `http://example.com` and takes
   `https://example.com`, and the word becomes `[word](https://example.com)`. The frame shows the
   bold word and the link after the save.
6. Add a **FAQ**, add an item and open it: **Answer** has bold, italic and link only, and the hint
   _Headings and code are not offered inside an item (the block owns its hierarchy)._

### Try the links, badges and credits of the builder

1. Open the builder on "Open source, in plain words", add a **Hero** from the palette and type its
   **Title**. The panel shows **Badge**, **Primary link** and **Secondary link**, each a titled
   group; nothing of them is saved yet. In the Content Manager the hero has no badge and no link.
2. In **Primary link**, type a **Label**. **Link to** reads **Page**: select the field under it and
   press `Enter`. The list shows each page of the site in English as its path, title and state
   (_/open-source · Open source, in plain words (draft)_), and the hint says _Linking a draft warns
   at send to review._ Choose one: about a second later the toolbar says _Saved_. Open the page in
   the Content Manager and expand the hero: **Primary link** has the label and the path, `/<slug>`.
3. In **Secondary link**, press **Address** and type `example.com`: the field says _Not an
   address_ and nothing is saved. Type `https://example.com`, tick **External site** and press
   **end** under **Icon position**: the toast says _Secondary link changed_. In the Content Manager
   the link has the address, **external** on and the icon position `end`. Change its label there,
   save, and reload the builder: the hero's **Secondary link** opens on **Address** with the new
   label, and **Primary link** opens on **Page** with the page you chose.
4. In **Badge**, type a **Text** and pick an icon: the Content Manager shows the badge. Press
   **Remove badge**: the Content Manager shows none.
5. Press **Send to review**. The dialog lists the link to the draft page and **Show the link of
   block N: primaryLink**; press it. The dialog closes, the hero is selected and **Primary link**
   says _Links to "…", a draft: /… answers 404 until it is published. · linkToDraft_.
6. Press **Remove link** in **Primary link**: the Content Manager shows no primary link.
7. Set the language to Español and reload: **Enlace principal**, **Página** and **Dirección**.

## Try the islands

The seed adds a draft page, "Islands without their alternative": a text section, a Scene with no
poster and a Playground with no expected output. The commands run on the stack of
`npm run dev:docker` (first admin created, as above).

1. In Content Manager → Page, open "Islands without their alternative" and copy its `documentId`.
   Open `http://localhost:1337/admin/plugins/micelio/builder/api::page.page/<documentId>`.
2. In the palette, open **Media**: **Scene** and **Playground** each have a blue badge: a cube for the Scene
   (3D) and `</>` for the Playground (runtime). The two rows of **Page blocks** carry the same
   badge. Hover a badge: its title says the kind, how it loads and what it weighs
   ("3D island · in view · 151.3 kB").
3. In the frame, the Scene carries its icon in its corner. Hover it: the icon grows into
   "3D · in view · 151.3 kB" and the outline turns dashed blue. The frontend must speak phase 2
   (`micelio:blocks`) for the outline to show.
4. Click the Scene. The label reads "Scene · 3D island · 2 of 3" and has a **static** button; the
   panel shows the badge, "What this costs the visitor" and **Poster \***, with
   **Choose a file** (the Media Library, as in the media steps above) and "The static alternative.
   Required before the page goes to review." The poster does not hold the save: the toolbar says
   _Saved_ with the poster empty. Pick one and the note changes to "The static alternative, shown
   before the island loads and on the static site."
5. Click **static**: the button reads as pressed, and the badge in the corner says "3D → poster"
   once you select another block. The frame changes only when the frontend handles the message
   (bogd3v/micelio#735). To see the message, open the browser's console on the admin tab, pick the
   preview frame in the console's context menu, and run this before you click:

   ```js
   addEventListener('message', (event) => {
     if (event.data?.type === 'micelio:renderMode') console.log(event.data.payload)
   })
   ```

   It logs `{ address: { zone: 'sections', index: 1, block: 'scene', version }, mode: 'static' }`.
   Click **static** again: `mode: 'dynamic'`.

6. Select the Playground. **Expected output \*** is marked required and says so. **Run here and
   fill expected output** is enabled once the preview has loaded. Click it: the panel says
   "Running in the preview…". With a frontend that runs it (`FRONTEND_IMAGE` with
   bogd3v/micelio#880), **Expected output** fills with what the code prints and the toast says
   "Expected output filled from the run", with **Undo**; the toolbar says _Saved_ after the pause.
   Change the code and click it before the pause: "Saving the page before the run…" comes first,
   and the output is that of the changed code. A frontend without bogd3v/micelio#880 never
   answers: after 70 seconds the panel says "The preview did not answer within 70 seconds" and
   the field is as it was. To see the message, run this in the frame's console context (as in
   step 5) before you click; it logs `{ requestId, address }` and nothing else:

   ```js
   addEventListener('message', (event) => {
     if (event.data?.type === 'micelio:run') console.log(event.data.payload)
   })
   ```

7. Send the page to review as the admin route does (the password is the one you chose; nothing is
   written to a file):

   ```bash
   ADMIN=$(curl -s -X POST localhost:1337/admin/login -H 'Content-Type: application/json' \
     -d '{"email":"<your email>","password":"<your password>"}' | jq -r .data.token)
   curl -s -w '\n%{http_code}\n' -X POST localhost:1337/micelio/transitions \
     -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' \
     -d '{"uid":"api::page.page","documentId":"<documentId>","locale":"en","to":"in_review"}'
   ```

   The answer is `409` with `"code": "islandAlternativeMissing"` and `blocks` naming the Scene
   (`poster`) and the Playground (`expectedOutput`). The page is still a draft.

8. In Content Manager, choose a poster for the Scene and write an expected output for the
   Playground, run the command again: `200`.
9. Two background Scenes: in the builder, insert a second **Scene** and set both to _Background_.
   The save is refused with _The page was not saved_ and the detail "A page may hold 1 scene
   block with variant background, and this one has 2". Set one back to _Inline_: it saves.

## Try the page settings

The builder's **Page settings** drawer sets a page's slug, its type and where it shows up, and
lists the redirects a changed slug leaves behind ([docs/guide/pages.md](../guide/pages.md)).
`docker/cms` applies `withPageSettings` to its `page` type. Publishing is a transition with no
button yet (bogd3v/micelio-plugin-core#57), so the steps publish through the admin route.

1. Bring the stack up and create the first admin with the email `admin@example.com` and the
   password `Password1234` (a throwaway stack). Log in on the API and find the two seeded pages:

   ```bash
   ADMIN=$(curl -s -X POST localhost:1337/admin/login -H 'Content-Type: application/json' \
     -d '{"email":"admin@example.com","password":"Password1234"}' | jq -r .data.token)
   idof() { curl -s -g -H "Authorization: Bearer $ADMIN" \
     "localhost:1337/content-manager/collection-types/api::page.page?filters[slug][\$eq]=$1" \
     | jq -r '.results[0].documentId'; }
   LANDING=$(idof landing); HEAVY=$(idof heavy)
   PUBLISH() { curl -s -w '\n%{http_code}\n' -X POST localhost:1337/micelio/transitions \
     -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' \
     -d "{\"uid\":\"api::page.page\",\"documentId\":\"$1\",\"locale\":\"en\",\"to\":\"$2\"}"; }
   PUBLISH "$LANDING" in_review    # 200
   PUBLISH "$LANDING" published    # 200: the page is live as /landing
   echo "http://localhost:1337/admin/plugins/micelio/builder/api::page.page/$LANDING"
   ```

2. Open the address the last command printed. Next to the title there is a gear. Press it, or
   press `Ctrl+,`: the **Page settings** drawer opens over the builder with the preview still
   in view, and the cursor is in **Slug**. The slug is `landing`, the text under it says
   _Published as /landing_, **Page type** has Landing, Standard and Long read with Standard
   chosen and "Standard: 120 kB" under it, and **Visibility** has the menu and sitemap boxes on.
   **Esc** shuts it and the gear has the focus again.
3. In the drawer change **Slug** to `open-source` and press `Tab`. The drawer says _Saved_ and the
   text under the slug says _Published before as /landing_. A draft's slug changes no address, so
   there is no redirect yet:

   ```bash
   curl -s -H "Authorization: Bearer $ADMIN" \
     localhost:1337/content-manager/collection-types/plugin::micelio.redirect | jq .pagination.total
   # 0
   ```

4. Publish again. The redirect is written in the same transaction as the publish:

   ```bash
   PUBLISH "$LANDING" published    # 200
   curl -s -H "Authorization: Bearer $ADMIN" \
     localhost:1337/content-manager/collection-types/plugin::micelio.redirect \
     | jq -c '.results[] | {from, to, entryLocale}'
   # {"from":"/landing","to":"/open-source","entryLocale":"en"}
   ```

5. The frontend's list, with its `ETag`. In Settings → API Tokens create a token of type
   **Full access**; type it at the prompt (nothing is echoed) and keep it out of any file:

   ```bash
   read -rs TOKEN && export TOKEN
   curl -si -H "Authorization: Bearer $TOKEN" 'localhost:1337/api/micelio/redirects?site=default'
   # 200, an ETag header, Cache-Control: public, max-age=60 and
   # {"data":[{"from":"/landing","to":"/open-source","locale":"en"}]}
   ETAG=$(curl -si -H "Authorization: Bearer $TOKEN" \
     'localhost:1337/api/micelio/redirects?site=default' \
     | awk -F': ' 'tolower($1)=="etag"{print $2}' | tr -d '\r')
   curl -s -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $TOKEN" \
     -H "If-None-Match: $ETAG" 'localhost:1337/api/micelio/redirects?site=default'
   # 304
   ```

6. Reload the builder and open the drawer: **Redirects to /open-source** lists
   `/landing → /open-source`. Press **Remove**: the line goes, the drawer says
   _No redirects yet_, and the list of step 4 has a total of 0 again.
7. **Page type** and the budget. Open the builder of the heavy page
   (`http://localhost:1337/admin/plugins/micelio/builder/api::page.page/` and `$HEAVY`, as in
   step 1's last command) and open its drawer. Press **Landing**: the drawer says _Saved_, the
   text under the buttons reads "Landing: 60 kB", the page weight meter in the toolbar measures
   the page again against 60 kB and the palette dims the blocks Landing does not allow. The
   page saved though it is over budget. Publishing is what is refused:

   ```bash
   PUBLISH "$HEAVY" in_review      # 200
   PUBLISH "$HEAVY" published      # 409 pageOverBudget, "pageType":"landing","budgetKb":60
   ```

8. Tick **Hidden from search engines** and clear **In the navigation menu**, reload the page and
   open the drawer: both stay as you left them.
9. Set the language of your profile to Español and reload: the drawer is in Spanish.
   Set the theme to dark (Profile → Interface mode): the drawer reads in Strapi's dark colours.
10. A role that may read the page but not edit it opens the drawer with every control disabled.

## Try the SEO and social tab

The **SEO and social** tab of the **Page settings** drawer holds the page's `seo` fields: the
meta title, the meta description and the social image start from the page and are edited second
([docs/guide/seo.md](../guide/seo.md)). `docker/cms` has the `seo` component of `micelio-cms` on
its `page` type, and the seed gives the three draft pages a social image of 1200 by 630 so the
steps above can send them to review. The frontend must allow the admin's origin
(`NUXT_PREVIEW_ADMIN_ORIGIN`, already set in `compose.dev.yml`) for the card route of step 4.

1. Bring the stack up and create the first admin as above. Open the builder of "Open source, in
   plain words" (Content Manager → Page, then **Open in the builder**, or the address printed by
   step 1 of [Try the page settings](#try-the-page-settings)), press the gear and open the second
   tab, **SEO and social**. **Meta title** reads `Open source, in plain words · Example Site`
   with the counter `42 / 60`, **Meta description** reads the first paragraph of the page's
   text (the line that says "This page is a draft…"), and **Social image** names the file the
   seed attached, `card-landing.png · 1200×630`. Under **Preview**, **Search result**, **Link card** and
   **Fediverse** draw the same fields. **Checks before review** are all ticked.
2. Type 60 more characters at the end of **Meta description**. The counter reads `… / 160: n over`
   in red and **Checks before review** names the description, and leaving the field saves it all
   the same (the drawer says _Saved_). Try the send to review as the admin route does:

   ```bash
   ADMIN=$(curl -s -X POST localhost:1337/admin/login -H 'Content-Type: application/json' \
     -d '{"email":"admin@example.com","password":"Password1234"}' | jq -r .data.token)
   LANDING=$(curl -s -g -H "Authorization: Bearer $ADMIN" \
     "localhost:1337/content-manager/collection-types/api::page.page?filters[slug][\$eq]=landing" \
     | jq -r '.results[0].documentId')
   curl -s -X POST localhost:1337/micelio/transitions -H "Authorization: Bearer $ADMIN" \
     -H 'Content-Type: application/json' \
     -d "{\"uid\":\"api::page.page\",\"documentId\":\"$LANDING\",\"locale\":\"en\",\"to\":\"in_review\"}" \
     | jq -c '{status, code, problems}'
   # {"status":409,"code":"seoInvalid","problems":[{"code":"metaDescriptionTooLong"}]}
   ```

   Cut the description under 161 characters: the same command answers `200` with no `status`
   (`jq` prints `null` for the members it does not find).

3. Say the title again: set **Meta description** to
   `Open source, in plain words: open source, in plain words, again.` and, in the builder, press
   **Send to review**. The dialog lists _The meta description only says again the title_ as a
   warning, and the button reads **Send anyway**.
4. **Generate from title.** On another page (the heavy one) open **SEO and social**, press
   **Generate from title**: the button reads _Generating…_, then **Social image** names a new `card-heavy.png`
   of `1200×630`, a PNG with the page's title and the site's name in the theme's font. The file
   is in Media Library with the title as its alternative text. With the preview not loaded
   (open the drawer in the first seconds, before the frame shows the page) the button is
   disabled and says so.
5. Open **Advanced**: **Canonical URL**, **Robots** (read only; tick **Hidden from search
   engines** in General and it reads `noindex`), **Keywords** and **Structured data**, which
   shows the generated `WebPage` JSON-LD. Write `{"@type": "Article"}` in **Your own JSON-LD** and
   leave the box: _Not saved: Each object needs a "@context"…_. Write a full object
   (`{"@context": "https://schema.org", "@type": "Article", "headline": "Hi"}`) and leave the
   box: it is saved and the visible JSON-LD becomes yours.
6. **A full-bleed hero with only a background.** In Content Manager → Page press **Create new
   entry**, type the **title** `A covered page`, press **Regenerate** next to **slug**, choose
   **Example Site** in **site** and press **Save**. Press **Preview** in the header, then **Open in
   the builder**. In the palette open **Structure**, click **Hero**, type a **Title**, press **Full-Bleed** under
   **Variant**, and under **Background** (leave **Media** empty) press **Choose a file**, tick
   `card-islands.png` (one of the seed's images of 1200 by 630) and press **Finish**. When the
   toolbar reads _Saved_, press the gear and open **SEO and social**: **Social image** names
   `card-islands.png · 1200×630`.
7. Set the language of your profile to Español and reload: the tab is in Spanish.

## Try page templates

A page is saved as a template from the builder's **Page settings** drawer and a new page is made
from one in the gallery ([docs/guide/templates.md](../guide/templates.md)). The steps publish
through the admin route, as the page settings do.

1. Bring the stack up (`npm run dev:docker`, `docker compose -f compose.dev.yml build cms` first
   if the image predates this branch) and create the first admin with the email
   `admin@example.com` and the password `Password1234` (a throwaway stack). Then make a page of
   four blocks, which is what the steps save as a template:

   ```bash
   ADMIN=$(curl -s -X POST localhost:1337/admin/login -H 'Content-Type: application/json' \
     -d '{"email":"admin@example.com","password":"Password1234"}' | jq -r .data.token)
   SITE=$(curl -s -g -H "Authorization: Bearer $ADMIN" \
     'localhost:1337/content-manager/collection-types/plugin::micelio.site' \
     | jq -r '.results[0].documentId')
   PAGEBODY='{"title":"What open source is","slug":"what-open-source-is","pageType":"landing",
   "site":"'$SITE'","sections":[
   {"__component":"section.hero","title":"Software you can read","text":"A plain-words guide.",
   "variant":"split"},
   {"__component":"section.feature-grid","title":"Why it matters","variant":"grid","columns":"3",
   "items":[{"title":"Readable","text":"Anyone can read it."},
   {"title":"Changeable","text":"Anyone can fix it."},
   {"title":"Shareable","text":"Anyone can pass it on."}]},
   {"__component":"shared.rich-text","body":"Open source means open to everyone."},
   {"__component":"section.cta","title":"Try it","text":"Start with one page.",
   "variant":"banner"}]}'
   EXPLAINER=$(curl -s -g -X POST \
     'localhost:1337/content-manager/collection-types/api::page.page?plugins[i18n][locale]=en' \
     -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' -d "$PAGEBODY" \
     | jq -r .data.documentId)
   echo "http://localhost:1337/admin/plugins/micelio/builder/api::page.page/$EXPLAINER"
   ```

2. Open the address the last command printed, press the gear and then **Save as template…** in
   the footer of the drawer. The dialog says "From “What open source is” · 4 blocks · 8.5 kB" and
   lists Hero, Feature grid, Prose and Cta with their options. Type the name `Explainer
landing`, leave **For page types** on Landing, choose **Clear** for Prose and tick
   **Fixed** for Hero. The checks read: every option is one the catalogue offers; 8.5 kB of 60 kB
   landing budget (before content); no island; every block is enabled on default; the name is
   unique. Press **Save template**: a notification says it is saved. The server holds it:

   ```bash
   curl -s -H "Authorization: Bearer $ADMIN" \
     'localhost:1337/micelio/templates?site=default&uid=api::page.page' \
     | jq -c '.data[] | {name, version, scope, kb, blocks: [.blocks[] | {block, content, fixed}]}'
   # {"name":"Explainer landing","version":1,"scope":"site","kb":8.5,"blocks":[
   #   {"block":"hero","content":"sample","fixed":true},
   #   {"block":"feature-grid","content":"sample","fixed":false},
   #   {"block":"prose","content":"clear","fixed":false},
   #   {"block":"cta","content":"sample","fixed":false}]}
   ```

3. Open the dialog again and type the same name: the last check turns red, "A template named …
   exists on default", and **Save template** answers with that text. Nothing is stored.
4. In Content Manager → Page press **Create new entry**. The header has an icon, **New page from
   a template…** (the Micelio mark, left of the three dots). Press it and, as Strapi asks
   whether to leave the form, **Confirm**: **New page** opens with the template's card,
   Explainer landing, selected, with its blocks, its 8.5 kB and its
   thumbnail drawn from the structure; and **Empty page**. Type `Open source, explained` in
   **Title of the new page** and press **Create from Explainer landing**. The builder opens on a
   draft with the four blocks. Click the Hero: its Title and Text are grey and italic and say
   "Sample text from the template: replace it before you publish." The Prose says _Needs
   content_: it was cleared. The page records its template:

   ```bash
   PAGES='localhost:1337/content-manager/collection-types/api::page.page'
   curl -s -g -H "Authorization: Bearer $ADMIN" \
     "$PAGES?filters[slug][\$eq]=open-source-explained" \
     | jq -c '.results[0] | {pageType, templateId, templateVersion}'
   # {"pageType":"landing","templateId":"<the template's id>","templateVersion":1}
   ```

5. Sample text keeps the page from publishing. Review is allowed; publishing is not:

   ```bash
   NEW=$(curl -s -g -H "Authorization: Bearer $ADMIN" \
     "$PAGES?filters[slug][\$eq]=open-source-explained" | jq -r '.results[0].documentId')
   PUBLISH() { curl -s -w '\n%{http_code}\n' -X POST localhost:1337/micelio/transitions \
     -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' \
     -d "{\"uid\":\"api::page.page\",\"documentId\":\"$1\",\"locale\":\"en\",\"to\":\"$2\"}"; }
   PUBLISH "$NEW" in_review    # 409 seoInvalid: a page needs its SEO fields before review
   ```

   Open the builder of the new page, press the gear, open **SEO and social** and press
   **Generate from title** (the page needs a social image of 1200 by 630 and a description of
   50 to 160 characters: write one if the tab left it empty; [Try the SEO and social
   tab](#try-the-seo-and-social-tab)). Then:

   ```bash
   PUBLISH "$NEW" in_review    # 200
   PUBLISH "$NEW" published    # 409 sampleTextPresent, "blocks" naming hero, feature-grid, cta
   ```

   In the builder replace the texts the refusal names (the Hero's title and text, the Feature
   grid's title and the title and text of each item, the Cta's title and text) and write a text
   in Prose. Publish again after each save: the refusal lists what is left, and when nothing
   is, the answer is `200`.

6. A template that cannot be CMS-wide. Make a second site, and turn the Cta off there:

   ```bash
   curl -s -X POST 'localhost:1337/content-manager/collection-types/plugin::micelio.site' \
     -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' \
     -d '{"name":"Other","slug":"other","hosts":["other.localhost"],"modules":{}}' \
     | jq -c .data.slug
   ```

   In **Micelio → Block catalogue** choose the site Other and switch **Cta** off. Open the
   builder of step 2, press **Save as template…**, type `Everywhere` and choose **Every site of
   this CMS**: the scope check turns red, "The cta block is disabled on other", and **Save
   template** answers with it. **Other** names the site; scoping it to the default site only
   saves it. Switch the Cta back on.

7. Export and import, in the gallery and on the command line. In **New page**, press **Export
   JSON** on Explainer landing: the browser saves `explainer-landing.micelio-template.json`. On
   the command line (the stack's Strapi project is the container's working folder):

   ```bash
   docker compose -f compose.dev.yml exec cms node /plugin/bin/micelio.js template export \
     'Explainer landing' --site default --output /tmp/explainer.json
   # /tmp/explainer.json
   docker compose -f compose.dev.yml exec cms node /plugin/bin/micelio.js template import \
     /tmp/explainer.json --site default
   # exit 1: templateNameTaken, the site has that name
   docker compose -f compose.dev.yml exec cms node /plugin/bin/micelio.js template import \
     /tmp/explainer.json --site other
   # Explainer landing (<id>), version 1.
   ```

   In **New page**, choose the site Other: the template is there. **Import a template** with the
   downloaded file on the site Other is refused the same way, as a notification.

8. Set the language of your profile to Español and reload: the dialog and the gallery are in
   Spanish. Set the theme to dark (Profile → Interface mode): both read in Strapi's dark colours.
9. A role without **Manage the page templates of a site** and with permission to create Page opens
   the drawer without **Save as template…** and the gallery without **Export JSON** and **Import a
   template**; it still lists the templates and creates a page from one.

10. Manage templates and the Template tab (#55). Open **Micelio → Page templates**: Explainer
    landing is listed with its blocks, source and "1 page" or more (the pages of step 4). Select it:
    the panel lists those pages with `v1 · draft`. Press **Edit in builder**: the builder opens
    with the notice "No preview here" and no frame. Select the Prose, tick **Fixed**, press
    **Save as v2**; back on the list the history shows "v2 · … Prose: now fixed".
11. In the builder of the page of step 4 open the gear and the **Template** tab: it says the
    template is now at v2 and lists "Prose: now fixed". Nothing changed on the page yet. Press
    **Apply the structure changes**: the tab reads "up to date" and the Prose is fixed (in
    the builder its remove and move controls are disabled). Press **Detach from template**: the
    lock is gone and the tab says the page was made without a template. In **Page templates**
    press **Retire** on Explainer landing: **New page** no longer lists it; **Restore** brings it
    back. **Duplicate** adds "Explainer landing (copy)".

## Try the preview of an article

The frontend reads an article draft with a `populate` of its cover, author, category, tags, blocks, references and translations (`ARTICLE_POPULATE` in `micelio`). The seed creates a draft article, "A draft article", with a cover and an author, of the fixture `docker/cms/src/api/article/`, which has the shape of the `article` of `micelio-cms`.

1. Create the first admin, as above. In Content Manager → Article, open "A draft article" and copy its `documentId` from the URL.
2. Open `http://localhost:1337/admin/plugins/micelio/preview/api::article.article/<documentId>`. The frame shows the draft in the frontend: the title, the description, the cover image, the author "Ada Example" and the body.
3. The frontend's log (`docker compose -f compose.dev.yml logs frontend`) has no error for the draft.

## Try the page budget

A page with blocks (`page` and `article`, the types the frontend previews) is measured by the frontend when it is published and refused above its budget ([budgets.md](budgets.md)). The stack uses the core's budgets (120 kB for a standard page), measured on the weight of the page's blocks: the framework's script, styles and fonts, about 270 kB on the frontend of `main`, come with every page and are shown apart. The seed creates two draft pages, "Open source, in plain words" (under the budget) and "A heavy page" (over it, with a long text). Forwards in the stack (`docker/cms/forward.mjs`) make the site's `url` and the media URL, which are addresses a browser opens, answer inside the containers too: the CMS reaches the frontend at `http://localhost:3000` and the frontend reaches the CMS's uploads at `http://localhost:1337`. With another `CMS_PORT`, a third one lets the CMS reach its own uploads at that port, which an export needs.

The stack needs a frontend with the weight route (bogd3v/micelio#730) and its answer to the editor's grant from the admin's origin (bogd3v/micelio#766): `FRONTEND_IMAGE=micelio:preview npm run dev:docker`, with an image built from `main` of `micelio`.

1. Create the first admin, as above. In Content Manager → Page, open "A heavy page" and copy its `documentId` from the URL. Open `http://localhost:1337/admin/plugins/micelio/preview/api::page.page/<documentId>`. The cost meter under the entry reads the weight with the editor's own preview grant, so it needs a frontend whose weight route allows the admin's origin with credentials (see "The cost meter" in [budgets.md](budgets.md)). With one it reads "139.2 kB of 120.0 kB", says "Over the budget by … kB. This page cannot be published." with a red bar, and **Weight of each block** lists the blocks. The frontend of `main` does not allow it yet: the meter then says the page could not be measured, and **the publish below does not depend on it**.
2. With such a frontend, open the landing's preview the same way: the meter reads about "4.4 kB of 120.0 kB", the bar is calm, "Every page also sends … kB of framework" and "Loaded only when used" show apart. Press **Measure again** and the time changes.
3. Open the cost line in the edit view: in Content Manager → Page, open "A heavy page". Its side panel **Weight of the blocks** reads "Not measured yet" and the browser's network panel shows no `/_preview?token=…` request: opening the entry renders nothing on the frontend. Press **Measure the page**: it reads "139.2 kB of 120.0 kB", "Over the budget by 19.2 kB. This page cannot be published.", "Measured <date and time>. Of the saved draft." and a link, **Open the preview**, to the page of step 1. The measurement is one `/_preview?token=…` request, through a frame that is never shown (no frame stays on the page). Open the landing and press it: "4.4 kB of 120.0 kB" and "Within the budget." Change the landing's title and **Save**: the panel keeps the number and says it is of an earlier save; **Measure again** changes the time.
4. Publishing is a transition: there is no button for it in the admin yet (bogd3v/micelio-plugin-core#57), so log in on the API and publish as the admin route does (the password is the one you chose; nothing is written to a file):

   ```bash
   ADMIN=$(curl -s -X POST localhost:1337/admin/login -H 'Content-Type: application/json' \
     -d '{"email":"<your email>","password":"<your password>"}' | jq -r .data.token)
   PUBLISH() { curl -s -w '\n%{http_code}\n' -X POST localhost:1337/micelio/transitions \
     -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' \
     -d "{\"uid\":\"api::page.page\",\"documentId\":\"$1\",\"locale\":\"en\",\"to\":\"$2\"}"; }
   PUBLISH <heavy documentId> in_review     # 200
   PUBLISH <heavy documentId> published     # 409 pageOverBudget: blocksKb, frameworkKb, totalKb, budgetKb, overByKb and the blocks
   PUBLISH <landing documentId> in_review   # 200
   PUBLISH <landing documentId> published   # 200, and Content Manager → Page shows it published
   ```

5. Strapi's own **Publish** button in the Content Manager is refused for these pages, with or without a budget: entries are published through the transitions.
6. Point the site at nothing: in Content Manager → Site, set the default site's **url** to `http://localhost:3999` and publish another page (or republish the landing, `PUBLISH <landing documentId> published`): `409 previewUnavailable`, and the page keeps its state. Put `http://localhost:3000` back. (Stopping the frontend does the same, but restart it with `docker compose -f compose.dev.yml restart frontend`, which also restarts the forward that lives in its network.)
7. Raise the budget: in `docker/cms/config/plugins.js` add `config: { budgets: { pageTypes: { standard: 200 } } }` to `micelio`, wait for Strapi to restart and publish the heavy page: `200`.

## Try the block options

The catalogue's presentation options (`contract/options.ts`: `layout`, `width`, `columns`, `density`, `align`, `tone`, `ratio`, `height`, `iconStyle` and `treatment`) are stored in the block's component and checked when a page is saved. `docker/cms/dev.mjs` adds the ones `micelio-cms` v0.4.0 does not store yet to the sections' schemas it writes, so the Content Manager shows them. A bad value is refused with `blockOptionInvalid`, as a problem detail on the content API.

1. Create the first admin, as above. In Settings → API Tokens create a token of type **Full access** and keep it out of any file: `read -rs TOKEN && export TOKEN` (paste it, press Enter).
2. In Content Manager → Page, create a page, add a **Feature grid** section and open it: next to **Variant** it has **Columns** (2, 3, 4), **Density** and **Icon style**; a **Gallery** section has **Width** (prose, wide, full); a **Hero** has **Layout**, **Tone** and **Height**, and no **Columns**.
3. Save with `columns: 3` through the API: it is accepted. (`?status=draft`: a page is editorial, and the content API saves a draft only when asked to.)

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' -X POST 'localhost:1337/api/pages?status=draft' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Options","slug":"options","sections":[{"__component":"section.feature-grid","columns":3}]}}'
   # 201
   ```

4. Save with `columns: 6` on the same block: refused, and no page is created.

   ```bash
   curl -s -i -X POST 'localhost:1337/api/pages?status=draft' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Too many","slug":"too-many","sections":[{"__component":"section.feature-grid","columns":6}]}}'
   # HTTP/1.1 400, content-type: application/problem+json
   # "code":"blockOptionInvalid","block":"feature-grid","option":"columns","allowed":["2","3","4"]
   ```

   The Content Manager's own save route answers the same refusal as Strapi's `ValidationError`, with the code in `error.details`.

5. `columns: 6` is for the logo cloud: the same call with `"__component":"section.logo-cloud","columns":6` is `201`. `"__component":"section.cta","align":"end"` is `400` `blockOptionInvalid` with `"allowed":["start","center"]`. `"__component":"section.hero","columns":3` is Strapi's own `400` ("Invalid key columns"): the hero does not expose `columns` and the stack's component does not declare it; the plugin answers `blockOptionInvalid` with `"allowed":[]` where a component declares an option its block does not expose (`npm test` covers it).
6. In Content Manager → Page, open the first page, change **Columns** to 4 and **Save**: it saves.
7. Articles never take `width: full`. Send the same call to `localhost:1337/api/articles?status=draft` with `{"data":{"title":"Wide","blocks":[{"__component":"shared.media","width":"full"}]}}`: `400`, `"block":"media"`, `"option":"width"`, `"allowed":["prose","wide"]`. With `"width":"wide"` it is `201`. A page section that exposes `width`, such as the gallery, takes `"width":"full"` (`npm test` covers it).
8. A **Logo cloud** has **Treatment** (`original`, `monochrome`), and the SVG image of a logo is checked at save ([`docs/blocks.md`](../blocks.md#logo-cloud)). Upload a mark with a script and one without, and save each in a logo:

   ```bash
   MARK() { printf '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8">%s<circle cx="4" cy="4" r="3"/></svg>' "$2" \
     | curl -s -X POST localhost:1337/api/upload -H "Authorization: Bearer $TOKEN" \
       -F "files=@-;filename=$1.svg;type=image/svg+xml" | jq -r '.[0].id'; }
   CLOUD() { curl -s -X POST 'localhost:1337/api/pages?status=draft' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d "{\"data\":{\"title\":\"Marks\",\"slug\":\"marks-$1\",\"sections\":[{\"__component\":\"section.logo-cloud\",\"variant\":\"row\",\"treatment\":\"monochrome\",\"logos\":[{\"name\":\"Mark\",\"image\":$1}]}]}}" \
     | jq -c '{status, code, rule, documentId: .data.documentId}'; }
   CLOUD "$(MARK scripted '<script/>')"   # "status":400,"code":"logoSvgInvalid","rule":"script"
   CLOUD "$(MARK sound '')"               # a documentId: saved
   ```

9. A **Feature grid** has **Icon style** (`outline`, `filled`), and each of its items a **Link** and **Badges** ([`docs/blocks.md`](../blocks.md#feature-grid)). The stack stores what `micelio-cms` stores today, so an item's **Icon** is still an upload and **Variant** has no `numbered`; the catalogue (**Micelio → Block catalogue** and `GET /micelio/blocks`) offers both. Save a grid with a link and two badges, then one with an icon style and one with a badge's icon outside their sets:

   ```bash
   GRID() { curl -s -X POST 'localhost:1337/api/pages?status=draft' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d "{\"data\":{\"title\":\"Features\",\"slug\":\"features-$1-$2\",\"sections\":[{\"__component\":\"section.feature-grid\",\"iconStyle\":\"$1\",\"items\":[{\"title\":\"Fast\",\"link\":{\"label\":\"Read more\",\"url\":\"/docs\"},\"badges\":[{\"label\":\"Nuxt\",\"icon\":\"$2\"},{\"label\":\"Strapi\",\"url\":\"https://example.com\"}]},{\"title\":\"Small\"},{\"title\":\"Yours\"}]}]}}" \
     | jq -c '{status, code, option, allowed, field, documentId: .data.documentId}'; }
   GRID filled leaf      # a documentId: saved
   GRID dotted leaf      # "status":400,"code":"blockOptionInvalid","option":"iconStyle","allowed":["outline","filled"]
   GRID filled no-icon   # "status":400,"code":"iconInvalid","field":"icon"
   ```

   The SVG image of a badge (**Custom icon**) is checked at save as a logo's is. With the `MARK` of step 8, save one with a script and one without:

   ```bash
   BADGE() { curl -s -X POST 'localhost:1337/api/pages?status=draft' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d "{\"data\":{\"title\":\"Badges\",\"slug\":\"badges-$1\",\"sections\":[{\"__component\":\"section.feature-grid\",\"items\":[{\"title\":\"Fast\",\"badges\":[{\"label\":\"Nuxt\",\"customIcon\":$1}]},{\"title\":\"Small\"},{\"title\":\"Yours\"}]}]}}" \
     | jq -c '{status, code, block, item, badge, rule, documentId: .data.documentId}'; }
   BADGE "$(MARK scripted '<script/>')"   # "status":400,"code":"logoSvgInvalid","block":"feature-grid","item":0,"badge":0,"rule":"script"
   BADGE "$(MARK sound '')"               # a documentId: saved
   ```

## Try the block catalogue

**Micelio → Block catalogue** (`http://localhost:1337/admin/plugins/micelio/blocks`) is where a site
enables and configures the blocks of the catalogue ([block-catalogue.md](block-catalogue.md)). The
stack's `page` is site-scoped and holds every block, so it shows what the page does.

1. Create the first admin, as above. In Settings → API Tokens create a **Full access** token and
   keep it out of any file: `read -rs TOKEN && export TOKEN` (paste it, press Enter). Log in on the
   API for the admin routes (the password is the one you chose):

   ```bash
   ADMIN=$(curl -s -X POST localhost:1337/admin/login -H 'Content-Type: application/json' \
     -d '{"email":"<your email>","password":"<your password>"}' | jq -r .data.token)
   PALETTE() { curl -s "localhost:1337/micelio/blocks?site=default" -H "Authorization: Bearer $ADMIN" \
     | jq -c '[.data[].id]'; }
   NEW() { curl -s -w '\n%{http_code}\n' -X POST 'localhost:1337/api/pages?status=draft' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d "{\"data\":{\"title\":\"$1\",\"slug\":\"$1\",\"sections\":[$2]}}"; }
   ```

2. Open the page. The table lists the 26 blocks of the catalogue, all on, and the line above it
   reads "0 disabled on default · 26 enabled". `PALETTE` lists 26 ids, `hero` among them.
3. Switch **Hero** off. The row turns grey and the line reads "1 disabled on default · 25
   enabled". `PALETTE` lists 25 ids and no `hero`. **Disabled only** leaves that one row.
4. Try to add the disabled block:

   ```bash
   NEW hero-page '{"__component":"section.hero","title":"Hi","variant":"centered"}'
   # 400, "code":"blockNotAllowed","block":"hero","reason":"disabled"; no page is created
   NEW cta-page '{"__component":"section.cta","title":"Hi","variant":"banner"}'
   # 201: the other blocks still insert
   ```

5. Pages that already use a block keep rendering. Switch **Scene** off, then open the preview of
   "Open source, in plain words" (Content Manager → Page, its **Preview** button): the scene is
   still there. Change that page's title and **Save**: it saves. Switch **Scene** on again.
6. Press **Feature grid**. The drawer lists Landing, Standard and Long read ("core default: yes"),
   a choice for `variant`, `columns` (2, 3 and 4: **no 6**) and `density`, the labels, **Cost**
   and the pages that use the block. Choose `columns` **2**, type "Grid of features" as the English
   label and **Save**: the row shows the label, and the merged view reads `"default":"2"` and
   `"coreDefault":"3"` for it:

   ```bash
   curl -s "localhost:1337/micelio/blocks?site=default" -H "Authorization: Bearer $ADMIN" \
     | jq '.data[] | select(.id=="feature-grid") | {label, columns: .options.columns}'
   ```

7. A default outside the contract is refused by the API too:

   ```bash
   curl -s -w '\n%{http_code}\n' -X PUT "localhost:1337/micelio/block-settings/feature-grid?site=default" \
     -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' \
     -d '{"defaultOptions":{"columns":6}}'
   # 400, "code":"blockOptionInvalid","block":"feature-grid","option":"columns","allowed":["2","3","4"]
   ```

8. In the drawer untick **Standard** and **Save**. Every page of the stack is a standard page, so
   `NEW grid-page '{"__component":"section.feature-grid","variant":"grid"}'` is
   `400` with `"code":"blockNotAllowed","reason":"pageType","pageType":"standard"`. **Reset to
   core defaults** brings it back.
9. **Measure again** (needs a frontend with the weight route, as in
   [Try the page budget](#try-the-page-budget)): open **Scene**. The drawer reads "Declared 1.9 kB."
   and nothing was asked of the frontend: in the browser's network panel there is no
   `/_preview?token=…` and no `/api/preview/…/weight` request. Press **Measure again**: one
   `/_preview?token=…` request through a frame that is not shown, then the weight request, and
   the line reads "Declared 1.9 kB · measured now … kB on Open source, in plain words (…)".
10. In Settings → Administration Panel → Roles create a role with **Read the block catalogue of a
    site** only; invite a user with it and open the page as them: the switches are disabled and
    the drawer has no **Save**. Give the role **Manage the block catalogue of a site** and the
    switches work.
11. Set the language of your profile to Español and reload: the page, the drawer and the counts
    are in Spanish.

## Try the heading levels of a prose block

`prose` (`shared.rich-text`) is the one block for running Markdown text of the catalogue, in a page's `sections` and in an article's `blocks`. A page already has its `h1`, so its body opens at `h2`, has no `h1` and does not skip a level ([`docs/blocks.md`](../blocks.md#prose)). A body that breaks it is refused with `proseHeadingInvalid`, naming the position and the heading. `section.rich-text` is no block of the catalogue any more: the stack keeps it in the page zone and the plugin does not check it.

1. Create the first admin and an API token of type **Full access**, as in [Try the block options](#try-the-block-options): `read -rs TOKEN && export TOKEN`.
2. A body that opens at `h2` and goes down one level at a time is accepted, in a page and in an article:

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' -X POST 'localhost:1337/api/pages?status=draft' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Prose ok","slug":"prose-ok","sections":[{"__component":"shared.rich-text","body":"## One\n\ntext\n\n### One A\n\n## Two"}]}}'
   # 201
   curl -s -o /dev/null -w '%{http_code}\n' -X POST 'localhost:1337/api/articles?status=draft' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Prose ok","slug":"prose-ok","blocks":[{"__component":"shared.rich-text","body":"## One\n\n### One A"}]}}'
   # 201
   ```

3. A body that opens with `h1`, or below `h2`, is refused, and no page is created:

   ```bash
   curl -s -i -X POST 'localhost:1337/api/pages?status=draft' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Prose h1","slug":"prose-h1","sections":[{"__component":"shared.rich-text","body":"# Title\n\ntext"}]}}'
   # HTTP/1.1 400, content-type: application/problem+json
   # "code":"proseHeadingInvalid","reason":"opensWithH1","zone":"sections","position":0,"level":1,"heading":"Title","line":1
   ```

   `"body":"intro\n\n### Deep"` answers `"reason":"opensBelowH2"` with `"level":3,"heading":"Deep","line":3`.

4. An `h1` after the opening heading, and a skipped level (`h2` to `h4`), are refused too, naming the block's position in the zone:

   ```bash
   curl -s -X POST 'localhost:1337/api/pages?status=draft' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Prose skip","slug":"prose-skip","sections":[{"__component":"shared.rich-text","body":"## One"},{"__component":"shared.rich-text","body":"## One\n\n#### Three down"}]}}' | jq -c '.detail, .reason, .position'
   # "The prose block at sections.1 has the h4 \"Three down\" on line 3 of its body, which skips from h2"
   # "skipsLevel"
   # 1
   ```

   `"body":"## One\n\n# Again"` answers `"reason":"h1"`. A heading inside a fenced code block is not a heading.

5. In Content Manager → Page, add a **Prose** section to a page and type `### Deep` as its first line: **Save** answers Strapi's `ValidationError`, with the code in `error.details`, and nothing is saved.

## Try the gallery

`gallery` (`section.gallery`) is a page section in both zones: the stack allows it in a page's `sections` and in an article's `blocks`. It takes `items`, each a `shared.slide` (an image `file`, `caption` and `credit`), offers the variants `grid`, `masonry` and `slider`, and declares the `lightbox` island, whose static alternative is `items`: each image as a link to its file ([`docs/blocks.md`](../blocks.md#gallery)). `slider` is no block of the catalogue any more: the stack keeps `shared.slider` in the article zone and the plugin does not know it.

1. Create the first admin and an API token of type **Full access**, as in [Try the block options](#try-the-block-options): `read -rs TOKEN && export TOKEN`, and `ADMIN` as in [Try the block catalogue](#try-the-block-catalogue).
2. The catalogue lists `gallery` in both zones, with the island, and no `slider`:

   ```bash
   curl -s localhost:1337/micelio/blocks -H "Authorization: Bearer $ADMIN" \
     | jq -c '(.data[] | select(.id == "gallery") | [.group, .options.variant.values, .cost.island.id, .cost.island.alternative]), ([.data[].id] | index("slider"))'
   # ["both",["grid","masonry","slider"],"lightbox",["items"]]
   # null
   ```

3. An article takes a gallery of variant `slider`; with no items it is saved as a draft and refused at send to review, naming the gallery and `items`:

   ```bash
   DOC=$(curl -s -X POST 'localhost:1337/api/articles?status=draft' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Gallery","slug":"gallery","blocks":[{"__component":"section.gallery","variant":"slider","items":[]}]}}' | jq -r .data.documentId)
   curl -s -X POST localhost:1337/micelio/transitions \
     -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' \
     -d "{\"uid\":\"api::article.article\",\"documentId\":\"$DOC\",\"locale\":\"en\",\"to\":\"in_review\"}" | jq -c '.status, .code, .blocks'
   # 409
   # "islandAlternativeMissing"
   # [{"block":"gallery","position":0,"fields":["items"],"zone":"blocks"}]
   ```

4. In Content Manager → Article, open "Gallery": the **Gallery** block has **items**, with **file**, **caption** and **credit**, and **variant** offers _grid_, _masonry_ and _slider_. Add an item with an image and **Save**, then run the `curl` of `/micelio/transitions` again: the article moves to `in_review` (the gallery's `items` are its static alternative).

## Try the quote

`quote` (`shared.quote`) is a quotation of an article, with the fields `quote`, `author`, `role` and `sourceUrl` ([`docs/blocks.md`](../blocks.md#quote)). The stack stores what `micelio-cms` stores today, so the component still has `title` and `body` too, and a frontend that does not read the new fields yet renders only those two: a quote that has only the new ones is empty on the page.

1. Create the first admin and an API token of type **Full access**, as in [Try the block options](#try-the-block-options): `read -rs TOKEN && export TOKEN`, and `ADMIN` as in [Try the block catalogue](#try-the-block-catalogue).
2. The catalogue lists the block's fields and options, with no `title` and no `body`:

   ```bash
   curl -s localhost:1337/micelio/blocks -H "Authorization: Bearer $ADMIN" \
     | jq -c '.data[] | select(.id == "quote") | .schema.properties | keys_unsorted'
   # ["blockId","quote","author","role","sourceUrl","width","align"]
   ```

3. An article takes a quote with the four fields, and one stored before them, with `title` and `body`:

   ```bash
   curl -s -g -X POST 'localhost:1337/api/articles?status=draft&populate[blocks][populate]=*' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Quotes","slug":"quotes","blocks":[{"__component":"shared.quote","quote":"It works","author":"Ana","role":"Editor","sourceUrl":"https://example.com/talk"},{"__component":"shared.quote","title":"Ada","body":"Before the change"}]}}' \
     | jq -c '.data.blocks[] | [.quote, .author, .role, .sourceUrl, .title, .body]'
   # ["It works","Ana","Editor","https://example.com/talk",null,null]
   # [null,null,null,null,"Ada","Before the change"]
   ```

4. In Content Manager → Article, open "Quotes": the first **Quote** shows **quote**, **author**, **role** and **sourceUrl** filled, and **width** and **align**; the second shows **title** and **body**. The builder composes a page's sections, so it does not open an article.

## Try the points of a media showcase

`media-showcase` (`section.media-showcase`) takes an `eyebrow` and a list of `bullets`, each a `text` with an optional `icon` ([`docs/blocks.md`](../blocks.md#media-showcase)). A frontend that does not read them yet renders the block without them.

1. Create the first admin and an API token of type **Full access**, as in [Try the block options](#try-the-block-options): `read -rs TOKEN && export TOKEN`, and `ADMIN` as in [Try the block catalogue](#try-the-block-catalogue).
2. The catalogue lists the block's fields and options, and the fields of a bullet:

   ```bash
   curl -s localhost:1337/micelio/blocks -H "Authorization: Bearer $ADMIN" \
     | jq -c '.data[] | select(.id == "media-showcase") | (.schema.properties | keys_unsorted), (.schema.properties.bullets | (.items // .anyOf[0].items).properties | keys_unsorted)'
   # ["blockId","eyebrow","title","text","bullets","media","link","group","variant","align","tone","ratio","iconStyle"]
   # ["itemId","text","icon"]
   ```

3. A page takes a showcase with both fields, and one without them; each bullet gets an `itemId`:

   ```bash
   curl -s -g -X POST 'localhost:1337/api/pages?status=draft&populate[sections][on][section.media-showcase][populate]=*' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Points","slug":"points","sections":[{"__component":"section.media-showcase","variant":"right","tone":"raised","eyebrow":"Why","title":"Yours","bullets":[{"text":"Fast"},{"text":"Private","icon":"lock"}]},{"__component":"section.media-showcase","variant":"left","title":"Before"}]}}' \
     | jq -c '.data.sections[] | [.title, .eyebrow, (.bullets | map([.text, .icon, (.itemId != null)]))]'
   # ["Yours","Why",[["Fast",null,true],["Private","lock",true]]]
   # ["Before",null,[]]
   ```

4. A bullet whose icon is not in the catalogue is refused, and no page is created:

   ```bash
   curl -s -X POST 'localhost:1337/api/pages?status=draft' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"No icon","slug":"no-icon","sections":[{"__component":"section.media-showcase","variant":"left","bullets":[{"text":"Fast","icon":"no-icon"}]}]}}' \
     | jq -c '[.status, .code, .field]'
   # [400,"iconInvalid","icon"]
   ```

5. In the builder, open "Points" and select the first **Media showcase**: the panel shows **Eyebrow** and, under **Points**, its two items. Open the second: it has **Text** and the icon picker of **Icon**. In Spanish the list is **Puntos**. Both blocks say **Needs content**, and the builder does not save the page, until each has its image or video.

## Try the image of a call to action

`cta` (`section.cta`) takes `media`, one optional image ([`docs/blocks.md`](../blocks.md#call-to-action)). A frontend that does not read it yet renders the block without it.

1. Create the first admin and an API token of type **Full access**, as in [Try the block options](#try-the-block-options): `read -rs TOKEN && export TOKEN`, and `ADMIN` as in [Try the block catalogue](#try-the-block-catalogue).
2. The catalogue lists the field, and what it takes:

   ```bash
   curl -s localhost:1337/micelio/blocks -H "Authorization: Bearer $ADMIN" \
     | jq -c '.data[] | select(.id == "cta") | (.schema.properties | keys_unsorted), (.schema.properties.media.anyOf[0]."x-strapi")'
   # ["blockId","eyebrow","anchor","title","text","primaryLink","secondaryLink","media","group","variant","layout","align","tone","iconStyle"]
   # {"type":"media","multiple":false,"allowedTypes":["images"]}
   ```

3. A page takes a call to action with an image of the media library, and one without:

   ```bash
   IMAGE=$(curl -s localhost:1337/api/upload/files -H "Authorization: Bearer $TOKEN" \
     | jq '[.[] | select(.mime | startswith("image/"))][0].id')
   curl -s -g -X POST 'localhost:1337/api/pages?status=draft&populate[sections][on][section.cta][populate]=*' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Calls","slug":"calls","sections":[{"__component":"section.cta","variant":"card","title":"With an image","media":'"$IMAGE"'},{"__component":"section.cta","variant":"banner","title":"Before"}]}}' \
     | jq -c '.data.sections[] | [.title, (.media.mime // "" | startswith("image/"))]'
   # ["With an image",true]
   # ["Before",false]
   ```

4. In the builder, open "Calls" and select the first **Cta**: the panel shows **Media** with the image and its alternative text. In Spanish the field is **Multimedia**. The second shows **Media** with no file, and the builder saves the page all the same: the image is optional.

## Try a callout

`callout` (`shared.callout`) is a note, a tip or a warning, in a page and in an article ([`docs/blocks.md`](../blocks.md#callout)). A frontend that does not render it yet leaves it out of the page.

1. Create the first admin and an API token of type **Full access**, as in [Try the block options](#try-the-block-options): `read -rs TOKEN && export TOKEN`, and `ADMIN` as in [Try the block catalogue](#try-the-block-catalogue).
2. The catalogue lists the block with its options, and the core's icon of each `kind`:

   ```bash
   curl -s 'localhost:1337/micelio/blocks?site=default' -H "Authorization: Bearer $ADMIN" \
     | jq -c '.data[] | select(.id == "callout") | .group, (.options | map_values(.values)), .schema.properties.icon.anyOf[0]."x-micelio-icon".defaults'
   # "both"
   # {"kind":["note","tip","warning","danger"],"width":["prose","wide","full"],"iconStyle":["outline","filled"]}
   # {"note":"info-circle","tip":"bulb","warning":"alert-triangle","danger":"alert-octagon"}
   ```

3. A page takes one with a title and an icon, and one with its body alone:

   ```bash
   curl -s -g -X POST 'localhost:1337/api/pages?status=draft&populate[sections][on][shared.callout]=true' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Callouts","slug":"callouts","sections":[{"__component":"shared.callout","kind":"warning","title":"Mind","body":"Back up **first**.","icon":"map-pin"},{"__component":"shared.callout","body":"Text"}]}}' \
     | jq -c '.data.sections[] | [.kind, .title, .icon, .iconStyle]'
   # ["warning","Mind","map-pin","outline"]
   # ["note",null,null,"outline"]
   ```

4. A heading in the body is refused, in a page and in an article, and nothing is created; so is a `kind` the block does not offer:

   ```bash
   CALLOUT() { curl -s -X POST "localhost:1337/api/$1?status=draft" \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d "{\"data\":{\"title\":\"No\",\"slug\":\"no-callout\",\"$2\":[{\"__component\":\"shared.callout\",$3}]}}" \
     | jq -c '[.status, .code, .option // .detail]'; }
   CALLOUT pages sections '"body":"Text\n\n### Deep"'
   CALLOUT articles blocks '"body":"## Careful"'
   CALLOUT pages sections '"kind":"info","body":"Text"'
   # [400,"calloutHeadingInvalid","The callout block at sections.0 has the h3 \"Deep\" on line 3 of its body; a callout has no headings"]
   # [400,"calloutHeadingInvalid","The callout block at blocks.0 has the h2 \"Careful\" on line 1 of its body; a callout has no headings"]
   # [400,"blockOptionInvalid","kind"]
   ```

5. In the builder, open "Callouts": the palette lists **Callout** under the writing blocks. Select the first one: the panel shows **Kind**, **Width**, **Icon style**, **Title**, **Body** and the icon picker of **Icon**. Type `## Careful` in **Body** and save: the builder says why it is refused.

## Try the steps

`steps` (`shared.steps`) is an ordered list of steps, `numbered` or a `timeline`, in a page and in an article ([`docs/blocks.md`](../blocks.md#steps)). A frontend that does not render it yet leaves it out of the page.

1. Create the first admin and an API token of type **Full access**, as in [Try the block options](#try-the-block-options): `read -rs TOKEN && export TOKEN`, and `ADMIN` as in [Try the block catalogue](#try-the-block-catalogue).
2. The catalogue lists the block with its options, the fields of a step and the bytes its icons add:

   ```bash
   curl -s 'localhost:1337/micelio/blocks?site=default' -H "Authorization: Bearer $ADMIN" \
     | jq -c '.data[] | select(.id == "steps") | .group, (.options | map_values(.values)), (.schema.properties.items.items.properties | keys_unsorted), .cost.icons'
   # "both"
   # {"variant":["numbered","timeline"],"iconStyle":["outline","filled"]}
   # ["itemId","title","text","icon","date"]
   # 97
   ```

3. A page takes a timeline with a date and an icon, and a list with neither, which starts `numbered`:

   ```bash
   curl -s -g -X POST 'localhost:1337/api/pages?status=draft&populate[sections][on][shared.steps][populate]=items' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Steps","slug":"steps","sections":[{"__component":"shared.steps","variant":"timeline","items":[{"title":"First release","text":"It installs.","date":"2024-02-29","icon":"map-pin"},{"title":"Next","text":"No date yet."}]},{"__component":"shared.steps","items":[{"title":"Install","text":"Run it."}]}]}}' \
     | jq -c '.data.sections[] | [.variant, .iconStyle, (.items[] | [.title, .date, .icon, (.itemId | type)])]'
   # ["timeline","outline",["First release","2024-02-29","map-pin","string"],["Next",null,null,"string"]]
   # ["numbered","outline",["Install",null,null,"string"]]
   ```

4. A value an option does not offer is refused, in a page and in an article, and nothing is created:

   ```bash
   STEPS() { curl -s -X POST "localhost:1337/api/$1?status=draft" \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d "{\"data\":{\"title\":\"No\",\"slug\":\"no-steps\",\"$2\":[{\"__component\":\"shared.steps\",$3,\"items\":[{\"title\":\"A\",\"text\":\"B\"}]}]}}" \
     | jq -c '[.status, .code, .option]'; }
   STEPS pages sections '"variant":"horizontal"'
   STEPS articles blocks '"iconStyle":"duotone"'
   # [400,"blockOptionInvalid","variant"]
   # [400,"blockOptionInvalid","iconStyle"]
   ```

5. In the builder, open "Steps": the palette lists **Steps** under the writing blocks, and typing _cronología_ finds it. Select the first one: the panel shows **Variant**, **Icon style** and the two **Items**; an item shows **Title**, **Text** and the icon picker of **Icon**. Its date has no input there: change the title, save, and the Content Manager's form still shows the date.

## Try the tabs

`tabs` (`shared.tabs`) shows one panel per platform or language, in a page and in an article ([`docs/blocks.md`](../blocks.md#tabs)). A frontend that does not render it yet leaves it out of the page.

1. Create the first admin and an API token of type **Full access**, as in [Try the block options](#try-the-block-options): `read -rs TOKEN && export TOKEN`, and `ADMIN` as in [Try the block catalogue](#try-the-block-catalogue).
2. The catalogue lists the block with its options, the fields of a tab, its island and the bytes its icons add:

   ```bash
   curl -s 'localhost:1337/micelio/blocks?site=default' -H "Authorization: Bearer $ADMIN" \
     | jq -c '.data[] | select(.id == "tabs") | .group, (.options | map_values(.values)), (.schema.properties.items.items.properties | keys_unsorted), [.cost.island.id, .cost.island.budget, .cost.island.alternative], .cost.icons'
   # "both"
   # {"variant":["tabs","pills"],"iconStyle":["outline","filled"]}
   # ["itemId","label","body","icon"]
   # ["tabs","tabs",["items"]]
   # 97
   ```

3. A page takes pills with an icon, and a block with no `variant`, which starts as `tabs`:

   ```bash
   curl -s -g -X POST 'localhost:1337/api/pages?status=draft&populate[sections][on][shared.tabs][populate]=items' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Tabs","slug":"tabs","sections":[{"__component":"shared.tabs","variant":"pills","items":[{"label":"Linux","body":"Run `npm ci`.","icon":"map-pin"},{"label":"macOS","body":"The **same**."}]},{"__component":"shared.tabs","items":[{"label":"Only","body":"Text"}]}]}}' \
     | jq -c '.data.sections[] | [.variant, .iconStyle, (.items[] | [.label, .icon, (.itemId | type)])]'
   # ["pills","outline",["Linux","map-pin","string"],["macOS",null,"string"]]
   # ["tabs","outline",["Only",null,"string"]]
   ```

4. A heading in the body of a tab is refused, in a page and in an article, and the answer names the tab; so is a `variant` the block does not offer. Nothing is created:

   ```bash
   TABS() { curl -s -X POST "localhost:1337/api/$1?status=draft" \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d "{\"data\":{\"title\":\"No\",\"slug\":\"no-tabs\",\"$2\":[{\"__component\":\"shared.tabs\",$3}]}}" \
     | jq -c '[.status, .code, .item, .option // .detail]'; }
   TABS pages sections '"items":[{"label":"A","body":"Text"},{"label":"B","body":"Text\n\n### Deep"}]'
   TABS articles blocks '"items":[{"label":"A","body":"## Careful"}]'
   TABS pages sections '"variant":"accordion","items":[{"label":"A","body":"Text"}]'
   # [400,"tabsHeadingInvalid",1,"The tabs block at sections.0 has the h3 \"Deep\" on line 3 of the body of item 1; the body of a tab has no headings"]
   # [400,"tabsHeadingInvalid",0,"The tabs block at blocks.0 has the h2 \"Careful\" on line 1 of the body of item 0; the body of a tab has no headings"]
   # [400,"blockOptionInvalid",null,"variant"]
   ```

5. In the builder, open "Tabs": the palette lists **Tabs** under the writing blocks with the island badge, and typing _pestañas_ finds it. Select the first one: the panel shows **Variant**, **Icon style** and the two **Items**, and _What this costs the visitor_ says that the static site and feeds get the panels. An item shows **Label**, **Body** and the icon picker of **Icon**. Type `## Careful` in **Body** and save: the builder says why it is refused, and which item to fix, counted from 0 (item 0 is the panel's **Item 1**).

## Try the table of contents

`toc` (`shared.toc`) is a table of contents, in a page and in an article ([`docs/blocks.md`](../blocks.md#table-of-contents)). It stores no list. A frontend that does not render it yet leaves it out of the page.

1. Create the first admin and an API token of type **Full access**, as in [Try the block options](#try-the-block-options): `read -rs TOKEN && export TOKEN`, and `ADMIN` as in [Try the block catalogue](#try-the-block-catalogue).
2. The catalogue lists the block with its option, its fields and its cost, with no island:

   ```bash
   curl -s 'localhost:1337/micelio/blocks?site=default' -H "Authorization: Bearer $ADMIN" \
     | jq -c '.data[] | select(.id == "toc") | .group, (.options | map_values(.values)), (.schema.properties | keys_unsorted), [.cost.css, .cost.js, .cost.island]'
   # "both"
   # {"density":["comfortable","compact"]}
   # ["blockId","title","depth","density"]
   # [375,790,null]
   ```

3. A page takes one with a title and a depth, and one with neither, which gets depth 3:

   ```bash
   curl -s -g -X POST 'localhost:1337/api/pages?status=draft&populate[sections][on][shared.toc]=true' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Contents","slug":"contents","sections":[{"__component":"shared.toc","title":"On this page","depth":2,"density":"compact"},{"__component":"shared.toc"}]}}' \
     | jq -c '.data.sections[] | [.title, .depth, .density, (.blockId | type)]'
   # ["On this page",2,"compact","string"]
   # [null,3,"comfortable","string"]
   ```

4. A value `density` does not offer is refused, in a page and in an article, and nothing is created:

   ```bash
   TOC() { curl -s -X POST "localhost:1337/api/$1?status=draft" \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d "{\"data\":{\"title\":\"No\",\"slug\":\"no-toc\",\"$2\":[{\"__component\":\"shared.toc\",\"density\":\"dense\"}]}}" \
     | jq -c '[.status, .code, .option]'; }
   TOC pages sections
   TOC articles blocks
   # [400,"blockOptionInvalid","density"]
   # [400,"blockOptionInvalid","density"]
   ```

5. In the builder, open "Contents": the palette lists **Toc** under the writing blocks, and typing _índice_ finds it. Select the first one: the panel shows **Density** and **Title**. Its depth has no input there: change the title, save, and the Content Manager's form still shows the depth 2.

## Try the comparison

`comparison` (`shared.comparison`) shows options side by side, in a page and in an article ([`docs/blocks.md`](../blocks.md#comparison)). A frontend that does not render it yet leaves it out of the page.

1. Create the first admin and an API token of type **Full access**, as in [Try the block options](#try-the-block-options): `read -rs TOKEN && export TOKEN`, and `ADMIN` as in [Try the block catalogue](#try-the-block-catalogue).
2. The catalogue lists the block with its options, the fields of a row and its cost, with no island:

   ```bash
   curl -s 'localhost:1337/micelio/blocks?site=default' -H "Authorization: Bearer $ADMIN" \
     | jq -c '.data[] | select(.id == "comparison") | .group, (.options | map_values(.values)), (.schema.properties.rows.items.properties | keys_unsorted), [.cost.css, .cost.js, .cost.island]'
   # "both"
   # {"variant":["table","cards"],"width":["prose","wide","full"]}
   # ["itemId","feature","cells"]
   # [805,1186,null]
   ```

3. A page takes one with a cell of each value:

   ```bash
   curl -s -g -X POST 'localhost:1337/api/pages?status=draft&populate[sections][on][shared.comparison][populate][rows][populate]=cells' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Comparison","slug":"comparison","sections":[{"__component":"shared.comparison","variant":"cards","columns":[{"label":"Cloud","highlighted":true},{"label":"Your server"}],"rows":[{"feature":"Backups","cells":[{"value":"yes"},{"value":"partial"}]},{"feature":"Users","cells":[{"value":"text","text":"Up to 10"},{"value":"no"}]}]}]}}' \
     | jq -c '.data.sections[] | .variant, (.rows[] | [.feature, (.cells[] | [.value, .text])])'
   # "cards"
   # ["Backups",["yes",null],["partial",null]]
   # ["Users",["text","Up to 10"],["no",null]]
   ```

4. A row with another number of cells than the block has columns is refused, in a page and in an article, and so is a `text` cell with no text. Nothing is created:

   ```bash
   COMPARISON() { curl -s -X POST "localhost:1337/api/$1?status=draft" \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d "{\"data\":{\"title\":\"No\",\"slug\":\"no-comparison\",\"$2\":[{\"__component\":\"shared.comparison\",\"columns\":[{\"label\":\"A\"},{\"label\":\"B\"}],\"rows\":[{\"feature\":\"F\",\"cells\":$3}]}]}}" \
     | jq -c '[.status, .code, .reason, .detail]'; }
   COMPARISON pages sections '[{"value":"yes"}]'
   COMPARISON articles blocks '[{"value":"yes"},{"value":"no"},{"value":"no"}]'
   COMPARISON pages sections '[{"value":"yes"},{"value":"text","text":""}]'
   COMPARISON articles blocks '[{"value":"text"},{"value":"no"}]'
   # [400,"comparisonCellsInvalid","count","The comparison block at sections.0 has 1 cells in row 0, which is not its 2 columns"]
   # [400,"comparisonCellsInvalid","count","The comparison block at blocks.0 has 3 cells in row 0, which is not its 2 columns"]
   # [400,"comparisonCellsInvalid","text","The comparison block at sections.0 has no text in cell 1 of row 0, whose value is text"]
   # [400,"comparisonCellsInvalid","text","The comparison block at blocks.0 has no text in cell 0 of row 0, whose value is text"]
   ```

5. In the builder, open "Comparison": the palette lists **Comparison** under the writing blocks, and typing _comparativa_ finds it. Select the block: the panel shows **Variant**, **Width**, the two **Columns** and the two **Rows**; a column shows **Label** and a row **Feature**. Change the feature of a row and save: the Content Manager's form still shows its cells. Add a column, give it a label and save: the builder says why it is refused.

## Try the changelog

`changelog` (`shared.changelog`) is release notes, one entry per version, in a page and in an article ([`docs/blocks.md`](../blocks.md#changelog)). A frontend that does not render it yet leaves it out of the page.

1. Create the first admin and an API token of type **Full access**, as in [Try the block options](#try-the-block-options): `read -rs TOKEN && export TOKEN`, and `ADMIN` as in [Try the block catalogue](#try-the-block-catalogue).
2. The catalogue lists the block with its options, the fields of an entry and its cost, with no island:

   ```bash
   curl -s 'localhost:1337/micelio/blocks?site=default' -H "Authorization: Bearer $ADMIN" \
     | jq -c '.data[] | select(.id == "changelog") | .group, (.options | map_values(.values)), (.schema.properties.entries.items.properties | keys_unsorted), [.cost.css, .cost.js, .cost.island]'
   # "both"
   # {"width":["prose","wide","full"],"density":["comfortable","compact"]}
   # ["itemId","version","date","title","body","tags"]
   # [1895,610,null]
   ```

3. A page takes one, and answers its entries in the order they were written, here the oldest first:

   ```bash
   curl -s -g -X POST 'localhost:1337/api/pages?status=draft&populate[sections][on][shared.changelog][populate][entries][populate]=tags' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Releases","slug":"releases","sections":[{"__component":"shared.changelog","density":"compact","entries":[{"version":"1.0.0","date":"2026-03-02"},{"version":"1.1.0","date":"2026-05-04","title":"Search","body":"It **finds** pages.","tags":[{"value":"added"},{"value":"fixed"}]}]}]}}' \
     | jq -c '.data.sections[] | [.density, .width], (.entries[] | [.version, .date, .title, [.tags[].value], (.itemId | type)])'
   # ["compact","prose"]
   # ["1.0.0","2026-03-02",null,[],"string"]
   # ["1.1.0","2026-05-04","Search",["added","fixed"],"string"]
   ```

4. A heading in the body of an entry and a tag named twice in one entry are refused, and the answer names the entry; so is a value `density` or `width` does not offer. Nothing is created:

   ```bash
   CHANGELOG() { curl -s -X POST "localhost:1337/api/$1?status=draft" \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d "{\"data\":{\"title\":\"No\",\"slug\":\"no-changelog\",\"$2\":[{\"__component\":\"shared.changelog\",$3}]}}" \
     | jq -c '[.status, .code, .item, .option // .detail]'; }
   CHANGELOG pages sections '"entries":[{"version":"1"},{"version":"2","body":"Text\n\n### Deep"}]'
   CHANGELOG articles blocks '"entries":[{"version":"1","body":"## Careful"}]'
   CHANGELOG pages sections '"entries":[{"version":"1","tags":[{"value":"added"},{"value":"fixed"},{"value":"added"}]}]'
   CHANGELOG pages sections '"density":"dense"'
   CHANGELOG articles blocks '"width":"narrow"'
   # [400,"changelogHeadingInvalid",1,"The changelog block at sections.0 has the h3 \"Deep\" on line 3 of the body of item 1; the body of an entry has no headings"]
   # [400,"changelogHeadingInvalid",0,"The changelog block at blocks.0 has the h2 \"Careful\" on line 1 of the body of item 0; the body of an entry has no headings"]
   # [400,"changelogTagsInvalid",0,"The changelog block at sections.0 names the tag \"added\" twice in item 0; an entry names each tag once"]
   # [400,"blockOptionInvalid",null,"density"]
   # [400,"blockOptionInvalid",null,"width"]
   ```

5. In the builder, open "Releases": the palette lists **Changelog** under the writing blocks, and typing _novedades_ finds it. Select the block: the panel shows **Density**, **Width** and the two **Entries**; an entry shows **Version**, **Title** and **Body**. Its date and its tags have no input there: change the title of the second entry, save, and the Content Manager's form still shows them. Type `## Careful` in **Body** and save: the builder says why it is refused, and which item to fix, counted from 0.

## Try the plans of a pricing

A plan of `pricing` (`section.plan`) has a list of features, `featureItems`, a price per billing period, `prices`, and the optional `currency`, `priceNote` and `highlightLabel` ([`docs/blocks.md`](../blocks.md#pricing)). The stack stores what `micelio-cms` stores today, so the component still has `features`, `price` and `period` too, and a frontend that does not read the new fields yet renders only those three.

1. Create the first admin and an API token of type **Full access**, as in [Try the block options](#try-the-block-options): `read -rs TOKEN && export TOKEN`, and `ADMIN` as in [Try the block catalogue](#try-the-block-catalogue).
2. The catalogue lists the fields of a plan, with no `features`, `price` or `period`, and the island of the block:

   ```bash
   curl -s localhost:1337/micelio/blocks -H "Authorization: Bearer $ADMIN" \
     | jq -c '.data[] | select(.id == "pricing") | (.schema.properties.plans | (.items // .anyOf[0].items).properties | keys_unsorted), [.cost.island.id, .cost.island.kind, .cost.island.alternative]'
   # ["itemId","name","link","recommended","featureItems","prices","currency","priceNote","highlightLabel"]
   # ["pricing-toggle","data",["plans"]]
   ```

3. A page takes a plan with two prices and no currency, and one with a currency:

   ```bash
   curl -s -g -X POST 'localhost:1337/api/pages?status=draft&populate[sections][on][section.pricing][populate][plans][populate]=*' \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"data":{"title":"Plans","slug":"plans","sections":[{"__component":"section.pricing","variant":"cards","plans":[{"name":"Solo","price":"10","featureItems":[{"text":"Backups"},{"text":"SSO","included":false,"icon":"lock"}],"prices":[{"period":"month","amount":"10"},{"period":"year","amount":"100"}]},{"name":"Team","price":"20","currency":"EUR","priceNote":"from","highlightLabel":"Most chosen","prices":[{"period":"month","amount":"20"},{"period":"year","amount":"200"}]}]}]}}' \
     | jq -c '.data.sections[0].plans[] | [.name, .currency, (.prices | map([.period, .amount])), (.featureItems | map([.text, .included, .icon]))]'
   # ["Solo",null,[["month","10"],["year","100"]],[["Backups",true,null],["SSO",false,"lock"]]]
   # ["Team","EUR",[["month","20"],["year","200"]],[]]
   ```

4. The log of the CMS warns of the first plan only (`npm run dev:docker` prints the command that shows it):

   ```bash
   docker compose -f compose.dev.yml logs cms | grep -o '\[micelio\] the plan at .*'
   # [micelio] the plan at api::page.page sections.0.plans.0 has 2 prices and no currency; each amount renders as written until it has an ISO 4217 code
   ```

5. In Content Manager → Page, open "Plans" and expand the **Pricing** block: each plan has **featureItems**, **prices**, **currency**, **priceNote** and **highlightLabel**. In the builder, the palette lists **Pricing**, under **Conversion**, with the badge of a data island.

## Try the groups of a page

Every page section of the stack has the optional `group` key (`groupId` and `tone`), written into the stack's components from `test/fixtures/micelio-cms-components-with-ids.json` ([`docs/blocks.md`](../blocks.md#groups)). A save whose group is split into two runs, or whose members set two tones, is refused with `blockGroupInvalid`, naming the position. `section.reusable` is in the stack's page zone too, so a page references a reusable block of its site.

1. Create the first admin and an API token of type **Full access**, as in [Try the block options](#try-the-block-options): `read -rs TOKEN && export TOKEN`, and the `NEW` function of [Try the block catalogue](#try-the-block-catalogue).
2. A block of another group between two members of `band` splits it:

   ```bash
   NEW groups-split '{"__component":"section.cta","title":"A","variant":"banner","group":{"groupId":"band","tone":"accent"}},{"__component":"section.cta","title":"B","variant":"banner","group":{"groupId":"band","tone":"accent"}},{"__component":"section.cta","title":"C","variant":"banner","group":{"groupId":"other","tone":"raised"}},{"__component":"section.cta","title":"D","variant":"banner","group":{"groupId":"band","tone":"accent"}}'
   # 400, application/problem+json: "code":"blockGroupInvalid","reason":"split","groupId":"band","position":3,
   # "member":{"zone":"sections","position":1,...},"between":{"zone":"sections","position":2,...}
   # "detail":"Not saved: the group \"band\" would be split. The cta block at sections.2, outside it, sits between sections.1 and sections.3."
   ```

3. Two members of one group with different tones: the same with two blocks of `band`, one `raised` and one `accent`, answers `"reason":"tone"`, `"position":1`, `"groupTone":"raised"` and `"tone":"accent"`. No page is created by either.
4. A group of one, and a member whose own `tone` option differs from its group's, are accepted (201), and the member keeps its own `tone` as stored:

   ```bash
   NEW groups-ok '{"__component":"section.cta","title":"Solo","variant":"banner","group":{"groupId":"solo","tone":"accent"}},{"__component":"section.cta","title":"Own","variant":"banner","tone":"raised","group":{"groupId":"band","tone":"default"}},{"__component":"section.cta","title":"Next","variant":"banner","group":{"groupId":"band","tone":"default"}}'
   # 201
   ```

5. In Content Manager → Page, a section shows **group** as an optional component with **groupId** and **tone**: give two consecutive sections the same `groupId` and different tones and **Save**: Strapi's `ValidationError` carries `blockGroupInvalid` in `error.details`, and nothing is saved.

## Try the icon field

The custom field `micelio.icon` ([docs/guide/icons.md](../guide/icons.md)) is on the stack's **Note**
(`docker/cms/src/api/note/`). The image holds `@micelio/icons`, with its glyphs built, so a change to
`packages/icons/` needs a new image: `npm run dev:docker -- down`, then `npm run dev:docker`.

1. Create the first admin, as above. In Content Manager → Note, create a note: the **icon** field is
   a dashed row with **Choose an icon** (an optional icon left empty renders nothing).
2. Select the row: a dialog opens under it with the search focused, the chips (**All**, five
   categories, **More**), a list of glyphs six to a row, and a footer that reads
   _5,233 of 5,233_ and _Tabler 3.51.0_ (the list shows the first 120; **Show more icons** adds more).
3. Type `rayo`: _Bolt_ is in the list though the admin is in English (the Spanish label is searched
   too). Type `thunder` (one of Tabler's tags): the same glyph. Pick it with the mouse. The field
   shows the glyph, **Bolt** and `bolt`. **Save**, reload: it is still there.
4. Press `Enter` on the field: the dialog opens on the search. `↓` enters the list, the arrows move
   (`↑` from the first row returns to the search), `Enter` picks, `Esc` closes and keeps the old
   icon, with the focus back on the row.
5. Press **Remove the icon** (the × in the row) and **Save**: the field is the dashed row again and
   the entry stores `null`.
6. Set the language of your profile to Español and reload: the field, the dialog and the count
   (_5.233 de 5.233_) are in Spanish. `rayo` finds _Rayo_; a name with no Spanish label, such as
   `abacus`, shows and matches its English label.
7. Send a value that is not in the catalogue. Create a **Full access** token in Settings → API
   Tokens, and with the `documentId` of the default site:
   `curl -s -X POST 'localhost:1337/api/notes' -H "Authorization: Bearer <token>" -H 'Content-Type: application/json' -d '{"data":{"title":"x","icon":"not-an-icon","site":"<documentId>"}}'` answers `400` with
   `application/problem+json`, `"code":"iconInvalid"` and `"field":"icon"`. With `"icon":"bolt"` it
   is `201`.
8. The route the picker reads: `curl -s 'localhost:1337/micelio/icons?site=default&q=rayo&locale=es' -H "Authorization: Bearer <admin jwt>"`
   answers the entry `bolt` with `"label":"Rayo"` and `"source":"core"`; an unknown `site` is `404`
   `unknownSite`. The admin's own token is the one the browser sends (the **Network** tab shows it).

## Try export and import

The plugin's **Export and import** and **About Micelio** pages, in the admin at `http://localhost:1337/admin/plugins/micelio/_export-import` and `.../about`.

1. In **Content Manager → Site**, create a second site: name `Second`, slug `second`, `modules` all off. Leave the hosts empty.
2. Open **Micelio → Export and import**. With the site **Example Site (default)** chosen, leave the four checkboxes on and press **Prepare the export**. The row under **Previous exports** goes from _Waiting_ to a **Download** button; press it and keep the `.micelio.tar.gz`.
3. Choose the site **Second**. Under **Import into Second** choose the file. The page shows **Dry run · nothing written yet**: with the default policy _Skip_ it says that the file's entries belong to another site of this CMS, and _Import_ is disabled. Choose **Keep both**: the table lists, per kind, how many entries are in the file and how many would be created, updated and skipped. Nothing is written yet (check the **Second** site's entries in the Content Manager: none).
4. Press **Import n items**. The report under **Import report** repeats the table's _Create_ figures as _created_. The entries are now in **Second**, and **Example Site** keeps its own.
5. Choose the same file again with **Keep both**: the dry run says _Skip_ for every kind and _Import_ is disabled (`0 items`): importing twice changes nothing.
6. Try **Update** on **Example Site**: choose the file for it; the entries it already has show under _Update_ or _Skip_.
7. Open **Micelio → About Micelio**: versions, the connected frontend with _OK_, the diagnostics block and **Copy diagnostics**. Paste the clipboard anywhere: it holds versions and counts, no email, token or content.
8. The update check: `docker compose -f compose.dev.yml logs cms` shows no line for it; to see what leaves the CMS, run the stack with `MICELIO_UPDATE_CHECK=false npm run dev:docker` and press **Run checks again**: the _Update available_ row says the check is off, and `docker compose -f compose.dev.yml exec cms sh -c 'ss -tn | grep -c :443'` stays at `0` (the only other connection is to the frontend, on port 8080). With the default, the row says whether the release feed answered.

## Try the Sites page

The stack loads the fixture plugin of the suites (`test/strapi/app/src/plugins/extension-fixture/`, from `docker/cms/config/plugins.js`): a page, a site section with a panel, a second section whose panel is not registered, checks for the Status page and an export section. **Micelio → Sites** is in the first group of the sub-navigation, right after **Status**.

1. In the admin, open **Settings → Administration panel → Roles**, create the role `Sites reader` and give it only **Content Manager → Site → Read** (every field and the `en` locale). Invite a second admin user with that role (**Users → Invite**; the invite link is in the CMS log if no mail is set up).
2. In **Content Manager → Site**, open the default site and give it two host names (`demo.example.test` and `www.demo.example.test`) and, in **Theme**, a **Theme id** `bogota` and a **Theme version** `1.0.0`. Save. Create a second site, **Landing**, slug `landing`, host `landing.example.test`, `modules` all off, theme `starter` `1.2.0`.
3. As your super admin, open **Micelio → Sites**. The subtitle reads "2 sites served by this CMS…". The table lists **Example Site** first with the **Default** badge, its slug in monospace, its hosts one per line and its theme, then **Landing**. Type `landing`, then `www.demo` and `EXAMPLE` in the search: the table keeps the sites whose name, slug or host contains it, whatever the case; clear it.
4. Press the pencil of **Landing**: the card below shows **Landing**, focus is on its title, and the form holds its name, slug, hosts, default locale and **Default site** (unchecked). Change the name to `Landing page` and press **Save**: "Saved." shows, and the table and the card's title show the new name. Reload: the values are as you saved them. In **Content Manager → Site → Landing page** its other fields (description, tagline, theme) are as they were.
5. Put `demo.example.test` in the hosts of **Landing page** and press **Save**: the page says that another site already has the host, next to the form, and nothing is written.
6. **Create new site** (the page header) opens the Content Manager's create view; **Export site** (the card's header) opens **Export and import** with that site chosen.
7. Under the form there are two boxes in the card. **Fixture profile** shows `Profile panel of default: handle unset, editable`: it is the panel the fixture registered with `apis.registerSitePanel`. **Fixture without a panel** says that the plugin that registered the section has not provided its panel, and **Edit the section in the Content Manager** opens the entry.
8. In **Content Manager → Site**, open the site: **Fixture profile** is a component field. Set its `handle` to `@example`, save, and reload **Sites**: the panel shows `handle @example`.
9. Sign in as the `Sites reader`: **Micelio → Sites** shows the table and the card with its fields read only, and no **Save**, **Create new site** or **Export site**, and no box. Its browser's network tab shows no request for the fixture's panel module (`window.fixtureProfilePanelLoads` is `undefined` in the console).
10. Give that role **Fixture → Read the fixture** (under **Plugins**): both boxes appear, the panel reads `read only` until the role may also update the **Site** type. Give it **Site → Update** and **Site → Create** too: **Save** and **Create new site** show.
11. The fixture's other points show too: **Micelio → Fixture page** (a heading), the **Fixture checks** card of the Status page after **Run host check**, and **Fixture members** among the sections of **Export and import**.
12. Set the language of your profile to Español and reload: the page, its form and the fixture's labels are in Spanish.

## Try the Themes page

The page reads the frontend's theme status and catalogue, which only a `micelio` image built from `main` at or after bogd3v/micelio#993 serves, and a card's name, modes, variants and checks, which only one at or after bogd3v/micelio#1018 answers: build one ([Use a local build of the frontend](#use-a-local-build-of-the-frontend)) and start the stack with `FRONTEND_IMAGE=micelio:local npm run dev:docker`. The stack's `GET /api/site-setting` answers the default site's theme pin and its installed list (`docker/cms/src/api/site-setting/controllers/site-setting.js`), so the frontend switches to what the page activates and installs the themes of the list. [themes-page.md](themes-page.md) describes the page.

The stack's frontend has a theme store (`MICELIO_THEME_STORE`, on the volume `theme-store`), so it installs a data-only theme of the registry that a pin names: `curl -s localhost:3000/api/theme/status | jq .available.registry` answers `"install": true`. A pin of a theme with code that the frontend's image was not built with (**Theme id**, **Theme version** and **Theme digest**, saved as your super admin) is refused: open the site, and again after a minute, and `curl -s localhost:3000/api/theme/status | jq -r .error.rule` prints `code`.

1. As your super admin, open **Micelio → Themes** (group **Site**). The **Site** picker is beside the title, and the subtitle says which theme **Example Site** runs, in bold (`bogota` on a new stack). The tab **Installed** is open: `bogota` is **Active**, with **Customize** (it opens **Customize** for `?site=default`) and **Admission report** (a dialog with the report's summary), and `starter` has **Preview on Example Site** and **Admission report**; no card of this tab has **Activate**. The tabs **Available in the registry** and **Updates** list what the frontend's catalogue holds, or why it could not read the registry. Put the page beside `Themes.dc.html` at 1280 × 980: it differs only by what the issue (#288) leaves out.
2. Press **Preview on Example Site** of `starter`. The theme preview opens full screen, with no sub-navigation, its title **Preview <name> <version> on Example Site** naming `starter` as its catalogue does; it shows a seeded page, the newest draft of a page type (the **Page** select lists one per type), twice: **Current · bogota** and **Candidate · starter**. In the browser's **Network** tab, the two `POST /micelio/preview/token` requests differ only in `theme` (`{"id":"starter","version":…}` in one); no frame's address names the theme. Press **Candidate only** and **Phone**: no request is made. Check **As static site**: both frames load again. **What changes** says **No rebuild**; in **Customize**, set the accent of a mode of `bogota` that `starter` does not have (the chips of `starter`'s card on **Themes** list its modes) and preview `starter` again: **What changes** says that one override does not apply, with a link to **Customize**. Put the page beside `ThemePreview.dc.html` at 1280 × 980: it differs only by what the issue (#289) leaves out.
3. Press **Activate on Example Site**. The page says it waits for the frontend. The frontend reads the pin only when it renders a page, after its cache of the site settings (60 seconds) expires: open `http://localhost:3000` (the page's **Open the site**), and again after a minute. The page then says "The frontend now renders starter", and the site renders in `starter`. `curl -s localhost:3000/api/theme/status` answers `"active":{"id":"starter",…}`.
4. Back on **Themes**, `starter` is **Active** and the bar says the last activation replaced the default theme (a new stack's site has no pin). Press **Revert to the default theme** and open the site again after a minute: the page says the frontend renders the default theme, and `http://localhost:3000` is in `bogota` again.
5. `docker compose -f compose.dev.yml logs cms | grep 'theme'` shows one `info` line for the activation and one for the revert. In **Content Manager → Site → Example Site → Theme**, **Theme id**, **Theme version** and **Theme digest** are empty again.
6. On **Available in the registry**, a theme that ships code and that the image was not built with shows **Needs an image built with it** and a note on what the operator does, with no **Install** and no **Preview**. Its preview, opened by its address (`/admin/plugins/micelio/themes/preview?site=default&theme=<id>&version=<version>`), shows **Needs a rebuild** and no **Activate on Example Site**. Choose another site in **Site** (create one in the Content Manager): the page says that the frontend reads the default site's theme only.
7. As a role without **Change the theme of a site** (Settings → Roles → Plugins → Micelio), the sub-navigation has no **Themes**, and `curl -s localhost:1337/micelio/themes -H "Authorization: Bearer <that user's admin jwt>"` answers `403` `themesForbidden`. Give that role the permissions to read and edit **Site** in the Content Manager. In **Content Manager → Site → Example Site → Theme**, saving another **themeId** is refused and nothing is stored; saving another **defaultMode** works and the theme stays. Save an accent in **Micelio → Customize** as your super admin. Signed in as the role, **Customize** shows the field of that accent and saves another colour in it; it shows no field for a mode without a saved accent, because the role may not preview the site. As your super admin, the same change of **themeId** is saved.
8. On **Available in the registry**, a data-only theme that is not held has **Install** and **Install it to preview it on your pages**. This step needs a registry that has a data-only version: a theme that ships code cannot be installed. As your super admin, press **Install** on it: without a reload the counter reads **1 of 8** and the card **Waiting**. Open the site (the card's **Open the site**), and again after a minute if it still waits: the card says **Installing**, with no button, which may be too short to see, then **Installed**, with **Preview**, **Activate** and **Remove**, or **Install failed** or **Trying again** with the frontend's reason, with **Remove**. Press **Remove**, then **Cancel**: nothing changes. Press it again and confirm: the theme leaves the list and the focus is on **Themes in the registry**. `curl -s localhost:3000/api/theme/status | jq .pins` answers `[]` once the site has been opened after a minute. After `docker compose -f compose.dev.yml stop frontend` and a reload, a card of the list says **Unknown** and keeps **Remove**. To start the frontend again, run `docker compose -f compose.dev.yml --env-file .env.docker rm -sf media-forward` and then `npm run dev:docker`: `media-forward` lives in the frontend's network, which a stop replaces. As a role that may edit **Site** and lacks **Change the theme of a site**, removing an entry of **installed** in the Content Manager and saving is refused. The server refuses a theme with code whatever sends it: with your admin session's token in `$JWT` (the `Authorization` header of any request of the admin) and the id and version of a theme that **Needs an image built with it**, this answers `409` `themeRebuildRequired`:

   ```bash
   curl -s -X POST localhost:1337/micelio/themes/add -H "Authorization: Bearer $JWT" \
     -H 'Content-Type: application/json' -d '{"id":"<id>","version":"<version>"}'
   ```

9. Install and activate, with the same kind of theme off the list. On its card, press **Install and activate**: the dialog says that it joins the themes of **Example Site** (**1 of 8**), and that the site switches while the page stays open. Confirm, open the site, and again after a minute: the card goes to **Installed**, the page says that it waits for the frontend to switch, and after another view of the site that the frontend renders the theme. Meanwhile **Activate**, **Install and activate** and **Revert** are disabled on every card, and **Install** and **Remove** are not. `http://localhost:3000` renders in the theme, whose card has no **Activate** and cannot be removed. Press **Revert to the default theme** and open the site after a minute: it is in `bogota` again, and the theme stays on the list with **Activate** and **Remove**. For the preview, take a theme off the list and open it by its address (step 6): its button is **Install and activate**, with the same dialog. Confirm and choose another page of the admin before the theme is installed: the site keeps its theme, and the card offers **Activate** once it is installed. After `docker compose -f compose.dev.yml stop frontend` and a reload, **Activate** on a card of the list is disabled, with the reason beside it.
10. A static site ([themes-page.md](themes-page.md#static-sites)). In **Content Manager → Site**, create a second site, **Landing**, slug `landing`, with the **url** `http://localhost:4210`. A small server inside the `cms` container plays its static host, since `localhost` is that container for the CMS:

    ```bash
    docker compose -f compose.dev.yml exec -d cms node -e '
      const theme = { id: "sendero", version: "2.1.0", digest: "f".repeat(64), packageDigest: "sha256:" + "a".repeat(64), source: "installed" }
      require("http").createServer((request, response) => {
        const isFile = request.url === "/_micelio.json" && !require("fs").existsSync("/tmp/no-build-file")
        response.writeHead(isFile ? 200 : 404).end(isFile ? JSON.stringify({ theme }) : "")
      }).listen(4210, "127.0.0.1")'
    ```

    On **Themes**, choose **Landing**: the page says **Landing is a static site**, names `sendero 2.1.0` and says that a build does not read the pin of a site that is not the default. No card has **Install** or **Activate**. After `docker compose -f compose.dev.yml exec cms touch /tmp/no-build-file` and a reload, it says that the frontend did not answer. End with `docker compose -f compose.dev.yml exec cms rm /tmp/no-build-file`: the container keeps that file, also after a restart, and the next run of this step would not find the build file. A restart of the container stops the small server.

11. **What it ships.** Back on the default site, on **Installed**, the card of `starter` has **What it ships**: the header's chips, **This package ships code** when the theme has a slot component (the `starter` of a current `micelio` has one, its `ThemeMark`), seven slots, the images of its drawings, the structure, modes, fonts, languages and package. `bogota` shows components and, having no drawing, no **Drawing** column. On **Available in the registry**, the same link of a data-only theme that is not installed shows **declared by the registry** and **Known once the theme is installed**; it shows file names and sizes, with no image, only when the theme has an admission report, and without one that line stands for the slots too. Once it is installed (step 8), the page shows its drawings. A theme with code that the image was not built with has this link alone and says that the registry does not say which slots. After `docker compose -f compose.dev.yml stop frontend`, a reload of the page says that the frontend did not answer, with **Try again**. Cards carry **data-only · N slots** where a data-only theme fills a slot with a drawing or CSS.

## Try the Customize page

**Micelio → Customize** edits what a site owner may change without touching the theme
(`docs/guide/customize.md`). The AA result of an accent needs a frontend with the contrast route,
`GET /_micelio/contrast` (bogd3v/micelio#737, in `main` from bogd3v/micelio#1000 on): while the
`edge` image predates it, build one ([Use a local build of the frontend](#use-a-local-build-of-the-frontend)).
With an older one the page still works, and its chips say the contrast was not checked.

1. Bring the stack up with that image and create the first admin. The page is in the **Site**
   group of the sub-navigation, before **Export and import**. It edits the default site, in `en`;
   its contrast check previews the site's most recently updated seeded page, in a frame that is
   never shown.
2. Change the **Name** and the **Tagline**, turn **Search** off, and press **Save**: "Saved."
   shows. Reload `http://localhost:3000/` after a minute at most (the frontend keeps the site
   settings for up to 60 seconds): the header shows the new name and no search button. The
   frontend of `main` at bogd3v/micelio#1000 does not show the tagline anywhere; it is stored, as
   **Content Manager → Site** shows. Turn **Search** on again and save: the button is back.
3. In **Theme and colours** there is a chip per mode of the frontend's theme. Type a light accent
   that fails on a light surface, `#9fd6a8`, in the accent of the light mode (**Accent of dia** with
   the frontend's default theme, whose modes are `dia` and `noche`): about a second later its chip
   says the site would show another shade, the line above **Save** names the mode, the pair
   (`accent on surface`), its ratio and the minimum, and **Save** is off. Press **Use #…**: the
   chip reads **AA** and **Save** is on again. Save, reload the frontend: its accent (links,
   buttons) is that shade: the page's `<style id="theme-overrides">` sets `--accent` to it.
   **Remove the accent of dia** and save to go back to the theme's.
4. **Open with live preview**, at the top of the page, opens the customizer of the site (the
   address is `customize/live?site=default&locale=en`). The frame on the right shows the seeded
   page the contrast check uses, rendered by the frontend in the site's default mode; the top bar
   has a tab per mode (`dia`, `noche`) and reads "no mode changed". Choose **noche** (or press the
   arrow keys on the tabs) and type an accent, `#ff7a00`: about a second after you stop typing the
   frame loads once more with it (in the browser's network panel one `POST
/micelio/preview/token`, whose body carries `accentOverrides`, and one `/_preview?token=…`
   in the frame; none while you type), the bar reads "1 of 2 modes changed · not saved" and the
   contrast matrix of `noche` shows the frontend's pairs for it. Switch the frame to the dark mode
   with the site's own switch to see it. Type an accent that fails there, `#1a1a1a`: the result
   says the site would show another shade, the box at the bottom names the mode, the pair, its
   ratio and the minimum, and **Save** is off. Press **Use #…**, then **Save**: "Saved.", and the
   bar reads "no mode changed". After a minute (the site settings cache) and the page's ISR window,
   `http://localhost:3000/` in the dark mode uses that accent. **Reset to theme** and **Save** to go
   back; change an accent and press **Discard**: the field is the saved one again and the frame
   loads a token with no accents. With a change not saved, **Escape** asks before it closes;
   **Close** returns to this page, on the same site.
5. **Display font** offers the theme's default and the five shipped fonts; **Default mode** the
   theme's default and the modes the contrast route lists. Choose `newsreader` and `noche` and
   save: after a minute the frontend's titles are in Newsreader and a new visitor gets the dark
   mode (`data-mode-default="noche"` on `<html>`).
6. **Choose from the media library** picks the logo from Strapi's dialog; fill **Author's name**
   and **Author's URL**; **Add a link**, choose `mastodon` (the list holds the networks of
   `micelio-site.social-link` only) and give it a URL. Save, and after a minute the frontend's
   footer shows the author and the link, with `rel="me"`, and its structured data the logo
   (`"logo":{"@type":"ImageObject",…}` in the page's source; the default theme draws its own mark
   in the header). A URL without `http://` or `https://` keeps **Save** off and says why.
7. In **Settings → Internationalization** add `es`. On **Customize**, choose `es` in **Locale**:
   the page says the site has no `es` version yet, with no form and no **Save**. Open the default
   site in **Content Manager**, switch it to `es` and save a Spanish name. On **Customize**,
   choose `es` again: the
   name, tagline and description are the Spanish ones; change the tagline and save. Back in `en`,
   the English tagline is as it was.
8. In **Settings → Administration panel → Roles**, create a role with **Content Manager → Site →
   Read** and **Content Manager → Page → Read** (every field, both locales) and **Preview drafts on
   the frontend**, and nothing else. Signed in with it, **Customize** shows every field read only,
   the chips with their result, and no **Save** or **Discard**. Take **Preview drafts on the
   frontend** away: the chips say the contrast was not checked because the role may not preview.
   Take **Page → Read** away too: they say the site has no page the role may read to preview.
9. Stop the frontend (`docker compose -f compose.dev.yml stop frontend`) and reload the page: the chips
   say the frontend did not answer the check, and a change of the tagline still saves. Start it
   again with `docker compose -f compose.dev.yml restart frontend`, which also restarts the forward
   that lives in its network.
10. Set the language of your profile to Español and reload: the page is in Spanish.
11. At 1280 × 800 and 1920 × 1080, open the customizer and scroll the contrast matrix to its last
    row: the panel scrolls on its own, the frame and the bar stay in view and the page does not
    scroll. Then, with the keyboard, `Shift+Tab` from the accent field twice (past the mode's tab
    panel): the whole panel is outlined, and `Page Down` and `End` scroll it.

## Try the redirects in an archive

The redirects of a site travel in its archive (`redirects.json`,
[export format](../export-format.md#redirects)). This starts from the stack as it is, whatever
the sections above left in it.

1. In **Content Manager → Site**, create a third site: name `Third`, slug `third`, `modules` all
   off, no hosts.
2. In **Content Manager → Redirect**, create three entries (they have no draft, so **Save** is
   enough): `from` `/old-a`, `to` `/new-a`, `entryLocale` `en`, `site` Example Site; `from`
   `/old-b`, `to` `/new-b`, `entryLocale` `en`, `site` Example Site; and `from` `/old-a`, `to`
   `/mine`, `entryLocale` `en`, `site` Third.
3. Open **Micelio → Export and import**. With **Example Site (default)** chosen, press **Prepare
   the export** and **Download** the file, as in the section above.
4. Choose the site **Third**, choose the file under **Import into Third**, choose **Keep both**
   and press **Import n items**.
5. Read the redirects of **Third** from the content API. In Settings → API Tokens create a token
   of type **Full access**; type it at the prompt (nothing is echoed) and keep it out of any file:

   ```bash
   read -rs TOKEN && export TOKEN
   curl -s -H "Authorization: Bearer $TOKEN" 'localhost:1337/api/micelio/redirects?site=third' \
     | jq -c '.data[] | {from, to, locale}'
   # {"from":"/old-a","to":"/mine","locale":"en"}
   # {"from":"/old-b","to":"/new-b","locale":"en"}
   ```

   `/old-b` came with the archive. `/old-a` kept the target `/mine` that **Third** had: a
   redirect whose address the site already redirects is not overwritten.

6. Example Site keeps its own two:

   ```bash
   curl -s -H "Authorization: Bearer $TOKEN" 'localhost:1337/api/micelio/redirects?site=default' \
     | jq -c '.data[] | {from, to, locale}'
   # {"from":"/old-a","to":"/new-a","locale":"en"}
   # {"from":"/old-b","to":"/new-b","locale":"en"}
   ```

   (The list may hold more if you ran [the page settings](#try-the-page-settings) before.) A
   redirect that leaves the site is skipped and reported by the import; the suite
   `test/strapi/site-redirects.test.ts` covers it, because the page does not write an archive
   with one.

## Try the preview with curl

To see what the routes do, one by one, play the frontend with `curl`. The seed gives you a custom API token for it, `PREVIEW_API_TOKEN` in `.env.docker`; load it without printing the file. A `.env.docker` written before the preview existed lacks it: run `npm run dev:docker -- down`, delete `.env.docker` and start again.

1. Open `http://localhost:1337/admin` and create the first admin.
2. The seed has set the default site's **url** to `http://localhost:3000`. (Without a `url` the token route answers `previewUnavailable`: clear it in Content Manager → Site to see it.)
3. In Content Manager → Note, create a note with any title; in the **Site** field pick the default site (the form does not preselect it). Copy its `documentId` from the URL.
4. Log in on the API, ask for a preview token and read it from the URL (the password is the one you chose; nothing here is written to a file):

   ```bash
   export PREVIEW_API_TOKEN=$(grep '^PREVIEW_API_TOKEN=' .env.docker | cut -d= -f2)
   ADMIN=$(curl -s -X POST localhost:1337/admin/login -H 'Content-Type: application/json' \
     -d '{"email":"<your email>","password":"<your password>"}' | jq -r .data.token)
   URL=$(curl -s -X POST localhost:1337/micelio/preview/token -H "Authorization: Bearer $ADMIN" \
     -H 'Origin: http://localhost:1337' -H 'Content-Type: application/json' \
     -d '{"uid":"api::note.note","documentId":"<documentId>"}' | jq -r .data.url)
   echo "${URL%%\?*}"          # http://localhost:3000/_preview
   TOKEN=${URL#*token=}
   ```

5. Exchange it once, as the frontend would, and keep the grant:

   ```bash
   EXCHANGE() { curl -s -X POST localhost:1337/api/micelio/preview/exchange \
     -H "Authorization: Bearer $PREVIEW_API_TOKEN" -H 'Content-Type: application/json' -d "{\"token\":\"$TOKEN\"}"; }
   ANSWER=$(EXCHANGE)
   echo "$ANSWER" | jq 'del(.data.grant)'
   GRANT=$(echo "$ANSWER" | jq -r .data.grant)
   ```

   It answers `200` with `{ "data": { "grant", "expiresAt", "adminOrigin": "http://localhost:1337", "contentType": "api::note.note", "documentId": …, "locale": null } }`.

6. Run `EXCHANGE` again: `404` with the `code` `previewRefused`. The token is used up.
7. Read the draft by grant: it answers the note, and only that note.

   ```bash
   curl -s "localhost:1337/api/micelio/preview/draft?documentId=<documentId>" \
     -H "Authorization: Bearer $PREVIEW_API_TOKEN" -H "X-Micelio-Preview-Grant: $GRANT" | jq .data.title
   ```

   With the `documentId` of another note the answer is the same `404` `previewRefused`.

8. Log out of the admin (`curl -s -X POST localhost:1337/admin/logout -H "Authorization: Bearer $ADMIN"`) and repeat step 7: `404`. Remove the **url** of the site and repeat step 4 with a new login: `409` `previewUnavailable`.
9. In Settings → Administration Panel → Roles, the **Editor** role shows **Preview drafts on the frontend** under Plugins → Micelio; without it, the editor's request in step 4 gets `403` `previewForbidden`.
10. Look for the token and the grant in the CMS log: `docker compose -f compose.dev.yml logs cms | grep -c "$TOKEN"` prints `0`.

## Try the republish

An edit of a live entry goes online with the transition `published → published` (ADR-0017, amendment of 2026-10-25). `docker/cms/src/api/article/` is a fixture type with the editorial workflow. The Content Manager cannot publish it, so you move it with `POST /micelio/transitions`, and read the content API with the frontend's token (`FRONTEND_API_TOKEN` in `.env.docker`; load it without printing the file).

1. Open `http://localhost:1337/admin` and create the first admin (the Super Admin). In Settings → Administration Panel → Users, invite a second user with the **Author** role and one with the **Editor** role, and set their passwords from the registration links (or use the Super Admin alone and skip step 9).
2. In Content Manager → Article, create an article titled `First`; in the **Site** field pick the default site (the form does not preselect it). Save, and copy its `documentId` from the URL.
3. Publish it the way the workflow does, as the Super Admin:

   ```bash
   export FRONTEND_API_TOKEN=$(grep '^FRONTEND_API_TOKEN=' .env.docker | cut -d= -f2)
   ADMIN=$(curl -s -X POST localhost:1337/admin/login -H 'Content-Type: application/json' \
     -d '{"email":"<your email>","password":"<your password>"}' | jq -r .data.token)
   MOVE() { curl -s -X POST localhost:1337/micelio/transitions -H "Authorization: Bearer $ADMIN" \
     -H 'Content-Type: application/json' -d "{\"uid\":\"api::article.article\",\"documentId\":\"<documentId>\",\"to\":\"$1\"}"; }
   LIVE() { curl -s -o /dev/stdout -w ' [%{http_code}]\n' localhost:1337/api/articles/<documentId> \
     -H "Authorization: Bearer $FRONTEND_API_TOKEN" | jq -c '[.data.title, .data.publishedAt]' 2>/dev/null; }
   MOVE in_review; MOVE published; LIVE
   ```

   `LIVE` answers `"First"` and its `publishedAt`.

4. In Content Manager, change the title to `Second` and save. `LIVE` still answers `"First"`: the edit sits in the draft.
5. In a second terminal, poll the live version: `while true; do curl -s -o /dev/null -w '%{http_code} ' localhost:1337/api/articles/<documentId> -H "Authorization: Bearer $FRONTEND_API_TOKEN"; sleep 0.05; done`. Then, in the first, run `MOVE published`. It answers `from` and `to` both `published`. The poll prints `200` throughout and never `404`.
6. `LIVE` answers `"Second"` and a later `publishedAt`. The editorial `state` of the entry is still `published`; Content Manager shows who published it (you) and who reviewed it (unchanged).
7. Edit the title to `Third` and save. In Content Manager press **Publish** on the entry: it is refused (`403`), and `LIVE` still answers `"Second"`.
8. `MOVE draft` takes the entry down (`published → draft`) and `LIVE` answers `404`; then `MOVE published` answers `409` `editorialTransitionInvalid`: a draft goes through review first, and the republish is only for an entry that is live.
9. Log in as the Author and run `MOVE published` with their token on a live entry: `403` `editorialTransitionForbidden`, and `LIVE` is unchanged. The Editor gets `200`.
10. To remove the transition for a role, set the **editorialPolicy** of the default site (Content Manager → Site) to `{ "published->published": ["strapi-super-admin"] }`: the Editor now gets `403`.

The hooks are covered by the suite only (`test/strapi/hooks.test.ts`); this stack has no plugin that records them.

## Try a reusable block

Publishing a reusable block measures each published page that shows it, with the block's draft in place, and is refused, naming the page, when one would go over its budget ([budgets.md](budgets.md#a-reusable-block)). The stack's page type has `section.reusable`, so a page there references a reusable block. It needs a frontend whose weight route answers `measure=reference` (bogd3v/micelio#977): `FRONTEND_IMAGE=<an image of micelio with it> npm run dev:docker`.

1. Create the first admin and log in on the API as in [Try the page budget](#try-the-page-budget), step 4, with a helper that names the type:

   ```bash
   MOVE() { curl -s -w '\n%{http_code}\n' -X POST localhost:1337/micelio/transitions \
     -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' \
     -d "{\"uid\":\"$1\",\"documentId\":\"$2\",\"locale\":\"en\",\"to\":\"$3\"}"; }
   ```

2. In Content Manager → Reusable block, create one named `Banner` with one **cta** section whose text is short (a text section is not offered: `rich-text` left the catalogue for `prose`, an article block), pick the default site, save and copy its `documentId`. `MOVE plugin::micelio.reusable-block <block> in_review`, then `… published`: `200`, and nothing is measured (no page shows it yet).
3. In Content Manager → Page, open "Open source, in plain words", add a **reusable** section that points to `Banner`, save, and publish the page: `MOVE api::page.page <page> in_review`, then `… published` (`200`).
4. List the pages that show the block: `curl -s localhost:1337/micelio/reusable-blocks/<block>/used-on?locale=en -H "Authorization: Bearer $ADMIN" | jq`. It answers the page, `published: true`, and `meta.total` 1.
5. Make the block heavy: paste the long text of "A heavy page" into the cta's text and save. `MOVE plugin::micelio.reusable-block <block> published` answers `409` `pageOverBudget`, with `page` naming "Open source, in plain words" and the blocks of that page, heaviest first. `Banner` stays published with its short text, and the page is unchanged (Content Manager shows the same state and update time).
6. Put the short text back and save: the same `MOVE` answers `200`.
7. Point the default site's **url** at `http://localhost:3999` (as in the page budget, step 6), save the block again and publish it: `409` `previewUnavailable` with `page`. Put `http://localhost:3000` back.
8. `MOVE plugin::micelio.reusable-block <block> draft` unpublishes it with no weight request.

## Edit the plugin

`server/`, `admin/` and `contract/` are mounted into the `cms` container. A process there rebuilds `dist/` when you save a file and restarts Strapi, which takes about ten seconds; reload the admin afterwards. You never rebuild the image, except when `package.json` or `package-lock.json` change: run `npm run dev:docker` again, which rebuilds it.

## Read the logs

```bash
docker compose -f compose.dev.yml logs -f cms
```

Replace `cms` with `db`, `frontend`, `media-forward` or `theme-store`. Without a name you get all of them.

## Reset

```bash
npm run dev:docker -- down
```

This stops the stack and deletes its volumes, so the database is gone, with the admin account you created, and so are the themes the frontend installed. The next `npm run dev:docker` starts from an empty database and seeds again. It keeps `.env.docker`, the image and what Strapi wrote in `docker/cms/` (`database/`, `types/`, `.strapi/`, `public/`; all gitignored). Delete `.env.docker` too to get new secrets.

## Use a local build of the frontend

Build the image from your checkout of `micelio` and name it in `FRONTEND_IMAGE`:

```bash
docker build -t micelio:local ../micelio
FRONTEND_IMAGE=micelio:local npm run dev:docker
```

## A second stack

The two host ports come from `CMS_PORT` (default 1337) and `FRONTEND_PORT` (default 3000), and the project name from `COMPOSE_PROJECT_NAME` (default `micelio-plugin-core-dev`, the `name:` of `compose.dev.yml`). With the first stack up, a second one under its own name and ports:

```bash
COMPOSE_PROJECT_NAME=micelio-plugin-core-dev-2 CMS_PORT=1347 FRONTEND_PORT=3010 npm run dev:docker
```

It has its own database and volumes, and the script prints its URLs (`http://localhost:1347/admin`, `http://localhost:3010`) and its `docker compose -p …` commands. Every address in the stack follows the two ports: the site's `url`, the CORS and `frame-src` origin, the media URLs and the forwards. The commands of this page that say `localhost:1337`, `localhost:3000` or `docker compose -f compose.dev.yml` need the second stack's ports and `-p micelio-plugin-core-dev-2`. To see both:

```bash
docker compose ls --format json | jq -r '.[].Name' | grep '^micelio-plugin-core-dev'
docker compose -p micelio-plugin-core-dev-2 -f compose.dev.yml port cms 1337       # 127.0.0.1:1347
docker compose -p micelio-plugin-core-dev-2 -f compose.dev.yml port frontend 8080  # 127.0.0.1:3010
```

Remove each with the variables it was started with:

```bash
npm run dev:docker -- down
COMPOSE_PROJECT_NAME=micelio-plugin-core-dev-2 npm run dev:docker -- down
```

Ports inside the containers do not change. Every port variable is read from the environment, then from `.env.docker`.

## When it fails

- `Cannot run docker` or `dependency failed to start`: read the logs of the service the message names.
- A port is taken: stop what uses 1337 or 3000, or run on other ports with `CMS_PORT` and `FRONTEND_PORT` ([A second stack](#a-second-stack)). The stack publishes both on `127.0.0.1` only.
- The CMS container exits right after the build: `docker compose -f compose.dev.yml logs cms` shows Strapi's error; a message about a missing variable means `.env.docker` is old or edited by hand. Delete it and run again.

CI runs the same command and asks both services for an answer, and checks that the frontend can write in its theme store (the `compose` job of `ci.yml`).
