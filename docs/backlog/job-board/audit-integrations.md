# Job board production integrations: audit, 9 December 2026

This audit was read-only. It ran against https://steeple.jeremyvun.com while signed out, against
the source at Steeple `main` `ccafd98` and infra `main` `720a621`, and against the local
Development API on :5300 for the import trial. Nobody signed in to production and no production
data was created. No secret values were read.

"Configured" means the setting is present and the code would use it. "Proven" means a real
request in production showed it working. Very little here is proven: the board holds no roles
(`GET /api/v1/jobs` answers `items: []`), and nobody has signed in, posted or applied in
production.

## What would stop the two stories today

1. **The employer's application email almost certainly fails to send** (story 1). Production
   sends through Resend `From: Steeple <admin@jeremyvun.com>`. But `jeremyvun.com` has none of
   the DNS records Resend needs to verify a domain: `resend._domainkey.jeremyvun.com` is
   NXDOMAIN on 1.1.1.1 and 8.8.8.8, `send.jeremyvun.com` has no TXT or MX, and the root SPF
   includes only Cloudflare. Resend refuses mail from a domain it has not verified. Each
   application would then be retried 5 times over about 7.5 minutes and marked permanently
   failed. The application itself is still saved, and the employer can read it under "Roles you
   posted", but no email arrives. This is inferred from DNS. The Resend dashboard is the proof
   (see area 2).
2. **Google sign-in may be limited to test users** (both stories). This cannot be checked from
   outside. Google accepts the client id and this origin, and the popup reaches Google's own
   sign-in page. But if the OAuth consent screen is still in "Testing", anyone not on the
   test-user list is refused after choosing an account. The popup also says "to continue to
   jeremyvun.com", not "Steeple".
3. **Employers who sign in with Apple and hide their email will get no mail, even after item 1
   is fixed.** Apple's private relay forwards only from sending domains registered under "Sign
   in with Apple for Email Communication". That registration cannot be seen from outside.
4. Not a blocker for the stories, but a risk once real résumés exist: **there is no evidence
   that offsite database backups exist.** The droplet was destroyed and rebuilt on
   5–6 December 2026 with a fresh Postgres volume. Slop Radio was restored from a 12 October
   snapshot, not a recent backup, and no record says what happened to Steeple's database.

Everything else needed by the two stories is configured and consistent, as far as can be seen
without signing in: Google and Apple ids, the content policy, Turnstile (off on both sides),
the private résumé store, the migrations, and the email link format.

---

## 1. Sign-in configuration

### Verified working

- **The live bundle is byte-identical to `main` built with the infra build args.** I built
  `git archive HEAD` (`ccafd98`) with `VITE_GOOGLE_CLIENT_ID=825180596634-73nh…apps.googleusercontent.com`,
  `VITE_APPLE_CLIENT_ID=com.steeple.app.web`, `VITE_APPLE_REDIRECT_URI=https://steeple.jeremyvun.com/`
  and `VITE_TURNSTILE_MODE=disabled`, then compared with `cmp`: `APPJS IDENTICAL`,
  `APPCSS IDENTICAL`, and `index.html`, `terms.html`, `privacy.html` and `404.html` are all
  identical. Those values are the defaults in `docker-bake.hcl:5-9`. The bundle has no chunks;
  `app.js` is the whole app.
- **The ids in the bundle match the API's accepted audiences.** In the live `app.js`:
  ``_a=`825180596634-73nh8sm0748c83urievs0ikr1chfurt7.apps.googleusercontent.com`,va=`com.steeple.app.web`,ya=`https://steeple.jeremyvun.com/` ``.
  Infra `stacks/steeple/config.env` has `GOOGLE_SSO_MODE=enabled`, the same `GOOGLE_CLIENT_ID`,
  `APPLE_SERVICES_ID=com.steeple.app.web` and `APPLE_REDIRECT_URI=https://steeple.jeremyvun.com/`.
  `stacks/steeple/docker-compose.yml` passes them as `Auth__Google__ClientIds__0` and
  `Auth__Apple__ClientIds__0`, with Apple mode hard-coded to `enabled`.
- **Token checks in the API.** `src/Steeple.Api/Proxies/Identity/OidcIdTokenVerifier.cs:40-99`
  fetches the provider's JWKS, then validates the signature, issuer, audience against the
  configured ids, and lifetime, and requires the nonce to match when either side has one.
  Accepted issuers are `https://accounts.google.com` and `accounts.google.com`
  (`GoogleIdTokenVerifier.cs:21-22`) and `https://appleid.apple.com`
  (`AppleIdTokenVerifier.cs:20`). Email is trusted only when `email_verified` is true. The web
  client sends a nonce for both providers (Google `initialize({nonce})`, Apple `init({nonce})`
  in the bundle). Production startup fails unless Apple is enabled with an id and Google is
  explicitly enabled or disabled (`Configuration/ProductionConfigurationValidator.cs:75-125`).
  The API is up, so that check passed.
- **The content policy allows everything the providers need.** The live header on every page:
  `script-src 'self' https://accounts.google.com https://appleid.cdn-apple.com https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://accounts.google.com; connect-src 'self' https://accounts.google.com; frame-src blob: https://accounts.google.com https://appleid.apple.com https://challenges.cloudflare.com; form-action 'self' https://appleid.apple.com`.
  That covers Google Identity Services (script, style, button frame, connect), Apple JS (script
  from appleid.cdn-apple.com, with a popup and `web_message` reply, so no frame or form is
  needed) and Turnstile (script and frame). Headless Chrome on `/` and `/post` recorded **zero**
  `securitypolicyviolation` events.
- **Google's button renders and Google accepts this origin.** Puppeteer on `/post`, 1440×900:
  the frame `https://accounts.google.com/gsi/button?...client_id=825180596634-…` renders the
  text `Continue with Google` in a 220×44 box. There is no `[GSI_LOGGER] origin is not allowed`
  message and no 403 from accounts.google.com. The only console error is the expected
  `401 /api/v1/auth/refresh` for a signed-out visitor. Pressing the button opens
  `accounts.google.com/v3/signin/identifier` with `client_id` set to the production id,
  `origin=https://steeple.jeremyvun.com`, `response_type=id_token` and
  `scope=openid email profile`. The page reads "Sign in with Google · Sign in · to continue to
  jeremyvun.com · Email or phone".
- **Apple accepts the Services ID and the return address.** Pressing "Continue with Apple" opens
  `appleid.apple.com/auth/authorize` with `client_id=com.steeple.app.web`,
  `redirect_uri=https://steeple.jeremyvun.com/`, `response_type=code id_token` and
  `response_mode=web_message`. The page reads "Use your Apple Account to sign in to ‘Steeple
  Web’. Email or Phone Number · Password". Apple shows `invalid_client` or "Invalid web redirect
  url" for a bad id or address, so both are registered.
- **Turnstile is off in the same mode on both sides.** In the bundle the site key is empty
  (``Ui=``) and the enabled check is ``Gi=()=>!1``. The infra `TURNSTILE_MODE=disabled` is used
  for both the web build arg and `Turnstile__Mode`, and the API refuses a secret key in disabled
  mode (`ProductionConfigurationValidator.cs:193-211`). No widget loads. The sign-in, apply and
  import routes then skip the check (`CloudflareTurnstileVerifier.cs:29`).

### Verified broken or missing

- Turnstile is disabled. `docs/runbooks/sso-and-turnstile.md` allows that before release and
  requires it enabled for general release. With it off, `POST /api/v1/jobs/import`, which is
  anonymous (`Controllers/Jobs/JobPostingController.cs:24-26`, `[AllowAnonymous]`), is guarded
  only by a 6-per-minute per-IP limit.
- Google's popup names the app "jeremyvun.com". For the trust brief, the consent screen should
  say Steeple.
- Likely, from configuration: per-IP rate limits probably count Cloudflare's edge addresses, not
  visitors. Production `/api` goes Cloudflare → Caddy → API directly (compose label
  `caddy.route.3_reverse_proxy: "@api steeple-api:8080"`), not through the web image's nginx.
  `stacks/edge-proxy` sets no `trusted_proxies`, so Caddy writes the peer address, a Cloudflare
  IP, into `X-Forwarded-For`, and the API trusts that address (`Program.cs:25-32`). Signed-in
  limits use the account (`sub`) and are unaffected. The anonymous import and the sign-in limit
  are shared by everyone behind the same Cloudflare edge address.

### Could not be verified, and what the owner must do

- **A real sign-in with each provider.** Sign in at `/post` with Google, then in a private
  window with Apple, choosing "Hide My Email". Each should create an account and reach the
  agreements step. Use a second Google account that is not the developer account to prove the
  consent screen is open to the public.
- **Google consent screen.** In Google Cloud Console → APIs & Services → OAuth consent screen
  (Google Auth Platform → Audience) for project 825180596634: publishing status must read **In
  production**, not Testing. While there, set the app name to Steeple and add the home page,
  privacy and terms links.
- **Apple private relay.** In Apple Developer → Certificates, Identifiers & Profiles → Services →
  Sign in with Apple for Email Communication, register `jeremyvun.com` or the address
  `admin@jeremyvun.com`. It needs SPF to pass, which depends on area 2's DNS.

## 2. Email

### Verified working (configured, not proven)

- **The adapter is Resend.** Compose hard-codes `Email__Mode: "resend"`, `EMAIL_API_KEY` is
  required (`:?`) from `secrets.env.age`, and the production validator requires mode `resend`, a
  key and a non-default sender (`ProductionConfigurationValidator.cs:127-143`). The sender is
  `EMAIL_FROM="Steeple <admin@jeremyvun.com>"` and the link base is
  `EMAIL_WEB_BASE_URL=https://steeple.jeremyvun.com` (infra `config.env`).
- **Applying never fails because of mail.** `JobApplicationService.ApplyAsync`
  (`Services/Jobs/JobApplicationService.cs:149-176`) stores the application row and calls
  `INotificationDispatcher.NotifyAsync` in one transaction. The dispatcher only writes an inbox
  row plus outbox rows (`Services/Notifications/NotificationDispatcher.cs:105-107`). Resend is
  called later by `NotificationOutboxWorker`: every 5 s, up to 5 attempts, backoff from 30 s
  doubling (`appsettings.json` `NotificationOutbox`, `NotificationOutboxWorker.cs:89-133`).
  A failed send is a warning, then `permanently failed after 5 attempts` as an error. The
  seeker still gets 201.
- **The email link opens the application.** The body ends with "Read the application:
  `https://steeple.jeremyvun.com/?goto=%2Fposted%2F{jobId}%2Fapplications%2F{applicationId}`"
  (`EmailCta.cs:24-31`, deep link from `JobApplicationService.cs:166`). The board's router
  accepts `/posted/{id}/applications/{id}` in `?goto=` (`src/Steeple.Jobs.Web/src/core/router.js:100-110`),
  and nginx serves `/` with `index.html`. The email carries only the applicant's name, the role
  and the employer. The note, reply address and résumé stay on Steeple.
- **Publishing never fails because of mail.** The operator email is sent directly, not through
  the outbox, after the role is committed. Any exception is caught and logged as `The operator
  email for role {JobId} was not sent; the role is published.` (`Services/Jobs/JobPostingService.cs:468-506`).

### Verified broken or missing

- **The sending domain has no Resend DNS records.** `dig +short TXT resend._domainkey.jeremyvun.com`
  is empty, and on `@1.1.1.1` the status is `NXDOMAIN`. `send.jeremyvun.com` has no TXT, CNAME
  or MX on 1.1.1.1 or 8.8.8.8. `TXT jeremyvun.com` = `"v=spf1 include:_spf.mx.cloudflare.net ~all"`
  (Cloudflare Email Routing for receiving only). `_dmarc.jeremyvun.com` = `p=none` (reports go
  to Cloudflare). `docs/runbooks/email.md` §2 lists exactly these records as required. Without
  them Resend answers 403 "domain is not verified" for `admin@jeremyvun.com`. Inferred, not
  observed: see below.
- **`JOBS_OPERATOR_EMAIL` is blank** (infra `config.env`, last line `JOBS_OPERATOR_EMAIL=`;
  compose passes `Jobs__OperatorEmail: "${JOBS_OPERATOR_EMAIL:-}"`). While blank,
  `TellOperatorAsync` returns at `JobPostingService.cs:472-474`. Nobody is emailed when a role
  is published: no "New role: {title} at {employer}" message with the role's address and the
  Admin takedown reminder. Nothing else depends on it. Publishing, the board, applying and the
  employer's application email all work without it.
- **Successful sends are never logged.** `ResendEmailGateway.cs` logs only
  `Resend rejected an email: {StatusCode} {Reason}`, and the outbox worker logs only failures.
  Success shows as `notification_outbox."DeliveredAtUtc"` being set; those rows are kept 30
  days. The `notification_sent` analytics line means the transaction committed, not that mail
  was delivered (`NotificationDispatcher.cs:176-180`). No Loki or Grafana stack is assigned to
  the rebuilt `syd1` (`hosts/syd1.yaml`), so the logs exist only as `docker logs` on the box.

### Could not be verified, and what the owner must do

1. Resend dashboard → Domains: is `jeremyvun.com` listed and verified? If not, add it and copy
   the DKIM, SPF and MX records into Cloudflare DNS as in `docs/runbooks/email.md` §2. Then
   check `dig +short TXT resend._domainkey.jeremyvun.com` returns `p=…`. Resend → Logs shows
   whether any send was ever tried and why it was refused.
2. Set `JOBS_OPERATOR_EMAIL` in infra `stacks/steeple/config.env`, commit and redeploy.
3. On the box (break-glass SSH only; the infra docs give no other read path):
   `docker logs steeple-steeple-api-1 2>&1 | grep -E "Resend rejected|outbox delivery"`, and as
   the steeple role: `select "Channel","DeliveredAtUtc","FailedAtUtc","Attempts","LastError" from notification_outbox order by "CreatedAtUtc" desc limit 20;`
   (check the column names against `db/changelog/020-notification-outbox.sql`).
4. End to end: apply to a test role from a second account, then confirm the employer's email
   arrives, `Show original` reads `dkim=pass` and `spf=pass`, and the link opens the
   application.

## 3. Résumé storage

### Verified working (configured, not proven)

- **The adapter is DigitalOcean Spaces with a private ACL.** `AddSteepleJobs` chooses
  `S3PrivateDocumentStore` whenever media uses object storage (`Extensions/ServiceCollectionExtensions.cs:86-93`),
  and production requires that (`ProductionConfigurationValidator.cs:166-180`). The store reuses
  the media settings: `MEDIA_SERVICE_URL=https://sfo3.digitaloceanspaces.com` and
  `MEDIA_BUCKET=steeple` (config.env), and `MEDIA_ACCESS_KEY` and `MEDIA_SECRET_KEY` from
  `secrets.env.age`, both `:?`-required in compose. The API's startup check confirms they are
  non-empty, not that they work. `PutAsync` writes `CannedACL = S3CannedACL.Private`
  (`Proxies/Jobs/S3PrivateDocumentStore.cs:28-40`).
- **The code path.** `POST /api/v1/jobs/{slug}/applications` (`Controllers/Jobs/JobApplicationsController.cs:26-46`,
  `[Authorize]`, current agreements, 5/min per account, 11 MB request cap) → `ApplyAsync` reads
  at most 5 MB + 1 byte and checks PDF/Word with `ResumeFileRule` → the key is
  `resumes/{applicationId}/{32 random hex}`, never the sender's file name → the file is stored
  first, then the row and notification are written in one transaction, and the file is deleted
  if that transaction fails (`JobApplicationService.cs:126-184`). Reading it back,
  `GET /api/v1/me/job-applications/{id}/resume` checks the caller is the applicant or the role's
  owner (`FindForPartyAsync`), otherwise 404. It then streams with `private, no-store` and
  `nosniff`, inline for PDF and as an attachment for Word (`JobApplicationsController.cs:62-77`,
  `JobApplicationService.cs:221-238`). The client shows it in a `blob:` frame, which the
  content policy allows (`frame-src blob:`).
- **The bucket refuses anonymous access.** `curl https://steeple.sfo3.digitaloceanspaces.com/`,
  `…/?prefix=resumes/`, `…/resumes/0000…/0` and the CDN address all return `403 AccessDenied`
  with `<BucketName>steeple</BucketName>`. So the bucket exists, its listing is private, and
  there is no public read under `resumes/`.
- **Body size.** In production `/api` does not pass through the web image's nginx: Caddy sends
  it straight to the API (compose labels). So nginx's `client_max_body_size 11m`
  (`src/Steeple.Jobs.Web/nginx.conf:44`) and its 5 r/s limiter apply only to local image runs.
  The limits that apply are the API's `RequestSizeLimit(11 MB)` and the 5 MB rule. Caddy sets
  no body limit, and Cloudflare's free-plan cap is 100 MB. A 6 MB file therefore gets the
  in-form message "That file is larger than 5 MB", not a bare 413. The client also refuses
  files over 5 MB itself (`That file is too large. Choose one of 5 MB or less.` in the bundle).

### Verified broken or missing

- Nothing in configuration. One thing to know: if the Spaces key is wrong or lacks write
  access, `PutAsync` throws before any row is written. The seeker then gets a 500, and every
  application fails until the key is fixed. The key is not tested at startup.

### Could not be verified, and what the owner must do

- In the end-to-end test from area 2: apply with a PDF and with a .docx. Open each as the
  employer: the PDF opens inline, the .docx downloads. Request the same résumé URL signed out
  and as a third account: both must answer 404. In the Spaces console, the object under
  `resumes/` must show a private ACL.

## 4. Database

### Verified working

- **Production uses the shared Postgres stack**, database `steeple`, role `steeple`. Infra
  `stacks/steeple/config.env` has `POSTGRES_DB=steeple` and `POSTGRES_USER=steeple`; compose
  connects to `Host=postgres` on the external `shared-db` network. The role and database come
  from `stacks/postgres/provision.d/steeple.sql`, which runs on every reconcile and keeps the
  role's password in sync with `STEEPLE_DB_PASSWORD`.
- **Migrations are in parity.** `python3 tools/check-deploy-migrations.py` (Steeple repo) →
  `PASS: 25 deployment migrations match; fixture files and 010 seed repricing remain excluded`.
  The infra bundle ends at `027-jobs.sql` and `029-jobs-one-description.sql`. `028-jobs-dev-seed.sql`
  is correctly excluded as a fixture. The API starts only after `steeple-migrate` completes
  (`depends_on … service_completed_successfully`), and `/api/v1/jobs` answers, so 027 and 029
  are applied.
- Both repos are clean. Infra `main` equals `origin/main` (`720a621`). Steeple's working tree
  differs from `ccafd98` only in docs and untracked tools, and `origin/main` is `7131e2a`.
  Another session has pushed commits that aren't in this checkout. They are not deployed:
  the live bundle equals `ccafd98`. While this audit ran, another session added uncommitted
  changesets `030-jobs-statement-link.sql` and `031-jobs-dev-seed-statement-links.sql` and edited
  `tools/check-deploy-migrations.py`. The PASS above came from the committed checker before
  those edits. Changeset 030 must go into the infra bundle when that work deploys. The import
  code (`JobImportService`, `JobPostingExtractor`, `GuardedPageFetcher`) is not among that
  session's edits, so the import trial in area 6 is still valid.

### Verified broken or missing

- **The production box and its volumes were rebuilt on 5–6 December 2026.**
  `hosts/syd1.yaml`: "REBUILD 2026-12-05: the old droplet was destroyed … Only the platform
  stacks are assigned until each app's data and images are restored." Infra commit `ecd006d`:
  "Bring Slop Radio and Steeple back on rebuilt syd1". `stacks/open-radio/README.md`: "The
  original droplet and its volumes were destroyed … the empty database was seeded from
  `bootstrap.sql.age`, the 2026-10-12 snapshot". Nothing records whether Steeple's database was
  restored or started empty. The job tables held no roles before the rebuild either. But any
  earlier accounts and agreements, and the venue site's data, are presumably gone, and
  `docs/runbooks/mvp-release.md` does not mention the rebuild.
- **No evidence of offsite backups.** The `pg-backup` sidecar runs `pg_dumpall` of every
  database, including `steeple`, daily at 03:00 UTC to a local volume, keeping 7. It uploads
  offsite only when `S3_ENDPOINT` and `BACKUP_S3_URI` are set
  (`stacks/postgres/scripts/pg_backupall.sh:45-50`). Neither is in `stacks/postgres/config.env`.
  They may be in its `secrets.env.age`, which I did not read. The rebuild restored Radio from a
  two-month-old snapshot, not a backup, which suggests no usable offsite dump existed. The local
  backup volume went with the old droplet.

### Could not be verified, and what the owner must do

- **Row counts.** The infra docs give no read-only query path. Postgres has no host port, and
  SSH is break-glass only (`docs/DEPLOYCTL.md:43-44`). On the box:
  `docker exec -i postgres-postgres-1 psql -U steeple -d steeple -c 'select (select count(*) from job_organizations) orgs, (select count(*) from job_places) places, (select count(*) from jobs) jobs, (select count(*) from job_applications) apps, (select count(*) from users) users;'`
  (it may need `PGPASSWORD` for the steeple role).
- **Backups.** `docker exec postgres-pg-backup-1 ls -1t /backups` should list a dump dated
  today. `docker exec postgres-pg-backup-1 tail -20 /var/log/pg_backup.log` shows either
  `uploading … ->` or `offsite upload skipped`. If skipped, set `S3_ENDPOINT`,
  `BACKUP_S3_URI`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` for the postgres stack, then
  do one restore drill (runbook gate 5).
- Record in `docs/runbooks/mvp-release.md` what happened to Steeple's database in the rebuild.

## 5. The live site, signed out

### Verified working

`curl -D -` against each address (Cloudflare in front, `cf-cache-status` present):

| Address | Status | Cache-Control | Notes |
|---|---|---|---|
| `/` | 200 | `no-cache` | content policy, `X-Frame-Options: DENY` |
| `/post` | 200 | `no-cache` | |
| `/applied`, `/posted` | 200 | `no-store` | `X-Robots-Tag: noindex, nofollow` |
| `/role/does-not-exist` | 404 | `no-cache` | the API's page, `X-Robots-Tag: noindex` |
| `/terms.html`, `/privacy.html` | 200 | `no-cache` | identical to `main` |
| `/robots.txt` | 200 | `public, max-age=14400` | `Sitemap: https://steeple.jeremyvun.com/sitemap.xml` |
| `/sitemap.xml` | 200 | `public,max-age=3600` | holds only `/` |
| `/api/v1/jobs` | 200 | none | `items: []`, `totalCount: 0`, seven areas |
| `/no-such-page` | 404 | `no-cache` | the 404 page, `noindex` |
| `/admin` | 302 | | to `auth.jeremyvun.com` (Authelia) |

In headless Chrome a first visitor at `/` sees "No roles posted yet · When an employer posts a
role, it is listed here. · Post a role for free" and map tiles. There are no page errors and no
policy violations. The only console line is the expected signed-out `401 /api/v1/auth/refresh`.
The deployed bundle is the build of `main` `ccafd98` (area 1).

### Verified broken or missing

- **`/app.js` and `/app.css` reach browsers with `cache-control: max-age=14400`**, although
  nginx sends `no-cache` (`nginx.conf`, `location /`). Cloudflare's zone "Browser Cache TTL"
  (4 hours) is overriding it: the responses show `cf-cache-status: REVALIDATED` and
  `max-age=14400`. These two files have fixed names. After the next deploy, a visitor who loaded
  the site in the previous 4 hours keeps the old app, which talks to the new API, until the
  cache expires. Fix in Cloudflare: Caching → Configuration → Browser Cache TTL → "Respect
  Existing Headers", or a Cache Rule for this host.
- `/health` and `/health/ready` answer the 404 page publicly. That's fine, but external uptime
  monitoring cannot use them.

## 6. Import from a link

### What the code reads

`POST /api/v1/jobs/import` is anonymous, 6 per minute per IP, and stores nothing
(`JobPostingController.cs:20-31`). `GuardedPageFetcher` (`Proxies/Jobs/GuardedPageFetcher.cs`)
fetches only `https` on port 443 to a DNS name that resolves to public addresses. It follows at
most 3 redirects, gives up after 5 s, reads at most 2 MB, accepts only `text/html`, and sends no
cookies with the user agent `Mozilla/5.0 (compatible; job-listing-reader)`. It does not run
JavaScript. `JobPostingExtractor.Read` (`Services/Jobs/JobPostingExtractor.cs:50-105`) uses the
first schema.org `JobPosting` in a JSON-LD block: title, organization name and website,
employment type, remote flag, place, pay, closing date (`validThrough`) and description.
Otherwise it uses `og:title` or `<title>` and `og:description` or the meta description. It never
fills the organization's kind or the statement of belief. The role type is guessed from the
title.

### Trial against the local Development API (:5300, code at `ccafd98`)

Run from this Mac, not from the production droplet:

| Page | Fetch with the importer's agent | Result |
|---|---|---|
| JazzHR, Prison Fellowship "Legislative Strategist \| Georgia" (`prisonfellowship.applytojob.com/apply/iaydZzZlVC/…`) | 200, has `JobPosting` | **Good.** Title, organization "Prison Fellowship" plus website, full-time, Atlanta GA, $70,000–85,000/year, closes 2027-02-16, description 7,317 characters. Marked remote. Missing: kind, role type, statement. |
| Idealist, the same role (`idealist.org/en/nonprofit-job/022b125a…`) | 200, has `JobPosting` | **Good.** Title, organization "Prison Fellowship National Office - Northern Virginia", but the website is Idealist's page for the organization, not theirs. Full-time, Lansdowne VA, $60,000–68,000/year, closes 2026-12-20, description 7,336 characters. Missing: kind, role type, statement. |
| BSK Theological Seminary board, Culpeper Baptist "Children's Director" (`bsk.edu/job/…`) | 200, no `JobPosting` | **Partial.** Title "Children's Director - BSK Theological Seminary" (the site name is left in), role type children, description 369 characters (meta description only). Missing: organization, employment, place, pay, closing date. |
| A church's own page, The Falls Church `/employment` | 200, no `JobPosting` | **Poor.** Title "Employment — The Falls Church", nothing else. The page lists several roles; a church's careers page usually looks like this. |
| SBC of Virginia job board (`jobboard.sbcv.org/job/uzwv9q/…`) | 200, but a 10 KB JavaScript shell | **Wrong.** Returns 200 with title `| SBC Virginia` and nothing else, where it should say it could not read the page. |
| ChurchStaffing.com (`churchstaffing.com/job/274039/…`) | 429, "Vercel Security Checkpoint" (also with a browser agent) | `422 import_unreadable` |
| Career.com (`career.com/job/galilee-united-methodist-church/…`) | 403 | `422 import_unreadable` |

Also refused outside the importer: Monster (403), The Gospel Coalition's board (403
"Just a moment…" Cloudflare challenge), Dallas Theological Seminary's board (403).

### Verified broken or missing

- A JavaScript-rendered page, or one whose only title is the site name, comes back as success
  with a meaningless title (`| SBC Virginia`) and is not reported as unreadable.
- Titles keep the site's suffix ("… - BSK Theological Seminary", "… — The Falls Church").
- The big ministry job boards (ChurchStaffing, The Gospel Coalition) and general boards
  (Monster, Career.com) refuse automated fetches. Import works for sites that publish
  `JobPosting` markup and allow plain fetches: hiring systems like JazzHR, and Idealist.

### Could not be verified

- What production can read. The droplet is a DigitalOcean address in Sydney, and bot screens
  treat data-centre addresses more harshly than this Mac's. Production should be expected to
  read the same pages or fewer. After the owner signs in, try the JazzHR address above in
  production's posting step.

---

Evidence that only exists on this machine (scratch, not committed):
`/var/folders/2w/krx53_8d0wz9bnc02rvllb8w0000gn/T/tmp.jac9xj4xve/out/` has `post.png`,
`google-popup.png` and `apple-popup.png` with their JSON, `root/` has the root page probe, and
`pages/import-*.json` has the import answers.
