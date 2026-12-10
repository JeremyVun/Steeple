# Contracts — Applications, bookings, notifications (was CONTRACTS §5)

> **Scope:** the apply/instant-book loop — application submit, thread messages, counter-offers,
> decisions/withdrawal; bookings, occurrences, cancellation, no-show, ratings writes; and the
> notification inbox. Also the `GET /manage/venues` stub clients use to decide whether to show
> a provider surface (full manage CRUD lives in `manage.md`).
> Conventions/governance (errors, pagination, idempotency, enum tokens): see `conventions.md`.
> Legend: ✅ built & live · 🔲 planned.

## Applications, notifications ✅ *(built 2026-07-04 — ROADMAP Phase 2)*, bookings ✅ *(built 2026-07-04 — Phase 3)*

### `POST /api/v1/listings/{roomId}/applications` ✅ (auth + Turnstile + Idempotency-Key + rate limit)
```jsonc
{ "activityType": "children", "groupSize": 15,
  "schedule": { "frequency": "recurringWeekly" | "oneOff",
                "startDate": "2026-09-01", "endDate": "2026-12-15",   // endDate mandatory when recurring
                "daysOfWeek": ["tuesday", "thursday"], "startTime": "09:00", "endTime": "11:30" },
  "intentText": "Toddler playgroup, ~15 people…", "turnstileToken": "…",
  "organizationName": "Vienna Toddler Playgroup", // optional ≤200 chars
  "quote": { "pricePerHour": 45.00, "currency": "USD",
             "houseRules": "No open flames. Clean-up required before departure." } }
```
`schedule.daysOfWeek` *(replaced `dayOfWeek: string` 2026-07-05 — clean break, no released
clients)*: array of weekday tokens (`"sunday"`…`"saturday"` — `conventions.md` §2.1),
**one or more, distinct, emitted sorted Sunday-first**; required when `frequency` is
`recurringWeekly`, must be null/absent for `oneOff`. Multi-day = one application/booking
(e.g. Tue+Thu weekly is a single request materializing occurrences on both days).

→ `201 Application` (an `Idempotency-Key` replay returns the original as `200` — including a
replay that raced a concurrent identical submit: the unique index resolves the winner and the
loser answers with it, 2026-08-07). Errors:
`400 invalid_application` (bad token / malformed or unbounded schedule / past start date —
judged against the **venue's local** today, not UTC's (2026-08-07) / a recurring term none of
whose selected weekdays occur between its dates — it would materialize zero occurrences),
`402 payment_method_required` *(additive 2026-08-05, while `payments.enabled` — save a method
via `payments.md` first; applies to every room, instant or manual)*,
`403 turnstile_failed`, `404 room_not_bookable` (unknown **and** unpublished rooms answer
identically — no existence leak),
`409 quote_changed` (missing or no longer exact `quote`; review the room terms and submit again),
`409 schedule_unavailable` (any occurrence outside open hours / on a blackout / already booked —
body carries the per-date conflict list, `manage.md` "Guest availability reads"; skipped for
rooms with no availability rules), `409 slot_taken` *(instant venues only, below)*,
`429 rate_limited` (per-account `apply` policy, shared with messages — **not** with card
setup, which has its own `payments` policy since 2026-08-05; see `api-ports.md`).

**Instant book ✅ *(2026-08-05 — `docs/backlog/booking-modes.md`; decoupled from
`payments.enabled` 2026-08-08)*:**
when the room's venue is in `instant` mode (`RoomDetail.bookingMode`, `discovery.md`), the
submit **is the booking transaction** — the same one-SaveChanges machinery approval uses, under
the same exclusion constraint; first valid request wins. The `201` response is the application
with `status: "approved"` and `bookingId` set; losing a race answers `409 slot_taken` and
**nothing persists** (no application row — unlike approval's auto-decline, there was nothing to
decline). Post-commit, the first occurrence charges (`payments.md`; a no-op while payments are
off — the booking is simply offline); the organizer gets the
booking-confirmed notification/email (`applicationApproved`, `deepLink: /bookings/{id}`) and
the venue's managers get a `bookingReceived` notice. The host's lever is **rescind** = the
normal booking cancel, which refunds in full any time. `manual` venues keep the entire
request→approve flow below unchanged; counter-offers exist only in manual mode.

**Uncarded instant-book caps *(2026-08-08 — booking-modes.md "Decoupled from payments")*:**
a guest with **no payment method on file** may hold at most **3 upcoming bookings at the
venue / 10 overall** (confirmed bookings with scheduled time still ahead). An over-cap
instant submit is not an error — it **falls back to request→approve** and answers `201` with
`status: "pending"`, so clients must read the outcome from the response's status, never from
`bookingMode` alone. A verified payment method lifts both caps; while `payments.enabled` the
402 gate has already proven one, so the caps only bind in the payments-off era.

`Application` ✅: `{ id, roomId, roomName, venueName, venueSlug, roomSlug,
organizer{id, displayName, ratingSummary?{averageStars, ratingCount, noShowCount,
completedBookings}}, activityType, groupSize,
schedule{…}, intentText, organizationName? /* additive 2026-07-08: "Who's asking" */,
status, createdAtUtc, decidedAtUtc?, expiresAtUtc,
bookingId? /* set once approved — the booking it created */, messageCount,
messages: [{id, senderId, body, sentAtUtc}],
hasPaymentMethod /* additive 2026-08-05: the organizer has a card on file — host-visible
trust signal; always true for applications submitted behind the 402 gate */,
quote? /* {pricePerHour, currency, houseRules}; null only for legacy rows */ }`
`status`: `pending | needsInfo | counterOffered | approved | declined | withdrawn | expired`.
List endpoints return `messages: []` (thread stays behind the detail fetch); `messageCount` is
always set. Undecided applications auto-expire 14 days after submission (lazy sweep on read —
no worker).

The quote must exactly equal the published room's terms when the request is first submitted.
The server saves that reviewed rate, currency, and rules with the application; a later listing
edit cannot alter either party's agreement. Replaying an existing `Idempotency-Key` returns its
original application before checking current terms. Applications created before the snapshot
schema retain a null quote and cannot be approved or counter-accepted: those actions return
`409 quote_required` without changing application or counter state, so the organizer must review
and submit a new request.

**Counter-offers ✅ *(built 2026-07-05 — availability plan commit 8; behind `booking.counter_offers`)*:**

`Application` gains additive `counterOffer?` — the latest non-superseded counter
(`CounterOfferDto`): `{id, schedule: ScheduleDto, message?, status, createdAtUtc,
respondedAtUtc?}`, `status` ∈ `open | accepted | declinedByOrganizer | superseded | lapsed`.
At most one counter is ever `open` (DB partial unique index); history rows stay on the thread.

- `POST /api/v1/applications/{id}/counter-offer` ✅ (venue manager, `apply` limit) —
  `{schedule, message?}`. Validates like a submit (incl. the availability check against
  rules + confirmed bookings → `409 schedule_unavailable`, `manage.md`). Supersedes any open
  counter, moves the application to `counterOffered`, refreshes the 14-day expiry, notifies the
  organizer (`CounterOfferReceived`). `409 invalid_state` once decided.
- `POST /api/v1/applications/{id}/counter-offer/respond` ✅ (organizer, `apply` limit) —
  `{decision: "accept"|"decline"}`. **Accept is a booking transaction on the counter
  schedule** (the application keeps the original ask); an exclusion-constraint race →
  `409 slot_taken` and the application is auto-declined, identical to approval. Decline →
  application returns to `pending`, counter becomes `declinedByOrganizer`, host notified.
  `409 invalid_state` when no counter is open.
- While `counterOffered`: messages flow normally (and do **not** flip the status the way the
  pending⇄needsInfo thread rule does); host **decline** stays allowed; host **approve** is
  blocked (`409 invalid_state` — the ball is in the organizer's court). Expiry, withdrawal,
  and decline all mark an open counter `lapsed`.

- `GET /api/v1/me/applications` ✅ (organizer) · `GET /api/v1/manage/applications` ✅ (provider
  inbox; empty list — not an error — for non-managers) — pagination per `conventions.md`,
  filter by `status`. The filter (and `totalCount`) matches **effective** status (2026-08-07):
  an undecided application past `expiresAtUtc` already counts as `expired` even before a read
  has persisted the lazy sweep's flip — `?status=pending` can never return an expired row.
- `GET /api/v1/applications/{id}` ✅ — full `Application` incl. `messages` (party-scoped: organizer or a `venue_manager` of the room's venue; others 404). The thread screen's fetch.
- `POST /api/v1/applications/{id}/messages` ✅ — `{body}` (either party; the "ask" thread). A
  provider message on `pending` → `needsInfo`; the organizer's answer → back to `pending`.
  **`approved` takes messages too (2026-08-09)** — a booking is still a correspondence, and
  either party may write on it — but the status does **not** move: the pending⇄needsInfo
  rhythm says whose move it is, and after a yes it is nobody's. The `ApplicationMessage`
  notification (email + inbox row) fires the same way. `declined`, `withdrawn` and `expired`
  stay closed.
  Errors: `409 invalid_state` on a closed application, `400 invalid_application`,
  `429 rate_limited`.

**Correspondence retention (2026-08-09):** private user-authored text is removed two years
after the correspondence closes. A declined or withdrawn application closes at `DecidedAtUtc`;
an expired application closes at `ExpiresAtUtc` — **effectively** expired counts, so a
`pending`/`needsInfo`/`counterOffered` row nobody ever read again (its lapse never persisted by
the lazy sweep) is closed by its deadline all the same; an approved application stays open with its
booking until cancellation or the final occurrence ends. The sweep deletes
`application_messages` and clears the application's `IntentText`/`OrganizationName`, counter-offer
notes, and the booking cancellation reason. It deliberately preserves the application, booking,
occurrence, payment, and rating rows — including structured schedules, lifecycle status, price
snapshots, amounts, currency, and provider transaction references — so message deletion cannot
erase or weaken financial, availability, dispute, or rating history. Notification inbox/outbox
copies follow their separate 12-month/30-day policies.

- `POST /api/v1/applications/{id}/decision` ✅ (provider, `apply` limit since 2026-08-07) —
  `{decision: "approve"|"decline", message?}`.
  `403 not_venue_manager` · `409 invalid_state` once decided. ✅ Phase 3: **approve is the
  booking transaction** (status flip + booking + occurrences commit atomically); when the
  exclusion constraint fires → `409 slot_taken` and the application is **auto-declined**
  with the organizer notified.
- `POST /api/v1/applications/{id}/withdraw` ✅ (organizer, `apply` limit since 2026-08-07).
  `409 invalid_state` once decided.

**Transitions are serialized (2026-08-07):** every state-changing write (decision, withdraw,
message status flips, counter-offer, counter response, expiry sweep) saves through the
application row's concurrency token (Postgres `xmin` — no schema change), so two callers
racing on one application leave exactly one winner and a booking that agrees with it; the
loser answers `409 invalid_state` ("changed while the request was in flight") instead of
silently overwriting. Approve-vs-withdraw in either order is proven by
`ApplicationConcurrencyTests` alongside `BookingIntegrityTests`.

Manager detail reads of undecided applications additionally carry an additive `conflicts?`
digest (host-only) — specified with the availability engine in `manage.md`.

### `GET /api/v1/manage/venues` ✅ → `[{id, name, slug}]` — venues where the caller is a `venue_manager` (empty for non-providers); clients use it to decide whether to show a provider surface. Full CRUD lives in `manage.md`.

### Bookings ✅ *(built 2026-07-04 — created by instant submit, manual approval, or counter-offer acceptance; there is deliberately no `POST /bookings`)*
`Booking` ✅: `{ id, applicationId, roomId, roomName, venueName, venueSlug, roomSlug,
venueTimezone, organizerId, organizerName, type: "oneOff"|"recurring", startDate, endDate,
schedule{…}, status: "confirmed"|"completed"|"cancelled", createdAtUtc,
cancelledBy? /* null on a cancelled booking = system (payment-failure term cancel) */,
cancelledAtUtc?, cancelReason?,
nextOccurrence? /* the next live occurrence — set on lists too */,
occurrences: [{id, startUtc, endUtc, localDate, status: "scheduled"|"occurred"|"noShow"|"cancelled", noShowMarkedBy?,
  paymentStatus? /* additive 2026-08-05: "pending"|"requiresAction"|"succeeded"|"failed"|"refunded"|"disputed";
  absent while never charged and on offline bookings */}],
payment /* additive 2026-08-05 (payments.md): {mode: "inApp"|"offline", perOccurrenceAmount?,
  currency?, nextChargeAtUtc? /* when the next unpaid occurrence charges; null when nothing
  remains or offline */} */,
quote? /* {pricePerHour, currency, houseRules}; null only for pre-quote legacy bookings */,
ratings?{byOrganizer?{stars, comment?, createdAtUtc}, byVenue?{stars, comment?, createdAtUtc}, canRate, rateByUtc?} }`
List endpoints return `occurrences: []` (the set stays behind the detail fetch);
`nextOccurrence` is always populated where one exists. `localDate` and `schedule` are
venue-local; `startUtc/endUtc` are the DST-correct instants. Reads apply the lazy sweeps
(past occurrences → `occurred`, finished terms → `completed`, the one renewal-due nudge) —
no background worker.

- `GET /api/v1/me/bookings` ✅ · `GET /api/v1/manage/bookings` ✅ (empty list for
  non-managers) · `GET /api/v1/bookings/{id}` ✅ (party-scoped; others 404) — pagination per
  `conventions.md`, filter by `status`. The filter (and `totalCount`) matches **effective**
  status (2026-08-07): a confirmed booking with no scheduled time left ahead already counts as
  `completed` before the sweep persists it — `?status=confirmed` never returns finished terms.
- `POST /api/v1/bookings/{id}/cancel` ✅ — `{reason?}` (≤500 chars), either party.
  **Asymmetric since 2026-08-05 (booking-modes.md refund table — SYSTEM_DESIGN §17):**
  a **guest** cancel frees occurrences beyond the 48h notice window (nearer ones stand,
  their charges stand, and they remain no-show markable); a **host** cancel/rescind frees
  **every** scheduled occurrence immediately — the window binds only guests — and every
  charge on a freed occurrence refunds in full automatically (`payments.md`). Other party
  notified. Errors: `409 invalid_state` (not confirmed), `400 invalid_booking`,
  `429 rate_limited`.
- `POST /api/v1/occurrences/{id}/no-show` ✅ — no body; either party marks the other on a
  past, non-cancelled occurrence (feeds ratings, Phase 6). `409 invalid_state` when future,
  cancelled, or already marked.
- `POST /api/v1/bookings/{id}/ratings` ✅ — `{stars: 1..5, comment?}` (`comment` ≤1000
  chars, trimmed, whitespace-only stored as null); party-scoped, direction inferred
  from the caller (organizer → venue, venue manager → organizer), one immutable row per
  direction. Opens after the booking has a past `occurred`/`noShow` occurrence; closes 14 days
  after completion/cancellation. `204` on success. Errors: `400 invalid_rating`,
  `409 invalid_state`, `404 not_found`, `429 rate_limited`. The immutable rating row and
  `ratingReceived` inbox/outbox work commit together; the server's `rating_submitted` analytics
  event runs only after that commit.

### Notifications (inbox = truth) ✅
`GET /api/v1/me/notifications?after=<cursor>&pageSize=` →
`{ items: [{id, type, createdAtUtc, readAt?, payload{…}}], nextCursor? }` — newest first;
`after` is the opaque `nextCursor` from the previous page (unreadable cursors read from the top).
`type` ∈ `applicationReceived | applicationMessage | applicationApproved |
applicationDeclined | bookingCancelled | renewalDue | ratingReceived | listingApproved |
listingDeclined | counterOfferReceived | counterOfferAccepted | counterOfferDeclined |
paymentFailed | occurrenceRefunded | bookingReceived | jobApplicationReceived |
jobApplicationWithdrawn | jobApplicationChanged | bookingReminder` (additive; `paymentFailed`/`occurrenceRefunded` go to the
organizer, `bookingReceived` is the host-side instant-booking notice, and
`bookingReminder` is the reminder worker's nudge — payments payloads carry the
booking display fields + `bookingId`, `occurrenceId?`, `amount?`, `currency?`,
`deepLink: "/bookings/{id}"`).
`payload` for the application types: `{applicationId, roomId, roomName, venueName, venueSlug,
roomSlug, organizerName, status, senderName?, messageAdded, deepLink}` (`senderName` is present
on `applicationMessage`; `messageAdded: true` means an approve/decline decision also added a
thread message; deepLink = the canonical path registry in `infra.md`); for
`bookingCancelled`/`renewalDue`: the same display fields with `bookingId` and
`deepLink: "/bookings/{id}"`; for `ratingReceived`: the same booking display fields with
`bookingId` and `deepLink: "/bookings/{id}"` but no stars/comment; for `bookingReminder` (the T−7d / T−1d
sweep, `api-ports.md`): the booking display fields plus `{bookingId, occurrenceId,
reminderKind: "comingUp" | "tomorrow", startsAtUtc, localDate, deepLink: "/bookings/{id}"}` —
one row per party per occurrence, deduped by the `booking_reminders` ledger; for
`listingApproved`/`listingDeclined` (written by Admin on a
moderation decision, `manage.md`): `{roomId, roomName, venueName, venueSlug, roomSlug,
status: "published" | "declined", note?, deepLink}` (`note` is the operator's optional
decline/approve comment; `deepLink` is `/space/{venueSlug}/{roomSlug}` on approval, `/inbox`
on decline); for `jobApplicationReceived` (the job board, `jobs.md` → Applying; sent to the
role's owner in the application's transaction): `{jobId, applicationId, jobTitle, employerName,
applicantName, deepLink: "/posted/{jobId}/applications/{applicationId}"}`. It never carries
the note, the reply address or the résumé, and neither does its email (subject
`New application: {jobTitle}`, button "Read the application"). The deep link is a job-site
address; the venue site prints the row and has no screen behind it.
For `jobApplicationWithdrawn` (2026-12-10, `jobs.md` → `DELETE /me/job-applications/{id}`;
sent to the role's owner in the withdrawal's transaction, as an inbox row, push work and one
email): `{jobId, jobTitle, employerName, applicantName, deepLink: "/posted/{jobId}/applications"}`.
No `applicationId`: the application is gone, and the row is not deleted with it. The row keeps
the applicant's account id in `notifications."NamedUserId"` (never on the wire), so deleting the
applicant's account deletes the row with its email and push work; deleting the owner's account
deletes it too (`jobs.md` → `DELETE /me/job-applications/{id}`). It never
carries the note, the reply address or the résumé; its email is subject
`Application withdrawn: {jobTitle}`, body "{applicantName} withdrew their application for
{jobTitle} at {employerName}." then "Their note and résumé are no longer on Steeple.", CTA
"See applications" (copy deck §0, Round 5).
For `jobApplicationChanged` (2026-12-10, `jobs.md` → `PUT /me/job-applications/{id}`; sent to
the role's owner when a change replaces a version they had opened, at most once per opening, as
an inbox row, push work and one email): `{jobId, applicationId, jobTitle, employerName,
applicantName, deepLink: "/posted/{jobId}/applications/{applicationId}"}`. Like a withdrawal it
keeps the applicant's account id in `notifications."NamedUserId"`, and it is deleted with its
application (withdrawal, account deletion, the retention sweep; `JobApplicationRemoval`) as
`jobApplicationReceived` is. It never carries the note, the reply address or the résumé; its
email is subject `Application updated: {jobTitle}`, body "{applicantName} updated their
application for {jobTitle} at {employerName}." then "Their latest note and résumé are on
Steeple, under Roles you posted.", CTA "Read the application" (copy deck §0, Round 9). The venue
site's inbox line is the body's first sentence.
**Email-only kind `jobApplicationSent`** (2026-12-10, `jobs.md` → Applying): the applicant's
confirmation that their job-board application went in. It is never an inbox row or a push, so
it is not in the `type` list above, not a wire token (`tests/fixtures/wire-tokens.json` leaves
it out) and never reaches a client. It is written through `IEmailOutbox.EnqueueAsync` (the
dispatcher's email-only path) as one email `notification_outbox` row in the application's
transaction, with the same CTA line every email gets ("See what you sent on Steeple",
deep link `/applied?role={slug}`), `aboutId` = the application id in place of `notificationId`, and
`notification_sent` with `channel: "email"`. Deleting the application deletes that row.
`POST /api/v1/me/notifications/read` — `{ids: […]}` (at most 100 ids, matching the maximum
inbox page; foreign/unknown ids ignored). More than 100 → `400 too_many_notification_ids`;
the request body is capped at 8 KiB. FCM pushes
carry `{notificationId, type, deepLink}` only — the inbox row is the payload of record.
Email fan-out (Resend adapter behind `IEmailGateway`) and push fan-out (FCM adapter behind
`IPushGateway` ✅, built 2026-07-04) are durable: the dispatcher writes channel-specific
`notification_outbox` rows in the same transaction as the inbox rows, and
`NotificationOutboxWorker` delivers bounded leased batches. Provider failures retry with
exponential backoff; exhausted rows stamp `FailedAtUtc` and emit an error for Loki/Grafana.
Process loss leaves a lease that becomes due again. Delivery is therefore **at least once**: a
provider may accept a message immediately before process loss prevents the success stamp, so
consumers must tolerate a rare duplicate. Without configured `Email:ApiKey` /
`Push:ServiceAccountJson[Path]`, the Development adapters capture/log and accept delivery locally.
Channel policy is intentionally quieter than inbox policy: API-dispatched events always create an
inbox row and push work, but `ratingReceived` never creates email work. `bookingReminder` creates
email only for the T−1d reminder on a booking's **first** occurrence; T−7d and later recurring
occurrences remain inbox/push-only. Direct correspondence, decisions, booking changes, renewal,
and financial events retain email because they require action or change a commitment. Admin
listing moderation remains inbox-only by design.
Inbox notifications are retained for 12 months. Delivered or terminally failed outbox envelopes
are retained for 30 days after their terminal stamp; unfinished outbox work has no age-based
deletion path.
Every email ends with one CTA line the **dispatcher** composes from the payload's own `deepLink`
— `{Email:WebBaseUrl}/?goto=<url-encoded deepLink>` (`web.md`), or nothing at all where no web
origin is configured. Composition sites never build URLs; gateways never edit bodies.

### `GET /api/v1/me/notifications/stream` (2026-09-06)

Authorized bearer SSE, scoped only by `sub`; no recipient parameter, replay cursor or
query token. `exp` must be present, valid and strictly future regardless of JWT clock skew.
Success is `200`, `Content-Type: text/event-stream; charset=utf-8`,
`Cache-Control: no-store, no-transform`, `X-Accel-Buffering: no`. Admission registers the
subscription before its initial invalidation; every committed inbox insert (API or Admin)
can coalesce into another invalidation. Each event is exactly:

```text
event: invalidate
data: {}

```

The blank line terminates it; no `id`/`retry` fields. Flush promptly, emit
`: heartbeat\n\n` after 30 idle seconds, and close at JWT expiry or five minutes,
whichever comes first. Every write/flush has a five-second deadline; request abort,
listener loss and host shutdown close the response. Failures after headers never append JSON.

Before headers, unready listener → `503 notification_stream_unavailable` +
`Retry-After: 5`; four streams/user or 256/process → `429 rate_limited` +
`Retry-After: 60`. Existing global API and nginx rate limits still apply. Admission has
no queue; each subscriber holds at most one pending content-free signal. Read-state
updates do not signal. Mobile mirrors the `{}` payload but uses FCM and snapshots.
The snapshot remains authoritative; no event guarantees retained/replayed delivery.

**Adding a new inbox event type (the extension recipe — additive, no migration):**
1. Add a `NotificationType` value (`Persistence/Constants/NotificationType.cs`); the wire
   token is its camelCase name. The `notifications` table stores type as int + payload as
   JSON — no schema change, ever.
2. At the domain site, one call: `INotificationDispatcher.NotifyAsync(recipients, type,
   payload, email?)`. The payload carries the display fields plus `deepLink` (a path from
   `infra.md`'s registry). The inbox row is the record of truth; email + push fan-out,
   the CTA, and `notification_sent` analytics ride free. That event means the inbox/outbox
   transaction committed; provider terminal failures are a separate worker error signal.
3. Web: one `case` in `lineFor` (`Web.v2/src/ui/notifications.js`) — having a sentence IS
   the print test — plus an optional `ACTION_LABEL` entry. Inbox rendering, unread/read,
   and deep-link follow come free. Mobile: the equivalent in
   `mobile/lib/features/inbox/` + `core/models/wire_enums.dart` when it should print there.
4. Document the type and payload in this section, same commit.
Clients that predate the type ignore it silently by design (unknown = unprinted), so the
server may ship first.

Schedule validation checks every materialized session against the current instant at submission,
counter proposal, and confirmation. Sessions already started, including earlier today, are rejected
as `invalid_application`; a recurring approval cannot silently omit earlier sessions. A daylight-saving
transition that produces a non-positive UTC duration is also rejected before persistence.

Application transitions and booking actions commit their business records and inbox/outbox work atomically. A dispatcher failure rolls the action back, so a request key can be retried safely. Notification delivery providers remain asynchronous. Charges/refunds run after commit; a failed immediate payment callback is recovered by the payment sweep.

Confirmation emails include the saved hourly rate, duration-adjusted session price, house rules,
48-hour guest cancellation notice and contextual support at jvun@steepleapp.co. Payment copy
uses the confirmed booking's collection mode, with explicit direct-payment instructions for
offline bookings. Counter-offer emails calculate the proposed duration using the original quote.
