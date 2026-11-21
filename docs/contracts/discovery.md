# Contracts — Discovery (was CONTRACTS §3)

> **Scope:** the anonymous public read surface at `/api/v1` — listing search (incl. the When
> filter), listing detail by id/slug, venue ratings, suburbs, sitemap, geofence.
> Conventions/governance (casing, errors, pagination, enum tokens): see `conventions.md`.
> Legend: ✅ built & live · 🔲 planned.

## Discovery (✅ built at `/api/v1`)

### `GET /api/v1/listings/search` ✅
Query: `centerLat, centerLng, radiusMeters` **or** `minLat/maxLat/minLng/maxLng`;
`suburb, minCapacity, page, pageSize`; repeatable `activities`, `accessibility` &
`amenities` params (`amenities` additive 2026-07-08 — `conventions.md` §2.1 tokens, e.g.
`amenities=parking`). **Matching semantics:** repeated values combine into one bitmask
and a room matches only if it accepts/provides **all** requested values (AND — deliberate:
"accepts children AND music", "has step-free access AND accessible restroom"). Geofence
clamps all input to the served area (out-of-area → empty result, never an error). A client
that wants to *say* "not served here" can already detect the clamp without a wire change:
compare the bounds it asked for with the `appliedBounds` the response echoes back. The
served area is one configured beachhead today by policy, not by contract — the geo query
shape (center+radius / viewport) is the go-global interface, already live
(SYSTEM_DESIGN §17, 2026-08-07; serving more areas evolves `GET /geofence` additively).
`page` is clamped to 1–1000 and `pageSize` to 1–100; offsets use checked wide arithmetic.

Response `ListingSearchResult`:
```jsonc
{
  "items": [RoomSummary],
  "totalCount": 42, "isZeroResult": false,          // zeroResult = the liquidity metric
  "appliedBounds": {"minLat":…,"maxLat":…,"minLng":…,"maxLng":…},
  "center": {"latitude":…,"longitude":…},
  "page": 1, "pageSize": 24
}
```

`RoomSummary`: `roomId, venueId, roomSlug, venueSlug, roomName, venueName, suburb,
primaryPhotoUrl?, capacity, pricePerHour, currency, latitude, longitude,
activities[], accessibility[], amenities[], distanceMeters?, rating?{averageStars, count},
matchedWindow?{date?, startTime, endTime}`. `amenities[]` is additive (2026-07-08; powers
card-level cues like "Parking"). `pricePerHour` is always present and positive —
free listings were removed from the product (SYSTEM_DESIGN §17). `rating` is the venue-level
aggregate across all rooms and appears only when at least one rating is revealed.
`matchedWindow` is additive *(availability plan commit 6)* and present only on searches with
a When filter: the open window that satisfied the filter (rendered "Open 6–9 PM"); `date` is
set for one-off searches, absent for recurring ones.

**When filter (time-first search) ✅ *(built 2026-07-05 — availability plan commit 6)*:**

- One-off: `date=yyyy-MM-dd` (venue-local, ≥ today) plus either
  `timeOfDay=morning|afternoon|evening` (bands 08:00–12:00 / 12:00–17:00 / 17:00–22:00) or
  explicit `startTime`/`endTime` (`HH:mm`); `date` alone means "any free window that day".
- Recurring: repeatable `daysOfWeek=tuesday&daysOfWeek=thursday` (`conventions.md` §2.1
  tokens, bound manually like the flags params) plus the same band/range; a room matches only
  when the slot is free on **every** matching date within the next 28 days (horizon fixed —
  honest against real bookings, cheap at beachhead scale).
- `durationMinutes` (default 120, clamped to 30–720): a room matches only if a free window fits the duration;
  with an explicit `startTime`/`endTime` the requested range itself must be free.
- Semantics: free = open hours − blackouts − **confirmed** occurrences (same engine as the
  guest availability reads in `manage.md`). Malformed When params → `400 invalid_when`
  (never silently ignored). `date` + `daysOfWeek` together → `400 invalid_when`. Behind
  `listing.availability` (flag off: When params are ignored and results carry no
  `matchedWindow`).
- One anonymous When search evaluates at most the first 300 SQL-prefiltered rooms. The candidate
  query is deterministically ordered before truncation; `totalCount` is the number of matching
  survivors inside that bounded set, not an unbounded inventory count. Availability remains an
  in-memory refinement until inventory pressure makes this bound inadequate; then move it into
  queryable/materialized data rather than removing the bound.

### `GET /api/v1/listings/by-slug/{venueSlug}/{roomSlug}` ✅ · `GET /api/v1/listings/{id}` ✅
Slugs are canonical lowercase values fixed at write time; lookups compare them directly against
the indexed columns and must not wrap those columns in `LOWER()`.
Response `RoomDetail`: summary fields + `description, houseRules, amenities[],
photos[{id, url, thumbUrl?, cardUrl?, caption?, isPrimary, sortOrder}]`,
`venue{venueId, name, slug, venueType, addressLine,
suburb, postcode, contactEmail?, parkingInfo, transitInfo, isIdentityVerified, latitude,
longitude}`, `rating?{averageStars, count}`. 404 (ProblemDetails) when unknown, **not
Published** (Draft/Unlisted never leak via direct URL), or **outside the geofence**
(defense in depth). Photo values may be absolute CDN URLs or document-relative `media/...`
paths in local-disk mode; clients resolve relative paths against their API/web base.

The exact address/coordinates, venue-supplied public contact email, revealed reviewer display
name, and free-time windows are deliberate public marketplace data: maps, visits, reviews, and
the booking calendar depend on them. Bulk access is constrained by nginx's total ceiling and the
API's `discovery` 120/min/IP plus global 300/min/account-or-IP limits; it is not made secret.

`RoomDetail` also carries additive `openHours?` (the `days` shape from the availability rules
in `manage.md`; null when the room has no rules rows) and additive `bookingMode` ✅
*(2026-08-05 — booking-modes.md)*: the host's stored choice, `"instant"` (a valid request
confirms immediately — the apply UI must say so) or `"manual"` (request → approve). Since
2026-08-08 it is **no longer masked by `payments.enabled`** — but an instant submit from an
uncarded guest over the spam caps still answers `status: "pending"` (`applications.md`), so
clients read the outcome from the submit response, never from this field alone.

### `GET /api/v1/venues/{id}/ratings` ✅
Public, revealed venue review comments, newest first. `page` defaults to 1; `pageSize` defaults
to 10 and is clamped to 1–50. Returns an empty page unless the venue has
at least one Published room inside the beachhead. Hidden rows and unrevealed double-blind ratings
are excluded. Filtering, count, latest-first ordering (then rating id for timestamp ties), and
page bounds execute in the database; the response projects review fields only. Response:
`{items:[{stars, comment?, raterName, createdAtUtc}], totalCount, page, pageSize}`.

### `GET /api/v1/suburbs` ✅ → `["Vienna", …]` · `GET /api/v1/sitemap` ✅ → `[{venueSlug, roomSlug, lastModifiedUtc}]` · `GET /api/v1/geofence` ✅ → `{areaName, center, beachhead}`

`suburbs` includes only localities with a Published, non-taken-down room inside the configured
discovery geofence.

### `GET /api/v1/sitemap.xml` ✅ *(built 2026-08-07; crawler contract: `seo.md` SEO-D12)*
The same rows as `sitemap`, as sitemaps.org XML (`application/xml`, `Cache-Control` 1h): the home
page plus every published listing's `/space/{venueSlug}/{roomSlug}` URL with `lastmod`,
`changefreq` and `priority`. The only endpoint here that answers XML — web v2 is a static bundle
with no server of its own, so the API renders the one document a crawler must be handed.
Absolute URLs come from `IPublicBaseResolver`: `Seo:PublicBaseUrl` decides the origin and any
stripped prefix, and only where it is unset does the request's own scheme/host stand in (a
root-origin Development convenience — forwarded headers are never consulted, and a prefixed
deployment must set the key; `seo.md`). The edge aliases `/sitemap.xml` onto this route — that is
where `robots.txt` points, and `robots.txt` is rendered by the API too (`seo.md`).
With the flag `jobs.front_door` on, the document lists the job board instead: the home page and
every listed role's `/role/{slug}` with `lastmod`, and no venue room (`seo.md`, "Role pages").
The JSON `sitemap` is venue rows in both states.

Anonymous guest availability reads for a listing (`GET /listings/{roomId}/availability`,
`POST /listings/{roomId}/availability/check`) are specified in `manage.md` alongside the rules
that produce them.

🔲 v1 additions: `GET /api/v1/areas/{slug}` (area landing-page data).
