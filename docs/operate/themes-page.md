# Themes page

**Kind:** how-to. The **Themes** page of the Micelio section (group **Site**) shows, for one site at a time, the themes its frontend holds, those of the registry and the updates, in three tabs, each theme a card with the result of its admission report; it previews a theme on the site's own pages beside the active one, shows [what a theme ships](#what-a-theme-ships), installs and activates a theme from its card or its preview, links the active theme to the **Customize** page, and reverts the last activation. It is in English and Spanish. The routes are in [docs/api.md](../api.md#themes).

## Who may use it

A role with **Change the theme of a site** (`plugin::micelio.themes.manage`, in Settings → Roles → Plugins → Micelio). Strapi gives a new plugin permission to the **Super Admin** only, which keeps ADR-0009 of `micelio`, section 3: only the Super Admin changes the theme. The permission opens the page, the theme preview and their routes, and lets a role change the theme of a site: its pin and its [installed themes](#installed-themes).

The rule is the same wherever the theme is changed, on this page, in the Content Manager or by an import: an admin session with the permission. An API token never changes it, and a save of the site by any other role that would is refused. Those roles still edit the rest of the site's **Theme** (the mode, the font and the accents), here through [Customize](../guide/customize.md), and the pin stays. An automation that changes the theme runs as a step of the host, a boot step or the command line (`npx micelio import`), which is not checked.

A Super Admin who gives it to another role lets that role change the theme pin of **every** site, and so what the frontend downloads and installs from the registry: a data-only theme the pin names is installed at runtime (ADR-0009, section 3). Give it only to roles you would trust with that.

With the permission, the Content Manager still edits the pin (**Content Manager → Site → Theme**, #180). A change of the pin made there is not in the page's log; one of the installed themes is.

## What the page reads

The plugin's server asks the site's frontend, at the origin of the site's `url`, for `GET /api/theme/status` and `GET /api/theme/catalogue`, at most two seconds each, every time the page reads the themes: when it loads, after a change, while it waits to [activate](#activate) a theme, and on its own as [On the Themes page](#on-the-themes-page) says. The browser never calls the frontend or the registry. The frontend must be a `micelio` image that serves both routes (bogd3v/micelio#403 and #993) and the preview of a theme (bogd3v/micelio#736); a frontend that does not answer is said so on the page, which then shows only the [installed themes](#installed-themes) of the site, each **Unknown**. From bogd3v/micelio#1018 on, the catalogue also names each installed theme's name, modes and layout variants, and each report's checks and manual accessibility check; an older frontend's cards show the theme's id instead of its name, no modes or variants, and **Admitted** alone.

When the frontend gives no status, the server also asks the site for `/_micelio.json`, with two seconds of its own: the file a static build of `micelio` publishes, with the theme it was built with. A site that has it is a [static site](#static-sites).

The **Site** picker, beside the title, chooses the site; the subtitle names the theme it runs. Three tabs list the themes, **Installed** first:

- **Installed (n)**: the themes of the frontend's stores, the one it renders first, with a 2 px green border and the badge **Active**; the others have **Installed**.
- **Available in the registry (n)**: the newest version of each theme of the registry's index, with the badge **Registry · <tier>** and its licence, and every theme of the site's installed list, with the badge of its state ([Installed themes](#installed-themes)). The frontend reads the registry once an hour; when it could not read the index, the tab shows why, above the cards of the list.
- **Updates (n)**: a newer version of an installed theme that runs on this core, with the badge **Update**, the version it replaces, whether the change is major, minor or patch, and what a preview compares.

A card shows the theme's name (its id when the catalogue has none), the line `<id> <version> · contract <c> · code theme|data-only` (and the licence of a registry version), and chips: its modes; the five variants it picked for header, home, post list, article and footer, which a site cannot change; **Admitted**, with **AA** when the report's static and quality checks passed and **budgets pass** when its performance runs did, or **Refused at admission**, or **No admission report**; **Manual a11y check <date>** when the report records a passed check of that version; **data-only · N slots** for a data-only theme that fills at least one slot without a component (the drawings, sets and CSS of an installed theme; without them, the different slots of its admission report), **Activates without a rebuild** for a data-only theme, **Needs an image built with it** for a code theme the image was not built with; and **Does not run on this core** for a registry version the index marks so. Contrast and axe come from the admission report: they were checked at admission and do not depend on the site's content.

The buttons of a card: the active theme has **Customize**, which opens the [Customize page](../guide/customize.md) of the site (`customize?site=<slug>`), and **Admission report**, which opens the report's summary in a dialog; another installed theme has **Preview on <site>** and **Admission report**; an update **Preview the update**; a registry theme has [Install, Remove, Activate or Install and activate](#install-and-remove), and **Preview on <site>** only when a store of the frontend holds that version. A preview installs nothing, so a registry theme that is not held says **Install it to preview it on your pages** where it can be installed, and a code theme the image was not built with says that the operator builds the frontend's image with it (not one the catalogue lists as built in, when the frontend's status is not read). A card of **Installed** or **Updates** does not activate its theme: that is done from its preview, or from its card in the registry's tab. A card of **Installed** or of the registry's tab also has [**What it ships**](#what-a-theme-ships), but for a card with no version (a built-in theme whose `theme.json` has none) or of a version no catalogue names.

## What a theme ships

**What it ships** opens `themes/contents?site=<slug>&theme=<id>&version=<version>`, for the permission of the page. The plugin's server answers it from the frontend's catalogue and, for an installed theme, its contents route ([docs/api.md](../api.md#themes), `GET /micelio/themes/contents`); the page adds up sizes and counts and reads no file of the package.

The header has the theme's name (its id for a theme that is not installed, or has none), `<id> <version>` and chips: **data-only** or **code theme**, the contract, how many slots are drawings, and the admission chips of the card. A theme that is not installed also shows its licence, its tier and **declared by the registry**.

- **The summary** says whether the package has code. With none: **No code in this package**, and the size and number of the drawings, when it has any. With code: **This package ships code**, and for an installed theme how many slots are components.
- **Slots**: the seven slots of the contract, in its order (`ThemeMark`, `ThemeHero`, `ThemeDivider`, `ThemeEmptyState`, `ThemeIllustration`, `ThemeProgressMarker`, `ThemeSupportArt`), each with its drawings, if it has any, its form (drawing, set of drawings, CSS, component, or the core's default), the size of each file and what the core does with it. A drawing is an image of what the frontend accepted, without the theme's own CSS and in the text colour of its first mode, on a box that is light in both themes of the admin, so the drawing of a theme whose first mode is dark, which is light, can be faint. A theme with no drawing has no **Drawing** column.
- **Structure**: the variant the theme picked for header, home, post list, article and footer.
- **Modes, fonts, languages and package**: the package is its `sha256:` digest, with the size of the compressed package (the `.tgz`, smaller than what its files add up to) when the theme's admission report gives one (also for an installed theme).

A theme that is **not installed** is shown from its admission report: the names and sizes of the files that fill a slot, their form worked out from the names, the package's size and digest, and no drawing. Its structure, modes, fonts and languages are one line, **Known once the theme is installed**; with no report, that line stands for the slots too. A theme with code that is not installed has no slot table, with a report or without: a report lists only the files that need no component, so the page says that it ships code and that the registry does not say which slots. The report of an older version of the registry is not read by the frontend.

Where the frontend does not answer a part (an older one), the line **This frontend does not say** takes its place. Without the drawings, the slot table has no **Drawing** column, and the files are named under their form. A refusal shows the server's text, with **Try again** when the frontend did not answer.

## The theme preview

**Preview on <site>** opens the theme preview, full screen: the Micelio sub-navigation gives way to the page, and Strapi's main navigation stays. Its top bar has **Back to themes** (the chevron, to the Themes page of the site), the title **Preview <name> <version> on <site>** (the theme's id when the catalogue has no name), and on the right:

- **Page**: the page both frames show, one option per page type of the site (`<title> · <page type>`), the newest draft of each; the newest of all is shown first.
- **View**: **Compare** shows the current theme and the candidate in two equal columns, **Candidate only** the candidate alone over the whole width, and **Phone** each frame 390 px wide. A view changes the frames' width only: it loads no frame again and asks for no token.
- **As static site**: both frames as the static site renders them.
- **Activate on <site>**, or **Install and activate** for a data-only theme of the registry that is not installed ([Activate](#activate)), unless the candidate is the active theme or needs a rebuild.

The frames sit on a grey band, each under its label: **Current · <id> <version>** and **Candidate · <id> <version>**, the candidate's outlined in the primary colour. Each frame is loaded with a preview token of its own (`POST /micelio/preview/token`, [docs/operate/preview.md](preview.md)); the candidate's token carries the theme, never the frame's address (ADR-0019 of `micelio`, amendment of 2026-11-25). The frontend keeps one preview grant per browser, in one cookie, so the candidate's frame asks for its token only once the current one has loaded, and the page reloads neither frame on its own: after the grant's 15 minutes, a link inside a frame no longer opens a draft, and changing the page or the mode loads both again. A preview installs and activates nothing, so a theme in none of the frontend's stores cannot be previewed: the page says so instead of loading a frame. A code theme the image was not built with is previewed on the core's default slots. The preview needs what any preview needs: the permission `plugin::micelio.preview` and the right to read the page.

The column **What changes**, on the right, says:

- **If you activate**: whether it needs a rebuild (**No rebuild** for a data-only theme, which the frontend switches at runtime and the static site picks up on its next publish, and for a code theme the frontend's image is built with; **Needs a rebuild** for a code theme it lacks); and, when the site has accent overrides (**Customize**) for modes the candidate does not have, how many do not apply and which modes, with a link to **Customize**. The frontend applies an override by mode id, so an override of a mode the candidate has still applies. The page reads the overrides from the site's entry through the Content Manager's admin API, as the Customize page does: a role that cannot read the **Site** type, or a frontend whose catalogue does not list the candidate's modes (one before bogd3v/micelio#1018, or a theme in none of its stores), gets no such item.
- **Checks**: the candidate's admission chips, as on its card. Contrast and axe were proven at admission and do not depend on the site's content.
- That an activation is recorded and can be reverted from the Themes page; on a [static site](#static-sites), that nothing is activated or reverted there.

## Activate

**Activate on <site>**, at the top of the theme preview, and **Activate**, on the card of a registry theme that is installed or built into the image, write the site's theme pin (the `theme` component of the site; its mode, accents and font are kept):

| The theme                                             | The pin written                                                                                                                                               |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Built into the frontend's image (`available.builtIn`) | `themeId` alone                                                                                                                                               |
| Data-only, in the deployment store or the registry    | `themeId`, `themeVersion` and `themeDigest`, once the theme is on the [installed themes](#installed-themes) of the site and the frontend reports it installed |
| A code theme the image was not built with             | Nothing: refused with `themeRebuildRequired`. The preview shows **Needs a rebuild** instead of the button                                                     |

A code theme activates only on an image built with it (ADR-0009, section 4): the operator rebuilds the frontend's image with the theme in its `themes.lock.json`, deploys it, and the theme is then built in. The page never falls back to the default slots for it.

A data-only theme that is not built in is always on the list of [installed themes](#installed-themes) once it is active: the page adds it first when it is not there.

**Install and activate** is the button for a data-only theme of the registry that is not installed, on its card (beside **Install**) and in its preview. A dialog says what happens: the theme joins the list (left out when it is on it already), the frontend installs it, and the site switches. The page does it in two requests of `install-and-activate` ([docs/api.md](../api.md#themes)): the first adds the theme, then the page reads the themes every three seconds, for three minutes at most, and once the frontend reports the theme installed the second request writes the pin. Nothing waits on the server, so **the page must stay open**:

- When the page is closed, or another site is chosen, before the theme is installed, the site keeps its theme. The theme stays on the list, and its card offers **Activate** once it is installed.
- When the install fails, also for a reason that may pass, or takes more than three minutes, the page says so and the site keeps its theme. The theme stays on the list as above. The three minutes count while the computer is suspended too: when the page reads the list only after them, it does not switch the site, even if the theme is installed by then.
- When the theme leaves the list in the meantime, the page stops waiting and says so.

The button is disabled, with the reason, where **Install** is ([Install and remove](#install-and-remove)), on the card and in the preview alike, and while the frontend gives no status, as **Activate** is. While one change of the theme is under way, no other can start: **Activate**, **Install and activate** and **Revert** are disabled on the whole page, and the notice above the tabs says which change it is.

**What it needs.** Activating a registry theme needs a frontend of `micelio` 0.11 or later, which reports the list, and a `micelio-cms` that sends the list to it (bogd3v/micelio-cms#648, in `main` and in no release yet: `micelio-cms` 0.11.0 does not have it). Without either, the frontend never reports the theme installed, so the site does not switch, and the page says so after three minutes. A theme built into the image needs neither.

The frontend reads the pin when it renders a page of the site, once its cache of the site settings (up to a minute) has expired, and switches in the background: a site nobody visits does not switch until someone does, so the page links to the site while it waits. The page reads its status every three seconds, for three minutes at most, until it renders the theme asked for or says why not (a pin it refused, a registry it could not reach, an install that failed).

An admin user may send `activate` and `revert` 5 times a minute, the two together, and change the installed themes 10 times, where one **Install and activate** counts twice; the page then says when to try again.

## Revert

After an activation the page shows **Revert to <theme>**: it writes back the pin that activation replaced, while the frontend still holds that theme (built in, or the frontend's active or last good theme). A revert is not reverted, and a pin changed in the Content Manager after the activation is not overwritten: the page then offers no revert.

## Static sites

A static or landing site has no server: it uses the theme it was built with, and its [installed themes](#installed-themes) have no effect on it (ADR-0009 of `micelio`, amendment of 2026-12-01). When the site publishes the file of its build, the page says **<site> is a static site** and names that theme, in place of "The frontend did not answer". Without the file (a build of `micelio` before bogd3v/micelio#315, or a host that does not serve it) the page still says that the frontend did not answer.

- Nothing is installed or activated there: no card has **Install**, **Activate** or **Install and activate**, there is no **Revert**, and the button of the theme preview is disabled, with its reason.
- To change the theme of the default site, set the pin in **Content Manager → Site → Theme**: the next build uses it, and the published site keeps its theme until then.
- A build reads the pin of the default site only (bogd3v/micelio#1013), so for any other site the page says that a build does not read its pin yet.
- No card has [**What it ships**](#what-a-theme-ships): the site has no catalogue, so none names the version of a card.
- **Remove** works, so the list can be emptied. The theme the pin names and the one the last activation replaced stay until the pin is changed, and their cards say so.

## Installed themes

A site keeps a list of data-only themes of the registry, at most 8, which its frontend installs in the background and keeps without activating them (`installed` of the site's **Theme**; ADR-0009 of `micelio`, amendment of 2026-12-01). The frontend follows the list from bogd3v/micelio#1033 on; an older one ignores it and every theme of the list reads `unknown`. The page shows the list and [adds and removes themes](#install-and-remove); [activating a registry theme](#activate) adds it too; the list is also changed with the routes `add`, `remove` and `install-and-activate` of [docs/api.md](../api.md#themes), or in the Content Manager, which asks for the digest too.

- **Who.** Who may change the theme ([Who may use it](#who-may-use-it)), by the same rule.
- **What may be on it.** A theme without code, at a version of the registry's index that is published and runs on this core: one the registry has yanked cannot be added, and stays if it was already on the list. A theme built into the image needs no entry.
- **What cannot leave it.** The active theme, and the one **Revert** goes back to.
- **With the frontend down** the list can still be changed, checked against the last registry index the frontend answered; its state reads `unknown`, and nothing can be activated.

### On the Themes page

The tab **Available in the registry**, under its heading **Themes in the registry**, has, above its cards, **Themes from the registry on this site · n of 8** and how many of them are in each state. Every theme of the list has a card there: the registry's when the list holds its newest version, else one of its own, after the others, also with the frontend down. A card of a version no catalogue names shows its id, its version and **data-only**, and no chips. Its badge and text are what the frontend reports, never the list alone:

| What the server answers                   | Badge                                                 | Text on the card                                                                                                                      |
| ----------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `installed`                               | **Installed**                                         | Not active: the site looks the same until it is activated (nothing when it is the active theme)                                       |
| `installing`                              | **Installing**, with a progress bar of unknown length | The frontend is downloading and checking it. You can leave this page (keep it open, when it waits to [activate](#activate) the theme) |
| `failed`, not `retryable`                 | **Install failed**                                    | The frontend's `reason`, as it sends it, and that a refused package is not tried again                                                |
| `failed`, `retryable`                     | **Trying again**                                      | The `reason`, and that the frontend tries again on its own                                                                            |
| `unknown`, the frontend answers `pins`    | **Waiting**                                           | The frontend has not read the list yet: it reads it when it renders a page of the site, after up to a minute. With **Open the site**  |
| `unknown`, the frontend answers no `pins` | **Unknown**                                           | This frontend is older than the list                                                                                                  |
| `unknown`, the frontend does not answer   | **Unknown**                                           | On the list of the site; its state is not known right now                                                                             |

**Trying again** and a refusal: the frontend keeps what failed in memory. A package it refused is not tried again while it runs, but **a restart of the frontend tries it once more** (and refuses it again). The frontend starts at most 6 installs an hour, each try of a failing theme included; past that, the reason says so, and a restart starts the count again.

While a theme is **Installing**, **Waiting** or **Trying again**, the page reads the answer again on its own: every 3 seconds for 3 minutes, then every 30 seconds, and not while the browser tab is hidden, except while it waits to [activate](#activate) a theme. A read that fails leaves the page as it is. A screen reader hears a theme when its badge changes. A read in which the frontend does not answer turns the cards to **Unknown**. A page that saw one of those three states on that site then reads every 30 seconds, also not while the tab is hidden, until the frontend answers, and goes on as above. It does so also when the pending theme is removed meanwhile. A page that opens with the frontend down does not read on its own, and neither does one whose site is changed, also back to the first one, while the frontend is down: it has seen no pending theme there since.

The list travels with the site in its archive. An import by a user who may not change the theme keeps the pin and the list the site has ([transfer-page.md](transfer-page.md)).

### Install and remove

**Install** adds the theme of a registry card to the list, and **Remove** takes it off after a dialog that says what that means. The page reads the answer again without reloading, and the frontend follows the list: there is no Retry button. While one change is sent, no card's button can be pressed. **Remove** also works with the frontend down, on the cards of the list. After an **Install**, a **Remove**, an **Activate** or an **Install and activate** of a card, refused or not, the focus moves to the tab's heading. **Activate** and **Install and activate** are described in [Activate](#activate). Whoever sees the page sees the buttons: they need only [the permission of the page](#who-may-use-it).

| The theme of a registry card                                                               | Activate                                                   | Install and activate       | Install                    | Remove                            |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------- | -------------------------- | -------------------------- | --------------------------------- |
| Data-only, published, runs on this core, not on the list                                   | None                                                       | Offered                    | Offered                    | None                              |
| The same, and the list has 8 themes                                                        | None                                                       | Disabled: the list is full | Disabled: the list is full | None                              |
| The same, and the frontend installs nothing, or not its tier (`status.available.registry`) | None                                                       | Disabled: says which       | Disabled: says which       | None                              |
| The same, and the frontend gives no status                                                 | None                                                       | Disabled: says why         | Offered                    | None                              |
| The same, and it is the site's active theme                                                | None                                                       | None                       | As above                   | None                              |
| A code theme, or a version that does not run here or is not published                      | None                                                       | None                       | None                       | None                              |
| Installing                                                                                 | None                                                       | None                       | None                       | None                              |
| On the list, installed                                                                     | Offered                                                    | None                       | None                       | Offered                           |
| On the list, failed, trying again or waiting, or with a frontend older than the list       | None                                                       | None                       | None                       | Offered                           |
| On the list, and the frontend gives no status                                              | Disabled: says why                                         | None                       | None                       | Offered                           |
| On the list of a [static site](#static-sites)                                              | None                                                       | None                       | None                       | Offered; disabled when held       |
| On the list, and the site's active theme                                                   | None                                                       | None                       | None                       | Disabled: says why                |
| On the list, and the one **Revert** goes back to                                           | As on the list                                             | None                       | None                       | Disabled: says why                |
| Built into the frontend's image at that version, and not on the list                       | Offered, but for the active theme; disabled with no status | None                       | None                       | Disabled: it comes with the image |

A disabled button's reason is written beside it. A refusal of the server is shown in a notice, in the server's English; the rate limit's notice is in the admin's language. When a change is saved and the page cannot read the themes again, a notice says that what it shows may be out of date; the next read that answers takes it away. Each change is recorded in [the log](#the-log).

## The log

Each activation and revert, and each theme added to or removed from the installed themes, is a row of the internal type `plugin::micelio.theme-activation`: the site, the pin before, the pin after, the admin user's id and the time. It is hidden from the Content Manager and the Content-Type Builder and never in a site archive ([export format](../export-format.md#what-is-never-exported)). Each also writes one `info` line to the CMS log:

```text
[micelio] activated theme starter on site default (was theme bogota), admin user 1
[micelio] added theme sendero@2.1.0 to the installed themes of site default, admin user 1
```

## Sites other than the default one

Today's frontend reads the theme of the default site only (ADR-0017 of `micelio`, Consequences: multi-site in the frontend is a later record). The page works for any site: the pin of another site is written and logged, and the page says that the frontend does not read it yet, or, on a [static site](#static-sites), that a build does not.
