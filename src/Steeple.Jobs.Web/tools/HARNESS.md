# Driving the job board in a browser

Read this before running or extending anything in `tools/`.

## What is here

| File | What it does |
|---|---|
| `shoot.mjs` | Opens one address in headless Chrome at a named frame size, runs real presses, saves a 2x screenshot and appends one JSON line of measurements to `report.jsonl`. It asserts nothing except that the viewport matches the frame and every step ran. |
| `compare.mjs` | Reads a `report.jsonl` and prints, for each shot that used `keep:`, whether the map's zoom, centre, marks and mark positions changed between probes. A reading aid, not a test. |
| `browse-test.mjs` | The browsing suite: the owner's rulings in design §9, asserted by real presses. Exits 1 on any failed assertion. See "The browsing suite" below. |
| `apply-test.mjs` | The applying suite: Apply through sign-in to "Application sent", "Roles you applied for", a role of one's own, sign out and delete account. See "The apply and post suites" below. |
| `post-test.mjs` | The posting suite. `desktop`, `phone` and `narrow` walk the steps with a blank role, then a second role and an edit. `import` reads a link, from a canned answer. `combo` covers the searchable lists, `measure` checks that steps fit at 390×844 and counts presses. `mail` and `states` cover "Roles you posted", applications, the résumé and the emailed link. On a phone the pinned Next hides while a box has focus, so the suite's `next()` blurs first. |
| `suite.mjs` | What those two share: starting the servers, requests to the API, people, fixtures, `Group` and `Screen`. A new suite for an account screen starts from it. |
| `driver.mjs` | What the tools share: finding Puppeteer, the four frame sizes, the expected 401, and `blockExternalProtocols`. Every new driver takes these from here. |

Puppeteer is loaded from `../Steeple.Web.v2/node_modules`; this project does not carry its
own copy. Run `npm ci` in `src/Steeple.Web.v2` once if it is missing.

## What must be running

- An API with the job board's dev seed (`db/changelog/028-jobs-dev-seed.sql`, 40 listed
  roles). `vite.config.js` proxies `/api` to `STEEPLE_API_ORIGIN`, default
  `http://localhost:5300`.
- One of:
  - the dev server, `npm run dev` (port 5174, the tool's default base), or
  - a built image on port 8084 (see `docs/contracts/web-jobs.md`, Running the image
    alone), with `STEEPLE_JOBS_BASE=http://localhost:8084`.

## Running it

```bash
node tools/shoot.mjs / --name arrival --frame desktop --count ".js-row"
node tools/shoot.mjs --batch runs/smoke.json --out runs/shots/dev
STEEPLE_JOBS_BASE=http://localhost:8084 node tools/shoot.mjs --batch runs/smoke-image.json --out runs/shots/image
node tools/compare.mjs runs/shots/dev/report.jsonl
```

Frames: `desktop` 1440x900, `laptop` 1024x768 (the stacked layout), `phone` 390x844,
`narrow` 360x740, or any `WIDTHxHEIGHT`. Output goes to `runs/shots/` unless `--out` or
`STEEPLE_JOBS_SHOTS` says otherwise; `runs/` is not committed.

Steps are listed at the top of `shoot.mjs`. `keep:<label>` records `window.__probe()` at
that moment under `kept[label]` in the report, which is how a before and after are read
from one page.

## The browsing suite

```bash
npm run test:browse                                  # every group, about 5 minutes
node tools/browse-test.mjs --group still,back        # some groups
node tools/browse-test.mjs --list                    # the group names
```

It presses where a control is drawn (`page.mouse` at 1440x900 and 1024x768,
`page.touchscreen` at 390x844 and 360x740) and fails a press when something else is on
top of that point. Expected rows and counts are worked out from the API's own answer to
`GET /api/v1/jobs`; no number of roles is written in the file, so it holds for any seed
that has roles in several areas, a town with two or more roles, and remote roles.

| Group | What it asserts | Time |
|---|---|---|
| `fold` | Behaviour 1: role rows wholly above the fold at 1440x900, 390x844, 360x740 | 2s |
| `still` | Behaviour 2: map centre, zoom and marks unchanged by a row, a mark, a band, a filter, Close, Back, a card and the List/Map switch, on desktop and both phones | 20s |
| `role` | Behaviour 3: every placed role opened from its row at 1440 and 1024; list at the left, role beside it, pin in view and uncovered, no other count under the pin or its name, the map moved only on the axis and distance needed; a printed role is the role alone | 25s |
| `back` | Behaviour 4: Back restores place, filters, list or map and scroll, from the list and from the map | 17s |
| `switch` | Behaviour 5: the selected role survives List to Map and back, both ways | 8s |
| `empty` | Behaviour 9: the board with no roles, every frame | 4s |
| `filters` | Each kind of filter narrows, count agrees with rows, "Christian schools" and its grades, "Interim pastor", removing restores, no chip cut by its panel | 40s |
| `where` | The Where box: an area, a town with roles, a state, a seminary, "Remote", the ways back out, a town looked up, a town not found, the hint read whole | 30s |
| `addresses` | Every address in design §9's table loads directly and survives a reload; the two legal pages; `?goto=` leads only to this site's own addresses | 25s |
| `states` | The board cannot be read, then can; a role's text cannot be read; a listed role that has gone offers no Apply; an address for a role that is not listed | 12s |
| `header` | Behaviour 6: header items at the same coordinates on every screen | 23s |
| `responds` | Behaviour 6: every kind of control changes what is on screen when pressed | 60s |
| `keys` | Tab reaches every control, each shows a focus ring that is not clipped, Enter and Space work, Escape closes and returns the focus | 7s |
| `signin` | The sign-in panel through the dev form, the agreements step, nothing in browser storage, a reload keeps the session, signing out | 8s |
| `bundle` | Runs `vite build`, then: no `mailto:`, `tel:`, `sms:`, probe or dev form in `dist/` | 2s |
| `image` | The built image on port 8084: unknown addresses answer 404 with the 404 page, the addresses load through nginx, headers on the account screens, "Continue with Apple" | 40s |

Every screen any group visits is also scanned, after every press, for `mailto:`, `tel:`
and `sms:` (behaviour 8), for controls with no name, and on phone frames for tap targets
under 44px; each page must close with no console error and no failed request.

What it needs and what it does about it:

- **The API.** If `STEEPLE_API_ORIGIN` (default `http://localhost:5300`) does not answer,
  the suite runs the shell command in `STEEPLE_JOBS_API_START` and waits for it; it
  checks again before every group, because a background API can be gone by then. With
  no command set and no API it stops with an error.
  The command runs in a shell, which refuses a dotted name such as
  `Flags__jobs.front_door=true` as an assignment: start it with `/usr/bin/env`.
- **The dev server.** If port 5174 does not answer it starts Vite itself and stops it at
  the end. One that is already running is left running. With `STEEPLE_JOBS_BASE` on any
  other port this suite does not start one: run `vite --port <n> --strictPort` yourself.
- **The image**, for the `image` group only: built and run as `docs/contracts/web-jobs.md`
  describes, with `VITE_APPLE_CLIENT_ID` set so the Apple button is offered. The group's
  first assertion fails when nothing answers on `STEEPLE_JOBS_IMAGE` (default
  `http://localhost:8084`), so a whole-suite run without the image is red. That is meant.
- **`signin` writes one person**, `browse-suite@example.org`, to the database the first
  time it runs and reuses it afterwards. Nothing else is written.
- **`bundle` rebuilds `dist/`.**
- Screenshots the suite takes on the way go to `runs/browse-test/`, with a `fail-` name
  when a press could not be made.

## The apply and post suites

```bash
npm run test:apply                                   # 6 groups, about 2 minutes
npm run test:post                                    # 5 groups, about 2.5 minutes
node tools/post-test.mjs --group mail,states         # some groups
node tools/post-test.mjs --list
```

Both run against the dev server only, because sign-in is the dev form. They read
`STEEPLE_JOBS_BASE`, `STEEPLE_API_ORIGIN` and `STEEPLE_JOBS_API_START` as the browsing
suite does, start Vite on the base's port when nothing answers there, and check the API
before every group. Presses are real (`Screen.press` scrolls the control into view, then
presses where it is drawn and fails when something else is on top).

| Suite | Group | What it asserts |
|---|---|---|
| apply | `desktop`, `phone`, `narrow` | Apply asks for sign-in at the apply address; the form's questions; the statement-of-faith notice only where the role asks; the reply address from the account, editable; a picture named `.pdf` and a file over 5 MB refused beside the résumé with the note kept; send; "Application sent"; the row under "Roles you applied for" with its day; "You applied on" and no second Apply, after a reload too; the apply address of an applied role shows the role; a second application from another tab is refused |
| apply | `unlisted` | A role that closed after the application is shown from the application's own copy, not as a link |
| apply | `own` | An employer on its own role is told "This is your role", is not offered Apply, and reaches its applications |
| apply | `account` | Sign out; the delete-account dialog, Escape, "Keep account", and deleting, checked against the API |
| post | `desktop`, `phone`, `narrow` | The start; an empty box; a link that cannot be read leads to the blank form with its sentence; a read link opens on the list of what the listing did not say; imported text is shown as text; each question's ways past; editing in place; required fields; a reload keeps the draft; what browser storage holds; the publish step, the statement and its tick; a server refusal beside its field; the request and its `Idempotency-Key`; the published screen, its address and "Copy link"; the role on the board; a second role with no statement step; "Roles you posted"; edit, close, reopen; on phones behaviour 7 |
| post | `mail` | An application's emailed link, taken from the dev mailbox, through sign-in to the marked application; newest first; "Reply by email" copies; a PDF in a frame from a blob, fetched once with the token; Escape; a Word file as a download link; the blob address revoked on leaving |
| post | `states` | A role Steeple took down and a role whose date has passed, with the reopen question |

What they need and what they do about it:

- **Import is answered inside the page.** `POST /api/v1/jobs/import` is intercepted: one
  answer with several `missing`, one `422 import_unreadable`. No third-party address is
  in either suite. Reading a real listing is a check made by hand.
- **The emailed link comes from `GET {API}/dev/mailbox.json`.** Its host is the venue
  site's; the suite takes the `goto` path from it and opens that on its own base.
- **Every person a suite signs in is deleted when it ends** (`forgetPeople()`, `DELETE
  /me`), which removes their roles and applications. A run that is killed leaves them:
  their roles stay on the board, become its newest, and turn the browsing suite's
  `states` group red. Delete those people through the API, or reset the database.
- **`states` doctors `GET /me/jobs` on its way into the page**, because a role cannot be
  taken down or expired through the public API. The database is not touched.
- **The clipboard needs permission** in headless Chrome: `open.withClipboard()` grants
  `clipboard-read`, `clipboard-write` and `clipboard-sanitized-write`. Without the third,
  a read returns an empty string and the copy looks broken.
- **`Screen.signIn()` waits on the root's `data-account`**, not on the panel: the panel is
  out of the page while the API is asked what the person has to accept, and a wait on the
  panel can pass in that gap and miss the agreements step.
- **A console error the test asked for is declared** with `s.expect(pattern)` before it
  happens (a 422, a 409, a revoked blob). Anything else fails the page at `close()`.
- Screenshots go to `runs/apply-test/` and `runs/post-test/`, one per screen and frame.

## Truths that produce convincing, wrong results when ignored

- **The address of an account screen ends with the board's query.** `/applied?at=us` and
  `/posted/{id}?role=…` are correct. Compare the path, not the whole address.
- **The dev mailbox holds every run's mail.** Find a message by the role's title or the
  applicant's name, never by position.
- **A draft survives in `sessionStorage` for the tab.** A page reused after a posting
  journey opens `/post` at the check step. Open a fresh page for a fresh start.

- **The API refuses the 121st anonymous read in a minute from one address** (the
  `discovery` limit) with a 429, which the page shows as "could not load". The API trusts
  `X-Forwarded-For` from this machine, so the suite gives each page it opens an address of
  its own (`10.x.y.z`, in `open()`). `shoot.mjs` does not: a batch of more than about
  forty shots needs a pause in the middle, or it photographs the failure screen.
- **"+" and "-" zoom about the open role's pin, then the focused place.** A zoom step
  taken with a role selected does not show the towns you expect. Load the address fresh
  before a zoom whose result is being judged.
- **An area band's press area is 44px tall and laps a few pixels over the rows beside
  it.** A hit test at the very top or bottom of a row finds the band. Test 8px in.
- **The open Where box's suggestions cover the count line and Filters.** A press
  "outside" must land on something that is neither: the suite uses the panel beside the
  wordmark on desktop and the gap between the wordmark and the header items on a phone.
  The middle of the header is a button and goes to another screen.
- **A count link from a town leads to its area, not the region.** Reaching the region
  from a town takes two presses.
- **On a phone there is no count link.** The ways out of a place are the back row above
  the list and the pill on the map.
- **Coming back keeps the role just read marked, and its pin keeps the map a pixel or two
  from where it was.** The suite compares zoom exactly and the centre to 0.3 degrees for
  that one case.
- **The seed has no interim post outside the pastorate.** The "Interim pastor" rule is
  tested on a board the suite doctors on the way into the page; the database is not
  touched.

- **`window.__probe()` exists only in the dev server and in `npm run build:debug`
  (`dist-debug/`).** The production bundle and the image have no probe: `custom` is `null`
  and `kept` holds nulls. Against the image, use `--count` and the screenshot; do not read
  a null probe as a failure of the page.
- **`?debug=empty` works only where the probe does.** It empties the answer to
  `GET /api/v1/jobs` on its way into the page, which is the board on day one. It is read
  once at load and the app then drops it from the address, so a `reload:1` step brings the
  roles back. The image ignores it (40 rows is the correct result there).
- **A signed-out page logs one 401.** `session.js` asks for a session as it loads and is
  told there is none (`POST /api/v1/auth/refresh`). The tool counts it under `expected401`
  and does not report it as a console error. Any other 401 is real.
- **A request that was answered and then dropped is not a failure.** The request helpers
  cancel a body they will not read (a 404 for a role that is not listed, a 204). Chrome
  calls that `net::ERR_ABORTED`; the tool ignores it when a response arrived. The 404
  itself still shows as a console error on a missing role, which is correct.
- **Every shot in a batch shares one browser, so one refresh cookie.** A batch that signs
  in leaves the following shots signed in. End a sign-in drive by signing out, or put it
  in its own batch.
- **The dev sign-in form is in the dev server only.** `#js-devsign` does not exist in any
  built bundle, debug or not. Sign-in through the panel is driven against port 5174.
  A new `@example.org` address creates a person who has not accepted the terms, so the
  panel asks; an address that already accepted goes straight in. Use a fresh address
  when the agreements prompt is what is being driven.
- **`click:` scrolls its target into view first.** A list scroll set with `scroll:` can be
  changed by the next `click:` on a row that was off screen. Read the scroll with `keep:`
  after the press, or press a row that is already in view.
- **Opening a role adds one mark.** The open role's pin is a mark of its own
  (`town:<key>`), so `markKeys` gains one entry when a role opens and loses it when it is
  cleared. Every other mark must hold its key and position; compare with the pin's entry
  left out.
- **The place search is the API's.** The snapshot API used while this was built has only
  the stub geocoder, which answers nonsense text with a real-looking town. Do not judge
  "town not found" by it.
- **Map tiles come from openstreetmap.org.** A blocked or slow tile is not a page fault
  and is left out of `failedRequests`.
- **`mailto:`, `tel:` and `sms:` are blocked before any page script runs**
  (`blockExternalProtocols`), because headless Chrome hands them to the operating system
  and opens real drafts. `externalLinks` in the report lists any such link found in the
  page; it must be empty.

## Probe fields

The prototype's fields, same names and meanings (`comps/s/js-app.js`), with `hash`
replaced by `address`, plus:

| Field | Meaning |
|---|---|
| `board` | `loading`, `ready` or `failed` |
| `layout` | `wide`, `stacked` (861 to 1179px: the role lies across the lower part of the map) or `phone` |
| `rowsAboveFold` | role rows wholly inside the viewport |
| `mapHeightInView` | height of map not covered by the role in the stacked layout |
| `pinShift` | `[dx, dy]` the open role's pin is drawn from its town, to stay clear of a count |
| `countsUnderPin` | other marks' counts whose middle lies under the pin; must be 0 |
