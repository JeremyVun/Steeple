# Contracts — Steeple.Api internal architecture (ports & modules)

SSE additions verified against source on 2026-09-06.

> **Scope:** the API's *internal* contract — which module owns what, every port interface and
> the adapter that implements it, and the rules a new module must follow. Wire shapes are in
> `discovery.md` / `identity.md` / `applications.md` / `manage.md`;
> conventions/governance: see `conventions.md`. Verified against
> `src/Steeple.Api/Extensions/ServiceCollectionExtensions.cs` (2026-08-09).

## Layering

```
controller (thin HTTP edge) → service (use-case logic + port interfaces) → proxy (adapter)
```

`Services/` own use-case logic and **define** the port interface for anything external;
`Proxies/` implement them. `AddSteepleApi` (`Extensions/ServiceCollectionExtensions.cs`) is the
composition root and the only place adapters are chosen. Cross-cutting pipeline: trusted one-hop
forwarded headers (real client IP + proto behind caddy/nginx) → JwtBearer auth
(`MapInboundClaims=false`, so `sub`/`sid` survive) → rate limiting → ProblemDetails errors.

**The limiter runs *after* authentication, and the order is load-bearing.** The per-account
policies partition on the `sub` claim; before authentication `context.User` is still
anonymous, so every one of them silently fell back to per-IP and everyone behind one NAT
shared a single bucket — which is exactly what those policies exist to avoid. Corrected
2026-08-05 (`Program.cs`), found by driving the guest loop, invisible to the test suite.

Every one of `Contracts/ Controllers/ Services/ Proxies/ Configuration/ Extensions/ Utils/`
grows by **module subfolder** (e.g. `Services/Applications/`). Folder-matched namespaces are
project-wide global usings — `Namespace = Project.Folder`, no per-file usings.

## Module map

| Module | Owns | Key services / ports |
|---|---|---|
| Discovery | search, listing detail by id/slug, suburbs, sitemap, geofence endpoint (`Controllers/ListingsApiController.cs`, route `api/v1`) | `IListingService`, `IRoomRepository`, `IGeofencePolicy` |
| Identity | SSO verification, own token issue/rotation, `/me`, agreements, deletion, devices (`Controllers/Identity/`) | `IIdentityService`, `IIdentityRepository`, `IIdTokenVerifier` (×2, +dev), `IAccessTokenIssuer`, `ITurnstileVerifier` |
| Applications | apply → message → counter-offer → decide state machine; venue-manager authz reads (`Controllers/Applications/`) | `ApplicationService` orchestrates `ApplicationTransitionRules`, `ApplicationSchedulePolicy`, `ApplicationExpiryPolicy`, `ApplicationNotifications`, and `ApplicationPresentation`; ports: `IApplicationService`, `IApplicationRepository`, `IVenueManagerRepository` |
| Bookings | confirmation transaction (instant submit/manual approval/counter acceptance), occurrences, cancel, no-show, lazy sweeps (`Controllers/Bookings/`) | `IBookingService`, `IBookingRepository`, `ScheduleMaterializer` (pure) |
| Ratings | double-blind ratings + public review reads (`Controllers/Ratings/`) | `IRatingService`, `IRatingRepository` (SQL-side reveal predicates, grouped summary aggregates, and bounded review projections) |
| Payments | method-on-file, per-occurrence charging + failure ladder, refunds, payout onboarding, the `PaymentSweeper` worker (`Controllers/Payments/` — `contracts/payments.md`) | `IPaymentService`, `IPaymentRepository`, `IPaymentGateway`, `IHostPaymentOnboardingService`, `IConnectOnboardingGateway`, `ChargePlanner` (pure) |
| Notifications | inbox rows (= truth), cursor paging, transactional email/push outbox + delivery worker (`Controllers/Notifications/`) | `INotificationService`, `INotificationRepository`, `INotificationDispatcher`, `NotificationOutboxWorker`, `INotificationStream`, `IEmailGateway`, `IPushGateway`, `IDeviceRegistry` |
| Reminders | the T−7d / T−1d upcoming-booking sweep + its sent-ledger (no controller; its worker is enabled by `ReminderOptions.Enabled`) | `IBookingReminderService`, `IBookingReminderRepository` |
| Retention | daily bounded deletion/redaction of terminal tokens, notifications, replay keys, private correspondence, terminal outbox rows, and job applications with their résumé files (no controller) | `IDataRetentionService`, `DataRetentionService`, `DataRetentionWorker`; `IPrivateDocumentStore` for the files |
| Manage | venue/room CRUD, verification requests, publish/moderation stamps (`Controllers/Manage/`) | `IManageService`, `IManageRepository`, `IVenueManagerRepository`, `IGeocodingGateway` |
| Availability | open hours + blackouts; free-window computation for guests, hosts, and the publish gate | `IAvailabilityService`, `IAvailabilityRepository`, `AvailabilityCalculator` (pure) |
| Media | photo upload pipeline + storage | `IMediaService`, `IMediaRepository`, `IImageProcessor`, `IMediaStore` |
| Flags | config-backed flag reads + the public client allowlist (`Controllers/FlagsController.cs`) | `IFeatureFlags`, `IPublicFlagsService` |
| Analytics | client event ingest + the stdout sink every module emits through | `IEventIngestService`, `IAnalyticsSink` |
| Jobs | the job board, web-only: board, role and Where reads; publish, edit, close, reopen and the caller's own roles; import from a link; applying, the two lists of applications and the résumé download (`Controllers/Jobs/` — `contracts/jobs.md`) | `IJobReadService`, `IJobRepository`, `ITownGeocoder`, `JobListingRule` and `JobAreas` (pure), `JobWhereCache`; `IJobPostingService` over `IJobPostingRepository`, with `JobPostingRules` (pure field rules), `JobSlug`, and `IJobPlaceSuggestions` (the Location box's rows, over `IGeocodingGateway`); also `ITurnstileVerifier`, `IEmailGateway` (the operator email, sent directly after commit, not through the notification outbox) and `IServiceTransaction`; `IJobApplicationService` over `IJobApplicationRepository` and `IPrivateDocumentStore`, with `ResumeFileRule` (pure: what a résumé may be) and `INotificationDispatcher` (the employer's notice, in the application's transaction); `IJobAccountCleanup`, which `IdentityService.DeleteMeAsync` calls before it anonymizes an account; `IJobImportService` over `IJobPageFetcher`, with `JobPostingExtractor`, `HtmlBlocks` and `RoleTypeGuess` (pure: a page's text in, role fields out) and `ITurnstileVerifier` |

Availability is consumed by other modules **only** through `IAvailabilityService` (Manage's
publish gate and Listings' public `openHours` both go through the port).

## Port → adapter

| Port | Adapter |
|---|---|
| `IRoomRepository` | `RoomRepository` (EF, bounding-box query) |
| `IGeofencePolicy` | `GeofencePolicy` (pure logic over the `Geofence` config section; singleton). **The served-area seam**: `Bounds`/`Center`/`AreaName`/`TimezoneId`/`IsServed`/`ResolveSearchBounds` are area-neutral by design — the single beachhead is this implementation's policy, and serving more areas (or the world) is a new implementation behind this port (SYSTEM_DESIGN §17, 2026-08-07) |
| `IGeocodingGateway` | Explicit `Geocoding:Mode`: `apple` selects `AppleMapsGeocodingGateway` (geocode + autocomplete; ES256-JWT/access-token cache), `google` selects `GoogleGeocodingGateway`, and Development may select `StubGeocodingGateway`. `AutocompleteAsync(text, unitedStatesOnly, ct)`: the venue forms pass `false` (the configured market), the job board's Location box `true`, which asks for United States addresses and towns and returns each result's state (`AddressSuggestion.State`). The stub answers that call from `JobBoardPlaces`, a fixed list the browser suites rely on |
| `ITownGeocoder` | The same adapter `Geocoding:Mode` selects for `IGeocodingGateway`, registered a second time under this port: it answers a United States town's canonical name, state and centre, which the address port does not return. Reached from a public route only behind `JobWhereCache` and the `jobs-where` policy |
| `IJobRepository` | `EfJobRepository` (listed roles through `JobListingRule.Listed`; the board is a projection that never loads a role's long text) |
| `IJobPostingRepository` | `EfJobPostingRepository` (an owner's roles of any status; `LockOwnerAsync` takes a transaction-scoped Postgres advisory lock per account, which is what makes "confirm once", the 20-role limit and one role per idempotency key hold under concurrent requests; a new town is inserted with `ON CONFLICT DO NOTHING` against the SQL-only unique index) |
| `IAnalyticsSink` | `StdoutLogAnalyticsSink` (one structured JSON line → stdout → Promtail/Loki) |
| `IIdTokenVerifier` ×2 (+1) | `GoogleIdTokenVerifier` / `AppleIdTokenVerifier` (JWKS via cached OIDC discovery, explicit enabled/disabled modes); `DevIdTokenVerifier` registered **only** when `Auth:DevLoginEnabled` |
| `IIdentityRepository` | `EfIdentityRepository` (users, logins, refresh tokens, agreements) |
| `IAccessTokenIssuer` | `JwtAccessTokenIssuer` (HS256; key required; repository-known keys rejected in Production) |
| `IRefreshRotationGrace` | `MemoryRefreshRotationGrace` (one per-process commit task per predecessor; concurrent browser refreshes await the committed successor pair) |
| `ITurnstileVerifier` | `CloudflareTurnstileVerifier` (explicit enabled/disabled mode; enabled failures fail closed) |
| `IApplicationRepository` | `EfApplicationRepository` (full display-graph loads) |
| `IVenueManagerRepository` | `EfVenueManagerRepository` (read-only; Admin writes the links) |
| `IManageRepository` | `EfManageRepository` (venue/room CRUD, venue-manager-scoped) |
| `IAvailabilityRepository` | `EfAvailabilityRepository` |
| `IBookingRepository` | `EfBookingRepository` (same-room creates queue on a transaction-scoped room-row lock before the GiST exclusion check; atomic save translates SQLSTATE 23P01) |
| `IRatingRepository` | `EfRatingRepository` (shared SQL reveal predicate: visible opposite direction or strict post-window expiry; grouped summaries and counted, ordered review pages project no booking graph) |
| `IPaymentGateway` | `MockPaymentGateway` (instant success; card ending 0002 declines) — real guest charging remains deferred |
| `IPaymentRepository` | `EfPaymentRepository` (claim-first charge rows under the partial unique index; sweep advisory lock) |
| `INotificationRepository` | `EfNotificationRepository` (atomic inbox/outbox insert, lease-based bounded outbox claims with `SKIP LOCKED`, delivery/failure stamps, cursor paging, caller-scoped mark-read) |
| `INotificationDispatcher` | `NotificationDispatcher` (inbox + email/push outbox rows in one transaction; no provider calls on request paths) |
| `IEmailGateway` | `ResendEmailGateway` (typed HttpClient; `resend` mode required in Production, disabled/no-PII-log in Development); wrapped by `DevMailboxEmailGateway` when `Email:DevMailboxEnabled` |
| `IDevMailbox` | `FileDevMailbox` (JSON-lines under the content root, capped ring; registered **only** with `Email:DevMailboxEnabled`) |
| `IBookingReminderRepository` | `EfBookingReminderRepository` (read-only over bookings/occurrences; claims via `INSERT … ON CONFLICT DO NOTHING`) |
| `IPushGateway` | Explicit `Push:Mode`: `fcm` selects `FcmPushGateway`; `disabled` selects `LoggingPushGateway` |
| `IDeviceRegistry` | `EfDeviceRegistry` (token upsert, ownership-scoped unregister) |
| `IImageProcessor` | `ImageSharpImageProcessor` (metadata-first 12,000px/30 MP/single-frame gate, two-process concurrency cap, auto-orient, full metadata strip, 400/800/1600px JPEG variants, source SHA-256 retained for diagnostics only; ImageSharp 3.1.x) |
| `IMediaRepository` | `EfMediaRepository` (manager-scoped room/photo rows) |
| `IMediaStore` | Explicit `Media:Mode`: `objectStorage` selects `S3MediaStore`; Development local-disk mode selects `LocalDiskMediaStore` served at `/media` |
| `IPrivateDocumentStore` | Put, open for reading, delete; it never returns a URL. The same `Media:Mode` switch: `objectStorage` selects `S3PrivateDocumentStore` (the media bucket and credentials, every object `private`, keys under `resumes/`); otherwise `LocalDiskPrivateDocumentStore`, which writes to `Jobs:PrivateDocumentRoot`, a folder the API does not serve. Production therefore always uses object storage. Résumés are its only use (`jobs.md` → Résumés) |
| `IJobPageFetcher` | `GuardedPageFetcher`, the only adapter that requests an address a stranger supplies. `https` on 443 to a DNS name whose every address is public, the connection pinned to the checked address, at most three redirects each checked again, five seconds, 2 MB, `text/html`, no cookies or credentials (`jobs.md` → The fetch rules). It answers fetched, refused or failed and never says why. No setting; registered as a singleton. Tests hand it a fake resolver and connection |
| `IFeatureFlags` | `ConfigFeatureFlags` (reads the `Flags:` config section — never a network call) |
| `IPublicFlagsService` | `PublicFlagsService` (hardcoded public allowlist — see `infra.md`) |
| `IEventIngestService` | `EventIngestService` (validate/allowlist/enrich, no persistence of its own) |

Lifetimes follow one rule: anything touching `SteepleDbContext` is **scoped**; pure/config-derived
and cache-holding things (geofence policy, analytics sink, token issuer, JWKS verifiers, image
processor, media store, flags) are **singletons**. `NotificationOutboxWorker` opens one fresh scope
per bounded batch, so its transient email gateway and EF context live through every delivery stamp.
`DataRetentionWorker` likewise opens a fresh scope for one config-backed daily pass;
`DataRetentionService` processes each data class oldest-first with a hard ceiling of 500 rows per
class per pass. Financial graph rows and legal acceptances are never deletion targets. Job
applications are the one class with files: their pass runs after the others have committed,
deletes each batch's files and then its rows, and leaves the rows when the file store fails.

## Rate-limit policies (`Extensions/RateLimitingExtensions.cs`)

Fixed 1-minute windows: global 300/min per account/IP · `discovery` 120/min per IP ·
`auth` 10/min per IP · `refresh` 60/min per IP · `apply` 5/min per account, per-IP fallback
(application submit/message/decision/withdraw/counter writes plus booking cancel, no-show and
ratings) · `payments` 10/min per account (putting
a card on file) · `manage` 30/min per account · `media` 12/min per account ·
`availability` 30/min per IP · `events` 60/min per IP · `jobs-where` 30/min per IP (the one
public route that reaches the metered geocoder) · `jobs-post` 10/min per account, per-IP
fallback (publishing, editing, closing and reopening a role; set on the controller class) ·
`jobs-apply` 5/min per account, per-IP fallback (applying for a role) · `jobs-import` 6/min
per IP (import from a link, the one route that fetches a stranger's address) · `jobs-places`
60/min per account, per-IP fallback (the posting form's Location suggestions, each a metered
geocoder call) · `jobs-account` 120/min per account, per-IP fallback (a person's own job board
reads and an employer's marks: `GET /me/jobs`, `GET /me/job-applications`, a role's
applications, a mark, a résumé; above `manage` because those screens read again each time they
are shown, design §17.24 E14).
All answer `429` + `Retry-After` with ProblemDetails `code: rate_limited`.

`payments` was split out of `apply` on 2026-08-05: card setup is a two-call handshake in the
*middle* of an ordinary first request (submit → `402` → setup → mock-confirm → submit), so on
the shared budget a guest had spent four of five permits before they could answer the host's
first question. Anything added here should ask the same question — is this endpoint part of
somebody's single journey, or is it the journey's repetition that needs limiting?

## Module rules (hard)

1. **Nothing mutates another module's data except through the owning module's service.**
   Cross-module reads go through a port (e.g. Manage's publish gate → `IAvailabilityService`).
2. **`Api/Contracts` must not leak Persistence types.** Wire DTOs are self-contained records;
   mapping lives in `Extensions/*Mappings.cs` (`ListingMappings`, `ApplicationMappings`,
   `BookingMappings`, `ManageMappings`, `FlagEnumExtensions`, `GeoDtoExtensions`).
3. **Controllers stay thin** — bind, call one service, map the result/problem
   (`ManageProblemExtensions` turns service outcomes into ProblemDetails `code`s).
4. **New folders keep the `Namespace = Project.Folder` convention** so the project-wide global
   usings keep working.
5. **The API never migrates the database** — Liquibase owns the schema (`persistence.md`).

## Notification stream ports (2026-09-06)

`INotificationStream` owns atomic readiness/admission, non-blocking recipient publication,
and disposable subscriptions. `InMemoryNotificationStream` is singleton: four/user,
256/process, one drop-oldest signal slot/subscriber; disposal releases capacity once and
removes empty users. Listener loss atomically closes subscriptions and admission.
`PostgresNotificationListener` is a hosted adapter with one dedicated non-pooled,
non-enlisted SteepleDb connection. It validates the installed trigger shape, commits LISTEN, then admits.
Sequential idle waits and 30-second SELECT 1 probes share that connection (five-second
connection/probe deadlines), including under sustained traffic. Recovery uses bounded
jitter, with reset after 60 healthy seconds. No request owns a DbContext or DB connection
for stream duration. The HTTP writer serializes signals/heartbeats and bounds each write.

Host onboarding is separate from `IPaymentGateway`: `IHostPaymentOnboardingService` maps to
`HostPaymentOnboardingService`; `IConnectOnboardingGateway` maps to
`StripeConnectOnboardingGateway` in sandbox Stripe mode or `MockPaymentGateway` for Development.
Account provisioning/readiness and minimal webhook persistence stay in `IPaymentRepository`.
