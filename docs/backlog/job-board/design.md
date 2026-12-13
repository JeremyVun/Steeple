# Job board — design

Status: active backlog. Design closed 21 November 2026; phases 1 and 2 built the same day
(`build_plan.md` has the markers).

Owner's words, every ruling and the three comp rounds are in
[`../../JOB_BOARD_DESIGN.md`](../../JOB_BOARD_DESIGN.md). This document is what to build.
Where the two disagree, this one is newer. The working prototype in [`comps/s/`](comps/)
is the reference for every screen, word and interaction; open it over http, never
`file://` (`comps/README.md`).

## 1. What and why

Steeple starts as a job board for Christian ministry roles (churches, schools, seminaries,
mission boards, faith-based non-profits). It is national and opens on Virginia, DC and
Maryland. Employers post for free. Seekers browse without an account and apply on Steeple
with a note and one résumé. The venue-hire product stays in the repository, switched off.

Why a job board first: it needs no supply-side trust work, no payments, and gives churches a
reason to hold a Steeple account before venue hire returns (`NOTES.md`, owner's strategy).

Owner rulings that bind the build (dates in the design record):

1. Desktop: the list of role titles on the left, always; the map on the right narrows the
   list. Phone: one compact column with a List and Map switch. Compact header everywhere.
2. Pressing something never moves the map. A focused list is the place, its count and its
   roles, nothing after. Every role is its own row; no employer grouping.
3. An open role shows on the map: on desktop the map stays visible with a role open.
4. Posting is: paste a link or start blank, check what was filled in, sign in, tick one
   box, publish. The role is public at once. No review before publishing. No handing the
   tick to someone else.
5. Applying happens on Steeple: sign in, a note, one résumé.
6. Accounts are Google or Apple sign-in only. The first sign-in creates the account.
7. The job board is the home page at the main Steeple address. The venue site is off.
8. Production database is the shared Postgres the venue product already uses.
9. Posting and applying must stay easy to change as feedback arrives.

## 2. What a person can do

**Seeker, no account.** Open the board; see every open role, newest first, under area
bands; narrow by place (Where box, area band, map mark), by role, employer kind, hours,
pay stated, housing, tradition; open a role; see where it is and what is near it; copy a
link to it.

**Seeker, signed in.** Apply to a role once (note and résumé, both required). See "Roles
you applied for" with the date of each. Delete the account.

**Employer, signed in.** Post a role from a pasted link or a blank form. Confirm the
statement once per organization. See "Roles you posted", edit a role, close it, reopen it.
Read applications newest first: applicant's name and email address, the note, the résumé.
Reply from their own email.

**Operator (Jeremy).** Get an email for every role published. Take a role down, or restore
it, from Admin.

Not in this build (each was considered and left out; do not add):

| Left out | Why |
|---|---|
| Review before a role is public | Owner ruling 4 |
| Passing the statement tick to a pastor by email | Owner ruling 4 |
| Seeker profiles, saved searches, email alerts, follows, a second upload | Frozen since 4 October |
| Messages between seeker and employer | The employer replies by email. (Status and withdrawal were here until the owner ruled them in on 10 December 2026: §17.15) |
| A "report this role" form | The operator email on every new role covers moderation at launch volume |
| Wording that states pay law | Not confirmed for clergy roles (`comps/MARKET.md`); the pay question keeps only "Seekers look at pay first." |
| The job board in the phone app | The phone web layout is the phone product for now |
| Importing from PDFs, or with a language model | Unbounded; a link whose page cannot be read opens the blank form |
| Virus scanning of résumés | No vendor inside the cost ceiling; mitigations in section 7 |
| Moving the venue site to another address | Owner ruling 7 |

## 3. Shape

```
browser → steeple-jobs-web (nginx, static Vite bundle)
              /api/*          → Steeple.Api   (new Jobs module)
              /role/{slug}    → Steeple.Api   (server-rendered role page)
              everything else → the bundle
Steeple.Admin → database (takedown)
```

- **New web project `src/Steeple.Jobs.Web`**: Vite, plain JavaScript, Leaflet, no Three.js.
  It is hosted at the site root only (`base: '/'`), which is a recorded deviation from the
  sub-path rule (add to `SYSTEM_DESIGN.md` §17). It imports the token and sign-in data
  modules from `src/Steeple.Web.v2/src/data/` through a Vite alias (`session.js`, `api.js`,
  `providers.js`, `turnstile.js`, `agreements.js`, `analytics.js`): `api.js` imports
  nothing and the others import only it and `session.js` (checked 21 November), so one
  copy of the token code serves both sites. Its own request functions live in
  `src/data/jobsApi.js` with a small fetch wrapper of its own (`api.js` does not export its
  `send`), using `session.withAccess` for signed-in calls and the same ProblemDetails
  handling.
- **Why not inside `Steeple.Web.v2`**: its root is the village opening, its router and
  views are closed sets repeated in four files, its CSS plugin drops styles outside two
  roots, and its catalog, store and map are venue-shaped. A separate small project avoids
  all of it and cannot break the venue site's suites.
- **Same origin as the API**, so the existing refresh cookie, Google origin and Apple
  return URL (`https://steeple.jeremyvun.com/`) work unchanged. No provider console change.
- **API**: a `Jobs` module in the usual folders (`Contracts/Jobs`, `Controllers/Jobs`,
  `Services/Jobs`, `Proxies/Jobs`). It mirrors the applications module's patterns (404 for
  non-parties, idempotent creates, transactional notifications) and shares none of its
  code. The endpoints are web-only; `docs/contracts/jobs.md` (new) owns them and says so.
- **"Venues off"** means production serves `steeple-jobs-web` in place of `steeple-web`.
  Venue endpoints stay in the API, unreachable from any served page. Venue URLs return the
  job board's 404 page.
- **Flag `jobs.front_door`** (server, config-backed, false by default): when true,
  `sitemap.xml` lists the board and open roles instead of venue rooms. Production sets it
  to true. Amended in phase 10: the role page route is served whatever the flag says,
  because gating it would break role addresses on every API where the flag is off and the
  page does no harm on the venue origin.

## 4. Data (changelog `027-jobs.sql`)

Conventions as `docs/contracts/persistence.md`: quoted PascalCase columns, uuid keys,
`…AtUtc` timestamps, enums as integers.

**`job_organizations`** — who is hiring.
`Id`, `OwnerUserId` (users), `Name` (200), `Kind` (int, employer kind), `Tradition` (80,
null), `Website` (300, null), `About` (1500, null), `StatementVersion` (50, null),
`AffirmedAtUtc` (null), `AffirmedByUserId` (null), `CreatedAtUtc`, `UpdatedAtUtc`.
Unique on (`OwnerUserId`, lower(`Name`)): an organization is one owner's use of one name.
One owner in this build.

**`job_places`** — towns that have had a role.
`Id`, `Town` (120), `State` (char 2), `Latitude`, `Longitude`, `AreaKey` (60, null),
`CreatedAtUtc`. Unique on (lower(`Town`), `State`).

**`jobs`**
`Id`, `OrganizationId`, `Slug` (160, unique, never changes), `Title` (160), `RoleType`
(int), `Employment` (int), `HoursNote` (300, null), `PlaceId` (null only when `IsRemote`),
`IsRemote` (bool), `PayMin`, `PayMax` (numeric, null), `PayPeriod` (int, null), `PayText`
(200, null), `Housing` (bool, null), `BenefitsText` (1000, null), `StatementOfFaith`
(bool, null), `ClosingDate` (date, null), `NoClosingDate` (bool), `Summary` (6000),
`Responsibilities` (4000, null, one item per line), `Qualifications` (4000, null, one item
per line), `Attendance` (200, null), `SourceUrl` (500, null), `Extra` (jsonb, default
`{}`), `Status` (int: 1 open, 2 closed), `PublishedAtUtc`, `ExpiresAtUtc`, `ClosedAtUtc`
(null), `TakenDownAtUtc` (null), `TakenDownBy` (100, null), `CreatedAtUtc`, `UpdatedAtUtc`.
Indexes: open roles by `PublishedAtUtc` desc; by `OrganizationId`; by `ExpiresAtUtc` (the
retention scan).

**`job_applications`**
`Id`, `JobId`, `ApplicantUserId`, `ApplicantName` (200), `ApplicantEmail` (254), `Note`
(4000), `ResumeKey` (300), `ResumeFileName` (200), `ResumeContentType` (100),
`ResumeSizeBytes` (int), `Extra` (jsonb, default `{}`), `CreatedAtUtc`.
Unique on (`JobId`, `ApplicantUserId`). `ApplicantEmail` is the reply address the applicant
gave on the form.

Built 21 November with three additions to the lists above, each recorded in
`docs/contracts/persistence.md`: a check that `PlaceId` is set unless `IsRemote` (the rule
was only prose here); an index on `job_applications` (`ApplicantUserId`, `CreatedAtUtc`)
for `GET /me/job-applications`; and `ON DELETE RESTRICT` on both foreign keys of
`job_applications`, so no cascade can remove a row and leave its résumé file behind
(section 7 deletes them together).

A dev-only fixture changelog `028-jobs-dev-seed.sql` adds about forty invented roles
across the areas (invented employers, so no real listing is republished) for local work
and the browser suites. It is excluded from the deployment bundle the same way
`002-seed.sql` is (`tools/check-deploy-migrations.py` fixture list). As built it holds 40
listed roles plus one each taken down, closed and expired, with times relative to the
moment it runs, and three owner accounts with dev sign-in logins whose organizations have
already confirmed the statement (`docs/contracts/jobs.md` lists them), because
`002-seed.sql` seeds no users.

**Vocabularies** (camelCase tokens on the wire, added to `tests/fixtures/wire-tokens.json`
and its mirrors):

- role type: `seniorPastor`, `interimPastor`, `associatePastor`, `worship`, `youth`,
  `children`, `chaplain`, `missions`, `teacher`, `faculty`, `schoolLeader`,
  `administration`, `operations`, `communications`, `other`
- employer kind: `church`, `denomination`, `seminaryCollege`, `schoolK6`, `school712`,
  `schoolK12`, `missionBoard`, `nonprofit`
- employment: `fullTime`, `partTime`, `interim`, `bivocational`, `contract`
- pay period: `year`, `month`, `hour`
- job status as read by its owner: `open`, `closed`, `expired`, `takenDown`

**A role is listed** when `Status` is open, `ExpiresAtUtc` is in the future and
`TakenDownAtUtc` is null. Expiry is judged on read; no worker flips a status.
`ExpiresAtUtc` is the end of the closing date in `America/New_York` when a date is given,
otherwise 60 days after publishing or reopening.

**Extending the forms (ruling 9).** The two question lists are one data file in the web
project, as in the prototype (`APPLY_QUESTIONS`, `POST_QUESTIONS`; entry shape in
`comps/s/NOTES.md` section 4). Pay, closing date and statement of faith are columns because
browsing filters on them. Any further question is stored by its id in `Extra` on the role
or the application: the API accepts a string-to-string map (at most 20 keys, key up to 40
characters, value up to 2000) and returns it. Adding or rewording a question is one entry
in that file and no API or schema change. Each question shown and each "I don't know yet"
pressed is an analytics event carrying the question id.

## 5. Places

- A role's place is a town and a state, typed by the employer (town) and chosen (state).
  On publish the API looks up (lower(town), state) in `job_places`; if absent it geocodes
  `"{town}, {state}"` and inserts the row. No result is `422 place_not_found` ("We couldn't
  find that town. Check the spelling."). Coordinates are town centres, so two roles in one
  town share a point. (Changed in phase 2: the lookup goes through a new port,
  `ITownGeocoder.GeocodeTownAsync`, on the same three adapters, because
  `IGeocodingGateway.GeocodeAsync` returns only a point and both this and the Where lookup
  need the provider's town name and state.) (Added in phase 3: a new town is stored under
  the provider's spelling, not the employer's typing, and an answer in another state than
  the one chosen is `place_not_found` too.)
- **Areas** are an owned list in code (`Services/Jobs/JobAreas.cs`), for Virginia, DC and
  Maryland only: the seven named areas in `comps/s/js-data.js` `PLACES` that lie in those
  states (id, name, centre, radius in km, states). A town's `AreaKey` is the nearest area
  whose radius contains it and whose states include the town's own (added in phase 2: without
  the state test a Maryland town near the Potomac lands in a Virginia-only area; the radii,
  chosen so every prototype town keeps its area, are tabled in `docs/contracts/jobs.md`);
  a town in the three states outside every radius gets the
  region key `va-dc-md` and lists under "Elsewhere in Virginia and Maryland"; a town in any
  other state has no area and lists by town and state.
- **The Where box** searches what the page already has: the region, the areas, states and
  towns with listed roles, a static list of seminaries and colleges
  (`comps/s/js-data.js` `INSTITUTIONS`), and "Remote". For text that matches none of those
  it calls `GET /api/v1/jobs/where?q=`, which geocodes a US town and returns its name,
  state and point, so "No roles in Arlington yet" can offer the nearest places that have
  some. "Near" is 50 km. (As built the answer is the same shape as a role's `place`,
  `areaKey` included, and only found answers are cached: the geocoding port cannot tell a
  town that does not exist from a provider outage.)
- Map tiles are the public OpenStreetMap servers, as the venue map uses. Known risk: their
  policy does not allow heavy use; revisit when traffic is real.

## 6. API (all under `/api/v1`, web-only, documented in `docs/contracts/jobs.md`)

| Request | Who | Rate policy | Notes |
|---|---|---|---|
| `GET /jobs` | anyone | `discovery` | Every listed role, newest first, row shape plus filter fields, with `areas` and `totalCount`. Capped at 500 rows. The page filters and groups in the browser |
| `GET /jobs/{slug}` | anyone | `discovery` | Full role. 404 unless listed |
| `GET /jobs/where?q=` | anyone | new `jobs-where`, 30/min/IP | Geocode one US town; answers cached in memory for a day. 404 when not found |
| `POST /jobs/import` | anyone | new `jobs-import`, 6/min/IP | Body `{url, turnstileToken}`. Returns fields read from the page, never the page. `422 import_unreadable` otherwise |
| `POST /jobs` | signed in, agreements current | new `jobs-post`, 10/min/account | Publishes. Honors `Idempotency-Key`. Body: role fields, `organization {name, kind, tradition, website, about}`, `statementVersion` when the organization has not confirmed, `turnstileToken` |
| `PATCH /jobs/{id}` | owner | `jobs-post` | Edit any role field except the slug and the employer's name. Owner routes take the uuid; public routes take the slug; `GET /me/jobs` returns both |
| `POST /jobs/{id}/close`, `/reopen` | owner | `jobs-post` | Reopen sets a new `ExpiresAtUtc`; refused while taken down (`409 taken_down`). Optional body `{closingDate, noClosingDate}` |
| `GET /me/jobs` | signed in | `manage` | The caller's roles, any status, newest 200, with application counts, and the caller's employers with whether each has confirmed the statement |
| `GET /me/jobs/{id}/applications` | owner | `manage` | Newest first |
| `POST /jobs/{slug}/applications` | signed in, agreements current | new `jobs-apply`, 5/min/account | Multipart: `note`, `replyEmail`, `resume`, `extra`, `turnstileToken` |
| `GET /me/job-applications` | signed in | `manage` | Roles the caller applied for, with dates |
| `GET /me/job-applications/{id}/resume` | the applicant, or the role's owner | `manage` | Streams the file |

Rules:

- **Public reads** (settled in phase 2, frozen in `docs/contracts/jobs.md`). They carry the
  slug and never the role's uuid or `SourceUrl`. `pay` is present only when the role has
  both a minimum figure and a period, so a client can always print one; pay text alone
  reads as pay not stated, and the posting API should refuse it rather than store words
  nobody will see.
- **Publishing.** The organization is found or created by (caller, name). If it has not
  confirmed the statement, the request must carry `statementVersion` equal to the current
  one, and the confirmation is stamped in the same transaction; without it,
  `422 affirmation_required`; with another value, `400 invalid_statement`. A caller may
  hold at most 20 listed roles (`422 too_many_roles`). After commit the API emails the
  operator address (`Jobs:OperatorEmail`; no email when unset) the title, employer, town
  and link, through `IEmailGateway`.
- **The statement** has a version constant in the API (`JobStatement.CurrentVersion`) and
  the same string beside the wording in the web project, the pattern agreements use.
  Wording (owner-delegated, 21 November): "We worship one God in three persons: Father, Son
  and Holy Spirit. We confess Jesus Christ as God and Savior, as the Scriptures teach."
  Tick label: "I confirm, on behalf of our organization, that this is what we believe."
  Beneath: "Employers confirm this themselves. Steeple does not review or certify any
  employer's beliefs."
- **Required to publish**: title, employer name and kind, role type, employment, summary,
  and a town and state unless the role is remote. Everything else may be empty. A missing
  one is `422 validation_failed` naming the field, shown beside it. (The prototype lets a
  blank role through; the product does not.)
- **Pay** (settled 21 November): either no pay at all, or a minimum figure with a period;
  a maximum and a note in words are optional and only alongside those. Pay in words alone
  is `422 validation_failed` on `pay`. Maximum, when given, is not below the minimum.
- **Slug**: title and employer, slugified, plus six characters of the id. Set once.
- **Settled in phase 3**, where this section was silent; `docs/contracts/jobs.md` holds the
  detail.
  - Field problems come back as `errors`, a map from field name to one sentence, and
    `place_not_found` carries one for `place.town`.
  - Every posting answer and each `GET /me/jobs` item is one owner shape: the public role
    plus `id`, `status`, `applicationCount`, `sourceUrl` and the expiry, close and update
    times.
  - `PATCH` replaces each field the body names, clears one set to null and keeps the rest;
    a body that is not such an object is `400 invalid_request`.
  - "Confirmed the statement" means confirmed the current version, so a change of wording
    asks every employer again, and both statement errors carry the current version.
  - A closing date may not have passed, may not be more than 366 days ahead (a bound chosen
    in the build; the owner may want another) and may not accompany "no closing date".
  - An edit never relists an expired role; reopening does, and refuses a closing date that
    has passed, so the request may carry a new one.
  - A role keeps the employer name it was posted under, because the name is the
    organization's identity and part of the slug; the employer's other details can be
    edited and change on all its roles, and a later post under the same name refreshes them.
  - The 20-role limit also stops a reopen that would make a 21st.
- **Applying.** 404 unless the role is listed. `409 already_applied` on a second attempt.
  `422 own_role` when the caller owns the role. Note 1 to 4000 characters. Résumé required:
  at most 5 MB; PDF, `.docx` or `.doc`, accepted on the file's leading bytes, not its name.
  `replyEmail` is required and must be a valid address; the form fills it from the account
  and the applicant may change it (an Apple account can have none). The applicant's display
  name and that address are copied onto the row. Then one notification to
  the role's owner (new type `jobApplicationReceived`: inbox row and email; the email
  carries the role title and applicant's name, never the note or the résumé; deep link
  `/posted/{jobId}/applications/{applicationId}`, button label "Read the application").
- **Résumé download** answers 404 to anyone else, with `Content-Disposition` inline for
  PDF and attachment for Word, `X-Content-Type-Options: nosniff` and
  `Cache-Control: private, no-store`.
- **Non-parties get 404**, never 403, on every `me/` and owner route.
- **Turnstile** tokens on import, publish and apply, verified in the service as sign-in
  does. Production has Turnstile disabled today; these work unchanged when it is enabled.

## 7. Résumés: storage, privacy, retention

Résumés are the first personal documents Steeple holds; `007-venue-verification.sql`
records the old "no custody" position, so this is a deliberate exception and
`docs/contracts/` must say so (jobs.md, and the PII line in `CLAUDE.md` stays true because
the contract now specifies it).

- **New port `IPrivateDocumentStore`** (`Services/Jobs`): put, open for reading, delete.
  Adapters: the Spaces bucket already configured, with a private ACL under `resumes/` and
  no CDN URL; and a local-disk one for Development writing outside the public `/media`
  mount. The existing `IMediaStore` stays public-only.
- Files are reached only through the authenticated download route. No link to the object
  ever leaves the API.
- **No virus scan.** Mitigations: type decided by leading bytes, 5 MB cap, Word files
  always download rather than open, `nosniff`, and the applications screen says the file
  came from the applicant.
- **Who sees what** (said on the apply form): the employer sees the applicant's name,
  email address, note and résumé. Nobody else does.
- **Retention**: applications and their files are deleted 180 days after the role stops
  being listed, which is `ClosedAtUtc` for a closed role and `ExpiresAtUtc` otherwise
  (reopening clears the first and resets the second). New `DataRetention:JobApplications`,
  a `Delete…` method in `DataRetentionService` that also deletes the objects, tests.
  *Changed in the build (21 November 2026):* the clock starts at the earliest of expiry,
  closing and takedown (`JobListingRule.NotListedSince`), because a role closed after it
  had expired, or taken down by Steeple, stopped being listed earlier than the rule above
  says and `privacy.html` promises 180 days from that moment; the setting is named
  `DataRetention:JobApplicationRetention` like its siblings; and the pass runs after the
  sweep's own transaction, so a file-store outage cannot undo the other deletions.
- **Account deletion** (`DELETE /me`): applications the person sent are deleted with their
  files; roles the person posted are closed and the applications to them deleted with
  their files.
- **Terms and privacy**: `terms.html` and `privacy.html` gain job-board sections (what an
  employer confirms and that Steeple does not certify it; résumés, who sees them, how long
  they are kept, deletion). One pair of files, in `Steeple.Web.v2/public`, copied into the
  job site's build. The agreements version moves in its four places to the date the text
  changes. Every existing account is asked to accept again; there are no real users yet.
  The pages stay marked as preview until a lawyer has read them (owner gate, unchanged).

## 8. Import from a link

`POST /jobs/import` fetches one page and reads structured data from it. It is the only
place the API fetches an address a stranger supplies, so the fetcher is its own class
(`Proxies/Jobs/GuardedPageFetcher`) with these rules, each tested:

1. `https` only, port 443, host must be a DNS name (no IP literals).
2. Resolve the name; refuse unless every address is public (not loopback, private,
   link-local, carrier-grade NAT, multicast, or the IPv6 equivalents); connect to the
   address that was checked, not a second lookup.
3. Up to three redirects, each re-checked by rules 1 and 2.
4. Five-second total time limit; stop reading at 2 MB; `text/html` only.
5. No cookies, no credentials, a generic user agent.

Reading the page, in order: a JSON-LD `JobPosting` (title, description, organization name,
town and state, salary, employment type, closing date); failing that, the page title and
description tags. The description's HTML becomes plain text; it is split into
responsibilities and qualifications only where the page has headings that say so, and
otherwise goes whole into the summary. The role type is guessed from the title by a small
keyword table and left unset when nothing matches. Whatever could not be read is listed
for the employer at the top of the check screen as "things your listing didn't say". A
page that yields no title is `422 import_unreadable`, and the web opens the blank form
with "We couldn't read that page. You can fill it in here."

*Settled in the build (21 November 2026), where this section was silent;
`docs/contracts/jobs.md` holds the detail.* A link carrying a user name or password is
refused, as rule 5 implies. A body over 2 MB fails rather than being read in part, because
a role read from part of a page would lack fields without saying so. In IPv6 only global unicast addresses count as public, and
the forms that wrap an IPv4 address are refused. Every failure, not only a missing title,
is `422 import_unreadable` in the same words (§14). The employer's website is read as well
as its name. A place outside the United States, pay in another currency and a closing date
the posting form would refuse are left empty for the employer rather than returned and
then rejected on publish. A section too long for its list stays in the summary, so no
words are lost. The response carries `sourceUrl` (the address sent) for the form to send
back, and `missing` always lists `organization.kind` and `sof`, which no listing states in
a form worth reading.

## 9. Web (`src/Steeple.Jobs.Web`)

The prototype `comps/s/` is ported, not redrawn: same markup, classes (`js-` prefix),
styles and wording, restructured into ES modules, with the fixtures replaced by the API.
Product tokens come from `docs/DESIGN_SYSTEM.md`: the project keeps its own `tokens.css`,
copied from the `:root` blocks and font faces of `Steeple.Web.v2/src/styles/main.css`. The
prototype links five venue stylesheets (`comps/product-css/`); the port carries over only
the rules it uses and the built site loads none of the venue sheets. Copy goes through the `user-facing-copy`
skill; the `frontend-design` skill's bans hold (no all-caps labels, no middle-dot strings,
no arrows on buttons, no uniform shadowed cards).

Addresses (History API; the prototype's hash scheme was for `file://` only):

| Address | Screen |
|---|---|
| `/` | The board. Place, filters, list or map, and the selected role are in the query string |
| `/role/{slug}` | A role. Server-rendered for crawlers and link previews, then the app takes over |
| `/role/{slug}/apply` | Apply |
| `/post` | Post a role |
| `/applied` | Roles you applied for |
| `/posted`, `/posted/{jobId}`, `/posted/{jobId}/applications/{applicationId}` | Roles you posted, one role's applications, one application |
| `/terms.html`, `/privacy.html` | Legal pages |

As built (phase 6): `/role/{slug}` carries the same query string as `/`, so the place and
filters a role was opened from survive a reload and Back.

As built (phases 7 and 8): editing a posted role is the check screen at
`/post?edit={jobId}`, because the API edits the same fields it publishes and a second form
would be a second thing to keep right. A role opened from "Roles you applied for" is at
`/applied?role={slug}`, so the list stays beside it and a reload returns to both.

Behaviour that must survive the port (each was measured or ruled on; the build's browser
suite asserts every one):

1. Roles fully above the fold on arrival with the dev seed: at least 10 at 1440×900, 9 at
   390×844, 7 at 360×740. *§17.13 (phase 19e-S): the narrower list keeps 10 at 1440×900
   with a row's padding 8 px above and 9 below (was 10 and 11).*
2. A press on a mark, band, row, pill, count link or the List and Map switch leaves the
   map's centre, zoom and marks unchanged. The map moves only on first show, a place chosen
   in the Where box, "Map and N roles nearby", a layout change, and Back across those.
3. Desktop: list at the left in every state. A role opens in a panel beside the list (606px
   at 1440 wide, map 289px, since phase 19b-S; 432px and 463px before) with the role's pin and name on the map; the map does not zoom
   and shifts only by the least that brings a hidden or covered pin into view.
   As built (phase 6): the pin is drawn the least distance from its town that leaves every
   other mark's count readable, and between 861 and 1179px wide the role lies across the
   lower part of the map (which keeps its full width above it) instead of beside it.
   Where the pin's full name would cover another mark's count or be cut off, it shows the
   town alone.
   *Superseded by §17.13 (phase 19e-S): the list is `clamp(360px, 30vw, 460px)`, so at
   1440 the list is 432px, the role 660px and the map 347px; at 1280 384, 606 and 289; at
   1920 460, 660 and 799. A row's title and pay are sized to the column as a phone's are
   to its 358px, so they share a line wherever they do on a 390px phone (360px at 1280).
   A mark the map's edge cuts can still be pressed but is out of the Tab order, since its
   focus ring would be cut too.*
4. Browser Back from a role restores place, filters, list or map, and scroll position.
5. Phone: the selected role survives the List and Map switch both ways.
6. Every press visibly responds; header items hold their coordinates on every screen.
7. Posting on a phone: the paste box is visible without scrolling; the check screen opens
   with the short list of things the listing didn't say; the button that continues is
   always reachable.
   As built (phase 8): the button stays on screen while a select has the focus (the
   prototype hid it for every focused field), because a phone leaves the focus on a
   select after a choice and the way on was gone until something else was pressed.
   Superseded by §17.12: it hides only while the keyboard is up, read from the visual
   viewport, so a box left focused after Android's Back still shows it.
8. No `mailto:`, `tel:` or `sms:` links anywhere. "Email it" and "Reply by email" show the
   address and text with copy buttons.
   Lifted by §17.10 for one link: the applicant's address under "Roles you posted".
9. An empty board (production on day one) reads as intended: the heading, "No roles
   posted yet", and "Post a role for free"; the map shows the region with no marks.

Sign-in: one panel written for this site (Google button, Apple button, Turnstile, the
agreements prompt) over the shared `session.js`. It appears only at the moment it is
needed: at Apply, at the statement step of posting, and from the header items that need an
account. Development builds also show the dev sign-in form; production builds drop it. No
token or profile is written to browser storage. A role being written is kept in
`sessionStorage` until published, so a reload or an app switch on a phone does not lose it
(it is neither a token nor a profile). Turnstile tokens are single-use: import, publish and
apply each request a fresh one.

As built (phases 7 and 8): the posting form also asks for what the API will not publish
without and the prototype's form had no place for (kind of role, kind of organization,
state, hours, remote), and lists those among what the listing did not say when an import
leaves them out, because a role missing them would be refused at the last step. "Sign
out" and "Delete account" sit under "Signed in as" at the foot of the two lists rather than
in a header menu, because the header's items hold their coordinates (behaviour 6). A role
being edited is kept in `sessionStorage` as a role being written is.

Emails link to `{Email:WebBaseUrl}/?goto=<path>`; the app resolves `goto` against its own
closed list (`/posted/…`, `/role/…`, `/applied`) and ignores anything else.

Résumés open by fetching the download route with the access token and showing the result
from a blob address (PDF on the page, Word as a download). The site's CSP allows `blob:`
for frames for that reason and otherwise copies the venue site's policy, without the
entries only the venue site needs.

Serving (`nginx.conf` for this image): `/api/` proxies to the API with the venue site's
rate limit and body cap (raise nothing; 11 MB already covers a 5 MB résumé);
`= /role/{slug}` proxies to the API and falls back to the app's `index.html` on 502, 503
and 504; the addresses in the table serve `index.html`; `/robots.txt` and `/sitemap.xml`
proxy as today; anything else is `404.html` with status 404. The entry script and
stylesheet are built with fixed names (`/app.js`, `/app.css`, served `no-cache`) so the
API-rendered role page can load the app without knowing a build hash; other chunks stay
hashed and immutable.

## 10. Search visibility

`GET /role/{slug}` in the API (beside the venue document route, policy `documents`)
renders a complete page: title "{Title} at {Employer}, {Town}, {ST} · Steeple", a
description, canonical address from `Seo:PublicBaseUrl`, Open Graph tags, the role's
readable text, a `JobPosting` JSON-LD block (title, description, `datePosted`,
`validThrough`, `hiringOrganization`, `jobLocation` or `jobLocationType: TELECOMMUTE`,
`baseSalary` when pay is stated, `employmentType`), the role as inert JSON for the app,
and the `/app.js` and `/app.css` tags. A role that is not listed returns the designed 404
with status 404. With `jobs.front_door` on, `sitemap.xml` lists `/` and every listed
role's address with its `UpdatedAtUtc`.

Amended in phase 10 (`docs/contracts/seo.md`, "Role pages", is the built contract): the
title ends ` | Steeple`, the separator the job site's own titles use, so it does not change
when the app starts. The sitemap date is the later of the role's and its organization's
`UpdatedAtUtc`, since the page prints the employer's text. `validThrough` is the stored
expiry for every role. A remote role is `TELECOMMUTE` for applicants in the United States
and states no `jobLocation`, even when it names a head office.

## 11. Admin

A "Jobs" page (`/admin/jobs`): roles newest first, 50 to a page, searchable by title or
employer; each row shows title, employer, town, posted date, status, application count and
when the organization confirmed the statement. "Take down" stamps `TakenDownAtUtc` and
`TakenDownBy` (the forwarded operator name); "Restore" clears them. A taken-down role
leaves the board, its page and the sitemap at once, and its owner sees "Taken down by
Steeple" in "Roles you posted". Admin writes the database directly, as it does for venue
listings, and logs `job_taken_down_by_operator` and `job_restored_by_operator`.

## 12. Analytics (add to `docs/contracts/analytics.md`)

Server: `job_posted`, `job_edited`, `job_closed`, `job_reopened`, `organization_affirmed`,
`job_import_attempted` (outcome and host name only), `job_application_submitted`,
`job_taken_down_by_operator`, `job_restored_by_operator`.

Client (added to the ingest allowlist): `job_board_viewed`, `job_viewed`,
`job_where_changed`, `job_filter_changed`, `job_map_focused`, `job_view_switched`,
`job_shared`, `job_apply_started`, `job_post_started`, `job_question_shown`,
`job_question_left`. No event carries a note, a résumé name or an email address.

## 13. Phone app and other clients

The Flutter app gains nothing. It is touched only where the shared registries force it:
the agreements version constant, and the wire-token mirror for the new enums and the new
notification type. The venue site's `ui/notifications.js` gains one `lineFor` case so the
new type prints there too if that site is ever served again.

## 14. Edge cases, decided

| Case | Behaviour |
|---|---|
| Town cannot be geocoded | `422 place_not_found`; the form keeps everything typed |
| Remote role | No place; listed under "Remote"; never on the map |
| Role passes its closing date | Leaves the board on read; its owner sees "Expired" and can reopen with a new date |
| Role with no closing date | Leaves the board 60 days after publishing; reopening gives 60 more |
| Same person applies twice | `409`; the role page already says "You applied on {date}" |
| Employer opens own role | No Apply button; "This is your role" with a link to its applications |
| Role taken down while someone is applying | The apply request is 404; the screen says the role is no longer listed |
| Role edited after people applied | Allowed; applications are unchanged |
| Second role from the same organization | No statement step |
| Same person, different employer name | A new organization; the statement step shows again |
| Organization renamed in a later post | That is a new organization (the name is the identity); accepted |
| Employer name changed while editing a role | Refused beside the name; a change of capitals only is accepted |
| Expired role reopened without a new closing date | `422 validation_failed` on `closingDate`; the form asks for a date or "no closing date" |
| Sign-in abandoned while posting | The draft stays in `sessionStorage`; "Post a role" reopens it |
| Résumé is not really a PDF or Word file | `422 unsupported_file`, said beside the file field |
| Account deleted | Section 7 |
| Employer's account has no email address | The inbox row is still written; the application shows in "Roles you posted" with its count. No email is possible |
| More than 500 listed roles | `GET /jobs` returns the newest 500 and the true `totalCount`; move to paged search before the board reaches about 300 |
| Import address is private, slow, huge or not HTML | `422 import_unreadable`; nothing about the cause is returned |

## 14a. Settled after the adversarial review (21 November 2026)

The review's findings are in `build_plan.md` ("Review and fix wave"). Rulings made by the
lead on the three points it left open, each the more private reading:

- **Signing out or deleting the account clears both drafts** kept in `sessionStorage` (the
  role being written and the role being edited), and an account screen never draws a held
  draft for someone who is not signed in as its owner.
  *Narrowed by the fix for audit defect 2 (9 December 2026): this is the person's own
  "Sign out" in this tab, which asks first when a role is half written. A session that
  ends any other way (a refresh refused, a sign-out in another tab) keeps the draft in
  the tab, stamped with its account's id, and gives it back to that account alone.*
- **Deleting an application deletes every trace of the applicant the employer was sent**:
  the employer's inbox notification for it and any unsent email row. This holds on account
  deletion and on the retention sweep. An email already delivered cannot be recalled; the
  privacy page says so.
- **A deleted account can do nothing**: every write under `/jobs` and every `me/` route
  refuses a token issued before the deletion, not only publishing.

Also settled: text a person types wraps inside its column at every width (no sideways
scroll, nothing drawn over its neighbour); control characters Postgres cannot store are
stripped from typed text before validation; pay is rounded to cents before it is checked;
an address the router cannot decode is the 404 page.

## 15. Not verified, and who must check

- Real Google and Apple sign-in, delivered email and Turnstile have never been exercised
  in production (`docs/runbooks/mvp-release.md`). The deploy phase checks sign-in and one
  delivered email for the first time.
- No lawyer has read the statement, the terms or the privacy page. They ship marked as
  preview.
- Apple's geocoder answering `"Town, ST"` for small towns is taken from the code
  (`AppleMapsGeocodingGateway`); the build checks ten real towns before relying on it.
- The board opens empty. The 55 listings in the prototype were read from other boards and
  are not Steeple's to publish.

## 16. Posting in steps (owner brief, 22 November 2026)

Jeremy's words and answers are in `docs/JOB_BOARD_DESIGN.md` under "Posting, streamlined".
His rulings:
- sign in before anything else;
- the organization first, then the role;
- steps with a Next button;
- one description box;
- tradition as a searchable list;
- the role's "Applicants must agree with our statement of faith" ticked by default.

The live form this replaces measured about 3,250px on a 390×844 phone, roughly four
screens. It had 20 questions and 7 large text boxes.

This section overrides §9 and the prototype wherever they describe the posting form. The
browsing, applying and "Roles you posted" screens are unchanged.

### 16.1 Flow

*Changed by §17.5: signed out, one heading, "Post a role for free", and the sign-in panel.*

- **Signed out**, `/post` shows only this:
  - the heading "Post a role";
  - the existing three lines (free, public as soon as published, the statement asked
    once);
  - the sign-in panel, introduced with "Sign in to post a role."

  After sign-in the same address shows the first step. Import, the blank form and every
  step need an account.
- **A new role** goes: Start, then Organization, The role, Pay and dates, Description,
  Review. Start is the way in and is not counted, so "Step 1 of 5" is Organization.
- **Editing** (`/post?edit={jobId}`) opens at Review with no Start. Its button is
  "Save changes".
- **Step names.** Each step's heading is its name, exactly as the step list says it:
  "Organization", "The role", "Pay and dates", "Description", "Review".
  - Desktop: the left panel lists the five steps. A step already visited is a link, and
    the current one is marked.
  - Phone: "Step 2 of 5" sits above the heading.
- **Buttons.** "Next" is the primary button and "Back" is a text button beside it. On a
  phone both are pinned to the foot of the screen, keeping §9 behaviour 7: the way on is
  always reachable. Review's primary button is "Publish", or "Save changes" when editing.
  *Superseded on a phone by §17.17 (phase 19i-P): Back at the left of the bar, the way on at its
  right, in the same place on every step.*
- **Browser Back.**
  - Each step is a history entry on `/post`, with `history.pushState`, the state
    `{ step }` and no new address. nginx needs no new route.
  - Back from a step shows the one before it. Back from Organization shows Start.
  - A reload restores the step held in the draft.
- **Next** checks only its own step. Errors show beside their fields and focus moves to
  the first one.
- **Errors from the server.** An error at Publish opens the step that owns the field (the
  table in 16.8), with the server's message beside the field.

### 16.2 Start

*Removed by §17.5: the first step opens, with "Fill in from a link" at its top.*

Start is unchanged: "Is the role already posted somewhere?", the link box, "Fill in from this
link" and "Start with a blank role".
- An import fills every step it can, then opens Organization.
- Next on Organization opens the first later step that still lacks a required answer.
  With none missing, it opens Review.
- A blank role walks every step.

### 16.3 Organization

*Changed by §17.5: the statement's label and sentences; the About note removed. Changed by §17.11: the label is "Steeple’s statement of faith" and the tick "Our organization agrees with this statement". Changed by §17.15: Website and About are always shown, after Tradition and before the statement; on desktop Kind and Tradition share a row; About is three rows.*

The account's organizations come from `GET /me/jobs` `organizations`.

- **When it has any**, they are radio choices.
  - Order: the one with the most recent role first (from that response's `items`), then
    the rest by name. The last choice is "Another organization".
  - Preselected: the organization whose name matches an import (compared without regard
    to capitals), else the first.
  - A chosen organization shows its fields filled in and editable, except the name. A
    role keeps its employer (as built). Edits to those fields reach the organization at
    Publish, as they do today (`JobPostingService.Describe`).
- **With no organizations, or "Another organization":**
  - "Organization name"
  - "Kind of organization": a combobox, closed list (16.6)
  - "Tradition": a combobox, open list (16.6)
  - "Website (optional)"
  - "About your organization (optional)": four rows (three since §17.15), 1,500 characters
- **Steeple's statement** shows on this step when the chosen organization is new or has
  `statementConfirmed: false`. It is the statement text and its unticked confirm box, as
  built (`STATEMENT` in `data/questions.js`). Next waits for the tick. It moves here from
  above Publish. This is "create an org": the statement belongs to the organization.
- "Its size" (`attendance`) is removed (16.9).

No new organization endpoint. An organization is created or updated by the publish that
uses it, exactly as today. The steps only make the organization the first thing asked.

### 16.4 The role

*Changed by §17.5: no employment chosen at first, "Listed under {kind}." with "Change", no hours note. Changed by §17.10: the step ends with the statement-of-faith tick and its link, after "The role is remote". Changed by §17.11: the tick is "Applicants must agree with Steeple’s statement of faith" and the link is gone; under the tick, while it is on, the control that opens Steeple's statement in place.*

- "Role title"
- "Kind of role": a combobox, closed list (`ROLE_LABELS`)
- "Hours": one button per entry in `HOURS_LABELS`, in that order, one choice.
  Not a select.
- "Hours, in a few words (optional)", with the placeholder "For example, 25 hours a
  week". Shown only when the hours are not Full-time.
- "Town" and "State" on one row, and the checkbox "The role is remote" (as built).
  - A blank role starts with the town and state of the chosen organization's most
    recent role, when it has one. Since §17.12 a role without one starts with the
    state of the account's last role that had a place, or else the board's place when
    that is one state; a state the person chose is never replaced.

### 16.5 Pay and dates

*Changed by §17.5: the statement-of-faith tick's wording and its optional link; the notes removed. Changed by §17.10: the tick and its link moved to the end of The role (16.4); each pay box keeps a fixed "$" before the figure, with the placeholders "From" and "To". Changed by §17.11: the line under pay is "Applicants look at pay first." Changed by §17.14: the closing date is a choice of two pills, below.*

- **"Pay (optional)"**, with the line "Seekers look at pay first.":
  - "From $", "To $" and the period select on one row. On a phone the period goes under
    From and To.
  - Blank means not stated; seekers see "Pay not stated", as built.
  - The pay rule in §6 holds: no pay at all, or a minimum figure with a period, with
    "To" not below "From".
- **"Housing is provided"**: a checkbox. Ticked sends `housing: true`, unticked sends
  `null` (not stated). An import that read housing ticks it.
- **"Applications close (optional)"**: a date, with the line "Leave it blank if the role
  is open until filled."
  - Blank sends `closingDate: null, noClosingDate: true`. The date rules in §6 hold.
  - The form never produces "closing date not stated". That state stays legal on the
    wire for roles that already have it.
  - *Superseded by §17.14 (phase 19f): the group "Applications close" holds two pills,
    "Open until filled" (chosen at first, and on an edit of a role with no date) and "On a
    date"; the date box, named "Closing date" and with no label of its own, is drawn only
    under "On a date" and takes the focus when it is pressed. "Open until filled" sends
    `noClosingDate: true` and keeps a typed date in the draft, hidden and unsent; "On a
    date" with the box empty is refused at Next with "Choose a date." beside it. An import
    with a date arrives on "On a date". One Tab stop; the arrow keys choose.*
- **"Applicants must agree with {organization}'s statement of faith"**: a checkbox.
  - Ticked for a new role.
  - An import that read `false` leaves it unticked. One that read nothing leaves it
    ticked.
  - Editing shows the stored value, with `null` unticked.
  - The form sends `true` or `false`, never `null`.

### 16.6 The combobox (`ui/combo.js`, one component for the three lists)

*Changed by §17.5: "Use" only when nothing matches; on a phone the open list keeps its label on screen.*

- **Markup.** An input with `role="combobox"`, `aria-autocomplete="list"`,
  `aria-expanded` and `aria-controls`. Its listbox is drawn in the page flow directly under
  the input, never floating, so a phone keyboard cannot cover it. At most six rows are
  visible and the rest scroll.
- **Behaviour.**
  - Focus opens the whole list. Since §17.12 a press opens it when the press ends,
    so nothing moves under the finger, and the caret is set in the box; the list
    scrolls only itself and is not a Tab stop.
  - Typing keeps the entries with a word that starts with what was typed, ignoring case
    and accents.
  - Up and Down move the highlight, Enter chooses, Escape closes. A press or tap
    chooses. Since §17.13 Escape also puts back the answer the box had when the typing
    began; half-typed text is never kept as the answer.
  - Rows are at least 44px tall on a phone.
- **Closed lists** (kind of organization, kind of role) hold tokens.
  - Text that is not one of the entries stays in the box.
  - Next answers "Choose a kind of role from the list." (or "…a kind of organization…").
- **The open list** (tradition) holds the label text.
  - When the typed text matches no entry exactly, the last row is "Use “{text}”".
  - Any text up to 80 characters is accepted, as today.
- **Tradition entries.** The list is `TRADITIONS` in `data/vocab.js`, alphabetical. Its
  names cover every value in the prototype fixture, under their fuller names:
  Anglican (ACNA), Assemblies of God, Baptist, Baptist (BGAV), Brethren, Calvary Chapel,
  Catholic, Christian and Missionary Alliance, Christian Reformed (CRCNA), Church of
  Christ, Church of God, Church of the Nazarene, Episcopal, Evangelical, Evangelical
  Covenant, Evangelical Free, Evangelical Presbyterian (EPC), Foursquare, Free Methodist,
  Global Methodist, Interdenominational, Lutheran (ELCA), Lutheran (LCMS), Mennonite,
  Non-denominational, Orthodox, Pentecostal, Presbyterian (PCA), Presbyterian (PCUSA),
  Reformed Church in America, Southern Baptist, United Methodist, Vineyard, Wesleyan.
  - The browse filter's tradition list is unchanged: it lists what listed roles hold.

### 16.7 Description and Review

*Changed by §17.5: no formatting sentences; Edit links at each block's top right; the published screen cut down. Changed by §17.11: the statement fact carries the control that opens the statement; text fades under the pinned Publish bar; Published prints no address. Changed by §17.13: every Edit link on its own line at its block's top right, one rule between blocks, Tradition printed once; Published ends with "See the role" and "Roles you posted".*

- **Description**: one box, "Describe the role", with the line "Start a line with a dash
  (-) for a bullet point."
  - Required, 10,000 characters.
  - Drawn with the existing `summaryHTML`: a line is a paragraph, and a line starting
    "- " is a bullet.
  - On the wire it is `summary`. Only the label changes.
- **Review** shows the role as a seeker will read it: the role page's facts and body,
  under "Posting for {organization}".
  - Each block has an "Edit" link to its step.
  - A missing required answer is listed above the button, worded from the existing
    `NEEDS` ("Still needed: the kind of role"). Each item links to its step, and Publish
    waits until the list is empty.
  - Publishing ends on the existing published screen.

### 16.8 Which step owns which field (server errors and "Still needed" links)

| Step | Wire fields |
|---|---|
| Organization | `organization.*`, `affirmStatementVersion` |
| The role | `title`, `roleType`, `employment`, `hoursNote`, `place.*`, `isRemote`, `statementOfFaith` (`statementOfFaithUrl` until §17.11 removed it) |
| Pay and dates | `pay.*`, `housing`, `closingDate`, `noClosingDate` |
| Description | `summary` |

### 16.9 Removed

The following leave the posting form:
- the panel "Three things seekers look for first";
- every "I don't know yet" and "I don't know" way past a question;
- the Yes, No and I don't know statement-of-faith question;
- the Responsibilities, Qualifications, Benefits and "Its size" boxes.

The fields leave the wire and the database as well:
- **Changeset `029-jobs-one-description.sql`** folds each role's `Responsibilities`,
  `Qualifications` and `BenefitsText` into `Summary`, then drops those three columns and
  `Attendance`, and widens `Summary` to 10,000 characters.
  - Production held no roles on 22 November 2026; the fold is for development data.
  - The fold's layout: a blank line, then the line "Responsibilities", then one "- " line
    per item. Qualifications follow the same way, then a blank line, the line "Benefits"
    and the text.
- **`responsibilities`, `qualifications`, `benefitsText` and `attendance`** leave
  `SaveJobRequest`, `JobDetailDto`, `MyJobDto` and `JobImportDto`. The web site is the
  only client and changes in the same commit (CONTRACTS §1).
- **The importer** folds what it reads into `summary` with the same layout. It cuts at a
  line boundary at 10,000 characters.
- **The role page and the `JobPosting` description** (`RoleDocumentRenderer`) read
  `summary` alone.

The posting questions `pay`, `closes` and `sof` in `data/questions.js` become fixed fields
of their steps. Analytics:
- `job_question_left` is retired for posting, because nothing can be passed now.
- `job_question_shown` with `form: post` is replaced by `job_post_step_viewed { step }`,
  sent the first time each step is drawn for a draft. `step` is one of `start`,
  `organization`, `role`, `pay`, `description`, `review`.
- Apply's question events are unchanged.

### 16.10 Kept as built

- The draft in `sessionStorage`, which now also holds `step`, and its clearing on
  sign-out (§14a).
- The 20-role limit, Turnstile on import and publish, the import's fetch rules, the
  published screen, and "Roles you posted".
- The field ids `js-f-{field}` and `#js-blank`. The probes drive them.

### 16.11 Size, measured

At 390×844, with the keyboard closed:
- The role, and Pay and dates, each fit on one screen, Next included.
  - Since §17.10 The role may run a little past the pinned Next, and nothing ends behind it
    once scrolled to the end. Measured 10 December 2026, blank role for a confirmed
    organization: The role's last field ends at 763px (719px answered, the kind line in
    place of the list) and Pay and dates at 460px, with the Next bar from 779px.
- Description is its box.
- Organization scrolls only when it carries the statement.

### 16.12 As built, and the critic loop's changes (22 November 2026)

These override 16.1–16.11 where they differ. The critic loop is build plan phase 13b. Its
four stories were a first-time administrator on a phone, a returning poster on desktop,
an import from a link, and editing pay.

**How it was built**
- **History.** The state key is `{ post: step }`, not `{ step }`. Before a step pushes a
  new entry, the current entry is stamped with its own step (`markEntry`). This makes
  Back to an address that was opened directly show the step it was on.
- **Draft keys.** `steeple-jobs-draft-2` and `steeple-jobs-edit-2:{jobId}`, one edit per
  role. A draft from the old one-page form is not read.
- **Import, organization.** An import whose organization is not one of the account's
  preselects "Another organization", with the name filled in.
- **Known organization.** A known organization folds to one line: kind · tradition ·
  website, with "Edit its details". It opens when asked, or when one of its fields has an
  error.
- **Closing date.** A native date input, with `min` set to today and `max` to today plus
  366 days. Superseded by §17.12: today is New York's, as the API judges a closing date,
  and the latest is the UTC day plus 366, as the API counts it.
- **Review.** Publish is disabled while "Still needed" has items.
- **Request body.** Housing left unticked sends `null`. The hours note is dropped for a
  full-time role.

**Changed after round 1 of the critic**
- **Pay** takes figures only:
  - Accepted: "$60,000", "60k", "25.50". Refused: "$25/hr", "30 per hour", "sixty". The
    refusal reads "Enter the pay as figures only, for example 25 or 60,000."
  - The period starts as "an hour" for any hours other than full-time, until pay is
    typed. An import with no pay does the same.
  - A figure that cannot fit its period is refused. The limits: under $500 or over $10
    million a year, under $100 a month, over $500 an hour. The refusal reads "That reads
    “$25 a year”. Choose how often it is paid, or check the figures."
- **Searchable lists:**
  - Entries that begin with the typed text come first.
  - Near spellings follow: from 4 typed characters, 1 edit is allowed, and 2 edits from
    8. A swap of two neighbouring letters counts as one edit. So "calvery" offers
    Calvary Chapel ahead of Use “calvery”, and "Chruch" offers Church.
  - A closed list with nothing like the text shows every entry, under "Nothing matches
    “…”. Choose one of these."
  - Opening a box that holds a choice shows the whole list.
  - On a phone, opening a list scrolls its box to the top of the screen.
- **Organization order:**
  - name, kind of organization, tradition;
  - then the statement and its tick;
  - then "Add a website and a few lines about {org}", which opens Website and About.
    They open by themselves when they hold text or an error.
- **Kind of role** is filled in from the title as it is typed, until the person picks
  one. The table is the API's `RoleTypeGuess`, mirrored in `guessRoleType` in
  `data/draft.js`.
- **Statement of faith.** A line under the tick explains it: "Applicants say they agree
  when they apply. Untick this if the role does not ask it."
- **Description headings.** A short line (60 characters or fewer, not ending in . ! ? ,
  or ;) just above bullet points is their heading. It renders as an h3, on Review and on
  the server's role page alike (`summaryHTML`, `RoleDocumentRenderer.AppendSummary`).
  The description's note says so.
- **Review's About block** shows only with About text or a website. Otherwise a quiet
  "Add a few lines about {org}" opens Organization at the About field.
- **One organization.** A returning poster whose account has exactly one organization,
  already confirmed and with a kind, starts a blank role on The role. That step shows
  "For {org}" with "Change", which opens Organization.
- **Import routing.** An import always stops at Pay and dates, because a page never says
  whether applicants must agree with a statement of faith. Next then skips any later
  step that is complete. Since §17.10 it stops at The role, where the tick now is, until
  The role has been shown for that import.
  - The opening line reads "Filled in from {host}. Next takes you to what still needs
    you, then to Review."
  - A link without a scheme gets `https://` added.
  - Text that is not an http(s) address with a dotted host stays on Start, with the
    message "That is not a web address. Copy the link from the address bar of the role’s
    page."
- **Editing.** Every step's primary button is "Save changes", and it saves at once. When
  another step still lacks an answer, it opens that step instead. The second button is
  "Back to review", and Review has no Back. Enter in a box does not save.
- **Published screen.** It adds "Applications arrive by email at {address}, and under
  Roles you posted."
- **Desktop Review.** Its Publish bar is sticky at the foot of the pane.
- **Start again.** On Review, "Start again" now shows its question. Before, Review's
  standing sheet swallowed it, a defect the suite caught. The question sits on its own
  line.
- **Saved notice.** "Your changes are saved." on "Roles you posted" is a tinted notice.

**Changed after round 2**
- **Still needed, wrong values.** On Review, "Still needed" gives the problem's own
  sentence for a wrong pay or closing date, for example "The highest figure can’t be
  lower than the lowest." A missing answer is still named from `NEEDS`.
- **Phone Edit links.** Each Review block's Edit link sits under the block and names it,
  for example "Edit the pay and dates". The facts table keeps the full width. On desktop
  it stays "Edit" at the block's right. *Superseded by §17.16 (phase 19h-P): each block is
  headed by its step's name with "Edit" at its right, on every size; the name is the
  link's accessible name.*
- **Desktop Publish bar.** It uses the sheet's background.
- **About link.** "Add a few lines about …" shows only when Review has no About block.
- **Pay figures.** Pay read from an import or a posted role is shown grouped, as in
  "62,000".
- **Still needed, the field.** After round 3, a "Still needed" item opens its step with
  the same sentence beside the field. For pay out of order, the keyboard goes to the
  highest figure.

**Kept on purpose:**
- the statement-of-faith note on Review, which is the public role page's own wording;
- Organization's length for a first-time poster on a phone, which still runs past one
  screen;
- the town is left out of the byline when the organization's name already holds it;
- Back after publishing opens Start;
- Kind of role stays required, because browse filters on it.

## 17. Whole-app polish (owner brief, 9 December 2026)

Jeremy's words are in `../../JOB_BOARD_DESIGN.md`, "Whole-app review and polish". The bar:
both stories (a seeker applies; an employer posts and reads an application) work end to
end on a phone and on a desktop with nothing on screen that is not needed. Helper text is a
defect in the thing it explains: fix the thing and remove the text. Fewer presses, fewer
inputs, progressive disclosure, Nielsen's ten heuristics. No bugs, no lost data.

How it is judged: `tools/walk.mjs` photographs both stories at 1440×900 and 390×844;
`tools/council.py` gives those frames to two blind first-time visitors (Opus and Sol) who
score Clarity, Effort, Words, Look, Trust and Overall. Target: every Overall at least 9.
Rounds and scores are in §17.9. Copy is drafted by Gemini 4 Neon and lives in
`copy-deck.md` beside this file until it is built; the `user-facing-copy` skill's rules
bind it.

Where this section disagrees with §2, §9 or §16, this section is newer.

### 17.1 Header and account

Found: a signed-out visitor sees "Roles you applied for" and "Roles you posted" ("Applied"
and "Posted" on a phone), which mean nothing to them. "Sign out" and "Delete account" are at
the foot of those two lists, so a person with neither list has to open an empty list to
sign out.

- Signed out: the wordmark, a "Sign in" text link, and the "Post a role" pill. Nothing else.
  *§17.12 (phase 19d) [U18]: on a screen that is itself the sign-in panel (applying,
  posting, the two lists), "Sign in" keeps its room but is not drawn. Before all of them
  in the Tab order is "Skip to content", which puts the keyboard on the Where box; then the
  wordmark, "Sign in" or the account button, "Post a role", then the page [U3].*
- Signed in: the wordmark, the "Post a role" pill, and one account button (a circle with
  the person's initial; its name for assistive technology is "Account, {name}"). It opens
  a menu: the person's name and email address as plain text, "Roles you applied for" (only
  when they have applied to at least one), "Roles you posted" (only when they have posted
  at least one), "Sign out", "Delete account". Escape and a press outside close it; focus
  returns to the button.
- The header's items sit at the same coordinates on every screen for a given sign-in state
  (ruling 6 still holds within each state).
- "Sign in" from the header shows the sign-in panel without leaving the screen the person
  is on (no new address). After sign-in they are where they were. *§17.12 [U6]: with the
  keyboard on that screen's heading or first field; on the way to applying, in the note.*
  *§17.13: a heading or line the page focuses for a screen reader (the board's count after
  a place is chosen, "Application sent", a list's title) draws no ring; a control keeps
  its ring.*
- The foot of "Roles you applied for" and "Roles you posted" loses "Signed in as", "Sign
  out" and "Delete account". The delete-account dialog itself is unchanged.
- `/applied` and `/posted` visited signed out still ask for sign-in, as now.

### 17.2 Sign-in

Found: after Google or Apple, a new person meets a second screen, "Agree and continue".

- The panel is the provider buttons and one line under them: "By continuing you agree to
  Steeple's Terms and Privacy policy", with the two links. Signing in while that line is on
  screen accepts the current documents: the page posts the acceptance itself as soon as the
  session exists (`agreements.accept`), and the person goes straight on. If recording it
  fails, the existing "Agree and continue" screen is the fallback, and it also remains for
  a returning person whose restored session owes a newer version.
- Removed: "Steeple takes your name and email address from Google or Apple. There is
  nothing more to set up."
- The words above the panel shrink to one heading per place: "Sign in to apply", "Sign in
  to post a role", "Sign in". No sentence under it.

### 17.3 The role page

- The apply button says "Apply". The sentence under it ("You sign in, write a short
  note…") is removed.
- "Send to someone" and its menu (Copy link, Print, Email it, the paste-this draft) become
  one button. Where the browser has `navigator.share` and the layout is the phone's, it
  says "Share" and opens the system sheet with the role's title and address. Elsewhere it
  says "Copy link", and reads "Link copied" for two seconds after a press.
- The statement-of-faith fact is one line, "Applicants must agree", under the
  label "Statement of faith", followed by a link, "Read it", when the employer gave one
  (§17.5). Its three-line explanation is removed, here, on Review and in the
  server-rendered page (`RoleDocumentRenderer`). All eight baseline reviews named the
  unreadable statement as their first or second problem. *Superseded by §17.11 (phase
  19c): no "Read it" and no employer's link; "Read Steeple’s statement" opens Steeple's
  statement in place under the row.* *Superseded by §17.13 (phase 19e): the control reads
  "Read the statement" and "Hide the statement", and the opened statement ends with
  "Every organization on Steeple agrees with this statement." in the small face.*
  *Superseded by §17.14 (phase 19f): that line is "Steeple’s statement of faith. Every
  organization on Steeple agrees with it, and {Organization} asks applicants to agree
  too.", here, on the server-rendered page, on Review, on The role and on the apply form.*
- Apply stays reachable. On a phone the Apply bar is pinned to the foot of the role from
  the moment it opens, and the button in the text is not drawn there, so there is one
  Apply, always in the same place. On desktop the role's head (Close, title, employer
  line, Apply and the share button) stays at the top of the panel while the text scrolls
  under it. *§17.11: so does the head of a role applied for, with "You applied on {date}"
  where Apply was.* *§17.13: text passing under the pinned head fades over a row's height
  (`--fade`, 44px; was 18px), so no line shows sliced.* *Superseded by §17.14: the fade
  under the head is 18 px again (`--fade-under-head`); Filters' foot on a phone keeps 44 px
  (`--fade-over-foot`).*
- A role the person has applied for says "Applied" at the start of its row's second line,
  in sage, and keeps its pay where it was; the row is the height of its neighbours
  (round 1, §17.10). The tint alone did not read as "applied". *Superseded by §17.11:
  "Applied" sits at the right of the second line, under the pay, and the employer line
  wraps.*
- The place box does not offer a town beside an area of the same name ("Richmond area" and
  "Richmond, VA"): when an area's name begins with a town's name and holds every role the
  town would show, only the area is offered. Choosing a place takes the focus out of the
  box. *§17.12 [U9, P3]: the open box is a combobox with its highlighted option; each
  offer's count is the count under the filters that are on, and an offer with none is
  not made.*
- Small things the reviewers saw: the employer line wraps only when it must; a long title
  does not leave one syllable on a line (`text-wrap: pretty`); on a phone the open place
  list covers the row of buttons under the box.
- The description recognises a pasted list without being told how: a line that starts
  with `-`, `–`, `—`, `•`, `·`, `*`, or a number and `.` or `)`, is a list item, and the
  short-line-above-a-list heading rule of §16.12 holds for all of them. Client
  (`role.js`) and server (`RoleDocumentRenderer`) stay in step, with tests on both.

### 17.4 Applying

Found: three inputs and four blocks of explanation; the send button is below the fold at
1440×900; the button is disabled with a sentence beside it saying why.

- The form is: the role's title and employer line, the note, the résumé, one line saying
  whose name and which address go with it, and Send. *§17.11: for a role that asks, after
  the résumé, Steeple's statement and the tick "I agree with this statement".* *§17.13:
  its label is "Statement of faith required by {Organization}", wrapping whole however
  long the name; the line about every organization is not repeated here.* *Superseded by
  §17.14: the label is "Statement of faith", and the role page's line, naming the
  organization and wrapping whole, sits between the quotation and the tick.* *Superseded
  by §17.17 (phase 19i-S): there is no tick; the statement sits after the sentence about what
  the organization sees, directly above the button, "Agree and send application", whose press
  agrees.*
  - Note: one short label and one short placeholder that says how much to write.
  - Résumé: "Choose a file" with "PDF or Word" beside it. Once chosen, the file's name in
    the form's own text size, and "Remove". *§17.12 [U8, P6]: a file over 5 MB, or not a
    PDF or Word file by its first bytes, is refused as it is chosen, beside the résumé, in
    copy-deck §0 "Audit pass" words, and is not kept: "Choose a file" is back.*
  - One sentence above Send that says exactly what the employer receives and names the
    address: "{employer} sees your name, {email}, your note and résumé. Nothing else.",
    with a "Use another email for this application" text button (round 1, §17.10) that
    turns the address into the input the form has today (the reply address). The name is not editable. Every baseline seeker review
    marked "Nothing else." as the line that earned the résumé, so it stays; the separate
    reply-address question does not.
  - Removed: "Applying as {name}.", the statement-of-faith notice and its paragraph, and
    "Add a note and a résumé to send."
- Send is always enabled. Pressed with something missing, it marks each missing thing
  beside its field ("Write a note", "Add your résumé"), moves focus to the first, and
  sends nothing. *§17.12 [C4]: when the answer is lost and the re-read fails too, the form
  says "Couldn’t reach Steeple. Check your connection and try again." and keeps what was
  typed; a second Send that the API answers "already applied" shows "Application sent".*
- The note survives a reload and a phone's app switch: it is kept in `sessionStorage` per
  role while it is being written, with the changed reply address (*§17.12 [C3]: and the
  name, where the form asks for one*), and removed when the
  application is sent (it is neither a token nor a profile; same rule as the posting
  draft). A chosen file cannot be kept by a browser; after a reload the form asks for it
  again and says nothing else.
- "Application sent": the role block, one sentence ("{employer} has your note and résumé.
  If they want to talk, they will email {address}."), and one button, "Back to roles",
  which returns to the board as it was. The "Roles you applied for" item is in the account
  menu from then on. *Superseded by §17.11 and copy-deck §0 "Round 2": two sentences (the
  second names the account's address the confirmation went to), then the note and the
  file's name in the "You applied on…" box, then "Back to all roles". A reload of the
  screen shows it again, from `GET /me/job-applications`.* *Phase 19d (copy-deck §0
  "Audit pass"): when the reply address is the account's own (trimmed, any case), the
  second sentence is "Steeple sent a confirmation to the same address."; with no account
  address it is left out. "Back to all roles", and the wordmark, return the list to the
  place it was left in while the place and filters are unchanged.* *§17.13: the button is
  "Browse roles", as is the back link above "Roles you applied for"; they go where they
  went. §17.17: after it, last, the quiet link "Roles you applied for". Phase 19e-S: the form waits for the account's reads after a sign-in and, when it
  arrives, is a new screen, so the keyboard goes to the note (on a slow connection it was
  left nowhere).*
- "Roles you applied for": the rows. The paragraph under them and "Browse roles" go; the
  empty state keeps one sentence and "Browse roles". *§17.12 [U24, P11]: a role that has
  closed is a row like the others, ending "No longer listed."; it opens to "This role is
  no longer listed." with what was sent under it.*
- An applied role shows what was sent: under "You applied on {day}", the note as it was
  written and the résumé's file name. `GET /me/applications` returns `note` to its sender
  for this (a change to `docs/contracts/jobs.md`, which said it was not returned). The box
  sits where Apply would be, under the title and employer line, on both layouts.
  *§17.11: on a phone still; on desktop the pinned head says "You applied on {date}"
  beside "Copy link" and the box leads the text under it.* *Superseded by §17.16 (phase
  19h-S): on desktop "Copy link" sits on Close's line at the head's right in every state, so
  "You applied on {date}" and its line have the text column to themselves.*

### 17.5 Posting

Found: a Start screen every poster must pass; the same three paragraphs on the sign-in
screen and again under Start; a sentence of explanation under most questions; "Start
again" on every step; a line under the statement tick that the apply form contradicts.

- Signed out, `/post` is the heading "Post a role for free" and the sign-in panel.
  Removed: the three paragraphs, "Already posted? See the roles you posted", and
  "Applications for your roles come to the account you sign in with."
- **The Start step is removed.** Signing in (or pressing "Post a role" signed in) opens
  the first step the person needs: Organization, or The role when §16.3's skip applies.
  At the top of that first step is one text button, "Fill in from a link". It opens the
  link box and its button in place; a link that reads fills the steps as §16.2 describes
  and a link that cannot be read says so beside the box and leaves the step as it was. The
  steps are numbered 1 to 5 as now. Since §17.10 the button is "Already posted this role?
  Paste its link", above the step's heading (on a phone above "Step 1 of 5"), and the box
  it opens is labelled "Link to this role’s page". Since §17.11 the button is "Posted
  elsewhere? Fill in from its link"; the box keeps its label. Since §17.13 the button is
  "Posted elsewhere? Fill in this form from a link" and the box "Link to where this role
  is posted". *Superseded by §17.17 (phase 19i-P): "Already posted this role elsewhere? Paste
  its link and Steeple fills in the form.", offered on a new role's first step only, and not
  once the form has been filled from a link.*
- "Start again" is removed from every step and from Review. Using "Fill in from a link"
  again replaces what was filled in, after the existing question when answers would be
  lost. *Superseded by §17.17: once a link has filled the form it is not offered again.*
- Organization: name, kind, tradition (optional), then Steeple's two sentences under a
  label that says whose they are and that every organization confirms them, then the tick.
  The words "statement of faith" are never used for these two sentences: on this site
  they mean the employer's own document and nothing else (three of four baseline employer
  reviews could not tell the two apart). Removed: "{Organization} confirms this once,
  before its first role is published." and "Employers confirm this themselves. Steeple
  does not review or certify any employer's beliefs." (the terms carry that). "Add a
  website and a few lines about {organization}" stays as the one progressive disclosure
  on the step (superseded by §17.15: the two boxes are shown and the link is gone). Superseded by §17.11: the employer's own statement is gone and "statement of
  faith" names Steeple's sentences; the label is "Steeple’s statement of faith" and the
  tick "Our organization agrees with this statement". Since §17.12 Kind of organization is
  filled in from the name as it is typed (`draft.js` `guessKind`), shown as the field's
  value and replaced by what is typed when the box is opened; a kind the person chose is
  never replaced. The website is checked at this step's Next: a bare address gets
  `https://`, anything else is refused beside the box with "Enter a web address, for
  example https://example.org."
- The role: title, the five employment pills under the label "Employment" (it is the role
  page's own word) with none chosen until the person chooses, town and state, "The role is
  remote". Kind of role is asked only when the title does not settle it: when the title
  fills it in, the step shows one quiet line under the title, "Listed under {kind}", with
  a "Change" text button that opens the list; when it cannot, the list is shown as now. "Hours, in a few words (optional)" is no longer asked; a value
  that an import or an existing role already carries is kept and sent back unchanged.
  Since §17.10 the step ends with the statement-of-faith tick and its link, as the next
  bullet describes them, the tick reading "Applicants must agree with {Organization}’s
  statement of faith" (a name ending in "s" takes the apostrophe alone). Since §17.11 the
  tick reads "Applicants must agree with Steeple’s statement of faith" and has no link;
  while it is on, the control that opens the statement in place sits directly under it.
  Since §17.12 the employment pills, and the organization radios above the step, are a
  radio group with one Tab stop that the arrow keys move along. The state's box does not
  redraw the step when it changes, so typing a state's name chooses it.
- Pay and dates: pay with "Seekers look at pay first." (kept: it is the reason to answer
  an optional question, and §2 kept it deliberately), "Housing is provided", "Applications
  close (optional)", and the tick "Applicants must agree with our statement of faith",
  on by default (owner ruling, 22 November; superseded by §17.15, unticked for a new role). Since §17.10 the tick and its link are on The
  role, not here. While it is ticked, one optional input sits
  under it: a link to that statement (`statementOfFaithUrl`, new; http or https, at most
  500 characters; cleared when the tick is). A second role for the same organization
  starts with the link the last one had. Removed: "Leave it blank if the role is open
  until filled." and "Applicants say they agree when they apply. Untick this if the role
  does not ask it." (the apply form never asked them to). Superseded by §17.11: the line
  under pay is "Applicants look at pay first."; the link, its check and the second role's
  carried link are removed. Since §17.12 the pay boxes are `inputmode="decimal"` and take
  commas ("42,000"). Since §17.14 "Applications close" is a choice of "Open until filled"
  and "On a date", the date box drawn only under the second (§16.5).
- Description: the box. Removed: the two formatting sentences under it (§17.3 makes them
  unnecessary).
- Review: the role as seekers read it, with the Edit links. Removed: "Posting for {org}.
  This is how seekers will read it.", "Add a few lines about {org}" and "Start again".
  The statement-of-faith fact is the one line of §17.3. Since §17.10 Review always ends
  with the organization (its name, then kind and tradition, then About and the website
  when given) under "Edit the organization", and for a new role its last line, in the
  page directly above the Publish bar, is "When someone applies, Steeple emails {address}
  a link to their note and résumé." ("Applications appear under Roles you posted." for an
  account with no address). Editing a posted role does not show it. The facts' "Edit the
  pay and dates" still leads to Pay and dates; the statement-of-faith fact is edited on
  The role, which "Edit the role" and a "Still needed" item for its link open. *Superseded
  by §17.16 (phase 19h-P): the four links read "Edit" beside each block's heading, and keep
  those names for a screen reader.* Since §17.11
  the fact carries the control that opens Steeple's statement (the role page's own), there
  is no link to need, and text scrolling under the pinned Publish bar fades into it as under
  the role's pinned head. Since §17.12 a refused Publish or save says why inside the pinned
  bar, above its button, and the sentence takes the focus ("Couldn’t publish the role. Try
  again." / "Couldn’t save your changes. Try again." when the API gave no field); on the
  desktop, text scrolling under the site's header fades out at the pane's top. An
  organization picked from the account follows the account's current website and About,
  except for what the person changed in this role (audit C1). Since §17.13 each block's Edit
  link sits on its own line at the block's top right, the role's head included (it was
  beside the title), the same distance from the block's top and right edges at every size;
  one rule separates two blocks (the last fact draws none); the organization block is its
  name and kind, Tradition being printed once, in the facts; and the control that opens the
  statement, on Review and on The role, is drawn as the form's other text links (green,
  underlined). Since §17.14 the opened statement ends, on Review and on The role, with the
  role page's line naming the organization. *Superseded by §17.17 (phase 19i-P): each fact
  sits under the step that asks for it (§16.8): Workplace, Employment and Statement of faith
  under The role, Pay, Closes and Housing under Pay and dates, Tradition under Organization.*
- Published: the heading "Published", the role's row as the board shows it, its address
  with "Copy link", one sentence ("Applications will be emailed to {address}."; since
  §17.10 Review's sentence above), and two buttons: "See the role" and "Post another role" (since §17.13 "See the role" and "Roles you posted", below). Removed: "This is how seekers see it in
  the list.", "The role's address" as a label, and the paragraph about the statement.
  Since §17.11 the address is not printed; "Copy link" still copies it whole. Since §17.12 a
  reload of Published shows Published again, and a publish replayed after a lost answer
  that comes back as a role since closed opens that role under "Roles you posted" instead.
  After a lost answer and a corrected organization name, the role made under the old name
  is closed and the role is published again under the new one (the API keeps a role's
  organization and has no delete, so the closed role stays in the list). *Superseded by §17.15
  (phase 19g-P): the role the lost attempt made is renamed by `PATCH /jobs/{id}` carrying the
  organization, so nothing is closed or posted again.* Since §17.13 the two
  buttons are "See the role" and "Roles you posted", which opens the new role under "Roles
  you posted" (on a phone its own page, on desktop the list with it current; Back returns to
  Published), and the header's "Post a role" is drawn on Published. *Superseded on desktop by
  §17.17 (phase 19i-P): "Roles you posted" is not drawn there; the left column's row opens it.*

### 17.6 Roles you posted

- **Defect:** a role's line and its page say "No applications yet" while an application
  is listed under it. The counts were read when the page loaded. Every visit to "Roles you
  posted", to one role, and every return to the tab after a minute away, reads them again;
  the role page's sentence is counted from the applications it lists.
- The left column's "Post another role" goes (the header has it). The sign-out block goes
  (§17.1).
- "A résumé is the file its sender chose. Steeple does not open or check it." is removed.
  §7 asked that the screen say the file came from the applicant; the button under the
  applicant's name that carries the file's own name says so, and three of four baseline
  reviews read the sentence as a warning about something unnamed.
- "Reply by email" and its panel are removed: all four baseline reviews expected the
  button to open an email and got a panel instead. The applicant's address is already on
  the application; it gains a "Copy" text button beside it. (Whether the address should
  also be a real mail link is an owner question: his 21 November words were about test
  presses opening drafts, and the product rule against `mailto:` was drawn from them.)
  Since §17.10 it is: `mailto:{address}?subject=Your application for {Role title} at
  {Organization}`, "Copy" beside it. Since §17.13 the address is plain text with "Copy"
  beside it, and that `mailto:` is the pill "Reply by email" after "Open {file}" under the
  note. The application pane is the posting pages' column (36rem), no wider than the role's
  head.
- Since §17.10 the role's actions are the pills "See the role" and "Edit the role", then
  "Close the role" as a quiet text button (on a phone under the pills). The list, on a
  phone and at the top of the desktop's left column, begins with "Back to roles", which
  does what the wordmark does. Since §17.11 it reads "Back to all roles"; since §17.13
  "Browse roles".
- The résumé viewer shows one toolbar: the PDF is framed with the browser's own toolbar
  hidden where the browser allows it (`#toolbar=0`), under the site's file name,
  "Download" and "Close". Since §17.11 that is the desktop's alone: on a phone (`isPhone()`)
  the press opens a new tab at once and points it at the file's blob address when the fetch
  answers, so the browser's own viewer shows it; a failed fetch closes the tab and says so
  under the button. A Word file is a download on both.
- Since §17.11 the application an emailed link points to is marked by a current row's bar at
  its left, with no ground and no word; it is still scrolled into view. Since §17.13 the bar
  is drawn only when the role has more than one application, and the application's name
  takes the focus (no ring) with one or several. *Superseded by §17.15 (phase 19g-P): the
  applications are rows and the linked one is shown alone, so there is no bar; its name
  still takes the focus.*
- The searchable lists: "Use “{typed}”" is offered only when nothing matches, and on a
  phone an open list leaves its question's label on screen.
- Since §17.12: closing or reopening a role says so once, in the role's status line, which
  takes the focus ("The role is closed and off the board." and "The role is back on the
  board." are gone); a closed role with no applications says only "No one applied while
  this role was listed.", the status line dropping "No applications yet." (Since §17.13 its
  row in the list says "Closed. No applications.", and an expired or taken-down role's row
  the same way.) A role this
  account did not post, such as an emailed link followed on another account, is "Not on
  this account", "You’re signed in as {email}. Sign in with the account that posted this
  role." and "Sign out", in place of "Role not found" (on a phone it has the pane to
  itself, under "Roles you posted" as its way back); signing in with the right account
  lands on the link's application. A long organization name in the back link is one line,
  cut with "…". Closing a role while its applications are read lists them when the read
  answers; a slow "Save changes" leaves the person in whatever edit they have since opened.

### 17.7 Not changed, and why

- Five steps, not fewer: Jeremy asked for steps on 22 November because one long page was
  the problem, and each step fits a phone screen.
- Town and state stay two inputs: one box would lean on the place search, which
  production runs on a third-party geocoder that can fail.
- The filter panel's Tradition stays a native select: it is one optional filter with a
  short list.
- Email notifications keep their structure; their words are in the copy deck.
- No confirmation email to the applicant (one baseline review asked): the sent screen and
  "Roles you applied for" are the record, and a third email type is a later call.
- The statement-of-faith tick stays on by default (owner ruling); three baseline reviews
  would rather choose it. The link beside it is what makes it a deliberate answer.
- The apply form does not ask the seeker to tick agreement with the employer's statement,
  and the application does not show one: the role states the requirement, with the
  statement when the employer linked it.

### 17.8 Integrations and data, to be proven

Each is checked against a production-shaped stack, and in production as far as can be
done without Jeremy's own Google and Apple accounts; the record goes in
`docs/runbooks/mvp-release.md`.

- Sign-in: Google and Apple client ids, origin and return address, Turnstile; a new
  account, a returning account, sign-out, delete account.
- Posting: import from a real listing's link, publish, edit, close, reopen; the operator
  email; the role's server-rendered page and `sitemap.xml`.
- Applying: the upload to the private store, the employer's email with its link, the
  résumé opened by the employer, "Roles you applied for".
- Data: the production database is the shared Postgres; migrations applied; nothing a
  person typed is lost by a reload, a sign-in, a failed request or a second tab.

### 17.8a Defects the audits proved, and what was decided

`audit-correctness.md` (17 defects, each with a probe in
`src/Steeple.Jobs.Web/runs/review-probes/`; a defect is fixed when its probe group is
green) and `audit-integrations.md`. Numbers are the correctness audit's.

Seeker's story (phase 17):
- 1: an unsent application belongs to the person who wrote it. The kept note is stamped
  with the account's id; a different person, or sign-out, drops the note, the reply
  address and the chosen file.
- 4: "Back to the role" then "Apply" keeps the note and the file.
- 9: a résumé upload is given five minutes, not thirty seconds, and Send reads "Sending".
- 11: after an answer that never arrived, the page reads the person's applications again
  before it says anything: if the application is there it shows "Application sent".
- 14: when the account's name is empty or is the part of its email address before the
  `@`, the form asks "Your name" and sends it (`name`, new on the wire).
- 16: "Application sent" takes the focus and is announced.

Employer's story (phase 18):
- 2: a session that cannot be renewed does not delete a role being written or edited.
  Drafts are stamped with the account's id and survive until a different person signs in.
  Choosing "Sign out" with a role half written asks first.
- 3: a reload while editing a posted role keeps the unsaved changes.
- 5: gone with the Start step; "Fill in from a link" asks before it replaces answers, and
  a link that cannot be read leaves them alone.
- 6: a publish whose answer was lost is looked for under the person's roles before the
  page says anything. A changed role is sent under the old key only while that attempt
  may still be in flight (no answer, and the read did not find it); the role made is then
  brought up to the changed one. After a refusal a changed role gets a new key.
- 7: an edit starts from the role as the server has it now, not from this tab's copy.
- 8: nothing typed or pasted is cut. A text longer than its limit is kept whole and the
  step says by how much it is over.
- 10: an expired role can be edited; a new closing date in the future lists it again.
- 12: §17.6, and the list of applications is read again on every visit. The re-read
  must not swap the screen for "Loading" or lose focus, and one failed read must not
  replace a good list.
- 13: the organization's website is shown to seekers, on the role and on the
  server-rendered page, as a link that reads as its host.
- 15: saving an edit sends back unchanged every field the form does not show.

API (phase 15, second pass): 10 and 13 on the server, 14's `name`, 17 (done), the copy
deck's server sentences, and import answering "could not be read" for a page that gave
only a title.

Owner's, outside the code: Resend's DNS records for `jeremyvun.com`; Google's consent
screen out of "Testing" and named Steeple; the domain registered with Apple's email
relay; `JOBS_OPERATOR_EMAIL`; Cloudflare's "Respect Existing Headers" for `/app.js` and
`/app.css`; offsite backups of the shared Postgres. To go with the deploy, in the infra
repo: the edge proxy trusting Cloudflare's addresses so rate limits count visitors.

### 17.9 Rounds

| Round | Date | Seek phone | Seek desktop | Post phone | Post desktop |
|---|---|---|---|---|---|
| 0, as deployed | 9 Dec | Opus 8, Sol 7 | Opus 7, Sol 7 | Opus 6, Sol 7 | Opus 7, Sol 6 |
| 1, after phases 15 to 18 | 9 Dec | Opus 8, Sol 7 | Opus 8, Sol 7 | Opus 6, Sol 7 | Opus 8, Sol 7 |
| 2, after phases 19a and 19b | 10 Dec | Opus 8, Sol 8 | Opus 8, Sol 8 | Opus 8, Sol 7 | Opus 8, Sol 7 |
| 3, after phases 19c and 19d | 10 Dec | Opus 8, Sol 8 | Opus 8, Sol 8 | Opus 8, Sol 8 | Opus 8, Sol 8 |
| 4, after phase 19e | 10 Dec | Opus 8, Sol 8 | Opus 8, Sol 8 | Opus 8, Sol 8 | Opus 8, Sol 8 |

Overall scores. Each round's reviews, sheets and findings are in `src/Steeple.Jobs.Web/runs/council/round-N/` (not committed); round 0's findings are summarised in §17.1 to §17.7 where each change cites them.

Round 1: Effort rose to 8 or 9 in seven of eight reviews; Trust (5 to 7) holds every
Overall down. Post phone's 6 rests on a stale count the walk itself caused (findings,
"What the instrument got wrong"). What round 1 changes is §17.10.

### 17.10 What round 1 changes (phase 19b)

From `runs/council/round-1/findings.md`; numbers in brackets are its findings. Words not
given here are in `copy-deck.md` §0 under "Round 1". These override §17.1 to §17.6 where
they differ. Phase 19a's ten items (build plan) stand beside them.

The statement of faith [1]:
- The tick and its link move from Pay and dates to the end of The role, after "The role is
  remote". Three of four employer reviews did not expect a hiring requirement under pay.
  An import now stops at The role, for the reason it stopped at Pay and dates.
- The tick's label names the organization, so it cannot be read as Steeple's two
  sentences. It stays on by default (owner ruling). The link stays optional and stays in
  view while the tick is on: it is what lets a seeker read what they are asked to agree
  with, and a hidden box would be filled in less often.
- Review and the role page are unchanged from 19a: "Applicants must agree", then "Read
  it" when there is a link.

Where applications go [2]:
- Review says it, as its last line above Publish; Published says the same sentence. The
  sentence says an email tells you someone applied, not that the application is emailed.
- No second address is asked for: the email only links to the signed-in account's page.

Replying [4]:
- Under "Roles you posted" the applicant's address is a link that opens an email to them
  (`mailto:`, with a subject naming the role), and "Copy" stays beside it. This lifts the
  product rule of §9 item 8 for this one link. Jeremy's ruling of 21 November was that no
  instrument may open his mail app; the rule against the links themselves was drawn from
  it by the build. Eight of eight employer reviews over two rounds expected the address
  to open an email. The suites still block every `mailto:` navigation and never press
  this link; they check its `href`. Jeremy can veto it: the link goes back to plain text.

Posting, smaller things:
- "Fill in from a link" says what the link is to, sits above the step's heading, and the
  box it opens has a label [3].
- Review always ends with the organization (its name, kind and tradition, then About and
  the website when given) and "Edit the organization" [11]. *Superseded by §17.16: headed
  "Organization", with "Edit".*
- The dollar sign stays in the pay boxes once a number is typed [7].
- On desktop the sign-in step of posting shows the five steps in the left column, none
  current, as the steps show them after sign-in [16].
- The searchable lists (kind of organization, tradition, kind of role) carry the same
  chevron as the state select, so they read as lists before they open [15].
- "Close the role" stands apart from "See the role" and "Edit the role", as a quiet text
  button after them [17].
- The phone's sign-in and Published screens are one colour to the foot of the screen [7].

Applying and the role page:
- The foot of the apply form keeps its sentence; the text button under it says it changes
  the address for this application only [6]. An address never breaks at a hyphen: it
  stays on one line where it fits and breaks anywhere where it cannot [7].
- A role applied for keeps its pay where it was. "Applied" leads the row's second line,
  and the row is the height of its neighbours [7]. This replaces §17.3's "the pay moves
  to the line below".
- "Posted {date}" is a fact beside "Closes", in the app and in the server-rendered page,
  and leaves the foot of the role [14].
- A town and its state never part at a line break [7].
- On desktop the role's text column is at least 540 px wide at 1440; the map gives up the
  width and the list column does not move [8].
- Nothing shows between the pinned head of a role and its rule [7].
- As built (phase 19b-S): the panel is the window less the list and 290 px of map, between
  400 and 660 px. Its text column is 449 px at 1280, 549 at 1440 and 603 at 1920. The
  browse pill is not drawn beside an open role on desktop, where the narrow map would
  break it over two lines. A role's phone back link on the server page names the board
  the app shows cold: "Virginia, DC and Maryland" for a remote role or one in those
  states, else "United States".

Around both stories:
- "Roles you applied for" and "Roles you posted" begin with a back link to the board as
  it was left, on a phone and in the desktop's left column [9]. The map's browse pill is
  not drawn on those screens or while posting.
- The account menu: "Delete account" is in the menu's own quiet colour, below a rule that
  parts it from "Sign out". The menu draws over the map's controls with none showing [7].
- Filters: the two teaching roles and the denominational employer are renamed [10];
  "Clear filters" is not drawn when no filter is set.

Not changed: the note and the résumé are both required and nothing on the apply form is
optional, so nothing is marked [13]; no email copy, status or withdrawal for applicants
(§17.7); the résumé viewer's page size on a phone is the browser's.

### 17.11 What round 2 and the owner's rulings of 10 December change (phase 19c)

Round 2 (`runs/council/round-2/findings.md`): every Overall is 7 or 8. The statement of
faith was again the first ask in seven of eight reviews, from both sides. Jeremy's rulings
of 10 December (`docs/JOB_BOARD_DESIGN.md`, "Rulings during the polish round") settle it,
and add an email. Words are in `copy-deck.md` §0 "Round 2". This section overrides
§17.3 to §17.6 and §17.10 where they differ.

**One statement of faith.** The site has one, Steeple's: the sentences an organization
confirms on the Organization step. "Statement of faith" means that text everywhere, which
reverses §17.5's rule that the words were never used for it. The employer's own statement
and its link (`statementOfFaithUrl`, §17.5, phase 15) are removed whole: the column, the
wire field, the form's box, the role page's link, the import's reading of it, the seed
links. It was never deployed, so migrations 030 and 031 are deleted, not reversed.
- The text has one home on each side, `JobStatement` in the API beside `CurrentVersion`
  and `STATEMENT` in `data/questions.js`, and a test fails when they differ. Jeremy will
  change the wording later; that is a new version, which organizations confirm again as
  they do today.
- Organization step: the statement under a label that names it, then the organization's
  tick.
- The role step: the tick that asks applicants to agree, on by default (owner ruling, 22
  November). The link box under it is gone; in its place is the same control that opens
  the statement, because a returning poster skips the Organization step and a first one
  is two screens past it.
- The role page and Review: the fact "Statement of faith" with a control that opens the
  statement in place under the row. It is a native `<details>`, so the server-rendered
  page and the app print the same thing and it opens without script. Markup, both sides:
  `<dd>{value} <details class="js-statement"><summary><span
  class="js-statement__show">{label}</span><span class="js-statement__hide">{label while
  open}</span></summary><blockquote class="js-quote">{text}</blockquote></details></dd>`;
  the style sheet shows one span or the other.
- The apply form, for a role that asks: the statement in full, then one required tick by
  which the applicant agrees. It is kept with the note if they leave and return. *Superseded
  by §17.17 (phase 19i-S): no tick; "Agree and send application" agrees and sends in one
  press, and nothing about agreeing is kept.* Sending
  carries `statementVersion`. The API refuses an application to such a role without it
  (`422 affirmation_required`) or with another version (`400 invalid_statement`), the
  codes posting already uses, and stores the version on the application
  (`job_applications."StatementVersion"`, null for a role that does not ask; migration
  030). The employer's view of an application does not show it: every application to
  that role has it.

**A confirmation email to the applicant** (owner ruling). Written in the same transaction
as the application, like the employer's. It goes to the account's address, which the
sign-in provider vouches for, not to the reply address the applicant typed; no email when
the account has none. It names the role, the organization and the date, and links to the
role on Steeple, where "You applied on…" shows what was sent. It never carries the note,
the reply address or the résumé. §17.7's "No confirmation email" is withdrawn.

**After applying.** "Application sent" also shows what was sent, the note and the file's
name, in the box the role page uses for "You applied on…".

**The seeker's side, smaller things** (round 2):
- A role applied for: "Applied" sits at the right of the row's second line, under the
  pay, and the employer line wraps instead of ending in "…".
- Desktop: the role's head stays pinned for every role. For one applied for, the head
  holds the line "You applied on {date}" where Apply was, and the box with the note and
  file is the first thing in the text that scrolls.
- Phone: the facts come directly under the employer line. The box that names the town
  and offers the map leaves the head; "Show on the map" becomes a quiet button beside
  "Share", under the facts.

**The employer's side, smaller things** (round 2):
- The link button says both which link and what it does.
- "Seekers" is not a word the employer is shown.
- Published does not print the role's address; "Copy link" is the affordance.
- The application an emailed link points to is marked as the site marks a current row,
  with the bar at its left, not a pink ground. *Superseded by §17.15 (phase 19g-P): it is
  shown alone.*
- Review: text does not show cut in half above the pinned Publish bar; the short fade the
  role's head uses.
- Phone: a résumé opens in the browser's own viewer, in a new tab, where it can be
  zoomed; the in-page viewer is the desktop's. A framed PDF on a phone is small, and
  iOS shows only its first page.
- The back link on the two account lists says where it goes.

Not taken from round 2: more addresses for the application email (the email links to the
signed-in account's page, which another address cannot open; sharing a role with a
colleague is a later feature); withdrawing or correcting an application; a "seen" state;
hours a week as a question; nearby areas under a short list; not pre-ticking the
applicant tick (owner ruling).

### 17.12 What the audits and the playtests change (phase 19d)

From `audit-usability.md` (numbers as "U3"), `playtest-findings.md` ("P2") and
`audit-correctness-2.md` ("C1", added when it reports). Built after phase 19c, in the same
two web parcels.

Both sides:
- Keyboard and screen reader. A skip link and a `<main>`; "Sign in" and "Post a role" come
  before the list in the Tab order, as they do on screen [U3]. Whatever is covered is
  inert: the page behind Filters, the map and its controls behind the posting form and
  the account screens [U4, U5, P7]. After a screen changes, the focus goes to its heading
  or its first field, and after sign-in on the way to applying it goes to the note
  [U6]. Each screen has its own page title, the five steps included [U15].
- Field borders and placeholders meet 3:1 and 4.5:1, through the tokens [U10, U22].
- No "Sign in" in the header above a screen that is itself the sign-in panel [U18].

The seeker's side:
- A phone's map: pressing a pin shows that pin's roles in a sheet at the foot of the map.
  The map does not move. Today the press changes the place and shows nothing [P2].
  *§17.13 (phase 19e-S): only a press draws it, never a place chosen in the Where box; it
  shows whole rows up to two fifths of the map's height and scrolls its own list beyond.
  The mark pressed is kept in the history entry, so Back to it shows the sheet again.*
- The Where box is announced as the searchable list it is, with its highlighted option,
  as the posting form's lists are [U9]. A suggestion's count is the count under the
  filters that are on, and a suggestion with none is not offered [P3].
- A résumé is checked when it is chosen: over 5 MB, or not a PDF or Word file by its
  first bytes, it is refused there, with the sentence the API would give, and is not kept
  as the chosen file [U8, P6].
- A role that has closed stays pressable under "Roles you applied for" and shows what was
  sent, under a line that says the role is closed [U24, P11].
- The pay fact does not repeat its figures in a second line [U20]. The line under the
  figures is what the employer's sentence adds to them: its words after the figures it
  opens with, capitalised and unquoted ("$52,000 to $60,000, depending on experience"
  gives "Depending on experience"). A sentence with figures further in, or one that does
  not open with a figure, is printed whole. The rule is written twice and tested on both
  sides: `RoleText.PayQualifier` and `payQualifier` in `vocab.js`.

The employer's side:
- A failed Publish, or a failed save of an edit, says so inside the pinned bar, where it
  can be seen, and the sentence takes the focus [U1].
- The searchable lists scroll their own list, never the page, and never lose what is
  typed [U2]; Tab from an open list goes to the next field [U13].
- The pinned Next bar on a phone hides only while the keyboard is up (the visual
  viewport is shorter than the layout's), not whenever a box has the focus [P4].
- The organization's website is checked on its own step, not at Publish [U7, P5].
- Pay takes cents and thousands on a phone's keyboard (`inputmode="decimal"`, commas
  accepted) [U11].
- Employment pills answer the arrow keys, as radios do [U12]; the desktop's step list is
  a list with its current step marked [U14]; `/post?edit=` signed out on a phone has its
  heading [U16].
- Kind of organization is filled in from the name as the role's kind is from its title
  ("… Church", "… Christian School", "… Seminary"), shown as that field's value and open
  to change; State starts as the last role's, or else the board's place when that is one
  state [U17]. Posting falls from 17 presses to 13.
- Closing or reopening a role says so once [U19].
- A long organization name in a back link is one line, cut with "…" [U23].

From the second correctness audit (ten defects, each with a probe in
`runs/review-probes-2/`; a defect is fixed when its probe is green and the probe has moved
into a suite):
- C1, data loss: finishing a role begun earlier must not put back the organization's old
  website and About over a later correction. The role being written holds only what the
  person changed about the organization in this draft; the rest is read when it is sent.
- C2: after a publish whose answer and re-read were both lost, a corrected organization
  name is sent, not dropped, and the page does not say "Published" for a role still under
  the old name.
- C3: a name typed on the apply form is kept with the note through a reload. It is the
  person's own answer on this form, stamped and dropped as the note is.
- C4: when an application's answer and the re-read both fail, the page does not say it
  was not sent. It says it could not reach Steeple, and a second Send that the API answers
  "already applied" shows "Application sent".
- C5: the owner's own role page counts its applications from what "Roles you posted"
  reads, never "No applications yet" beside one.
- C6: closing a role while its applications load does not leave "Loading applications".
- C7: a slow "Save changes" that answers after the person has opened another role's edit
  does not pull them out of it.
- C8 is U8. C9: reloading "Published" shows Published again, not an empty new role.
- C10: an emailed link followed on an account that does not own the role says so, with
  the address signed in, instead of an empty "Roles you posted".
- Its suspicions to prove or dismiss: a replayed publish of a role since closed shown as
  "Published"; closing dates judged by the browser's day where the API judges by New
  York's.

Not taken: a mark in place of the sentence about remote roles on the desktop map (a
round 0 reviewer singled the sentence out as a help) [U21]; keeping a half-written note
after the tab is closed (it would put the note in storage that outlives the session)
[P8]; dropping a first description line that repeats the title [P9]; a Remote filter
chip (the Where box already offers "Remote roles") [P3]. The emailed link going to the
venue site's dev server [P1] is the local setup: production's `EMAIL_WEB_BASE_URL` is
the address the job board is served at.

### 17.13 What round 3 changes (phase 19e)

Round 3 (all eight Overall scores 8; findings in `runs/council/round-3/findings.md`). Words
in `copy-deck.md` §0 "Round 3". Two web parcels, as before; the server-rendered role page
follows the seeker's parcel.

Both sides:
- Whose statement it is. The control that opens the statement reads "Read the statement"
  and "Hide the statement" wherever it is drawn, and the opened statement ends with one
  line in the small face: "Every organization on Steeple agrees with this statement." On
  the apply form the label above the quotation names who asks: "Statement of faith
  required by {Organization}". The Organization step keeps "Steeple’s statement of faith"
  and the role step's tick keeps its words: there the person agreeing is the organization.
- The control that leaves an account screen or "Application sent" for the public list reads
  "Browse roles". It goes where it went: the list as last filtered.
- Desktop proportions. The list column is `clamp(360px, 30vw, 460px)` (432 px at 1440, was
  545). An open role keeps its 400 to 660 px text column and the map takes the rest, so at
  1440 the map beside a role is about 350 px, not 290. Posting's step list sits in the same
  narrower column.
- Focus put on a heading or a count by the page, for a screen reader, draws no ring; a
  control keeps its ring.

The seeker's side:
- A phone's map shows no sheet until a pin is pressed. The sheet never cuts a row in half:
  it shows whole rows up to about two fifths of the map's height and scrolls its own list
  beyond that.
- Text passing under the pinned head of a role and under Filters' pinned foot fades out
  over a row's height, so a row is never sliced.

The employer's side:
- Published ends with "See the role" and "Roles you posted", which opens the new role there,
  where its applications will be. "Post another role" goes; the header's "Post a role" pill
  is drawn on Published as on every screen that is not the form.
- An application: the applicant's address is plain text with "Copy" beside it, and the
  buttons under the note are "Open {file}" and "Reply by email" (the `mailto:` the address
  was, with its subject). No instrument presses it.
- The bar at the left of the application an emailed link points to is drawn only when the
  role has more than one application.
- Review: one rule between blocks; each block's Edit link in the same place; Tradition
  printed once, in the facts; an application is no wider than the role's head.
- The link button: "Posted elsewhere? Fill in this form from a link", its box "Link to where
  this role is posted".
- Escape in a searchable list puts back the answer it had; it never keeps half-typed text.
- A closed role with no applications says "Closed. No applications." in its row.

Not taken, and why: leaving the applicant tick off (the owner's ruling of 22 November
stands until he changes it); Send disabled until the tick, and marks on required fields
(the site never disables a button, and says what is missing when it is pressed); the
website and About asked for in the open on the Organization step (fewer inputs, the
owner's brief; put to him with the reviewers' words); statuses for applications, a second
address for the emails, withdrawing an application, alerts for new roles, hours a week and
a start date (features, listed for the owner).

### 17.14 What round 4 changes (phase 19f), and where the rounds stop

Round 4: all eight Overall scores are 8 again (findings in
`runs/council/round-4/findings.md`). Nothing a reviewer names as broken is left; what every
review now asks for is a decision or a feature that is the owner's (the list is in the
findings and was put to him). The rounds stop here until he rules. Three small things are
taken first:

- The statement of faith says one thing in both places. Round 3's wording made the role
  page say "Every organization on Steeple agrees…" and the apply form say "required by
  {Organization}", and all four seeker reviews read that as a contradiction. Under the
  quotation, wherever a role's statement is drawn (role page, server-rendered page, Review,
  the role step, the apply form), the one line is: "Steeple’s statement of faith. Every
  organization on Steeple agrees with it, and {Organization} asks applicants to agree too."
  The apply form's label above the quotation is "Statement of faith".
- The closing date is a choice, so that leaving it out is something the person did. Pay and
  dates shows "Applications close" with two pills, "Open until filled" (chosen at first)
  and "On a date"; the date box is drawn only under "On a date". Three of four employer
  reviews, two rounds running, did not know what an empty date box meant. Nothing on the
  wire changes: the first is `noClosingDate`, the second `closingDate`.
- The fade under a role's pinned head goes back to 18 px. At a row's height (phase 19e) both
  desktop reviewers read it as half-visible text; at 18 px one of four had read it as a cut
  row. Filters' foot keeps the longer fade.
- A row the page scrolls to (by the keyboard, or by a press from a script) stops clear of
  the pinned area heading, never under it.

### 17.15 What the owner's rulings after round 4 change (phase 19g)

Owner rulings of 10 December 2026, verbatim in `docs/JOB_BOARD_DESIGN.md` ("Rulings after
round 4"). They replace §2's "Not in this build" row for application status and withdrawal,
§17.5's "Hours … is no longer asked", §17.10's ticked-by-default tick, and `jobs.md`'s
"Once … cannot be edited, withdrawn". Final words are in copy deck §0, "Round 5"; the words
below are the meaning, not the copy.

**Schema** (`db/changelog/031-jobs-hours-and-application-state.sql`, new changeset; EF by hand):
`jobs."HoursPerWeek"` smallint null; `job_applications."Status"` int not null default 0
(0 new, 1 contacted, 2 not a fit), `"OpenedAtUtc"` timestamptz null, `"UpdatedAtUtc"`
timestamptz null.

**Hours a week.**
- Wire: `hoursPerWeek`, an integer 1 to 80 or null, directly after `hoursNote` in
  `JobSummary`, `JobDetail`, `MyJob` and the role a request carries, and directly after
  `employment` in what import returns (import has no `hoursNote`; corrected in the build).
  Stored as nothing for a full-time role: the API drops it (the hours note is not dropped, as
  this line first said). `hoursNote` stays for imported and older roles and is shown as it is
  today.
- Import reads a plain figure ("20 hours a week", "25 hrs/week", "20 hours per week") into
  `hoursPerWeek`; a range or anything unclear is not read, and stays in the summary only.
- Posting, The role step: when the employment chosen is anything but Full-time, one number
  box, "Hours a week", optional, directly under the employment pills. No box for Full-time.
- Reading: the employment fact gains the figure, "Part-time, 20 hours a week", on the role
  page, on Review, and in the server-rendered role document (`RoleText`/`RoleDocumentRenderer`
  and the `vocab.js` mirror, one rule in both). When a role has both a figure and an hours
  note that only repeats the figure, the note is not printed a second time.

**The tick on posting** ("Applicants must agree with the statement of faith") starts
unticked for a new role. A role being edited and an imported draft keep what they hold.

**Website and About** are two visible boxes on the Organization step, marked optional in the
form's existing way, after Tradition. The link that used to reveal them is removed, and so
are Review's "Add a website and a few lines about {org}" / "Add a few lines about {org}"
links' reveal step (the links stay and land on the visible box). The role page already
prints both when given.

**Changing an application.** `PUT /api/v1/me/job-applications/{id}`, its sender only,
`multipart/form-data` with the same parts and rules as applying, except: `resume` is
optional (absent keeps the stored file; present replaces it and the old file is deleted
after the save), and `statementVersion` and `turnstileToken` are not read. Rate policy
`jobs-apply`. It sets `UpdatedAtUtc`, clears `OpenedAtUtc` (the employer has not read the new
words) and leaves `Status` alone. `200` with the `MyJobApplication`. No email and no
notification. Allowed whatever the role's status. Anyone else: `404 not_found`.

**Withdrawing.** `DELETE /api/v1/me/job-applications/{id}`, its sender only, rate policy
`jobs-apply`, `204`. The application, its file, and its notification and outbox rows are
removed exactly as account deletion removes them (`JobApplicationRemoval`). In the same
transaction the role's owner is sent one notification (`jobApplicationWithdrawn`) and one
plain-text email built the way `jobApplicationReceived`'s is: who withdrew and from which
role, linking to `/posted/{jobId}/applications`. Never the note, the reply address or the
résumé. After it the person may apply again: "once" now means one application at a time,
and `409 already_applied` is still the answer while one exists.

**Opened, and the employer's mark.** `PATCH /api/v1/me/jobs/{id}/applications/{applicationId}`,
the role's owner only, rate policy `manage`, body `{ "opened": true }` and/or
`{ "status": "new" | "contacted" | "notAFit" }` (`jobApplicationStatuses`, a new vocabulary
with the usual mirrors). `opened: true` sets `OpenedAtUtc` if it is null and never moves it
back; setting a status also marks it opened. `200` with the `ReceivedJobApplication`.
- `ReceivedJobApplication` gains, after `resume`: `status`, `openedAtUtc`, `updatedAtUtc`.
- `MyJobApplication` gains, after `resume`: `openedAtUtc`, `updatedAtUtc`; and, after
  `appliedAtUtc`, `applicantName` (added in the build: "Change" fills the name as sent, which
  the wire did not carry). It never carries `status`: the mark is the employer's own note, and an applicant is never told "not a fit"
  by a press the employer made for themselves.
- Analytics (server): `job_application_changed`, `job_application_withdrawn`,
  `job_application_status_set` (`status`), added to the taxonomy.

**What the applicant sees.** On a role they applied for (the "You applied on {day}" block,
§17.4) and in "Roles you applied for": one status line, "Sent" until the employer opens it,
then "Opened by {Organization} on {day}"; after a change, "Changed on {day}" and back to
not opened. Two actions under what they sent: "Change" reopens the apply form in place,
filled with the note, the reply address and the name as sent, the stored résumé named with
a way to choose another, and one button that saves; "Withdraw" asks once, in place, saying
the employer will no longer have the note or résumé, then returns the role page to its
Apply state. Neither is a dialog over the page. A half-made change survives a reload the
way a half-written application does. *Superseded in its words by copy deck §0 Round 5 (phase 19g-S): the
line is "Not opened yet", "Opened {day}" (on the role page "Opened by {Organization} on {day}",
ruled in 10 December 2026) and "Updated {day}, not opened yet" (*superseded by §17.16, phase
19h-S: a change keeps the opening*); the actions are
"Edit" and "Withdraw". As built, "Application sent" also offers Edit and Withdraw under what
was sent, without the line (it would only repeat the heading), and the rows of "Roles you
applied for" carry the line but no actions: a row opens the role, where both are.* *Superseded
in its words by §17.17 (phase 19i-S): after a change the lines are "Changes sent {day}, not
opened yet", under the opening when there was one, one fact to a line; the edit's button is
"Send changes" and its line "Your changes were sent."*

**What the employer sees.** On an application: three pills, New, Contacted, Not a fit, one
chosen, saved on press with no Save button; the press cannot fail silently (a refused save
puts the pill back and says so). Showing an application on screen marks it opened (one
`PATCH`, once). In the list of a role's applications: an unopened one is set apart the way
the inbox sets apart unread mail (weight, not a badge), each row carries its mark when it
is not New (*superseded by §17.16: "New" too*), "Changed on {day}" when the applicant changed it, and Not a fit sinks below the
rest. A link to an application that is gone (withdrawn, or removed with its account) lands
on the role's applications with one plain line saying it is no longer there.

**Faults fixed in the same phase** (each was listed as known in the round-4 report):
- C2 (§17.12): a lost publish followed by a corrected organization name ends with one role
  under the corrected name, none closed under the old. `PATCH /jobs/{id}` accepts
  `organization` and applies it to the role's own organization record; the web patches the
  role it finds instead of closing it and posting a second. As built (`jobs.md`, "Changing the
  employer's name"): when the owner already posts under the new name the role moves to that
  employer (with `statementVersion` if it has not confirmed) and the emptied one is deleted;
  otherwise the role's own employer is renamed when no other role is posted under it, and the
  rename is refused when one is. The slug keeps the old spelling.
- Phone: the filter chips are no longer cut under Filters' pinned head at the top.
- 1024 wide: the count line does not break as "38 in / the United States".
- Phone: a row reached with the arrow keys in the Where box is never hidden under its
  pinned head.
- The `rolepage` phone scroll check passes every run, by fixing what races, not by a retry.
- The suites remove the roles and applications they make.

Not taken, with the reason: email alerts (frozen 4 October); search by distance (one
reviewer, and the Where box and map already narrow by place); a "saved" mark while writing
(the form already keeps every keystroke; a mark would be a sentence explaining that).
*Superseded by §17.16: "Draft saved" is taken.*

### 17.16 What round 5 changes (phase 19h)

Round 5 (`runs/council/round-5/findings.md`): every Overall 8 but one 7; the objections are
now faults in the screens phase 19g added. All are taken. Final words are in copy deck §0,
"Round 6".

**An edit no longer wipes "Opened".** A change stops clearing `OpenedAtUtc`. An application
is *unopened* when `openedAtUtc` is null or earlier than `updatedAtUtc`; the employer's
`PATCH {opened:true}` sets `OpenedAtUtc` to now whenever the application is unopened in that
sense (so it only ever moves forward). No new field. The applicant's line, in order of
state: "Not opened yet"; "Opened by {Organization} on {day}"; changed and never opened,
"Updated {day}, not opened yet"; changed after an opening, the opening kept and the update
said to be unread, "Opened by {Organization} on {day}. Updated {day}, not opened since."
(*superseded by §17.17: "Changes sent {day}, not opened yet" on its own line, and so for a
change never opened*);
changed and opened again, "Opened by {Organization} on {day}" with the later day. Rows in
"Roles you applied for" carry the short forms. The employer's rows use the same rule for
weight.

**The employer's marks.** The group has a short visible label saying only the employer sees
them (the fear in all four reviews was a rejection email). The chosen pill is filled the way
a chosen employment pill is, so a press is seen to have taken. A row always carries its
mark, "New" included; weight still means unopened.

**The statement-of-faith fact** reads "Applicants must agree" or "Not required of
applicants", on the role page, Review and the printed document (`RoleText` and the
`vocab.js` mirror).

**Facts that say nothing are not rows.** "Closes" and "Tradition" are printed only when
given; "Pay" keeps "Not stated", because its absence is itself what a seeker looks for. A
role with "Open until filled" still prints that. Same rule in the printed document and the
app.

**The dev seed's organizations have a website and a few lines of About** (a new dev-context
changeset; 028 is applied and not edited), so the role page a reviewer or a developer opens
shows what an employer who filled the two boxes gets.

**Review** gives each block a small heading, the step's own name, with "Edit" at its right;
the floating "Edit the …" links go.

**Posting form.** A quiet "Draft saved" in the step chrome once something has been typed and
kept (system status, not an instruction). Pressing Enter on a suggestion in Tradition, or in
any combobox, never scrolls the phone page. "Posted elsewhere? …" is never left half under
the desktop top bar.

**Small.** "Read the statement" and "Hide the statement" look the same. No pin stays in the
chosen colour once its role is closed. Opening the statement on a phone leaves nothing cut
off at the top edge. "Copy link" does not sit where it reads as part of the status line.

Not taken, with the reason, is in the round's findings.

### 17.17 What round 6 changes (phase 19i)

Round 6 (`runs/council/round-6/findings.md`): every Overall 8, Trust 8 in four of eight, and
none of round 5's faults named again. What is taken here is the last of what a build can
answer; the reviewers' first asks are now the owner's rulings of 10 December (one person
receives applications; one statement of faith). Final words are in copy deck §0, "Round 7".

**An edit is sent, not saved.** The edit form's button says that the changes go to the
organization, and the line after it says they were sent. The status under "You applied on
{day}" is two lines when there are two facts: the opening, then the changes and whether they
have been opened. No email is added: the employer's list already sets the application apart
as unopened and marks it "Updated {day}".

**Agreeing and sending are one press.** On a role that asks applicants to agree, the apply
form shows the statement and one button that both agrees and sends; the tick box goes. The
request is unchanged (`statementVersion` is sent on that press). A role that does not ask
keeps "Send application". The edit form never asks again.

**A saved mark says so.** After a mark has been saved in this visit the label beside the
pills says it was saved, and still says only the employer sees it.

**Review is grouped by step**, so that each heading's "Edit" leads to everything under it:
The role (title, organization and place line, employment and hours, the statement-of-faith
fact), Pay and dates (pay, housing, closing), Description, Organization (name, kind,
tradition, website, About). The role page itself is unchanged.

**"Draft saved" on desktop** sits with the form's title ("Post a role"), not under the last
step.

**The link that fills the form from another posting** says what it does in its own words, and
is offered only on the first step of a new role.

**The organization and place line never drops the town.** "Calvary Chapel of Ashburn,
Ashburn, VA": a repeated word reads better than a place that seems lost.

**Phone: Back is at the left of the bar, Next at the right.** Desktop keeps the primary
button first.

**Choosing a résumé does not move the page.**

**"Application sent" offers "Roles you applied for"**, the one place it is wanted. On desktop,
Published does not repeat "Roles you posted", which the left column already shows.

### 17.18 What round 7 changes (phase 19j)

Round 7 (`runs/council/round-7/findings.md`): every Overall 8 for a fifth round, and none of
round 6's faults named again. By the brief's rule the rounds stop. Five faults the reviewers
found are fixed here, all on the seeker's side; what is not taken, and why, is in the
findings. Final words are in copy deck §0, "Round 8".

**The edit form says what the organization will get.** While an applicant edits a sent
application, the sentence above "Send changes" is no longer the one from first applying. It
says that what they send replaces what the organization has, and that Steeple does not email
the organization about it. The facts are unchanged (§17.15): the note, reply address and
résumé replace the stored ones, there is no email and no notification, and the employer's
list shows the application as unopened again. "Use another email for this application" stays
under it.

**"Your changes were sent." is said once.** Where the screen shows the application's status
(the role page), the line "Changes sent {day}, not opened yet" is the answer to the press: it
takes the focus and is what a screen reader hears, and no second sentence is printed under
Edit and Withdraw. Where no status is shown ("Application sent"), the sentence stays, above
the note, not under the buttons.

**A row in "Roles you applied for" is three lines.** The title, with the whole row's width;
the organization and place; one status line holding the latest fact only. The date leaves
the row's right-hand side. The role page keeps every fact, one to a line.

**"Applied" on a board row does not narrow the organization's line.** The line runs to the
mark, not to the width of the pay above it.

**The apply form's button is in view on arrival.** At 1440 × 900, on a role that asks
applicants to agree, "Agree and send application" is wholly inside the window when the form
first shows. The note box starts shorter and grows with what is typed.

### 17.19 What round 8 changes (phase 19k)

Round 8, the seeker's story only (`runs/council/round-8/findings.md`): every Overall 8, round
7's five faults gone, and one finding from all four reviews. Told that "Steeple does not
email them about changes", every reviewer asked whether an edit to an application the
organization had already opened would ever be read. Rounds 6 and 7 answered the same doubt
with words. The fault is the thing: the organization is not told. Final words are in copy
deck §0, "Round 9". This overrules "No email is added" in §17.17 and "No notification and no
email" for a change in §17.15.

**A change to an application the organization has opened is sent to them.** When
`PUT /api/v1/me/job-applications/{id}` succeeds and the employer had opened the version being
replaced (`OpenedAtUtc` is set and is not earlier than the `UpdatedAtUtc` it had before this
change), the role's owner gets one notification, type `jobApplicationChanged`, with an email,
the same way a withdrawal reaches them: who changed which application, never the note, the
reply address or the résumé, with the link to the application. A change to an application
the employer has not opened, or has not opened since the last change, sends nothing: they
will read the latest version when they open it, and they already hold the email that told
them it exists. So there is at most one email for each time the employer opens the
application. The notification names the applicant the way a withdrawal's does, so deleting
the applicant's account removes it.

**The edit form says which of the two will happen.** Above "Send changes": when the employer
has opened the version on screen, the sentence says the changes replace what was sent and
that Steeple emails the organization; otherwise it says the changes replace what was sent and
the organization will see only the latest version. Neither says what Steeple does not do.
The form decides from `openedAtUtc` and `updatedAtUtc` on the application it already holds.

**The status lines are unchanged.** "Changes sent {day}, not opened yet" is now true in the
plain sense of "sent".

**Phone sign-in.** The rule under the terms line and the controls under it are as wide as the
page's other rules.

### 17.20 Type and spacing on the design system's scales (phase 19l)

The owner's words after the deploy are in `docs/JOB_BOARD_DESIGN.md`, "After the deploy":
paddings off, font sizes off and too big. The cause is that `src/Steeple.Jobs.Web/src/styles`
binds `docs/DESIGN_SYSTEM.md` §2 and §5 (colour, radius) but not §3 (type) or §4 (spacing).
This phase binds both, moves every declaration onto them, and makes a raw value fail lint.

**Tokens.** `tokens.css` gains the type scale of DESIGN_SYSTEM §3 (a size and a line height
for each of display 28/34, headline 22/28, title-lg 18/24, title 16/22, body 16/24, body-sm
14/20, button 16/20, caption and label 12/16) and the spacing scale of §4 (4, 8, 12, 16, 20,
24, 32, 40, 48), named after the design system's own token names. One addition, recorded in
the design system's §3 and decision log: serif at title-lg (18/24), for the job board's row
titles and place box.

**No raw values.** Every `font-size` and `line-height` in the site's stylesheets is a type
token. Every `padding`, `margin` and `gap` is a spacing token, `0` or `auto`. Fluid sizes
(`min()`, `clamp()` on a font size) go: text that does not fit wraps or is cut with an
ellipsis. Widths, heights, positions and borders are not spacing and stay as they are, but a
control's height comes from `--touch-target` (44) or the standard 48. A value that truly
cannot be on a scale carries a comment giving the reason on its own line, and the check
counts and prints those.

**The check.** `tools/tokens-check.mjs`, run by `npm run lint`, fails on a font size or line
height that is not a token and on a padding, margin or gap that is not a spacing token.

**Where each size goes.** Serif only at 28, 22 and 18.
- 28/34 serif: the role's title on the role page and on Review, at desktop width. On a phone
  it is 22/28.
- 22/28 serif: a screen's one title (Apply, Sign in to apply, Application sent, Post a role
  and each step's title, Review, Published, Roles you applied for, the organization's name
  over its roles, an applicant's name, a dialog's title) and "About {Organization}".
- 18/24 serif: the place box's value and placeholder, a row's title, a value in the facts
  table, the first paragraph of a description, the statement of faith.
- 16/24 sans: descriptions, notes, every form control's text (never under 16, so a phone does
  not zoom), the empty board's sentence. Buttons are 16/20 at weight 600.
- 14/20 sans: the organization line under a title, pay on a row, status lines, field labels
  (weight 600), small print.
- 12/16: map attribution and nothing a visitor has to read.

**Layout that follows from it.**
- The header bar is 60 tall, so a 44 button has 8 above and below; its right gutter is the
  column gutter.
- The column gutter is 24 on desktop and 16 on a phone.
- The place box is 48 tall.
- The empty board says its sentence in 16/24 sans, soft ink, with the button 16 under it.
- A form: label, 8, control (48 tall, 12 by 16 inside); 24 between fields; 32 between groups.
- A row: 12 above and below, the gutter at its sides, 4 between its lines.

**Kept.** Colours, the two font stacks, radii, the map, every word, every behaviour, and
"a press never moves the map". Nothing is restyled beyond what the scales require; where two
on-scale values are possible the smaller is taken.

**The fold (ruled after 19l-A, 10 December).** On the scales a row is 72 tall and the header
60, so the first screen of the board holds 8 rows at 1440×900, 7 at 390×844 and 5 at
360×740, where behaviour 1 had asked for 10, 9 and 7. The scales win: the rows are not
tightened off them to get the old counts back. `browse-test` holds 8, 7 and 5.

**Carried to 19l-B.** Every screen in the right-hand pane shares one frame: the same left
edge (the pane's gutter) and the same place for its back or close link. The role page and
the apply form differ by 24 across and 4 down today.

**Settled after 19l-B (11 December).** Review has one title, its own; the role's title in the
preview under it stands at the organization's size (22), so two headings never compete. A
tick box's border is the field edge, the same as every other control. Under 860 wide, an
application's date stands under the applicant's name instead of beside it.

### 17.21 What the owner found on the live posting form (phase 19m)

His words are in `docs/JOB_BOARD_DESIGN.md`, "On the live posting form — 10 December 2026".
This section overrules every earlier one where they differ: §5 (a typed town and a chosen
state), §16 and §17.5 (the posting steps' statement, ticks and "Head office town"), §17.4
and §17.17 (the apply form's statement and "Agree and send application"), and
`docs/contracts/jobs.md` "The statement of faith".

**A. A list opens when pressed.** In `ui/combo.js`, a press on a box whose list is closed
opens the list, whether or not the box already has the focus. The fault: after a choice the
box keeps the focus with its list closed, and the list was opened only by a press that
*gave* the box the focus, so no later press opened it until the focus had been elsewhere.
A press on a box whose list is open leaves it open. Every list on the site obeys the same
rule: the four on the posting form, and the Where box on the board (a press on the Where
box with an answer in it opens its suggestions). The test presses with a real pointer:
choose, press the same box, the list is open and shows every entry with the chosen one
among them; choose another; the box holds the new answer.

**B. Steeple has no statement of faith.** Removed everywhere:

- Posting, Organization step: the statement and "Our organization agrees with this
  statement". Nothing takes their place. `statementVersion` leaves the post and edit bodies;
  `affirmation_required` and `invalid_statement` leave the API.
- Posting, The role step: "Applicants must agree with Steeple's statement of faith" and
  "Read the statement". `statementOfFaith` leaves the role on the wire, in and out.
- The role page, the Review step and the server-rendered role document: the "Statement of
  faith" fact. Any board filter or count that read it.
- Applying: the statement and its agreement. The button is **Send application** in every
  state where it read "Agree and send application". The application's stored agreement
  (version and time) leaves the wire and the employer's reading of an application.
- Code: `JobStatement`, `RoleText.StatementOfFaith`, `STATEMENT` and `statementHTML` in
  `data/questions.js`, `statementConfirmed` in `data/account.js`, and whatever else exists
  only for it.
- Schema: one new changeset drops the columns that held it (on roles, organizations and
  applications). Applied changesets and the dev seed are not edited; the seed's values go
  with the columns. The live board holds no roles and no applications, so nothing is lost.
- Words an employer writes in their own description are theirs and are untouched. The
  import from a link keeps reading a page's text as it is; it no longer sets anything from
  the phrase "statement of faith".

- **The legal pages (11 December).** The Terms lose "The statement employers confirm" and
  the Privacy policy its sentence about recording who confirmed it; the Privacy policy gains
  what the form now does (Location's suggestions come from Apple Maps; a role being written
  is kept in the browser for up to 30 days). Words and version move together, so both pages
  and every client are at agreement version **2026-12-11**, and each account is asked to
  agree again at its next post or application.

**C. Location is one box.** On The role step, "Town" and "State" become one box.

- Label **Location**. Placeholder **Street address or town**. It is a list box of the same
  kind and look as the others on the form (`ui/combo.js`'s markup and classes), whose rows
  come from the server as the person types: at 3 characters and more, 250 ms after the last
  keystroke, an answer to an older text never replacing a newer one's.
- A row is one found place: a street address ("21 Church St, Leesburg, VA 20175") or a town
  ("Leesburg, VA"). Choosing a row fills the box with the row's words and the draft with its
  parts.
- The box holds an answer only when it was chosen from the list, or already held one (an
  imported role's or a saved role's "Town, ST" or address). Typing after a choice clears the
  answer until another row is chosen. Continue with text and no answer: **Choose a location
  from the list.** Continue with the box empty: **Enter the location.** Escape puts back the
  answer the box had, as the other lists do.
- When the server has no rows for the text, the list shows the one line **Nothing found for
  “{text}”. Try the street address, or the town and state.** One exception keeps a provider
  outage from blocking a post: with no rows, text that reads as a town, a comma and a state
  (two letters or the state's name, "Leesburg, VA", "Leesburg, Virginia") is taken as that
  town and state on Continue, and the server resolves it as it always has.
- **The wire.** `GET /api/v1/jobs/place-suggestions?q=` — signed-in, rate-limited per
  account, never an open proxy to the metered provider. Answers at most 6 of
  `{ label, addressLine, town, state, postcode, lat, lng }`: United States only, each with a
  town and a two-letter state; `addressLine` and `postcode` are null for a town. Fewer than
  3 characters and a provider outage both answer `[]`. It goes through
  `IGeocodingGateway.AutocompleteAsync` (which must now carry the state; Apple's structured
  address has it). The Development stub answers a small fixed set of real addresses and
  towns in Virginia, DC and Maryland filtered by the text, so tests are repeatable.
- A role's `place` in a post or edit body is `{ town, state, addressLine, postcode, lat,
  lng }`, the last four null for a town. The town is resolved exactly as before (a town the
  board has, else geocoded; `place_not_found` otherwise), so town marks, areas and the Where
  box are unchanged. With an `addressLine`, `lat` and `lng` are required and must lie within
  60 km of that town's centre, else `422 place_not_found` on `place`, whose words are now
  **Couldn’t find that location. Choose one from the list.** The address, postcode and point
  are stored on the role (new nullable columns, same changeset as B or its own).
- **What the public sees.** Rows on the board and the count lines keep "Town, ST". The role
  page, Review and the server-rendered document show the whole address where there is one
  ("21 Church St, Leesburg, VA 20175"), and the selected role's pin stands at the address
  instead of the town's centre. Town marks and their counts do not move. The role's
  structured data for search engines carries `streetAddress` and `postalCode`. A role's
  `place` on the wire out gains `addressLine` and `postcode`; `lat` and `lng` are the
  role's own point when it has one, the town's centre otherwise.
- An employer who wants only the town shown chooses the town's row. There is no setting.

**D. Remote.** The tick **The role is remote** stands above Location. Ticked, the Location
box is not on the form; unticked, it is back with whatever it held. Nothing is renamed and
nothing above the tick moves when it is pressed. "Head office town" is gone: the form sends
`place: null` for a remote role it creates, and an edit of a remote role leaves the stored
place alone. (The API still accepts a place on a remote role; the seed has some.)

**E. Fields.** The draft's `city` and `state` give way to one `location` answer (`label`,
`addressLine`, `town`, `state`, `postcode`, `lat`, `lng`); a draft saved before this change
that holds a `city` and `state` reads as that town. The Review step's fact is "Location".

### 17.22 Every control, by hand (phase 19n)

The suites walk scripted paths with the events a script finds convenient. The faults in
§17.21 were all one press off those paths. So before the next deploy:

- Two testers, each on a stack of their own, use the site as a careless person would, with a
  real pointer and keyboard at 1440×900 and 390×844: the seeker's side (board, map, Where,
  filters, a role, saving, sign-in, applying, changing and withdrawing an application, the
  applied list, the account menu) and the employer's (every posting step, import from a
  link, Review, publishing, roles posted, editing, closing and reopening, an application
  and its résumé, the account menu).
- For every control: press it, press it again, undo it, do it out of order, leave and come
  back (Back, Forward, reload, a second tab), fill it with too little, too much and the
  wrong thing, and do it by keyboard alone. A fault is anything a person would call broken,
  lost, stuck, renamed, jumped or unexplained.
- Each fault is written down with the steps, what happened, what a person would expect and
  a capture. Every one is fixed, and each fix brings a test that presses the way the tester
  did. Then the same two passes are run again on the fixed site and must come back clean.

### 17.23 What the first hands-on pass found, seeker's side (phase 19n)

The tester's report, with steps, captures and replay scripts, is
`src/Steeple.Jobs.Web/runs/qa-seeker/faults.md` (ids S1 to S18). Nothing blocked the story.
Every fault is fixed; where a fix is a choice, it is made here.

- **S1 Filters beside the apply form (desktop).** The list column is on screen beside a role,
  the apply form and "Application sent", so its Filters button works there exactly as on the
  board: the panel opens, a change narrows the list, and the open role or form stays as it
  is. A press outside an open panel never takes the keyboard from the box that was pressed.
- **S2 `/applied?role=` on reload.** The address shows the application it names, listed or
  not, on both sizes, however late the account's applications arrive. It never falls to
  another row. Until they arrive the pane shows nothing selectable.
- **S3 The legal pages.** Privacy and Terms say where "Delete account" is: in the account
  menu, under your initial at the top right (`src/Steeple.Web.v2/public/privacy.html`,
  `terms.html`; check the venue site's own sentence beside it is still true).
- **S4 The confirmation email's link** goes to the application, not the role:
  `/applied?role={slug}`. Signed out, that address asks for sign-in and then shows what was
  sent. The link's words stay.
- **S5 The title** for a "near" place is "Steeple: ministry roles near Alexandria, VA".
- **S6 Back takes off the last thing done.** Closing Filters with a different set than it
  opened with makes one history entry; so does removing a chip under the Where box and
  "Clear filters" on the board. Back restores the set before; Forward puts it back. A place
  and a filter are two entries.
- **S7 A double press opens.** On every button that opens a panel or menu (Filters, Sign in,
  the account menu, the Where box's own button if it has one), the second press of a
  double-click does nothing.
- **S8 The keyboard after a chip goes.** After a chip is removed by keyboard, the focus is on
  the next chip, else the one before, else "Filters". After "Clear filters" in the panel it
  is on the panel's first control; on the board, on "Filters".
- **S9** Nothing under the Where box moves when it opens or closes.
- **S10 Phone map.** When a mark is tapped and its sheet opens, the map pans by the least
  needed for the mark and its name to stand clear above the sheet.
- **S11** "Close" on that sheet puts the Where box back to the place it held before the
  mark was tapped.
- **S12 Signing out with an application half written** asks first, with the same dialog and
  words as posting's unsaved role. (This overrules `web-jobs.md`, which recorded the silent
  drop as intended.)
- **S13 Send always sends what is on the screen.** If the person has already applied for the
  role (from another tab), Send replaces that application with the note, file and reply
  address on screen, as "Send changes" would, and lands on "Application sent" showing them.
- **S14 A grade pressed twice undoes itself.** When pressing a grade is what turned on
  "Christian schools", un-pressing the last grade turns "Christian schools" off again. If
  the person had pressed "Christian schools" themselves, it stays.
- **S15** A 0-byte résumé is refused with **That file is empty. Choose another file.**
- **S16** With Filters open, "Skip to content" cannot be reached; the panel holds the keyboard.
- **S17 Arrival.** The first view of the map shows every mark whole: none under the header,
  none cut by an edge.
- **S18 Headings in a role's text.** In a text that already has a heading by the list rule, a
  short line standing alone as its own paragraph (at most 40 characters, ending in no full
  stop, question mark or comma; a closing colon is allowed) with a paragraph after it is a
  heading too. Texts with no list heading are untouched.
- **Seen once.** While the session is still being restored, `/applied` shows what every other
  screen shows while it waits, not a bare heading. After an empty Send on a phone the page
  is not left scrolled under the header.

Each fix brings a test that presses as the tester did (real pointer, touch and keys). They
live in a new suite, `tools/press-test.mjs`, the home of every hands-on regression from now
on, documented in `tools/HARNESS.md` and run in the gate with the other five.

### 17.24 What the first hands-on pass found, employer's side (phase 19n)

The tester's report is `src/Steeple.Jobs.Web/runs/qa-employer/faults.md` (ids E1 to E22 and
its "Small things"). Nothing blocked the story. Every fault is fixed; the choices are here.
These fixes are built on top of §17.21's (the form's lists, Location and statement change
first).

- **E1 One press, one step.** A press on Next, Back or Publish within 400 ms of a step being
  drawn does nothing, on every size. A double tap moves one step and shows no errors on the
  step it lands on.
- **E2 A saved draft is saved.** The draft is kept in the browser's lasting storage under
  the signed-in person's account id, not in the tab: it is there after the tab is closed,
  in a second tab, and after the browser restarts, for 30 days from its last change. It is
  shown only to the same person signed in, and is removed on publish, on "Sign out" once
  confirmed, and on account deletion. A tab that is not the one being typed in takes up the
  newer draft when it is next shown. It holds what the draft holds today and nothing else:
  no token, no profile.
- **E3 After Published.** Once a role is published, every history entry of that posting
  shows Published for it; Back and Forward never show an empty form or an "Untitled role".
  A new role starts only from "Post a role".
- **E4** An open application always has its own address
  (`/posted/{role}/applications/{application}`), however it was opened; a reload shows it.
- **E5** Choosing "Another organization" empties the location along with the organization's
  own fields.
- **E6 Import can be undone.** "Filled in from {host}." is followed by an **Undo** button
  until the person changes any answer. Undo puts the form back as it was before the fill
  and brings the offer back. Still one import at a time (§17.17).
- **E7** "Your account is deleted" closes only by its own button; a press outside does nothing.
- **E8** A step opened from Review's "Edit" returns with one press: a new role's main button
  there is **Back to review**; a published role's step keeps "Save changes" as its main
  button and "Back to review" as its Back. A step that a refused Publish
  opened is the same: fix the field, one press, Review.
- **E9** Whatever takes the keyboard's focus is scrolled clear of the pinned bar.
- **E10** On a phone a finger on an open list scrolls the page once the list is at its end.
- **E11** After a choice by Enter, typing replaces the choice (its text is selected, as after
  a choice by pointer).
- **E12** A list box that the form gives the focus to (after Next finds it empty or wrong)
  does not open; its error sentence is in view. It opens when the person presses it or types.
- **E13** A role's pane says nothing about how many applications it has until it knows.
- **E14** "Roles you posted", a role's applications, and the list beside Published read
  again each time the screen is shown and each time the tab is shown again.
- **E15, E16** Every dialog and the résumé viewer hold the keyboard until closed: Tab and
  Shift+Tab cycle inside, nothing behind can be reached.
- **E17** Escape closes the paste-a-link box and returns the focus to its offer.
- **E18** "Still needed" items look like what they are: links, in the site's link style.
- **E19 Editing a published role.** "Discard changes" asks first (**Discard your changes?** ·
  **Discard changes** · **Keep editing**; copy deck Round 14). Changes left unsaved are kept, and the role's pane shows
  it: its button reads **Continue editing** in place of "Edit the role" until they are saved
  or discarded.
- **E20 Errors that fit.** A pay of zero or less: **Enter an amount above zero.** A date
  that is half typed or impossible: **Enter a valid date.** (copy deck Round 14; the Reopen
  prompt says the same).
- **E21** A line that starts with a dash is a list item with or without a space after the
  dash, never a heading; a short line above such a list is its heading (with S18's rule,
  §17.23, in the same place in the code).
- **E22** Every step is drawn from its top: the step's title is on screen after Next, Back
  and the browser's Back, on a phone as on desktop.
- **Small things.** Text that matches an entry in any letter case becomes that entry when
  the box is left. After "Close the role" the focus is on "Reopen". The pay period is three
  pills (**a year**, **a month**, **an hour**) like Employment, not a list. Editing a
  published role shows no "Step n of 5". An applicant's wrapped email address keeps "Copy"
  on its line's edge. The Tab order of Back and Next follows the order they are drawn in.
  "Next application" and "Previous application" make history entries, so Back returns to
  the one before.

Tests go in `tools/press-test.mjs` (§17.23), pressed as the tester pressed.

### 17.25 Added after the merges (phase 19n)

From the orchestrator's own look at the merged posting form, built with §17.24's fixes:

- **Location has no chevron.** It is a search box; a press with nothing typed opens nothing,
  so it does not wear the mark of a list. The three real lists keep theirs.
- **Nothing moves while the role title is typed.** "Kind of role" gives way to "Listed under
  {kind}. Change" only when the title box is left, and a press under way on something below
  it still lands on what was aimed at.

Two faults the seeker-side fix agent saw and left, built after the employer fixes merge:

- **A filter that excludes the open role (phone).** The role's card and pin do not stay on
  the map once a filter has taken the role out of the list.
- **The Where box offers a place whatever the filters.** A place with roles is offered even
  when none of its roles pass the filters now set; choosing it shows the empty board for
  that place with "Clear filters". It never says "No matching place" for a place that has
  roles.
- **"Remote roles" is offered the same way.** The Where box offers "Remote roles" whenever
  the board has a remote role, whatever the filters; with none passing it reads "No roles",
  and choosing it shows the empty list with "Clear filters". (Left by the follow-up agent,
  which had asked for this ruling; built in the last fix round.)

### 17.26 The second hands-on pass: the seeker's side

A second tester pressed the seeker's side as fixed by §17.23 and §17.25, at 1440×900 and
1024×768 with a mouse, 390×844 and 360×740 by touch, 320 wide and 200% zoom, with real input
only (`runs/qa2-seeker/faults.md`). Eleven faults, each fixed and held by a group in
`tools/press-test.mjs`. The rulings:

- **T1. What the person sent is read again when it is shown.** Arriving at "Roles you
  applied for", at a role with an application, or back at the tab reads the applications
  again, as "Roles you posted" reads its own (§17.6): an application the organization has
  opened says so, and a role that closed says "No longer listed", without a reload. A read
  made in the last 3 seconds counts as the showing's own.
- **T2. A question is shown where it is asked.** "Withdraw" under a note longer than the
  screen shows "Withdraw your application?" and both its buttons; a block too tall to show
  whole gives way to the part of it that was asked for.
- **T3. S9 holds for a place on two lines.** The open Where box keeps the height the closed
  one had, so the count, Filters and the list stay put under "Near Reformed Theological
  Seminary, Washington DC" as under a short place.
- **T4. The map's line about remote roles is the board's.** Beside "Roles you applied for"
  there is no list of remote roles for "See them in the list" to go to, so the line is not
  drawn there.
- **T5. A press that changes nothing adds nothing to history.** The wordmark pressed on the
  board leaves Back with nothing to undo.
- **T6. Escape in the form that changes a sent application does nothing**, as in the apply
  form. The role under the form stays open; Cancel is the way out of the form.
- **T7. Filters before the roles are read.** Opened while the board loads, its button reads
  "Loading roles" (the list's own words) and takes no press, then becomes the count. When
  the roles could not be read there is nothing to filter and Filters is not offered.
- **T8. A role that closed behind the page.** When the API refuses a role the board still
  lists (its text read, an application sent, or the person's own application marked not
  listed), the role says "This role is no longer listed." with no Apply for as long as it is
  on screen, the apply form keeps the note beside "This role is no longer listed, so it
  can’t take applications.", and once the role is closed its row, its count and its pin
  leave the board.
- **T9. Going to the remote roles takes the keyboard.** "Remote roles" in the Where box and
  "See them in the list" on the map put focus on the "Remote" heading they scroll to.
- **T10. "Remove" keeps to the gutter.** A file name long enough to send "Remove" or
  "Choose another file" to a line of its own leaves the button's words on the gutter.
- **T11. A form on its way takes no more typing.** While an application or a change to one
  is "Sending", its fields are read-only and its file stays as chosen, so nothing is typed
  that would not be in what was sent.

- **T12. A sign-out with no connection holds.** The page signed out but the server never
  heard, so a reload signed the person back in. The sign-out is now owed: a bare flag in the
  browser (`steeple-sign-out-owed`, never who), settled by revoking the cookie on the next
  connection or the next load, before anything refreshes with it. It lives in `session.js`,
  shared with the venue site (`docs/contracts/identity.md`; two cases in
  `src/Steeple.Web.v2/tools/session-cookie-race-test.mjs`). No new words on screen.

The tester's other questions, ruled by the orchestrator on 11 December:

- Filters with nothing matching keeps its button reading "No roles match", which takes no
  press; Close and "Clear filters" are the ways on.
- On a phone's region map a mark whose name cannot be drawn without covering another mark
  goes without it (names are already placed largest mark first, `ui/map.js`); the 11-role
  "Washington, DC area" mark has no clear side at 390 wide. Its press and its spoken name
  still carry it.
- A Send with no answer keeps "Sending" for up to five minutes, so a large résumé on a slow
  phone can finish.

### 17.27 The second hands-on pass: the employer's side

The tester's report is `src/Steeple.Jobs.Web/runs/qa2-employer/faults.md` (ids F1 to F19;
F15 was the tester's own mis-press, not a fault). Nothing blocked the story at 1440×900 or
390×844; F2 stopped it at 360×740 until the page was dragged. Every fault is fixed, each
with a press check in `tools/press-post-test.mjs` or `tools/press-posted-test.mjs`
(`tools/HARNESS.md` names the groups). The choices are here, one line each.

- **F1** A press on a list box that holds a choice selects the choice, so what is typed
  next replaces it, with a mouse as with a finger or Tab.
- **F2** On a phone an opened list's question goes to the top of the screen whatever the
  page's height, so its rows are never behind the pinned bar or the keyboard. Nothing
  scrolls while a finger is down.
- **F3** "About your organization" keeps its lines and paragraphs on Review, on the role's
  page and on the page the API prints.
- **F4** A step shown by the browser's Back or Forward, or by "Back to review", starts the
  keyboard at its title, as a step shown by Next does. Enter never publishes from there.
- **F5** "Link copied" reads "Copy link" again after two seconds, as "Copied" does beside
  an applicant's address.
- **F6** While a role is being published or saved, Back, Review's "Edit" links, the step
  list and "Discard changes" do nothing.
- **F7** For 400 ms after Published is drawn no press on it does anything (E1's rule, on
  the screen a double press on Publish lands on).
- **F8** A reload of The role keeps Back when the role began at Organization. "For
  {organization}" and the link offer belong only to a role that begins at The role.
- **F9** Cancel and Escape close the link box while a link is being read too, and what
  that read brings back is dropped.
- **F10** Each choice under "Which organization is hiring?" keeps what was answered under
  it (name, details, location) while the form stands; pressing between them loses nothing.
  A first press on "Another organization" still starts empty (E5), and a first press on a
  known organization starts with its newest role's place.
- **F11** "Edit details" puts the keyboard in Kind of organization with its list closed
  (E12's rule).
- **F12** The known organization's line shows its website as Review and the role's page
  do: the host, without the scheme or `www.`.
- **F13** "Edit details" is drawn as "Change" is: it does the same kind of thing.
- **F14** Leaving an edit by "Save changes" or "Discard changes" puts the keyboard on the
  role's title.
- **F16** A blank role kept before the account had an organization begins again once it
  has one: "Post a role" opens The role "For {organization}", never Organization with no
  choice made. One already written in is "Another organization".
- **F17** A location search that fails says so in the list's place ("Too many attempts.
  Try again in a minute." or "Couldn’t reach Steeple. Check your connection and try
  again."), never "Nothing found".
- **F18** A location search that takes more than 400 ms says "Searching" in the list's
  place, the word the board's Where box uses. A refused Next still leaves the list closed
  with its sentence in view (E12).
- **F19** A résumé that cannot be opened is said once, in the viewer; the application's
  own line is for failures the viewer is not there to say.

Found in the same pass and fixed after it (copy deck Round 16):

- **Pay period.** Until a period pill is pressed in the form, leaving an amount box with an
  amount refused under the period shown moves the pills to the one other period that
  accepts it. Only "Per year" and "Per hour" are weighed: "Per month" accepts $500 to
  $1,000,000, so "$28,000 under Per hour" fits month and year alike and would never move.
  Never while typing; never after a pill is pressed.
- **Import with no connection** says "Couldn’t reach Steeple. Check your connection and try
  again.", as Publish does.
- **The documents' names.** The sign-in line names them as the agreement step and their
  pages do: "Terms & safety" and "Privacy policy". The words are in the job board's
  `signIn.js`; the shared `agreements.js` already carried the titles.
- **Where the keyboard starts.** "Roles you posted" and "Roles you applied for" chosen from
  the account menu start at the screen's title; "Not on this account" opened by its
  address starts at its title.
- F3 holds on the page the API prints: it was checked there, and needed no change in C#.

### 17.28 The third hands-on pass

The tester's report is `src/Steeple.Jobs.Web/runs/qa3/faults.md` (ids Q1 to Q13). Nothing
blocked either story at 1440×900, 390×844 or 360×740. Every fault but Q13 is fixed, each
with a press check in `tools/press-test.mjs`, `press-post-test.mjs` or
`press-posted-test.mjs` that was red on 7ded8ee (`tools/HARNESS.md` names the groups).

- **Q1** "Application sent" reads the application again when it comes back into view, as
  "Roles you applied for" does. One withdrawn elsewhere turns the screen into the role with
  "Your application is no longer on Steeple." and Apply offered again; an Edit or Withdraw
  pressed on one the account no longer holds does the same, never nothing.
- **Q2** `/post?edit={id}` signed out keeps its address, shows "Edit the role" over the
  sign-in, and opens the edit once signed in. The redirect to "Roles you posted" fired only
  when "signed out" was learnt after the screen was drawn, which is why the suite's
  `editSignedOut` passed on a fast restore; `editAddress` holds the restore back.
- **Q3** A town typed as the site writes it ("Arlington, VA", any case, with or without the
  comma or state) is offered as that town first, as its name alone is. A town an area
  stands for offers the area.
- **Q4** Tab and Shift+Tab out of the Where box close its list and keep the place. The
  posting form's list boxes already closed on leaving.
- **Q5** "Post a role for free" (copy deck §0), "Roles you posted" and "Roles you applied
  for" signed out stand over the sign-in panel as the screen's title, as Apply's does; on
  desktop the left column drops its copy of it. `/post?edit=` has "Edit the role" there.
- **Q6** Editing a sent application is headed "Edit your application", in the tab's title too.
  While it is being edited the screen holds the form alone: the "has your application"
  line and the "Browse roles" and "Roles you applied for" exits come back with Cancel or
  "Send changes". The reply address is said once, where it can be changed.
- **Q7** One sentence per cause everywhere: 429 "Too many attempts. Try again in a minute.",
  no connection "Couldn’t reach Steeple. Check your connection and try again.", too slow
  "Steeple took too long to respond. Try again in a moment.", a refused bot check its own.
  They live in `src/data/trouble.js`; sign-in, close and reopen, the marks, the résumé and
  delete account now use them. Apply keeps its own slow sentence, which says more.
- **Q8** Close and reopen say "Closing" and "Reopening" on their buttons while they run.
- **Q9** The role page says "Applied {day}", as "Roles you applied for" does. "Post a role
  for free" stays where copy deck §0 names it; "Share" and "Copy link" stay.
- **Q10** An empty filtered board says "No roles" once, in the count. The list keeps only
  "Clear filters" and the map adds no sentence.
- **Q11** Rows a search or typing has just drawn or replaced take no press for 400 ms (E1's
  rule), in Location and the Where box, so a press aimed at Next as the list lands chooses
  nothing. A list the person's own press opened answers at once, and so does Enter.
  A list that has stood open over Next takes a press like any open list (ruled 11 December
  after the closing check): Location must be chosen from it, so its rows belong there.
- **Q12** A link typed with its scheme to a name with no dot ("http://localhost:1/job")
  says "Steeple can’t read that address. Fill in the form below." without asking the API.
  Malformed text keeps "That isn’t a web address. Copy the link from the role’s page."
  Refusals the API makes on looking the name up still say "Couldn’t read that page", so the
  answer never tells a stranger what a name resolves to.
- **Q13** Not a fault: a browser cannot keep a chosen file across a reload.

Found on the way and fixed: a link given as `http://` was refused by the import's own rule
(https on 443 only); the page now sends it as `https://`.

### 17.29 Board and forms

13 December 2026. [Jeremy's brief](../../JOB_BOARD_DESIGN.md#board-and-forms--13-december-2026)
leaves the design decisions to this pass. Keep the approved list/map layout. The compact
place selector sits above a search field. Match the title and organization locally, in
combination with place and filters. Keep the field in place while typing, make a search
one step for Back and keep it on reload. Show pay beside the title when supplied
and the full organization name below. Say when pay is unspecified on the role page.
When only remote roles match, link to them from the map.
With no listings there is no map to explore. Show the region, what Steeple lists,
the absence of openings and a single free posting action over an illustrated valley.
A search with no matches always keeps search and place controls. On the
forms, make progress and the attached document easy to check and remove the pay nudge.

Jeremy’s follow-up on type and padding revises §17.20 for Jobs.Web. The welcome title
ranges from 34 to 56. A role title is 24/30 on desktop and 20/26 on phones. The first
paragraph is 16/24 serif. List titles, facts and the description use 15/22 sans, with
14/20 for supporting text and navigation. Search and form input stay at 16/24. Leave
8 between search and filters and 8 above and below fact values. On Review, let the
section gap provide the space after the last row. Buttons keep their touch targets.
See the [type scale](../../DESIGN_SYSTEM.md) and the browser checks in phase 19o.

On the return from Send, confirm the saved application. The API queues mail in the
same transaction and cannot confirm delivery. Mention the confirmation address only
when it differs from the reply address. On Review and Published, name the account
screen where applications arrive and say that the email contains a link. This
supersedes §17.11 and the earlier confirmation wording.
