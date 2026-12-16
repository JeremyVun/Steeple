# First MVP release

Status: hardening and app review remediation deployed to the web/API/admin stack on
2026-10-02; remaining pilot gates are below.

The first release can be a small, supported web pilot with payment arranged directly with
venues. Live Stripe collection and native app-store release are separate gates.

## Rental production verification

Report deployment, signed-out checks, signed-in journeys and email delivery separately.
Record any blocked step before handing back a release.

1. Match the live assets to the deployed image. Use the live search check in
   [Rental web](../RENTAL_WEB.md) on phone and desktop.
2. Use two operator-controlled accounts in separate browser profiles. Confirm the venue,
   its public visibility and how to withdraw it before publishing. Check for moderation
   before looking for a new listing in search.
3. Use manual approval and choose a date more than 48 hours away so the guest can cancel.
   Have the guest find the space and request that date. Verify the host receives the request,
   replies and approves it. Reload both inboxes and compare dates, price and status.
4. Check delivery and the destination of each emailed link using the
   [email runbook](email.md#5-verify-it-works). Record in-app notifications separately.
5. Cancel the test booking, verify both accounts and confirm the dates are free again.
   In Hosting → Spaces, choose Unlist for the test room or Withdraw if it is still in review.
   The [manager action](../contracts/manage.md#rooms) allows relisting. Admin takedown
   blocks it. Verify the room leaves public search and its public link stops working.

On 16 December 2026, following deployment of `0e3d877`, guest Inbox → Find a space →
Back worked in Safari. A signed-in host selected Leesburg and saved a test venue.
Google sign-in in Chrome recovered that venue. The host saved a private room with
a photo, manual approval and Tuesday hours. Close, reload and Finish listing restored
the details and review. Incognito search showed no draft. The manager's map still
showed a venue marker while reporting no spaces. Both maps announced five venues.

After web deploy `783aa30` the signed-in and Incognito maps both announced “Venue map”
and showed no private venue. Chrome submitted the test room. Production held it for
first-listing review. Incognito search stayed empty. Withdraw returned it to Draft,
confirmed by reloading Hosting → Spaces.

Later on 16 December the operator approved the resubmitted test listing. First approval
marks the venue verified and lets this host publish later rooms without review, even
after unlisting. In Chrome Incognito, selecting Leesburg, Tuesday morning and two people
found the room and carried the date and group size into the request. In signed-in
Chrome, the listing approval notification opened the room. The same account then
requested, messaged, approved and cancelled one test session on December 22 from
10 to 11 am Eastern. The displayed price was USD 1. No payment was collected.

The host's open page announced cancellation but still showed Confirmed. The desk showed
no active bookings and the guest could select that hour again. After the host unlisted
the room, a fresh Incognito window showed an unavailable link and an empty catalog.
Admin reported zero published rooms and zero first listings awaiting review.

The stale status reproduced locally with separate accounts. Booking notices identify
the booking and may omit the request ID. The regression check now keeps the host view
open during cancellation and verifies the status and actions without reloading.
The two-account and mailbox checks ran locally. Production email delivery remains
unverified.
Production returned `payments.enabled=false`. Both authoritative nameservers returned
NXDOMAIN for the Resend DKIM, SPF and MX names in the email runbook.

## Rental switch on main (13 December 2026)

The [rental app](../RENTAL_WEB.md) went live at [Steeple](https://steeple.jeremyvun.com/)
from `f318b28` with infrastructure `61e3034` in syd1 job `83ad03bbb2fb0f7f701b5db7d8309c48`.
The web image `steeple-web:f318b28` has digest
`sha256:5ada6fb2b603f05dad18e78443c70f527de27cf882ccf77f913f91f9fa6b33ab`.
The stack uses `steeple-web:latest` and disables `jobs.front_door`. All 29 migrations
matched. The API and Admin images stayed unchanged. Payments remain offline.

The live HTML, entry script and UI bundle matched the image. At 1440×900 and 390×844,
searching for 18 people and going Back retained the group size. The catalog had no
spaces. Host sign-in offered Google and Apple. A signed-out booking link opened sign-in.
The sitemap listed only the root, Admin redirected and an unknown path returned 404.
No account, booking or email was created. Resend's DKIM, SPF and MX records still
returned NXDOMAIN. Verify those and real delivery before relying on email.

To switch back, pair `steeple-jobs-web` at the previous digest
`sha256:22be6344a8d6f85e3fc531b041c01640afa601983091345abc525d45128d0b79`
with `jobs.front_door` enabled. The branch `job-board` preserves `ecf1884`.
Keep the shared API and all migrations.
Check the root, a deep link, sign-in, the sitemap and email destinations on each switch.
Changing the flag alone does not select a web image or disable either set of API endpoints.

## Fixed locally

| Release issue | Implemented behavior |
|---|---|
| An API outage showed demo spaces as available | Production shows a retry state with no demo listings, provisional map pins or seed descriptions. Development retains its demo fallback. |
| Clients could bypass the agreement screen | API commitment routes require current terms/privacy acceptance. Unknown, old and invented versions are rejected. Reads, declines, withdrawal, unlisting, cancellation and deletion remain available. |
| Offline booking prices changed with a listing | Every new booking freezes its per-session price and currency. Migration 024 stores collection mode separately; enabling payments later cannot charge an offline booking. Historical unsaved prices remain unknown. |
| Mobile omitted price and agreement handling | Booking details show the snapshot. Commitment actions ask for explicit acceptance; Profile opens both legal documents and offers agreement review. |
| Product copy overstated payments and identity checks | Legal preview now describes direct payment and the cancellation window. SSO labels say “Signed in”; venue verification remains a separate claim. Document version is 2026-09-20 across API/web/mobile. |
| Health stayed green with the database down | `/health/ready` checks the database and required booking schema, returning 503 on failure. API container health uses readiness; `/health` remains liveness. |
| A failed database dump could be reported successful | Shared-infra backup checks dump, compression and configured upload separately. Rotation happens after success; private temporary files are removed. Cron environment matching includes the actual variable names. |
| Deployment migrations lagged behind code | Infra now includes 022–026 and optional, disabled-by-default Stripe sandbox config. The parity tool preserves historical production differences and excludes local seed migrations. |
| SSE tests failed under load | Initial frame, heartbeat and expiry tests advance a controlled clock. |
| Requests could lose their quoted commitments | Migration 026 freezes the reviewed hourly rate, currency and rules at submission. Legacy unquoted requests must be reviewed and resubmitted. Web/mobile show saved terms and contextual support. |
| Empty hours, late cancellations and stale updates disagreed | Migration 025 distinguishes closed from unconfigured availability. Standing occurrences remain reserved and payable. Concurrent cancellation/no-show updates cannot overwrite the winner. |
| Notification faults and interrupted charges left partial state | Booking actions, payment outcomes and reminder claims commit with their durable notices. The sweep recovers missed first charges and refunds. |
| Account switches could adopt delayed work | Web cookie mutations are serialized; native requests and retries reject results from an older identity. Discovery paging, cache invalidation and transient recovery are covered by regression tests. |

NuGet reports no vulnerable packages across the solution after the test-only SSH.NET dependency was pinned to 2026.0.0, which contains fixes for the two
reported SCP advisories. [Upstream release](https://github.com/sshnet/SSH.NET/releases/tag/2026.0.0).

## Job board front door (21 November 2026)

The job board (`docs/backlog/job-board/`) replaced the venue site at
`https://steeple.jeremyvun.com/`. Infra commit `b3ec76a` added `027-jobs.sql`, switched the
`steeple-web` service to the `steeple-jobs-web` image and set `jobs.front_door` on. Rollback:
set the image back to `steeple-web:latest`, which was not rebuilt, and the flag back to
false. Migration 027 is additive. Images before the deploy: `steeple-api`
`sha256:047c50bb5562cb8e508f1360304f0b523d49f4e0e6fa23e7820753434ab59181`, `steeple-admin` `sha256:7aaf07dbf92d0a49d2c8a3b4db5ab3e30dce4e0e9dc244c839f94b97be655aa9`,
`steeple-web` `sha256:784528dadaa776d41c940837ab5e284d0d81461d5d7181a8f65640167eb930c5`.

Checked in production:
- The board loads at the root, empty, with map tiles. The real Google button renders
  under the content policy, and Apple's sign-in button is offered beside it.
- `GET /api/v1/jobs` answers `items: []`, so 027 is applied.
- `sitemap.xml` holds only `/`. An unknown address is 404. `/admin` redirects to Authelia.
- The Where box geocodes through Apple. The first deploy answered "Arlington" with
  Texas and gibberish with a guessed town. Fixed and redeployed the same day: the
  geofence hint, region preference and the town-name check in `docs/contracts/jobs.md`.
  Afterwards Arlington, Springfield, a misspelling and the ZIP 22201 resolve in Virginia,
  St Michaels in Maryland and Raleigh in North Carolina, and gibberish is 404.

Still to do, needing the owner:
- A real Google sign-in and a real Apple sign-in, each creating an account.
- A posted test role: the operator email (after `JOBS_OPERATOR_EMAIL` is set in the
  infra `config.env`; it is blank, so none is sent), the board, its address, and Google's
  Rich Results Test.
- A second account applies with a PDF. The employer email arrives, its link opens the
  application, and the résumé opens for the employer and is 404 signed out.
- Take the role down in Admin, then remove the test data.

## Job board posting in steps (22 November 2026)

What shipped:
- Posting became steps (`docs/backlog/job-board/design.md` §16).
- Changeset 029 folds each role's lists into its one description and drops four
  columns.
- Commits: Steeple `8cb4195`, and infra `8e5eb11`, which added 029 to the bundle.
  `check-deploy-migrations.py` printed PASS for 25 migrations.

Rolling back:
- Production held no roles, so nothing was folded.
- 029 drops columns, so going back to the earlier API means first re-adding
  `Responsibilities`, `Qualifications` and `BenefitsText` (text) and `Attendance` to
  `jobs.Jobs`.
- Images before this deploy:
  - `steeple-api` `sha256:0fba656d2ada698040cdef2ef1f4b5df66ff63182e071ca9adce7734e409fc64`
  - `steeple-jobs-web` `sha256:3ab5640064e832846605a41c935c3b48021a2f926902b6790633d7e323adc31c`
- Images deployed:
  - `steeple-api` `sha256:1acb586badf7026971288cc03f4ec1bd2ebb5b06877d88a2a01be7451e2569dc`
  - `steeple-jobs-web` `sha256:aa3ac2454db41f4f86df2f0e211e8a35a4654cdb31708cc64c9f5f37cf4ae211`

Checked in production, signed out:
- The root and `/post` answer 200.
- `GET /api/v1/jobs` answers. The API starts only after the migration completes, so 029
  is applied.
- `app.js` is the new build.
- In headless Chrome on desktop and phone, `/post` shows only "Sign in to post a role"
  with the Google and Apple buttons: no link box and no blank role. There are no page
  errors.

Still owed, with the owner signed in: one role posted through the steps, joined to the
list above.

## Verification record

The 2 October review and current gate results are recorded in
[`APP_REVIEW_2026-10-02.md`](../APP_REVIEW_2026-10-02.md). The earlier release-hardening
record below is retained for the provider/backup work that was outside this app review.

- Full .NET run: 610 API unit tests and 165 integration tests passed, including the five-minute
  SSE test. After adding the withdrawal exception, 15 targeted HTTP/payment/booking-integrity
  tests passed, including the additional HTTP test.
- Web: unit/regression tests, lint, typecheck and production build passed. A real browser
  against the production build with an unavailable API showed the retry state and zero demo
  cards/pins; Google and Apple controls rendered. The browser consent suite passed all seven
  scenarios, including dismissal, reload, acceptance persistence and hosting continuation. Its
  click helper now waits for enabled controls. This does not prove provider authentication.
- Mobile: final analysis and all 114 tests passed, including consent refusal/failure and the
  host approval flow.
- Liquibase 4.31 applied all 24 changesets from the production bundle to clean Postgres 18.
  The parity check covers 21 SQL files; three development fixture files are excluded and
  migration 010's seed repricing is intentionally absent in production.
- Backup failure injection passed for dump and upload errors. A real backup made by the
  repaired script restored into a fresh Postgres instance with all 24 migration records and
  a synthetic user intact. This was local, with offsite upload disabled.

## Remaining gates for a web pilot

1. **Deployment — complete.** App `5fe6524` and infra `1992f86` deployed to `syd1` on
   2 October 2026. Both `main` checkouts were clean and pushed. Migration and service health
   gates passed; public HTTPS and browse-to-booking-form checks passed. Deployctl job:
   `b35661f6374fe27871783e883d14178b`. This did not exercise real sign-in, booking submission
   or email delivery; those remain in gate 4.
2. **Real supply.** Select and verify the first participating venues, obtain accurate prices,
   photos, hours and rules, and remove/unpublish sample inventory from the public database.
   Agree who responds to requests and handles cancellations or disputes.
3. **Support and legal approval.** Jeremy supplied `jvun@steepleapp.co` for contextual booking
   support, now linked on web/mobile and in confirmation emails. Confirm the privacy contact
   and approve the final terms/privacy text. These pages still label
   themselves as preview policies; the factual corrections are not legal approval. If text
   changes after anyone accepts it, bump the versions across all three clients and the API.
4. **Real provider journey.** Verify Google and Apple sign-in, Turnstile, and delivered email
   on the actual release origin. Run one real host/guest request, decision, cancellation and
   support escalation with consenting pilot participants. Confirm expected alerts reach the
   operator. Local mocks and rendered sign-in buttons do not establish this.
5. **Production recovery.** Deploy the backup fix, verify the scheduled job and offsite object,
   restore a production backup into an isolated database, and record recovery time and owner.
   The local restore drill does not establish the current production backup state.

Keep `payments.enabled=false`. Sandbox host onboarding does not authorize live collection.
Native apply/manage remain disabled until native Turnstile, provider setup, push, deep links,
and store requirements have been verified. They do not need to delay a web-only pilot.

## Coordinated rollout

Migrations 025 and 026 add availability configuration and saved application/booking quotes.
Run them before admitting traffic to the matching API; readiness verifies the required columns.
The matching web/mobile clients must send a reviewed quote with every new submission; old
clients receive `409 quote_changed` rather than creating an unpriced request.

Migration 024 changes how payment mode is interpreted. **Do not roll back to an older API
against a database containing new offline price snapshots**: older code treats any saved
price as in-app collection. Keep payment collection disabled, stop the old API during this
schema/API rollout, and bring up the matching API and web together. Use a reviewed forward
fix or a coordinated database/application restore if rollback is needed. A database restore
can lose later writes and is an operator decision.

Useful local checks (none reads environment files):

```sh
python3 tools/check-deploy-migrations.py
dotnet test Steeple.slnx --verbosity minimal
npm test --prefix src/Steeple.Web.v2
npm run smoke:providers --prefix src/Steeple.Web.v2
```

From `mobile/`, run `flutter analyze` and `flutter test --concurrency=1`. In the infra repo,
run `sh stacks/postgres/scripts/test-pg-backup.sh`. Follow the existing provider runbooks
and the deploy-stack workflow for the actual release after `main` is clean.

## Job board polish deploy — deployed 10 December 2026

**Deployed 10 December 2026**, on the owner's word, from app `main` `f8b951c` (phases 15 to
19k) and infra `main` `71c8ed7`; deployctl job `04919c9cf2c21829d951f639e478344e`, succeeded.

- Images on `:latest`: `steeple-api`
  `sha256:d598bbdaf023dbb05f3159e4c7521f7b2fb98eb8f073c76fb5a20acdf7a02f2d`, `steeple-jobs-web`
  `sha256:e18fb792769afb34e5386b2d7f0620a7b6f9140b9b8a4aac9fe1288afdc75a92`. `steeple-admin`
  was not rebuilt. The images before it are tagged `pre-polish` (the digests under "Deploy",
  step 1).
- Changesets 030, 031 and 032 went into the infra bundle (`check-deploy-migrations.py` PASS,
  28 migrations); all three add nullable or defaulted columns. 033 is a dev fixture.
- The bot check is off in production (`TURNSTILE_MODE=disabled` in infra `config.env`), and
  the image was built to match.
- Signed out, after the deploy: `/`, `/post`, `/api/v1/jobs`, `/sitemap.xml`, `/robots.txt`
  200; `/role/does-not-exist` 404; `/admin` 302 to `auth.jeremyvun.com`; the live `app.js`
  and `app.css` hash the same as the new image's and answer `cache-control: private,
  no-cache` with `cf-cache-status: BYPASS`; the visitor-address check printed
  `400 400 400 400 400 400 429`; headless Chrome at 1440 and 390 showed no page errors and
  no content-policy violations on `/` and `/post` (the one console line is the 401 from
  `POST /api/v1/auth/refresh`, which is how a signed-out visitor's restore ends), and `/post`
  showed Continue with Google and Continue with Apple. The board holds no roles.
- Not done: "Smoke checks, signed in (the owner)" below, and everything under "Owed by the
  owner". `JOBS_OPERATOR_EMAIL` is still blank.

What follows is the plan as prepared, kept for the record; where it says phases 15 to 19f
and one changeset, read 15 to 19k and three.

This deploy ships phases 15 to 19f of `docs/backlog/job-board/` (design §17) and one
changeset after 029. Nothing has been deployed, committed or pushed. One change is
uncommitted in the infra repo: `stacks/steeple/docker-compose.yml` and `config.env`, so that
rate limits count the visitor, not Cloudflare (see "Visitor address" below).

The migration bundle is not yet updated. The first 030 (`030-jobs-statement-link.sql`, the
employer's statement link) was withdrawn on 10 December before it was ever deployed, and
its fixture `031` with it. The 030 that ships is `030-jobs-application-statement.sql`: one
nullable column on `job_applications`, the statement version the applicant agreed with, so
rows already there need no default. The bundle is copied at deploy time (step 3 of
"Deploy"). On 10 December the infra bundle ended at `029-jobs-one-description.sql`, and
`tools/check-deploy-migrations.py` fails until 030 is copied, as it should.

Checked on the finished source, 10 December, on databases recreated from the changelog:
`dotnet test Steeple.slnx` 1,381 unit and 264 integration; `post-test` 38 groups (1,500),
`apply-test` 20 groups (863), `browse-test` 22 groups (2,856) and its `image` group against
the built image (237), `probe-test` 3 groups (179) and its `address` group against the image
(29); lint and build. None failed.

The uncommitted app work adds no environment variables, build arguments or images, and does
not change health checks. `appsettings*.json`, `docker-compose.yml`, `.env.example`,
`docker-bake.hcl` and both Dockerfiles match `ccafd98`. App and infra config still differ in
three places, all older than this deploy and none needed by it: `Geocoding__LimitToCountries`
(the app's compose sets US; production leaves it empty and relies on `Geocoding__Region=VA`),
`manage.first_listing_review_required` (venue site only; infra's `FIRST_LISTING_REVIEW_REQUIRED`
is never passed to the API) and `Payments__PublishableKey` (payments are off).

### Visitor address

Before this change, Caddy wrote the address of whatever connected to it into
`X-Forwarded-For`. Behind Cloudflare that is a Cloudflare server, so the API's anonymous
per-address limits put every visitor behind the same Cloudflare server in one shared bucket.
These limits are: import 6/min, sign-in 10/min and the 300/min global ceiling.

With the change:
1. Cloudflare sets `CF-Connecting-IP` to the visitor's address and overwrites any copy the
   visitor sent.
2. Caddy checks the real network peer. If it is not in Cloudflare's published ranges
   (`CLOUDFLARE_IP_RANGES` in infra `config.env`, from cloudflare.com/ips, checked 10 December),
   Caddy overwrites `CF-Connecting-IP` with that peer's own address. The origin answers
   direct HTTPS that skips Cloudflare (checked 10 December), so this is a real path.
3. On the routes to the API and to the job site, Caddy replaces `X-Forwarded-For` with that
   one address and drops anything the client sent.
4. The API trusts `X-Forwarded-For` only from Docker's 172.16.0.0/12 and reads one hop
   (`Program.cs`), so `RemoteIpAddress` is the visitor. The job site's nginx does the same
   for `/role/*`, `/sitemap.xml` and `/robots.txt` and passes the address on.

This follows `stacks/open-radio`. It changes only this stack's labels, not the shared edge
proxy. Trusting Cloudflare in Caddy's global settings would not have been enough: Caddy then
appends Cloudflare's address after the visitor's, and the API reads only the last address.

Checked locally on 10 December:
- The real `caddy-docker-proxy:2.12-alpine` (Caddy 2.11.3) loaded the rendered labels without
  error.
- A stand-in "Cloudflare" peer's `CF-Connecting-IP` reached the API, both directly and
  through the job site's real `nginx.conf`.
- A direct peer that forged `CF-Connecting-IP` and `X-Forwarded-For` reached the API as its
  own address.
- ASP.NET's middleware, with the API's options, turned the forwarded address into
  `RemoteIpAddress`.
- A Cloudflare request without the header falls back to Caddy's address, which is
  harmless.

Two things remain:
- Cloudflare's ranges change rarely. Update both `config.env` lists if they do.
- An IPv6 visitor can rotate addresses within their /64.

### First

1. Every session working on the job board has finished. App `main` is clean and committed:
   `git status --short` is empty.
2. Tests are green:
   - `dotnet test Steeple.slnx` (Docker running; `BookingIntegrityTests` included).
   - `npm run build` and `npm run lint` in `src/Steeple.Jobs.Web`.
   - The job site's suites, as in `src/Steeple.Jobs.Web/tools/HARNESS.md`.
   - Each correctness-audit probe group in `src/Steeple.Jobs.Web/runs/review-probes/` is
     green.
3. `db/changelog` and `db.changelog-master.yaml` no longer hold the withdrawn
   `030-jobs-statement-link.sql` or `031-jobs-dev-seed-statement-links.sql`, and the fixture
   list in `tools/check-deploy-migrations.py` names every dev fixture now in the folder.
   A changeset must not change once it is applied in production, so whatever 030 is at
   deploy time is final.
4. App `main` is pushed, or the owner decides it stays local. On 10 December `origin/main` was
   `7131e2a`, 7 commits behind: the job board has never been pushed.
5. Browsers that visited before this deploy may keep the old `app.js` for up to 4 hours
   (Cloudflare's browser lifetime on the old image's `no-cache`). The new image serves the
   entry files `private, no-cache`; check it through Cloudflare after the deploy (owner list
   below, item 5). To avoid the 4 hours on this one deploy, set the Cloudflare rule first.

### Deploy

1. Record the images now on `:latest` and tag them for rollback. The registry's garbage
   collection deletes untagged manifests, so a digest alone may not survive.
   ```sh
   for i in steeple-api steeple-jobs-web; do
     d=$(docker buildx imagetools inspect "registry.jeremyvun.com/${i}:latest" --format '{{json .Manifest}}' | python3 -c 'import json,sys; print(json.load(sys.stdin)["digest"])')
     echo "$i $d"
     docker buildx imagetools create -t "registry.jeremyvun.com/${i}:pre-polish" "registry.jeremyvun.com/${i}@${d}"
   done
   ```
   On 10 December `:latest` was:
   - `steeple-api` `sha256:4c624a9492d2d43be27737b5baed6dee1e1edd80259b42fbd42fa0535cb39594`
     (built 21 Nov 17:28 UTC, the 029 build)
   - `steeple-jobs-web` `sha256:977a31b46dc7c006f0809ceec939f5357078733b245556ec2ff0e5caaf30198e`
     (its `app.js` hashes the same as the live one)
   - `steeple-admin` `sha256:92d6932a53b7fa5ca1b88f8f58c406b210cd3cfe4c7ffbf1f65f796d7e029743`
     (built 5 Dec; not rebuilt here, because Admin only reads and counts job applications.
     Rebuild it too if the new migration makes a column Admin reads required.)

   These differ from the 22 November digests because the images were pushed again to the
   rebuilt registry. `steeple-web:latest` is no longer in the registry, so the 21 November
   rollback to the venue site would need a rebuild.
2. Build and push only the two images. Name the targets: the default group also rebuilds
   `steeple-web` and `steeple-admin`.
   ```sh
   docker buildx bake -f docker-bake.hcl -f versions.hcl --push steeple-api steeple-jobs-web
   ```
   Record both new digests with the `imagetools inspect` line above.
3. Migrations:
   - Copy every `db/changelog/0xx` file newer than the infra bundle into
     `~/projects/projects/stacks/steeple/db/changelog/`, except the dev fixtures the check
     script excludes (`002`, `012`, `018`, `028`, and any added to its list since).
   - Add each one to that folder's `db.changelog-master.yaml`, in order, in the same
     three-line `include` form as the entries above it.
   - Run `python3 tools/check-deploy-migrations.py` until it prints PASS.
   - For each new changeset, read its SQL. If it adds a required column to a table that
     already holds rows, check it gives a default or a backfill.
   - Optionally, apply the whole bundle to an empty Postgres 18 with
     `liquibase/liquibase:4.31`, as on 10 December, when the bundle up to 029 plus the
     first 030 applied cleanly.
4. Infra repo: run `git status` (an auto-committer works in that tree). Commit exactly the
   new changelog files, the master file and the two stack files. Then push and deploy:
   ```sh
   git add stacks/steeple/db/changelog/<each new file> stacks/steeple/db/changelog/db.changelog-master.yaml stacks/steeple/docker-compose.yml stacks/steeple/config.env
   git commit -m "Ship Steeple job board polish: new changesets, visitor address behind Cloudflare"
   git push
   cli/deploy.sh steeple
   ```
   This is a hard redeploy. `steeple-migrate` applies the new changesets first. The API
   waits until the migration has finished and starts only if it succeeded, and the web
   container waits for the API to become healthy. The edge proxy reads the new labels from
   the recreated `steeple-web` container, so `edge-proxy` is not redeployed. Keep the
   deployctl job id.

### Smoke checks, signed out (scriptable)

```sh
B=https://steeple.jeremyvun.com
for p in / /post /api/v1/jobs /sitemap.xml /robots.txt; do curl -s -o /dev/null -w "%{http_code} $p\n" $B$p; done   # all 200
curl -s -o /dev/null -w "%{http_code}\n" $B/role/does-not-exist     # 404
curl -s -o /dev/null -w "%{http_code}\n" $B/admin                   # 302 to auth.jeremyvun.com
curl -sI $B/app.js | grep -i cache-control                          # no-cache once the Cloudflare fix is in
# The live bundle is the new image's bundle:
docker run --rm --platform linux/amd64 --entrypoint cat registry.jeremyvun.com/steeple-jobs-web@<new digest> /usr/share/nginx/html/app.js | shasum -a 256
curl -s $B/app.js | shasum -a 256
```

Then check that the visitor address is counted, from one machine over IPv4 within one minute.
Requests 1–4 go through Cloudflare. Requests 5–7 go straight to the origin with a forged
address. Each malformed import is refused with 400 and stores nothing.

```sh
O=$(dig +short registry.jeremyvun.com)    # the box; the registry is not behind Cloudflare
for i in 1 2 3 4; do curl -4 -s -o /dev/null -w "%{http_code} " -X POST -H 'Content-Type: application/json' --data x $B/api/v1/jobs/import; done
for i in 5 6 7; do curl -4 -s -o /dev/null -w "%{http_code} " --resolve steeple.jeremyvun.com:443:$O -H "CF-Connecting-IP: 198.51.100.$i" -X POST -H 'Content-Type: application/json' --data x $B/api/v1/jobs/import; done; echo
```

After the change this prints `400 400 400 400 400 400 429`. All seven count as one visitor.
Before it, every request answered 400, because the Cloudflare requests were counted under a
Cloudflare address.

In headless Chrome on desktop and phone, `/` and `/post` show no page errors and no
content-policy violations. `/post` shows only "Sign in to post a role" with the Google and
Apple buttons.

### Smoke checks, signed in (the owner)

Use private windows and test data you will remove.

Employer, with Google:
1. Sign in at `/post` with Google. The account is created and reaches the agreements step.
   Do the same with a second Google account that is not the developer's: this proves the
   consent screen is published.
2. Choose "Fill in from a link" with the JazzHR address in `audit-integrations.md` §6.
   Then finish the steps. Reload once mid-way; nothing typed is lost.
3. Publish. Check:
   - The role is on the board.
   - Its `/role/<slug>` page shows the organization's website as its host.
   - `sitemap.xml` lists it.
   - Google's Rich Results Test passes.
   - The operator email arrives, once `JOBS_OPERATOR_EMAIL` is set.
4. Edit the role, reload while editing, then save. Close it, then reopen it.

Seeker, with Apple:
1. Sign in with Apple, choosing "Hide My Email". If no name came with the account, the form
   asks "Your name".
2. Apply with a note and a PDF. "Application sent" appears, and "Roles you applied for"
   lists it.
3. The applicant's confirmation email arrives at the hidden Apple address. This is the new,
   third email type. It needs the Resend DNS records and the Apple relay registration. Check
   that it names the role and the employer, that "Show original" reads `dkim=pass` and
   `spf=pass`, and that any link in it opens the application under "Roles you applied for".
4. Apply again from a third account, a Google one, with a `.docx`. Its confirmation email
   arrives too.

Back as the employer:
1. The employer's application email arrives for each application (only after the Resend DNS
   records exist). "Show original" reads `dkim=pass` and `spf=pass`. Its link opens the
   application.
2. The PDF opens inline and the `.docx` downloads.
3. The same résumé address answers 404 signed out and for the third account.

Finally, take the role down in Admin and remove the test data.

### Rollback

- Images: point `:latest` back at the tags from step 1, then redeploy.
  ```sh
  docker buildx imagetools create -t registry.jeremyvun.com/steeple-api:latest registry.jeremyvun.com/steeple-api:pre-polish
  docker buildx imagetools create -t registry.jeremyvun.com/steeple-jobs-web:latest registry.jeremyvun.com/steeple-jobs-web:pre-polish
  cli/deploy.sh steeple
  ```
- Database: leave the new changesets in place if they are additive (a nullable column or
  one with a default), because the older API ignores columns it does not know about.
  Dropping them would lose what applicants recorded. Check this when reading the SQL in
  step 3; a changeset that is not additive needs its own rollback note here before deploying.
- Visitor address: revert the infra commit, push, then `cli/deploy.sh steeple`. The same
  revert drops the new changesets from the bundle. That is harmless, because Liquibase
  ignores changesets that are applied but not listed.

### Owed by the owner (from `audit-integrations.md`, checked 10 December)

1. **Resend DNS records.** Without them the employer's application email and the
   applicant's confirmation are refused and retried until they fail. Resend → Domains → add `jeremyvun.com`, then copy its records into
   Cloudflare → `jeremyvun.com` → DNS → Records (`docs/runbooks/email.md` §2). *Still
   missing:* `resend._domainkey`, and the TXT and MX for `send`, are NXDOMAIN on 1.1.1.1 and
   8.8.8.8. The root SPF includes only Cloudflare, and DMARC is `p=none`.
2. **Google consent screen out of Testing.** While it is in Testing, anyone not on the
   test-user list is refused. Google Cloud Console → Google Auth Platform (project
   825180596634):
   - Audience → Publish app.
   - Branding: name it Steeple, and add the home, privacy and terms links. The popup today
     says "to continue to jeremyvun.com".

   *Not checkable from outside.*
3. **Apple email relay.** Employers who sign in with Apple and hide their email get no mail
   until the sender is registered. Apple Developer → Certificates, Identifiers & Profiles →
   Services → Sign in with Apple for Email Communication → add `jeremyvun.com` or
   `admin@jeremyvun.com`. SPF must pass first, so do item 1 first. *Not checkable from
   outside.*
4. **`JOBS_OPERATOR_EMAIL`.** While it is blank, nobody is told when a role is published. Set
   it in infra `stacks/steeple/config.env`; it is not a secret. It goes out with this deploy if
   set first. *Still blank in infra `config.env`.*
5. **Cloudflare browser TTL for `/app.js` and `/app.css`.** Cloudflare turned the origin's
   `no-cache` into a 4-hour browser cache, so a returning visitor ran the old app against the
   new API (both files answered `cache-control: max-age=14400` with
   `cf-cache-status: REVALIDATED`). From this deploy the image serves the two files
   `private, no-cache`, which Cloudflare should pass through untouched. Check after the
   deploy: `curl -sI https://steeple.jeremyvun.com/app.js | grep -i -E "cache-control|cf-cache"`
   must print `private, no-cache`. Only if it still prints `max-age=14400`, either:
   - Cloudflare → `jeremyvun.com` → Caching → Configuration → Browser Cache TTL → "Respect
     Existing Headers". This applies to the whole zone.
   - A Cache Rule for host `steeple.jeremyvun.com` with Browser TTL set to respect origin.
6. **Offsite backups of the shared Postgres.** Once real résumés and accounts exist, a lost
   droplet loses them; the 5 December rebuild already did once. Break-glass on the box:
   `docker exec postgres-pg-backup-1 tail -20 /var/log/pg_backup.log`. It shows either an
   upload or `offsite upload skipped`. If skipped, seal `S3_ENDPOINT`, `BACKUP_S3_URI` and the
   AWS keys into the postgres stack, then do one restore drill (gate 5). *Not checkable
   read-only:* infra `stacks/postgres/config.env` has none of these, and its secrets are
   sealed.
7. Record what happened to Steeple's database in the 5 December rebuild: restored, or started
   empty.

## Job board hands-on fixes — deployed 11 December 2026

What shipped: Steeple `0e94b62`, infra `05e6dab`. Changeset 034 (no statement of faith; a
role's own street address), the three hands-on passes' fixes (design §17.22 to §17.28), type
and spacing on the design system's scales, agreements at version 2026-12-11.
`check-deploy-migrations.py` printed PASS for 29 migrations. The API, job site and Admin
images were rebuilt together, since all three map the dropped columns.

Rolling back: 034 drops columns, so the earlier images need them re-added first (the
changeset's own `--rollback` lines). Images before this deploy, also tagged
`rollback-2026-12-10` in the registry:
- `steeple-api` `sha256:d598bbdaf023dbb05f3159e4c7521f7b2fb98eb8f073c76fb5a20acdf7a02f2d`
- `steeple-jobs-web` `sha256:e18fb792769afb34e5386b2d7f0620a7b6f9140b9b8a4aac9fe1288afdc75a92`
- `steeple-admin` `sha256:92d6932a53b7fa5ca1b88f8f58c406b210cd3cfe4c7ffbf1f65f796d7e029743`

Images deployed:
- `steeple-api` `sha256:186310f74bd50e094e222512fc5d7240ac1d2efd0c0e91fe29acffd2260cedb7`
- `steeple-jobs-web` `sha256:a8e8ece0f0cb5d327f8b1e7c6c52bd45a3bd943fb21783dc9a8a2613880f932b`
- `steeple-admin` `sha256:94ac99f71f44a0fc06656b099c4b68332a18d8a43268f91ecf445feb5cafbafe`

Checked in production, signed out:
- `/`, `/post`, `/posted`, `/terms.html`, `/privacy.html` and `/sitemap.xml` answer 200, an
  unknown address 404, `/admin` redirects to Authelia.
- `GET /api/v1/jobs` answers, so 034 is applied (the API starts only after the migration).
- `app.js` is the new build. The Terms page reads "Version 2026-12-11" with no statement of
  faith.
- In headless Chrome at 1440×900 and 390×844 the board, `/post`, `/posted` and `/applied`
  load with no page errors; the three signed-out screens show their title over the sign-in.

Still owed, with the owner signed in: the list under "Job board front door" above, plus a
role posted with a street address chosen from Apple's live suggestions, and the agreement
step every existing account now meets once.

## Job board readiness check — 13 December 2026

**Held before deployment.** The last release remains the 11 December build. No production
account, post or application was created. The board, posting and account pages, public jobs
API, terms, privacy, sitemap and robots returned 200. The board returned zero roles.
An unknown role returned 404 and Admin redirected. Both entry assets returned
`private, no-cache`. On desktop and phone, the public board and the signed-out
posting and account pages loaded. The only errors were the expected 401 responses
from session refresh with no signed-in account. Google and Apple sign-in buttons
were visible. The migration check passed for all 29 deployment changesets.

Both authoritative nameservers and the public resolvers at 1.1.1.1 and 8.8.8.8 answered
`NXDOMAIN` for the TXT record at `resend._domainkey.jeremyvun.com` and the TXT and MX
at `send.jeremyvun.com`. The deployment uses Resend. The application is saved separately
from mail delivery, so a green submit screen cannot establish that the employer was
notified. No real mail was sent as part of this check. Follow [the email runbook](email.md#2-verify-the-sending-domain) using the values
generated for the domain in Resend. Verify the domain there,
then prove the signed-in checks above, including delivery to an ordinary external
account and an Apple relay address. Retain the full release checks before deployment.

Local check on a fresh database with the Development API and its email base set to
the jobs origin. A desktop employer posted, then a separate phone profile searched
by organization and title and applied with a note and PDF. Repeated with the devices
reversed. Both development mailbox links opened their exact destinations. The employer
read the note, set Contacted and reloaded. The viewer’s PDF bytes matched the submitted
file. The applicant saw Opened and their original note. The employer's private mark
stayed private. Browser captures are local in `src/Steeple.Jobs.Web/runs/verified-1213/`.
Compare the file loaded by the viewer, since the browser instrumentation can return an
empty response body for a successful PDF fetch.

## Job board deployed 13 December 2026

Jeremy approved deploying before DNS verification. Steeple `20ab57e` and infra `ccac54e`
went live on syd1 in job `d48763e53ac2b106698448e3eed13158`. The commit hook sealed
Steeple's updated secrets and `make verify STACK=steeple` passed. The API and Admin
images are unchanged from 11 December. All 29 deployment migrations matched.

- Job board image `sha256:2500b23b0a27deb9a8f6c25014a6859610a82eae8eb4d3f6b764c927cef8acb1`.
- Rollback image `steeple-jobs-web:rollback-2026-12-13` has the 11 December digest.
  An extra registry reference `steeple-jobs-webollback-2026-12-13:latest` points
  to the old image after a shell expansion error. No stack uses it.
- One request returned 525 during restart. After deployment the live app.js matched
  the image byte for byte. The signed-out routes above passed, including the missing
  role and Admin redirect. At 1440×900 and 390×844, pressing “Post a role for free”
  reached the Google and Apple sign-in options and Back returned to the board.

The three DNS lookups still returned NXDOMAIN after deployment. Delivery, real sign-in
and Apple relay checks remain open. No live application or email was sent.

### Search and Apple Maps follow-up, 13 December 2026

Steeple `c2215e6` shipped in syd1 job `c0a496c4c3a912a36768907aa2fa6f94` with infra
unchanged at `ccac54e`. Both previous images have the registry tag `before-c2215e6`.
No new migration. The 29 deployment migrations matched.

- API `sha256:a1789f1875af48929af584275a214ea1fc1a6c4d4cd9cf6025b2223ac2068470`
- Job board `sha256:22be6344a8d6f85e3fc531b041c01640afa601983091345abc525d45128d0b79`

The full .NET suite passed (1,466 unit and 280 integration tests), as did lint, build
and targeted browser groups for the empty board, search, sizing, header, bundle,
first posting, location and addresses, slow and failed lookups and accidental presses.
Apple Maps returned display lines and coordinates without structured address fields.
With the Maps membership verified in Apple Developer, the updated service resolved
`11 mary`, `25 w mar`, the full Leesburg address with ZIP, and `Leesburg, VA` against
live Apple Maps. Those responses were replayed in the local posting form and a row
selected for each query on desktop and phone.

In production both entry files matched the images. The public route checks passed.
At 1440×900 and 390×844 a signed-out user searched for Youth pastor in the DC area,
saved and reopened that search, removed it, opened posting and went Back with the
search intact. The suggestions route required sign-in. No live draft was edited.
The signed-in production form and email delivery remain to be checked. The API build
also reported NuGet advisories for the existing ImageSharp 3.1.12 dependency.
