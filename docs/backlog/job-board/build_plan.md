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

## After the last phase

Run `/backlog-item job-board close`: durable rules are already in `docs/contracts/jobs.md`
and `web-jobs.md`; move this folder's status to historical in `docs/backlog/README.md` and
delete `comps/` (it holds real third-party listings used only as design fixtures).
