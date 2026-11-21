# Job board prototype (design reference)

The working prototype the owner ruled on, copied from the round 3 workshop on 21 November
2026. It is the reference for screens, wording and behaviour in [`../design.md`](../design.md).
It is not product code and none of it ships.

## Open it

Double-click `Open prototype.command`, or:

```sh
cd docs/backlog/job-board/comps && /usr/bin/python3 -m http.server 8765 --bind 127.0.0.1
# then http://127.0.0.1:8765/s/index.html
```

Always over http. Opened from `file://`, the map shows "Access blocked" tiles, because
OpenStreetMap refuses requests with no referrer.

Every state is also addressable as `s/index.html?s=<name>`; the names are in
`s/make-shots.js`.

## What is here

| Path | What |
|---|---|
| `s/` | The prototype: `index.html`, `js-app.js` (screens and state), `js-map.js` (marks, joining, name placement), `js-data.js` (vocabularies, question lists, statement wording), `js.css` |
| `s/NOTES.md` | The designer's notes: where each ruling lands, the question lists (section 4), measurements (7), what is simulated (8), traps (9) |
| `data.js`, `DATA.md` | The fixture: 55 real listings read from other job boards on 20 November 2026. **Design fixtures only. They are not Steeple's to publish and must never be seeded into any database.** Git-ignored, because the repository is public: they exist only on the owner's machine |
| `product-css/` | A copy of the venue site's stylesheets the prototype links. The real build carries over only the rules it uses (design §9) |
| `vendor/` | Leaflet |
| `shots/` | Key frames at 1440×900, 390×844 and 360×740. Git-ignored with the fixture, whose listings they show |
| `tools/shoot.js`, `tools/walk.js` | The screenshot and blind-walkthrough drivers. Both block `mailto:`, `tel:` and `sms:` before any page script runs; set `STEEPLE_COMP_BASE=http://127.0.0.1:8765` to drive over http |
| `MARKET.md` | Market scan and the unconfirmed pay-law research |
| `STATEMENT.md` | Research behind the statement wording |
| `CODE-SURVEY.md` | Survey of the existing code the build must fit, with file and line references (21 November 2026) |

## What the prototype fakes

Sign-in, import (it fills from one listing whatever link is pasted), sending, the signed-in
people, and the résumé viewer. `s/NOTES.md` section 8 lists every one.

## Where the build departs from it

`../design.md` is newer wherever they differ. Known differences: addresses use the History
API instead of the hash; roles the board has never geocoded resolve through the API; the
list comes from `GET /api/v1/jobs`.
