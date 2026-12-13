# Job board design

Status: design closed 21 November 2026 after three comp rounds and Jeremy's rulings. What to
build is in `docs/backlog/job-board/design.md`; the phases are in `build_plan.md` beside it.
This file remains the record of his words, the rounds and why each thing was decided.

## Jeremy's brief verbatim

> Have a read of NOTES.md - we are pivoting th strategy somewhat and thinking of targeting a
> job board first to build momentum and name recognition within the right circles i.e.
> decision makers before expanding out into other verticals like venue hire, conferences,
> retreats. Review the notes. I think it'll be useful to have both a list and map view for
> this purpose. As as niche, there is no remote work in ministry, and alot of other sites
> don't seem to serve users who need a way to list for free. Use dynamic workflows to
> prototype out a really nice, simple flow.

Jeremy, 4 October, the bar for this round:

> yea, we just need a really good, streamlined, usable flow for both employers and
> employees that serves this niche really well.

## Spec (numbered from the brief and NOTES.md)

1. A ministry job board comes first, to build momentum and name recognition with decision
   makers (pastors, boards, heads of school, denominational staff). Venue hire, retreats
   and conferences follow on the same platform.
2. Seekers get both a list view and a map view.
3. Ministry has no remote work: every role has a place, so location is first-class.
4. Employers can list for free. Other boards charge, which shuts out small churches and
   ministries.
5. The flow is really nice and simple.
6. Faith-specific filtering that LinkedIn and Indeed lack (NOTES.md): role type, employer
   type (churches, denominations, seminaries and colleges, Christian schools K-6 and 7-12,
   mission boards, faith-based non-profits), interim senior roles alongside full-time.
7. Employers can bring in listings they already have elsewhere without retyping
   (NOTES.md: "seamless integration").
8. The site is AI- and search-friendly (NOTES.md: "we can make our website AI friendly").

## Owner decisions — 4 October 2026

- "For now, the focus is narrowly on the job board." Venue hire, retreats and conferences
  are out of scope for design and navigation.
- Geography: national, with the map opening on the DC metro and Virginia.
- Applying: "Apply on Steeple" — seekers sign in and send a short note plus résumé;
  employers get a Steeple inbox. Résumé storage is new personal data and needs a contract
  amendment before build.
- Who posts: "Doctrinally orthodox gate" — employers affirm a creedal baseline and the
  first-listing review checks it. The baseline itself is open (Nicene Creed is the comp
  placeholder).
- Liberty's fair is 27 October 2026, but Jeremy, 5 October:

> it's unlikely we'll hit for 2026, so the aim is 2027. i understand that "no remote" isn't
> strictly true, but it's true for the most part. That's why i think we need to support both
> map and list views seamlessly

  Map and list must switch seamlessly (same filters, place and selection). Rare roles with
  no fixed workplace exist; their treatment is an owner call.

## Round 1 — 4 October 2026

Workshop: `/private/tmp/steeple-jobs-r1-BVivyP` (product stylesheet copied verbatim into
`product-css/`, Leaflet in `vendor/`, the approved starting-screen frames as the house
exemplar).

Workflow: an Opus agent gathers real public ministry listings and a market scan
(`data.js`, `MARKET.md`); two independent Opus agents then make comp sets of the seeker
flow (browse list and map, role detail, apply) and the employer flow (free posting,
import); a fresh Opus agent builds the contact sheet and `OPTIONS.md`.

Research (5 October, `MARKET.md`): 56 real listings captured. No board is free without
conditions across traditions and employer types; only Texas Baptists has a map (one state);
supply is scattered across 8+ boards, so import is the cold-start lever; 28 of 56 listings
state no salary. Competitors carry some remote parachurch head-office roles, and Liberty's Ministry Career
Fair is Tuesday 27 October 2026 (Champion Center, 136 organisations last year; employers
register via Handshake); Jeremy's answers are under Owner decisions.

Jeremy's steer, 4 October: "Don't use astra, only use opus 5.5". Every agent in this work
is Opus 5.5.

Comps (5 October): directions A–C in `opus-1/`, D–E in `opus-2/`, 340 shots, all clean on
the probe. Sheet `index.html` and report `OPTIONS.md` in the workshop. The sheet reviewer
recommends D (list or map on the left, the open role on the right, import fills the role
page) with transplants: E's named place labels, place-as-heading, seminary-aware Where box,
once-per-organization affirmation and empty state; B's nearest-first continuation and
employer grouping; A's "You applied" state and data-disclosure line. It flips to E if the map
must stay visible beside the list on desktop. A real-tap test found only D carries the
selected role across the map/list switch both ways. Awaiting Jeremy's verdict.

## Round 2 — 20 November 2026

Round 1's workshop was in `/private/tmp` and no longer exists: the comps, the 56 listings,
`MARKET.md`, `OPTIONS.md` and the handoff are gone. Only this document's conclusions
survived, and Jeremy never ruled on D or E.

Jeremy, 20 November:

> what are the design bases, can you build something out please. don't use opus 5.5. if you
> need to use sub agents, use fable 5.2

> i hope you're using /frontend-design:frontend-design yea?

Rulings from those words: every agent in this round is Fable 5.2 (this replaces the 4 October
"only use opus 5.5"); comp agents apply the `frontend-design` skill, which withdraws
letterspaced small-caps labels, middle-dot meta strings and the other generated-page tells.
Palette and typefaces stay the product's tokens.

Workshop: `runs/jobs-r2-WhBgNl` (git-ignored, inside the checkout so a reboot cannot take
it). `BRIEF.md` holds the numbered spec, the frozen decisions and what the record says D and
E are. The question for this round is D or E as the base: D puts the list or map on the
left behind a toggle with the open role on the right; E makes the place the heading, groups
the list by area and keeps the map visible beside it on desktop.

Research (20 November, `data.js`, `DATA.md`, `MARKET.md`): 55 real listings from 21 boards,
41 of them in Virginia, DC and Maryland; nothing synthetic. No board read is free to any
employer of any tradition without conditions. The only map search seen is SBC of Virginia's
(one state, one denomination). Virginia, Maryland and DC each require pay in a public job
posting and the duty is the employer's, yet 30 of the 55 listings state none; how the three
laws apply to clergy roles is not confirmed. Confirmed fairs: Hillsdale's Classical School
Job Fair 18–19 February 2027 and Liberty's Education Career Fair 23 March 2027; Liberty's
2027 ministry fair date is not confirmed.

Comps (21 November): D in `d/`, E in `e/`, 238 final shots, all clean on the probe. Sheet
`index.html` and report `OPTIONS.md` in the workshop. Roles above the fold on arrival: D 10,
9 and 7 (desktop, phone, narrow); E 7, 6 and 4. Both keep the selected role across the
map/list switch both ways, confirmed by a second real-tap test with different roles. That
test found E's phone card covering half the map when three roles share a town. The lead
recommends D with five pieces from E (the selected role's pin, the employment word on rows,
area grouping as an ordering, the count out to the United States, US date order); it flips
to E if the map must be on screen at all times on desktop. Seven open questions are in
`OPTIONS.md` section 7. Awaiting Jeremy's verdict.

### Jeremy's verdict on round 2 — 21 November 2026

> Can you get two sonnet 5.5 subagents to role play each and see which is more intuitive? My
> thoughts are,
> - On desktop: the list on the left is really important to have because it shows all the
>   role titles, and the map being on the right is really nice as a way for me to "focus" in
>   on jobs, which then changes what shows in the list on the left. I like this about E alot
>   where it allows me to browse by area, but i can also browse the single listings on the
>   left.
> - On mobile: I think D looks better, again mostly because it's more compact and more stuff
>   can be on the screen. But we'll definitely have to do a list vs map toggle.
> - i like the compact nature of D's headers, you're right that it allows more listings to
>   be shown on the screen.
> - It's going to be really important to get the listing and applying flows really easy to
>   use, frictionless, and easy to extend and iterate on as we get feedback from users.

Rulings:

1. Desktop takes E's structure: the list of role titles on the left, the map on the right,
   and the map narrows what the list shows. Browsing by area and browsing single listings
   both stay.
2. Phone takes D: compact, with a list/map toggle.
3. Headers are D's compact ones on every frame, so more listings fit.
4. Posting a role and applying must be frictionless, and built so they are easy to extend
   as user feedback arrives.
5. The lead's recommendation of D on desktop is refused; the measured density point is
   kept and answered by ruling 3.

Walkthrough test: two Sonnet 5.5 agents each use one prototype blind (screenshots and real
presses only, no source) through the same seeker and employer tasks; logs in the workshop's
`walk/`.

### Walkthrough results — 21 November 2026

One Sonnet 5.5 agent per prototype, thirteen identical tasks (`walk/TASKS.md`), logs in
`walk/d-LOG.md` and `walk/e-LOG.md`. One simulated user each, so these are leads to check
with real people, not proof.

- Desktop place browsing: E took 2 actions with no wrong turns to compare Lynchburg with
  Richmond (ease 5); D took 5 with one wrong turn (ease 4), and its tester said the map did
  not help. Finding what lies outside the region: E 2 actions, D 5.
- "Where is this role and what is near it" was the worst task in both (D ease 3, E ease 2).
  D's role page has no map; E's map showed only roles matching the active filter and its
  zoom moved the selected pin off screen.
- Applying scored 5 in both, with no wrong turns. Both testers found the "who sees what"
  wording clear, and neither could find their application again afterwards.
- Posting finished unaided in both (D 10 actions, ease 3; E 13, ease 4). Both administrators
  could not answer pay or the statement-of-faith question, both hesitated at affirming a
  creed on the organization's behalf, and both read the red "Placeholder wording" note as an
  error. E's phone posting was the hardest flow tested (15 actions, 2 wrong turns).
- Words both testers stumbled on: "No fixed workplace" (they looked for "remote"),
  "Interim" as an hours filter when they wanted interim pastor roles, and "Statement of
  faith: Required" on a role whose application never asks for one.
- The lead confirmed that the browser's Back button from an open role leaves the site in
  both prototypes. Build invariant: an open role is a history entry, and Back returns to the
  list with place, filters and scroll position kept.

## Round 3 — 21 November 2026

Jeremy, 21 November, on the proposal to build the synthesis: "yep, proceed". And, when test
presses on the prototype's email links opened drafts in his mail app:

> Stop opening new emails, it's confirmed to work.

Ruling from that: no prototype the instruments press may contain a real `mailto:`, `tel:` or
`sms:` link, and `tools/shoot.js` and `tools/walk.js` cancel such navigations.

Workshop: `runs/jobs-r3-pGEeTT`. Prototype `s/index.html`, sheet `index.html`, report
`OPTIONS.md`, brief `BRIEF.md`, designer's notes `s/NOTES.md`. Designer Fable 5.2; blind
tester Sonnet 5.5.

What was built, per the round 2 rulings: on desktop the list of role titles stays on the
left and the map on the right narrows it (an area, then a town, then back out); single
roles sit under slim area bands with counts; a role opens over the map with a small map
inside it. On a phone it is D with a list/map switch. D's compact header on every frame.
D's employer flow. Apply and posting forms are drawn from declared question lists.

Measured: roles above the fold on arrival 10, 9 and 7 (desktop, phone, narrow), equal to D
and above E's 7, 6 and 4. In the same 13-task blind walkthrough the tester completed all
13 with 2 arguable wrong turns (D 10, E 8); "where is this role and what is near it" took
2 actions with none wrong (D 6 with 4 wrong, E 6 with 5 wrong); the browser's Back button
returns to the list as it was.

Defects to fix in place and eleven owner calls are in `OPTIONS.md` sections 4 and 5. The
largest: posting on a phone keeps its unanswered-questions list and Continue far below the
fold; nearby and regional counts do not visibly add up; a filtered list gives no sense of
distance; whether the affirmation may be handed to someone else; and how long first-role
review takes. Awaiting Jeremy's verdict.

### Jeremy's steer on round 3 — 21 November 2026

On first opening the prototype the map showed OpenStreetMap's "Access blocked" tiles ("this
is what i see.."): OSM blocks tiles for pages with no referrer, which is every page opened
from disk. The workshop is now served from `http://127.0.0.1:8765`. Invariant for every
later round: show Jeremy a prototype over http, never as a `file://` page.

With the map working, on the focused view (Shenandoah Valley and Charlottesville pressed)
and with the employer group "2 roles at Fourth Presbyterian Church, Bethesda, MD" circled
in red:

> Tidy up the left hand side panel when focused. it's very very confusing. there's no need
> for a "nearest other places...
>
> The map also shouldn't change to another view when you click on something.
>
> circled in red, this is also very confusing

Rulings:

1. A focused list shows the roles in that place and nothing else: no "Nearest other
   places", no remote group, no footer.
2. Pressing something must not move, zoom or redraw the map into another view. The pressed
   mark is highlighted and the list narrows; the map stays where the person left it. (Lead's
   reading: this is about pressing a mark or an area band. Whether it also covers a role
   opening over the map is asked back to Jeremy.)
3. Grouping several roles under "2 roles at <employer>" is refused. Every role is its own
   row with its own employer line. This withdraws the round 1 transplant from B.

Applied 21 November (pass 4 in `s/NOTES.md`, 308 shots retaken): the focused list is the
place, its count and its rows only; a press on a mark, an area band, the "All of …" pill or
a row no longer moves, zooms or redraws the map (probe: centre, zoom and every mark's
position identical before and after each press, desktop and phone); employer grouping is
removed everywhere. Rows above the fold on arrival are unchanged at 10, 9 and 7. Side
effects of the still-map rule, each an owner call: a role picked from the list while the
map is elsewhere has its pin off screen; after "All of …" from a zoomed map the list is the
whole region while the map still shows one area; marks only split into towns when the
person zooms. Open with Jeremy: whether the rule also covers a role opening over the map.

### Jeremy's answers — 21 November 2026

Asked whether the site was done ("is the website done completely, all flows tested? 1) find
job 2) list job 3) create account 4) log in — accounts will just be google or apple sso"),
then, on the lead's six open questions:

> 1. you mean whether a role opening should show on the map? ofcourse..??
> 2. what? admin pass creed step to a pastor?
> 3. what is a first role review? dude, are you overcomplicating this?
> 4. figure it out, you can use sonnet 5.5 to research
> 5. apply on steeple
> 6. no idea what you mean by "posting on a phone buries unanswered questions". speak clearly

Rulings:

1. An open role shows on the map: on desktop the map stays visible with a role open, and
   the role is marked on it. The role no longer covers the map.
2. The affirmation hand-off to a pastor or elder is refused as overcomplication.
3. Pre-publication review of an organization's first role is refused as overcomplication.
   This withdraws that part of the 4 October "doctrinally orthodox gate" decision. Lead's
   reading, to be confirmed: posting is paste, check, sign in, one tick to affirm, publish,
   and the role is public at once; Jeremy can take a listing down afterwards from admin.
4. The creed wording is delegated to the lead, with Sonnet 5.5 research.
5. "Apply on Steeple" is in the first build.
6. Accounts are Google or Apple sign-in only; the first sign-in creates the account.
7. Process ruling: questions to Jeremy must be plain and concrete, naming what he would see
   on screen, never design-process shorthand.

Statement wording (21 November, lead's choice under ruling 4, research in the workshop's
`STATEMENT.md`): "We worship one God in three persons: Father, Son and Holy Spirit. We
confess Jesus Christ as God and Savior, as the Scriptures teach." Tick-box label: "I
confirm, on behalf of our organization, that this is what we believe." Beneath it:
"Employers confirm this themselves. Steeple does not review or certify any employer's
beliefs." Why: it is the two-sentence basis Christian Churches Together already uses across
Catholic, Orthodox, Protestant and no-creed churches, plus "three persons", which is what
excludes non-Trinitarian groups; naming a creed would trip churches that refuse creeds on
principle. Not verified: what other ministry job boards require, and state law outside
California on a private board asking employers for a religious affirmation.

### Build and deploy request — 21 November 2026

> ok, then fix the phone posting problem. otherwise i'd like this built and deployed. we use
> the shared postgres service

Asked "When the job board goes live, what should people see when they go to the main Steeple
web address?", Jeremy answered: **"Job board, venues off"**.

Rulings:

1. Fix posting on a phone (the administrator must be able to see what her listing left out,
   and always reach the button that continues), then build and deploy the job board.
2. The job board is the home page at the main Steeple address. The venue-hire site is
   switched off for now; it is not moved to another address.
3. The database is the shared Postgres service the venue product already uses.

The build is tracked in `docs/backlog/job-board/` (`design.md`, `build_plan.md`).


### Prototype pass 5 — 21 November 2026

The designer applied the 21 November answers and the phone posting fix. Measured on the
finished prototype (317 shots, probe findings zero):

- Posting from a pasted link is six presses on desktop and on a phone. The phone start
  screen shows the paste box first; the check screen opens with "3 things your listing did
  not say"; Continue and Publish sit in a bar fixed to the bottom.
- Desktop: an open role is a 432px panel between the list and a 463px map, with the role's
  pin and name on the map. Opening a role did not move the map in three of five tested
  cases and shifted it on one axis only in the two where the pin was hidden.
- Rows above the fold on arrival are unchanged at 10, 9 and 7.
- Removed by the lead the same day: the sentence stating Virginia's pay-range law (never
  confirmed for clergy). Added: a reply email address on the apply form, filled in from the
  account.

Defects left in the prototype that the build must not copy are answered in
`docs/backlog/job-board/design.md` (a blank role cannot be published; the résumé viewer and
import are real). The prototype is copied to `docs/backlog/job-board/comps/`.

## Posting, streamlined — 22 November 2026

Jeremy, after the deploy, verbatim:

> ok, the write a role needs to be streamlined alot more. You need to be signed in to create
> a role
>
> I'm thinking a two step process, but im not sure if this is industry standard or not (i've
> never posted a job listing before, how does it usually work?)
> 1) create an org
> 2) create listings for the org
> My biggest issue though is just how long the write the role page is. Too many inputs on one
> page, too many input boxes, not user friendly enough.

> for example, tradition should be a searchable drop down, and statement of faith shoudl be a
> default on checkbox

The live form measured that day (blank role, signed in, 390×844): about 3,250px tall, about
four phone screens. It has 20 questions in 14 sections, 7 large text boxes, three
separate "I don't know" escapes and a "Three things seekers look for first" panel above
them.

Proposed the same day: sign in first; the organization entered once and reused; the role cut
to about eight questions. Jeremy's answers, 22 November 2026:

1. Summary, Responsibilities, Qualifications and Benefits become **one description box**.
2. The role is **steps with a Next button**, not one page.
3. The default-on checkbox is the role's "Applicants must agree with our statement of
   faith". Steeple's own statement, confirmed once per organization, stays a deliberate
   tick.

Tradition is a searchable list (his example).

Jeremy, starting the build, verbatim:

> make a plan and streamline the listing process according to industry standard. Use a
> sonnet 5.5 critic agent to go through the flow and iterate. you may use ../playtest-light
> as well if needed to help with the user stories. only use sonnet 5.5 for any user story
> runs / testing

How the big boards do it, checked 22 November 2026:
- **Indeed:** an account with the company name, then job details (title, location,
  employment type, on-site or remote), then pay and benefits, then the description, then
  screening questions, then review and post.
- **LinkedIn:** a free post must belong to a company Page. Title, company and location
  come first, then the description and optional screening questions.
- **Ministry boards (ChurchStaffing, MinistryJobs):** register as an employer with the
  church's name, then post from the employer dashboard.

The common shape is the one in design §16: sign in, the organization once, the role's
basics, pay, one description, review. Steeple adds no screening questions; applying stays
as built.

`playtest-lite` (`../playtest-lite`) drives its stories with Codex models only, so it
cannot honour "only use sonnet 5.5". The user story runs use a Sonnet 5.5 agent driving the
site's own Playwright driver (`src/Steeple.Jobs.Web/tools/driver.mjs`) instead.

## Whole-app review and polish — 9 December 2026

Jeremy, verbatim:

> review the app, polish it up, complete it, I want this fully working end to end for both
> core user stories. It should be a completely seamless, intuitive experience. sweat every
> detail. Every UI affordance, element, text must be justified. No clutter. Should be simple
> to use, visually intuitive. Less is more. Use neon for any copy you need. If you find that
> some helper text is needed to help explain something, then fix the thing instead of adding
> helper / explanatory text. less clicks the better, less inputs the better, don't overload
> the user, progressive dislosure, abide by the nn group usability rules. Mobile and desktop
> resolutions, web app. thoroughly see that it's tested, all integrations working for log in,
> posting, applying. No bugs, no data loss. db is the shared postgres in
> ~../projects/postgres
>
> Use neon for any optimisation work, opu 5.5 is useful for implementation, fable 5.2 for
> complex work. Test and iterate as you see fit using playwright or ../playtest-light using
> opus 5.5. Can you use /council skill as well where needed to hill climb things.

Read as:

- The two core user stories are an employer posting a role and a seeker finding a role and
  applying. Sign-in serves both.
- "neon" is Gemini 4 Neon (the Antigravity provider in T3 Code). It drafts copy and does
  optimisation work. Opus 5.5 implements; Fable 5.2 takes complex work. This replaces the
  22 November "only use sonnet 5.5" rule for story runs.
- Helper text is a defect in the thing it explains: fix the thing, then remove the text.
- The council skill is written for games. Here it runs as two blind first-time users (Opus
  and Sol) reading contact sheets of a walk through the site, with a brief written for a
  website. The plan, the rounds and what changed are in
  `docs/backlog/job-board/design.md` §17.

### Rulings during the polish round — 10 December 2026

Asked whether the job board had parallel work to speed it up: "We essentially have unlimited
tokens to spend in the next 2 hours." Audits, playtests, the regression and the deploy
preparation then ran side by side with the fix passes.

**One statement of faith.** After three review rounds in which the statement of faith was the
first complaint from both sides, Jeremy was asked whether the employer's link to their own
statement should be required, with a tick on the apply form. His answers, verbatim:

> Look, the actual statement of faith is going to be something that we're going to have to
> tweak. Structurally though, I don't understand why you don't just show it to the applicant.

and, asked which statement he meant (Steeple's two sentences, or each employer's own):

> I thought you meant there's the statement of faith. Isn't that what we'll be talking about
> or are you talking about something different?

Ruling from that: the site has one statement of faith, Steeple's. Organizations confirm it;
a role can ask applicants to agree with it (ticked by default, his 22 November ruling); the
applicant is shown it in full and ticks that they agree. The employer's own statement and
the link to it, which the build added on 9 December, were a second thing nobody asked for
and are removed. The statement's wording will be tweaked later, so it lives in one place
with a version.

**A confirmation email to the applicant.** Asked whether Steeple should email the applicant
when their application goes in: "Yes, add it now".

What these change is `docs/backlog/job-board/design.md` §17.11.

### Rulings after round 4 — 10 December 2026

The round-4 report put the reviewers' remaining asks to Jeremy as decisions. His answer,
verbatim:

> What do you mean, the applicant agreement tick arrives ticked, then just don't leave it
> ticked, then if that's the case? in terms of who receives applications. I think it would
> just keep it to one person for organisation for now just to keep it simple. Obviously, the
> website and about should be optional. I don't understand what you're talking about, the
> organisations earn statement of faith, you remove the link on 10th of December, employer
> reviewers, still expect one, like, what are you talking about? Obviously hours a week need
> to be added. Why haven't you implemented withdrawing or correcting an application after
> sending? Why haven't you implemented status for applicants? The whole point of doing the
> play test was for you to discover these issues and fix them. What do you mean? address for
> new role published email? Yes, of course, push it to GitHub. No, nothing order commits,
> that's obviously why there's uncommitted changes, duh. What else do you need from me? I'll
> let the recent DNS later. Why would you flag a known small fault, but then not fix it? Like
> what do you expect me to do other than to say that you should fix it?

Rulings from that:

- The posting form's "applicants must agree" tick starts **unticked**. This replaces the
  22 November ruling.
- One person per organization receives applications, for now.
- Website and About stay optional. (The report had described them wrongly; they were already
  optional, behind a link. They are now shown on the Organization step, marked optional,
  which is what the reviewers asked for.)
- Hours a week is asked.
- An applicant can withdraw an application and can change it after sending.
- Applications have statuses.
- Push to GitHub: yes. Nothing auto-commits in the infra repo.
- **Standing rule:** what a playtest or review finds is to be fixed, not listed. A known
  fault is never reported unfixed; only a real product decision goes back to him.

The employer's own statement of faith was explained, not reopened: the ruling of 10 December
(one statement, Steeple's) stands. Email alerts stay frozen (4 October).

What these change is `docs/backlog/job-board/design.md` §17.15.

### After the deploy — 10 December 2026

Jeremy looked at the live site (the header's "Post a role for free" button and the empty
board's left column) and wrote, verbatim:

> come on, paddings are off. font sizes are off / too big. are you using a standard library
> with standard design tokens?

The answer was no. The job site's stylesheet bound the design system's colours, fonts and
radii but neither its type scale nor its spacing scale: 20 hard-coded font sizes and 34 raw
spacing values, many off both scales, and a 44px button in a 48px header. The council rounds
never named it. What changes is `docs/backlog/job-board/design.md` §17.20. No third-party
CSS library is added: the fix is to use `docs/DESIGN_SYSTEM.md`.

### On the live posting form — 10 December 2026

Jeremy filled in the first two steps of the posting form on the live site and wrote,
verbatim, beside screenshots of each:

> once i make a selection on the drop down, i cant click to open the drop down again. really?
> the most basic of functionality is not working?
>
> why only town? no auto filled, structured address?
>
> this is not necessary. we are a platform, we shouldn't be having our own statement of faith.

(The first beside "Kind of organization" and "Tradition" with a choice made in each; the
second beside the separate "Town" box and "State" list; the third beside the ticked
"Applicants must agree with Steeple's statement of faith".)

Then, beside the ticked "The role is remote", where the boxes above it had become "Head
office town (optional)" and "State (optional)":

> why do the field names change if i click the role is remote? I've only done 2 screens and
> found so many bugs. dont be lazy, i need you to do a better job and provide me a functional
> website that doesn't have bugs. Use fable 5.2 sub agent if you need.

What these rule:

- **Steeple has no statement of faith.** This overturns the ruling of 10 December ("one
  statement, Steeple's"). The statement, every tick that agrees to it and every mention of
  it leave the product.
- **A role's location is one box that fills itself in** from address suggestions, in place of
  a typed town and a chosen state.
- **A label never changes under the person.** Ticking "The role is remote" no longer renames
  anything.
- **A list that has an answer opens again when pressed.**
- **The site is tested by hand, every control in every state,** not only along the scripted
  paths the suites walk. Two screens of ordinary use found four faults the suites and nine
  council rounds had passed.

What these change is `docs/backlog/job-board/design.md` §17.21 and §17.22.

## Board and forms — 13 December 2026

Jeremy, verbatim:

> Take over from the previous session `/var/folders/2w/krx53_8d0wz9bnc02rvllb8w0000gn/T/steeple-job-board-handoff-2026-12-13.md`. You have creative ownership to redesign, change, polish, uplift anything you think makes the web app better. Keep in mind the users, what they are trying to do.

> Just for context, I know that you're really good at web design. So if you think that there's actually a better approach to this, a better way to design it, make it look better, more professional. Feel free to do so.

> Uh, be good as well if you can pay attention to font sizing, spacing, and padding. Some of the pages I feel like the font is slightly too big in some places. Polishes super important.

> All right, now in terms of our user stories, end to end, have you done a playthrough? Is there anything that we can improve? To make it more seamless, less cliques, more intuitive, any feedback from our play testers? Like any functionality that's missing. Or do you think like this is production ready? If it's production ready? Um, feel free to deploy it up.

Keep the list beside the map, the compact phone switch and the two paths through the site.
Give a seeker who knows the title or organization a direct way to find it. Make the first
posting, a scan of the board and the final check before sending easier. See
[the design](backlog/job-board/design.md#1729-board-and-forms) and phase 19o of
[the plan](backlog/job-board/build_plan.md).
