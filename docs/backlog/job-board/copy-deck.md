# Job board — copy deck

Final user-facing copy for `Steeple.Jobs.Web`, the server-rendered role page (`RoleDocumentRenderer`), the job-board API errors, and the two emails. Built against [`design.md`](design.md) §17 and the `user-facing-copy` rules.

Conventions applied across every table:
- **American spelling** (`organization`, `nonprofit`, `Savior`, US dates `January 15, 2027`).
- **Sentence case** on every heading, label, button, option, and page title.
- **Punctuation**: full stops on sentences, none on labels, headings, or buttons; no exclamation marks, no semicolons, no ellipses, no middle-dot strings (`A · B`), no arrows on buttons; typographic apostrophes (`’`) and quotation marks (`“` `”`) in web copy, matching the existing bundle.
- **Markers in Final**: `(removed)` where `design.md` §17 removes the element; `(unchanged)` where the current string is already plain, accurate, and needed.

## 13 December 2026 — Board and forms (§17.29)

- Without listings, show “Church and ministry jobs”, the region, “There are no open roles
  right now. Hiring for your church, school or ministry?” and “Post a role for free” once.
- With listings, “Search roles or organizations” and “Clear search”. Omit “Pay not stated”
  from list rows. Keep “Not stated” on the role.
- Posting keeps “Pay (optional)” alone. Résumé selection shows “PDF or Word, up to 5 MB”.
- “Application sent” says “{Organization} has your application and will email {replyEmail}
  if they want to talk.” Only when the account email differs, add “Confirmation emails
  go to {accountEmail}.” This replaces Round 2 and the audit pass below.
- On Review and Published, “Applications appear under Roles you posted. Steeple emails
  a link to {accountEmail}.” In the empty application list, “Applications appear here.”
  replaces the first sentence. Omit the email sentence without an account address.

## 0. Rulings on this deck (9 December 2026)

The deck was drafted by Gemini 4 Neon against an earlier §17. Where a row below disagrees
with this section or with `design.md` §17 as it stands now, this section and §17 win.
Everything not named here ships as its row says.

**Kept as they are now (the row's Final is overruled)**
- The header pill: "Post a role for free" on desktop, "Post a role" on a phone. The empty
  board's button stays "Post a role for free". Free is the point of the site.
- "Show on the map" and "Map of {n} roles near here".
- "Back to the role", and "Edit the role", "Edit the pay and dates", "Edit the
  description", "Edit the organization". Dropping "the" reads like a telegram.
- "Send application" (busy: "Sending").
- "Seekers look at pay first." under Pay (§17.5).
- The description box's placeholder.

**Apply form (§17.4 as amended)**
- Screen heading: "Apply". Note label: "Your note". Note placeholder: "A few lines on why
  this role and what you would bring." Résumé label: "Résumé"; beside the button: "PDF or
  Word".
- No "Sending as" line. Above Send: "{employer} sees your name, {replyEmail}, your note
  and résumé. Nothing else." then the text button "Change email". With the address open
  for editing, or when the account has none, the input's label is "Reply email" and the
  sentence reads "{employer} sees your name, email address, note and résumé. Nothing
  else."
- Pressed with something missing: "Write a note." and "Add your résumé." beside their
  fields.

**Statements**
- Organization step: the label above Steeple's two sentences is "Every organization on
  Steeple confirms this". The tick keeps its words ("I confirm, on behalf of our
  organization, that this is what we believe."). "Statement of belief" is its name in the
  Still needed list and in "Confirm the statement of belief to continue."
- Pay and dates: tick "Applicants must agree with our statement of faith"; under it while
  ticked, label "Link to your statement of faith (optional)", placeholder "https://". A
  value that is not an http or https address, on the client and from the server: "That
  isn’t a web address. Copy the link from your statement’s page."
- Role page, Review and the server-rendered page: label "Statement of faith", value
  "Applicants must agree", then the link "Read it" when there is one.

**New strings §17 added after the draft**
- A role applied for, in its row on the board: "Applied".
- An applied role: "You applied on {day}", then the note as written, then the résumé's
  file name. No sentence about what the employer has.
- The role step when the title settles the kind: "Listed under {kind}." and the text
  button "Change".
- An application as its employer reads it: the applicant's address with the text button
  "Copy" (after a press, "Copied" for two seconds). "Reply by email", its panel and
  "Copy address" are removed. "A résumé is the file its sender chose…" is removed.
- Remote role on the role step: the two labels become "Head office town (optional)" and
  "State (optional)", and the sentence under them is removed.

**Answers to §4**
1. Signed out, `/post` has one heading, "Post a role for free", then the sign-in buttons.
   "Sign in to post a role" is not shown. Apply signed out is headed "Sign in to apply".
   `/applied` and `/posted` signed out keep their own name as the heading and the buttons
   under it; the header's own dialog is headed "Sign in".
2. The links read "Terms" and "Privacy policy" on the job board. `terms.html` keeps its
   title.
3. "Send application".
4. Yes: the "Reply email" input is open and the sentence names no address.
5. "Applications appear under Roles you posted."
6. Yes: reopening uses the same native date input as Pay and dates, and the format
   sentence goes.
7. "nonprofit"; no Oxford comma.

**§3, proposed cuts: all accepted except the description placeholder.** The foot of the
list ("Hiring? Post a role for free…") is removed whole.

**Added with the audit's data-loss fixes (build plan, Phase 18 second half). Not in the
rows below; worded by the builder to this deck's rules, for the owner to change.**
- The account menu's question before signing out: "You have a role you haven’t
  published. Sign out and discard it?" and, while editing, "You have changes you haven’t
  saved. Sign out and discard them?", each with "Sign out" and "Cancel".
- Under a field that is over its limit: "{n} characters over the limit of {limit}."
  ("1 character over the limit of 160.").
- On Review, once, when the role was changed in another tab: "This role was changed
  somewhere else while you were editing. Your unsaved changes are kept, so check the role
  before you save."
- After an edit that lists a role again: "Your changes are saved. The role is back on the
  board."
- A closing date in an edit or the reopen question: "Choose a closing date that hasn’t
  passed." and "Choose a closing date within a year."
- `post.js` `refused` (`timedOut`) is "Steeple took too long to respond. Try again in a
  moment.", not the row's "Check Roles you posted before trying again": the page now
  reads the person's roles itself before it says anything. "Couldn’t reach Steeple, so the
  role wasn’t published. Check your connection and try again." is said only when that
  read answered and the role was not there; otherwise "Couldn’t reach Steeple. Check your
  connection and try again."

**Round 1 (design §17.10). Drafted by Gemini 4 Neon from the round 1 findings, ruled on
9 December. These overrule the rows below and the rulings above where they differ.**
- The text button that was "Fill in from a link": "Already posted this role? Paste its
  link". It sits above the step's heading, so it belongs to the posting and not to the
  organization. The box it opens has a visible label, "Link to this role’s page", and the
  placeholder `https://`.
- The applicant tick: "Applicants must agree with {Organization}’s statement of faith".
  A name that ends in "s" takes the apostrophe alone ("Grace Ministries’ statement of
  faith"). The box under it stays "Link to your statement of faith (optional)".
- On Review above Publish, and on Published: "When someone applies, Steeple emails
  {address} a link to their note and résumé." It replaces "Applications will be emailed to
  {address}."
- The foot of the apply form keeps "{Organization} sees your name, {email}, your note and
  résumé. Nothing else." The text button under it is "Use another email for this
  application" (was "Change email").
- Kinds of role: "K–12 teacher" (was "Teacher") and "Seminary and college faculty" (was
  "Faculty"), wherever the names show: the filter chips, "Listed under {kind}." and the
  server's text. Kind of organization: "Denominational offices" in the filters and
  "Denominational office" where one is named (was "Denominations" / "Denomination").
- The back link that begins "Roles you applied for" and "Roles you posted": "Back to
  roles".
- The subject of the email an employer opens from an applicant's address: "Your
  application for {Role title} at {Organization}".
- Review's last edit link: "Edit the organization".

**Round 2 (design §17.11). Drafted by Gemini 4 Neon after the owner's rulings of
10 December, ruled on the same day. These overrule everything above and below where they
differ. The site has one statement of faith, Steeple's, and it is always called "the
statement of faith": "statement of belief" is retired wherever it is still written,
including the API's sentences.**
- Organization step. Label above the quoted statement: "Steeple’s statement of faith".
  The tick under it: "Our organization agrees with this statement".
- The role step. The tick: "Applicants must agree with Steeple’s statement of faith".
  Under it, the same control the role page has, which opens the statement in place.
- The statement fact on the role page, on Review and on the server-rendered page. Value:
  "Applicants must agree". The control that opens the statement under the row: "Read
  Steeple’s statement"; while it is open: "Hide the statement".
- Apply form, for a role that asks. Label above the quoted statement: "Steeple’s statement
  of faith". The tick: "I agree with this statement". Under the tick after a Send without
  it: "To apply, you need to agree with this statement."
- The API's sentences. Applying without the version (`422 affirmation_required`): "To
  apply, you need to agree with this statement." Applying or posting with an old version
  (`400 invalid_statement`): "The statement of faith has changed. Reload the page and read
  it again." Posting without it (`422 affirmation_required`): "Confirm the statement of
  faith to continue."
- The link button on the first posting step: "Posted elsewhere? Fill in from its link"
  (was "Already posted this role? Paste its link"). Its box keeps "Link to this role’s
  page".
- Under the pay boxes: "Applicants look at pay first." (was "Seekers look at pay first.").
- The back link on "Roles you posted" and "Roles you applied for", and the button on
  "Application sent": "Back to all roles".
- "Application sent": "{Organization} has your application and will email {replyEmail} if
  they want to talk. Steeple sent a confirmation to {accountEmail}." The second sentence is
  left out when the account has no email address. Under it, what was sent (the note and
  the file's name) as plain text, not as inputs.
- The applicant's confirmation email. Subject: "Application sent: {Role title} at
  {Organization}". Body, plain text:

      You applied for {Role title} at {Organization} on {date}.

      {Organization} has your note and résumé. If they want to talk, they will email {replyEmail}.

      See what you sent on Steeple: {url}

  The date reads as "December 10, 2026".
- The application an emailed link points to carries no word. It is marked by the bar at
  its left that a current row has.

**Audit pass (design §17.12). Drafted by Gemini 4 Neon, ruled on 10 December. Two short
sentences are used where the draft joined them with ", so".**
- Apply form, when Steeple could not be reached and the page could not check whether the
  application arrived: "Couldn’t reach Steeple. Check your connection and try again."
  Never "wasn’t sent" in that case.
- Inside the pinned bar on Review, when the server refused for a reason the page cannot
  name: "Couldn’t publish the role. Try again." and, on an edit, "Couldn’t save your
  changes. Try again."
- An emailed link opened on an account that did not post the role. Heading: "Not on this
  account". Sentence: "You’re signed in as {email}. Sign in with the account that posted
  this role." A "Sign out" button sits under it, and signing in again lands on the link's
  application.
- A role that has closed, under "Roles you applied for". On its page, where the facts
  would be: "This role is no longer listed." In the list its row ends "No longer listed."
  in the line under the title, and says it nowhere else.
- A résumé refused when it is chosen. Over 5 MB: "That file is over 5 MB. Choose a
  smaller one." Not a PDF or Word file: "That file isn’t a PDF or Word document." The
  file box keeps its `accept` list so the picker offers only those. The API's own refusals
  (`JobApplicationService.cs`) say the same two sentences.
- The link a keyboard reaches first: "Skip to content".
- Page titles, each ending " | Steeple": "{Step}, step n of 5" while posting, "Edit the
  role: {Step}" on an edit, "Published", "Roles you posted", "Roles you applied for",
  "Apply: {Role title} at {Organization}", "Application sent", "Role no longer listed",
  "{Role title} at {Organization}". The board keeps "Steeple: ministry roles in {place}".
- The pay fact's second line: design §17.12 (what the employer's sentence adds to the
  figures, unquoted).
- The phone map's sheet for a pin with several roles. Heading: "{n} roles in {town},
  {state}". A pin with one role shows that role's row with no heading. The control that
  closes the sheet: "Close".
- "Application sent", when the reply address is the account's own address (the usual
  case): the address is printed once. "{Organization} has your application and will email
  {replyEmail} if they want to talk. Steeple sent a confirmation to the same address." When
  the two differ, Round 2's sentence stands and names both.
- The organization's website box. A bare address ("firstbaptist.org", "www.…") is given
  `https://` and accepted. Anything else that is not an address: "Enter a web address, for
  example https://example.org."

**Round 3 (design §17.13). Drafted by Gemini 4 Neon, ruled on 10 December. These overrule
everything above and below where they differ.**
- The control that opens the statement, everywhere it is drawn (role page, Review, the
  role step, the server-rendered page): "Read the statement"; open: "Hide the statement".
  ("Read Steeple’s statement" is retired: seekers read it as the site's creed set between
  them and the organization.)
- Under the opened quotation, in the small face: "Every organization on Steeple agrees
  with this statement."
- Apply form, label above the quotation: "Statement of faith required by {Organization}".
  The tick keeps "I agree with this statement".
- Unchanged: the Organization step's label "Steeple’s statement of faith", its tick, the
  role step's tick "Applicants must agree with Steeple’s statement of faith", and the fact's
  value "Applicants must agree".
- The button on "Application sent" and the back link above "Roles you applied for" and
  "Roles you posted": "Browse roles" (was "Back to all roles", which was not true when a
  place was chosen).
- The link button on the first posting step: "Posted elsewhere? Fill in this form from a
  link". Its box: "Link to where this role is posted".
- Published: buttons "See the role" and "Roles you posted". "Post another role" is retired.
- An application: buttons "Open {file}" and "Reply by email".
- A closed role with no applications, in its row: "Closed. No applications."
- The API's website refusal says the site's sentence: "Enter a web address, for example
  https://example.org."

**Round 4 (design §17.14). Ruled on 10 December from the reviewers' own words and Neon's
round 3 draft. These overrule Round 3 where they differ.**
- Under the quoted statement, wherever a role's statement is drawn, the apply form
  included: "Steeple’s statement of faith. Every organization on Steeple agrees with it,
  and {Organization} asks applicants to agree too." While the organization has no name yet
  (the role step of a first posting can not be reached without one, so this is only a
  guard): "Steeple’s statement of faith. Every organization on Steeple agrees with it."
- Apply form, label above the quotation: "Statement of faith" ("…required by
  {Organization}" is retired: beside the role page it read as a second, different claim).
- Pay and dates. Group label: "Applications close". Pills: "Open until filled" and "On a
  date". The date box under "On a date" has no label of its own beyond the group's (its
  accessible name is "Closing date").

---

**Round 5 (design §17.15). Drafted by Gemini 4 Neon after the owner's rulings following
round 4, ruled on 10 December. These overrule earlier rounds where they differ.**

- Posting, The role: the number box is "Hours a week (optional)", shown when the employment
  is not Full-time. Its error: "Enter a whole number from 1 to 80."
- The employment fact with hours: "{Employment}, {n} hours a week" ("Part-time, 20 hours a
  week"; "1 hour a week" for one). Full-time never carries hours.
- Posting, Organization: "Website (optional)" (placeholder "https://") and "About your
  organization (optional)" are always visible. The link that revealed them is gone.
- An applied role and "Roles you applied for", one line under "You applied on {day}":
  "Not opened yet", then "Opened by {Organization} on {day}" on the role page and the
  short "Opened {day}" on a row; after a change, "Updated {day}, not opened yet".
  Neon's "Sent {day}, not opened yet" would repeat the day the line above already gives.
- The two actions under what was sent: "Edit" and "Withdraw".
- While editing: the stored file under "Résumé" with "Choose another file"; "Save changes"
  (busy "Saving"); "Cancel". Saved: "Your changes are saved." Failed: "Couldn’t save your
  changes. Try again."
- Withdraw, asked in place: "Withdraw your application? {Organization} will no longer have
  your note or résumé." with "Withdraw application" (busy "Withdrawing") and "Keep
  application". Done: "Your application was withdrawn." Failed: "Couldn’t withdraw your
  application. Try again in a moment." Connection, timeout and rate-limit failures use the
  deck's existing three sentences.
- The employer's marks: "New", "Contacted", "Not a fit"; the group's accessible name is
  "Mark application from {name}". A row shows "Contacted" or "Not a fit" (nothing for New)
  and "Updated {day}" when the applicant changed it. A mark that did not save: "Couldn’t
  save your change. Try again."
- An organization name changed on a role when the account has other roles under the old
  name (API, on `organization.name`): "Your other roles are posted under {name}. To use
  another name, post a new role."
- An edit or a withdrawal that finds the application already gone: "Your application is
  no longer on Steeple."
- A link to an application that is gone (`#js-app-gone`): "That application is no longer
  here. The applicant may have withdrawn it or deleted their account."
- The withdrawal email to the employer, plain text: subject "Application withdrawn:
  {title}"; body "{name} withdrew their application for {title} at {organization}." then
  "Their note and résumé are no longer on Steeple."; closing line "See applications: {url}".

**Round 6 (design §17.16). Drafted with Gemini 4 Neon from the round 5 findings, ruled on
10 December. These overrule earlier rounds where they differ.**

- An application edited after the organization opened it keeps the opening. Role page:
  "Opened by {Organization} on {openedDay}. Updated {updatedDay}, not opened since." Row:
  "Opened {openedDay}. Updated {updatedDay}, not opened since." Edited and never opened is
  still "Updated {day}, not opened yet".
- The employer's marks carry a visible label: "Only you see this". A row always shows its
  mark, "New" included.
- The statement-of-faith fact: "Applicants must agree" or "Not required of applicants".
- "Closes" and "Tradition" are rows only when given. "Pay" keeps "Not stated".
- The posting form's step chrome: "Draft saved".
- Review: each block has its step's name as a small heading (Organization, The role, Pay and
  dates, Description) with "Edit" at its right. "Edit the organization", "Edit the role",
  "Edit the pay and dates" and "Edit the description" are removed.

**Round 7 (design §17.17). Drafted with Gemini 4 Neon from the round 6 findings, ruled on
10 December. These overrule earlier rounds where they differ.**

- Editing a sent application: the button is "Send changes" (busy "Sending"); the line after
  it is "Your changes were sent."; a failure is "Couldn’t send your changes. Try again."
  ("Save changes" and "Your changes are saved." stay for an
  employer editing a role.)
- The status under "You applied on {day}", one fact to a line. Opened then edited: "Opened
  by {Organization} on {openedDay}" then "Changes sent {updatedDay}, not opened yet". Edited
  and never opened: "Changes sent {day}, not opened yet". Rows in "Roles you applied for":
  "Opened {openedDay}" then "Changes sent {updatedDay}, not opened yet". "Updated {day}, not
  opened since." and "Updated {day}, not opened yet" are removed from the applicant's side;
  the employer's row keeps "Updated {day}".
- Applying to a role that asks applicants to agree: no tick box; the button is "Agree and
  send application" (busy "Sending"). Other roles keep "Send application".
- The marks' label after a mark has been saved in this visit: "Saved. Only you see this."
- The link at the top of a new role's first step: "Already posted this role elsewhere? Paste
  its link and Steeple fills in the form." Neon's "…Steeple will fill in the steps" names
  the steps, which the phone does not show as a list.
- "Application sent" ends with the link "Roles you applied for".

**Round 8 (design §17.18). Drafted with Gemini 4 Neon from the round 7 findings, ruled on
10 December. These overrule earlier rounds where they differ.**

- The sentence above "Send changes" while editing a sent application: "Your changes replace
  what you sent, so {Organization} sees only the latest version, with {email}. Steeple does
  not email them about changes." With no reply address to print: "Your changes replace what
  you sent, so {Organization} sees only the latest version. Steeple does not email them about
  changes." (Neon named the organization twice; the second is "them" so that a long name is
  not printed twice.) First applying keeps "{Organization} sees your name, {email}, your note
  and résumé. Nothing else."
- "Your changes were sent." is printed only where no status line is shown ("Application
  sent"), above the note. On the role page the status line "Changes sent {day}, not opened
  yet" is the answer.
- A row in "Roles you applied for" has one status line, the latest fact: "Applied {day}, not
  opened yet"; "Opened {day}"; "Changes sent {day}, not opened yet". The row no longer prints
  "Applied {day}" at its right.

**Round 9 (design §17.19). Drafted with Gemini 4 Neon from the round 8 findings, ruled on
10 December. These overrule earlier rounds where they differ.**

- The email to the employer when an application they had opened is changed. Subject:
  "Application updated: {title}". Body: "{name} updated their application for {title} at
  {organization}." then a blank line, then "Their latest note and résumé are on Steeple,
  under Roles you posted." Then the link line the withdrawal email uses, pointing at the
  application. The inbox line on the venue site and the phone says the first sentence.
  ("Updated" is the employer's word: their row already says "Updated {day}".)
- The sentence above "Send changes" while editing a sent application, replacing Round 8's.
  The employer has opened the version on screen: "Your changes replace what you sent, and
  Steeple will email {Organization} to say your application changed. Your reply address is
  {email}." Otherwise: "Your changes replace what you sent, so {Organization} will see only
  the latest version when they open it. Your reply address is {email}." While the address
  box is open under "Use another email for this application", the last sentence is left out.
- The phone app's inbox title for the same notice: "Someone updated an application to a role
  you posted", beside "Someone withdrew an application to a role you posted" (the app's
  notification model carries no name or title to print).
- The applicant's status lines do not change. Neon's "…not opened yet. Steeple emailed them."
  is not taken: the form has said it before the press, and the line would have to be true of
  every later change as well.

**Round 10 (19m) (design §17.21, the owner's rulings of 10 December after using the live
posting form). These overrule every earlier round, §1 and §2 where they differ.**

Removed, with nothing in their place (Steeple has no statement of faith; an employer's own
description is untouched):

- Every string that names or quotes the statement, in §1 (the name "statement of faith"
  itself) and §2: the statement's two sentences; "Steeple’s statement of faith" (the label on
  Organization); "Our organization agrees with this statement"; "Applicants must agree with
  Steeple’s statement of faith" (the tick on The role); the fact "Statement of faith" and its
  values "Applicants must agree", "Not required of applicants" and "Not stated"; "Read the
  statement" and "Hide the statement"; "Steeple’s statement of faith. Every organization on
  Steeple agrees with it, and {Organization} asks applicants to agree too." and its short
  form; the label "Statement of faith" on the apply form; "To apply, you need to agree with
  this statement."; "Confirm the statement of faith to continue."; "The statement of faith
  has changed. Reload the page and read it again."; "Statement of faith" in the posting
  form's list of what is still needed; Admin's column "Statement confirmed" and its value
  "Not confirmed".
- On The role: the labels "Town", "State", "Head office town (optional)" and "State
  (optional)", and the state list's first entry "Choose".

Changed:

- "Agree and send application" is "Send application", in every state of the apply form
  (busy: "Sending", as before).
- "Enter the town." is "Enter the location." (Location empty, on the form and from the API).
- "Choose the state." is "Choose a location from the list." (words in Location and no answer
  chosen; from the API, a place with no state).
- "Couldn’t find that town. Check the spelling and state." is "Couldn’t find that location.
  Choose it from the list." (the API's `place_not_found`, said beside Location). The Where
  box's "Couldn’t find that town. Check the spelling, or try a state." on the board is not
  this sentence and stays.

Added:

- "Location": the label of the one list box that replaces Town and State; the same word in
  the list of what is still needed; and the fact's label on Review, the role page and the
  printed role, whose value is the whole address, "{street address}, {Town}, {ST}
  {postcode}". A role placed by its town alone has no such fact. Rows, count lines and the
  employer line keep "{Town}, {ST}".
- "Street address or town": Location's placeholder.
- "Nothing found for “{text}”. Try the street address, or the town and state.": the one line
  in Location's list when the search finds nothing or cannot be reached.

Unchanged and still printed: "The role is remote" (now directly above Location); a remote
role's "Remote" and, for a role published before this round with a head-office town, "Head
office in {Town}, {ST}." The form no longer asks for one.

**Round 11 (19n, seeker; design §17.23). From the first hands-on pass, 10 December. These
overrule earlier rounds where they differ.**

- "Sign out" with an application not yet sent asks: "You have an application you haven’t
  sent. Sign out and discard it?" With unsaved changes to a sent application: "You have
  changes to an application you haven’t sent. Sign out and discard them?" Both with "Sign
  out" and "Cancel", as posting's question (S12).
- An empty résumé file is refused on the form with "That file is empty." (S15). The API's
  own sentence, "That file is empty. Choose another file.", is unchanged and no longer
  reached from the job site.
- The board's page title says "in" or "near" as the place does: "Steeple: ministry roles
  in Virginia, DC and Maryland", "Steeple: ministry roles near Alexandria, VA" (S5).
- "Loading your applications" is also what "Roles you applied for" says while the session
  is still being restored (seen once).
- The confirmation email's link line keeps its words ("See what you sent on Steeple:"); its
  address is now the application, `/applied?role={slug}` (S4).
- The venue site's Privacy and Terms say: `"Delete account" is in the account menu, under
  your initial at the top right.` (S3).
- When Send finds the role already applied for and that application can no longer be read,
  it says "Couldn’t send your application. Try again in a moment." (the existing sentence,
  S13).
- A Where box offer for a place with roles, none of which pass the filters, says "No roles"
  where the count goes ("No roles nearby" for a town), the count line's own words for none
  (design §17.25).

**Round 12 (19n, posting form) (design §17.24, the rulings on the employer-side hands-on
pass). These overrule every earlier round, §1 and §2 where they differ.**

Changed:

- The pay period is three pills, "a year", "a month", "an hour", in place of the list
  ("Pay period" names the group for a screen reader).
- A pay of zero or less: "Enter an amount above zero." (was the numbers-only sentence).
- A closing date half typed or impossible: "That date isn’t complete." (was "Choose a
  date.", which stays for an empty box).
- Editing a published role shows no "Step n of 5".

Added:

- "Undo": after "Filled in from {host}." on the first step, until an answer changes.
- "Back to review": the main button of a new role's step opened from Review's "Edit" (an
  edit's Back already says it).

**Round 13 (19n, roles posted) (design §17.24, the employer's side after posting).**

Added:

- "Discard changes?": the question in place of "Discard changes" while a posted role is
  being edited with changes not yet saved, with **Discard** (it throws them away) and **Keep
  editing** (it closes the question). With nothing changed, "Discard changes" asks nothing.
- "Continue editing": the button on a posted role under "Roles you posted", in place of
  "Edit the role", while that role has changes not yet saved.
- "Roles you posted": on a phone, the back link above a role opened by "See the role" from
  "Roles you posted" (it read the region's name, though it led back to the list).

Changed:

- A role's sentence under "Roles you posted" ("Live on Steeple. 2 applications, newest
  first.") says nothing about applications until they are read: "Live on Steeple." alone
  while "Loading applications" shows, never "No applications yet." before it is known.

**Round 14 (design §17.21 to §17.24). Rounds 10 to 13 reviewed by Gemini 4 Neon on 11
December, ruled on the same day. These overrule Rounds 10 to 13, §1 and §2 where they
differ; every line of those rounds not named here was kept.**

Changed:

- The API's `place_not_found`, beside Location: "Couldn’t find that location. Choose one
  from the list." ("it" pointed at the place just called not found).
- Sign out with changes to a sent application not yet sent: "You have unsent changes to your
  application. Sign out and discard them?"
- An empty résumé file, on the form as from the API: "That file is empty. Choose another
  file."
- The pay period's pills: "Per year", "Per month", "Per hour" (a pill standing alone takes a
  capital, as Employment's and Applications close's do). Pay is still read back as "$2,500 a
  month".
- A closing date half typed or impossible, on the posting form and in the Reopen prompt:
  "Enter a valid date." An empty date in the Reopen prompt: "Choose a date.", as on the form
  (was "Choose a date first.").
- Discarding a posted role's unsaved changes: "Discard your changes?" · "Discard changes" ·
  "Keep editing" (the button names what goes, as "Delete account" and "Withdraw application"
  do).
- A pay of zero or less says "Enter an amount above zero." from the API too (was "Enter a
  pay amount above zero.").

Removed:

- The Terms' section "The statement employers confirm" and the Privacy policy's sentence
  about recording who confirmed it (Round 10 had left both standing). The Terms keep one
  sentence under "Posting a role": Steeple does not review or certify any employer's beliefs,
  and listing a role is not its endorsement. Both pages are version 2026-12-11.

Kept on purpose:

- The Terms and the Privacy policy say "employer" where the site says "organization": there
  the word names the legal relationship ("We are not the employer for any role").
- In the Reopen prompt the button is "Reopen" under the question it answers; "Reopen the
  role" is the button that opens the prompt.

**Round 17 (the third hands-on pass) (design §17.28).**

- Editing a sent application is headed "Edit your application" (was "Application sent").
- The role page's line is "Applied {day}" (was "You applied on {day}"), as the list's rows say.
- Sign-in answered 429 says "Too many attempts. Try again in a minute." (was "Sign-in didn’t
  go through. Try again."). Close, reopen, a mark, a résumé and delete account say "Couldn’t
  reach Steeple. Check your connection and try again." with no connection, "Too many
  attempts. Try again in a minute." on a 429, and their own sentence otherwise.
- While they run: "Closing" and "Reopening" (were "Close the role" and "Reopen the role",
  faded).
- An empty filtered board: the count's "No roles" alone. "No roles match your filters." under
  the chips and "No roles here match your filters. Outlined places have roles outside your
  filters." over the map are removed.
- Import of an address on the person's own network: "Steeple can’t read that address. Fill in
  the form below." (was "That isn’t a web address. Copy the link from the role’s page.",
  which malformed text keeps).
- Signed out, "Post a role for free", "Edit the role", "Roles you posted" and "Roles you
  applied for" head the sign-in panel itself (no new words).

**Round 16 (the second hands-on pass, employer's side) (design §17.27).**

- The sign-in line names each document by its own title: "By continuing you agree to
  Steeple’s Terms & safety and Privacy policy." (was "Terms and Privacy policy"; settles
  Questions #2).
- Import from a link that never reaches Steeple: "Couldn’t reach Steeple. Check your
  connection and try again." (was "Couldn’t reach that page right now. Try again, or fill in
  the form below.", which a 5xx keeps).
- Location's list says "Searching" while a slow search is out, and a failed search says
  "Couldn’t reach Steeple. Check your connection and try again." or "Too many attempts. Try
  again in a minute." in place of "Nothing found for …" (F17, F18).

**Round 15 (the second hands-on pass, seeker's side) (design §17.26).**

No new sentence. One existing sentence in a new place:

- "Loading roles", the list's line while the board loads, is also the label of the Filters
  panel's button when the panel is opened before the roles have been read (T7). It takes no
  press, and becomes "Show {n} roles" when they arrive.

## 1. Names

One thing has one name everywhere on the site.

| Concept | Chosen word | Never use |
|---|---|---|
| A ministry opening | **role** | job, listing, position, vacancy (exception: operator email cites Admin’s literal `Jobs` page) |
| The hiring church, school, or ministry | **organization** | employer, company |
| The seeker’s uploaded document | **résumé** | resume, CV |
| The seeker’s written message | **note** | cover letter, message |
| A seeker’s submission | **application** | submission |
| Work arrangement (Full-time, Part-time, Interim, Bivocational, Contract) | **employment** | hours (as a label) |
| Compensation | **pay** | salary, wage, compensation |
| Housing benefit | **housing** (`Housing provided` / `Provided` / `Housing is provided`) | housing offered |
| Entering / leaving an account | **Sign in** / **Sign out** | Log in, Log out, sign-in (as a noun for an account) |
| A person’s Steeple login | **account** | profile, sign-in |
| Public open state / removed public state | **live** (owner view), **listed** / **no longer listed** (public) | active, posted (as status) |
| Role management actions | **Post**, **Publish**, **Edit**, **Close**, **Reopen** | Create, Submit, Unpublish |
| Cancelling a prompt or flow | **Cancel** | Not now |
| Detaching a file or filter / abandoning edits / deleting account | **Remove** / **Discard changes** / **Delete account** | Clear (for a file), Delete (for a file) |

---

## 2. Copy by screen

### 2.1 Header, page titles, and account menu

| Where | Now | Final | Note |
|---|---|---|---|
| `index.html` `<title>` | Steeple: ministry roles in Virginia, DC and Maryland | (unchanged) | |
| `index.html` `<meta name="description">` | Ministry roles at churches, Christian schools, seminaries, mission boards and faith-based non-profits in Virginia, DC and Maryland. Browse without an account and apply on Steeple. | Ministry roles at churches, Christian schools, seminaries, mission boards and faith-based nonprofits in Virginia, DC and Maryland. Browse without an account and apply on Steeple. | American spelling (`nonprofits`). |
| `app.js` `titleFor` (browse) | Steeple: ministry roles in {place} | Steeple: ministry roles {in or near the place} | `inPhrase(S.where)`: "in the United States", "in Virginia, DC and Maryland", "near Alexandria, VA" (Round 11). |
| `app.js` `titleFor` (role / apply) | {open.title} at {open.employer} \| Steeple | (unchanged) | |
| `app.js` `titleFor` (post, new) | Post a role \| Steeple | (unchanged) | |
| `app.js` `titleFor` (post, edit) | Edit the role \| Steeple | (unchanged) | |
| `app.js` `titleFor` (posted) | Roles you posted \| Steeple | (unchanged) | |
| `app.js` `titleFor` (applied) | Roles you applied for \| Steeple | (unchanged) | |
| `index.html` `#js-nav`, `app.js` `<nav>` `aria-label` | Steeple | (unchanged) | |
| `browse.js` `wordmarkHTML` `.js-wordmark` | Steeple | (unchanged) | |
| `browse.js` `wordmarkHTML` `.js-wordmark` `aria-label` | Steeple, browse roles | (unchanged) | |
| `browse.js` `navHTML` `#js-top-applied`, `#js-nav-applied` (signed out) | Roles you applied for / Applied | (removed) | §17.1: moved into signed-in account menu. |
| `browse.js` `navHTML` `#js-top-posted`, `#js-nav-posted` (signed out) | Roles you posted / Posted | (removed) | §17.1: moved into signed-in account menu. |
| `browse.js` `navHTML` (signed out, new link) | *(new)* | Sign in | §17.1: opens sign-in panel in place. |
| `browse.js` `navHTML` `#js-top-post`, `#js-nav-post` | Post a role for free / Post a role | Post a role | §17.1: one label on desktop and phone; 3 words. |
| `browse.js` `navHTML` (signed in, new account button) | *(new)* | {initial} | §17.1: circle button with person’s first initial. |
| `browse.js` `navHTML` (signed in, account button `aria-label`) | *(new)* | Account, {name} | §17.1. Fallback if `{name}` is empty: `Account`. |
| `accountPanel.js` (new account menu, identity lines) | *(new)* | {name} / {email} | §17.1: plain text; omit `{email}` when account has none. |
| `accountPanel.js` (new account menu, item) | *(new)* | Roles you applied for | §17.1: shown only when `account.applications.length > 0`. |
| `accountPanel.js` (new account menu, item) | *(new)* | Roles you posted | §17.1: shown only when `account.jobs.length > 0`. |
| `accountPanel.js` (new account menu, item) | *(new)* | Sign out | §17.1. |
| `accountPanel.js` (new account menu, item) | *(new)* | Delete account | §17.1. |
| `accountPanel.js` `#js-account` `.js-account__who` (foot of `/applied`, `/posted`) | Signed in as {user.displayName} | (removed) | §17.1: replaced by header account menu. |
| `accountPanel.js` `#js-sign-out`, `#js-delete-account` (foot of `/applied`, `/posted`) | Sign out / Delete account | (removed) | §17.1: moved to header account menu. |

### 2.2 The board

#### Place box (`Where`)

| Where | Now | Final | Note |
|---|---|---|---|
| `browse.js` `#js-where` `.js-where__label` | {S.where.label} | (unchanged) | Values from `board.js`: `Virginia, DC and Maryland`, `United States`, `Near {town}, {state}`, `{town}, {state}`, `{a} and {b}`, `{a}, {b} and {c}`, `{a} and {n} more towns`. |
| `browse.js` `#js-where` `aria-label` | Ministry roles {inPhrase}. Change place | (unchanged) | |
| `browse.js` `#js-where-input` `aria-label` | Where | (unchanged) | |
| `browse.js` `#js-where-input` `placeholder` | Town, state, seminary or college | (unchanged) | |
| `listing.js` `suggestions` (national row) | Anywhere in the United States / {n} role(s) | (unchanged) | |
| `listing.js` `suggestions` (remote row) | Remote roles / {n} role(s), at the end of the list | (unchanged) | Suffix also listed in Proposed cuts. |
| `listing.js` `suggestions` (place row) | {p.name} / {n} role(s) | (unchanged) | |
| `listing.js` `suggestions` (town row) | {t.name}, {t.state} / {n} role(s) nearby | (unchanged) | |
| `listing.js` `suggestions` (institution row) | {inst.name} / {inst.city}, {inst.state} | (unchanged) | |
| `listing.js` `suggestions` (lookup row) | {query} / Find this town | (unchanged) | |
| `browse.js` `suggestHTML` `.js-suggest__note` (lookup busy) | Looking | Searching | Plainer standard verb. |
| `browse.js` `suggestHTML` `.js-suggest__none` (lookup missed) | We couldn’t find that town. Check the spelling, or try a state. | Couldn’t find that town. Check the spelling, or try a state. | Drops false “we” for software lookup. |
| `browse.js` `suggestHTML` `.js-suggest__none` (no matches, 1 char) | No place, seminary or college by that name has roles nearby. Try a town or a state. | No matching place. Keep typing a town or state. | Only shown for 1-character queries; first-pass clear. |

#### Count line, view switch, and filters

| Where | Now | Final | Note |
|---|---|---|---|
| `browse.js` `#js-count` (empty board) | No roles posted yet | (unchanged) | |
| `browse.js` `#js-count` (remote only, unfocused) | {n} remote role(s) | (unchanged) | |
| `browse.js` `#js-count` (no parent) | {n} role(s) / No roles | (unchanged) | |
| `browse.js` `#js-count` (with parent, roles here) | {n} role(s), of {beyond} in {theName} | (unchanged) | |
| `browse.js` `#js-count` (with parent, 0 here, >0 in parent) | No roles here, but {beyond} in {theName} | (unchanged) | |
| `browse.js` `#js-filters-open` | Filters | (unchanged) | |
| `browse.js` `.js-switch` `aria-label` | View | (unchanged) | |
| `browse.js` `#js-view-list`, `#js-view-map` | List / Map | (unchanged) | |
| `browse.js` `.js-active__chip` `aria-label` | Remove filter: {label} | (unchanged) | |
| `browse.js` `#js-filters` `.js-filters__title`, `aria-label` | Filters | (unchanged) | |
| `browse.js` `#js-filters` close `aria-label` | Close filters | (unchanged) | |
| `browse.js` `#js-filters` `<legend>` | Role | (unchanged) | |
| `browse.js` `#js-filters` `<legend>` | Employment | (unchanged) | |
| `browse.js` `#js-filters` `<legend>` | Pay and housing | (unchanged) | |
| `browse.js` `#js-filters` `<legend>` | Employer | Organization | One name everywhere (`organization`). |
| `browse.js` `#js-filters` `<label for="js-tradition">` | Tradition | (unchanged) | |
| `vocab.js` `ROLE_LABELS` | Senior pastor, Interim pastor, Associate pastor, Worship and music, Youth and students, Children, Chaplain, Missions, Teacher, Faculty, School leadership, Administration, Operations, Communications, Other | (unchanged) | |
| `vocab.js` `HOURS_LABELS` | Full-time, Part-time, Interim, Bivocational, Contract | (unchanged) | |
| `browse.js` `#js-filters`, `listing.js` `activeFilters` | Pay stated | (unchanged) | |
| `browse.js` `#js-filters`, `listing.js` `activeFilters` | Housing offered | Housing provided | Aligns with `Housing is provided` (posting) and `Provided` (role page). |
| `vocab.js` `EMPLOYER_LABELS` | Churches, Denominations, Seminaries and colleges, Christian schools, Mission boards, Faith-based non-profits | Churches, Denominations, Seminaries and colleges, Christian schools, Mission boards, Faith-based nonprofits | American spelling (`nonprofits`). |
| `vocab.js` `GRADE_LABELS` | K–6, 7–12 | (unchanged) | `aria-label`: `Christian schools, kindergarten to grade 6` / `Christian schools, grades 7 to 12` (unchanged). |
| `browse.js` `#js-tradition` default `<option>` | Any tradition | (unchanged) | |
| `browse.js` `#js-filters` `[data-act="filters-clear"]` | Clear filters | (unchanged) | |
| `browse.js` `#js-filters-done` (roles here) | Show {n} role(s) | (unchanged) | 3 words. |
| `browse.js` `#js-filters-done` (roles elsewhere only) | Show {n} role(s) elsewhere | Show {n} elsewhere | Keeps button to 3 words. |
| `browse.js` `#js-filters-done` (0 total) | No roles match | (unchanged) | |

#### List, rows, bands, empty states, loading, and map overlay

| Where | Now | Final | Note |
|---|---|---|---|
| `browse.js` `rowHTML` `.js-row__pay.is-none` | Pay not stated | (unchanged) | |
| `browse.js` `rowHTML` `.js-row__meta` (remote) | Remote for {j.employer} / {hours} and remote for {j.employer} | (unchanged) | |
| `browse.js` `rowHTML` `.js-row__meta` (in-person) | {j.employer}{placeTail} / {hours} at {j.employer}{placeTail} | (unchanged) | |
| `browse.js` `whoLine` (remote with head office) | {j.employer}. Remote; head office in {j.city}, {j.state}. | {j.employer}. Remote, head office in {j.city}, {j.state}. | Removes semicolon. |
| `browse.js` `whoLine` (remote without head office) | {j.employer}. Remote. | (unchanged) | |
| `browse.js` `#js-outrow`, `mapOver.js` `#js-mapout` | All of {theName} | (unchanged) | |
| `browse.js` `bandHTML` `.js-band` `aria-label` | {sec.label}, {n} role(s). Show only these | (unchanged) | |
| `listing.js` `listModel` (region fallback band) | Elsewhere in Virginia and Maryland | (unchanged) | |
| `listing.js` `listModel` (national band) | Elsewhere in the United States | (unchanged) | |
| `browse.js` `#js-hidden` band | Also near here, outside your filters | (unchanged) | |
| `browse.js` `listHTML` (nearest places band) | Nearest places with roles / Nearest places with matching roles | (unchanged) | |
| `browse.js` `#js-remote` band | Remote, with no fixed workplace | Remote | Cuts explanatory phrase. |
| `browse.js` `emptyHTML` (0 roles match anywhere) | No roles match these filters anywhere. | No roles match your filters. | Consistent `your filters`. Button: `Clear filters` (unchanged). |
| `browse.js` `emptyHTML` (0 match here, `total` without filters) | No roles {inPhrase} match your filters. / button: Clear filters and show {total} role(s) | None of the {total} roles {inPhrase} match your filters. (1 role: 1 role {inPhrase} doesn’t match your filters.) / button: Clear filters | Keeps button to 2 words; count moves into the sentence. |
| `browse.js` `emptyHTML` (place empty, unfiltered) | No roles {inPhrase} yet. | (unchanged) | |
| `browse.js` `emptyBoardHTML` `.js-empty__say` | When an employer posts a role, it is listed here. | When an organization posts a role, it appears here. | `organization`, active voice. |
| `browse.js` `emptyBoardHTML` `#js-empty-post` | Post a role for free | Post a role | 3 words; matches header. |
| `browse.js` `waitingHTML` (loading) | Loading roles | (unchanged) | |
| `browse.js` `waitingHTML` (failed) | The roles could not be loaded. / button: Try again | Couldn’t load roles. / button: Try again | Active voice, concise. |
| `browse.js` `listHTML` `.js-foot` | Hiring? Post a role for free, or see the roles you posted. | Hiring? Post a role for free. | Drops dead-end signed-out link; whole line also listed in Proposed cuts. |
| `mapOver.js` `#js-mapcard` close `aria-label` | Close {S.where.label} | (unchanged) | |
| `mapOver.js` `.js-mapcard__none` | No roles here match your filters. | (unchanged) | |
| `mapOver.js` `#js-mapcard` deselect `aria-label` | Clear the selected role | (unchanged) | |
| `mapOver.js` `.js-mapcard__more` | {others} more role(s) in {selected.city} | (unchanged) | |
| `mapOver.js` `#js-mapnote` (hidden near here) | Outlined places have roles your filters leave out. | Outlined places have roles outside your filters. | Matches band and map aria-label (`outside your filters`). |
| `mapOver.js` `#js-mapnote` (none here, some left out) | No roles here match your filters. Outlined places have roles they leave out. | No roles here match your filters. Outlined places have roles outside your filters. | Removes ambiguous pronoun `they`. |
| `mapOver.js` `#js-mapnote` (none here, roles elsewhere) | No roles {inPhrase} match your filters. / No roles {inPhrase} yet. | (unchanged) | |
| `mapOver.js` `#js-mapnote` (remote roles) | {n} remote role(s) is/are not on the map. See it/them in the list | (unchanged) | |
| `map.js` zoom control titles | Zoom in / Zoom out | (unchanged) | |
| `map.js` `markHTML` pin / disc tags & `aria-label` | and {others} more role(s) here / {hiddenCount} more outside your filters / {item.full}, {total} role(s)[, {hiddenCount} outside your filters] | (unchanged) | |

### 2.3 The role page

| Where | Now | Final | Note |
|---|---|---|---|
| `role.js` `backRow` `.js-back__phone` | {S.where.label} / Roles you applied for | (unchanged) | |
| `role.js` `backRow` `.js-back__desk` | Close | (unchanged) | |
| `role.js` `locatorHTML` `.js-locator__go` (1 role) | Show on the map | Show on map | 3 words. |
| `role.js` `locatorHTML` `.js-locator__go` (>1 roles) | Map of {n} roles near here | Map {n} nearby | 3 words. |
| `role.js` `factsHTML` `Workplace` | Remote / Head office in {j.city}, {j.state}. | (unchanged) | |
| `role.js` `factsHTML` `Pay` | {payLong} / Not stated / “{qualifier}” | (unchanged) | `payLong`: `$60,000 a year`, `$52,000 to $60,000 a year`, `From $40,000 a year`. |
| `role.js` `factsHTML` `Employment` | {hoursLabel} / “{j.hoursNote}” | (unchanged) | |
| `role.js` `factsHTML` `Closes` | Open until filled / {dateLong} / Not stated | (unchanged) | |
| `role.js` `factsHTML` `Tradition` | {j.tradition} / Not stated | (unchanged) | |
| `role.js` `factsHTML` `Statement of faith` (`true`) | Applicants must agree | Applicants must agree | §17.3 exact wording; §0. |
| `role.js` `factsHTML` `Statement of faith` (`true` note) | The listing asks applicants to agree with this employer’s beliefs. Steeple does not hold the statement; ask {j.employer} for it. | (removed) | §17.3. |
| `role.js` `factsHTML` `Statement of faith` (`false`) | Not required | (unchanged) | |
| `role.js` `factsHTML` `Statement of faith` (`null`) | Not mentioned in the listing | Not stated | Removes `listing`; matches Pay, Closes, Tradition. |
| `role.js` `factsHTML` `Housing` | Offered | Provided | Aligns with posting checkbox and filter chip. |
| `role.js` `#js-apply`, `#js-apply-foot` | Apply on Steeple | Apply | §17.3; 1 word. |
| `role.js` `.js-act__next` | You sign in, write a short note and attach one résumé. {j.employer} reads it on Steeple. | (removed) | §17.3. |
| `role.js` `#js-send` (`Send to someone`) and `#js-send-menu` (`Copy link`, `Print`, `Email it`, `Paste this into an email`, `Copy message`, `Message copied`, `Other ways to send`) | *(menu and draft)* | (removed) | §17.3: replaced by single Share / Copy link button below. |
| `role.js` (new share button, phone with `navigator.share`) | *(new)* | Share | §17.3; opens system share sheet. |
| `role.js` (new copy button, elsewhere) | *(new)* | Copy link | §17.3; reads `Link copied` for 2 seconds after press. |
| `role.js` `actHTML` (own role `.js-applied__say`) | This is your role | (unchanged) | |
| `role.js` `actHTML` (own role `.js-applied__more`) | {n} application(s) so far. Seekers see the role as it is on this page. / No applications yet. Seekers see the role as it is on this page. | (unchanged) | Second sentence listed in Proposed cuts. |
| `role.js` `#js-own-applications` | See its applications | See applications | 2 words; drops unnecessary pronoun. |
| `role.js` `actHTML` (applied `.js-applied__say`) | You applied on {dateShort} | Applied {dateShort} | Round 17: the words the list's rows use. |
| `role.js` `actHTML` (applied `.js-applied__more`) | {j.employer} has your note and {applied.resume.fileName}. If they want to talk, they will email {applied.replyEmail}. | (unchanged) | Matches the Application sent screen (§17.4). |
| `role.js` `#js-to-applied` | Roles you applied for | (unchanged) | Also listed in Proposed cuts (now in account menu). |
| `role.js` `bodyHTML` `.js-h2` | About {full.employer} | (unchanged) | |
| `role.js` `bodyHTML` `.js-role__posted` | Posted {dateLong} | (unchanged) | |
| `role.js` `roleBodyHTML` (failed) | The rest of this role could not be loaded. / button: Try again | Couldn’t load the rest of this role. / button: Try again | Active voice. |
| `role.js` `roleBodyHTML` (missing) | This role is no longer listed. | (unchanged) | |
| `role.js` `missingHTML` `.js-h1` | This role is no longer listed | (unchanged) | |
| `role.js` `missingHTML` `.js-lead` | It may have been filled, or its closing date may have passed. | (unchanged) | |
| `role.js` `missingHTML` `[data-act="home"]` | Browse roles | (unchanged) | |

### 2.4 Sign-in

| Where | Now | Final | Note |
|---|---|---|---|
| `apply.js` `applySheet` (signed-out heading) | Apply on Steeple + Sign in so {j.employer} knows who is applying. | Sign in to apply | §17.2: one heading, no sentence under it. |
| `post.js` `gateSheet` (signed-out heading) | Sign in to post a role + Applications for your roles come to the account you sign in with. | Sign in to post a role | §17.2 & §17.5: lead removed. See Questions #1 on `Post a role for free`. |
| `office.js` `officeSheet` (signed-out heading, `/applied` & `/posted`) | Sign in to see them | Sign in | §17.2. |
| `office.js` `SIGN_IN_LEAD` (`applied`, `posted`) | Sign in the way you did when you applied. / Sign in the way you did when you posted. Applications are kept there. | (removed) | §17.2: no sentence under the heading. |
| Header sign-in overlay (new, §17.1) | *(new)* | Sign in | §17.2: one heading, no sentence under it. |
| `signIn.js` `#js-sso-apple` | Continue with Apple | (unchanged) | Matches Apple button guidelines; Google button is rendered by Google. |
| `signIn.js` `draw` `.js-note` (signed out) | Steeple takes your name and email address from {from}. There is nothing more to set up. | (removed) | §17.2. |
| `signIn.js` `draw` (new terms line under provider buttons) | *(new)* | By continuing you agree to Steeple’s Terms & safety and Privacy policy. | Links on `Terms & safety` and `Privacy policy`, each document's own title (Round 16, Questions #2). |
| `office.js` / `post.js` (fallback agree heading) | Agree to the terms | (unchanged) | Shown only if auto-accept fails or returning user owes a newer version (§17.2). |
| `signIn.js` `agreementsHTML` `.js-lead` | Signed in as {displayName}. | (unchanged) | |
| `signIn.js` `agreementsHTML` `.js-note` | Continuing accepts Steeple’s {links}. | By continuing you agree to Steeple’s {links}. | Matches the main sign-in terms line. |
| `signIn.js` `#js-agree` | Agree and continue | (unchanged) | 3 words. |
| `signIn.js` `#js-agree-decline` | Not now, sign out | Sign out | 2 words; plain action. |
| `signIn.js` `arrive` (timeout) | Steeple is taking longer than usual to answer. Try again in a moment. | Steeple took too long to respond. Try again in a moment. | One-pass; consistent across screens. |
| `signIn.js` `arrive` (`status === 0`) | Steeple could not be reached. Try again in a moment. | Couldn’t reach Steeple. Check your connection and try again. | Says what happened and what to do. |
| `signIn.js` `arrive` (`status === 409`) | This email address already signs in another way. Use the button you used the first time. | This email already has an account with another sign-in option. Use the one you used before. | Fixes awkward “email address signs in”. |
| `signIn.js` `arrive` (`turnstile_failed`) | *(new, phase 19g)* | Couldn’t confirm you’re a person. Wait a moment and try again. | The bot check's sentence on apply and publish, so a refused check says what to do. |
| `signIn.js` `arrive` (other error) | That sign-in did not go through. Try again. | Sign-in didn’t go through. Try again. | Contraction, concise. |
| `signIn.js` `mountGoogleButton` `onError` | Google sign-in could not start. Try again in a moment. | Couldn’t start Google sign-in. Try again in a moment. | Active voice. |
| `signIn.js` `draw` (no providers configured, prod) | Sign-in is not available right now. Try again later. | Sign-in isn’t available right now. Try again later. | Contraction. |
| `signIn.js` `agree` click (accept failed) | Steeple could not record that. Try again in a moment. | Couldn’t save your agreement. Try again in a moment. | Names what failed instead of “that”. |
| `signIn.js` `devForm` (dev-only) | Development sign-in / Email address / you@example.org / Name / Sign in / Enter an email address. | (unchanged) | Not shipped in production bundle. |

### 2.5 Apply

#### Form

| Where | Now | Final | Note |
|---|---|---|---|
| `apply.js` `backRow` | Back to the role | Back to role | 3 words. |
| `apply.js` `applySheet` `.js-h1` | Apply on Steeple | Apply | Matches §17.3 button; reader is already on Steeple. |
| `apply.js` `whoHTML` `.js-apply__for` | {j.title} / {whoLine} | (unchanged) | |
| `apply.js` `applySheet` `.js-lead` | Applying as {user.displayName}. | (removed) | §17.4. |
| `questions.js` `APPLY_QUESTIONS` (`faith` notice) | {employer} asks applicants to agree with its statement of faith. / Steeple does not hold that statement and will not ask you to sign it here. Say where you stand in your note, or ask them for it when they write back. | (removed) | §17.4. |
| `questions.js` `APPLY_QUESTIONS` (`note` `ask`) | Your note to {employer} | (unchanged) | §17.4. |
| `questions.js` `APPLY_QUESTIONS` (`note` `hint`) | A few lines on why this role and what you would bring. The résumé carries the detail. | (removed) | §17.4: no placeholder sentence. |
| `questions.js` `APPLY_QUESTIONS` (`resume` `ask`) | Résumé | (unchanged) | |
| `apply.js` `#js-file` | Choose a file | (unchanged) | §17.4; 3 words. |
| `questions.js` `APPLY_QUESTIONS` (`resume` `hint`) | One file, PDF or Word. | PDF or Word | §17.4. |
| `apply.js` `#js-file-remove` | Remove | (unchanged) | §17.4. |
| `apply.js` (new identity/email line, email present) | *(new)* | Sending as {user.displayName}, {replyEmail}. | §17.4. |
| `apply.js` (new email edit trigger) | *(new)* | Change email | §17.4; 2 words. |
| `questions.js` `APPLY_QUESTIONS` (`replyEmail` `ask`, shown when editing email or account has no email) | Email address {employer} should reply to | Reply email | Concise label once expanded. See Questions #4. |
| `apply.js` `.js-privacy` | {j.employer} sees your name, email address, note and résumé. Nothing else. | (removed) | §17.4. |
| `apply.js` `#js-send-application` | Send application (busy: Sending) | Send (busy: Sending) | §17.4; 1 word. See Questions #3. |
| `apply.js` `#js-unready` | Add {listed} to send. | (removed) | §17.4: button is always enabled; errors appear beside fields on press. |

#### Validation sentences (client and server)

| Where | Now | Final | Note |
|---|---|---|---|
| `apply.js` (client missing note) / `JobApplicationService.cs` (`note` empty) | *(new)* / Write a note to the employer. | Write a note. | §17.4; removes `employer`. |
| `JobApplicationService.cs` (`note` > 4,000 chars) | Keep your note to 4,000 characters or fewer. | (unchanged) | |
| `apply.js` (client missing résumé) / `JobApplicationService.cs` (`resume` null) | *(new)* / Attach your résumé. | Add your résumé. | §17.4; unified client and server. |
| `apply.js` (client missing email) / `JobApplicationService.cs` (`replyEmail` empty) | *(new)* / Give an email address the employer can reply to. | Enter an email address for replies. | Removes `employer`. |
| `apply.js` (client invalid email) / `JobApplicationService.cs` (`replyEmail` invalid) | *(new)* / That doesn't look like an email address. Check it. | Enter a valid email address. | Shorter, one-pass, no blame. |
| `apply.js` `TOO_LARGE` / `JobApplicationService.cs` (`ResumeProblem.TooLarge`) | That file is too large. Choose one of 5 MB or less. / That file is larger than 5 MB. Choose a smaller one. | That file is over 5 MB. Choose a smaller file. | Unified client and server. |
| `JobApplicationService.cs` (`ResumeProblem.Empty`, file present) | That file is empty. Choose your résumé again. | That file is empty. Choose another file. | Plain next step. |
| `JobApplicationService.cs` (`ResumeProblem.Unsupported`) | That file isn't a PDF or a Word document. Choose a PDF, .docx or .doc file. | That file isn’t a PDF or Word document. Choose a PDF, .docx or .doc file. | Tightened slightly. |

#### Server refusals

| Where | Now | Final | Note |
|---|---|---|---|
| `apply.js` `refused` (`not_found`) | This role is no longer listed, so it can’t take applications. | (unchanged) | |
| `apply.js` `refused` (`429`) | Try again in a minute. | Too many attempts. Try again in a minute. | States what happened and what to do next. |
| `apply.js` `refused` (`turnstile_failed`) | Steeple could not check that a person is sending this. Wait a moment and try again. | Couldn’t confirm you’re a person. Wait a moment and try again. | Plainer, active voice. |
| `apply.js` `refused` (`timedOut`) | Steeple is taking longer than usual to answer. Look under Roles you applied for before you send it again. | Steeple took too long to respond. Check Roles you applied for before sending again. | Shorter, one-pass. |
| `apply.js` `refused` (`status === 0`) | Steeple could not be reached, so your application was not sent. Try again in a moment. | Couldn’t reach Steeple, so your application wasn’t sent. Check your connection and try again. | Active, gives concrete next step. |
| `apply.js` `refused` (other error) | Your application could not be sent. Try again in a moment. | Couldn’t send your application. Try again in a moment. | Active voice. |
| `JobApplicationService.cs` (`own_role`, `already_applied`) | This is your own role, so you can't apply for it. / You have already applied for this role. | (unchanged) | API detail; web redirects to the role page. |

#### Application sent

| Where | Now | Final | Note |
|---|---|---|---|
| `apply.js` `applySheet` (`sent` `.js-h1`) | Application sent | (unchanged) | §17.4. |
| `apply.js` `applySheet` (`sent` `.js-lead` 1) | {j.employer} has your note and résumé. If they want to talk, they will email you at {a.sent.replyEmail}. | {j.employer} has your note and résumé. If they want to talk, they will email {a.sent.replyEmail}. | §17.4 exact wording. |
| `apply.js` `applySheet` (`sent` `.js-lead` 2) | You can find it again under Roles you applied for. | (removed) | §17.4. |
| `apply.js` `#js-see-applied` | See roles you applied for | (removed) | §17.4. |
| `apply.js` `#js-apply-done` | Back to the role | Back to roles | §17.4; returns to board as it was; 3 words. |

### 2.6 Roles you applied for

| Where | Now | Final | Note |
|---|---|---|---|
| `applied.js` `TITLE` | Roles you applied for | (unchanged) | |
| `applied.js` `appliedLeft` (signed out) | Each role you apply for on Steeple is listed here, with the day you sent it. | (unchanged) | Listed in Proposed cuts (see §17.2). |
| `applied.js` `appliedLeft` (loading) | Loading your applications | (unchanged) | |
| `applied.js` `appliedLeft` (failed) | Your applications could not be loaded. / button: Try again | Couldn’t load your applications. / button: Try again | Active voice. |
| `applied.js` `appliedLeft` (empty state) | You have not applied for a role yet. When you do, it is listed here with the day you sent it. | Roles you apply for appear here with the date you applied. | §17.4: one sentence; says what appears here and how. |
| `applied.js` `#js-applied-browse` (empty state) | Browse roles | (unchanged) | §17.4: kept in empty state. |
| `applied.js` `appliedOn` (row right) | Applied {dateShort} | (unchanged) | |
| `applied.js` `rowFor` (unlisted role `.js-row__meta`) | {whoLine}. No longer listed. | (unchanged) | |
| `applied.js` `.js-prose--after` | Each employer has your note and résumé, and writes to the email address you gave if they want to talk. Steeple does not show them anything else about you. | (removed) | §17.4. |
| `applied.js` `#js-applied-browse` (populated list) | Browse roles | (removed) | §17.4. |

### 2.7 Posting

#### Signed out and loading gates

| Where | Now | Final | Note |
|---|---|---|---|
| `post.js` `postLeft` (signed out) | Post a role | Post a role for free | §17.5. See Questions #1 on overlap with `Sign in to post a role`. |
| `post.js` `INTRO` (all three paragraphs) | Posting is free. There is no trial period and no card to enter. / The role is public as soon as you publish it. / The first time, you confirm a two-sentence statement of belief for your organization. It is asked once. | (removed) | §17.5. |
| `post.js` `#js-already-posted` | Already posted? See the roles you posted | (removed) | §17.5. |
| `post.js` `gateSheet` (signed out `.js-lead`) | Applications for your roles come to the account you sign in with. | (removed) | §17.5. |
| `post.js` `gateSheet` (account failed) | Your organizations could not be read just now. / button: Try again | Couldn’t load your organizations. Try again in a moment. / button: Try again | Active voice; drops “read just now”. |
| `post.js` `gateSheet` (account loading) | Loading | (unchanged) | |
| `post.js` `postSheet` (edit loading) | Loading the role | (unchanged) | |

#### Start step (removed) and “Fill in from a link”

| Where | Now | Final | Note |
|---|---|---|---|
| `post.js` `postSheet` (`step === 'start'`) | Is the role already posted somewhere? / Paste its link and Steeple fills in the steps for you. / Not posted anywhere yet? / Start with a blank role | (removed) | §17.5: Start step removed. |
| `post.js` (top of first step, new toggle button) | *(new)* | Fill in from a link | §17.5: opens link input in place. |
| `post.js` `<label for="js-url">` | Link to the role | (unchanged) | |
| `post.js` `#js-url` `placeholder` | https:// | (unchanged) | |
| `post.js` `#js-import` | Fill in from this link (busy: Reading the page) | Fill in (busy: Reading) | 2 words; matches toggle verb. |
| `post.js` (link box close button, new) | *(new)* | Cancel | 1 word. |
| `post.js` (replace confirmation when draft has answers, new) | *(new)* | Replace what you’ve entered with this link? / buttons: Replace, Cancel | §17.5: shown only when answers would be lost. |
| `post.js` `importLink` (success `#js-post-said`) | Filled in from {made.host}. Next takes you to what still needs you, then to Review. | Filled in from {made.host}. | Drops helper text explaining Next; fallback `{made.host}` = `your link`. |
| `post.js` `importLink` (empty URL) | Paste a link first, or start with a blank role. | Paste a link first. | User is already on the form. |
| `post.js` `importLink` (invalid URL) | That is not a web address. Copy the link from the address bar of the role’s page. | That isn’t a web address. Copy the link from the role’s page. | Shorter, one-pass. |
| `post.js` `UNREADABLE` (`422 import_unreadable`) | We couldn’t read that page. You can fill it in here. | Couldn’t read that page. Fill in the form below instead. | §17.5: stays on step; removes false “we”. |
| `post.js` `SOON` (`429`) | Try again in a minute. | Too many attempts. Try again in a minute. | States what happened and what to do. |
| `post.js` `NOT_CHECKED` (`turnstile_failed`) | Steeple could not check that a person is sending this. Wait a moment and try again. | Couldn’t confirm you’re a person. Wait a moment and try again. | Active voice. |
| `post.js` `importLink` (`>= 500`) | Steeple could not read the page just now. Try again in a moment, or start with a blank role. | Couldn’t reach that page right now. Try again, or fill in the form below. | User is already on the form. |
| `post.js` `importLink` (`status === 0`) | — | Couldn’t reach Steeple. Check your connection and try again. | As Publish says (Round 16). |

#### Step chrome (shared across steps 1–5)

| Where | Now | Final | Note |
|---|---|---|---|
| `post.js` `postLeft` heading (new / edit) | Post a role / Edit the role | (unchanged) | |
| `draft.js` `STEPS` & `post.js` `#js-step-title` | Organization / The role / Pay and dates / Description / Review | (unchanged) | §16.1, §17.5. |
| `post.js` `stepListHTML` `aria-label` | Steps | (unchanged) | |
| `post.js` `#js-step-count` | Step {at + 1} of 5 | (unchanged) | |
| `post.js` `goRow` (new role) | Next / Back | (unchanged) | `Back` omitted on first step once Start is removed. |
| `post.js` `goRow` (edit role) | Save changes (busy: Saving) / Back to review | (unchanged) | |
| `post.js` `goLabel` (Review, new) | Publish (busy: Publishing) | (unchanged) | |
| `post.js` `quietHTML` (`#js-restart`, `#js-restart-yes`, `#js-restart-no`, `.js-step__ask`) | Start again / Discard this role and start again? / Discard it / Keep it | (removed) | §17.5. |
| `post.js` `#js-edit-discard` | Discard changes | (unchanged) | Edit mode only; 2 words. |

#### Step 1: Organization

| Where | Now | Final | Note |
|---|---|---|---|
| `post.js` `organizationHTML` (edit mode `.js-step__lead`) | A role keeps the organization it was posted for. Changes here reach its other roles too. | Changes here update all roles for {d.employer}. | Shorter, concrete. |
| `post.js` `organizationHTML` (returning poster label & `aria-label`) | Which organization is hiring? | (unchanged) | |
| `post.js` `organizationHTML` (`#js-org-new`) | Another organization | (unchanged) | |
| `post.js` `organizationHTML` `.js-orgcard__meta` | {kind} · {tradition} · {website} | {kind}, {tradition}, {website} | Removes banned middle-dot separator (omit empty parts). |
| `post.js` `#js-org-details` | Edit its details | Edit details | 2 words. |
| `post.js` `orgFieldsHTML` (`employer` label) | Organization name | (unchanged) | |
| `post.js` `COMBOS.kind` label | Kind of organization | (unchanged) | |
| `post.js` `COMBOS.kind` placeholder | Church, school, mission board… | Church, school, mission board | Removes ellipsis. |
| `vocab.js` `KIND_LABELS` | Church, Denomination, Seminary or college, Christian school, K–6, Christian school, 7–12, Christian school, K–12, Mission board, Faith-based non-profit | Church, Denomination, Seminary or college, Christian school, K–6, Christian school, 7–12, Christian school, K–12, Mission board, Faith-based nonprofit | American spelling (`nonprofit`). |
| `post.js` `COMBOS.tradition` label | Tradition (optional) | (unchanged) | |
| `post.js` `COMBOS.tradition` placeholder | Start typing, for example Baptist | For example, Baptist | Matches Step 2 placeholder style. |
| `vocab.js` `TRADITIONS` | Anglican (ACNA) … Wesleyan (34 entries) | (unchanged) | |
| `combo.js` `rows` (open list custom row) | Use “{text}” | (unchanged) | |
| `combo.js` `rowsHTML` `.js-combo__none` (closed list no match) | Nothing matches “{typed}”. Choose one of these. | (unchanged) | |
| `post.js` `statementHTML` `.js-statement__why` | {employer} confirms this once, before its first role is published. | (removed) | §17.5. |
| `post.js` `statementHTML` (new label above statement) | *(new)* | Statement of belief | §17.5. |
| `questions.js` `STATEMENT.text` | We worship one God in three persons: Father, Son and Holy Spirit. We confess Jesus Christ as God and Savior, as the Scriptures teach. | (unchanged) | Owner-approved statement text. |
| `questions.js` `STATEMENT.confirm` | I confirm, on behalf of our organization, that this is what we believe. | (unchanged) | |
| `questions.js` `STATEMENT.note` | Employers confirm this themselves. Steeple does not review or certify any employer’s beliefs. | (removed) | §17.5. |
| `post.js` `#js-org-more` | Add a website and a few lines about {employer} | (unchanged) | §17.5; fallback `{employer}` = `the organization`. |
| `post.js` `orgExtrasHTML` (`website` label / placeholder) | Website (optional) / https:// | (unchanged) | |
| `post.js` `orgExtrasHTML` (`about` label) | About your organization (optional) | (unchanged) | |
| `post.js` `orgExtrasHTML` (`about` note) | Seekers read this under the role. | (unchanged) | Listed in Proposed cuts. |
| `draft.js` `problems` / `JobPostingRules.cs` (`employer` missing) | Name the organization. / Name the employer. | Enter the organization name. | Unified; removes `employer`. |
| `draft.js` `problems` / `JobPostingRules.cs` (`kind` missing) | Choose a kind of organization from the list. / Choose the kind of employer. | Choose a kind of organization from the list. | Unified; removes `employer`. |
| `draft.js` `problems` / `JobPostingService.cs` (`confirm` missing) | Confirm the statement to go on. / Confirm the statement of belief before you publish. | Confirm the statement of belief to continue. | Unified; names `statement of belief`. |
| `JobPostingService.cs` (`invalid_statement`) | The statement of belief has changed. Reload the page and confirm it again. | (unchanged) | |
| `JobPostingRules.cs` (`website` invalid) | Enter a web address, such as https://www.example.org. | (unchanged) | |
| `JobPostingService.cs` (org name changed on edit) | A role keeps the employer it was posted for. To use another name, post the role again. | A role keeps the organization it was posted for. To use another name, post a new role. | `organization`; clearer final clause. |
| `JobPostingRules.cs` `TooLong` (any text field) | Keep this to {max} characters or fewer. | (unchanged) | |

#### Step 2: The role

| Where | Now | Final | Note |
|---|---|---|---|
| `post.js` `#js-role-for` | For {d.employer} / button: Change | (unchanged) | Shown when Step 1 is skipped for a single confirmed organization. |
| `post.js` `roleStepHTML` (`title` label / placeholder) | Role title / For example, Youth Pastor | (unchanged) | |
| `post.js` `COMBOS.roleType` label | Kind of role | (unchanged) | |
| `post.js` `COMBOS.roleType` placeholder | Pastor, youth, worship… | Pastor, youth, worship | Removes ellipsis. |
| `post.js` `#js-hours-label` | Hours | Employment | §17.5: matches role page and filters. |
| `post.js` `#js-f-employment` (`HOURS_LABELS`) | Full-time, Part-time, Interim, Bivocational, Contract | (unchanged) | |
| `post.js` `roleStepHTML` (`hoursNote` label & placeholder) | Hours, in a few words (optional) / For example, 25 hours a week | (removed) | §17.5. |
| `post.js` `roleStepHTML` (`city` label) | Town | (unchanged) | |
| `post.js` `roleStepHTML` (`state` label / default `<option>`) | State / Choose | (unchanged) | `STATES`: 51 US state/DC names (unchanged). |
| `post.js` `#js-f-remote` | The role is remote | (unchanged) | |
| `post.js` `roleStepHTML` (remote `.js-note`) | For a remote role the town is your head office, and you can leave it out. | (unchanged) | Listed in Proposed cuts (relabel inputs when remote instead). |
| `draft.js` `problems` / `JobPostingRules.cs` (`title` missing) | Give the role a title. | (unchanged) | |
| `draft.js` `problems` / `JobPostingRules.cs` (`roleType` missing) | Choose a kind of role from the list. / Choose the kind of role. | Choose a kind of role from the list. | Unified client and server. |
| `draft.js` `problems` / `JobPostingRules.cs` (`employment` missing) | Choose the hours. | Choose an employment type. | Matches renamed `Employment` label. |
| `draft.js` `problems` / `JobPostingRules.cs` (`city` missing) | Enter the town. | (unchanged) | |
| `draft.js` `problems` / `JobPostingRules.cs` (`state` missing) | Choose the state. | (unchanged) | |
| `JobPostingService.cs` (`place_not_found`) | We couldn't find that town. Check the spelling. | Couldn’t find that town. Check the spelling and state. | Drops false “we”; wrong state triggers this error too. |

#### Step 3: Pay and dates

| Where | Now | Final | Note |
|---|---|---|---|
| `post.js` `#js-pay-label` | Pay (optional) | (unchanged) | |
| `post.js` `payStepHTML` (pay note) | Seekers look at pay first. | (removed) | §17.5. |
| `post.js` `#js-pay-min` placeholder / `aria-label` | From $ / Lowest pay in dollars | From / Lowest pay in dollars | §17.10: "$" is a fixed prefix inside the box, so the placeholder drops it. |
| `post.js` `#js-pay-max` placeholder / `aria-label` | To $ / Highest pay in dollars (optional) | To / Highest pay in dollars (optional) | §17.10, as above. |
| `post.js` `#js-pay-period` `aria-label` / `<option>`s | Pay period / a year, an hour, a month | (unchanged) | |
| `post.js` `#js-f-housing` | Housing is provided | (unchanged) | §17.5. |
| `post.js` `payStepHTML` (`closes` label) | Applications close (optional) | (unchanged) | §17.5. |
| `post.js` `payStepHTML` (`closes` note) | Leave it blank if the role is open until filled. | (removed) | §17.5. |
| `post.js` `#js-f-sof` | Applicants must agree with {employer}’s statement of faith | Applicants must agree with our statement of faith | §17.5; avoids awkward possessives on org names ending in `s`. |
| `post.js` `payStepHTML` (SoF note, ticked / unticked) | Applicants say they agree when they apply. Untick this if the role does not ask it. / Applicants are not asked about a statement of faith. | (removed) | §17.5. |
| `post.js` `payStepHTML` (edit mode legacy `payText`) | Seekers also see “{p.draft.payText}” beside the pay. | (unchanged) | Listed in Proposed cuts. |
| `draft.js` `problems` / `JobPostingRules.cs` (max without min) | Enter the lowest pay as well, or leave both empty. / Give the lowest figure the role pays, or leave pay out. | Enter the lowest pay as well, or leave both blank. | Unified; `blank` is plainer. |
| `draft.js` `problems` (non-numeric pay) | Enter the pay as figures only, for example 25 or 60,000. | Enter numbers only, for example 25 or 60,000. | Plainer US wording. |
| `JobPostingRules.cs` (pay <= 0) | Enter pay as a figure above zero. | Enter a pay amount above zero. | Plainer US wording. |
| `JobPostingRules.cs` (pay > max) | That pay figure is too large. | That pay amount is too large. | Plainer US wording. |
| `JobPostingRules.cs` (missing pay period) | Choose whether the pay is for a year, a month or an hour. | (unchanged) | |
| `draft.js` `problems` / `JobPostingRules.cs` (max < min) | The highest figure can’t be lower than the lowest. | The highest pay can’t be less than the lowest. | Plainer US wording; matches `Lowest pay` / `Highest pay`. |
| `draft.js` `problems` (implausible for period) | That reads “{payLong}”. Choose how often it is paid, or check the figures. | That reads “{payLong}”. Check the pay period or the amount. | Shorter, names `pay period`. |
| `draft.js` `problems` / `JobPostingRules.cs` (date passed) | Choose a closing date that hasn’t passed. | (unchanged) | |
| `draft.js` `problems` / `JobPostingRules.cs` (date > 366 days) | Choose a closing date within a year. / Choose a closing date within the next year. | Choose a closing date within a year. | Unified client and server. |
| `JobPostingRules.cs` (both date and no closing date) | Choose a closing date or no closing date, not both. | (unchanged) | |

#### Step 4: Description

| Where | Now | Final | Note |
|---|---|---|---|
| `post.js` `descriptionHTML` (`summary` label) | Describe the role | (unchanged) | |
| `post.js` `descriptionHTML` (`summary` placeholder) | What the role is, what the person will do, who you are looking for, and what you offer. | (unchanged) | Also listed in Proposed cuts. |
| `post.js` `descriptionHTML` (`summary` note) | Start a line with a dash (-) for a bullet point. A short line such as Responsibilities, just above bullet points, shows as their heading. | (removed) | §17.5: §17.3 recognizes pasted lists automatically. |
| `draft.js` `problems` / `JobPostingRules.cs` (`summary` missing) | Describe the role. | (unchanged) | |

#### Step 5: Review

| Where | Now | Final | Note |
|---|---|---|---|
| `post.js` `reviewHTML` `.js-step__lead` | Posting for {employer}. This is how seekers will read it. | (removed) | §17.5. |
| `post.js` `reviewHTML` (empty title fallback) | Untitled role | (unchanged) | |
| `post.js` `reviewHTML` (empty description fallback) | No description yet. | (unchanged) | |
| `post.js` `reviewHTML` (About block heading) | About {employer} | (unchanged) | Fallback: `About your organization`. |
| `post.js` `#js-review-about` | Add a few lines about {employer} | (removed) | §17.5. |
| `post.js` `editLink` (desktop) | Edit | (unchanged) | |
| `post.js` `editLink` (phone `.js-edit__what`) | Edit the role / Edit the pay and dates / Edit the description / Edit the organization | Edit role / Edit pay and dates / Edit description / Edit organization | Drops filler `the`. |
| `post.js` `#js-needs` `.js-needs__say` | Still needed | (unchanged) | |
| `post.js` `NEEDS` (missing answers in `#js-needs`) | The organization’s name / The kind of organization / The statement, confirmed / A title / The kind of role / The hours / The town / The state / A description | Organization name / Kind of organization / Statement of belief / Role title / Kind of role / Employment / Town / State / Description | Each item matches its exact field label; replaces `The hours` with `Employment`. (`pay` and `closes` continue to show their problem sentence.) |
| `post.js` `refused` (`429`) | Try again in a minute. | Too many attempts. Try again in a minute. | States what happened and what to do. |
| `post.js` `refused` (`turnstile_failed`) | Steeple could not check that a person is sending this. Wait a moment and try again. | Couldn’t confirm you’re a person. Wait a moment and try again. | Active voice. |
| `post.js` `refused` (`not_found`) | This role could not be found. It may have been deleted. | This role wasn’t found. It may have been deleted. | Contraction. |
| `JobPostingService.cs` (`too_many_roles`) | You have 20 roles listed, which is the most one account can have. Close one to list another. | (unchanged) | |
| `post.js` `refused` (`timedOut`) | Steeple is taking longer than usual to answer. Try again in a moment. | Steeple took too long to respond. Check Roles you posted before trying again. | Prevents accidental duplicate posting; mirrors apply timeout. |
| `post.js` `refused` (`status === 0`) | Steeple could not be reached, so the role was not {verb}. Try again in a moment. | Couldn’t reach Steeple, so the role wasn’t {verb}. Check your connection and try again. | `{verb}`: `published` / `saved`. |
| `post.js` `refused` (other error) | The role could not be {verb}. Try again in a moment. | Couldn’t {verb} the role. Try again in a moment. | Active voice (`publish` / `save`). |

#### Published

| Where | Now | Final | Note |
|---|---|---|---|
| `post.js` `publishedHTML` `.js-h1` | Published | (unchanged) | §17.5. |
| `post.js` `publishedHTML` `.js-lead` (first) | {j.title} is public on Steeple now. This is how seekers see it in the list. | (removed) | §17.5. |
| `post.js` `#js-link-label` | The role’s address | (removed) | §17.5. |
| `post.js` `#js-copy-link` | Copy link / Link copied | (unchanged) | §17.5. |
| `post.js` `publishedHTML` (email line) | Applications arrive by email at {email}, and under Roles you posted. | Applications will be emailed to {email}. | §17.5 exact wording. See Questions #5 for accounts with no email. |
| `post.js` `publishedHTML` (first-role statement paragraph) | {j.employer} has confirmed the statement, so later roles are published without that step. | (removed) | §17.5. |
| `post.js` `#js-see-role` | See the role | (unchanged) | §17.5; 3 words. |
| `post.js` `#js-post-another` | Post another role | (unchanged) | §17.5: moved into the Published button pair; 3 words. |
| `post.js` `#js-see-roles` | Roles you posted | (removed) | §17.5: replaced by `Post another role`; reachable via account menu. |

### 2.8 Roles you posted

#### List

| Where | Now | Final | Note |
|---|---|---|---|
| `posted.js` `listTitle` `.js-office__title` | {orgName} / Roles you posted | (unchanged) | |
| `posted.js` `postedLeft` (signed out) | The roles your organization has posted are listed here, each with the applications sent to it. | (unchanged) | Listed in Proposed cuts (see §17.2). |
| `posted.js` `postedLeft` (loading) | Loading your roles | (unchanged) | |
| `posted.js` `postedLeft` (failed) | Your roles could not be loaded. / button: Try again | Couldn’t load your roles. / button: Try again | Active voice. |
| `posted.js` `postedLeft` (empty state) | You have not posted a role yet. When you do, it is listed here with the applications sent to it. | Roles you post appear here with their applications. | Shorter, active; matches `/applied` empty state. |
| `posted.js` `#js-post-first` | Post a role | (unchanged) | |
| `posted.js` `postedSheet` (empty right pane) | No roles posted yet / Posting is free, and a role is public as soon as you publish it. | (unchanged) | Listed in Proposed cuts (duplicates empty left pane on desktop). |
| `posted.js` `STATUS` & `statusLine` | Live / Closed / Expired / Taken down by Steeple + `, {n} application(s)` or `, no applications yet` | (unchanged) | Counts now refreshed on every visit (§17.6). |
| `posted.js` `postedLeft` (row `.js-row__meta`) | {where} / {role.employer.name}, {where} | (unchanged) | `{where}` is `{town}, {state}` or `Remote`. |
| `posted.js` `#js-post-another` (left column) | Post another role | (removed) | §17.6: header already has `Post a role`. |

#### One role (live, closed, date passed, taken down)

| Where | Now | Final | Note |
|---|---|---|---|
| `posted.js` `backRow` | {listTitle} | (unchanged) | |
| `posted.js` `postedSheet` (`!role`) | Role not found / It is not among the roles this account posted. If you posted it under another sign-in, sign out and sign in that way. | Role not found / This role isn’t on this account. If you posted it with another account, sign out and sign in with that one. | Uses `account`, never `sign-in` as a noun. |
| `posted.js` `statusSay` (live) | Live on Steeple. | (unchanged) | |
| `posted.js` `statusSay` (closed) | Closed on {dateLong}. It is off the board until you reopen it. | (unchanged) | |
| `posted.js` `statusSay` (expired, closing date passed) | Expired. Its closing date, {dateLong}, has passed, so it is off the board. | Expired on {dateLong}. It’s off the board. | One-pass, removes three-clause pileup. |
| `posted.js` `statusSay` (expired, 60 days passed) | Expired. It was on the board for 60 days, so it has come off. | Expired after 60 days. It’s off the board. | One-pass. |
| `posted.js` `statusSay` (taken down) | Taken down by Steeple. It is off the board and can’t be reopened. | (unchanged) | |
| `posted.js` `#js-posted-status` (count suffix) | {n} application(s), newest first. / No applications yet. | {n} applications, newest first. / 1 application. / No applications yet. | Avoids “1 application, newest first.”; counted from listed applications (§17.6). |
| `post.js` `saveEdit` (`#js-posted-said`) | Your changes are saved. | (unchanged) | |
| `posted.js` `posted-shut` (`#js-posted-said`) | The role is closed and off the board. | (unchanged) | |
| `posted.js` `reopen` (`#js-posted-said`) | The role is back on the board. | (unchanged) | |
| `posted.js` `#js-posted-see`, `#js-posted-edit`, `#js-posted-shut`, `#js-posted-reopen` | See the role / Edit the role / Close the role / Reopen the role | (unchanged) | All 3 words; consistent phrasing. |
| `posted.js` `reopenHTML` `.js-q__ask` | When do applications close now? | Choose a new closing date | Plainer prompt. |
| `posted.js` `reopenHTML` `.js-q__why` | The closing date has passed. Give a new one, or reopen the role with no closing date. | The old closing date passed. Enter a new date, or reopen with no closing date. | Tighter, active. |
| `posted.js` `#js-reopen-date` `aria-label` / placeholder | New closing date / MM/DD/YYYY | (unchanged) | See Questions #6 on native date input. |
| `posted.js` `posted-reopen-date` (passed date) | Choose a closing date that hasn’t passed. | (unchanged) | |
| `posted.js` `posted-reopen-date` (bad format) | Enter the date as month, day, year, for example 01/15/2027. | Enter a date as MM/DD/YYYY, for example 01/15/2027. | Matches the placeholder format. |
| `posted.js` `#js-reopen-go` | Reopen with this date | Reopen | 1 word (was 4). |
| `posted.js` `#js-reopen-none` | No closing date | (unchanged) | 3 words. |
| `posted.js` `#js-reopen-cancel` | Not now | Cancel | Plain standard word. |
| `posted.js` `failed` (`429`) | Try again in a minute. | Too many attempts. Try again in a minute. | States what happened and what to do. |
| `JobPostingService.cs` (`taken_down`) | Steeple took this role down, so it can't be reopened. | (unchanged) | |
| `posted.js` `failed` (other error) | The role could not be {verb}. Try again in a moment. | Couldn’t {verb} the role. Try again in a moment. | Active voice (`close` / `reopen`). |

#### Applications, reply, and résumé viewer

| Where | Now | Final | Note |
|---|---|---|---|
| `posted.js` `applicationsHTML` (loading) | Loading its applications | Loading applications | Drops unnecessary pronoun `its`. |
| `posted.js` `applicationsHTML` (failed) | Its applications could not be loaded. / button: Try again | Couldn’t load applications. / button: Try again | Active voice. |
| `posted.js` `applicationsHTML` (empty, live) | Each application arrives here, and is also emailed to {email}. | Applications appear here and are emailed to {email}. | Tighter; fallback if no email: `Applications appear here.` |
| `posted.js` `applicationsHTML` (empty, not live) | Nobody applied while it was listed. | No one applied while this role was listed. | Plainer referent (`this role`). |
| `posted.js` `#js-app-gone` | The application that link was for is no longer here. Its sender may have deleted their account. | That application is no longer here. The applicant may have deleted their account. | Cleaner first pass; `applicant` instead of `sender`. |
| `posted.js` `resumeHTML` (PDF / Word) | Open {name} / Download {name} | (unchanged) | |
| `posted.js` `resumeHTML` (file failed) | That file could not be opened. Try again in a moment. | Couldn’t open that file. Try again in a moment. | Active voice. |
| `posted.js` `#js-reply-{id}` | Reply by email | (unchanged) | 3 words. |
| `posted.js` `.js-draft--reply` `.js-draft__label` | Write to | (unchanged) | |
| `posted.js` `.js-draft--reply` `.js-draft__more` | Subject: {role.title} at {role.employer.name} | (unchanged) | |
| `posted.js` `#js-reply-copy-{id}` | Copy address / Address copied | (unchanged) | 2 words. |
| `posted.js` `.js-inbox__after` | A résumé is the file its sender chose. Steeple does not open or check it. | (unchanged) | §17.6: kept once as §7 no-virus-scan mitigation. |
| `posted.js` `viewerLayer` (loading) | Opening the résumé | (unchanged) | |
| `posted.js` `viewerLayer` (failed) | The résumé could not be opened. Try again in a moment. | Couldn’t open the résumé. Try again in a moment. | Active voice. |
| `posted.js` `#js-viewer-save` | Download | (unchanged) | |
| `posted.js` `#js-viewer-close` | Close | (unchanged) | |

### 2.9 Delete account dialog

| Where | Now | Final | Note |
|---|---|---|---|
| `accountPanel.js` `#js-dialog-title` (ask) | Delete your account? | (unchanged) | §17.1: dialog unchanged. |
| `accountPanel.js` `.js-dialog__say` (lead) | Deleting your account removes: | (unchanged) | |
| `accountPanel.js` `.js-points` items | the applications you sent, with their résumés / the roles you posted[, which come off the board] / the applications sent to those roles, with their résumés | (unchanged) | |
| `accountPanel.js` `.js-dialog__say` (warning) | This cannot be undone. | (unchanged) | |
| `accountPanel.js` `.js-q__error` (failed) | Your account could not be deleted. Try again in a moment. | Couldn’t delete your account. Try again in a moment. | Active voice, consistent with other errors. |
| `accountPanel.js` `#js-delete-confirm` | Delete account (busy: Deleting) | (unchanged) | 2 words. |
| `accountPanel.js` `#js-delete-cancel` | Keep account | (unchanged) | 2 words. |
| `accountPanel.js` `#js-dialog-title` (done) | Your account is deleted | (unchanged) | |
| `accountPanel.js` `.js-dialog__say` (done) | You are signed out. | (unchanged) | |
| `accountPanel.js` `#js-delete-done` | Browse roles | (unchanged) | |

### 2.10 The 404 page

| Where | Now | Final | Note |
|---|---|---|---|
| `public/404.html` `<title>` | Page not found \| Steeple | (unchanged) | |
| `public/404.html` `.nf__brand` | Steeple | (unchanged) | |
| `public/404.html` `.nf__title` | There’s nothing at this address | (unchanged) | |
| `public/404.html` `.nf__prose` | The link may be out of date, or it may have been mistyped. | (unchanged) | |
| `public/404.html` `.nf__cta` | Browse roles | (unchanged) | |

### 2.11 The server-rendered role page

| Where | Now | Final | Note |
|---|---|---|---|
| `RoleDocumentRenderer.cs` `RoleTitle` (`<title>`, `og:title`, `twitter:title`) | {role.Title} at {role.Employer.Name}, {where} \| Steeple | (unchanged) | `{where}` is `Remote` or `{Town}, {State}`. |
| `RoleDocumentRenderer.cs` `RoleDescription` (`meta` / `og` / `twitter`) | {Title} at {Employer}[ in {Town}, {State}]. [Remote, ]{employment}[, {pay}].[ Closes {date}.][ {summary}] | (unchanged) | |
| `RoleDocumentRenderer.cs` `.js-back` | All roles | (unchanged) | |
| `RoleText.cs` `Who` (remote with head office) | {employer}. Remote; head office in {office.Town}, {office.State}. | {employer}. Remote, head office in {office.Town}, {office.State}. | Removes semicolon; stays in step with `browse.js` `whoLine`. |
| `RoleText.cs` `Who` (remote without head office / in-person) | {employer}. Remote. / {employer}, {place.Town}, {place.State} | (unchanged) | |
| `RoleDocumentRenderer.cs` `AppendRole` (`Workplace`, `Pay`, `Employment`, `Closes`, `Tradition`) | Same values as `role.js` `factsHTML` | (unchanged) | |
| `RoleDocumentRenderer.cs` `AppendRole` (`Statement of faith`, `true`) | Applicants must agree | Applicants must agree | §17.3; stays in step with `role.js`. |
| `RoleDocumentRenderer.cs` `AppendRole` (`Statement of faith`, `true` note) | The listing asks applicants to agree with this employer’s beliefs. Steeple does not hold the statement; ask {employer.Name} for it. | (removed) | §17.3. |
| `RoleDocumentRenderer.cs` `AppendRole` (`Statement of faith`, `false`) | Not required | (unchanged) | |
| `RoleDocumentRenderer.cs` `AppendRole` (`Statement of faith`, `null`) | Not mentioned in the listing | Not stated | Removes `listing`; stays in step with `role.js`. |
| `RoleDocumentRenderer.cs` `AppendRole` (`Housing`) | Offered | Provided | Stays in step with `role.js`. |
| `RoleDocumentRenderer.cs` `AppendRole` `a.js-apply` | Apply on Steeple | Apply | §17.3. |
| `RoleDocumentRenderer.cs` `AppendRole` `p.js-act__next` | You sign in, write a short note and attach one résumé. {employer.Name} reads it on Steeple. | (removed) | §17.3. |
| `RoleDocumentRenderer.cs` `AppendRole` `h2.js-h2` / `p.js-role__posted` | About {employer.Name} / Posted {date} | (unchanged) | |
| `RoleDocumentRenderer.cs` `JobDescription` (JSON-LD remote line) | This role is remote. | (unchanged) | |
| `RoleDocumentRenderer.cs` `RenderRoleNotFound` `<title>` | Role no longer listed \| Steeple | (unchanged) | |
| `RoleDocumentRenderer.cs` `RenderRoleNotFound` `.nf__brand`, `.nf__title`, `.nf__prose`, `.nf__cta` | Steeple / This role is no longer listed / It may have been filled, or its closing date may have passed. / Browse roles | (unchanged) | |

### 2.12 The two emails

| Where | Now | Final | Note |
|---|---|---|---|
| `JobApplicationService.cs` `ReceivedEmail` (subject) | New application: {job.Title} | (unchanged) | |
| `JobApplicationService.cs` `ReceivedEmail` (`TextBody`) | {application.ApplicantName} applied for {job.Title} at {job.Organization.Name}.<br><br>Their note and résumé are on Steeple, under Roles you posted. | (unchanged) | Privacy rule (§6): no note, reply email, or résumé in the email. |
| `EmailCta.cs` `Label` (`JobApplicationReceived`) | Read the application | (unchanged) | Appended as `Read the application: {url}` by `NotificationDispatcher`. |
| `JobPostingService.cs` `TellOperatorAsync` (subject) | New role: {job.Title} at {employer} | (unchanged) | |
| `JobPostingService.cs` `TellOperatorAsync` (`TextBody`) | A role was published on Steeple.<br><br>{job.Title}<br>{employer}<br>{where}<br><br>{webBase}/role/{job.Slug}<br><br>You can take it down from the Jobs page in Admin. | (unchanged) | `{where}` is `Remote`, `Remote ({office.Town}, {office.State})`, or `{place.Town}, {place.State}`. Admin’s nav tab is literally `Jobs`. |

---

## 3. Proposed cuts

Strings and elements not removed by §17 that appear unneeded:

- **`browse.js` `.js-foot`** (`Hiring? Post a role for free, or see the roles you posted.`): `Post a role` is already in the header on every screen, and `see the roles you posted` is a dead end for signed-out visitors.
- **`role.js` `actHTML` own-role second sentence** (`Seekers see the role as it is on this page.`): explanatory helper text on a page that is already the public role page.
- **`role.js` `#js-to-applied`** (`Roles you applied for` button in the already-applied banner): redundant once `Roles you applied for` lives in the header account menu (§17.1).
- **`applied.js` line 34 & `posted.js` line 82** (signed-out left-column sentences on `/applied` and `/posted`): the headings `Roles you applied for` and `Roles you posted` already name what is behind sign-in, matching §17.2’s removal of sign-in lead sentences.
- **`post.js` `orgExtrasHTML` `about` note** (`Seekers read this under the role.`): helper text explaining a self-evident field (`About your organization (optional)`).
- **`post.js` `roleStepHTML` remote note** (`For a remote role the town is your head office, and you can leave it out.`): helper text; changing the field labels to `Head office town (optional)` and `State (optional)` when `The role is remote` is checked removes the sentence.
- **`post.js` `payStepHTML` legacy `payText` note** (`Seekers also see “{payText}” beside the pay.`): reports a value the form gives the user no way to edit or remove.
- **`post.js` `descriptionHTML` placeholder** (`What the role is, what the person will do, who you are looking for, and what you offer.`): optional if `Describe the role` is left clean without a placeholder sentence, matching §17.4’s note field.
- **`posted.js` `postedSheet` empty right pane** (`No roles posted yet` + `Posting is free, and a role is public as soon as you publish it.`): on desktop this duplicates the empty-state copy already shown in the left column.
- **`listing.js` `suggestions` remote note suffix** (`, at the end of the list`): explains page layout mechanics instead of matching the plain `{n} roles` note on other suggestion rows.

---

## 4. Questions

1. **Signed-out `/post` heading (§17.2 vs §17.5):** §17.2 lists the three sign-in headings as `Sign in to apply`, `Sign in to post a role`, and `Sign in`. §17.5 says signed-out `/post` is the heading `Post a role for free` and the sign-in panel. Should signed-out `/post` show one heading (and if so, which one), or `Post a role for free` on the page and `Sign in to post a role` above the buttons?
2. **Terms link label (`agreements.js` is shared with `Steeple.Web.v2`):** `src/Steeple.Web.v2/src/data/agreements.js` and `terms.html` both title the document `Terms & safety`, while §17.2 writes `By continuing you agree to Steeple's Terms and Privacy policy`. Should the job board label the link `Terms` (diverging from `terms.html`’s `<title>`), or `Terms & safety`, or is `terms.html` being retitled `Terms`? **Settled in Round 16:** `Terms & safety`, the page’s own title.
3. **Apply submit button:** §17.4 refers to the button as `Send` (`and Send`, `Send is always enabled`), while `apply.js` currently uses `Send application`. Confirm whether to ship `Send` or keep `Send application`.
4. **Apply form when an Apple account has no email address:** §17.4 uses `Sending as {name}, {email}.` with `Change email`. When `user.email` is empty, should the screen show `Sending as {name}.` with the `Reply email` input already open?
5. **Published screen when an Apple account has no email address:** §17.5 specifies `Applications will be emailed to {address}.`, which `post.js` currently omits when `user.email` is empty. When an account has no email, should Published show `Applications appear under Roles you posted.` or omit the sentence?
6. **Reopen closing-date field on “Roles you posted”:** Step 3 (`post.js`) uses a native `<input type="date">`, while `#js-reopen-date` (`posted.js`) is still a text input with placeholder `MM/DD/YYYY`. Is `#js-reopen-date` switching to `<input type="date">` (making the `MM/DD/YYYY` placeholder and format error unnecessary)?
7. **Oxford comma and `nonprofit`:** The existing copy omits the Oxford comma (`Virginia, DC and Maryland`, `Father, Son and Holy Spirit`) and hyphenates `non-profit`. Confirm whether `nonprofit` (unhyphenated American spelling) is preferred while continuing to omit the Oxford comma.
