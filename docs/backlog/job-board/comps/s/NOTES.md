# Round 3 synthesis: `s/`

Prototype: `s/index.html` (classic scripts, runs from `file://`). Every scenario is
`s/index.html?s=<name>`; a single role is `s/index.html?role=<id>`. Shots are
`shots/s-*.png`.

**Status: FINISHED, including both owner steers after round 3** (pass 4 and pass 5 in
section 6; his rulings, in his words, are in section 1). Final shoot: 317 shots (desktop 99,
phone 109, narrow 109). `shots/report.jsonl` holds one line per shot, the newest. The owner
views the prototype at `http://127.0.0.1:8765/s/index.html`; the shoots load it from disk.
To change anything: edit, then `node s/make-shots.js` writes the batch files
(`s/shots-address-<frame>.json`, `s/shots-press-<frame>-<n>.json`; it also prints how many
presses it takes to post a role); run each with
`/opt/homebrew/bin/node tools/shoot.js --batch <absolute path>` in the foreground (each
batch is under three minutes), read the PNGs, fix, reshoot. Delete `shots/report.jsonl`
before a full reshoot so it again holds one line per shot.

Files: `index.html` (frame), `js.css`, `js-data.js` (places, filters, list model, the two
question lists, the statement, fixtures), `js-map.js` (marks, the role's pin), `js-app.js`
(state, address, screens, scenarios, `window.__probe`), `make-shots.js`.

Simulated, nothing leaves the page except map tiles: sign-in (Google and Apple), import of a
pasted link (always fills from one real listing), sending an application, publishing a role
(it changes this page's own listings until the next reload), "Open résumé", and all email.

**Email is simulated, by rule.** The code in `s/` contains no `mailto:`, `tel:` or `sms:`
anywhere. Check before any shoot or walk with
`grep -nE "mailto|tel:|sms:" s/index.html s/js.css s/js-data.js s/js-map.js s/js-app.js s/make-shots.js`;
it must print nothing (this file is the only place the words appear).
"Email it" and "Reply by email" are buttons that lay out, in the page, what the email would
carry (subject and link; address and subject) with a Copy action. Reason: headless Chrome
hands `mailto:` to the operating system, and an early pass of this prototype had real
`mailto:` links, so four test presses (send-email and inbox-reply, desktop and phone) opened
compose windows in the owner's Mail app before the links were removed. Do not put them back,
and never run the instruments against `d/` or `e/` with steps that press their email
controls. Print is the browser's own window and is skipped when the page is being driven
(`navigator.webdriver`); no batch presses it.

## 1. Design plan, and what the review changed

### Plan (written before code)

**Subject, audience, job.** A US ministry job board. Seekers are pastors, musicians, youth
workers, teachers and administrators; employers are church administrators and search
committees. One composition, the owner's: role titles on the left always, the map on the
right as the way to focus, D's compact header, D on a phone.

**Colour** (pinned to the product's tokens; nothing new).

- paper `#fbf7f0`, paper-deep `#f3ece0`: the ground, and the slim area bands in the list
- ink `#2a2620`, ink-soft `#5c544a`, ink-faint `#6b6253`: text; ink is also the count disc
- terracotta-strong `#b0552f`: the one primary action, the current-row rule, the one pin
- sage-deep `#46603f` on sage-tint `#e7eee3`: "on" and "done"
- terracotta-tint `#f6e4db`: an employer question that is still open

**Type** (the product's two stacks). Serif (Iowan) for what a person would say aloud: the
place, role titles, pay, dates, names, the statement. Sans for work: employer lines, labels,
buttons, notes. One ladder: 13, 14, 16, 19, 22, 26, 38. Sentence case, left aligned, prose
held under 75 characters. Two sizes were added while building, both for small screens and
small marks: 17 for a role title in a phone row (19 on desktop), and 12 for the count in a
disc and the second line of a map name.

**Layout.**

```
desktop 1440, browsing                          desktop, a role open (pass 5)
+-----------------+--------------------------+  +-----------------+-------------+------------+
| Steeple         |        applied posted [Post] Steeple         |      applied posted [Post]
| [Virginia, DC.. ]|  (18) Washington, DC    |  | [Virginia, DC.. ]| x Close     |            |
| 41 roles, of 53 [F]   (5) Richmond         |  | 41 roles..   [F] | Role title  | (3) Balt.. |
|-----------------|        (4) Hampton Roads |  |-----------------| Employer,   |  [pin]     |
| Washington DC 18|                          |  | Washington DC 18| town        |  Town      |
| row         pay |   the map is the way to  |  | row (current)   | Pay    ...  |  Employer  |
| row         pay |   focus: press an area,  |  | row             | Closes ...  | (5) Richm..|
| row         pay |   the list narrows       |  | row             | [Apply][Send]            |
| Richmond area  5|                          |  | ...             | body ...    | (4) Hampt..|
+-----------------+--------------------------+  +-----------------+-------------+------------+
  544, never moves   896: map                     list unchanged    role, 432     map, 463: it
                                                                                  did not move;
                                                                                  the role's pin
                                                                                  and name on it

phone 390: list          phone: map               phone: role
+----------------+       +----------------+       +----------------+
| Steeple  A [Post]      | Steeple  A [Post]      | < Virginia, DC.|
| [Virginia, DC ]|       | [Virginia, DC ]|       | Role title     |
| 41 roles [F][L|M]      | 41 roles [F][L|M]      | Employer, town |
| Washington DC 18       |  (18) Wash..   |       | [Show on the map]
| row            |       |    (5) Richmond|       | Pay ...        |
| row            |       | [selected role]|       | [Apply] [Send] |
+----------------+       +----------------+       +----------------+
```

**Principles.**

1. The left column is the list in every state and never changes width. Nothing covers it.
2. The map is a control, not a picture: pressing a place on it is the same act as choosing
   that place in the Where box, and the list answers. One state, one address.
3. A place is one object everywhere: serif name and count. It is the list's area band, the
   map's mark, a Where suggestion, and the way out ("18 roles, of 41 in Virginia, DC and
   Maryland").
4. The role is a document on one sheet (D). On desktop the sheet sits between the list and
   the map, and the map shows where the role is with its own pin and name. On a phone the
   role is its own screen with one row, "Show on the map", that goes to the map.
5. Every screen keeps its controls where they were. The navigation is the same three items
   at the same coordinates everywhere; panels open at fixed positions.
6. Forms are drawn from a declared list of questions. Each says why it asks and lets the
   person go on without knowing.

### What the review against the brief changed

| First instinct | Why it was a default | What `s/` does |
|---|---|---|
| Three columns with a role open (list, 520 sheet, 420 map), as E | First refused as the frame the brief faults: a squeezed map | **Overturned by the owner in pass 5**: "you mean whether a role opening should show on the map? ofcourse..??". An open role is now a 432px panel between the list and the map; the map keeps 463px, does not move, and marks the role with its pin and name. The small map inside the role page is gone on desktop |
| E's 56px serif area headings | They cost two rows per screen, which the owner noticed | A 34px tinted band (serif name, count). The band is pressable and focuses that area, same as the map. Inside one area the list is flat, as D |
| "Remote" filter chip | The frozen list rules it out | The word is used where the roles are: the group at the end of the list is "Remote", the map note says "2 remote roles", and typing "remote" in the Where box points to that group |
| An "Interim" hours chip only | Both testers got a choir director | "Interim pastor" is a chip in the Role group, next to "Senior pastor". The Hours group keeps "Interim" for any interim role |
| Two school chips | Both testers wanted one | One joined control: "Christian schools" with "K–6" and "7–12" attached as its two smaller halves, always visible, so nothing appears or shifts |
| Stepper for posting | Decoration | The left column says where you are in words (D) |
| A "Prototype only" link, a "Placeholder wording" note | Design-process notes inside the product | None on screen. Declared here in section 8 |
| Nav that swaps items between screens | It caused the tester's mis-press | Same three items, same place, on every screen; the current one is underlined, never removed |
| Applied filters push the panel down as chips appear | Shifting controls | The filter panel opens at a fixed place over the map; chips appear under the header without moving it |

### Owner rulings after round 3 (binding)

The owner used the prototype in his browser and ruled on three things. His words: "Tidy up
the left hand side panel when focused. it's very very confusing. there's no need for a
'nearest other places..."; "The map also shouldn't change to another view when you click on
something."; and, of the heading "2 roles at Fourth Presbyterian Church, Bethesda, MD",
"this is also very confusing".

1. **A focused list is the place, the count with its way out, and that place's roles.**
   Nothing follows the last role. The Remote group and "Hiring? Post a role for free" are
   on the unfocused region and national lists only.
2. **Pressing something never changes the map's view.** A press on a mark, an area band, a
   row, the "All of …" pill, the count's link or the List and Map switch leaves the centre,
   the zoom and the set of marks as they were; the pressed mark takes the selected state and
   the list narrows. Marks split into towns only when the person zooms (buttons, wheel,
   pinch). The map goes somewhere only when asked to: the first time it is shown, a place
   chosen in the Where box, "Show on the map" from a role on a phone, a change between the
   phone and desktop layouts, and Back across one of those. One exception, added by the
   owner in pass 5 (below): opening a role on desktop may shift the map just enough to show
   that role's pin.
3. **Every role is its own row.** No heading that gathers an employer's roles.

**Refused by the owner (do not bring back):**

| Idea | Where it was | Why it went |
|---|---|---|
| Employer grouping: "2 roles at <employer>, <town>" over indented titles | Any list where one employer had two or more roles together | "Very confusing". A row that looks different from its neighbours reads as a different kind of thing |
| "Nearest other places" after a focused place's roles | The end of a focused list | "No need". It made the panel answer a question nobody asked. "Nearest places with matching roles" survives only on the no-results screen, where it answers an empty search |
| The Remote group and the "Hiring?" footer after a focused place's roles | The end of a focused list | Same ruling: a focused list is that place's roles and nothing else |
| The map zooming to an area's towns when the area is pressed, and zooming into a joined mark when it is pressed | The map | "The map also shouldn't change to another view when you click on something" |
| The map panning to show a selected role's pin or a focused town | The map | Same ruling. Since pass 5 there is one exception, the owner's: when a role is opened on desktop and its pin would be off screen or under the role panel, the map shifts by the least that shows it. Nothing else pans |

### Owner rulings, second steer (pass 5, binding)

He was asked six questions and found several overcomplicated. His words: "you mean whether
a role opening should show on the map? ofcourse..??"; "what? admin pass creed step to a
pastor?"; "what is a first role review? dude, are you overcomplicating this?"; "apply on
steeple"; "no idea what you mean by 'posting on a phone buries unanswered questions'. speak
clearly".

1. **An open role shows on the map (desktop).** Three things are on screen: the list with
   the open row marked, the role, and the map with that role's pin and name. Opening a role
   does not zoom or redraw the map.
2. **Owner call, the one exception to the still map:** if the role's pin would be hidden
   (off screen or under the role panel), the map shifts just enough to bring it into view,
   and no more. It does not zoom.
3. **Posting is: paste a link or start blank, check the role, sign in with Google or Apple,
   one tick that the organization confirms the statement (once per organization), Publish.**
   The role is public at once. One action name through the flow: "Publish the role", then
   "Published".
4. **Applying is "Apply on Steeple".**
5. **Accounts are Google or Apple only; the first sign-in creates the account.** No
   "create account" step or wording anywhere.
6. **The statement's wording** is set in one place, `SJ.STATEMENT` in `js-data.js` (text,
   tick-box label, the quiet line beneath). The wording came from research recorded in the
   workshop's `STATEMENT.md` and is the lead's choice under the owner's delegation. It is
   called "the statement" on screen, never a creed.

**Refused / removed in pass 5 (do not bring back):**

| Idea | Where it was | Why it went |
|---|---|---|
| Handing the affirmation to someone else: "Not yours to affirm?", the email to a pastor or elder, "Waiting to be affirmed" | The last posting step, "Roles you posted" | "what? admin pass creed step to a pastor?" The person posting ticks one box for the organization |
| Pre-publication review: "Sent for review", "Steeple reads an organization's first role before it goes public", "In review" | The start screen, the result screen, "Roles you posted" | "what is a first role review? dude, are you overcomplicating this?" A role is public when it is published |
| The role covering the map on desktop | An open role | "ofcourse" an open role shows on the map |
| The small map inside the role page, and the "near here" row, on desktop | The role page | Redundant once the real map is beside the role. The phone keeps one row, "Show on the map" |
| A screen of its own for the statement, and the Nicene Creed as its text | The posting flow | The statement is two sentences; it sits above the Publish button, asked once per organization |
| The pay-law sentence ("Virginia also requires a pay range in most public job postings." and the Maryland and DC versions) and the `PAY_LAW` data | The pay question's why line | Whether those laws reach clergy roles was never confirmed, so the product will not state them. The why line is "Seekers look at pay first." |
| "Create account" as a step or as wording | Sign-in notes | Accounts are Google or Apple only and the first sign-in creates one |

## 2. Where each ruling and each finding lands

### The seven rulings

| # | Ruling | Where it lands | See |
|---|---|---|---|
| 1 | Desktop: role titles on the left, always | The left column (430 to 544px, 544 at 1440) is the list in every browsing state, with a role open and with a place focused. Nothing covers it or changes its width. Titles are 19px serif, one row each | `s-browse-list--desktop`, `s-role--desktop` |
| 2 | Desktop: the map on the right is the way to focus | Pressing an area on the map makes that area the place: the Where box, the count and the list all change to it (41 to 18) and the mark takes the selected state. The map itself does not move. After the person zooms in, the marks are towns, and pressing one narrows again (18 to 3). The map and the Where box are one state with one address | `s-map-start--desktop`, `s-focus-area--desktop`, `s-focus-zoomed--desktop`, `s-focus-town--desktop` |
| 3 | Browse by area and browse single listings, both | The list is single roles under slim area bands (name and count); a band is pressable and focuses that area, exactly as its mark on the map does. Inside one area the list is flat | `s-browse-list--desktop`, `s-focus-area-band--desktop` |
| 4 | Phone is D: compact, list and map toggle | One column, D's rows, a List and Map switch beside Filters. A role picked in the list keeps its mark when you switch to the map and back, and the map shows it on a card | `s-browse-list--phone`, `s-selected-map--phone`, `s-selected-list-return--phone` |
| 5 | D's compact header on every frame | One 48px row (wordmark left; applied, posted, post a role right), then the Where box, then one line with the count and Filters. Roles above the fold match D on all three frames (section 7) | `s-browse-list--*` |
| 6 | Posting and applying easy | Apply: sign in, a note, the address to reply to (filled in from the account), one résumé, send (three screens). Post: paste a link, check what was filled in, sign in, tick once, publish: six presses on desktop and on a phone. Every question about the role can be passed with "I don’t know yet". Sign-in is asked only at the moment it is needed | `s-apply-form--*`, `s-post-import--*`, `s-post-statement--*`, `s-post-published--*` |
| 7 | Both flows easy to extend | Both forms are drawn from two declared lists in `js-data.js`; a new question is one entry, and a condition ("only for roles that require a statement of faith") is data (section 4) | `s-apply-form--phone` shows the conditional notice |

### The nine walkthrough findings

| # | Finding | Answer | See |
|---|---|---|---|
| 1 | Where is this role and what is near it, in one press; filter-hidden nearby roles shown and told apart; the role stays in view on zoom | Desktop: no press at all. The map is beside the open role with the role's pin and name on it, among the other roles' marks. Phone: the role carries one row, "Map of 2 roles near here" (or "Show on the map" when it is the only one), and the number is the number the map then shows. Nearby roles your filters leave out are on that map as outlined counts with a one-line key, and in the list under "Also near here, outside your filters". Zooming keeps the pin in view | `s-role-open-list--desktop`, `s-role-where-from--phone`, `s-role-where--phone`, `s-role-where-zoom--phone`, `s-role-where-hidden--phone` |
| 2 | Browser Back from an open role returns to the list with place, filters, view and scroll kept | Each change of place, each opened role and each step of a form is a browser history entry. Back from a role restores the place, the filters, list or map, and the scroll position, and leaves the role you just read marked. Works from `file://` | `s-back-start`, `s-back-open`, `s-back`, `s-back-focus--desktop`, `s-back-map--phone` |
| 3 | Words: "remote"; "interim pastor" without a choir director; "Statement of faith: Required" | "Remote" is the name of the group at the end of the list and of the map’s note, and typing it in the Where box goes there. "Interim pastor" is its own Role filter and returns pastors only. The fact now reads "Applicants must agree", with a sentence saying what that means and that Steeple does not hold the statement; the application form repeats it | `s-where-remote`, `s-filters-interim-pastor`, `s-role-faith`, `s-apply-form--phone` |
| 4 | One plain place listing roles applied for | "Roles you applied for" in the header on every screen. A list of the roles with the date applied; a row opens the role, which says "You applied on November 20" and who has your note and résumé | `s-flow-applied-list`, `s-flow-role-applied` |
| 5 | An administrator can answer honestly without knowing, with a why line | Pay, closing date and the statement-of-faith question each say why they are asked and each have "I don’t know yet". The page says what seekers will see instead. The hand-off of the affirmation was removed by the owner in pass 5 | `s-post-unknown-check`, `s-post-unknown` |
| 6 | No design-process notes on screen | None. The placeholder statement, the simulated steps and the fixtures are declared here only | section 8 |
| 7 | Every press visibly responds; controls hold their place | "Copy link" becomes "Link copied". "Email it" shows the message in the menu, where the person pressed, with "Copy message". "Open résumé" opens the résumé on the page. "Reply by email" shows the address and subject, with "Copy address". The three header items sit at the same coordinates on every screen; the filter panel opens in a fixed place | `s-send-copy`, `s-send-email`, `s-inbox-resume`, `s-inbox-reply` |
| 8 | Say how first-role review works, without a number | Withdrawn: the owner removed review in pass 5. Before starting, the page says "The role is public as soon as you publish it." After publishing, "Published", the row as seekers see it, and a link to the role | `s-post-start`, `s-post-published` |
| 9 | Christian schools in one press, still allowing grades | One joined control: "Christian schools" with "K–6" and "7–12" attached. Pressing the name selects all Christian schools; either grade narrows it. Always visible, so nothing appears or shifts | `s-filters-schools`, `s-filters-schools-grade`, `s-filters-schools-list` |

## 3. Owner calls

Decisions I made where the brief left room. Each is the owner’s to overturn.

Browsing

1. **A role opens beside the map** (owner ruling, pass 5; my first call, over the map, was
   overturned). At 1440 the list keeps 544px, the role takes 432px
   (`clamp(360px, 30vw, 440px)`) and the map keeps 463px. Mine to answer for: the width of
   the role panel; that the pin's name box lists the town, the employer and "and N more
   roles here"; and that below about 1100px wide the map beside a role is narrow (234px at
   1024). The exception that lets the map shift to show a hidden pin is the owner's
   (section 1).
2. **The count line names the way out**: "18 roles, of 41 in Virginia, DC and Maryland", the
   second half a link. The map carries the same step as a button, "All of Virginia, DC and
   Maryland".
3. **Crowded map marks join into one** ("Alexandria and Arlington", "Washington and 2
   more"). Pressing it narrows the list to those towns together (the Where box reads
   "Alexandria and Arlington", 4 roles) and does not zoom, by the owner's ruling. To reach
   one town inside it, zoom in until it stands alone. The "+" button zooms toward the
   pressed place when it is on screen, so that zoom is one or two presses.
4. **A place name with no clear room is left off the map** and its count shown alone,
   rather than drawn where it could be read as a neighbour’s name. The list still names it.
5. **Roles the filters leave out are drawn in outline**, only where they matter: on "near
   this role" and where a place has roles but none match. Elsewhere the map shows matches
   only.
6. **A short filtered list (eight or fewer) is flat**, with no area bands.
7. **"Near" means within 50 km** of the role’s town.
8. **Typing a college or seminary in the Where box** shows roles near it.
9. **Tradition and "Housing offered" stay in the filters**, as in D. Neither is in the frozen
   list’s core; both are on the role page.
10. **"Christian schools, K–6" also returns a K–12 school’s roles**, because the filter is by
    the kind of school, not the grade of the job.
11. **Phone header labels are shortened**: "Applied", "Posted", "Post a role".

Applying

12. **Applying needs a sign-in, a note, an address to reply to and one résumé**, all
    required. The address is filled in from the account and can be changed (coordinator's
    instruction in pass 5: the employer replies by email and an Apple account can have no
    address). No profile, no cover-letter file, no questions from the employer.
13. **"Roles you applied for" is a list with dates** and nothing else: no status, no
    withdrawal, no messages. The employer replies by email.
14. **Where a role requires agreement with a statement of faith, the form says so and asks
    nothing.** Steeple does not hold the employer’s statement and does not collect a
    signature for it.

Posting

15. **An administrator may publish a role without pay, closing date or the faith answer.**
    Seekers see "Pay not stated", "Closing date not stated" and "Statement of faith: not
    mentioned in the listing".
16. Withdrawn in pass 5: the pay question no longer states any law (section 1, removed).
17. Withdrawn in pass 5: the affirmation cannot be handed on (section 1, removed).
18. **An organization confirms the statement once.** Later roles from the same organization
    have no statement step: the check screen's button reads "Publish the role"
    (`s-post-second-check`).
19. Withdrawn in pass 5: there is no review, so no missing number.
20. **Sign-in for posting is asked at the last step**, with the statement and the Publish
    button, so the role is written first.
21. **A blank role can be published with fields empty.** The prototype does not hold the
    button back for a missing title or town. A real build needs the least set of required
    fields decided.
22. **Applications arrive on Steeple, newest first**, each with the note, the résumé opened
    on the page, and "Reply by email". No ranking, no stages.
23. **Dates read month first** ("December 24, 2026"), for a US audience.

## 4. The question lists

Both lists live in `js-data.js` (`APPLY_QUESTIONS`, `POST_QUESTIONS`). The forms are drawn
from them: to add, drop, reorder or reword a question, change one entry. Nothing in the
screens names a question.

Each entry can carry: `kind` (what is drawn: `longText`, `email`, `file`, `notice`,
`payRange`, `date`, `choice`), `ask` (the wording; `{employer}` is filled in), `askFound`
(the wording when an imported listing left it out), `why` (one line on why it is asked),
`hint`, `from` (`accountEmail`: filled in from the signed-in account, and editable),
`mayLeave` and `leave` (whether it can be passed, and the label of the way past),
`leftSays` (what the other side sees when it is left), `options` (fixed answers), and
`when` (a condition, as data: `{ role: 'statementOfFaith', is: true }`).

**Applying** (four entries)

| id | kind | Asked | May leave |
|---|---|---|---|
| `faith` | notice, only when the role requires agreement | "{employer} asks applicants to agree with its statement of faith." with a line on what to do about it | n/a, it asks nothing |
| `note` | long text | "Your note to {employer}" | no |
| `replyEmail` | email, filled in from the account's address | "Email address {employer} should reply to" | no; "Send application" waits for something shaped like an address |
| `resume` | file (PDF or Word) | "Résumé" | no |

Under the form: "{employer} sees your name, email address, note and résumé. Nothing else."

**Posting** (three entries; the rest of the role is edited in place on the page)

| id | kind | Asked | Why line | Way past | Seekers then see |
|---|---|---|---|---|---|
| `pay` | pay range | "What does the role pay?" | "Seekers look at pay first." | "I don’t know yet" | "Pay not stated" |
| `closes` | date, or "No closing date" | "When do applications close?" | "A date tells seekers how soon to apply." | "I don’t know yet" | "Closing date not stated" |
| `sof` | choice, Yes or No | "Must the person you hire agree with a statement of faith?" | "Many churches and schools ask this of staff, and seekers want to know before they apply. If you are not sure, leave it and ask your pastor or elders." | "I don’t know" | "Statement of faith: not mentioned in the listing" |

**What a real build needs so the lists stay easy to change**

- The lists come from the server, per form, so wording can change without a release. The
  shape above is plain data and can be sent as it is.
- Answers are stored by question id beside the role or application, not as fixed columns,
  for any question beyond the core facts (pay, closing date, statement of faith stay
  columns because browsing filters on them).
- Each `kind` is one small component on web and one on mobile. A new kind is the only
  change that needs code.
- The validation rule travels with the question (`mayLeave`, accepted file types), and the
  server applies the same rule.
- Every question shown and every "I don’t know yet" pressed is an analytics event carrying
  the question id, so the owner can see which questions people pass.

The statement an organization confirms is not a question in these lists. It is one object,
`STATEMENT` in `js-data.js` (`text`, `confirm`, `note`), shown above the Publish button the
first time an organization publishes.

## 5. Build cost, and why this might be wrong

**Cost: L overall; M without "fill in from a link".**

| Part | Size | Why |
|---|---|---|
| Places: areas, towns, which area a town belongs to, roles geocoded to towns | M | Server side. Everything on the browse screen depends on it |
| Browse: list, bands, Where box, filters, address and Back | M | The web app already has a router and Leaflet. The list model and the address-in-history work are new |
| Map: marks by zoom level, joined marks, name placement, focus | M | Name placement and joining are the fiddly part (`place()` and `merged()` in `js-map.js`) and will need care on real data |
| Role panel beside the map, its pin and name, the least shift that shows a hidden pin | S | `showPin()` in `js-map.js` is fifteen lines |
| Apply: sign-in (exists), note, résumé upload and storage, email to the employer | M | File storage and virus scanning are the work |
| Roles you applied for | S | |
| Post: blank form, questions, save as you go | S to M | |
| Post: fill in from a link | **L** | Reading arbitrary job pages and PDFs reliably is the largest unknown in the whole design. The prototype always returns the same listing |
| The statement, confirmed once per organization | S | One stored fact per organization (who ticked it and when); the wording served from one place |
| Applications inbox and résumé on the page | M | PDF shows in the browser; Word files need converting or are downloaded |
| Phone app (Flutter) for the same | M to L | Not designed here beyond the phone web frames |

**Why this might be wrong.** The design spends 62% of a desktop screen on a map whose job is
to narrow a list that, today, holds 41 roles in the region and 18 in its busiest area. At
that size a seeker can read the whole list faster than they can learn that the map is a
control: nothing on the map says "press me to narrow the list" except that it works. If
most people never press it, the right side is a picture, the list they came for is held to
544px, and D’s plain list with a role beside it would have served them better. The map
earns its place only when there are several hundred roles, or if a walkthrough shows first-
time users pressing an area unprompted. That is the first thing to test.

## 6. Passes log

- **Pass 0.** Read the brief, both logs, both notes, D's code in full and E's map and
  heading styles, the exemplar frames. Wrote this plan and reviewed it against the brief.
- **Pass 1: build, first shoot, first review.** Found and fixed:
  - Roles above the fold were short of D (9, 8, 7). Tightened the header to 48px and the
    row padding; now 10, 9, 7.
  - After Back, the role just read lost its mark. Back now keeps it marked.
  - The probe said the selected row was out of view when it was in view: the check
    subtracted a sticky band that was not stuck. Fixed the check.
  - Phone maps were piles of overlapping counts with ambiguous taps. Added joined marks.
  - Pressing a town re-fitted the map and undid the user's zoom. The map now re-fits only
    when the area changes, and pans only if the town is covered. (Superseded in pass 4:
    a press no longer fits or pans at all.)
  - The filter panel was ragged ("Housing offered" wrapped). Widened to 724px.
  - A place with no matching roles drew a blank map. It now draws the left-out roles in
    outline with a one-line key.
  - On a phone the outline key hid behind the role card. They now stack.
  - "Sign" and "affirm" were both used for one act. It is "affirm" everywhere.
  - A filtered list read band, row, band, row. Short filtered lists are now flat.
  - **Real `mailto:` links opened compose windows in the owner's Mail app** (four test
    presses). Removed; email is simulated on the page (see the top of this file).
- **Pass 2: phone and narrow, every flow.** Found and fixed:
  - On a phone the hand-off sat below the whole statement. Added "Not you? Send this step
    to them" under the sentence that says who should affirm; it jumps to the hand-off.
  - The phone header's "Post a role" button nearly touched the Where box. Added 4px; the
    row counts did not change.
  - At 360 the selected role's name on the map was cut off by the right edge. A name cut
    by the edge now counts as worse than one touching a neighbour.
  - The outline key's circle sat alone on a line at 360. It now sits beside its sentence.
  - "Email it" pushed "Print" down when it opened. "Email it" is now the last item, so
    nothing moves.
  - The phone's applied list marked a row as current with nothing open beside it. Removed.
  - The full-page role shot was photographing the list (wrong address in the batch).
    Fixed, and added a full-page list shot.
- **Pass 3: final shots.** Found and fixed:
  - On a phone, "Washington and 2 more" sat against the neighbouring count and read as
    its name. A name may no longer hug another place's count; it moves or is left off.
  - A joined mark showed a bare "+1" for a role outside the filters. It now says "1 more
    outside your filters".
  - "No roles, of 3 in Virginia, DC and Maryland" read badly. Now "No roles here, but 3 in
    Virginia, DC and Maryland".
  - Reshot everything: 292 shots, every one newer than the last code change (checked by
    file time).
- **Pass 4: the owner's steer after round 3** (his words and the three rulings are in
  section 1). Changed in place, nothing rearranged:
  - Focused list: `listHTML` in `js-app.js` stops after the place's rows when a place is
    focused. Gone from it: "Nearest other places", the Remote group, the "Hiring?" footer.
    The no-results screen keeps "Nearest places with matching roles". The near-a-role list
    keeps "Also near here, outside your filters", because that press asks for what is near.
  - Map: `renderMap` fits only when `fitPending` is set (first show, Where-box search,
    "Map and N roles nearby", phone and desktop layout change, Back across a search). A
    press sets the place and redraws the marks where they are. Removed: the zoom to towns
    on an area press, the zoom into a joined mark, the pan to a focused town, the pan to a
    selected role's pin, and the hiding of marks under the pill, the note and the card
    (hiding changed the set of marks on a press). Which marks join and where names sit no
    longer depend on what is focused, so a press cannot reshuffle them.
  - A pressed area mark now shows the selected state (it never did, because the map used
    to leave the area level at once). A pressed joined mark narrows to its towns as one
    place (`whereTowns` in `js-data.js`, address `at=towns:<key>,<key>`).
  - "+" and "−" zoom toward the selected role's pin, else toward the focused place, when
    it is on screen; otherwise toward the centre.
  - Employer grouping removed: `grouped()` and the `.js-group` and `.js-row--sub` styles
    are gone; every role is a `.js-row`.
  - Probe: `mapCentre`, `markKeys`, `markSpots` (each mark's screen position),
    `focusMarks`, `listBands`, `listRows`, `listFoot`, `employerGroups`. `mapCentre` is the
    point drawn at the middle of the map. Leaflet's own `getCenter()` returns the centre
    last asked for until the next redraw and then the drawn one, a sub-pixel difference
    that looked like movement in the first run.
  - Reshot everything: 308 shots. The map held on every press on all three frames
    (section 7). Rows above the fold on arrival unchanged at 10, 9, 7.

- **Pass 5: the owner's second steer, done** (his words and the rulings are in section 1).
  Changed in place:
  - A. Desktop: an open role is a 432px panel between the list and the map
    (`.js[data-kind='role'] .js-sheet`, `--rolew`). The map keeps 463px, does not zoom or
    refit when a role opens, and marks the role with its own pin and name at every zoom,
    also when the filters leave the role out. `showPin()` in `js-map.js` shifts the map by
    the least that brings a hidden pin clear of the panel and the edges (`revealPin` in
    `js-app.js`, set only by opening a role). Marks under the panel carry no name, so no
    name is cut by its edge. The small map in the role page and `SJMap.locator` are gone.
    Phone: the role keeps one row, "Show on the map" or "Map of N roles near here".
  - B. Posting: steps are `start`, `check`, `sign` (titled "Publish the role": sign in, the
    statement with one tick, Publish) and `published`. Removed: the hand-off, "Waiting to
    be affirmed", review, "Sent for review", "In review", the elder's address. Publishing
    changes this page's listings, so "See the role" opens the role as seekers see it and a
    new role appears in the list (41 becomes 42 in `s-post-second`). "Roles you posted"
    shows each role as "Live, N applications". A second role has no statement step.
  - C. Phone posting: the check screen opens with "3 things your listing did not say",
    each a link to its question, above the role; the action is a bar fixed to the bottom
    edge (hidden while a field has the keyboard, so it never covers the field being
    edited); the paste box is the first thing on the start screen.
  - D. The nearby count is counted with the filters on, so "Map of 2 roles near here" leads
    to a map that says "2 roles". "Email it" swaps the menu's items for the message, in
    place, with the text visible before "Copy message"; the menu scrolls itself into view.
    Sign-in notes say what Google or Apple gives and that there is nothing more to set up.
  - E. The statement is `SJ.STATEMENT`, the wording from `STATEMENT.md` (section 1). "Affirm"
    and "creed" are gone from the copy: the tick is "I confirm, on behalf of our
    organization, that this is what we believe."
  - Two additions from the coordinator before closing: the pay-law sentence and `PAY_LAW`
    removed; `replyEmail` added to `APPLY_QUESTIONS` (section 4). "Applying as Sam Carter."
    no longer repeats the address, since the field below shows it.
  - Found in review and fixed: on desktop the send menu was wider than the role panel and
    scrolling it into view pushed the panel sideways (the menu now opens inside the panel,
    and the panel cannot scroll sideways); names were cut by the panel's edge; the note
    under the phone's list of open questions had no left margin.
  - Probe: `rolePanelWidth`, `mapWidthInView`, `pinInView`, `pinUncovered` (the pin's
    centre is inside the visible map and the topmost thing there is the pin), `pinLabel`,
    `sendInView`.
  - Removed scenarios: `post-affirm`, `post-sent`, `post-handoff`. Removed shots (36 files):
    `s-post-affirm`, `s-post-affirm-address`, `s-post-affirm-end`, `s-post-sent`,
    `s-post-sent-address`, `s-post-handoff`, `s-post-handoff-address`,
    `s-post-handoff-sign`, `s-flow-posted-review`, `s-flow-posted-waiting` (all frames),
    `s-post-handoff-jump` (phone, narrow), and on desktop only `s-role-where-address`,
    `s-role-where-back`, `s-role-where-hidden`, `s-role-where-zoom` (the "near here" press
    no longer exists on desktop; `s-role-where--desktop` is that screen by address).
  - Reshot everything after the last change to browsing, the role and posting (317 shots),
    then the apply form and the post check screens again after the two additions (57 shots,
    which also retook `s-focus-town-pill--narrow` after a timeout). `report.jsonl` was
    reduced to the newest line per shot.

**Known remaining defects**

1. At 360 wide, in "near this role", the selected role's name can cover one neighbouring
   outlined count (`s-role-where--narrow`).
2. On a phone the map can leave a place's name off for want of room and show the count
   alone (the 3 for the Shenandoah Valley in `s-focus-area--phone`, the 6 for Washington
   and two neighbours in `s-focus-zoomed-joined--phone`).
3. After Back to a town's card on the phone map, the card scrolls to the role just read
   and the row above it is cut by the card's heading (`s-back-map--phone`).
4. "Christian schools, K–6" returns a K–12 school's other teaching roles (owner call 10).
5. On a phone, at the zoom where Alexandria and Arlington are one mark, pressing it gives
   both towns' roles; one town alone needs a zoom first (owner call 3).
6. "Print" changes its label to "Print window opened" and, in a driven browser, opens
   nothing; with a person it opens the browser's print window. Not photographed.
7. The résumé "viewer" shows three lines of fixture text, not a real document.
8. Keyboard: every control is a real button or link with a visible focus ring, but the
   order through the map's marks was not walked.
9. With a role open on desktop at the region zoom, its pin stands on its area's count: the
   Alexandria pin hides the Washington, DC area's "18" (`s-role-open-list--desktop`), and
   the pin's name box can hide a neighbour's name (Baltimore area in
   `s-role-open-mark--desktop`). The list's band still says 18.
10. A role far from the map's view moves the map a long way to show its pin: a role in
    Florida opened from the region (`s-role--desktop`). That is the exception applied; the
    person's place on the map is lost until they go back.
11. On desktop, roles near an open role that the filters leave out are not called out; the
    "near here" list with "outside your filters" is reached from a role only on a phone.
12. Below about 1100px wide the map beside an open role is narrow (234px at 1024).
13. On a phone the Publish bar is hidden while a field has the keyboard. It returns when
    the keyboard goes; the journeys blur the field to stand for that.
14. A blank role can be published with no title or town (owner call 21).
15. The pasted link always returns the same listing, so the second-role journey starts
    blank, with the organization's name, town, tradition and "about" carried over.
16. In shots the email message shows a long `file://` address; served over http it is the
    page's address.
17. Because a press may not move the map: on a phone, a town pressed in the bottom third of
    the map is covered by its own card, and marks under the card show at its edges
    (`s-focus-town--phone`, bottom left).
18. After "All of …" from a zoomed-in map, the list is the whole region while the map still
    shows the Washington area. That is the ruling applied; it may read as a mismatch
    (`s-focus-clear--desktop`).
19. A link straight to a focused place (`?s=focus-area`) opens with the map fitted to that
    place, while pressing the same place leaves the map on the region. Both follow the
    rule (first show fits); the two pictures differ.

## 7. Measurements

All from `shots/report.jsonl`, final shoot (pass 5).

**Roles fully above the fold on the first screen** (`--count '#js-listwrap .js-row'`,
`s-browse-list`):

| Frame | `s/` | D | E |
|---|---|---|---|
| desktop 1440×900 | **10** | 10 | 7 |
| phone 390×844 | **9** | 9 | 6 |
| narrow 360×740 | **7** | 7 | 4 |

Unchanged by pass 4 and by pass 5: 10, 9, 7.

With the DC area focused (`s-focus-area--desktop`, `s-focus-area-list--phone` and
`--narrow`): 10, 9, 7 of 18 rows. Alexandria focused: 3 of 3 on every frame, nothing
after them.

**Probe totals, 317 shots** (desktop 99, phone 109, narrow 109): pages wider than the
screen 0; elements off the right edge 0; tap targets under 44px 0; text spilling its box 0;
text cut with an ellipsis 0; console errors 0; failed requests 0; employer groups 0.

**A role open on desktop: the map stays, and shows the role** (pass 5). Every desktop shot
with a role open (27) reports role panel 432px, map in view 463px, the pin in view and
uncovered, and the open row marked and in view. The two exceptions are by nature:
`s-role-remote` has no place and so no pin, and in the applied list the left column is not
the browse list. The table is the five journeys made for this, each by real presses from
`s-map-start` (centre 37.93896, −77.59165, zoom 7.5).

| Shot | How the role was opened | Map centre and zoom, before to after | Pin in view, uncovered | Pin's name |
|---|---|---|---|---|
| `s-role-open-list` | a row in the region's list | same | yes, yes | Alexandria, VA / Christ the King Anglican Church / and 2 more roles here |
| `s-role-open-mark` | the DC area's mark on the map, then a row in the narrowed list | same | yes, yes | Germantown, MD / St. Nicholas Episcopal Church |
| `s-role-open-pin` | a role opened and closed, then its pin pressed on the map | same | yes, yes | Alexandria, VA … |
| `s-role-open-shift` | a row whose pin lay under the role panel (Staunton) | longitude only, −77.59165 to −79.29296; latitude and zoom the same | yes, yes | Staunton, VA / First Baptist Church of Staunton |
| `s-role-open-zoomed` | "+" twice (zoom 9.5, Alexandria above the top edge), then a row; before is `s-role-open-zoomed-before` | latitude only, 37.94202 to 38.25228; longitude and zoom the same | yes, yes | Alexandria, VA … |

**Presses to post a role from a pasted link** (`post-fewest`, counted by `make-shots.js`
from the journey itself; typing the link is not a press): **6 on desktop, 6 on a phone**.
Post a role, Fill in from this link, Continue, Continue with Google, the tick, Publish the
role. Answering the three open questions adds one press each (9). A second role from the
same organization has no statement step: Post another role, Start blank, type, Publish
the role (`s-post-second-check`, `s-post-second`, `s-flow-posted-two`; the journey signs
in first, from "Roles you posted", as a returning employer would).

**Send to someone, on a phone.** After "Email it" the probe reports the menu, with the
message in it, wholly inside the screen (`sendInView` true on all three frames; on desktop,
wholly inside the role panel). No scripted scrolling in those journeys.

**The map does not move on a press.** Each row compares `window.__probe()` in a shot taken
before the press with the shot taken after it. "Same" means `mapCentre`, `mapZoom`,
`markKeys` and `markSpots` (every mark's position on screen) are identical. Phone and
narrow reported the same centre and zoom.

| Press | Before, after | desktop: centre, zoom, marks | phone and narrow: centre, zoom, marks | What changed |
|---|---|---|---|---|
| Area mark (DC area) | `s-map-start`, `s-focus-area` | 37.93896, −77.59165, 7.5, 11: same | 37.63813, −77.51785, 6.5, 11: same | place region to `dc-metro`, 41 to 18 roles, `place:dc-metro` selected |
| Town mark (Alexandria), after zooming with "+" | `s-focus-zoomed`, `s-focus-town` | 38.66593, −77.17507, 9.5, 16: same | 38.74929, −77.09641, 9.5, 13 (narrow 11): same | place `dc-metro` to `town:alexandria-va`, 18 to 3, `town:alexandria-va` selected |
| Area band in the list (phone: Map, List, band, Map) | `s-map-start`, `s-focus-area-band` (phone `s-focus-area-band-map`) | 37.93896, −77.59165, 7.5, 11: same | 37.63813, −77.51785, 6.5, 11: same | 41 to 18, `place:dc-metro` selected |
| "All of Virginia, DC and Maryland" | `s-focus-area`, `s-focus-area-pill` | 7.5: same | 6.5: same | 18 to 41, nothing selected |
| "All of the Washington, DC area" | `s-focus-town`, `s-focus-town-pill` | 9.5: same | 9.5: same | 3 to 18, nothing selected |
| Joined mark (Alexandria and Arlington) | `s-focus-zoomed-joined`, `s-focus-cluster` | n/a (they stand apart on desktop) | 38.59159, −77.15662, 8.5, 17 (narrow 13): same | 18 to 4, `cluster:alexandria-va` selected |

The zoom between the area press and the town press is the person's own: two presses of "+"
on desktop (7.5 to 9.5), three on a phone (6.5 to 9.5).

**Real-press tests.** Each journey starts at `index.html?s=browse-list` and is driven by
`click:` (desktop) or `tap:` (phone, narrow) and `back:`. "Held" means `window.__probe()`
reported the stated values after the last press.

| Journey | Presses | What the probe reported | desktop | phone | narrow |
|---|---|---|---|---|---|
| `selected-list` | scroll to a role deep in the list, press it (phone: then back to the list) | that role selected, its row marked and in view, list scrolled 1544 / 1616 / 1792 | held | held | held |
| `selected-map` | then show the map (phone: the Map switch) | map shown, the role's pin in view, the phone card names the role | held | held | held |
| `selected-list-return` | Map, then List | row still marked and in view at the same scroll | n/a | held | held |
| `focus-area` | press the DC area on the map | place `dc-metro`, 18 roles, the mark selected, map unmoved at area level | held | held | held |
| `focus-zoomed` | then "+" twice (phone: three times) | zoom 9.5, town marks, DC area still the place | held | held | held |
| `focus-town` | then press Alexandria | place `town:alexandria-va`, 3 roles, the mark selected, map unmoved | held | held | held |
| `focus-cluster` | DC area, "+" twice, press the joined mark | place `towns:alexandria-va,arlington-va`, 4 roles, map unmoved | n/a | held | held |
| `focus-clear` | then the two ways out ("of 18 in…" and "All of…" on desktop; "All of…" twice on phone) | place `va-dc-md`, 41 roles, map still at zoom 9.5 | held | held | held |
| `focus-back` | area, zoom, town, Back, Back | place `va-dc-md`, 41 roles, history depth 0, map still at zoom 9.5 | held | held | held |
| `role-where` | filter Youth, open a role, press "Map of 2 roles near here" | place "near Arlington", 2 matching (the number the row promised), the pin in view, 16 left-out roles listed and 7 / 6 outlined marks drawn, filter kept | n/a (by address only) | held | held |
| `role-where-zoom` | then zoom in twice | pin still in view at zoom 10.5 / 10 | n/a | held | held |
| `role-where-back` | then Back | the same role open again, filter kept | n/a | held | held |
| `back` | filter Full-time, scroll, open a role, Back | no role open; place, filter and view kept; scroll 1103 / 1173 / 1289 before and after; the role's row marked and in view | held | held | held |
| `back-focus` | focus DC, open a role, Back | DC still focused, scroll kept (565), row marked, pin in view | held | n/a | n/a |
| `back-map` | map, DC, zoom, Alexandria, open a role from the card, Back | map view at zoom 9.5, Alexandria still focused, the card names the role | n/a | held | held |
| `filters-interim-pastor` | Filters, Interim pastor, Show | 2 roles here (3 with elsewhere), all pastors | held | held | held |
| `filters-schools-list` | Filters, Christian schools, Show | 4 roles here | held | held | held |
| `where-remote-picked` | type "remote" in Where, Enter | list scrolled to the Remote group | held | held | held |
| `apply-signin`, `apply-form`, `apply-sent` | open a role, Apply, sign in, type a note (the reply address is already filled in), attach a file, Send | screen `apply`, steps `signin`, `form`, `sent` | held | held | held |
| `flow-applied-list`, `flow-role-applied` | then "See the roles you applied for"; or back to the role | the list with the role; the role with "You applied on" | held | held | held |
| `send-copy`, `send-menu`, `send-email`, `send-email-copied` | Send to someone, then each item | role still open, no navigation, no failed request, `sendInView` true; the changed label and the message are in the shots | held | held | held |
| `post-import`, `post-answered`, `post-signin`, `post-statement`, `post-publish`, `post-published` | Post, paste a link, answer three questions, Continue, sign in, tick, Publish the role | steps `check`, `check`, `sign`, `sign`, `sign`, `published` | held | held | held |
| `flow-published-role`, `flow-posted` | then "See the role"; or "Roles you posted" | the role open as seekers see it (desktop: beside the map, pin in view); the posted list with it live | held | held | held |
| `post-unknown-check`, `post-unknown` | the same with "I don't know yet" three times | step `published`; the page lists what seekers will see instead | held | held | held |
| `post-fewest` | paste a link and go straight through | step `published` after 6 presses | held | held | held |
| `post-second-check`, `post-second`, `flow-posted-two` | Roles you posted, sign in, Post another role, Start blank, type a title and a summary, Publish the role | no statement step; step `published`; roles in the region 41 to 42; two live roles in the posted list | held | held | held |
| `post-back` | from the publish step, Back | step `check` with the answers kept | held | held | held |
| `inbox-resume`, `inbox-reply` | Roles you posted, sign in, Open résumé; Reply by email | screen `posted`, no navigation, no failed request; the viewer and the address block are in the shots (the probe has no field for them) | held | held | held |

The file is attached by script (`DataTransfer`), because the picker is the browser's own.
No batch presses "Print".

**Stress cases photographed**

| Case | Shot |
|---|---|
| 77-character title | `s-role--desktop`, `--phone`, `--narrow`; in the list, `s-browse-list-full--phone` |
| 60-character employer name | `s-role-long-employer--*`; in the list, second row of `s-browse-list--*` |
| No pay | `s-role-nopay--*` |
| Three roles sharing a town | `s-focus-town--*`, `s-back-map--phone` |
| An area with eighteen roles beside areas with one | `s-browse-list--desktop`, `s-browse-map--phone`, `s-browse-list-full--phone` |

## 8. Fixtures and synthetic deltas

**Real data, unchanged:** the 55 roles, places and institutions in `../data.js`. 41 are in
Virginia, DC and Maryland, 12 elsewhere in the United States, 2 remote.

**Invented for the prototype** (all in `js-data.js`, under "Fixtures"):

- The seeker Sam Carter (`sam.carter@example.com`), his note and `Sam-Carter-resume.pdf`.
- An earlier application of his (November 14), so "Roles you applied for" by address is a
  list of more than one.
- The employer Ruth Calloway (`ruth.calloway@example.org`) of Christian Fellowship Church.
- Three applications to the Executive Pastor role (Daniel Okafor, Rachel Lindqvist, Marcus
  Hale), their notes and three lines of résumé each.
- "Today" is fixed at November 20, 2026.
- "Worship Leader", the second role typed in by the `post-second` journey.

**The statement.** `STATEMENT` in `js-data.js` holds the two sentences an organization
confirms, the tick-box label and the quiet line beneath. The wording came from research
recorded in the workshop's `STATEMENT.md` and is the lead's choice under the owner's
delegation. It replaced the Nicene Creed, which stood in until pass 5. To change it, edit
that one object.

**Simulated** (nothing leaves the page except map tiles):

- Sign-in with Google or Apple: pressing either signs in the fixture person.
- "Fill in from this link": any link returns the same real listing
  (`christian-fellowship-ashburn-executive-pastor`), and the three questions are asked
  because that listing states none of them. The site named ("Filled in from
  justchurchjobs.com") is that listing's real source.
- Sending an application.
- Publishing a role: the page changes its own copy of the listings (an imported role takes
  the answers given; a blank role with a known town is added), so the role can be opened
  and found in the list. A reload puts everything back.
- A returning employer: signing in from "Roles you posted" finds one live role with three
  applications and the statement already confirmed.
- All email ("Email it", "Reply by email"): laid out on the page with a Copy action. A
  real build would open the person's mail app, or send from the server.
- "Open résumé": fixture text on a page-shaped sheet.
- "Copy link" and the Copy actions write to the clipboard where the browser allows and
  always change their label.
- Nothing is saved: a reload returns to the address's scenario.

## 9. Traps for the next agent

- Inherited from `d/NOTES.md` section 8 and `e/NOTES.md` section 8; both still apply.
- **Never put a real `mailto:`, `tel:` or `sms:` in a prototype the instruments will
  press.** Headless Chrome hands them to the operating system and opens real drafts on the
  owner's machine. `d/` and `e/` still contain them: do not run email presses there.
- **The probe counts Leaflet's zoom buttons and every map mark as tap targets.** Only the
  attribution link is exempt. Zoom buttons are forced to 44px and each mark has a 44px
  invisible button (`.js-mk__hit`) around a 28px disc.
- **A mark's `data-key` depends on the zoom.** Below 7.75 the marks are areas
  (`place:<id>`); above it towns (`town:<key>`), joined where they crowd
  (`cluster:<seed town>`). On a phone `town:alexandria-va` stands alone only from zoom 9.5.
  A journey that presses a town must zoom first with `.leaflet-control-zoom-in` (see
  `zoomed` and `town` in `make-shots.js`); a press never zooms for it.
- **Joined marks and name placement run on every map move** (`merged()`, `place()` in
  `js-map.js`) and must not depend on what is focused or filtered out, or a press
  reshuffles the marks and the "map did not move" check fails on `markKeys` or `markSpots`.
  Only a selected role's pin stands apart. A name is left off (`is-bare`) when no side is
  clear; do not "fix" a missing name by lowering the threshold, it comes back as a name on
  the wrong mark.
- **Measure the map with `SJMap.centre()`, not Leaflet's `getCenter()`**, which reports the
  requested centre until the next redraw and differs from the drawn one by under a pixel.
- **"In view" must allow for the sticky band**, but only when a band is actually stuck at
  the top of the list (`listClip()`), or the probe reports false negatives.
- **Do not fit or pan the map on a press.** The owner ruled it out (section 1). The map
  fits only when `fitPending` is set in `js-app.js`; `commit('push', { refit: true })` is
  for a Where-box search and the phone's "Show on the map" and nothing else. The single
  exception is `revealPin`: set by opening a role (and by Back or a link into an open
  role), read once by `renderMap`, and honoured only on desktop where the role panel is
  beside the map. `showPin()` pans by the least that clears the pin and never zooms. Do not
  set `revealPin` anywhere else.
- **The role panel covers the left 432px of the map's box.** The map is not resized when a
  role opens (resizing would redraw it); the panel lies over it and `cover.left` tells
  `js-map.js` how much is hidden. Anything placed on the map (names, the pill, the note)
  must respect `cover.left`, and `mapWidthInView` in the probe is the box less the panel.
- **The open role's pin is its own mark at every zoom.** At the area level it is an extra
  item keyed `town:<key>` with `is-pinned`; places are never pinned. A journey that presses
  the pin uses `.js-mk.is-pinned .js-mk__hit`.
- **The "near here" press exists on phones only.** `role-where`, `-zoom`, `-hidden` and
  `-back` are phone and narrow journeys; desktop has `s-role-where` by address. Do not add
  the desktop journeys back: the control they press is not drawn there.
- **`make-shots.js` writes fewer batch files than it once did.** A batch file left from an
  older run (`shots-press-desktop-4.json`) photographs scenarios that no longer exist;
  delete stale ones by literal path.
- **Phone order is done with `display: contents`** on the left column for the posting
  `start` and `check` steps (paste box first; the open questions, then the role). Adding a
  wrapper inside `.js-left` breaks it.
- **The phone's Publish bar is hidden while a field has focus** (`:has(:focus)`), so it
  cannot cover the field being edited. A journey that types and then presses the bar must
  blur first (`eval:document.activeElement.blur()`), or the tap finds nothing.
- **History on `file://` works with the hash** (`pushState` with a `#…` address) and
  `back:1` resolves. Scroll is saved into the entry being left, before the push.
- **A scenario name that does not exist falls back to the list silently.** A shot of the
  wrong screen will still say "clean"; look at the picture.
- **Probe shots land in `shots/` and `report.jsonl` like any other.** If you take scratch
  shots, delete them by literal path and reshoot before reporting totals. A partial
  reshoot appends second lines for the same shots; keep the newest line per shot before
  reading totals.
- **Phone and narrow are at the row limit** (9 and 7 above the fold, a few pixels to
  spare). Any height added to the header, the Where box or a row loses a row.
