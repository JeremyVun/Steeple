# Contracts — persistence: domain model & invariants

SSE additions verified against source on 2026-09-06.

> **Scope:** the shape of the data and the rules the **database itself** enforces — entity
> graph, invariants, the geofence, and the Liquibase-owns-schema / database-first EF working
> rule. Wire shapes are in the endpoint seam files; conventions: see `conventions.md`.
> Verified against `db/changelog/001–022` and `src/Steeple.Persistence/` (2026-08-09).

## Ownership rule (non-negotiable)

- **Postgres is the system of record.** Local dev: compose, Postgres 18, host port **5433**.
- **Liquibase owns the schema and the seed** (`db/changelog/`, formatted SQL, run by a one-shot
  `migrate` service between postgres-healthy and the apps). **No application ever migrates.**
- **EF Core 10 + Npgsql, database-first:** `Steeple.Persistence` mirrors the Liquibase schema
  **by hand**, column-for-column. Connection string key `SteepleDb`.
- **Recipe for a schema change:** add a *new* `--changeset author:id` block to
  `db/changelog/00X-*.sql` (never edit an applied changeset — checksums must not move) →
  update the matching entity in `Models/` + config in `Configurations/` → `docker compose up -d
  migrate` (or full reset). Indexes and constraints live in SQL first.
- EF is pinned to **10.0.4** (Npgsql provider constraint) — do not bump above it.

## Domain model

```
Venue 1─* Room 1─* RoomPhoto
  slug, address, lat/long (indexed), IsIdentityVerified, venue type, Timezone (IANA),
  BookingMode (013: int, 0=Instant DEFAULT, 1=Manual — host-chosen, read at submit time),
  UpdatedAtUtc, ProviderEditedAtUtc
                        Room: capacity, price (NOT NULL, CHECK > 0), house rules, flags enums as
                        int bitmasks (Amenity / AccessibilityFeature / ActivityType),
                        Status (Draft/Published/Unlisted), UpdatedAtUtc,
                        PublishRequestedAtUtc / FirstPublishedAtUtc / ProviderEditedAtUtc /
                        OperatorUnlistedAtUtc / OperatorUnlistedBy
                        (moderation state — see manage.md)
                                RoomPhoto: legacy Url (full-size, always populated) +
                                StorageKey/ThumbUrl/CardUrl/CreatedAtUtc (upload pipeline)

users 1─* user_logins (unique (Provider, Subject))    users 1─* refresh_tokens (hashed, rotating)
users 1─* user_agreements (per-version ToS/Privacy)   users 1─* notifications (inbox = truth)
users 1─* devices                                     venues 1─* venue_managers *─1 users
venues 1─* venue_verification_requests 1─* venue_verification_documents

notification_outbox — durable email/push envelopes written atomically with inbox rows;
  due-row partial index, lease attempts, delivered/terminal-failure stamps (020). An email
  with no inbox row (kind `jobApplicationSent`) names what it is about in its payload's
  `aboutId` instead of `notificationId`, so deleting that thing deletes the email

users 1─* idempotency_records (016: PK (UserId, Scope, Key) → ResourceId, CreatedAtUtc;
  the spent-key ledger for manage creates)

data-retention indexes (021) — global oldest-first scans for terminal tokens, notifications,
  replay keys, private correspondence, and terminal outbox rows

rooms 1─* room_open_hours (per-weekday [start,end) windows)
rooms 1─* room_blackout_dates (unique (RoomId, Date))

rooms 1─* applications *─1 users (organizer)
  ActivityType, GroupSize, venue-local schedule (dates/times + optional DaysOfWeek mask),
  IntentText, OrganizationName?, Status, ExpiresAtUtc;
  unique filtered (OrganizerId, IdempotencyKey)
  applications 1─* application_messages (the "ask" thread)
  applications 1─* application_counter_offers (history kept; partial unique index =
    at most one Status=0 (open) counter per application)

applications 1─0..1 bookings (created by instant submit, manual approval, or accepted counter;
  unique ApplicationId; EndDate always bounded)
  bookings 1─* booking_occurrences (denormalized RoomId; UTC StartUtc/EndUtc; venue-local LocalDate)
    EXCLUDE USING gist ("RoomId" WITH =, tstzrange("StartUtc","EndUtc") WITH &&)
      WHERE ("Status" <> 3)      ← cancelled rows leave the constraint = cancellation frees slots
    booking_occurrences 1─* booking_reminders (sent-ledger; unique (OccurrenceId, Kind);
      Kind 0 = comingUp (T−7d, first upcoming occurrence), 1 = tomorrow (T−1d, every one))
  bookings 1─* ratings (unique (BookingId, RateeType); Stars 1..5; Comment ≤1000; HiddenAtUtc?;
    VenueId/OrganizerId denormalized)

users + PaymentCustomerId?, PaymentMethodBrand?, PaymentMethodLast4?, PaymentMethodSetAtUtc?
  (014 — provider customer id + a DISPLAY cache of the saved method; never a PAN)
bookings + PricePerOccurrence?, Currency? (014 — price snapshot at confirmation; both null =
  legacy/offline booking, nothing ever charges)
venues 1─0..1 venue_payment_accounts (014: ProviderAccountId unique, DetailsSubmitted,
  ChargesEnabled, PayoutsEnabled, OptedInAtUtc?; 023 adds ProvisioningKey unique,
  nullable ProviderAccountId during provisioning, Provider (mock|stripe), RequirementsDue text[], DisabledReason?)
payment_webhook_events (023: PK Source + ProviderEventId; provider account/object id, type,
  received/processed timestamps, attempts, safe last error; no raw event payload)
booking_occurrences 1─* payments (014: Amount, Currency, ApplicationFee, ProviderPaymentId
  unique-when-set, Status int (0 Pending|1 RequiresAction|2 Succeeded|3 Failed|4 Refunded|
  5 Disputed), FailureCode?, RefundedAtUtc?; BookingId denormalized;
  partial unique (OccurrenceId) WHERE Status <> 3   ← at most one LIVE payment per occurrence;
  failed attempts are superseded history, never deleted)

analytics_events — legacy table (001); the live analytics path is stdout → Promtail → Loki.
```

## DB-enforced invariants

- **No double-booking:** occurrence rows exist only for confirmed bookings; the `btree_gist`
  exclusion constraint rejects overlap atomically; applications never hold slots. The
  constraint is an *expression* over two `timestamptz` columns (no range column) so Persistence
  stays provider-agnostic. `CK_booking_occurrences_range` additionally requires `EndUtc >
  StartUtc`. `[)` semantics let back-to-back slots coexist.
- **One booking per application, ever:** unique `bookings.ApplicationId`.
- **Idempotent submit:** filtered unique `(OrganizerId, IdempotencyKey)` on `applications`.
- **Idempotent manage creates:** `idempotency_records` PK `(UserId, Scope, Key)` → `ResourceId`
  (016). Written in the same transaction as the venue/room it bought, so the PK *is* the race
  guard: two overlapping creates with one key can only land one, and the loser rolls its
  resource back with it. `Scope` ∈ `manage.venue.create` | `manage.room.create` — persisted
  strings, never renamed without a data migration. Rows are retained for 30 days, as are
  applications' per-row keys; the bounded retention sweep then removes the replay key without
  touching the created resource. Venues have no owner column (ownership is `venue_managers`),
  which is why this is a table rather than the applications module's per-row column
  (`contracts/manage.md`).
- **One open counter-offer per application:** partial unique index on
  `application_counter_offers (ApplicationId) WHERE Status = 0`.
- **Priced listings only:** `rooms."PricePerHour"` NOT NULL + `CHECK (> 0)` (010 — free
  listings were removed from the product).
- **Durable takedowns:** `CK_rooms_operator_unlisted_not_published` rejects `Status=Published`
  whenever `OperatorUnlistedAtUtc` is set, closing stale/concurrent service-write races.
- **One rating per direction:** unique `(BookingId, RateeType)`, `Stars` CHECK 1..5.
- **One reminder per occurrence per kind:** unique `booking_reminders (OccurrenceId, Kind)` —
  the sweep claims the row (`INSERT … ON CONFLICT DO NOTHING`) *before* dispatching, so a
  double run, a restart mid-sweep or a second replica cannot double-send (015).
- **No double-charging:** partial unique `payments (OccurrenceId) WHERE Status <> 3` — a
  charge claims its occurrence with a Pending row *before* the gateway is called, so a
  concurrent sweeper/request loses the insert, not the money; failed attempts leave the
  predicate so retries can claim again (`contracts/payments.md`).
- **Slug uniqueness:** unique `venues.Slug`, unique `rooms (VenueId, Slug)`; slugs are derived
  once from the name and never change.
- **Identity:** unique `user_logins (Provider, Subject)`; refresh tokens stored only as SHA-256
  hashes; unique `devices.FcmToken`.
- **Cheap operator queues:** partial indexes on `rooms.PublishRequestedAtUtc`,
  `rooms.ProviderEditedAtUtc`, `rooms.OperatorUnlistedAtUtc`, `venues.ProviderEditedAtUtc`
  (all `WHERE … IS NOT NULL`), and
  on visible (`HiddenAtUtc IS NULL`) ratings by venue/organizer.

## Rules enforced in services (not the DB)

- **State machines** (`Pending → NeedsInfo ⇄ → CounterOffered ⇄ → Approved | Declined |
  Withdrawn | Expired`) are validated in services; statuses are stored as `int` and emitted as
  stable camelCase strings.
- **Timezone correctness:** schedules are venue-local wall-clock, materialized per-date in
  `venues.Timezone` by `ScheduleMaterializer` — **never** by adding fixed UTC intervals.
  DST rules are pinned by unit tests.
- **Bounded recurrence:** occurrences are a finite set materialized at booking confirmation;
  renewal is a
  *new* booking that re-checks availability.
- **Flags-enum filtering** is a bitwise mask in SQL; multi-value matching is **AND** ("room
  accepts *all* requested").
- **Availability rules are enforced** when a schedule is checked or committed; the exclusion
  constraint remains the final concurrency authority for confirmed-slot races.
- **Only Published rooms are publicly visible** — search filters status in SQL *and*
  `ListingService` gates direct id/slug lookups (Draft/Unlisted → 404).
- **Operator takedowns are manager-proof:** `OperatorUnlistedAtUtc` is only written by Admin;
  Manage refuses every transition back to Published while it remains set.

## Geofence

One hardcoded beachhead, config section `Geofence` in the API's appsettings — currently the
`"Washington metropolitan area"`, lat 38.30–39.55, lng −78.25–−76.35, centre
38.9072 / −77.0369. `GeofencePolicy` clamps any requested viewport/radius into the beachhead
(out-of-area → **empty results, not errors**) and rejects out-of-area detail lookups (404).
Launch-suburb swap = one config change. Search is bounding-box + haversine — no PostGIS at
single-metro scale.

> Dev hazard: without production geocoding credentials, `StubGeocodingGateway` resolves
> **every** address to the beachhead centre.

## Committed inbox signals (022, 2026-09-06)

An AFTER INSERT row trigger on `notifications` calls
`pg_notify('steeple_notifications', NEW."UserId"::text)`. Signals arrive after commit;
rollback emits none, and repeated recipients in a transaction may coalesce. No content
crosses the channel and no EF entity/column changes. Both API and Admin writes are covered;
read-state updates are not. Liquibase installs it before API rollout; the API checks
installation before stream admission and never repairs schema.

NOTIFY queue exhaustion can fail the originating commit, including at commit time.
Listener absence loses signals, not inbox rows; reconnect snapshots repair missed state.
A dedicated listener must never remain in a long transaction. Queue diagnostics and
migration/proxy checks: [notification stream runbook](../runbooks/notification-stream.md).

## Booking price and mode (024)

`bookings.InAppPayment` is a non-null boolean (default false). Migration 024 backfills true
only for bookings that already had a price snapshot. The check constraint requires a price and
currency for in-app collection. New offline bookings also store a price and currency; old
unpriced bookings stay unpriced. Price presence is never a charge authorization.

## Availability configuration (025)

`rooms.AvailabilityConfiguredAtUtc` records an explicit availability save, including an empty one.
Existing rooms with open-hour or blackout rows are backfilled. Null preserves legacy no-rules
behavior; an explicit empty configuration means closed. Scheduled occurrences retain their
reservation independently of the parent booking status.

## Job board (027, 2026-11-21)

Wire and rules: `jobs.md`. Enum columns are integers (`Steeple.Persistence/Constants/Job*`).

```
users 1─* job_organizations (who is hiring; one owner)
  job_organizations 1─* jobs *─0..1 job_places (a town and state, once, with its centre and AreaKey; a role's own street address and point are on jobs)
    jobs 1─* job_applications *─1 users (applicant; the résumé's private store key and file facts)
```

Enforced by the database:

- **An organization is one owner's use of one name:** unique `(OwnerUserId, lower(Name))`, however
  the name is cased.
- **One row per town:** unique `job_places (lower(Town), State)`; every role in a town shares
  its point.
- **A role has a place unless it is remote:** `CK_jobs_place_unless_remote`. A remote role may
  still name one.
- **A street address comes with its point:** `CK_jobs_address_with_point`. `jobs."AddressLine"`,
  `"Postcode"`, `"Latitude"` and `"Longitude"` are all null (the role is placed by its town
  alone), or the line and both coordinates are set.
- **Slugs never collide:** unique `jobs.Slug`.
- **One application per person per role:** unique `job_applications (JobId, ApplicantUserId)`.
- **No résumé is orphaned by a cascade:** both foreign keys of `job_applications` are
  `ON DELETE RESTRICT` (Postgres answers SQLSTATE 23001), so a role or an applicant's account
  cannot be deleted while an application row remains. The service that deletes either must
  first delete each stored file and its row together. `users → job_organizations → jobs`
  does cascade, so deleting an owner stops at the same guard.
- **A used town stays:** `jobs.PlaceId` is `ON DELETE RESTRICT`.
- **Hours a week are 1 to 80:** `CK_jobs_HoursPerWeek` (031). Nothing for a full-time role is
  judged in the service.
- **An application's status is a known mark:** `CK_job_applications_Status` holds `Status` to
  0 new, 1 contacted, 2 not a fit (031).

Judged in the service, not the database: whether a role is listed (`JobListingRule`; no
worker flips `Status` at expiry), and a town's `AreaKey` (`JobAreas.KeyFor`, stored when the
town is first seen and not recomputed on read).

Indexes: open roles newest first (`IX_jobs_Open_PublishedAtUtc`, partial on `Status = 1`),
roles by organization, `IX_jobs_Retention (ExpiresAtUtc, Id)` for the retention scan, and
`job_applications (ApplicantUserId, CreatedAtUtc)` for a person's own applications. The two
`lower(…)` unique indexes are expressions and exist in SQL only; the EF configurations do not
declare them.

`029-jobs-one-description.sql` (2026-11-22) folded each role's responsibilities,
qualifications and benefits into `jobs.Summary` (now at most 10,000), then dropped those
columns and `Attendance`. A role has one description.

`030-jobs-application-statement.sql` (2026-12-10) added `job_applications."StatementVersion"`,
which 034 dropped again.

`031-jobs-hours-and-application-state.sql` (2026-12-10, design §17.15; changeset id
`steeple:031-jobs-hours-and-application-state`, not the deleted 031's) added
`jobs."HoursPerWeek"` (`smallint`, nullable), `job_applications."Status"` (`integer NOT NULL
DEFAULT 0`), `"OpenedAtUtc"` and `"UpdatedAtUtc"` (`timestamptz`, nullable), with the two checks
above. Every column is nullable or defaulted, so an image from before it runs against the
tables unchanged and a rollback is an image swap. An application row is now updated in place
(a change, the owner's mark) and deleted by its sender (a withdrawal); those three take a row
lock (`SELECT … FOR UPDATE`, `EfJobApplicationRepository`) so they apply one after another.
Since design §17.16 a change sets only `"UpdatedAtUtc"` and never clears `"OpenedAtUtc"`; the
row is unopened while `"OpenedAtUtc"` is null or earlier than `"UpdatedAtUtc"` (`jobs.md`, "Opened"). An
employer whose last role moved to another of the owner's employers is deleted
(`jobs.md`, "Changing the employer's name"); it has no other dependents.

`032-notifications-named-user.sql` (2026-12-10) added `notifications."NamedUserId"` (`uuid`,
nullable, partial index where set, no foreign key: accounts are anonymized, never deleted). It
is an account a row names other than its recipient, set through `NotificationRecipient`'s third
field and never sent to a client (`NotificationService` maps the inbox explicitly).
`jobApplicationWithdrawn` sets it, to the applicant who withdrew, and so does
`jobApplicationChanged` (2026-12-10), to the applicant who changed their application; that one is
deleted with its application (`JobApplicationRemoval`). `JobAccountCleanup` calls
`INotificationRepository.DeleteInvolvingAsync`, which deletes the withdrawal rows sent to or
naming the account being deleted and every `notification_outbox` row whose `notificationId` is
one of them, in the deletion's transaction. Nullable, so an image from before it writes these
rows unchanged.

`034-jobs-no-statement-role-address.sql` (2026-12-10, design §17.21) is two changesets.
`034-jobs-no-statement` drops the five columns that recorded Steeple's statement (three on
`job_organizations`, one on `jobs`, one on `job_applications`, named in the changeset): the
product has no statement any more. **An image from before it reads those columns, so it is not
an image swap:** 034 ships in the same deployment as the image that no longer names them, and a
rollback of the image needs the changeset's rollback first (the columns come back empty).
`034-jobs-role-address` adds `jobs."AddressLine"` (`character varying(200)`), `"Postcode"`
(`character varying(10)`), `"Latitude"` and `"Longitude"` (`double precision`), all nullable,
with `CK_jobs_address_with_point`; an older image runs against them unchanged. The fixture
`028-jobs-dev-seed.sql` still writes the statement columns and runs before 034, so it is not
edited.

`028-jobs-dev-seed.sql` is a fixture like
`002-seed.sql`: applied locally and by the integration fixture, excluded from the deployment
bundle. `033-jobs-dev-seed-about.sql` (2026-12-10, design §17.16) is another, applied after it:
it gives every seeded organization a `.example` website and a few lines of About (`jobs.md`,
"Dev seed"), an `UPDATE` by seed id, so 028 stays as applied. `/health/ready` selects from `jobs`,
so an API deployed ahead of 027 reports not ready.
