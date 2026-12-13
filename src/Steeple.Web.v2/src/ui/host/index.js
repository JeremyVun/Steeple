// HOSTING — the church's side of a request (CONTRACT2 §5).
//
//   createHostFlows({ announce, porch }) -> { element }
//
// Self-managing: it owns the quiet mode switch on the porch, the 'desk' view,
// the host lens on 'letter', and the listing flow that puts a church on the
// map and takes the scaffolding off a room. All truth lives in data/store.js.
//
// Rendering language is a flag: ?desk=board (default) sets each
// waiting request as a card on a board; ?desk=ledger sets the same requests as
// day-book lines with the schedule ribbon drawn small beside each one. Same
// truth, same interactions, different instrument.

import { backTo, pathFor } from '../../core/router.js';
import { bus, setDesk, setMode, setView, state } from '../../core/bus.js';
import {
  managedVenues,
  refreshManaged,
  refreshManagedBookings,
  refreshRoomHours,
  venuePayments,
} from '../../data/correspondence.js';
import { isEnabled } from '../../data/flags.js';
import * as session from '../../data/session.js';
import { FEATURE_FLAG_KEYS } from '../../data/wireTokens.js';
import { clearPaymentReturn, readPaymentReturn } from '../../core/router.js';
import {
  currentOrganizerId,
  getApplication,
  hostVenueId,
  mirrorManagedVenues,
  placedVenues,
} from '../../data/store.js';
import { el } from '../dom.js';
import { createDesk } from './desk.js';
import { createLetterPage } from './letter.js';
import { createListingFlow } from './listing.js';
import { createPayoutScreen } from './payouts.js';
import { deskVenues, roomsOf, venueOf } from './model.js';

const HOST_VIEWS = new Set(['desk', 'letter']);

// Clicking away from the desk puts it down, the way a page is set aside. These
// are the things a click can land on that are not "away": the sheet itself, the
// top line and the porch — which are how you leave on purpose — and anything
// modal, which has its own way out and must be answered first.
const NOT_AWAY =
  '.desk, .letterpage, .listing, .listing__layer, .nav, .porch, [role="dialog"], .modal__layer';

function setOpen(node, open) {
  node.classList.toggle('is-open', open);
  node.toggleAttribute('inert', !open);
  node.setAttribute('aria-hidden', open ? 'false' : 'true');
}

export function createHostFlows({ announce, porch, askToSignIn } = {}) {
  let paymentMode = 'off';
  const desk = createDesk({
    announce,
    variant: state.desk,
    onOpenLetter: (application) =>
      setView('letter', {
        applicationId: application.id,
        venueId: application.venueId,
        roomId: application.roomId,
      }),
    onListing: (options) => openListing(options),
    onVariant: setDesk,
    onVenue: (venueId, { reread = false } = {}) => {
      // A venue that has just changed how it takes bookings is a venue steeple
      // now says something different about: ask it again rather than redraw
      // this browser's memory of the old answer.
      if (reread) {
        readDesk({ again: true }).then(() => desk.render());
        return;
      }
      desk.setPayouts(null);
      setView('desk', { venueId });
      readPayouts(venueId).then(() => desk.render());
    },
    onSetUpPayouts: (id) => {
      const venue = venueOf(id, placedVenues());
      if (!venue?.remoteId) return;
      payoutScreen.open({ id: venue.remoteId, name: venue.name, paymentMode });
    },
  });

  const payoutScreen = createPayoutScreen({
    announce,
    onDone: (payments) => {
      desk.setPayouts(payments);
      desk.render();
    },
  });

  const paymentFlags = Promise.all([
    isEnabled(FEATURE_FLAG_KEYS.paymentsOnboarding),
    isEnabled(FEATURE_FLAG_KEYS.paymentsEnabled),
  ]).then(([onboarding, legacy]) => {
    paymentMode = onboarding ? 'onboarding' : legacy ? 'legacy' : 'off';
    desk.setPaymentMode(paymentMode);
    desk.render();
    return paymentMode;
  });

  // Where this letter was opened from, so the way out goes back there. The same
  // letter is reached from two surfaces now — the desk's requests and the
  // inbox's hosting rows — and both are somewhere a person was standing.
  let letterOrigin = 'desk';

  function leaveLetter() {
    const target = letterOrigin === 'journal'
      ? { view: 'journal' }
      : { view: 'desk', venueId: state.venueId ?? deskVenue() };
    if (!backTo(target)) setView(target.view, target, { history: 'replace' });
  }

  bus.on('inbox:back', () => {
    if (state.view === 'letter' && state.mode === 'host') leaveLetter();
  });

  const letterPage = createLetterPage({
    announce,
    origin: () => letterOrigin,
    onLeave: leaveLetter,
    // The space card names a space; pressing it opens that space where a host
    // keeps one, which is the listing rail the desk opens too.
    onListing: (options) => openListing(options),
  });

  const listing = createListingFlow({
    announce,
    // The flow's own sign-in: a session that dies mid-draft is answered by the
    // one panel there is, opened over the sheet, and nothing written is lost.
    askToSignIn,
    onChanged: () => desk.render(),
    onClose: () => {
      // A close with no venue behind it is leaving hosting, not arriving at a
      // desk — there is no desk to come back to, only the village.
      setOpen(desk.element, state.view === 'desk' && state.mode === 'host' && Boolean(deskVenue()));
      setOpen(letterPage.element, state.view === 'letter' && state.mode === 'host');
      // A host who has just listed a venue is keeping that venue's door now,
      // so the desk they come back to is its own — and steeple is asked again,
      // because a venue that did not exist a minute ago is one of theirs now.
      readDesk({ again: true }).then(() => {
        const listed = deskVenue();
        if (!listed) {
          if (state.mode === 'host') setView('village', {}, { history: 'replace' });
          return;
        }
        if (state.view === 'desk' && listed !== state.venueId) {
          setView('desk', { venueId: listed }, { history: 'replace' });
        }
        desk.render();
      });
      switchButton.focus?.();
    },
  });

  const element = el('div', { class: 'hostdesk', dataset: { desk: state.desk } }, [
    desk.element,
    letterPage.element,
    listing.element,
    payoutScreen.element,
  ]);

  // ── whose doors these are ─────────────────────────────────────────────────
  //
  // A desk exists because steeple says this person manages a venue, and for no
  // other reason (v2_migration D4). `GET /manage/venues` is asked once per
  // session and again whenever the person changes; the requests waiting at
  // those venues are `GET /manage/applications`, scoped to them.

  let reading = null;
  // Whether steeple has been asked yet, for whoever is signed in now.
  let read = false;

  /** The venue slugs this desk may show. Empty means there is no desk. */
  const mine = () => deskVenues(placedVenues()).map((v) => v.id);

  async function readVenues() {
    if (!session.isSignedIn()) {
      desk.setReading(false);
      desk.setPayouts(null);
      return [];
    }
    desk.setReading(true);
    const answer = await managedVenues();
    desk.setReading(false);
    if (answer.ok) mirrorManagedVenues(answer.value);
    const slugs = mine();
    await paymentFlags;
    if (slugs.length) {
      // When each room is open, from steeple rather than from this browser's
      // memory of setting it — the Spaces tab was printing "No open hours set"
      // about rooms that keep them.
      await refreshRoomHours(
        slugs.flatMap((venueId) =>
          roomsOf(venueId, placedVenues()).map((room) => ({
            venueId,
            id: room.id,
            remoteId: room.remoteId ?? null,
          }))
        )
      );
      await refreshManaged(slugs);
      // What a yes actually made. Each booking is then read in full, because a
      // page names bookings and says nothing about the inside of one — the
      // dates and their charge states live on the detail read alone.
      await refreshManagedBookings();
      await readPayouts();
    }
    handlePaymentReturn(answer.ok ? answer.value : []);
    return slugs;
  }

  /**
   * Where the desk's venue stands with payouts. Read after the venues, so the
   * prompt is about the venue on screen; a failure leaves it unread rather than
   * printing "not set up" about a question that was never answered.
   */
  async function readPayouts(forVenue = state.venueId ?? deskVenue()) {
    if (paymentMode === 'off') {
      desk.setPayouts(null);
      return;
    }
    const venue = venueOf(forVenue, placedVenues());
    if (!venue?.remoteId) {
      desk.setPayouts(null);
      return;
    }
    const answer = await venuePayments(venue.remoteId);
    if (forVenue !== (state.venueId ?? deskVenue())) return;
    if (answer.ok) desk.setPayouts(answer.value);
    else desk.setPayouts(null, answer.problem);
  }

  function handlePaymentReturn(ownedVenues) {
    const returned = readPaymentReturn();
    if (!returned) return;
    const owned = ownedVenues.find(
      (item) => item.id?.toLowerCase() === returned.venueId.toLowerCase()
    );
    clearPaymentReturn();
    if (paymentMode !== 'onboarding') {
      announce?.('Stripe payout setup is not available here.');
      return;
    }
    if (!owned) {
      announce?.('That payout setup does not belong to a venue you manage.');
      return;
    }
    const venue = venueOf(owned.slug, placedVenues());
    setView('desk', { venueId: owned.slug }, { history: 'replace' });
    payoutScreen.open({
      id: owned.id,
      name: venue?.name ?? owned.name,
      paymentMode,
      returnAction: returned.action,
    });
  }

  /** Ask steeple, once, unless `again` insists (a listing just landed, or the desk was opened). */
  function readDesk({ again = false } = {}) {
    if (read && !again && !reading) return Promise.resolve(mine());
    read = true;
    reading ??= readVenues().finally(() => {
      reading = null;
    });
    return reading;
  }

  // A different person keeps different doors. Asked again on every change of
  // session, and the desk leaves with whoever was signed in (D6).
  session.onSessionChange((held) => {
    read = false;
    if (!held) {
      payoutScreen.close();
      desk.setReading(false);
      // Hosting belongs to whoever was signed in. Signing out leaves it, and
      // leaves it empty — a desk must never outlive the session that earned it.
      //
      // A listing being written is not a desk. It is a draft somebody is
      // standing in, and it says so on its Publish step and offers the way back
      // in; closing it here would look like the work went with the session.
      if (state.mode === 'host' && !listing.isOpen()) {
        setMode('guest');
        // Nobody navigated: the session ended under them.
        setView('village', {}, { history: 'replace' });
      }
      return;
    }
    if (state.mode === 'host') readDesk().then(render);
  });

  /** The venue the desk opens on: the one it was left on, or the first held. */
  function deskVenue() {
    const slugs = mine();
    if (!slugs.length) return null;
    const held = hostVenueId();
    return slugs.includes(held) ? held : slugs[0];
  }

  /**
   * "I have space to share", answered honestly.
   *
   * There are exactly three ways this can end, and a desk is only one of them:
   *
   *   · nobody is signed in       — the way in is signing in, and the link is
   *                                 held so pressing it once is enough;
   *   · signed in, no venue       — the listing flow, which is the thing that
   *                                 would give them one;
   *   · signed in, ≥1 real venue  — the desk, scoped to those venues.
   *
   * A stranger must never be shown a desk. The seeded churches are the village's
   * scenery, not anybody's business, and the old switch opened straight onto one
   * of them with its demo correspondence on the board (v2_migration D4).
   */
  function enterHosting() {
    // Bookings, not requests: under instant book most hosts never answer a
    // request at all, and the first thing a desk owes them is what is confirmed.
    desk.setTab('bookings');
    if (!session.isSignedIn()) {
      announce?.('Sign in to list a space.');
      // Carried on only when the panel's whole question is answered — signed in
      // *and* agreed. On the raw session event, the flow opened behind the
      // agreement ask and outlived "Not now — sign out" (2026-08-07).
      askToSignIn?.(() => enterHosting());
      return;
    }
    readDesk().then(() => {
      if (!session.isSignedIn()) return;
      const venueId = deskVenue();
      if (!venueId) {
        setMode('host');
        openListing({ step: 'place' });
        return;
      }
      setView('desk', { venueId });
    });
  }

  // Switching instrument redraws the desk and nothing else on the page.
  bus.on('desk:change', ({ desk: next }) => {
    element.dataset.desk = next;
    desk.setVariant(next);
  });

  // ── the quiet mode switch ─────────────────────────────────────────────────

  const switchButton = el('button', {
    type: 'button',
    class: 'porchswitch',
    dataset: { action: 'mode' },
    onclick: () => {
      if (state.mode === 'host') {
        setMode('guest');
        setView('village');
        return;
      }
      enterHosting();
    },
  });
  porch?.append(switchButton);

  function renderSwitch() {
    const host = state.mode === 'host';
    switchButton.textContent = host ? 'Back to browsing' : 'Host a space';
    switchButton.classList.toggle('is-host', host);
    switchButton.setAttribute(
      'aria-label',
      host ? 'Stop hosting and browse spaces' : 'Switch to hosting — the requests at your venue'
    );
  }

  function openListing(options) {
    setOpen(desk.element, false);
    setOpen(letterPage.element, false);
    listing.open(options);
  }

  // ── routing ───────────────────────────────────────────────────────────────

  let announced = '';
  // Which request the letter page is set for, so opening one asks steeple for
  // its thread and a redraw after a decision does not ask again.
  let shown = null;

  // Whether the last render was already showing the board, so arriving at it can
  // be told from redrawing it. `render()` runs on every bus and store change, so
  // only the arrival may ask steeple again — otherwise the answer's own mirror
  // would trigger the next read, and the desk would poll itself forever.
  let wasDesk = false;

  function render() {
    const host = state.mode === 'host';
    const isDesk = host && state.view === 'desk';
    const isLetter = host && state.view === 'letter';
    const arrivedAtDesk = isDesk && !wasDesk;
    wasDesk = isDesk;
    renderSwitch();

    if (!isDesk && !isLetter && listing.isOpen()) listing.close();

    // A cold link to `/desk` or a request while signed out is not a desk
    // either: hosting is somebody's, and this browser is nobody at the moment.
    // Left until the next microtask so the address bar is corrected with the
    // view, and written as a `replace` — a route that could not be honoured is
    // not a place anybody chose to stand.
    if ((isDesk || isLetter) && !session.isSignedIn() && !listing.isOpen()) {
      queueMicrotask(() => {
        session.fetchCurrentUser().then(() => {
          if (session.isSignedIn() || !HOST_VIEWS.has(state.view) || listing.isOpen()) return;
          // Asking for the desk while signed out — the title page's "Host a
          // space", a cold `/desk` — is the porch switch's first case and gets
          // its answer: the way in is signing in, and the press is held so once
          // is enough. A letter is one person's correspondence; it just goes
          // back to the map.
          if (state.view === 'desk') {
            announce?.('Sign in to list a space.');
            askToSignIn?.(() => enterHosting());
          }
          setMode('guest');
          setView('village', {}, { history: 'replace' });
        });
      });
      setOpen(desk.element, false);
      setOpen(letterPage.element, false);
      return;
    }

    if (isDesk) {
      // The first read decides whether there is a desk here at all, so the view
      // is settled again once it lands rather than left on an empty one — and a
      // signed-in person who keeps no venue is taken to the flow that would
      // give them one rather than left on an empty board.
      // Opening the board is a question, not a memory: between one visit and the
      // next a guest can withdraw, accept a counter, or take the slot elsewhere,
      // and a board that answered once at sign-in would still be showing the
      // request as waiting on you.
      readDesk({ again: arrivedAtDesk }).then(() => {
        if (state.mode !== 'host' || state.view !== 'desk') return;
        const settled = deskVenue();
        if (!settled) {
          if (!listing.isOpen()) openListing({ step: 'place' });
          return;
        }
        if (!state.venueId) render();
      });
      const venueId = state.venueId ?? deskVenue();
      if (!state.venueId && venueId) {
        // `/desk` naming the venue it opened on is the same address, spelled in
        // full — a correction of this entry, not a second one.
        setView('desk', { venueId }, { history: 'replace' });
        return;
      }
      desk.setVenue(venueId);
      desk.render();
    }

    if (isLetter) {
      const application = getApplication(state.applicationId);
      if (!application) {
        setView('desk', { venueId: deskVenue() }, { history: 'replace' });
        return;
      }
      if (state.venueId !== application.venueId) {
        setView(
          'letter',
          {
            applicationId: application.id,
            venueId: application.venueId,
            roomId: application.roomId,
          },
          // The same letter, with the venue and room a cold entrance could not
          // know: the address does not change, so neither does history.
          { history: 'replace' }
        );
        return;
      }
      if (shown !== application.id) {
        shown = application.id;
        letterPage.show(application.id, { refresh: true });
      }
    }
    if (!isLetter) shown = null;

    setOpen(desk.element, isDesk && !listing.isOpen());
    setOpen(letterPage.element, isLetter && !listing.isOpen());

    const spoken = isDesk ? desk.spoken() : isLetter ? letterPage.spoken() : '';
    if (spoken && spoken !== announced) {
      announced = spoken;
      // ui/index.js announces the view change after us; land after it.
      queueMicrotask(() => announce?.(spoken));
    }
    if (!spoken) announced = '';
  }

  bus.on('view:change', ({ previous }) => {
    // Read before anything renders: a letter's way out is named after the
    // surface it was opened from. A `replace` that only fills in the venue
    // arrives here as letter→letter and must not count as an entrance.
    if (state.view === 'letter' && previous?.view && previous.view !== 'letter') {
      letterOrigin = previous.view === 'journal' || history.state?.from === pathFor({ view: 'journal' })
        ? 'journal' : 'desk';
    }
    // Leaving the correspondence for the world leaves the desk behind.
    if (state.mode === 'host' && !HOST_VIEWS.has(state.view)) setMode('guest');
    // A cold link to a request sent by someone else can only be a host's:
    // the guest's inbox holds their own requests, not the parish's.
    if (state.view === 'letter' && state.mode === 'guest') {
      const application = getApplication(state.applicationId);
      if (application && application.organizerId !== currentOrganizerId()) {
        setMode('host');
        return;
      }
    }
    render();
  });

  bus.on('mode:change', () => {
    renderSwitch();
    // Entering host mode leads to the desk, whichever way it was entered.
    queueMicrotask(() => {
      if (state.mode === 'host' && !HOST_VIEWS.has(state.view)) {
        setView('desk', { venueId: deskVenue() }, { history: 'replace' });
      } else {
        render();
      }
    });
  });

  bus.on('host:spaces', ({ venueId }) => {
    desk.setTab('spaces');
    setMode('host');
    setView('desk', { venueId });
  });
  bus.on('notifications:arrived', () => {
    if (state.mode === 'host' && state.view === 'desk' && !listing.isOpen()) {
      void readDesk({ again: true });
    }
  });

  bus.on('store:change', ({ type }) => {
    if (listing.isOpen()) return;
    if (state.view === 'letter' && state.mode === 'guest') {
      const app = getApplication(state.applicationId);
      if (app && app.organizerId !== currentOrganizerId()) setMode('host');
    }
    if (state.view === 'desk' && state.mode === 'host') desk.render();
    else if (
      state.view === 'letter' &&
      state.mode === 'host' &&
      type === 'reset'
    ) {
      // The letter went away underneath the reader; that is not a step back.
      setView('desk', { venueId: deskVenue() }, { history: 'replace' });
    }
  });

  // A click on the page behind the desk or an opened letter puts that surface
  // down, and does nothing else: the visitor was reaching past it, not through
  // it. A letter takes the same route as its named back control, preserving
  // whether it came from the inbox or the desk. Capture, because the surfaces
  // underneath stop their own events before they ever bubble here.
  document.addEventListener(
    'click',
    (event) => {
      if (state.mode !== 'host' || (state.view !== 'desk' && state.view !== 'letter')) return;
      if (listing.isOpen()) return;
      if (event.defaultPrevented || event.target?.closest?.(NOT_AWAY)) return;
      event.preventDefault();
      event.stopPropagation();
      if (state.view === 'letter') leaveLetter();
      else setView('village');
    },
    { capture: true }
  );

  // Esc inside an open drawer closes the drawer before the journey ascends.
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (listing.isOpen()) return; // the listing handles its own Esc
    if (!letterPage.isDrawerOpen()) return;
    event.preventDefault();
    event.stopPropagation();
    letterPage.closeDrawer();
    announce?.('Closed. Nothing was changed.');
  });

  render();

  return { element };
}
