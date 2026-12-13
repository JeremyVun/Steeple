# Driving the job board in a browser

Read this before running or extending anything in `tools/`.

## What is here

| File | What it does |
|---|---|
| `shoot.mjs` | Opens one address in headless Chrome at a named frame size, runs real presses, saves a 2x screenshot and appends one JSON line of measurements to `report.jsonl`. It asserts nothing except that the viewport matches the frame and every step ran. |
| `compare.mjs` | Reads a `report.jsonl` and prints, for each shot that used `keep:`, whether the map's zoom, centre, marks and mark positions changed between probes. A reading aid, not a test. |
| `browse-test.mjs` | The browsing suite: the owner's rulings in design §9, asserted by real presses. Exits 1 on any failed assertion. See "The browsing suite" below. |
| `apply-test.mjs` | The applying suite: Apply through sign-in to "Application sent", "Roles you applied for", a role of one's own, the account menu, sign out and delete account. See "The apply and post suites" below. |
| `post-test.mjs` | The posting suite. `desktop`, `phone` and `narrow` walk the steps with a blank role, then a second role and an edit. `import` covers the link button ("Already posted this role elsewhere? Paste its link and Steeple fills in the form."), from canned answers. `combo` covers the searchable lists, `measure` checks that steps fit at 390×844 and counts presses. `startWipes` and `stale` are the audit's two probes, moved in. `mail` and `states` cover "Roles you posted", applications, the résumé and the emailed link; `back` its "Browse roles". `expiry`, `reloadEdit`, `replay`, `twoTabs`, `truncate`, `expiredEdit` and `editDrops` guard the audit's seven data-loss defects on the employer's side; `editOther` and `reviewEdit` guard edits of several roles and Review while editing. Phase 19d-P's groups follow the audits' and playtests' numbers: `typing`, `keyboardUp`, `guess`, `closeOnce`, `oneApplication` (19e-P), `longName`, `editSignedOut`, `reviewTop`, `reloadStep` and `keys` (a posting by keyboard alone); `orgStale`, `orgName`, `closeRace`, `saveRace`, `publishedReload` and `notHere` are the second correctness audit's probes C1, C2, C6, C7, C9 and C10, moved in; `replayClosed` and `closingDay` settle its two suspicions. Phase 19g-P's are `inbox`, `marks`, `gone` and `hours` (design §17.15); phase 19h-P's are `marksSaid`, `reviewHeads`, `draftSaved`, `comboScroll` and `fillCut` (design §17.16); phase 19i-P's are `reviewSteps`, `markSaved`, `fillOffer` and `stepBar` (design §17.17). On a phone the pinned Next hides only while the keyboard is up; the suite's `next()` still blurs first, as a person puts the keyboard away. |
| `press-test.mjs` | The hands-on suite: every fault a hands-on pass finds, pressed as the tester pressed it, with a real pointer, finger, keyboard and file chooser only. Phase 19n's groups hold S1 to S18 and the two seen-once items (design §17.23), and §17.25's two seeker faults. See "The press suite" below. |
| `press-posted-test.mjs` | The employer's side after posting, pressed as a person presses (design §17.22, §17.24): real pointer, finger and keys only, the browser's own Back and Forward, a second tab brought to the front. See "The roles-posted press suite" below. |
| `press-post-test.mjs` | The posting form pressed as the hands-on tester pressed it (design §17.24, phase 19n): real input only (`page.mouse`, `page.keyboard`, `touchscreen.tap`, and finger drags through CDP's `Input.synthesizeScrollGesture` at 390×844), never `el.click()`, a synthetic event or a set `.value`. One group per fault; see "The pressing suite" below. |
| `suite.mjs` | What those two share: starting the servers, requests to the API, people, fixtures, `Group` and `Screen`. A new suite for an account screen starts from it. |
| `botcheck-test.mjs` | The bot check (Turnstile) switched on, against the dev server or the image: `pages` (every page that loads the widget, content policy, console, layout, focus), `stories` (an employer imports, publishes and reads; a seeker applies; real widget tokens), `failing` and `spent` (refused twice under a test secret, then through), `field` (a field refused after the check), `blocked` (the always-blocking site key). See "The bot check" below. |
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
| `fold` | Behaviour 1: at least 8, 7 and 5 role rows wholly above the fold at 1440x900, 390x844 and 360x740 (the sizes design §17.20 sets hold that many; behaviour 1's 10, 9 and 7 were measured on the old, smaller rows) | 2s |
| `column` | Design §17.13 at 1280×800, 1440×900 and 1920×1080: with a role open, the list, the role and the map 384/606/289, 432/660/347 and 460/660/799 (printed as notes); every row whose title and pay share a line on a 390px phone shares it (on a 360px phone at 1280); "Virginia, DC and Maryland" on one line in the Where box; the longest area's name, its count and "Filters" inside the column in at most two lines each; from 1024 to 1440 wide in steps of 8, for the region, the longest-named area and a town in it, the count's "of {n} in {place}" never broken inside while it fits on a line of its own, and inside the column (phase 19g) | 22s |
| `still` | Behaviour 2: map centre, zoom and marks unchanged by a row, a mark, a band, a filter, Close, Back, a card and the List/Map switch, on desktop and both phones; on desktop Close and Escape leave no pin, the town's own mark as it was before (design §17.16) | 20s |
| `role` | Behaviour 3: every placed role opened from its row at 1440 and 1024; list at the left, role beside it (at 1440 the list 432, the panel 660, the map 347 and the text column at least 540), pin in view and uncovered, no other count under the pin or its name, the map moved only on the axis and distance needed; a printed role is the role alone | 25s |
| `back` | Behaviour 4: Back restores place, filters, list or map and scroll, from the list and from the map; on desktop Back from a role leaves no pin | 17s |
| `switch` | Behaviour 5: the selected role survives List to Map and back, both ways | 8s |
| `empty` | Without listings, one posting action and no map or search, every frame | 4s |
| `search` | Title and organization together, case, apostrophes, map camera, count, reload, Back, employment filters, remote-only hits, clearing and Escape | 24s |
| `scales` | Design §17.20 on `/?debug=empty` at 1440, 1024, 390 and 360: the header bar `--touch-target` plus 8 above and 8 below, the button and avatar centred in it, the wordmark's bar the same height, the right gap `--gutter`; row and search alignment, button heights, list and role type, fact padding, the populated board’s place selector `--control-height` tall; the empty sentence 16/24 sans in soft ink with its button 24 below | 3s |
| `filters` | Each kind of filter narrows, count agrees with rows, "Christian schools" and its grades, "Interim pastor", removing restores, no chip cut by its panel; on a phone a fade above the pinned foot at least a chip tall, and nothing faded scrolled to the end (design §17.13); under the pinned head nothing at the top, and where the head's rule cuts a chip no pixel of it in the 8px under the rule (screenshot decoded on a canvas, phase 19g); the renamed kinds ("K–12 teacher", "Seminary and college faculty", "Denominational offices"); "Clear filters" drawn only while a filter is set | 40s |
| `where` | The Where box: an area, a town with roles, a state, a seminary, "Remote", the ways back out, a town looked up, a town not found, the hint read whole; a town that an area named from it covers offers the area alone; choosing a place takes the focus out of the box; on a phone the open list covers the buttons under the box; at 390×450 and 360×420 (a phone with its keyboard up) and 1024×768, every place reached with Down then Up wholly in view and pressable, the list scrolling itself and not the page (phase 19g) | 38s |
| `addresses` | Every address in design §9's table loads directly and survives a reload; the two legal pages; `?goto=` leads only to this site's own addresses | 25s |
| `states` | The board cannot be read, then can; a role's text cannot be read; a listed role that has gone offers no Apply; an address for a role that is not listed | 12s |
| `header` | Behaviour 6 and design §17.1: signed out the wordmark, "Sign in" and "Post a role"; signed in the wordmark, "Post a role" and the account button; each state's items at the same coordinates on every screen, with Filters, the Where box, the sign-in panel or the menu open, except that signed out "Sign in" is not drawn on a screen that is itself the sign-in (U18); the menu inside the viewport; a signed-in reload never shows "Sign in" while the session is restored (the refresh request is held back 1.2 s); no "Post a role" on the post screen | 55s |
| `responds` | Behaviour 6: every kind of control changes what is on screen when pressed, the header's "Sign in" (pressed on the board; on `/posted` signed out it is not drawn), the panel's Close, the account button and "Sign out" among them; the share button (with `navigator.share` stubbed on phones), and no "Send to someone" menu or list foot | 70s |
| `handoff` | The API's printed role against the app's panel at 1440×900 and 390×844: the back link, title, employer line, Apply, share button, "Show on the map" (phone), facts and pinned Apply at the same left, top and height, and the same words in the back link, employer line and facts, a town and its state joined by a no-break space, the phone's back link naming "Virginia, DC and Maryland" (the printed page loads with `/app.js` answered empty) | 10s |
| `rolepage` | Design §17.3: on both phones Apply pinned to the foot from first paint, by row (with the role's text held back 800 ms, and the scroll to the end made once the text is in: scrolling before it arrived was the old flake) and by direct address, with no second Apply in the text and the last line above the bar; "Share" where `navigator.share` exists, and "Copy link", "Link copied", "Copy link" again after 2 s where it does not; on desktop the head (Close, title, employer line, Apply, share button) still in view at the end of the text, its hairline only once text is beneath and no text pixel in the 8px under its rule, and the fade drawn under it `--fade-under-head` tall, at most 24px and under half a row (design §17.14; phase 19e's check that the rest of a cut line was all but gone belonged to the 44px fade and went with it); a row's "Town, ST" never split at a line break | 15s |
| `bandclear` | Design §17.14, at 1440: a row put 2px under its place's pinned heading and reached by Shift+Tab, and one put 10px above the list's top and scrolled into view by a script with `block: 'nearest'`, each lands clear below the heading with its middle pressable | 2s |
| `keys` | Tab reaches every control, each shows a focus ring that is not clipped, Enter and Space work, Escape closes and returns the focus; the header's sign-in panel and the account menu (arrows, Home, End, Tab, Escape) by keyboard; a place chosen by keyboard puts the focus on the count, which draws no ring, and the next Tab's control draws one (design §17.13). A map mark the map's edge cuts is out of the Tab order (`tabindex="-1"`) and is not counted | 13s |
| `signin` | "Sign in" opens the panel in place (no new address), its terms line and links, Escape and a press outside close it; a new person signs in with no agreements screen and `GET /me` holds both documents; nothing in browser storage; a reload keeps the session; "Sign out" in the menu; a new person signing in at "Post a role" reaches the first step the same way | 14s |
| `shell` | Design §17.12 (U3–U6, U10, U15, U18, U22), at 1440 and 390: Tab from the address bar is "Skip to content", the wordmark, "Sign in", "Post a role", the Where box; the skip link drawn only while it has the keyboard, Enter on it putting the keyboard on the Where box; one `<main>` holding the list and the panel, and a main landmark in the accessibility tree; Filters open make the list, Where box and map inert and not the panel, a press outside closes them and gives the keyboard back to "Filters"; the map inert behind posting and not on the board's map; a role opened from its row puts the keyboard on Close; the titles of the board, a role, a role gone, "Sign in to post a role" and each of the five steps; no "Sign in" above a sign-in screen; the Where box's and the note's edges at 3:1 against the field and the page and their placeholders at 4.5:1 (printed as a note) | 20s |
| `pinsheet` | Design §17.12 (P2) and §17.13, at 390 and 360: a place chosen and then Map shows no sheet, nor does the region's map; an area's mark shows "{n} roles in" the area, its rows and "Close" in a sheet at the map's foot; "Close" puts the place back; zoomed toward the area, a town with several roles shows "{n} roles in {town}, {state}" and its rows, a town with one role its row with no heading; the sheet at most two fifths of the map, no row cut by its edge, and the rows it cannot show scrolled to inside it; the map's centre, zoom and marks unchanged by every press | 10s |
| `combo` | Design §17.12 (U9, P3), at 1440 and 390: the open Where box is a combobox owning a listbox, its highlighted option the active descendant and the only one selected; the arrows move it; the accessibility tree has the combobox "Where", expanded; with `?h=partTime` the offers' counts change, every offer with nothing typed has a role, a place offered with a count shows that many once chosen, and (§17.25) every town offered with no filter is offered with it, one with no part-time role nearby as "No roles nearby" | 60–120s |
| `lists` | Design §17.21 A, with a real pointer at 1440×900 and a real finger at 390×844: a press on the Where box opens its offers, uncovered, with the keyboard in the box; a press on the open box leaves them open; a town typed and its offer pressed is the answer; **a press on the Where box with that answer in it opens its offers**, a second press leaves them open, Escape closes them and keeps the answer, and the next press opens them again. The tradition list, the board's native `<select>`, takes a press and the keyboard, and a choice from it filters the board (desktop: a second press closes the browser's own list and an entry is chosen by its first letter; phone: Arrow Down and Enter in the opened list) | 10s |
| `bundle` | Runs `vite build`, then: no `mailto:`, `tel:`, `sms:`, probe or dev form in `dist/`, but for the one builder of the applicant's reply link in `app.js` (`externalInBuild`, `tools/driver.mjs`) | 2s |
| `image` | The built image on port 8084: unknown addresses answer 404 with the 404 page, the addresses load through nginx, headers on the account screens, "Continue with Apple" | 40s |

Every screen any group visits is also scanned, after every press (in `suite.mjs` too, past the applicant's reply links, `REPLY_HREF`), for `mailto:`, `tel:`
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
- **The image**, for the `image` group only (and the applying suite's `hold` group): built and run as `docs/contracts/web-jobs.md`
  describes, with `VITE_APPLE_CLIENT_ID` set so the Apple button is offered. The group's
  first assertion fails when nothing answers on `STEEPLE_JOBS_IMAGE` (default
  `http://localhost:8084`), so a whole-suite run without the image is red. That is meant.
- **`keys` and `responds` sign in as `browse-suite@example.org`**, written to the database
  the first time and reused. `header` and `signin` make new people (`fresh()`) and delete
  them at the group's end (`forget()`); a killed run leaves them, with no roles.
- **The account reads are limited per account** (`jobs-account`, 120 a minute: `GET /me/jobs`
  and `GET /me/job-applications` on every load). A group that loads many signed-in pages
  as one person turns red with 429s; `header` signs in a new person for each frame.
- **`bundle` rebuilds `dist/`.**
- Screenshots the suite takes on the way go to `runs/browse-test/`, with a `fail-` name
  when a press could not be made.

## The pressing suite

```bash
npm run test:press-post                                  # 36 groups, about 10 minutes: run it in two --group calls
node tools/press-post-test.mjs --group draftKept,published
```

It runs against the dev server as the post suite does, and every group starts from a new
account. Its `Hand` presses where a control is drawn and fails when something covers that
point; `next()` waits 450 ms first, as a step takes no press in its first 400 ms (E1).
Rows a search or typing has just drawn take no press for 400 ms either (Q11): `rowsHold`
(`suite.mjs`) and `chooseRow` wait `LANDING` (450 ms) before pressing a Location row, and
the browse and press suites wait it before pressing a Where row they typed for.
`press(sel, { hold })` keeps the mouse button down that long: a press of no length does not
show what Chrome does to a text selection when a real press ends (`pressThenType`). The
groups from `pressThenType` down are the second hands-on pass's (design §17.27); each was
red on the commit before its fix, run against a second worktree's dev server.

| Group | What it asserts |
|---|---|
| `doubleNext` | E1: a double click (desktop) or double tap (phone) on Next and Back moves one step, the step it lands on showing no errors; on Publish it publishes once |
| `draftKept` | E2: a second tab opens on the draft; the first tab, shown again, takes up what the second typed; with every tab closed a new tab opens on it; it is in `localStorage` under the account's id alone, with no token, address or name; signed out nothing of it is drawn; another account starts blank and sees none of it while the first's stays kept; the first account signing in again is back on it; a confirmed sign-out removes it; one last changed 31 days ago is neither shown nor kept; deleting the account removes it |
| `published` | E3: after Published, history Back and Forward show Published for that role, never an empty form |
| `otherOrg` | E5: "Another organization" empties the location with the organization's fields |
| `importUndo` | E6: "Filled in from {host}. Undo" puts the form back as before the fill and brings the offer back; a changed answer takes Undo away |
| `backToReview` | E8: a new role's step opened from Review's Edit says "Back to review" and returns with one press |
| `focusClear` | E9: on Review, a press that puts the focus under the pinned bar, and every Tab stop, is scrolled clear of it |
| `listScroll` | E10: on a phone a finger drag on an open list scrolls the list, then, at its end, the page |
| `enterThenType` | E11: after a choice by Enter, typing replaces it |
| `quietFocus` | E12: a box Next puts the focus in stays closed with its sentence in view; a press or typing opens it |
| `linkEscape` | E17: Escape closes the paste-a-link box and returns the focus to the offer |
| `needsLinks` | E18: "Still needed" items are drawn in the link style |
| `errorWords` | E20: "Enter an amount above zero." and "Enter a valid date." (the date typed in the browser locale's order) |
| `dashList` | E21: dash lines with and without a space are items under a short heading, on Review |
| `stepTop` | E22: after Next, Back and the browser's Back every step's title is on screen with nothing scrolled, at both sizes |
| `small` | Letter case settles to the entry on leaving a box; the pay period's three pills; no "Step n of 5" on an edit; Tab follows Back and Next as drawn |
| `noneLine` | Location's "Nothing found" line is static, with no inline style and no shadow |
| `locationPlain` | Location has no chevron and a text box's padding; the list boxes keep theirs |
| `pressThenType` | F1: with a choice just made in Kind of organization or Location, a held mouse press (or a tap) on the box and then typing leaves only what was typed; Escape puts the choice back |
| `rowsClear` | F2, 390×844 and 360×740: Location and its three rows are above the pinned bar with nothing over them, also with the viewport 300 px shorter (a keyboard); a tap on the last row where it is drawn chooses it |
| `aboutLines` | F3: About typed as two paragraphs shows three lines (the blank one between) on Review, on the role's page and on the page the API prints for it (`/app.js` answered empty) |
| `backFocus` | F4: after "Back to review", the browser's Back and its Forward the focus is on the step's title; Enter straight after "Back to review" publishes nothing |
| `publishedKeys` | F5, F7: Enter on Publish and again as Published is drawn stays on Published; "Link copied" reads "Copy link" again after two seconds; "See the role" then opens the role |
| `publishingStill` | F6: with the publish held back 2.5 s, "Edit" beside The role, a step in the list (desktop) and Back open nothing; Published follows |
| `reloadRole` | F8: The role reached from Organization, reloaded, has Back, no link offer and no "For {organization}"; Back shows Organization as typed |
| `importCancel` | F9: Cancel, then Escape, while a link is "Reading" close the box with the focus on its offer, and the page read 1.5 s later changes nothing |
| `orgKept` | F10: a name and About typed under "Another organization" and a website typed under the known organization's details are there when each radio is pressed again; the other organization's role has an empty Location (E5) and the known one's has its place again |
| `orgLine` | F11 to F13: the known organization's line reads "Church, trinity.example.org"; "Edit details" has the colour and underline of "Change" and puts the focus in Kind of organization with its list closed and Website in view |
| `staleBlank` | F16, two tabs: after the first role is published in one tab and the other is shown again, "Post a role" starts at The role "For {organization}" with no radios drawn |
| `lookupSays` | F17, F18: a search held back 2 s says "Searching", then shows its rows; one answered 500 or 429 says "Couldn’t reach Steeple. …" or "Too many attempts. …", not "Nothing found" |
| `periodFollows` | §17.27, pay period: a part-time role on "Per hour" with 28,000 typed keeps "Per hour" while typing and moves to "Per year" when a press leaves "From", which Next then takes; once "Per hour" is pressed it stays; on a full-time role 25 left by Tab moves to "Per hour", and a press on "Per month" that leaves the box chooses "Per month" |
| `importOffline` | §17.27: a link read whose request never reaches Steeple says "Couldn’t reach Steeple. Check your connection and try again." with the keyboard in the link box |
| `titleStill` | Nothing below the title moves while it is typed; "Listed under …" takes the list's place once the title is left, a press on Employment then lands on its pill, and Tab goes on to the list when it comes back |
| `locationLands` | Q11 (design §17.28): a press on a Location row as the search's rows land chooses nothing and the list stays; pressed 450 ms later the row is chosen |
| `importLocal` | Q12: `http://localhost:1/job` says "Steeple can’t read that address. Fill in the form below." without asking the API; `ftp://…` and plain text keep "That isn’t a web address. …"; a link given as `http://` is read as `https://` |
| `listTab` | Q4: Tab and Shift+Tab out of Kind of role close its list |

## The apply and post suites

```bash
npm run test:apply                                   # 34 groups, about 14 minutes: run it in three or four --group calls
npm run test:post                                    # 52 groups, about 28 minutes: run it in four --group calls
node tools/post-test.mjs --group mail,states         # some groups
node tools/post-test.mjs --list
```

Both run against the dev server only, because sign-in is the dev form; the one exception is
the end of apply `hold`, which also needs the built image (`STEEPLE_JOBS_IMAGE`, default
`http://localhost:8084`, run against the same API) and signs in there by posting the dev
provider to the image's `/api/v1/auth/sessions` from the page. They read
`STEEPLE_JOBS_BASE`, `STEEPLE_API_ORIGIN` and `STEEPLE_JOBS_API_START` as the browsing
suite does, start Vite on the base's port when nothing answers there, and check the API
before every group. Presses are real (`Screen.press` scrolls the control into view, then
presses where it is drawn and fails when something else is on top).

| Suite | Group | What it asserts |
|---|---|---|
| apply | `desktop`, `phone`, `narrow` | Signed out: "Sign in to apply", the role, the panel, no sentence; on `phone` the dev sign-in form's rule and boxes end where the head's rule and the text column do (`signInEdges`). The form: "Your note" and its placeholder, "Résumé", "Choose a file" and "PDF or Word, up to 5 MB"; nothing to agree to, no tick, and the button "Send application" (§17.21 B); the sentence naming the reply address on one line, "Use another email for this application" opening "Reply email" in place, Send always enabled; Send with nothing filled in says "Write a note." and "Add your résumé.", focuses the note and sends nothing; signing in at Apply puts the keyboard in the note; the tab titled "Apply: {role} at {organization}" and then "Application sent"; a picture named `.pdf` and a file over 5 MB refused as they are chosen, in the copy deck's words, not kept, not uploaded, the keyboard on "Choose a file", with the note and address kept; the file name in the form's face; "Sending", and a second press sending no second request; the request's parts `extra`, `note`, `replyEmail` and `resume` and no other; "Application sent" focused with no ring, its two sentences (the reply address and the account's address the confirmation went to), the note and file name in the `.js-applied` box with no inputs, "Edit" and "Withdraw" under them, one button "Browse roles" and the quiet link "Roles you applied for" last, storage empty; the confirmation email in the dev mailbox to the account's address, "Application sent: {role} at {organization}", one link to `/role/{slug}`; "Browse roles" to the board with "Applied" at the right of the row's second line under the pay, the employer line whole, the pay where it is signed out; on desktop no pin left on the map, nor with the account menu open (§17.16); "Browse roles" above the title of "Roles you applied for" (its heading, if focused, with no ring), and the row there with its day and no paragraph; after a reload, "Applied" once the account's reads answer (it waits for the tag: the board is drawn before them); "You applied on", the note as written and the file name: on a phone in the head under the employer line above the facts, on desktop the pinned head with "Copy link" on Close's line, above "You applied on", and the box leading the text, the head still pinned with its rule and fade scrolled to the end (in a 1440×560 window, short enough that any role's page scrolls); no second Apply, after a reload too; a reload of the apply address shows "Application sent" again with its sentences and what was sent; a second application from another tab, answered "already applied", shows "Application sent" with what the first sent. No removed sentence (notice, privacy line, "still needed") is drawn |
| apply | `kept` | Audit defects 1 and 4: "Back to the role" then Apply, and history Back and Forward, keep the note and the file; `sessionStorage` holds `{userId, name, note, replyEmail}` under the role with the account's id; a reload keeps the note and the changed address; sign-out in another tab drops them and the next person sees nothing of the first; a note stamped with another account is dropped |
| apply | `oldPage` | Design §17.21 B, over the API alone: an application that still carries a `statementVersion` part, as a page loaded before the statement was removed sends, is answered `201` like any other, with no `code` and no `statementVersion` in the answer |
| apply | `slowAccount` | Item 7 of phase 19e-S, at 1440 and 390 (360 for the second part): with `GET /me/jobs` and `GET /me/job-applications` held back 3 s, signing in at Apply draws no form until they answer, and then the keyboard is in the note; after a reload with `/auth/refresh` and the applications held back 3 s, the board is drawn without "Applied" and marks the row once they answer |
| apply | `row` | Design §17.18, a role applied for with a long employer name, at 390 and 1440: "Applied" under the pay at the row's right, at the end of the employer line (beside its last line, or under it); the employer line runs under the pay, in fewer lines than the same words beside the pay's column (measured in the page), wrapping with no ellipsis; a row not applied for is unchanged: no tag, two grid columns, the title beside the pay, its second line under both, its gap and padding |
| apply | `lost` | Audit defect 11 and C4: an answer lost after the API stored the application shows "Application sent" and the lists; when the re-read fails too, "Couldn’t reach Steeple. Check your connection and try again." with the form kept, and Send again shows "Application sent" with one application held; one lost before it arrived says the same sentence and keeps the form |
| apply | `slow` | Audit defect 9: a 4 MB résumé at 1 Mbit/s up (about 34 s) is sent, past the old 30 s limit |
| apply | `keys` | Audit defect 16: Tab from the note reaches "Choose a file", "Use another email for this application", Send; Enter on an empty Send focuses the note; a file chosen by keyboard; Send by keyboard focuses "Application sent"; a reply address that is the account's own is named once, "…to the same address.", after a reload too. |
| apply | `chooseStill` | Design §17.17, at 1440 and 390: "Choose a file" pressed where it is on screen (no scroll first, unlike `Screen.press`), a file given in the real file chooser: the page's, the panel's and the list's scroll and the back link's place unchanged; the same for "Choose another file" on Edit |
| apply | `townKept` | Design §17.17, at 1440 and 390: an organization named "Calvary Chapel of Ashburn …" in Ashburn, VA reads "{Organization}, Ashburn, VA" on the board's row, the role page, the API's printed page and the apply form |
| apply | `name` | Audit defect 14: an account named after its email's local part is asked "Your name" first, refused empty, and the name is sent as its own part and read by the employer; a named account has no box and no part. C3: the name typed survives a reload with the note. A reply address that differs from the account's only in case gives "…to the same address." |
| apply | `board` | It presses a row it has checked is clear of the pinned area heading (the list starts about 200 px down on a desktop). "Browse roles" returns to the board as it was left (place, filters, view, scroll), the row marked "Applied" and focused on desktop; from a role opened on that board, "Browse roles" on "Roles you applied for" and the wordmark both return to the same place, filters, view and scroll (on a phone the header scrolls away with the list, so the way to the menu is from a role) |
| apply | `lists` | Every case of `jobs.md`'s list rule published in one description; the app's text equals the expected blocks and the API's `/role/{slug}` page parsed in the browser |
| apply | `facts` | At 390 and 1440, for a role with a street address: the fact "Location" first, the whole address with its town, state and postcode held by no-break spaces, no link, no fact or control about a statement (§17.21 B, C), and the facts' markup the API page's own. On a phone the facts directly under the employer line, no place box, and "Show on the map" a quiet button beside "Share" under the facts, which goes to the map near the role; none on desktop. With every fact given, "Posted {date}" right after "Closes", with today's date in New York and nothing at the role's foot; the organization's website as its host without `www.`, absent when the role has none; "Provided". Design §17.16 against the printed page, row by row (label, words, quiet look): a closing date and a tradition are rows, and "Pay" with none reads "Not stated"; with neither closing date nor tradition there is no "Closes" and no "Tradition" row; a role placed by its town alone has no "Location" row; "Open until filled" is a row and a blank tradition is none |
| apply | `address` | A middling address that fits on one line stays on it, unbroken at its hyphens, in the apply sentence, "Application sent", the account menu and the employer's application list; one too long for any line breaks inside its own box, never past it |
| apply | `screens` | The map's browse pill drawn on an area's board and not beside an open role on desktop, nor on "Roles you applied for", "Roles you posted" or posting; the open account menu covers the zoom buttons (no zoom pixel shows); "Delete account" in the menu's quiet colour below a rule |
| apply | `unlisted` | Signed out, `/applied` headed by its name with the panel under it and no sentence; a role that closed after the application is a row like the others, shown from the application's own copy and ending "No longer listed." and its line ("Not opened yet"); pressed, it opens at `/applied?role=` to its title, "This role is no longer listed." and, under it, the note and file sent, with no Apply; with nothing applied for, one sentence and "Browse roles" |
| apply | `own` | An employer on its own role is told "This is your role" and "No applications yet.", is not offered Apply, and reaches its applications through "See applications"; C5: an application that arrives after the page loaded is counted ("1 application so far.") when the owner opens the role from the board |
| apply | `day` | Audit suspicion (phase 19d): in a time zone whose day is not New York's (Kiritimati or Pago Pago, whichever differs now), a role closing today in New York shows "Closes" as the API's date and "Posted" as New York's day, offers Apply, and is on the board |
| apply | `account` | Signing in at Apply with no agreements screen, and both documents recorded; the account button's name and initial; the menu: name and email, no lists until there are some, "Roles you applied for" as soon as an application is sent (no reload), "Roles you posted" once a role is posted, Escape, a press outside; the lists' foot no longer says who is signed in; "Sign out" and "Delete account" through the menu, the dialog, Escape, "Keep account", and deleting, checked against the API. Then, with `POST /me/agreements` answered 500, "Agree and continue" appears, nothing is recorded, and pressing it records both; while they are owed the header shows the account button and no "Sign in", and its menu offers "Sign out" and "Delete account" |
| apply | `hours` | Design §17.15, at 1440 and 390: the Employment fact of six roles (part-time with a note that only repeats its 20 hours, contract at 1 hour with a note of its own, "25 hrs/week", a note naming 120 hours beside 12, full-time sent with hours, interim with a note and no figure) reads "{Employment}, {n} hours a week" or the employment alone, the note quoted only when it says more, and the fact's markup equals the API's printed page |
| apply | `status` | Design §17.15 to §17.18, at 1440 and 390, every day taken from the API's own instants in the machine's zone (so it holds at any hour, in any zone): "Not opened yet" under "You applied on {day}" in the quiet face (never an error's colour or role), and "Applied {day}, not opened yet" under the row in "Roles you applied for", the row three lines (`appliedRow`: title with the row's whole width and on one line where that width holds it, employer line, one status line) in each of its three states; the employer opens it over the API, and a reload with the account's reads held back 2 s draws "Opened {day}" and no other line first, on the list and the role ("Opened by {Organization} on {day}"); signed out it says nothing, signed in again the same; Edit and "Send changes" pressed, the API keeps `openedAtUtc`, and with no reload two lines, "Opened by … on {day}" then "Changes sent {day}, not opened yet", the same after a reload with no other line first, and the row the latest fact alone, "Changes sent {day}, not opened yet"; the employer opens it again, `openedAtUtc` no earlier than the change, and the row and role say "Opened" with that day; a second application changed over the API and never opened says "Changes sent {day}, not opened yet". In Kiritimati or Pago Pago the days are the reader's own, both days of a change after an opening too. Every state's lines are read as separate lines (`linesIn`: each line its own block, each starting below the one before, no list) |
| apply | `edit` | At 1440 and 390, on a role whose text is long enough to scroll: "Edit" and "Withdraw" two quiet text buttons; Edit opens the form in place (same address, no layer) with the note as sent, "Résumé", the stored file and "Choose another file", "Send changes", the keyboard in the note, the sentence of copy deck §0 Round 9 for an application never opened, with the reply address, then without it once "Use another email for this application" opens the address (a new address typed stays in its box); Cancel sends nothing, forgets the kept edit and puts the keyboard on Edit, with the block in view clear of the pinned head; "Send changes" says "Sending", a second press sends no second `PUT`, the parts are the note and the address only; then the new words, and the status line "Changes sent {day}, not opened yet" (`#js-sent-said`, the last of the lines) holding the keyboard and the one live text in the panel, with no "Your changes were sent." anywhere; the block with Edit in view clear of the pinned head and the line in view, and the API agrees; a new Word file named with "Remove" (which puts back the stored file), sent as `resume`, replacing the stored one; a half-made edit kept under `steeple-jobs-change-1:{id}` as `{userId, name, note, replyEmail, emailOpen}`, nothing in `localStorage`, back after a reload, and Cancel then leaves what was saved |
| apply | `editTells` | Design §17.19, at 1440 and 390, with a long organization name: the edit form's Round 9 sentence for a version never opened ("…will see only the latest version when they open it.") and for one opened ("…Steeple will email {Organization} to say your application changed."), each with "Your reply address is {email}." and without it while the address box is open, the long name wrapping inside the form; a change before any opening puts no `jobApplicationChanged` row in the owner's inbox (`GET /me/notifications`); after the owner opens it (`PATCH` over the API) a change puts one, linking to that application, and the dev mailbox gets one email "Application updated: {role}" in the deck's words ending in the `?goto=` link to `/posted/{jobId}/applications/{id}`, with no note, address or file; the form then says the version is unread, a second change adds no row, and a second opening then a change adds a second |
| apply | `editName` | An account named after its email: the name box holds the name as sent and takes the keyboard; empty, "Enter your name." at the field; the new name sent as its own part and read by the employer |
| apply | `editFails` | At 1440: "Write a note." and "Enter a valid email address." at their fields with the keyboard there and nothing sent; a picture and a file over 5 MB refused as chosen, the stored file kept; intercepted answers: a 422 at its field, a 413 as too large at the résumé, 429 "Too many attempts. Try again in a minute.", 500 "Couldn’t send your changes. Try again.", no connection "Couldn’t reach Steeple. Check your connection and try again." with the API unchanged, an answer lost after the API stored the change shown as sent; withdrawn elsewhere, "Send changes" answers 404 and the role offers Apply with "Your application is no longer on Steeple.", and the apply form holds the words written. At 390, a real limit: applying and four changes over the API, then "Send changes" in the page says the rate sentence and keeps the words |
| apply | `withdraw` | At 1440 and 390: the question in place in the deck's words with the keyboard on "Keep application", same address; "Keep application" and Escape keep it, the keyboard back on Withdraw, nothing sent; 500, 429 and no connection said in the question, the application still there; "Withdrawing", one `DELETE` for two presses; the role back to Apply with "Your application was withdrawn." holding the keyboard (no ring), no application in the API, the menu without "Roles you applied for", the row without "Applied"; the line gone once Apply is pressed; applying again at once; a withdrawal whose answer was lost after the API made it shown as done |
| apply | `appliedEdit` | At 1440 and 390, from "Roles you applied for": each row's line ("Not opened yet" for the role no longer listed, "Opened {day}"), no buttons in rows; Edit and "Send changes" on a listed role, the opening and "Changes sent {day}, not opened yet" on two lines, its row beside updated at once on desktop to "Changes sent {day}, not opened yet" alone; Edit and "Send changes" on a role no longer listed, then Withdraw, asking in the organization's name; the role stays shown, no longer listed, with "Your application was withdrawn.", and leaves the list |
| apply | `noteGrows` | Design §17.18, at 1440 and 390: at 1440 "Send application" wholly in the window on arrival, unscrolled; the note box 120 px (four lines) with no scrollbar and the button in the form's flow; twenty lines typed one by one: the box never shrinks, grows 24 px a line from the fifth, no scrollbar of its own until its limit (`max(120px, 45vh)`, at least 15 lines), then scrolls inside; the box's top and the page's scroll unchanged throughout, the button under the box; the edit form's box opens at the whole nine-line note as sent, no scrollbar |
| apply | `sentKeys` | At 1440 by keyboard alone: Tab from "Copy link" to Edit and Withdraw; Enter on Edit puts the keyboard in the note; Tab order "Choose another file", the address, "Send changes", "Cancel"; Cancel back to Edit; a file chosen by keyboard; "Send changes" by Enter, the keyboard on the head's status line "Changes sent {day}, not opened yet" with no ring, then Tab to "Copy link", Edit and Withdraw; Withdraw by Enter, the keyboard on "Keep application", Shift+Tab to "Withdraw application", Enter, the keyboard on "Your application was withdrawn.", and the next Tab is Apply |
| apply | `sentScreen` | At 390 and 1440: "Application sent" offers Edit and Withdraw and no line about opening; an edit is sent there, "Your changes were sent." first in the box, above the note and not under the buttons, holding the keyboard and the one live text, and the edit survives a reload; the screen ends with the quiet text button "Roles you applied for", after what was sent and "Browse roles", which opens the list at the same place the account menu's entry does; Withdraw there returns to the role with "Your application was withdrawn." |
| apply | `openedBy` | Design §17.16 at 1440, 1024 (the stacked layout) and 390, with a long organization name: on the wide screens "Copy link" whole on Close's line, its words ending where the text column does, touching neither the title, the employer line, Apply nor the application's lines, at the same place not applied (Apply alone under the employer line), applied and opened, after a change, and with Apply held (the refresh held back 2.5 s); "Opened by {Organization} on {day}", and after a change that line then "Changes sent {day}, not opened yet" on its own, wrap within the head's text column, and inside the box on a phone, where "Share" stays under the facts; nothing wider than the screen; the row in "Roles you applied for" carries the latest fact alone, "Changes sent {day}, not opened yet", and wraps within the row |
| apply | `hold` | At 1440 and 390, every painted frame sampled from the document's start: a visitor with no flag is never held and sees Apply in the first frame showing the role; signing in keeps only `steeple-jobs-signed-in` = "1"; a reload with the session 1.2 s and the applications 3 s late never paints a visible Apply, the API's printed page holding it (`data-hold-printed`) until the app's own hold takes over, one place throughout; the printed Apply leads to "Application sent"; a flag whose cookie is gone ends at Apply within 3 s, in the held place, and the flag is cleared; a restore held 14 s falls back to Apply at about 8 s and then shows "You applied on"; sign-out clears the flag. Then on the image (`STEEPLE_JOBS_IMAGE`), where the policy is real, with `/app.js` held back 400 ms so the printed page always paints first: a visitor sees Apply in the first frame; signed in through the image's `/api/` (cookie only), a reload never paints Apply from the first frame; a dead session ends at Apply within 3 s in the held place; with `/app.js` refused and the flag set, Apply comes back by itself at about 8 s where it was held; no page reports a policy violation (`securitypolicyviolation`) |
| post | `first` | The first read returns an empty board. Post through the welcome screen, then return to the populated board after a real publish at desktop and phone sizes. |
| post | `desktop`, `phone`, `narrow` | Signed out: one heading and the sign-in panel; on `phone` the dev sign-in form's rule and boxes run the text column's width (`signInEdges`). On desktop the five steps before sign-in, none current or pressable; on a phone one colour to the foot. Signed in: the first step with "Already posted this role elsewhere? Paste its link and Steeple fills in the form." above its heading and no Back; Organization's name, kind, tradition, "Website (optional)" and "About your organization (optional)", with no link to reveal the two (phase 19g) and no statement to agree with (§17.21 B); the box labelled "Link to where this role is posted"; a link that cannot be read, beside the box, answers kept; each step's own checks and the deck's sentences; no employment chosen at first; "Listed under {kind}." and "Change", a chosen kind kept; the kind of role with the list boxes' chevron; "The role is remote" above "Location", with no town box, no state list and no statement tick (§17.21); Location answered by typing and pressing a row; nothing about a statement on Pay and dates, which labels pay optional; "Applications close" with "Open until filled" chosen and "On a date", no date box and no "(optional)"; "On a date" drawing the box (named "Closing date", no label of its own, starting at New York's today) with the keyboard in it, Next with it empty refused with "Choose a date." beside it, "Open until filled" again hiding it and keeping the date in the draft, "On a date" again showing it, the arrows choosing and going round with one Tab stop, and the role published with no date sent (§17.14); "$" inside each pay box once a figure is typed; Back and a reload; browser storage; Review's Edit links at each block's top right, each the same distance from its block's top and right edges, one rule between blocks, each fact under its step's block (Location and Employment under The role, Pay and Closes under Pay and dates, Tradition under Organization), the organization last with "Edit the organization" and its name and kind, Tradition printed once, where applications go as its last line above the bar and clear of it, the hairline above the pinned bar and the `--fade-under-head` fade above it, opaque from `--space-2`; nothing about a statement on Review; refusals beside their fields (the API's `place_not_found` beside Location); the request and its `Idempotency-Key`, with no statement field and `place` as the row chosen; no "Post a role" pill on any step, and the pill drawn on Published; the live-reload stub in place; "Published", "Copy link" with no address printed, copying the role's full address, where applications go, one colour to the foot on a phone, "See the role" and, on a phone only, "Roles you posted" (on desktop the left column's row), which opens the new role at `/posted/{jobId}` (on desktop with the list, the role current), Published, Review and that pane one column wide, Back to Published, then a second role from the header's pill; the menu's "Roles you posted"; on desktop the posted list beside Published with the new role current, a row opening it under "Roles you posted" and Back returning to Published, none on a phone; a second role at The role; still needed by label; an edit saved, its Review not saying where applications go. Every sentence §17.5 removed is asserted absent |
| post | `import` | An empty box and a non-address refused beside it; a read link says "Filled in from {host}."; with answers given, "Replace what you’ve entered with this link?" before any read, "Cancel" keeps them, "Replace" reads; once a link has filled the form the link is not offered again, nor after a reload (design §17.17); an import's town arrives as Location's answer; a page that gives a closing date arrives on Pay and dates on "On a date", the date filled in (§17.14) |
| post | `combo` | Back from the first step leaves posting and "Post a role" returns to it; the lists' filtering, keys and near spellings; Escape puts back the answer the box had (a kind chosen before "chur", "Calvary Chapel" before "bap"), in the box and in the stored draft; "Use" only when nothing matches; kind and tradition carry the select's chevron with room for it; on a phone the list in flow, under its box, its label on screen and its rows clear of a keyboard |
| post | `measure` | Pay and dates fits 390×844 with Next; The role may run past Next but nothing ends behind it scrolled to the end (both measured in notes, and The role again once answered); Review ends with an organization that has no About; Next and press counts for a first role (notes) |
| post | `startWipes` | Audit defect 5: nothing typed is lost to Back, to a link that cannot be read, or to the replace question's "Cancel". Seeds the draft on `pagehide`, after the page keeps its own |
| post | `stale` | Audit defect 12: after an application over the API, a return to the tab a minute later counts it in the role and the list, with no "Loading", the list the same node and the focus kept; one read of each kind; a failed read leaves everything; a visit from the menu reads again. Fakes `visibilityState` and moves `Date.now` on 61 s |
| post | `mail` | An application's emailed link, taken from the dev mailbox, through sign-in to that application shown alone, "1 of 2" in its step bar, Back to the list counting both, newest first, and Next to the earlier one; the linked application's name holding the keyboard with no ring; the address plain text, "Copy" beside it, "Copied" for 2 s; under the note "Open {file}" and "Reply by email", a pill drawn as the file's, its `mailto:` with the role and organization in its subject, read from its `href` and never pressed, the replies the only mail links; on desktop an application as wide as the role's head and the posting pages' 36rem column; "Close the role" a quiet text button after the two pills; on desktop a PDF in a frame from a blob with `#toolbar=0`, fetched once with the token, no tab opened, Escape; on a phone a fetch that fails closes the tab it opened and says so under the button, then the PDF opens in a new tab at its blob address, byte for byte, not in the page, and a second press reopens the file already fetched (the suite brings the page to the front after each such tap, since a page behind a tab gets no frames); a Word file as a download link, no tab; the blob address revoked on leaving |
| post | `back` | "Browse roles" begins "Roles you posted" on both layouts, drawn as the other back links, and returns to the board as the wordmark does (place and filters; the wordmark keeps no scroll either) |
| post | `states` | A role Steeple took down and a role whose date has passed; the list's rows "Expired. No applications." and "Taken down by Steeple. No applications."; the reopen question with a native date box; an account with no roles has no right pane |
| post | `expiry` | Audit defect 2: a token refused once still publishes, for one account read; a session that cannot be renewed leaves the role in the tab with none of it drawn, and the same person signing in is back on Review with every answer; storage holds an id and nothing else about the person; "Sign out" with a role half written asks in the menu, "Cancel" keeps it, "Sign out" discards it; a different person starts blank and the first one's role is gone; with nothing written there is no question |
| post | `reloadEdit` | Audit defect 3: a reload while editing keeps the step and the unsaved title, three times, the last with the session restored 1.2 s late; an edit whose session ends keeps its changes at `/post?edit=` behind the sign-in panel and returns to the step; the sign-out question for unsaved changes; it all saves |
| post | `replay` | Audit defect 6: a publish whose answer was lost is found among the person's roles and shown as Published, with one role and no "wasn’t published"; with the roles unreadable too, only "Couldn’t reach Steeple", and a correction goes as a `PATCH` to the role the first attempt made; a publish that never arrived and is not among the roles says only "Couldn’t reach Steeple", never "wasn’t published"; an unchanged role reuses its key after no answer and after a 429; a changed role after no answer goes under the same key and is published once, as corrected; a first attempt that reaches the API after the corrected role makes no second role |
| post | `twoTabs` | Audit defect 7: with unsaved changes in one tab and a save in another, a reload shows the stored role with the tab's own change kept, says once on Review that it was changed elsewhere, and saves its own field alone; an edit opened from a list read earlier starts from the stored role; an edit costs at most three account reads |
| post | `truncate` | Audit defect 8: no field on any step has a `maxlength`; a name, a tradition, an About text, a title and a description over their limits are kept whole with "{n} characters over the limit of {limit}." under the field, singular at one; Next stays and focuses the field; a reload keeps all of it; at the limit the sentence goes; Review names an optional field that is over |
| post | `expiredEdit` | Audit defect 10: an expired role opens for editing with nothing still needed and its title saves alone; a passed date is refused in the reopen question's sentence; a future date sends `{closingDate, noClosingDate}`, answers `open`, and the page says "Live on Steeple." and "The role is back on the board." with "Close the role"; "See the role" opens it |
| post | `editOther` | Edits of two roles kept apart: each role's unsaved changes under `steeple-jobs-edit-2:{jobId}`, leaving an edit asks nothing, reopening one lands on Review with its own changes, saving one sends its changes alone and leaves the other's, "Sign out" asks while a role not on screen has unsaved changes, "Discard changes", answered **Discard**, drops that role's alone |
| post | `reviewEdit` | Review while editing reads as the role page does: pay nobody stated as "Not stated", no Closes, Tradition or Location row for what was not given and no fact about a statement; a street address chosen in the edit is Review's "Location", and the town chosen again leaves no such row; the page's "Posted" left out, since Review has none, and asserted absent from Review |
| post | `editDrops` | Audit defect 15: each save's `PATCH` body exactly: the title alone; nothing for a tick pressed and pressed back; pay figures with `text: null`; a closing date set ("On a date", from "Open until filled" for a role with none) and taken away ("Open until filled"); "The role is remote" ticked and unticked brings Location back and sends nothing; a street address chosen is sent as `place` alone; the hours alone. The hours note, housing `false`, the unstated closing date, the extra sections and the source link are compared with the role as published |
| post | `typing` | Audit U2 and U13: at 390×844 and 720×450, after a link that could not be read, what is typed in "Kind of organization" lands and filters the list while the page stays put; Down to the last row scrolls the list, not the page; Enter chooses. On desktop, Tab from the name opens the kind's list, Tab from that open list goes to Tradition, from Tradition's to Website, then About, then the tick |
| post | `keyboardUp` | Playtest P4: on a phone the pinned Next stays with a box focused and no keyboard, steps aside while the visual viewport is shorter (faked by redefining `visualViewport.height`), and is back when it is not, the box still focused; Next pressed from there goes on to The role with the kind read from the name |
| post | `guess` | Audit U17: "… Church", "… Christian School", "… Seminary" and "Calvary Chapel of Ashburn" fill in Kind of organization as the field's value, a name with no clue fills nothing; opening the box selects the guess; a chosen kind survives a later name; Location is never guessed from the board: a first role's is empty, a second role's is the organization's newest role's place, a new role after a remote one has none, and a location the person chose stays when the organization is chosen again |
| post | `closeOnce` | Audit U19: closing and reopening each say so once, in the status line, which is `role="status"`; after closing the focus is on "Reopen the role", which the line describes (§17.24), after reopening on the line; the removed second sentences absent; a closed role with no applications says so once, and its row "Closed. No applications." |
| post | `oneApplication` | Design §17.13: the emailed link to a role's only application, on desktop and a phone: no step bar, the back link naming the role, its name holding the keyboard |
| post | `longName` | Audit U23: a long organization name in the phone's back link is one line, cut with "…", inside the screen, whole in its text |
| post | `editSignedOut` | Audit U16: signed out, `/post?edit=` is headed "Edit the role" above the sign-in panel on a phone and on desktop |
| post | `orgStale` | Audit C1: a role begun, the organization corrected in another role's edit, then the first finished: Review and the publish carry the corrected website and About, and the first role's public page keeps them; a change made in the role is kept through a reload |
| post | `orgName` | Audit C2: a publish whose answer and re-read are lost, then the name corrected: Published under the corrected name, one role and it open, renamed by a `PATCH /jobs/{id}` carrying `organization`, nothing closed or posted again; the API's refusal of the name said at the name field |
| post | `closeRace` | Audit C6: "Close the role" pressed while the applications read is delayed 2.5 s; the application is listed when it answers, with no "Loading applications" |
| post | `saveRace` | Audit C7: a `PATCH` delayed 4 s, Role B's edit opened and typed in meanwhile: the address, step, title and focus unchanged when A's save answers, A's save made, A's kept changes let go and B's kept; B's edit opened again is where it was left |
| post | `publishedReload` | Audit C9: a reload of Published shows Published again with the role, on a phone and on desktop, with no new role begun and one role each |
| post | `notHere` | Audit C10: the emailed link on an account with no roles (desktop) and with roles of its own (phone): "Not on this account", the address signed in, "Sign out", nothing of the application, the pane to itself; Sign out, then the owner signing in, lands on the link's application |
| post | `replayClosed` | Audit suspicion: a publish whose answer and re-read are lost, the role closed over the API, Publish again: never "Published", the role shown closed under "Roles you posted", one role, the draft let go |
| post | `closingDay` | Audit suspicion: in Kiritimati or GMT+12 (whichever is on another day than New York now), "On a date" pressed, the closing date box's `min` is New York's day; `closingProblem` and `latestClosing` at two fixed instants judge as the API does |
| post | `reviewTop` | Item 17 of 19d-P: on desktop with Review's title scrolled 6 px under the pane's top, a 5 px band at the top shows no letter pixels (screenshot decoded on a canvas) |
| post | `reloadStep` | Item 18 of 19d-P: a reload with `/auth/refresh` held 3 s keeps Organization as the step, shows no "Post a role for free" and no sign-in panel, then the typed name returns |
| post | `inbox` | Design §17.15, on desktop and a phone: unopened rows set apart by weight alone (bold name, ", not opened" for a screen reader, no badge); one `{opened:true}` per showing, none for rows only listed, a failed one silent and sent again at the next showing; back to the list focuses the row left, now plain; Previous and Next, "{n} of {m}", disabled at the ends; an applicant's change over the API brings back the weight and "Updated {day}"; "Not a fit" sinks below the rest while Next keeps the order the reading began with; a reload keeps all of it |
| post | `marks` | A radiogroup "Mark application from {name}" of "New", "Contacted", "Not a fit"; a press checks it at once and saves with no Save button, kept after a reload; a refused save puts the mark back with "Couldn’t save your change. Try again."; quick presses with the first request held go one at a time and end on the last pressed, on screen and in the database; Right, Left and Space |
| post | `gone` | The withdrawal email's `goto` to `/posted/{id}/applications`, signed out and in and as the address itself, landing on `/posted/{id}`; a withdrawn application's address lands on the list with "That application is no longer here…" holding the keyboard and the count right; a row withdrawn while the list is open opens to that line and the role and its line in "Roles you posted" count one fewer; with every application withdrawn the line alone |
| post | `hours` | "Hours a week (optional)" under the employment pills for all but Full-time, numeric keypad; 100, 2.5 and 0 refused with "Enter a whole number from 1 to 80."; kept through a reload; Full-time hides it and publishes `hoursPerWeek: null`; Review's Employment fact; the API's 422 on `hoursPerWeek` said at the box; an edit's `PATCH` sending the hours alone, its Review and role step; an import filling 20; an older role's hours note kept through a title edit |
| post | `marksSaid` | Design §17.16, on desktop and a phone: a row for a New application reads "New", bold while unopened; the marks keep the name "Mark application from {name}" and are described by "Only you see this", drawn beside the pills (or under them) in a row of their own, smaller than the note; the chosen pill's background and ink equal a chosen employment pill's (a `.js-seg__opt` put in the page to read them) and differ from the others'; the pills' face under the note's and the résumé button's, the group no taller than that button; a press (its `PATCH` held 1.2 s) fills its pill at once; each row carries its mark. Then the API's answers rewritten in the shape §17.16 gives them (the opening kept through a change): one opened before its change is bold and showing it sends `{opened:true}` once, one opened after its change is plain and showing it sends nothing |
| post | `reviewHeads` | Design §17.16, on desktop and a phone, Review seeded: the blocks headed "The role", "Pay and dates", "Description", "Organization" (`h2`, the role and the organization `h3` under them), each with "Edit" on its line at its right, named "Edit the …"; the headings no larger or heavier than a field's label (a `.js-label` put in the page) and at most half the title's size; no "Edit the …" written out; each Edit opens its step with the keyboard on the step's title, and Back returns to Review |
| post | `draftSaved` | Design §17.16, on desktop and a phone: no "Draft saved" on a blank form; after a typed name, "Draft saved" beside "Step 1 of 5" (phone) or on the line of "Post a role" at the left column's right, baseline to baseline, above the steps (desktop, §17.17), nothing else moved; a MutationObserver on visible `role="status"` lines sees it said once, with the tab's draft already holding the name; more typing says nothing; a reload shows it at once, the next step keeps it unsaid; an edit of a posted role draws none |
| post | `comboScroll` | Round 5, at 390×844 and 1440×900: Enter and a tap on a suggestion in Tradition, Kind of organization and Kind of role leave `window.scrollY + #js-sheet.scrollTop` where it was (on the phone the open list has first scrolled its question to the top); scrolled back to the top, `#js-sheet` has no `min-height` left |
| post | `fillCut` | Round 5 at 1440×560 (a window short enough that the first step scrolls): the Organization step swept down and up by mouse wheel; at no position is the link ("Already posted this role elsewhere? …") drawn with its top above the bar's edge (`#js-sheet`'s top or `#js-top`'s bottom, whichever is lower); it is drawn whole at the top and gone once it would be cut; Shift+Tab from the name reaches it, drawn whole |
| post | `reviewSteps` | Design §17.17, at 1440×900 and 390×844, Review seeded with every field stated (remote with a head office, part-time with hours and an hours note, pay, housing, a closing date, tradition, website, About): field by field, each field of §16.8 printed under exactly one block, the block of the step that asks for it; no fact under another step's block; the role page's facts each once in its order; a block's facts apart from its own lines; then for each field a press on that block's Edit opens the step holding the field's box, and Back returns to Review |
| post | `markSaved` | Design §17.17, at 1440×900 and 390×844: "Only you see this" before any press; with the `PATCH` held 1.2 s, the pill filled and the label still claiming nothing; once it answers 200, "Saved. Only you see this.", the row, pills and label in the same boxes, and `#js-mark-said` saying "Saved." once (a MutationObserver); a refused save (500) puts the pill back, says the deck's sentence and the label reads "Only you see this" again, nothing more said; the next save is said again, and the API holds the last mark |
| post | `fillOffer` | Design §17.17, at 390×844 and 1440×900: the first step offers the link in the deck's words, two balanced lines with a leading of at least 1.35 at 390 and one line on desktop, inside the page and clear of "Step 1 of 5" or the heading; steps 2 to 5 do not offer it, walked by Next; the first step offers it again from Review's Edit; an edit offers it on no step |
| post | `stepBar` | Design §17.17: at 390×844 Back at the bar's left, its words (not its box) on the bar's gutter as a back link's are (design §17.20), and Next (Publish) at its right on every step, Next's left edge and width the same on steps 1 to 5 (step 1 has `.js-step__back--held`, `aria-hidden`, no Tab stop), the way on at least twice Back's width and Back a 44 px target; a tap on Back goes back; with the keyboard up (the visual viewport shortened) the bar steps aside and comes back unmoved; editing, "Save changes" in the same place on Review and on a step with "Back to review". At 1440×900 the primary button first and Back after it, Next's left the same on every step |
| post | `keys` | A first role by keyboard alone on desktop: Tab to each field, Space for the tick, Right and Left along the employment pills, Space on "The role is remote" taking Location off the form and bringing it back, Location answered by typing and Enter on a row, Enter on Next and on the step list, Publish; Tab presses to each stop in a note |
| post | `lists` | Design §17.21 A, with a real pointer at 1440×900 and a real finger at 390×844 (`mouse.click`, `touchscreen.tap`, never a scripted click): for Kind of organization, Tradition, Kind of role and Location, a press on the empty box opens its list; a row pressed is the answer, the list closed and the keyboard still in the box; **a press on that box, which already has the focus, opens the list again**; a press while it is open leaves it open; a second row pressed replaces the answer. The pay period, the form's one native `<select>`, takes a press and the keyboard, and a new choice twice running (on desktop the browser's own list, once a pointer opens it, takes no keys from the harness, so it is reached by Tab and its entries by their first letter; on a phone it is tapped open and chosen from each time) |
| post | `location` | Design §17.21 C and E at both sizes: Next with the box empty says "Enter the location."; two characters ask the server nothing; three ask once, 250 ms after the last keystroke, and the rows are the server's in order; a row pressed fills the box with its words and the draft with its parts; a letter typed after a choice clears the answer and keeps the words, and Escape puts the answer back; words with no answer are refused with "Choose a location from the list."; arrows and Enter choose a row; a street address row holds `addressLine`, `postcode`, `lat` and `lng`; with nothing found the list is the one line "Nothing found for “{text}”. Try the street address, or the town and state.", clear of Next, and a search that fails (the request aborted) shows the same; an answer to an older request that arrives late never replaces a newer one; with no rows "Vienna, Virginia" and "Vienna, VA" are taken as that town on Next and the box then reads "Vienna, VA", while a street address is never taken from typing; a draft kept with `city` and `state` opens with that town and loses the old keys |
| post | `remote` | Design §17.21 D at both sizes: "The role is remote" stands directly above Location; ticked, Location is not on the form, nothing above the tick has moved and no label has changed; unticked, Location is back with the words and the answer it held; a remote role is published with `place: null` and its Review and page say "Remote" with no head office; an edit of a remote role that changes its title sends the title alone, so the place it has stays |
| post | `address` | Design §17.21 C in public, at both sizes: Review shows the whole address as the fact "Location"; the role is published with the address and its own point; its page shows the whole address under an employer line that still ends "Leesburg, VA"; the board's row says "Leesburg, VA" and no street. On desktop, a town role and the address role of one town pressed in turn: the second press does not move the map, the address role's pin stands on its address exactly as a town role's stands on its town (each pin's drawn place less where the map draws its point, within 2 px), which is at least 3 px from where the town's centre is drawn, no other mark moves between the two, and with the role closed the pin is gone and every other mark is where it was |

What they need and what they do about it:

- **Import is answered inside the page.** `POST /api/v1/jobs/import` is intercepted: one
  answer with several `missing`, one `422 import_unreadable`. No third-party address is
  in either suite. Reading a real listing is a check made by hand.
- **The emailed link comes from `GET {API}/dev/mailbox.json`.** Its host is the venue
  site's; the suite takes the `goto` path from it and opens that on its own base.
- **Every person a suite signs in is deleted when it ends** (`forgetPeople()`, `DELETE
  /me`), which deletes their applications and only *closes* their roles.
- **A run removes the rows it made.** `browse-test`, `apply-test`, `post-test`,
  `probe-test` and `walk.mjs` read the ids in `jobs`, `job_applications`,
  `job_organizations` and `job_places` before the first group (`keepBoard` in
  `tools/driver.mjs`), and after the last, whatever its groups did, delete every row that
  was not there, then print `board` with each table's count before and after; a count that
  differs, or a database it cannot reach, is a failed assertion. Ctrl-C and `SIGTERM` run the
  same deletion first. It goes through `docker exec <container> psql`, the container being
  `STEEPLE_JOBS_PG` (default `steeple-jobs-dev-pg`, `steeple-jobs-dev-pg-b` when the API
  is on port 5301): every suite now needs it, not only `expiredEdit`. It deletes rows of
  any origin made during the run, so two suites must not run at once against one database.
  A run killed with `SIGKILL` leaves its roles: they become the board's newest and turn
  the browsing suite's `states` group red; reset the database.
- **The applying and posting suites answer `/@vite/client` with a stub**, because the dev server
  reloads every open page when any session saves a file, and a reload mid-group empties
  the form it is checking. Its pages get no hot updates; open a page through its local
  `open()` so the stub is in place before the first load. A group that clears `rules`
  keeps the stub (`rules.splice`).
- **A dev server older than a module's last save serves it under two addresses.** The app
  imports a module saved since the server started as `…/board.js?t=…`, while a suite's
  `import('/src/data/board.js')` gets a second, empty copy: post-test's `guess` then fails
  with "Cannot read properties of undefined (reading 'id')". Restart the dev server before a
  gate run when other sessions have been editing.
- **A multipart body cannot be read from the request.** The `name` group records the
  parts as the page appends them (`watchParts`) instead; so do `edit` and `editName`.
- **Apply, change and withdraw share five writes a minute per account.** The groups of phase
  19g-S pace themselves by giving each frame a person of its own and making at most five
  writes with each; a failure is an answer made up in the page (`rules`) unless the group
  says it is the API's own, as `editFails`'s 429 is.
- **Headless Chrome has `navigator.share`.** A phone frame shows "Share"; to see "Copy
  link" there, delete `Navigator.prototype.share` before the page loads.
- **`states` doctors `GET /me/jobs` on its way into the page**, because a role cannot be
  taken down or expired through the public API. The database is not touched.
- **`expiredEdit` writes one row of the database**, because the API has to refuse and
  relist the role itself: `docker exec <container> psql` sets the role's `ClosingDate` and
  `ExpiresAtUtc` into the past. The container is `STEEPLE_JOBS_PG`, by default
  `steeple-jobs-dev-pg` (`steeple-jobs-dev-pg-b` when the API is on port 5301). With the
  wrong container the group is red at "the role has expired".
- **`replay` loses an answer by failing the page's request and sending a copy on.** The
  rule's `seen` posts the same body and headers to the API from the suite, and the page's
  own request is failed 1.5 s later, after that copy was answered. Failing it at once
  makes the page read the roles before the role exists.
- **A seeded draft needs the history entry too** (`seed()`): the draft is written on
  `pagehide`, after the page keeps its own, and `history.state.post` is set to the step,
  or the reload opens the step the entry names.
- **The clipboard needs permission** in headless Chrome: `open.withClipboard()` grants
  `clipboard-read`, `clipboard-write` and `clipboard-sanitized-write`. Without the third,
  a read returns an empty string and the copy looks broken.
- **`Screen.signIn()` waits on the root's `data-account`**, not on the panel: the panel is
  out of the page while the API is asked what the person has to accept, and a wait on the
  panel can pass in that gap and miss the agreements step. A sign-in through the panel
  accepts the terms itself, so `#js-agree` appears only when that acceptance fails or a
  restored session owes a newer version; `signIn()` presses it when it is there. With no
  panel on the screen, `signIn()` opens the header's.
- **The header's account items** (`suite.mjs`): `s.accountMenu(item)` opens the menu and
  presses `applied`, `posted`, `signout` or `delete` (`#js-acct-<item>`); `s.accountItems()`
  lists what the menu offers; `s.signOut()`; `s.watchAccount()` then `s.accountSeen()`
  give every value of `data-account` since, to prove a step was never shown;
  `agreementsOf(email, name)` reads `GET /me` beside the page. The account button is
  `#js-nav-account` on desktop and `#js-top-account` on a phone (`.js-acct__btn` either
  way), and "Sign in" `#js-nav-signin` / `#js-top-signin` (`.js-acct__signin`).
- **Rules can hold a request back**: `{ match, delay }` with no `answer` lets it go on to
  the API after `delay` ms (both `suite.mjs` and `browse-test.mjs`).
- **A console error the test asked for is declared** with `s.expect(pattern)` before it
  happens (a 422, a 409, a revoked blob). Anything else fails the page at `close()`.
- Screenshots go to `runs/apply-test/` and `runs/post-test/`, one per screen and frame.

## The press suite

`node tools/press-test.mjs` (`npm run test:press`), with `--group a,b` and `--list` as the
others. It is the home of every regression a hands-on pass finds (design §17.22): a new
fault gets a group here, named for what it holds, and the group says the fault's id.

- **Real input only.** `Hand` wraps a `Screen`: `press` reads where the control is drawn,
  fails when something else is on top of its middle (`covered by …`) or it is outside the
  window, and presses there with `page.mouse` (desktop, laptop) or `touchscreen.tap`
  (phone); `count: 2` is a double-click. `scrollBy` is the wheel over the control's own
  scrolling box, or a finger's drag on a phone; `reach` scrolls only when the control has a
  scrolling box or is outside the window, so it never sends a wheel over the map. `typeIn`
  presses the field and types; `keys` presses keys; `choose` presses "Choose a file" and
  answers the real file chooser; `back`, `forward` and `reload` are the browser's. Never
  `el.click()`, a dispatched event or a value set by script in a group here.
- **A control under an inert layer cannot be found by `press`**: `elementFromPoint` gives
  the layer. To press where a covered button is drawn (a press outside Filters), keep the
  box `press` returned and use `pressAt(x, y)`.
- **Two taps within about half a second are one double-tap** on a phone (`detail` 2, 3),
  and the app drops the second press of a double press on a button that opened a layer
  (S7). Wait 600 ms between taps that must count as two presses.
- The dev server's client is stubbed (`VITE_CLIENT_STUB`), because another session saving a
  file would reload the page and empty a form mid-group.
- `STEEPLE_JOBS_PG` names the database container, as for the other suites; the run puts
  the board back as it found it.

| Group | Holds | Frames |
|---|---|---|
| `filtersApply` | S1 Filters beside the apply form; a press outside keeps the keyboard where it went | desktop |
| `appliedGone` | S2 `/applied?role=` on reload, listed or not, with the account's reads late | desktop, phone |
| `emailLink` | S4 the confirmation email's link opens the application, through sign-in | desktop, phone |
| `legal` | S3 Privacy and Terms name the account menu | desktop |
| `title` | S5 "near" in the board's title | desktop |
| `filterBack` | S6 one history entry per closed panel, removed chip and "Clear filters" | desktop, phone |
| `double` | S7 a double press on each opener leaves it open; a quick tap after a closing tap opens again | desktop, phone |
| `chipKeys` | S8 the keyboard after a chip goes and after "Clear filters" | desktop |
| `whereStill` | S9 nothing under the Where box moves as it opens and closes; T3 nor under a place on two lines, opened, typed in and closed | desktop, phone |
| `sheetMark` | S10, S11 each mark's sheet leaves it clear; Close puts the place back and does not move the map | phone |
| `filterOut` | §17.25 a filter the selected role does not pass takes its card, pin and `role=`; Back and Forward; an open role stays until Close | phone, desktop |
| `whereAny` | §17.25 with "Senior pastor" on, "Alex" offers Alexandria ("No roles nearby": the dev seed has no senior pastor near it); choosing it keeps the filter, and "Clear filters" shows its roles | desktop, phone |
| `signOutAsk` | S12 "Sign out" with an application half written asks; Cancel keeps it | desktop, phone |
| `twoTabs` | S13 Send replaces an application sent from another tab | desktop |
| `grades` | S14 a grade pressed twice undoes the school it turned on | desktop |
| `emptyFile` | S15 "That file is empty. Choose another file." | desktop, phone |
| `skipTrap` | S16 the Filters panel holds the keyboard | desktop |
| `marksWhole` | S17 every mark whole on arrival | desktop, laptop |
| `headings` | S18 a short line alone is a heading, in the app and the API's page | desktop |
| `waiting` | seen once: "Loading your applications" while the session is restored | desktop |
| `emptySend` | seen once: an empty Send on a phone leaves the page where it was | phone |
| `appliedFresh` | T1 an application the organization opened, and a role it closed, show on "Roles you applied for" at the next showing and on a return to the tab (each waits out the 3 s a read stays fresh) | desktop, phone |
| `withdrawSeen` | T2 under a note longer than the screen, "Withdraw" shows its question and both buttons; "Keep application" shows Withdraw | desktop, phone |
| `remoteNote` | T4 no "See them in the list" beside "Roles you applied for"; T9 the link and "Remote roles" in the Where box put the keyboard on the Remote heading | desktop, phone |
| `wordmark` | T5 the wordmark pressed on the board adds no history entry; from a role, one Back returns | desktop, phone |
| `editEscape` | T6 Escape in the form that changes a sent application leaves the form and the role, at `/applied` and on the role page | desktop |
| `filtersLoading` | T7 Filters opened while the board is held back 3 s reads "Loading roles", then the count; with the board answering `500` it is not offered | desktop, phone |
| `closedBehind` | T8 a role closed over the API behind the open page: pressed, it says no longer listed and leaves the board on Close; applied for, Send says so, keeps the note, and "Back to the role" offers no Apply | desktop, phone |
| `fileName` | T10 a file name that wraps leaves "Remove" on the gutter, 44 px tall | phone |
| `sendingHeld` | T11 with Send held back 2.5 s the note takes no typing and the file stays; what is sent is what was shown | desktop |
| `sentGone` | Q1, Q6, Q9 (design §17.28): Edit heads "Application sent" and the tab "Edit your application"; withdrawn over the API and the tab shown again (after the 3 s a read stays fresh), the screen becomes the role with "Your application is no longer on Steeple.", Apply and the keyboard on the sentence; the role says "Applied {day}" | desktop |
| `whereTyped` | Q3: "Arlington, VA", "arlington va", "ARLINGTON, va", "Alexandria, VA" and "Leesburg VA" offer first the row the town's name alone does | desktop |
| `whereTab` | Q4: Tab and Shift+Tab out of the open Where box close its list, keep the place and put the keyboard on the next stop | desktop |
| `whereLanding` | Q11: a row of the list a press opened is chosen at once; a row typing just drew takes no press for 400 ms, then is chosen | desktop |
| `noneOnce` | Q10: an empty filtered board says "No roles" in the count alone, with "Clear filters" and no map sentence | desktop |
| `signInSaid` | Q7: the panel's sign-in answered 429 says "Too many attempts. …", and with no connection "Couldn’t reach Steeple. …" | desktop |

The whole suite runs in about five minutes; split it with `--group` if a tool call is
shorter. `whereStill` needs the dev seed's institution "Reformed Theological Seminary,
Washington DC" (`near:inst:reformed-theological-seminary-washington-dc`), the place it uses
for a name on two lines.

## The roles-posted press suite

```bash
npm run test:press-posted                                      # 17 groups, about 4 minutes
node tools/press-posted-test.mjs --group address,deleted       # some groups
```

Against the dev server and a Development API, as the apply and post suites (same
environment variables, same `suite.mjs`). Every input is real: `Screen.press` (a mouse
click or a finger's tap where the control is drawn), `page.keyboard`, `page.goBack()` and
`page.goForward()` for the browser's own Back and Forward, and a second tab brought to the
front and closed again for "the tab is shown again" (headless Chrome hides the first page
for it, a real `visibilitychange`). Text is typed by keys into boxes it pressed; nothing is
clicked, valued or dispatched in the page. Applicants are other people applying over the
API. The one thing set in the page is `fresh`'s way to Published: a history entry holding
the role (`{post: 'published', made}`, which is what a reload of Published reads), so the
group does not depend on the posting form.

| Group | What it asserts |
|---|---|
| `address` | E4, 1440: on `/posted` a press on an application's row gives it its own address; a reload shows it; Back returns to the list, Forward to it, the back link to the list |
| `deleted` | E7, 390 at 80 ms and 350 ms and 1440 at 120 ms: a double press on "Delete account" sends one `DELETE /me` and "Your account is deleted" stays; a press on the scrim and (desktop) Escape leave it, the focus on "Browse roles", which closes it on the board |
| `count` | E13, 1440 and 390: with the applications' read held back 2.5 s, the role's sentence is "Live on Steeple." alone until they are read, then counts them |
| `fresh` | E14, 1440 and 390: back on a role's list from an application, the list is read again (a withdrawn one gone, a changed one "Updated"), and its row beside it counts again; the tab shown again reads it again; "Roles you posted" arrived at again counts the newest; beside Published (1440) the tab shown again reads the roles' counts |
| `viewer` | E15, 1440: the PDF viewer opens on Close; nine Tabs and nine Shift+Tabs stay in it, round Download, Close and the frame; nothing behind is reachable (`inert`); Escape gives the focus back to the résumé's button; a press beside the viewer puts it away and does nothing else |
| `dialogs` | E16, 1440: the sign-in panel and Filters (signed out), "Delete your account?" and "Your account is deleted" each hold Tab and Shift+Tab; Escape closes the question with the focus on the account button |
| `discard` | E19, 1440 and 390: "Discard changes" with nothing changed leaves at once; with a change it asks **Discard your changes?**, the focus on **Keep editing**, which keeps the change (Escape too); left by the wordmark, the role reads **Continue editing**, after a reload too, and brings the change back; **Discard** drops it, the role reads "Edit the role" and the API holds the old title |
| `reopen` | 1440 and 390: a double press on "Close the role" closes once, reopens nothing, and leaves the focus on "Reopen the role"; Enter there reopens |
| `copy` | 390 and 1440: a long applicant address wraps inside its box and "Copy" sits after its last line, inside the column |
| `steps` | 1440 and 390: from an emailed link, "Next application" then Back returns to the first, Forward to the next; from the list, each Next and Previous is undone by Back; the back link from a stepped-to application reaches the list in one press |
| `see` | 390 and 1440: "See the role" from Roles you posted names its way back "Roles you posted" on a phone ("Close" on desktop) and goes there |
| `editFocus` | F14 (design §17.27), 1440 and 390: after "Save changes" ("Your changes are saved.") and after "Discard changes" the focus is on the role's title |
| `resumeFails` | F19, 1440: a résumé answered 500 is said once, in the viewer; closed, the application says nothing and the focus is on the résumé's button, which opens the file on the next press |
| `arriveTitle` | §17.27, 1440 and 390: "Roles you posted" and "Roles you applied for" pressed in the account menu put the focus on the screen's title; "Not on this account" opened by its address puts it on its title |
| `editAddress` | Q2 (design §17.28), 1440 and 390: `/post?edit=` signed out, with the session restore held back 1.2 s (the order that redirected), keeps its address with "Edit the role" the one title, over the sign-in; signed in, the edit opens there |
| `signInTitles` | Q5, 1440 and 390: `/post`, `/posted` and `/applied` signed out have one visible title, the screen's own, in the right-hand pane over the sign-in form |
| `closeSays` | Q7, Q8, 1440: "Close the role" held back reads "Closing"; a reopen that never reaches Steeple says "Couldn’t reach Steeple. …", one answered 429 "Too many attempts. …" (each press waits out E1's 400 ms) |

The API's `jobs-account` limit is 120 reads and marks a minute per account (it was the
shared `manage` 30, which a quick hand-made run met within 40 seconds). Each group makes its
own employer, so groups do not share it.

## The bot check

`botcheck-test.mjs` runs with Turnstile on at both ends, on Cloudflare's test keys, which need
no account: site keys `1x00000000000000000000AA` (passes, visible), `1x00000000000000000000BB`
(passes, invisible), `2x00000000000000000000AB` (blocks); secrets
`1x0000000000000000000000000000000AA` (passes), `2x0000000000000000000000000000000AA` (fails),
`3x0000000000000000000000000000000AA` (token already spent). Every widget gives the same
token, `XXXX.DUMMY.TOKEN.XXXX`, so a fresh token is proven by counting the widget's answers
and resets around each request (`window.__bc`), never by comparing tokens. The API is shown
to be checking by a control request with no token, refused `403 turnstile_failed`; its log
names one `siteverify` call per check.

1. The API with the check on. `failing` and `spent` restart it themselves, so give the
   command with `$TURNSTILE_SECRET` in it, in single quotes:
   ```bash
   export STEEPLE_JOBS_API_START='cd <published API> && exec /usr/bin/env ASPNETCORE_ENVIRONMENT=Development \
     "ConnectionStrings__SteepleDb=…" Flags__jobs.front_door=true Turnstile__Mode=enabled \
     Turnstile__SecretKey=$TURNSTILE_SECRET /usr/local/share/dotnet/dotnet Steeple.Api.dll --urls http://localhost:5304'
   ```
   They stop whatever listens on the API's port, start this with each secret, and leave it
   running on the passing one (log: `$TMPDIR/steeple-jobs-botcheck-api.log`). Stop it when done.
2. A page built with a site key: the dev server started with `VITE_TURNSTILE_SITE_KEY=<key>`,
   or the image built as `docs/contracts/web-jobs.md` (Running the image alone) shows, on
   its own port. `STEEPLE_JOBS_SITE_KEY` tells the suite which key it was (default the
   visible passing one); `blocked` needs the blocking key, and with the invisible key
   `pages` checks the widget takes no room instead of holding it.
3. `STEEPLE_JOBS_PAGE_PORT` (default 8093) is the page the link above the first step is
   given, `http://127.0.0.1:<port>/organist.html`. The fetch rules refuse an IP address, so
   the API never reads it: the check passes, then the import answers `422
   import_unreadable`, and the suite asserts the page server saw no request.

```bash
STEEPLE_JOBS_PG=<container> STEEPLE_API_ORIGIN=http://localhost:5304 STEEPLE_JOBS_BASE=http://localhost:8085 \
  node tools/botcheck-test.mjs --group pages,stories
node tools/botcheck-test.mjs --group failing,spent,field     # restarts the API
STEEPLE_JOBS_SITE_KEY=2x00000000000000000000AB node tools/botcheck-test.mjs --group blocked
```

- **The image has no development form.** There a seeker signs in with the panel's own widget
  token, read from Turnstile, sent to `POST /api/v1/auth/sessions` with the development
  provider and `refreshTransport: "cookie"` over nginx, then a reload; `blocked` sets the
  `steeple_refresh` cookie from a sign-in beside the page. Sign-in's own refusal is pressed
  only on the dev server.
- **The suite's own sign-ins beside the page send the test token** (`DUMMY_TOKEN` in
  `suite.mjs`), which an API with the check off ignores; under the failing secret they are
  refused too, so people made then are left until the next run under the passing one.
- **`window.turnstile` must not be defined before Cloudflare's script runs.** The script
  then thinks it was loaded twice and draws nothing. The suite wraps `render` and `reset`
  in a capturing `load` listener instead.
- **Ask Turnstile, not its hidden input.** `cf-turnstile-response` keeps its value after the
  widget is forgotten; `turnstile.getResponse(host)` does not.
- **`pages` waits 3 s on the board** before Apply: a quicker press reaches the panel before
  Turnstile has swept a widget made off the page, and the fault this guards hides.
- Machine load can stall headless Chrome (`Network.setCacheDisabled timed out` at a page's
  opening); run the group again.

## Truths that produce convincing, wrong results when ignored

- **"Already posted this role elsewhere? …" hides while the desktop step is scrolled past it** (design §17.16):
  `#js-sheet.is-past-fill` is set by a `scroll` event, so a `press('#js-fill-open')` made
  with the sheet scrolled finds it covered (`Screen.point` scrolls and hit-tests in one
  task, before the event). Scroll the sheet to the top and settle first (`toTop` in
  post-test.mjs), as a person scrolls up to it.

- **Never press "Reply by email" under "Roles you posted"**, by hand or in a suite.
  It is the product's one `mailto:` link, and a press opens a draft in the owner's real
  mail app (`blockExternalProtocols` stops it, but nothing should test that by trying).
  Read its `href`.

- **A tap that leaves Chrome's selection elsewhere drops what is typed.** After a tap on a
  box, `keydown` and `keypress` reach it but nothing is inserted when the frame's selection
  stayed in the box typed in before (seen after a link that could not be read). The
  combobox sets the caret when it opens; a suite that types into a box the page focused
  itself may meet the same thing, and `keyboard.sendCharacter` hides it.
- **`daysOn(n)` counts New York's days,** as the API judges closing dates; a date built
  from the machine's day is a day off for part of every day.
- **The address of an account screen ends with the board's query.** `/applied?at=us` and
  `/posted/{id}?role=…` are correct. Compare the path, not the whole address.
- **The dev mailbox holds every run's mail.** Find a message by the role's title or the
  applicant's name, never by position.
- **A draft survives in `localStorage` under the account's id** (`steeple-jobs-draft-3:{id}`,
  an edit's `steeple-jobs-edit-3:{id}:{jobId}`), through a reload, a closed tab and a
  session that ends, and pages of one browser context share it. A page reused after a
  posting journey, or a new page in the same context for the same person, opens `/post` at
  the step it was left on. Use a new account (or a new context) for a fresh start. A seeded
  draft goes under the key of `__probe().userId` with a `savedAt` and a new `posting` id,
  and the history entry is given that id, or `arrive()` shows the posting's Published. Next,
  Back and Publish take no press in a step's first 400 ms; post-test's `open` waits that out
  before every `#js-next` and `#js-prev`. `s.signOut()` on a page with a role half written stops at the menu's
  question: press `#js-acct-signout-yes`.
- **An edit's `PATCH` holds only what changed.** Assert the fields that were changed and
  read the rest from `GET /me/jobs`; `patched.organization` is absent unless the
  organization was edited.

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
  A new `@example.org` address creates a person who has not accepted the terms; signing
  in under the panel's terms line accepts them for it, so the agreements prompt shows only
  when `POST /me/agreements` fails. Drive the prompt by answering that request with a 500.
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
| `userId` | the signed-in account's id, or null: the key a seeded draft goes under |

## The walk and council rounds

```bash
node tools/walk.mjs                                  # both stories, desktop and phone, about 90s
node tools/walk.mjs --group post-phone               # one story at one size
STEEPLE_WALK_OUT=round-2 node tools/walk.mjs         # frames under runs/walk/round-2/
python3 tools/council.py runs/walk/latest/seek-phone runs/council/round-N/seek-phone \
  --goal "You were looking for a job in Christian ministry near Richmond, Virginia. You found one and applied for it." \
  --note "Sign-in on the real site is a Continue with Google button and a Continue with Apple button. In this session it was a test form asking for an email address and a name, so do not judge that form."
```

`walk.mjs` photographs a seeker applying and an employer posting and then reading an
application. It asserts only what every `Screen` checks at close. Each frame is saved with
the sentence that says what the person did to reach it (`captions.json`).

`council.py` is the council skill (`~/.claude/skills/council`) for a website: the same two
blind reviewers, Opus and Sol, with the same isolation, and a brief and sheets of this
project's own (`tools/council/`), because the skill's brief asks about a game and its tiles
are too small to read interface text. Phone frames go four to a sheet at full size; desktop
frames two to a sheet. Each reviewer scores Clarity, Effort, Words, Look, Trust and
Overall; a round is the four walks, so eight reviews, and takes about ten minutes.

- **Reset the database before a round.** A role left by an earlier run sits at the top of
  the board and the reviewers read it as the site's fault.
- **Never give a reviewer anything but the sheets, the goal and the note.** No design
  context, no earlier findings, no other review.
- **The goal is what the person came to do; the note is what they would know that the
  frames cannot show.** Neither may explain the site.
- The employer walk's applicant applies over the API between two frames; its caption says
  so ("A little later, after someone had applied").
- The seeker walk, after "Roles you applied for", shows "Not opened yet", then the seeded
  church (`naomi.ellery@example.org`, signed in over the API, never deleted) opening the
  application and a reload saying "Opened {day}", then Edit, a sentence added to the note and
  "Send changes", after which the opening is kept on its line and "Changes sent {day}, not
  opened yet" is on the next. It never withdraws: the reviewers are told the person applied.
- The walk presses a control that is on screen and uncovered where it is drawn (`tap`), as a
  person would; `Screen.press` centres it first, which once scrolled a phone's page so the
  header's pill showed cut at the top edge (round 5, seek phone frame 11), and scrolled the
  desktop's apply panel 35 px when "Choose a file" was pressed, leaving "Back to the role" cut
  (round 6, seek desktop frame 14: the app itself moves nothing, `chooseStill`). The walk's
  `choose` presses the same way.
- The date box follows this machine's locale (day first), which the walk cannot change; say so in
  `--note`.
