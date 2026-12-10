# Job board: second correctness and data-loss audit (10 December 2026)

A second adversarial review of the two stories as they stand after phases 15 to 19b: a
seeker finds a role, signs in and applies; an employer signs in, posts a role, later edits
or closes it and reads an application and its résumé. The first audit is
`audit-correctness.md`.

**Result in one paragraph.** Ten defects, each reproduced by a probe: two lose something a
person saved or typed, three show something untrue, one leaves a screen stuck until the
person leaves it, four are cosmetic. None is a security defect: every owner and applicant
route refused the wrong account and the signed-out caller, and the résumé path held against
renamed, oversized and hostile files. None of the first audit's 17 defects has come back.

| Seriousness | Count | Defects |
|---|---|---|
| data loss | 2 | 1, 3 |
| wrong data | 3 | 2, 4, 5 |
| security | 0 | |
| stuck | 1 | 6 |
| cosmetic | 4 | 7, 8, 9, 10 |

## What was audited

- Commit `ccafd98` plus the uncommitted working tree between 00:30 and 01:30 AEDT on
  10 December 2026. Other sessions were editing the tree throughout. Every probe that went
  red was run a second time at 01:11 against the tree as it then stood, and reproduced. Line
  numbers are the files' at 01:30.
- The API was the build in `/tmp/steeple-api-19a.fnv4qo` (made 23:04 on 9 December), on
  port 5302 against the Postgres container `steeple-jobs-dev-pg-c`; the page was the dev
  server on port 5176 serving the working tree.
- **Not audited at runtime:** the API changes of phase 19c (the statement of faith asked of
  an applicant, the "Application sent" letter to the applicant, a typed name's limit).
  Their source was saved at 01:02, after the API build the probes ran against. The page
  half of that work was already in the tree, so the seeker's screens ran ahead of the API
  for some of the audit. The probes here use roles that ask for no statement.

**The probes.** Two scripts under `src/Steeple.Jobs.Web/runs/review-probes-2/` (not
committed), built on `tools/suite.mjs`, so the people they make are deleted when a run
ends. A `FAIL` line is a defect in this report. Their output as run is beside them.

```bash
cd src/Steeple.Jobs.Web
export STEEPLE_JOBS_BASE=http://localhost:5176 STEEPLE_API_ORIGIN=http://localhost:5302 STEEPLE_JOBS_PG=steeple-jobs-dev-pg-c
export STEEPLE_JOBS_API_START="cd /tmp/steeple-api-19a.fnv4qo && ASPNETCORE_ENVIRONMENT=Development ConnectionStrings__SteepleDb='Host=localhost;Port=55435;Database=steeple;Username=steeple;Password=steeple_dev_pw' /usr/bin/env Flags__jobs.front_door=true /usr/local/share/dotnet/dotnet Steeple.Api.dll --urls http://localhost:5302"
/opt/homebrew/bin/node runs/review-probes-2/web-probes.mjs --group orgStale   # one group; --list names them
/opt/homebrew/bin/node runs/review-probes-2/api-probes.mjs
```

| Output file | What it holds |
|---|---|
| `web-probes-1.out` | The first nine browser groups |
| `web-probes-2.out`, `web-probes-3.out` | `orgStale`, `letterLink`, `saveRace` |
| `web-probes-4.out` | The seven red groups of the first run, run again at 01:11 |
| `api-probes-1.out`, `api-probes-2.out` | The API groups (the first run has the résumé group; the second has the other four after three mistakes in the probe itself were corrected) |
| `old-web-probes-a.out`, `old-web-probes-b.out` | The first audit's 22 browser groups, run again |
| `suite-apply.out`, `suite-post.out` | The project's own `tools/apply-test.mjs` and `tools/post-test.mjs`, run once each |

## Defects, most serious first

### 1. A role begun earlier puts the organization's old details back (data loss)

**What a person does.** An employer with one role posted presses "Post a role", looks, and
leaves it for later. In the same tab they open the posted role, press "Edit the role",
correct the organization's website and its "about" paragraph, and save. Later they go back
to "Post a role", finish the role they began and publish it.

**What happens.** The organization's website and "about" go back to what they were before
the correction, on the new role and on every role already posted for that organization,
including their public pages. Nothing says so. Review does print the old paragraph, among
everything else, without marking it as different from what is stored.

**What should happen.** A role begun earlier should carry the organization as it is now,
unless the person changed those details in this role.

**Probe.** `web-probes.mjs` `orgStale` (`web-probes-2.out`). The probe fills the rest of the
second role by writing title, hours, place and description into the role the page kept; it
does not touch the organization's fields, and prints them first.

```
the organization after the edit is saved: {"website":"https://new.example.org","about":"The about, corrected.","roles":["First role"]}
the organization in the role the page kept: {"website":"https://old.example.org","about":"The about as first written."}
Review says of the organization: Edit the organization Stale Chapel-mxg7dkxwtj Church The about as first written. old.example.org
the organization after the second role is published: {"website":"https://old.example.org","about":"The about as first written.","roles":["Second role","First role"]}
the FIRST role’s public page now says: {"website":"https://old.example.org","about":"The about as first written."}
FAIL publishing a role begun earlier leaves the corrected organization details alone
```

**Cause.** `src/Steeple.Jobs.Web/src/ui/post.js:269` (`begun`) copies the organization's
kind, tradition, website and "about" into the new role once, when it is begun, and the role
is kept in the tab (`draftStore.save`, line 275). Picking it up again (`arrive`, lines
237 to 240; `begin`, lines 258 to 260) restores that copy as it was. `POST /jobs` then
writes the organization from the role's copy
(`src/Steeple.Api/Services/Jobs/JobPostingService.cs:239`, `Describe`, lines 388 to 402),
which is the API working as documented: an organization is one record shared by its roles.

**Smallest fix.** When a kept new role is picked up and the account is read, bring its
organization up to date the way an edit already does for a role (`takeServerRole`, lines
130 to 141): for each of kind, tradition, website and about, if the role's value still
equals what it was when the role began (`p.base` holds that), take the account's current
value for the organization named by `draft.pick`.

### 2. A corrected organization name is thrown away and the page says "Published" (wrong data)

**What a person does.** They press Publish on a poor connection. The role reaches Steeple
but the answer is lost, and so is the page's follow-up read of their roles. The page says
"Couldn’t reach Steeple. Check your connection and try again." Looking at Review they see
the organization's name is misspelt, correct it, and press Publish again.

**What happens.** The page says **Published**. The role is public under the misspelt name,
and its address carries the misspelling. The name of a posted role cannot be changed
afterwards (the API refuses), so the only way out is to close it and post again, and the
person has no reason to think they need to.

**What should happen.** Either the role is published under the corrected name, or the
person is told it was published under the first one.

**Probe.** `web-probes.mjs` `orgName` (`web-probes-1.out`, again in `web-probes-4.out`).

```
the first publish reached the API and answered: 201
the page says: Couldn’t reach Steeple. Check your connection and try again.
Review now names: Grace Chapel t-mxg7hsfnej
the screen after the second Publish: published: Published Sexton Pay not stated Grcae Chapel t-mxg7hsfnej, Leesburg, VA …
requests the page made: ["POST /jobs organization=Grcae Chapel t-mxg7hsfnej","PATCH {\"organization\":{\"name\":\"Grcae Chapel t-mxg7hsfnej\",\"kind\":\"church\",\"tradition\":null,\"website\":null,\"about\":null}}"]
the roles the API holds: [{"title":"Sexton","employer":"Grcae Chapel t-mxg7hsfnej","slug":"sexton-grcae-chapel-t-mxg7hsfnej-439843","status":"open"}]
FAIL the published role carries the organization name as corrected: ["Grcae Chapel t-mxg7hsfnej"]
```

**Cause.** `src/Steeple.Jobs.Web/src/data/draft.js:269`: `changes()` always sends the
stored name, which is right for an edit (the API refuses a new name) and wrong here.
`correct()` (`src/Steeple.Jobs.Web/src/ui/post.js:1000` to `1003`) uses it to bring the
role an unanswered attempt made up to the corrected one, from `publish()` (lines 1024 to
1041). The same blind spot is in the check at lines 1050 to 1051, which treats a role that
differs only in its organization's name as the one just sent.

**Smallest fix.** In `publish()`, when the role an earlier attempt made has an
organization name that differs from the role being published by more than capitals, do not
patch it: close it (`POST /jobs/{id}/close`) and publish the corrected role under a new
key. Treat a name difference as "not current" at line 1050.

### 3. A name typed on the apply form is lost on reload (data loss, one field)

**What a person does.** Someone whose account has no name (Apple can hide it) types their
name and a note on the apply form, then reloads, or the phone drops the tab and restores
it.

**What happens.** The note comes back. The name is empty.

**What should happen.** The name comes back with the note.

**Probe.** `web-probes.mjs` `nameReload`.

```
after a reload: {"name":"","note":"A note that a reload keeps."}
FAIL the name typed survives the reload: got "", wanted "Ruth Abernathy"
```

**Cause.** `src/Steeple.Jobs.Web/src/ui/apply.js:59` to `69` (`keep`) stores the note, the
other reply address and the statement tick, and `own` (lines 73 to 86) takes back only
those.

**Smallest fix.** Store `name` beside them and take it back in `own`. This may have been
left out on purpose: `tools/apply-test.mjs` (group `kept`) asserts that what is kept holds
"nothing else about the person", so the fix needs that assertion changed, and it is the
owner's call. The reply address, which is kept, says more about a person than their name.

### 4. "Your application wasn’t sent" when it was (wrong data)

**What a person does.** They press "Send application" as the connection drops. The
application reaches Steeple; the answer does not, and the page's check of their
applications fails as well.

**What happens.** The page says "Couldn’t reach Steeple, so your application wasn’t sent.
Check your connection and try again." The application is stored and the employer has been
emailed. Sending again once online is handled well: the role says "You applied on
December 10" and no second application is made. The harm is the false sentence, and a
person who gives up there believes they have not applied.

**What should happen.** The page should not say the application was not sent unless it
knows. Posting already holds to this (`post.js:965`: "neither sentence says it was not").

**Probe.** `web-probes.mjs` `applyLostRead`.

```
applications the API holds for the seeker: ["Lost read role"]
the page says: Couldn’t reach Steeple, so your application wasn’t sent. Check your connection and try again.
FAIL the page does not say the application wasn’t sent when it cannot know
after Send again, online: Close Lost read role Lost Read Church-mxg7gkkdgo, Leesburg, VA You applied on December 10 Copy link Sent by a suite. cv.
```

**Cause.** `src/Steeple.Jobs.Web/src/ui/apply.js:351` to `355`: after a lost answer the
page reads the account again and looks for the application, but a failed re-read leaves
the account marked ready with its old contents (`src/Steeple.Jobs.Web/src/data/account.js:95`),
so "the read failed" and "it is not there" look the same. The sentence is at
`apply.js:404`.

**Smallest fix.** Change the sentence at line 404 to "Couldn’t reach Steeple. Check your
connection and try again." A request that never answered can never be known not to have
arrived.

### 5. The owner's own role page says "No applications yet" when there is one (wrong data)

**What a person does.** An employer is signed in with the board open. Someone applies.
The employer opens their own role from the board.

**What happens.** The role says "This is your role. No applications yet." "Roles you
posted" says "1 application" for the same role a moment later.

**What should happen.** The two agree, or the role page gives no count.

**Probe.** `web-probes.mjs` `ownCount`.

```
own role, opened from the board after an application arrived: No applications yet.
Roles you posted says: Live on Steeple. 1 application.
FAIL the owner’s role page counts the application the API holds: got "No applications yet.", wanted /1 application/
```

**Cause.** `src/Steeple.Jobs.Web/src/ui/role.js:166` to `168` prints
`own.applicationCount` from the account as it was last read, which for the board is at
sign-in. Nothing reads it again when an own role is opened.

**Smallest fix.** Read the account's roles again (`refreshJobs()`) when a role the account
owns is opened, as "Roles you posted" does on arriving. Or drop the count from that line
and leave "See applications".

### 6. Closing a role while its applications load leaves "Loading applications" for good (stuck)

**What a person does.** On a slow connection an employer opens a role under "Roles you
posted" and presses "Close the role" before its applications have appeared.

**What happens.** The role closes. Where the applications should be, the page says
"Loading applications" and stays that way. Leaving the role and coming back shows them.

**What should happen.** The applications appear when their read answers.

**Probe.** `web-probes.mjs` `closeRace` (the read of applications is held for 2.5 seconds).

```
applications while they are being read: Loading applications
six seconds after closing: Race role Closed on December 10, 2026. It is off the board until you reopen it. 1 application. The role is closed and off the board. Edit the role Reopen the role Loading applications
FAIL the application is listed once the read has answered: Loading applications
after leaving and coming back: Race Seeker
```

**Cause.** `src/Steeple.Jobs.Web/src/data/account.js:186`: `loadReceived` drops its answer
when anything was written since it asked (`tookJob`, line 163, counts as a write), having
already set the role's applications to "loading" at line 183. Nothing asks again
(`src/Steeple.Jobs.Web/src/ui/posted.js:246`).

**Smallest fix.** Closing a role does not change its applications, so `loadReceived`
should drop an answer only when the account changed: take the second argument `once`
passes (`sameAccount`, as `load` does at line 82) instead of `current`.

### 7. A slow "Save changes" pulls the person out of another role's edit (cosmetic)

**What a person does.** They save an edit to Role A on a slow connection and, without
waiting, open Role B's edit and start typing.

**What happens.** When Role A's save answers, the page jumps to Role A under "Roles you
posted" with "Your changes are saved." What was typed for Role B is kept and is there when
its edit is opened again, so nothing is lost.

**What should happen.** The save is recorded and the person stays where they are.

**Probe.** `web-probes.mjs` `saveRace` (the save is held for 5 seconds).

```
while typing in Role B’s edit: {"address":"/post?edit=b38e6601-…","step":"role"}
six seconds later, having pressed nothing: {"address":"/posted/f21f7836-…","step":"list","text":"Role A, retitled Live on Steeple. No applications yet. Your changes are saved. See the role Edit the role Clos"}
FAIL the person is still where they were typing when Role A’s save answers
Role B’s edit, opened again, has the title: Role B, half typed
```

**Cause.** `src/Steeple.Jobs.Web/src/ui/post.js:1078` to `1083`: after the save answers,
`leave` (lines 1067 to 1071) clears whatever is on the posting screen and goes to the saved
role, without checking that the screen is still the edit that was saved. `publish()` makes
that check (line 1041).

**Smallest fix.** After `await jobsApi.editJob(…)`, always record the result (`tookJob`,
`refreshJobs`, forget Role A's kept edit) and only clear the screen and navigate when
`S.post === p`.

### 8. A file over 5 MB is uploaded whole before the form says it is too large (cosmetic)

**What a person does.** They choose a 9 MB or 20 MB résumé and press Send.

**What happens.** Nothing is said when the file is chosen. The whole file is uploaded, the
API refuses it, and then "That file is over 5 MB. Choose a smaller file." appears beside
the file. The note is kept. On a phone connection that is a long wait for a refusal the
page could have given at once.

**What should happen.** The form refuses the file when it is chosen, as the API will.

**Probe.** `web-probes.mjs` `bigFile`.

```
9 MB chosen, before Send: (nothing said)
9 MB after Send: {"besideTheFile":"That file is over 5 MB. Choose a smaller file.","underTheForm":"","noteKept":"A note."}
20 MB chosen, before Send: (nothing said)
20 MB after Send: {"besideTheFile":"That file is over 5 MB. Choose a smaller file.","underTheForm":"","noteKept":"A note."}
upload requests made for files the page could have refused itself: 2
FAIL a file over 5 MB is refused before it is uploaded: 2 uploads
```

**Cause.** `src/Steeple.Jobs.Web/src/ui/apply.js:281` to `296` (`check`) and the file
chooser at line 444 look at whether a file was chosen, never at its size.

**Smallest fix.** In `check`, `if (a.file && a.file.size > 5 * 1024 * 1024) errors[q.id] = TOO_LARGE;`
and run the same test when a file is chosen. The kind of file still has to be judged by
the API, which reads its bytes.

### 9. Reloading "Published" shows an empty new role (cosmetic)

**What a person does.** They publish a role and reload the Published screen.

**What happens.** A new, blank role's first step, with no sign of the role just published.
The role itself is safe (one role exists).

**What should happen.** The published role, or "Roles you posted".

**Probe.** `web-probes.mjs` `publishedReload`.

```
Published, then a reload: {"step":"role","sheet":"Posted elsewhere? Fill in from its link Step 2 of 5 The role For Reload Org p-mxg7horuzj C"}
FAIL a reload of Published still shows the role that was published
```

**Cause.** `src/Steeple.Jobs.Web/src/ui/post.js:977`: `published()` forgets the kept role,
so after a reload `arrive()` (lines 237 to 247) finds nothing to show and begins a new one.

**Smallest fix.** In `arrive()`, when the history entry is the Published step and no
published role is held, go to "Roles you posted" instead of beginning a new role.

### 10. The letter's link, followed on the wrong account, explains nothing (cosmetic)

**What a person does.** An employer with two Steeple accounts follows "Read the
application" from the email and signs in with the one that did not post the role.

**What happens.** "Roles you posted. Roles you post appear here with their applications.
Post a role." The address still names the other account's role. Nothing of the application
is shown, which is right, but nothing says why it is not there. (An account that has
roles of its own is told "Role not found".)

**What should happen.** A sentence that the role is not on this account.

**Probe.** `web-probes.mjs` `letterLink` (`web-probes-3.out`). Its assertions pass; the
finding is the screen it prints.

```
another account, signed in from the same link: {"address":"/posted/efa3ac35-…/applications/c5868618-…", … "page":"Steeple Back to all roles Roles you posted Roles you post appear here with their applications. Post a role …"}
```

**Cause.** `src/Steeple.Jobs.Web/src/ui/posted.js:133` to `138`: the empty state is shown
whenever the account has no roles, whatever role the address asked for; the "Role not
found" screen (line 278) is reached only past `if (!account.jobs.length) return null;`
(line 272).

**Smallest fix.** Show "Role not found" when the address names a role and the account has
none.

## Unproven suspicions

None of these was reproduced. Each is a reading of the code, or one half of a path.

1. **A replay can call a closed role "Published".** The API half is proven
   (`api-probes.mjs` `idem`: `a replay after the role was closed: [200,"closed"]`) and
   `post.js:1041` shows Published for any answer. The page half was not driven: it needs a
   lost answer, a failed read of the roles, the role closed in another tab, then Publish
   again.
2. **Closing dates use the browser's day, not New York's** (`data/vocab.js`, `today()`).
   Late in the evening on the west coast the form would allow a date the API then refuses
   beside the field. This machine is on Sydney time, so the opposite case showed in passing
   (dates printed as December 10 while New York was on December 9); it was not probed.
3. **Pay outside the form's "sensible" range blocks saving any edit** of a role whose pay
   came from somewhere else, such as an import or the seed (`data/draft.js`, the check used
   by `problems()`).
4. **A very large upload on a slow line behind nginx** may be cut off and reported as
   "check your connection" rather than "over 5 MB". Not testable without the production
   proxy. Fixing defect 8 removes the case.
5. **`madeBy` recognises "the role this attempt made" by title and organization**
   (`post.js:992` to `997`). A role with the same title for the same organization,
   published from another tab after the attempt began, would be taken for it and patched.
6. **The first read of an account is taken even if something was written meanwhile**
   (`account.js:82`): a role published or an application sent during that first read could
   be missing from the lists until the next read.
7. **"Already applied" followed by a failed account read** may return to a role page that
   still offers Apply.
8. **A legacy `.doc` is recognised by the words "WordDocument" inside a compound file**, so
   another kind of compound file containing them would pass. It would be stored as a Word
   file and only ever served as a download with `nosniff`, so the exposure is small.
9. **Phase 19c on the API** (see "What was audited") was not run. `tools/apply-test.mjs`
   went red in 13 assertions against the older API build, all of them about that work: the
   "Application sent" letter to the applicant, the statement shown on a role, the tick kept
   with the note, and three waits that follow from those. That is consistent with the page
   and the suite being ahead of the build, but it was not proven, so treat the apply suite
   as owed a run against a current API.

## What was tried and held up

### The first audit's defects

All 22 of its browser groups were run again (`old-web-probes-a.out`, `old-web-probes-b.out`).
No defect has returned. Six groups are red, none for a defect.

| Group | Result | Note |
|---|---|---|
| `editDrops`, `expiry`, `replay`, `truncate`, `stale`, `twoTabs`, `expiredEdit`, `doublePress`, `reloadEdit`, `reloadDraft`, `reads`, `keys`, `reloadEditRate`, `slowUpload`, `tabs`, `editOther` | green | `reloadEditRate`: 0 of 6 reloads lost an edit, on desktop and phone. `slowUpload`: 4 MB at 1 Mbit/s sent in 34 s |
| `applyLost` | red, **probe no longer matches the UI** | It presses `#js-apply`, which a phone no longer shows (`#js-apply-foot` now). The behaviour is covered by `tools/apply-test.mjs` (`"Back to the role" then Apply keeps the note and the file`), which passed |
| `applyOther` | red, **probe no longer matches the UI** | The reply address is behind "Use another email for this application". Covered by `apply-test.mjs` groups `keys` and `account`, both green |
| `website` | red, **probe no longer matches the UI** | It waits for the Start step, which is gone. Its assertions about the website passed first |
| `xss` | red, **probe no longer matches the UI** | It presses the reply panel, which is gone. Its three injection checks passed with nothing flagged first |
| `startWipes` | red, **probe no longer matches the UI** | It presses `#js-prev` on the Start step, which is gone. `tools/post-test.mjs` `startWipes` is green |
| `applyTimeout` | red, **the probe's own race** | It fails the page's request at once, so the page's re-read runs before the probe's own application is stored. Following it up led to defect 4 |

### Authorization (`api-probes.mjs` `authz`, green)

```
account B on A’s role: {"patch":404,"close":404,"reopen":404,"applications":404,"resume":404}
an applicant on the role applied for: {"patch":404,"close":404,"applications":404,"ownResume":200,"othersResume":404}
signed out: {"publish":401,"patch":401,"close":401,"mine":401,"sent":401,"applications":401,"resume":401,"apply":401}
keys of a received application: ["id","appliedAtUtc","applicantName","replyEmail","note","extra","resume"]
after the second seeker deletes their account: {"deleted":204,"tokenAfter":401,"resumeForOwner":404}
```

Also held: an employer cannot read a résumé the same person sent to a different employer
(404), and each account's lists hold only its own roles and applications.

### What PATCH allows (`api-probes.mjs` `patch`, green)

- Sending `id`, `slug`, `status`, `applicationCount` and the three instants changes none
  of them.
- Renaming the organization is refused (422 on `organization.name`).
- A closed role given a future closing date stays closed and off the board:
  `{"status":200,"roleStatus":"closed","public":404}`.
- A role Steeple took down cannot be brought back by its owner, by edit or by reopen, and
  cannot be applied to: `{"edit":"takenDown","reopen":409,"public":404,"apply":404}`.
- Two edits at the same moment to different fields both land.
- Ten malformed bodies (an array, text, a number, null, wrong types) each answer 400.

### What the idempotency key allows (`api-probes.mjs` `idem`, green)

```
one key: {"first":[201,"First under the key"],"replayOtherBody":[200,"First under the key"],"replayEmptyBody":[200,"First under the key"],"otherAccount":[201,"B under A’s key",false]}
a replay of the 20th with 20 listed: [200,"Role 20"]
the 20th and the 21st: [201,422,"too_many_roles"]
```

A key belongs to its account: another account using the same key publishes its own role
and is never shown the first account's. A replay never makes a second role, whatever body
it carries. The one loose end is suspicion 1.

### The résumé (`api-probes.mjs` `resume`, green)

| File sent | Answer |
|---|---|
| Exactly 5 MB | Stored |
| 5 MB and one byte | 422 "That file is over 5 MB. Choose a smaller file." |
| A picture named `resume.pdf`, sent as `application/pdf` | 422 unsupported file |
| A program named `cv.pdf`; a zip that is not a Word file named `cv.docx`; an empty file | 422 each |
| A PDF named `cv.docx` | Stored and served as `cv.pdf`, `application/pdf` |
| A Word file named `invoice.pdf.exe` | Stored as `invoice.pdf.exe.docx`, always a download (`attachment`) |
| HTML behind a `%PDF-` first line, sent as `text/html` | Served as `application/pdf` with `nosniff`, never as HTML |
| A name with `../`, a line break and `Set-Cookie:` in it | Stored as `passwdSet-Cookie x=1.pdf`; the header is intact |
| A 300-character name | Cut to 200 |

Every download carried `x-content-type-options: nosniff` and
`cache-control: private, no-store`. Who can fetch one is in the authorization block above:
the applicant, the role's owner, nobody else, and nobody once the applicant's account is
deleted.

### The employer's letter (`api-probes.mjs` `mail`, `web-probes.mjs` `letterLink`)

The "New application" letter goes to the employer only. It names the applicant and the
role, and carries no note, no reply address and no file name. Its link
(`/?goto=%2Fposted%2F{role}%2Fapplications%2F{application}`), followed signed out, asks for
sign-in and then lands the employer on that application with its note. Another account
following it is shown nothing of the application (and defect 10).

### In the browser (`web-probes.mjs`, green)

- `resize`: the apply form keeps its note, file and other reply address from a wide window
  to a 390-pixel one and back; a posting step keeps its step and text; a double press on
  Send makes one request and one application.
- `applyExpiry`: when the session is refused at Send, nothing of the note is drawn on the
  signed-out screen; the same person signs in again and finds the note, the file and Send
  intact, and it sends once.

### The project's own suites, run once

- `tools/apply-test.mjs`: 641 assertions passed, 13 failed, in 16 groups. All 13 concern
  phase 19c (suspicion 9). The groups about a lost answer, a slow upload, whose note is
  whose, a typed name, the account menu, an own role and an unlisted role (`lost`, `slow`,
  `keys`, `name`, `account`, `own`, `unlisted`) are green.
- `tools/post-test.mjs`: 1,064 assertions passed, 3 failed, in 20 groups. Neither kind of
  failure is a defect in posting:
  - `mail` stopped on a browser timeout after 218 seconds, with the machine's load near 40.
    Run alone straight afterwards it was green, 124 of 124 (`suite-post-mail.out`).
  - `back` failed twice on wording: the suite expects "Back to all roles" and the page
    said "Back to roles". `ui/posted.js` was saved by another session at 01:27, during the
    run, so the suite and the page disagree about a change still in progress.
  - The groups that guard the first audit's fixes (`startWipes`, `stale`, `expiry`,
    `reloadEdit`, `replay`, `twoTabs`, `truncate`, `expiredEdit`, `editDrops`, `editOther`)
    are green.
