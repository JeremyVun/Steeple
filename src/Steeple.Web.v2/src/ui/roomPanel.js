// Room sheet — the listing itself, set like a page from a catalogue.
// Every field comes from the data: nothing summarised away, nothing added.
//
// What arrives late is whatever the search answer could not carry. A summary
// names the space, prices it, sizes it and lists what it has; the listing adds
// the photograph, the description and the house rules. The head is on the page
// in the same frame as the press that opened it, and the rest fills in behind.
// A room with no photograph gets its own lettered plate rather than a hole in
// the page, and a paragraph that has not arrived is absent rather than empty.

import { leaveSpace, roomFromVenue, setView } from '../core/bus.js';
import { getListing, getVenueReviews } from '../data/catalog.js';
import { priceParts, seatsText } from './copy.js';
import { chipList, el, replaceChildren } from './dom.js';
import { createBanner } from './map/banner.js';
import { createPutDown, sheetScroller } from './rail.js';
import {
  appendReviewPage,
  emptyReviewFeed,
  hasMoreReviews,
  reviewSection,
} from './roomReviews.js';

/** The fields a source actually answered for — the rest are somebody else's. */
const said = (values) =>
  Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null && v !== undefined));

/** What everyone who has been here says, in one line beside the price. */
function ratingLine(room) {
  const rating = room.rating ?? null;
  if (!rating) return null;
  const count = `${rating.count} ${rating.count === 1 ? 'rating' : 'ratings'}`;
  const average = rating.averageStars.toFixed(1);
  return el('p', { class: 'headline__rating' }, [
    // Printed once and read once: the glyph is decoration over the sentence
    // below it, not a word anybody wants spelled out.
    el('span', { 'aria-hidden': 'true' }, [
      el('span', { class: 'headline__star', text: '★' }),
      ` ${average} · ${count}`,
    ]),
    el('span', { class: 'visually-hidden', text: `Rated ${average} out of 5 from ${count}` }),
  ]);
}

export function createRoomPanel({ onRequest }) {
  const hero = createBanner('dm-banner dm-banner--hero');
  const head = el('header', { class: 'sheet__head' });
  let showing = 0;
  let currentVenue = null;
  let currentRoom = null;
  let reviewVenueId = null;
  let reviewFeed = emptyReviewFeed();
  let reviewLoading = false;
  let reviewFailed = false;
  let reviewController = null;
  const body = el('div', {
    class: 'sheet__body',
    role: 'region',
    tabindex: '0',
    'aria-label': 'Space details',
  });
  const cta = el(
    'button',
    { type: 'button', class: 'pill pill--primary pill--wide', onclick: () => onRequest() },
    'Request this space'
  );
  const foot = el('footer', { class: 'sheet__foot' }, [cta]);

  const element = el('article', { class: 'sheet sheet--room' }, [head, body, foot]);

  body.addEventListener('keydown', (event) => {
    if (event.target !== body || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.shiftKey && event.key !== ' ') return;
    const scroller = sheetScroller(element, body);
    const maximum = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const page = Math.max(40, Math.round(scroller.clientHeight * 0.9));
    let next = scroller.scrollTop;

    if (event.key === 'ArrowDown') next += 40;
    else if (event.key === 'ArrowUp') next -= 40;
    else if (event.key === 'PageDown' || (event.key === ' ' && !event.shiftKey)) next += page;
    else if (event.key === 'PageUp' || (event.key === ' ' && event.shiftKey)) next -= page;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = maximum;
    else return;

    next = Math.max(0, Math.min(maximum, next));
    if (next === scroller.scrollTop) return;
    // Chrome does not consistently apply native key scrolling inside this transformed flex sheet.
    event.preventDefault();
    scroller.scrollTop = next;
  });

  const { handle } = createPutDown({ element, onBack: leaveSpace, spoken: 'results' });
  element.prepend(handle);

  const paintCurrent = () => {
    if (currentVenue && currentRoom) paint(currentVenue, currentRoom);
  };

  async function loadReviewPage(token, venueId) {
    if (reviewLoading || token !== showing || venueId !== reviewVenueId) return;
    reviewLoading = true;
    reviewFailed = false;
    if (reviewFeed.items.length > 0) paintCurrent();

    const controller = new AbortController();
    reviewController = controller;
    try {
      const page = await getVenueReviews(venueId, {
        page: reviewFeed.nextPage,
        pageSize: reviewFeed.pageSize,
        signal: controller.signal,
      });
      if (token !== showing || venueId !== reviewVenueId || controller.signal.aborted) return;
      reviewFeed = appendReviewPage(reviewFeed, page ?? {});
    } catch (error) {
      if (token !== showing || venueId !== reviewVenueId || error?.aborted) return;
      reviewFailed = reviewFeed.items.length > 0;
    } finally {
      if (token === showing && venueId === reviewVenueId && !controller.signal.aborted) {
        reviewLoading = false;
        reviewController = null;
        if (reviewFeed.items.length > 0) paintCurrent();
      }
    }
  }

  function startReviews(token, venueId) {
    if (!venueId || reviewVenueId) return;
    reviewVenueId = venueId;
    void loadReviewPage(token, venueId);
  }

  function show(venue, room) {
    reviewController?.abort();
    reviewController = null;
    reviewVenueId = null;
    reviewFeed = emptyReviewFeed();
    reviewLoading = false;
    reviewFailed = false;
    currentVenue = venue;
    currentRoom = room;
    handle.setAttribute('aria-label', roomFromVenue(venue.id) ? `Back to ${venue.shortName}` : 'Back to results');
    const token = (showing += 1);
    hero.show({ url: room.primaryPhotoUrl ?? null, name: room.name });
    paint(venue, room);
    startReviews(token, venue.venueId ?? room.venueId);

    // The listing is the whole of the space, and the search summary that opened
    // this sheet is a part of it. A refused read leaves the part standing —
    // better a page with no photograph on it than somebody else's.
    getListing(venue.id, room.id)
      .catch(() => null)
      .then((listing) => {
        if (token !== showing || !listing) return;
        hero.show({ url: listing.primaryPhotoUrl ?? null, name: room.name });
        // The listing fills the gaps and settles nothing that was already
        // known: a host's own unpublished edit is what this browser is holding
        // about the space, and steeple has not been told about it yet.
        currentRoom = { ...listing, ...said(room), id: room.id };
        paint(venue, currentRoom);
        startReviews(token, listing.venueId ?? listing.venue?.venueId);
      });
  }

  function paint(venue, room) {
    cta.textContent = room.bookingMode === 'instant' ? 'Book this space' : 'Request this space';
    const { amount, unit, free } = priceParts(room);
    const scroller = sheetScroller(element, body);
    const held = scroller.scrollTop;
    body.setAttribute('aria-label', `Details for ${room.name}`);
    const reviewFocus =
      body.contains(document.activeElement) &&
      document.activeElement?.hasAttribute?.('data-review-action');

    const fromVenue = roomFromVenue(venue.id);
    const venueName = [venue.shortName, venue.suburb].filter(Boolean).join(' · ');
    replaceChildren(head, [
      hero.element,
      el('div', { class: 'sheet__links' }, [
        el('button', { type: 'button', class: 'linkish sheet__up', onclick: leaveSpace },
          fromVenue ? `← ${venueName}` : '← Results'),
        !fromVenue && el('button', {
          type: 'button', class: 'linkish sheet__venue', text: venueName,
          onclick: () => setView('venue', { venueId: venue.id }),
        }),
      ]),
      el('h1', { class: 'sheet__title', text: room.name }),
      el('div', { class: 'headline' }, [
        el('p', { class: `price${free ? ' price--free' : ''}` }, [
          el('span', { class: 'price__amount', text: amount }),
          unit && el('span', { class: 'price__unit', text: unit }),
        ]),
        el('p', { class: 'headline__capacity', text: seatsText(room) }),
        // Steeple sends no rating at all until a space has a revealed one, and
        // nothing is what an unrated space says here: no "0", no empty stars,
        // no "not rated yet". Absence of signal is not negative signal (D4).
        ratingLine(room),
      ]),
    ]);

    const access = room.accessibility ?? [];
    const amenities = room.amenities ?? [];
    const activities = room.activities ?? [];

    replaceChildren(body, [
      room.description && el('p', { class: 'prose', text: room.description }),

      access.length > 0 &&
        el('section', { class: 'block block--access' }, [
          el('h2', { class: 'eyebrow', text: 'Accessibility' }),
          el(
            'ul',
            { class: 'ticks' },
            access.map((feature) =>
              el('li', { class: 'ticks__item' }, [
                el('span', { class: 'ticks__mark', 'aria-hidden': 'true' }),
                feature,
              ])
            )
          ),
        ]),

      amenities.length > 0 &&
        el('section', { class: 'block' }, [
          el('h2', { class: 'eyebrow', text: 'Amenities' }),
          chipList(amenities),
        ]),

      activities.length > 0 &&
        el('section', { class: 'block' }, [
          el('h2', { class: 'eyebrow', text: 'Welcomes' }),
          chipList(activities, 'chip chip--activity'),
        ]),

      room.houseRules &&
        el('section', { class: 'block block--rules' }, [
          el('h2', { class: 'eyebrow', text: 'House rules' }),
          el('p', { class: 'prose prose--sm', text: room.houseRules }),
        ]),

      reviewSection(reviewFeed, {
        failed: reviewFailed,
        loading: reviewLoading,
        more: hasMoreReviews(reviewFeed),
        onMore: () => void loadReviewPage(showing, reviewVenueId),
      }),
    ]);

    scroller.scrollTop = held;
    if (reviewFocus) {
      const target =
        body.querySelector('[data-review-action]') ?? body.querySelector('[data-review-end]');
      target?.focus({ preventScroll: true });
      scroller.scrollTop = held;
    }
  }

  let wasOpen = false;

  return {
    element,
    show,
    focusCta: () => cta.focus(),
    /**
     * `behind` is the sheet held open under the booking overlay: on the page,
     * under the veil, and out of reach of pointer, keyboard and screen reader
     * until the overlay is put down (CONTRACT5 §1.1).
     */
    setOpen(open, behind = false) {
      element.classList.toggle('is-open', open);
      element.classList.toggle('is-behind', open && behind);
      element.toggleAttribute('inert', !open || behind);
      element.setAttribute('aria-hidden', open && !behind ? 'false' : 'true');
      // Only a sheet that was shut comes back at the top. Coming out from under
      // the booking overlay is not opening — it is finding the page as you left
      // it, scroll and all.
      if (open && !wasOpen) element.scrollTop = body.scrollTop = 0;
      wasOpen = open;
    },
  };
}
