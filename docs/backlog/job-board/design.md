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
| Application status, withdrawal, messages between seeker and employer | The employer replies by email; a status nobody updates is worse than none |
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
   390×844, 7 at 360×740.
2. A press on a mark, band, row, pill, count link or the List and Map switch leaves the
   map's centre, zoom and marks unchanged. The map moves only on first show, a place chosen
   in the Where box, "Map and N roles nearby", a layout change, and Back across those.
3. Desktop: list at the left in every state. A role opens in a panel beside the list (432px
   at 1440 wide, map 463px) with the role's pin and name on the map; the map does not zoom
   and shifts only by the least that brings a hidden or covered pin into view.
   As built (phase 6): the pin is drawn the least distance from its town that leaves every
   other mark's count readable, and between 861 and 1179px wide the role lies across the
   lower part of the map (which keeps its full width above it) instead of beside it.
   Where the pin's full name would cover another mark's count or be cut off, it shows the
   town alone.
4. Browser Back from a role restores place, filters, list or map, and scroll position.
5. Phone: the selected role survives the List and Map switch both ways.
6. Every press visibly responds; header items hold their coordinates on every screen.
7. Posting on a phone: the paste box is visible without scrolling; the check screen opens
   with the short list of things the listing didn't say; the button that continues is
   always reachable.
   As built (phase 8): the button stays on screen while a select has the focus (the
   prototype hid it for every focused field), because a phone leaves the focus on a
   select after a choice and the way on was gone until something else was pressed.
8. No `mailto:`, `tel:` or `sms:` links anywhere. "Email it" and "Reply by email" show the
   address and text with copy buttons.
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
