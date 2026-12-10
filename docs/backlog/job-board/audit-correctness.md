# Job board: correctness and data-loss audit (9 December 2026)

A review of the job board for bugs and lost data before the polish round of design §17.
Every defect below was reproduced against the local stack (Development API on :5300, dev
server on :5174) or is an exact code path.

**What was reviewed.** Commit `ccafd98` plus the working tree as it stood between 20:00 and
20:35 AEDT. The polish session was changing the tree during the review (the header and
account menu of §17.1, the sign-in panel, a statement-link column). `ui/post.js`,
`ui/apply.js`, `ui/role.js`, `data/draft.js`, `data/account.js`, `data/jobsApi.js` and the
six shared sign-in modules were unchanged from `ccafd98` throughout, so their line numbers
are that commit's. Lines in `app.js`, `ui/posted.js` and `ui/header.js` are the working
tree's at 20:35.

**The probes.** Three scripts under `src/Steeple.Jobs.Web/runs/review-probes/` (not
committed), each built on `tools/suite.mjs` so the people they make are deleted when a run
ends. A `FAIL` line in their output is a defect in this table.

```bash
cd src/Steeple.Jobs.Web
/opt/homebrew/bin/node runs/review-probes/web-probes.mjs --group applyOther   # one group
/opt/homebrew/bin/node runs/review-probes/web-probes.mjs --list
/opt/homebrew/bin/node runs/review-probes/api-probes.mjs
/opt/homebrew/bin/node runs/review-probes/name-probe.mjs
```

Their output as run is beside them (`web-probes-1.out` to `-7.out`, `api-probes.out`,
`api-probes-2.out`, `name-probe.out`).

## Confirmed defects

| # | Severity | What a person sees | Where | How proven |
|---|---|---|---|---|
| 1 | wrong (one person's private data shown to another) | On a shared computer, the next person to sign in on the apply screen is shown the previous person's unsent note, their reply address, and has their résumé attached, ready to send under the new name | `src/Steeple.Jobs.Web/src/ui/apply.js:34-37`, `:143-153`, `:277-284` | `web-probes.mjs` `applyOther` |
| 2 | data loss | When the session cannot be renewed while a role is being written, the role is deleted. After signing in again the person is at an empty start | `src/Steeple.Jobs.Web/src/ui/post.js:604-615` | `web-probes.mjs` `expiry`. **Fixed 9 December 2026**, guarded by `tools/post-test.mjs` `expiry` |
| 3 | data loss | A reload while editing a posted role throws away the unsaved changes and shows the role as stored | `src/Steeple.Jobs.Web/src/ui/post.js:130`, `:101-107` | `web-probes.mjs` `reloadEdit`, `reloadEditRate` (6 of 6). **Fixed 9 December 2026**, guarded by `tools/post-test.mjs` `reloadEdit` |
| 4 | data loss | "Back to the role", then "Apply" again: the note is empty and the résumé is gone | `src/Steeple.Jobs.Web/src/app.js:725` | `web-probes.mjs` `applyLost` |
| 5 | data loss | Back from Organization to the start, then "Start with a blank role" or a link that cannot be read: the whole role is discarded without a question. The start offers no way to carry on with it | `src/Steeple.Jobs.Web/src/ui/post.js:705-719`, `:761`, `:980` | `web-probes.mjs` `startWipes` |
| 6 | data loss | Publish, the answer is lost, the person corrects the role and publishes again: the uncorrected role is what goes public, and the screen says "Published". Before that the page said the role "was not published" when it was | `src/Steeple.Jobs.Web/src/ui/post.js:784`, `:807`, `:820-826` | `web-probes.mjs` `replay`. **Fixed 9 December 2026**, guarded by `tools/post-test.mjs` `replay` |
| 7 | data loss | With "Roles you posted" open in two tabs, an edit saved in the second tab undoes the edit saved in the first | `src/Steeple.Jobs.Web/src/ui/post.js:104-105`, `:858-860`; `src/Steeple.Jobs.Web/src/app.js:581` | `web-probes.mjs` `twoTabs`. **Fixed 9 December 2026**, guarded by `tools/post-test.mjs` `twoTabs` |
| 8 | data loss | A description longer than 10,000 characters is cut mid-sentence when pasted, with nothing said. The same for About (1,500) and the title (160) | `src/Steeple.Jobs.Web/src/ui/post.js:178`, `:226`, `:328` | `web-probes.mjs` `truncate`. **Fixed 9 December 2026**, guarded by `tools/post-test.mjs` `truncate` |
| 9 | broken | A large résumé on a slow connection can never be sent. A 4 MB file at 1 Mbit/s up stops at 30 seconds with "Look under Roles you applied for before you send it again", and nothing was stored | `src/Steeple.Jobs.Web/src/data/jobsApi.js:18`, `:54-60`; `src/Steeple.Jobs.Web/src/ui/apply.js:262` | `web-probes.mjs` `slowUpload` |
| 10 | broken | A role whose closing date has passed cannot be saved after any edit until its date is changed. Given a future date it still reads "Expired. Its closing date, December 29, 2026, has passed" and stays off the board | `src/Steeple.Jobs.Web/src/data/draft.js:269`; `src/Steeple.Jobs.Web/src/ui/post.js:354-357`, `:849-852`; `src/Steeple.Jobs.Web/src/ui/posted.js:119-121`; `src/Steeple.Api/Services/Jobs/JobPostingService.cs:143` | `web-probes.mjs` `expiredEdit`. **Fixed 9 December 2026**, guarded by `tools/post-test.mjs` `expiredEdit` |
| 11 | wrong | An application whose answer is lost on the way back is reported as "was not sent", although the employer has it. "Roles you applied for" does not list it, and the new account menu does not offer that list at all | `src/Steeple.Jobs.Web/src/ui/apply.js:262-263`; `src/Steeple.Jobs.Web/src/ui/header.js:32` | `web-probes.mjs` `applyTimeout` |
| 12 | wrong | "No applications yet" beside a role that has one (known, §17.6). Also: going to "Roles you posted" from the header does not read applications again, so a new one is not listed at all until the role is pressed | `src/Steeple.Jobs.Web/src/ui/posted.js:66`, `:194-196`, `:233`; `src/Steeple.Jobs.Web/src/ui/role.js:138`; `src/Steeple.Jobs.Web/src/data/account.js:122-136` | `web-probes.mjs` `stale` |
| 13 | wrong | The employer's website is asked for and shown on Review under "This is how seekers will read it", but no seeker ever sees it | `src/Steeple.Jobs.Web/src/ui/post.js:379-382`; `src/Steeple.Jobs.Web/src/ui/role.js:113-114`; `src/Steeple.Api/Services/Seo/RoleDocumentRenderer.cs:236-240`, `:355` | `web-probes.mjs` `website` |
| 14 | wrong | An applicant whose sign-in gave no name reaches the employer named by the first half of their email address (for Apple's hidden addresses, a random string), and cannot change it | `src/Steeple.Api/Services/Identity/IdentityService.cs:111`; `src/Steeple.Api/Services/Jobs/JobApplicationService.cs:127`; `src/Steeple.Jobs.Web/src/ui/apply.js:176` | `name-probe.mjs` |
| 15 | data loss | Only for roles the form did not make (the seed's, or written through the API). Saving any edit rewrites fields the form does not show: a full-time role's hours note is deleted, the employer's old pay sentence stays beside new figures, "statement of faith: not mentioned" becomes "Not required", "closes: not stated" becomes "Open until filled" | `src/Steeple.Jobs.Web/src/data/draft.js:167`, `:213`, `:217-220` | `web-probes.mjs` `editDrops`. **Fixed 9 December 2026**, guarded by `tools/post-test.mjs` `editDrops` |
| 16 | rough | After Send from the keyboard, focus falls to the page body. "Application sent" is neither focused nor announced. While Send is disabled, Tab skips it and nothing ties the reason to it | `src/Steeple.Jobs.Web/src/ui/apply.js:219-225` | `web-probes.mjs` `keys`, `tabs` |
| 17 | rough | A résumé whose file name has a double quote in it reaches the employer with `22` where each quote was (`Rüth 22CV22 …pdf`) | `src/Steeple.Api/Services/Jobs/ResumeFileRule.cs:120` | `api-probes.mjs` `applyRace` (`api-probes-2.out`) |

Count: 8 data loss (number 15 only for roles the current form did not make), 2 broken,
5 wrong, 2 rough. Number 1 is listed first because it shows one person's résumé and note to
another.

`ui/header.js` changed twice while this was checked; the line cited is as it read at the end.

## 1. The next person inherits an unsent application

`S.apply` holds the note, the reply address and the chosen `File`. It is keyed by role
only and nothing drops it when the session changes. The form's key carries the user id, so
the form is rebuilt for the new person, from the old person's answers. `fromAccount()`
fills the reply address only when it is empty, so the first person's address stays.

```
applyOther
  what the second person is shown: {"applyingAs":"Applying as Second Person.",
    "note":"FIRST PERSON PRIVATE NOTE","replyEmail":"first.private@elsewhere.example","file":"Suite Resume.pdf"}
```

The probe signs the first person out from a second tab, then signs a second person in on
the apply screen. The same holds for "Application sent": `applySheet()` returns the sent
screen before it looks at who is signed in, so the second person is told they applied.

Smallest fix: in `apply.js`, watch `session.onSessionChange` and set `S.apply = null`
whenever the user id changes or the session ends (keep it for the same person signing back
in after an expiry). §17.4 keeps the note in `sessionStorage`: store the user id with it
and discard on a mismatch, or this defect will survive a reload as well.

## 2. A session that cannot be renewed deletes the role being written

`post.js` clears both drafts on any change from signed in to signed out. §14a asks for that
on signing out and on deleting the account. It also fires when `session.js` gives up
(`expireIfHeld`, `REASON.expired`): the access token lasts 15 minutes, so every long form
ends with a refresh, and a refused refresh is treated as a sign-out.

```
expiry
  after one 401 on Publish: Published Token refused once is public on Steeple now.   (the ordinary case holds)
  draft before: Typed for twenty minutes
  draft in sessionStorage after the refresh was refused: null
  after signing in again: {"step":"start","sheet":"Is the role already posted somewhere? ..."}
```

A refresh is refused when the cookie was rotated and the answer never arrived (a phone
losing its connection for longer than the 30-second grace), when the session was ended
from another device, and after 90 days.

Smallest fix: the watcher receives `(held, reason)`. Clear the drafts only when `reason`
is `signedOut`. On `expired` keep them. Stamp each stored draft with the user id and drop
it on restore when a different person is signed in; that also covers a sign-out broadcast
a frozen tab never heard.

## 3. A reload while editing loses the changes

`arrive()` reads the stored edit only when `session.isSignedIn()` is already true. After a
reload it runs when the board has loaded, and the session is restored by two requests in a
row (`/auth/refresh`, then `/me`), so it has usually not arrived. `resolveEdit()` then
fills the form from the stored role. The typed changes are still in `sessionStorage` until
the next keystroke overwrites them.

```
reloadEdit
  latency 0: kept in sessionStorage: Typed before the reload
  latency 0: after the reload: {"step":"role","field":"Before the reload", ...}
reloadEditRate
  desktop: reloads that lost the edit in progress: 6 of 6
```

With 300 ms of latency added the dev server kept the edit once; development loads the
probe module before the app starts, which gives the session a head start that a production
bundle does not have.

Smallest fix: in `resolveEdit()`, prefer `draftStore.restore('edit')` when its `editId`
matches, and fall back to `draftFromJob(role)`. Drop the `isSignedIn()` test in `arrive()`;
the gate already keeps the form from being drawn for someone signed out.

## 4. "Back to the role", then "Apply", empties the form

`ACT.apply` sets `S.apply = null`. Browser Back and Forward keep the note and the file;
the page's own Back button followed by Apply does not.

```
applyLost
  phone: after "Back to the role" then Apply: {"note":"","file":null}
  phone: after browser Back then Forward: {"note":"I have led youth ministry for six years.","file":"Suite Resume.pdf"}
  phone: after a reload (design 17.4 is to fix this): {"note":"","file":null}
```

Smallest fix: delete that line. `ensure(slug)` already starts a new application when the
role is a different one, and `a.sent` is cleared by it too. The chosen file can stay in
memory across screens; only a reload has to ask for it again.

## 5. The start throws a half-written role away

`prev()` from Organization shows the start with the draft still held. The start has three
buttons and none continues the draft. "Start with a blank role" calls `startPost('blank')`,
and a link that answers `422` calls `startPost('blank', null, UNREADABLE)`; both replace
the draft with an empty one.

```
startWipes
  Back from Organization shows: {"step":"start", ..., "heldTitle":"Typed title"}
  ways on from the start: ["Already posted? See the roles you posted","Fill in from this link","Start with a blank role"]
  after "Start with a blank role": {"step":"organization","employer":"","heldTitle":"","heldSummary":""}
  after a link that could not be read: {"step":"organization","said":"We couldn’t read that page. You can fill it in here.","heldTitle":""}
```

Smallest fix: when a draft holds anything typed, "Start with a blank role" continues it
(or asks the existing "Discard this role and start again?" first), and an unreadable link
reports beside the box and leaves the draft alone. §17.5 removes the start; see "Where
§17 walks into these".

## 6. A corrected role is replaced by the uncorrected one

The `Idempotency-Key` is kept while the outcome is unknown, which is right. The API answers
a replay with the first role and does not read the body. The page takes that answer as the
result of the second press.

```
replay
  the first publish reached the API and answered: 201
  the page says: Steeple could not be reached, so the role was not published. Try again in a moment.
  published screen: Published Yuoth Pastor is public on Steeple now. ...     (the title had been corrected to "Youth Pastor")
```

Smallest fix: when an answer to publish comes back `200` (a replay), compare it with
`requestBody(draft)` and, if they differ, send the draft as a `PATCH` to that role before
showing "Published". Change the status-0 sentence to one that does not claim the role was
not published ("Steeple did not answer. Press Publish again; it will not post twice.").

## 7. A second tab's edit undoes the first

`toEdit()` builds the form from `account.jobs`, the copy read when the tab loaded, and
`requestBody()` sends every field.

```
twoTabs
  the role now: {"title":"Original title","summary":"Description changed in tab two."}    (tab one had saved "Renamed in tab one")
```

Smallest fix: `toEdit()` reads `GET /me/jobs` again before it fills the form (§17.6 adds
that read anyway). A stricter fix is to send only the fields the person changed, which
`PATCH` already supports.

## 8. A long paste is cut without a word

The boxes carry `maxlength`, and a browser cuts a paste at that length silently.

```
truncate
  pasted: 23891 characters; the box holds 10000; ends "a document.\nParagraph 169 of a long desc"
  anything on screen about the cut: nothing
```

Smallest fix: remove `maxlength` from the description and About boxes and let the step's
own check refuse with the count ("That is 23,891 characters. Keep it to 10,000."), so the
person decides what to cut. The API already refuses in those words.

## 9. A large résumé on a slow connection

One 30-second timer covers the whole request, upload included. The timer aborts it, so the
API stores nothing, and the sentence sends the person to a list that will never show it.

```
slowUpload
  a 4 MB résumé at 1 Mbit/s up: 30s; the page says: Steeple is taking longer than usual to answer.
     Look under Roles you applied for before you send it again.
  applications the API holds for them: 0
```

Smallest fix: size the upload's limit from the file (for example 30 seconds plus one second
per 50 KB), and say "Still sending" while it runs. The same timer covers the employer's
download of a résumé (`jobsApi.js:180`).

## 10. A role past its closing date cannot be edited, and then misreports itself

`problems(draft, 'pay')` refuses a date that has passed, with no exception for a date that
was not changed. `jobs.md` says "A `closingDate` left as it was is not judged again, so an
expired role can be edited", and the API does that. The form blocks first.

```
expiredEdit
  status: Expired. Its closing date, December 6, 2026, has passed, so it is off the board.
  Review, before any change: {"needs":"Still needed Choose a closing date that hasn’t passed.","saveDisabled":true}
  after Save on the title: {"screen":"post","step":"pay","error":"Choose a closing date that hasn’t passed."}
  status after saving a future date: Expired. Its closing date, December 29, 2026, has passed, so it is off the board.
```

Smallest fix: in `problems()`, skip the passed-date check when editing and the date equals
the stored one (keep the stored date on the post state). In `statusSay()`, when the status
is `expired` and the date has not passed, say "Expired. Reopen it to list it until
{date}."

## 11. A lost answer on Apply

```
applyTimeout
  the page says: Steeple could not be reached, so your application was not sent. Try again in a moment.
  the way to "Roles you applied for": {"pressed":false,"items":["Sign out","Delete account"]}
```

The application was stored. Pressing Send again ends well: the API answers
`409 already_applied`, the page reads the account again and shows the role with "You
applied on".

Smallest fix: after any Apply failure with status 0 or a timeout, call `loadAccount()`; if
`appliedTo(slug)` is then true, show "Application sent". Reword the status-0 sentence so
it does not assert the application was not sent.

## 12. Stale counts and lists on "Roles you posted"

```
stale
  Roles you posted, after an application arrived, by the header: {"row":"Stale role Live, no applications yet ...","status":"Live on Steeple. No applications yet.","apps":0}
  after pressing the role: {"row":"Stale role Live, no applications yet ...","status":"Live on Steeple. No applications yet.","apps":1}
```

`applicationsHTML()` reads a role's applications only when none are cached. `toPosted()`
reads them again, but nothing updates `applicationCount` on the role, which the row
(`posted.js:66`), the heading line (`:233`) and the owner's role page (`role.js:138`) all
print. The probe reached the owner's role page by a reload, which read the count fresh
("1 application so far"); reached inside the page it prints the same cached number.
§17.6 already rules the fix. Its hazards are listed below.

## 13. The website nobody sees

```
website
  role page mentions the website: false
  server-rendered page mentions it outside the JSON blocks: false
  Review says: Posting for Website Church-…. This is how seekers will read it.
  Review shows the website: true
```

It reaches only the `sameAs` of the page's linked data. Smallest fix: print it under
"About {employer}" on the role page and in `RoleDocumentRenderer`, as a link with
`rel="noopener nofollow"` (the API already admits only http and https addresses with a
dotted host). Or stop asking for it.

## 14. An applicant with no name

A new account's display name is the provider's name, else the name sent with the request,
else the first half of the email address, else "Neighbor". Apple sends a name only on a
person's first authorization and lets them hide their address.

```
name
  account display name: "k7x2m9qp4z-mxfxjo86ck"
  the employer reads the applicant as: "k7x2m9qp4z-mxfxjo86ck"
```

§17.4 makes the line "Sending as {name}, {email}" with the name not editable. Smallest
fix: when the display name equals the email's first half or "Neighbor", ask "Your name" on
the apply form and send it. That needs a `name` part on `POST /jobs/{slug}/applications`,
used only in that case, or a way to set the account's name.

## 15. Saving an edit rewrites what the form does not show

```
editDrops
  changed without being touched: hoursNote: "Sundays and one evening a week." -> null
  changed without being touched: housing: false -> null
  changed without being touched: statementOfFaith: null -> false
  changed without being touched: noClosingDate: false -> true
  pay after the figures were changed: {"min":70000,"max":80000,"period":"year","text":"$52,000 to $60,000, depending on experience"}
```

The probe changed the title only, then the pay figures only. No role made by today's form
holds these values: the form drops the hours note for a full-time role, never writes pay
words, sends housing as true or null and never leaves the two "not stated" states. The
seed's roles and any role written through the API do hold them, so every seeded role edited
in a demonstration changes. `web-jobs.md` says the pay words are kept "unless the pay is
changed"; the code keeps them always.

Smallest fix: have `saveEdit()` send only the fields whose draft value differs from
`draftFromJob(role)`, which is what `PATCH` is for. Clear `payText` when either figure or
the period is changed.

## 16 and 17

16: `send()` commits the sent screen and focuses nothing (`publish()` focuses "See the
role"). Give the "Application sent" heading `tabindex="-1"` and focus it. The disabled
Send button has no `aria-describedby`; point it at `#js-unready`, or keep the button
pressable and let the press show what is missing.

```
keys
  after Send by keyboard, focus is on: null
tabs
  Send button: {"disabled":true,"describedby":null}
```

17: browsers write a double quote in a file name as `%22` in the upload, and a line break
as `%0D%0A`. `SafeFileName` drops the `%` and keeps the digits. Decode percent escapes
before cleaning the name.

```
applyRace
  apply with an awkward file name: 201 {"fileName":"Rüth 22CV22 0D0AX-Evil 1 a.pdf.exe.pdf", ...}
```

## Where §17 walks into these

- **§17.1, Sign out in a menu on every screen.** Signing out deletes both drafts with no
  question (`post.js:604`). Today the button is two screens away from the posting form;
  the menu puts it one press away while a role is half written. Ask when a draft exists.
  The menu shows each list only when the cached account has rows (`header.js:32-33`), so
  after defect 11, and whenever the account could not be read, the list cannot be reached
  and there is no "Try again".
- **§17.4, the note in `sessionStorage`.** Without the fix to defect 1 the first person's
  note outlives a reload. Stamp it with the user id, remove it on sign-out, and restore it
  in `ACT.apply` (defect 4).
- **§17.5, the hours note no longer asked.** `requestBody()` deletes it for a full-time
  role and sends it back otherwise (`draft.js:213`). Once the box is gone, a role changed
  from Part-time to Contract keeps "25 hours a week" where nobody can see or remove it.
  Decide the rule (keep only while the employment is unchanged) and write it in one place.
- **§17.5, no Start step.** `start` is the step every fallback lands on: `arrive()`
  (`post.js:148-151`), `prev()` (`:896-910`), "Discard it" (`:1057-1062`), and `step()`
  answers `signin` only when the step is `start` (`:91`). The failed-import branch
  replaces the draft (`:761`); §17.5 wants the step left as it was. A successful import
  replaces it too (`:719`) and needs the question §17.5 mentions.
- **§17.6, reading again on every visit.** `load()` sets `account.status` to `loading`
  (`account.js:50`), and every account screen is blank or "Loading" in that state. The
  posting form is replaced by "Loading" (`post.js:550`) and rebuilt, losing focus, the
  caret and an open list if the read fires while someone types. Read again without leaving
  `ready`. `loadReceived()` swaps a list already on screen for "could not be loaded" on one
  failed read (`account.js:133`). Each `load()` is two reads against the 30-a-minute
  `manage` limit, plus one per role opened and one per résumé.
- **§17.3, more list markers.** A numbered list becomes bullets and loses its numbers. A
  line of prose that begins with an asterisk or a dash ("— Pastor John") becomes a list
  item. Client and server must agree on the same lines; test both with the same table.

## Checked and sound

Server (`api-probes.mjs`):

- **Applying at once.** Three applications from one person in the same instant: one `201`,
  two `409`, one row, one file on disk.
- **Publishing.** One key sent twice at once: `201` and `200` with the same id. Two first
  publishes for a new employer at once: two roles, one organization. Two roles with one
  title for one employer get different slugs. A title and employer with no Latin letters
  get a slug of the id's six characters.
- **Limits.** Every field at its longest publishes (the slug is 157 of 160). A 20,000
  character description is `422` on `summary`. Control characters are stripped and line
  endings normalised. Emoji and non-Latin text are stored and returned intact.
- **Bad bodies.** Fourteen malformed `PATCH` bodies and nine malformed applications: all
  `400` or `422` with the documented sentence, none `500`. `javascript:` and `data:`
  websites are refused.
- **Dates and pay.** Today in New York is accepted and expires at 05:00 UTC the next day;
  yesterday is refused; 366 days on is accepted, 367 refused; a date with "no closing date"
  refused. 25.555 is stored as 25.56. Dates on screen are split from text, never parsed
  into a `Date`, so no time zone shifts a day.
- **Résumé download.** `inline` for a PDF, `nosniff`, `private, no-store`, the right
  length; a name carrying a line break and a header is flattened. A stranger gets `404` for
  the file and for the role's applications.
- **Account deletion.** The applicant's file and row go and their old token answers `401`.
  The employer's roles answer `404`, the files go, and the seeker's list loses the row.

Output (`api-probes.mjs` `safety`, `web-probes.mjs` `xss`):

- HTML typed into the title, employer, tradition, hours note, pay words, About, the
  description, a person's name, an application's note, an answer's key and a file name is
  shown as text on the API's role page, the app's role page, the board, the applications
  list, the reply panel, the résumé viewer and Review. Both JSON blocks in the role page
  parse.

Web (`web-probes.mjs`):

- A double click on Publish sends one request.
- A `401` on Publish with a good cookie is refreshed and sent again, and the role is
  published once.
- A new role's draft survives a reload made straight after a keystroke.
- Browser Back then Forward keeps the apply note and the file. So did a visit to another
  screen and Back (run before the header changed).
- Tab moves note, reply address, "Choose a file". Enter on "Choose a file" opens the
  picker. Typing in the middle of the note keeps the caret.
- Signing in and showing one role costs four `manage` reads, a reload five. Fourteen
  résumés opened one after another, none refused. Reading `/me/jobs` in a loop is refused
  after about thirty in a minute, as documented.

Read, not run: the retention rule `NotListedSince` and its pass, the close, reopen and
takedown rules against the listed rule, the per-owner lock on publish and reopen, and the
clearing of both stored drafts on sign-out (§14a).

`api-probes.out` is the first run, in which the probe's own loops ran into the per-account
limits and one check failed for that reason alone ("the deleted applicant's file is
gone"). `api-probes-2.out` is the rerun with a new person for each call, all passing. The
first attempts in `web-probes-2.out` and `-3.out` carry failures of the probe itself
("it never came", "step is not defined"); the later files are the corrected runs.

## Not checked

- **Real Google and Apple sign-in, and popups on iOS Safari.** One code path to look at on
  a device: `signInWithApple()` awaits the Apple script before it opens the popup
  (`src/Steeple.Web.v2/src/data/providers.js:166-187`), so the first press may be blocked
  as a popup not opened by the press. Loading the script when the panel is mounted would
  remove the wait. Google refuses sign-in inside some apps' built-in browsers, which is
  where an emailed "Read the application" link can open.
- **The bot check switched on.** The one widget is moved between screens
  (`ui/botCheck.js:19`), and a frame reloads when moved. `take()` sends nothing when the
  widget has not answered yet. No build with a site key was run.
- **The file picker on iOS and Android** with `accept=".pdf,.doc,.docx"`
  (`data/questions.js`), and a PDF shown from a blob address in a frame on a phone. The
  viewer's Download link is the fallback.
- **The date box in Safari and Firefox.** Password managers and autofill.
- **A browser ahead of New York** (the owner's, in Australia): the closing date's `min`
  and the "has passed" test use the browser's day (`data/vocab.js:167`), so New York's today
  cannot be chosen.
  No browser in the United States is ahead of New York.
- **A phone that ends the tab in the background.** Only a reload was simulated.
- **Many people behind one address.** `discovery` is 120 a minute per IP and the global
  ceiling for visitors is 300 a minute per IP; a campus network shares one budget.
- **The retention sweep run against data, object storage, delivered email, and nginx's
  413.**
- **The three existing suites** were not run, because the tree was changing under them.

## Left on the local board, not by these probes

The board lists 43 roles where the seed makes 40. The three extra are "Worship Leader" at
"Calvary Chapel of Ashburn", published at 09:11:04, 09:11:25 and 09:20:55 UTC on
9 December. No probe here used that name, and every person these probes made was deleted
with their roles. They look like another session's run that did not clean up. The browsing
suite counts the board, so they will turn its counts red until they are removed.
