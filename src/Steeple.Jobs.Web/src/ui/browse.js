// The board: the header, the Where box, the count line, the filter panel and
// the list. Markup, class names and wording are the prototype's
// (docs/backlog/job-board/comps/s/js-app.js).

import { REGION_ID, board, inPhrase, parentOf, theName } from '../data/board.js';
import {
  activeFilters, countIn, emptyFilters, filterCount, nearestPlaces, suggestions, traditions,
} from '../data/listing.js';
import {
  EMPLOYER_LABELS, GRADE_LABELS, HOURS_LABELS, ROLE_LABELS, cap, esc, hoursLabel, payShort, plural,
} from '../data/vocab.js';
import * as router from '../core/router.js';
import { S, boardEmpty, isFocused, isHome } from '../state.js';
import { ICON } from './icons.js';

const SPARSE = 8;

/* "Employer, Town, ST", without saying the town twice when the employer's
   own name already carries it. */
export function placeTail(j) {
  const name = j.employer.toLowerCase();
  if (name.indexOf(j.city.toLowerCase()) === -1) return ', ' + j.city + ', ' + j.state;
  return new RegExp('\\b' + j.state + '$').test(j.employer) ? '' : ', ' + j.state;
}

export function whoLine(j) {
  if (j.noFixedPlace) return j.employer + (j.city ? '. Remote; head office in ' + j.city + ', ' + j.state + '.' : '. Remote.');
  return j.employer + placeTail(j);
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

/* The same three items in the same place on every screen. */
export function navHTML(prefix) {
  const link = (act, long, short, extra) => {
    const on = S.screen === act;
    return '<button type="button" class="js-navlink' + (extra || '') + (on ? ' is-current' : '') + '" id="' + prefix + '-' + act
      + '" data-act="' + act + '"' + (on ? ' aria-current="page"' : '') + '><span class="js-long">' + long + '</span>'
      + '<span class="js-short">' + short + '</span></button>';
  };
  return link('applied', 'Roles you applied for', 'Applied')
    + link('posted', 'Roles you posted', 'Posted', ' js-navlink--posted')
    + '<button type="button" class="pill js-pill js-navpost' + (S.screen === 'post' ? ' is-current' : '') + '" id="' + prefix
    + '-post" data-act="post"><span class="js-long">Post a role for free</span><span class="js-short">Post a role</span></button>';
}

export function suggestHTML() {
  const q = S.whereQuery.trim();
  if (q && S.whereMiss === q) {
    return '<li class="js-suggest__none">We couldn’t find that town. Check the spelling, or try a state.</li>';
  }
  const items = suggestions(S.whereQuery);
  if (!items.length) {
    return '<li class="js-suggest__none">No place, seminary or college by that name has roles nearby. '
      + 'Try a town or a state.</li>';
  }
  return items.map((item, i) => {
    const busy = item.lookup && S.whereBusy === item.lookup;
    return '<li><button type="button" class="js-suggest__item' + (i === S.whereActive ? ' is-active' : '')
      + '" data-act="where-pick" data-i="' + i + '"' + (busy ? ' disabled' : '') + '><span>' + esc(item.name) + '</span>'
      + '<span class="js-suggest__note">' + esc(busy ? 'Looking' : item.note) + '</span></button></li>';
  }).join('');
}

function whereHTML() {
  if (!S.whereOpen) {
    return '<div class="js-where"><h1 class="js-where__h"><button type="button" class="js-where__box js-where__rest" id="js-where" '
      + 'data-act="where-open" aria-label="Ministry roles ' + esc(inPhrase(S.where)) + '. Change place">'
      + ICON.pin + '<span class="js-where__label">' + esc(S.where.label) + '</span></button></h1></div>';
  }
  return '<div class="js-where is-open"><div class="js-where__box">' + ICON.pin
    + '<input class="js-where__input" id="js-where-input" type="text" autocomplete="off" spellcheck="false" '
    + 'aria-label="Where" placeholder="Town, state, seminary or college" value="' + esc(S.whereQuery) + '"></div>'
    + '<ul class="js-suggest" id="js-suggest">' + suggestHTML() + '</ul></div>';
}

function countHTML(m) {
  if (board.status !== 'ready') return '';
  if (boardEmpty()) return 'No roles posted yet';
  const n = m.here.length;
  // The remote group is listed below an unfocused list, so its roles are what this list holds.
  if (!n && m.remote.length && !isFocused()) return plural(m.remote.length, 'remote role');
  const parent = parentOf(S.where);
  const lead = n ? plural(n, 'role') : 'No roles';
  if (!parent) return lead;
  const beyond = countIn(parent, S.filters);
  if (!n && !beyond) return lead;
  return lead + '<span class="js-count__of">' + (n ? ', of ' : ' here, but ') + '<a href="' + esc(boardAddress(parent.id))
    + '" id="js-out" data-act="where-out">' + beyond + ' in ' + esc(theName(parent)) + '</a></span>';
}

export function headHTML(m) {
  const n = filterCount(S.filters);
  const active = activeFilters(S.filters);
  return whereHTML()
    + '<div class="js-controls"><p class="js-count" id="js-count">' + countHTML(m) + '</p>'
    + '<button type="button" class="pill js-pill js-filterbtn' + (n ? ' is-set' : '') + '" id="js-filters-open" '
    + 'data-act="filters-open" aria-expanded="' + S.filtersOpen + '"' + (boardEmpty() ? ' hidden' : '') + '>Filters'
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
  const done = m.here.length ? 'Show ' + plural(m.here.length, 'role')
    : m.total ? 'Show ' + plural(m.total, 'role') + ' elsewhere' : 'No roles match';
  return '<div class="js-filters" id="js-filters" role="dialog" aria-label="Filters">'
    + '<div class="js-filters__head"><h2 class="js-filters__title">Filters</h2>'
    + '<button type="button" class="js-iconbtn" data-act="filters-close" aria-label="Close filters">' + ICON.x + '</button></div>'
    + '<div class="js-filters__body">'
    + '<fieldset class="js-fg js-fg--wide"><legend>Role</legend><div class="js-chips">' + chips('role', ROLE_LABELS) + '</div></fieldset>'
    + '<fieldset class="js-fg"><legend>Employment</legend><div class="js-chips">' + chips('hours', HOURS_LABELS) + '</div></fieldset>'
    + '<fieldset class="js-fg"><legend>Pay and housing</legend><div class="js-chips">'
    + flag('pay', 'Pay stated') + flag('housing', 'Housing offered') + '</div></fieldset>'
    + '<fieldset class="js-fg js-fg--wide"><legend>Employer</legend><div class="js-chips">'
    + EMPLOYER_LABELS.map((p) => (p[0] === 'school' ? schoolHTML() : chipHTML('employer', p[0], p[1]))).join('')
    + '</div></fieldset>'
    + '<div class="js-fg js-fg--wide"><label class="js-fg__label" for="js-tradition">Tradition</label>'
    + '<select class="js-input js-select" id="js-tradition"><option value="">Any tradition</option>'
    + traditions().map((t) => '<option' + (t === f.tradition ? ' selected' : '') + '>' + esc(t) + '</option>').join('')
    + '</select></div>'
    + '</div>'
    + '<div class="js-filters__foot"><button type="button" class="js-textbtn" data-act="filters-clear"'
    + (filterCount(f) ? '' : ' disabled') + '>Clear filters</button>'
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
  const right = opts.right ? '<span class="js-row__pay is-none">' + esc(opts.right) + '</span>'
    : '<span class="js-row__pay' + (pay ? '' : ' is-none') + '">' + (pay || 'Pay not stated') + '</span>';
  return '<button type="button" class="js-row' + (opts.quiet ? ' js-row--quiet' : '')
    + (current ? ' is-current' : '') + '" data-act="row" data-role="' + esc(j.id) + '"' + (current ? ' aria-current="true"' : '') + '>'
    + '<span class="js-row__title">' + esc(j.title) + '</span>' + right
    + (meta ? '<span class="js-row__meta">' + esc(meta) + '</span>' : '')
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
  return '<h2 class="js-bandwrap"' + (id ? ' id="' + id + '"' : '') + '><span class="js-band js-band--still"><span class="js-band__name">'
    + label + '</span>' + (n == null ? '' : '<span class="js-disc js-disc--out">' + n + '</span>') + '</span></h2>';
}

function placeRowsHTML(items) {
  return '<ul class="js-list">' + items.map((n) => '<li class="js-item"><button type="button" class="js-placerow" data-act="where-id" data-id="'
    + esc(n.where.id) + '"><span class="js-placerow__name">' + esc(n.where.label) + '</span>'
    + '<span class="js-disc">' + n.count + '</span></button></li>').join('') + '</ul>';
}

function emptyHTML(m) {
  const filtered = filterCount(S.filters) > 0;
  const total = countIn(S.where, emptyFilters());
  let say;
  let act = '';
  if (!m.total) {
    say = 'No roles match these filters anywhere.';
    act = '<button type="button" class="pill js-pill" data-act="filters-clear">Clear filters</button>';
  } else if (filtered && total) {
    say = 'No roles ' + inPhrase(S.where) + ' match your filters.';
    act = '<button type="button" class="pill js-pill" data-act="filters-clear">Clear filters and show '
      + plural(total, 'role') + '</button>';
  } else {
    say = 'No roles ' + inPhrase(S.where) + ' yet.';
  }
  return '<div class="js-empty" role="status"><p class="js-empty__say">' + esc(say) + '</p>' + act + '</div>';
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
  return '<div class="js-empty" role="alert"><p class="js-empty__say">The roles could not be loaded.</p>'
    + '<button type="button" class="pill js-pill" data-act="reload">Try again</button></div>';
}

/* Day one in production: no roles at all. The count line says so; this says
   what will be here and gives the one thing there is to do. */
function emptyBoardHTML() {
  return '<div class="js-empty" role="status"><p class="js-empty__say">When an employer posts a role, it is listed here.</p>'
    + '<button type="button" class="pill js-pill" id="js-empty-post" data-act="post">Post a role for free</button></div>';
}

export function listHTML(m) {
  if (board.status !== 'ready') return waitingHTML();
  if (boardEmpty()) return emptyBoardHTML();
  const filtered = filterCount(S.filters) > 0;
  const focused = isFocused();
  let html = outRowHTML();
  if (!m.here.length) html += emptyHTML(m);
  /* A filtered list short enough to read at a glance is not cut into areas;
     each row already names its town. */
  const sparse = filtered && isHome() && m.here.length <= SPARSE;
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
    html += plainBand('Remote, with no fixed workplace', m.remote.length, 'js-remote') + rowsHTML(m.remote);
  }
  return html + '<p class="js-foot">Hiring? <a href="/post" data-act="post">Post a role for free</a>, or see '
    + '<a href="/posted" data-act="posted">the roles you posted</a>.</p>';
}
