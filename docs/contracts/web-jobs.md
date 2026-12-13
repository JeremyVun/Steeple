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
| `/post` | Post a role: the five steps, then published. `/post?edit={jobId}` edits a role already posted | yes |
| `/applied` | Roles you applied for. `/applied?role={slug}` has that role open beside the list | yes |
| `/posted`, `/posted/{jobId}`, `/posted/{jobId}/applications/{applicationId}` | Roles you posted, one role's applications, and one application shown alone | yes |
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
| `q` | Search terms for role title and organization, up to 100 characters |
| `role` | The selected role when it is not the open one |
| `view` | `map` on a phone showing the map. Absent means the list |

The steps of `/post` share the one address. The step showing rides in
`history.state.post` (`organization`, `role`, `pay`, `description`, `review`,
`published`), so Back walks the steps. There is no Start step: a new role opens at the
first step it needs (`role` when the account has one organization, else
`organization`), and Back from that step leaves posting with the draft kept. Before a step pushes a new entry, it stamps the
entry it leaves with that entry's own step (`markEntry` in `ui/post.js`). That is how
Back to an address opened directly finds its step. A reload returns to the step held in
the draft. Each entry also carries the posting's id (`history.state.posting`, a UUID made
when the role is begun and kept in its draft). Once that posting is published, every entry
of it shows Published for the role (design §17.24 E3): `draftStore.markPublished` keeps the
last ten postings published in the tab in `sessionStorage` (`steeple-jobs-published-1`, the
role as the API answered it) and `arrive()` asks `publishedBy(posting)` first, so Back and
Forward never show an empty form. A new role starts only from "Post a role". Every step,
reached by Next, Back or the browser's Back, is drawn from its top, on a phone as on desktop
(E22: `popstate` scrolls the window to 0 on `/post`). The query that holds the board's state stays on every screen's address, so
the way back to the board is the board as it was left.

`/?goto=<path>` (links in emails) is resolved against a closed list (`/posted`,
`/posted/{id}`, `/posted/{id}/applications`, `/posted/{id}/applications/{applicationId}`,
`/role/…`, `/applied`, `/applied?role={slug}`) and anything else is dropped (`core/router.js`,
`resolveGoto`). The confirmation email's link is `/applied?role={slug}` (design §17.23 S4).
`/posted/{id}/applications` (the withdrawal email's link, added 10 December 2026) opens the
same screen as `/posted/{id}`, and the app writes `/posted/{id}` back as its address. An
application opened from its row pushes `/posted/{id}/applications/{applicationId}` with
`history.state.app`; stepping to the previous or next one replaces it.

**The route table is written twice**: `src/core/router.js` and `nginx.conf`. A new screen
is added to both. (The dev server answers every address with the app, except a listed
role's, which it fetches from the API as nginx does; see Serving.)

## Modules

```
index.html            the frame; <base href="/"> first in <head>
src/main.js           imports core/base.js first, installs the probe in dev and debug builds, starts the app
src/app.js            state to screen (render), the address (fromAddress, commit, popstate), every action (ACT), listeners, boot; the frame's additions (frame), page titles (titleFor), where the keyboard lands (land)
src/state.js          S, the one state object, and the layout questions (isPhone, isStacked)
src/core/base.js      adds <base href="/"> when a page reaches the script without one
src/core/router.js    match, read, write, roleAddress, resolveGoto
src/core/roleDocument.js  taking over a role page the API rendered (Serving): adopt, printedSheet, syncHead
src/data/jobsApi.js   the site's own requests; `signedIn()` for calls that need an account
src/data/board.js     the one place that knows the wire's field names (fromWire); roles, towns, places, Where objects
src/data/listing.js   filters, the list model, Where-box suggestions
src/data/vocab.js     label tables and formatting (pay, dates, plurals, the employment fact with its hours)
src/data/institutions.js  the seminaries and colleges offered in the Where box (static)
src/data/questions.js the apply questions
src/data/account.js   what the signed-in person holds: roles applied for, roles posted, applications received (one changed in place by tookReceived); reads shared while in flight, read again quietly (`refreshJobs`, `refreshApplications`)
src/data/draft.js     the role being written: the steps and which owns each field, blank / from an import / from a posted role, pay figures, the kind-of-role and kind-of-organization guesses, each step's checks (the website on Organization's), New York's day for closing dates, length limits, the request body, what an edit changed, field errors, the drafts in localStorage, the postings published in the tab
src/data/events.js    the analytics events
src/data/trouble.js   the one sentence for each failure met anywhere (429, no connection, too slow, a refused bot check), `trouble(error, otherwise)` (design §17.28, Q7)
src/ui/browse.js      the wordmark, place selector, role search, count, filters, rows and empty board
src/ui/header.js      the header's items: "Sign in" or the account button and its menu, and "Post a role"
src/ui/role.js        the role panel: its head, the facts, the description and its lists, the share button
src/ui/map.js         Leaflet: marks by zoom, joined marks, name placement, the pin
src/ui/mapOver.js     what sits over the map: the way out, the note, the phone's sheet of a pressed mark's roles
src/ui/signIn.js      the sign-in panel
src/ui/botCheck.js    the bot check for sign-in, import, publish and apply: a widget per place it is shown, a fresh token per request; draws nothing when Turnstile is not configured
src/ui/office.js      which account screen is showing: its left column, its right pane, its step
src/ui/apply.js       the apply form, the note kept in the tab, and "Application sent"
src/ui/applied.js     "Roles you applied for"
src/data/returning.js the one flag saying this browser may be signed in, so a reload holds Apply
src/ui/sent.js        what was sent, wherever it is shown: whether it has been opened, the note and file, Edit (the apply form in place) and Withdraw; reads the applications again on each showing and on a return to the tab
src/ui/post.js        posting and editing a role in steps (design §16, §17.5, §17.10, §17.11): Organization, The role, Pay and dates, Description, Review, published; "Already posted this role elsewhere? Paste its link and Steeple fills in the form." above a new role's first step
src/ui/combo.js       the searchable list (role="combobox"; its listbox in the page flow on a phone, floating on desktop): kind of organization, tradition, kind of role, and Location, whose rows the server finds
src/ui/posted.js      "Roles you posted": status, close, reopen, the applications list, one application at a time with its marks, marking opened, the résumé viewer; reads again on each showing and on a return to the tab
src/ui/accountPanel.js  the account menu's behaviour, the sign-in panel opened from the header, Delete account and its dialog
src/debug/probe.js    window.__probe() and ?debug=empty; dev and debug builds only
src/styles/tokens.css the product tokens: the venue site's colours, faces and radii, and the type (--text-*, --lead-*) and spacing (--space-*) scales of DESIGN_SYSTEM §3 and §4
src/styles/base.css   the few venue rules the prototype relied on
src/styles/app.css    the prototype's stylesheet, with the product's additions at the end
src/styles/devsign.css the dev sign-in form's rules, imported by ui/signIn.js in the dev server only (21rem wide on desktop, the text column's width at 860px and under)
```

Shared with the venue site, imported through the alias `@steeple-data`
(`src/Steeple.Web.v2/src/data/`) and never edited from here: `session.js`, `api.js`,
`providers.js`, `turnstile.js`, `agreements.js`, `analytics.js`. Identity rules are
`identity.md`: nothing about a person is written to browser storage. The one flag kept is
`data/returning.js`'s, which names nobody (below).

### Rules the code keeps

- **A press never moves the map.** `ui/map.js` fits only when `app.js` sets `fitPending`
  (first show, a place chosen in the Where box, "near this role", a phone/desktop layout
  change, Back across those). Opening a role may pan by the least that shows a hidden or
  covered pin (`showPin`), and nothing else moves it. That pan is the owner's exception
  (21 November, "An open role shows on the map", in `JOB_BOARD_DESIGN.md`; design §9
  behaviour 3). The browsing suite's `still` group presses only rows whose pins stay
  clear of the panel, so it never sees the pan; the `role` group opens every role and
  asserts the move is the least one.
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
- **An empty board** (`data-welcome`) keeps the role search and a list of areas from
  the API. The region and United States are always available. Find roles and Enter
  refresh the board, retaining the query and area. Posting remains in the header.
  Only the map and advanced filters wait for the first listing. A visitor may save
  one search on this browser (`steeple-jobs-search-1` in localStorage), replace it or
  remove it. Its link remains available after the first role appears. No sign-in,
  subscription or automatic filtering on the next visit. A failed read offers a retry.
- **Search** narrows the same jobs as the filters, including in place counts and on the
  map. All terms must occur in the title or organization name, in any order, ignoring
  case, accents and apostrophes. The field stays mounted during input. The first edit
  pushes history and subsequent edits replace that entry until blur. Escape and the
  clear button clear only the query. Clear filters leaves it intact. Application links
  and Back keep the board state. Copy link shares the clean role address.
  Analytics receives only the group `query` and count, never the terms.
- **A whole-region or nation view shows every mark whole** (design §17.23 S17): after its
  fit, `wholeMarks()` in `ui/map.js` moves the map by the least that brings inside the
  marks its edges cut, and only when no move fits them all zooms out about the centre by
  the least half step that does. A finer zoom would be snapped back by the next move.
- `board.js` treats `isRemote` roles as not on the map, even with a head-office town.
- `fromWire` (`board.js`) keeps a role's `lat`/`lng` on the **town centre** (`place.townLat`/`townLng`), so town marks, counts, areas and "near" never see an address. A role with a street address also carries `addressLine`, `postcode` and `at: {lat, lng}`, its own point, which only the open role's pin reads (`pinPoint` in `ui/map.js`). The pin replaces the role's town mark while the role is open, as before, and stands at the address; no other mark moves (post `address`).
- No `mailto:`, `tel:` or `sms:` anywhere but one link: "Reply by email" under an
  application in "Roles you posted" (`a.js-app__reply`, a pill, built by `replyAddress` in
  `posted.js`) is `mailto:{address}?subject=Your application for {Role title} at
  {Organization}` (design §17.10, §17.13). The address itself is plain text
  (`span.js-app__address`) with "Copy" beside it; a long address wraps inside its own box
  and "Copy" stays at the end of its last line (`align-items: last baseline`). No suite or check presses it, since a press opens a draft in a real mail app:
  they read its `href`. `blockExternalProtocols` still stops every mail navigation, and the
  suites' scans allow that one link (`REPLY_HREF`, `externalInBuild` in `tools/driver.mjs`;
  the page scan in `suite.mjs` counts `a.js-app__reply`) and fail on any other.
- **The role's head** (design §17.3). On desktop `.js-role__top` (Close, title, employer
  line, `#js-apply`, `#js-share`) is sticky at the top of the panel, and `updateHead()` in
  `app.js` adds `.is-under` (its hairline) while the panel is scrolled; its `::after` is a
  fade of the sheet's colour under the rule, `--fade-under-head` (20 px, `--space-5`) tall, so no line of
  text shows sliced under the head (design §17.14; phase 19e's row-high fade read as
  half-visible text). A phone's Filters foot keeps the longer fade, `--fade-over-foot`
  (48 px, `--space-12`, taller than a chip, `.js-filters__foot::before`), and its body ends with that much
  padding so nothing is faded scrolled to the end; Filters' `scroll-padding` keeps a chip
  reached by Tab clear of it. Its pinned head (`.js-filters__head::after`) has the role
  head's fade under its rule, and the body starts that far down, so nothing is faded
  at the top. On a phone the
  head is not sticky; Apply is `#js-apply-foot` in `.js-stick`, fixed to the foot from first
  paint, and the text holds no second Apply. The own-role and applied variants draw no Apply.
  On a role the person applied for (`appliedHTML`, design §17.11), the desktop's pinned
  head holds `.js-role__on` where Apply was: `.js-role__day` "You applied
  on {date}" and under it `.js-applied__state`, the line of design §17.15; the box with the
  note, the file's name and Edit and Withdraw (`.js-applied.js-role__what`) is the first
  thing in `.js-role__main`. On a phone the whole box (`.js-role__sent`: "You applied on…",
  the line, then what was sent) sits in the head under the employer line.
- **On a phone the facts follow the employer line.** There is no place box in the head;
  "Show on the map" (`#js-near`, a `.js-textbtn`, `data-act="near"`) sits beside the share
  button under the facts, for a role with a place. Desktop has the map beside the role
  and draws neither.
- **The panel's width** is `--rolew` in `app.css`: the window less the list column and
  290 px of map, between 400 and 660 px. The list column is `--col`,
  `clamp(360px, 30vw, 460px)` (design §17.13), and does not change with it. List, role and
  map: 384, 606, 289 at 1280; 432, 660, 347 at 1440; 460, 660, 799 at 1920 (browse
  `column`).
- **Sizes come from the scales** (DESIGN_SYSTEM §3 and §4, design §17.20 and §17.29). Only the welcome heading scales with the viewport.
  `tools/tokens-check.mjs`, run by `npm run lint`, fails any font size, line height,
  padding, margin, gap, scroll padding or scroll margin not on a token unless a comment sits
  on the line above (three do). Spacing that is a sum, such as the phone's scroll padding
  in Filters and a step's scroll margin above the pinned bar, is a `calc()` of tokens.
  The header bar is 60 tall (`--bar`: a 44 control with 8 above and below) under a 1 px rule,
  and the right column's content starts under the rule; its right gutter is `--gutter` (24,
  16 on a phone).
- **One frame for every screen** (design §17.20, phase 19l-B). Text stands on the gutter,
  across and down: 24 from the pane's left and from the rule on desktop, 16 on a phone. A
  back or close link, the link above a posting step, and the bar's Back reach past that line
  by their own 12 px padding, so their words are on it. Desktop: a pane's back link box at
  y 73 (its words at 85), a title that comes first at 85, a title under a back link at 117;
  the left column's title at 84 (its back link box at 72, 1 px higher for the rule beside
  it). Phone: a back link box at y 64, the title under it at 108, a title that comes first at
  76. A text button inside a line of words (Undo, the two Changes on the role step, Copy on an
  application) takes `margin-block: -12px`, so the line is 20 tall while the button keeps
  its 44 to press. Under a screen's title the line saying what it is about sits 8 below (the
  role's employer line, an application's address, a posted role's status); a group under a
  rule starts 24 below the rule and the rule 24 below the words above it (Review's blocks, the
  organization choice). A row is 12 above and below with the gutter at its sides and 4 between its
  lines. Its title is sans 15/22, the pay when given is sans 14/20, and a title with
  no figure has the whole width. The place selector is 48 tall with its
  place in sans 15/22, followed by the 48-tall search field. On narrow screens a long place, and the count line, wrap balanced (`text-wrap:
  balance`) and the box grows. A role's title is 24/30 on desktop and 20/26 on a phone. Facts
  have 8 above and below each row, with no extra bottom padding where a group ends
  on Review. A role opens with serif 16/24, followed by sans 15/22. The
  empty board alone uses the responsive welcome title from the design system. Form fields: label, 8, a 48-tall control (12 by 16
  inside), 24 between fields, 32 between groups and to the step's buttons; ticks, pills and
  the organization radios count as fields, an error is 8 under its control, a note above a
  control 4 under its label and 8 over the control. There is no tight label. On a phone the
  marks on an application stand 44 tall, as the résumé's button does. Every font size is paired with its own line
  height, since an absolute line height inherits as a length.
- **A mark the map's edge cuts** (`place()` in `map.js`) gets `tabindex="-1"`: it can be
  pressed, but its focus ring would be cut, so Tab passes it.
- **"Posted {date}" is a fact** after "Closes" (`factsHTML` in `role.js`, drawn only when
  the role has a `postedDate`, so not on Review), mirrored by `RoleDocumentRenderer`; the
  role's foot says nothing.
- **A fact that says nothing is not a row** (design §17.16, `seo.md`). `factsHTML` prints,
  in order, Workplace (remote only), Location (a street address only), Pay, Employment,
  Closes, Posted, Tradition, Housing (provided only). "Closes" is a row only for a closing
  date or "Open until filled", "Tradition" only for a tradition that is not blank; "Pay" stays
  and says "Not stated" (`is-none`). The Location fact is `addressFact(job)` in `vocab.js`
  (`RoleText.Address`'s twin): `25 W Market St, Leesburg, VA 20176`, the town, state and
  postcode held together by no-break spaces; a role placed by its town alone has none, and
  rows and employer lines always say `Town, ST`. No fact speaks of a statement (design
  §17.21 B). The role page,
  Review (the same function) and the API's printed page print the same rows and words; the
  applying suite's `facts` group compares each row, its words and its quiet look with the
  printed page for roles with and without each fact. A role no longer listed draws no facts.
- **The employment fact carries the hours** (design §17.15): `employmentFact(role)` in
  `vocab.js` is "Part-time, 20 hours a week" ("1 hour a week" for one; Full-time never
  carries hours) and `hoursNoteBeyond(role)` is the hours note, or null when it only repeats
  the figure; `RoleText.EmploymentFact` and `RoleText.HoursNote` are their twins, so the
  panel and the printed page say the same thing (the applying suite's `hours` group compares
  the fact's markup with the API's page). Review draws the same `factsHTML`, its rows split by step (Review's blocks, below). A row's short
  line ("Part-time at …") stays without the figure.
- **Text that must not break where it reads wrongly.** `townState(town, state)` in
  `vocab.js` joins "Town, ST" with a no-break space (`RoleText.TownState` on the server);
  every town and state drawn together goes through it. `addressHTML(address, after)` wraps
  an email address in `.js-addr`, which keeps it whole on its line and breaks it anywhere
  only when no line can hold it, never at a hyphen; the apply sentence, "Application
  sent", the account menu and the applicant's address under "Roles you posted" use it.
- **The organization and place line never drops the town** (design §17.17): `whoLine` and
  `placeTail` in `ui/browse.js` print "{Organization}, {Town}, {ST}" even when the name
  carries the town ("Calvary Chapel of Ashburn, Ashburn, VA"), as `RoleText.Who` does on the
  printed page; the board's rows, the role page, Review and the apply form all draw it from
  there (the applying suite's `townKept` group).
- **The pin belongs to an open role** (design §17.16). On a wide screen `renderMap()` hands
  `map.js` the selected role only while it is open (or the place is "near" it), so Close,
  Escape, Back and "Browse roles" after "Application sent" leave the town's own mark; the
  row stays marked, and the keyboard returns to it. A phone keeps the pin of a selected role
  on its map, where the map's card names it and its "Close" clears it (behaviour 5).
- **A filter that takes the selected role out of the list unselects it** (design §17.25,
  `dropFiltered()` in `app.js`). Closing Filters on a set the selected role does not pass
  drops it from the selection and from the address (`role=`): on a phone its card and pin
  go, on desktop its row's mark. A role open beside the list stays open with its pin (S1)
  and is unselected when it is closed (Close, Escape, "Browse roles" after "Application
  sent"), so its name does not come back on a phone's map. Back returns to the set before,
  with the role selected and its card and pin; Forward takes them off again. Back from a
  role does not re-mark it when the filters now set leave it out. A role a person picks
  themselves stays selected whatever the filters: "Show on the map" for a role in a near
  board's "outside your filters" rows shows its card and pin.
- **The map's browse pill** (`mapOver.js`) is drawn only on the board itself: not on the
  account screens, not while posting, and not beside an open role on desktop, where the
  map is too narrow to hold it on one line.
- **One share button** (`#js-share`, `share()` in `role.js`): "Share" through
  `navigator.share` on a phone that has it, otherwise "Copy link", which reads "Link
  copied" for two seconds and is patched in place. Headless Chrome has `navigator.share`,
  so a suite that wants "Copy link" on a phone deletes it before the page loads. **On a wide
  screen it is the role's, not the application's** (design §17.16): it stays last in
  `.js-role__acts` in the markup (and in the Tab order, after Apply), and `app.css` draws it
  as a quiet text button on Close's line at the head's right, its words ending where the text
  column does (`position: absolute` in the sticky `.js-role__top`), in every state of the
  head: not applied, Apply held, applied, a long name. The API's printed page has the same
  markup, so the same rule places it there and nothing moves when the app takes over. A row
  left holding only the button (one's own role) has no margin. On a phone "Share" stays a pill
  under the facts, beside "Show on the map".
- **The description's lists** (`summaryHTML`) follow `jobs.md` exactly and mirror
  `RoleDocumentRenderer.AppendSummary` (a dash line is an item with or without a space after
  the dash, E21): .NET's whitespace (`[\t-\r\x85\p{Z}]`), every
  trailing colon off a heading. The applying suite's `lists` group compares every case
  with the API's page.
- A listed role whose text answers 404 has left the board: `ui/role.js` shows "no longer
  listed" and no Apply button.
- **The keyboard's place survives a re-render.** `render()` rewrites the screen, so it
  notes the focused control first (`focusHeld`) and finds it again by its id or `data-*`
  attributes (`focusRestore`); a control that has gone hands the focus to the one that
  opened it. Opening a role or Filters moves the focus into it; Escape, Close and Back
  return it to the row or button it came from. `ui/map.js` does the same for a mark.
  A chip removed by keyboard hands the focus to the next chip, else the one before, else
  "Filters"; "Clear filters" to the panel's Close in the panel and to "Filters" on the
  board (S8). While Filters is open, Tab and Shift+Tab go round its controls
  (`holdInFilters`), and "Skip to content" is inert with the rest (S16).
  `shownAs()` counts the role in view under "Roles you posted" (`S.postedJobId`), so on a
  phone, where pressing a role's row hides the list, the keyboard lands on the role's
  heading (`#js-posted-title`).
  A new control needs an id or a `data-act` to keep its place.
- **Where the keyboard lands** (design §17.12, U6). After a change of screen, step, open
  role or place, `render()` queues `land()`, which leaves the focus alone when a visible,
  live control holds it (a screen that set its own focus keeps it) and otherwise focuses
  the first of `landings()` that is drawn: an open role's `#js-back`; the board's count
  line (not the Where box, so a chosen place still lets go of it); the apply form's
  `[data-land]` field (the name when asked, else the note) or its heading; the account
  screens' heading. It acts only after the person's first key or press (`armed`), so a
  page load takes no focus. A heading given the focus gets `tabindex="-1"` and draws no
  ring: any `h1`–`h3`, `p`, `span`, `div`, `section` or `dl` with `tabindex="-1"` draws none when
  focused (`app.css`, design §17.13), so the count after a place is chosen is not boxed;
  controls keep `:focus-visible`. The apply form's step is `signin` until the account's
  reads answer (the screen waits for them), so the form arriving is a change of step and
  the keyboard goes to the note.
- **The note box grows** (`.js-input--note`, design §17.18), on applying and on Edit: four
  lines tall to start (`--note-start`, 122 px: four 24 px lines, 12 px padding, a 1 px border), so that at 1440 × 900 "Agree and send application" is in the
  window on arrival, then as tall as its text (`field-sizing: content`) up to
  `max(var(--note-start), 45vh)`, past which it scrolls inside. A browser without `field-sizing` gets
  the same from `apply.fit(scope)`, run on each keystroke, on every render of the apply form
  and on every render `sent.js` asks for; it keeps the page's and the panel's scroll where
  they were. The box grows downward only, so the page does not move as it grows.
- **The frame** (U3). `index.html` keeps the order of the elements the API's role page
  shares (`RoleDocumentRendererTests` compares them), so `frame()` changes it at start
  instead: it moves `#js-nav` into `#js-left` after `#js-brand` (drawn `position: fixed`
  where it was, `.js-nav--pane`), wraps `#js-left` and `#js-right` in
  `main#js-main.js-main` (`display: contents`, so the grid is unchanged), and puts the
  "Skip to content" button (`.js-skip`, `data-act="skip"`, drawn only while it has the
  keyboard) first. Tab order: skip, wordmark, "Sign in" or the account button, "Post a
  role", place, search. On the welcome screen the query precedes the area, then Find roles.
  Skip goes to the page heading.
- **What is covered is inert** (U4, U5, P7, design §17.24 E15/E16): every child of `#js`
  but `#js-layer` (the skip button, `#js-top`, `#js-main`) while anything is in the layer:
  a dialog, the header's sign-in panel, Filters or the résumé viewer (a press outside
  Filters closes them and gives the focus back to "Filters"; a press beside the viewer puts
  it away, presses nothing else and gives the focus back to the résumé's button). Two
  `span.js-edge` sit either side of `#js-layer`, tabbable only while it holds something:
  Tab past the panel's last control lands on the one after it, which hands the focus to the
  panel's first control (`focusLayerEnd`), and Shift+Tab the other way round, so the
  keyboard goes round the panel, through a frame in it too. A Tab while the focus is outside
  the layer (a PDF frame still loading drops what it was handed) goes into it. `#js-mapwrap`
  is inert whenever the map is not shown (`mapVisible()`): behind posting, the account
  screens and a phone's list.
- **Page titles** (`titleFor`, U15): the board "Steeple: ministry roles {inPhrase}"
  ("in Virginia, DC and Maryland", "near Alexandria, VA"; S5), a
  role "{title} at {employer} | Steeple", "Role no longer listed | Steeple", "Apply:
  {title} at {employer}", "Application sent", "Roles you applied for", "Roles you
  posted", "Sign in to post a role", "Edit your application", "{Step}, step n of 5" (from `STEPS` in
  `data/draft.js` and `post.step()`), "Edit the role: {Step}", "Published", each ending
  " | Steeple".
- **The Where box is a combobox** (U9): `#js-where-input` has `role="combobox"`,
  `aria-controls="js-suggest-list"`, `aria-expanded` and `aria-activedescendant` naming
  the highlighted `li[role="option"]` (`#js-suggest-{i}`); `syncSuggest()` patches the
  open box in place as the person types. `suggestions(query, filters)` offers every place
  that has roles whatever the filters (design §17.25, overruling P3's drop), each with its
  count under the filters that are on: "No roles" ("No roles nearby" for a town) when none
  pass, as the count line says it. Choosing one keeps the filters, so the board may be the
  empty one with "Clear filters"; "No matching place" is said only when no place with roles
  matches the text. A town typed as the site writes it ("Arlington, VA", any case, with or
  without the comma or state) is offered as that town, or as the area that stands for it
  (Q3). Tab or Shift+Tab out of the box closes the list once the keyboard has moved on,
  keeping the place (Q4). With nothing typed the box still lists "Anywhere in the United States"
  and the places with more than one role under the filters. "Remote roles" is offered
  whenever the board has a remote role, with its count under the filters ("No roles" when
  none passes, design §17.25); choosing it shows the region's list, where the Remote band
  stands when a remote role passes. The open list is
  no taller than the visual viewport leaves below it (`fitSuggest`, again on each resize of
  either viewport), and scrolls itself to keep the highlighted offer in view
  (`showSuggestion`). The count line's "of {n} in {place}" (`.js-count__to`) is one
  inline block, so it wraps whole.
- **A phone's map sheet** (P2): with the place a town, joined towns or an area reached by
  pressing its mark (`S.mapSheet`, set by `setWhere(where, searched, pressed)` from the
  map's handlers and from the sheet's "more roles" button, and kept in the history entry
  as `sheet`), the map's foot holds `#js-mapcard` with "{n} roles in {place}" (`inPhrase`)
  and the rows, or, for one role, that row alone (`.js-mapcard--one`); its "Close"
  (`#js-mapcard-close`, `data-act="sheet-close"`) puts back the place the Where box held
  before the first mark was pressed (`S.sheetFrom`, kept in the history entry beside
  `sheet`), or goes out a level when there is none (S11). A place chosen in the
  Where box, or "Show on the map", draws no sheet (design §17.13). `fitSheet()` in
  `app.js` sets the rows' `max-height` to the whole rows that fit in two fifths of the
  map, less the sheet's head; the rest scroll in the sheet. The map does not zoom; it
  pans only by the least that stands the pressed mark and its name clear above the
  sheet (`liftFocus()` in `ui/map.js`, S10).
- **Filters and history** (S1, S6, S14). The Filters button works on the apply form and
  "Application sent" as on the board, the open screen staying as it is. Changes made in
  the open panel replace the address as they go; closing it with a set different from
  the one it opened with makes one history entry, so Back restores the set before. A chip
  removed under the Where box and "Clear filters" on the board are one entry each. A grade
  that turned on "Christian schools" (`schoolByGrade`) turns it off again with the last
  grade; one the person pressed stays.
- **A second press of a double-click** on "Filters", "Sign in", the account button or the
  Where box does nothing (`OPENERS`, `justOpened` in `app.js`, S7): a capture listener
  drops a click whose `detail` is above 1 when the press before it opened a layer. A press
  that closed one arms nothing, so a quick press after it opens again.
- **The board's place** (item 17 of phase 19d): `noteBoard()` keeps where the board's list
  was left (`boardLeft`: the list's or the window's scroll, keyed by place, filters and
  view) while the board is shown; the wordmark and "Browse roles" (`ACT.home`)
  return to it when the key is unchanged, and to the top otherwise.
- Focus rings on rows, bands and the zoom buttons are drawn inside the box (`app.css`),
  because their containers clip.
- **A row scrolled to stops below its place's pinned heading** (design §17.14). On desktop
  each place's heading (`.js-bandwrap`, `--band` tall, its button 5 px taller each way)
  sticks at the top of `#js-listwrap`; `.js-listwrap .js-row` has `scroll-margin-top:
  var(--band)`, so a row the keyboard or a script brings into view lands under the heading,
  not behind it. On a phone the heading does not stick. A test that picks a row by where it
  is drawn checks it can be pressed there: the list itself starts about 200 px down.
- The Filters panel is one group to a row; Employment has five chips, with Contract
  (`HOURS_LABELS` in `vocab.js`). The Where box's hint is read whole at every width from
  1024 up.

### The account screens

- **One module to a screen.** Each of `ui/apply.js`, `ui/post.js`, `ui/posted.js` and
  `ui/accountPanel.js` exports `install(page)` and returns `{ actions, input, change,
  keydown, ... }`. `app.js` merges the actions into `ACT` and passes typing and keys on.
  `page` is what a screen may ask of the app: `render`, `commit`, `closeTransient`, `sheet`, `list`,
  `copy`, `depth()`, `reloadBoard()`, `toRole(slug)`, `toPosted(id, said)`, `toEdit(id)`.
- **A role applied for, in a row** (`rowHTML` in `browse.js`, design §17.18): the pay stays
  in the first line; the row is `.is-applied`, and its second line is `.js-row__sub`, the
  employer line (`.js-row__meta`, inline) then "Applied" (`.js-row__tag`, floated right).
  The employer line takes the row's whole width, under the pay too, and "Applied" sits at
  the right of its last line, or under it at the right when that line has no room. Rows not
  applied for are unchanged: the employer line is a direct child under both columns.
- **A row of "Roles you applied for"** (`rowHTML(j, { status })`, `.js-row--status`) is
  three lines: the title with the row's whole width (no pay, no "Applied"), the employer
  line, and `.js-row__under` with one `.js-row__line`, `sent.latestLine(application)`.
- **Apply waits for a returning visitor** (`data/returning.js`, `role.js` `applyHeld()`). A
  reload cannot know who is signed in until `session.js` has refreshed the cookie and the
  account's reads have answered, and until then the role would offer Apply to someone who
  has applied. `returning.js` keeps one flag in localStorage, `steeple-jobs-signed-in` =
  `"1"`: set whenever a session is held, removed at sign-out, expiry and any restore that
  ends with nobody. `applyHeld()` is true while the flag is set and either the restore is
  out (`signIn.state()` `unknown` or `checking`) or the person is signed in and the account
  is `idle` or `loading`; `PATIENCE` (8 s from boot) ends it whatever the answers.
  `app.js` puts `data-hold` on `#js` from it on each render, each sign-in state and each
  change of the flag, and `app.css` makes both Apply buttons, the app's and the API's
  printed links, `visibility: hidden`: in place, unseen, unpressable, out of the
  accessibility tree, and nothing moves when they show. A visitor with no flag is never
  held. **The API's printed page paints before the app runs** (2 to 6 frames, about 30 to
  100 ms), so it holds its own Apply links: one inline script in its head,
  `RoleDocumentRenderer.HoldScript`, reads only that flag before the first paint and puts
  `data-hold-printed` on `<html>` (no token, no profile; storage that throws leaves it off).
  `app.css` hides the printed links in place while `<html>` has the mark and `#js` has no
  `data-account` yet; the app's first render sets `data-account` and `data-hold` in one
  task, so its own rule takes over with no frame between, and the printed rule no longer
  matches whatever the app decides. If the app never draws, the printed rule's animation
  (`js-printed-hold`, `steps(1, end)`) shows Apply again at 8 s, `PATIENCE`, with no script.
  A browser with no flag gets no mark and paints Apply in its first frame, as before. The
  script runs only under the Content-Security-Policy's hash of it (Serving). The applying
  suite's `hold` group samples every frame from the document's start, on the dev server and
  on the image.
- **What was sent, opened, changed and withdrawn** (`ui/sent.js`, design §17.15 to §17.18,
  copy deck §0 Rounds 5 to 8). An application is unopened while `openedAtUtc` is null or
  earlier than `updatedAtUtc` (`jobs.md`, "Opened"); a change keeps the opening.
  `statusLines(application, by)` is one fact to a line, by state: never opened and never
  changed, "Not opened yet"; opened and not changed since, "Opened by {Organization} on
  {day}"; changed and never opened, "Changes sent {day}, not opened yet"; changed after an
  opening, "Opened by {Organization} on {openedDay}" then "Changes sent {updatedDay}, not
  opened yet"; changed and opened again, "Opened by {Organization} on {day}" with the later
  day. `stateHTML` passes the application's `job.employer.name` as `by` on the role page and
  a role no longer listed; the row of a role no longer listed passes none and reads "Opened
  {day}" (and, after a change, "Changes sent …" under it). A listed role's row in "Roles you
  applied for" holds the latest fact alone (`latestLine`): "Applied {day}, not opened yet",
  "Opened {day}" or "Changes sent {day}, not opened yet". Each line is its own block
  (`.js-applied__line` in `p.js-applied__state`, `.js-row__line` in the row's
  `.js-row__under`, `linesHTML`) with
  3 px between lines, so a fact that wraps does not read as two and two facts never read as
  a paragraph. The lines take the head's whole text column on desktop and wrap there
  (`text-wrap: pretty`), and inside the box on a phone; days are `dateShort(localDay(…))`,
  the reader's own, as "You applied on" is. It is drawn only from an application the account has read, so it never
  shows a guess while the reads are out. It sits under "You applied on" on the role page
  and a role no longer listed (`.js-applied__state`), and under each row of "Roles you
  applied for" (`.js-row__under`); "Application sent" draws none.
  `whatHTML(application, alone)` is the note, the file and two quiet text buttons, `#js-sent-edit`
  "Edit" and `#js-sent-withdraw` "Withdraw" (`.js-sent__acts`), on the role page, a role no
  longer listed and "Application sent". The rows carry no buttons: a row opens the role,
  where both are.
  - **Edit** turns the box into the apply form in place (`.js-applied.is-editing`, no tint):
    "Your name" (`#js-c-name`, only when the account is `nameless`, filled with
    `applicantName`), "Your note" (`#js-c-note`, which takes the keyboard), "Résumé" with the
    stored file's name and `#js-c-file` "Choose another file" (a new file is checked by
    `refusal()` as on applying, named with `#js-c-file-remove` "Remove", which puts the
    stored one back), the sentence of copy deck §0 Round 9, chosen by the rule the API uses
    to notify (`jobs.md`, `PUT /me/job-applications/{id}`): the version on screen opened
    (`openedAtUtc` set and not `changedSince`) is "Your changes replace what you sent, and
    Steeple will email {Organization} to say your application changed.", otherwise "Your
    changes replace what you sent, so {Organization} will see only the latest version when
    they open it."; each followed by "Your reply address is {email}." except while the
    address is open in its box
    with "Use another email for this application" (`#js-c-email`, `#js-c-replyEmail`),
    `#js-c-problem`, then `#js-sent-save` "Send changes"
    (busy "Sending"; the button says where the changes go) and `#js-sent-cancel` "Cancel".
    "Send changes" sends
    `PUT /me/job-applications/{id}` with `note`, `replyEmail`, `name` whenever the name box is
    shown (an absent `name` resets it to the account's) and `resume` only when a new file
    was chosen. Sent: the block shows the answer, and its lines are the answer's own state at
    once (after an opening, "Opened by … on {day}" then "Changes sent {day}, not opened yet").
    On the role page and a role no longer listed that last line is the answer to the press:
    it is `#js-sent-said` (`tabindex="-1"`, `role="status"`, no ring), takes the keyboard and
    is the one thing said; nothing is printed under Edit and Withdraw. "Application sent",
    which shows no status, says "Your changes were sent." (`p.js-sent__said#js-sent-said`,
    `whatHTML(…, true)`) first in the box, above the note, and it takes the keyboard. On
    desktop the line is in the pinned head; the block holding Edit is brought into view
    first. Cancel sends
    nothing, forgets the edit and puts the keyboard on Edit. A refused field is said at it
    (`#js-c-err-{field}`); a 413 or a code-less 400 is "too large" at the résumé; 429, a
    timeout, no connection and anything else are the deck's sentences in `#js-c-problem`
    ("Couldn’t send your changes. Try again." for anything else).
    An answer lost on the way back re-reads the account first: the application holding the
    words sent counts as saved. `404` (it has gone) drops it from the account, writes the
    typed words into the apply form's kept note for the role (`apply.seed`) and returns the
    role to Apply with `#js-sent-notice` "Your application is no longer on Steeple."
  - **A half-made edit is kept in the tab** under `steeple-jobs-change-1:{applicationId}` as
    `{userId, name, note, replyEmail, emailOpen}` (the account's id and the person's own
    answers, as the apply form keeps), written when Edit opens and as it is typed, removed
    on save, Cancel, sign-out and for any other account. A reload returns to the form with
    what was typed; a chosen file cannot be kept, so the stored one is named again.
  - **Withdraw** asks in place (`.js-sent__ask`, `#js-sent-ask`): "Withdraw your
    application? {Organization} will no longer have your note or résumé.", then
    `#js-sent-withdraw-yes` "Withdraw application" (busy "Withdrawing") and `#js-sent-keep`
    "Keep application", which takes the keyboard; Escape inside it keeps (`keydown`). `204`
    (or `404`: already gone) drops the application from the account, so the row leaves
    "Roles you applied for", the board's row loses "Applied" and Apply is offered at once;
    `#js-sent-notice` "Your application was withdrawn." takes the keyboard, above Apply on
    desktop so the next Tab is Apply. From "Application sent" the role page takes the
    screen's place first. A role no longer listed stays open beside the list from its
    withdrawn copy (`withdrawnCopy`, read by `applied.gone`), saying so. Failures are said in
    the question, in the deck's words. "Application sent" draws from the screen's own copy
    (`S.apply.sent`); once the account's read no longer holds that application (withdrawn in
    another tab, read again on a return to the tab), `sent.settle()` turns the screen into the
    role with "Your application is no longer on Steeple." and Apply, as does an Edit or
    Withdraw pressed on it (`lostHere`, design §17.28 Q1). While its form is open the screen is
    headed "Edit your application" (`apply.sentTitle()`, Q6).
  - One request at a time: "Send changes" and "Withdraw application" are `aria-disabled` while out and
    a second press sends nothing. Apply, change and withdraw share the API's five a minute
    per account; a 429 says "Too many attempts. Try again in a minute."
  - **Lines said after a press belong to their screen.** `tidy()`, called by every render,
    drops the answer to "Send changes" and the notice once the screen or the open role changes.
    Each step's block is brought into view below the desktop's pinned head (`reveal`), since
    a form that closes leaves the panel's scroll where its Save button was.
- **"Roles you applied for"** begins with "Browse roles" (`#js-applied-back`,
  `data-act="home"`, the same action as the wordmark) above its title, on a phone and in
  the desktop's left column. A role that has left the board is a row like the others
  (`.js-row--gone`, ending "No longer listed.", built from the application's own copy);
  it opens at `/applied?role={slug}` to `goneHTML` in `role.js`: "This role is no longer
  listed." and the "You applied on" box under it. `keptOpen()` in `app.js` keeps such a
  role open, since it is not on the board. Until the account's applications arrive, the
  address keeps its role and the desktop's pane is empty (`wait:applied-role`); an
  address naming no application of the account then opens nothing, never another row
  (S2). While the session is still being restored the list says "Loading your
  applications" (`appliedLeft`).
- **Applying** (`ui/apply.js`, design §17.4). `S.apply` lives across "Back to the role"
  and history, so the note and the chosen file survive leaving the form; it belongs to
  one account (`userId`) and is emptied when another person signs in or on sign-out
  ("Sign out" from the menu asks first while it holds anything unsent, below). The
  note, a changed reply address and a typed name are kept in `sessionStorage` under
  `steeple-jobs-apply-1:{slug}` as `{userId, name, note, replyEmail}` (the account id
  and nothing else about the person), written as they are typed and removed on send, on
  sign-out and for any other account. **The form's one button is "Send application"** in
  every state ("Sending" while it goes; design §17.21 B): there is nothing to agree to, no
  tick, and the request carries `note`, `replyEmail`, `resume`, `extra` and, where asked,
  `name` and `turnstileToken`.
  The file is never stored.
  The file picker names the formats and 5 MB limit. A chosen file appears in a sage
  row with its full name and the action to remove or replace it.
  A chosen file is checked at once (`refusal()`): empty ("That file is empty. Choose another file.", S15), over
  `MAX_BYTES` (5 MB), or whose first
  bytes are not a PDF, a .docx (zip) or a .doc (OLE) (`KINDS`), it is refused beside the
  résumé in copy-deck §0 "Audit pass" words, dropped, and the keyboard goes back to
  "Choose a file". The upload has a
  5-minute timeout (`UPLOAD_TIMEOUT_MS`); when no answer comes back, `send()` reads the
  person's applications again before saying anything; when that read fails too it says
  "Couldn’t reach Steeple. Check your connection and try again." (C4). **Send sends what
  is on the screen** (S13): when the API answers `409 already_applied` (applied from
  another tab, or a lost answer), `replace()` reads the account and, unless the held
  application already matches the screen's note, reply address and file name, sends the
  screen's answers as a change (`PUT`, as "Send changes" does) before showing "Application
  sent". "Your name" (`#js-q-name`) is asked
  only when the account's name is empty or is its email's local part, and sent as `name`.
  "Application sent" says where replies go. It names the account email for confirmations
  only when present and different (`sameAddress` ignores surrounding space and case).
  A successful submission queues mail. The screen confirms only the application.
  It shows the note and the file's name in the
  `.js-applied` box (`.js-apply__sent`), with Edit and Withdraw; then "Browse roles" and,
  last, the quiet text button "Roles you applied for" (`#js-sent-applied`,
  `data-act="applied"`, the account menu's own action, design §17.17). The apply address of a role already applied for
  shows this screen from `GET /me/job-applications` (so a reload keeps it); one of the
  person's own roles shows the role. While the account is being read the screen waits
  rather than draw the form. Choosing a résumé moves nothing: neither the page nor the panel
  scrolls, and the file row keeps its height (the applying suite's `chooseStill`).
  "Browse roles" (`#js-apply-done`) goes back through history by `boardBack` (kept in
  `history.state` when Apply was pressed) so the board is as it was left.
- **`ui/office.js` chooses.** `officeLeft()` is the left column, `officeSheet()` the right
  pane, `officeStep()` the step. `stepFor` in `app.js` is that function and sets
  `data-step`: `signin`, `form`, `sent` on apply; `signin`, `organization`, `role`, `pay`,
  `description`, `review`, `published` on post; `signin`, `list` on the two lists. On a phone `officePane()` gives
  `/posted/{jobId}` the right pane alone even when the account has no roles, so "Not on this account" is not drawn under an
  empty list (C10). The root also carries `data-account`
  (`ui/signIn.js`'s `state()`) and `data-layer` (`filters`, `dialog`, `viewer`).
- **Review and Published** name "Roles you posted" as the place to read applications.
  They show the address for emailed links when the account has one.
- **Published, on desktop,** has "Roles you posted"'s list in the left column
  (`rolesLeft` in `ui/posted.js`) with the new role current; a row press pushes
  `/posted/{jobId}`, so Back returns to Published. A phone shows no list there. Published
  ends with "See the role" (`#js-see-role`); on a phone only, "Roles you posted"
  (`#js-published-posted`, `post-published-posted`) follows it and pushes `/posted/{jobId}` for
  the new role the same way (design §17.13, §17.17: on desktop the left column is that list).
- **A pane is `{ html, key, sync }`.** `fill()` in `app.js` leaves a region alone while its
  `key` is unchanged and calls `sync(el)` to patch it. Every pane that holds the sign-in
  panel, the bot check or the résumé frame has a key, because those are frames that
  reload when rebuilt. `#js-signin-slot` and `#js-botcheck-slot` are where the two are
  mounted.
- **The bot check** (`ui/botCheck.js`, phase 19g; `tools/HARNESS.md`, The bot check).
  Turnstile forgets a widget whose frame has been out of the document for about a second
  ("Cannot find Widget" in the console), and a frame that is moved reloads. So
  `widget().place(slot)` makes a new widget in each slot it is given, and removes it
  (`turnstile.remove`) as soon as its slot leaves the page. A widget made while the sign-in
  panel was off the page, or moved with it, never answers again, and every request it
  guards is refused: that is what the first enabled run found. The sign-in panel has a
  widget of its own, placed only while the panel is on the page and signed out.
  `take()` hands over the current token and resets the widget, so each attempt sends a
  token the widget gave after the attempt before; with none yet it waits up to 8 s for
  whichever widget is shown (the button already says "Sending"), and gives up at once when
  Turnstile reports its check could not run. Call it before a redraw can replace the
  widget: the steps redraw on every `redraw()`, so `readLink()` takes the token first.
  `.js-botcheck` holds 65 px from the start, Turnstile's height once it answers, so the
  button under it never moves; a widget that answers with nothing drawn (an invisible-mode
  key) gets no room from then on in that page. A refused check says "Couldn’t confirm
  you’re a person. Wait a moment and try again." at sign-in, apply, import and publish, and
  keeps everything typed and chosen.
- **Sign-in**: `ui/signIn.js`. `state()` is `unknown`, `out`, `checking`, `agree` or
  `in`; `onState(watch)` reports changes; `recheck()` asks again what the person still has
  to accept, after the API answers `agreements_required`. The signed-out panel is the
  provider buttons, the bot check and one line, "By continuing you agree to Steeple's
  Terms & safety and Privacy policy" (links from `DOCUMENTS` in the shared `agreements.js`,
  each named by its own `label`, the title its page shows; new tab); the dev form sits under it in development. A sign-in started from the panel
  accepts whatever the API says is owed (`accept`) before `state()` leaves `checking`, so
  the person goes straight on. The "Agree and continue" screen (`agree`) remains for when
  that acceptance fails and for a restored session that owes a newer version.
- **The header** (`ui/header.js`, design §17.1). Signed out: the wordmark, "Sign in"
  (`#js-nav-signin` on desktop, `#js-top-signin` on a phone) and "Post a role"
  (`#js-nav-post`, `#js-top-post`). Signed in: the wordmark, "Post a role" and the account
  button (`#js-nav-account`, `#js-top-account`; a circle with the initial, named "Account,
  {name}"). While `state()` is `unknown` or `checking` the items are drawn hidden
  (`data-standing="wait"`), so a signed-in reload never shows "Sign in" first; `agree`
  (signed in, owing agreements) counts as signed in, so the header never offers "Sign in"
  to someone who is. Each state's items hold their coordinates on every screen. On the
  post screen's form steps and its sign-in "Post a role" is drawn `.is-away` (hidden, its
  room kept): posting already, it would only start again. On Published (`post.step()` is
  `published`) it is drawn, as on every screen that is not the form (design §17.13). Signed out, "Sign in" is `.is-away` on every screen but the
  board, since each of them is the sign-in panel itself (U18). Signed out, each of those
  screens heads the panel with its own title, as Apply does: "Post a role for free" ("Edit
  the role" at `/post?edit=`), "Roles you posted", "Roles you applied for"; on desktop the
  left column drops its copy of it (`.js-page--signin > .js-h1` in `app.css`, design §17.28
  Q5). `/post?edit=` signed out keeps its address and opens the edit once signed in (Q2). The
  header is drawn twice (`#js-top` for a phone, `#js-nav` for desktop) and the menu only in
  the one showing (`accountButtonId()`).
- **The account menu** (`#js-acct-menu`, `S.accountOpen`): name and email as text, then
  `#js-acct-applied` and `#js-acct-posted` only while `account.applications` or
  `account.jobs` holds something (so they appear on `tookApplication` and `tookJob`
  without a reload), `#js-acct-signout`, a rule, then `#js-acct-delete` in the menu's quiet
  colour. On desktop the menu is placed so it covers the map's zoom buttons whole. Arrow keys, Home and End move
  among the items; Escape, Tab and a press outside close it, and the focus returns to the
  button. `accountPanel.keydown` takes the keys before the rest of the page.
  "Sign out" with something unsent asks first, in the menu (`S.accountAsk`): a role half
  written (`post.unsaved()` answers `'new'` or `'edit'`), an application not sent
  (`apply.unsaved()`: `'apply'`) or changes to a sent one not saved (`sent.unsaved()`:
  `'change'`), design §17.23 S12, which overrules the silent drop recorded here before.
  The sentence `#js-acct-ask` comes from `SIGN_OUT_ASKS` in `header.js`, then
  `#js-acct-signout-yes` ("Sign out") and `#js-acct-signout-no` ("Cancel", which takes the
  focus). Only the yes, and deleting the account, call `post.discard()`.
- **"Sign in" from the header** opens `#js-signpop` in the layer (`S.signInOpen`, root
  `data-layer="signin"`), with no new address. The panel is moved into `#js-signpop-slot`;
  when the popover closes, `render()` puts it back into the screen's own
  `#js-signin-slot` if there is one. Signing in closes it and focuses the account button.
  The lists' foot no longer carries "Signed in as", "Sign out" or "Delete account".
- **What the person holds**: `data/account.js`, read after sign-in from
  `GET /me/applications` and `GET /me/jobs` and kept current by `tookApplication` and
  `tookJob`. Reads go through `once(key)`: a read already in flight is shared, and its
  answer is dropped if the account changed meanwhile (`edits`). Once the account is
  `ready`, `load()` is quiet: no `loading` swap, and a failed read keeps what is shown.
  `refreshJobs()` reads `GET /me/jobs` alone; `loadReceived(id)` keeps a shown list on
  failure and updates that role's `applicationCount`. The API allows 30 account reads a
  minute. The account menu reads it for its two lists. The role panel reads it for
  "You applied on" and "This is your role"; opening one's own role calls `recount()`,
  and its count line is drawn only once `counted()` (a read answered since), or with the
  last count read when that read fails (C5).
- **The draft** (`data/draft.js`, design §17.24 E2). `requestBody(draft)` is the one place
  that writes the publish body, and `changes(draft, was)` the edit body. A role being written
  is kept in `localStorage` under the signed-in account's id: `steeple-jobs-draft-3:{userId}`
  (a new role) or `steeple-jobs-edit-3:{userId}:{jobId}` (an edit, one per role). It is
  there after the tab is closed, in a second tab and after the browser restarts, for 30 days
  from `savedAt`, its last write; an older one is dropped when read and swept when the page
  loads, whoever's it is. Nothing is written while nobody is signed in. Publishing forgets
  the new role; saving or discarding an edit forgets that role's draft alone (`forget`), and
  opening another role's edit keeps the one being left (`leaveEdit`). It is written on every
  action, 300 ms after typing stops, when a step is first seen, and on `pagehide` or the tab
  being hidden only when typing is waiting to be written, so a tab left behind never writes
  its older copy over a newer one. A tab shown again takes up a newer draft another tab
  wrote (`takeUp`, comparing `savedAt`), or lets go of one another tab published or
  discarded. It holds the form's answers, the step, the steps already seen (for
  `job_post_step_viewed`), the posting's id and what an import replaced (for Undo): no
  token, no name, no address.
- **A draft belongs to one account and outlives its session.** Each is stamped with the
  account's id (`owner`: an id, never a name, address or token) and kept under it. A session
  that ends without the person choosing it (a refresh refused, a sign-out in another tab)
  leaves the draft where it is: the form gives way to the sign-in panel at the same address,
  nothing of the draft is drawn while signed out, and the same account signing in returns
  to the step with every answer. Another account signing in finds its own draft, or none;
  the first one's stays under the first id, unseen (`claim`). Only "Sign out" from the menu
  (after its question, asked while the new role or any role's edit is unsaved) and deleting
  the account discard them all (`forgetAll`).
- **Publishing once.** The `Idempotency-Key` belongs to what was sent: the stored
  `attempt` is `{key, sent, known, unsure, tried}`, where `sent` is the request body,
  `known` the ids of the person's roles before it and `tried` the earlier bodies sent
  under the same key. An unchanged role is always sent again under the same key, after no
  answer and after a refusal alike. After a refusal a changed role gets a new key.
  When no answer came (`unsure`), the page reads `GET /me/jobs` before it says anything
  (`madeBy`, matching any body sent under the key): a role that is there and was not in
  `known` is shown as Published; a changed role is sent as a `PATCH` to it (`correct`)
  instead of being published twice. When that read does not find it, the first request
  may still be in flight, so a changed role goes under the same key: the API publishes
  whichever arrives first and answers the other with that role, which `correct` then
  brings up to the draft. "…so the role wasn’t published" is said only when that read
  answered and the role was not in it; when the read fails too, the page says only that
  it couldn’t reach Steeple.
- **Editing a posted role.** Opening an edit lands on Review unless the history entry
  names a step. It reads `GET /me/jobs` again (`readRole`,
  "Loading the role" meanwhile), unless a read has answered since the edit was opened,
  which is the read sign-in makes. `was` is the stored role as the form holds it. Unsaved
  changes are merged over a newer stored role field by field (`takeServerRole`); when
  the stored role changed under unsaved changes, Review says so once (`elsewhere`).
  Review shows the stored role with the changes applied, so a field nobody stated reads
  "Not stated" as on the role page (`jobFromDraft`). Save
  sends `changes(draft, was)` alone, so a field this tab did not change is never
  written, and nothing is sent when nothing changed. A closing date that was not changed
  is not judged, so an expired role can be corrected; a new date is judged by
  `closingProblem`, the rule the reopen question uses.
- **The closing date is a choice** (design §17.14). The draft holds `closes` (the date
  typed) and `closesOnDate` (the pill chosen: "On a date" `#js-closes-date` or "Open until
  filled" `#js-closes-open`, a radio group `#js-f-closes-choice` with one Tab stop that
  `moveRadio` walks). `closingOf(draft)` is the date sent: `closes` only under "On a date",
  so a date kept while "Open until filled" is chosen is never sent, and `changes()`
  compares `closingOf` of the draft and of `was`. The date box `#js-f-closes` (`aria-label`
  "Closing date") is drawn only under "On a date" and takes the focus when that pill is
  pressed; empty, the pay step's check says "Choose a date." A draft kept before
  `closesOnDate` existed reads as "On a date" when it holds a date. An import or a posted
  role with a date starts on "On a date". A role that answers `open` after
  being off the board says "The role is back on the board."
- **No field cuts text.** No input has a `maxlength`. `LIMITS` holds the API's limits and
  `overLimit(field, value)` the sentence, written under the field as it is typed
  (`sayOver`); it blocks Next, and Review lists the field under "Still needed".
- **Server refusals go beside the field.** `draft.fieldErrors()` maps the API's
  `errors` keys to the form's fields. Posting opens the step that owns the first field
  (`stepOf`), with its sentence under it and the field focused. Applying does the same for the
  résumé (`errors.resume`, and a 413 or a 400 with no `code` as "too large").
- **A résumé is fetched with the token and shown from a blob.** `ui/posted.js` asks
  `GET /me/applications/{id}/resume` through `signedIn()`, shows a PDF in
  `iframe#js-viewer-frame` and offers a Word file as a download link named with the
  stored name. On a phone (`isPhone()`) a PDF is not framed (iOS frames only its first
  page, and a frame cannot be zoomed): `openInTab` calls `window.open('')` in the press
  itself, which a popup blocker allows, then points that tab at the blob address when the
  fetch answers, or closes it and shows the failure sentence. `tidy()`, called by every
  render, revokes the blob addresses when the role in view changes, which a tab that has
  already loaded the file survives.
- **A role's applications are a list of rows** (design §17.15). Each is
  `button.js-arow#js-arow-{id}` (`data-act="posted-app"`): the applicant's name, the day
  applied, and `.js-arow__tags` saying its mark, "New" included (design §17.16), then
  "Updated {day}" when the applicant changed it, the two parted by a `::before` dot a
  screen reader skips (`content: '·' / ''`). One not opened carries `.is-unopened`:
  the name in bold and the day in ink, as unread mail, and ", not opened" for a screen reader
  (`.js-sr`); no badge or dot. "Not a fit" rows sink below the rest (`ordered`), keeping
  their newest-first order.
- **An application is shown alone**, from its row or an emailed link, always at its own
  address `/posted/{role}/applications/{id}` (design §17.24 E4: on desktop `/posted` shows
  the newest role without naming it, and opening one of its applications names it).
  Opening one from the list and stepping with `#js-app-prev` / `#js-app-next` each push a
  history entry, so the browser's Back returns to the one before; the entry's `app` counts
  the entries back to the list it was opened from (0 when it was opened by its address).
  `.js-appbar` holds the back link naming the role (`#js-app-back`: `history.go(-app)` to
  that list, or the list in place of the entry when there is none) and, with more than one
  application, the step bar ("{n} of {m}"). The stepping order is frozen while reading (`orderFor`), so marking one "Not a
  fit" does not move Next. `settle()` focuses its name (`#js-app-name-{id}`,
  `tabindex="-1"`, no ring) once, and on the way back focuses the row it came from.
  A list is never opened in place: marking every application in view as opened would make "not opened" mean nothing.
- **Unopened** (§17.16): `unopened(a)` is true when `openedAtUtc` is null or earlier than
  `updatedAtUtc`, unless this page's own `{opened:true}` answered for that `updatedAtUtc`
  (the `opened` map). The rule decides both the row's weight and whether a showing sends
  `{opened:true}`, and holds whether the API clears the opening on an applicant's change
  (as built through phase 19g) or keeps it (§17.16).
- **Opened** (§17.15): showing an application sends `PATCH /me/jobs/{jobId}/applications/{id}`
  `{opened:true}` once per showing (`markOpened`, keyed by the visit's `showing` count, the
  id and `updatedAtUtc`), never for a row only listed and never before drawing. The answer
  replaces the application in `account.js` (`tookReceived`), so its row is plain on the way
  back. A failure is silent and tried again at the next showing; an application the
  applicant has since changed is unopened again.
- **Marks**: `.js-marks` is a `role="radiogroup"` named "Mark application from {name}",
  three `role="radio"` pills ("New", "Contacted", "Not a fit", `#js-mark-{value}`, roving
  tabindex, the arrows press the next). A press shows at once and saves with no Save
  button (`pressMark`, `saveMark`): one request at a time per application, and a press
  made while one is out is sent when it answers, so quick presses end on the last one in the
  database too. A refusal puts back the saved mark and says "Couldn’t save your change. Try
  again." in `#js-mark-problem`. The pills sit after "Reply by email", in `.js-markrow`
  with `#js-marks-who`, "Only you see this", which the group names as its
  `aria-describedby`: beside the pills on desktop and wherever they leave room, under them
  otherwise, and nothing else drawn in that row. Once a mark has been saved in this visit
  (`savedNow`: the API answered 200, nothing pressed since is out, and the last press was not
  refused) it reads "Saved. Only you see this." (design §17.17). Both wordings sit in one grid
  cell, the one not said `visibility: hidden` (`.is-held`), so the label's room is the longer
  one's from the first paint and nothing moves; on a 390 px phone "Saved." and "Only you see
  this." are two lines inside the pills' height. The pane is rebuilt on each render, so the
  words are said by `#js-mark-said`, an empty `.js-sr` `role="status"` in the row, into which
  `sayMarkSaved` writes "Saved." 150 ms after the save's render: once per save. The chosen pill is filled as a chosen employment
  pill is (`--sage-deep`, white); the others ink-soft. The pills are 14 px, under the note's
  and the résumé button's 16; on a phone each is a 44 px target whose fill is drawn
  inside a 2 px transparent border (`background-clip: padding-box`), so the group stands
  46 px, about the résumé button's height.
- **An application no longer there** (withdrawn, or its applicant deleted): its address, or
  a request about it that answers 404 (`readGone`, which reads the role's applications and
  roles again), lands on the role's applications with `#js-app-gone`, "That application is
  no longer here. The applicant may have withdrawn it or deleted their account.", which
  takes the keyboard; it is drawn alone when no application is left.
- **Opening, marking and the résumé share the API's 30 requests a minute per account**
  ("manage"), with the reads below, so opening an application reads nothing.
- **The application pane is the posting pages' column**: `.js-inbox` takes `.js-page`'s
  36rem, the width of Review and Published, so an application is no wider than the role's
  head above it.
- **Imported text is text.** Everything from `POST /jobs/import` is escaped where it is
  drawn, and the description keeps its text in page order.
- **Review keeps its sheet standing** (keyed `post-review:{reviewAt}`), so its bot check
  is not loaded again. Anything Review changes in place goes through `syncReview`: the
  button and the problem line. A Review change that is missing there will not show.
  The other steps are keyed `post-step:{step}:{drawn}`: `redraw()` bumps `drawn` to
  rebuild the step, so an account read or a header render leaves the form standing.
- **"Already posted this role elsewhere? Paste its link and Steeple fills in the form."**
  (`#js-fill-open`, design §17.17) sits above a new role's first step's heading, and is
  offered nowhere else: not on later steps, not on an edit, and not once a link has filled
  the form (`mode === 'import'`, kept with the draft). It wraps balanced, two lines at 390
  px, on the form's text-link look with a leading of 1.45. On desktop the step scrolls inside `#js-sheet` under the top bar:
  a `scroll` listener (post.js `install`) sets `#js-sheet.is-past-fill` while the closed
  link's top is above the sheet's, and the link is then `opacity: 0` and takes no press, so
  it is drawn whole or not at all; focus (`:focus-within`) draws it, and Shift+Tab scrolls
  it into view. It opens the link box ("Link to where this role is posted") in place. It asks "Replace what you’ve entered with this link?" before reading when the
  draft's answers differ from `base` (`answersOf`, set when the draft was begun or last
  filled). A link that cannot be read says so under the box and changes nothing.
- **The posting form shows no statement** (design §17.21 B): Organization has no group to
  confirm and The role no tick about applicants agreeing; the draft holds neither `sof` nor
  `confirmed`, and nothing about one is read from a role or an import or sent.
- **Review's blocks** (`reviewBlock`, design §17.16): each opens with `.js-review__bar`, the
  step's own name as an `h2.js-review__name` (14/20, 600, ink-soft: a field label's size, not a title)
  and "Edit" (`.js-edit#js-review-{step}`) at its right on the same line, its
  `aria-label` "Edit the role", "Edit the pay and dates", "Edit the description" or "Edit
  the organization". The role's title and the organization's name under them are `h3`
  (`.js h3` is reset with `h1` and `h2`). Edit goes to its step with the keyboard on the
  step's title. The head keeps an undrawn top border so every bar sits the same distance
  from its block's top. One rule separates blocks: the block's top border, the last fact
  drawing none. **Each block holds what its step asks** (design §16.8, §17.17), so its Edit
  leads to all of it: The role, the title, the organization and place line, then the facts
  Workplace (remote), Location (the whole address) and Employment (with the hours); Pay and dates, Pay,
  Closes and Housing; Description; Organization, the name, the kind, Tradition, About and the
  website. The facts are the role page's own: `factsOfStep` renders `factsHTML` (`ui/role.js`)
  once and hands each block the rows whose label `FACT_STEP` gives its step, so the words,
  the order and the rows that say nothing are the role page's. A new fact on the role page
  needs a line in `FACT_STEP` (unknown labels go under The role).
- **"Draft saved"** (§17.16, §17.17, `savedHTML`): `#js-saved-count` beside "Step n of 5" in
  `.js-step__top` (phone; an edit draws no "Step n of 5") and `#js-saved-steps` on the line of the left column's "Post a
  role", at the column's right, baseline to baseline (`.js-office__titled`, desktop); one is
  `display: none` at each size, both have their space before they have words. A new role's
  draft shows it once `keep()` has written a `touched` draft (answers differ from `base`,
  or an import) and `draftStore.save` returned true; a reload of such a draft shows it at
  once (`fromHeld`). The first showing writes the words into an empty `role="status"`;
  drawn again later it is a plain line, so a screen reader hears it once per role.
  An edit draws none: beside "Save changes" it would read as saved.
- **Review's pinned Publish bar** draws an 18 px `::before` above its hairline, fading from
  transparent to the bar's colour (`--sheet` on desktop, `--paper` on a phone), the
  approach of the role's pinned head, so a line passing under the bar never shows cut.
- **Published prints no address**: "Copy link" (`#js-copy-link`) copies
  `roleAddress(slug)`.
- **An import goes as far as its answers allow** (`firstOpenAfter`): it no longer stops at
  The role, which it did only for the tick that step used to hold.
- **A publish whose answer was lost** and whose role the person's roles do not show yet
  says only "Couldn’t reach Steeple…", never that the role wasn't published: the first
  attempt may still arrive. A role found from that attempt that differs from the draft is
  corrected by `PATCH /jobs/{id}` (`correct`), its organization sent with the corrected name
  when the name changed (`changes(draft, was, { rename: true })`, the one place an edit
  renames); a refusal of that name (`organization.name`) is said at the name field (C2). A publish
  whose answer is a role no longer open (a replay of one closed since) goes to that role
  under "Roles you posted", never to Published.
- **What stops a publish or a save** is said in `#js-post-problem`, inside the pinned bar
  `#js-step-go` above its button, and takes the focus (U1).
- **The step bar** (`goRow`, design §17.17). On desktop the primary button comes first and
  Back after it. On a phone Back is at the bar's left and the way on (Next, Publish, Save
  changes) fills the rest at its right. The markup is in the order drawn at each size, so Tab
  follows what is seen (Back then Next on a phone); the step is keyed by size, so a change of
  size draws the bar again. **One press, one step** (E1): Next, Back and Publish do nothing
  within 400 ms of a step being drawn (`tooSoon`, `post.shownAt`), so a double tap moves one
  step. The same 400 ms holds for rows a search or typing has just drawn or replaced, in
  Location (`combo.js` `landedAt`, `LANDING_MS`) and the Where box (`suggestedAt` in
  `app.js`), so a press aimed at Next as rows land over it chooses nothing; a list opened by
  the person's own press, and Enter, answer at once (Q11). Desktop Location opens
  above the input when the list fits there, leaving Next clear. A new role's step opened from Review's "Edit", or by a Publish the API refused for a
  field, names its main button **Back to review** and returns there with one press (E8, `fromReview`; Back in history when Review is the
  entry before). Whatever takes the keyboard's focus on a step is scrolled clear of the pinned
  bar (E9: a `focusin` on the sheet scrolls the window on a phone, the sheet on desktop, by
  the overlap). A step with no Back (a new role's first step, an edit's Review)
  draws `.js-step__back--held` in its place: a span with Back's words, `aria-hidden`,
  `visibility: hidden` on a phone and `display: none` on desktop, so the way on has the
  same left edge and width on every step.
- **The pinned bar on a phone** hides while `html[data-keyboard]` is set: `post.js` sets it
  on the visual viewport's `resize` when that viewport is more than 120 px shorter than the
  window (P4). A focused box alone does not hide it.
- **An import can be undone** (E6). "Filled in from {host}." on the first step is followed by
  `#js-fill-undo`, "Undo", while the answers are still the import's (`post.before` holds the
  draft, mode, base and link as they were before the fill, kept with the draft); the first
  change drops it. Undo puts them back and brings the link offer back with the focus on it.
  Escape closes the paste-a-link box, when the focus is in it, and returns the focus to the
  offer (E17).
- **"Still needed" items look like links** (E18): `.js-needs__list .js-textbtn` carries the
  site's link style.
- **Pay period** is three pills, "a year", "a month", "an hour" (`#js-pay-period`, a radio
  group of `#js-period-{year|month|hour}` that `moveRadio` walks), like Employment. A pay at
  or below zero says "Enter an amount above zero." and a date box the browser holds as half
  typed or impossible (`validity.badInput`) says "Enter a valid date." (E20; the Reopen prompt checks its own date box the same way).
- **Organization's fields are all drawn**: name, kind and tradition side by side
  (`.js-pair--org`, one column under 860 px), then "Website (optional)" and "About your
  organization (optional)", with no press to reveal them.
- **Hours a week** (§17.15): "Hours a week (optional)" (`#js-f-hours`, `inputmode="numeric"`)
  sits under the employment pills only while the employment is chosen and not Full-time
  (`asksHours`). Whole numbers 1 to 80, else "Enter a whole number from 1 to 80.";
  `hoursOf` sends `hoursPerWeek` (null for Full-time or blank) on publish and, when changed,
  on an edit. Import and an edit fill it; Review shows it in the Employment fact
  (`employmentFact` in `vocab.js`). An older role's `hoursNote` is kept untouched.
- **A known organization follows the account** (C1). `post.orgBase` holds the organization's
  kind, tradition, website and About as the draft took them; each field still equal to it is
  replaced by the account's current value when the step is drawn and before a publish, so a
  correction made in another role's edit is not undone. What the person changed stays.
- **Guesses give way.** `draft.kindGuessed` marks a kind of organization read from the name;
  a choice of the person's clears it and is never replaced. Location is never guessed from the
  board or from what is typed: `useOrganization` alone fills it, with the place of that
  organization's newest role, when that role is not remote and the box is empty.
- **Location is one search box** (design §17.21 C and E; `COMBOS.location` in `post.js`,
  drawn by `combo.js` like the others, label "Location", placeholder "US street address or town and state"). A press with nothing typed opens nothing, so it has no chevron
  (`.js-combo__input--search`) and a plain text box's padding; the list boxes keep theirs. Its rows are not a fixed list: `search(text)` is `jobsApi.placeSuggestions`
  (`GET /jobs/place-suggestions`, `jobs.md`), asked from 3 characters (`SEARCH_FROM`), 140 ms
  after the last keystroke (`SEARCH_WAIT`), and at once when the box is pressed or focused
  with 3 or more characters in it, so a box holding an answer opens with that answer among
  its rows. New typing cancels the pending request. Only the latest answer can update the list,
  and the last successful nonempty response can be reused for identical text.
  A row is a street address or a town; it is shown by its `label`, and pressing it (or
  Enter on it) sets `draft.location` to the row (`label, addressLine, town, state, postcode,
  lat, lng`) and `draft.locationText` to its label. **The box holds an answer only when it
  was chosen from the list or was already held** (an edit's stored place, a kept draft, an
  import's town, the organization's last place): typing after a choice sets `location` to
  null and keeps the words in `locationText`, typing the very words of a row is still not an
  answer, and Escape puts back the answer the box had. With no answer, Next says "Choose a
  location from the list." beside the box when it holds words and "Enter the location." when
  it is empty (`problems()`; the API's `place`, `place.town` and `place.state` errors land on
  the same box through `FIELD_OF`). With nothing found the list is one line that is not an
  option, `li.js-combo__none`: "Nothing found for “{text}”. Try the street address, or the
  town and state." A request that fails says so in the same place instead (`spec.failed`,
  design §17.27 F17). A 429 asks the person to wait. A timeout or `location_unavailable`
  explains that the person can enter a town and state and choose Next. Other connection
  failures ask the person to check their connection. That one line is drawn in the
  page's flow (`combo.js` marks the list `.is-none`, which the stylesheet lays out static and
  without a shadow) and stays drawn when the box
  loses focus, so it never lies over Next and Next does not move under a press; a list of
  rows floats on desktop as every list does. While an answer is more than 160 ms in coming
  (`SLOW_AFTER`) and no rows are shown, the list is the one line "Searching"
  (`spec.searching`, F18; `found.passing`): it floats as rows do and goes when the box
  loses the focus. Rows already shown stay until the new answer is in.
- **Typed town and state, when the list has nothing** (`settleLocation`, on Next and on
  "Save changes"): if the role is not remote, the box has no answer and the page holds no
  rows for exactly the words in it (the answer was empty, the request failed, or none has
  come back yet), words reading as a town, a comma and a state (two letters or the state's
  name; `townTyped` in `draft.js`) are taken as that town and the box then reads `Town, ST`.
  Words with a digit or a second comma are never taken, so a street address cannot be made
  by typing. The API still has to find the town (`422 place_not_found`, said beside the box:
  "Couldn’t find that location. Choose one from the list.").
- **"The role is remote" stands above Location** (design §17.21 D). Ticked, Location is not
  drawn; unticked, it is back with the words and the answer it held, which stay in the draft
  meanwhile. Nothing is renamed and nothing above the tick moves. `placeOf(draft)` is null
  for a remote draft, so a remote role the form creates sends `place: null`; there is no
  head-office town. An edit sends only what changed (`changes`): an edit of a role that was
  already remote never sends `place`, so the place such a role has stays; an edit that ticks
  remote on a placed role sends `isRemote: true, place: null`; one that unticks it must then
  choose a location. Review never calls a draft remote that is not ticked: with no location
  yet its employer line is the organization alone and "Location" is listed among what is
  still needed.
- **The draft's place** (`draft.js`): `location` (the answer or null) and `locationText` (the
  words in the box), both kept in `localStorage` with the rest. "Another organization"
  empties both along with the organization's own fields (E5). **Each choice on the
  Organization step keeps its own answers** (§17.27 F10; `S.post.orgTyped`, in memory for
  as long as the form stands): pressing another radio puts away the name, the
  organization's fields, whether its details were open, and the location under the choice
  being left, and brings back what was last under the one pressed, or for a first press
  the account's organization with its newest role's place ("Another organization": empty).
  A press on the radio already chosen does nothing. A draft kept before
  10 December 2026 with `city` and `state` is read as that town (`current()`: `townAnswer`,
  then the old keys, `stateGuessed`, `sof` and `confirmed` are deleted), in the draft and in
  an edit's `was` alike. `withLocation(place)` makes both from a role's or an import's place.
- **Leaving during a save.** A "Save changes" that answers after the person opened another
  role's edit records the save, lets go of that edit's kept changes and leaves the screen
  alone (C7). `account.js`'s applications read is dropped only on another account's
  sign-in, so closing a role while its applications load still lists them (C6).
- **Published survives a reload** (C9): the role is kept in `history.state.made` and in the
  tab's published postings, and `arrive()` shows it again.
- **Editing a posted role, left unsaved** (design §17.24 E19): "Discard changes" with
  changes kept asks in place (`.js-step__ask`: **Discard your changes?** · **Discard changes**
  `#js-edit-discard-yes` · **Keep editing** `#js-edit-discard-no`, the focus on Keep
  editing; Escape keeps editing too); with none it leaves at once. The role's pane under
  "Roles you posted" reads **Continue editing** in place of "Edit the role" while
  `draft.editUnsaved(id, S.post)` holds (the form in memory when it is that edit, else the
  kept one). On Review the question needs `reviewAt` bumped, as Review's sheet stands.
- **Closing and reopening a role** put the focus on the button that undoes it ("Reopen
  the role", described by the status line, so the line is read out) after Close, and the
  status line after Reopen. For 400 ms after either answers, the second press of a double
  tap neither presses what the change drew under it (Reopen, Edit, See) nor moves the focus.
- **"Your account is deleted"** closes only by its own button, "Browse roles": a press
  outside and Escape leave it, with the focus on that button (E7).
- **"See the role" from Roles you posted** marks its history entry `from: 'posted'`, and a
  phone's back link above the role reads "Roles you posted", which is where it goes.
- **A reload while the session is restored** keeps the posting's heading, step and step
  list; `post.step()` returns the kept step while `signIn.state()` is `unknown` or
  `checking`, and the form returns once the session is.
- **What the person sent is read again** (§17.26 T1). `sent.tidy()` calls `visit()` on every
  render: arriving at "Roles you applied for", at "Application sent" or at an open role that
  has an application reads `GET /me/job-applications` again (`refreshApplications()`), and so
  does every `visibilitychange` to visible while one of them is showing. A read or a change
  made here in the last 3 s counts as the showing's own (`applicationsReadAt()`), and a
  failed read keeps what is shown. `joinBoard()` then marks gone any role the board lists
  that an application says is not listed (next rule).
- **A role the API refuses while the board lists it** (§17.26 T8). `board.markGone(slug)`
  records it: `loadDetail` calls it on a `404` for a role on the board, `apply.js` through
  `page.roleGone` on `not_found` from Send, `account.joinBoard()` for an application with
  `listed: false`. Its detail reads `missing`, so the role says "This role is no longer
  listed." with no Apply. `normalize()` calls `dropGone(onScreen)` on every render, which
  takes the marked roles off `board.jobs` except the one open or being applied for; that one
  leaves when it is closed. A fresh board read clears the marks.
- **Escape in the form that changes a sent application is swallowed** by `sentUi.keydown`
  (§17.26 T6), so the page's own Escape does not close the role under it.
- **A form on its way is read-only** (§17.26 T11): `syncForm` sets `readOnly` on
  `[data-apply]` while `sending`, the change form writes `readonly` while `busy`, and the
  file and email buttons do nothing until the answer.
- **The open Where box keeps the closed one's height** (S9, §17.26 T3): `where-open` reads
  `#js-where`'s height into `whereTall` and `render()` sets it as the open box's
  `min-height` (through the element's style, which the content policy allows; a `style`
  attribute in markup it does not).
- **Filters before the board is read** (§17.26 T7): `filtersHTML` labels its button
  "Loading roles" (disabled) while `board.status` is `loading`; `headHTML` hides
  `#js-filters-open` when it is `failed`, and `normalize()` closes the panel then.
- **`reveal(el)` in `sent.js`** shows the `.js-applied` block whole when it fits the screen
  and otherwise the element asked for (the question's group for a button in it), so
  "Withdraw" under a long note shows its question (§17.26 T2).
- **`ACT.home` replaces** when the address is the same before and after (§17.26 T5).
- **Roles you posted read again** (§17.6, §17.24 E14). `tidy()` calls `visit()` on every
  render: arriving at "Roles you posted" or at Published reads the roles again
  (`readRoles`), and each showing of a role's list of applications (arriving, another role,
  back from an application) reads that list again (`readList`); its count then corrects the
  role's row. Every `visibilitychange` to visible on those screens reads both. Reads made in
  the last 3 s count as the showing's own. The role's sentence says nothing about how many
  applications it has until its list is read (E13). The list is keyed
  by its roles and patched by `sync`, so it stays the same node; the role pane is
  rebuilt and `render()` keeps the focus and scroll.
- **The combobox** wires itself once on the sheet (`combo.install`). Focus opens the
  list, unless focus is coming back after a pick. A press opens it on the press's `click`,
  not on focus: anything that moves the page between the press's down and up makes the up
  land elsewhere and Chrome drop what is typed next. **A press on a box whose list is closed
  opens it whether or not the box already has the focus** (design §17.21 A: after a choice
  the box keeps the focus with its list closed, and a press then opened nothing), and a
  press on a box whose list is open leaves it open; the `click` handler opens only when
  `state.field` is not that box. Post `lists` presses every list box with a real pointer at
  both sizes, and browse `lists` the Where box and the tradition `<select>`. A box the form
  gives the focus to (Next finding it empty or wrong) stays closed with its sentence in view
  (`combo.calm`, E12); a press or typing opens it. After a choice by Enter, as by a pointer,
  the choice's text is selected, so typing replaces it (E11). Text that matches an entry in
  any letter case becomes that entry when the box is left. On a phone a finger on an open
  list scrolls the page once the list is at its end (E10: `overscroll-behavior: auto` under
  860 px; desktop's floating list keeps `contain`). Opening sets the caret in the box (or
  selects a whole choice), since after a tap Chrome can leave its selection in the box typed
  in before and insert nothing. The list scrolls only itself (never `scrollIntoView`), and
  the listbox is `tabindex="-1"` so Tab goes to the next field. On a phone the sheet keeps
  a floor (`holdFloor`, `#js-sheet`'s inline `min-height`) while a list is open and after
  it closes: a closed list and the step redrawn by a choice would leave the page shorter
  than where it stands, and the browser pulled it up (round 5: Enter on a suggestion
  jumped toward the top). `lowerFloor` lowers it on each window scroll to what keeps the
  page where it is, and drops it at the top or once the content is taller. "Use “{typed}”" is offered only when
  nothing matches. On a phone opening scrolls the question's label to the top, so the
  rows sit above the keyboard; on desktop the list floats, because a list in the page
  flow shifted the page when the box lost focus and a press on Next missed. A mousedown on a row is prevented so
  the box keeps focus. The document's Escape handler asks `postUi.keydown` first. Escape
  in an open list puts back the answer the box had before the typing began
  (`answer.hold` and `answer.putBack`, which post.js gives `combo.install`: the draft's
  value, the shown text and the kind guesses), so half-typed text is never kept.
  **A mouse press on a box that holds a choice selects it again after the click**
  (§17.27 F1): the press ends by setting the caret where it landed, over the selection
  `open` made, and what was typed next was added to the choice. **On a phone the question
  is raised to the top whatever the page's height** (F2; `raise`): a step shorter than the
  screen, or a page with the keyboard's height gone, could not scroll that far, and
  Location's rows opened behind the pinned bar. The sheet's floor is raised by what is
  missing first (measured twice, as a screen taller than its step takes up the first of
  it), `lowerFloor` gives it up as before, a searched box is raised again when its rows
  first show, and nothing scrolls while a press is down (`state.down`): the raise waits
  for the press to end.
- **Nothing under the person moves while they type or press.** No control below a box may
  move while it is typed in, and nothing may move between a press's down and up (the rule
  `combo.js` keeps). Kind of role: while the title is typed only the box's text follows what
  the title reads as; "Listed under {kind}. Change" takes the list's place (or gives it back)
  when the title is left (`settleKind`): on Tab before the focus moves, so it goes on to what
  is drawn after the title, and after a press's `click`, so a press on Employment as the
  title is left lands on the pill it was aimed at. A press on the kind box itself keeps it a
  list (`kindOpen`).
- **What the second hands-on pass settled on the employer's side** (design §17.27):
  - *Where the keyboard starts.* A step shown by the browser's Back or Forward, or by
    "Back to review" (which goes through history), has the focus on its title
    (`#js-step-title`; `post.js` listens to `popstate` after `app.js` has drawn), as a step
    shown by Next has: `render()` would otherwise put it back on the button with the same
    id, and Enter on Review published (F4). Leaving an edit by "Save changes" or "Discard
    changes" puts it on the role's title (`#js-posted-title`, F14). A screen chosen from
    the account menu ("Roles you posted", "Roles you applied for") lands with `land(true)`
    (`fromMenu` in `app.js`), since the closing menu has already given the focus back to
    the account button; the two headings carry ids (`#js-posted-heading`,
    `#js-applied-heading`) so a redraw keeps them. "Not on this account" takes the focus
    the first time it is drawn when nothing else holds it (`posted.js` `settle`).
  - *The pay period follows the amount* until a pill is pressed (`draft.periodChosen`,
    kept with the draft, set only by a pill). On leaving "From" or "To", an amount refused
    under the shown period moves the pills to `periodThatFits` (`data/draft.js`): "Per
    year" or "Per hour", whichever alone accepts it ("Per month" accepts most yearly figures
    as well, so it is never moved to). The pills change in place, not by a redraw, so a
    press that leaves the box on a pill lands on that pill. Changing Employment no longer
    resets a pressed period.
  - *A link read that never reaches Steeple* (`status === 0`) says what Publish says,
    "Couldn’t reach Steeple. Check your connection and try again."; a 5xx keeps "Couldn’t
    reach that page right now. …".
  - *Published.* For 400 ms after Published is drawn no press on it does anything (a
    capture-phase `click` listener on the sheet, F7): the second Enter or tap of a double
    on Publish opened "See the role". "Link copied" reads "Copy link" again after 2 s (F5).
  - *While a role is on its way* (`sending`): Back, Review's Edit links, the step list and
    "Discard changes" do nothing (F6); a step opened then lost what was typed in it when
    the answer came.
  - *The role step's lead.* "For {organization}", with the link offer and no Back, is the
    role step of a role that begins there: the trail of steps walked is not kept with the
    draft, so `forWhom` also asks `firstStepFor(draft)`, and a reload of The role reached
    from Organization keeps Back (F8).
  - *A link being read can be let go* (F9): Cancel and Escape work while "Reading", and the
    answer of a read that was let go is dropped (`linkTurn`).
  - *The known organization's line* shows its website as Review does, the host without
    `www.` (`siteShown`, F12); "Edit details" is drawn as "Change" is (F13) and puts the
    focus in Kind of organization with its list closed (`combo.calm`, F11).
  - *A role begun before the account had an organization* (another tab kept a blank one
    while the first role was being written) has `pick` null: untouched, `postSheet` begins
    it again (`chooseOrganization`, without counting `job_post_started` twice); written
    in, it is "Another organization" (F16).
  - *About keeps its lines* (F3): `white-space: pre-line` on Review's
    `.js-role__about` and on the paragraph after "About {organization}" in
    `.js-role__body`, which is the markup of the role's page and of the API's page for it.
  - *A résumé that cannot be opened* is said once, by the viewer while it is open; the
    application's own line is for a failure the viewer was not there to say (a Word file,
    a phone's new tab, a viewer closed while the file was on its way) (F19).
- **A role's row in "Roles you posted"** (`statusLine`): "{Status}, {n} applications", or
  for a role with none "Live, no applications yet" while it is listed and "{Status}. No
  applications." once it is not ("Closed. No applications.").

## Analytics

`data/events.js` sends the events of design §12 through the shared batcher.
Since 21 November 2026 the batcher's allowlist (`CLIENT_EVENTS` in `analytics.js`) and the
API's (`EventIngestService.AllowedEventNames`) both list all eleven client names of design
§12, so they are recorded. The apply and post screens send `job_apply_started` once for
a role in a visit, `job_post_started` when the first step is first drawn (`blank`) or a link fills the steps (`import`),
`job_question_shown` the first time a question is drawn and `job_question_left` when one
is passed; `analytics.md` owns the list and the properties.

## Serving

`nginx.conf`: `/api/` proxies to the API with the venue site's rate limit and 11 MB body
cap; `/robots.txt` and `/sitemap.xml` proxy; the addresses in the table serve
`index.html`; anything else is `404.html` with status 404. Addresses that belong to an
account are `no-store` and `noindex`. The policy is the venue site's without its photo
hosts and with `blob:` frames (résumés). Its `script-src` allows one inline script, the
API's role page's `HoldScript`, by its `'sha256-…'` and nothing else inline (never
`'unsafe-inline'`). The script and the hash are one fact in two places: a change to the
script's text is a change to the hash in `nginx.conf` (`printf '%s' "<script>" | openssl dgst
-sha256 -binary | base64`), and `RoleDocumentRendererTests` fails when they differ. Neither
the API nor the dev server sends a policy for the role page; nginx is the only one.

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
starts. The API prints both layouts and `app.css` hides what one of them does not draw
(`.js-sheet[data-key='printed-role']`): the head (back link, title, employer line, Apply
and the share button), the facts, the phone's row under them (a second share button,
printed "Share" as a phone's app names it, and "Show on the map") and the pinned Apply. The phone's `.js-top` keeps its height while it is still empty. The browsing
suite's `handoff` group measures the head, the facts and the
phone's row on the printed page and on the app's panel, at 1440×900 and 390×844, and fails on any difference. `RoleDocumentRendererTests` reads `index.html` and fails when the frame's elements,
ids or classes differ from what the API prints.

**In development** `vite.config.js` stands in for that nginx location (`rolePages()`): it
asks the API for `GET /role/{slug}` and passes the answer on only when it is a 200 HTML
page; a 404, an error or an API without the route falls through to the app as before. So
in development an unlisted role's address still shows the app's own "no longer listed"
state with status 200, and the designed 404 is checked against the image. The dev server
also answers `/app.js` and `/app.css`, the names the API's page asks for.

The entry files have fixed names, `/app.js` and `/app.css`, served `private, no-cache`, so the
API-rendered role page can load the app without knowing a build hash. `private` is for the
proxy in front: Cloudflare answered a plain `no-cache` with a four-hour browser lifetime of
its own, and a returning visitor ran the old app against the new API. Other chunks, when
there are any, are hashed under `/assets/` and immutable.

The image builds from the repository root (`docker-bake.hcl` target `steeple-jobs-web`,
opt-in Compose service `jobs-web` in profile `jobs` on host port 8084), because the bundle needs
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

With the bot check on, the site key goes in as the BuildKit secret the Dockerfile names, never
an argument, and the API runs with `Turnstile__Mode=enabled` and a secret. Cloudflare's test
keys need no account (`tools/HARNESS.md`, The bot check):

```bash
TURNSTILE_SITE_KEY=1x00000000000000000000AA docker build -f src/Steeple.Jobs.Web/Dockerfile \
  --secret id=TURNSTILE_SITE_KEY,env=TURNSTILE_SITE_KEY \
  --build-arg VITE_APPLE_CLIENT_ID=com.steeple.app.web \
  --build-arg VITE_APPLE_REDIRECT_URI=http://localhost:8085/ \
  --build-arg VITE_TURNSTILE_MODE=enabled \
  --build-arg API_UPSTREAM=host.docker.internal:5304 \
  -t steeple-jobs-web:botcheck .
```

A rebuild with a different site key needs `--no-cache`: a secret is not part of the build
cache's key, so the cached bundle keeps the old one.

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
- **The dev server reloads every open page when any file is saved.** With other sessions
  editing, a long browser check can lose its page mid-run; `apply-test.mjs` and
  `post-test.mjs` answer `/@vite/client` with a stub for that reason.
- **The 55 real listings in `comps/data.js` are reference material.** They must not be
  copied into the product, tests or fixtures. `data/institutions.js` came from that
  file's `INSTITUTIONS` list only.
- Browser checks: read `src/Steeple.Jobs.Web/tools/HARNESS.md` first. `tools/browse-test.mjs`
  asserts design §9's behaviours by real presses and is part of done for any change to
  browsing. `tools/apply-test.mjs` and `tools/post-test.mjs` do the same for the account
  screens and are part of done for any change to them.
- **`app.js` is shared ground.** Every screen's module is wired there. Change it by small
  edits to the lines that concern the screen, never by rewriting the file.
- **An edit must send only what changed.** `PATCH /jobs/{id}` overlays top-level fields,
  and the form cannot show everything a role holds: the hours note, the pay wording, the
  extra sections, a closing date nobody stated, the place of a remote role. Sending
  `requestBody()` on an edit rewrites all of those. A changed organization is sent whole
  with its name exactly as stored: the form shows that name as text, because a changed
  name is a different employer.
- **Pay wording has no field on the form.** A posted role's `pay.text` is kept through an
  edit and cleared when the pay figures change, since it described the old ones. There is
  no way to write one from the site.
- **Two tabs that change the same field of a role**: the later save wins, unannounced,
  unless the later tab reloaded or reopened its edit in between.
- **A suite's roles leave with the run.** `keepBoard()` in `tools/driver.mjs` reads the
  board's tables before a run and deletes what the run made at its end, also when it is
  interrupted (not by `SIGKILL`), through `psql` in the database container
  (`STEEPLE_JOBS_PG`); a database it cannot reach fails the run, and two suites must not run
  at once against one database (see `tools/HARNESS.md`).
- **A refused sign-in logs a 401.** The shared `session.js` revokes any cookie a refused
  sign-in may have left (`DELETE /auth/sessions`); with none it answers 401, which the
  browser logs. That follows every refused sign-in, a refused bot check among them.
- **The bot check's widget is Cloudflare's.** Its hidden `cf-turnstile-response` input keeps
  its value after Turnstile has forgotten the widget; ask `turnstile.getResponse(host)` to
  know whether it still answers. A widget removed while its frame loads aborts that load,
  which is not a fault.
