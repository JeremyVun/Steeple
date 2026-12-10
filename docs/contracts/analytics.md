# Contracts — Analytics events (was CONTRACTS §7)

> **Scope:** the client event-ingest endpoint (`POST /api/v1/events`) and the complete event
> taxonomy — every event name, its source (server-authoritative vs client), and its key props.
> Adding an event = update this table + emit + (if client-sourced) add to the allowlist and each
> client batcher whose surface can produce it.
> Conventions/governance: see `conventions.md`. Legend: ✅ built & live · 🔲 planned.

**Ingest** ✅ *(built 2026-07-04 — ROADMAP Phase 4)*: `POST /api/v1/events` (anonymous OK — a
valid bearer token still enriches with `userId`; per-IP `events` rate-limit policy, 60/min; no
Turnstile — the allowlist + drop rules below are the abuse defense)
```jsonc
{ "sessionId": "<client guid>", "events": [
    { "name": "map_interacted", "occurredAt": "…Z", "props": { "kind": "pan" } } ] }
```
`202` always (fire-and-forget; never throws). Only the client-sourced taxonomy rows below are
accepted — everything else, plus batches over 50 events, names over 64 chars, and props over
~2KB serialized, is silently dropped. Server enriches accepted events (`userId` if authed,
`uaClass`: mobile/desktop/bot from a cheap User-Agent sniff, `sessionId`, `occurredAt` (client) +
`receivedAt` (server clock)) and writes one JSON line per event to stdout → Promtail → Loki
(SYSTEM_DESIGN §12) via the existing `IAnalyticsSink`.

**Taxonomy** (PRD funnel; server-authoritative events are *only* ever emitted server-side):

| Event | Source | Key props |
|---|---|---|
| `search_performed` ✅ | server | filters, resultCount, zeroResult (+ additive: hasWhenFilter, whenMode `oneOff\|recurring\|none`, timeOfDay?, weekdayCount?, amenities[]) |
| `listing_viewed` ✅ | server | roomId, venueId |
| `map_interacted` ✅ | client | kind (pan/zoom/pin/locate) |
| `application_started` ✅ / `application_submitted` ✅ | client / server | roomId; activityType, frequency, groupSize |
| `sso_started` ✅ / `sso_completed` ✅ | client / server | provider?, surface, trigger / provider, surface, isNewUser |
| `application_decided` ✅ | server | outcome, timeToDecisionHours (+ `autoDeclined, reason: "slot_taken"` on the race-lost path; additive `viaCounterOffer`) |
| `booking_confirmed` ✅ / `booking_cancelled` ✅ / `no_show_marked` ✅ | server | bookingId, type, occurrenceCount (+ additive `weekdayCount`, `viaCounterOffer`; + additive 2026-08-05 `instant`, `isPaid`) / cancelledBy (+ additive `cancelledBy: "system"`, `reason: "payment_failure"`, `cancelRemainingTerm` on the failure-ladder path) / markedBy |
| `rating_submitted` ✅ | server | rateeType, stars, hasComment |
| `notification_sent` ✅ / `notification_opened` ✅ | server / client | type (since 2026-12-10 also `jobApplicationWithdrawn` and `jobApplicationChanged`), channel (`inbox+email+push`, `inbox+push`, or `email` for an email with no inbox row: since 2026-12-10 `jobApplicationSent`, the applicant's confirmation, `jobs.md`), recipientCount (`notification_sent` means durable inbox/outbox commit; provider terminal failures are worker error logs) |
| `booking_reminder_sent` ✅ | server | bookingId, kind (`comingUp` \| `tomorrow`), recipientCount — one per claimed reminder, both parties counted together |
| `venue_created` ✅ / `room_created` ✅ | server | venueId, suburb / roomId, venueId |
| `job_posted` ✅ *(2026-11-21)* | server | jobId, organizationId, roleType, employment, employerKind, state (null when the role has no place), isRemote, payStated, closingDateStated, imported. Not emitted for an idempotent replay |
| `organization_affirmed` ✅ *(2026-11-21)* | server | organizationId, statementVersion — one each time an employer confirms the job board's statement, emitted just before that publish's `job_posted` |
| `job_edited` ✅ / `job_closed` ✅ / `job_reopened` ✅ *(2026-11-21)* | server | jobId. `job_closed` is not emitted for a role that was already closed. No job event carries a title, an employer name or an email address |
| `job_application_submitted` ✅ *(2026-11-21)* | server | jobId, organizationId, resumeType (`pdf` \| `docx` \| `doc`), statementVersion (additive 2026-12-10: the statement of faith's version the applicant agreed to, null when the role does not ask). Emitted after the application commits; a refused application emits nothing. It carries no note, no file name, no applicant name and no email address |
| `job_application_changed` ✅ / `job_application_withdrawn` ✅ / `job_application_status_set` ✅ *(2026-12-10)* | server | jobId, organizationId, resumeReplaced (bool: the change carried a new file) / jobId, organizationId / jobId, status (a `jobApplicationStatuses` token). Each is emitted after its commit; a refused or not-found request emits nothing, and `job_application_status_set` only when the status actually changes (an `opened`-only mark emits nothing). No note, file name, applicant name or email address (`jobs.md`, Applying) |
| `job_import_attempted` ✅ *(2026-11-21)* | server | outcome (`read` \| `no_title` \| `refused` \| `failed`), host (the host name of the address sent, lower case; null when it was not an address). One per `POST /jobs/import` that passed Turnstile. `refused` is an address the fetch rules turn away, `failed` a page that could not be fetched, `no_title` a page with nothing to read (no `JobPosting`, and no title with 80 characters of description; `jobs.md`, "What is read from the page"). Never the path, the query or anything read from the page |
| `job_board_viewed` ✅ / `job_viewed` ✅ / `job_where_changed` ✅ / `job_filter_changed` ✅ / `job_map_focused` ✅ / `job_view_switched` ✅ / `job_shared` ✅ *(2026-11-21)* | client (job board) | roles (count) / slug, from / kind, via / group, count / kind, level / view / slug, how: `share` (the phone's share sheet) or `copyLink`; `copyMessage` and `print` retired with the "Send to someone" menu (2026-12-09) — sent by `Steeple.Jobs.Web/src/data/events.js` through the shared batcher |
| `job_apply_started` ✅ / `job_post_started` ✅ / `job_question_shown` ✅ / `job_question_left` ✅ *(2026-11-21)* | client (job board) | slug (once for a role in a visit, when its apply screen opens) / how: `blank` when the first step is first drawn for a new draft, `import` each time "Fill in from a link" fills the steps (so a draft begun blank and then filled from a link sends both; a link that could not be read sends nothing) / form: `apply`, question: the question's id from `data/questions.js` (`name` when the account has no real name, `note`, `resume`, and `replyEmail` once its input is shown; `faith` retired 2026-12-09 with the statement notice), the first time it is drawn / retired: nothing can be passed since posting became steps (2026-11-22), so no client sends it. No job event carries a note, a résumé name or an email address — sent by `Steeple.Jobs.Web/src/data/events.js` |
| `job_post_step_viewed` ✅ *(2026-11-22)* | client (job board) | step: `organization`, `role`, `pay`, `description` or `review` — the first time each step is drawn for a draft (the draft remembers the steps seen). `start` was retired with the Start step (9 December 2026) |
| `venue_verification_requested` ✅ | server | venueId, documentCount |
| ~~`venue_verification_decided`~~ | retired 2026-08-05 (the separate verification decision is gone; the first-listing `listing_moderated` covers it) | — |
| `listing_publish_requested` ✅ | server | roomId, venueId |
| `photo_uploaded` ✅ | server | roomId, photoId |
| `open_hours_updated` ✅ | server | roomId, windowCount, blackoutCount |
| `availability_viewed` ✅ | server | roomId, dayCount |
| `availability_checked` ✅ | server | roomId, available, conflictCount |
| `counter_offer_sent` ✅ | server | applicationId, roomId, superseded (bool) |
| `counter_offer_responded` ✅ | server | applicationId, decision, timeToResponseHours |
| `listing_moderated` ✅ | Admin (stdout, same log-line shape) **and** server (`IAnalyticsSink`, for automatic listing publication) | roomId, venueId, outcome (approved/declined), actor — `actor` is the operator's `Remote-User`, `"auto:trusted_host"` for later listings, or `"auto:review_disabled"` when the first-listing gate is off |
| `listing_unlisted_by_operator` ✅ | Admin (stdout only) | roomId, venueId, actor — the abuse/DMCA takedown lever |
| `job_taken_down_by_operator` ✅ / `job_restored_by_operator` ✅ *(2026-11-21)* | Admin (stdout only) | jobId, organizationId, actor — the job board's takedown lever and its undo; `actor` is the operator's `Remote-User`. No title, employer name or email address |
| `application_submitted` gains additive `instant` ✅ *(2026-08-05)* | server | (dimension on the existing row above) |
| `payment_method_saved` ✅ | server | brand |
| `payment_succeeded` ✅ / `payment_failed` ✅ | server | bookingId, occurrenceId, amount, currency / bookingId, occurrenceId, failureCode |
| `refund_issued` ✅ | server | bookingId, occurrenceId, amount, currency |
| `payout_onboarding_started` ✅ / `payout_onboarding_completed` ✅ | server | venueId |
| `payout_preference_changed` ✅ | server | venueId, optedIn |
| `inbox_opened` ✅ *(2026-08-07)* | client | surface (`guest` \| `host`) |
| `decision_pressed` ✅ *(2026-08-07)* | client | decision (`approve`\|`decline`\|`ask`\|`counter`\|`message`\|`withdraw`\|`counterAccept`\|`counterDecline`), surface |
| `card_step_opened` ✅ *(2026-08-07)* | client | reason (`apply` \| `account` \| `failure`) |
| `payout_step_opened` ✅ *(2026-08-07)* | client | state (`prompt` \| `onboarding` \| `connected`), optional surface/returnAction |
| `arrival_settled` ✅ *(2026-08-07)* | client | destination (`village` \| `desk`), entry (`cinematic` \| `direct`) — one per press the boot actually answered (`src/core/intent.js`, production migration P3.5) |
| `address_suggestion_picked` 🔲 | client | — (the UI calls `track`, but the current web batcher and API allowlist both drop this name) |

¹ The deprecated v1 BFF emitted these client-ish funnel events server-side (`IWebAnalytics`, same
stdout log line shape) and retired with it. **Web v2 and mobile emit their applicable rows from
their own batchers.** Web's `src/data/analytics.js` queues up to 25, flushes after 4 seconds, and
uses `sendBeacon` on `pagehide`/hidden — which carries no `Authorization` header, so those final
events reach steeple **without a `userId`**. Mobile's
`mobile/lib/core/analytics/analytics_service.dart` flushes at 20 queued events, every 15 seconds,
or on lifecycle pause; a failed flush is re-queued within a 100-event cap. Both `track()` calls
return without delaying the interaction. `sso_started` at the web apply gate carries `trigger`
instead of `provider` (the provider isn't chosen yet at that point).

Web's event queue is memory-only. Its sole browser-storage value is the anonymous random
`steeple-analytics-session` id in sessionStorage: one tab visit, with no free text, profile,
identity, or location. It is not a durable client id and disappears with the tab.

`notification_opened` on web means **a press**, since 2026-08-09: notifications render as unread
rows in the inbox and the event is emitted when one is opened (`channel: 'web'`), alongside the
read receipt. It previously fired when a corner slip appeared — an impression, not an opening —
so web counts before and after that date are not comparable. Mobile's push channel is unchanged.

The Ingest allowlist (`EventIngestService.AllowedEventNames`) is exactly the **built**
client-sourced rows in the table: the nine venue-site names — `map_interacted`,
`application_started`, `sso_started`, `notification_opened`, `inbox_opened`, `decision_pressed`,
`card_step_opened`, `payout_step_opened`, `arrival_settled` — and the eleven job-board names of
2026-11-21 — `job_board_viewed`, `job_viewed`, `job_where_changed`, `job_filter_changed`,
`job_map_focused`, `job_view_switched`, `job_shared`, `job_apply_started`, `job_post_started`,
`job_question_shown`, `job_question_left` — and `job_post_step_viewed` of 2026-11-22. Everything else is server-authoritative and silently
rejected if a client attempts to submit it. Web's batcher (`CLIENT_EVENTS` in
`Steeple.Web.v2/src/data/analytics.js`, which the job board shares) keeps the same twenty-one names;
mobile currently emits the shared first four rows because the others are web-only surfaces.

Naming: `snake_case`, past tense.
