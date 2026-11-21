# The job board website (`src/Steeple.Jobs.Web`)

As built. The design is `docs/backlog/job-board/design.md` §9; the wire it reads is
`jobs.md`. This file owns the site's addresses, modules, serving and hazards. The venue
site (`web.md`) is a separate project and shares only the sign-in modules named below.

## What it is

A Vite project in plain JavaScript modules with Leaflet. No framework, no state library,
no Three.js. It is a port of the prototype in `docs/backlog/job-board/comps/s/`: the same
markup, `js-` class names, styles and wording, with the fixtures replaced by the API.

It is hosted at the root of its origin only (`base: '/'`, `SYSTEM_DESIGN.md` §17). Every
page carries `<base href="/">`, because the shared request modules use document-relative
addresses (`api/v1`) and a role lives two segments deep.

## Addresses

The path names the screen. The query string carries the board's state, so every address
loads directly and survives a reload.

| Address | Screen | Built |
|---|---|---|
| `/` | The board | yes |
| `/role/{slug}` | A role, open beside the list | yes |
| `/role/{slug}/apply` | Apply: sign-in, the form, "Application sent" | yes |
| `/post` | Post a role: start, check, publish, published. `/post?edit={jobId}` edits a role already posted | yes |
| `/applied` | Roles you applied for. `/applied?role={slug}` has that role open beside the list | yes |
| `/posted`, `/posted/{jobId}`, `/posted/{jobId}/applications/{applicationId}` | Roles you posted, one role's applications, and one application marked among them | yes |
| `/terms.html`, `/privacy.html` | Legal pages | copied from the venue site at build |
| anything else | `404.html`, status 404 | yes |

Query string, on `/` and `/role/{slug}`:

| Key | Meaning |
|---|---|
| `at` | The place: an area key, `us`, `town:{key}`, `towns:{key},{key}`, `near:town:{key}`, `near:inst:{slug}`, or `near:at:{lat},{lng}:{Town}, {ST}`. Absent means the region |
| `around` | The role a "near" was asked from |
| `r`, `e`, `g`, `h` | Role, employer, grades and employment filters, comma-separated wire tokens |
| `pay`, `housing` | `1` when set |
| `t` | Tradition |
| `role` | The selected role when it is not the open one |
| `view` | `map` on a phone showing the map. Absent means the list |

The steps of `/post` share the one address. The step showing rides in
`history.state.post` (`start`, `organization`, `role`, `pay`, `description`, `review`,
`published`), so Back walks the steps. Before a step pushes a new entry, it stamps the
entry it leaves with that entry's own step (`markEntry` in `ui/post.js`). That is how
Back to an address opened directly finds its step. A reload returns to the step held in
the draft. The query that holds the board's state stays on every screen's address, so
the way back to the board is the board as it was left.

`/?goto=<path>` (links in emails) is resolved against a closed list (`/posted…`,
`/role/…`, `/applied`) and anything else is dropped (`core/router.js`, `resolveGoto`).

**The route table is written twice**: `src/core/router.js` and `nginx.conf`. A new screen
is added to both. (The dev server answers every address with the app, except a listed
role's, which it fetches from the API as nginx does; see Serving.)

## Modules

```
index.html            the frame; <base href="/"> first in <head>
src/main.js           imports core/base.js first, installs the probe in dev and debug builds, starts the app
src/app.js            state to screen (render), the address (fromAddress, commit, popstate), every action (ACT), listeners, boot
src/state.js          S, the one state object, and the layout questions (isPhone, isStacked)
src/core/base.js      adds <base href="/"> when a page reaches the script without one
src/core/router.js    match, read, write, roleAddress, resolveGoto
src/core/roleDocument.js  taking over a role page the API rendered (Serving): adopt, printedSheet, syncHead
src/data/jobsApi.js   the site's own requests; `signedIn()` for calls that need an account
src/data/board.js     the one place that knows the wire's field names (fromWire); roles, towns, places, Where objects
src/data/listing.js   filters, the list model, Where-box suggestions
src/data/vocab.js     label tables and formatting (pay, dates, plurals)
src/data/institutions.js  the seminaries and colleges offered in the Where box (static)
src/data/questions.js the apply questions and Steeple's statement text
src/data/account.js   what the signed-in person holds: roles applied for, roles posted, applications received
src/data/draft.js     the role being written: the steps and which owns each field, blank / from an import / from a posted role, pay figures, the kind-of-role guess, each step's checks, the request body, field errors, sessionStorage
src/data/events.js    the analytics events
src/ui/browse.js      header, Where box, count line, filters, rows, list
src/ui/role.js        the role panel, Send to someone
src/ui/map.js         Leaflet: marks by zoom, joined marks, name placement, the pin
src/ui/mapOver.js     what sits over the map: the way out, the note, the phone card
src/ui/signIn.js      the sign-in panel
src/ui/botCheck.js    the bot check for import, publish and apply; draws nothing when Turnstile is not configured
src/ui/office.js      which account screen is showing: its left column, its right pane, its step
src/ui/apply.js       the apply form and "Application sent"
src/ui/applied.js     "Roles you applied for"
src/ui/post.js        posting and editing a role in steps (design §16): start, Organization, The role, Pay and dates, Description, Review, published
src/ui/combo.js       the searchable list (role="combobox", its listbox in the page flow): kind of organization, tradition, kind of role
src/ui/posted.js      "Roles you posted": status, close, reopen, applications, the résumé viewer
src/ui/accountPanel.js  "Signed in as", Sign out, Delete account and its dialog
src/debug/probe.js    window.__probe() and ?debug=empty; dev and debug builds only
src/styles/tokens.css the product tokens, copied from the venue site's :root
src/styles/base.css   the few venue rules the prototype relied on
src/styles/app.css    the prototype's stylesheet, with the product's additions at the end
src/styles/devsign.css the dev sign-in form's rules, imported by ui/signIn.js in the dev server only
```

Shared with the venue site, imported through the alias `@steeple-data`
(`src/Steeple.Web.v2/src/data/`) and never edited from here: `session.js`, `api.js`,
`providers.js`, `turnstile.js`, `agreements.js`, `analytics.js`. Identity rules are
`identity.md`: nothing about a person is written to browser storage.

### Rules the code keeps

- **A press never moves the map.** `ui/map.js` fits only when `app.js` sets `fitPending`
  (first show, a place chosen in the Where box, "near this role", a phone/desktop layout
  change, Back across those). Opening a role may pan by the least that shows a hidden or
  covered pin (`showPin`), and nothing else moves it.
- `merged()` and `place()` in `ui/map.js` are the prototype's. Neither may depend on what
  is focused or filtered, or a press reshuffles the marks. `place()` has one addition, for
  the open role's pin only (next two rules).
- The tile layer is added in `ensure()` before the first view is set. Never defer it.
- The open role's pin never hides another mark's count (`dodge()`): it is drawn at the
  clear point nearest its town, standing on the count when its town is under that disc,
  otherwise beside it with a stem from the count's edge back to the town. The mark's own
  element does not move, so `markSpots` is unchanged by it.
- The pin's name never covers another mark's count and is never cut by the role or the
  map's edge when a place exists for it: `place()` weighs both for the pin alone, slides
  the name along the edge, and where the full name still fails shows the town alone
  (`is-brief`).
- Between 861 and 1179px the open role lies across the lower part of the map instead of
  beside it (`isStacked()`, and the matching media query in `app.css`). The map box is
  not resized. The note at the map's foot is not drawn there, so names may use that strip.
- A board with no role fits the map to `REGION.bounds` (`board.js`), so the whole region
  shows at every size.
- `board.js` treats `isRemote` roles as not on the map, even with a head-office town.
- No `mailto:`, `tel:` or `sms:` anywhere. "Email it" shows the text with a copy button.
- A listed role whose text answers 404 has left the board: `ui/role.js` shows "no longer
  listed" and no Apply button.
- **The keyboard's place survives a re-render.** `render()` rewrites the screen, so it
  notes the focused control first (`focusHeld`) and finds it again by its id or `data-*`
  attributes (`focusRestore`); a control that has gone hands the focus to the one that
  opened it. Opening a role or Filters moves the focus into it; Escape, Close and Back
  return it to the row or button it came from. `ui/map.js` does the same for a mark.
  A new control needs an id or a `data-act` to keep its place.
- Focus rings on rows, bands and the zoom buttons are drawn inside the box (`app.css`),
  because their containers clip.
- The Filters panel is one group to a row; Employment has five chips, with Contract
  (`HOURS_LABELS` in `vocab.js`). The Where box's hint shrinks with its column so it is
  read whole at every width.

### The account screens

- **One module to a screen.** Each of `ui/apply.js`, `ui/post.js`, `ui/posted.js` and
  `ui/accountPanel.js` exports `install(page)` and returns `{ actions, input, change,
  keydown, ... }`. `app.js` merges the actions into `ACT` and passes typing and keys on.
  `page` is what a screen may ask of the app: `render`, `commit`, `sheet`, `list`,
  `copy`, `depth()`, `reloadBoard()`, `toRole(slug)`, `toPosted(id, said)`, `toEdit(id)`.
- **`ui/office.js` chooses.** `officeLeft()` is the left column, `officeSheet()` the right
  pane, `officeStep()` the step. `stepFor` in `app.js` is that function and sets
  `data-step`: `signin`, `form`, `sent` on apply; `start`, `check`, `sign`, `published` on
  post; `signin`, `list` on the two lists. The root also carries `data-account`
  (`ui/signIn.js`'s `state()`) and `data-layer` (`filters`, `dialog`, `viewer`).
- **A pane is `{ html, key, sync }`.** `fill()` in `app.js` leaves a region alone while its
  `key` is unchanged and calls `sync(el)` to patch it. Every pane that holds the sign-in
  panel, the bot check or the résumé frame has a key, because those are frames that
  reload when rebuilt. `#js-signin-slot` and `#js-botcheck-slot` are where the two are
  mounted.
- **Sign-in**: `ui/signIn.js`. `state()` is `unknown`, `out`, `checking`, `agree` or
  `in`; `onState(watch)` reports changes; `recheck()` asks again what the person still has
  to accept, after the API answers `agreements_required`.
- **What the person holds**: `data/account.js`, read once after sign-in from
  `GET /me/applications` and `GET /me/jobs` and kept current by `tookApplication` and
  `tookJob`. The role panel reads it for "You applied on" and "This is your role";
  `statementConfirmed(name)` decides whether the Organization step shows the statement.
- **The draft** (`data/draft.js`). `requestBody(draft)` is the one place that writes the
  publish and edit body. A role being written is kept in `sessionStorage` under
  `steeple-jobs-draft-2` (a new role) or `steeple-jobs-edit-2` (an edit) and forgotten when
  it is published, saved or discarded. It holds the role and nothing about the person.
  It is written on every action, 300 ms after typing stops, and on `pagehide`. It also
  holds the step and the steps already seen (for `job_post_step_viewed`).
- **Publishing once.** The `Idempotency-Key` is made when the publish step is first
  tried and kept in the stored draft. It is reused while the outcome is unknown (no
  answer, a timeout, a 5xx) and replaced after any 4xx.
- **Server refusals go beside the field.** `draft.fieldErrors()` maps the API's
  `errors` keys to the form's fields. Posting opens the step that owns the first field
  (`stepOf`), with its sentence under it and the field focused. Applying does the same for the
  résumé (`errors.resume`, and a 413 or a 400 with no `code` as "too large").
- **A résumé is fetched with the token and shown from a blob.** `ui/posted.js` asks
  `GET /me/applications/{id}/resume` through `signedIn()`, shows a PDF in
  `iframe#js-viewer-frame` and offers a Word file as a download link named with the
  stored name. `tidy()`, called by every render, revokes the blob addresses when the
  role in view changes.
- **Imported text is text.** Everything from `POST /jobs/import` is escaped where it is
  drawn, and the description keeps its text in page order.
- **Review keeps its sheet standing** (keyed `post-review:{reviewAt}`), so its bot check
  is not loaded again. Anything Review changes in place goes through `syncReview`: the
  button, the problem line and the "Start again" question. A Review change that is
  missing there will not show.
- **The combobox** wires itself once on the sheet (`combo.install`). Focus opens the
  list, unless focus is coming back after a pick. A mousedown on a row is prevented so
  the box keeps focus. The document's Escape handler asks `postUi.keydown` first.

## Analytics

`data/events.js` sends the events of design §12 through the shared batcher.
Since 21 November 2026 the batcher's allowlist (`CLIENT_EVENTS` in `analytics.js`) and the
API's (`EventIngestService.AllowedEventNames`) both list all eleven client names of design
§12, so they are recorded. The apply and post screens send `job_apply_started` once for
a role in a visit, `job_post_started` when a link is read or a blank role is started,
`job_question_shown` the first time a question is drawn and `job_question_left` when one
is passed; `analytics.md` owns the list and the properties.

## Serving

`nginx.conf`: `/api/` proxies to the API with the venue site's rate limit and 11 MB body
cap; `/robots.txt` and `/sitemap.xml` proxy; the addresses in the table serve
`index.html`; anything else is `404.html` with status 404. Addresses that belong to an
account are `no-store` and `noindex`. The policy is the venue site's without its photo
hosts and with `blob:` frames (résumés).

`/role/{slug}` is proxied to the API, which renders the role's page (`seo.md`, "Role
pages"). A 404 from the API reaches the browser as the API's own page with status 404. On
502, 503 or 504 nginx sends `index.html` and keeps that status, so a person still gets the
app and a crawler is not told the role has gone. `/role/{slug}/` with a trailing slash is
not that location and is a 404.

**How the app takes over an API-rendered role page.** The page is `index.html`'s frame
with the role printed inside `#js-sheet` (`data-key="printed-role"`), the role as JSON in
`#steeple-role-bootstrap`, and head nodes marked `data-steeple-role-meta`.
`core/roleDocument.js` is the whole of the handoff, called from three places:

- `main.js` calls `adopt()` before `start()`: the JSON goes into `board.js` through
  `keepDetail`, so the role is not asked for again.
- `sheetContent()` in `app.js` ends with `printedSheet(slug, board.status)`: while the board
  is still loading and the address is still that role, the sheet's key stays
  `printed-role`, so `render()` leaves the printed role where it is. Once the board has
  loaded the app draws its own panel over it. Without this the panel would empty and refill.
- `render()` calls `syncHead()` after it sets the title: the marked head nodes are removed
  once the address leaves the role, and while the address is the role's the tab keeps the
  title the page came with (it names the town; `titleFor()` does not).

The API prints the role in `ui/role.js`'s markup and `vocab.js`'s wording
(`Services/Seo/RoleDocumentRenderer.cs` and `RoleText.cs` in the API). A change to the
role panel's classes or wording is a change to both, or the page shifts when the app
starts. `RoleDocumentRendererTests` reads `index.html` and fails when the frame's elements,
ids or classes differ from what the API prints.

**In development** `vite.config.js` stands in for that nginx location (`rolePages()`): it
asks the API for `GET /role/{slug}` and passes the answer on only when it is a 200 HTML
page; a 404, an error or an API without the route falls through to the app as before. So
in development an unlisted role's address still shows the app's own "no longer listed"
state with status 200, and the designed 404 is checked against the image. The dev server
also answers `/app.js` and `/app.css`, the names the API's page asks for.

The entry files have fixed names, `/app.js` and `/app.css`, served `no-cache`, so the
API-rendered role page can load the app without knowing a build hash. Other chunks, when
there are any, are hashed under `/assets/` and immutable.

The image builds from the repository root (`docker-bake.hcl` target `steeple-jobs-web`,
compose service `jobs-web` on host port 8084), because the bundle needs
`src/Steeple.Web.v2/src/data/` and the two legal pages. It takes the venue image's build
arguments. The bake target is not in the default group until the deploy phase.

### Running

```bash
npm ci --prefix src/Steeple.Jobs.Web
STEEPLE_API_ORIGIN=http://localhost:5200 npm run dev --prefix src/Steeple.Jobs.Web   # http://localhost:5174
npm run build --prefix src/Steeple.Jobs.Web        # dist/
npm run build:debug --prefix src/Steeple.Jobs.Web  # dist-debug/, keeps window.__probe
npm run lint --prefix src/Steeple.Jobs.Web
npm run test:browse --prefix src/Steeple.Jobs.Web  # the browsing suite; tools/HARNESS.md says what it needs
npm run test:apply --prefix src/Steeple.Jobs.Web   # applying, "Roles you applied for", the account
npm run test:post --prefix src/Steeple.Jobs.Web    # posting, "Roles you posted", applications, the emailed link
docker compose up -d --build jobs-web              # http://localhost:8084, with the stack's api
```

`STEEPLE_API_ORIGIN` defaults to `http://localhost:5300`.

### Running the image alone

To put the image in front of an API that is running on the host rather than in compose,
build it with the API's address and run it by itself:

```bash
docker build -f src/Steeple.Jobs.Web/Dockerfile \
  --build-arg VITE_APPLE_CLIENT_ID=com.steeple.app.web \
  --build-arg VITE_APPLE_REDIRECT_URI=http://localhost:8084/ \
  --build-arg VITE_TURNSTILE_MODE=disabled \
  --build-arg API_UPSTREAM=host.docker.internal:5300 \
  -t steeple-jobs-web:smoke .
docker run -d --rm --name steeple-jobs-web-smoke \
  --add-host host.docker.internal:host-gateway -p 127.0.0.1:8084:8080 steeple-jobs-web:smoke
```

`API_UPSTREAM` rewrites the proxy target in the image's copy of `nginx.conf`; left
alone it is `api:8080`, the compose service.

## Hazards

- **Hrefs are real addresses.** With `<base href="/">`, `href="#x"` means `/#x`. Links
  that act in place carry `data-act` and a real `href`; the click handler leaves
  modified clicks to the browser.
- **`session.js` asks for a session as it loads.** A signed-out page logs one 401 from
  `POST /api/v1/auth/refresh`. `ui/signIn.js` reads that same request to know when the
  answer is in; calling `fetchCurrentUser()` later starts a second one.
- **Vite reads `.env` files from this project's folder, not the venue site's.** Provider
  ids reach a local build only through `VITE_*` in the environment.
- **The dev server answers unknown addresses with the app.** nginx is the authority on
  404; check that against the image. The same holds for a role that is not listed.
- **A listed role's address is the API's page, in development too.** A suite that opens
  `/role/{slug}` directly starts from the printed role and the handed-over JSON, so it
  makes no `GET /api/v1/jobs/{slug}` request for that role.
- **Typed text wraps inside its column.** `base.css` sets `overflow-wrap: anywhere` on
  the page, so a pasted link or an unbroken word never widens a panel (design §14a).
- **Trailing slashes.** The app's router ignores one; nginx does not, and `/post/` is
  a 404.
- **`history.scrollRestoration` is `manual`.** `app.js` saves the list's scroll in
  `history.state` before each push and restores it on `popstate`.
- **The 55 real listings in `comps/data.js` are reference material.** They must not be
  copied into the product, tests or fixtures. `data/institutions.js` came from that
  file's `INSTITUTIONS` list only.
- Browser checks: read `src/Steeple.Jobs.Web/tools/HARNESS.md` first. `tools/browse-test.mjs`
  asserts design §9's behaviours by real presses and is part of done for any change to
  browsing. `tools/apply-test.mjs` and `tools/post-test.mjs` do the same for the account
  screens and are part of done for any change to them.
- **`app.js` is shared ground.** Every screen's module is wired there. Change it by small
  edits to the lines that concern the screen, never by rewriting the file.
- **PATCH replaces whole fields.** `requestBody()` sends the whole role on an edit, with
  the organization's name exactly as stored: the form shows that name as text, because a
  changed name is a different employer.
- **Pay wording has no field on the form.** A posted role's `pay.text` is kept through an
  edit unless the pay is changed, and there is no way to write one from the site.
- **A role a suite publishes is on the board until its owner is deleted.** The suites
  delete every person they sign in; a run that is killed leaves roles that turn the
  browsing suite red (see `tools/HARNESS.md`).
