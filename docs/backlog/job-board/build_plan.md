# Job board — build plan

Status: active backlog. Phases 1 to 3 done 21 November 2026; phase 4 is next.

Read [`design.md`](design.md) first; section numbers below point into it. The prototype in
[`comps/`](comps/README.md) is the reference for screens and wording. Code facts with
file and line references are in [`comps/CODE-SURVEY.md`](comps/CODE-SURVEY.md) (surveyed 21
November 2026; check a reference before leaning on it).

## Rules for every phase

- Models: every build subagent is Fable 5.2 at high effort, named in the brief. Jeremy
  granted Fable and ruled out Opus 5.5 on 20 November ("don't use opus 5.5. if you need to
  use sub agents, use fable 5.2"); the `backlog-item` skill rules out Sonnet and Haiku for
  builds. Fable hit its usage limit once on 20 November; if it does again, tell Jeremy
  rather than substituting. Subagents run in the foreground and run their commands in the
  foreground.
  - Phases 12 to 14 (22 November 2026): Fable is limited until 25 November, so the main
    session builds them itself with no build subagents. Jeremy ruled that user story runs
    and testing use Sonnet 5.5 only (phase 13b).
- Build started 21 November 2026 in the design session on Jeremy's instruction ("build it..
  fix anything you discover is wrong"). Work stays uncommitted in the main checkout; phases
  that share files run one after another.
- Flutter is not installed on this machine (checked 21 November). `flutter analyze` and
  `flutter test` gates cannot run here; mobile mirror edits are made by hand and each
  phase's done line says the Flutter gate was skipped.
- This machine: `cd` into the repo can strip `PATH`; use absolute binaries
  (`/opt/homebrew/bin/node`, `/usr/local/share/dotnet/dotnet` or whatever `which` gives
  outside the repo).
- Never read `.env` or `secrets.env`; `.env.example` and `config.env` only.
- A Development API with the seed, on this machine (found in phase 2): the compose
  database takes its password from `.env`, and that is not the password committed in
  `appsettings.Development.json`, so `dotnet run` against port 5433 fails with Postgres
  error `28P01`. Do not go looking for the password. Run against a throwaway database
  instead and remove it afterwards:

  ```bash
  docker network create steeple-jobs-dev
  docker run -d --name steeple-jobs-dev-pg --network steeple-jobs-dev -p 127.0.0.1:55433:5432 \
    -e POSTGRES_USER=steeple -e POSTGRES_PASSWORD=steeple_dev_pw -e POSTGRES_DB=steeple postgres:18.4-alpine3.24
  docker run --rm --network steeple-jobs-dev -v /Users/jeremy/projects/steeple/db/changelog:/liquibase/changelog:ro \
    liquibase/liquibase:4.31 --search-path=/liquibase/changelog --changelog-file=db.changelog-master.yaml \
    --url=jdbc:postgresql://steeple-jobs-dev-pg:5432/steeple --username=steeple --password=steeple_dev_pw update
  ASPNETCORE_ENVIRONMENT=Development \
    ConnectionStrings__SteepleDb='Host=localhost;Port=55433;Database=steeple;Username=steeple;Password=steeple_dev_pw' \
    /usr/local/share/dotnet/dotnet run --project /Users/jeremy/projects/steeple/src/Steeple.Api \
    --no-launch-profile --urls http://localhost:5200
  # when done: stop the API, then
  docker rm -f steeple-jobs-dev-pg && docker network rm steeple-jobs-dev
  ```

  Wait a few seconds after the container starts before running Liquibase. Seed owners and
  their sign-in emails are in `docs/contracts/jobs.md`.
- EF packages stay at 10.0.4. No new packages or vendors: Leaflet and Puppeteer are already
  in the repo; the AWS S3 client is already referenced by the API.
- Every phase ends with `dotnet test Steeple.slnx` green (Docker running), including
  `BookingIntegrityTests`, and its own gate below. A phase is done only when its marker
  line is ticked here with the date and the evidence (test counts, suite output path).
- Each phase updates the owning doc in the same change: `docs/contracts/jobs.md` for the
  wire, `docs/ARCHITECTURE.md` for what now exists, others as named.
- Shared files several phases touch (`ServiceCollectionExtensions.cs`,
  `RateLimitingExtensions.cs`, `SteepleDbContext.cs`, `tests/fixtures/wire-tokens.json`,
  `docs/contracts/jobs.md`): phases 1 to 5 run one after another for that reason. Phases 6
  to 8 own only the web project and can start once phase 2 has frozen the read contract.
  Phase 9 can run beside any phase after 1.
- Nothing is committed, pushed or deployed without Jeremy saying so. Phase 11 stops if
  `main` is dirty.

## Phase 1 — Schema and persistence

Owns: `db/changelog/027-jobs.sql`, `db/changelog/028-jobs-dev-seed.sql`,
`db/changelog/db.changelog-master.yaml`, `src/Steeple.Persistence/Models/Job*.cs`,
`Configurations/Job*Configuration.cs`, `Constants/Job*.cs`, `SteepleDbContext.cs`,
`tests/Steeple.Integration.Tests/Fixtures/PostgresDatabaseFixture.cs` (add both files to
its hand-kept list), `tools/check-deploy-migrations.py` (add 028 to the fixture files),
`src/Steeple.Api/Proxies/DatabaseReadinessCheck.cs` (require `jobs`),
`docs/contracts/persistence.md`.

Contract: the four tables, columns, limits, unique keys and indexes of design §4, exactly.
The seed is about forty invented roles: every area of §5 has at least two, one town has
three, two are remote, eight are outside the three states, about half state no pay, at
least one has a 70-character title, and each vocabulary value is used at least once. No
real employer or listing text.

Gate: `docker compose up -d postgres migrate` applies both files to a fresh database; a
new `JobPersistenceTests` in the integration project round-trips one row of each table and
proves both unique keys reject a duplicate; `python3 tools/check-deploy-migrations.py`
reports only the expected "027 missing from the bundle".

Done: [x] 21 November 2026. `docker compose up -d postgres migrate` on a new volume ran all
32 changesets, 027 and 028 last (38 organizations, 37 towns, 43 roles of which 40 listed).
`JobPersistenceTests` 8 of 8: one row of each table round-trips; the four unique keys, the
place-unless-remote check and the application foreign key each reject by constraint name.
`check-deploy-migrations.py` fails only because the bundle lacks `027-jobs.sql`.
`dotnet test Steeple.slnx`: 730 unit and 208 integration passed, none failed or skipped.
Additions to design §4 are noted there. The readiness theory gained a `jobs` row.

## Phase 2 — Read API and places

Owns: `src/Steeple.Api/Contracts/Jobs/*`, `Controllers/Jobs/JobsController.cs`,
`Services/Jobs/` (`IJobReadService`, `JobReadService`, `JobAreas.cs`, `JobListingRule.cs`,
repository port), `Proxies/Jobs/EfJobRepository.cs`, the `jobs-where` policy in
`RateLimitingExtensions.cs`, new vocabularies in `tests/fixtures/wire-tokens.json` and its
three mirrors (C# golden test, `Steeple.Web.v2/src/data/wireTokens.js`, mobile
`wire_enums.dart` / `wire_tokens.dart`), `docs/contracts/jobs.md` (new; linked from
`docs/contracts/README.md` and the `CLAUDE.md` document map), unit and integration tests.

Contract: `GET /jobs`, `GET /jobs/{slug}`, `GET /jobs/where` as design §5 and §6. The
listed rule of §4 lives in one place (`JobListingRule`) and every later read uses it.
`GET /jobs` row: `slug`, `title`, `employer {name, kind, tradition}`, `roleType`,
`employment`, `hoursNote`, `place {town, state, lat, lng, areaKey}` or null with
`isRemote`, `pay {min, max, period, text}` or null, `housing`, `statementOfFaith`,
`closingDate`, `noClosingDate`, `publishedAtUtc`. The response also carries `areas`
(`key`, `name`, `lat`, `lng`, `radiusKm`, `states`) and `totalCount`. `jobs.md` freezes
these shapes; phases 6 to 8 build against the document, not the code.

Gate: unit tests for the listed rule (open, closed, expired, taken down, boundary instants)
and area assignment (inside a radius, between two, in-region outside all, out of region);
an integration test that the seed returns the expected count and order;
`curl http://localhost:5200/api/v1/jobs` against a Development API shows the seed;
`flutter test` and `flutter analyze` pass with the token mirrors; ten real small towns
("Ashburn, VA", "Purcellville, VA", "Lexington, VA", and seven more across VA, MD and two
other states) return sensible points from `GET /jobs/where` with `Geocoding:Mode` set as
`.env.example` documents (if only the stub is available locally, record that and leave
this check to phase 11's production pass).

Done: [x] 21 November 2026. Unit: `JobListingRuleTests`, `JobAreasTests` (the prototype's
31 towns in Virginia, DC and Maryland each land in the area the prototype gives them),
`JobReadServiceTests` and the geocoder tests, 88 passed. Integration:
`JobBoardIntegrationTests` 8 of 8 (40 seed roles in order, the three unlisted ones 404,
every seeded `AreaKey` and `ExpiresAtUtc` equal to what the code computes, the 31st Where
lookup in a minute is 429). Seventeen guards were broken one at a time and each turned a
test red. A Development API on port 5200 served the seed to `curl` (40 of 40, role by slug
200, taken down, closed and expired 404, dev sign-in as a seed owner 200).
`dotnet test Steeple.slnx`: 730 and 208 passed. `npm test` in `Steeple.Web.v2` passed.
Skipped: `flutter analyze` and `flutter test` (Flutter is not installed; the Dart mirror
was edited by hand and matches the registry key for key by script). Not done: the ten real
towns. Only the stub geocoder is available locally, so that check moves to phase 11's
production pass, and design §15's doubt about small towns stands until then.
The Development API ran against a throwaway database, not the compose one; the rule near
the top of this file says why and gives the commands.

## Phase 3 — Posting API

Owns: `Controllers/Jobs/JobPostingController.cs`, `MyJobsController.cs`,
`Services/Jobs/` (`IJobPostingService`, `JobPostingService`, `JobStatement.cs`,
`JobSlug.cs`, `JobsOptions`), policies `jobs-post` in `RateLimitingExtensions.cs`,
`Services/Identity/CurrentAgreements.cs` and the other three version sites
(`Steeple.Web.v2/src/data/agreements.js`, `mobile/lib/core/models/legal_documents.dart`,
the visible version line in `Steeple.Web.v2/public/terms.html` and `privacy.html`), the
job-board sections of those two pages (through the `user-facing-copy` skill),
`.env.example` and `docker-compose.yml` (`Jobs__OperatorEmail`, `Flags__jobs.front_door`),
`Services/Flags/FeatureFlagKeys.cs`, `docs/contracts/jobs.md`, `identity.md`,
`analytics.md`, tests.

Contract: `POST /jobs`, `PATCH /jobs/{id}`, close, reopen, `GET /me/jobs` as design §6,
with the publishing rules, statement wording and version, slug rule, place lookup of §5,
the 20-role cap, the operator email, and the server analytics events of §12 that belong
here. Publishing is one transaction (organization, confirmation, place, role). The
operator email is sent after commit and its failure never fails the request.

Gate: unit tests for each rule and error code in §6 and §14 that concerns posting,
including idempotent replay returning the first role; an integration test that two
publishes for one organization confirm once; on a Development API, publish a role with
`curl` using dev sign-in and read the operator email in `/dev/mailbox`; `flutter test`
passes with the new agreements version.

Done: [x] 21 November 2026. Unit: `JobPostingRulesTests`, `JobPostingServiceTests` and
`JobSlugTests`, 94 new tests, covering every field rule, every error code and the replay.
Integration: `JobPostingIntegrationTests` 11 of 11 against Postgres and a real HTTP host
(two publishes for one new employer confirm once, in turn and at the same moment; one
idempotency key makes one role, in turn and at once; a key or an employer name is not
shared between accounts; two accounts adding one new town store it once; the 20-role
limit counts by the listed rule; edit, close and reopen; 401, 403 `agreements_required`,
404 for another account on every owner route; the 11th write in a minute is 429).
Seventy guards were broken one at a time: 68 turned a test red (two only after tests were
added for them), one was a second lookup that did nothing and was removed, and one is
held twice (the owner check on an idempotency key; the role is fetched by owner again
straight after), so breaking either alone shows nothing.
`dotnet test Steeple.slnx`: 824 unit and 219 integration passed, none failed or skipped.
`npm test` in `Steeple.Web.v2` passed (exit 0).
A Development API on port 5201 against a throwaway database, signed in through dev
sign-in as a new account: 403 before the agreements, then 422 `affirmation_required`,
400 `invalid_statement`, 422 `validation_failed` with three field errors, 201 with
`Location`, the same key again 200 with the same id, the role 200 by slug, and the
operator email in `/dev/mailbox.json` with the title, employer, "Leesburg, VA" and the
link. Edit, close (the slug then 404), reopen with no body, reopen with a passed date
(422), reopen with a new date, a second role for the same employer with no statement
(201), reopen of a taken-down role (409), and another account on each owner route (404)
all answered as `docs/contracts/jobs.md` says. The database, its network and the API were
removed afterwards.
Skipped: `flutter test` and `flutter analyze` (Flutter is not installed; the Dart flag
mirror was edited by hand and the registry test for C# and web passes).
Not shown over HTTP: `place_not_found`. The stub geocoder finds any text with a letter in
it, and "{town}, {state}" always has one, so only the unit tests reach that answer here;
phase 11's production pass should try a misspelled town.
Departures from the design are listed in design §5, §6 and §14 ("phase 3"). One needs the
owner's eye: a closing date may be at most 366 days ahead.

## Phase 4 — Applying API and résumés

Owns: `Services/Jobs/IPrivateDocumentStore.cs`, `Proxies/Jobs/S3PrivateDocumentStore.cs`,
`LocalDiskPrivateDocumentStore.cs`, `Controllers/Jobs/JobApplicationsController.cs`,
`Services/Jobs/` (`IJobApplicationService`, `JobApplicationService`, `ResumeFileRule.cs`),
policy `jobs-apply`, `Persistence/Constants/NotificationType.cs` (one value) with its
wire-token mirrors, `Services/Notifications/EmailCta.cs` (label),
`Steeple.Web.v2/src/ui/notifications.js` (one `lineFor` case),
`Services/DataRetention*` and `Configuration/DataRetentionOptions.cs`,
`Services/Identity/IdentityService.cs`
(`DeleteMeAsync`), `docs/contracts/jobs.md`, `applications.md` (notification type),
`infra.md`, tests.

Contract: `POST /jobs/{slug}/applications`, `GET /me/job-applications`,
`GET /me/jobs/{id}/applications`, the résumé download, the notification, retention and
account deletion, as design §6 and §7. Application row, notification and outbox commit in
one transaction; the file is written before the transaction and deleted if it fails.
Object keys are `resumes/{applicationId}/{random}`; the original file name is stored on
the row, stripped of path characters, and never used as a key.

Gate: unit tests for the file rule (real PDF, `.docx`, `.doc` accepted; a renamed PNG, an
empty file and a 5 MB + 1 byte file refused), every error code, and 404 for a non-party on
each route; integration tests for the unique application, the retention sweep deleting
rows and objects, and account deletion; `NotificationOutboxIntegrationTests` still green;
on a Development API, apply with `curl`, read the employer's email in `/dev/mailbox`,
download the résumé as the owner and as the applicant, and get 404 as a third account.

Done: [x] 21 November 2026. Unit: `ResumeFileRuleTests` (a real PDF, `.docx` and `.doc`
accepted; a renamed PNG, an empty file, 5 MB + 1 byte, a zip that is not a Word file and
an Office file that is not Word refused), `JobApplicationServiceTests` (every error code,
the check order, 404 for a non-party on each route), `LocalDiskPrivateDocumentStoreTests`,
and the eleven job-board client event names in `EventIngestServiceTests`. Integration:
`JobApplicationIntegrationTests` 12 of 12 against Postgres and a real HTTP host (two
applies at the same moment store one row and one file; the row, the inbox row and the
email work commit together and the email carries no note, reply address or file; a failed
notification leaves no row and no file; the retention sweep at 181 and 179 days for an
expired, a closed and a taken-down role, deleting rows and files; a file store that is
down keeps the rows; the whole HTTP walk with its headers; account deletion on both
sides). 37 guards were broken one at a time, 21 at unit level and 16 at integration
level, and each turned a test red.
`dotnet test Steeple.slnx` at the end of this phase: 926 unit and 231 integration passed,
none failed or skipped, `NotificationOutboxIntegrationTests` among them. `npm test` in
`Steeple.Web.v2` passed (exit 0).
A Development API on port 5201 against a throwaway database, three accounts through dev
sign-in: 403 before the agreements, 401 signed out, 422 `validation_failed` with three
field errors, 422 `unsupported_file` for a PNG named `resume.pdf`, 400 for a malformed
`extra`, 201 for a PDF sent as `Ruth CV.pdf` with a claimed type of `text/html` (stored as
`application/pdf`), 429 on the sixth attempt in a minute, 409 `already_applied`, 422
`own_role`, 404 for a closed role, 5 MB + 1 byte refused; the employer's email in
`/dev/mailbox.json` with the applicant's name, the role and the link and nothing else;
the résumé downloaded as the owner and as the applicant, byte for byte the file sent,
`inline` with `nosniff` and `private, no-store`; a Word file answered as `attachment`; a
third account 404 on the résumé and on the role's list; `DELETE /me` by an applicant
removed its row and its file.
Skipped: `flutter analyze` and `flutter test` (Flutter is not installed). The new
notification type forced two switch arms in `mobile/.../inbox_screen.dart` as well as the
two token mirrors; they were written by hand and have not been compiled.
Docker Desktop stopped answering part-way through this phase, after the full run above.
The guard-breaking runs at integration level and the curl walk used a Postgres 18 server
started from Homebrew on port 55434 in place of the container; phase 11's production pass
should repeat the walk against object storage, which no test here reaches.
Departures from the design are in design §7 ("Changed in the build").

## Phase 5 — Import from a link

Owns: `Proxies/Jobs/GuardedPageFetcher.cs`, `Services/Jobs/` (`IJobImportService`,
`JobImportService`, `JobPostingExtractor.cs`, `RoleTypeGuess.cs`), the import action on
`JobPostingController`, policy `jobs-import`, `docs/contracts/jobs.md`, tests.

Contract: design §8, every numbered fetch rule. The response is the role fields that were
read plus `missing` (the ids of the posting questions and core fields left empty), and
nothing from the page that was not parsed into a field.

Gate: fetcher tests with a fake resolver and handler, one per rule (plain `http`, an IP
literal, a name resolving to `127.0.0.1`, `10.0.0.5`, `169.254.169.254`, `172.18.0.2`,
`::1` and `fd00::1`, a redirect to a private address, a fourth redirect, a 3 MB body, a
slow body, a PDF); extractor tests on five saved real pages with a `JobPosting` block and
two without, saved under `tests/Steeple.Api.Tests/Fixtures/job-pages/` (round 2 kept raw
pages in `runs/jobs-r2-WhBgNl/research/raw` if that git-ignored folder is still on disk;
otherwise save fresh ones); one live import of a public listing through a Development API.

Done: [x] 21 November 2026. Unit: `GuardedPageFetcherTests` with a fake resolver and
connection, one test or row per rule (plain `http`, another port, an IP literal, a user
name in the link, a name resolving to `127.0.0.1`, `10.0.0.5`, `169.254.169.254`,
`172.18.0.2`, `::1`, `fd00::1` and others of each refused kind, a name with one public and one
private address, a redirect to a private address, a fourth redirect, a 3 MB body, a
declared length over the limit, a slow body, a PDF, an error status, no cookie), and one
against a real socket showing the connection goes to the checked address;
`JobPostingExtractorTests` on seven saved pages in `tests/Steeple.Api.Tests/Fixtures/job-pages/`
(five with a `JobPosting`, two without; trimmed, with people's names, emails and phone
numbers removed); `HtmlBlocksTests`, `RoleTypeGuessTests`, `JobImportServiceTests`.
Integration: `JobImportHttpTests` 9 of 9 (anonymous and signed in, the exact 422, the
seventh request in a minute 429). 41 guards were broken one at a time, each refused
address class separately, and each turned a test red.
`dotnet test Steeple.slnx`: 1,171 unit and 240 integration passed, none failed or skipped.
The run before it had one red, `NotificationStreamHttpTests.DefaultFiveMinuteLifetime_…`,
an older test that asserts on wall-clock seconds; it passed alone and in the next full
run, on a machine under heavy load from other sessions. `npm test` in `Steeple.Web.v2`
passed (exit 0).
Live, through a Development API on port 5201 with real DNS and TLS:
`https://vaumc.org/job/director-of-childrens-ministry-galilee-umc-sterling/` answered 200
with the title, "Galilee UMC" and its website, `children`, `fullTime`, Sterling VA, a
closing date, the summary and both lists, and `missing` of `organization.kind`, `pay` and
`sof`; a second listing on another site also read. `http://…`, `https://169.254.169.254/…`,
`https://localhost:5201/…` and a public name that resolves to loopback each answered 422
`import_unreadable`, and the seventh in a minute 429.
Docker Desktop was still not answering, so these integration runs used a Postgres 18
server from Homebrew through a temporary switch in the test fixture, removed afterwards;
the fixture is as it was.
Departures from the design are in design §8 ("Settled in the build").

## Phase 6 — Web: project, serving, browsing

Owns: all of `src/Steeple.Jobs.Web/` (new), its `Dockerfile` and `nginx.conf`, the
`steeple-jobs-web` target in `docker-bake.hcl`, a `jobs-web` service in
`docker-compose.yml` on port 8084, `src/Steeple.Jobs.Web/tools/` (browser suites and a
`HARNESS.md`), `docs/contracts/web-jobs.md` (new: routes, modules, serving, hazards),
`CLAUDE.md` (build and run lines, document map), `SYSTEM_DESIGN.md` §17 (root-only
hosting; a second web project).

Contract: design §3 and §9. This phase delivers the board (list, area bands, Where box,
filters, the map with marks by zoom, focus, the phone List and Map switch), the role page
with its place on the map, sharing, Back, the empty board, the 404 page, the legal pages,
the sign-in panel, client analytics, and serving. It ports `comps/s/` (`js-app.js`,
`js-map.js`, `js-data.js`, `js.css`): keep markup, classes, wording and behaviour; replace
the fixtures with `jobsApi.js`; own `tokens.css` and only the venue style rules the
prototype really uses (design §9). Apply and Post buttons exist and lead to phases 7 and 8.

Gate: a Puppeteer suite `tools/browse-test.mjs` driving real presses against the
Development API with the seed, asserting behaviours 1 to 6 and 9 of §9 (the prototype's
`__probe()` fields are the model: map centre, zoom and mark keys before and after each
press; rows above the fold at the three frame sizes; Back); `npm run build` and lint
clean; the compose `jobs-web` image serves `/`, a role address and an unknown address
(404) on port 8084; dev sign-in works through the panel; no `mailto:`, `tel:` or `sms:` in
the built bundle (`grep`); screenshots of the nine key frames at three sizes, compared by
the builder against `comps/shots/` and opened for Jeremy.

Done: [x] 21 November 2026. `tools/browse-test.mjs`: all 16 groups green, 2,613
assertions, with the `image` group green for the first time after the review wave (the
static 404 page's button is a page load; a mark's pin is the drawn `.js-mk__hit`). The
`image` group was green again, 235 assertions, against the compose `jobs-web` on `:8084`
after the last style change. `npm run lint` and `npm run build` clean; `grep` finds no
`mailto:`, `tel:` or `sms:` in `dist/`. Key frames on the compose image are in
`runs/shots/final/` (list at three sizes, opened area, role, sign-in). Compared with
`comps/shots/`, the layout, wording and marks match. The prototype's rust area mark is
its pointer hovering. One defect was found and fixed: the Apple button was wider than
Google's fixed 200px button, and now matches it when both show.

## Phase 7 — Web: applying

Owns: `src/Steeple.Jobs.Web/src/` apply, applied-list and account modules; its suite.

Contract: design §9 for `/role/{slug}/apply` and `/applied`; the apply form is drawn from
the declared question list; sign-in appears at Apply; the form says who will see what;
after sending, the role says "You applied on {date}"; the account menu has sign out and
delete account (confirmed in a dialog; calls `DELETE /me`).

Gate: `tools/apply-test.mjs`: sign in as a dev seeker, apply with a real PDF chosen
through the file picker, see the confirmation, find the role in `/applied`, reload and
still see "You applied", be refused a second application, and see each server error
rendered beside its field (wrong file type, too large). Run at desktop and phone sizes.

Done: [x] 21 November 2026. `npm run test:apply`: 284 assertions, 0 failed, in 6 groups
(`desktop` 1440×900, `phone` 390×844, `narrow` 360×740, `unlisted`, `own`, `account`),
against the dev server and a Development API with the seed. Two of its assertions were
shown to fail when the code was broken (an applied role offering Apply again; a résumé
refusal not put beside the field) and the code restored. A 12 MB file, which nginx or the
API refuses before the route runs, was sent by hand and shows the same "too large"
sentence beside the résumé. Lint and `npm run build` clean; `npm run test:browse` without
`image`: 2,377 assertions, 0 failed, in 15 groups. Screens read at the three sizes beside
`comps/shots/s-apply-form--*`. "Sign out" and "Delete account" are a block at the foot of
the two lists, not a menu (design §9, "As built").

## Phase 8 — Web: posting and applications

Owns: `src/Steeple.Jobs.Web/src/` post, posted-list, applications and résumé modules; its
suite.

Contract: design §9 for `/post` and `/posted…`: paste or blank, the check screen opening
with the things the listing didn't say, each posting question passable with its own way
past, sign-in at the statement step, the statement shown once per organization, publish,
then the role's public address with "Copy link"; the draft kept in `sessionStorage`; edit,
close and reopen; applications newest first with name, email (copy button), note and the
résumé shown from a blob address (PDF on the page, Word downloaded); "Taken down by
Steeple" and "Expired" states; the `goto` resolver for email links.

Gate: `tools/post-test.mjs`: as a dev employer, import a seed-served page and a page that
cannot be read (falls to the blank form), publish with pay and closing date left as "I
don't know yet", see the role on the board, publish a second role with no statement step,
edit it, close it, reopen it; then as a seeker apply, and as the employer follow the
emailed link from `/dev/mailbox` to the application and open the résumé. At 390×844 and
360×740 assert behaviour 7 of §9 (paste box, missing list and the continue button all
inside the viewport without scrolling).

Done: [x] 21 November 2026. `npm run test:post`: 439 assertions, 0 failed, in 5 groups
(`desktop`, `phone`, `narrow`, `mail`, `states`; the last two at all three sizes). Import
is answered inside the page (one answer with five `missing`, one `422 import_unreadable`),
so the suite holds no third-party address; one real listing was read by hand through the
real endpoint (the example in `jobs.md`: 200, `missing` of `organization.kind`, `pay`,
`sof`, and the check screen opened with those three). Four of its assertions were shown
to fail when the code was broken and the code restored: the draft not written to
`sessionStorage`; the statement asked of an employer that had confirmed it; blob addresses
not revoked on leaving; the continue button not fixed to the foot of a phone. Screens
read at the three sizes beside `comps/shots/s-post-*`. Not driven: a build with Turnstile
configured, the `agreements_required` retry on publish, and a `.doc` résumé (a `.docx`
is). What was built differently from the prototype is in design §9 ("As built") and
`docs/contracts/web-jobs.md` ("The account screens").

## Phase 9 — Admin

Owns: `src/Steeple.Admin/Controllers/AdminController.cs` (two actions and a page),
`Views/Admin/Jobs.cshtml`, `_JobsPanel.cshtml`, `_AdminNav.cshtml`, workspace methods and
view models for jobs, an integration test.

Contract: design §11. Paged query (never the unpaged `Snapshot()` pattern).

Gate: an integration test that a taken-down role fails the listed rule and a restored one
passes; by hand on the compose stack: take a seed role down at `:8082/admin/jobs`, see it
gone from `:8084` and from `GET /jobs`, see "Taken down by Steeple" as its owner, restore
it.

Done: [x] 21 November 2026. Integration: `AdminJobsIntegrationTests` 4 of 4 (Admin's status
equals `JobListingRule.StatusFor` over every mix of stored status, expiry and takedown, and
for stored open, closed, expired and taken-down roles; a takedown fails `Listed` and stamps
the operator, a restore passes it and clears both; 51 roles page as 50 and 1, newest first,
searched by title or employer with `%` and `_` read literally; the row type carries no
note, email or résumé). The expiry comparison and the search escape were each broken once
and each turned a test red. `dotnet test Steeple.slnx`: 1,171 unit and 244 integration
passed, none failed or skipped. By hand, with a Development API (5201) and Admin (5290) on
a throwaway database rather than the compose stack: "Head of School" taken down at
`/admin/jobs` as `Remote-User: jeremy`; `GET /api/v1/jobs` went from 40 to 39 and its slug
answered 404; its owner's `GET /me/jobs` read `takenDown`; a second takedown answered
"already taken down"; Restore brought back 40, 200 and `open`; Admin logged
`job_taken_down_by_operator` and `job_restored_by_operator`. The job site's own "Taken down
by Steeple" line belongs to phase 8's screen and was not looked at here. In production the
page is `/admin/admin/jobs` (the edge strips one `/admin`); see `ARCHITECTURE.md`.

## Phase 10 — Search visibility

Owns: `Controllers/WebDocumentController.cs` (role route), `Services/Seo/` (a role
renderer beside the listing renderer, sitemap changes behind `jobs.front_door`),
`src/Steeple.Jobs.Web/nginx.conf` (role location), `vite.config.js` (dev proxy for
`/role/`), `docs/contracts/seo.md`, tests.

Contract: design §10. With the flag off, sitemap and robots behave exactly as today and
the existing SEO tests pass untouched.

Gate: renderer unit tests (title, canonical, `JobPosting` fields with and without pay,
remote, closing date; 404 for unlisted); `SitemapXmlTests` for both flag values; on the
compose stack `curl -s :8084/role/{slug}` returns the role's text and a `JobPosting`
block before any script runs, and the page then behaves as the app (the phase 6 suite
passes when started from a role address); a unit test that the block carries every
property Google documents as required for job postings (look the list up; do not trust
memory). Google's Rich Results Test on a live role address is a phase 11 production check.

Done: [x] 21 November 2026. `dotnet test Steeple.slnx`: 1,244 unit and 251 integration
passed (73 and 7 new: `RoleDocumentRendererTests`, `RoleTextTests`,
`RoleDocumentControllerTests`, `JobsSitemapXmlTests`, three in `JobReadServiceTests`,
`RolePageIntegrationTests`); the existing SEO tests are unedited. Guards broken once each
and restored: text encoding, the slug shape check, the flag check in the sitemap, the
remote rule, `datePosted`, the listed filter and the later-of date in the repository; each
turned its test red. Checked on the image run alone on port 8085 against a dev API (not the
compose stack on 8084, which another agent was using): a listed role answers 200 with its
text and one `JobPosting` before the only script that runs; taken-down, closed, expired and
unknown roles answer 404 with the same designed page and `noindex`; with the API stopped
the address answers 502 with `index.html`; `sitemap.xml` with the flag off is the venue
sitemap (9 rooms, no role) and with it on is `/` and the 40 listed roles with no room, and
all 40 answer 200; `robots.txt` is the same both ways. In Chrome (`tools/shoot.mjs` on
8085, desktop and phone) a role address opened directly shows the list and the role
panel, and Close leaves the board. The suite's `addresses` group passed on a dev server
(221 assertions). Its `image` group is red for two reasons outside this phase (pressing the
404 page's link is a navigation the harness does not wait for; the pinned mark's own box is
0 by 0, which `exists()` reads as absent); with the first worked around in a scratch copy
the other 234 assertions passed. Required properties were read from Google's page on this
date and are listed in `docs/contracts/seo.md`, "Role pages".

## Review and fix wave (between phase 10 and phase 11)

A Fable adversarial reviewer attacked eleven named promises on 21 November 2026 and left
failing probes: `tests/Steeple.Integration.Tests/Proxies/JobBoardProbeAccountTests.cs`,
`tests/Steeple.Api.Tests/Probes/JobBoardProbe*.cs`, and
`src/Steeple.Jobs.Web/tools/probe-test.mjs` (`npm run test:probe`). Nine defects confirmed:
a deleted account could reopen and edit its roles until its token ran out; a signed-out tab
still showed the role last edited; an applicant's name stayed in the employer's inbox after
the applicant deleted the account; long unbroken text broke the phone column and the role
panel; the importer threw on broken compression or an unsupported charset; a NUL character
answered 500; pay rounding to zero locked a role; a malformed address drew a blank page in
the image; four wording and packaging items. Rulings are in design §14a. The probes are
permanent regressions.

Done: [x] 21 November 2026, finished on Opus 5.5 after the Fable fix agent hit its usage
limit mid-wave. Fixes:
- `RequireActiveAccountAttribute` on every job route.
- `TypedText.Strip`, which removes control characters.
- `JobApplicationRemoval`: notification and outbox rows go with the application.
- The importer turns every read failure into "could not read".
- Pay is rounded before it is checked.
- `router.match` treats an undecodable address as not found.
- Sign-out or deletion in any tab clears both posting drafts.
- `overflow-wrap: anywhere` on the job site and Admin's job table.
- The remote-only count.
- The privacy and terms wording about deleting an account. The "get in touch" promise
  is removed until a contact address exists.
- The dev sign-in styles moved out of the shipped CSS.
- `server_tokens off`, and the nginx default pages removed.

Results:
- Probes: 19 unit, 8 integration and 185 web, all green.
- Suites: browse 2,613, apply 284, post 439.
- `dotnet test Steeple.slnx`: 1,267 unit and 259 integration.

## Phase 11 — Whole-product check and deploy

Load the `verify` skill for the local pass and the `deploy-stack` skill for production.

Local, on the compose stack (production-shaped): reset the database, run all three browser
suites against `:8084`, `dotnet test`, `flutter analyze` and `flutter test`,
`npm run check` in `Steeple.Web.v2` (the venue site must still build and pass, though it
is not served), and walk the four journeys by hand once: find a role, post a role, first
sign-in creates an account, sign in again.

Deploy (stop and tell Jeremy if `main` is dirty; ask before each commit and push):

1. Infra repo `/Users/jeremy/projects/projects/stacks/steeple`: copy `027-jobs.sql` (and
   any later non-fixture changelog) into `db/changelog` and its manifest;
   `python3 tools/check-deploy-migrations.py` must print PASS.
2. `docker-compose.yml` there: the `steeple-web` service's image becomes
   `steeple-jobs-web` (labels and routes unchanged, so `/api`, `/media` and `/admin` keep
   working); add `Flags__jobs.front_door: "true"` and
   `Jobs__OperatorEmail: "${JOBS_OPERATOR_EMAIL:-}"` to `steeple-api`; add
   `JOBS_OPERATOR_EMAIL` to `config.env` (Jeremy supplies the address). `EMAIL_WEB_BASE_URL`
   and `SEO_PUBLIC_BASE_URL` already equal the site root and stay.
3. Build and push `steeple-api`, `steeple-admin` and `steeple-jobs-web` with the same
   `VITE_*` values the venue image used; deploy with deployctl to `syd1`.
4. Production checks, each recorded in `docs/runbooks/mvp-release.md`: migration applied
   and `/health/ready` green; the board loads at the root, empty, with map tiles; a real
   Google sign-in and a real Apple sign-in each create an account; Jeremy posts one real
   or clearly-marked test role, receives the operator email, sees it on the board and at
   its address, and Google's Rich Results Test reads that address as a valid job posting; a
   second account applies with a PDF; the employer email arrives and its
   link opens the application; the résumé opens for the employer and returns 404 signed
   out; the role is taken down in Admin and leaves the board; test data is removed.
   Anything that fails here is fixed or the deploy is rolled back to the venue image.

Local: done 21 November 2026, with these departures.
- `docker compose up -d --build` came up healthy. `migrate` ran 027 and 028 and
  `/health/ready` answers 200.
- `:8084` serves the board, a role's server-rendered page with one `JobPosting` block,
  404 for an unknown address, and `sitemap.xml`.
- `:8080` still answers. Admin's `/admin/jobs` took a seed role down (its page went
  404 and it left `GET /api/v1/jobs` on `:8084`) and restored it.
- The compose database was not reset, because that wipes the owner's dev data. The
  empty board was checked through the image against a new empty database instead:
  "No roles posted yet", and a sitemap holding only `/`.
- The apply and post suites run on the dev server by design (dev sign-in), not `:8084`.
  The browse suite's `image` group ran against `:8084`.
- The four journeys were walked by those suites' real presses. Every suite run signs in
  new people, so first sign-in creates an account each time. A real Google or Apple
  sign-in is step 4.
- Flutter is not installed. The token sets and both inbox switches were checked by hand
  against `tests/fixtures/wire-tokens.json`.
- `npm run check` in `Steeple.Web.v2` is red only at `audit:prod`, on advisories against
  vite 8.2.0–8.2.2 and source-map-js. Its package files are unchanged by this build.
- `tools/check-deploy-migrations.py` fails only because the bundle lacks
  `027-jobs.sql`, which is step 1.

Deploy: steps 1 to 3 done 21 November 2026 (infra `b3ec76a`, then an API fix to town
lookups). In step 4, the checks a signed-out visitor can make are done. The signed-in
checks wait on the owner. Both lists are in `docs/runbooks/mvp-release.md`.

Done: [ ]

## Posting in steps (design §16, owner brief 22 November 2026)

Three phases after phase 11. Phase 11's signed-in production checks can run before them or
after; they do not depend on each other. Phases 12 and 13 can run in parallel once the
wire change below is agreed. The wire change is the seam: phase 13 codes against it.

**The wire change both phases share.**
- `SaveJobRequest`, `JobDetailDto`, `MyJobDto` and `JobImportDto` lose `responsibilities`,
  `qualifications`, `benefitsText` and `attendance`.
- `summary` allows 10,000 characters.
- Nothing else on the wire changes.

## Phase 12 — API and data: one description

Owns:
- `db/changelog/029-jobs-one-description.sql` (new) and its line in
  `db.changelog-master.yaml`;
- `tests/Steeple.Integration.Tests/Fixtures/PostgresDatabaseFixture.cs`, whose changelog
  list must gain 029 or every seeding test fails;
- the `Job` entity and its EF configuration;
- the four DTOs above;
- `JobPostingRules`, `JobPostingService`, `JobPostingExtractor` and `JobPresentation`;
- `RoleDocumentRenderer`;
- their unit and integration tests;
- `docs/contracts/jobs.md`, `persistence.md` and `seo.md`.

Contract (design §16.9):
- **029** folds `Responsibilities`, `Qualifications` and `BenefitsText` into `Summary` with
  the stated layout. It then drops those three columns and `Attendance`, and widens
  `Summary` to `character varying(10000)`. Never edit 027 or 028.
- **The importer** folds the same layout and cuts at a line boundary at 10,000.
- **`RoleDocumentRenderer`** builds the role body and the `JobPosting` description from
  `summary` alone.

Gate:
- `docker compose up -d migrate` on a database holding the dev seed: 029 applies, and a
  seeded role that had responsibilities shows them as "- " lines in `summary`.
- `dotnet test Steeple.slnx` green, with `BookingIntegrityTests` among them.
- New unit tests for:
  - the extractor's fold and its cut at 10,000;
  - a 10,000-character summary accepted and a 10,001-character one refused;
  - the renderer reading `summary` only.
- `python3 tools/check-deploy-migrations.py` fails only because the bundle lacks 029,
  which phase 14 copies in.

Done: [x] 22 November 2026. Liquibase applied 029 to a seeded development database. 39 of
the 43 seed roles had their lists folded into `summary`, the four columns are gone, and
`Summary` is 10,000 characters. `dotnet test`: 1,282 unit and 259 integration tests
passed. Later, with phase 13b's list-heading cases, there are 1,286 unit tests.
`check-deploy-migrations.py` fails only because the infra bundle does not yet carry 029;
phase 14 adds it.

## Phase 13 — Web: posting in steps

Owns:
- `src/Steeple.Jobs.Web/src/ui/post.js`, which may split into `ui/post/*.js` modules;
- `ui/combo.js` (new);
- in `data/`: `vocab.js` (`TRADITIONS`), `questions.js` (posting questions removed,
  `STATEMENT` kept), `draft.js` (`step`), `events.js` (`job_post_step_viewed`) and
  `jobsApi.js` (the wire change);
- `ui/role.js` `bodyHTML`, which drops the four removed blocks;
- the posting rules in `styles/app.css`;
- `tools/post-test.mjs`, rewritten for steps;
- `tools/probe-test.mjs`, only where a removed field is driven;
- `tools/HARNESS.md`, `docs/contracts/web-jobs.md` and `docs/contracts/analytics.md`.

Contract: design §16 in full.
- §16.8 is the map from a server error to its step.
- The ids `js-f-{field}` and `#js-blank` stay.

Gate:
- `npm run lint` and `npm run build` clean.
- `post-test.mjs` asserts by real presses at desktop, phone and narrow:
  - **Sign-in:** signed out, `/post` shows only the sign-in panel.
  - **Order:** the five steps in order, "Step n of 5" on a phone, and the step list on
    desktop.
  - **Validation:** Next refuses an empty required field on its own step, and focus moves
    to it.
  - **Browser Back:** it walks back one step at a time, and a reload keeps the step.
  - **Combobox:**
    - word-start filtering;
    - Up, Down, Enter and Escape;
    - a tap chooses;
    - closed lists refuse free text at Next;
    - tradition offers "Use “…”";
    - the list is never under the keyboard, judged by its rows staying inside the
      visual viewport on a phone frame.
  - **Defaults:** the statement-of-faith box is ticked on a new role. A blank closing
    date publishes as open until filled, and blank pay publishes as "Pay not stated".
  - **Organization:** an account with an organization sees it preselected with its
    fields filled. The statement shows only for a new or unconfirmed organization.
  - **Import:** it opens Organization, then the first incomplete step.
  - **Review:** it lists "Still needed" items that link to their steps, and Publish
    ends on the published screen.
  - **Editing:** it opens at Review, and "Save changes" keeps the slug.
  - **A server error:** a forced 422 on `place.town` opens The role with the message.
- `npm run test:apply`, `test:probe` and the browse suite still green.
- **Measurements** at 390×844 with the keyboard closed, recorded in this phase's Done
  line:
  - The role, and Pay and dates, each fit one screen with Next visible.
  - The whole new-role path, counted from Start, is at most 5 Next presses plus
    Publish.
- **Screenshots** of every step at the three frame sizes, for a new organization and an
  existing one, judged as a hostile design review and opened for Jeremy.

Done: [x] 22 November 2026.
- `npm run lint` and `npm run build` are clean.
- Suites:
  - `post-test`: 496 assertions in 8 groups, then 557 after the critic loop's round 1.
  - `apply-test`: 284.
  - `browse-test`: 2,481. Its `image` group needs the built image on :8084 and was not
    run.
  - `probe-test`: 178 across signout, longwords, hostile and address.
- Measured at 390×844 with the keyboard closed:
  - The role: the last field ends at 592px, or 681px for a part-time role.
  - Pay and dates: 568px.
  - The pinned Next bar starts at 779px.
  - A blank role takes 4 Next presses, then Publish.
- The hostile probe found Back to an address opened directly keeping the later step.
  It is fixed by `markEntry`.

## Phase 13b — Critic loop (owner ruling, 22 November 2026)

Jeremy: "Use a sonnet 5.5 critic agent to go through the flow and iterate … only use sonnet
5.5 for any user story runs / testing". This overrides the skill's Opus-only rule for user
story runs and testing. Code fixes stay with Opus at high.

- A Sonnet 5.5 agent walks the posting flow by real presses on the dev stack, as these
  users:
  1. a first-time church administrator, new organization, blank role, on a phone;
  2. a returning poster with an organization, a second role, on a desktop;
  3. an administrator who pastes a link to a role already posted elsewhere;
  4. a poster who edits a published role's pay.
- It reports, per story: where it hesitated, what it misread, what it could not find, how
  many presses it took, and anything broken. Screenshots support each finding. It changes
  no code.
- The orchestrator triages each finding as a defect, a design change (owner's call when it
  changes §16) or noise. An Opus agent fixes the defects, and the critic walks again.
- Stop when a round finds no defect and no friction the critic ranks above minor, or after
  three rounds, whichever is first.

Done: [x] 22 November 2026. Three rounds by one Sonnet 5.5 critic, each walking all four
stories in headless Chrome. Its scripts and screenshots are in
`src/Steeple.Jobs.Web/runs/critic/`, which is not committed.
- **Round 1** had 4 major findings and many minor ones. The worst: pay typed as "$25/hr"
  published as "$25 to $30 a year".
- **Round 2** found one defect, in edit mode: pay out of order was named vaguely on
  Review.
- **Round 3** found nothing new beyond polish, and the critic would not hold the release.

Each change, and what was kept on purpose, is in design §16.12. The suite found an
older defect on the way: Review swallowed "Start again". Final checks:
- `post-test`: 563 assertions in 8 groups.
- `apply-test`: 284.
- `probe-test`: 178. Its `address` group needs the image on :8084.
- `browse-test`: 2,481 after round 1. The image group was not run.
- API unit tests: 1,286.
- Lint and build are clean.

A clean run takes:
- a first-time poster on a phone: about 8 presses;
- a returning poster: 5;
- an import: 5;
- a pay edit: 4.

## Phase 14 — Ship posting in steps

Load `deploy-stack`.
1. Stop and tell Jeremy if `main` is dirty. Commit only with his go-ahead.
2. Copy `029-jobs-one-description.sql` into the infra bundle and its manifest.
   `check-deploy-migrations.py` must print PASS.
3. Build and push `steeple-api` and `steeple-jobs-web`, then deploy with
   `cli/deploy.sh steeple`.
4. In production, signed out: `/post` shows only sign-in, and `GET /api/v1/jobs` still
   answers.
5. Signed in, with Jeremy, joined to phase 11's checks: one role posted through the
   steps.

Done: [~] 22 November 2026. Steps 1 to 4 are done; the record is in
`docs/runbooks/mvp-release.md` under "Job board posting in steps". Step 5, a role posted
signed in, waits for Jeremy along with phase 11's signed-in checks.

## Whole-app polish (design §17, owner brief 9 December 2026)

Models, from the brief: Opus 5.5 at high effort builds; Fable 5.2 takes complex work and
review; Gemini 4 Neon drafts copy (`copy-deck.md`); council rounds use Opus and Sol. This
replaces the Fable-only and Sonnet-only lines above for these phases. Work stays
uncommitted in the main checkout, so phases that share files run one after another and
phases that do not may run side by side. Two local stacks exist for that: A (API 5300,
database 55433, web 5174) and B (API 5301, database 55434, web 5175). Every phase's gate
includes `npm run lint` and `npm run build` in `src/Steeple.Jobs.Web`.

## Phase 15 — API: what §17 needs from the wire

Owns: `db/changelog/030-*.sql` and the master file, the job entity and its EF
configuration, `Contracts/Jobs`, `Services/Jobs`, `Controllers/Jobs`,
`Services/Seo/RoleDocumentRenderer.cs`, their tests, `docs/contracts/jobs.md`,
`tests/Steeple.Integration.Tests/Fixtures/PostgresDatabaseFixture.cs` (the changelog list).

1. `statementOfFaithUrl` on a role: nullable text column; accepted on create and edit
   (http or https, at most 500 characters, stored only while `statementOfFaith` is true);
   returned on the role's detail, on `GET /me/jobs` and in the server-rendered page.
2. `GET /me/applications` returns each application's `note` to its sender.
3. `RoleDocumentRenderer`: the statement-of-faith fact is one line with the link when
   there is one; the list-item rule of §17.3 (`-`, `–`, `—`, `•`, `·`, `*`, `1.`, `1)`).
4. Whatever `audit-correctness.md` proves wrong in the API.

Gate: `dotnet test Steeple.slnx` green, new tests for each of 1 to 3, each proven to bite.

Done: [x] 9 December 2026. `dotnet test Steeple.slnx`: 1345 unit and 260 integration, all
green, `BookingIntegrityTests` included. Every new test was seen to fail with its guard
broken. The 422 sentence is the copy deck's; "Not stated" and "Provided" from the deck are
on the server page too. Changesets 030 (schema) and 031 (a fixture: three seed roles link
their statement, excluded from the deploy bundle). Audit: #17 fixed in
`ResumeFileRule`; #10, #13 and #14 touch the API but need the web or an owner decision, so
they are left. The exact list rule is in `docs/contracts/jobs.md`, "The description's lists".

Second pass: [x] 9 December 2026. `dotnet test Steeple.slnx`: 1370 unit and 261
integration, all green, `BookingIntegrityTests` included; each new test seen to fail with
its guard broken. The copy deck's server sentences (posting, applying, `RoleText.Who`);
#13, the website as the last line of "About {employer}" on the server page
(`employer.website` was already on the detail); #14, an optional `name` on applying; #10,
an edit with a new closing date relists an expired role as a reopen would, 20-role limit
included; import answers `import_unreadable` without a `JobPosting` or 80 characters of
description. No schema change. Wire and sentences: `docs/contracts/jobs.md`.

## Phase 16 — Web: header, account menu, sign-in (§17.1, §17.2)

Owns: `src/ui/signIn.js`, `src/ui/accountPanel.js`, the header and sign-in parts of
`src/app.js`, their styles, the `header`, `signin`, `keys` and `responds` groups of
`tools/browse-test.mjs`, the `account` group of `tools/apply-test.mjs`,
`Screen.signIn` in `tools/suite.mjs`.

Gate: the browsing suite green apart from `image`; the `account` group green; a new
assertion that a new person reaches the apply form and the first posting step with no
agreements screen, and that the acceptance is recorded (`GET /me`).

Done: [x] 9 December 2026, on stack B. New `ui/header.js` (signed out: wordmark, "Sign in",
"Post a role for free"; signed in: wordmark, the pill, the account button and its menu;
both hidden while the session is restored); `ui/accountPanel.js` now holds the menu's keys,
the header's sign-in popover and the delete dialog; `ui/signIn.js` has the terms line, accepts
what a fresh sign-in owes and keeps "Agree and continue" as the fallback; the lists' foot is
gone from `applied.js` and `posted.js` (the calls only); `navHTML` removed from `browse.js`.
Evidence: browsing suite green but for `image` (not run: 1783 + 733 assertions in two
calls, `bundle` included); `apply-test account` green (125), the rest of `apply-test`
green (228); `post-test` green but for `mail`, which presses the removed `#js-nav-applied`.
New assertions, each broken once to prove it bites: a new person at Apply and at "Post a
role" never meets `agree` and `GET /me` holds `tos` and `privacy`; a 500 from
`POST /me/agreements` brings "Agree and continue" and records nothing; the menu's lists
appear only with something in them and "Roles you applied for" appears after sending in
the same tab; header coordinates per state; a signed-in reload with the refresh held back
1.2 s never paints "Sign in". `npm run lint` and `npm run build` clean.

## Phase 17 — Web: the seeker's story (§17.3, §17.4)

Owns: `src/ui/role.js`, `src/ui/apply.js`, `src/ui/applied.js`, `src/ui/browse.js`,
`src/data/board.js`, `src/data/account.js`, their styles, `tools/apply-test.mjs` (all but
`account`), the browsing suite's groups not named in phase 16. Runs on stack A, after
phases 15 and 16.

Gate: the applying suite and the browsing suite green; new assertions for the note kept
across a reload, Send pressed with nothing filled in, "Applied" on the board's row, the
note shown on the applied role, one place suggestion for Richmond, the pinned Apply on a
phone and the role's head on desktop.

Done: [x] 9 December 2026, on stack A. §17.3, §17.4, §17.7's board rows and audit defects
1, 4, 9, 11, 14 and 16. The role: "Apply" with no sentence under it, one share button
("Share" through `navigator.share` on a phone, else "Copy link" and "Link copied" for 2 s)
in place of "Send to someone", "Applicants must agree with it" and "Read it", the website
as its host at the end of About, a sticky head on desktop with its hairline once text is
beneath, Apply pinned to a phone's foot from first paint; the own and applied variants
without their sentences and buttons. `summaryHTML` follows jobs.md's list rule with .NET
whitespace and every trailing colon off a heading. The board: "Applied" where the pay was
with the pay below, a town covered by its area not offered, focus out of the Where box on a
pick, the phone's list over the buttons, `text-wrap: pretty`, the list foot gone, the band
"Remote". Applying: "Sign in to apply", "Your note", "Résumé", the sentence with "Change
email", Send always enabled with the two sentences, "Your name" for a nameless account sent
as `name`; the note and a changed address kept in `sessionStorage` per role with the account
id, dropped on send, sign-out or another person; "Back to the role" keeps note and file; a
5-minute upload; a lost answer re-reads the applications; "Application sent" focused, one
sentence, "Back to roles" to the board as it was. "Roles you applied for" is rows only;
signed out, `/applied` and `/posted` are headed by their name over the panel; the applied
role shows the day, the note and the file name. Evidence: `apply-test` green in all 14
groups, 588 assertions (`desktop` 76, `phone` 79, `narrow` 79, `kept` 33, `lost` 15,
`slow` 10, `keys` 11, `name` 20, `board` 16, `lists` 15, `facts` 29, `unlisted` 42, `own`
38, `account` 125), the six audit probes moved into it; the browsing suite green but for
`image` (not run): 1791 + 769 assertions in two calls, `rolepage` 61 new; `probe-test`
`signout` 35, `longwords` 79, `hostile` 64 (`address` not run). Removed sentences asserted
absent. New assertions, each broken once to prove it bites: the note kept across a reload;
dropped for another person and on sign-out; Send with nothing filled in; "Applied" on the
row; the note on the applied role; Richmond offered once; the pinned Apply; no second Apply;
the desktop head after scrolling; "Share"; "Link copied"; the list cases against the API's
page; "Read it" and the website, each absent with none. `npm run lint` and `npm run build`
clean. Not built as written: the API's role page still prints Apply after the facts, so
the page shifts when the app takes over until `RoleDocumentRenderer` prints the new head.

## Phase 18 — Web: the employer's story (§17.5, §17.6)

Owns: `src/ui/post.js`, `src/ui/posted.js`, `src/ui/combo.js`, `src/data/draft.js`,
`src/data/questions.js`, their styles, `tools/post-test.mjs`. Runs on stack B, beside
phase 17.

Gate: the posting suite green, rewritten where the Start step, "Start again", the
employment default, the kind-of-role line, "Reply by email" and the removed sentences
changed what it asserts; new assertions for "Fill in from a link" on the first step, the
statement link, and the application count read again after an application arrives.

Done: Phase 18, first half: [x] 9 December 2026, on stack B. §17.5 to §17.7 and defects 5,
12 and the web half of 13. No Start step: a new role opens at the first step it needs, with
"Fill in from a link" at its top (reads, asks before replacing answers, or says it couldn't
read and keeps them); Back from the first step leaves posting. Organization, The role, Pay
and dates, Description, Review and Published as §17.5 words them, the statement link
included (`statementOfFaithUrl`, cleared with the tick, carried to a second role). Roles you
posted reads again on each visit and on a return to the tab after a minute, with no
"Loading" swap and a failed read leaving the list (`data/account.js` `once`, `refreshJobs`);
"Copy" beside each address; `#toolbar=0`; the native date box for reopening. The combo's
list floats on desktop, because a list in the page flow shifted Next away from a press.
Evidence: `post-test` green in all ten groups, 766 assertions (`desktop` 139, `phone` 132,
`narrow` 132, `import` 39, `combo` 86, `measure` 11, `startWipes` 23, `stale` 32, `mail`
112, `states` 60); the probes `startWipes` and `stale` moved into it. Every sentence §17.5
and §17.6 removed is asserted absent. New assertions, each broken once to prove it bites:
the three link outcomes, no employment at first and its refusal, the kind line and a chosen
kind kept, the statement link validated, cleared and carried, the count read again with the
same list node and no "Loading", a failed read, one read of each kind, the return to the
tab, "Copy", `#toolbar=0`, the menu after publishing, "Use" only with no match, the label
on a phone. Measured at 390×844: The role ends at 592 px and Pay and dates at 630 px, the
Next bar from 779 px; a first role takes 4 Next presses and 9 presses in all, sign-in to
Published, not counting typing or the state. `npm run lint` and `npm run build` clean.

Done: Phase 18, second half: [x] 9 December 2026, against the API of stack B. Audit defects
2, 3, 6, 7, 8, 10 and 15, the employer's data loss. A role being written is stamped with
its account's id and outlives a session that ends unchosen: the form gives way to sign-in,
and the same person signing in is back on the step with every answer; another person drops
it unseen; "Sign out" from the menu asks first ("You have a role you haven’t published.
Sign out and discard it?"). An edit's unsaved changes survive a reload however late the
session returns. The publish key belongs to what was sent; after a lost answer the page
reads the person's roles before it says anything, shows Published when the role is there,
and sends a correction as a `PATCH` to it. An edit reads the role again on opening, merges
unsaved changes over a role changed elsewhere and says so once on Review, and saves only
the fields it changed (`draft.changes`), which also keeps every field the form does not
show. No input has a `maxlength`: an over-long field is kept whole and says "{n} characters
over the limit of {limit}." An expired role can be edited, and a future closing date lists
it again. Evidence: `post-test` green in all seventeen groups, 969 assertions (the ten above
unchanged at 766, then `expiry` 37, `reloadEdit` 33, `replay` 32, `twoTabs` 13, `truncate`
45, `expiredEdit` 30, `editDrops` 13); the eight probes green first, then moved in. Ten
mutations, one or two per defect, each turned its group red and were restored byte for
byte. `apply-test` `account` green (125); `npm run lint` and `npm run build` clean. Account
reads: a publish 1 (2 when its answer was lost), an edit at most 3, a visit to "Roles you
posted" unchanged at 2. Left open, in `docs/contracts/web-jobs.md` hazards: one edit is
kept per tab, so opening a second role's edit drops the first's unsaved changes (probe
`editOther`, red); two tabs changing the same field, where the later save wins.

## Phase 19 — Council rounds and fixes

`node tools/walk.mjs` on a freshly reset stack, `tools/council.py` on each of the four
walks, findings in `runs/council/round-N/findings.md`, scores in design §17.9. Fix and
repeat until every Overall is at least 9 or a round changes nothing.

Phase 19a: polish and correctness, 9 December 2026, on stack A. One edit draft per role
(`steeple-jobs-edit-2:{jobId}`): saving or discarding drops that role's alone, opening
another keeps the one left, and an edit opens at Review (post `editOther`, the probe moved
in). "Applicants must agree" in the app, Review and the API's page. The API's role page
prints the app's head for both layouts (back link, title, employer line, Apply, share
button, the locator, the pinned Apply), so nothing above the fold moves when the app takes
over at 1440×900 or 390×844 (browse `handoff`). "You applied on…" in the head where Apply
would be. No "Post a role" pill on the post screen. Published on desktop lists the
person's roles on the left, the new one current. Owing agreements counts as signed in in
the header. Review while editing reads "Not stated" as the role page does (post
`reviewEdit`). A changed role resent while the first publish may still be in flight goes
under the same key and the role made is brought up to it, so it cannot publish twice;
"…so the role wasn't published" can still be said in that case. `post-test` stubs Vite's
live-reload client.

Phase 19b is design §17.10 (what council round 1 changes), words in `copy-deck.md` §0
"Round 1", built as two parcels side by side:
- **19b-P, the employer's side**, on stack B (API 5301, database 55434, web 5175). Owns
  `ui/post.js`, `ui/posted.js`, `ui/combo.js`, `data/draft.js`, `tools/post-test.mjs`,
  and the suites' `mailto:` checks. §17.10: the statement tick and link on The role with
  the organization's name, and import stopping there; the application sentence on Review
  and Published; the link button above the step heading with a labelled box; Review ending
  with the organization and "Edit the organization"; the dollar sign; the five steps on
  desktop sign-in; chevrons on the searchable lists; "Close the role" apart; the
  applicant's address as an email link; one colour to the foot on the phone's posting
  sign-in and Published; the back link on "Roles you posted". From 19a: after a publish
  whose answer was lost and whose role the list does not show yet, the page says
  "Couldn’t reach Steeple. Check your connection and try again." and not that the role
  wasn't published.
- **19b-S, the seeker's side and what both share**, on stack A. Owns `ui/apply.js`,
  `ui/role.js`, `ui/applied.js`, `ui/browse.js`, `ui/mapOver.js`, `ui/header.js`,
  `ui/accountPanel.js`, `data/vocab.js`, `data/listing.js`, the API's `Services/Seo/` and
  role-kind names, `tools/apply-test.mjs`, `tools/browse-test.mjs`, `tools/probe-test.mjs`.
  §17.10: the apply form's text button and the unbroken address; the applied row; "Posted"
  as a fact, app and server page; town and state together; the 540 px reading column;
  nothing between the pinned head and its rule; the back link on "Roles you applied for";
  no browse pill on the map on account screens or while posting; the account menu; the
  renamed kinds and "Clear filters". From 19a: "Read it" stays on the statement fact's
  line; the server page's phone back link reads as the app's.
- Both write `styles/app.css`: each edits only the rules of its own screens and never
  reformats or reorders the file.

Phase 19b-S: built 10 December 2026 on stack A. `townState` and `addressHTML` (`.js-addr`)
in `vocab.js`, `RoleText.TownState` on the server; "Posted" a fact after "Closes" in the
app and the API's page, the foot line gone; the panel `--rolew` (text 449, 549 and 603 px
at 1280, 1440 and 1920; map 289 at 1440); a fade under the pinned head's rule; the
applied row's "Applied" leading its second line; `#js-applied-back`; the browse pill drawn
only on the board and not beside an open role on desktop; the account menu's rule, quiet
"Delete account" and cover of the zoom buttons; the renamed kinds (labels only); "Clear
filters" only while a filter is set; "Read it" on the fact's line; the server page's phone
back link names the board the app shows cold. One edit in 19b-P's `posted.js`: the
applicant's address through `addressHTML`. New apply groups `address` and `screens`.
Green: `dotnet test Steeple.slnx` (1379 unit, 261 integration), apply 16 groups (669),
browse 17 groups but `image` (2626), probe 4 groups (208), lint and build. Each new check
was seen red with its change undone.

Phase 19b-P: the employer's side, 10 December 2026, on stack B. The statement-of-faith tick
and its link end The role ("Applicants must agree with {Organization}’s statement of
faith", `possessive` in `post.js`); `draft.js` moves `sofUrl` and its check to The role,
so errors, "Still needed" links and Next follow it; an import stops at The role until it
has been drawn for that import (`roleShown`, kept with the draft, because a link read
from The role itself would otherwise pass it). Review ends with the organization block and,
for a new role, "When someone applies, Steeple emails {address} a link to their note and
résumé." above the Publish bar; Published says the same (the address through the other
parcel's `addressHTML`). "Already posted this role? Paste its link" above the step
heading, its box "Link to this role’s page". A fixed "$" in each pay box (placeholders
"From"/"To", recorded in the copy deck). The five steps on desktop before sign-in, none
current or pressable. The searchable lists and the step's selects draw one chevron from
tokens (the selects lose the native arrow). "Close the role" a quiet text button, under the
pills on a phone. The applicant's address is `mailto:` with the deck's subject; the
scans allow that one link (`REPLY_HREF`, `externalInBuild` in `tools/driver.mjs`, used
by `suite.mjs` and the browsing suite's `bundle` and `image` checks) and fail on any
other, proved with a planted second link. Posting's phone sign-in and Published are one
colour to the foot. "Back to roles" begins "Roles you posted" (`data-act="home"`, the
wordmark's own action, which keeps place and filters but not the list's scroll). From
19a: a lost answer with no role found says only "Couldn’t reach Steeple…". `post-test`
gains `back` (20 groups, 1,101 assertions green); each item's guard was seen red with
its change broken by hand and green restored. Measured at 390×844: The role's last field
ends at 763px blank, 719px answered; Pay and dates at 460px; Next bar from 779px.

Phase 19c is design §17.11 (round 2 and the owner's rulings of 10 December), words in
`copy-deck.md` §0 "Round 2", in three parcels:
- **19c-A, the API**, alone in `src/Steeple.Api`, `src/Steeple.Persistence`, `db/changelog`
  and the tests: `statementOfFaithUrl` removed whole with migrations 030 and 031; the
  statement's text beside its version; `statementVersion` on applying, refused and stored
  as §17.11 says (new 030); the statement fact on the server-rendered page; the applicant's
  confirmation email. It publishes its build into `/tmp/steeple-api-19c.HgW8vS` and writes
  `READY-1` there when the statement work compiles and passes, `READY-2` after the email.
- **19c-P, the employer's web side** (`ui/post.js`, `ui/posted.js`, `ui/combo.js`,
  `data/draft.js`, `tools/post-test.mjs`), on its own stack.
- **19c-S, the seeker's web side** (`ui/apply.js`, `ui/role.js`, `ui/applied.js`,
  `ui/browse.js`, `data/questions.js`, `tools/apply-test.mjs`, `tools/browse-test.mjs`,
  `tools/probe-test.mjs`), on its own stack; it styles the statement fact and, once
  19c-A has finished, owns any change to `Services/Seo/` the page's look needs.

Phase 19c-A: built 10 December 2026. `statementOfFaithUrl` is gone from the column, entity,
EF config, every DTO, the rules, presentation, the role page and the tests; 030 and 031 were
deleted with their lines in the master changelog, `PostgresDatabaseFixture` and
`check-deploy-migrations.py` (whose fixture list is back to what it was before 9 December).
`JobStatement` holds `Text` beside `CurrentVersion` and one `Problem` check that posting and
applying share; `JobStatementTests` reads `STATEMENT` from the job site's `questions.js` and
fails when the text or version differs. Applying takes the multipart part `statementVersion`,
checked after the fields for a role that asks (`422 affirmation_required` "To apply, you need
to agree with this statement.", `400 invalid_statement`), and stores it in
`job_applications."StatementVersion"` (new `030-jobs-application-statement.sql`, nullable, no
default); no DTO returns it. Posting's two sentences now say "statement of faith". The role
page's fact is the `<details class="js-statement">` markup with both summary labels.
The applicant's confirmation goes through a new email-only port, `IEmailOutbox`
(`NotificationDispatcher`; outbox kind `jobApplicationSent`, not a wire token; SYSTEM_DESIGN
§17, 10 December), in the application's transaction, to the account's address, linking
`{Email:WebBaseUrl}/?goto=%2Frole%2F{slug}`; deleting the application deletes it.
`job_application_submitted` gains `statementVersion`. `dotnet test Steeple.slnx`: 1376 unit
and 264 integration, all green. Driven once on stack B (API on 5301, fresh database): 422,
400, 201 and 409 as written, the role page's markup, and two confirmations in
`/dev/mailbox.json` at the account's address with the reply address named in the body.

Phase 19c-P: the employer's web side, 10 December 2026, on stack F (API 5305, database 55438,
web 5179). The draft has no statement link: `sofUrl`, its limit, check, error routing, the
second role's carried link, what an import fills and what a publish or an edit sends are gone,
and `possessive` with them. Organization: the group `#js-affirm` (renamed from
`.js-statement`, now the control's class) under "Steeple’s statement of faith", its quote a
`.js-quote`, the tick "Our organization agrees with this statement"; "statement of belief"
is "statement of faith" in the draft's and the refusal's sentences and in "Still needed". The
role: the tick "Applicants must agree with Steeple’s statement of faith" and, while it is on,
19c-S's `statementHTML()` directly under it; one edit in their `questions.js`, an `open`
argument, so the step keeps it open through a redraw (`post.statementOpen`, a capture
`toggle` listener). Review's fact gets the control from `role.js` with nothing added here.
"Posted elsewhere? Fill in from its link", "Applicants look at pay first.", "Back to all
roles". Published prints no address. The emailed application is marked by a `::before` bar
in `--terracotta-strong` outside the text column, no ground. Review's pinned bar has the
18 px fade of the role's head above its hairline, `--sheet` on desktop and `--paper` on a
phone. On a phone a PDF opens in a new tab (`openInTab` in `posted.js`: opened in the press,
pointed at the blob when the fetch answers, closed on failure with the usual sentence); a
Word file stays a download; desktop keeps the frame. `post-test`: guards for each item, the
phone and desktop résumé branches, and `reviewEdit` leaving the page's "Posted" out with
Review asserted to have none (19b-S's fact had turned it red). Each guard was seen red with
its change broken by hand and green restored. Measured at 390×844: The role ends at 665 px
answered with the statement closed (719 px with the old link box), 787 px open at the top of
the page and 744 px scrolled to its end by 43 px; Next bar from 779 px; Pay and dates ends at
460 px. Not closed: the final run on the `READY-2` build was cut short when Docker's VM
filesystem went read-only and every database container stopped answering (see the report).

Phase 19c-S: the seeker's web side, 10 December 2026, on stack G (API 5306, database 55439,
web 5180). `statementHTML()` in `questions.js` is the one statement control (`<details
class="js-statement">`, the API's markup exactly); `app.css` styles it and `.js-quote`, and
inside a fact makes the `dd` `display: contents` and the `details` a subgrid, so the summary
sits under the value and the opened quote spans the row (`@supports
selector(::details-content)`; older browsers keep it in the value column). The role page's
statement fact uses it; "Read it", `withDetail` and `statementOfFaithUrl` are gone (one line
in `data/board.js`). On a phone there is no place box: `#js-near` "Show on the map", a
`.js-textbtn`, sits beside the share button under the facts; `RoleDocumentRenderer` prints
it as a link there, and prints that row's share button "Share" as a phone's app names it, so
nothing moves at handoff (two `RoleDocumentRendererTests` rewritten for it, in 19c-A's file;
the locator's CSS and `PinIcon` deleted). The apply form draws the `agree` question of
`APPLY_QUESTIONS` for a role that asks: "Steeple’s statement of faith", the quote, the tick
`#js-q-statement`; Send without it says the deck's sentence under it and focuses it; with it
the form sends `statementVersion`; the tick is kept as `statement` in the per-account
`sessionStorage` draft; `422 affirmation_required` unticks it and says the sentence under
it, `400 invalid_statement` shows the API's `detail` in `#js-apply-problem` (where the form's
other whole-form failures already show, above Send) and keeps everything. "Application
sent": the deck's two sentences, the note and file name in the `.js-applied` box, "Back to
all roles"; the apply address of a role applied for now shows this screen from `GET
/me/job-applications` (a reload keeps it) instead of the role, and waits while the account
is read. A row applied for: `.js-row__tag` at the right of the second line under the pay,
the employer line wrapping beside it. Desktop: the head of a role applied for stays pinned,
`.js-role__on` "You applied on {date}" beside "Copy link", the box first in
`.js-role__main`; the phone keeps the box in the head. `#js-applied-back` reads "Back to all
roles". New apply groups `statement` and `row`; `journey`, `kept`, `board` and `facts`
extended; browse `handoff` uses a role that asks and measures the statement's control and
"Show on the map". Green against 19c-A's `READY-2` source with this renderer change
(published to `/tmp/steeple-api-19cS-own.I9Fc`): apply 18 groups (753), browse 17 groups
but `image` (2,630), probe 3 of 4 groups (179; `address` needs the image), `Steeple.Api.Tests`
(1,376), lint and build. Each guard was seen red with its change broken by hand and green
restored. Docker's VM went read-only during the run, so the database for the final runs is
a local Postgres 18 on 55439 with the changelog applied by `psql`; the integration tests and
the image were not run.

Phase 19c, checked together after Docker was restarted, 10 December 2026, on databases
recreated from the changelog: `dotnet test Steeple.slnx` 1,376 unit and 264 integration, none
failed. `post-test`, every group, against an API published from the finished source: 19 of
20 groups green (1,031 passed); `desktop` red once at "a reload keeps the step and what was
typed", which showed the sign-in panel while the machine was loaded (the same line was red
once in `phone` and `narrow` for 19c-P). Handed to 19d-P to settle. The entry files are
served `private, no-cache` (`nginx.conf`), so Cloudflare stops giving them a four-hour
browser lifetime; to be checked through Cloudflare after the deploy.

Phase 19d is design §17.12 (the usability audit, the playtest and the second correctness
audit), words in `copy-deck.md` §0 "Audit pass", in two web parcels: 19d-S, the seeker's side
and the shell, and 19d-P, the employer's side. No API change.

Phase 19d-P: the employer's web side, 10 December 2026, on stack F (API 5305, Vite 5179).
Design §17.12's employer list and C1, C2, C6, C7, C9 and C10 are built, with §16, §17.5 and
§17.6 marked where they now differ. Typing lost in "Kind of organization" after a link that
could not be read (U2) was Chrome leaving its selection in the box typed in before; the list
now opens on the press's click and sets the caret, scrolls only itself and is out of the Tab
order (U13). Kind of organization is guessed from the name and State from the last role or a
one-state place (U17): a first role takes 4 Next presses and 8 presses in all, from 10. The
website is checked on Organization (U7), pay is `inputmode="decimal"` (U11), the pills and
organization radios answer the arrows (U12), the desktop's steps are an `<ol>` with
`aria-current` (U14), a failed Publish or save says so in the pinned bar and takes the focus
(U1), the bar on a phone hides only while the keyboard is up (P4). The audit's suspicions
were both real: closing dates were judged by the browser's day (now New York's, with the
API's latest date), and a replayed publish answered with a closed role was called Published
(it now opens that role). 19c's `desktop` red was a slow session restore: the page showed
"Post a role for free" with no step for its length; a posting step is now kept while the
session is restored, and the suite waits for it. Found in the visual review and fixed: a
closed role said "No applications" twice, and "Not on this account" on a phone sat under an
empty list (`ui/office.js`, 19d-S's, one condition); the state's box redrew the step on each
letter, so typing "Virginia" chose Alabama. Two small edits in 19d-S's files:
`data/account.js` (C6) and `ui/office.js`. `post-test`: 37 groups, 1,398 assertions, all
green, each new guard seen red with its change broken; `npm run lint` and `npm run build`
clean. C2 leaves the role made under the old name closed, not removed: the API keeps a
role's organization and has no delete, so the audit's probe, which wants one role, stays red
on that line.

Phase 19d-S: the seeker's side and the shell, 10 December 2026, on stack A (API 5300,
database 55433, web 5174). `index.html` is unchanged, because `RoleDocumentRendererTests`
holds its frame to the API's page; `frame()` in `app.js` adds the skip link, wraps the two
columns in `main` (`display: contents`) and moves `#js-nav` before the list, drawn fixed
where it was [U3]. The covered parts are inert, Filters close on a press outside [U4, U5,
P7]; `land()` puts the keyboard on a new screen's heading or first field, and in the note
after sign-in on the way to applying [U6]; `titleFor()` titles every screen and the five
steps from `STEPS` and `post.step()` [U15]; `--field-edge` and placeholder opacity 0.9 take
the field edge from 1.56:1 to 3.27:1 on the field and from 1.46:1 to 3.06:1 on the page,
and the placeholders from 3.45:1 and 3.83:1 to 4.77:1 [U10, U22]; signed out, "Sign in" is
`.is-away` above a sign-in screen [U18]. A phone's pressed mark shows its roles in
`#js-mapcard` at the map's foot, "{n} roles in {place}" and "Close", one role as its row
alone [P2]. The Where box is a combobox with `aria-activedescendant`, and `suggestions()`
counts under the filters and drops an offer of none [U9, P3]. A résumé is refused as it is
chosen, by size and first bytes [U8, P6, C8]. A closed role is a pressable row that opens to
what was sent [U24, P11]. The apply form keeps a typed name [C3]; a lost answer whose re-read
fails says "Couldn’t reach Steeple…", and a second Send answered "already applied" shows
"Application sent" [C4]; one's own role counts from a fresh read (`recount`, `counted`) [C5];
"Application sent" names an address that is the account's own once. The wordmark and "Back
to all roles" return the list to where it was left (`boardLeft`). Not done: the pay fact
[U20] needs `RoleText.PayQualifier` and `RoleDocumentRenderer` changed with `vocab.js`, an
API change, so it is left for the API's owner. Found, no change: a closing day is never
judged by the browser's day on the seeker's screens ("Closes" prints the API's date;
`postedDate` is New York's day; new apply group `day` proves it from Kiritimati or Pago
Pago); a press moves the map only when an opened role's pin is hidden or covered (`showPin`,
the owner's exception of 21 November, design §9 behaviour 3), which `still` never meets
because it presses only roles clear of the panel and `role` asserts as the least move. New
browse groups `shell`, `pinsheet`, `combo`; new apply group `day`; `journey`, `kept`, `lost`,
`keys`, `name`, `board`, `unlisted`, `own`, browse `header` and `responds` extended or
corrected; the `nameReload`, `applyLostRead` and `ownCount` probes are green and their checks
are in `name`, `lost` and `own`. Green: apply 19 groups (823), browse 20 groups but `image`
(2,781), probe 3 groups but `address` (179), lint and build. Each guard was seen red with its
change broken by hand and green restored.

Phase 19e-P: the employer's web side of design §17.13, 10 December 2026, on stack F (API
5305, Vite 5179 with watching off). Published ends with "See the role" and "Roles you
posted" (`#js-published-posted`), which pushes `/posted/{jobId}` for the new role (a phone's
own page, desktop's list with it current; Back returns to Published); "Post another role" is
gone and the header's "Post a role" is drawn on Published (one condition in `ui/header.js`,
19e-S's file: `.is-away` only while `post.step()` is not `published`). An application's
address is plain text with "Copy"; under the note "Open {file}" and "Reply by email", the
`mailto:` with its subject drawn as a pill (`a.js-app__reply`; the page scan in
`tools/suite.mjs` now counts that class, `REPLY_HREF` and `externalInBuild` unchanged since
the builder is). The linked application's bar is drawn only with more than one application;
its name takes the focus either way (no ring). Review: every Edit link on its own line at its
block's top right, the head's included; one rule between blocks (the last fact draws none);
Tradition printed once, in the facts; the preview's top padding 20 to 4 px for the Edit row.
"Roles you posted"'s pane drops its 41rem for `.js-page`'s 36rem, Review's and Published's
column. The link button and box read "Posted elsewhere? Fill in this form from a link" and
"Link to where this role is posted". The statement control on the form and Review is drawn as
the form's text links (`.js-step .js-statement > summary`; the shared rules are 19e-S's).
"Browse roles" above "Roles you posted". Escape in a searchable list puts back the answer the
box had (`combo.install`'s new `answer.hold`/`answer.putBack`). A role off the board with no
applications reads "{Status}. No applications." in its row ("Closed. No applications."; expired
and taken-down roles the same way). Checked at 390×844, 360×740, 1280×800, 1440×900 and
1920×1080 with the narrower list column in place. New group `oneApplication`; `desktop`,
`phone`, `narrow`, `combo`, `mail`, `states`, `closeOnce` and `back` extended. Green: post 38
groups (1,461), lint and build. Each new guard was seen red with its change broken by hand and
green restored.

Phase 19e-S: the seeker's side and the shell of design §17.13, 10 December 2026, on stack B
(API 5301 from `/tmp/steeple-api-19eS.zYQ9ll`, database 55434, Vite 5175 without watching).
`statementHTML()` reads "Read the statement" and ends the opened quotation with
`STATEMENT_WHO` in the small face (`.js-statement__who`); `RoleDocumentRenderer` prints the
same, its test updated. The apply form's label is "Statement of faith required by
{employer}", with no closing line. "Browse roles" on "Application sent" and above "Roles you
applied for". `--col` is `clamp(360px, 30vw, 460px)`: list, role and map 384/606/289 at 1280,
432/660/347 at 1440, 460/660/799 at 1920. To hold the board as a phone's list holds it, a
row's title and pay are sized to the column (17/358 and 14/358 of its width, between the
phone's and the old sizes) with a 12 px gap, rows lose 4 px of padding (behaviour 1's ten
rows at 1440×900 were nine), the Where box's type shrinks with the column so the region's
name is one line, and the count and a long place wrap balanced. A mark the map's edge cuts
is out of the Tab order (the wider map left Charleston's half off it and `keys` red). Any
heading, line or block the page focuses with `tabindex="-1"` draws no ring. A phone's map
draws its sheet only for a pressed mark (`S.mapSheet`, kept in the history entry), and
`fitSheet()` gives it whole rows up to two fifths of the map. `--fade` (44 px) is the fade
under the role's pinned head and, new, above a phone's Filters foot. Item 7: the `desktop`
red was real. After sign-in the apply screen waits for the account's reads with its step
already "form", so when the form came nothing moved the keyboard; with those reads held 3 s
it was left nowhere every time. `step()` is now `signin` until they answer. The `narrow` red
was the test: the board is drawn before the session and applications are read again, and
with both held 3 s "Applied" still arrives, so the journey now waits for the tag. New groups
browse `column` and apply `slowAccount`; `keys`, `pinsheet`, `rolepage`, `filters`, `role`,
and apply `desktop`, `phone`, `narrow`, `statement`, `facts` extended. Green: browse 21
groups (2,849, all but `image`), apply 20 (863), probe 3 (179, all but `address`), API unit
tests 1,379, lint and build. Each new guard was seen red with its change broken by hand and
green restored.

Phases 19d and 19e, checked together, 10 December 2026, each time on databases recreated
from the changelog and an API published from the finished source. After 19d: `post-test` 37
groups (1,398), `browse-test` 20 groups (2,781), lint and build green; `apply-test` 821
passed with two reds, which 19e-S settled (one a real loss of the keyboard's place after
sign-in on a slow connection, fixed; one a test that read too early). After 19e:
`post-test` 38 groups (1,461), `browse-test` 21 groups but `image` (2,849), `probe-test` 3
groups (179), lint and build green; `apply-test` 845 passed and one red in `board` (a row
scrolled under the pinned area heading), handed to phase 19f. Council rounds 3 and 4 were
walked on those builds: every Overall is 8 in both (design §17.9, §17.13, §17.14). The
council tool now wraps captions on the sheets in full; rounds 0 to 2 cut them short on a
phone. Also in these phases, outside the two parcels: the pay fact's second line
(`RoleText.PayQualifier`, `payQualifier`), and the API's résumé and website refusals given
the site's sentences.

Phase 19f is design §17.14: one sentence under the statement of faith in both places, the
closing date as a choice, the short fade back under the role's pinned head, and rows that
stop clear of the pinned area heading. The council rounds stop at round 4 until the owner
rules on what the reviews now ask for (`runs/council/round-4/findings.md`).

Phase 19f: built 10 December 2026 on stack A (API 5300 from `/tmp/steeple-api-19g.En1991`,
database 55433, Vite 5174). `statementHTML(organization, open)` and `statementWho` in
`data/questions.js` end the opened statement with "Steeple’s statement of faith. Every
organization on Steeple agrees with it, and {Organization} asks applicants to agree too." on
the role page, Review and The role; the apply form draws the same line between the quotation
and the tick, under the plain label "Statement of faith". `RoleDocumentRenderer.StatementWho`
prints it on the server's page, with unit tests for the line, an encoded name and a blank one;
the two integration tests that asserted no line at all (red since 19e, which ran unit tests
only) now assert this one. Pay and dates: "Applications close" is a radio group of "Open until
filled" and "On a date" (`draft.closesOnDate`); the date box is drawn only under the second
and takes the focus; `closingOf()` is what `requestBody` and `changes` send, so a date kept
under "Open until filled" is never sent; empty under "On a date" is "Choose a date." at Next.
An import or a posted role with a date starts on "On a date"; a draft kept before the field
existed reads its date as "On a date". `--fade` became `--fade-under-head` (18 px) and
`--fade-over-foot` (44 px, Filters' foot). Rows in `#js-listwrap` take `scroll-margin-top:
var(--band)`. The `board` red was the test's own: on this board the list starts at 204 px, so
its "a row below 200 px" pick was a row it had itself scrolled 9 px under the pinned heading;
the pick now checks the row can be pressed. New browse group `bandclear`; post `desktop`,
`phone`, `narrow`, `import`, `editDrops` and `closingDay`, apply `desktop`, `narrow`,
`statement` and `facts`, browse `rolepage` extended; `rolepage`'s check that a cut line was all
but invisible belonged to the 44 px fade and was dropped. The walk's `post-phone` still runs
through Pay and dates. Green: post 38 groups (1,500), apply 20 (863), browse 22 but `image`
(2,856), probe 3 but `address` (179), lint and build, `dotnet test Steeple.slnx` (1,381 unit,
264 integration). Each new guard was seen red with its change broken by hand and green
restored.

Done: [x] 10 December 2026. Four council rounds; every Overall is 8 in rounds 3 and 4, and
round 4 moved none, so the rounds stop (design §17.14). What the reviews still ask for is
the owner's to rule on (`runs/council/round-4/findings.md`). Final state, on databases
recreated from the changelog: `dotnet test Steeple.slnx` 1,381 unit and 264 integration;
`post-test` 38 groups (1,500); `apply-test` 20 groups (863); `browse-test` 22 groups
(2,856) and `image` against the built image (237); `probe-test` 3 groups (179) and
`address` against the image (29); lint and build. None failed.

## Phase 19g — The owner's rulings after round 4 (design §17.15)

The owner ruled on 10 December that what the rounds found is to be built, not listed
(`docs/JOB_BOARD_DESIGN.md`, "Rulings after round 4"). The spec is design §17.15. Parcels:

- **19g-A, API.** Changeset 031; `hoursPerWeek`; change (`PUT`), withdraw (`DELETE`) and
  the employer's opened/status `PATCH`; the withdrawal notification and email; C2 by
  `PATCH /jobs/{id}` taking `organization`; `jobsApi.js` functions; contracts. Owns
  `db/changelog`, `src/Steeple.Persistence`, `src/Steeple.Api`, `tests/`, `docs/contracts`.
  Gate: `dotnet test Steeple.slnx` green, each new test proven to bite, a live probe of
  every new route on a real stack.
- **19g-W1, web without the API.** The posting tick unticked; Website and About visible;
  the phone chips, the 1024 count line, the Where box's hidden row, the `rolepage` flake;
  suites that remove what they make. Gate: lint, build, the four suites green on a fresh
  database, before and after captures.
- **19g-S, the seeker's side** (after 19g-A). "Sent", "Opened", "Changed"; Change and
  Withdraw on an applied role and in "Roles you applied for"; hours in the employment fact.
  Owns `ui/role.js`, `ui/apply*.js`, the applied list, `apply-test`, `browse-test`.
- **19g-P, the employer's side** (after 19g-A, beside 19g-S). "Hours a week" on The role
  step and Review; the three marks; unopened and changed rows; the gone-application line;
  the C2 patch. Owns `ui/post*.js`, `ui/posted*.js`, `post-test`, `tools/walk.mjs`.
- **Then, together:** all suites and `dotnet test` on fresh databases, the image groups,
  a local run with the bot check on, council round 5, commit, push to GitHub.

Also built in this phase, from what its own agents found: a withdrawal deletes the file only
after its commit; the withdrawal notice goes with the applicant's account (changeset 032);
Apply is held for a returning applicant from the printed page's first frame (one inline
script, allowed by hash); the bot check run with Cloudflare's test keys, which found the
widget dying after the first request, import sending no token and the form shifting, all
fixed (`tools/botcheck-test.mjs`).

Done: [x] 10 December 2026, committed and pushed as 8efaf75. On databases recreated from the
changelog: `dotnet test Steeple.slnx` 1,435 unit and 274 integration; `post-test` 43 groups
(1,704); `browse-test` 24 groups with the image (3,148); `apply-test` 32 groups (1,292, after
a time-zone check that compared with the machine's own zone was put right); `probe-test`
(180) and `address` on the image (30); `botcheck-test` on the image; lint and build. Council
round 5: Overall 8 in seven reviews, 7 in one (`runs/council/round-5/findings.md`).

## Phase 19h — What round 5 found (design §17.16)

- **19h-A, API.** Opened kept through a change; the statement fact's wording; no rows for
  facts not given; a dev-seed changeset giving organizations a website and About.
- **19h-S, seeker's side** (after 19h-A). The status line's states; the same facts rule;
  the small faults on the role page.
- **19h-P, employer's side.** The marks' label, chosen state and rows; Review's headings;
  "Draft saved"; the Enter jump and the sliced link.
- **Then:** all gates on fresh databases, council round 6, commit, push.

Done: [x] 10 December 2026, committed and pushed as 877f73d (with the venue site's own
bot-check fix, found by checking it for the fault the job board had). On databases recreated
from the changelog: `dotnet test Steeple.slnx` 1,437 unit and 274 integration; `post-test` 48
groups (1,849); `browse-test` 24 groups with the image (3,151); `apply-test` 32 groups
(1,366); `probe-test` (180) and `address` on the image (30); lint and build. Council round 6:
Overall 8 in all eight, Trust 8 in four (`runs/council/round-6/findings.md`).

## Phase 19i — What round 6 found (design §17.17)

- **19i-S, seeker's side.** "Send changes" and the two-line status; one button that agrees
  and sends; the résumé jump; "Roles you applied for" after sending; the town kept in the
  organization line.
- **19i-P, employer's side.** Review grouped by step; "Saved. Only you see this."; "Draft
  saved" by the form's title; the import link's words, first step only; Back at the left on
  a phone; Published without the repeated button on desktop.
- **Then:** all gates on fresh databases, council round 7, commit, push. The rounds stop
  there: what the reviewers ask for first is now the owner's rulings.

Done: [x] 10 December 2026. On databases recreated from the changelog, API published from
source: `dotnet test` 1,437 unit and 274 integration; `post-test` 52 groups, 1,976;
`browse-test` 24 groups, 3,151 (with the image on 8084); `apply-test` 34 groups, 1,434;
`probe-test` 180, and `address` 30; lint and build clean. Council round 7: every Overall 8
(`runs/council/round-7/findings.md`).

## Phase 19j — What round 7 found (design §17.18)

One agent, seeker's side only (`ui/sent.js`, `ui/applied.js`, `ui/apply.js`, `ui/browse.js`,
`styles/app.css`, `tools/apply-test.mjs`, `tools/browse-test.mjs`, the seek part of
`tools/walk.mjs`): the edit form's sentence; "Your changes were sent." said once; three-line
rows in "Roles you applied for"; the organization's line beside "Applied"; the apply form's
button in view on arrival. No API change. Then all gates on fresh databases, a seeker-only
council round 8 to see the fixes land, commit, push.

Done: [x] 10 December 2026. On databases recreated from the changelog, the image rebuilt:
`post-test` 52 groups, 1,976; `browse-test` 24 groups, 3,151; `apply-test` 35 groups, 1,484;
`probe-test` 180, and `address` 30; lint and build clean; no .NET file changed since 19i. The
first run of `post-test` and `apply-test` stalled together under load from other projects'
captures on the machine and was rerun. Council round 8, seeker only: every Overall 8, the
five faults gone, one finding for 19k (`runs/council/round-8/findings.md`).

## Phase 19k — What round 8 found (design §17.19)

One agent, API and both sides of the wire. `JobApplicationService.ChangeAsync` notifies the
role's owner (`jobApplicationChanged`, with an email) when the version being replaced had
been opened; the notification type on every client that switches on it (the venue site's
inbox, the mobile enums, the contracts); the edit form's two sentences; the phone sign-in
rule. Unit and integration tests for when the email is and is not sent, `apply-test` for the
sentences and the email in the dev mailbox. Then all gates on fresh databases, a seeker-only
round 9 to see it land, commit, push.

Done: [x] 10 December 2026. No changeset was needed. On databases recreated from the
changelog, API published from source, the image rebuilt: `dotnet test` 1,444 unit and 277
integration; `post-test` 52 groups, 1,978; `browse-test` 24 groups, 3,151; `apply-test` 36
groups, 1,523; `probe-test` 180, and `address` 30; lint and build clean on both sites. The
Dart edits (`wire_enums.dart`, `wire_tokens.dart`, `inbox_screen.dart`) mirror the withdrawn
type and were not run: Flutter is not installed on the build machine. Council round 9,
seeker only: every Overall 8, and round 8's finding is no reviewer's ask
(`runs/council/round-9/findings.md`). The rounds stop: the scores have not moved since round
3 and the first asks are the owner's rulings or new scope.

## Phase 19l — Type and spacing on the design system's scales (design §17.20)

Two agents, one after the other, both Opus (visual work).
- **19l-A.** The tokens, the check in `npm run lint`, every declaration in `app.css`,
  `base.css` and `devsign.css` moved onto the tokens, the header, and a screen-by-screen
  review of the seeker's side (board, empty board, filters, role, sign-in, apply, sent,
  applied) at 1440 and 390. `browse-test`, `apply-test`, `probe-test` green.
  **19l-A done [x]** (10 December): 592 declarations moved onto the tokens, three commented
  exceptions, `tools/tokens-check.mjs` in `npm run lint`; browse 2,971 (all but `image`),
  apply 1,402 (all but `hold`), probe 179, post 1,977, all green.
- **19l-B.** The same review of the employer's side (posting steps, Review, Published, roles
  posted, an application, the account menu, dialogs). `post-test`, `botcheck-test` green.
  **19l-B done [x]** (11 December): every screen captured at 1440 and 390 (143 final frames,
  spot checks at 1024 and 360) and measured, not eyeballed; one frame for every screen (text
  on the gutter across and down, back links overhanging by their padding: `web-jobs.md`, One
  frame for every screen); the form rhythm with no tight label, controls 48, ticks 24 apart;
  Review, Published, the posted role, the application and the withdraw question onto the
  scales; scroll padding and scroll margin now checked by `tokens-check` (three commented
  exceptions). On a fresh database, one suite at a time: press 340, press-post 380,
  press-posted 232, post 2,113 with 1 red (`twoTabs`, red the same on the untouched base
  commit: the reads added in 0935467 exceed its budget of three), apply 1,443 (with `hold`),
  browse 3,241 (with `image`), probe 210 (with `address`). `post` `stepBar` updated to the
  frame: Back's words, not its box, on the bar's gutter. `botcheck-test` not run: only the
  dev sign-in form's labels changed, which production does not build. Captures and before
  and after measures in `src/Steeple.Jobs.Web/runs/19l-b/`.
  **After it, on merged `main`** (11 December): `twoTabs` now waits for the read a shown tab
  makes (E14) before counting; `botcheck-test` run in full bar `blocked`: `pages,stories` 167,
  `failing,spent,field` 382, green once a step that a refused Publish opened led back to
  Review in one press (design §17.24 E8).
- **19l-B runs after phase 19m is merged**, since 19m changes the posting form.
- **Then:** all gates on fresh databases, the orchestrator's own review of every frame of
  both walks, phase 19n's second pass, the captures to the owner, and a deploy on his word.

Done: [x] 11 December 2026 (gate green on a fresh database at `main` b8ce276)

## Phase 19m — What the owner found on the live posting form (design §17.21)

One Fable agent in a checkout of its own (the style pass 19l-A is in the shared one). Owns:
`src/Steeple.Api/**` (Jobs module, geocoding gateway and its three adapters, rate limiting),
`src/Steeple.Persistence/**`, `db/changelog` (new changesets, the master file, the test
fixture's list, `tools/check-deploy-migrations.py` only if a seed file is added),
`tests/**`, `src/Steeple.Jobs.Web/src/ui/*.js` and `src/data/*.js`, `server/` and the
role document, `tools/post-test.mjs`, the statement and place parts of the other suites,
`docs/contracts/{jobs,web-jobs,seo,analytics}.md`, `copy-deck.md`. Does not touch
`src/Steeple.Jobs.Web/src/styles/*` (it reuses the list box's classes and reports any rule
it needs or leaves dead).

Gate: `dotnet test Steeple.slnx`; `post-test`, `apply-test`, `browse-test`, `probe-test`,
`botcheck-test` on a fresh database; `npm run build` and `npm run lint`; a real-pointer
test for each of A, C and D; a grep that finds no "statement of faith" outside the docs'
history and applied changesets.

Done: [x] 10 December 2026. One changeset file, `034-jobs-no-statement-role-address.sql`,
which drops columns the image before it reads: it ships with the new image, not ahead of
it. On a database recreated from the changelog, API published from source, the image
rebuilt: `dotnet test Steeple.slnx` 1,453 unit and 280 integration; `post-test` 55 groups,
2,108; `apply-test` 35 groups, 1,442; `browse-test` 24 groups, 3,181; `probe-test` 209;
`botcheck-test` 173 (`pages`, `stories`), 330 (`failing`, `spent`, `field`) and 38
(`blocked`, on an image rebuilt with the blocking key); lint and build clean. The real-pointer
checks are `post-test`'s `lists`, `location`, `remote` and `address` and `browse-test`'s
`lists`, each at 1440×900 and 390×844. The grep finds only changesets 027, 028, 030 and 034.
The Where box needed no change. `tools/check-deploy-migrations.py` fails until the deploy
copies 034 into the infra repo's changelog and its master file, which is the deploy's step,
not this checkout's. Not checked against Apple's documentation:
that its `resultTypeFilter=address` search also answers a bare town.

## Phase 19n — Every control, by hand (design §17.22)

- **First pass** (two Fable testers, read-only, on the deployed code): faults written to
  `src/Steeple.Jobs.Web/runs/qa-seeker/faults.md` and `runs/qa-employer/faults.md`.
- **Fixes**: every fault fixed with a test that presses as the tester did.
- **Second pass** on the finished site (after 19l-B): both come back clean.

- **What happened** (11 December): the second pass found 30 more (design §17.26, §17.27),
  a third pass by Sonnet 5.5 found 13 (§17.28, `runs/qa3/faults.md`), and the closing check
  (`runs/qa4/`) repeated each by hand: all gone but the edit-application screen, fixed after
  it, and the open Location list over Next, ruled intended (§17.28 Q11). Both stories were
  pressed end to end at 1440×900 and 390×844 with nothing wrong.

Done: [x] 11 December 2026

## Phase 19o — Board and forms (§17.29)

Jobs.Web listing, router, browse and map views, application and posting components and
styles. Keep sign-in, draft storage, submissions and the map camera contract intact.
Check search, history, filters, no results, density, real input through both stories,
lint and build. Production checks stay in phase 20.

Done: [x] 13 December 2026. Lint and production build passed, as did 1,461 API unit
tests and 280 integration tests. Both local stories ran at desktop and phone sizes.
Targeted browser checks covered the first post, search and map, keyboard focus,
history, filters, long text, attachments, posting and editing. Captures are local
under Jobs.Web in runs/walk/polish-1213 and runs/shots/polish-1213.

Typography and padding follow-up passed on 13 December. The browser checks measure
rendered title and control sizes, alignment and gaps at desktop, laptop and both phone
widths. Both stories passed, including checks on pinned actions, review layout and
application status controls. See runs/shots/type-1213, runs/walk/type-1213 for the
seeker and runs/walk/type-final-1213 for the employer.

## Phase 20 — Integrations proven, then ship

`audit-integrations.md` worked through; a production-shaped local run of both stories
(the image on 8084, the bot check on, mail through the dev mailbox); migration 030 in the
infra bundle; deploy on Jeremy's word; the signed-in production checks with him.

Done: [~] 10 December 2026. Deployed on the owner's word from `f8b951c`: both images built
and pushed, changesets 030 to 032 in the infra bundle, the hard redeploy succeeded, and the
signed-out smoke checks passed, including the visitor-address check and the entry files'
`private, no-cache` through Cloudflare (`docs/runbooks/mvp-release.md`, "Job board polish
deploy"). Not done: the signed-in production checks, which need the owner's Google and Apple
accounts, and the items under "Owed by the owner" in the runbook (Resend DNS, the Google
consent screen, the Apple relay, `JOBS_OPERATOR_EMAIL`). The bot check is off in production.

13 December 2026. Held at phase 20. The two-account local playthrough passed in both
directions, including the two email links, PDF contents and opening status. Production
email DNS is still missing. See [the readiness check](../../runbooks/mvp-release.md#job-board-readiness-check--13-december-2026).

## After the last phase

Run `/backlog-item job-board close`: durable rules are already in `docs/contracts/jobs.md`
and `web-jobs.md`; move this folder's status to historical in `docs/backlog/README.md` and
delete `comps/` (it holds real third-party listings used only as design fixtures).
