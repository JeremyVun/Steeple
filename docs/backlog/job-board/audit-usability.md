# Job board: usability and accessibility audit (10 December 2026)

Read-only audit of `src/Steeple.Jobs.Web` against the owner's bar (design §17), Nielsen's
ten heuristics and WCAG 2.2 AA. Both stories were driven by real presses and keys at
390×844 and 1440×900, with checks at 320×568, 720×450 (1440×900 at 200% zoom), 768×1024,
1024×768 and 1920×1080. The dev stack was API 5303, database `steeple-jobs-dev-pg-d` and
Vite on 5177, with the dev seed.

Captures, measurements and the scripts are in `src/Steeple.Jobs.Web/runs/usability-audit/`
(not committed). Each capture `shots/<group>/<nnn>-<frame>-<state>.png` has a JSON beside
it holding the page title, focused element, landmarks, headings, live regions, every
text's rendered contrast, every control's box and boundary contrast, and the accessibility
tree from `page.accessibility.snapshot()`. `shots/<group>/log.txt` holds the Tab walks and
the focus after each screen change. `audit.mjs --group <name>` re-runs any group (`run.sh`
sets the stack).

Already decided elsewhere and not reported: §17.10 (phase 19b, built) and §17.11 (phase 19c,
in progress). §17.11 removes the statement-of-faith link box, the Published screen's printed
address and the phone role head's locator box, and it renames "Seekers". The owner's
rulings stand as given: five steps, town and state as two inputs, the tick on by default,
"Post a role for free", the native Tradition select, "Seekers look at pay first" (now
§17.11's to reword) and the apply sentence "…Nothing else.".

Severity is Nielsen's: 0 none, 1 cosmetic, 2 minor, 3 major, 4 catastrophe.

---

## Ranked findings

### 1. A failed publish is invisible on a phone (severity 3)
- **Where:** Review, 390×844.
- **What a person meets:** they press Publish, the request fails, and nothing on screen
  changes. The sentence "Couldn’t publish the role. Try again in a moment."
  (`p#js-post-problem`) is drawn at y=938, below the bottom edge of the 844-px screen and
  under the pinned Publish bar (top 790). Focus falls to `<body>`. On desktop the same
  sentence sits above Publish and can be seen (y=631).
- **Why it matters:** visibility of system status (H1) and help users recognise and recover
  from errors (H9). The `role="alert"` reaches a screen reader, but a sighted user sees
  nothing happen and presses again or gives up.
- **Captures:** `post-phone/030-phone-publish-500.png`, `post-desktop/030-desktop-publish-500.png`.
- **Fix:** draw the problem line inside the pinned bar, directly above Publish, wherever
  the bar is pinned. Keep focus on Publish.

### 2. "Kind of organization" can drop what is typed, and makes the page jump on a phone (severity 3; confirm on a real phone)
- **Where:** Organization step, phone-width layouts.
- **What a person meets:** they tap the box, the list opens and the page scrolls so the
  label is at the top, and then what they type does not appear. The box keeps focus, but
  no `input` event fires and its value stays empty. "Choose a kind of organization from
  the list." stays under it. This was reproduced in every run of two states:
  - after "Already posted this role? Paste its link" fails to read a link (4 of 4 runs at
    390×844, with a 300 ms and a 2 s pause before typing);
  - at 720×450, which is a 1440×900 desktop at 200% zoom, in a plain first visit.
  Tapping a row still works, and at 390×844, 390×600 and 360×740 on a fresh step typing
  works. Even where typing works, the window jumps on every keystroke: at 390×844, scrollY
  went 233 → 189 → 145 → 13 → 145 over four letters. The cause is `open()` in
  `ui/combo.js` calling `window.scrollBy`, and `draw()` calling
  `active.scrollIntoView({block:'nearest'})`, which scrolls the window as well as the list.
- **Why it matters:** H1 and H5. Lost input on a required field, with an error sentence
  that blames the person.
- **Captures:** `kindprobe-phone/003-phone-after-import.png`, `size-720x450/013-720x450-post-role.png`;
  `kindprobe2/log.txt` has the event traces.
- **Fix:** scroll only the list (`list.scrollTop`), never the window, while the box has
  focus. Do the label-to-top move once, before the list draws. Check the state after a
  failed link read on an iPhone before closing this. The headless touch emulation may
  differ from Safari, but the jump is certain.

### 3. Desktop: the header is the 55th Tab stop (severity 3)
- **Where:** every desktop screen with the list.
- **What a person meets:** a keyboard user reaches "Sign in" at Tab 55 and "Post a role for
  free" at Tab 56, after the wordmark, the Where box, the count link, Filters, 9 area bands
  and 39 rows. `#js-nav` comes after `#js-left` in the DOM. There is no skip link and no
  `<main>`. On desktop the only landmark is `nav#js-nav` (the `<header>` is the phone's and
  is hidden), so a screen reader cannot jump to the content either. An employer by
  keyboard needs 56 presses before posting starts. On a phone the order is right: Sign in
  is stop 2, Post a role stop 3.
- **Why it matters:** WCAG 2.4.3 Focus Order, 2.4.1 Bypass Blocks, 1.3.1. H7 flexibility.
- **Captures:** `keys-desktop/log.txt` ("TAB board from load"), `seek-desktop/001-desktop-arrive.png`.
- **Fix:** put `#js-nav` before `#js-left` in `index.html` and keep its place with the grid,
  or draw the desktop header items in `#js-brand`'s row. Wrap the list, sheet and map
  regions in a `<main>`.

### 4. Filters lets focus escape behind it (severity 3 on a phone, 2 on desktop)
- **Where:** Filters, both sizes.
- **What a person meets:** after "Show 32 roles", Tab goes to the page behind the panel:
  the wordmark, Sign in, Post a role, the Where box, Filters, List and Map. At 390×844 the
  panel covers the whole screen, so each of these stops is invisible (`elementFromPoint`
  finds the panel's own head and chips). Inside the panel, chips 25 to 28 ("Seminaries and
  colleges" through "Christian schools, grades 7 to 12") take focus behind the pinned foot
  (`.js-filters__foot`, `#js-filters-done`) without scrolling into view. The sign-in
  popover and the delete dialog contain focus correctly (`dialogs-*/log.txt`).
- **Why it matters:** WCAG 2.4.11 Focus Not Obscured (Minimum) and 2.4.3; H4 consistency
  with the other two dialogs.
- **Captures:** `keys-phone/log.txt` and `keys-desktop/log.txt` ("TAB inside filters"),
  `seek-phone/007-phone-filters-open.png`.
- **Fix:** treat Filters as the sign-in popover is treated: `aria-modal="true"`, the rest of
  `#js` set `inert` while it is open, and Tab wrapping. Give `.js-filters__body`
  `scroll-padding-bottom` equal to the foot's height.

### 5. Desktop forms: five invisible Tab stops in the hidden map (severity 3)
- **Where:** posting steps at 1440×900.
- **What a person meets:** after the wordmark and the account button, Tab visits
  `div#js-map` (tabindex 0), "Zoom in", "Zoom out" and the "Leaflet" and "OpenStreetMap"
  links. All five are under the form (`elementFromPoint` returns `.js-statement__text`,
  `.js-pane` and `#js-sheet`), so focus disappears for five presses before "Already posted
  this role? Paste its link".
- **Why it matters:** WCAG 2.4.11 and 2.4.3.
- **Captures:** `keys-desktop/log.txt` ("TAB post organization", stops 3 to 7).
- **Fix:** set `inert` on `#js-mapwrap` whenever the sheet covers the map: posting, and any
  account screen that hides it.

### 6. Focus is dropped to the page after most screen changes (severity 2)
- **Where:** both sizes.
- **What a person meets:** focus lands on `<body>` after:
  - Apply opens "Sign in to apply";
  - signing in turns that into the form;
  - "Post a role" opens the first step;
  - a place is chosen in the Where box;
  - a failed publish;
  - a row is pressed in "Roles you posted" on a phone.
  A screen reader announces nothing, and the next Tab starts from the top: 4 Tabs to the
  sign-in field, then 2 to the note. Three places get this right and are the model: a step
  change focuses the step's H1 ("The role"), "Application sent" focuses its H1, and
  opening a role focuses its back link.
- **Why it matters:** WCAG 2.4.3; H1.
- **Captures:** `seek-phone/log.txt`, `seek-desktop/log.txt`, `post-phone/log.txt`, `keys-*/log.txt`.
- **Fix:** focus the new screen's H1 (`tabindex="-1"`, as `#js-sent-title` does). On the
  apply form after sign-in, focus "Your note". That also saves the seeker one press on
  desktop (see the counts).

### 7. An organization website is refused only after Publish, four steps later (severity 2)
- **Where:** Organization step, then Review; both sizes.
- **What a person meets:** "late church dot org" in "Website (optional)" passes Next on
  step 1. Publish is then refused, and the poster is thrown back to step 1 with "Enter a
  web address, such as https://www.example.org." The role step's own link was already
  checked at Next.
- **Why it matters:** H5 error prevention, H9.
- **Captures:** `late-phone/001-phone-publish-bad-website.png`, `post-phone/012-phone-org-bad-website.png`.
- **Fix:** check `website` in `problems(draft, 'organization')` with the same
  `looksLikeLink` test. Better still, accept a bare domain (`calvarychapel.org`) by adding
  `https://` before checking, so the common case needs no correction.

### 8. A résumé that is too large or not a document is refused only after it uploads, and stays chosen (severity 2)
- **Where:** apply form, both sizes.
- **What a person meets:** a 5 MB + 1 byte PDF and a PNG named `.pdf` are both accepted on
  choosing. They are refused only after Send has uploaded them: "That file is over 5 MB.
  Choose a smaller file." and "That file isn’t a PDF or Word document…". That costs 5 MB of
  upload on a phone connection. The refused file then stays in the form ("large.pdf
  Remove"), so fixing it takes Remove, Choose a file and the picker.
- **Why it matters:** H5, H9; fewer presses.
- **Captures:** `seek-phone/017-phone-apply-large-file.png`, `018-phone-apply-large-refused.png`,
  `016-phone-apply-picture-refused.png`.
- **Fix:** on choosing, check `file.size` against 5 MB and the first bytes (`%PDF`, or `PK`
  for .docx, or the OLE header for .doc), and say the sentence under "Résumé" at once. On
  any refusal, empty the choice so "Choose a file" is back in its place.

### 9. The Where box is a plain text box to a screen reader (severity 2)
- **Where:** board, both sizes.
- **What a person meets:** the tree is `textbox "Where"`, followed by plain buttons
  ("Richmond area 3 roles"). ArrowDown moves the highlight (`.is-active`), but nothing
  announces it: there is no `role="combobox"`, `aria-expanded`, `aria-controls`, listbox
  or `aria-activedescendant`. "No matching place. Keep typing a town or state." is not
  announced either. The posting form's own `ui/combo.js` already does all of this.
- **Why it matters:** WCAG 4.1.2, 1.3.1, 4.1.3.
- **Captures:** `seek-desktop/003-desktop-where-typed.json` (tree), `seek-phone/005-phone-where-arrow.png`.
- **Fix:** give the Where box `combo.js`'s markup: combobox, listbox, options and
  `aria-activedescendant`, with the no-match line as a `role="status"`.

### 10. Text fields are drawn at 1.46:1 (severity 2)
- **Where:** every input, textarea and select, both sizes.
- **What a person meets:** the visible edge of every field (`.js-input`, including the
  Tradition select in Filters at 1.46 to 1.56) measures 1.46:1 against the page. The field
  is white on `#fbf7f0` paper, so its fill does not mark it either (about 1.05:1). On a
  bright phone the boxes nearly vanish: Organization name, Role title, Town, the pay boxes,
  Describe the role, the note.
- **Why it matters:** WCAG 1.4.11 Non-text Contrast (3:1).
- **Captures:** any form JSON (`controls[].boundary`), for example
  `post-phone/015-phone-role-step.json` and `seek-phone/012-phone-apply-form.json`.
- **Fix:** a field border token of at least 3:1, for example `#948a7a`, which measures
  3.2:1 on `#fbf7f0` and 3.4:1 on white. Use it for `.js-input` and `.js-where__box`.

### 11. The pay boxes cannot take cents on an iPhone (severity 2)
- **Where:** Pay and dates, phone.
- **What a person meets:** `#js-pay-min` and `#js-pay-max` use `inputmode="numeric"`. iOS
  shows a digits-only pad, with no "." and no ",". The check accepts `17.50` (`figureOf`),
  and the step's own error suggests "60,000", yet neither can be typed.
- **Why it matters:** H5; WCAG 1.3.5 spirit (right keyboard for the purpose).
- **Captures:** `post-phone/020-phone-pay-step.png`; `ui/post.js` lines 439 and 442.
- **Fix:** `inputmode="decimal"`.

### 12. Employment pills are announced as radios but do not act like them (severity 2)
- **Where:** The role step (and "Which organization is hiring?").
- **What a person meets:** each of the 5 pills is `role="radio"` inside a `radiogroup`, yet
  each is its own Tab stop. ArrowRight from "Full-time" does nothing: focus stays and
  nothing is checked. A screen reader user told "radio, 1 of 5" presses arrows and nothing
  happens.
- **Why it matters:** WCAG 4.1.2 (role and behaviour disagree); H4.
- **Captures:** `keys-desktop/log.txt` ("radio ArrowRight", "TAB role step after title").
- **Fix:** a roving tabindex, with the arrow keys moving and checking as native radios do.
  Or make them `aria-pressed` toggle buttons, which is the Filters chips' pattern, and drop
  the radio roles.

### 13. Tabbing out of an open searchable list drops focus to the page (severity 2)
- **Where:** Organization step, "Kind of organization" and "Tradition".
- **What a person meets:** Tab from either box while its list is open lands on `<body>`,
  with no ring and nothing announced. The next Tab moves on.
- **Why it matters:** WCAG 2.4.3, 2.4.7.
- **Captures:** `keys-desktop/log.txt` ("TAB post organization", stops 11 and 13).
- **Fix:** in `combo.js`'s `focusout`, close the list without rebuilding the focused
  region, or let the press reach the next control before `close()` empties the list.

### 14. The step indicator gives a screen reader nothing on desktop (severity 2)
- **Where:** posting, 1440×900.
- **What a person meets:** the tree shows `button "1 Organization"` and nothing else of the
  five steps: no list, no "Steps" landmark and no current step. The H1 says "The role"
  without its place. A phone shows "Step 2 of 5" as text, but the desktop has no step
  position in text at all.
- **Why it matters:** WCAG 1.3.1, 4.1.2; H1.
- **Captures:** `keys-desktop/post-role-tree.json`; `keys-desktop/log.txt` ("step indicator").
- **Fix:** `<nav aria-label="Steps"><ol>` with `aria-current="step"` on the current `li`,
  and the page title naming the step (next finding).

### 15. Page titles do not follow the screen (severity 2)
- **Where:** apply, sent, posting, unlisted role.
- **What a person meets:**
  - Apply and "Application sent" both keep "{Role} at {Org} | Steeple".
  - All five posting steps and Published are "Post a role | Steeple".
  - An unlisted role's address shows "Steeple: ministry roles in Virginia, DC and Maryland"
    above the H1 "This role is no longer listed".
  - A long role's title runs to 300 characters
    (`states-phone/015-phone-long-role.json`).
- **Why it matters:** WCAG 2.4.2 Page Titled; H1 for anyone with several tabs open.
- **Captures:** the `title` field in every JSON; `seek-phone/log.txt`.
- **Fix:** "Apply: {Role} | Steeple", "Application sent | Steeple", "The role, step 2 of 5 |
  Steeple", "Published | Steeple", "Role no longer listed | Steeple".

### 16. Signed out, an edit address on a phone has no heading at all (severity 2)
- **Where:** `/post?edit={id}` signed out, 390×844.
- **What a person meets:** the terms line and the sign-in buttons, with no heading. Nothing
  says what signing in is for. "Post a role" is hidden there (`.is-away`). Desktop shows
  "Edit the role".
- **Why it matters:** H1, H6; WCAG 2.4.6.
- **Captures:** `states-phone/013-phone-signedout--post-edit-.png`, `states-desktop/013-desktop-signedout--post-edit-.png`.
- **Fix:** draw the same heading on the phone, as `/post` does with "Post a role for free".

### 17. Two required questions a computer could answer (severity 1)
- **Where:** posting, both sizes.
- **What a person meets:** "Kind of organization" takes 2 presses for every new organization,
  although most names state it ("…Church", "…Chapel", "…Parish", "…Fellowship", "…School",
  "…Academy", "…Seminary", "…College"). State takes 2 presses on every role, although almost
  every role is in the board's own region and a second role is almost always in the last
  one's state.
- **Why it matters:** fewer inputs, H7. The role step already does this for kind of role
  ("Listed under Worship and music. Change").
- **Captures:** `post-phone/008-phone-kind-open.png`, `post-phone/015-phone-role-step.png`.
- **Fix:** guess the kind of organization from the name, as `guessRoleType` guesses from the
  title, and show "Listed as a church. Change". Pre-select State from the organization's
  last role, or else from the board's place when it is one state. Both stay two inputs
  (§17.7) and both stay changeable. This saves 4 of 17 presses (see the counts).

### 18. "Sign in" is offered twice on screens that are the sign-in (severity 1)
- **Where:** `/post`, `/applied`, `/posted` and `/role/…/apply`, signed out, both sizes.
- **What a person meets:** the page is the sign-in panel, and the header still shows "Sign
  in". Pressing it opens a second copy of the panel in a popover.
- **Why it matters:** H8, H4.
- **Captures:** `post-phone/001-phone-post-signedout.png`, `post-desktop/001-desktop-post-signedout.png`,
  `seek-phone/011-phone-apply-signedout.png`.
- **Fix:** while a sign-in panel is on screen, draw the header's "Sign in" `.is-away`, as
  "Post a role" is drawn on the post screen. It keeps its room, so ruling 6's coordinates
  hold.

### 19. Closing a role says so twice (severity 1)
- **Where:** "Roles you posted", a role just closed or reopened, both sizes.
- **What a person meets:** the status line changes to "Closed on December 10, 2026. It is
  off the board until you reopen it. 1 application.", and a green box under it repeats
  "The role is closed and off the board." Reopening does the same: "Live on Steeple. 1
  application." and then "The role is back on the board."
- **Why it matters:** H8.
- **Captures:** `post-phone/037-phone-closed.png`, `post-phone/038-phone-reopen-question.png`,
  `post-desktop/037-desktop-closed.png`.
- **Fix:** drop the green box. The status line already changed. Make it `role="status"` and
  move focus to it so the change is announced.

### 20. The pay fact repeats its own figures (severity 1)
- **Where:** role page, both sizes, and the server-rendered page.
- **What a person meets:** "$52,000 to $60,000 a year" is followed by the quoted line
  "“$52,000 to $60,000, depending on experience”".
- **Why it matters:** H8, less is more.
- **Captures:** `seek-phone/009-phone-role-open.png`, `seek-desktop/008-desktop-role-open.png`.
- **Fix:** print the employer's pay wording only when it says more than the figures. Show
  only what it adds ("Depending on experience"), unquoted. Change `RoleDocumentRenderer`
  with it.

### 21. A sentence on the map explains what the map leaves out (severity 1)
- **Where:** board and open role, desktop.
- **What a person meets:** "2 remote roles are not on the map. See them in the list" sits
  at the map's foot on every desktop view, including beside an open role.
- **Why it matters:** the brief says to fix the thing rather than explain it; H8.
- **Captures:** `seek-desktop/001-desktop-arrive.png`, `seek-desktop/008-desktop-role-open.png`.
- **Fix:** a mark at the map's edge, "Remote 2", drawn like the other counts, that does what
  "See them in the list" does. Then remove the sentence.

### 22. Hints in the boxes are under 4.5:1 (severity 1)
- **Where:** every `.js-input` placeholder and the Where box.
- **What a person meets:** `#6b6253` at opacity 0.8 measures 3.83:1 on white. The Where box
  uses 0.75, about 3.4:1. The Where box's hint "Town, state, seminary or college" is the
  only statement of what that box takes, and "Church, school, mission board" is the only
  hint of the kinds before the list opens.
- **Why it matters:** WCAG 1.4.3 for text that conveys what to enter.
- **Captures:** `late-phone/log.txt`; `seek-phone/002-phone-where-open.png`.
- **Fix:** opacity 1. `--ink-faint` on white is 5.9:1.

### 23. A long organization name becomes a four-line back link (severity 1)
- **Where:** "Roles you posted", one role, phone.
- **What a person meets:** the back link above the role title is the organization's full
  name in bold 14 px, over four lines (`states-phone/022-phone-owner-posted-long-role.png`).
  It pushes the role and its applications down by about 70 px.
- **Why it matters:** H8.
- **Fix:** one line with an ellipsis, with the full name in the accessible name. §17.11's
  "back link says where it goes" may already reword it; keep it to one line either way.

### 24. A seeker cannot see what they sent once the role has closed (severity 1)
- **Where:** "Roles you applied for", both sizes.
- **What a person meets:** a closed role's row reads "…Falls Church, VA. No longer listed."
  and cannot be pressed. The note and the file name ("You applied on…") are shown only on
  the role page, which has gone.
- **Why it matters:** H6. The record of what was sent disappears just when the seeker might
  be asked about it.
- **Captures:** `states-phone/018-phone-applied-closed-list.png`, `states-desktop/018-desktop-applied-closed-list.png`.
- **Fix:** let the row open the application's own copy: title, employer, "You applied on
  {day}", the note and the file name, and nothing else. Apply suite `unlisted` asserts that
  the row is not a link, so this is a design change for the owner to accept or refuse.

---

## Part 1. Nielsen's ten heuristics

| # | Heuristic | Where the site breaks it | Size | Capture | Sev |
|---|---|---|---|---|---|
| 1 | Visibility of system status | Publish failure under the fold, focus to body (finding 1) | phone | `post-phone/030-phone-publish-500.png` | 3 |
| 1 | | Kind box: typing produces nothing; page jumps per keystroke (2) | phone, 200% | `kindprobe-phone/003-phone-after-import.png` | 3 |
| 1 | | No step position on desktop for assistive technology; titles static (14, 15) | desktop | `keys-desktop/post-role-tree.json` | 2 |
| 1 | | "Loading roles" is text only, but it shows within 1.5 s and the header and Where box stay. Holds | both | `states-phone/006-phone-board-loading.png` | 0 |
| 2 | Match with the real world | Pay fact quotes its own figures (20) | both | `seek-phone/009-phone-role-open.png` | 1 |
| 2 | | "That reads “$25 a year”. Check the pay period or the amount." speaks plainly. Holds | both | `post-phone/023-phone-pay-25-a-year.png` | 0 |
| 3 | User control and freedom | "Use another email for this application" opens the box, but there is no way back to the account's address except retyping it | both | `seek-phone/020-phone-apply-other-email.png` | 1 |
| 3 | | A refused résumé stays chosen; undoing it takes Remove, then Choose (8) | both | `seek-phone/018-phone-apply-large-refused.png` | 2 |
| 3 | | With no results, Filters' main button becomes a disabled "No roles match". The only way out of the panel is ×, and the filter to undo must be found by trial. Showing the count beside each chip, or keeping the button live as "Show 0 roles", would let the person see which filter empties the list | both | `states-phone/003-phone-no-results-filters.png` | 1 |
| 3 | | Escape and Close on every dialog and menu, with focus returned. Holds | both | `dialogs-*/log.txt` | 0 |
| 4 | Consistency and standards | Radios that ignore arrows (12); Filters not modal while the other two dialogs are (4); Where box unlike the other searchable lists (9) | both | `keys-desktop/log.txt` | 2 |
| 4 | | Two H1s on desktop when a role is open (the board's place and the role's title) | desktop | `states-desktop/007-desktop-role-text-failed.json` | 1 |
| 5 | Error prevention | Website checked only at Publish (7); file size and type only after upload (8); `inputmode="numeric"` blocks cents (11) | both | `late-phone/001-phone-publish-bad-website.png` | 2 |
| 5 | | Pay period is set from employment, so a part-time salary ("26000") meets "That reads “$26,000 an hour”" instead of the period following the figure | both | `post-phone/020-phone-pay-step.png` | 1 |
| 6 | Recognition rather than recall | A closed role hides what the seeker sent (24); placeholder hints at 3.4–3.8:1 (22) | both | `states-phone/018-phone-applied-closed-list.png` | 1 |
| 6 | | Signed-out edit address with no heading (16) | phone | `states-phone/013-phone-signedout--post-edit-.png` | 2 |
| 7 | Flexibility and efficiency | Desktop header after 54 list stops; no skip link (3) | desktop | `keys-desktop/log.txt` | 3 |
| 7 | | Kind of organization and State asked although derivable (17) | both | `post-phone/015-phone-role-step.png` | 1 |
| 7 | | Enter in a one-line posting box goes to the next step; Enter on Send works. Holds | both | `keys-*/log.txt` | 0 |
| 8 | Aesthetic and minimalist design | "Sign in" twice (18); closing said twice (19); map sentence (21); four-line back link (23) | both | see findings | 1 |
| 8 | | Desktop apply and post keep the full board list live beside the form. A press on one of 48 rows leaves the form. The note is kept, so nothing is lost; it is still distraction during a task | desktop | `seek-desktop/011-desktop-apply-form.png` | 1 |
| 9 | Help users recover from errors | Every field error sits under its field, is tied by `aria-describedby`, `aria-invalid`, and the first field is focused. Holds, except finding 1 (phone publish) | both | `post-phone/017-phone-role-next-empty.png` | 0 / 3 |
| 9 | | "Couldn’t reach Steeple, so your application wasn’t sent. Check your connection and try again." and "Couldn’t send your application. Try again in a moment." keep the note and file. Holds | both | `seek-phone/022-phone-apply-500.png`, `023-phone-apply-offline.png` | 0 |
| 10 | Help and documentation | None is needed for either story, and none is offered. Holds | both | — | 0 |

### Edge states judged (both sizes)

| State | What it shows | Verdict |
|---|---|---|
| Empty board (`?debug=empty`) | "No roles posted yet", "When an organization posts a role, it appears here.", "Post a role for free"; Filters hidden | holds |
| No results (4 filters) | "No roles match your filters." with "Clear filters", chips removable one by one | holds |
| Board cannot load | "Couldn’t load roles." with "Try again" (`role="alert"`); retry restores | holds |
| Board loading (held 4 s) | "Loading roles" as a status | holds |
| Role text cannot load | Facts shown from the list; "Couldn’t load the rest of this role. Try again"; Apply still offered | holds |
| Unlisted role, and its `/apply` | "This role is no longer listed", one sentence, "Browse roles" | holds; title wrong (15) |
| Closed role, signed out by address | Same "no longer listed" | holds |
| Signed out at `/applied`, `/posted`, `/posted/{id}` | Heading plus the sign-in panel | holds; extra header "Sign in" (18) |
| Signed out at `/post?edit=` | Phone: no heading (16) | fails |
| Sign-in refused (session 500) | "Sign-in didn’t go through. Try again." under the button | holds |
| Every apply refusal | Empty Send; picture as .pdf; 5 MB; bad reply email; 500; network | holds, except finding 8 |
| Every posting refusal | Empty step 1, step 2, Description; words in pay; max < min; "$25 a year"; link not an address; link unreadable; website; publish 500 | holds, except findings 1, 2 and 7 |
| Long title (148 chars), long organization (147), long email (96) | Row, role, apply sentence, account menu and posted list wrap inside their boxes. No horizontal scroll; the email breaks inside its own box | holds, except finding 23 |

---

## Part 2. Every element, justified

Marks: **E** earns its place, **C** could go, **W** wrong. Owner-ruled items are marked E
and noted.

### Board (`seek-phone/001`, `seek-desktop/001`)
| Element | Mark | Note |
|---|---|---|
| Wordmark "Steeple" | E | the way home |
| "Sign in" | E | |
| "Post a role" / "Post a role for free" pill | E | owner ruling |
| Where box with pin and the place name (H1) | E | |
| Count "30 roles" | E | |
| ", of 38 in the United States" link (desktop) | E | the way out of a place; on the map the pill does the same, and both earn their place |
| Filters pill (with its count when set) | E | |
| List / Map switch (phone) | E | |
| Area band with count | E | groups the list and filters to the area |
| Row: title, pay or "Pay not stated", employment and employer, town | E | "Pay not stated" earns: absence is information |
| Map marks, zoom, attribution | E | |
| "2 remote roles are not on the map. See them in the list" (desktop) | C | finding 21 |

### Where box open (`seek-phone/002–004`)
| Element | Mark | Note |
|---|---|---|
| Suggestions with role counts | E | |
| "Find this town" note | E | |
| "No matching place. Keep typing a town or state." | E | but not announced (finding 9) |

### Filters (`seek-phone/007`)
| Element | Mark | Note |
|---|---|---|
| Five groups of chips, the Tradition select, "Show 3 roles" | E | the count on the button is the best feedback on the screen |
| Close (×) | E | |

### Role page (`seek-phone/009–010`, `seek-desktop/008–009`)
| Element | Mark | Note |
|---|---|---|
| Back link naming the board / Close | E | |
| Title, employer line | E | |
| Locator "Arlington, VA / Map of 12 roles near here" (phone) | E | §17.11 moves it |
| Apply (pinned on phone, in head on desktop) | E | |
| Share / Copy link | E | owner ruling |
| Facts: Pay, Employment, Closes, Posted, Tradition, Statement of faith | E | |
| Quoted pay wording | C | finding 20 |
| Quoted hours note under Employment | E | it adds information the figures do not |
| "Not stated" values | E | absence is information |
| Description with its lists | E | |

### Apply, signed out (`seek-phone/011`)
| Element | Mark | Note |
|---|---|---|
| "Back to the role", "Sign in to apply", the role block | E | |
| Terms line | E | owner ruling |
| Header "Sign in" | C | finding 18 |

### Apply form (`seek-phone/012`, `seek-desktop/011`)
| Element | Mark | Note |
|---|---|---|
| "Back to the role", "Apply", the role block | E | |
| "Your note" with its placeholder | E | |
| "Résumé", "Choose a file", "PDF or Word" | E | |
| File name and "Remove" | E | |
| "{Org} sees your name, {email}, your note and résumé. Nothing else." | E | owner ruling |
| "Use another email for this application" | E | progressive disclosure done right |
| "Send application" | E | |
| Desktop: the full list beside the form | C | Part 1, H8 |

### Application sent (`seek-phone/024`)
| Element | Mark | Note |
|---|---|---|
| Heading, the role block, the one sentence, "Back to roles" | E | §17.11 adds the note and file |

### Roles you applied for (`seek-phone/027–028`)
| Element | Mark | Note |
|---|---|---|
| "Back to roles", heading, rows with "Applied {date}" | E | |
| "You applied on …" box with the note and file | E | |
| A closed role's row, not pressable | W | finding 24 |

### Account menu (`seek-phone/026`)
| Element | Mark | Note |
|---|---|---|
| Name and email as text, the lists when they exist, "Sign out", rule, quiet "Delete account" | E | |

### Delete dialog (`seek-phone/031`)
| Element | Mark | Note |
|---|---|---|
| Heading, what is removed (3 bullets), "This cannot be undone.", "Delete account", "Keep account" | E | focus starts on "Keep account", which is right |

### Post, signed out (`post-phone/001`, `post-desktop/001`)
| Element | Mark | Note |
|---|---|---|
| "Post a role for free" | E | |
| Desktop: the five steps, none current | E | §17.10 |
| Terms line, provider buttons | E | |
| Header "Sign in" | C | finding 18 |

### Organization (`post-phone/002–014`)
| Element | Mark | Note |
|---|---|---|
| "Already posted this role? Paste its link" | E | ruled; §17.11 rewords |
| "Step 1 of 5" (phone) | E | |
| "Organization", "Organization name" | E | |
| "Kind of organization" | C | derivable from the name in most cases (finding 17) |
| "Tradition (optional)" | E | |
| The statement under its label, and the tick | E | owner ruling |
| "Add a website and a few lines about {org}" | E | progressive disclosure |
| Next | E | |

### The role (`post-phone/015–019`)
| Element | Mark | Note |
|---|---|---|
| "Role title" with its example placeholder | E | |
| "Listed under {kind}. Change" | E | the model for finding 17 |
| "Employment" pills | E | |
| Town | E | |
| State | E | ruled to stay; pre-select it (finding 17) |
| "The role is remote" | E | |
| Applicant tick (on by default) | E | owner ruling |
| Link box | — | removed by §17.11 |
| Next and Back | E | |

### Pay and dates (`post-phone/020`)
| Element | Mark | Note |
|---|---|---|
| "Pay (optional)" | E | |
| "Seekers look at pay first." | — | owner-kept; §17.11 rewords it |
| "$" inside the boxes, the From/To boxes, the period select | E | |
| "Housing is provided" | E | |
| "Applications close (optional)" date | E | |

### Description (`post-phone/026`)
| Element | Mark | Note |
|---|---|---|
| "Describe the role" box with its placeholder | E | owner-kept placeholder |

### Review (`post-phone/028–029`)
| Element | Mark | Note |
|---|---|---|
| The role as seekers read it, with four "Edit the …" links, the organization block, the sentence on where applications go, Publish, Back | E | |

### Published (`post-phone/031`)
| Element | Mark | Note |
|---|---|---|
| Heading, the row, "Copy link", the sentence, "See the role", "Post another role" | E | |
| The printed address | — | removed by §17.11 |

### Roles you posted, one role (`post-phone/034`, `post-desktop/034`)
| Element | Mark | Note |
|---|---|---|
| Back link | E | finding 23 for long names |
| Title, status line | E | |
| "See the role", "Edit the role", "Close the role" | E | |
| Applicant name, date, address (`mailto:` with subject), "Copy", note, "Open {file}" | E | |
| Green box after close/reopen | C | finding 19 |

### Résumé viewer (`post-phone/036`, `post-desktop/036`)
| Element | Mark | Note |
|---|---|---|
| File name, "Download", "Close" | E | §17.11 sends phones to the browser's own viewer |

### Progressive disclosure
- **Shown before it is needed:** "Kind of organization" when the name already says it;
  State when the board's place or the last role already says it (finding 17). Nothing
  else.
- **Hidden when needed:** the closed role's application copy (finding 24). The size limit
  of a résumé is not stated before upload, although "PDF or Word" is. Checking on choosing
  (finding 8) makes stating it unnecessary.
- **Done well:** the reply email, the organization's website and About, "Listed under …
  Change", the searchable lists, the account menu's lists appearing only once there is
  something in them.

### Presses and typed fields

The provider sign-in is counted as one press. Google's own account chooser adds one or
two of Google's.

**Seeker, arrival to "Application sent"** (390×844 and 1440×900 alike)

| # | Press | Typed |
|---|---|---|
| 1 | a row | |
| 2 | Apply | |
| 3 | Continue with Google | |
| 4 | "Your note" | the note (field 1) |
| 5 | "Choose a file" | |
| 6 | the file, in the picker | |
| 7 | "Send application" | |

**7 presses, 1 typed field.** Press 4 can go if the note takes focus after sign-in
(finding 6): **6 presses**. On a phone, focusing a textarea raises the keyboard, which is
the next thing the person needs. Nothing else can go without losing something the person
needs.

**Employer, arrival to "Published"** (both sizes)

| # | Press | Typed |
|---|---|---|
| 1 | "Post a role" | |
| 2 | Continue with Google | |
| 3 | Organization name | field 1 |
| 4–5 | Kind of organization: open and choose | |
| 6 | the statement tick | |
| 7 | Next | |
| 8 | Role title | field 2 (kind of role guessed: 0 presses) |
| 9 | Part-time | |
| 10 | Town | field 3 |
| 11–12 | State: open and choose | |
| 13 | Next | |
| 14 | Next on Pay and dates (nothing entered) | |
| 15 | Describe the role | field 4 |
| 16 | Next | |
| 17 | Publish | |

**17 presses, 4 typed fields.** Removable without loss: 4–5 for most organizations, and 11–12
for most roles (finding 17), giving **13 presses**. Press 14 is the price of the owner's
five steps (§17.7) and is not argued. A second role for the same organization skips presses
3 to 7 already.

**Employer, reading an application:** the emailed link (1), Continue with Google (2), with
the application already marked; "Open {file}" (3).

---

## Part 3. Accessibility, WCAG 2.2 AA

| Criterion | Result | Evidence |
|---|---|---|
| 1.1.1 Non-text content | Holds. Icons are `aria-hidden`; the account button is "Account, {name}"; map marks are named ("Washington, DC area, 11 roles") | trees in `seek-*` JSON |
| 1.3.1 Info and relationships | **Fails in part.** No `<main>`; desktop landmarks are only `nav "Steeple"` (finding 3). The Where box lacks combobox semantics (9). The step list is not exposed (14). Two H1s on a desktop role view. Errors are tied to fields by `aria-describedby`; groups are labelled | `*/0*.json` landmarks and headings |
| 1.3.5 Identify input purpose | Holds for the person's own data: reply email `type=email autocomplete=email inputmode=email`; organization `autocomplete=organization`; town `address-level2`; website `url`. Pay `inputmode=numeric` is the wrong keyboard (finding 11). The dev form is not judged | `sum.mjs` field list |
| 1.4.3 Contrast (text) | Holds for all rendered text in every capture except the disabled "No roles match" button (3.85:1, exempt as inactive): lowest 5.02:1 (white on `#b0552f` buttons), then 5.62:1 (`#6b6253` on paper: "Pay not stated", fact labels), 5.95:1 ("Applied", `#46603f` on `#f3ece0`). Placeholders 3.4–3.83:1 (finding 22) | `lowText` in every JSON |
| 1.4.4 Resize text | Holds by page zoom: at 720×450 (200%) both stories work and nothing is cut, apart from finding 2. Text-only scaling does not apply: 131 `font-size` declarations are px and 5 are relative, so `html{font-size:200%}` changes nothing (`textscale-desktop/028-desktop-root-200.png`). That is not a failure while page zoom works | `size-720x450/*` |
| 1.4.10 Reflow | Holds: `scrollWidth` equals the viewport at 320, 720, 768 and 1920 on the board, role, apply and post; no element past the right edge. At 320 the Town box is 84 px wide beside a 190 px State select, too narrow to show "Fredericksburg" | `size-320x568/*` |
| 1.4.11 Non-text contrast | **Fails:** field boundaries 1.46:1 (finding 10). Focus ring `#46603f`, about 6.5:1 on paper, passes. Pills and checks have visible borders and ink at 3:1 or more | `controls[].boundary` |
| 1.4.12 / 1.4.13 | Not exercised beyond the above. No hover-only content found | — |
| 2.1.1 Keyboard | Holds: both stories complete by keyboard: row by Enter, Apply, the dev sign-in, note, file picker by Enter (opens), Send, the account menu (arrows, Escape), the searchable lists (ArrowDown and Enter), the tick by Space, Next by Enter. Map marks are buttons in the Tab order | `keys-*/log.txt` |
| 2.1.2 No keyboard trap | Holds | `keys-*/log.txt` |
| 2.4.1 Bypass blocks | **Fails on desktop:** no skip link, no `main` (finding 3) | |
| 2.4.2 Page titled | **Weak:** titles do not change for apply, sent or the steps, and are wrong on an unlisted role (finding 15) | `title` in JSON |
| 2.4.3 Focus order | **Fails:** desktop header after the list (3); hidden map stops (5); Filters leak (4); focus to body after screen changes (6) and on combo Tab-out (13) | `keys-*/log.txt` |
| 2.4.6 Headings and labels | Holds except the signed-out edit page on a phone (16) | |
| 2.4.7 Focus visible | Holds: every stop showed `outline 2px #46603f`; rows, bands and zoom buttons are inset. One mark ("Pittsburgh, PA, 1 role") has its ring clipped by `#js-map` at the map's top edge | `keys-desktop/log.txt` stop 65 |
| 2.4.11 Focus not obscured | **Fails:** Filters on a phone (4); map stops under the posting form (5); chips 25–28 under the Filters foot | |
| 2.5.3 Label in name | Holds: visible labels begin each name ("Choose a file", "Send application"). The Where box's visible text is the place, its name "Ministry roles in Virginia, DC and Maryland. Change place", which contains it | trees |
| 2.5.8 Target size | Holds: no control under 24×24 at any size; on phones none under 44×44 except inline links in sentences ("Terms", "Privacy policy", "Read it"), which are exempt | `sum.mjs` small targets: none |
| 3.1.1 Language | Holds: `lang="en"` | |
| 3.2.2 On input | Holds: choosing a State or pay period does not move the step | |
| 3.3.1 / 3.3.3 Error identification and suggestion | Holds: every refusal names the field and the fix, under the field, `aria-invalid`, first field focused. Exceptions: placement on a phone (1) and timing (7, 8) | |
| 3.3.7 Redundant entry | Holds: the note, reply email and posting draft survive Back, reload and sign-in; the organization is skipped for a second role | |
| 3.3.8 Accessible authentication | Holds in production by design: provider buttons, no password | |
| 4.1.2 Name, role, value | **Fails in part:** the Where box (9); radios without arrow behaviour (12); the step list (14). Holds: the searchable lists (`combobox`, `aria-expanded`, `aria-activedescendant`, `listbox`), ticks (`role=checkbox`, `aria-checked`), view switch and filter chips (`aria-pressed`), account button (`aria-haspopup=menu`, `aria-expanded`), dialogs (`role=dialog`, `aria-modal`, labelled) | trees |
| 4.1.3 Status messages | Holds: field errors and send/publish problems are `role="alert"`; empty and loading states are `role="status"`. Exceptions: the Where box's no-match line (9) and the close/reopen change (19) | `live` in JSON |
| `prefers-reduced-motion` | Holds: no page animation beyond 120 ms colour and transform transitions on presses (`base.css`). Every programmatic map move is `animate:false` (`ui/map.js`). The suites run with `reduce`; nothing in the code depends on it | `ui/map.js` lines 67, 86, 445, 453, 470 |

### Screen reader's view of the key controls (from the tree)
- **Searchable lists:** `combobox "Kind of role" haspopup="listbox" autocomplete="list"`,
  with `description="Choose a kind of role from the list." invalid="true"` when refused.
  Correct.
- **Ticks:** `checkbox "Applicants must agree with Calvary Chapel of Ashburn’s statement of faith" checked=true`.
  Correct.
- **File chooser:** `button "Choose a file" description="Résumé PDF or Word"`, plus "Add
  your résumé." when refused. Usable. The group label "Résumé" is in the description, not
  the name.
- **Errors:** an `alert` beside each field, tied to its field's description. Correct.
- **Pills (Employment):** `radio "Full-time"` ×5. Behaviour wrong (finding 12).
- **Step indicator:** desktop exposes `button "1 Organization"` only (finding 14). Phone
  reads "Step 2 of 5" as text before the H1.
- **Map and pins:** `button "Washington, DC area, 11 roles"`, `button "Zoom in"`, and the
  open pin is `"{title}, {employer}, {town}"`. Correct. The map container itself is a
  focus stop with no name.

---

## What held up

- **Contrast:** every rendered text in 222 captures meets 4.5:1 (or 3:1 large). The lowest
  is 5.02:1. The one exception is the disabled Filters button "No roles match" (`#6b6253`
  on `#d8ceba`, 3.85:1), which is exempt as an inactive control. The focus ring is about
  6.5:1.
- **Reflow:** no horizontal scroll and nothing past the edge at 320, 720 (200% zoom), 768,
  1024 and 1920.
- **Targets:** none under 24 px anywhere; none under 44 px on phones outside inline text
  links.
- **Refusals:** every field-level refusal in both stories appears beside its field, in plain
  words, focused and announced: empty note and résumé, picture as .pdf, 5 MB, bad reply
  email, empty steps 1, 2 and 4, words in pay, max under min, "$25 a year", link not an
  address, link unreadable.
- **Failed requests on apply:** 500 and network failure keep the note and file, and say
  which happened.
- **Board edge states:** empty board, no results, failed board with retry, loading, role
  text failed, unlisted and closed role, sign-in refused.
- **Dialogs:** the sign-in popover and the delete dialog contain focus, close on Escape and
  return focus to their opener. The account menu supports arrows, Home, End and Escape.
- **Focus on success:** "Application sent" takes focus; each new step focuses its H1;
  opening a role focuses its back link or Close; Escape from Filters returns to "Filters".
- **Long text:** a 148-character title, a 147-character organization and a 96-character
  email wrap inside their boxes on every screen. The address breaks only inside its own
  box.
- **The reply link:** `href` was
  `mailto:hannah.whitfield970@example.org?subject=Your%20application%20for%20Worship%20Leader%20at%20Calvary%20Chapel%20of%20Ashburn`.
  It was read and never pressed.
- **Motion:** reduced motion needs nothing more.
- **Language and fields:** page language set; the person's own fields have correct types
  and `autocomplete`.

## What the instrument could have got wrong

- **Stale count:** "Live, no applications yet" on the posted list right after an
  application (`post-phone/033`) is the walk's own doing. The application arrived within
  the 3 s that counts as the visit's own read (web-jobs.md, "Roles you posted read
  again"). A person cannot apply that fast after publishing.
- **Finding 2:** reproduced only in Puppeteer's touch emulation. Confirm the dropped
  keystrokes on a device; the page jump is measured and is real.
- **Date box:** it draws day-first because of this machine's locale.
- **Place search:** the dev geocoder offers "Find this town" for nonsense text
  (`seek-phone/004`). Not judged.
- **Sign-in:** the dev form was not judged; production's provider buttons replace it.
