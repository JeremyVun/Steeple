// The page: state to screen, the address, and what each press does. Role
// titles on the left, always; the map on the right is the way to focus, and
// what is pressed on it narrows the list. A role opens as a panel beside the
// list with the map still in view. Every state a person can return to has an
// address, so the browser's Back button works.

import * as session from '@steeple-data/session.js';

import * as roleDocument from './core/roleDocument.js';
import * as router from './core/router.js';
import { account, joinBoard, load as loadAccount, loadReceived, onChange as onAccountChange, roleById } from './data/account.js';
import {
  NATION, REGION_ID, addJob, board, detailOf, detailState, inRegion, inWhere, load, loadDetail, parentOf, refresh,
  townKey, whereById, whereNearPoint, whereNearTown, wherePlace, whereTown, whereTowns,
} from './data/board.js';
import * as events from './data/events.js';
import * as jobsApi from './data/jobsApi.js';
import { emptyFilters, filterCount, placed, suggestions } from './data/listing.js';
import { EMPLOYER_LABELS, GRADE_LABELS, HOURS_LABELS, ROLE_LABELS } from './data/vocab.js';
import { S, isFocused, isPhone, isStacked, isTowns, job, model } from './state.js';
import { filtersHTML, headHTML, listHTML, navHTML, suggestHTML, wordmarkHTML } from './ui/browse.js';
import * as mapView from './ui/map.js';
import { leftOut, mapOverHTML } from './ui/mapOver.js';
import * as accountPanel from './ui/accountPanel.js';
import * as applied from './ui/applied.js';
import * as apply from './ui/apply.js';
import * as botCheck from './ui/botCheck.js';
import { officeLeft, officePane, officeSheet, officeStep } from './ui/office.js';
import * as post from './ui/post.js';
import * as posted from './ui/posted.js';
import { missingHTML, roleBodyHTML, roleHTML } from './ui/role.js';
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

let depth = 0;
let mapFrameKey = null;
let fitPending = true;
let fitEntry = false;
let revealPin = false;
let listYBeforeMap = 0;

/* ── render ─────────────────────────────────────────────────────────── */

/* On desktop an open role is a panel beside the list; the map stays in view. */
export function roleBeside() { return !isPhone() && root.getAttribute('data-kind') === 'role'; }

export function mapVisible() {
  if (isPhone()) return root.getAttribute('data-pane') === 'left' && root.getAttribute('data-view') === 'map';
  return root.getAttribute('data-sheet') !== '1' || roleBeside();
}

function renderMap() {
  const m = model();
  mapOverEl.innerHTML = mapOverHTML(m);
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
    onPlace: (id) => { events.mapFocused('place', mapView.level()); setWhere(wherePlace(id)); },
    onTown: (key) => { events.mapFocused('town', mapView.level()); setWhere(whereTown(key)); },
    onTowns: (keys) => { events.mapFocused('towns', mapView.level()); setWhere(whereTowns(keys)); },
    onPin: (id) => { openRole(id, 'map'); },
  });
  mapView.render({
    where: S.where,
    kept: placed(S.filters),
    hidden: leftOut(m),
    frame,
    selectedId: S.selectedId,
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
  }, needFit, revealPin && (left > 0 || under > 0));
  revealPin = false;
}

function normalize() {
  if (S.selectedId && !job(S.selectedId)) S.selectedId = null;
  if (!S.selectedId) S.open = false;
  if (S.screen === 'apply' && !job(S.applyId)) S.screen = 'browse';
  if (S.screen === 'post' && !S.post) post.arrive(S.postEditId);
}

/** @returns {{key:string|null, html:string, kind:string, sync?:(el:HTMLElement)=>void}|null} */
function sheetContent() {
  if (S.screen !== 'browse' && S.screen !== 'applied') return { ...officeSheet(), kind: S.screen };
  // A role opened from the list of roles applied for is the same panel, with the map beside it.
  const own = S.screen === 'applied' ? officeSheet() : null;
  if (own) return { ...own, kind: S.screen };
  if (S.missingId && S.screen === 'browse') return { key: null, html: missingHTML(), kind: 'missing' };
  if (S.open && S.selectedId) return { key: null, html: roleHTML(job(S.selectedId)), kind: 'role' };
  if (S.screen === 'applied') return null;
  /* A role the API printed stays in the sheet until the board has been read. */
  return roleDocument.printedSheet(router.read().route?.slug, board.status);
}

export const stepFor = officeStep;

function titleFor() {
  const open = job(S.screen === 'apply' ? S.applyId : S.open ? S.selectedId : null);
  const place = S.where.kind === 'nation' ? 'the United States' : S.where.label.replace(/^Near /, 'near ');
  if (S.screen === 'post') return (post.isEdit() ? 'Edit the role' : 'Post a role') + ' | Steeple';
  if (S.screen === 'posted') return 'Roles you posted | Steeple';
  if (S.screen === 'applied') return 'Roles you applied for | Steeple';
  return open ? open.title + ' at ' + open.employer + ' | Steeple' : 'Steeple: ministry roles in ' + place;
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
  const opener = el.closest('.js-send') ? '#js-send' : el.closest('#js-filters') ? '#js-filters-open'
    : el.closest('.js-where') ? '#js-where' : el.closest('#js-dialog') ? '#js-delete-account' : null;
  // A field written out again under the person typing keeps their place in it.
  const typing = (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && typeof el.selectionStart === 'number';
  return { own, opener, caret: typing ? [el.selectionStart, el.selectionEnd] : null };
}

function focusOn(selector) {
  const el = selector ? root.querySelector(selector) : null;
  if (el && !el.disabled) el.focus({ preventScroll: true });
  return !!el;
}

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
    const slot = el.querySelector('#js-signin-slot');
    if (slot) signIn.mount(slot);
    const check = el.querySelector('#js-botcheck-slot');
    if (check) botCheck.mount(check);
  }
  if (part && part.sync) part.sync(el);
}

function render(opts) {
  opts = opts || {};
  normalize();
  const held = focusHeld();
  const keepList = listEl.scrollTop;
  const keepSheet = sheetEl.scrollTop;
  let filtersEl = document.getElementById('js-filters');
  const keepFilters = filtersEl ? filtersEl.scrollTop : 0;
  const keepFiltersBody = filtersEl ? filtersEl.querySelector('.js-filters__body').scrollTop : 0;

  posted.tidy();
  const sheet = sheetContent();
  const browsing = S.screen === 'browse' || S.screen === 'apply';
  root.setAttribute('data-screen', S.screen);
  root.setAttribute('data-view', S.screen === 'browse' ? S.view : 'list');
  root.setAttribute('data-pane', officePane(!!sheet));
  root.setAttribute('data-step', stepFor());
  root.setAttribute('data-sheet', sheet ? '1' : '0');
  root.setAttribute('data-kind', sheet ? sheet.kind : S.screen);
  root.setAttribute('data-board', board.status);
  root.setAttribute('data-account', signIn.state());

  topEl.innerHTML = wordmarkHTML() + '<nav class="js-nav" aria-label="Steeple">' + navHTML('js-top') + '</nav>';
  brandEl.innerHTML = wordmarkHTML();
  navEl.innerHTML = navHTML('js-nav');

  let m = null;
  if (browsing) {
    m = model();
    headEl.className = 'js-head';
    headEl.innerHTML = headHTML(m);
    fill(listEl, { html: listHTML(m) });
  } else {
    const left = officeLeft();
    headEl.className = 'js-head js-head--office';
    headEl.innerHTML = left.head;
    fill(listEl, { html: left.list, key: left.key, sync: left.sync });
  }
  fill(sheetEl, sheet, true);

  const filtersOn = S.filtersOpen && S.screen === 'browse';
  const dialog = accountPanel.dialogLayer();
  const over = filtersOn ? { html: filtersHTML(m) } : dialog || posted.viewerLayer();
  fill(layerEl, over);
  root.setAttribute('data-layer', filtersOn ? 'filters' : dialog ? 'dialog' : over ? 'viewer' : '');
  // Behind the dialog nothing takes a press or the keyboard.
  for (const part of [topEl, headEl.parentNode, sheetEl.parentNode]) part.inert = !!dialog;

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
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  if (opts.refit) fitPending = true;
  if (mapVisible()) renderMap();
  updateStick();
  focusRestore(held);
  postedUi.settle();
}

function updateStick() {
  const stick = sheetEl.querySelector('.js-stick');
  const inline = document.getElementById('js-apply');
  if (stick) stick.classList.toggle('is-shown', !!inline && inline.getBoundingClientRect().bottom < 0);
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
    if (full === null) render(); else body.innerHTML = roleBodyHTML(job(id));
  });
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
    pay: a.filters.pay, housing: a.filters.housing, tradition: a.filters.tradition,
  };
  if (S.filters.employer.indexOf('school') === -1) S.filters.grades = [];
  S.view = a.view;
  S.selectedId = a.selected && job(a.selected) ? a.selected : null;
  S.open = false;
  S.missingId = null;
  S.applyId = null;
  S.postedJobId = route.jobId || null;
  S.postedApplicationId = route.applicationId || null;
  S.postEditId = route.screen === 'post' ? a.edit : null;
  S.screen = route.screen;
  if (S.screen === 'post') post.arrive(S.postEditId, window.history.state?.post);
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
  S.filtersOpen = false; S.whereOpen = false; S.sendOpen = false; S.sendSaid = null;
  S.whereBusy = null; S.whereMiss = null; S.dialog = null;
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
  const seen = S.open && S.screen === 'browse' ? S.selectedId : null;
  closeTransient();
  postedUi.closeViewer();
  fromAddress();
  if (S.open) revealPin = true;
  /* Back out of, or into, a place the map was taken to: the map goes too. */
  if ((fitEntry || st.fit) && was !== S.where.id + '|' + (S.where.around || '')) fitPending = true;
  fitEntry = !!st.fit;
  /* The role just read stays marked in the list it was opened from. */
  if (seen && !S.selectedId && S.screen === 'browse' && job(seen)) {
    S.selectedId = seen;
    try { window.history.replaceState(st, '', address()); } catch { /* see saveScroll */ }
  }
  render();
  if (isPhone()) window.scrollTo(0, st.winY || 0);
  else if (st.listY != null) listEl.scrollTop = st.listY;
  sheetEl.scrollTop = 0;
  if (S.selectedId && !S.open && S.screen === 'browse' && st.listY == null && st.winY == null) showRow(S.selectedId);
  if (S.open) fillRole(S.selectedId);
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

/* ── actions ────────────────────────────────────────────────────────── */

function openRole(id, from) {
  // A row in the list of roles applied for opens the role beside that list.
  const stay = S.screen === 'applied' && from === 'list';
  const replacing = S.open && (S.screen === 'browse' || stay) && !isPhone();
  closeTransient();
  S.selectedId = id;
  S.open = true;
  S.missingId = null;
  revealPin = true;
  S.screen = stay ? 'applied' : 'browse';
  S.applyId = null;
  commit(replacing ? 'replace' : 'push', { sheetTop: true }, replacing ? null : { opened: true });
  focusOn('#js-back');
  if (isPhone()) window.scrollTo(0, 0);
  events.roleViewed(id, from || 'list');
  fillRole(id);
}

/* Closing goes back where the role was opened from, so Back after Close
   never reopens it. A role reached by its own address just closes. */
function closeRole() {
  const st = window.history.state || {};
  if (depth > 0 && st.opened) { window.history.back(); return; }
  S.open = false;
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

function setWhere(where, searched) {
  closeTransient();
  S.where = where;
  S.open = false;
  S.missingId = null;
  S.screen = 'browse';
  commit('push', { listTop: true, refit: !!searched });
  if (isPhone() && S.view === 'list') window.scrollTo(0, 0);
  if (S.selectedId) showRow(S.selectedId);
}

function changeFilters(group) {
  commit('replace', { listTop: true });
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
  sheet: sheetEl,
  list: listEl,
  copy: copyText,
  depth: () => depth,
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
    const instead = S.screen === 'post' || (within && !isPhone());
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
const postUi = post.install(page);
const postedUi = posted.install(page);

function copyText(text) {
  try { if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {}); } catch { /* no clipboard here */ }
}

function showMenu() {
  const menu = document.getElementById('js-send-menu');
  if (menu) menu.scrollIntoView({ block: 'nearest' });
}

function redrawSuggestions() {
  const list = document.getElementById('js-suggest');
  if (list) list.innerHTML = suggestHTML();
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
  });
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
    showAnchor(document.getElementById('js-remote'));
    return;
  }
  events.whereChanged(item.where.kind, 'box');
  setWhere(item.where, true);
}

const ACT = {
  home: () => {
    closeTransient();
    S.screen = 'browse'; S.open = false; S.applyId = null; S.missingId = null;
    commit('push', { sheetTop: true });
    window.scrollTo(0, 0);
  },
  row: (el) => { openRole(el.getAttribute('data-role'), 'list'); },
  close: () => { closeRole(); },
  view: (el) => { setView(el.getAttribute('data-view')); },
  near: () => {
    const j = job(S.selectedId);
    if (!j || j.noFixedPlace) return;
    closeTransient();
    S.where = whereNearTown(townKey(j), j.id);
    S.open = false;
    S.screen = 'browse';
    S.view = 'map';
    commit('push', { refit: true, listTop: true });
    window.scrollTo(0, 0);
    showRow(j.id);
    events.whereChanged('near', 'role');
  },
  deselect: () => { S.selectedId = null; commit('replace'); },
  'where-open': () => { S.whereOpen = true; S.whereQuery = ''; S.whereActive = 0; S.whereMiss = null; S.filtersOpen = false; render(); },
  'where-pick': (el) => {
    const item = suggestions(S.whereQuery)[Number(el.getAttribute('data-i'))];
    if (item) pickSuggestion(item);
  },
  'where-id': (el) => {
    const where = whereById(el.getAttribute('data-id'));
    events.whereChanged(where.kind, 'list');
    setWhere(where);
  },
  'where-out': () => {
    const parent = parentOf(S.where);
    if (!parent) return;
    events.whereChanged(parent.kind, 'out');
    setWhere(parent);
  },
  'filters-open': () => {
    S.filtersOpen = !S.filtersOpen;
    S.whereOpen = false;
    render();
    if (S.filtersOpen) focusOn('#js-filters [data-act="filters-close"]');
  },
  'filters-close': () => { S.filtersOpen = false; render(); },
  'filters-clear': () => { S.filters = emptyFilters(); changeFilters('all'); },
  'filter-toggle': (el) => {
    const group = el.getAttribute('data-group');
    const key = el.getAttribute('data-key');
    toggleIn(S.filters[group], key);
    if (key === 'school') S.filters.grades = [];
    changeFilters(group);
  },
  'filter-grade': (el) => {
    const f = S.filters;
    const on = f.employer.indexOf('school') !== -1;
    if (!on) { f.employer.push('school'); f.grades = [el.getAttribute('data-key')]; } else toggleIn(f.grades, el.getAttribute('data-key'));
    changeFilters('employer');
  },
  'filter-flag': (el) => { const k = el.getAttribute('data-key'); S.filters[k] = !S.filters[k]; changeFilters(k); },
  'filter-remove': (el) => {
    const group = el.getAttribute('data-group');
    if (group === 'pay' || group === 'housing') S.filters[group] = false;
    else if (group === 'tradition') S.filters.tradition = '';
    else toggleIn(S.filters[group], el.getAttribute('data-key'));
    if (S.filters.employer.indexOf('school') === -1) S.filters.grades = [];
    changeFilters(group);
  },
  'show-remote': () => {
    if (isPhone() && S.view !== 'list') setView('list');
    showAnchor(document.getElementById('js-remote'));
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
    S.apply = null;
    commit('push', { sheetTop: true });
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
  },
  posted: () => { goScreen('posted'); },
  post: () => {
    S.postEditId = null;
    post.begin();
    goScreen('post', null, { post: post.step() });
  },
  'sign-out': () => { session.signOut(); },
  'account-reload': () => { void loadAccount(); },
  ...accountUi.actions,
  ...applyUi.actions,
  ...postUi.actions,
  ...postedUi.actions,
  'send-toggle': () => { S.sendOpen = !S.sendOpen; S.sendSaid = null; render(); showMenu(); },
  'send-copy': () => {
    copyText(router.roleAddress(S.selectedId));
    S.sendSaid = 'copy';
    render();
    events.roleShared(S.selectedId, 'copyLink');
  },
  'send-email': () => {
    S.sendSaid = S.sendSaid === 'email' || S.sendSaid === 'email-copied' ? null : 'email';
    render();
    showMenu();
  },
  'send-draft-copy': () => {
    const j = job(S.selectedId);
    copyText(j.title + ' at ' + j.employer + '\n' + router.roleAddress(j.id));
    S.sendSaid = 'email-copied';
    render();
    events.roleShared(j.id, 'copyMessage');
  },
  'send-print': () => {
    S.sendSaid = 'print';
    render();
    events.roleShared(S.selectedId, 'print');
    /* A driven browser has no one to dismiss the print window. */
    if (!navigator.webdriver) window.setTimeout(() => { window.print(); }, 60);
  },
};

function listen() {
  root.addEventListener('click', (event) => {
    const el = event.target.closest('[data-act]');
    if (!el || !root.contains(el) || el.disabled) return;
    if (el.tagName === 'A') {
      // A link opened in a new tab or window is the browser's to follow.
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
    }
    const act = ACT[el.getAttribute('data-act')];
    if (act) act(el);
  });

  document.addEventListener('click', (event) => {
    if (S.whereOpen && !event.target.closest('.js-where')) { S.whereOpen = false; render(); }
    if (S.sendOpen && !event.target.closest('.js-send')) { S.sendOpen = false; S.sendSaid = null; render(); }
  });

  root.addEventListener('input', (event) => {
    if (event.target.id !== 'js-where-input') {
      if (!applyUi.input(event.target) && !postUi.input(event.target)) postedUi.input(event.target);
      return;
    }
    S.whereQuery = event.target.value;
    S.whereActive = 0;
    S.whereBusy = null;
    S.whereMiss = null;
    redrawSuggestions();
  });

  root.addEventListener('change', (event) => {
    if (event.target.id !== 'js-tradition') {
      applyUi.change(event.target);
      return;
    }
    S.filters.tradition = event.target.value;
    changeFilters('tradition');
  });

  document.addEventListener('keydown', (event) => {
    // An open list in the posting form takes its own Escape first.
    if (event.key === 'Escape' && postUi.keydown(event)) return;
    if (event.key === 'Escape') {
      if (S.dialog) {
        ACT['dialog-close']();
      } else if (postedUi.closeViewer()) {
        return;
      } else if (S.whereOpen || S.filtersOpen || S.sendOpen) {
        closeTransient();
        render();
      } else if (S.open && (S.screen === 'browse' || S.screen === 'applied')) {
        closeRole();
      }
      return;
    }
    if (postUi.keydown(event) || postedUi.keydown(event)) return;
    if (event.target.id !== 'js-where-input') return;
    const items = suggestions(S.whereQuery);
    if (event.key === 'Enter' && items[S.whereActive]) {
      event.preventDefault();
      pickSuggestion(items[S.whereActive]);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      S.whereActive = Math.max(0, Math.min(items.length - 1, S.whereActive + step));
      redrawSuggestions();
    }
  });

  window.addEventListener('scroll', updateStick, { passive: true });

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
    }
  });

  signIn.onState((standing) => {
    root.setAttribute('data-account', standing);
    if (S.screen !== 'browse') render();
    applyUi.signedIn();
    postUi.signInChanged();
    settleApplied();
  });
  // What the role page says, and both lists, follow what the account holds.
  onAccountChange(() => {
    render();
    applyUi.settle();
    postUi.accountChanged();
    settleApplied();
  });
}

/* Read the board, then show what the address asks for. The frame and the map
   are drawn first, so the map has its tiles before any role arrives. */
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
  if (S.open) fillRole(S.selectedId);
  if (board.status === 'ready' && S.screen === 'browse') events.boardViewed(board.jobs.length);
  if (S.open) events.roleViewed(S.selectedId, 'address');
}

export function start() {
  try { window.history.scrollRestoration = 'manual'; } catch { /* the default still works */ }
  router.resolveGoto();
  depth = (window.history.state && window.history.state.n) || 0;
  listen();
  signIn.watchSession();
  return boot();
}

export const probeState = () => ({ depth, sheetEl, listEl, mapEl, mapOverEl });
