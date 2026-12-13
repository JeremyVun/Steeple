# Steeple — Design System (canonical tokens & UI standards)

> **Status:** Adopted 2026-07-04. The **single source of truth for Steeple's visual and
> interaction language across all surfaces** (Web funnel, Flutter app; Admin may adopt
> pragmatically). The retired v1 binding lives in Git history; active web v2's styles still
> need a token audit. The Flutter theme (`/mobile/lib/app/theme/`)
> must be a 1:1 binding of
> the same tokens. **No component ships styled with raw values — everything derives from
> a token in this doc.**
>
> Change rule: a token change is one PR touching **this doc + the active web styles + mobile
> `tokens.dart`** (once each exists). If a surface disagrees with this doc, the surface is
> wrong. Additive tokens (new semantic role, new status) are free; changing an existing
> token's value or meaning needs a line in the decision log at the bottom.

The [rental web redesign](RENTAL_WEB.md) uses the job board’s web type and spacing
scale alongside the existing shared palette. Both interfaces use the same illustrated valley.

## 1. Brand personality — what the UI must feel like

Steeple is a **neighbourly noticeboard, not a SaaS booking engine** (PRD: community-first,
warm, non-corporate). Every visual decision serves that:

1. **Paper, not white.** Backgrounds are warm paper (`#FBF7F0`), never pure white page
   backgrounds; white is reserved for cards sitting *on* paper. Dark mode is warm
   charcoal-brown, never neutral gray or pure black.
2. **Serif for moments, sans for work.** The brand serif appears in headings, the
   wordmark, prices, and "moment" copy (approval banners). All functional UI (body,
   labels, buttons, forms) is the platform sans. Never set body text in the serif.
3. **Sage means trust; terracotta means action.** Sage (`#5B7553`) is the color of
   selected filters, verified checks, availability ("Open …" lines), success. Terracotta
   (`#C0623F`) is the primary CTA, price accents, map pins, and warmth. The two never
   compete inside one component — one accent per component.
4. **Soft geometry.** Pills for interactive chips/buttons, 14px radius cards, generous
   whitespace. No sharp corners, no hairline-dense data-table aesthetics.
5. **Honest and calm.** No urgency mechanics (countdown timers, "3 people are viewing"),
   no exclamation-mark copy, no dark patterns. Trust claims are precise: "Identity
   verified (SSO)" — never "vetted" or "safe" (PRD Trust framing is binding).
6. **Accessibility is brand.** Accessibility filters are a first-class product feature;
   the UI itself must be WCAG 2.2 AA (§9). An inaccessible screen is off-brand, period.

## 2. Color

### 2.1 Primitives (the palette — never referenced directly by components)

| Primitive | Light | Dark | Web CSS var |
|---|---|---|---|
| paper | `#FBF7F0` | `#1E1A15` | `--paper` |
| paper-deep | `#F3ECE0` | `#262119` | `--paper-deep` |
| card | `#FFFFFF` | `#2D271F` | `--card` |
| ink | `#2A2620` | `#F1EAE0` | `--ink` |
| ink-soft | `#5C544A` | `#C9C0B2` | `--ink-soft` |
| ink-faint | `#6B6253` | `#A29786` | `--ink-faint` |
| sage | `#5B7553` | `#5B7553` (fills) | `--sage` |
| sage-deep | `#46603F` | `#9DB894` (text/icons) | `--sage-deep` |
| sage-tint | `#E7EEE3` | `#2F3B2B` | `--sage-tint` |
| terracotta | `#C0623F` | `#C0623F` (fills) | `--terracotta` |
| terracotta-strong | `#B0552F` | `#B0552F` | *(new — see note)* |
| terracotta-deep | `#A44D2E` | `#E0906B` (text/icons) | `--terracotta-deep` |
| terracotta-tint | `#F6E4DB` | `#422A1E` | `--terracotta-tint` |
| line | `#E6DECF` | `#3A332A` | `--line` |
| line-strong | `#D8CEBA` | `#4A4235` | `--line-strong` |

> **`terracotta-strong` (added 2026-07-04, accessibility-driven):** white text on
> `#C0623F` measures ≈4.2:1 — AA for large/bold text only. Filled primary buttons use
> `terracotta-strong #B0552F` (≈4.8:1 with white — full AA). Web's `.btn-primary` should
> migrate from `#C0623F` on next touch; the visual delta is negligible. `#C0623F` remains
> correct where text is large/bold or absent (badges, map pins, accents).

### 2.2 Semantic tokens (what components actually reference)

Flutter names are the camelCase of the token (e.g. `surfaceRaised`), exposed via a
`ThemeExtension<SteepleColors>` — see §11.

| Semantic token | Binds to (light / dark) | Used for |
|---|---|---|
| `background` | paper | Screen/page background |
| `surface` | paper-deep | Grouped/inset areas, sheets' secondary zones, skeleton base |
| `surfaceRaised` | card | Cards, sheets, dialogs, popups |
| `textPrimary` | ink | Headings, primary copy |
| `textSecondary` | ink-soft | Supporting copy, card meta |
| `textTertiary` | ink-faint | Placeholders, captions, disabled text |
| `border` | line | Default card/divider borders |
| `borderStrong` | line-strong | Input borders, emphasized dividers |
| `actionPrimary` | terracotta-strong | Filled primary buttons (white label) |
| `actionPrimaryPressed` | terracotta-deep light / `#9C4826` dark | Pressed state |
| `accent` | terracotta | Paid-price text-on-tint, decorative accents, tab badge dot |
| `link` | sage-deep | Links, text buttons, secondary-button labels |
| `selected` | sage (fill) + sage-tint (bg) + sage-deep (fg) | Selected chips/toggles, active states |
| `focus` | sage @ 35% alpha, 3px ring | Focus indicator (all surfaces) |
| `overlay` | ink @ 40% light / black @ 55% dark | Scrims behind sheets/dialogs |

### 2.3 Status colors (semantic, for state chips/banners — see §8.4 for mappings)

| Role | Light fg / bg | Dark fg / bg |
|---|---|---|
| `success` | `#46603F` / `#E7EEE3` | `#9DB894` / `#2F3B2B` |
| `warning` | `#7A5510` / `#F5EAD4` | `#D9B36A` / `#3D311B` |
| `info` | `#3F5A73` / `#E2EAF1` | `#93B0C7` / `#26313B` |
| `danger` | `#9C2F23` / `#F6DFDA` | `#E08A7C` / `#42241F` |
| `neutral` | `#5C544A` / `#EFE9DD` | `#C9C0B2` / `#322C24` |

`danger` is deliberately redder than terracotta (which is an *action* color, not an error
color) — destructive buttons and error text use `danger`, never terracotta.

### 2.4 Approved text/background pairs (contrast-validated)

| Pair | Ratio | Verdict |
|---|---|---|
| ink on paper | ≈14:1 | AAA |
| ink-soft on paper | ≈7:1 | AAA-small |
| ink-faint on paper | ≈5.6:1 | AA — fine for captions/placeholders |
| sage-deep on paper / on sage-tint | ≈6.5:1 / ≈5.4:1 | AA |
| white on sage `#5B7553` | ≈5.1:1 | AA (selected-state fills) |
| white on terracotta-strong `#B0552F` | ≈4.8:1 | AA (primary buttons) |
| white on terracotta `#C0623F` | ≈4.2:1 | **Large/bold text only** |
| dark: textPrimary on background | ≈14.5:1 | AAA |
| dark: sage-deep(`#9DB894`) on background | ≈8:1 | AA |

New pairs must be checked (any WCAG contrast checker) before use; add them here.

## 3. Typography

| Face | Light on | Notes |
|---|---|---|
| **Brand serif** | Web: `Iowan Old Style, Palatino Linotype, Palatino, Georgia, serif` (system stack, no webfont). Mobile: **bundle Lora** (variable, OFL) — the one bundled font MOBILE_DESIGN §4's size budget allows | Headings, wordmark, prices, "moment" copy |
| **Sans** | `system-ui` on web; platform default on mobile (SF Pro / Roboto) — never bundled | Everything else |

Type scale (sizes in logical px/sp at 1.0 text scale; must survive user text scaling to
2.0 without clipped containers — no fixed-height text boxes):

| Token | Face / weight | Size / line | Flutter `TextTheme` slot | Use |
|---|---|---|---|---|
| `welcomeSerif` | serif 400 | 34–56 / 1.12 | web only | Job board introduction, only when there are no listings |
| `roleSerif` | serif 600 | 24 / 30 | web only | Job board role title on desktop |
| `sectionSerif` | serif 400 or 600 | 20 / 26 | web only | Jobs pages, phone role title and section headings |
| `reading` | sans 400–600 | 15 / 22 | web only | Jobs list titles, facts, descriptions and application notes |
| `displaySerif` | serif 600 | 28 / 34 | `headlineMedium` | Screen heroes, listing detail title |
| `headlineSerif` | serif 600 | 22 / 28 | `headlineSmall` | Section heads, card-stack titles |
| `titleLg` | sans 600 | 18 / 24 | `titleLarge` | App-bar titles, dialog titles |
| `titleLgSerif` | serif 400 | 18 / 24 | (web only) | Job board application summary and map card |
| `title` | sans 600 | 16 / 22 | `titleMedium` | Card titles, list-row primary |
| `body` | sans 400 | 16 / 24 | `bodyLarge` | Default body copy |
| `bodySm` | sans 400 | 14 / 20 | `bodyMedium` | Card meta, secondary copy |
| `label` | sans 700, +0.08em tracking, UPPERCASE | 12 / 16 | `labelSmall` | Eyebrows, filter-group legends |
| `button` | sans 600 | 16 / 20 | `labelLarge` | All button labels |
| `caption` | sans 400 | 12 / 16 | `bodySmall` | Timestamps, photo captions, footnotes |
| `priceSerif` | serif 600 | 22 / 26 | (custom style) | Price displays ("$25/hr") |

On the job board, primary actions and the employer’s document and reply buttons use
15/20. Navigation and secondary controls use 14/20. Text entry stays at 16/24, as does
the opening paragraph in a role, set in serif.

Letter-spacing on serif headings: `-0.01em` (matches web). Never uppercase the serif.

## 4. Spacing & layout

4-pt grid. Tokens: `space1=4, space2=8, space3=12, space4=16, space5=20, space6=24,
space8=32, space10=40, space12=48`.

- Screen gutter (mobile): `space4` (16). Card internal padding: `space4`.
- Vertical gap between list cards: `space3` (12); between sections: `space6` (24).
- Web keeps its `--gap`/`--wrap`/`--app` shell values (as-built) — they are the web
  binding of this rhythm at desktop widths.

## 5. Shape & elevation

| Token | Value | Use |
|---|---|---|
| `radiusSm` | 9 | Inputs, thumbnails, small controls |
| `radiusMd` | 14 | Cards, dialogs, map container, popups |
| `radiusXl` | 20 | Bottom sheets (top corners), full-screen modals |
| `radiusPill` | 999 | Buttons, chips, badges, toggles |

Elevation is **warm-tinted** (shadow color = ink `#2A2620`, never black) and used
sparingly — prefer a `border` + `elevation1`:

| Token | Value (web as-built) | Use |
|---|---|---|
| `elevation1` | `0 1px 2px ink@6%, 0 1px 3px ink@5%` (`--shadow-sm`) | Cards at rest, chips |
| `elevation2` | `0 6px 18px ink@8%, 0 2px 6px ink@5%` (`--shadow-md`) | Sticky bars, popups, apply card |
| `elevation3` | `0 18px 44px ink@13%` (`--shadow-lg`) | Sheets, dialogs |

Dark mode: shadows barely read — use `surfaceRaised` + `border` steps for depth instead.

## 6. Iconography

- **Flutter:** built-in Material icons, **always the `_rounded` variant**
  (`Icons.search_rounded`) — no extra icon dependency. Default size 24; inline-with-text 18.
- **Web:** the existing hand-drawn inline SVGs (stroke `currentColor`, 1.5–2px stroke) —
  matches rounded style.
- Icons are never the sole carrier of meaning (pair with text or a semantic label).
- Nav controls keep one identity across breakpoints: icon + label on wide layouts,
  the same icon alone (with visually-hidden label + aria-label) when space is tight —
  never an icon that only ever appears without its label.

## 7. Motion & haptics

| Token | Value | Use |
|---|---|---|
| `durFast` | 120ms | Chips, toggles, hover/pressed states |
| `durBase` | 200ms | Sheet/dialog entrances, list insertions, tab cross-fade |
| `durSlow` | 320ms | Hero image transition (card → detail), map camera moves |
| `curveStandard` | ease-out-cubic | Default |
| `curveEmphasis` | spring, low bounce | Hero transition, approval "moment" banner |

Rules: respect reduced-motion on all surfaces (web as-built does; Flutter checks
`MediaQuery.disableAnimations` — hero falls back to fade). Never animate layout on
scroll. Haptics (mobile): light impact on apply-submitted and approval seen; selection
click on filter chips; never on scroll or errors.

## 8. Component specs (canonical set)

Anything below exists **once**, in shared widget/CSS form, and features consume it —
no feature re-implements a status chip or an empty state.

### 8.1 Buttons

Pill-shaped, min touch target 44×44 (48 standard height), `button` type style.

| Variant | Fill / border / label | Use |
|---|---|---|
| Primary | `actionPrimary` / none / white | The one main action per screen ("Ask to book") |
| Secondary | transparent / `borderStrong` / `link` | Coequal or dismissive actions |
| Text | none / none / `link` | Inline, low-emphasis |
| Destructive | `danger` fg on `danger` bg-tint (outlined) → solid `danger` in confirm dialogs | Cancel booking, delete account |
| Disabled | `borderStrong` fill / `textTertiary` label | Any variant, disabled |
| SSO | Per provider brand guidelines (Apple: black/white per HIG; Google: official button spec) | Exempt from palette — compliance beats brand |

One primary button per screen. Loading state = inline spinner replacing the label, button
stays same width (no layout jump).

#### Web starting screen (2026-10-02)

The approved village opening keeps the full-window miniature and its matched poster
family. A left-aligned service heading uses the existing serif; the smaller Steeple
mark and host entry share the header. The location is “Washington, DC area”. The
heading says “Space to rent by the hour.” rather than advertising unverified inventory
categories or prices. One sans paragraph names intended uses, followed by Find a space.

Desktop reading text stands on paper, with the fade beyond its reading column. On
phones, paper extends below the primary action and fades into the full-window scene;
the action never sits over a building. The three entry targets are at least 44×44px,
normally 48px tall. The down arrow has the accessible name “Browse spaces”. No scroll
sentence is needed. The current web binding remains warm light under dark preference.

Arrival typography and spacing scale in rem. When enlarged text exceeds the viewport,
the arrival becomes a native scroll surface rather than clipping its controls. Ordinary
frames retain the canvas gestures. Reduced motion does not change text placement.

### 8.2 Chips

- **Filter chip (interactive):** pill, `surfaceRaised` bg + `borderStrong`; selected →
  `sage-tint` bg + `sage` border + `sage-deep` 600 text (exactly web's `.chip`).
- **Static tag chip:** `sage-tint` bg, `sage-deep` text, no border (web `.chip-static`);
  overflow chip ("+3") uses `surface` bg + `textTertiary`.

### 8.3 Badges

- **Price:** `surfaceRaised` bg, ink text, `borderStrong` border, pill. Every listing
  carries one (free listings are not a product concept).
- **Verified (SSO):** sage-outlined pill with check glyph + "Identity verified (SSO)";
  never reword to imply vetting.

### 8.4 Status chip — the one mapping for all wire statuses

Tint-background chips (`bg` + `fg` from §2.3), `bodySm` 600 label. Wire token → role:

| Wire status (CONTRACTS §5) | Role | Label |
|---|---|---|
| application `pending` | warning | "Pending" |
| application `needsInfo` | info | "Needs info" |
| application `counterOffered` | info | "Time suggested" |
| application `approved` | success | "Approved" |
| application `declined` | danger | "Declined" |
| application `withdrawn` / `expired` | neutral | "Withdrawn" / "Expired" |
| booking `confirmed` | success | "Confirmed" |
| booking `completed` | neutral | "Completed" |
| booking `cancelled` | danger | "Cancelled" |
| occurrence `scheduled` | info | "Scheduled" |
| occurrence `occurred` | neutral | "Went ahead" |
| occurrence `noShow` | danger | "No-show" |
| occurrence `cancelled` | neutral | "Cancelled" |
| *(unknown token)* | neutral | humanized raw token |

### 8.5 Listing card

`surfaceRaised`, `radiusMd`, `border`, `elevation1`. Anatomy: 4:3 photo (CDN thumb-400
variant; placeholder = sage-tint→paper-deep gradient with serif initial), price
badge top-left, then `title` room name, `bodySm` venue name + suburb (textSecondary),
`bodySm` capacity ("Up to 60") with 600-weight number, static tag chips (max 3 + "+n").
Whole card is one tap target with a semantic label ("<room>, <venue>, $30 per hour, seats 60").

### 8.6 Map pins

Teardrop, 30×38, paper stroke 2.5, white center dot (web `map.js` as-built):
terracotta fill. **Selected:** scale 1.15 + ink stroke replacing paper. **Cluster:** ink
circle, paper `title` count. One pre-rasterized bitmap per state (MOBILE_DESIGN §4 rule 3)
— pin colors are frozen here so the rasterized set stays small.

### 8.7 Feedback surfaces

- **EmptyState:** dashed `borderStrong` border, `radiusMd`, centered icon (not emoji on
  mobile), `headlineSerif` title, `bodySm` textSecondary body, optional secondary button.
  Always says what to *do* ("Widen your search area"). Web anatomy is
  `empty-emoji`/`empty-title`/`empty-body` inside `.empty-state[role="status"]` — no
  hand-rolled variants. The button may be **primary** when the empty state is the
  screen's sole content and its CTA is the screen's one main action (§8.1 — e.g. an empty
  Manage home's "List your venue"); otherwise secondary.
- **ErrorView:** renders an `AppError` (MOBILE_CONTRACTS §4): icon + plain-language title
  + retry button when retryable. Never shows codes/stack traces; `danger` role for icon.
- **Skeletons:** `surface`-colored blocks mirroring the real layout, subtle 1.2s shimmer
  (disabled under reduced motion). Skeleton on first load; stale-while-revalidate content
  + thin progress indicator on refresh — never blank the screen for a refetch.
- **Offline banner:** `warning` tint bar under the app bar, "You're offline — showing
  saved results". Non-blocking (MOBILE_DESIGN §5 offline stance).
- **Snackbar/toast:** ink bg (dark: surfaceRaised), paper text, pill, bottom-floating;
  one at a time; only for transient confirmations ("Application withdrawn").
- **In-field waiting mark (typeahead/inline request):** 13px ring inside the field's right
  edge — `borderStrong` ring, `link` leading arc, 760ms linear spin. The field always
  reserves the room for it, so it costs zero layout shift; it is held invisible for 260ms
  after the request starts and hides the instant the answer lands, so a fast answer never
  flickers one. Reduced motion drops the spin, not the mark. Web: `.suggest__busy.is-on`
  (address autocomplete, host Place step).

### 8.8 Navigation chrome (mobile)

- **Bottom tab bar:** 4 tabs — Explore, Inbox, Bookings, Profile (route table:
  MOBILE_CONTRACTS §7). Active = sage-deep icon+label; inactive = textTertiary; unread
  badge = terracotta dot. `surfaceRaised` bg, top `border` hairline.
- **App bar:** `background` bg (blends with screen), no elevation until content scrolls
  under (then `elevation1`), `titleLg` title. Large-title pattern only on Explore.
- **Bottom sheets:** `radiusXl` top corners, grabber handle, `overlay` scrim — used for
  filters and the SSO gate.

### 8.9 Forms (apply flow)

Inputs: `surfaceRaised` bg, `borderStrong` border, `radiusSm`, `space3` internal padding;
focus = `focus` ring + sage border. Labels above inputs (`label` style), helper/error text
below (`caption`; error in `danger` fg + icon — color never alone). The intent textarea
is the apply flow's hero: give it room (min 5 lines), placeholder written as a friendly
example ("Toddler playgroup, about 15 of us, Tuesday mornings…"), live character guidance
only if a server limit exists.

> **Superseded 2026-07-05 → §8.10–8.13:** the original schedule-picker rule used native
> platform pickers.

Date/time selection uses the availability
calendar family below (§8.10–8.13); native pickers remain only as the no-JS fallback and
for group size. The underlying form inputs stay real `<input>`/`<select>` elements the
picker writes into — never JS-only state.

### 8.9a Web guest composer — approved direction A (2026-10-02)

The active web v2 composer is one page: dates and times first, the full event form next,
then a commitment summary. At desktop widths the summary sits beside the form; at 820px
and below it follows the event fields in the same DOM order. This supersedes §8.9's
calendar-only entry rule for web v2. Keep the existing warm paper, serif headings,
sage selected weekdays and terracotta submit button. No step navigation or inline-edit
summary model is introduced.

Calibration: [new desktop](../assets/guest-composer/approved-a-new-desktop.png),
[new mobile](../assets/guest-composer/approved-a-new-mobile.png),
[recurring desktop](../assets/guest-composer/approved-a-recurring-desktop.png),
[recurring mobile](../assets/guest-composer/approved-a-recurring-mobile.png),
[mobile review](../assets/guest-composer/approved-a-review-mobile.png),
[unavailable](../assets/guest-composer/approved-a-unavailable-mobile.png).
These approved prototype frames use source fixtures and synthetic dates, manual approval
and payments off. The implementation must also reflect instant booking and the current
mock-only enabled payment capability truthfully.

- Native date fields and start/end selects are the complete non-dragging schedule path.
  Time choices use half-hour increments inside the room's supplied opening hours. Show
  venue-local time with the IANA timezone returned by availability. Every weekday is a
  labelled checkbox in Sunday-first order. Fields are at least 48px high; controls and
  optional calendar cells have at least 44×44 targets.
- The weekly calendar is an optional disclosure, within its own bounded scroller. Explicit
  fields, selected weekdays and the calendar edit the same draft. Do not replace native
  date segments or open time menus while a person is typing in them.
- Show the current rate, duration, cost per session, all submitted sessions and estimated
  total. Empty or invalid schedules have no total. Blackouts remain included in the
  count and become conflicts; there is no excluded-dates field on the submit contract.
  Explain that the final price is set when the booking is confirmed.
- Full event text and supplied house rules remain visible and editable/readable in normal
  document flow. Hide missing rules. Long rules must not trap the submit button in a
  sticky panel. The summary explains manual approval or instant commitment, and the
  available payment capability, before the submit action.
- Errors name the correction, use text as well as colour, and are associated with their
  fields. An incomplete submit focuses the first schedule error or event error. A failed
  availability read preserves the draft and offers an explicit retry. A successful check
  says the dates look available right now, with a second check at submission.

The web binding adds `--radius-input: 9px` to the existing root tokens; cards retain
`--radius-card: 14px`. Composer refinements remain scoped to `.composer` in `guest.css`.

### 8.10 Availability calendar (guest slot picker + previews)

One month grid, Sunday-first columns (the wire's canonical order), weekday initials as
column heads. Day cells are **real links/buttons** (no-JS reloads the page with the date
applied). States, all styled from §2.3 tokens — never raw hex:

| State | Look | Interactive? |
|---|---|---|
| `open` | `surfaceRaised` bg, ink text | yes |
| `partly-booked` | open look + a small `warning`-bg dot under the number | yes |
| `booked-out` | `neutral` bg pair, strikethrough-free (never strike dates) | no |
| `closed` / `blackout` | `surface` bg, `textTertiary` number; blackout adds a `neutral` "×" glyph | no |
| `past` | `textTertiary`, no bg | no |
| `today` | 1px `sage` outline (combines with any state) | per state |
| `selected` | `sage` bg, white 700 text (combines: selected wins the bg) | yes |
| `derived` | `sageTint` bg, `sageDeep` 700 text — a date the derived weekly series covers but wasn't tapped directly | yes |

**Multi-select (apply calendar, 2026-07-06):** day cells toggle. One tapped date = a
one-off; several tapped dates derive the wire's `recurringWeekly` schedule (weekdays of the
tapped dates × their first–last range), and the calendar paints every covered date
(`derived` state) plus a plain-language summary line ("Tuesdays & Thursdays · 3–17 Mar ·
6 sessions") so a multi-week pattern never adds dates invisibly. A "Repeats weekly" toggle
sits **below** the calendar (with Until presets 8 weeks / 3 months / Custom) and shows only
while exactly one date is selected — a multi-date pick already *is* the pattern, so the
toggle hides and unchecks. The old "Just once / Weekly" mode radios and apply weekday chips
are the no-JS fallback only.

The **legend is mandatory** wherever the calendar renders (compact single line, chips of
the four meaningful states: Open, Partly booked, Booked out, Closed). Month nav = prev/next
buttons + "Month yyyy" heading (`aria-live="polite"`). Keyboard: cells are focusable in DOM
order, arrow keys move by day/week where JS is present (roving tabindex), Enter/Space
selects; disabled states are real `disabled`/no-href, not CSS-only. Screen readers get the
full state in the accessible name ("Tuesday, September 8 — open, 2 open windows").
Booked-out vs closed must never rely on color alone (the dot / × glyph carry the meaning).

### 8.11 Time-range control

Selection order: day → open window → range inside it. Open windows render as filter chips
(§8.2) labelled with their span ("6:00 PM – 9:00 PM"); tapping one seeds the range to the
window and reveals the range controls: duration preset pills (1h / 2h / 3h / Custom —
default 2h) plus start-time stepper constrained to the window. The canonical inputs are two
30-minute-step `<select>`s (start/end) that every enhancement writes into; a dual-handle
slider is progressive enhancement only. A live plain-language readout confirms the result
("Tuesday, Sep 8 · 6:00–8:00 PM · 2 hours") in `body` style under the controls, and updates
`aria-live="polite"`. Out-of-window selections are prevented, not error-messaged.

### 8.12 Weekday chips

The Mo–Su multi-select used in search ("Weekly on…"), hours editors, and the apply flow's
no-JS fallback (with the picker active, apply derives weekdays from the tapped calendar
dates instead — §8.10 multi-select): seven filter chips (§8.2 selected/unselected states),
**Sunday-first order, always all seven**, min touch target 44px, each a real checkbox
inside a `<label>` (web) / `FilterChip` (mobile). Selecting a calendar day pre-checks that
day's weekday chip if nothing is selected yet; it never unchecks user choices. At least one
chip required in weekly mode — enforce at submit with `danger` helper text, not by
disabling chips.

### 8.12a Search "When" popover (web discovery)

The filter bar's date/time selection lives behind one summarizing trigger pill in the
primary row ("When: Any time" → "When: Fri 10 Jul · Morning" / "When: Weekly · Tue ·
Evening"; active state = filter-chip selected pair). Clicking opens a non-modal
`role="dialog"` panel anchored under the bar: Just once / Weekly mode chips, a **plain**
mini month calendar (12-month horizon, §8.10 grid styling but *no availability states or
legend* — availability semantics belong to the apply calendar only), the
Morning/Afternoon/Evening chips + custom-time reveal (§8.2), weekday chips in weekly mode
(§8.12), and a Clear / Done footer. Esc, Done, and outside-click close it; results update
live on every change (the panel writes into the real form inputs, which stay the no-JS
fallback rendered inline). Phones (≤640px): the panel becomes a fixed bottom sheet
(max-height 85dvh, internal scroll) — the stacked filter bar would push an anchored panel
below the fold — with full-bleed width so all seven columns keep ≥44px targets.

### 8.12b Discovery search pill (web)

The home filter bar is **one segmented pill** — `Where · When · How many · Filters` — not a
panel of controls; the primary story ("a space for N people, at these times, near me") gets
the only always-visible affordances. The pill is the bar: no card wrapper around it, and its
width caps at **56rem** so segments keep balanced proportions on wide screens (Where never
stretches to the app shell). One `surfaceRaised` container, `borderStrong` outline, pill
radius, `shadow-sm`, hairline (`border`) dividers between segments; each segment is a
`label`-token micro-caption over its value. The sticky wrapper is a full-width `background`
band that is invisible at rest (paper on paper); when pinned, results scroll cleanly
*underneath* it and a hairline `border` fades in along its bottom edge — the pill never
floats free over content, and never gets a card wrapper. Segment hover/focus fills `surface`; focus rings draw inset
(`--focus-inset`) because the pill clips overflow; `:focus-within` tints the pill border
sage. The number input hides native spinners.

- **Where** — suburb text input (datalist), placeholder "Anywhere nearby".
- **When** — the §8.12a summarizing trigger, restyled as a segment ("Any time" reads as
  placeholder `textTertiary`; an active summary reads `600`-weight ink).
- **How many** — min-capacity number input, placeholder "Any size".
- **Filters** — single-line trigger (funnel icon + word + sage count badge when any facet
  is active) opening a dialog panel anchored under the bar's right edge with Activity
  and Accessibility chips (§8.2) and a Clear / Done footer. Same
  behavior contract as §8.12a: real form inputs ride the HTMX swap, Esc / Done /
  outside-click close, phones get a bottom sheet.
- "Clear all" link sits outside the pill, only when any filter is active.

Secondary facets **never** render inline when JS is available — collapsing them behind
Filters is the point. No-JS: When and Filters triggers stay hidden and every field renders
inline below the pill with a submit button (unchanged fallback). Phones: Where takes the
full first row; When · How many · Filters share the second.

### 8.13 Availability & conflict feedback

One shared verdict card, used by the apply live check, the submit hard-block re-render, and
host review badges:

- **All clear:** `success` pair banner, check icon, "All 14 dates look open."
- **Partial conflict:** `warning` pair banner, "3 of 14 dates clash", followed by an
  expandable per-date list (date + humanized reason: `outsideOpenHours` → "outside open
  hours", `blackout` → "closed that day", `booked` → "already booked").
- **Fully unavailable / hard-block 409:** `danger` pair banner, same list, plus the next
  action in words ("Pick another time — the calendar shows what's open.").

The card is advisory language ("looks open right now"), never a promise — approval and the
DB constraint decide. Debounce live checks (500ms web / mobile alike); never re-derive
availability client-side; the card always renders exactly what the server returned.

### 8.13a Schedule completeness & intent carry-through (2026-07 study fixes)

- **Send never no-ops.** An incomplete schedule (no date, no time, weekly with no end)
  blocks submit with an **inline danger message anchored by the calendar** (§8.9 error
  anatomy: danger pair + ⚠ icon, never color alone), scrolled into view. Native browser
  validation must never target a hidden input — the picker owns validation while active.
- **Search intent survives every hand-off.** Card → detail → apply carries a
  **booking-shaped slot**: an explicitly typed range wins verbatim; a band search carries
  band ∩ matched-window at the searched duration (default 120 min) — never the room's
  whole open window. The searched head-count carries too (`people=`). No time searched →
  nothing carried; the calendar starts clean.
- **Restores are visibly true.** A restored draft (or carried prefill) re-arms the picker
  UI — day windows load, the saved window re-selects, duration pills reflect the actual
  span. If the saved time no longer fits any open window, say so in the same error slot
  and clear it — never leave a "your request is still here" banner over silently missing
  state.

### 8.14 Ratings — stars, the earned average, and the rate form (2026-08-08)

Ratings are 1–5 stars with an optional note, immutable, and **double-blind**: you see the
other side's when you have rated back or when steeple's window closes. The whole component
family follows one rule before any other.

**8.14.0 Cold start renders as silence.** A null `rating` / `ratings` / `ratingSummary`
renders **nothing** — no "0", no "No ratings yet", no row of empty stars, no greyed-out
invitation. Absence of signal must never read as negative signal: a space nobody has rated
yet is not a space that was rated badly. Every surface below is absent, not empty, until
steeple sends a value. Eligibility is steeple's too (`canRate`) — no client date maths on
`rateByUtc`, no local reveal rule.

**8.14.1 The star glyph.** Text `★` (U+2605) and `☆` (U+2606), never an icon from data.
Lit is `★` in `--terracotta`; unlit is `☆` in `--line-strong`. **Shape changes as well as
colour** — a pale *filled* star reads as "already rated, greyed out", which is a different
statement and a wrong one. Hover on an interactive star:
`color-mix(in srgb, var(--terracotta) 55%, var(--line-strong))`.

**8.14.2 The star row (input).** Native radios in reading order — the input carries the
keyboard and the group semantics, the label carries the glyph, the label text is the words
("1 star" … "5 stars", visually hidden). The fill is painted by script on `change`, **not**
by a `:checked ~` sibling selector: that trick needs the row reversed in the DOM, which
makes the arrow keys run backwards. Glyph 26–27px; label padding `2px 3px`, radius 3px;
focus ring `2px solid var(--terracotta-strong)` at `outline-offset: 2px`, drawn on the
label. Nothing is pre-selected — pressing the commit with no star chosen moves focus to the
first star and says "Choose a star rating first."

**8.14.3 The star row (fact).** A rating already written is not a control: it is printed.
One line — who wrote it (13.5px `--ink-soft`), the five glyphs at 16px / `0.06em` in
`--terracotta` (`aria-hidden`, with a visually-hidden "N out of 5 stars" beside it), and the
note below in `prose prose--sm` when there is one.

**8.14.4 The rate form.** A ruled section (`border-top: 1px solid var(--rule|--line)`,
`padding-top ~15px`), never a tinted box or an alert: this is an invitation, not a task that
has gone wrong. Serif ask at 18–19px ("How was the space?" / "How was the group?"), the star
row, an optional note labelled "A few words, if you like (optional)" (≤1000), then a
**two-step commit**: a `pill` ("Rate this space" / "Rate this group") opens a confirm panel
(`--paper-deep` at 70%, radius 4px) reading "Your rating is final — steeple doesn't allow
edits." with `pill pill--primary` "Yes, send it" and a `linkish` "Not yet". Under the form,
one quiet 12.5px `--ink-faint` line saying what the other side will see and when. Each step
hands focus deliberately (open → the confirm's send; cancel → back to the opener), because
the redraw drops it otherwise. Refusals print steeple's own `detail` on the surface's
existing refusal line — **never** the "not available here yet" copy, which means a feature
that is off, not a rating that was refused.

**8.14.5 States.** Exactly one renders, keyed on `data-state`:
`open` (form, nobody rated) · `invited` (form, theirs already known) · `mine` (fact +
"…arrives when it's revealed") · `both` (two facts) · `theirs` (fact only — the window
closed and time revealed theirs while yours was never written). `invited` is currently
unreachable by design: the wire carries no "the other side has rated" hint, so the
reciprocity nudge rides the `ratingReceived` notification instead.

**8.14.6 The trust chip (host-facing).** The organizer's earned summary, worn as a `chip`
(§8.2) beside the identity chips: `★ 4.7 · 12 ratings`, mark in `--terracotta`, the rest in
the chip's own ink. A second chip — `3 no-shows this year`, `--terracotta-deep` on
`--terracotta-tint` — appears **only** when `noShowCount > 0` **and** the summary exists at
all. Stated, not alarmed: it is a fact a host weighs, not a verdict.

**8.14.7 Discovery.** Search cards fold the average into the existing meta line —
`Seats 40 · ★ 4.6 (12)` — and into the row's `aria-label`, so the accessible row and the
visible one agree; no sixth layout node. The room sheet prints `★ 4.6 · 12 ratings` in
`.headline` beside price and capacity, 13px `--ink-soft` with the mark in `--terracotta`,
the visible text `aria-hidden` behind one spoken sentence ("Rated 4.6 out of 5 from 12
ratings"). Map pins carry nothing.

**8.14.8 Row nudges.** A finished booking still owed a rating keeps its inbox bucket, its
tone and its seal — nothing moves, nothing reddens, nothing says "expired" when the window
closes (it simply stops asking). The only difference is that the note becomes a question
("Finished — how was the space?" / "How was the group? You can rate them.") set one step
darker (`--ink`), and the row carries `data-nudge="rate"`. Never `--terracotta-deep`, which
on these rows means overdue.

**8.14.9 Namespacing.** Web v2 loads `main → map → panels → guest → host`, so the two rating
surfaces cannot share class names: guest-side is `.rate__*` (guest.css), host-side is
`.ratemark__*` (host.css). Shared primitives (`.chip`, `.pill`, `.prose`, `.eyebrow`) are
borrowed, never redefined.

**8.14.10 Public reviews.** Room sheets place a ruled `section.block` below house rules.
Each review uses the fact stars (§8.14.3), reviewer name, a date and the comment in small
prose. The section is absent when no comments are returned. “More reviews” is an explicit
button, with loading feedback and retry that preserves existing rows. Comment counts are
separate from the headline's rating count. Pagination preserves the sheet's scroll position
and hands focus to the newly loaded content when its button is removed.

**8.14.11 No-show marking.** A past occurrence's attendance action is a quiet text button.
Its second step names the other party and date/time, explains finality and trust history,
and offers a primary confirmation plus “Not now”. It borrows the letters' existing ruled
sections and confirmation treatment, without alert colouring. Cancelling restores focus;
success replaces the action with a readable fact identifying which side recorded the mark.

## 9. Accessibility contract (hard rules, all surfaces)

1. WCAG 2.2 AA minimum; text pairs only from §2.4 or newly validated.
2. Touch targets ≥44×44 logical px (48 standard); web interactive elements equivalent.
3. Full dynamic-type support to 2.0 scale — layouts reflow, never clip (no fixed-height
   text containers; `prototypeItem` sized at current text scale).
4. Every interactive element has a semantic label; map pins expose room+venue+price;
   decorative images are marked decorative, listing photos get meaningful alt/labels.
5. Color never carries meaning alone (status chips have labels, errors have icons).
6. Focus visible everywhere (web `--focus` ring; Flutter default focus highlights on
   keyboard/switch access).
7. Reduced motion honored (§7); no autoplaying motion.
8. Screen-reader pass (VoiceOver + TalkBack) on the browse→apply path before each release.

## 10. Voice & microcopy

- **US English** in all user-facing copy (the beachhead is Virginia): "neighborly",
  "center". Sentence case everywhere — headings, buttons, tabs. No exclamation marks.
- Warm, plain, concrete. Say "space" or "hall", not "listing"/"inventory"/"asset". Name
  the church: "Ask St. Andrew's", not "Contact host".
- Keep the hosting hierarchy explicit: Place describes the venue (the building or
  location); Describe and later steps describe a space within that named venue.
- Buttons are verb phrases: "Ask to book", "Send answer", "Cancel booking".
- Trust copy is precise and modest (§1.5). The apply gate explains *why*:
  "Sign in so St. Andrew's knows who's asking."
- Errors: what happened + what to do, no codes: "Couldn't send your application. Check
  your connection and try again."
- Dates/times shown in the **venue's timezone** with explicit day names ("Tuesdays
  9:00–11:30 AM"); relative stamps for inbox ("2h ago"), absolute on detail.

## 11. Implementation contract

**Flutter** (`/mobile/lib/app/theme/`):
- `tokens.dart` — every §2–§7 value as `static const` (the only file with raw hex).
- `steeple_colors.dart` — `ThemeExtension<SteepleColors>` exposing §2.2/§2.3 semantic
  roles; light + dark instances. Components read `context.steepleColors.x`, never
  `Colors.*`, never a primitive directly.
- `typography.dart` — §3 scale onto `TextTheme` slots; Lora loaded via `fontFamily` for
  serif slots only.
- `theme.dart` — assembles `ThemeData` (light/dark), component themes (buttons, chips,
  inputs, sheets) so defaults are on-system without per-widget styling.
- Lint/review rule: **no raw `Color(0x…)`, no `Colors.*`, no `TextStyle(fontSize:…)`
  outside `app/theme/`.** Shared widgets in `core/widgets/` implement §8.

**Web:** `Steeple.Web.v2`'s `src/styles/main.css` `:root` vars are its token binding; new CSS
must use vars, never raw hex. The job board (`Steeple.Jobs.Web`) binds the §3 type scale
(`--text-*` with `--lead-*`) and the §4 spacing scale (`--space-*`) in `src/styles/tokens.css`;
`tools/tokens-check.mjs`, part of its `npm run lint`, fails any raw font size, line height,
padding, margin or gap that has no comment on the line above. Web has no dark theme yet — when
it lands it reuses this doc's dark column.

## 12. Decision log

| Date | Decision | Rationale |
|---|---|---|
| 2026-07-04 | Canonicalized the as-built web palette/type/shape as the cross-surface system | Web slice already embodies the PRD's community-first brand; mobile must match it, not fork it |
| 2026-07-04 | Added `terracotta-strong #B0552F` for filled-button fills | White-on-`#C0623F` fails AA for standard button labels (≈4.2:1) |
| 2026-07-04 | Mobile brand serif = bundled Lora; body = platform sans | Iowan Old Style isn't on Android; one bundled variable font fits the size budget |
| 2026-07-04 | `danger` split from terracotta | Terracotta is the action color; destructive/error must not look like the primary CTA |
| 2026-07-04 | US English for product copy | Beachhead is NoVA; brand defaults previously mixed AU spelling |
| 2026-12-10 | Job board bound to the §3 and §4 scales, with a serif `titleLgSerif` step (18/24) and the serif used only at 28, 22 and 18 | The owner found its sizes and padding off; fluid and one-off values gave each screen its own scale. Rows are 12 above and below, the header 60 (a 44 control, 8 above and below), fields 48 |
| 2026-12-11 | Job board: one frame for every screen. Text stands on the gutter across and down (24 desktop, 16 phone); a back or close link, or any text button leading a line, reaches past it by its own 12 px padding so its words are on it; a text button inside a line of words takes `margin-block: -12px` | Each screen had placed its back link and title on its own (back links at 60 to 89 px, panes 24 px apart across); words, not button boxes, are what the eye lines up |
| 2026-12-13 | Jobs.Web uses the role, section and reading sizes in §3. Keep field text at 16 and controls at least 44 tall on phones. | A shorter heading and 8px fact padding leave room for more of the job description above Apply. |
