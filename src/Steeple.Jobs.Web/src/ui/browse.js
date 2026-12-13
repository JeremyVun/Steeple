// The board: the header, the Where box, the count line, the filter panel and
// the list. Markup, class names and wording are the prototype's
// (docs/backlog/job-board/comps/s/js-app.js).

import { appliedTo } from '../data/account.js';
import { NATION, REGION, REGION_ID, board, inPhrase, parentOf, theName, whereById } from '../data/board.js';
import {
  activeFilters, countIn, emptyFilters, filterCount, nearestPlaces, suggestions, traditions,
} from '../data/listing.js';
import {
  EMPLOYER_LABELS, GRADE_LABELS, HOURS_LABELS, ROLE_LABELS, cap, esc, hoursLabel, payShort, plural, townState,
} from '../data/vocab.js';
import * as router from '../core/router.js';
import { S, boardEmpty, isFocused, isHome } from '../state.js';
import { ICON } from './icons.js';

const SPARSE = 8;

/* "Employer, Town, ST", the town printed even when the employer's name carries it (RoleText.Who). */
export function placeTail(j) {
  return ', ' + townState(j.city, j.state);
}

export function whoLine(j) {
  if (j.noFixedPlace) return j.employer + (j.city ? '. Remote, head office in ' + townState(j.city, j.state) + '.' : '. Remote.');
  return j.city ? j.employer + placeTail(j) : j.employer;
}

function boardAddress(whereId) {
  return router.write({
    screen: 'browse', whereId, regionId: REGION_ID, filters: S.filters, view: S.view, selectedId: S.selectedId,
  });
}

export function wordmarkHTML() {
  return '<button type="button" class="wordmark js-wordmark" data-act="home" aria-label="Steeple, browse roles">'
    + ICON.steeple + '<span>Steeple</span></button>';
}

/* What the open Where box offers for the text typed, and what it says when it offers nothing. */
function offered() {
  const q = S.whereQuery.trim();
  if (q && S.whereMiss === q) return { items: [], say: 'Couldn’t find that town. Check the spelling, or try a state.' };
  const items = suggestions(S.whereQuery, S.filters);
  return { items, say: items.length ? '' : 'No matching place. Keep typing a town or state.' };
}

function optionsHTML(items) {
  return items.map((item, i) => {
    const busy = item.lookup && S.whereBusy === item.lookup;
    return '<li class="js-suggest__item' + (i === S.whereActive ? ' is-active' : '') + '" id="js-suggest-' + i + '" role="option" aria-selected="'
      + (i === S.whereActive) + '"' + (busy ? ' aria-disabled="true"' : '') + ' data-act="where-pick" data-i="' + i + '"><span>' + esc(item.name) + '</span>'
      + '<span class="js-suggest__note">' + esc(busy ? 'Searching' : item.note) + '</span></li>';
  }).join('');
}

/** Write the open Where box's offers in place, with what the box tells a screen reader about them. */
export function syncSuggest(box) {
  const { items, say } = offered();
  const list = box.querySelector('#js-suggest-list');
  list.innerHTML = optionsHTML(items);
  list.hidden = !items.length;
  box.querySelector('#js-suggest-say').textContent = say;
  const input = box.querySelector('#js-where-input');
  input.setAttribute('aria-expanded', String(items.length > 0));
  if (items[S.whereActive]) input.setAttribute('aria-activedescendant', 'js-suggest-' + S.whereActive);
  else input.removeAttribute('aria-activedescendant');
}

function whereHTML() {
  if (!S.whereOpen) {
    return '<div class="js-where"><h1 class="js-where__h"><button type="button" class="js-where__box js-where__rest" id="js-where" '
      + 'data-act="where-open" aria-label="Ministry roles ' + esc(inPhrase(S.where)) + '. Change place">'
      + ICON.pin + '<span class="js-where__label">' + esc(S.where.label) + '</span>' + ICON.down + '</button></h1></div>';
  }
  const { items, say } = offered();
  const active = items[S.whereActive] ? ' aria-activedescendant="js-suggest-' + S.whereActive + '"' : '';
  return '<div class="js-where is-open"><div class="js-where__box">' + ICON.pin
    + '<input class="js-where__input" id="js-where-input" type="text" role="combobox" aria-autocomplete="list" aria-controls="js-suggest-list"'
    + ' aria-expanded="' + (items.length > 0) + '"' + active + ' autocomplete="off" spellcheck="false" '
    + 'aria-label="Where" placeholder="Town, state, seminary or college" value="' + esc(S.whereQuery) + '"></div>'
    + '<div class="js-suggest" id="js-suggest"><ul class="js-suggest__list" id="js-suggest-list" role="listbox" aria-label="Where"'
    + (items.length ? '' : ' hidden') + '>' + optionsHTML(items) + '</ul>'
    + '<p class="js-suggest__none" id="js-suggest-say" role="status">' + esc(say) + '</p></div></div>';
}

function searchHTML() {
  if (board.status !== 'ready') return '';
  const label = 'Search roles or organizations';
  return '<div class="js-search" role="search"><label for="js-search">' + ICON.search + '</label>'
    + '<input id="js-search" type="search" autocomplete="off" maxlength="100" aria-label="' + label
    + '" placeholder="' + label + '" value="' + esc(S.filters.query) + '">'
    + '<button type="button" class="js-iconbtn" data-act="search-clear" aria-label="Clear search"'
    + (S.filters.query ? '' : ' hidden') + '>' + ICON.x + '</button></div>';
}

export function countHTML(m) {
  if (board.status !== 'ready') return '';
  if (boardEmpty()) {
    if (S.finding === 'busy') return 'Checking for new roles…';
    if (S.finding === 'failed') return 'Couldn’t check for new roles. Try again.';
    if (S.finding === 'done') return 'No open roles yet. Check back as employers post new jobs.';
    return 'There are no open roles yet.';
  }
  const n = m.here.length;
  // The remote group is listed below an unfocused list, so its roles are what this list holds.
  if (!n && m.remote.length && !isFocused()) return plural(m.remote.length, 'remote role');
  const parent = parentOf(S.where);
  const lead = n ? plural(n, 'role') : 'No roles';
  if (!parent) return lead;
  const beyond = countIn(parent, S.filters);
  if (!n && !beyond) return lead;
  return lead + '<span class="js-count__of">' + (n ? ', ' : ' here, ') + '<span class="js-count__to">' + (n ? 'of ' : 'but ')
    + '<a href="' + esc(boardAddress(parent.id)) + '" id="js-out" data-act="where-out">' + beyond + ' in ' + esc(theName(parent)) + '</a></span></span>';
}

export function headHTML(m) {
  const n = filterCount(S.filters);
  const active = activeFilters(S.filters);
  return whereHTML() + searchHTML() + savedSearchHTML(false)
    + '<div class="js-controls"><p class="js-count" id="js-count" aria-live="polite" aria-atomic="true">' + countHTML(m) + '</p>'
    + '<button type="button" class="pill js-pill js-filterbtn' + (n ? ' is-set' : '') + '" id="js-filters-open" '
    + 'data-act="filters-open" aria-expanded="' + S.filtersOpen + '"' + (boardEmpty() || board.status === 'failed' ? ' hidden' : '') + '>' + ICON.filters + 'Filters'
    + (n ? '<span class="js-filterbtn__n">' + n + '</span>' : '') + '</button>'
    + '<div class="js-switch" role="group" aria-label="View">'
    + ['list', 'map'].map((v) => '<button type="button" class="js-switch__option' + (S.view === v ? ' is-on' : '') + '" id="js-view-' + v
      + '" data-act="view" data-view="' + v + '" aria-pressed="' + (S.view === v) + '"><span>' + cap(v) + '</span></button>').join('')
    + '</div></div>'
    + (active.length ? '<div class="js-active">' + active.map((a) => '<button type="button" class="js-active__chip" data-act="filter-remove" data-group="' + a[0]
      + '" data-key="' + a[1] + '" aria-label="Remove filter: ' + esc(a[2]) + '"><span class="js-active__pill">'
      + esc(a[2]) + ICON.x + '</span></button>').join('') + '</div>' : '');
}

/* ── filters: one panel at one place; nothing in it appears or moves ─── */

function chipHTML(group, key, label) {
  const on = S.filters[group].indexOf(key) !== -1;
  return '<button type="button" class="js-chip' + (on ? ' is-on' : '') + '" data-act="filter-toggle" data-group="'
    + group + '" data-key="' + key + '" aria-pressed="' + on + '">' + esc(label) + '</button>';
}

/* "Christian schools" answers in one press; its two smaller halves narrow
   to the grades. */
function schoolHTML() {
  const on = S.filters.employer.indexOf('school') !== -1;
  const names = { k6: 'kindergarten to grade 6', 712: 'grades 7 to 12' };
  return '<span class="js-chipset' + (on ? ' is-on' : '') + (on && S.filters.grades.length ? ' is-narrowed' : '') + '">'
    + '<button type="button" class="js-chip js-chipset__main' + (on ? ' is-on' : '') + '" data-act="filter-toggle" data-group="employer" '
    + 'data-key="school" aria-pressed="' + on + '">Christian schools</button>'
    + GRADE_LABELS.map((g) => {
      const gOn = on && S.filters.grades.indexOf(g[0]) !== -1;
      return '<button type="button" class="js-chip js-chipset__part' + (gOn ? ' is-on' : '') + '" data-act="filter-grade" data-key="'
        + g[0] + '" aria-pressed="' + gOn + '" aria-label="Christian schools, ' + names[g[0]] + '">' + g[1] + '</button>';
    }).join('') + '</span>';
}

export function filtersHTML(m) {
  const f = S.filters;
  const flag = (key, label) => '<button type="button" class="js-chip' + (f[key] ? ' is-on' : '') + '" data-act="filter-flag" data-key="'
    + key + '" aria-pressed="' + f[key] + '">' + label + '</button>';
  const chips = (group, pairs) => pairs.map((p) => chipHTML(group, p[0], p[1])).join('');
  // Before the roles have been read there is no count to give, and "No roles match" would be untrue (design §17.26, T7).
  const done = board.status === 'loading' ? 'Loading roles' : m.here.length ? 'Show ' + plural(m.here.length, 'role')
    : m.remote.length && !isFocused() ? 'Show ' + plural(m.remote.length, 'remote role')
    : m.total ? 'Show ' + m.total + ' elsewhere' : 'No roles match';
  return '<div class="js-filters" id="js-filters" role="dialog" aria-label="Filters">'
    + '<div class="js-filters__head"><h2 class="js-filters__title">Filters</h2>'
    + '<button type="button" class="js-iconbtn" data-act="filters-close" aria-label="Close filters">' + ICON.x + '</button></div>'
    + '<div class="js-filters__body">'
    + '<fieldset class="js-fg js-fg--wide"><legend>Role</legend><div class="js-chips">' + chips('role', ROLE_LABELS) + '</div></fieldset>'
    + '<fieldset class="js-fg"><legend>Employment</legend><div class="js-chips">' + chips('hours', HOURS_LABELS) + '</div></fieldset>'
    + '<fieldset class="js-fg"><legend>Pay and housing</legend><div class="js-chips">'
    + flag('pay', 'Pay stated') + flag('housing', 'Housing provided') + '</div></fieldset>'
    + '<fieldset class="js-fg js-fg--wide"><legend>Organization</legend><div class="js-chips">'
    + EMPLOYER_LABELS.map((p) => (p[0] === 'school' ? schoolHTML() : chipHTML('employer', p[0], p[1]))).join('')
    + '</div></fieldset>'
    + '<div class="js-fg js-fg--wide"><label class="js-fg__label" for="js-tradition">Tradition</label>'
    + '<select class="js-input js-select" id="js-tradition"><option value="">Any tradition</option>'
    + traditions().map((t) => '<option' + (t === f.tradition ? ' selected' : '') + '>' + esc(t) + '</option>').join('')
    + '</select></div>'
    + '</div>'
    + '<div class="js-filters__foot">'
    + (filterCount(f) ? '<button type="button" class="js-textbtn" data-act="filters-clear">Clear filters</button>' : '')
    + '<button type="button" class="pill pill--primary" id="js-filters-done" data-act="filters-close"'
    + (m.total ? '' : ' disabled') + '>' + done + '</button></div></div>';
}

/* ── the list ───────────────────────────────────────────────────────── */

export function rowHTML(j, opts) {
  opts = opts || {};
  const current = j.id === S.selectedId;
  const pay = payShort(j.pay);
  const hours = j.employment === 'fullTime' ? '' : hoursLabel(j);
  let meta;
  if (j.noFixedPlace) meta = (hours ? hours + ' and remote' : 'Remote') + ' for ' + j.employer;
  else meta = (hours ? hours + ' at ' : '') + j.employer + placeTail(j);
  const right = opts.status || !pay ? '' : '<span class="js-row__pay">' + pay + '</span>';
  /* A role applied for says so at the end of the organization's line, which keeps the row's whole width;
     on a row of "Roles you applied for" the status line says it instead. */
  const applied = !opts.status && appliedTo(j.id);
  return '<button type="button" class="js-row' + (opts.quiet ? ' js-row--quiet' : '') + (applied ? ' is-applied' : '')
    + (opts.status ? ' js-row--status' : '') + (current ? ' is-current' : '') + '" data-act="row" data-role="' + esc(j.id) + '"'
    + (current ? ' aria-current="true"' : '') + '>'
    + '<span class="js-row__title">' + esc(j.title) + '</span>' + right
    + (applied ? '<span class="js-row__sub"><span class="js-row__meta">' + esc(meta) + '</span><span class="js-row__tag">Applied</span></span>'
      : '<span class="js-row__meta">' + esc(meta) + '</span>')
    + (opts.status ? '<span class="js-row__under"><span class="js-row__line">' + esc(opts.status) + '</span></span>' : '')
    + '</button>';
}

function rowsHTML(jobs, opts) {
  return '<ul class="js-list">' + jobs.map((j) => '<li class="js-item">' + rowHTML(j, opts) + '</li>').join('') + '</ul>';
}

/* An area's band: its name and its count, the same object as its mark on
   the map, and pressing it does the same thing. */
function bandHTML(sec) {
  const inner = '<span class="js-band__name">' + esc(sec.label) + '</span><span class="js-disc">' + sec.jobs.length + '</span>';
  if (!sec.where) return '<h2 class="js-bandwrap"><span class="js-band js-band--still">' + inner + '</span></h2>';
  return '<h2 class="js-bandwrap"><button type="button" class="js-band" data-act="where-id" data-id="' + esc(sec.where.id)
    + '" aria-label="' + esc(sec.label + ', ' + plural(sec.jobs.length, 'role') + '. Show only these') + '">' + inner + '</button></h2>';
}

function plainBand(label, n, id) {
  return '<h2 class="js-bandwrap"' + (id ? ' id="' + id + '" tabindex="-1"' : '') + '><span class="js-band js-band--still"><span class="js-band__name">'
    + label + '</span>' + (n == null ? '' : '<span class="js-disc js-disc--out">' + n + '</span>') + '</span></h2>';
}

function placeRowsHTML(items) {
  return '<ul class="js-list">' + items.map((n) => '<li class="js-item"><button type="button" class="js-placerow" data-act="where-id" data-id="'
    + esc(n.where.id) + '"><span class="js-placerow__name">' + esc(n.where.label) + '</span>'
    + '<span class="js-disc">' + n.count + '</span></button></li>').join('') + '</ul>';
}

function emptyHTML(m) {
  const filtered = filterCount(S.filters) > 0;
  const total = countIn(S.where, { ...emptyFilters(), query: S.filters.query });
  let say = '';
  let act = '';
  // The count above already says "No roles" (design §17.28, Q10).
  if (!m.total && S.filters.query && !filtered) {
    act = '<button type="button" class="pill js-pill" data-act="search-clear">Clear search</button>';
  } else if (!m.total) {
    act = '<button type="button" class="pill js-pill" data-act="filters-clear">Clear filters</button>';
  } else if (filtered && total) {
    say = total === 1 ? '1 role ' + inPhrase(S.where) + ' doesn’t match your filters.'
      : 'None of the ' + total + ' roles ' + inPhrase(S.where) + ' match your filters.';
    act = '<button type="button" class="pill js-pill" data-act="filters-clear">Clear filters</button>';
  } else {
    say = S.filters.query ? 'No matching roles ' + inPhrase(S.where) + '.' : 'No roles ' + inPhrase(S.where) + ' yet.';
  }
  return '<div class="js-empty" role="status">' + (say ? '<p class="js-empty__say">' + esc(say) + '</p>' : '') + act + '</div>';
}

function outRowHTML() {
  const parent = parentOf(S.where);
  if (!parent || isHome()) return '';
  return '<button type="button" class="js-outrow" id="js-outrow" data-act="where-out">' + ICON.back
    + '<span>All of ' + esc(theName(parent)) + '</span></button>';
}

function waitingHTML() {
  if (board.status === 'loading') {
    return '<div class="js-empty" role="status"><p class="js-empty__say">Loading roles</p></div>';
  }
  return '<div class="js-empty" role="alert"><p class="js-empty__say">Couldn’t load roles.</p>'
    + '<button type="button" class="pill js-pill" data-act="reload">Try again</button></div>';
}

const savedKey = 'steeple-jobs-search-1';

function currentSearch() {
  return router.write({ screen: 'browse', whereId: S.where.id, regionId: REGION_ID, filters: S.filters, view: 'list' });
}

export function saveSearch(remove) {
  try {
    if (remove) localStorage.removeItem(savedKey);
    else localStorage.setItem(savedKey, currentSearch());
    return true;
  } catch {
    return false;
  }
}

function savedSearchHTML(welcome) {
  let saved;
  try { saved = localStorage.getItem(savedKey); } catch { return ''; }
  if (!saved?.startsWith('/?')) saved = null;
  if (!saved && !welcome) return '';
  const here = currentSearch();
  const same = saved === here;
  let html = '';
  if (saved) {
    const a = router.read(new URL(saved, location.origin));
    const name = [a.filters.query, whereById(a.at).label].filter(Boolean).join(' · ');
    html = (welcome && same ? '<span>Search saved on this device</span>'
      : '<a href="' + esc(saved) + '">Saved search · ' + esc(name) + '</a>')
      + '<button type="button" class="js-iconbtn" data-act="forget-search" aria-label="Remove saved search">' + ICON.x + '</button>';
  }
  if (welcome && here !== '/' && !same) {
    html += '<button class="js-textbtn" type="button" data-act="save-search">'
      + (saved ? 'Replace saved search' : 'Save search on this device') + '</button>';
  }
  return html ? '<div class="js-saved-search">' + html + '</div>' : '';
}

export function welcomeHTML() {
  const areas = [REGION, ...board.places.filter(p => p.id !== REGION_ID), { id: NATION.id, name: NATION.label }];
  if (!areas.some(p => p.id === S.where.id)) areas.push({ id: S.where.id, name: S.where.label });
  return '<div class="js-welcome"><h1 id="js-welcome-title">Find church and ministry jobs</h1>'
    + '<div class="js-welcome__fields">' + searchHTML()
    + '<label class="js-welcome__area">' + ICON.pin
    + '<select id="js-area" aria-label="Location">' + areas.map(p => '<option value="' + esc(p.id) + '"'
      + (S.where.id === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + '</select>' + ICON.down + '</label>'
    + '<button type="button" class="pill pill--primary" data-act="find-roles" id="js-find">Find roles</button></div></div>';
}

function emptyBoardHTML() {
  return '<div class="js-welcome__result"><p id="js-count" class="js-empty__say" role="status" tabindex="-1">'
    + countHTML() + '</p>' + savedSearchHTML(true) + '</div>';
}

export function listHTML(m) {
  if (board.status !== 'ready') return waitingHTML();
  if (boardEmpty()) return S.screen === 'browse' && !S.missingId ? emptyBoardHTML() : '';
  const filtered = filterCount(S.filters) > 0;
  const focused = isFocused();
  let html = outRowHTML();
  if (!m.here.length && (focused || !m.remote.length)) html += emptyHTML(m);
  /* A filtered list short enough to read at a glance is not cut into areas;
     each row already names its town. */
  const sparse = (filtered || S.filters.query) && isHome() && m.here.length <= SPARSE;
  let here = [];
  m.sections.forEach((sec) => {
    if (sparse && !sec.away) { here = here.concat(sec.jobs); return; }
    if (here.length) { html += rowsHTML(here); here = []; }
    html += (sec.kind === 'band' ? bandHTML(sec) : '') + rowsHTML(sec.jobs);
  });
  if (here.length) html += rowsHTML(here);
  if (m.hidden.length) {
    html += plainBand('Also near here, outside your filters', m.hidden.length, 'js-hidden') + rowsHTML(m.hidden, { quiet: true });
  }
  /* A focused place lists its roles and nothing else. Only an empty one
     points to where the roles are. */
  if (focused && !m.here.length && m.total) {
    const near = nearestPlaces(S.where, S.filters, 5);
    if (near.length) html += plainBand('Nearest places with ' + (filtered ? 'matching ' : '') + 'roles', null) + placeRowsHTML(near);
  }
  if (focused) return html;
  if (m.remote.length) {
    html += plainBand('Remote', m.remote.length, 'js-remote') + rowsHTML(m.remote);
  }
  return html;
}
