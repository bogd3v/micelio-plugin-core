# What it takes to make a landing

How many interactions, and how much time of the admin, it takes to make a landing in the
[builder](builder.md): a hero, a feature grid with three items and a call to action, from a new
page to **Send to review**. The numbers come from a browser test,
`test/admin/builder-journey.test.ts`, which does what an editor does: it clicks, presses keys and
types, and finds every control by its role and its name.

## The command

From the repository root, with Chromium installed (`npx playwright install chromium`):

```bash
npm run test:admin -- builder-journey
```

The test writes `test-results/landing-journey.json`: each step of both runs, with its input,
its interactions and its seconds. No time makes it fail.

## A new page

One interaction is one click, one key press (a chord such as `Alt+↑` is one) or one text entered
in a field. The seconds are the wall clock of the step: a script acts at once, so they are the time
the admin takes to answer it, page loads included, and none of the time a person takes to read,
decide or type. Each cell of seconds is the lowest and the highest of three runs.

| Step                                                                | Input    | Interactions | Seconds   |
| ------------------------------------------------------------------- | -------- | -----------: | --------- |
| Start a new page: **New page**, title, site, save, open the builder | Pointer  |           11 | 4.54–4.71 |
| Insert a hero and write its title                                   | Pointer  |            2 | 0.18–0.20 |
| Insert a feature grid from the search                               | Keyboard |            6 | 0.10–0.11 |
| Add three items to the grid, each with its title                    | Both     |            9 | 0.25–0.27 |
| Insert a call to action and write its title                         | Pointer  |            3 | 0.11–0.12 |
| Move the call to action above the grid                              | Keyboard |            3 | 0.04      |
| Edit the text of the hero in the panel                              | Pointer  |            2 | 0.05–0.07 |
| Set the variant of the hero                                         | Keyboard |            4 | 0.04      |
| Add an image from the Media Library and write its alternative text  | Both     |            5 | 0.49–0.60 |
| Save                                                                | Keyboard |            1 | 0.17–0.26 |
| Send to review                                                      | Pointer  |            2 | 0.54–0.61 |
| **Total**                                                           |          |       **48** | 6.56–6.95 |

## A page of the last release

The test then makes the same landing on a page that already holds what the last release stored
(`test/fixtures/landing-last-release.json`, stored with 0.7.0), and checks that the blocks it found
are unchanged. Every step but the first is the one above, with the same interactions. **Open the
stored page** replaces **Start a new page**: 3 interactions, 2.61–2.92 s. The whole run takes 40
interactions and 4.57–4.87 s.

## The reference machine

An AMD Ryzen 9 8940HX with 61 GiB of RAM, the run limited to 8 CPUs, on Linux with rootless Podman,
in the Playwright image that CI uses (`mcr.microsoft.com/playwright:v1.64.1-noble`, Node 26), with
Strapi on SQLite and the stub frontend of the browser suites. Measured on 2026-12-16. Another
machine gives other seconds and the same interactions.

## When the builder changes

A change that gives the editor something new to do (pick an icon, group blocks, edit a table) adds
its step to `compose` in the test, and its row here, measured with the command above. When a
release changes what a page stores, the fixture is captured again with the code of that release.
