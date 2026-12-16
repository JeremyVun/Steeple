# Rental web redesign

## Jeremy’s brief, 13 December 2026

> ok, next, our annoying product owner has decided to pivot back to the rental idea from before the job board. I'm certain she's going to probably want to pivot back to this job board eventually, so we need to keep this in play, save it somewhere, maybe as a branch or something, and then pivot main branch back to rentals. I think we have most of the plumbing already, and the two user roles are basically similar. hosts vs guests. How well do you understand the original use case? Do you feel confident in doing this pivot?

> Yeah, but what I think we should, we need to do is have the original rental app, migrated to the new style and feel and polish and level of quality that we've done with the job board.

> Yeah, I don't want the animated introduction anymore. Let's keep it. simple. Just like the job board currently does. At the end of the day, though, like, what's really important is that um, You drive a bunch of experiments using, for example, GPT 6.one soul. So role play as a user, and then let's he'll climb the app, essentially. Um, take the elements that worked from the previous app and the elements that worked. For the job board app. And create a really, really good rental app.

> Every affordance needs to be justified. Like, I'm not sure if browser spaces make sense. Um, and Like really take a fine toothed curb through all of the spacing, And the padding and the margins and the font sizes.
>
> It's also really important, obviously, that The host and guest flows work into when, Um, and all the functionality just, it works. I don't want to go and test something later on and it breaks on like the 1st screen or something.

> What do they think about the experience though? Could it be streamlined? Did they find, or did you find anything that was? Unnecessary friction? Are we presenting too much information to the user at any point in the screen? Are we doing progressive disclosure correctly? Are the notifications and whatever features that we have? Are they all working properly? Because this is supposed to be a consumer application in production. We want it to be the best experience, we can.

> It's also important that every affordance is justified. And we don't, We don't overload the user with text. That is the cardinal sin. We don't duplicate functionality on the screen. We don't duplicate text. We try to keep it simple, intuitive for a human user. Using simple language that they can understand. Common language and common terminology. Not new terminology that we're making up. The flow should be intuitive to go backwards and forwards, and we should really be aligning with the Nelson group, useability principles at every point, wherever we possibly can.

> it's broken from the very first click... I click "where", i select a seeded entry (which shouldn't be seeded to begin with), and then it doesn't even get selected.
>
> I click "when" and there's no calendar widget.
>
> I click how many and i have a bunch of pill buttons instead of a simple editable stepper.
>
> I know you can do better.

> some general guidelines, because i know a lot of bad patterns were added to the app before you took over - if we find that we need to had helper sub text, then it's better to evaluate whether we need it and then fix the underlying problem so we can remove the need for the helper sub text. Don't over use pill buttons, use standard affordances and widgets, don't reinvent the wheel. Spacing and visual heirarchy is really important as humans don't read things the way that llm agents do - we scan pages visually to understand what's going on.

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

Guest map pins come from the public catalog. A host’s private drafts stay in Hosting.

Home has one guest action. An unfiltered search opens all spaces. Sign-in gives
returning users access to their inbox, and hosting starts from the header. Filters
are shared with results. Phone panels have a Done button because they can cover the
search button. Hosts see a single list of requests, with the pending count on the tab.

In Hosting → Spaces, a host can withdraw a listing in review or unlist a published
room. Confirming returns the room to Draft or Unlisted respectively. The dashboard
keeps its previous state if the service refuses, including for upcoming bookings.
Edit listing → Publish lets a host put an unlisted room back on the map.

The signed-in host's opening click once closed the desk immediately. The old test
skipped the button. Both the publishing and booking checks now use the public entry.
A fresh page using the host’s session also reopens a private draft with its room,
capacity and price. Unsaved edits within a step can still be lost on reload.

## Usability review

Use the [Nielsen Norman Group heuristics](https://media.nngroup.com/media/articles/attachments/Heuristic_Summary1_A4_compressed.pdf)
to review the decisions in each journey. Start with what people can see, then check how
they undo a choice, recover from failure and know what the other person has received.

- Host sign-in has one prompt. Choose approval once, alongside availability, and verify
  the choice at review. Price, dates, payment method and commitment stay visible before
  a guest sends a request. The calendar and full list of recurring dates open on demand.
- Match request and confirmation updates to their booking rows. Keep plans in Details,
  group repeated messages, show unread totals once and suppress empty counts. A notice about
  a pending request contributes one to the badge. Respect Back and Forward with drafts.
- Guests can keep or cancel a booking. Explain the 48-hour window before confirmation,
  retain nearer dates and show the result on both sides. A failed payment can cancel a
  single session while the rest of a series stands.
- The review and local browser checks are engineering evidence. The earlier role-play
  runs were simulations. Observe a real host and organizer before general release.

## Search from the first click

Start each guest check on the home page. Enter a town, pick a date and time, set
the number of people, search, then go back. Check both a typed town with no
suggestions and a click or tap on a matching town. The previous smoke check
started at group size and missed a location option that cleared the field.

`npm run test:search` exercises this sequence on phone and desktop layouts. Local
tests supply a town list and an empty catalog. Set `STEEPLE_WEB` to the deployed
origin to run against live responses without inserting test listings.

## Reviewing a screen

Start by scanning just the headings, values and actions. Can a guest see when the room is
available and what it costs? Can a host tell which spaces a booking rule affects? If a
sentence has to explain a control, try a clearer label, grouping or a familiar widget first.
Keep information that affects a decision, such as the venue time zone or a change in price.

Check the first and last choices in each group with touch and keyboard. Verify that opening
a group reveals its options and that actions stay clear of scrolling content.

Room amenities and activities are plain lists. Reserve button styling for actions.
A host sees the space, requested time and availability once. Conflicts stay visible
when the weekly calendar is closed. Opening an offer or decline moves focus into
the form and hides competing decisions. Cancel and Escape return to the same action.

## Interaction review

> It's stuff like this all over the app i need you to pay attention to, take notice of, and fix if it's broken. No sloppy UI/UX is allowed on this app, anything sloppy that isn't easy to use will cause a user to instantly quit.

The aim is to finish a booking or listing without having to learn how the interface works.
On phone and desktop, test the way back and one correction at each step.

- As a guest, filter, open a space, compare another and return to the same search.
  Change the date and time, request a weekly booking and reopen the reply from the inbox.
- As a host, choose an address, describe the room, change a split shift and review the
  listing. Follow each missing item back to its field. Check that clearing an offer's
  time prevents sending it and that the guest receives the correct decision.

These are browser scenarios with test accounts. They do not measure how real renters
or hosts perform without guidance.

## Local verification

- `node tools/review-visual-fixes.mjs` exercises the host dashboard, requests, offers,
  recovery from a failed decline, split hours and listing review with browser fixtures
  at 320, 390 and 1440 pixels wide.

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
  dates after reload against the API. Test with a mock card and repeat with
  `STEEPLE_TEST_OFFLINE=1` and server payments disabled. Check that an open
  draft clears on sign-out and survives ordinary Back and Forward navigation. Fixture setup simulates moderation with SQL.
- The browser tests also cover search, history, sign-in gates, payment review,
  accessibility and a local production build with an unavailable or empty catalog.
  A delayed interface test clicked both home links before the UI loaded.

Run `node tools/booking-notification-test.mjs` with `STEEPLE_TEST_MAILBOX=1` against
a disposable stack with a development mailbox and a web base URL matching the browser.
Verify the live home badge, booking conversation, cancellation and the emailed link.
Leave the host's booking open while the guest cancels. The status must update and
both cancellation actions must disappear, even with the confirmation open. A booking
notification can identify the booking without naming the original request.
After cancellation, unlist as the host and verify the public API returns 404.
The inbox, lifecycle and recovery suites cover switching users, read receipts, retry,
tab visibility, API restarts and database listener interruptions.

[Rentals went live on 13 December](runbooks/mvp-release.md#rental-switch-on-main-13-december-2026).
The pilot uses payment arranged directly with venues. Google sign-in worked in production
Chrome on 16 December. Production email delivery and Apple sign-in still need verification.

## Inbox and booking conversations

> Yeah, I understand that there's an email inbox feature, um, I think that there's probably a lot there that can be improved. So make sure that the flows are intuitive in terms of the navigation, back and forth, and it really needs to be on point, simple. Easy use for a human. The UI shouldn't be jumping all over the place. Things should make sense in sequence. And where we can simplify things. So that what people expect. To happen when they click on something is what actually happens and that the users can do what they need to do and want to do. That's really important, you know, like the user stories here are super important. Especially at the high level, if we can have some high level user stories for guests and hosts, and make sure that they're all, Satisfied through a very simple UX, that is not overcomplicated, does not, give them a whole bunch of text. And realise heavily on the UI, the move design, dual hierarchy, and navigation as a disclosure, all these good UX principles. I think then we will be in a good place.

The first screen should answer “What changed?” Opening a row should answer “What can I do now?”
Review each story on a phone and desktop. Start with the normal path, repeat with an interruption,
then use Back and Forward. Check where focus lands, what stays visible and what the server saved.

| As a… | I want to… | Done when… | Browser check |
| --- | --- | --- | --- |
| Guest | Book a space for one visit or every week | I can see the total before sending and the same dates after reloading | rental-journey |
| Host | Review the group, price and schedule before deciding | I can approve once, see the booked dates and return when ready | rental-journey, booked-letter |
| Guest or host | See what needs attention | A new request or confirmation appears once, read status survives reload and earlier updates are available | inbox-messages, booking-notification |
| Guest or host | Reply while checking the dates | I can switch views, type once and send one message without changing a confirmed booking | booked-letter |
| Guest or host | Resume after an interruption | Back returns to the originating list. Forward restores the conversation. An incoming reply preserves a draft and my reading position | letter-scroll, booked-letter |
| Guest | Change my mind about cancelling | I can keep the booking or confirm cancellation and see the result | booking-notification |
| Host | Follow a cancellation from email or the inbox | Both routes show the same cancelled booking for the correct group | booking-notification |
| Host | Cancel a booking when the space becomes unavailable | I see the consequences, can add a note and confirm, and the remaining dates are released | booked-letter |

These are automated stories using disposable accounts, a development mailbox and simulated payments.
They do not measure how quickly a first-time human discovers a control. In a moderated session,
ask someone to answer a timing question, check the price mid-reply and return to the original list.
Watch whether they recognise the two views, expect Back to keep their draft and can tell when a message arrived.
