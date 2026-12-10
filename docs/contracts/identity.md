# Contracts — Identity (was CONTRACTS §4)

> **Scope:** SSO sign-in and the API's own token pair (`/auth/*`), plus the account surface
> (`/me`, agreements, deletion, sign-out-everywhere, push device registration).
> Conventions/governance (errors, auth header, rate limits): see `conventions.md`.
> Legend: ✅ built & live · 🔲 planned.

## Identity ✅ *(built 2026-07-04)*

### `POST /api/v1/auth/sessions` ✅
```jsonc
// request
{ "provider": "google" | "apple", "idToken": "<provider JWT>", "nonce": "…?",
  "turnstileToken": "…?", "displayName": "…?",
  "device": { "platform": "ios|android|web", "label": "iPhone 15" },
  "refreshTransport": "body" | "cookie" }   // optional, default "body"
// 200
{ "accessToken": "<jwt ~15min>", "refreshToken": "<opaque>",   // omitted on cookie transport
  "user": { "id": "…", "displayName": "…", "email": "…?", "createdAtUtc": "…" },
  "isNewUser": true }
```
`displayName` is an optional hint honored only when the account is first created — Apple sends
the person's name once, in the authorization response, never in the ID token. `turnstileToken`
is required when Turnstile is explicitly enabled; missing, rejected, or unreachable verification
fails closed. Explicit disabled mode bypasses it (Development and the accepted pre-release
Production posture; general release enables it — `infra.md`). Rate limited per IP (`auth`;
refresh has its own policy below).

**Development only:** provider `"dev"` accepts `idToken` = `email` or `email|Display Name`
(no signature) for the local dev loop and automated playtests. Its verifier is registered
solely when `Auth:DevLoginEnabled` is true (`appsettings.Development.json`); everywhere else
provider `dev` → `401 invalid_id_token`. The retired v1 BFF paired it with a dev sign-in
form; that source lives in Git history. Active web v2 calls this API contract from its in-flow
identity step through the Vite dev proxy.

Errors: `401 invalid_id_token`, `403 turnstile_failed`, `409 use_original_provider` (the
verified email already belongs to an account on the other provider — no auto-linking),
`429 rate_limited`.

Production validates `Auth:Jwt:SigningKey` eagerly: it must be deployment-supplied base64 for
at least 32 bytes, and both repository-known development keys are rejected. Compose has no
fallback and refuses configuration without `AUTH_JWT_SIGNING_KEY`. After deployment, run
`node tools/security-smoke-test.mjs https://<web-origin>`; a token signed with the former public
fallback must answer `401`. If that fallback ever ran in production, rotate before redeploying.

### `POST /api/v1/auth/refresh` ✅ — `{refreshToken?, refreshTransport?}` → rotated `{accessToken, refreshToken}`. `401 invalid_refresh_token` (unknown/expired/none presented); reuse of a rotated token → `401 token_reuse` (whole family revoked, subject to the grace window below). Both body fields are optional and the body itself may be absent: with no `refreshToken` the cookie is read instead. Rate limited per IP on its own `refresh` policy (60/min), **not** the shared `auth` one — every reload of a signed-in browser spends one, and starving sign-in behind a NAT for that would be absurd.
### `DELETE /api/v1/auth/sessions` ✅ — revoke current session (logout; session = the access token's `sid`). Accepts **either** a bearer token **or** the refresh cookie: the access token lives fifteen minutes and the cookie ninety days, so most sign-outs arrive with a stale bearer, and one that revoked nothing was the worst of both worlds. `401` only when neither credential is present. The response expires the cookie.

Expired or revoked refresh-token rows remain for 30 days, then the bounded data-retention sweep
deletes them. A revoked row's clock starts at `RevokedAtUtc`; an otherwise live row's clock starts
at `ExpiresAtUtc`.

## Refresh transport ✅ *(built 2026-08-06)*

`refreshTransport` decides where the rotating token lives. **`body`** (default) puts it in the
JSON — native clients hold it in the OS keychain, and mobile is unaffected by any of this.
**`cookie`** omits it from the JSON entirely and sets:

| attribute | value | why |
|---|---|---|
| name | `steeple_refresh` (`Auth:RefreshCookieName`) | |
| `HttpOnly` | always | a ninety-day credential in `localStorage` is in reach of anything that gets onto the page |
| `SameSite` | `Strict` | it is only ever needed on requests the SPA makes from its own origin; the one cross-site entry (an email CTA) is a top-level navigation whose *document* then makes same-site calls |
| `Path` | `/` | web can live behind a stripped reverse-proxy prefix — a path scoped to the un-stripped route would never be sent |
| `Max-Age` | `Auth:RefreshTokenDays` (90d); `0` on revoke | |
| `Secure` | when the request is https | read from `Request.IsHttps`, after trusted one-hop forwarded-proto processing; direct client headers are ignored |

**Whichever way a token arrived is the way its successor leaves.** A body token sent with
`refreshTransport: "cookie"` is the one exception: that is a client migrating itself onto the
cookie in a single rotation, which is how web moved off its old `localStorage` pair.

## Rotation grace ✅ *(built 2026-08-06)*

Rotation with reuse detection assumes one client per family. A browser breaks that: two tabs share
one session, and when the access token expires both 401 and both present the same refresh token
within milliseconds. Presenting an **already-rotated** token within `Auth:RefreshReuseGraceSeconds`
(default 30) of its rotation is therefore answered with the successor pair the winner received —
not `token_reuse`, and the family is **not** revoked. Outside that window, or for an older
ancestor, reuse still revokes the whole family.

Two things enforce it together. The database decides who actually rotated: the revoke is
conditional on the row still being unrevoked, so of two simultaneous callers exactly one writes a
successor and one family can never fork into two live branches. The in-memory grace map holds one
in-flight task per predecessor; every concurrent caller awaits it, and the successor pair becomes
visible only after the database transaction commits. A conditional-write loss or exception faults
every waiter and evicts the entry, so no credential can escape without a live successor row. Raw
tokens are stored hashed, so the committed successor's raw value exists only in the process that
minted it, and it is remembered there for the grace window and no longer. Sign-out,
family revocation, sign-out-everywhere and account deletion all drop the matching entries at once,
so a grace entry can never hand out a pair for a session that has just been killed.

The remaining 30-second window is an explicit theft-detection tradeoff: anyone holding the same
predecessor can receive its committed successor during the grace period because the server cannot
distinguish a second honest tab from a thief. Every reuse accepted through the grace cache emits a
structured warning with user and family ids; repeated events are a production monitoring signal.

A restart mid-race, or a second API instance, degrades to the old behaviour — the losing tab is
signed out — never to a security hole, because the conditional update is still the arbiter.

### Web profile and tab coordination

The web keeps the access token and `GET /me` profile in module memory only. On every document
boot it presents the httpOnly refresh cookie once, then reads `GET /me`; localStorage and
sessionStorage contain neither identity/email nor a session tombstone. Tabs announce only opaque
session-in/session-out state over `BroadcastChannel`. A tab hearing session-in refreshes the shared
cookie and fetches its own profile; a tab hearing session-out drops memory without making another
refresh request. Retired `steeple-village-session` and `steeple-village-store:*` keys are purged at
module boot and sign-out.

The job board website keeps one exception, `steeple-jobs-signed-in` = `"1"` in localStorage
(`src/Steeple.Jobs.Web/src/data/returning.js`): set when a session is held, removed at sign-out,
expiry and any restore that ends with nobody. It says only that this browser may be signed in, so
a reload can hold Apply in place until the session is restored; it never names the person and is
never trusted for anything else (`web-jobs.md`, "Apply waits for a returning visitor").

Both websites keep one more bare flag, `steeple-sign-out-owed` = `"1"` in localStorage
(`session.js`): set when a sign-out's `DELETE /auth/sessions` got no answer (no connection, a
5xx or a 429), removed once steeple has answered one. The tab is signed out at once either way.
While the flag stands, the next connection (`online`) or the next load revokes the cookie
before anything refreshes with it, so a sign-out made with no connection is not undone by a
reload (design §17.26, the second hands-on pass; `tools/session-cookie-race-test.mjs`).

The web serializes all cookie-changing requests within a tab and, where available, across tabs
with the origin-wide `steeple-village-session-cookie` Web Lock. Memory generation guards alone
cannot discard a `Set-Cookie` header. The lock covers response handling and opaque announcements;
logout uses the resulting cookie to revoke the current family. A rejected/superseded sign-in
revokes its cookie before releasing the lock, including when the following sign-in fails.
Its opaque `rejectedSignIn` cleanup announcement clears sibling private state while preserving
a newer explicit sign-in waiting for the lock. Explicit sign-out still cancels pending sign-ins. Without Web Locks, cross-tab
mutation ordering is not guaranteed. Server rotation grace remains necessary for raw concurrent
refresh clients and clients without the coordinator.

### `GET /api/v1/me` ✅ — profile + `agreements: [{docType, version, acceptedAtUtc}]`.
### `DELETE /api/v1/me` ✅ — account deletion (anonymize + revoke all sessions; Apple 5.1.1(v) requirement).
Before the account is anonymized its job-board data is removed (`IJobAccountCleanup`, since
2026-11-21): the roles it posted are closed, and every application it sent or its roles
received is deleted with its résumé file, as is every withdrawal notice naming the account or
sent to it (2026-12-10). If a file cannot be deleted the request fails and the account is left
as it was (`jobs.md` → Résumés).
### `DELETE /api/v1/me/sessions` ✅ — revoke every session ("sign out everywhere"). Accepts
either a bearer token or the refresh cookie, expires that cookie, and answers `401` only when
neither credential is present.
### `POST /api/v1/me/agreements` ✅ — `{docType: "tos"|"privacy", version}` acceptance record;
Only the current versions in `CurrentAgreements` are accepted (both **2026-12-11**).
Unknown types, old versions and invented future versions return `400 invalid_agreement`.
Acceptance remains explicit and idempotent per (user, document, version).

Booking submission, approval, counter-offer creation/acceptance, venue/room creation, room
updates and publishing a role on the job board (`POST /jobs`, `jobs.md`) require both current
acceptances at the HTTP boundary. Missing acceptance returns
`403 agreements_required` with `requiredAgreements: [{docType, version}]`. Reads, agreement
acceptance, declines, withdrawal, unlisting, cancellation and account deletion remain available.
Web holds the agreement prompt open when the acceptance read fails. Mobile checks before
submitting and offers review from Profile, with working hosted legal links. SSO establishes
account access; it does not prove a person's identity or authority over a venue.

### `POST /api/v1/me/devices` ✅ *(built 2026-07-04 — Phase 4)* — `{fcmToken, platform}` push registration (upsert by `fcmToken`; re-registering under a different account moves it); `DELETE /api/v1/me/devices/{token}` on logout, deletes only if owned by the caller (204 either way). `400 invalid_device` (platform not `ios`/`android`/`web`, or `fcmToken` empty/over 512 chars). Account deletion removes the caller's device rows.

> Deviation note: `Idempotency-Key` (`conventions.md` §2) is not yet honored on
> `auth/sessions` — a replayed sign-in just issues another session, which is harmless. It is
> real on `applications` and on the two manage creates (`manage.md`), where replays would
> create duplicate rows.

### Notification stream authorization (2026-09-06)

`GET /me/notifications/stream` uses the ordinary bearer middleware and caller `sub`.
It additionally requires a valid strictly future `exp` and closes at that instant,
even when middleware clock skew would admit an expired token. Five minutes is the
maximum response lifetime. Reconnect uses the existing one-refresh `withAccess` seam;
stream bodies are consumed after its callback returns, and cancelled when identity changes.
The refresh cookie alone never authorizes this endpoint.
