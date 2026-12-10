# Contracts — Job board

> **Scope:** the job board's wire at `/api/v1`: reading the board, one role, the Where
> lookup, posting (publish, edit, close, reopen, the caller's own roles), import from a
> link, and applying (apply, change, withdraw, the employer's mark, the two lists of
> applications, the résumé download). Also who
> may read a résumé, where it is kept and when it is deleted, the rules the import fetch
> obeys, the listed rule, the areas, and the dev seed every job-board suite runs against.
> **Web-only.** No mobile model, fixture or screen reads these endpoints; the phone app
> carries only the wire-token mirror. Conventions (casing, errors, enum tokens): see
> `conventions.md`. Tables and DB invariants: `persistence.md`.
> Legend: ✅ built & live · 🔲 planned.
> Design and build order: `docs/backlog/job-board/design.md` and `build_plan.md`.

Built (21 November 2026): the three anonymous reads, the five posting requests, import
and the four applying requests below. Nothing in this file is planned and unbuilt.
Changed 9 December 2026 (design §17): the description's
list rule reads pasted bullets and numbers, and `GET /me/job-applications` returns each
application's `note` to its sender. Later the same day: the error sentences are the copy
deck's, the role page shows the employer's website, applying takes an optional `name`, an
edit that gives an expired role a new closing date lists it again, and an import that read
only a title answers `import_unreadable`.
Changed 10 December 2026 (design §17.11, phase 19c): the site has one statement of faith,
Steeple's (see "The statement of faith" below). The link to an employer's own statement,
added on 9 December and never deployed, is gone from every request and answer. Applying to a role that asks takes `statementVersion`, the statement's sentences no
longer say "statement of belief", and the applicant is emailed a confirmation.
Changed 10 December 2026 again (design §17.15, phase 19g, owner rulings after round 4): a
role carries `hoursPerWeek`; an application can be changed (`PUT`) and withdrawn (`DELETE`)
by its sender, and "once" now means one application at a time; the role's owner marks an
application opened and sets their own status on it (`PATCH`); `MyJobApplication` gains
`applicantName`, `openedAtUtc` and `updatedAtUtc`, `ReceivedJobApplication` gains `status`,
`openedAtUtc` and `updatedAtUtc`; and `PATCH /jobs/{id}` takes a new `organization.name`
(C2, "Changing the employer's name" below).
Changed 10 December 2026 once more (design §17.16, phase 19h): a change no longer clears
`openedAtUtc`. An application is unopened while `openedAtUtc` is null or earlier than
`updatedAtUtc` ("Opened" below); the fields are unchanged in name and order.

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
| `hoursNote` | string or null | The employer's own words about hours. Kept for imported and older roles |
| `hoursPerWeek` | int or null | 1 to 80. Never set for a `fullTime` role. See "Hours a week" below |
| `place` | `{town, state, lat, lng, areaKey}` or null | Null only when `isRemote`. A remote role may still have one (the head office). `lat`/`lng` are the town centre, so roles in one town share a point. `areaKey` is an area key, `va-dc-md`, or null (see Areas) |
| `isRemote` | bool | |
| `pay` | `{min, max, period, text}` or null | Present only when the employer stated a figure and its period; null means pay is not stated. `min` is a number, `max` a number or null, `period` a `jobPayPeriods` token, `text` the employer's own wording or null |
| `housing` | bool or null | Null means the employer did not say |
| `statementOfFaith` | bool or null | Whether applicants are asked to agree to one; null means the employer did not say |
| `closingDate` | `yyyy-MM-dd` or null | A date in `America/New_York`; the role is listed to the end of that day |
| `noClosingDate` | bool | True means "open until filled", which is different from a date nobody stated |
| `publishedAtUtc` | instant | Written with a `+00:00` offset and fractional seconds; parse it, never compare it as text |

**Hours a week.** Wherever a role's employment is printed it carries the figure:
`{Employment}, {n} hours a week` ("Part-time, 20 hours a week"), `1 hour a week` for one, and
the employment alone when `hoursPerWeek` is null. A `fullTime` role never carries hours. When
the role also has an `hoursNote` that says nothing beyond the figure (`20 hours a week.`,
`20 hrs/week` beside 20), the note is not printed a second time; any other note is printed as
it is. One rule, in `RoleText.EmploymentFact` and `RoleText.HoursNote` on the server and the
`vocab.js` mirror on the job site: the note is dropped when removing
`{n} hours|hrs a|per|each|every|/ week|wk` (any capitals, not after a digit) leaves no letter
or digit. The server-rendered role page also writes `workHours` (`"20 hours a week"`) into
its `JobPosting` block.

`JobDetail` (one role in full) has every `JobSummary` field in the same order, with
`employer` widened to `{name, kind, tradition, website, about}` (the last two may be
null), followed by the table below. `employer.website` is an absolute address as stored
(the posting rules give one typed without a scheme `https://`). The role page shows it to
seekers, and the server-rendered page prints it, as the last line of the "About
{employer}" block, which is drawn when the employer has `about` text or a website: a link
whose text is the host without a leading `www.` (`https://www.goosecreek.org/staff` reads
`goosecreek.org`), with `rel="noopener nofollow"`, and only for an `http` or `https`
address. Server markup, for the client to match:
`<p class="js-role__site"><a href="{website}" rel="noopener nofollow">{host}</a></p>`.

| Field | Type | Meaning |
|---|---|---|
| `summary` | string | The one description: each line is a paragraph, and a list item is a line as "The description's lists" below says. Responsibilities, qualifications and benefits are written into it (029, 22 November 2026, removed their separate fields) |
| `extra` | object of string to string | Answers to posting questions that have no field of their own, keyed by question id; `{}` when none |

### The description's lists

How `summary` is read, by the role page in the app (`summaryHTML` in
`src/Steeple.Jobs.Web/src/ui/role.js`) and on the server-rendered page
(`RoleDocumentRenderer.AppendSummary`). The two must stay in step.

- `summary` is split on line breaks and each line is trimmed at both ends, so indentation
  never matters. An empty line ends a list and prints nothing.
- A line is a **list item** when it is `^(?:[-–—•·*]|[0-9]{1,3}[.)])\s+(.+)$`: one of the
  bullets `-` `–` `—` `•` `·` `*`, or one to three ASCII digits followed by `.` or `)`, then
  at least one whitespace character, then some text. The marker and the whitespace after it
  are dropped. Numbered and bulleted items print the same way: a run of items of any marker
  is one unordered list. There are no ordered lists.
- So these are **not** items, and print as paragraphs: a marker with nothing after it (`-`,
  `•`, `1.`); a marker with no space after it (`-one`, `*Starred* text`, `-based`); `1.5 hours
  a week`; `1,000 families`; four or more digits (`2026) …`); a letter (`a. …`); digits other
  than ASCII (`١. …`). A marker anywhere but the start of the line (`Bring a list * or two`,
  `Faith-based school`) is ordinary text.
- A line that is not an item, is 60 characters or fewer, does not end in `.`, `!`, `?`, `,`
  or `;`, and whose next non-empty line is an item, is that list's **heading**, with a
  trailing `:` removed.
- In a text with at least one such heading, a line standing alone is a heading too
  (design §17.23 S18): not an item, 40 characters or fewer, not ending in `.`, `!`, `?`,
  `,` or `;`, after an empty line or an item, and with a next non-empty line that is not an
  item ("Benefits" above its paragraph). A text with no list heading is untouched. Every
  other line is a paragraph.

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
      "hoursPerWeek": null,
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
      "hoursPerWeek": null,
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
  "hoursPerWeek": null,
  "place": { "town": "Rockville", "state": "MD", "lat": 39.084, "lng": -77.153, "areaKey": "dc-metro" },
  "isRemote": false,
  "pay": { "min": 115000.00, "max": 140000.00, "period": "year", "text": "$115,000 to $140,000" },
  "housing": null,
  "statementOfFaith": true,
  "closingDate": "2027-01-11",
  "noClosingDate": false,
  "publishedAtUtc": "2026-11-20T03:20:55.207147+00:00",
  "summary": "The board seeks a Head of School to lead …\n\nResponsibilities\n- Lead the faculty and the academic program from kindergarten to grade 12\n- …",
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
  "hoursPerWeek": 25,
  "place": { "town": "Leesburg", "state": "VA", "lat": 39.116, "lng": -77.564, "areaKey": "dc-metro" },
  "isRemote": false,
  "pay": { "min": 32000, "max": 38000, "period": "year", "text": null },
  "housing": null,
  "statementOfFaith": true,
  "closingDate": "2026-12-19",
  "noClosingDate": false,
  "publishedAtUtc": "2026-11-21T05:07:39.286617+00:00",
  "summary": "Lead our ministry to children from birth to grade 5 and the volunteers who serve in it.\n- Plan Sunday morning programs\n- Recruit and train volunteers",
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
| `hoursPerWeek` | int or null | 1 to 80. Kept only when `employment` is not `fullTime`; with `fullTime` it is stored as nothing. A number with a fraction is the wrong type |
| `isRemote` | bool | False when absent |
| `place` | `{town, state}` or null | Required unless `isRemote`; a remote role may send one (the head office). `town` at most 120. `state` is a two-letter code for one of the fifty states or DC, in either case |
| `pay` | `{min, max, period, text}` or null | Null, absent or every member empty means pay is not stated. Otherwise `min` (above zero) and `period` (a `jobPayPeriods` token) are required; `max` is optional and not below `min`; `text` is optional and at most 200. Figures are kept to two decimal places |
| `housing` | bool or null | |
| `statementOfFaith` | bool or null | |
| `closingDate` | `yyyy-MM-dd` or null | Not a day that has ended in `America/New_York`, and not more than 366 days ahead |
| `noClosingDate` | bool | True cannot accompany a `closingDate` |
| `summary` | string | Required. At most 10,000. The one description, as in `JobDetail` |
| `sourceUrl` | string or null | A web address, at most 500 |
| `extra` | object of string to string, or null | At most 20 answers; a key at most 40 characters, an answer at most 2,000. An answer left blank is dropped |
| `statementVersion` | string or null | `POST`, and a `PATCH` that moves the role to an employer that has not confirmed the current statement. See the statement, below |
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
`employment`, `hoursNote`, `hoursPerWeek`, `place.town`, `place.state`, `pay`, `closingDate`,
`summary`, `sourceUrl` and `extra`. Everything wrong with `pay` is reported on
`pay`, one problem at a time.

The sentences (copy deck, 9 December 2026): `title` "Give the role a title.";
`organization.name` "Enter the organization name." (and, on an edit that renames an employer
other roles are posted under, "Your other roles are posted under {name}. To use another name,
post a new role."); `hoursPerWeek` "Enter a whole number from 1 to 80." (copy deck §0,
Round 5); `organization.kind`
"Choose a kind of organization from the list."; `organization.website` and `sourceUrl`
"Enter a web address, for example https://example.org."; `roleType` "Choose a kind of role
from the list."; `employment` "Choose an employment type."; `place.town` "Enter the town.";
`place.state` "Choose the state."; `pay` "Enter the lowest pay as well, or leave both
blank.", "Enter a pay amount above zero.", "That pay amount is too large.", "Choose whether
the pay is for a year, a month or an hour.", "The highest pay can’t be less than the
lowest." or "Keep the note about pay to 200 characters or fewer."; `closingDate` "Choose a
closing date or no closing date, not both.", "Choose a closing date within a year." or
"Choose a closing date that hasn't passed."; `summary` "Describe the role."; any text over
its limit "Keep this to {max} characters or fewer.".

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
    "pay": ["Enter the lowest pay as well, or leave both blank."]
  }
}
```

```json
{ "type": "…", "title": "Unprocessable Entity", "status": 422, "traceId": "…",
  "detail": "Couldn’t find that town. Check the spelling and state.",
  "code": "place_not_found",
  "errors": { "place.town": ["Couldn’t find that town. Check the spelling and state."] } }
```

```json
{ "type": "…", "title": "Unprocessable Entity", "status": 422, "traceId": "…",
  "detail": "Confirm the statement of faith to continue.",
  "code": "affirmation_required", "statementVersion": "2026-11-21" }
```

```json
{ "type": "…", "title": "Bad Request", "status": 400, "traceId": "…",
  "detail": "The statement of faith has changed. Reload the page and read it again.",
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
  "hoursPerWeek": 25,
  "isRemote": false,
  "place": { "town": "Leesburg", "state": "VA" },
  "pay": { "min": 32000, "max": 38000, "period": "year" },
  "statementOfFaith": true,
  "closingDate": "2026-12-19",
  "noClosingDate": false,
  "summary": "Lead our ministry to children from birth to grade 5 and the volunteers who serve in it.\n- Plan Sunday morning programs\n- Recruit and train volunteers",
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
  (`JobStatement.CurrentVersion`). Sending it is the employer confirming Steeple's statement
  of faith (see "The statement of faith"), and the confirmation is stored with the role in
  one transaction. Without it, `422 affirmation_required` ("Confirm the statement of faith
  to continue."); with any other value, `400 invalid_statement` ("The statement of faith has
  changed. Reload the page and read it again."). Both carry the current version. For an employer that has confirmed the current version the field is not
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
- `organization.name` may change its capitals, which changes it for every role of that
  employer, as the other employer fields do. Another name follows "Changing the employer's
  name" below.
- `id`, `slug`, `turnstileToken` and any other unknown key are ignored, and so is
  `statementVersion` except as that section says.
- A `closingDate` left as it was is not judged again, so an expired role can be edited
  without touching its date. Only a changed one is judged as on publish.
- A changed `closingDate` sets `expiresAtUtc` exactly as reopening with that date would:
  the end of the new date, or 60 days from now when the date is removed. So an edit that
  gives an expired role a new date lists it again, and answers with `status` `open`; like
  a reopen it is then `422 too_many_roles` when the caller already has 20 listed, and
  nothing is saved. (Until 9 December 2026 an edit never relisted a role; design §17,
  defect 10, changed that.) A closed or taken-down role stays so; its new expiry counts
  when it is reopened or restored.
- An edit does not change `status`, and a closed or taken-down role can be edited.

**Changing the employer's name** (design §17.15, C2; until 10 December 2026 any other name
was refused). It exists so a role a lost publish made under a misspelt name can be corrected
in place instead of closed and posted again. An employer is one account's use of one name
(`persistence.md`), so this only ever touches the caller's own employers. When `organization.name`
differs from the role's employer by more than capitals:

1. **The caller already posts under the new name** (compared without regard to capitals): the
   role moves to that employer, whose details are then written from the body as a publish
   under that name would write them. If that employer has not confirmed the current statement,
   the body must carry `statementVersion` and is answered exactly as `POST /jobs` is
   (`422 affirmation_required`, `400 invalid_statement`); sent, it confirms for that employer.
   The employer the role left is deleted if no role is posted under it any more, so it leaves
   `GET /me/jobs`'s `organizations`.
2. **Otherwise, the role is the only one posted under its employer**: that employer takes the
   new name. It is the same employer, so its confirmation of the statement stays.
3. **Otherwise** (other roles are posted under the old name): `422 validation_failed` on
   `organization.name`, "Your other roles are posted under {name}. To use another name, post a
   new role." Nothing is saved.

The slug never changes, so a corrected role keeps the address it was published under,
misspelling included. Renames and moves take the caller's publishing lock, so they cannot
race a publish under the same name. Another account using the new name changes nothing: its
employer is its own.

### `POST /api/v1/jobs/{id}/close` ✅

The owner. No body. `200` with the `MyJob`, now `closed` with `closedAtUtc` set. Closing a
role that is already closed answers the same and changes nothing.

### `POST /api/v1/jobs/{id}/reopen` ✅

The owner. `200` with the `MyJob`, `open` again with `closedAtUtc` null and a new
`expiresAtUtc`. This is also how an expired role is listed again, as is an edit that
changes its closing date (`PATCH`, above).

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

## The statement of faith

The site has one statement of faith, Steeple's (design §17.11; owner ruling, 10 December
2026). It is used three ways, all against the same text and version:

- **An organization confirms it** before its first role is published: `statementVersion` on
  `POST /jobs` (Posting, "The statement"), stored on the organization.
- **A role asks applicants to agree with it** when `statementOfFaith` is true. There is no
  other statement: a role cannot point to its employer's own.
- **An applicant agrees with it** when applying to such a role: on the job site the press of
  "Agree and send application", with the statement directly above it, sends `statementVersion` on the
  application (Applying), stored on the application.

The wording is current version `2026-11-21`:

> We worship one God in three persons: Father, Son and Holy Spirit. We confess Jesus Christ
> as God and Savior, as the Scriptures teach.

No JSON answer carries the text or the version: `statementOfFaith` says whether a role
asks, and the job site holds the words. The server-rendered role page prints them
(`seo.md`, Role pages), in the markup the app prints.

**The two places it lives**, which must say the same thing: `JobStatement.Text` and
`JobStatement.CurrentVersion` in `src/Steeple.Api/Services/Jobs/JobStatement.cs`, and
`STATEMENT.text` and `STATEMENT.version` in `src/Steeple.Jobs.Web/src/data/questions.js`.
`JobStatementTests` (API unit tests) reads that file and fails when the text or the version
differs.

**Changing the wording** takes, in one change:
1. The new text in both places, and a new version in both: the date of the change,
   `yyyy-MM-dd`. A wording change without a new version would let a confirmation of the old
   words stand for the new ones, so the two always move together.
2. The API and the job site deployed together. A page loaded before the deploy sends the old
   version and is answered `400 invalid_statement` ("The statement of faith has changed.
   Reload the page and read it again."), on posting and on applying alike.
3. This file's version (above, and the examples that show `2026-11-21`), and the dev seed if
   it should stay confirmed: `028-jobs-dev-seed.sql` stores `2026-11-21` on every seeded
   organization, so after a change they read as unconfirmed until a new fixture changeset
   updates them. Never edit an applied changeset.

What happens then:
- **Organizations.** Every organization's stored version is now an old one, so each reads as
  not confirmed (`statementConfirmed` false in `GET /me/jobs`). Its next `POST /jobs` must
  carry the new version, and the posting form shows the statement step again. Editing,
  closing and reopening a role it already has do not ask.
- **Roles.** Nothing changes on a posted role. One that asks keeps asking and stays listed;
  from the deploy on, its applicants read and agree to the new words.
- **Applications.** Each keeps the version its applicant agreed to; one sent after the
  change stores the new version.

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
| `hoursPerWeek` | int or null | One plain weekly figure the page states, 1 to 80; never for a `fullTime` role. See below |
| `isRemote` | bool | True when the page marks the role as remote |
| `place` | `{town, state}` or null | A town and a two-letter state code. Null unless the page gave both, in the United States |
| `pay` | `{min, max, period, text}` or null | `min` and `period` filled, `max` when the page gave a higher figure, `text` always null. Null unless the page gave a figure in US dollars and a period |
| `closingDate` | `yyyy-MM-dd` or null | Null when the page gave none or gave one `POST /jobs` would refuse |
| `summary` | string or null | Plain text, at most 10,000 characters: the page's whole description |
| `sourceUrl` | string or null | The address that was sent, without its `#` part. Null when it is longer than 500 characters. Send it back as `sourceUrl` on `POST /jobs` |
| `missing` | string[] | What the page did not say. See below |

```json
{
  "title": "Director of Children’s Ministry",
  "organization": { "name": "Galilee UMC", "kind": null, "tradition": null,
                    "website": "https://www.galileeumc.org/", "about": null },
  "roleType": "children",
  "employment": "fullTime",
  "hoursPerWeek": null,
  "isRemote": false,
  "place": { "town": "Sterling", "state": "VA" },
  "pay": null,
  "closingDate": "2026-12-06",
  "summary": "The Director of Children’s Ministry (DCM) develops and leads a comprehensive ministry of discipleship…\n\nResponsibilities\n\n- Attend regular staff meetings and one-on-one meetings with the Pastor\n- …",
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
`hoursPerWeek`, `housing`, `tradition`, `about`) are not listed.

**`hoursPerWeek`** is read from the `JobPosting`'s `workHours` when it has one, otherwise from
the description, and only from a plain figure: `20 hours a week`, `25 hrs/week`,
`20 hours per week`. A range (`20-25 hours a week`, `20 to 25`), a figure with a qualifier
(`up to 20`, `about 15`, `20+`), a fraction, two different figures, or a figure outside 1 to
80 reads as nothing. Import has no `hoursNote`, so such words stay in `summary` only.

**Every string is plain text.** Tags are dropped and entities decoded, so a string may hold
`<` or `&` as ordinary characters and must be shown as text, never as HTML. `summary`
separates paragraphs with a blank line and writes a list as lines starting `- `. A page's
description often names a person and their email address or phone number; those arrive in
`summary` like any other words, and the employer sees them on the form before publishing.

### What is read from the page

In order, and the first that reads wins:

1. A `<script type="application/ld+json">` block holding a schema.org `JobPosting`, alone,
   in an array or under `@graph`, with a title (its `title` or `name`, else the page's
   `og:title` or `<title>`). Structured data is a reading however short its description.
2. A page without one is read only when it has a title (`og:title`, else `<title>`) **and**
   a description of at least 80 characters (`JobPostingExtractor.MinDescriptionLength`):
   - `og:description`, else the `description` meta tag, with its whitespace collapsed, when
     that is 80 characters or more;
   - otherwise the page's prose: the HTML inside `<main>` when there is one, else the whole
     page, without `nav`, `header`, `footer` and `aside` elements, `script`, `style`,
     `noscript`, `template`, `iframe` and `svg`. Its paragraphs and list items (headings not
     counted) must reach 80 characters; it becomes `summary` as a `JobPosting`'s description
     does (headings as lines of their own, sections bulleted as below).

   Nothing else is read from such a page. A title alone is not a reading: a page built in
   the browser by JavaScript arrives as its title and an empty body, and answers
   `422 import_unreadable` like a page that could not be fetched.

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
| `summary` | `description`, as below |
| `roleType` | The title, by a table of words (`RoleTypeGuess`): "Youth Pastor" is `youth`, "Senior Pastor" is `seniorPastor`, a title with none of the words is null |

The description's HTML becomes plain text in page order, its headings as lines of their
own. Under a heading that names responsibilities or duties, or one that names
qualifications or requirements, every paragraph and list item becomes a `- ` bullet until
the next heading of the same rank or higher. A heading that names both, or neither, bullets
nothing beyond the page's own lists. A summary over 10,000 characters is cut at a paragraph,
else a line, else a word.

### Errors when importing

| Status | `code` | When |
|---|---|---|
| 400 | none | The body is not JSON |
| 403 | `turnstile_failed` | Turnstile is enabled and refused the token |
| 422 | `import_unreadable` | Everything else: no address, an address the fetch rules refuse, a page that could not be fetched, or a page that gave no reading (no `JobPosting`, and no title with 80 characters of description) |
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

Seven requests for a signed-in person. All need `Authorization: Bearer <access token>`;
without one they answer `401`. A role is named by its `slug` when applying and by its `id`
when its owner reads or marks what it received. An application is named by its `id`.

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
| `name` | text | Optional. The name the employer reads, in place of the account's. When the part is present it is trimmed and must be 1 to 100 characters with no line break; an empty part is a mistake, not "no name" |
| `extra` | text | Optional. A JSON object of text answers, as text: `{"startDate":"January"}`. Same limits as a role's `extra`: at most 20 answers, a key at most 40 characters, an answer at most 2,000; a blank or `null` answer is dropped |
| `statementVersion` | text | Read only when the role's `statementOfFaith` is true, and then required: the version of the statement of faith the applicant agreed to, which must be the current one (`2026-11-21`). Trimmed. For a role whose `statementOfFaith` is false or null it is ignored, whatever it holds |
| `turnstileToken` | text | Checked when Turnstile is enabled |

The applicant's name is copied onto the application at that moment and does not follow
later changes to the account: the `name` part when it was sent, otherwise the account's
display name. Sending `name` never changes the account's name. It exists for accounts whose
sign-in gave no real name (Apple gives one only on a person's first authorization, and a
new account then takes the part of its email address before the `@`, which for Apple's
hidden addresses is a random string). The web form shows a name box, and sends `name`, only
when the account's display name is empty or equals the part of its email address before
the `@`; otherwise it sends no `name` part.

```
POST /api/v1/jobs/director-of-childrens-ministry-goose-creek-community-church-2f4b93/applications
Authorization: Bearer …
Content-Type: multipart/form-data; boundary=…

note=I have led children's ministry for six years.
replyEmail=ruth@elsewhere.example
extra={"startDate":"January"}
statementVersion=2026-11-21
turnstileToken=…
resume=<the file, with its name>
```

`201` with the application as its sender reads it (`MyJobApplication`, below). There is no
`Location` header.

- Checks run in this order: Turnstile, the role, the caller's own role, an earlier
  application, the shape of `extra`, the fields together, so one answer names
  everything wrong with the form, then the statement. A form with a field to fix and no
  agreement is answered `422 validation_failed` naming the fields; the statement is
  answered once they are right.
- **The statement.** For a role that asks (`statementOfFaith` true), sending
  `statementVersion` equal to the current version is the applicant agreeing with Steeple's
  statement of faith (above). Without it (absent or blank), `422 affirmation_required`;
  with any other value, `400 invalid_statement`. Both carry the current `statementVersion`,
  the shape posting answers with. The version is stored on the application
  (`job_applications."StatementVersion"`); for a role that does not ask it is null.
- **The role** must be listed at that moment. A role that was closed, expired or taken
  down, and a slug that never existed, both answer `404 not_found`.
- **Once** (changed 10 December 2026, design §17.15). One application per person per role
  **at a time**: while one exists, `409 already_applied` is the answer to a second, and two
  requests at the same moment store one application and one file. Its sender may change it
  (`PUT`) or withdraw it (`DELETE`), below; after a withdrawal they may apply again.
- **Your own role** answers `422 own_role`.
- **What is stored**: the note, the reply address, the answers, the name (sent, or copied
  from the account), the statement version agreed to (or null), and the file under a key the
  API chooses. The statement version is not returned to anyone: neither
  `MyJobApplication` nor `ReceivedJobApplication` carries it, because every application to a
  role that asks has agreed. The file is written first and removed
  again if the application cannot be saved.
- **What the employer is sent.** One notification of type `jobApplicationReceived`
  (`applications.md`) and one email, written in the same transaction as the application.
  The email says who applied and for which role, and links to
  `/posted/{jobId}/applications/{applicationId}`. It never carries the note, the reply
  address or the résumé.
- **What the applicant is sent** (owner ruling, 10 December 2026). One email, written in
  the same transaction as the application, to the **account's** email address: the one the
  sign-in provider vouched for, never the `replyEmail` typed on the form, so an address
  nobody has proved cannot make Steeple send mail. An account with no email address gets
  none, and the application is answered the same. It is email only: no inbox row, no push
  (the outbox kind `jobApplicationSent`, `applications.md`). A refused application, and the
  second of two sent at the same moment (`409 already_applied`), send none. The words
  (copy deck §0, Round 2), plain text only, as the employer's email is:

  ```
  Subject: Application sent: {title} at {organization}

  You applied for {title} at {organization} on {date}.

  {organization} has your note and résumé. If they want to talk, they will email {replyEmail}.

  See what you sent on Steeple: {Email:WebBaseUrl}/?goto=%2Fapplied%3Frole%3D{slug}
  ```

  `{date}` is the day the application was sent in `America/New_York`, written
  `December 10, 2026`. The last line is the dispatcher's call to action, built as every
  email's is (`applications.md`, "Every email ends with one CTA line"): the deep link
  `/applied?role={slug}`, the application as sent (design §17.23 S4), which the job
  site's `?goto=` accepts (`web-jobs.md`); with no
  `Email:WebBaseUrl` the email has no link line. The reply address is named once, as above;
  the note and the résumé are never in it. When the application is deleted (account
  deletion, the retention sweep) the email's outbox row goes with it, as the employer's does.

### Errors when applying

Each is ProblemDetails with a `code`; `detail` is a sentence a person can be shown.

| Status | `code` | When | Also carries |
|---|---|---|---|
| 400 | `invalid_request` | `extra` is not a JSON object whose values are text | |
| 400 | `invalid_statement` | The role asks applicants to agree, the fields are right, and `statementVersion` is not the current version | `statementVersion` |
| 401 | none | No access token, or one that has expired | |
| 403 | `agreements_required` | The caller has not accepted the current terms and privacy policy (`identity.md`) | `requiredAgreements` |
| 403 | `turnstile_failed` | Turnstile is enabled and refused the token | |
| 404 | `not_found` | No listed role has that slug | |
| 409 | `already_applied` | The caller has applied for this role before | |
| 422 | `own_role` | The caller posted this role | |
| 422 | `validation_failed` | One or more of `note`, `replyEmail`, `resume`, `name`, `extra` break a rule | `errors` |
| 422 | `unsupported_file` | The file is not a PDF or a Word document, and nothing else is wrong | `errors`, on `resume` |
| 422 | `affirmation_required` | The role asks applicants to agree, the fields are right, and no `statementVersion` was sent | `statementVersion` |
| 429 | `rate_limited` | More than 5 attempts in a minute | |

`errors` maps `note`, `replyEmail`, `resume`, `name` or `extra` to a list holding one sentence,
written to be shown beside that question. A file of the wrong kind sent with another
mistake is reported as `validation_failed` with its sentence on `resume`, so a client reads
`errors.resume` for both codes. A body over 11 MB (11 × 1024 × 1024 bytes) never reaches
these checks and carries no `code`: the web server in front answers `413`, and the API
asked directly answers `400`. A client treats either as a file that is too large.

The sentences (copy deck, 9 December 2026): `note` "Write a note." or "Keep your note to
4,000 characters or fewer."; `replyEmail` "Enter an email address for replies." or "Enter a
valid email address."; `resume` "Add your résumé.", "That file is empty. Choose another
file.", "That file is over 5 MB. Choose a smaller one." or "That file isn’t a PDF or Word
document."; `name` "Enter your name."
The job site refuses an empty file before sending it, with "That file is empty." (design
§17.23 S15).

```json
{ "type": "…", "title": "Unprocessable Entity", "status": 422, "traceId": "…",
  "detail": "Some details are missing or need changing.",
  "code": "validation_failed",
  "errors": {
    "note": ["Write a note."],
    "replyEmail": ["Enter a valid email address."],
    "resume": ["That file is over 5 MB. Choose a smaller one."]
  } }
```

```json
{ "type": "…", "title": "Unprocessable Entity", "status": 422, "traceId": "…",
  "detail": "That file isn’t a PDF or Word document.",
  "code": "unsupported_file",
  "errors": { "resume": ["That file isn’t a PDF or Word document."] } }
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

```json
{ "type": "…", "title": "Unprocessable Entity", "status": 422, "traceId": "…",
  "detail": "To apply, you need to agree with this statement.",
  "code": "affirmation_required", "statementVersion": "2026-11-21" }
```

```json
{ "type": "…", "title": "Bad Request", "status": 400, "traceId": "…",
  "detail": "The statement of faith has changed. Reload the page and read it again.",
  "code": "invalid_statement", "statementVersion": "2026-11-21" }
```

`turnstile_failed`, `agreements_required` and `rate_limited` are as under Posting.

### `GET /api/v1/me/job-applications` ✅

Signed in. Rate policy `manage` (30/min per account). The applications the caller sent,
newest first, at most 200. A caller who has sent none gets `{"items": []}`.

`MyJobApplication`, fields in this order:

| Field | Type | Meaning |
|---|---|---|
| `id` | uuid | What the résumé, change and withdraw routes take |
| `appliedAtUtc` | instant | When it was first sent; a change does not move it |
| `applicantName` | string | The name the employer reads, as sent (the `name` part, or the account's name then). A change form fills its name box from it |
| `replyEmail` | string | The address the caller gave |
| `note` | string | The note as stored (trimmed). Plain text that may hold line breaks; never HTML |
| `resume` | `{fileName, contentType, sizeBytes}` | See Résumés |
| `openedAtUtc` | instant or null | When the role's owner last opened it while it was unopened; null until the first time. A change keeps it ("Opened") |
| `updatedAtUtc` | instant or null | When the caller last changed it; null when never |
| `listed` | bool | Whether the role is on the board now. False means `GET /jobs/{slug}` answers `404`, so show the role from `job` and do not link to it |
| `job` | `JobSummary` | The role as it reads now, whether or not it is listed |

The note is returned so its sender can read again what they sent (design §17.4: an applied
role shows the note under "You applied on {day}"). It goes only to its sender here and to the
role's owner on the route below. The answers (`extra`) are still not returned to their sender,
and neither is the employer's `status`: the mark is the employer's own note, and an applicant
is never told "not a fit" by a press the employer made for themselves.

```json
{
  "items": [
    {
      "id": "0c1f6a52-8f1e-4f0c-9d38-0a8a5a1f6f11",
      "appliedAtUtc": "2026-11-21T09:14:03.118204+00:00",
      "applicantName": "Ruth Seeker",
      "replyEmail": "ruth@elsewhere.example",
      "note": "I have led children's ministry for six years.",
      "resume": { "fileName": "Ruth CV.pdf", "contentType": "application/pdf", "sizeBytes": 48211 },
      "openedAtUtc": "2026-11-21T14:02:11.507113+00:00",
      "updatedAtUtc": null,
      "listed": true,
      "job": {
        "slug": "director-of-childrens-ministry-goose-creek-community-church-2f4b93",
        "title": "Director of Children's Ministry",
        "employer": { "name": "Goose Creek Community Church", "kind": "church", "tradition": "Non-denominational" },
        "roleType": "children", "employment": "partTime", "hoursNote": "Sundays included.", "hoursPerWeek": 25,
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
| `status` | string | The owner's own mark, a `jobApplicationStatuses` token: `new` until they set another |
| `openedAtUtc` | instant or null | When the owner last opened it while it was unopened; null until the first time. A change keeps it ("Opened") |
| `updatedAtUtc` | instant or null | When the applicant last changed it; null when never |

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
      "resume": { "fileName": "Ruth CV.pdf", "contentType": "application/pdf", "sizeBytes": 48211 },
      "status": "contacted",
      "openedAtUtc": "2026-11-21T14:02:11.507113+00:00",
      "updatedAtUtc": null
    }
  ],
  "totalCount": 1
}
```

### `PUT /api/v1/me/job-applications/{id}` ✅

Its sender only. Rate policy `jobs-apply`, shared with applying and withdrawing (5 a minute per
account). Changes what was sent, whatever the role's status now (closed, expired and taken-down
roles included). Agreements are not checked: it is the sender's own application.

The body is `multipart/form-data` with the parts and rules of applying, except:

- `resume` is optional. Absent, the stored file is kept. Present, it is checked as on applying,
  stored under a new key, and the old file is deleted only after the change is saved; a change
  that fails to save leaves the old file and removes the new one.
- `statementVersion` and `turnstileToken` are not read.
- `name` follows the applying rule: sent, it is the name; absent, the account's display name
  at that moment is copied again.
- `note`, `replyEmail` and `extra` replace the stored ones whole (`extra` absent means no
  answers).

`200` with the `MyJobApplication`. It sets `updatedAtUtc`, which makes the application unopened
again ("Opened" below), and leaves `openedAtUtc`, `status` and `appliedAtUtc` alone. Errors: `404 not_found` ("Application not found.") for anyone but its sender and for
an id that does not exist (the role's owner included); otherwise the applying errors
`400 invalid_request`, `422 validation_failed`, `422 unsupported_file` and `429 rate_limited`,
with the same sentences.

**What the employer is sent** (design §17.19, 2026-12-10). When the version a change replaces had
been opened (before the change, `openedAtUtc` set and not earlier than `updatedAtUtc`, or
`updatedAtUtc` null), the role's owner is sent one notification, `jobApplicationChanged`
(`applications.md`): an inbox row, push work and one plain-text email. Otherwise nothing: the
employer reads the latest version when they open it, and already holds the email saying it
exists. So there is at most one for each opening: two changes after one opening send one, and an
opening between them sends a second. The decision is made under the change's row lock; the notice
is written after the change commits, in its own transaction that locks the application again and
writes nothing if it has been withdrawn meanwhile. A notice that cannot be written is logged
("Application {ApplicationId} changed, but its role's owner could not be told.") and the change
still answers `200`. An owner with no email address gets the inbox row and push work only. The
payload is `{jobId, applicationId, jobTitle, employerName, applicantName, deepLink}`, the link
`/posted/{jobId}/applications/{applicationId}`; never the note, the reply address or the résumé.
The words (copy deck §0, Round 9):

```
Subject: Application updated: {title}

{name} updated their application for {title} at {organization}.

Their latest note and résumé are on Steeple, under Roles you posted.

Read the application: {Email:WebBaseUrl}/?goto=%2Fposted%2F{jobId}%2Fapplications%2F{applicationId}
```

The notice names the applicant (`notifications."NamedUserId"`, `persistence.md`) and goes with
its application, as `jobApplicationReceived` does: a withdrawal, account deletion on either side
and the retention sweep delete it with its email and push work (`JobApplicationRemoval`).

### `DELETE /api/v1/me/job-applications/{id}` ✅

Its sender only. Rate policy `jobs-apply`. `204`, no body. `404 not_found` ("Application not
found.") for anyone else, for an id that does not exist, and for one already withdrawn.

The application, its `jobApplicationReceived` and `jobApplicationChanged` inbox rows and outbox
work and its `jobApplicationSent` email are deleted in one transaction (`JobApplicationRemoval.RemoveRowsAsync`).
Its file is deleted only after that commits, so a withdrawal whose commit fails leaves the
application, its file and the owner's inbox exactly as they were. A file that cannot be deleted
after a good commit is left without a row; the API logs an error naming its key ("A résumé
stored under {ResumeKey} has no application and could not be deleted."), and that log line is
the only record of it: the retention sweep walks rows, so it never finds the file. In the same
transaction the role's owner is sent one notification,
`jobApplicationWithdrawn` (`applications.md`): an inbox row, push work and one plain-text email,
never the note, the reply address or the résumé. The words (copy deck §0, Round 5):

```
Subject: Application withdrawn: {title}

{name} withdrew their application for {title} at {organization}.

Their note and résumé are no longer on Steeple.

See applications: {Email:WebBaseUrl}/?goto=%2Fposted%2F{jobId}%2Fapplications
```

`{name}` is the name the employer was reading. The last line is the dispatcher's call to action
(`applications.md`); the job site's `?goto=` accepts `/posted/{jobId}/applications`
(`web-jobs.md`). After it the person may apply again.

The notice names the applicant, so it does not outlive their account. Its inbox row keeps the
applicant's account id in `notifications."NamedUserId"` (`persistence.md`), which never reaches
a client; deleting the applicant's account deletes the row and its email and push work. Deleting
the owner's account deletes the withdrawal notices sent to it as well. Until either happens the
owner reads who withdrew, for the inbox's 12 months.

A withdrawal, a change and the owner's mark each take a row lock on the application, so two
withdrawals at the same moment withdraw once and notify once; a change or mark that arrives
after a withdrawal answers `404`; and a change and an open at the same moment are applied one
after the other. Either the open came first (it is kept, and the change leaves the application
unopened) or the change did (the open moves `openedAtUtc` to its own time, not earlier than
`updatedAtUtc`); never an open that read the words before the change counting for them.

### `PATCH /api/v1/me/jobs/{id}/applications/{applicationId}` ✅

The role's owner. Rate policy `manage`. Body, JSON: `{"opened": true}`, `{"status": "new" |
"contacted" | "notAFit"}`, or both.

- `opened: true` sets `openedAtUtc` to now when the application is unopened, and otherwise
  leaves it, so it only ever moves forward.
- Setting a status also marks the application opened, by the same rule.
- `200` with the `ReceivedJobApplication` as it now stands.
- `400 invalid_request` when the body has neither `opened: true` nor a status ("Send opened as
  true, a status, or both."), or the status is not a `jobApplicationStatuses` token ("Send status
  as new, contacted or notAFit."). A body that is not that JSON shape is a framework `400` with
  no `code`.
- `404 not_found` ("Application not found.") unless the caller owns role `{id}` and
  `{applicationId}` is an application to it.

No notification and no email: the applicant sees only `openedAtUtc` on `MyJobApplication`.

#### Opened

An application is **unopened** when `openedAtUtc` is null or earlier than `updatedAtUtc`
(an `updatedAtUtc` that is null counts as never changed). Both clients derive it from the two
wire fields by exactly that rule; there is no third field. The applicant's line follows from
the pair (copy deck §0, Round 7), one fact to a line: null and never changed is "Not opened
yet"; opened and not changed since is opened on `openedAtUtc`; changed and never opened is
"Changes sent {day}, not opened yet"; changed after an opening keeps that opening on its line
and adds "Changes sent {day}, not opened yet" on a second; opened again after the change shows
the later `openedAtUtc`. The employer's list sets
apart the unopened ones by the same rule. A change sets only `updatedAtUtc`; an open sets
`openedAtUtc` only while unopened, to now (or to `updatedAtUtc`, should this server's clock
read earlier than the one that saved the change).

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
for the download: `%22`, `%0D` and `%0A` are read back as the `"`, carriage return and line
feed a browser wrote them for; then any folder is dropped, as are control characters and
`" : * ? < > | ; %`;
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

**When it is deleted.** The application's row and its file go together: file first, except
for a withdrawal, whose file goes after the row's deletion commits (`DELETE
/me/job-applications/{id}`). The `jobApplicationReceived` and `jobApplicationChanged` notices
about it, and the applicant's confirmation email, go with the row.

- 180 days after its role stopped being listed: the earliest of the role's expiry, the
  moment its owner closed it and the moment Steeple took it down, as long as it is still
  off the board. Reopening a role starts the wait again. The daily retention sweep does
  this (`DataRetention:JobApplicationRetention`, `infra.md`).
- When the applicant deletes their account: every application they sent, and every
  withdrawal notice that names them.
- When an employer deletes their account: every application their roles received and every
  withdrawal notice they were sent. Their open roles are closed at the same moment.
- When the applicant withdraws it (`DELETE /me/job-applications/{id}`).
- When the applicant changes it with a new file: the old file only, after the change is
  saved. A change that fails to save removes the new file instead.

If the file store is unreachable the rows are kept, so the next pass still knows which
files to delete. Account deletion and the sweep keep this order because a store outage then
refuses the whole removal and leaves nothing behind; deleting the files after the commit would
turn every outage into résumés that no row names. A withdrawal cannot keep it: a commit that
failed after the file went would leave a live application with no résumé.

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
`jobEmployments`, `jobPayPeriods`, `jobStatuses`, `jobApplicationStatuses`) with the usual
three mirrors. Clients
turn a token into words themselves and must tolerate one they do not know.

- role type: `seniorPastor`, `interimPastor`, `associatePastor`, `worship`, `youth`,
  `children`, `chaplain`, `missions`, `teacher`, `faculty`, `schoolLeader`,
  `administration`, `operations`, `communications`, `other`
- employer kind: `church`, `denomination`, `seminaryCollege`, `schoolK6`, `school712`,
  `schoolK12`, `missionBoard`, `nonprofit`
- employment: `fullTime`, `partTime`, `interim`, `bivocational`, `contract`
- pay period: `year`, `month`, `hour`
- status, as an owner reads it: `open`, `closed`, `expired`, `takenDown`
- an application's status, the owner's own mark: `new`, `contacted`, `notAFit`

## Dev seed (`db/changelog/028-jobs-dev-seed.sql`, `033-jobs-dev-seed-about.sql`)

A fixture, never deployed (`tools/check-deploy-migrations.py` excludes both files). Every employer,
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
- Every seeded organization has a website on the reserved `.example` domain and two or three
  sentences of About, in its own voice (`033-jobs-dev-seed-about.sql`, a fixture applied after
  028 and excluded from deployment like it; design §17.16). Needwood Classical School, for one,
  is `https://www.needwoodclassical.example`.
- Roles that ask applicants to agree (`statementOfFaith` true) show Steeple's statement on the
  role page like any other; no seed holds a link to an employer's own statement (031, which
  added such links on 9 December, was deleted with the column). Applications sent to a seeded
  role that asks are stored with `StatementVersion` `2026-11-21`.

## Code map

`Contracts/Jobs/` (wire records) · `Controllers/Jobs/JobsController.cs` (the reads),
`JobPostingController.cs` (the four writes and import), `MyJobsController.cs` and
`JobApplicationsController.cs` (applying, change, withdraw, the owner's mark and the résumé
download) ·
`Services/Jobs/` (`IJobReadService`, `IJobPostingService`, `IJobApplicationService`,
`IJobImportService` with `JobPostingExtractor`, `HtmlBlocks` and `RoleTypeGuess` for
reading a page,
`JobPostingRules` for the field rules, `ResumeFileRule` for what a résumé may be,
`JobAccountCleanup` for account deletion, `JobApplicationRemoval` (the one way an application
is deleted: account deletion, withdrawal, the retention sweep), `JobStatement` (the statement of faith's text and
version), `JobSlug`, `JobListingRule`,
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
