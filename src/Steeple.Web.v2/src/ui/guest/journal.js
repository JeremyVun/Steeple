// THE INBOX — one inbox for everything addressed to this person: every message
// steeple has written to them, every request they have sent and what the venues
// said back, and — when they keep a venue — every request and booking a group
// has made with them. Sorted by whose move it is, because that is the only
// question a waiting person actually has. A hosting row opens the same letter
// the desk does (ui/host/index.js flips the lens on its own).
//
// Everything on this page is a thing you can press. That is the whole of the
// 2026-08-09 rework: news used to arrive here as flat unclickable lines under
// "Lately" while the hosting list showed only undecided requests, so a host on
// an instant-book venue read "Jeremy Vun booked some room" directly above "No
// requests yet" and had nowhere to go. Messages are now rows — unread until
// opened, and opening one is what marks it read (ui/notifications.js) — and the
// hosting side carries its settled and closed rows the way the guest side
// always has.

import {
  UNDECIDED,
  bookingFor,
  effectiveRoom,
  guestApplications,
  hostedApplications,
  placedVenues,
} from '../../data/store.js';
import { currentUser } from '../../data/session.js';
import { heldVenue } from '../../data/catalog.js';
import { el, replaceChildren } from '../dom.js';
import { actionLabelFor, lineFor } from '../notifications.js';
import {
  invitesGuestRating,
  isYourMove,
  messageWhen,
  plural,
  scheduleLine,
  statusLabel,
  statusTone,
  timeAgo,
} from './copy.js';

const UPDATE_STATUS = {
  applicationReceived: 'pending',
  applicationApproved: 'approved',
  bookingReceived: 'approved',
};

const GROUPS = [
  { key: 'yours', title: 'Needs a reply' },
  { key: 'waiting', title: 'Awaiting approval' },
  { key: 'settled', title: 'Bookings' },
  { key: 'closed', title: 'Closed' },
];

// The hosting side of the same inbox, in the host's own words — every state a
// request at somebody's venue can be in, open or decided. The desk is still
// where a venue is *managed*; this is the correspondence view of the same
// facts, and a settled booking is correspondence (owner review, 2026-08-09: a
// host on an instant-book venue has no undecided requests at all, and an inbox
// that showed only those showed them nothing).
const HOSTING_STATUS = {
  pending: { label: 'Needs your reply', tone: 'yours' },
  needsInfo: { label: 'Awaiting reply', tone: 'waiting' },
  counterOffered: { label: 'New time proposed', tone: 'waiting' },
  approved: { label: 'Booked', tone: 'settled' },
  declined: { label: 'Declined', tone: 'closed' },
  withdrawn: { label: 'Withdrawn', tone: 'closed' },
  expired: { label: 'Expired', tone: 'closed' },
};

// A booking this venue took whose dates have run out and which is still owed
// the host's rating. It keeps its settled bucket and its settled tone — it is
// an invitation, never a task that has gone wrong (D9) — and only its words
// change.
const HOSTING_FINISHED = {
  label: 'Finished',
  tone: 'settled',
  note: 'How was the group? You can rate them.',
};

export function createJournal({
  onBack,
  announce,
  onOpen,
  onOpenHosting,
  onBrowse,
  onManage,
  messageRows,
  onOpenMessage,
}) {
  const aside = el('div', { class: 'journal__aside' });
  const head = el('header', { class: 'journal__head' }, [
    el('button', { type: 'button', class: 'linkish journal__back', onclick: onBack }, '← Back'),
    el('h1', { class: 'journal__title', text: 'Inbox' }),
    aside,
  ]);
  const body = el('div', { class: 'journal__body' });
  const element = el('div', { class: 'guest__surface guest__surface--journal' }, [
    el('article', { class: 'journal' }, [head, body]),
  ]);

  // The names on a request are the request's own — steeple sends them with it,
  // and a venue this browser has never had in its scenery still reads properly.
  const roomNameOf = (app) => app.roomName ?? effectiveRoom(app.venueId, app.roomId)?.name ?? app.roomId;
  const venueNameOf = (app) => heldVenue(app.venueId)?.shortName ?? app.venueName ?? app.venueId;

  /**
   * A finished booking of this person's still owed their rating.
   *
   * The row keeps its bucket and its tone: rating is an invitation, not a task
   * that has gone wrong, so nothing here moves or reddens (D9). What it gets is
   * a question in the note and a `nudge` marker for styling to hang off.
   */
  const invitesRating = (app) => invitesGuestRating(bookingFor(app.id));

  /**
   * The same invitation, read from the other side of the letter.
   *
   * Not `invitesGuestRating`: that one asks after `byOrganizer`, which is the
   * organizer's own rating. A host owes `byVenue`, and steeple has already
   * decided whether they may still write it — `canRate` on a hosting read is
   * computed for the host who asked, so this only reads the answer (D2, D3).
   */
  const invitesHostRating = (app) => {
    const booking = bookingFor(app.id);
    const ratings = booking?.ratings;
    if (!ratings || ratings.byVenue) return false;
    return (
      ratings.canRate === true &&
      (booking.status === 'completed' || booking.status === 'cancelled')
    );
  };

  /**
   * The hosting rows in the guest side's own three buckets: what is still open,
   * what is settled (a booking standing, or one just finished and still owed a
   * word about how it went), and what is closed.
   *
   * Approved is settled whatever its dates have done, exactly as it is for the
   * guest — a booking that has run its course is not a request that failed.
   */
  function hostingRows() {
    const all = hostedApplications();
    const open = all.filter((a) => UNDECIDED.has(a.status));
    const decided = all.filter((a) => !UNDECIDED.has(a.status));
    return {
      open,
      settled: decided.filter((a) => a.status === 'approved'),
      closed: decided.filter((a) => a.status !== 'approved'),
      rateable: decided.filter(invitesHostRating),
    };
  }

  function letterRow(app) {
    const venue = heldVenue(app.venueId);
    const booking = app.status === 'approved' ? bookingFor(app.id) : null;

    const open = (event) => openRow(event.currentTarget, app, onOpen);
    return el('li', { class: 'jitem' }, [
      el(
        'button',
        {
          type: 'button',
          class: 'jrow',
          dataset: {
            tone: statusTone(app.status),
            status: app.status,
            id: app.id,
            ...(invitesRating(app) ? { nudge: 'rate' } : {}),
          },
          onclick: open,
        },
        [
          el('span', { class: 'jrow__status' }, [
            el('span', { class: 'jrow__seal', 'aria-hidden': 'true' }),
            el('span', { text: statusLabel(app.status, booking) }),
          ]),
          el('span', { class: 'jrow__space' }, [
            el('span', { class: 'jrow__room', text: roomNameOf(app) }),
            el('span', {
              class: 'jrow__venue',
              text: [venueNameOf(app), venue?.suburb].filter(Boolean).join(' · '),
            }),
          ]),
          el('span', { class: 'jrow__meta' }, [
            el('span', { class: 'jrow__when', text: scheduleLine(app) }),
            invitesRating(app) && el('span', { class: 'jrow__note', text: 'Rate this space' }),
          ]),
          el('span', { class: 'jrow__sent', text: `Sent ${timeAgo(app.createdAt)}` }),
        ]
      ),
    ]);
  }

  /**
   * One request a group has sent to a venue this person keeps. The headline is
   * who is asking — the one fact a host reads first — and the row opens the
   * host's letter, decisions and all.
   */
  function hostingRow(app) {
    const rateable = invitesHostRating(app);
    const held = HOSTING_STATUS[app.status] ?? HOSTING_STATUS.pending;
    const words = rateable ? HOSTING_FINISHED : held;
    const booking = app.status === 'approved' ? bookingFor(app.id) : null;
    const who = app.organizationName ?? app.organizerName ?? 'A group';
    return el('li', { class: 'jitem' }, [
      el(
        'button',
        {
          type: 'button',
          class: 'jrow jrow--hosting',
          dataset: {
            tone: words.tone,
            status: app.status,
            id: app.id,
            ...(rateable ? { nudge: 'rate' } : {}),
          },
          onclick: (event) => openRow(event.currentTarget, app, onOpenHosting),
        },
        [
          el('span', { class: 'jrow__status' }, [
            el('span', { class: 'jrow__seal', 'aria-hidden': 'true' }),
            el('span', { text: booking ? statusLabel(app.status, booking) : words.label }),
          ]),
          el('span', { class: 'jrow__space' }, [
            el('span', { class: 'jrow__room', text: who }),
            el('span', {
              class: 'jrow__venue',
              text: [roomNameOf(app), venueNameOf(app)].filter(Boolean).join(' · '),
            }),
          ]),
          el('span', { class: 'jrow__meta' }, [
            el('span', { class: 'jrow__when', text: scheduleLine(app) }),
            words.note && el('span', { class: 'jrow__note', text: words.note }),
          ]),
          el('span', { class: 'jrow__sent', text: `Sent ${timeAgo(app.createdAt)}` }),
        ]
      ),
    ]);
  }

  /** Every message steeple has written to this person, newest first. */
  const messages = () =>
    (messageRows?.() ?? []).map((row) => ({ row, text: lineFor(row) })).filter((one) => one.text);

  let account;
  let returnTo;
  let earlierOpen = false;
  const rowSelector = '.jrow, .jmsg';
  body.addEventListener('click', (event) => {
    const button = event.target.closest(rowSelector);
    if (!button) return;
    returnTo = {
      id: button.dataset.id,
      applicationId: button.dataset.applicationId,
      offset: button.getBoundingClientRect().top - body.getBoundingClientRect().top,
    };
  }, true);

  function restore() {
    const target = [...body.querySelectorAll(rowSelector)].find(button => button.dataset.id === returnTo?.id);
    const folded = target?.closest('details:not([open])');
    const related = returnTo?.applicationId && [...body.querySelectorAll('.jrow')].find(row => row.dataset.id === returnTo.applicationId);
    const focus = folded ? related || folded.querySelector('summary') : target;
    if (focus) {
      body.scrollTop += focus.getBoundingClientRect().top - body.getBoundingClientRect().top - returnTo.offset;
      focus.focus({ preventScroll: true });
    } else head.querySelector('button').focus({ preventScroll: true });
    returnTo = null;
  }

  /**
   * One message: what happened, when, and the way to it.
   *
   * A press opens the surface that owns the fact and marks this row read, in
   * that order and through one seam (`ui/notifications.js` `open`) — so the row
   * a person just read stops being bold, and one they never pressed stays bold
   * across reloads. Unread is weight and a mark, never a count and never red.
   */
  function messageRow({ row, text }) {
    const unread = !row.readAt;
    return el('li', { class: 'jitem' }, [
      el(
        'button',
        {
          type: 'button',
          class: 'jmsg',
          dataset: {
            kind: row.type, id: row.id,
            ...(row.payload?.applicationId ? { applicationId: row.payload.applicationId } : {}),
            ...(unread ? { unread: 'yes' } : {}),
          },
          onclick: () => onOpenMessage?.(row),
        },
        [
          el('span', { class: 'jmsg__mark', 'aria-hidden': 'true' }),
          el('span', { class: 'jmsg__line' }, [
            unread ? el('span', { class: 'visually-hidden', text: 'Unread. ' }) : null,
            el('span', { text }),
          ]),
          el('span', { class: 'jmsg__when', text: messageWhen(row.createdAtUtc) }),
          el('span', { class: 'jmsg__go', text: actionLabelFor(row) }),
        ]
      ),
    ]);
  }

  function messagesSection(lines) {
    if (!lines.length) return null;
    return el('section', { class: 'jgroup jgroup--messages' }, [
      el('div', { class: 'jgroup__head' }, [
        el('h2', { class: 'eyebrow', text: 'Updates' }),
      ]),
      el('ul', { class: 'jlist' }, lines.map(messageRow)),
    ]);
  }

  function openRow(button, app, open) {
    const id = button.dataset.update;
    const update = id && messageRows().find(row => row.id === id);
    if (update) onOpenMessage(update);
    else open(app);
  }

  function attachUpdate(button, row) {
    button.dataset.update = row.id;
    button.dataset.kind = row.type;
    button.dataset.unread = 'yes';
    const stamp = button.querySelector('.jrow__sent');
    replaceChildren(stamp, [
      el('span', { class: 'journal__dot', 'aria-hidden': 'true' }),
      el('span', { class: 'visually-hidden', text: 'Unread. ' }),
      row.payload.messageAdded ? 'Host message' : messageWhen(row.createdAtUtc),
    ]);
  }

  /**
   * What is actually waiting on this person, and what to call it.
   *
   * A nudge nobody counts is a nudge nobody sees, so a finished booking still
   * owed a rating counts here beside the requests that need an answer. It is
   * not a request, though, and calling it one would be a small lie — so the
   * moment the count stops being purely requests the noun goes away and the
   * line reads "3 waiting on you" (D8).
   *
   * Hosting rows contribute their pending requests. When the host surface adds
   * its own rate-eligible rows, they belong in `extra` — the naming rule then
   * holds for both sides without another branch.
   */
  function tally(apps, hosted, extra = 0) {
    const requests =
      apps.filter((a) => isYourMove(a.status)).length +
      hosted.filter((a) => a.status === 'pending').length;
    const rateable = apps.filter(invitesRating).length + extra;
    return {
      count: requests + rateable,
      /** The count in words: with a noun while everything in it is a request. */
      phrase: rateable
        ? String(requests + rateable)
        : plural(requests, 'request', 'requests'),
    };
  }

  function bucket(app) {
    if (isYourMove(app.status)) return 'yours';
    if (app.status === 'pending') return 'waiting';
    if (app.status === 'approved') return 'settled';
    return 'closed';
  }

  /** The hosting side, in the three buckets, under one heading. */
  function hostingSection({ open, settled, closed }) {
    // Deliberately not "Open · Booked · Closed": every row already prints its
    // own status in that column, and a heading that repeats the word under it
    // ("BOOKED / Booked") is furniture.
    const buckets = [
      { key: 'open', title: 'Still open', items: open },
      { key: 'settled', title: 'Bookings', items: settled },
      { key: 'closed', title: 'Closed', items: closed },
    ].filter((one) => one.items.length);
    if (!buckets.length) return null;
    return el('section', { class: 'jgroup jgroup--hosting' }, [
      el('div', { class: 'jgroup__head' }, [
        el('h2', { class: 'eyebrow', text: 'Hosting' }),
      ]),
      // One bucket needs no sub-heading: a host with nothing but bookings is
      // reading a list of bookings, and naming it twice is furniture.
      ...buckets.flatMap((one) => [
        buckets.length > 1 ? el('p', { class: 'jsub', text: one.title }) : null,
        el('ul', { class: 'jlist', dataset: { bucket: one.key } }, one.items.map(hostingRow)),
      ]),
    ]);
  }

  function render() {
    if (account !== currentUser()?.id) {
      account = currentUser()?.id;
      earlierOpen = false;
      returnTo = null;
      body.scrollTop = 0;
    }
    const apps = guestApplications();
    // Everything at this person's venues, when they keep any — open, booked and
    // closed alike. The desk is where a venue is managed; this is the same
    // facts as correspondence, and a host whose venue books instantly has no
    // open requests at all (owner review, 2026-08-09).
    const hosting = hostingRows();
    const { open: hosted, rateable: hostedRateable } = hosting;
    const lines = messages();
    const unread = lines.filter((one) => !one.row.readAt).length;
    const { count: needing, phrase } = tally(apps, hosted, hostedRateable.length);
    const total = apps.length + hosting.open.length + hosting.settled.length + hosting.closed.length;
    // Whether there is a hosting side to this inbox at all — asked of the
    // venues, not of the rows, so a host with an empty inbox is still read as a
    // host and never told to go and find a space for their group.
    const keepsVenue = placedVenues().some((v) => v.remoteId);

    replaceChildren(aside, [
        unread ? el('p', { class: 'journal__unread' }, [
          el('span', { class: 'journal__dot', 'aria-hidden': 'true' }),
          el('span', { text: `${unread} unread` }),
        ]) : null,
        !unread && needing ? el('p', { class: 'journal__tally', text: `${phrase} waiting on you` }) : null,
    ]);

    if (!total && !lines.length) {
      replaceChildren(body, [
        el('p', {
          class: 'prose journal__empty',
          text: keepsVenue ? 'New requests and bookings will appear here.' : 'Your requests and bookings will appear here.',
        }),
        el('button', { type: 'button', class: 'pill', onclick: keepsVenue ? onManage : onBrowse },
          keepsVenue ? 'Manage spaces' : 'Find a space'),
      ]);
      return;
    }

    const sections = [hostingSection(hosting)].filter(Boolean);
    for (const group of GROUPS) {
      const items = apps.filter((a) => bucket(a) === group.key);
      if (!items.length) continue;
      sections.push(
        el('section', { class: `jgroup jgroup--${group.key}` }, [
          el('div', { class: 'jgroup__head' }, [
            el('h2', { class: 'eyebrow', text: group.title }),
          ]),
          el('ul', { class: 'jlist' }, items.map(letterRow)),
        ])
      );
    }
    const buttons = new Map(sections.flatMap(section =>
      [...section.querySelectorAll('.jrow')].map(button => [button.dataset.id, button])));
    const byBooking = new Map();
    for (const app of [...apps, ...hosting.open, ...hosting.settled, ...hosting.closed]) {
      const booking = app.bookingId ?? bookingFor(app.id)?.id;
      if (booking) byBooking.set(booking, app.id);
    }
    const updates = [];
    const earlier = [];
    for (const line of lines) {
      const { row } = line;
      if (row.readAt) {
        earlier.push(line);
        continue;
      }
      const payload = row.payload ?? {};
      const booking = payload.bookingId ?? payload.deepLink?.split('/bookings/')[1];
      const button = buttons.get(payload.applicationId ?? byBooking.get(booking));
      const status = UPDATE_STATUS[row.type];
      if (button && !button.dataset.update && status === button.dataset.status) attachUpdate(button, row);
      else updates.push(line);
    }
    if (updates.length) sections.unshift(messagesSection(updates));
    if (earlier.length) {
      const older = el('details', { class: 'journal__earlier', open: earlierOpen }, [
        el('summary', { text: `Earlier updates (${earlier.length})` }),
        el('ul', { class: 'jlist' }, earlier.map(messageRow)),
      ]);
      older.addEventListener('toggle', () => { if (older.isConnected) earlierOpen = older.open; });
      sections.push(older);
    }
    const top = body.getBoundingClientRect().top;
    const anchor = body.scrollTop > 0 && [...body.querySelectorAll(rowSelector)].find(node => node.getBoundingClientRect().bottom > top);
    const offset = anchor && anchor.getBoundingClientRect().top;
    const focused = document.activeElement;
    if (body.childNodes.length === sections.length && sections.every((section, index) => section.isEqualNode(body.childNodes[index]))) return;
    body.replaceChildren(...sections);
    if (anchor) {
      const held = [...body.querySelectorAll(rowSelector)].find(node => node.dataset.id === anchor.dataset.id);
      if (held) body.scrollTop += held.getBoundingClientRect().top - offset;
    }
    if (focused?.tagName === 'SUMMARY' && !focused.isConnected) body.querySelector('summary')?.focus({ preventScroll: true });
  }

  function spoken() {
    const apps = guestApplications();
    const hosting = hostingRows();
    const { open: hosted, rateable: hostedRateable } = hosting;
    const { count: needing, phrase } = tally(apps, hosted, hostedRateable.length);
    const count = unread();
    return [
      'Inbox.',
      count ? `${plural(count, 'unread update', 'unread updates')}.` : '',
      needing ? `${phrase} waiting on you.` : '',
    ].filter(Boolean).join(' ');
  }

  /**
   * What this inbox would say is waiting on this person — the same tally the
   * head prints, in the same words, so the porch's badge and the page it opens
   * can never disagree about how many there are or what to call them.
   */
  function waiting() {
    const apps = guestApplications();
    const { open: hosted, rateable } = hostingRows();
    const pending = new Set([
      ...apps.filter((app) => isYourMove(app.status)),
      ...hosted.filter((app) => app.status === 'pending'),
    ].map((app) => app.id));
    const covered = new Set(messages().filter(({ row }) => !row.readAt)
      .map(({ row }) => row.payload?.applicationId).filter((id) => pending.has(id)));
    return { ...tally(apps, hosted, rateable.length), covered: covered.size };
  }

  /** How many messages in this inbox nobody has opened yet. */
  const unread = () => messages().filter((one) => !one.row.readAt).length;

  return { element, render, restore, spoken, waiting, unread };
}
