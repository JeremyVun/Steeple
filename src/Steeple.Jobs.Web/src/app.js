// The page: state to screen, the address, and what each press does. Role
// titles on the left, always; the map on the right is the way to focus, and
// what is pressed on it narrows the list. A role opens as a panel beside the
// list with the map still in view. Every state a person can return to has an
// address, so the browser's Back button works.

import * as roleDocument from './core/roleDocument.js';
import * as router from './core/router.js';
import {
  account, joinBoard, load as loadAccount, loadReceived, onChange as onAccountChange, ownRole, recount, roleById,
} from './data/account.js';
import {
  NATION, REGION_ID, addJob, board, detailOf, detailState, dropGone, inPhrase, inRegion, inWhere, load, loadDetail, markGone, parentOf, refresh,
  townKey, whereById, whereNearPoint, whereNearTown, wherePlace, whereTown, whereTowns,
} from './data/board.js';
import * as events from './data/events.js';
import { onChange as onReturningChange } from './data/returning.js';
import * as jobsApi from './data/jobsApi.js';
import { STEPS } from './data/draft.js';
import { emptyFilters, filterCount, matches, placed, suggestions } from './data/listing.js';
import { EMPLOYER_LABELS, GRADE_LABELS, HOURS_LABELS, ROLE_LABELS } from './data/vocab.js';
import { S, boardEmpty, isFocused, isPhone, isStacked, isTowns, job, model } from './state.js';
import { countHTML, filtersHTML, headHTML, listHTML, saveSearch, syncSuggest, welcomeHTML, wordmarkHTML } from './ui/browse.js';
import { accountButtonId, headerHTML, signInLinkId } from './ui/header.js';
import * as mapView from './ui/map.js';
import { leftOut, mapOverHTML } from './ui/mapOver.js';
import * as accountPanel from './ui/accountPanel.js';
import * as applied from './ui/applied.js';
import * as apply from './ui/apply.js';
import * as sent from './ui/sent.js';
import * as botCheck from './ui/botCheck.js';
import { LANDING_MS } from './ui/combo.js';
import { officeLeft, officePane, officeSheet, officeStep } from './ui/office.js';
import * as post from './ui/post.js';
import * as posted from './ui/posted.js';
import { applyHeld, fillDetail, goneHTML, missingHTML, roleHTML, share as shareRole } from './ui/role.js';
import * as signIn from './ui/signIn.js';

const root = document.getElementById('js');
const topEl = document.getElementById('js-top');
const brandEl = document.getElementById('js-brand');
const headEl = document.getElementById('js-head');
const listEl = document.getElementById('js-listwrap');
const navEl = document.getElementById('js-nav');
const mapEl = document.getElementById('js-map');
const mapOverEl = document.getElementById('js-mapover');
const sheetEl = document.getElementById('js-sheet');
const layerEl = document.getElementById('js-layer');
const mapWrapEl = document.getElementById('js-mapwrap');
const skipEl = document.createElement('button');

let depth = 0;
let mapFrameKey = null;
let fitPending = true;
let fitEntry = false;
let revealPin = false;
/* How tall the Where box stood when it opened: a place on two lines keeps its room while the box is open, so nothing under it moves (S9). */
let whereTall = 0;
let liftMark = false;
let listYBeforeMap = 0;

/* ── render ─────────────────────────────────────────────────────────── */

/* On desktop an open role is a panel beside the list; the map stays in view. */
export function roleBeside() { return !isPhone() && root.getAttribute('data-kind') === 'role'; }

export function mapVisible() {
  if (root.hasAttribute('data-welcome') || board.status === 'loading') return false;
  if (isPhone()) return root.getAttribute('data-pane') === 'left' && root.getAttribute('data-view') === 'map';
  return root.getAttribute('data-sheet') !== '1' || roleBeside();
}

/* A phone's sheet of a pressed mark shows whole rows, up to two fifths of the map, and scrolls the rest. */
function fitSheet() {
  const rows = mapOverEl.querySelector('.js-mapcard__rows');
  if (!rows || !isPhone() || !mapEl.clientHeight) return;
  const budget = mapEl.clientHeight * 0.4 - (rows.closest('.js-mapcard').offsetHeight - rows.offsetHeight);
  let fit = 0;
  for (const row of rows.children) {
    const height = row.getBoundingClientRect().height;
    if (fit && fit + height > budget) break;
    fit += height;
  }
  rows.style.maxHeight = fit + 'px';
}

function renderMap() {
  const m = model();
  mapOverEl.innerHTML = mapOverHTML(m);
  fitSheet();
  const foot = mapOverEl.querySelector('.js-mapfoot');
  const out = mapOverEl.querySelector('.js-mapout');
  const current = mapOverEl.querySelector('.js-row.is-current');
  if (current && current.parentNode.scrollHeight > current.parentNode.clientHeight) {
    current.parentNode.scrollTop = current.offsetTop - current.parentNode.offsetTop;
  }
  const frameWhere = isTowns() ? parentOf(S.where) : S.where;
  const frame = board.jobs.filter((j) => inWhere(j, frameWhere));
  /* Pressing a mark, a band or a way out never moves the map. It goes to a
     place only for a search, for "near this role", and when first shown. */
  const key = isPhone() ? 'p' : 'd';
  const needFit = fitPending || key !== mapFrameKey;
  mapFrameKey = key;
  fitPending = false;
  const parent = parentOf(S.where);
  const beside = roleBeside();
  const left = beside && !isStacked() ? sheetEl.offsetWidth : 0;
  const under = beside && isStacked() ? sheetEl.offsetHeight : 0;
  mapView.ensure(mapEl, {
    onPlace: (id) => { events.mapFocused('place', mapView.level()); setWhere(wherePlace(id), false, true); },
    onTown: (key) => { events.mapFocused('town', mapView.level()); setWhere(whereTown(key), false, true); },
    onTowns: (keys) => { events.mapFocused('towns', mapView.level()); setWhere(whereTowns(keys), false, true); },
    onPin: (id) => { openRole(id, 'map'); },
  });
  mapView.render({
    where: S.where,
    kept: placed(S.filters),
    hidden: leftOut(m),
    frame,
    /* A desktop draws the pin only beside its open role; a phone's map names a selected role in its card. */
    selectedId: S.open || isPhone() || S.where.around ? S.selectedId : null,
    focusTowns: S.where.kind === 'town' ? [S.where.townKey] : S.where.kind === 'towns' ? S.where.townKeys : [],
    focusPlace: !isFocused() ? null : S.where.kind === 'place' ? S.where.id : isTowns() && parent && parent.kind === 'place' ? parent.id : null,
    fitSelected: !!S.where.around,
    /* Names keep clear of where the way out and the note sit, whether or not
       they are showing, so a press does not shuffle them. With the role across
       the map's foot the note is not drawn, and the strip left is too short
       to give it room. */
    reserve: { top: 58, bottom: under ? 24 : isPhone() ? 96 : 64 },
    cover: {
      top: out ? 58 : 0,
      bottom: foot && foot.offsetHeight ? foot.offsetHeight + (isPhone() ? 26 : 24) : 0,
      left,
      under,
    },
  }, needFit, revealPin && (left > 0 || under > 0), liftMark);
  revealPin = false;
  liftMark = false;
}

/* A role applied for that has left the board is shown from the application's own copy, beside that list. */
const keptOpen = (id) => S.screen === 'applied' && (account.status !== 'ready' || !!applied.gone(id));

function normalize() {
  // A role that closed while the page was open stays for as long as it is on screen, then leaves the board (design §17.26, T8).
  dropGone(S.screen === 'apply' ? S.applyId : S.open ? S.selectedId : null);
  if (board.status === 'failed' || boardEmpty()) S.filtersOpen = false;
  if (S.selectedId && !job(S.selectedId) && !keptOpen(S.selectedId)) {
    S.selectedId = null;
    // An address naming an application the account does not hold opens nothing, never another row.
    if (S.screen === 'applied') S.appliedShown = true;
  }
  if (!S.selectedId) S.open = false;
  if (S.screen === 'apply' && !job(S.applyId)) S.screen = 'browse';
  if (S.screen === 'post' && !S.post) post.arrive(S.postEditId);
}

/** @returns {{key:string|null, html:string, kind:string, sync?:(el:HTMLElement)=>void}|null} */
function sheetContent() {
  if (S.screen !== 'browse' && S.screen !== 'applied') {
    const own = officeSheet();
    return own ? { ...own, kind: S.screen } : null;
  }
  // A role opened from the list of roles applied for is the same panel, with the map beside it.
  const own = S.screen === 'applied' ? officeSheet() : null;
  if (own) return { ...own, kind: S.screen };
  if (S.missingId && S.screen === 'browse') return { key: null, html: missingHTML(), kind: 'missing' };
  if (S.open && S.selectedId && !job(S.selectedId)) {
    const gone = S.screen === 'applied' ? applied.gone(S.selectedId) : null;
    if (gone) return { key: null, html: goneHTML(gone), kind: 'role' };
    return S.screen === 'applied' && !isPhone() ? { key: 'wait:applied-role', html: '', kind: 'role' } : null;
  }
  if (S.open && S.selectedId) return { key: null, html: roleHTML(job(S.selectedId)), kind: 'role' };
  if (S.screen === 'applied') return null;
  /* A role the API printed stays in the sheet until the board has been read. */
  return roleDocument.printedSheet(router.read().route?.slug, board.status);
}

export const stepFor = officeStep;

function postTitle() {
  const now = post.step();
  if (now === 'published') return 'Published';
  if (now === 'signin') return post.isEdit() ? 'Edit the role' : 'Sign in to post a role';
  const at = STEPS.findIndex(([id]) => id === now);
  if (at === -1) return post.isEdit() ? 'Edit the role' : 'Post a role';
  return post.isEdit() ? 'Edit the role: ' + STEPS[at][1] : STEPS[at][1] + ', step ' + (at + 1) + ' of ' + STEPS.length;
}

function titleFor() {
  const open = job(S.screen === 'apply' ? S.applyId : S.open ? S.selectedId : null);
  if (S.screen === 'post') return postTitle() + ' | Steeple';
  if (S.screen === 'posted') return 'Roles you posted | Steeple';
  if (S.screen === 'applied') return 'Roles you applied for | Steeple';
  if (S.screen === 'apply' && open) return (apply.step() === 'sent' ? apply.sentTitle() : 'Apply: ' + open.title + ' at ' + open.employer) + ' | Steeple';
  if (S.missingId && S.screen === 'browse') return 'Role no longer listed | Steeple';
  return open ? open.title + ' at ' + open.employer + ' | Steeple' : 'Steeple: ministry roles ' + inPhrase(S.where);
}

/* Every screen is written out again on each change, which would drop the
   keyboard's place. The control that had it is found again by what it does;
   one that has gone hands its place to the control that opened it. */
const IDENTITY = ['data-act', 'data-role', 'data-id', 'data-group', 'data-key', 'data-view', 'data-i'];

function focusHeld() {
  const el = document.activeElement;
  if (!el || el === document.body || !root.contains(el)) return null;
  let own = null;
  if (el.id) own = '#' + CSS.escape(el.id);
  else if (el.hasAttribute('data-act')) {
    const region = el.closest('#js-top, #js-brand, #js-head, #js-listwrap, #js-nav, #js-mapover, #js-sheet, #js-layer');
    own = (region ? '#' + region.id + ' ' : '') + IDENTITY.filter((name) => el.hasAttribute(name))
      .map((name) => '[' + name + '="' + CSS.escape(el.getAttribute(name)) + '"]').join('');
  }
  const opener = el.closest('#js-filters') ? '#js-filters-open'
    : el.closest('.js-where') ? '#js-where' : el.closest('#js-dialog, .js-acct') ? '#' + accountButtonId()
      : el.closest('#js-signpop') ? '#' + signInLinkId() : null;
  // A field written out again under the person typing keeps their place in it.
  const typing = (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && typeof el.selectionStart === 'number';
  return { own, opener, caret: typing ? [el.selectionStart, el.selectionEnd] : null };
}

function focusOn(selector) {
  const el = selector ? root.querySelector(selector) : null;
  if (el && !el.disabled) el.focus({ preventScroll: true });
  return !!el;
}

/* After a screen changes, the keyboard goes to its heading or its first field,
   unless the screen has already put it somewhere, or the press that changed
   it is still there to hold it. */
const shownAs = () => [S.screen, stepFor(), S.open ? S.selectedId : '', S.missingId || '', S.where.id, S.postedJobId || ''].join('|');
let shown = null;
let armed = false;

function landings() {
  if (S.screen === 'browse') return S.open ? ['#js-back'] : S.missingId ? ['#js-sheet h1'] : ['#js-welcome-title', '#js-count', '#js-where'];
  if (S.screen === 'apply') return ['#js-sheet [data-land]', '#js-sheet h1'];
  if (S.screen === 'post') return ['#js-sheet h1', '#js-head h1'];
  return ['#js-head h1', '#js-sheet h1'];
}

const seen = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[inert]');

function land(force) {
  const at = document.activeElement;
  if (!force && at && at !== document.body && root.contains(at) && seen(at)) return;
  const browsing = S.screen === 'browse' && !S.open && !S.missingId;
  for (const selector of force && browsing ? ['#js-welcome-title', '#js-where'] : landings()) {
    const el = [...root.querySelectorAll(selector)].find(seen);
    if (!el) continue;
    if (!el.matches('a[href], button, input, select, textarea, [tabindex]')) el.tabIndex = -1;
    el.focus({ preventScroll: true });
    return;
  }
}

/* The menu gives the keyboard back to the account button as it closes; a screen chosen from it starts at its title all the same. */
const fromMenu = () => { queueMicrotask(() => land(true)); };

function focusRestore(held) {
  if (!held || root.contains(document.activeElement)) return;
  if (!focusOn(held.own)) { focusOn(held.opener); return; }
  if (!held.caret) return;
  try { document.activeElement.setSelectionRange(held.caret[0], held.caret[1]); } catch { /* not a field with a caret */ }
}

/* Write one part of the screen. A part that names itself with `key` is left
   standing while the key is the same, because the sign-in panel and the bot
   check inside it are frames that would load again; `sync` then writes in
   whatever changed. */
function fill(el, part, pane) {
  const key = part && part.key ? part.key : null;
  if (!key || el.getAttribute('data-key') !== key) {
    el.innerHTML = !part ? '' : pane ? '<div class="js-pane">' + part.html + '</div>' : part.html;
    if (key) el.setAttribute('data-key', key); else el.removeAttribute('data-key');
    const slot = el.querySelector('#js-signin-slot, #js-signpop-slot');
    if (slot) signIn.mount(slot);
    const check = el.querySelector('#js-botcheck-slot');
    if (check) botCheck.mount(check);
  }
  if (part && part.sync) part.sync(el);
}

/* The owner's own role counts its applications from a read made since it was opened, as "Roles you posted" does. */
let counting = null;
function countOwn() {
  const id = S.open && S.selectedId && ownRole(S.selectedId) ? S.selectedId : null;
  if (id && id !== counting) recount();
  counting = id;
}

function render(opts) {
  opts = opts || {};
  normalize();
  countOwn();
  const held = focusHeld();
  const keepList = listEl.scrollTop;
  const keepSheet = sheetEl.scrollTop;
  let filtersEl = document.getElementById('js-filters');
  const keepFilters = filtersEl ? filtersEl.scrollTop : 0;
  const keepFiltersBody = filtersEl ? filtersEl.querySelector('.js-filters__body').scrollTop : 0;

  posted.tidy();
  sent.tidy();
  const sheet = sheetContent();
  const browsing = S.screen === 'browse' || S.screen === 'apply';
  const welcome = S.screen === 'browse' && !sheet && boardEmpty();
  root.toggleAttribute('data-welcome', welcome);
  root.setAttribute('data-screen', S.screen);
  root.setAttribute('data-view', S.screen === 'browse' && !welcome ? S.view : 'list');
  root.setAttribute('data-pane', officePane(!!sheet));
  root.setAttribute('data-step', stepFor());
  root.setAttribute('data-sheet', sheet ? '1' : '0');
  root.setAttribute('data-kind', sheet ? sheet.kind : S.screen);
  root.setAttribute('data-board', board.status);
  root.setAttribute('data-account', signIn.state());
  root.toggleAttribute('data-hold', applyHeld());

  drawHeader();

  let m = null;
  if (browsing) {
    m = model();
    headEl.className = 'js-head';
    if (opts.search) {
      if (!welcome) headEl.querySelector('#js-count').innerHTML = countHTML(m);
      headEl.querySelector('[data-act="search-clear"]').hidden = !opts.search.value;
    } else headEl.innerHTML = welcome ? welcomeHTML() : headHTML(m);
    fill(listEl, { html: listHTML(m) });
  } else {
    const left = officeLeft();
    headEl.className = 'js-head js-head--office';
    headEl.innerHTML = left.head;
    fill(listEl, { html: left.list, key: left.key, sync: left.sync });
  }
  fill(sheetEl, sheet, true);

  const filtersOn = S.filtersOpen && browsing;
  const dialog = accountPanel.dialogLayer();
  const signing = !dialog && !filtersOn ? accountPanel.signInLayer() : null;
  const over = filtersOn ? { html: filtersHTML(m) } : dialog || signing || posted.viewerLayer();
  fill(layerEl, over);
  root.setAttribute('data-layer', filtersOn ? 'filters' : dialog ? 'dialog' : signing ? 'signin' : over ? 'viewer' : '');
  // Behind a dialog, a panel or the résumé nothing takes a press or the keyboard, and Tab goes round what is over it (design §17.24).
  for (const part of root.children) {
    if (part.classList.contains('js-edge')) part.tabIndex = over ? 0 : -1;
    else if (part !== layerEl) part.inert = !!over;
  }
  // The panel left the screen with the header's sign-in; the screen's own place for it takes it back.
  const home = document.getElementById('js-signin') ? null : root.querySelector('#js-signin-slot');
  if (home) signIn.mount(home);

  document.title = titleFor();
  roleDocument.syncHead();

  listEl.scrollTop = opts.listTop ? 0 : keepList;
  sheetEl.scrollTop = opts.sheetTop ? 0 : keepSheet;
  filtersEl = document.getElementById('js-filters');
  if (filtersEl) {
    filtersEl.scrollTop = keepFilters;
    filtersEl.querySelector('.js-filters__body').scrollTop = keepFiltersBody;
  }

  if (S.whereOpen && browsing) {
    const input = document.getElementById('js-where-input');
    if (input) {
      if (whereTall) input.parentElement.style.minHeight = whereTall + 'px';
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
    fitSuggest();
  }

  if (opts.refit) fitPending = true;
  // A map the screen covers keeps its marks and zoom buttons out of the keyboard's way.
  mapWrapEl.inert = !mapVisible();
  if (mapVisible()) renderMap();
  updateHead();
  focusRestore(held);
  postedUi.settle();
  noteBoard();
  const now = shownAs();
  if (armed && shown !== null && now !== shown) queueMicrotask(land);
  shown = now;
}

function drawHeader() {
  topEl.innerHTML = wordmarkHTML() + '<nav class="js-nav" aria-label="Steeple">' + headerHTML('js-top') + '</nav>';
  brandEl.innerHTML = wordmarkHTML();
  navEl.innerHTML = headerHTML('js-nav');
}

/* The role's head stays at the top of the panel; a line under it once text has gone beneath. */
function updateHead() {
  const head = sheetEl.querySelector('.js-role__top');
  if (head) head.classList.toggle('is-under', sheetEl.scrollTop > 0);
}

/* The text of an open role, written in when GET /jobs/{slug} answers. Only
   that part of the sheet changes; the map is not redrawn for it. */
function fillRole(id) {
  loadDetail(id).then((full) => {
    if (full && !job(id)) {
      addJob(full);
      if (router.read().route?.slug === id) { fromAddress(); render(); }
      return;
    }
    const body = document.getElementById('js-role-body');
    const open = sheetEl.querySelector('.js-role');
    if (!body || !open || open.getAttribute('data-role') !== id) return;
    if (full === null) render(); else fillDetail(sheetEl, job(id));
  });
}

/* A role applied for that has left the board is drawn from the application's copy; there is no text to read. */
function fillOpen() {
  if (S.open && (S.screen !== 'applied' || job(S.selectedId))) fillRole(S.selectedId);
}

/* ── the address: every state a person can come back to ─────────────── */

function address() {
  return router.write({
    screen: S.screen,
    openId: S.screen === 'browse' ? (S.missingId || (S.open ? S.selectedId : null)) : null,
    selectedId: S.selectedId,
    applyId: S.screen === 'apply' ? S.applyId : null,
    editId: S.screen === 'post' ? S.postEditId : null,
    jobId: S.postedJobId,
    applicationId: S.postedApplicationId,
    whereId: S.where.id,
    regionId: REGION_ID,
    around: S.where.around,
    filters: S.filters,
    view: S.view,
  });
}

const known = (pairs, keys) => keys.filter((key) => pairs.some((pair) => pair[0] === key));

function fromAddress() {
  const a = router.read();
  const route = a.route || { screen: 'browse' };
  S.where = whereById(a.at, a.around);
  S.filters = {
    role: known(ROLE_LABELS, a.filters.role), employer: known(EMPLOYER_LABELS, a.filters.employer),
    grades: known(GRADE_LABELS, a.filters.grades), hours: known(HOURS_LABELS, a.filters.hours),
    pay: a.filters.pay, housing: a.filters.housing, tradition: a.filters.tradition, query: a.filters.query,
  };
  if (S.filters.employer.indexOf('school') === -1) S.filters.grades = [];
  S.view = a.view;
  S.mapSheet = !!window.history.state?.sheet;
  S.sheetFrom = S.mapSheet ? window.history.state.sheetFrom ?? null : null;
  schoolByGrade = false;
  // A role applied for that has left the board is named by the address before the account's reads can find it.
  S.selectedId = a.selected && (job(a.selected) || route.screen === 'applied') ? a.selected : null;
  S.open = false;
  S.missingId = null;
  S.applyId = null;
  S.postedJobId = route.jobId || null;
  S.postedApplicationId = route.applicationId || null;
  S.postEditId = route.screen === 'post' ? a.edit : null;
  S.screen = route.screen;
  if (S.screen === 'post') post.arrive(S.postEditId, window.history.state?.post, window.history.state?.posting);
  if (S.screen === 'applied') S.open = !!S.selectedId;

  const slug = route.slug;
  if (!slug) return;
  if (!job(slug) && detailState(slug) === 'ready') addJob(detailOf(slug));
  if (job(slug)) {
    S.selectedId = slug;
    if (route.screen === 'apply') S.applyId = slug;
    else S.open = true;
    /* A role outside the region, reached by its own address, opens on the
       national board, where its row is in the list and its pin on the map. */
    const linked = job(slug);
    if (!a.at && !linked.noFixedPlace && !inRegion(linked.state)) S.where = NATION;
  } else {
    S.screen = 'browse';
    if (detailState(slug) === 'missing' || board.status === 'ready') S.missingId = slug;
  }
}

function saveScroll() {
  try {
    window.history.replaceState(Object.assign({}, window.history.state || {}, {
      n: depth, listY: listEl.scrollTop, winY: window.scrollY,
    }), '');
  } catch { /* the address is a convenience; the page still works */ }
}

function closeTransient() {
  S.filtersOpen = false; S.whereOpen = false; filtersBefore = null;
  S.whereBusy = null; S.whereMiss = null; S.dialog = null;
  S.accountOpen = false; S.signInOpen = false;
}

/* push: a new place to come back from. replace: the same place, changed. */
function commit(mode, opts, flags) {
  if (mode === 'push') {
    saveScroll();
    depth += 1;
    fitEntry = !!(opts && opts.refit);
    try { window.history.pushState(Object.assign({ n: depth, fit: fitEntry }, flags || {}), '', address()); } catch { /* see saveScroll */ }
  } else {
    try {
      window.history.replaceState(Object.assign({}, window.history.state || {}, { n: depth }, flags || {}), '', address());
    } catch { /* see saveScroll */ }
  }
  render(opts);
}

window.addEventListener('popstate', (event) => {
  const st = event.state || {};
  depth = st.n || 0;
  const was = S.where.id + '|' + (S.where.around || '');
  const seen = S.open && S.screen === 'browse' ? S.selectedId : S.screen === 'apply' ? S.applyId : null;
  closeTransient();
  postedUi.closeViewer();
  fromAddress();
  if (S.open) revealPin = true;
  /* Back out of, or into, a place the map was taken to: the map goes too. */
  if ((fitEntry || st.fit) && was !== S.where.id + '|' + (S.where.around || '')) fitPending = true;
  fitEntry = !!st.fit;
  /* The role just read stays marked in the list it was opened from. */
  if (seen && !S.selectedId && S.screen === 'browse' && job(seen) && matches(job(seen), S.filters)) {
    S.selectedId = seen;
    try { window.history.replaceState(st, '', address()); } catch { /* see saveScroll */ }
  }
  render();
  // A posting step is drawn from its top, whatever the entry's scroll was when it was left (E22).
  if (isPhone()) window.scrollTo(0, S.screen === 'post' ? 0 : st.winY || 0);
  else if (st.listY != null) listEl.scrollTop = st.listY;
  sheetEl.scrollTop = 0;
  if (S.selectedId && !S.open && S.screen === 'browse' && st.listY == null && st.winY == null) showRow(S.selectedId);
  if (S.open) fillOpen();
  else if (seen && rowOf(seen)) rowOf(seen).focus({ preventScroll: true });
});

/* ── scrolling the list to a role ───────────────────────────────────── */

export function rowOf(id) { return listEl.querySelector('.js-row[data-role="' + CSS.escape(id) + '"]'); }

function listClip() {
  if (isPhone()) return { top: headEl.getBoundingClientRect().bottom, bottom: window.innerHeight };
  const box = listEl.getBoundingClientRect();
  let top = box.top;
  listEl.querySelectorAll('.js-bandwrap').forEach((band) => {
    const rect = band.getBoundingClientRect();
    if (rect.top <= box.top + 1) top = Math.max(top, rect.bottom);
  });
  return { top, bottom: box.bottom };
}

export function inClip(el) {
  const rect = el.getBoundingClientRect();
  const clip = listClip();
  return rect.height > 0 && rect.top >= clip.top - 1 && rect.bottom <= clip.bottom + 1;
}

function scrollListBy(delta) {
  if (isPhone()) window.scrollTo(0, Math.max(0, window.scrollY + delta));
  else listEl.scrollTop += delta;
}

function showRow(id) {
  const row = rowOf(id);
  if (!row || inClip(row)) return;
  const rect = row.getBoundingClientRect();
  const clip = listClip();
  scrollListBy(rect.top - clip.top - (clip.bottom - clip.top - rect.height) / 3);
}

function showAnchor(el) {
  if (!el) return;
  scrollListBy(el.getBoundingClientRect().top - (isPhone() ? headEl.getBoundingClientRect().bottom : listEl.getBoundingClientRect().top));
}

/* Where the board's list was left. The way back to an unchanged board returns to it. */
let boardLeft = null;
const boardKey = () => [S.where.id, S.where.around || '', JSON.stringify(S.filters), S.view].join('|');
const boardShown = () => (S.screen === 'browse' || (S.screen === 'apply' && !isPhone()))
  && (!isPhone() || (!S.open && !S.missingId && S.view === 'list'));

function noteBoard() {
  if (board.status !== 'ready' || !boardShown()) return;
  boardLeft = { key: boardKey(), listY: listEl.scrollTop, winY: window.scrollY };
}

/* ── actions ────────────────────────────────────────────────────────── */

function openRole(id, from) {
  // A row in the list of roles applied for opens the role beside that list.
  const stay = S.screen === 'applied' && from === 'list';
  const replacing = S.open && (S.screen === 'browse' || stay) && !isPhone();
  const was = S.screen;
  closeTransient();
  S.selectedId = id;
  S.open = true;
  S.missingId = null;
  revealPin = true;
  S.screen = stay ? 'applied' : 'browse';
  S.applyId = null;
  commit(replacing ? 'replace' : 'push', { sheetTop: true }, replacing ? null : { opened: true, from: was });
  focusOn('#js-back');
  if (isPhone()) window.scrollTo(0, 0);
  if (!job(id)) return;
  events.roleViewed(id, from || 'list');
  fillRole(id);
}

/* Closing goes back where the role was opened from, so Back after Close
   never reopens it. A role reached by its own address just closes. */
function closeRole() {
  const st = window.history.state || {};
  if (depth > 0 && st.opened) { window.history.back(); return; }
  S.open = false;
  dropFiltered();
  if (S.screen === 'applied') S.selectedId = null;
  closeTransient();
  commit('replace');
  if (S.selectedId) showRow(S.selectedId);
  if (S.selectedId && rowOf(S.selectedId)) rowOf(S.selectedId).focus({ preventScroll: true });
}

function setView(next) {
  if (next === S.view) return;
  if (S.view === 'list') listYBeforeMap = window.scrollY;
  S.view = next;
  closeTransient();
  if (next === 'map' && isPhone()) window.scrollTo(0, 0);
  commit('replace');
  if (next === 'list') {
    if (isPhone()) window.scrollTo(0, listYBeforeMap || 0);
    if (S.selectedId) showRow(S.selectedId);
  }
  events.viewSwitched(next);
}

function setWhere(where, searched, pressed) {
  closeTransient();
  // The sheet's Close returns to the place held before the first mark was pressed.
  if (pressed && !S.mapSheet) S.sheetFrom = { id: S.where.id, around: S.where.around || null };
  if (!pressed) S.sheetFrom = null;
  S.where = where;
  S.mapSheet = !!pressed;
  S.open = false;
  S.missingId = null;
  S.screen = 'browse';
  liftMark = !!pressed && isPhone();
  commit('push', { listTop: true, refit: !!searched }, sheetFlags());
  if (isPhone() && S.view === 'list') window.scrollTo(0, 0);
  if (S.selectedId) showRow(S.selectedId);
}

/* A role the filters have taken out of the list is selected no longer, once it is not open (S1 keeps an open one). */
function dropFiltered() {
  const j = S.screen === 'browse' && !S.open ? job(S.selectedId) : null;
  if (j && !matches(j, S.filters)) S.selectedId = null;
}

/* What Filters held when it opened. Closing it on a different set is one step for Back. */
let filtersBefore = null;
/* Whether "Christian schools" was turned on by pressing a grade, so un-pressing the last grade turns it off. */
let schoolByGrade = false;
const sameFilters = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sheetFlags = () => (S.mapSheet ? { sheet: true, sheetFrom: S.sheetFrom } : null);

// Keep the input mounted for composition, and group a stretch of typing into one Back step.
function search(input) {
  const query = input.value.trim().toWellFormed();
  if (query === S.filters.query) {
    headEl.querySelector('[data-act="search-clear"]').hidden = !input.value;
    return;
  }
  if (S.finding !== 'busy') S.finding = null;
  S.filters.query = query;
  dropFiltered();
  const first = !input.dataset.editing;
  input.dataset.editing = 'true';
  commit(first ? 'push' : 'replace', { listTop: true, search: input }, sheetFlags());
  if (isPhone() && S.view === 'list') window.scrollTo(0, 0);
  if (first) events.filterChanged('query', filterCount(S.filters) + Number(!!query));
}

function openFilters() {
  S.filtersOpen = true;
  S.whereOpen = false;
  filtersBefore = structuredClone(S.filters);
  render();
  focusOn('#js-filters [data-act="filters-close"]');
}

/* Behind Filters everything is inert, so Tab would leave the page; it goes round the panel instead. */
function holdInFilters(event) {
  const panel = document.getElementById('js-filters');
  const stops = panel ? [...panel.querySelectorAll('button:not([disabled]), select')].filter((el) => el.getClientRects().length) : [];
  if (!stops.length) return;
  const at = stops.indexOf(document.activeElement);
  const next = event.shiftKey ? (at <= 0 ? stops.length - 1 : null) : (at === -1 || at === stops.length - 1 ? 0 : null);
  if (next === null) return;
  event.preventDefault();
  stops[next].focus();
}

/* The entry Filters opened on keeps the set it had; the new set is a new entry. */
function closeFilters() {
  const before = filtersBefore;
  filtersBefore = null;
  S.filtersOpen = false;
  if (!before || sameFilters(before, S.filters)) { render(); return; }
  const now = S.filters;
  S.filters = before;
  try { window.history.replaceState(window.history.state, '', address()); } catch { /* see saveScroll */ }
  S.filters = now;
  dropFiltered();
  commit('push', null, sheetFlags());
}

/* Inside Filters a change rewrites the entry; outside it, removing a chip or clearing them is a step of its own. */
function changeFilters(group) {
  if (S.filtersOpen) commit('replace', { listTop: true });
  else commit('push', { listTop: true }, sheetFlags());
  events.filterChanged(group, filterCount(S.filters));
}

function toggleIn(list, key) {
  const i = list.indexOf(key);
  if (i === -1) list.push(key); else list.splice(i, 1);
}

function goScreen(screen, opts, flags) {
  closeTransient();
  S.screen = screen;
  S.open = false;
  S.missingId = null;
  S.postedJobId = null;
  S.postedApplicationId = null;
  if (screen !== 'post') S.postEditId = null;
  commit('push', Object.assign({ sheetTop: true, listTop: true }, opts || {}), flags);
  window.scrollTo(0, 0);
}

/* On desktop the list of roles applied for opens with the newest beside it,
   once, when the list is first shown. */
function settleApplied() {
  if (S.screen !== 'applied' || S.appliedShown || isPhone() || !signIn.ready() || account.status !== 'ready') return;
  S.appliedShown = true;
  const first = applied.openable()[0];
  if (S.open || !first) return;
  S.selectedId = first;
  S.open = true;
  revealPin = true;
  commit('replace', { sheetTop: true });
  fillRole(first);
}

/* What the screens in ui/ may ask of the page. */
const page = {
  render,
  commit,
  closeTransient,
  sheet: sheetEl,
  list: listEl,
  copy: copyText,
  depth: () => depth,
  roleGone(slug) { markGone(slug); },
  reloadBoard() {
    void refresh().then(() => {
      joinBoard();
      render();
    });
  },
  /* The role page instead of the screen that was showing, in the same history entry. */
  toRole(slug) {
    closeTransient();
    S.screen = 'browse'; S.selectedId = slug; S.open = true; S.applyId = null;
    commit('replace', { sheetTop: true });
    fillRole(slug);
  },
  toPosted(id, said) {
    const within = S.screen === 'posted';
    const instead = (S.screen === 'post' && post.step() !== 'published') || (within && !isPhone());
    closeTransient();
    if (said) posted.say(id, said);
    S.screen = 'posted'; S.open = false; S.missingId = null; S.postedJobId = id; S.postedApplicationId = null; S.postEditId = null;
    if (roleById(id)) void loadReceived(id);
    if (instead) commit('replace', { sheetTop: true });
    else commit('push', { sheetTop: true }, within ? { opened: true } : null);
    if (isPhone()) window.scrollTo(0, 0);
  },
  toEdit(id) {
    S.postEditId = id;
    post.arrive(id);
    goScreen('post', null, { post: 'review' });
  },
};

const accountUi = accountPanel.install(page);
const applyUi = apply.install(page);
const sentUi = sent.install(page);
const postUi = post.install(page);
const postedUi = posted.install(page);

function copyText(text) {
  try { if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {}); } catch { /* no clipboard here */ }
}

let suggestedAt = 0;

function redrawSuggestions() {
  const box = document.querySelector('.js-where.is-open');
  if (box) syncSuggest(box);
  fitSuggest();
}

/* On a phone the offers ride in the pinned head, so they end above the keyboard and scroll themselves. */
function fitSuggest() {
  const list = document.getElementById('js-suggest');
  if (!list) return;
  const view = window.visualViewport;
  const bottom = view ? view.offsetTop + view.height : window.innerHeight;
  list.style.maxHeight = Math.max(88, Math.floor(bottom - list.getBoundingClientRect().top - 8)) + 'px';
}

function showSuggestion() {
  const list = document.getElementById('js-suggest');
  const row = document.getElementById('js-suggest-' + S.whereActive);
  if (!list || !row) return;
  const pad = parseFloat(getComputedStyle(list).paddingTop) || 0;
  if (row.offsetTop - pad < list.scrollTop) list.scrollTop = row.offsetTop - pad;
  else if (row.offsetTop + row.offsetHeight + pad > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop + row.offsetHeight + pad - list.clientHeight;
}

/* Text the page could not match: ask the API for the town, once, on a press. */
function lookUp(text) {
  S.whereBusy = text;
  S.whereMiss = null;
  redrawSuggestions();
  jobsApi.findTown(text).catch(() => null).then((place) => {
    if (S.whereBusy !== text) return;
    S.whereBusy = null;
    if (!place) {
      S.whereMiss = text;
      redrawSuggestions();
      return;
    }
    events.whereChanged('near', 'lookup');
    setWhere(whereNearPoint(place), true);
    leaveWhere();
  });
}

/* A place chosen is done with, so the box lets go of the focus; Tab goes on from where it was. */
/* The remote roles' heading is brought to the top of the list, and the keyboard goes with it (design §17.26, T9). */
function showRemote() {
  const heading = document.getElementById('js-remote');
  showAnchor(heading);
  heading?.focus({ preventScroll: true });
}

function leaveWhere() {
  const el = document.activeElement;
  if (el && el.closest('.js-where')) el.blur();
}

function pickSuggestion(item) {
  if (item.lookup) {
    if (S.whereBusy !== item.lookup) lookUp(item.lookup);
    return;
  }
  if (item.remote) {
    S.whereOpen = false;
    if (isFocused()) setWhere(wherePlace(REGION_ID), true); else render();
    if (isPhone() && S.view !== 'list') setView('list');
    showRemote();
    return;
  }
  events.whereChanged(item.where.kind, 'box');
  setWhere(item.where, true);
  leaveWhere();
}

function keepSearch(remove) {
  if (!saveSearch(remove)) {
    document.getElementById('js-count').textContent = 'Couldn’t update your saved search. You can bookmark this page instead.';
    return;
  }
  render();
  focusOn(remove ? '#js-search' : '[data-act="forget-search"]');
}

const ACT = {
  home: () => {
    const there = boardShown();
    const back = !there && boardLeft && boardLeft.key === boardKey() ? boardLeft : null;
    const from = address();
    closeTransient();
    S.screen = 'browse'; S.open = false; S.applyId = null; S.missingId = null;
    // A press that leaves the address as it was adds nothing for Back to undo (design §17.26, T5).
    commit(address() === from ? 'replace' : 'push', { sheetTop: true, listTop: !back && !there });
    window.scrollTo(0, back && isPhone() ? back.winY : 0);
    if (back && !isPhone()) listEl.scrollTop = back.listY;
  },
  skip: () => { land(true); },
  row: (el) => { openRole(el.getAttribute('data-role'), 'list'); },
  close: () => { closeRole(); },
  view: (el) => { setView(el.getAttribute('data-view')); },
  near: () => {
    const j = job(S.selectedId);
    if (!j || j.noFixedPlace) return;
    closeTransient();
    S.where = whereNearTown(townKey(j), j.id);
    S.mapSheet = false;
    S.open = false;
    S.screen = 'browse';
    S.view = 'map';
    commit('push', { refit: true, listTop: true });
    window.scrollTo(0, 0);
    showRow(j.id);
    events.whereChanged('near', 'role');
  },
  deselect: () => { S.selectedId = null; commit('replace'); },
  'where-open': () => {
    whereTall = document.getElementById('js-where')?.offsetHeight ?? 0;
    S.whereOpen = true; S.whereQuery = ''; S.whereActive = 0; S.whereMiss = null; S.filtersOpen = false;
    render();
  },
  'where-pick': (el) => {
    // Rows the typing has just drawn or replaced take no press for 400 ms (E1): it was aimed at what they landed over.
    if (performance.now() - suggestedAt < LANDING_MS) return;
    const item = suggestions(S.whereQuery, S.filters)[Number(el.getAttribute('data-i'))];
    if (item) pickSuggestion(item);
  },
  'where-id': (el) => {
    const where = whereById(el.getAttribute('data-id'));
    events.whereChanged(where.kind, 'list');
    setWhere(where, false, !!el.closest('.js-mapcard'));
  },
  'sheet-close': () => {
    const from = S.sheetFrom;
    if (!from) { ACT['where-out'](); return; }
    const where = whereById(from.id, from.around);
    events.whereChanged(where.kind, 'out');
    setWhere(where);
  },
  'where-out': () => {
    const parent = parentOf(S.where);
    if (!parent) return;
    events.whereChanged(parent.kind, 'out');
    setWhere(parent);
  },
  'find-roles': async () => {
    if (S.finding === 'busy') return;
    S.finding = 'busy';
    render();
    const ok = await refresh();
    S.finding = ok ? 'done' : 'failed';
    if (S.screen !== 'browse' || S.open || S.missingId) return;
    if (ok) joinBoard();
    render({ refit: true });
    if (document.activeElement?.id === 'js-find' || document.activeElement === document.body) focusOn('#js-count');
  },
  'save-search': () => keepSearch(false),
  'forget-search': () => keepSearch(true),
  'search-clear': () => {
    const input = document.getElementById('js-search');
    input.value = '';
    search(input);
    input.focus({ preventScroll: true });
  },
  'filters-open': () => { if (S.filtersOpen) closeFilters(); else openFilters(); },
  'filters-close': () => { closeFilters(); },
  'filters-clear': () => {
    const inside = S.filtersOpen;
    S.filters = { ...emptyFilters(), query: S.filters.query };
    schoolByGrade = false;
    changeFilters('all');
    focusOn(inside ? '#js-filters [data-act="filters-close"]' : '#js-filters-open');
  },
  'filter-toggle': (el) => {
    const group = el.getAttribute('data-group');
    const key = el.getAttribute('data-key');
    toggleIn(S.filters[group], key);
    if (key === 'school') {
      S.filters.grades = [];
      schoolByGrade = false;
    }
    changeFilters(group);
  },
  'filter-grade': (el) => {
    const f = S.filters;
    const key = el.getAttribute('data-key');
    if (f.employer.indexOf('school') === -1) {
      f.employer.push('school');
      f.grades = [key];
      schoolByGrade = true;
    } else {
      toggleIn(f.grades, key);
      if (!f.grades.length && schoolByGrade) {
        f.employer.splice(f.employer.indexOf('school'), 1);
        schoolByGrade = false;
      }
    }
    changeFilters('employer');
  },
  'filter-flag': (el) => { const k = el.getAttribute('data-key'); S.filters[k] = !S.filters[k]; changeFilters(k); },
  'filter-remove': (el) => {
    const at = [...headEl.querySelectorAll('[data-act="filter-remove"]')].indexOf(el);
    const group = el.getAttribute('data-group');
    if (group === 'pay' || group === 'housing') S.filters[group] = false;
    else if (group === 'tradition') S.filters.tradition = '';
    else toggleIn(S.filters[group], el.getAttribute('data-key'));
    if (S.filters.employer.indexOf('school') === -1) {
      S.filters.grades = [];
      schoolByGrade = false;
    }
    changeFilters(group);
    const left = [...headEl.querySelectorAll('[data-act="filter-remove"]')];
    (left[at] || left[at - 1] || document.getElementById('js-filters-open'))?.focus({ preventScroll: true });
  },
  'show-remote': () => {
    if (isPhone() && S.view !== 'list') setView('list');
    showRemote();
  },
  reload: () => { boot(); },
  'role-retry': () => {
    const body = document.getElementById('js-role-body');
    if (body) body.innerHTML = '';
    fillRole(S.selectedId);
  },
  apply: () => {
    closeTransient();
    S.screen = 'apply';
    S.applyId = S.selectedId;
    // "Browse roles" on "Application sent" goes back past the role to the board it was opened from.
    commit('push', { sheetTop: true }, { boardBack: window.history.state?.opened ? 2 : 0 });
    window.scrollTo(0, 0);
    applyUi.settle();
  },
  'apply-back': () => {
    if (depth > 0) { window.history.back(); return; }
    S.screen = 'browse'; S.selectedId = S.applyId; S.open = true; S.applyId = null;
    commit('replace', { sheetTop: true });
    window.scrollTo(0, 0);
    fillRole(S.selectedId);
  },
  applied: () => {
    S.selectedId = null;
    S.appliedShown = false;
    goScreen('applied');
    settleApplied();
    fromMenu();
  },
  posted: () => {
    goScreen('posted');
    fromMenu();
  },
  post: () => {
    S.postEditId = null;
    post.begin();
    goScreen('post', null, { post: post.step(), posting: post.posting() });
  },
  'account-reload': () => { void loadAccount(); },
  ...accountUi.actions,
  ...applyUi.actions,
  ...sentUi.actions,
  ...postUi.actions,
  ...postedUi.actions,
  share: () => {
    const j = job(S.selectedId);
    if (j) shareRole(j, copyText);
  },
  'apply-done': () => {
    const back = window.history.state?.boardBack;
    if (back && depth >= back) { window.history.go(-back); return; }
    closeTransient();
    S.screen = 'browse'; S.selectedId = S.applyId; S.open = false; S.applyId = null;
    dropFiltered();
    commit('replace', { sheetTop: true });
    window.scrollTo(0, 0);
    if (S.selectedId) showRow(S.selectedId);
    if (S.selectedId && rowOf(S.selectedId)) rowOf(S.selectedId).focus({ preventScroll: true });
  },
};

/* The second press of a double-click on a button that opened a panel would shut it again, or land on what it opened. */
const OPENERS = new Set(['filters-open', 'signin-open', 'account-menu', 'where-open']);
let justOpened = false;

function listen() {
  document.addEventListener('click', (event) => {
    if (event.detail > 1 && justOpened) {
      event.stopPropagation();
      event.preventDefault();
    } else if (event.detail <= 1) justOpened = false;
  }, { capture: true });

  root.addEventListener('click', (event) => {
    const el = event.target.closest('[data-act]');
    if (!el || !root.contains(el) || el.disabled) return;
    if (el.tagName === 'A') {
      // A link opened in a new tab or window is the browser's to follow.
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
    }
    const name = el.getAttribute('data-act');
    const act = ACT[name];
    const layers = () => [S.filtersOpen, S.signInOpen, S.accountOpen, S.whereOpen];
    const before = layers();
    if (act) act(el);
    justOpened = event.detail === 1 && OPENERS.has(name) && layers().some((open, i) => open && !before[i]);
  });

  // A press beside the résumé puts it away, and the keyboard stays on the résumé's button.
  document.addEventListener('pointerdown', (event) => {
    if (root.getAttribute('data-layer') !== 'viewer' || event.target.closest?.('#js-viewer')) return;
    event.preventDefault();
    postedUi.closeViewer();
  }, { capture: true });

  document.addEventListener('click', (event) => {
    accountUi.pressed(event.target);
    if (S.whereOpen && !event.target.closest('.js-where')) { S.whereOpen = false; render(); }
    // A chip pressed inside Filters has been written out again by the time this runs.
    if (S.filtersOpen && event.target.isConnected && !event.target.closest('#js-filters, #js-filters-open')) {
      closeFilters();
      const at = document.activeElement;
      if (!at || at === document.body || !root.contains(at)) focusOn('#js-filters-open');
    }
  });

  // A suggestion pressed keeps the focus in the Where box, as the posting form's lists do.
  headEl.addEventListener('mousedown', (event) => {
    if (event.target.closest('#js-suggest')) event.preventDefault();
  });
  for (const kind of ['pointerdown', 'keydown']) document.addEventListener(kind, () => { armed = true; }, { capture: true });
  listEl.addEventListener('scroll', noteBoard, { passive: true });
  window.addEventListener('scroll', noteBoard, { passive: true });

  headEl.addEventListener('focusout', (event) => {
    if (event.target.id === 'js-search') delete event.target.dataset.editing;
  });

  root.addEventListener('input', (event) => {
    if (event.target.id === 'js-search') {
      search(event.target);
      return;
    }
    if (event.target.id !== 'js-where-input') {
      if (!applyUi.input(event.target) && !sentUi.input(event.target) && !postUi.input(event.target)) postedUi.input(event.target);
      return;
    }
    S.whereQuery = event.target.value;
    S.whereActive = 0;
    S.whereBusy = null;
    S.whereMiss = null;
    redrawSuggestions();
    suggestedAt = performance.now();
  });

  root.addEventListener('change', (event) => {
    if (event.target.id === 'js-area') {
      const place = whereById(event.target.value);
      events.whereChanged(place.kind, 'list');
      setWhere(place, true);
      return;
    }
    if (event.target.id !== 'js-tradition') {
      if (!applyUi.change(event.target)) sentUi.change(event.target);
      return;
    }
    S.filters.tradition = event.target.value;
    changeFilters('tradition');
  });

  document.addEventListener('keydown', (event) => {
    // A frame still loading drops the keyboard it was handed; Tab from nowhere goes back into what is open.
    if (event.key === 'Tab' && root.getAttribute('data-layer') && !layerEl.contains(document.activeElement)) {
      event.preventDefault();
      focusLayerEnd(!event.shiftKey);
      return;
    }
    if (event.target.id === 'js-search' && !event.isComposing) {
      if (event.key === 'Escape' && event.target.value) {
        event.preventDefault();
        ACT['search-clear']();
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        event.target.blur();
        if (root.hasAttribute('data-welcome')) ACT['find-roles']();
        else land();
        return;
      }
    }
    if (accountUi.keydown(event) || sentUi.keydown(event)) return;
    // An open list in the posting form takes its own Escape first.
    if (event.key === 'Escape' && postUi.keydown(event)) return;
    if (event.key === 'Escape') {
      if (S.dialog) {
        ACT['dialog-close']();
      } else if (postedUi.closeViewer()) {
        return;
      } else if (S.filtersOpen) {
        closeFilters();
      } else if (S.whereOpen) {
        closeTransient();
        render();
      } else if (S.open && (S.screen === 'browse' || S.screen === 'applied')) {
        closeRole();
      }
      return;
    }
    if (postUi.keydown(event) || postedUi.keydown(event)) return;
    if (event.key === 'Tab' && S.filtersOpen) { holdInFilters(event); return; }
    if (event.target.id !== 'js-where-input') return;
    if (event.key === 'Tab') {
      // The list closes once the keyboard has gone on, so Tab lands where it would with the list shut.
      window.setTimeout(() => {
        if (!S.whereOpen || document.activeElement?.closest('.js-where')) return;
        closeTransient();
        render();
      }, 0);
      return;
    }
    const items = suggestions(S.whereQuery, S.filters);
    if (event.key === 'Enter' && items[S.whereActive]) {
      event.preventDefault();
      pickSuggestion(items[S.whereActive]);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      S.whereActive = Math.max(0, Math.min(items.length - 1, S.whereActive + step));
      redrawSuggestions();
      showSuggestion();
    }
  });

  sheetEl.addEventListener('scroll', updateHead, { passive: true });

  let wasPhone = isPhone();
  let wasStacked = isStacked();
  window.addEventListener('resize', () => {
    if (isPhone() !== wasPhone) {
      wasPhone = isPhone();
      wasStacked = isStacked();
      render({ refit: true });
    } else if (isStacked() !== wasStacked) {
      wasStacked = isStacked();
      revealPin = S.open;
      render();
    } else fitSheet();
    fitSuggest();
  });
  window.visualViewport?.addEventListener('resize', fitSuggest);

  signIn.onState((standing) => {
    root.setAttribute('data-account', standing);
    root.toggleAttribute('data-hold', applyHeld());
    if (S.screen !== 'browse' || S.signInOpen) render();
    else {
      const held = focusHeld();
      drawHeader();
      focusRestore(held);
    }
    accountUi.signInChanged(standing);
    applyUi.signedIn();
    postUi.signInChanged();
    settleApplied();
  });
  onReturningChange(() => root.toggleAttribute('data-hold', applyHeld()));
  // What the role page says, and both lists, follow what the account holds.
  onAccountChange(() => {
    render();
    applyUi.settle();
    sentUi.settle();
    postUi.accountChanged();
    settleApplied();
  });
}

/* Wait for the board before requesting tiles. An empty board has no map. */
async function boot() {
  const slug = router.read().route?.slug;
  const reading = load();
  render({ refit: true });
  await Promise.all([reading, slug ? loadDetail(slug) : null]);
  joinBoard();
  fromAddress();
  revealPin = S.open;
  commit('replace', { refit: true });
  applyUi.settle();
  settleApplied();
  if (S.selectedId && !isPhone()) showRow(S.selectedId);
  fillOpen();
  if (board.status === 'ready' && S.screen === 'browse') events.boardViewed(board.jobs.length);
  if (S.open) events.roleViewed(S.selectedId, 'address');
}

/* Tab past either end of a dialog or panel lands on an edge beside it, which hands the keyboard to the panel's other end. */
function focusLayerEnd(first) {
  const all = [...layerEl.querySelectorAll('a[href], button, input, select, textarea, iframe, [tabindex]')]
    .filter((el) => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length > 0);
  const el = (first ? all[0] : all[all.length - 1]) ?? layerEl.querySelector('[role="dialog"]');
  el?.focus({ preventScroll: true });
}

/* The frame index.html and the API's role page share: the header's items come
   before the list in the keyboard's order, as they are on screen, and the
   list, the role and the map are the page's main content. */
function frame() {
  brandEl.after(navEl);
  const main = document.createElement('main');
  main.className = 'js-main';
  main.id = 'js-main';
  headEl.parentNode.before(main);
  main.append(headEl.parentNode, sheetEl.parentNode);
  for (const last of [false, true]) {
    const edge = document.createElement('span');
    edge.className = 'js-sr js-edge';
    edge.tabIndex = -1;
    edge.addEventListener('focus', () => { focusLayerEnd(last); });
    if (last) layerEl.after(edge); else layerEl.before(edge);
  }
  skipEl.type = 'button';
  skipEl.className = 'js-skip';
  skipEl.setAttribute('data-act', 'skip');
  skipEl.textContent = 'Skip to content';
  root.prepend(skipEl);
}

export function start() {
  try { window.history.scrollRestoration = 'manual'; } catch { /* the default still works */ }
  frame();
  router.resolveGoto();
  depth = (window.history.state && window.history.state.n) || 0;
  listen();
  signIn.watchSession();
  return boot();
}

export const probeState = () => ({ depth, sheetEl, listEl, mapEl, mapOverEl });
