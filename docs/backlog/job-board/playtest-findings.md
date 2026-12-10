# Job board persona playtests, 10 December 2026

Eight goal-level stories were played against the job board website (`src/Steeple.Jobs.Web`, dev
server on the main checkout, uncommitted work included) at 390×844 and 1440×900. The persona
was told only the goal. Each press was chosen from the screenshot and the accessibility tree
of the screen in front of it, never from the source.

## How it was run

**playtest-lite was not used, and could not be.** Its actor runs only through the Codex CLI's
app-server (`src/model/codex.ts`, `src/model/transport.ts`; the default model is `gpt-6.1-sol`,
and `model.name` picks among Codex models). It has no Anthropic backend, and the brief allowed
persona agents on Opus 5.5 only. The fuller `../playtest` is a hosted platform (control plane,
web app), not something to stand up for one round. Per the brief's fallback, I drove the
stories myself (Opus 5.5, this session). No subagents were started.

- **Instrument.** A small persona driver under `src/Steeple.Jobs.Web/runs/playtest/driver/`:
  `server.mjs` keeps one headless Chrome (Puppeteer 25.4, from `tools/driver.mjs`) with one
  browser profile per session. `pt.mjs` (wrapper `p`) sends one action and prints the page
  afterwards: the address, the scroll, console errors, popups and the accessibility tree,
  with numbered handles for every control. A screenshot is saved for every step.
  `blockExternalProtocols` is installed on every page. The driver also refuses to press any
  `mailto:`/`tel:`/`sms:` link, and aborts such requests. No mail link was pressed. The
  applicant's reply link was read from its `href` only.
- **Stack.** API on :5304 (Development, Postgres `steeple-jobs-dev-pg-e` on :55437, seeded),
  Vite on :5178, both started as detached processes and stopped at the end.
- **Story 3's application.** Made over the API by `driver/apply-as.mjs`, which uses
  `tools/suite.mjs`'s `person()` the way `tools/walk.mjs` does.
- **Where everything is** (not committed; `runs/` is ignored):
  - `src/Steeple.Jobs.Web/runs/playtest/stories.md`: the stories as given.
  - `runs/playtest/notes.md`: the running log.
  - `runs/playtest/fixtures/`: the résumé PDFs, the worship-leader text file and the bad files.
  - `runs/playtest/sessions/<session>/NN-<action>.png`: the screenshots, one per step,
    with a `trajectory.jsonl` per session.
  - Sessions: `seek-d`/`seek-d2` (story 1 desktop), `seek-p` (1 phone), `emp-d`/`emp-d2`
    (2–4 desktop), `emp-p` (2–4 phone), `s5-p`, `s5-d`, `s6-p`, `s7-d2` (seeker errors),
    `s7-e` (employer errors), `s8-p`, `kb-d` (keyboard check).

## Results per story and size

"Actions" counts the persona's presses and typing, not the instrument's re-reads.

| Story | Size | Reached the goal | Actions | Where it hesitated or went wrong |
|---|---|---|---|---|
| 1 Seeker applies | desktop | yes | 15 | "Applicants must agree" with the statement of faith, but the apply form never asks for that agreement (`seek-d2/06`). "What was sent" shows the note and the file name, not the reply address (`seek-d2/11`). |
| 1 Seeker applies | phone | yes | 15 | Same statement hesitation. The phone role page is good: pay, tradition and statement are above the fold, and Apply is pinned (`seek-p/08`). After sending, the row says "Applied" and the role shows the note (`seek-p/18–19`). |
| 2 Employer posts | desktop | yes | 28 | "Kind of role" read "WorshipWorship and music / Nothing matches…" after the persona pressed it and typed. The title had already filled the box, with the caret at 0 (`emp-d2/16`). The text file's first line (the title) shows as a line above the paragraph on Review and on the role (`emp-d2/31`, `/33`). "See the role" shows the owner's version (no Apply), not the seeker's (`emp-d2/33`). |
| 2 Employer posts | phone | yes | 30 | The same pre-fill with the caret at 0 (`emp-p/15`). After choosing the state, no Next appeared anywhere; it showed only after tapping blank space (`emp-p/20`). "$25" and "$30" were accepted as typed. |
| 3 Employer returns | desktop | yes | 5 | None. Account menu, "Roles you posted", the note, "Open Maya-Chen-resume.pdf" in a dialog, then Copy beside the address (`emp-d2/39`, `/41`). Replying means email. The persona stopped at the mail link. |
| 3 Employer returns | phone | yes | 4 | It came in through the employer's email link. That link pointed at `http://localhost:5173/?goto=…`, the venue site's dev port. I replayed the same `?goto` on :5178, where it opened the application directly (`emp-p/37–41`). |
| 4 Employer corrects | desktop | yes | 8 | "Edit the role" opens Review, not the pay, which costs one extra press. The posted screen shows no pay, so checking the change took "See the role" (`emp-d2/49`). Close was immediate and reversible (`emp-d2/53`). |
| 4 Employer corrects | phone | yes | 7 | As on desktop (`emp-p/42–48`). |
| 5 Unsure seeker | phone | yes (decided to apply to the Reston role) | ~19 | There is no Remote filter, so "remote or part-time" cannot be asked. Tapping the "Washington, DC area" pin on the phone map changed the place but showed no role and did not move the map, and a second tap did nothing; only List reached the role (`s5-p/13–14`). "Remote roles 2 roles" in the Where box, chosen with Communications on, landed back on the region with no remote rows (`s5-p/25–26`). The map read "1 role" with two pins drawn (`s5-p/12`). |
| 5 Unsure seeker | desktop | yes | 12 | With no filters, "Remote roles" jumps the list to its Remote band and works (`s5-d/04`). The list beside the map made the pin press harmless. |
| 6 Leaves and comes back | phone only | partly | 12 + 6 | A reload keeps the half-written note. Closing the tab loses it, and the next day the form is empty (`s6-p`). |
| 7 Mistypes everything | desktop only | yes | 38 | Every refusal sits beside its field. Two came late: the website "gracepoint" passed step 1 and Review and was refused only at Publish, which sent the employer back to step 1 (`s7-e/50`). The 6 MB résumé was sent to the server and refused afterwards (422) (`s7-d2`). The misspelt town "Leesbrug" was published. |
| 8 Shared link to a filled role | phone only | yes | 6 | "This role is no longer listed" with Browse roles (`s8-p/01`). The applicant's row says "No longer listed" but cannot be opened (`s8-p/09`). |

## Ranked findings (product)

Each fix changes the thing itself and adds no explanatory sentence. "= audit #n" marks a
finding that `audit-usability.md` already has and this round reproduced independently.

1. **The employer's "New application" email may link to the wrong site.** *(severity 3 if
   production has two origins; verify)*
   - **Evidence.** The dev mailbox message for story 3 linked to
     `http://localhost:5173/?goto=%2Fposted%2F…%2Fapplications%2F…`. That is the venue site's
     dev server, not the job board. Job mail uses the single `Email:WebBaseUrl`
     (`appsettings.Development.json`, `docs/runbooks/email.md`), and that setting belongs to
     the venue site. If the two sites have different origins in production, every employer
     notification lands on the venue site, which has no `/posted` route. That breaks story 3's
     main way back. The release runbook still owes the check "The employer email arrives, its
     link opens the application" (`docs/runbooks/mvp-release.md`).
   - **Change.** Give job mail its own web origin (for example `Jobs:WebBaseUrl`), require it in
     `ProductionConfigurationValidator`, and point the Development value at the job board's
     dev port.

2. **On a phone, a map pin is a dead end.** *(severity 3)*
   - **Evidence.** In Map view, tapping "Washington, DC area, 1 role" set the place and
     highlighted the pin, but no role appeared and the map did not move. A second tap did
     nothing (`s5-p/13`, `/14`). The persona reached the role only through List.
   - **Change.** A pin tap in Map view on a phone should show that pin's rows in a sheet over
     the map's foot, each row opening its role. The map itself stays put, which honours "a
     press never moves the map".

3. **"Remote" cannot be filtered, and the Remote suggestion ignores the filters.** *(severity 2)*
   - **Evidence.** Filters offers Full-time, Part-time, Interim, Bivocational and Contract, and
     nothing for remote (`s5-p/02`). Remote exists only as a place, reached through the Where
     box or the band at the list's foot. With Communications on, the Where box offered "Remote
     roles 2 roles". Choosing it left "Virginia, DC and Maryland" in the box and no remote row,
     with nothing said (`s5-p/25–26`).
   - **Change.** Count every Where suggestion under the active filters, and leave out a
     suggestion that would show nothing. Add "Remote" as a chip in Filters, so that
     "Communications + Part-time or Remote" can be asked. The second needs the owner's ruling
     on whether chips in one group should OR.

4. **On a phone, the pinned Next disappears whenever a box keeps focus.** *(severity 2;
   confirm on a device)*
   - **Evidence.** After the state was chosen, focus was still in Town and nothing on screen
     moved forward (`emp-p/20`). Next came back only after a tap on blank space. In headless
     Chrome there is no keyboard, so this is partly the instrument. On Android, though, the
     Back button hides the keyboard without blurring the box, and that leaves a phone with no
     way forward in sight.
   - **Change.** Hide the pinned bar only while the on-screen keyboard is actually up
     (`visualViewport` height), not whenever an input has focus.

5. **A bad website passes two screens and is refused at Publish.** *(severity 2, = audit #7)*
   - **Evidence.** "gracepoint" passed the Organization step's Next and was not shown on Review.
     Publish answered 422 and sent the employer back to step 1 with "Enter a web address, such
     as https://www.example.org." The employer then had to find Review again (`s7-e/48`, `/50`).
   - **Change.** Apply the server's website rule at the Organization step's Next, and show the
     website on Review.

6. **A résumé over 5 MB is uploaded before it is refused.** *(severity 2, = audit #8)*
   - **Evidence.** A 6 MB PDF showed as chosen. Send uploaded it, the API answered 422, and then
     "That file is over 5 MB. Choose a smaller file." appeared (`s7-d2`). A photo named `.pdf`
     is also refused only after it uploads. That one the server has to judge, but the size can
     be known at once.
   - **Change.** Check the size, and the extension, when the file is chosen, and refuse it
     beside the file there.

7. **The map under covering screens is still in the Tab order.** *(severity 2, accessibility;
   = audit #5 and #4)*
   - **Evidence.** On `/posted` and the posting screens, Tab goes from "Post a role" to the map,
     "Zoom in", "Zoom out" and "Leaflet", all invisible under the pane (`kb-d/11`; the hit test
     at the zoom button finds `.js-pane`). With Filters open, the list behind the sheet stays in
     the accessibility tree.
   - **Change.** Set `inert` on the map wrapper while a pane covers it, and on the board while
     the Filters sheet is open.

8. **A half-written application is lost when the tab closes.** *(severity 1–2; needs a ruling)*
   - **Evidence.** The note survived a reload but not closing the tab (`s6-p`).
   - **Change.** Keeping it longer means storing the note in the browser (localStorage) or on
     the server, which the owner's rule against storing PII in the browser bears on. That is the
     owner's call. If the rule stands, the result is acceptable as it is.

9. **A description pasted with its title repeats the title.** *(severity 1)*
   - **Evidence.** The file's first line, "Part-time Worship Leader", appears as a line above
     the first paragraph on Review and on the role (`emp-d2/31`).
   - **Change.** When the description is read, drop a first line that equals the role's title.

10. **The seeker is told the church requires agreement, but is never asked for it.** *(needs
    a ruling)*
    - **Evidence.** The role says "Statement of faith: Applicants must agree", and the apply form
      neither shows the statement nor records agreement (`seek-d2/06`). The persona hesitated
      at that point in both runs.
    - **Change.** This is product intent, not a defect. Either the application records
      agreement, which adds a step, or the fact stays informational as it is. Owner to rule.

11. **After a role closes, the applicant cannot see what they sent.** *(severity 1, = audit #24)*
    - **Evidence.** The row reads "Calvary Chapel of Ashburn, VA. No longer listed." and does not
      open (`s8-p/09`).
    - **Change.** Keep the row openable, showing the note and the file name as sent.

12. **Checking an edit takes a trip.** *(severity 1)*
    - **Evidence.** After "Your changes are saved.", the posted screen shows no pay or facts, so
      the persona pressed "See the role" to confirm $28–$32 (`emp-d2/49`).
    - **Change.** Show the role's pay and employment line under its title on the posted screen.

### Fixed by other agents while the round ran

The source was being edited during the run, and these two changed under it:

- **The pre-filled "Kind of role" with the caret at 0** (story 2, both sizes). By story 7 the
  step showed "Listed under Youth and students. Change" in place of the box (`s7-e`, step 26
  onward). Story 2 should be re-run to confirm the race is gone.
- **"Applicants must agree" with nothing to read** when the employer gave no link
  (`emp-d2/33`). By story 7 the role showed "Read Steeple's statement" (`s7-e/58`).

## What the instrument did wrong (not the product)

- **Driver hang.** "Read it" opens the church's statement in a new tab, and the driver then hung
  on the background tab. It was fixed (popups are now closed and the page brought to front), and
  the driver was restarted. Restarting cost one re-sign-in in stories 1 and 2. While restarting I
  ran `pkill -f "chrome-headless-shell.*puppeteer"`, which may also have killed another agent's
  suite browser that was running at that moment. If a suite died around 00:47 AEDT, this is why.
- **Stale handles.** Three times I chained presses using handle numbers from a tree that the
  next press had already changed:
  - I typed into "Sign in" on the phone (`seek-p/03`).
  - I pressed "−" for a second "+" (`s5-p/16`). The map zooms correctly (6.5 → 7.5).
  - I pressed "Add a website…" for Next (`s7-e`).
  None of these are product faults. The driver now re-finds a control by role and name when the
  page re-renders.
- **Hot reloads from other agents.** Vite reloaded the page under the persona several times
  (`apply.js`, `role.js`, `browse.js` and others). One step's screenshot is a blank page
  (`s7-d2/06`). Two résumé choices in `s6-p` did not take and were not reproduced afterwards;
  they are counted as reload casualties, not product faults.
- **Paste.** Cmd+V does not paste in headless Chrome, so the description was typed. A real paste
  may behave differently.
- **Missing options.** Puppeteer's accessibility snapshot left out the open "Kind of
  organization" options. They are `role="option"` in the DOM, and were picked by tapping the
  screen instead.
- **Locale and time zone.**
  - The date fields read Day/Month/Year because of the headless locale.
  - "You applied on December 10" against "Posted December 9" comes from this machine running on
    AEDT. US users would see one date.
- **Stub geocoder.** The local API's geocoder placed "Ashburn" and "Leesbrug" near Silver Spring.
  Pin positions and the acceptance of the misspelt town cannot be judged on this stack.
- **Fixture.** The PDF I made runs its line past its own page edge. The viewer is not at fault.
- **Share sheet.** On the phone, `navigator.share` opens a sheet headless Chrome cannot show, so
  "Share" was not judged. "Copy link" on Published was.
- **Prior knowledge.** I read `tools/HARNESS.md` before playing, and it names several on-screen
  labels. The presses were still chosen from the screen, but this was not a blind persona the
  way a separate model would be.
