import { freezeBase } from './router.js';

// The deployment's base, resolved to an absolute path before this module can
// write anything into history: a *relative* <base> is re-resolved against the
// visible address, so the first press-turned-pushState would otherwise re-root
// every asset and `api/v1` call at the route it wrote (SEO-D4 · index.html).
freezeBase();

/** What each printed control means. Written in the markup, read from it. */
const DESTINATIONS = new Set(['village', 'desk']);

/** Unclaimed: `{ destination, requestedAt }`. Null once main.js has taken it. */
let pending = null;
let claimed = false;

/** What a press does once the app is ready, and whether it may yet (main.js). */
let handler = null;
let released = false;
const live = () => (released ? handler : null);

/** Every arrival that settled, in order. One per visit; the harness counts. */
const settled = [];

function destinationOf(target) {
  const node = target?.closest?.('[data-intent]');
  const destination = node?.dataset.intent;
  return destination && DESTINATIONS.has(destination) ? { node, destination } : null;
}

function acknowledge(node) {
  if (node.dataset.working === 'on') return;
  node.dataset.working = 'on';
  node.closest('.arrival')?.setAttribute('aria-busy', 'true');
}

/**
 * The address bar, told what was pressed — without leaving the document.
 *
 * The printed controls are paths now, so the native navigation is a whole new
 * document: it would throw away a boot already in flight, the interface chunk
 * already on the wire, and this record with it. Writing the same URL by hand
 * keeps every promise the link made — a reload, a share and a restored tab all
 * land on the pressed destination — and costs nothing.
 *
 * The query goes with it. `?map=`, `?world=off` and `?q=` are the
 * visitor's, and a press is not a reason to spend them (SEO-D2).
 */
function record(node) {
  const href = node.getAttribute('href');
  if (!href || typeof history === 'undefined') return;
  try {
    const target = new URL(href, document.baseURI);
    if (target.origin !== window.location.origin) return;
    history.pushState(null, '', `${target.pathname}${window.location.search}`);
  } catch {
    // An address that cannot be built is an address not worth writing.
  }
}

function press(event, node, destination) {
  const navigate = live();
  if (navigate) {
    event.preventDefault();
    navigate(destination);
    return;
  }

  acknowledge(node);
  // This module is here, so the press is answered here: the document stays,
  // and the address bar is written below exactly as the link would have.
  event.preventDefault();
  if (claimed) return;

  // Until it is claimed the record is the latest press, not the first: someone
  // who presses Find a space and then Host a space is going to the desk, which
  // is also where the address bar now points. Claiming is the one-shot part.
  record(node);
  pending = { destination, requestedAt: Math.round(performance.now()) };
}

// A middle click, or one with a modifier down, is somebody opening the title
// page's route in a window of their own. That is the link's business and none
// of this module's: it must not record an intent for a page nobody is on.
function onClick(event) {
  if (event.defaultPrevented || event.button > 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const found = destinationOf(event.target);
  if (found) press(event, found.node, found.destination);
}

// A link answers Enter by itself; Space is the button half of these controls,
// and the printed page must not lose it while it waits for the interface.
function onKeydown(event) {
  if (event.key !== ' ' && event.key !== 'Spacebar') return;
  const found = destinationOf(event.target);
  if (!found || found.node !== document.activeElement) return;
  event.preventDefault();
  found.node.click();
}

// Capture, at the document: the controls may be the printed markup or the set
// ui/arrival.js builds for a page that lacks it, and one listener answers for
// both without either of them knowing this file exists.
document.addEventListener('click', onClick, true);
document.addEventListener('keydown', onKeydown, true);

/**
 * Take the intent — once. The second caller gets null, which is the whole
 * point: one press, one destination, applied by one boot.
 */
export function claimArrival() {
  if (!pending) return null;
  const intent = pending;
  pending = null;
  claimed = true;
  return intent;
}

/** ui/arrival.js says what a press does; main.js says when it may (below). */
export function setArrivalHandler(fn) {
  handler = fn;
}

export function releaseArrival() {
  released = true;
  const late = claimArrival();
  if (late && handler) handler(late.destination);
}

/**
 * Whoever wants to hear about arrivals. One at a time, and told about the ones
 * that settled before it asked.
 *
 * A subscriber rather than an import, because this module still imports nothing
 * — that is the whole reason it can be armed before the entry's own body runs.
 * The batcher is a chunk that lands much later than the boot it wants to
 * measure, which is why the replay below is not optional: a direct entry has
 * already settled by the time anything can subscribe.
 */
let sink = null;

export function watchArrivals(report) {
  sink = report;
  for (const row of settled) report(row);
}

export function reportArrival(destination, entry) {
  const row = { destination, entry, at: Math.round(performance.now()) };
  settled.push(row);
  sink?.(row);
}

/** Debug/verification only, published by main.js as `__steeple.arrival()`. */
export function settledArrivals() {
  return settled.slice();
}
