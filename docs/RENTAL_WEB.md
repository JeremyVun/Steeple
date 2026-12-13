# Rental web redesign

## Jeremy’s brief, 13 December 2026

> ok, next, our annoying product owner has decided to pivot back to the rental idea from before the job board. I'm certain she's going to probably want to pivot back to this job board eventually, so we need to keep this in play, save it somewhere, maybe as a branch or something, and then pivot main branch back to rentals. I think we have most of the plumbing already, and the two user roles are basically similar. hosts vs guests. How well do you understand the original use case? Do you feel confident in doing this pivot?

> Yeah, but what I think we should, we need to do is have the original rental app, migrated to the new style and feel and polish and level of quality that we've done with the job board.

> Yeah, I don't want the animated introduction anymore. Let's keep it. simple. Just like the job board currently does. At the end of the day, though, like, what's really important is that um, You drive a bunch of experiments using, for example, GPT 6.one soul. So role play as a user, and then let's he'll climb the app, essentially. Um, take the elements that worked from the previous app and the elements that worked. For the job board app. And create a really, really good rental app.

> Every affordance needs to be justified. Like, I'm not sure if browser spaces make sense. Um, and Like really take a fine toothed curb through all of the spacing, And the padding and the margins and the font sizes.
>
> It's also really important, obviously, that The host and guest flows work into when, Um, and all the functionality just, it works. I don't want to go and test something later on and it breaks on like the 1st screen or something.

## Direction

Start with the question an organizer needs answered. Can the group meet nearby, on the
days it needs, at a price it can afford? Preserve real photos, the map, weekly schedules,
accessibility filters, saved quotes, instant booking and host review. Give the venue
manager a clear path from an address and a room to a listing they can manage.

1. Preserve the board on GitHub. Keep its data and the current shared services intact.
2. Try both journeys as new visitors on a disposable local stack.
3. Bring the job board’s illustrated search, layout and forms into rentals. Carry the
   guest’s choices through to booking. Remove the animated introduction.
4. Repeat the tasks, inspect small screens, and run the booking and publishing checks.
   Record simulated observations separately from customer research.

## What changed after testing

Four simulated sessions with GPT-6.1 Sol used a disposable local environment. These
observations come from role-play. We have no customer interviews or conversion data.

| Task | First run | Change and repeat run |
| --- | --- | --- |
| Find a Tuesday morning playgroup room in Vienna for 18 | Found the $15 room, then had to repeat the search details at booking. The announcer said the filters were cleared. | Kept weekday, group size and compatible activity. The repeat guest chose 10–11 am and saw $60 for four Tuesdays. The payment step left the moment of submission unclear, so saving a test card now returns to review. |
| List a hall for 45 people at $35 an hour and approve requests manually | Typing over the initial capacity produced 4045. A missing photo hid the approval choice. Setting five days took five gestures. | Start with an empty capacity, flag the photo requirement on Describe and put approval beside hours. The repeat host set 45, used the weekday preset and saw manual approval on review. The missing image correctly prevented publication. |

Home has one guest action. An unfiltered search opens all spaces. Sign-in gives
returning users access to their inbox, and hosting starts from the header. Filters
are shared with results. Phone panels have a Done button because they can cover the
search button. The host layout switch appears only with multiple active requests.

The signed-in host's opening click once closed the desk immediately. The old test
skipped the button. Both the publishing and booking checks now use the public entry.
A fresh page using the host’s session also reopens a private draft with its room,
capacity and price. Unsaved edits within a step can still be lost on reload.

## Local verification

Use the [web harness guide](../src/Steeple.Web.v2/tools/HARNESS.md) and a disposable,
migrated database. Run the map suite first because it expects the original inventory.
Run the live suites in sequence to stay within the local API's rate limits.

- The host publishing suite verifies venue creation, photo handling, private drafts,
  weekday hours, closures, approval settings, moderation, extra rooms and editing.
  A separate mobile run entered through sign-in, accepted the agreements and pasted
  `25 W Market St, Leesburg, VA 20176`. The local API returned the correct street,
  town and ZIP. The development geocoder provides synthetic coordinates.
- `npm run test:rentals` creates separate host and guest accounts and published fixtures.
  It checks four weekly sessions from mobile search through desktop host approval
  and a one-time instant booking from a listing link. Both verify guest-visible
  dates after reload against the API. Fixture setup simulates moderation with SQL.
- The browser tests also cover search, history, sign-in gates, payment review,
  accessibility and a local production build with an unavailable or empty catalog.
  A delayed interface test clicked both home links before the UI loaded.

The live site remains on the job board. Follow the [release checks](runbooks/mvp-release.md)
before a rental pilot. Development sign-in, geocoding and payment fixtures cannot
verify delivery of real email, production identity providers, address accuracy or charges.
