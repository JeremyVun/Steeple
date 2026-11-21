# Contracts — Job board

> **Scope:** the job board's wire at `/api/v1`: reading the board, one role, the Where
> lookup, posting (publish, edit, close, reopen, the caller's own roles), import from a
> link, and applying (apply, the two lists of applications, the résumé download). Also who
> may read a résumé, where it is kept and when it is deleted, the rules the import fetch
> obeys, the listed rule, the areas, and the dev seed every job-board suite runs against.
> **Web-only.** No mobile model, fixture or screen reads these endpoints; the phone app
> carries only the wire-token mirror. Conventions (casing, errors, enum tokens): see
> `conventions.md`. Tables and DB invariants: `persistence.md`.
> Legend: ✅ built & live · 🔲 planned.
> Design and build order: `docs/backlog/job-board/design.md` and `build_plan.md`.

Built (21 November 2026): the three anonymous reads, the five posting requests, import
and the four applying requests below. Nothing in this file is planned and unbuilt.

## Shapes shared by the reads

A role is addressed publicly by its `slug` only. No public response carries the role's
uuid or the address it was imported from.

`JobSummary` (a row of the board), fields in this order:

| Field | Type | Meaning |
|---|---|---|
| `slug` | string | Public address of the role; never changes |
| `title` | string | |
| `employer` | `{name, kind, tradition}` | `kind` is a `jobEmployerKinds` token; `tradition` may be null |
| `roleType` | string | `jobRoleTypes` token |
| `employment` | string | `jobEmployments` token |
| `hoursNote` | string or null | |
| `place` | `{town, state, lat, lng, areaKey}` or null | Null only when `isRemote`. A remote role may still have one (the head office). `lat`/`lng` are the town centre, so roles in one town share a point. `areaKey` is an area key, `va-dc-md`, or null (see Areas) |
| `isRemote` | bool | |
| `pay` | `{min, max, period, text}` or null | Present only when the employer stated a figure and its period; null means pay is not stated. `min` is a number, `max` a number or null, `period` a `jobPayPeriods` token, `text` the employer's own wording or null |
| `housing` | bool or null | Null means the employer did not say |
| `statementOfFaith` | bool or null | Whether applicants are asked to agree to one; null means the employer did not say |
| `closingDate` | `yyyy-MM-dd` or null | A date in `America/New_York`; the role is listed to the end of that day |
| `noClosingDate` | bool | True means "open until filled", which is different from a date nobody stated |
| `publishedAtUtc` | instant | Written with a `+00:00` offset and fractional seconds; parse it, never compare it as text |

`JobDetail` (one role in full) has every `JobSummary` field in the same order, with
`employer` widened to `{name, kind, tradition, website, about}` (the last two may be
null), followed by:

| Field | Type | Meaning |
|---|---|---|
| `summary` | string | |
| `responsibilities` | string[] | One item per stored line; empty array when none |
| `qualifications` | string[] | Same |
| `benefitsText` | string or null | |
| `attendance` | string or null | |
| `extra` | object of string to string | Answers to posting questions that have no field of their own, keyed by question id; `{}` when none |

## `GET /api/v1/jobs` ✅

Anyone. Rate policy `discovery` (120/min per IP). No query parameters: the page filters,
groups and searches in the browser.

Returns every listed role, newest first (`publishedAtUtc` descending, ties by id), at most
500. `totalCount` is the true number of listed roles, so `totalCount > items.length` is
how a client learns the cap was reached. `areas` is the full list of named areas, in
display order, whether or not any role is in them.

```jsonc
{
  "items": [
    {
      "slug": "youth-minister-four-mile-run-baptist-church-c4718f",
      "title": "Youth Minister",
      "employer": { "name": "Four Mile Run Baptist Church", "kind": "church", "tradition": "Southern Baptist" },
      "roleType": "youth",
      "employment": "fullTime",
      "hoursNote": null,
      "place": { "town": "Arlington", "state": "VA", "lat": 38.88, "lng": -77.106, "areaKey": "dc-metro" },
      "isRemote": false,
      "pay": { "min": 52000.00, "max": 60000.00, "period": "year", "text": "$52,000 to $60,000, depending on experience" },
      "housing": null,
      "statementOfFaith": true,
      "closingDate": "2026-12-14",
      "noClosingDate": false,
      "publishedAtUtc": "2026-11-21T01:20:55.207147+00:00"
    },
    {
      "slug": "donor-relations-associate-falls-of-the-ohio-mission-society-56f0e1",
      "title": "Donor Relations Associate",
      "employer": { "name": "Falls of the Ohio Mission Society", "kind": "missionBoard", "tradition": "Southern Baptist" },
      "roleType": "administration",
      "employment": "fullTime",
      "hoursNote": "Fully remote, with two weeks a year in Louisville.",
      "place": null,
      "isRemote": true,
      "pay": null,
      "housing": null,
      "statementOfFaith": null,
      "closingDate": null,
      "noClosingDate": false,
      "publishedAtUtc": "2026-11-03T04:20:55.207147+00:00"
    }
  ],
  "totalCount": 40,
  "areas": [
    { "key": "dc-metro", "name": "Washington, DC area", "lat": 38.907, "lng": -77.037, "radiusKm": 55, "states": ["DC", "VA", "MD"] },
    { "key": "richmond", "name": "Richmond area", "lat": 37.541, "lng": -77.436, "radiusKm": 45, "states": ["VA"] }
    // … five more, listed under Areas
  ]
}
```

## `GET /api/v1/jobs/{slug}` ✅

Anyone. Rate policy `discovery`. Returns `JobDetail`. `404` (ProblemDetails) unless the
role is listed: a closed, expired, taken-down or unknown slug all answer the same way.

```jsonc
{
  "slug": "head-of-school-needwood-classical-school-bed6c0",
  "title": "Head of School",
  "employer": {
    "name": "Needwood Classical School", "kind": "schoolK12", "tradition": "Interdenominational",
    "website": "https://www.example.org/needwood",
    "about": "A classical Christian school of 480 students from kindergarten to grade 12, founded in 1998."
  },
  "roleType": "schoolLeader",
  "employment": "fullTime",
  "hoursNote": null,
  "place": { "town": "Rockville", "state": "MD", "lat": 39.084, "lng": -77.153, "areaKey": "dc-metro" },
  "isRemote": false,
  "pay": { "min": 115000.00, "max": 140000.00, "period": "year", "text": "$115,000 to $140,000" },
  "housing": null,
  "statementOfFaith": true,
  "closingDate": "2027-01-11",
  "noClosingDate": false,
  "publishedAtUtc": "2026-11-20T03:20:55.207147+00:00",
  "summary": "The board seeks a Head of School to lead …",
  "responsibilities": ["Lead the faculty and the academic program from kindergarten to grade 12", "…"],
  "qualifications": ["Senior leadership experience in a school", "…"],
  "benefitsText": "Health, dental and retirement plans, tuition remission for children, and relocation help.",
  "attendance": "480 students, kindergarten to grade 12.",
  "extra": { "relocation": "Help with moving costs is available." }
}
```

## `GET /api/v1/jobs/where?q=` ✅

Anyone. Rate policy `jobs-where`: 30/min per IP, `429` + `Retry-After` beyond it. This is
the only public route that reaches the metered geocoder; the limit and the cache below are
what make that acceptable, so neither may be loosened without a look at the bill.

For text the Where box could not match on the page. Geocodes one United States town and
answers with the same shape as a role's `place`, so the page can treat it as a place:

```json
{ "town": "Leesburg", "state": "VA", "lat": 39.1157, "lng": -77.5636, "areaKey": "dc-metro" }
```

- `town` and `state` are the provider's canonical name and two-letter state, not the text
  typed. `areaKey` is what the area rule gives that point.
- An answer counts only when it names the town typed (`Services/Jobs/TownMatch.cs`): the
  town's words appear in the text, or a run of the text's words is within one edit in five
  letters of them, ignoring case, accents and punctuation, with "Saint", "Mount" and
  "Fort" read as "St", "Mt" and "Ft". Text holding a ZIP code accepts any found town.
  Providers answer nonsense with a guess (Apple turned "zzqx nowhere" into Fort Cobb, OK);
  a guess is a miss.
- Apple is asked with the geofence centre as `searchLocation`. Of the results that name a
  town, the first in Virginia, DC or Maryland wins, so "Arlington" is Arlington, VA.
- `q` is trimmed and its runs of whitespace collapsed. Fewer than 2 or more than 80
  characters, a missing `q`, a place the provider cannot resolve to a town and state in
  the United States, and a provider failure all answer `404`. The page says the same
  thing for each: it could not find that town.
- A found answer is remembered in the API process for one day, keyed by the cleaned text
  in lower case (at most 2000 answers). A miss is not remembered, because the geocoding
  port cannot tell "no such town" from an outage.
- With the Development stub geocoder (no `Geocoding:Mode`), any text containing a letter
  answers the configured geofence centre, with the town taken from the text before the
  first comma and the state from two letters after it (`DC` when absent). Text with no
  letter is a miss. Real answers need `Geocoding:Mode` `apple` or `google`.

## Posting

Five requests for a signed-in employer. All need `Authorization: Bearer <access token>`;
without one they answer `401`. The four writes share the rate policy `jobs-post`: 10 a
minute per account, `429` + `Retry-After` beyond it, and a refused write counts toward
the ten. An owner route takes the role's `id` (a uuid); a public route takes its `slug`.
Every owner answer carries both.

### `MyJob`, the shape an owner reads

Every posting request that succeeds answers with one `MyJob`, and `GET /me/jobs` lists
them. Fields in this order: `id`, `slug`, `status`, `applicationCount`, then every
`JobDetail` field after `slug` in `JobDetail`'s order (`title` to `extra`), then:

| Field | Type | Meaning |
|---|---|---|
| `id` | uuid | What the owner routes take |
| `status` | string | `jobStatuses` token, judged at the moment of the read (see the listed rule) |
| `applicationCount` | int | Applications received for the role |
| `sourceUrl` | string or null | The address the role was imported from; null when typed by hand |
| `expiresAtUtc` | instant | When the role leaves the board if nothing else changes |
| `closedAtUtc` | instant or null | When the owner closed it; null while open |
| `updatedAtUtc` | instant | |

```json
{
  "id": "2f4b93da-761a-4546-8284-d068df6280f9",
  "slug": "director-of-childrens-ministry-goose-creek-community-church-2f4b93",
  "status": "open",
  "applicationCount": 0,
  "title": "Director of Children's Ministry",
  "employer": {
    "name": "Goose Creek Community Church", "kind": "church", "tradition": "Non-denominational",
    "website": "https://goosecreek.example.org", "about": "A church of about 400 in Loudoun County."
  },
  "roleType": "children",
  "employment": "partTime",
  "hoursNote": "25 hours a week, Sundays included.",
  "place": { "town": "Leesburg", "state": "VA", "lat": 39.116, "lng": -77.564, "areaKey": "dc-metro" },
  "isRemote": false,
  "pay": { "min": 32000, "max": 38000, "period": "year", "text": null },
  "housing": null,
  "statementOfFaith": true,
  "closingDate": "2026-12-19",
  "noClosingDate": false,
  "publishedAtUtc": "2026-11-21T05:07:39.286617+00:00",
  "summary": "Lead our ministry to children from birth to grade 5 and the volunteers who serve in it.",
  "responsibilities": ["Plan Sunday morning programs", "Recruit and train volunteers"],
  "qualifications": ["Experience leading children's ministry"],
  "benefitsText": null,
  "attendance": "About 400 on a Sunday.",
  "extra": { "relocation": "Not offered." },
  "sourceUrl": null,
  "expiresAtUtc": "2026-12-20T05:00:00+00:00",
  "closedAtUtc": null,
  "updatedAtUtc": "2026-11-21T05:07:39.286617+00:00"
}
```

### The role a request carries

`POST /jobs` sends all of it; `PATCH /jobs/{id}` sends the fields to change. The request
names the employer `organization`; answers name it `employer`.

| Field | Type | Rule |
|---|---|---|
| `title` | string | Required. At most 160 characters |
| `organization` | `{name, kind, tradition, website, about}` | `name` required, at most 200. `kind` required, a `jobEmployerKinds` token. `tradition` at most 80, `website` at most 300, `about` at most 1,500 |
| `roleType` | string | Required. `jobRoleTypes` token |
| `employment` | string | Required. `jobEmployments` token |
| `hoursNote` | string or null | At most 300 |
| `isRemote` | bool | False when absent |
| `place` | `{town, state}` or null | Required unless `isRemote`; a remote role may send one (the head office). `town` at most 120. `state` is a two-letter code for one of the fifty states or DC, in either case |
| `pay` | `{min, max, period, text}` or null | Null, absent or every member empty means pay is not stated. Otherwise `min` (above zero) and `period` (a `jobPayPeriods` token) are required; `max` is optional and not below `min`; `text` is optional and at most 200. Figures are kept to two decimal places |
| `housing` | bool or null | |
| `benefitsText` | string or null | At most 1,000 |
| `statementOfFaith` | bool or null | |
| `closingDate` | `yyyy-MM-dd` or null | Not a day that has ended in `America/New_York`, and not more than 366 days ahead |
| `noClosingDate` | bool | True cannot accompany a `closingDate` |
| `summary` | string | Required. At most 6,000 |
| `responsibilities`, `qualifications` | string[] or null | Each list at most 4,000 characters in all. Empty items are dropped and a line break inside an item becomes a space |
| `attendance` | string or null | At most 200 |
| `sourceUrl` | string or null | A web address, at most 500 |
| `extra` | object of string to string, or null | At most 20 answers; a key at most 40 characters, an answer at most 2,000. An answer left blank is dropped |
| `statementVersion` | string or null | `POST` only. See the statement, below |
| `turnstileToken` | string or null | `POST` only. Checked when Turnstile is enabled |

Every string is trimmed, and one left blank is stored as nothing. A web address typed
without `http://` or `https://` gets `https://` in front; it must then be an http or https
address whose host has a dot. A key the API does not know is ignored.

### Errors

Each is ProblemDetails with a `code`. `detail` is a sentence a person can be shown.

| Status | `code` | When | Also carries |
|---|---|---|---|
| 400 | `invalid_statement` | A confirmation was due and `statementVersion` is not the current one | `statementVersion` |
| 400 | `invalid_request` | The `PATCH` body is not a JSON object, or a field has the wrong type | |
| 403 | `agreements_required` | `POST /jobs` before the caller accepted the current terms and privacy policy (`identity.md`) | `requiredAgreements` |
| 403 | `turnstile_failed` | Turnstile is enabled and refused the token | |
| 404 | `not_found` | No role with that id belongs to the caller. Another account's role answers the same way | |
| 409 | `taken_down` | Reopening a role Steeple took down | |
| 422 | `validation_failed` | One or more fields break a rule above | `errors` |
| 422 | `place_not_found` | The town could not be found in that state | `errors`, on `place.town` |
| 422 | `affirmation_required` | The employer has not confirmed the current statement and no `statementVersion` was sent | `statementVersion` |
| 422 | `too_many_roles` | The caller already has 20 listed roles | |
| 429 | `rate_limited` | More than 10 writes in a minute | |

A body the framework cannot read as these types (text that is not JSON, or on `POST` a
field of the wrong type) is its own `400` with no `code`, and an `id` that is not a uuid
is a `404` with none. A client should treat both as its own fault, not the person's.

`errors` maps a field to a list holding one sentence, written to be shown beside that
field. The keys are `title`, `organization.name`, `organization.kind`,
`organization.tradition`, `organization.website`, `organization.about`, `roleType`,
`employment`, `hoursNote`, `place.town`, `place.state`, `pay`, `benefitsText`,
`closingDate`, `summary`, `responsibilities`, `qualifications`, `attendance`, `sourceUrl`
and `extra`. Everything wrong with `pay` is reported on `pay`, one problem at a time.

```json
{
  "type": "https://tools.ietf.org/html/rfc4918#section-11.2",
  "title": "Unprocessable Entity",
  "status": 422,
  "detail": "Some details are missing or need changing.",
  "traceId": "00-…-00",
  "code": "validation_failed",
  "errors": {
    "title": ["Give the role a title."],
    "place.state": ["Choose the state."],
    "pay": ["Give the lowest figure the role pays, or leave pay out."]
  }
}
```

```json
{ "type": "…", "title": "Unprocessable Entity", "status": 422, "traceId": "…",
  "detail": "We couldn't find that town. Check the spelling.",
  "code": "place_not_found",
  "errors": { "place.town": ["We couldn't find that town. Check the spelling."] } }
```

```json
{ "type": "…", "title": "Unprocessable Entity", "status": 422, "traceId": "…",
  "detail": "Confirm the statement of belief before you publish.",
  "code": "affirmation_required", "statementVersion": "2026-11-21" }
```

```json
{ "type": "…", "title": "Bad Request", "status": 400, "traceId": "…",
  "detail": "The statement of belief has changed. Reload the page and confirm it again.",
  "code": "invalid_statement", "statementVersion": "2026-11-21" }
```

```json
{ "type": "…", "title": "Unprocessable Entity", "status": 422, "traceId": "…",
  "detail": "You have 20 roles listed, which is the most one account can have. Close one to list another.",
  "code": "too_many_roles" }
```

```json
{ "type": "…", "title": "Not Found", "status": 404, "traceId": "…",
  "detail": "Role not found.", "code": "not_found" }
```

```json
{ "type": "…", "title": "Conflict", "status": 409, "traceId": "…",
  "detail": "Steeple took this role down, so it can't be reopened.", "code": "taken_down" }
```

```json
{ "type": "…", "title": "Bad Request", "status": 400, "traceId": "…",
  "detail": "Send the fields to change as a JSON object, each of the type the role holds.",
  "code": "invalid_request" }
```

```json
{ "type": "…", "title": "Forbidden", "status": 403, "traceId": "…",
  "detail": "Turnstile verification failed.", "code": "turnstile_failed" }
```

```json
{ "title": "Agreement required", "status": 403,
  "detail": "Open your account and accept the current terms and privacy policy before continuing.",
  "code": "agreements_required",
  "requiredAgreements": [{ "docType": "tos", "version": "2026-11-21" }, { "docType": "privacy", "version": "2026-11-21" }] }
```

```json
{ "type": "https://tools.ietf.org/html/rfc6585#section-4", "title": "Too many requests.", "status": 429, "code": "rate_limited" }
```

### `POST /api/v1/jobs` ✅

Signed in, with the current agreements accepted. Publishes a role: it is listed as soon
as the request answers. Body: the role, plus `statementVersion` and `turnstileToken`.

```json
{
  "title": "Director of Children's Ministry",
  "organization": {
    "name": "Goose Creek Community Church", "kind": "church", "tradition": "Non-denominational",
    "website": "goosecreek.example.org", "about": "A church of about 400 in Loudoun County."
  },
  "roleType": "children",
  "employment": "partTime",
  "hoursNote": "25 hours a week, Sundays included.",
  "isRemote": false,
  "place": { "town": "Leesburg", "state": "VA" },
  "pay": { "min": 32000, "max": 38000, "period": "year" },
  "statementOfFaith": true,
  "closingDate": "2026-12-19",
  "noClosingDate": false,
  "summary": "Lead our ministry to children from birth to grade 5 and the volunteers who serve in it.",
  "responsibilities": ["Plan Sunday morning programs", "Recruit and train volunteers"],
  "qualifications": ["Experience leading children's ministry"],
  "attendance": "About 400 on a Sunday.",
  "extra": { "relocation": "Not offered." },
  "statementVersion": "2026-11-21",
  "turnstileToken": "…"
}
```

`201` with the `MyJob` above and `Location: /api/v1/jobs/{slug}`.

- **Sending it twice.** An `Idempotency-Key` header holding a GUID makes a second request
  with the same key answer `200` with the role the first one made, and make nothing new.
  The replay is not asked for a Turnstile token and its body is not read. Keys belong to
  the caller and to publishing, and last 30 days (`conventions.md`). Without the header,
  or with a value that is not a GUID, every request publishes.
- **The employer** is found by the caller and `organization.name`, whatever its capitals;
  a name the caller has not used before makes a new employer. The employer's fields, the
  capitals of its name included, are written to it each time, so they change on every role
  that employer has.
- **The statement.** A new employer, or one that confirmed an earlier wording, must send
  `statementVersion` equal to the current version, `2026-11-21`
  (`JobStatement.CurrentVersion`). Sending it is the employer confirming the statement,
  and the confirmation is stored with the role in one transaction. Without it,
  `422 affirmation_required`; with any other value, `400 invalid_statement`. Both carry the
  current version. For an employer that has confirmed the current version the field is not
  read, whatever it holds. `GET /me/jobs` says which employers have confirmed.
- **The place.** A town the board already has in that state, matched on the name typed
  whatever its capitals, is used as it is. Otherwise the API geocodes `"{town}, {state}"`.
  No answer, an answer in another state, or one that does not name the town typed (the
  Where rule above) is `422 place_not_found`. A found town is
  stored under the provider's spelling with its centre and its area (see Areas), so the
  role may answer with a town spelled differently from what was typed.
- **The limit.** A caller may have 20 roles listed at once. The 21st is
  `422 too_many_roles`. Closed, expired and taken-down roles do not count.
- **The slug** is the title and the employer's name in lower-case words joined by hyphens,
  then a hyphen and the first six characters of the role's id. It is set once; editing the
  title does not change it.
- `expiresAtUtc` follows the listed rule: the end of `closingDate`, or 60 days from now
  without one.
- Checks run in this order: a replay, Turnstile, the fields, the place, the statement, the
  limit. Two requests from one account are handled one at a time, so two publishes for a
  new employer confirm once, and two with one key make one role.
- After the role is stored the API emails the operator (`Jobs:OperatorEmail`; nothing is
  sent when it is unset): the title, the employer, the town and state or "Remote", and
  `{Email:WebBaseUrl}/role/{slug}`. A failure to send is logged and does not change the
  answer.

### `PATCH /api/v1/jobs/{id}` ✅

The owner. Body: a JSON object of the fields to change, named as in the table above.
`200` with the `MyJob`.

```json
{ "title": "Children's Ministry Director", "pay": null, "closingDate": null, "noClosingDate": true }
```

- A field that is present replaces the stored one whole; `null` clears it; a field that is
  absent stays as it is. `organization`, `place`, `pay`, `extra` and the two lists are each
  one field: to change `pay.max`, send the whole `pay`.
- The result must pass every rule a new role does, and is refused in the same words.
- `organization.name` may change its capitals only. Any other name is
  `422 validation_failed` on `organization.name`: a role keeps the employer it was posted
  for. The other employer fields may change, and change for every role of that employer.
- `id`, `slug`, `statementVersion`, `turnstileToken` and any other unknown key are ignored.
- A `closingDate` left as it was is not judged again, so an expired role can be edited.
  A changed one sets a new `expiresAtUtc` (60 days from now when the date is removed), but
  only while the role has not expired: an edit never puts an expired role back on the
  board. Reopening does that.
- An edit does not change `status`, and a closed or taken-down role can be edited.

### `POST /api/v1/jobs/{id}/close` ✅

The owner. No body. `200` with the `MyJob`, now `closed` with `closedAtUtc` set. Closing a
role that is already closed answers the same and changes nothing.

### `POST /api/v1/jobs/{id}/reopen` ✅

The owner. `200` with the `MyJob`, `open` again with `closedAtUtc` null and a new
`expiresAtUtc`. This is also how an expired role is listed again.

The body is optional. With none, the role keeps its closing date. With one, it replaces
both closing-date fields:

```json
{ "closingDate": "2026-12-31", "noClosingDate": false }
```

- The closing date the role ends up with is judged as on publish. A role that expired on
  its closing date therefore needs a new date or `"noClosingDate": true`; otherwise
  `422 validation_failed` on `closingDate`.
- `409 taken_down` when Steeple took the role down.
- `422 too_many_roles` when the caller already has 20 listed and this role is not one of
  them.

### `GET /api/v1/me/jobs` ✅

Signed in. Rate policy `manage` (30/min per account). The caller's roles of every status,
newest first by `publishedAtUtc`, at most 200, and the employers the caller has posted for,
by name.

```jsonc
{
  "items": [ /* MyJob, … */ ],
  "organizations": [
    {
      "name": "Goose Creek Community Church", "kind": "church", "tradition": "Non-denominational",
      "website": "https://goosecreek.example.org", "about": "A church of about 400 in Loudoun County.",
      "statementConfirmed": true
    }
  ]
}
```

`statementConfirmed` is true when that employer confirmed the current statement version.
A form shows the statement step when the employer name typed is not in this list, compared
without regard to capitals, or is there with `statementConfirmed` false. A caller with no
roles gets `{"items": [], "organizations": []}`.

## Import from a link

### `POST /api/v1/jobs/import` ✅

Anyone, signed in or not. Rate policy `jobs-import`: 6 a minute per IP address, `429` +
`Retry-After` beyond it, and a refused or unreadable address counts toward the six.

The API fetches the one page at `url`, reads a role out of it and answers with the fields
it read. It stores nothing, and it returns nothing from the page that was not read into a
field. The employer checks the fields on the posting form and publishes with `POST /jobs`.

```json
{ "url": "https://vaumc.org/job/director-of-childrens-ministry-galilee-umc-sterling/",
  "turnstileToken": "…" }
```

`turnstileToken` is checked when Turnstile is enabled, before anything is fetched.

`200`, fields in this order. The names are the ones `POST /jobs` takes, so the answer can
be laid over a blank form as it is.

| Field | Type | Meaning |
|---|---|---|
| `title` | string | Always present. At most 160 characters |
| `organization` | `{name, kind, tradition, website, about}` or null | Only `name` and `website` are ever filled; the other three are always null. Null when the page gave neither |
| `roleType` | string or null | A `jobRoleTypes` token guessed from the title, or null |
| `employment` | string or null | A `jobEmployments` token, or null |
| `isRemote` | bool | True when the page marks the role as remote |
| `place` | `{town, state}` or null | A town and a two-letter state code. Null unless the page gave both, in the United States |
| `pay` | `{min, max, period, text}` or null | `min` and `period` filled, `max` when the page gave a higher figure, `text` always null. Null unless the page gave a figure in US dollars and a period |
| `closingDate` | `yyyy-MM-dd` or null | Null when the page gave none or gave one `POST /jobs` would refuse |
| `summary` | string or null | Plain text, at most 6,000 characters |
| `responsibilities`, `qualifications` | string[] | `[]` when the page had no heading for them |
| `sourceUrl` | string or null | The address that was sent, without its `#` part. Null when it is longer than 500 characters. Send it back as `sourceUrl` on `POST /jobs` |
| `missing` | string[] | What the page did not say. See below |

```json
{
  "title": "Director of Children’s Ministry",
  "organization": { "name": "Galilee UMC", "kind": null, "tradition": null,
                    "website": "https://www.galileeumc.org/", "about": null },
  "roleType": "children",
  "employment": "fullTime",
  "isRemote": false,
  "place": { "town": "Sterling", "state": "VA" },
  "pay": null,
  "closingDate": "2026-12-06",
  "summary": "The Director of Children’s Ministry (DCM) develops and leads a comprehensive ministry of discipleship…",
  "responsibilities": ["Attend regular staff meetings and one-on-one meetings with the Pastor", "…"],
  "qualifications": ["Previous experience in children’s ministry required", "…"],
  "sourceUrl": "https://vaumc.org/job/director-of-childrens-ministry-galilee-umc-sterling/",
  "missing": ["organization.kind", "pay", "sof"]
}
```

**`missing`.** Each id names one thing the form still needs from the employer. The ids come
in this order, and an id is present only when its field is empty:

| Id | Present when | What the form asks |
|---|---|---|
| `organization.name` | No employer name was read | The employer's name |
| `organization.kind` | Always | What kind of employer it is |
| `roleType` | The title matched no role type | The role type |
| `employment` | `employment` is null | Full time, part time and so on |
| `place` | `place` is null and `isRemote` is false | The town and state |
| `summary` | `summary` is null | The description |
| `pay` | `pay` is null | The pay question |
| `closes` | `closingDate` is null | The closing-date question |
| `sof` | Always | The statement-of-faith question |

`pay`, `closes` and `sof` are the ids of the posting questions the web asks one at a time
(`web-jobs.md`). The other six are the keys `POST /jobs` uses in `errors`, with `place`
standing for the town and state together. Fields the page never carries (`hoursNote`,
`housing`, `benefitsText`, `attendance`, `tradition`, `about`) are not listed.

**Every string is plain text.** Tags are dropped and entities decoded, so a string may hold
`<` or `&` as ordinary characters and must be shown as text, never as HTML. `summary`
separates paragraphs with a blank line and writes a list as lines starting `- `. A page's
description often names a person and their email address or phone number; those arrive in
`summary` like any other words, and the employer sees them on the form before publishing.

### What is read from the page

In order, and the first that gives a title wins:

1. A `<script type="application/ld+json">` block holding a schema.org `JobPosting`, alone,
   in an array or under `@graph`.
2. The page's `og:title` or `<title>`, with `og:description` or the `description` meta tag
   as the summary. Nothing else is read from such a page.

From a `JobPosting`:

| Field | Read from |
|---|---|
| `title` | `title`, else `name` |
| `organization` | `hiringOrganization.name`; `website` from its `sameAs`, else `url` |
| `employment` | `employmentType`: `FULL_TIME`, `PART_TIME`, `CONTRACTOR` or `TEMPORARY` (both `contract`), `INTERIM`, `BIVOCATIONAL`, in any spelling of those words |
| `isRemote` | `jobLocationType` of `TELECOMMUTE` |
| `place` | `jobLocation.address`: `addressLocality` and `addressRegion` (a state's code or its name), or one line such as "Sterling, Virginia (VA)" or "Sterling, VA 20164". An `addressCountry` other than the United States gives no place |
| `pay` | `baseSalary`: `minValue` or `value`, `maxValue`, and `unitText` of hour, month or year; or words such as "$100k to $120k Salary". A `currency` other than `USD` gives no pay |
| `closingDate` | `validThrough`. A time with an offset is the day it falls on in `America/New_York`; a date with none is kept as written |
| `summary`, `responsibilities`, `qualifications` | `description`, as below |
| `roleType` | The title, by a table of words (`RoleTypeGuess`): "Youth Pastor" is `youth`, "Senior Pastor" is `seniorPastor`, a title with none of the words is null |

The description's HTML becomes plain text. A part of it moves out of the summary only when
the page gives it a heading that says what it is: one naming responsibilities or duties
fills `responsibilities`, one naming qualifications or requirements fills `qualifications`,
each paragraph or list item becoming one item. A heading that names both, or neither, moves
nothing. A part that would not fit its list (4,000 characters) stays in the summary, so no
words are dropped. A summary over 6,000 characters is cut at a paragraph or a word.

### Errors when importing

| Status | `code` | When |
|---|---|---|
| 400 | none | The body is not JSON |
| 403 | `turnstile_failed` | Turnstile is enabled and refused the token |
| 422 | `import_unreadable` | Everything else: no address, an address the fetch rules refuse, a page that could not be fetched, or a page with no title |
| 429 | `rate_limited` | More than 6 requests in a minute from one IP address |

`import_unreadable` is one answer with one sentence whatever went wrong, so the route
cannot be used to learn what an address inside the network answers. The web then opens
the blank form.

```json
{ "type": "…", "title": "Unprocessable Entity", "status": 422,
  "detail": "We couldn't read that page.", "traceId": "…", "code": "import_unreadable" }
```

### The fetch rules

This is the only place the API requests an address a stranger supplies. The rules live in
`Proxies/Jobs/GuardedPageFetcher.cs`, each has a test that fails when it is removed, and
a redirect is held to all of them again.

1. `https` only, on port 443, to a DNS name. An IP address in the link is refused, and so
   is a link carrying a user name or password.
2. The name is looked up once. Every address it has must be public: loopback, private,
   link-local (which includes `169.254.169.254`), carrier-grade NAT, multicast, reserved
   and documentation ranges are refused, in IPv4 and IPv6, and so is any IPv6 form that
   wraps an IPv4 address. The connection is made to the address that was checked, not to
   a second lookup, and the certificate is still checked against the name.
3. At most three redirects. A fourth fails.
4. Five seconds in all, redirects included. A body over 2 MB (2 × 1024 × 1024 bytes) fails,
   and no more than one byte past that is read. Only `text/html` with a 2xx status is read.
5. No cookies are sent or kept, no credentials, no proxy. The request names itself
   `Mozilla/5.0 (compatible; job-listing-reader)`.

One analytics event per attempt, `job_import_attempted`, carries the outcome and the host
name only (`analytics.md`). The API's log names the reason for a refusal and never the
address.

## Applying

Four requests for a signed-in person. All need `Authorization: Bearer <access token>`;
without one they answer `401`. A role is named by its `slug` when applying and by its `id`
when its owner reads what it received. An application is named by its `id`.

Anyone who neither sent an application nor owns its role is answered `404 not_found` on
every route here, in the same words as for an id that does not exist.

### `POST /api/v1/jobs/{slug}/applications` ✅

Signed in, with the current agreements accepted. Rate policy `jobs-apply`: 5 a minute per
account, `429` + `Retry-After` beyond it, and a refused attempt counts toward the five.

The body is `multipart/form-data`, at most 11 MB in all. Send no `Content-Type` header by
hand: the browser writes it with the boundary when the body is a `FormData`.

| Part | Kind | Rule |
|---|---|---|
| `note` | text | Required. At most 4,000 characters after trimming |
| `replyEmail` | text | Required. One email address, at most 254 characters, whose host has a dot. The employer replies to it; it need not be the account's address |
| `resume` | file | Required. One file, at most 5 MB (5 × 1024 × 1024 bytes). A PDF, a `.docx` or a `.doc`, judged by its bytes (see Résumés) |
| `extra` | text | Optional. A JSON object of text answers, as text: `{"startDate":"January"}`. Same limits as a role's `extra`: at most 20 answers, a key at most 40 characters, an answer at most 2,000; a blank or `null` answer is dropped |
| `turnstileToken` | text | Checked when Turnstile is enabled |

The applicant's name is not sent. It is copied from the account's display name at that
moment and does not follow later changes to the account.

```
POST /api/v1/jobs/director-of-childrens-ministry-goose-creek-community-church-2f4b93/applications
Authorization: Bearer …
Content-Type: multipart/form-data; boundary=…

note=I have led children's ministry for six years.
replyEmail=ruth@elsewhere.example
extra={"startDate":"January"}
turnstileToken=…
resume=<the file, with its name>
```

`201` with the application as its sender reads it (`MyJobApplication`, below). There is no
`Location` header.

- Checks run in this order: Turnstile, the role, the caller's own role, an earlier
  application, the shape of `extra`, then the four fields together, so one answer names
  everything wrong with the form.
- **The role** must be listed at that moment. A role that was closed, expired or taken
  down, and a slug that never existed, both answer `404 not_found`.
- **Once.** One application per person per role, for good: the application cannot be
  edited, withdrawn or sent again, and `409 already_applied` is the answer to a second.
  Two requests at the same moment store one application and one file.
- **Your own role** answers `422 own_role`.
- **What is stored**: the note, the reply address, the answers, the name copied from the
  account, and the file under a key the API chooses. The file is written first and removed
  again if the application cannot be saved.
- **What the employer is sent.** One notification of type `jobApplicationReceived`
  (`applications.md`) and one email, written in the same transaction as the application.
  The email says who applied and for which role, and links to
  `/posted/{jobId}/applications/{applicationId}`. It never carries the note, the reply
  address or the résumé.

### Errors when applying

Each is ProblemDetails with a `code`; `detail` is a sentence a person can be shown.

| Status | `code` | When | Also carries |
|---|---|---|---|
| 400 | `invalid_request` | `extra` is not a JSON object whose values are text | |
| 401 | none | No access token, or one that has expired | |
| 403 | `agreements_required` | The caller has not accepted the current terms and privacy policy (`identity.md`) | `requiredAgreements` |
| 403 | `turnstile_failed` | Turnstile is enabled and refused the token | |
| 404 | `not_found` | No listed role has that slug | |
| 409 | `already_applied` | The caller has applied for this role before | |
| 422 | `own_role` | The caller posted this role | |
| 422 | `validation_failed` | One or more of `note`, `replyEmail`, `resume`, `extra` break a rule | `errors` |
| 422 | `unsupported_file` | The file is not a PDF or a Word document, and nothing else is wrong | `errors`, on `resume` |
| 429 | `rate_limited` | More than 5 attempts in a minute | |

`errors` maps `note`, `replyEmail`, `resume` or `extra` to a list holding one sentence,
written to be shown beside that question. A file of the wrong kind sent with another
mistake is reported as `validation_failed` with its sentence on `resume`, so a client reads
`errors.resume` for both codes. A body over 11 MB (11 × 1024 × 1024 bytes) never reaches
these checks and carries no `code`: the web server in front answers `413`, and the API
asked directly answers `400`. A client treats either as a file that is too large.

The sentences: `note` "Write a note to the employer." or "Keep your note to 4,000
characters or fewer."; `replyEmail` "Give an email address the employer can reply to." or
"That doesn't look like an email address. Check it."; `resume` "Attach your résumé.",
"That file is empty. Choose your résumé again.", "That file is larger than 5 MB. Choose a
smaller one." or "That file isn't a PDF or a Word document. Choose a PDF, .docx or .doc
file."

```json
{ "type": "…", "title": "Unprocessable Entity", "status": 422, "traceId": "…",
  "detail": "Some details are missing or need changing.",
  "code": "validation_failed",
  "errors": {
    "note": ["Write a note to the employer."],
    "replyEmail": ["That doesn't look like an email address. Check it."],
    "resume": ["That file is larger than 5 MB. Choose a smaller one."]
  } }
```

```json
{ "type": "…", "title": "Unprocessable Entity", "status": 422, "traceId": "…",
  "detail": "That file isn't a PDF or a Word document. Choose a PDF, .docx or .doc file.",
  "code": "unsupported_file",
  "errors": { "resume": ["That file isn't a PDF or a Word document. Choose a PDF, .docx or .doc file."] } }
```

```json
{ "type": "…", "title": "Unprocessable Entity", "status": 422, "traceId": "…",
  "detail": "This is your own role, so you can't apply for it.", "code": "own_role" }
```

```json
{ "type": "…", "title": "Conflict", "status": 409, "traceId": "…",
  "detail": "You have already applied for this role.", "code": "already_applied" }
```

```json
{ "type": "…", "title": "Not Found", "status": 404, "traceId": "…",
  "detail": "Role not found.", "code": "not_found" }
```

```json
{ "type": "…", "title": "Bad Request", "status": 400, "traceId": "…",
  "detail": "Send extra as a JSON object whose values are text.", "code": "invalid_request" }
```

`turnstile_failed`, `agreements_required` and `rate_limited` are as under Posting.

### `GET /api/v1/me/job-applications` ✅

Signed in. Rate policy `manage` (30/min per account). The applications the caller sent,
newest first, at most 200. A caller who has sent none gets `{"items": []}`.

`MyJobApplication`, fields in this order:

| Field | Type | Meaning |
|---|---|---|
| `id` | uuid | What the résumé route takes |
| `appliedAtUtc` | instant | |
| `replyEmail` | string | The address the caller gave |
| `resume` | `{fileName, contentType, sizeBytes}` | See Résumés |
| `listed` | bool | Whether the role is on the board now. False means `GET /jobs/{slug}` answers `404`, so show the role from `job` and do not link to it |
| `job` | `JobSummary` | The role as it reads now, whether or not it is listed |

The note and the answers are not returned to their sender.

```json
{
  "items": [
    {
      "id": "0c1f6a52-8f1e-4f0c-9d38-0a8a5a1f6f11",
      "appliedAtUtc": "2026-11-21T09:14:03.118204+00:00",
      "replyEmail": "ruth@elsewhere.example",
      "resume": { "fileName": "Ruth CV.pdf", "contentType": "application/pdf", "sizeBytes": 48211 },
      "listed": true,
      "job": {
        "slug": "director-of-childrens-ministry-goose-creek-community-church-2f4b93",
        "title": "Director of Children's Ministry",
        "employer": { "name": "Goose Creek Community Church", "kind": "church", "tradition": "Non-denominational" },
        "roleType": "children", "employment": "partTime", "hoursNote": "25 hours a week, Sundays included.",
        "place": { "town": "Leesburg", "state": "VA", "lat": 39.116, "lng": -77.564, "areaKey": "dc-metro" },
        "isRemote": false, "pay": { "min": 32000, "max": 38000, "period": "year", "text": null },
        "housing": null, "statementOfFaith": true, "closingDate": "2026-12-19", "noClosingDate": false,
        "publishedAtUtc": "2026-11-21T05:07:39.286617+00:00"
      }
    }
  ]
}
```

### `GET /api/v1/me/jobs/{id}/applications` ✅

The role's owner. Rate policy `manage`. The applications the role received, newest first,
at most 500; `totalCount` is how many there are in all. `404 not_found` ("Role not found.")
when the caller does not own a role with that id. It answers for a role of any status, so
an employer can still read what a closed role received.

`ReceivedJobApplication`, fields in this order:

| Field | Type | Meaning |
|---|---|---|
| `id` | uuid | What the résumé route takes |
| `appliedAtUtc` | instant | |
| `applicantName` | string | The applicant's display name when they applied |
| `replyEmail` | string | Where to reply |
| `note` | string | May hold line breaks; it is plain text, never HTML |
| `extra` | object of string to string | `{}` when no answers were given |
| `resume` | `{fileName, contentType, sizeBytes}` | See Résumés |

No applicant's account id or account email is returned.

```json
{
  "items": [
    {
      "id": "0c1f6a52-8f1e-4f0c-9d38-0a8a5a1f6f11",
      "appliedAtUtc": "2026-11-21T09:14:03.118204+00:00",
      "applicantName": "Ruth Seeker",
      "replyEmail": "ruth@elsewhere.example",
      "note": "I have led children's ministry for six years.",
      "extra": { "startDate": "January" },
      "resume": { "fileName": "Ruth CV.pdf", "contentType": "application/pdf", "sizeBytes": 48211 }
    }
  ],
  "totalCount": 1
}
```

### `GET /api/v1/me/job-applications/{id}/resume` ✅

The person who sent the application, or the owner of its role. Rate policy `manage`. `200`
with the file's bytes. `404 not_found` ("Application not found.") for anyone else and for
an id that does not exist.

| Header | Value |
|---|---|
| `Content-Type` | `application/pdf`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document` or `application/msword`: what the API found the bytes to be when they were sent, never what the browser claimed |
| `Content-Length` | The file's size |
| `Content-Disposition` | `inline` for a PDF, `attachment` for a Word file, then the stored name twice: `filename="Ruth CV.pdf"; filename*=UTF-8''Ruth%20CV.pdf` |
| `X-Content-Type-Options` | `nosniff` |
| `Cache-Control` | `private, no-store` |

The route needs the `Authorization` header, so a link or a frame pointed at it gets `401`.
A page fetches it, reads the body as a blob and shows that (see Résumés).

## Résumés

A résumé is the first personal document Steeple holds. These rules are what
`privacy.html` promises; change them together.

**What is accepted.** One file of at most 5 MB whose bytes are one of:

| Kind | How it is recognised | Stored `contentType` |
|---|---|---|
| PDF | Starts with `%PDF-` | `application/pdf` |
| `.docx` | Starts with the zip signature and the archive holds both `[Content_Types].xml` and `word/document.xml` | `application/vnd.openxmlformats-officedocument.wordprocessingml.document` |
| `.doc` | Starts with the Office compound-file signature and holds a `WordDocument` stream | `application/msword` |

The file's name and the type the browser sent decide nothing. A picture renamed
`resume.pdf` is refused; a PDF named `cv.docx` is stored as a PDF. The API does not open,
convert, scan or index the document.

**The name.** `resume.fileName` is the name the file was sent with, kept for display and
for the download: any folder is dropped, as are control characters and `" : * ? < > | ; %`;
runs of spaces become one; the extension is replaced by the one the bytes call for
(`.pdf`, `.docx`, `.doc`); the whole is at most 200 characters; and a name with nothing
left is `resume`. The name is never part of where the file is kept.

**Who may read one.** The person who sent it and the owner of the role it was sent to,
signed in, through the download route above. Nobody else, and no public address: the file
store is private and the API never returns a URL for a file. No Admin page shows an
application or a résumé.

**Where it is kept.** Behind the port `IPrivateDocumentStore` (put, open for reading,
delete; `api-ports.md`), under the key `resumes/{applicationId}/{32 random hex digits}`.
With `Media:Mode` `objectStorage` (required in Production) that is the media bucket with a
private ACL on each object, so the bucket's public address and CDN answer 403 for it. Otherwise it is the folder
`Jobs:PrivateDocumentRoot` (default `private-documents` under the API's content root), which
is outside the `/media` folder the API serves and is ignored by git and Docker builds.

**When it is deleted.** The application's row and its file go together, file first.

- 180 days after its role stopped being listed: the earliest of the role's expiry, the
  moment its owner closed it and the moment Steeple took it down, as long as it is still
  off the board. Reopening a role starts the wait again. The daily retention sweep does
  this (`DataRetention:JobApplicationRetention`, `infra.md`).
- When the applicant deletes their account: every application they sent.
- When an employer deletes their account: every application their roles received. Their
  open roles are closed at the same moment.

If the file store is unreachable the rows are kept, so the next pass still knows which
files to delete.

**Showing one in a page.** Fetch the route with the access token, then:

```js
const response = await signedIn('GET', `/me/job-applications/${id}/resume`);
const url = URL.createObjectURL(await response.blob());
// PDF (resume.contentType === 'application/pdf'): frame.src = url
// Word: a link with href = url and download = resume.fileName
// URL.revokeObjectURL(url) when the frame or link goes away
```

The blob takes its type from the response's `Content-Type`. Only a PDF may be framed; a
Word file is always offered to save.

## The listed rule

A role is **listed** when its status is open, its `ExpiresAtUtc` is later than now, and it
has not been taken down. Only listed roles appear on the board or answer by slug. Nothing
flips a status when a role expires; the rule is judged on every read.

- The rule lives once, in `Services/Jobs/JobListingRule.cs`: `Listed(now)` is the query
  filter, `StatusFor(job, now)` the status an owner reads. Every read of roles must use
  one of them. A test holds the two equal.
- The status an owner reads (`jobStatuses`): `takenDown` wins over `closed`, which wins
  over `expired`; otherwise `open`. A role whose `ExpiresAtUtc` equals now is expired.
- Admin shows the same status from its own copy of the rule, `AdminJobRule.StatusFor`
  (`src/Steeple.Admin/Services/Admin/`), because Admin cannot reference the API project.
  `AdminJobsIntegrationTests` holds the two equal; change them together.
- Taking a role down and restoring it are Admin's writes (`/admin/jobs`): the first stamps
  `TakenDownAtUtc` and `TakenDownBy` (the operator's forwarded name), the second clears both,
  and each sets `UpdatedAtUtc`. A restored role is listed again only if it is still open and
  not expired. The API never writes those two columns.
- `ExpiresAtUtc` is set by `JobListingRule.ExpiresAt(closingDate, openedAt)`: the end of
  the closing date in `America/New_York` (the first instant of the next day there) when a
  date is given, otherwise 60 days after publishing or reopening.

## Areas

The owned list is `Services/Jobs/JobAreas.cs`. It covers Virginia, DC and Maryland only.

| `key` | `name` | Centre (`lat`, `lng`) | `radiusKm` | `states` |
|---|---|---|---|---|
| `dc-metro` | Washington, DC area | 38.907, -77.037 | 55 | DC, VA, MD |
| `richmond` | Richmond area | 37.541, -77.436 | 45 | VA |
| `hampton-roads` | Hampton Roads | 36.851, -76.286 | 65 | VA |
| `lynchburg` | Lynchburg area | 37.414, -79.142 | 40 | VA |
| `shenandoah-charlottesville` | Shenandoah Valley and Charlottesville | 38.45, -78.65 | 70 | VA |
| `fredericksburg` | Fredericksburg area | 38.303, -77.461 | 45 | VA |
| `baltimore` | Baltimore area | 39.29, -76.612 | 38 | MD |

`JobAreas.KeyFor(state, lat, lng)` is the one rule that gives a town its `areaKey`:

1. A town outside VA, DC and MD has none (`null`); it lists by town and state.
2. Otherwise it belongs to the nearest area that lists its state and whose radius contains
   it. The state test is what keeps a Maryland town across the Potomac out of a
   Virginia-only area.
3. A town in the three states that no area claims gets the region key `va-dc-md` and lists
   under "Elsewhere in Virginia and Maryland". `va-dc-md` is not in `areas`.

The key is stored on `job_places.AreaKey` when the town is first seen and is not
recomputed on read. Changing a centre, radius or state list therefore needs a changelog
that rewrites the stored keys (and the dev seed's). `JobAreasTests` lists the prototype's
towns with the area each must fall in; an integration test holds every seeded key equal to
what the rule computes.

## Vocabularies

Tokens are in `tests/fixtures/wire-tokens.json` (`jobRoleTypes`, `jobEmployerKinds`,
`jobEmployments`, `jobPayPeriods`, `jobStatuses`) with the usual three mirrors. Clients
turn a token into words themselves and must tolerate one they do not know.

- role type: `seniorPastor`, `interimPastor`, `associatePastor`, `worship`, `youth`,
  `children`, `chaplain`, `missions`, `teacher`, `faculty`, `schoolLeader`,
  `administration`, `operations`, `communications`, `other`
- employer kind: `church`, `denomination`, `seminaryCollege`, `schoolK6`, `school712`,
  `schoolK12`, `missionBoard`, `nonprofit`
- employment: `fullTime`, `partTime`, `interim`, `bivocational`, `contract`
- pay period: `year`, `month`, `hour`
- status, as an owner reads it: `open`, `closed`, `expired`, `takenDown`

## Dev seed (`db/changelog/028-jobs-dev-seed.sql`)

A fixture, never deployed (`tools/check-deploy-migrations.py` excludes it). Every employer,
person and sentence in it is invented; the towns and their coordinates are real. It is
what local work and the job-board browser suites read.

- 43 roles: 40 listed, and one each taken down, closed and expired (those three must
  answer `404` by slug). 38 organizations, 37 towns.
- Listed roles by area: `dc-metro` 11 (three in Alexandria), `richmond` 3,
  `hampton-roads` 3, `lynchburg` 2, `shenandoah-charlottesville` 3, `fredericksburg` 2,
  `baltimore` 3, `va-dc-md` 3 (Roanoke, Winchester, Salisbury), 8 in other states, 2 remote
  (one with a head-office town outside the region, one with no place). 19 state no pay.
  Every vocabulary value is used.
- Times are relative to the moment the changelog runs, so the same 40 are listed whenever
  the database is built: the newest was published 3 hours before, each next one 11 hours
  earlier.
- Three owner accounts with dev sign-in logins (Development API only; sign in with the
  email as the dev token): `naomi.ellery@example.org` owns the churches,
  `caleb.winters@example.org` the schools, seminaries and colleges, and
  `miriam.okoye@example.org` the nonprofits, mission boards and denominations. Every seeded
  organization has already confirmed the statement, with version `2026-11-21`.
- Seed ids start `5eed0000-`; tests that count seed roles filter on those owners.

## Code map

`Contracts/Jobs/` (wire records) · `Controllers/Jobs/JobsController.cs` (the reads),
`JobPostingController.cs` (the four writes and import), `MyJobsController.cs` and
`JobApplicationsController.cs` (applying and the résumé download) ·
`Services/Jobs/` (`IJobReadService`, `IJobPostingService`, `IJobApplicationService`,
`IJobImportService` with `JobPostingExtractor`, `HtmlBlocks` and `RoleTypeGuess` for
reading a page,
`JobPostingRules` for the field rules, `ResumeFileRule` for what a résumé may be,
`JobAccountCleanup` for account deletion, `JobStatement`, `JobSlug`, `JobListingRule`,
`JobAreas`, `JobPresentation`, `JobWhereCache`, ports `IJobRepository`,
`IJobPostingRepository`, `IJobApplicationRepository`, `IPrivateDocumentStore`,
`IJobPageFetcher` and `ITownGeocoder`) · `Proxies/Jobs/EfJobRepository.cs`,
`EfJobPostingRepository.cs`, `EfJobApplicationRepository.cs`, `S3PrivateDocumentStore.cs`,
`LocalDiskPrivateDocumentStore.cs` and `GuardedPageFetcher.cs` · `Configuration/JobsOptions.cs` (`Jobs:OperatorEmail`,
`Jobs:PrivateDocumentRoot`) · the retention sweep's job-application pass is in
`Services/Retention/DataRetentionService.cs`.
The role page for search engines (`GET /role/{slug}`) and the board's sitemap are outside
`/api/v1` and owned by `seo.md`, "Role pages": `Controllers/WebDocumentController.cs`,
`Services/Seo/RoleDocumentRenderer.cs` and `RoleText.cs`. They read through
`IJobReadService.GetRolePageAsync` and `GetListedAddressesAsync`, so they keep the listed rule.
`ITownGeocoder` is implemented by the same three adapters as `IGeocodingGateway`
(`api-ports.md`); it exists because that port returns only a point and a town needs the
provider's name and state as well.
