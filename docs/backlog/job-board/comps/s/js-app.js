/* Round 3 synthesis. Role titles on the left, always; the map on the right is
   the way to focus, and what is pressed on it narrows the list. A role opens as
   a panel beside the list, with the map still in view. Every state that a person can return to has an address
   in the hash, so the browser's Back button works from file://. */
(function () {
  'use strict';

  var SJ = window.SJ;
  var SJMap = window.SJMap;
  var JOBS = window.JOBS;
  var esc = SJ.esc;
  var plural = SJ.plural;

  var root = document.getElementById('js');
  var topEl = document.getElementById('js-top');
  var brandEl = document.getElementById('js-brand');
  var headEl = document.getElementById('js-head');
  var listEl = document.getElementById('js-listwrap');
  var navEl = document.getElementById('js-nav');
  var mapEl = document.getElementById('js-map');
  var mapOverEl = document.getElementById('js-mapover');
  var sheetEl = document.getElementById('js-sheet');
  var layerEl = document.getElementById('js-layer');

  var phoneQuery = window.matchMedia('(max-width: 860px)');
  function isPhone() { return phoneQuery.matches; }

  var S = {
    screen: 'browse',
    view: 'list',
    where: SJ.wherePlace(SJ.REGION_ID),
    filters: SJ.emptyFilters(),
    filtersOpen: false,
    whereOpen: false,
    whereQuery: '',
    whereActive: 0,
    selectedId: null,
    open: false,
    session: null,
    applied: {},
    apply: null,
    sendOpen: false,
    sendSaid: null,
    post: null,
    orgConfirmed: false,
    posted: [],
    inboxAt: 0,
    inboxOpen: false,
    resumeOpen: null,
    replied: {},
  };

  var depth = 0;
  var SPARSE = 8;
  var mapFrameKey = null;
  var fitPending = true;
  var fitEntry = false;
  var revealPin = false;

  var ICON = {
    steeple: '<svg viewBox="0 0 14 20" width="13" height="19" aria-hidden="true"><path fill="currentColor" d="M7 0l2.1 5.6h1.7l1.7 4.6V20H8.7v-4.6a1.7 1.7 0 0 0-3.4 0V20H1.5v-9.8l1.7-4.6h1.7z"/></svg>',
    pin: '<svg class="js-ico-pin" viewBox="0 0 16 20" width="14" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" d="M8 18.4s6-5.8 6-10.4A6 6 0 1 0 2 8c0 4.6 6 10.4 6 10.4z"/><circle cx="8" cy="8" r="2.1" fill="currentColor"/></svg>',
    back: '<svg class="js-ico-back" viewBox="0 0 10 16" width="9" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M8 1.5L1.8 8 8 14.5"/></svg>',
    x: '<svg class="js-ico-x" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M2 2l8 8M10 2l-8 8"/></svg>',
    tick: '<svg viewBox="0 0 14 12" width="13" height="11" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M1.5 6.5l3.6 3.6L12.5 2"/></svg>',
    google: '<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.875 2.684-6.615z"/><path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z"/><path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z"/></svg>',
    apple: '<svg viewBox="0 0 814 1000" width="15" height="18" aria-hidden="true"><path fill="currentColor" d="M788.1 340.9c-5.8 4.5-108.2 62.2-108.2 190.5 0 148.4 130.3 200.9 134.2 202.2-.6 3.2-20.7 71.9-68.7 141.9-42.8 61.6-87.5 123.1-155.5 123.1s-85.5-39.5-164-39.5c-76.5 0-103.7 40.8-165.9 40.8s-105.6-57-155.5-127C46.7 790.7 0 663 0 541.8c0-194.4 126.4-297.5 250.8-297.5 66.1 0 121.2 43.4 162.7 43.4 39.5 0 101.1-46 176.3-46 28.5 0 130.9 2.6 198.3 99.2zm-234-181.5c31.1-36.9 53.1-88.1 53.1-139.3 0-7.1-.6-14.3-1.9-20.1-50.6 1.9-110.8 33.7-147.1 75.8-28.5 32.4-55.1 83.6-55.1 135.5 0 7.8 1.3 15.6 1.9 18.1 3.2.6 8.4 1.3 13.6 1.3 45.4 0 102.5-30.4 135.5-71.3z"/></svg>',
  };

  function cap(text) { return text.charAt(0).toUpperCase() + text.slice(1); }
  function job(id) { return id ? SJ.jobById(id) : null; }
  function hoursLabel(j) { return SJ.labelOf(SJ.HOURS_LABELS, j.employment); }
  function model() { return SJ.listModel(S.where, S.filters); }
  function roleUrl(id) { return window.location.href.split(/[?#]/)[0] + '?role=' + id; }
  function isHome() { return S.where.kind === 'place' && S.where.id === SJ.REGION_ID; }
  function isFocused() { return !isHome() && S.where.kind !== 'nation'; }
  function isTowns() { return S.where.kind === 'town' || S.where.kind === 'towns'; }
  function seeker() { return S.session && S.session.kind === 'seeker'; }
  function employer() { return S.session && S.session.kind === 'employer'; }

  /* "Employer, Town, ST", without saying the town twice when the employer's
     own name already carries it. */
  function placeTail(j) {
    var name = j.employer.toLowerCase();
    if (name.indexOf(j.city.toLowerCase()) === -1) return ', ' + j.city + ', ' + j.state;
    return new RegExp('\\b' + j.state + '$').test(j.employer) ? '' : ', ' + j.state;
  }

  function whoLine(j) {
    if (j.noFixedPlace) return j.employer + '. Remote; head office in ' + j.city + ', ' + j.state + '.';
    return j.employer + placeTail(j);
  }

  /* ── chrome ─────────────────────────────────────────────────────────── */

  function wordmarkHTML() {
    return '<button type="button" class="wordmark js-wordmark" data-act="home" aria-label="Steeple, browse roles">'
      + ICON.steeple + '<span>Steeple</span></button>';
  }

  /* The same three items in the same place on every screen. */
  function navHTML(prefix) {
    var link = function (act, long, short, extra) {
      var on = S.screen === act;
      return '<button type="button" class="js-navlink' + (extra || '') + (on ? ' is-current' : '') + '" id="' + prefix + '-' + act
        + '" data-act="' + act + '"' + (on ? ' aria-current="page"' : '') + '><span class="js-long">' + long + '</span>'
        + '<span class="js-short">' + short + '</span></button>';
    };
    return link('applied', 'Roles you applied for', 'Applied')
      + link('posted', 'Roles you posted', 'Posted', ' js-navlink--posted')
      + '<button type="button" class="pill js-pill js-navpost' + (S.screen === 'post' ? ' is-current' : '') + '" id="' + prefix
      + '-post" data-act="post"><span class="js-long">Post a role for free</span><span class="js-short">Post a role</span></button>';
  }

  /* ── browse: head ───────────────────────────────────────────────────── */

  function suggestHTML() {
    var items = SJ.suggestions(S.whereQuery);
    if (!items.length) {
      return '<li class="js-suggest__none">No place, seminary or college by that name has roles nearby. '
        + 'Try a town or a state.</li>';
    }
    return items.map(function (item, i) {
      return '<li><button type="button" class="js-suggest__item' + (i === S.whereActive ? ' is-active' : '')
        + '" data-act="where-pick" data-i="' + i + '"><span>' + esc(item.name) + '</span>'
        + '<span class="js-suggest__note">' + esc(item.note) + '</span></button></li>';
    }).join('');
  }

  function whereHTML() {
    if (!S.whereOpen) {
      return '<div class="js-where"><h1 class="js-where__h"><button type="button" class="js-where__box js-where__rest" id="js-where" '
        + 'data-act="where-open" aria-label="Ministry roles ' + esc(SJ.inPhrase(S.where)) + '. Change place">'
        + ICON.pin + '<span class="js-where__label">' + esc(S.where.label) + '</span></button></h1></div>';
    }
    return '<div class="js-where is-open"><div class="js-where__box">' + ICON.pin
      + '<input class="js-where__input" id="js-where-input" type="text" autocomplete="off" spellcheck="false" '
      + 'aria-label="Where" placeholder="Town, state, seminary or college" value="' + esc(S.whereQuery) + '"></div>'
      + '<ul class="js-suggest" id="js-suggest">' + suggestHTML() + '</ul></div>';
  }

  function countHTML(m) {
    var n = m.here.length;
    var parent = SJ.parentOf(S.where);
    var lead = n ? plural(n, 'role') : 'No roles';
    if (!parent) return lead;
    var beyond = SJ.countIn(parent, S.filters);
    if (!n && !beyond) return lead;
    return lead + '<span class="js-count__of">' + (n ? ', of ' : ' here, but ') + '<a href="#out" id="js-out" data-act="where-out">' + beyond
      + ' in ' + esc(SJ.theName(parent)) + '</a></span>';
  }

  function headHTML(m) {
    var n = SJ.filterCount(S.filters);
    var active = SJ.activeFilters(S.filters);
    return whereHTML()
      + '<div class="js-controls"><p class="js-count" id="js-count">' + countHTML(m) + '</p>'
      + '<button type="button" class="pill js-pill js-filterbtn' + (n ? ' is-set' : '') + '" id="js-filters-open" '
      + 'data-act="filters-open" aria-expanded="' + S.filtersOpen + '">Filters'
      + (n ? '<span class="js-filterbtn__n">' + n + '</span>' : '') + '</button>'
      + '<div class="js-switch" role="group" aria-label="View">'
      + ['list', 'map'].map(function (v) {
        return '<button type="button" class="js-switch__option' + (S.view === v ? ' is-on' : '') + '" id="js-view-' + v
          + '" data-act="view" data-view="' + v + '" aria-pressed="' + (S.view === v) + '"><span>' + cap(v) + '</span></button>';
      }).join('') + '</div></div>'
      + (active.length ? '<div class="js-active">' + active.map(function (a) {
        return '<button type="button" class="js-active__chip" data-act="filter-remove" data-group="' + a[0]
          + '" data-key="' + a[1] + '" aria-label="Remove filter: ' + esc(a[2]) + '"><span class="js-active__pill">'
          + esc(a[2]) + ICON.x + '</span></button>';
      }).join('') + '</div>' : '');
  }

  /* ── filters: one panel at one place; nothing in it appears or moves ─── */

  function chipHTML(group, key, label) {
    var on = S.filters[group].indexOf(key) !== -1;
    return '<button type="button" class="js-chip' + (on ? ' is-on' : '') + '" data-act="filter-toggle" data-group="'
      + group + '" data-key="' + key + '" aria-pressed="' + on + '">' + esc(label) + '</button>';
  }

  /* "Christian schools" answers in one press; its two smaller halves narrow
     to the grades. */
  function schoolHTML() {
    var on = S.filters.employer.indexOf('school') !== -1;
    var names = { k6: 'kindergarten to grade 6', 712: 'grades 7 to 12' };
    return '<span class="js-chipset' + (on ? ' is-on' : '') + (on && S.filters.grades.length ? ' is-narrowed' : '') + '">'
      + '<button type="button" class="js-chip js-chipset__main' + (on ? ' is-on' : '') + '" data-act="filter-toggle" data-group="employer" '
      + 'data-key="school" aria-pressed="' + on + '">Christian schools</button>'
      + SJ.GRADE_LABELS.map(function (g) {
        var gOn = on && S.filters.grades.indexOf(g[0]) !== -1;
        return '<button type="button" class="js-chip js-chipset__part' + (gOn ? ' is-on' : '') + '" data-act="filter-grade" data-key="'
          + g[0] + '" aria-pressed="' + gOn + '" aria-label="Christian schools, ' + names[g[0]] + '">' + g[1] + '</button>';
      }).join('') + '</span>';
  }

  function filtersHTML(m) {
    var f = S.filters;
    var flag = function (key, label) {
      return '<button type="button" class="js-chip' + (f[key] ? ' is-on' : '') + '" data-act="filter-flag" data-key="'
        + key + '" aria-pressed="' + f[key] + '">' + label + '</button>';
    };
    var chips = function (group, pairs) {
      return pairs.map(function (p) { return chipHTML(group, p[0], p[1]); }).join('');
    };
    var done = m.here.length ? 'Show ' + plural(m.here.length, 'role')
      : m.total ? 'Show ' + plural(m.total, 'role') + ' elsewhere' : 'No roles match';
    return '<div class="js-filters" id="js-filters" role="dialog" aria-label="Filters">'
      + '<div class="js-filters__head"><h2 class="js-filters__title">Filters</h2>'
      + '<button type="button" class="js-iconbtn" data-act="filters-close" aria-label="Close filters">' + ICON.x + '</button></div>'
      + '<div class="js-filters__body">'
      + '<fieldset class="js-fg js-fg--wide"><legend>Role</legend><div class="js-chips">' + chips('role', SJ.ROLE_LABELS) + '</div></fieldset>'
      + '<fieldset class="js-fg"><legend>Employment</legend><div class="js-chips">' + chips('hours', SJ.HOURS_LABELS) + '</div></fieldset>'
      + '<fieldset class="js-fg"><legend>Pay and housing</legend><div class="js-chips">'
      + flag('pay', 'Pay stated') + flag('housing', 'Housing offered') + '</div></fieldset>'
      + '<fieldset class="js-fg js-fg--wide"><legend>Employer</legend><div class="js-chips">'
      + SJ.EMPLOYER_LABELS.map(function (p) { return p[0] === 'school' ? schoolHTML() : chipHTML('employer', p[0], p[1]); }).join('')
      + '</div></fieldset>'
      + '<div class="js-fg js-fg--wide"><label class="js-fg__label" for="js-tradition">Tradition</label>'
      + '<select class="js-input js-select" id="js-tradition"><option value="">Any tradition</option>'
      + SJ.traditions().map(function (t) {
        return '<option' + (t === f.tradition ? ' selected' : '') + '>' + esc(t) + '</option>';
      }).join('') + '</select></div>'
      + '</div>'
      + '<div class="js-filters__foot"><button type="button" class="js-textbtn" data-act="filters-clear"'
      + (SJ.filterCount(f) ? '' : ' disabled') + '>Clear filters</button>'
      + '<button type="button" class="pill pill--primary" id="js-filters-done" data-act="filters-close"'
      + (m.total ? '' : ' disabled') + '>' + done + '</button></div></div>';
  }

  /* ── browse: list ───────────────────────────────────────────────────── */

  function rowHTML(j, opts) {
    opts = opts || {};
    var current = j.id === S.selectedId;
    var pay = SJ.payShort(j.pay);
    var hours = j.employment === 'fullTime' ? '' : hoursLabel(j);
    var meta;
    if (j.noFixedPlace) meta = (hours ? hours + ' and remote' : 'Remote') + ' for ' + j.employer;
    else meta = (hours ? hours + ' at ' : '') + j.employer + placeTail(j);
    var right = opts.right ? '<span class="js-row__pay is-none">' + esc(opts.right) + '</span>'
      : '<span class="js-row__pay' + (pay ? '' : ' is-none') + '">' + (pay || 'Pay not stated') + '</span>';
    return '<button type="button" class="js-row' + (opts.quiet ? ' js-row--quiet' : '')
      + (current ? ' is-current' : '') + '" data-act="row" data-role="' + j.id + '"' + (current ? ' aria-current="true"' : '') + '>'
      + '<span class="js-row__title">' + esc(j.title) + '</span>' + right
      + (meta ? '<span class="js-row__meta">' + esc(meta) + '</span>' : '')
      + '</button>';
  }

  function rowsHTML(jobs, opts) {
    return '<ul class="js-list">' + jobs.map(function (j) {
      return '<li class="js-item">' + rowHTML(j, opts) + '</li>';
    }).join('') + '</ul>';
  }

  /* An area's band: its name and its count, the same object as its mark on
     the map, and pressing it does the same thing. */
  function bandHTML(sec) {
    var inner = '<span class="js-band__name">' + esc(sec.label) + '</span><span class="js-disc">' + sec.jobs.length + '</span>';
    if (!sec.where) return '<h2 class="js-bandwrap"><span class="js-band js-band--still">' + inner + '</span></h2>';
    return '<h2 class="js-bandwrap"><button type="button" class="js-band" data-act="where-id" data-id="' + sec.where.id
      + '" aria-label="' + esc(sec.label + ', ' + plural(sec.jobs.length, 'role') + '. Show only these') + '">' + inner + '</button></h2>';
  }

  function plainBand(label, n, id) {
    return '<h2 class="js-bandwrap"' + (id ? ' id="' + id + '"' : '') + '><span class="js-band js-band--still"><span class="js-band__name">'
      + label + '</span>' + (n == null ? '' : '<span class="js-disc js-disc--out">' + n + '</span>') + '</span></h2>';
  }

  function placeRowsHTML(items) {
    return '<ul class="js-list">' + items.map(function (n) {
      return '<li class="js-item"><button type="button" class="js-placerow" data-act="where-id" data-id="'
        + n.where.id + '"><span class="js-placerow__name">' + esc(n.where.label) + '</span>'
        + '<span class="js-disc">' + n.count + '</span></button></li>';
    }).join('') + '</ul>';
  }

  function emptyHTML(m) {
    var filtered = SJ.filterCount(S.filters) > 0;
    var total = SJ.countIn(S.where, SJ.emptyFilters());
    var say;
    var act = '';
    if (!m.total) {
      say = 'No roles match these filters anywhere.';
      act = '<button type="button" class="pill js-pill" data-act="filters-clear">Clear filters</button>';
    } else if (filtered && total) {
      say = 'No roles ' + SJ.inPhrase(S.where) + ' match your filters.';
      act = '<button type="button" class="pill js-pill" data-act="filters-clear">Clear filters and show '
        + plural(total, 'role') + '</button>';
    } else {
      say = 'No roles ' + SJ.inPhrase(S.where) + ' yet.';
    }
    return '<div class="js-empty" role="status"><p class="js-empty__say">' + esc(say) + '</p>' + act + '</div>';
  }

  function outRowHTML() {
    var parent = SJ.parentOf(S.where);
    if (!parent || isHome()) return '';
    return '<button type="button" class="js-outrow" id="js-outrow" data-act="where-out">' + ICON.back
      + '<span>All of ' + esc(SJ.theName(parent)) + '</span></button>';
  }

  function listHTML(m) {
    var filtered = SJ.filterCount(S.filters) > 0;
    var focused = isFocused();
    var html = outRowHTML();
    if (!m.here.length) html += emptyHTML(m);
    /* A filtered list short enough to read at a glance is not cut into areas;
       each row already names its town. */
    var sparse = filtered && isHome() && m.here.length <= SPARSE;
    var here = [];
    m.sections.forEach(function (sec) {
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
      var near = SJ.nearestPlaces(S.where, S.filters, 5);
      if (near.length) html += plainBand('Nearest places with ' + (filtered ? 'matching ' : '') + 'roles', null) + placeRowsHTML(near);
    }
    if (focused) return html;
    if (m.remote.length) {
      html += plainBand('Remote, with no fixed workplace', m.remote.length, 'js-remote') + rowsHTML(m.remote);
    }
    return html + '<p class="js-foot">Hiring? <a href="#post" data-act="post">Post a role for free</a>, or see '
      + '<a href="#posted" data-act="posted">the roles you posted</a>.</p>';
  }

  /* ── the role page ──────────────────────────────────────────────────── */

  function factHTML(label, value, note, none) {
    return '<div class="js-fact"><dt>' + label + '</dt><dd><span class="js-fact__value' + (none ? ' is-none' : '') + '">'
      + esc(value) + '</span>' + (note ? '<span class="js-fact__note">' + esc(note) + '</span>' : '') + '</dd></div>';
  }

  function factsHTML(j) {
    var qualifier = SJ.payQualifier(j.pay);
    return '<dl class="js-facts">'
      + (j.noFixedPlace ? factHTML('Workplace', 'Remote', 'Head office in ' + j.city + ', ' + j.state + '.') : '')
      + factHTML('Pay', SJ.payLong(j.pay) || 'Not stated', qualifier ? '“' + qualifier + '”' : '', !j.pay)
      + factHTML('Employment', hoursLabel(j), j.hoursNote ? '“' + j.hoursNote + '”' : '')
      + factHTML('Closes', j.openUntilFilled ? 'Open until filled' : SJ.dateLong(j.closingDate) || 'Not stated', '',
        !j.openUntilFilled && !j.closingDate)
      + factHTML('Tradition', j.tradition || 'Not stated', '', !j.tradition)
      + (j.statementOfFaith
        ? factHTML('Statement of faith', 'Applicants must agree', 'The listing asks applicants to agree with this employer’s beliefs. Steeple does not hold the statement; ask '
          + j.employer + ' for it.')
        : j.sofNotRequired ? factHTML('Statement of faith', 'Not required', '')
          : factHTML('Statement of faith', 'Not mentioned in the listing', '', true))
      + (j.housing ? factHTML('Housing', 'Offered', '') : '')
      + '</dl>';
  }

  function listBlock(title, items) {
    if (!items || !items.length) return '';
    return '<h2 class="js-h2">' + title + '</h2><ul class="js-points">'
      + items.map(function (item) { return '<li>' + esc(item) + '</li>'; }).join('') + '</ul>';
  }

  /* Every choice in the menu answers in place when pressed. Nothing here
     hands off to another program: "Email it" swaps the choices for the message
     itself, to read and copy. */
  function sendHTML(j) {
    var said = S.sendSaid;
    var draft = said === 'email' || said === 'email-copied';
    var item = function (key, label, done) {
      return '<button type="button" class="js-menu__item' + (said === key ? ' is-said' : '') + '" id="js-send-' + key
        + '" data-act="send-' + key + '">' + (said === key ? done : label) + '</button>';
    };
    var inner = draft
      ? '<div class="js-draft" id="js-send-draft"><p class="js-draft__label">Paste this into an email</p>'
        + '<p class="js-draft__main">' + esc(j.title + ' at ' + j.employer) + '</p>'
        + '<p class="js-draft__more">' + esc(roleUrl(j.id)) + '</p>'
        + '<div class="js-draft__row"><button type="button" class="pill js-pill js-pill--said' + (said === 'email-copied' ? ' is-said' : '')
        + '" id="js-send-draft-copy" data-act="send-draft-copy">' + (said === 'email-copied' ? 'Message copied' : 'Copy message')
        + '</button><button type="button" class="js-textbtn" id="js-send-draft-back" data-act="send-email">Other ways to send</button></div></div>'
      : item('copy', 'Copy link', 'Link copied') + item('print', 'Print', 'Print window opened') + item('email', 'Email it', 'Email it');
    return '<div class="js-send"><button type="button" class="pill js-pill" id="js-send" data-act="send-toggle" '
      + 'aria-expanded="' + S.sendOpen + '">Send to someone</button>'
      + (S.sendOpen ? '<div class="js-menu" id="js-send-menu">' + inner + '</div>' : '')
      + '</div>';
  }

  function showMenu() {
    var menu = document.getElementById('js-send-menu');
    if (menu) menu.scrollIntoView({ block: 'nearest' });
  }

  /* The roles the "near here" screen lists, counted the way it counts them. */
  function nearRoles(j) {
    return SJ.listModel(SJ.whereNearTown(SJ.townKey(j), j.id), S.filters).here.length;
  }

  /* On a phone, the way from a role to the map. On desktop the map is beside
     the role already, with its pin. */
  function locatorHTML(j) {
    if (j.noFixedPlace || !isPhone()) return '';
    var n = nearRoles(j);
    var go = n > 1 ? 'Map of ' + plural(n, 'role') + ' near here' : 'Show on the map';
    return '<aside class="js-role__side"><button type="button" class="js-locator" id="js-near" data-act="near" '
      + 'aria-label="' + esc(j.city + ', ' + j.state + '. ' + go) + '">'
      + '<span class="js-locator__text">' + ICON.pin + '<span class="js-locator__town">' + esc(j.city + ', ' + j.state) + '</span>'
      + '<span class="js-locator__go">' + go + '</span></span>'
      + '</button></aside>';
  }

  function backRow(labelPhone, act, labelDesk) {
    return '<div class="js-backrow"><button type="button" class="js-back" id="js-back" data-act="' + act + '">'
      + '<span class="js-back__phone">' + ICON.back + '<span>' + esc(labelPhone) + '</span></span>'
      + '<span class="js-back__desk">' + (labelDesk === 'Close' ? ICON.x : ICON.back) + '<span>' + esc(labelDesk || labelPhone) + '</span></span>'
      + '</button></div>';
  }

  function roleBodyHTML(j) {
    var about = (j.aboutEmployer || j.attendance)
      ? '<h2 class="js-h2">About ' + esc(j.employer) + '</h2>'
        + (j.aboutEmployer ? '<p>' + esc(j.aboutEmployer) + '</p>' : '')
        + (j.attendance ? '<p>' + esc(j.attendance) + '</p>' : '') : '';
    return (j.summary ? '<p class="js-role__lead">' + esc(j.summary) + '</p>' : '')
      + listBlock('Responsibilities', j.responsibilities)
      + listBlock('Qualifications', j.qualifications)
      + about
      + (j.benefitsText ? '<h2 class="js-h2">Benefits</h2><p>' + esc(j.benefitsText) + '</p>' : '')
      + (j.postedDate ? '<p class="js-role__posted">Posted ' + SJ.dateLong(j.postedDate) + '</p>' : '');
  }

  function roleHTML(j) {
    var applied = S.applied[j.id];
    var session = S.session || SJ.SEEKER;
    var act;
    if (applied) {
      act = '<div class="js-applied" role="status"><p class="js-applied__say">You applied on ' + SJ.dateShort(applied.date) + '</p>'
        + '<p class="js-applied__more">' + esc(j.employer) + ' has your note and ' + esc(applied.file)
        + '. If they want to talk, they will email ' + esc(applied.email || session.email) + '.</p></div>'
        + '<div class="js-act__row">' + sendHTML(j)
        + (S.screen === 'applied' ? '' : '<button type="button" class="js-textbtn" data-act="applied">Roles you applied for</button>') + '</div>';
    } else {
      act = '<div class="js-act__row"><button type="button" class="pill pill--primary js-apply" id="js-apply" data-act="apply">'
        + 'Apply on Steeple</button>' + sendHTML(j) + '</div>'
        + '<p class="js-act__next">You sign in, write a short note and attach one résumé. ' + esc(j.employer)
        + ' reads it on Steeple.</p>';
    }
    var backLabel = S.screen === 'applied' ? 'Roles you applied for' : S.where.label;
    return backRow(backLabel, 'close', 'Close')
      + '<article class="js-role" data-role="' + j.id + '">'
      + '<header class="js-role__head"><h1 class="js-role__title">' + esc(j.title) + '</h1>'
      + '<p class="js-role__who">' + esc(whoLine(j)) + '</p></header>'
      + '<div class="js-role__cols">' + locatorHTML(j)
      + '<div class="js-role__main">' + factsHTML(j)
      + '<div class="js-act">' + act + '</div>'
      + '<div class="js-role__body">' + roleBodyHTML(j) + '</div></div></div>'
      + (applied ? '' : '<div class="js-stick"><button type="button" class="pill pill--primary pill--wide" id="js-apply-foot" '
        + 'data-act="apply">Apply on Steeple</button></div>')
      + '</article>';
  }

  /* ── sign-in, shared ────────────────────────────────────────────────── */

  function ssoHTML() {
    return '<div class="js-sso">'
      + '<button type="button" class="js-sso__btn js-sso__btn--google" id="js-sso-google" data-act="sso">' + ICON.google
      + '<span>Continue with Google</span></button>'
      + '<button type="button" class="js-sso__btn js-sso__btn--apple" id="js-sso-apple" data-act="sso">' + ICON.apple
      + '<span>Continue with Apple</span></button></div>';
  }

  /* ── apply: drawn from SJ.APPLY_QUESTIONS ───────────────────────────── */

  function applyQuestions(j) {
    return SJ.APPLY_QUESTIONS.filter(function (q) { return SJ.asked(q, j); });
  }

  function applyMissing(j) {
    return applyQuestions(j).filter(function (q) {
      if (q.kind === 'notice' || q.mayLeave) return false;
      var a = String(S.apply.answers[q.id] || '').trim();
      return q.kind === 'email' ? !/^\S+@\S+\.\S+$/.test(a) : !a;
    });
  }

  function applyQuestionHTML(q, j) {
    var vars = { employer: j.employer };
    var ask = esc(SJ.fill(q.ask, vars));
    var value = S.apply.answers[q.id];
    if (q.kind === 'notice') {
      return '<div class="js-notice"><p class="js-notice__say">' + ask + '</p><p class="js-notice__why">' + esc(SJ.fill(q.why, vars)) + '</p></div>';
    }
    if (q.kind === 'longText') {
      return '<label class="js-label" for="js-q-' + q.id + '">' + ask + '</label>'
        + '<textarea class="js-input js-input--note" id="js-q-' + q.id + '" data-apply="' + q.id + '" rows="7" placeholder="'
        + esc(q.hint) + '">' + esc(value || '') + '</textarea>';
    }
    if (q.kind === 'email') {
      return '<label class="js-label" for="js-q-' + q.id + '">' + ask + '</label>'
        + '<input class="js-input" type="email" id="js-q-' + q.id + '" data-apply="' + q.id
        + '" autocomplete="email" inputmode="email" value="' + esc(value || '') + '">';
    }
    if (q.kind === 'file') {
      return '<p class="js-label" id="js-q-' + q.id + '-label">' + ask + '</p>'
        + (value
          ? '<p class="js-file"><span class="js-file__name">' + esc(value) + '</span>'
            + '<button type="button" class="js-textbtn" data-act="file-remove" data-q="' + q.id + '">Remove</button></p>'
          : '<p class="js-file"><button type="button" class="pill js-pill" id="js-file" data-act="file-choose" data-q="' + q.id
            + '" aria-describedby="js-q-' + q.id + '-label">Choose a file</button><span class="js-note">' + esc(q.hint) + '</span></p>')
        + '<input type="file" id="js-file-input" data-apply-file="' + q.id + '" accept="' + q.accept + '" hidden>';
    }
    return '';
  }

  function unreadyText(missing) {
    var names = missing.map(function (q) { return q.missing; });
    return 'Add ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0]) + ' to send.';
  }

  function applyHTML(j) {
    var a = S.apply;
    var who = '<p class="js-apply__for">' + esc(j.title) + '<span>' + esc(whoLine(j)) + '</span></p>';
    var body;
    if (a.step === 'signin') {
      body = '<h1 class="js-h1">Apply on Steeple</h1>' + who
        + '<p class="js-lead">Sign in so ' + esc(j.employer) + ' knows who is applying.</p>' + ssoHTML()
        + '<p class="js-note">Steeple takes your name and email address from Google or Apple. There is nothing more to set up.</p>';
    } else if (a.step === 'form') {
      var missing = applyMissing(j);
      body = '<h1 class="js-h1">Apply on Steeple</h1>' + who
        + '<p class="js-lead">Applying as ' + esc(S.session.name) + '.</p>'
        + applyQuestions(j).map(function (q) { return applyQuestionHTML(q, j); }).join('')
        + '<div class="js-submit"><p class="js-privacy">' + esc(j.employer) + ' sees your name, email address, note and résumé. Nothing else.</p>'
        + '<button type="button" class="pill pill--primary" id="js-send-application" data-act="apply-send"'
        + (missing.length ? ' disabled' : '') + '>Send application</button>'
        + '<p class="js-note js-note--slot" id="js-unready">' + (missing.length ? unreadyText(missing) : '') + '</p></div>';
    } else {
      body = '<h1 class="js-h1">Application sent</h1>' + who
        + '<p class="js-lead">' + esc(j.employer) + ' has your note and résumé. If they want to talk, they will email you at '
        + esc(a.answers.replyEmail) + '.</p>'
        + '<p class="js-lead">You can find it again under Roles you applied for.</p>'
        + '<div class="js-page__row js-page__row--pair"><button type="button" class="pill js-pill" id="js-see-applied" data-act="applied">'
        + 'See roles you applied for</button>'
        + '<button type="button" class="js-textbtn" id="js-apply-done" data-act="apply-back">Back to the role</button></div>';
    }
    return (a.step === 'sent' ? '' : backRow('Back to the role', 'apply-back'))
      + '<div class="js-page js-apply' + (a.step === 'sent' ? ' js-page--top' : '') + '" data-step="' + a.step + '">' + body + '</div>';
  }

  /* ── the seeker's list of roles applied for ─────────────────────────── */

  function appliedIds() {
    return Object.keys(S.applied).sort(function (a, b) { return S.applied[a].date < S.applied[b].date ? 1 : -1; });
  }

  function appliedLeft() {
    var head = '<h1 class="js-office__title">Roles you applied for</h1>';
    if (!seeker()) {
      return { head: head, list: '<div class="js-prose"><p>Each role you apply for on Steeple is listed here, with the day you sent it.</p></div>' };
    }
    var ids = appliedIds();
    if (!ids.length) {
      return {
        head: head,
        list: '<div class="js-prose"><p>You have not applied for a role yet. When you do, it is listed here with the day you sent it.</p></div>'
          + '<div class="js-office__go"><button type="button" class="pill js-pill" data-act="home">Browse roles</button></div>',
      };
    }
    return {
      head: head,
      list: '<ul class="js-list">' + ids.map(function (id) {
        return '<li class="js-item">' + rowHTML(job(id), { right: 'Applied ' + SJ.dateShort(S.applied[id].date) }) + '</li>';
      }).join('') + '</ul>'
        + '<div class="js-prose js-prose--after"><p>Each employer has your note and résumé, and writes to the email address you gave'
        + ' if they want to talk. Steeple does not show them anything else about you.</p></div>'
        + '<div class="js-office__go"><button type="button" class="pill js-pill" data-act="home">Browse roles</button></div>',
    };
  }

  function appliedSignInHTML() {
    return '<div class="js-page js-page--top"><h2 class="js-h1">Sign in to see them</h2>'
      + '<p class="js-lead">Sign in the way you did when you applied.</p>' + ssoHTML() + '</div>';
  }

  /* ── employer: post a role, drawn from SJ.POST_QUESTIONS ────────────── */

  function draftFrom(j) {
    var host = j.sourceUrl.replace(/^https?:\/\//, '').split('/')[0].replace(/^www\./, '');
    return {
      title: j.title, employer: j.employer, city: j.city, state: j.state, employment: j.employment,
      tradition: j.tradition || '', summary: j.summary || '', responsibilities: j.responsibilities.join('\n'),
      qualifications: j.qualifications.join('\n'), about: j.aboutEmployer || '', benefits: j.benefitsText || '',
      host: host,
      answers: {
        pay: j.pay ? { min: j.pay.min, max: j.pay.max, period: j.pay.period, text: j.pay.text } : null,
        closes: j.closingDate || null,
        sof: j.statementOfFaith ? 'yes' : null,
      },
      left: {},
    };
  }

  /* A second role starts with what is already known of the organization. */
  function blankDraft() {
    var org = S.posted.length ? S.posted[0].draft : null;
    return {
      title: '', employer: org ? org.employer : '', city: org ? org.city : '', state: org ? org.state : '',
      employment: 'fullTime', tradition: org ? org.tradition : '', summary: '', responsibilities: '',
      qualifications: '', about: org ? org.about : '', benefits: '', host: null,
      answers: { pay: null, closes: null, sof: null }, left: {},
    };
  }

  function question(id) {
    return SJ.POST_QUESTIONS.filter(function (q) { return q.id === id; })[0];
  }

  function answered(d, id) { return d.answers[id] != null; }

  /* What the employer sees as their answer. */
  function answerText(d, q) {
    var a = d.answers[q.id];
    if (a == null) return null;
    if (q.kind === 'payRange') return SJ.payLong(a);
    var option = (q.options || []).filter(function (o) { return o.value === a; })[0];
    if (option) return q.kind === 'date' ? option.label : option.says;
    return SJ.dateLong(a);
  }

  function openQuestions(d) {
    return SJ.POST_QUESTIONS.filter(function (q) { return !answered(d, q.id); });
  }

  function leftSaysList(d) {
    var says = openQuestions(d).map(function (q) { return '“' + (q.leftSaysLong || q.leftSays) + '”'; });
    if (!says.length) return '';
    return says.length > 1 ? says.slice(0, -1).join(', ') + ' and ' + says[says.length - 1] : says[0];
  }

  function parseDate(text) {
    var t = String(text || '').trim();
    var m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    if (m) return m[3] + '-' + pad(Number(m[1])) + '-' + pad(Number(m[2]));
    var d = new Date(t + ' 12:00');
    if (!t || isNaN(d.getTime())) return null;
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function questionHTML(q) {
    var p = S.post;
    var d = p.draft;
    var found = p.mode === 'import' && p.asked.indexOf(q.id) !== -1;
    var vars = { employer: d.employer || 'your organization' };
    var fields = '';
    if (q.kind === 'payRange') {
      fields = '<input class="js-input js-input--num" id="js-pay-min" inputmode="numeric" aria-label="Lowest pay in dollars" placeholder="From $">'
        + '<input class="js-input js-input--num" id="js-pay-max" inputmode="numeric" aria-label="Highest pay in dollars" placeholder="To $">'
        + '<select class="js-input js-select js-select--short" id="js-pay-period" aria-label="Pay period"><option value="year">a year</option>'
        + '<option value="hour">an hour</option><option value="month">a month</option></select>'
        + '<button type="button" class="pill js-pill" data-act="post-answer" data-q="pay" data-value="range">Add pay</button>';
    } else if (q.kind === 'date') {
      fields = '<input class="js-input js-input--date" id="js-closes" type="text" inputmode="numeric" autocomplete="off" '
        + 'aria-label="Closing date" placeholder="MM/DD/YYYY">'
        + '<button type="button" class="pill js-pill" data-act="post-answer" data-q="' + q.id + '" data-value="date">Add date</button>';
    }
    (q.options || []).forEach(function (o) {
      fields += '<button type="button" class="pill js-pill" data-act="post-answer" data-q="' + q.id + '" data-value="' + o.value + '">'
        + esc(o.label) + '</button>';
    });
    if (q.mayLeave) {
      fields += '<button type="button" class="js-textbtn js-q__leave" data-act="post-leave" data-q="' + q.id + '">' + esc(q.leave) + '</button>';
    }
    return '<div class="js-q' + (found ? ' js-q--found' : '') + '" id="js-q-' + q.id + '"><p class="js-q__ask">'
      + esc(SJ.fill(found ? q.askFound : q.ask, vars)) + '</p>'
      + '<p class="js-q__why">' + esc(SJ.fill(q.why, vars).trim()) + '</p>'
      + (p.qError === q.id ? '<p class="js-q__error" role="alert">' + esc(p.qErrorText) + '</p>' : '')
      + '<div class="js-q__fields">' + fields + '</div></div>';
  }

  function factEdit(q) {
    var d = S.post.draft;
    var value = answerText(d, q);
    var inner;
    if (value) {
      inner = '<span class="js-fact__value">' + esc(value) + '</span><button type="button" class="js-edit" data-act="post-reopen" data-q="'
        + q.id + '" aria-label="Change ' + q.fact.toLowerCase() + '">Change</button>';
    } else if (d.left[q.id]) {
      inner = '<span class="js-fact__left"><span class="js-fact__value is-none">Left for now</span>'
        + '<span class="js-fact__note">Seekers will see “' + esc(q.leftSays) + '”. You can add it later.</span></span>'
        + '<button type="button" class="js-edit" data-act="post-reopen" data-q="' + q.id + '" aria-label="Answer ' + q.fact.toLowerCase() + '">Answer</button>';
    } else {
      inner = questionHTML(q);
    }
    var open = !value && !d.left[q.id];
    return '<div class="js-fact' + (open ? ' js-fact--ask' : ' js-fact--edit') + '"><dt>' + q.fact + '</dt><dd>' + inner + '</dd></div>';
  }

  var FIELD_LABELS = {
    title: 'Role title', employer: 'Organization', city: 'Town', state: 'State', tradition: 'Tradition',
    summary: 'Summary', responsibilities: 'Responsibilities, one to a line',
    qualifications: 'Qualifications, one to a line', about: 'About your organization', benefits: 'Benefits',
  };

  function inputHTML(key, multiline) {
    var value = S.post.draft[key] || '';
    var id = 'js-f-' + key;
    return '<label class="js-label js-label--tight" for="' + id + '">' + FIELD_LABELS[key] + '</label>'
      + (multiline
        ? '<textarea class="js-input" id="' + id + '" data-field="' + key + '" rows="' + multiline + '">' + esc(value) + '</textarea>'
        : '<input class="js-input" id="' + id + '" data-field="' + key + '" type="text" value="' + esc(value) + '">');
  }

  function editing(key) { return S.post.mode === 'blank' || S.post.editing[key]; }

  function editButton(key, what) {
    return '<button type="button" class="js-edit" data-act="post-edit" data-field="' + key + '" aria-label="Edit ' + what + '">Edit</button>';
  }

  function doneButton(key) {
    return S.post.mode === 'blank' ? ''
      : '<button type="button" class="pill js-pill js-done" data-act="post-done" data-field="' + key + '">Done</button>';
  }

  function sectionEdit(key, title, multiline) {
    var d = S.post.draft;
    if (editing(key)) return '<div class="js-sect">' + inputHTML(key, multiline) + doneButton(key) + '</div>';
    if (!d[key]) return '';
    var isList = key === 'responsibilities' || key === 'qualifications';
    var body = isList
      ? '<ul class="js-points">' + d[key].split('\n').filter(Boolean).map(function (line) { return '<li>' + esc(line) + '</li>'; }).join('') + '</ul>'
      : '<p' + (key === 'summary' ? ' class="js-role__lead"' : '') + '>' + esc(d[key]) + '</p>';
    if (!title) return '<div class="js-sect js-sect--bare">' + body + editButton(key, 'the summary') + '</div>';
    return '<div class="js-sect"><div class="js-sect__head"><h2 class="js-h2">' + title + '</h2>'
      + editButton(key, title.toLowerCase()) + '</div>' + body + '</div>';
  }

  /* An organization that has signed in and confirmed the statement publishes
     straight from the role. */
  function canPublish() { return employer() && S.orgConfirmed; }

  function postCheckHTML() {
    var d = S.post.draft;
    var head;
    if (editing('title')) {
      head = '<div class="js-sect">' + inputHTML('title') + inputHTML('employer')
        + '<div class="js-pair"><div>' + inputHTML('city') + '</div><div>' + inputHTML('state') + '</div></div>'
        + doneButton('title') + '</div>';
    } else {
      head = '<header class="js-role__head"><div class="js-sect__head"><h1 class="js-role__title">' + esc(d.title) + '</h1>'
        + editButton('title', 'the title, organization and town') + '</div>'
        + '<p class="js-role__who">' + esc(d.employer + ', ' + d.city + ', ' + d.state) + '</p></header>';
    }
    var employment = '<div class="js-fact js-fact--edit"><dt>Employment</dt><dd><select class="js-input js-select js-select--short" '
      + 'id="js-f-employment" data-field="employment" aria-label="Employment">'
      + SJ.HOURS_LABELS.map(function (p) {
        return '<option value="' + p[0] + '"' + (p[0] === d.employment ? ' selected' : '') + '>' + p[1] + '</option>';
      }).join('') + '</select></dd></div>';
    var tradition = editing('tradition') || !d.tradition
      ? '<div class="js-fact js-fact--edit"><dt>Tradition</dt><dd><input class="js-input" id="js-f-tradition" data-field="tradition" '
        + 'type="text" aria-label="Tradition" value="' + esc(d.tradition) + '" placeholder="For example, Anglican (ACNA)"></dd></div>'
      : '<div class="js-fact js-fact--edit"><dt>Tradition</dt><dd><span class="js-fact__value">' + esc(d.tradition) + '</span>'
        + editButton('tradition', 'the tradition') + '</dd></div>';
    return '<article class="js-role js-role--edit">' + head
      + '<dl class="js-facts">' + factEdit(question('pay')) + employment + factEdit(question('closes')) + tradition
      + factEdit(question('sof')) + '</dl>'
      + '<div class="js-role__body">'
      + sectionEdit('summary', '', 4)
      + sectionEdit('responsibilities', 'Responsibilities', 6)
      + sectionEdit('qualifications', 'Qualifications', 5)
      + sectionEdit('about', 'About ' + esc(d.employer || 'your organization'), 3)
      + sectionEdit('benefits', 'Benefits', 2)
      + '</div></article>';
  }

  function statusRow(d, status) {
    return '<ul class="js-list"><li class="js-item"><div class="js-row js-row--static"><span class="js-row__title">' + esc(d.title) + '</span>'
      + '<span class="js-row__pay is-none">' + esc(status) + '</span>'
      + '<span class="js-row__meta">' + esc(d.employer + ', ' + d.city + ', ' + d.state) + '</span></div></li></ul>';
  }

  function postLeft() {
    var p = S.post;
    var d = p.draft;
    if (p.step === 'start') {
      return {
        head: '<h1 class="js-office__title">Post a role</h1>',
        list: '<div class="js-prose"><p>Posting is free. There is no trial period and no card to enter.</p>'
          + '<p>The role is public as soon as you publish it.</p>'
          + '<p>The first time, you confirm a two-sentence statement of belief for your organization. It is asked once.</p></div>'
          + '<div class="js-office__go js-office__go--quiet"><button type="button" class="js-textbtn" data-act="posted">'
          + 'Already posted? See the roles you posted</button></div>',
      };
    }
    if (p.step === 'check') {
      var open = openQuestions(d);
      var intro = p.mode === 'import'
        ? 'Filled in from ' + esc(d.host) + '. Check that it reads the way you want a seeker to read it.'
        : 'Write the role the way you want a seeker to read it.';
      var heading = p.mode === 'import'
        ? (p.asked.length ? cap(plural(p.asked.length, 'thing')) + ' your listing did not say' : '')
        : 'Three things seekers look for first';
      var list = p.mode === 'import' ? p.asked.map(question) : SJ.POST_QUESTIONS;
      var qs = list.length ? '<h2 class="js-sub">' + heading + '</h2>'
        + '<ul class="js-list">' + list.map(function (q) {
          var value = answerText(d, q);
          var status = value || (d.left[q.id] ? 'Left for now' : 'To answer');
          return '<li class="js-item"><button type="button" class="js-placerow" data-act="post-jump" data-q="' + q.id + '">'
            + '<span class="js-placerow__name">' + q.fact + '</span><span class="js-placerow__n' + (value ? '' : d.left[q.id] ? ' is-left' : ' is-open') + '">'
            + esc(status) + '</span></button></li>';
        }).join('') + '</ul>' : '';
      var note = open.length
        ? 'You can go on without ' + (open.length === 1 ? 'it' : 'them') + '. Seekers will see ' + leftSaysList(d) + '.'
        : 'Everything a seeker looks for first is there.';
      return {
        head: '<h1 class="js-office__title">' + (p.mode === 'import' ? 'Check the role' : 'Write the role') + '</h1>'
          + '<p class="js-office__intro">' + intro + '</p>',
        list: qs + '<p class="js-note js-office__note">' + note + '</p>'
          + '<div class="js-office__go js-office__go--bar"><button type="button" class="pill pill--primary" id="js-continue" '
          + 'data-act="post-continue">' + (canPublish() ? 'Publish the role' : 'Continue') + '</button></div>',
      };
    }
    if (p.step === 'sign') {
      var sign;
      if (!employer()) {
        sign = '<p class="js-sign__ask">Sign in, so Steeple knows where to send applications. There is nothing else to set up.</p>' + ssoHTML();
      } else {
        sign = '<p class="js-sign__ask">Publishing as ' + esc(S.session.name) + '. Applications are emailed to ' + esc(S.session.email) + '.</p>'
          + (S.orgConfirmed ? '' : statementHTML(d))
          + '<button type="button" class="pill pill--primary js-sign__go" id="js-publish" data-act="post-publish"'
          + (S.orgConfirmed || p.confirmed ? '' : ' disabled') + '>Publish the role</button>';
      }
      return {
        head: '<h1 class="js-office__title">Publish the role</h1>',
        list: statusRow(d, SJ.payShort(d.answers.pay) || 'Pay not stated') + '<div class="js-sign">' + sign + '</div>'
          + '<div class="js-office__go js-office__go--quiet"><button type="button" class="js-textbtn" data-act="post-back">'
          + 'Back to the role</button></div>',
      };
    }
    return {
      head: '<h1 class="js-office__title">' + esc(d.employer) + '</h1>',
      list: statusRow(d, 'Live')
        + '<div class="js-office__go"><button type="button" class="pill js-pill" data-act="post">Post another role</button></div>',
    };
  }

  /* Asked once per organization, in the last step before the first role is
     published. The wording is SJ.STATEMENT and nowhere else. */
  function statementHTML(d) {
    var st = SJ.STATEMENT;
    return '<div class="js-statement"><p class="js-statement__why">' + esc(d.employer || 'Your organization')
      + ' confirms this once, before its first role is published.</p>'
      + '<blockquote class="js-statement__text">' + esc(st.text) + '</blockquote>'
      + '<button type="button" class="js-check" id="js-confirm" role="checkbox" aria-checked="' + !!S.post.confirmed
      + '" data-act="confirm-toggle"><span class="js-check__box">' + ICON.tick + '</span><span>' + esc(st.confirm) + '</span></button>'
      + '<p class="js-statement__note">' + esc(st.note) + '</p></div>';
  }

  function draftBase() {
    if (S.post.mode === 'import') return SJ.jobById(SJ.IMPORT_ID);
    var d = S.post.draft;
    var town = SJ.TOWNS[SJ.slug(d.city + ' ' + d.state)];
    var org = S.posted.length && S.posted[0].id ? SJ.jobById(S.posted[0].id) : null;
    return {
      id: null, employerType: org ? org.employerType : 'church', roleType: null, hoursNote: null,
      lat: town ? town.lat : null, lng: town ? town.lng : null, area: town ? town.area : null,
      noFixedPlace: false, housing: null, attendance: null, postedDate: SJ.TODAY,
    };
  }

  /* The role as seekers will see it, from what the employer has written. */
  function jobFromDraft(d, base) {
    var lines = function (text) {
      return String(text || '').split('\n').map(function (line) { return line.trim(); }).filter(Boolean);
    };
    var a = d.answers;
    return Object.assign({}, base, {
      title: d.title, employer: d.employer, city: d.city, state: d.state, employment: d.employment,
      tradition: d.tradition || null, summary: d.summary, responsibilities: lines(d.responsibilities),
      qualifications: lines(d.qualifications), aboutEmployer: d.about || null, benefitsText: d.benefits || null,
      pay: a.pay || null, closingDate: a.closes && a.closes !== 'none' ? a.closes : null,
      openUntilFilled: a.closes === 'none', statementOfFaith: a.sof === 'yes' ? true : null, sofNotRequired: a.sof === 'no',
    });
  }

  function previewHTML() {
    var j = jobFromDraft(S.post.draft, draftBase());
    return '<article class="js-role js-role--preview"><p class="js-preview__say">How seekers will see it</p>'
      + '<header class="js-role__head"><h1 class="js-role__title">' + esc(j.title) + '</h1>'
      + '<p class="js-role__who">' + esc(whoLine(j)) + '</p></header>'
      + factsHTML(j) + '<div class="js-role__body">' + roleBodyHTML(j) + '</div></article>';
  }

  /* Publishing is simulated: the role joins this page's listings at once. */
  function publish() {
    var p = S.post;
    var base = draftBase();
    var role = jobFromDraft(p.draft, base);
    var id = null;
    if (p.mode === 'import') {
      Object.assign(base, role);
      id = base.id;
    } else if (role.lat != null) {
      id = SJ.slug(role.employer + ' ' + role.title);
      while (SJ.jobById(id)) id += '-2';
      role.id = id;
      SJ.addJob(role);
    }
    p.first = !S.orgConfirmed;
    S.orgConfirmed = true;
    S.posted = [{ draft: p.draft, id: id }].concat(S.posted.filter(function (r) { return !id || r.id !== id; }));
    S.inboxAt = 0;
    p.step = 'published';
    commit('replace', { sheetTop: true, listTop: true });
    window.scrollTo(0, 0);
  }

  function postRight() {
    var p = S.post;
    var d = p.draft;
    if (p.step === 'start') {
      return '<div class="js-page js-page--top"><h2 class="js-h1">Is the role already posted somewhere?</h2>'
        + '<p class="js-lead">Paste its link and Steeple fills in the page for you.</p>'
        + '<label class="js-label" for="js-url">Link to the role</label>'
        + '<input class="js-input" id="js-url" type="url" inputmode="url" autocomplete="off" placeholder="https://" value="' + esc(p.url) + '">'
        + '<p class="js-q__error js-note--slot" role="alert">' + esc(p.error || '') + '</p>'
        + '<div class="js-page__row"><button type="button" class="pill pill--primary" id="js-import" data-act="post-import">'
        + 'Fill in from this link</button></div>'
        + '<p class="js-lead js-lead--second">Not posted anywhere yet?</p>'
        + '<div class="js-page__row"><button type="button" class="pill js-pill" id="js-blank" data-act="post-blank">'
        + 'Start with a blank role</button></div></div>';
    }
    if (p.step === 'check') return postCheckHTML();
    if (p.step === 'sign') return previewHTML();
    var open = openQuestions(d);
    var j = job(S.posted[0].id);
    return '<div class="js-page js-page--top js-published"><h1 class="js-h1">Published</h1>'
      + '<p class="js-lead">' + esc(d.title) + ' is public on Steeple now. This is how seekers see it in the list.</p>'
      + '<div class="js-preview">' + (j ? rowHTML(j) : statusRow(d, SJ.payShort(d.answers.pay) || 'Pay not stated')) + '</div>'
      + (open.length ? '<p class="js-lead">You left ' + (open.length === 1 ? 'one question' : open.length + ' questions')
        + ' open, so seekers will see ' + leftSaysList(d) + '.</p>' : '')
      + (p.first ? '<p class="js-lead">' + esc(d.employer) + ' has confirmed the statement, so later roles are published without that step.</p>' : '')
      + '<div class="js-page__row js-page__row--pair">'
      + (j ? '<button type="button" class="pill pill--primary" id="js-see-role" data-act="row" data-role="' + j.id + '">See the role</button>' : '')
      + '<button type="button" class="' + (j ? 'js-textbtn' : 'pill js-pill') + '" id="js-see-roles" data-act="posted">Roles you posted</button>'
      + '</div></div>';
  }

  /* ── employer: roles posted, and the applications to them ───────────── */

  function applications(role) {
    if (!role || role.id !== SJ.IMPORT_ID) return [];
    var mine = S.applied[SJ.IMPORT_ID];
    var list = SJ.APPLICATIONS.slice();
    if (mine) {
      list.unshift({ id: 'me', name: SJ.SEEKER.name, email: mine.email || SJ.SEEKER.email, date: mine.date, file: mine.file, note: mine.note, resume: [] });
    }
    return list.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  }

  function postedRole() { return S.posted[Math.min(S.inboxAt, S.posted.length - 1)]; }

  function postedLeft() {
    if (!employer() || !S.posted.length) {
      return {
        head: '<h1 class="js-office__title">Roles you posted</h1>',
        list: '<div class="js-prose"><p>The roles your organization has posted are listed here, each with the applications sent to it.</p></div>',
      };
    }
    return {
      head: '<h1 class="js-office__title">' + esc(S.posted[0].draft.employer) + '</h1>',
      list: '<ul class="js-list">' + S.posted.map(function (role, i) {
        var d = role.draft;
        var n = applications(role).length;
        return '<li class="js-item"><button type="button" class="js-row' + (role === postedRole() ? ' is-current' : '') + '" id="js-inbox-role-' + i
          + '" data-act="inbox-role" data-i="' + i + '"><span class="js-row__title">' + esc(d.title) + '</span>'
          + '<span class="js-row__pay is-none">Live, ' + (n ? plural(n, 'application') : 'no applications yet') + '</span>'
          + '<span class="js-row__meta">' + esc(d.city + ', ' + d.state) + '</span></button></li>';
      }).join('') + '</ul>'
        + '<div class="js-office__go"><button type="button" class="pill js-pill" id="js-post-another" data-act="post">Post another role</button></div>',
    };
  }

  function postedRight() {
    if (!employer() || !S.posted.length) {
      return '<div class="js-page js-page--top"><h2 class="js-h1">Sign in to see them</h2>'
        + '<p class="js-lead">Sign in the way you did when you posted. Applications are kept there.</p>' + ssoHTML() + '</div>';
    }
    var role = postedRole();
    var d = role.draft;
    var apps = applications(role);
    var back = backRow(S.posted[0].draft.employer, 'inbox-close');
    if (!apps.length) {
      return back + '<div class="js-page js-inbox"><h1 class="js-h1">' + esc(d.title) + '</h1>'
        + '<p class="js-lead">Live on Steeple. No applications yet.</p>'
        + '<p class="js-lead">Each one arrives here, and is also emailed to ' + esc(S.session.email) + '.</p></div>';
    }
    return back + '<div class="js-page js-inbox"><h1 class="js-h1">' + esc(d.title) + '</h1>'
      + '<p class="js-lead">Live on Steeple. ' + cap(plural(apps.length, 'application')) + ', newest first.</p>'
      + '<ol class="js-apps">' + apps.map(function (a) {
        return '<li class="js-app"><div class="js-app__head"><h2 class="js-app__name">' + esc(a.name) + '</h2>'
          + '<p class="js-app__when">' + SJ.dateShort(a.date) + '</p></div>'
          + '<p class="js-app__email">' + esc(a.email) + '</p>'
          + '<p class="js-app__note">' + esc(a.note) + '</p>'
          + '<div class="js-app__act"><button type="button" class="pill js-pill" data-act="resume-open" data-id="' + a.id + '">Open ' + esc(a.file) + '</button>'
          + '<button type="button" class="pill js-pill" data-act="reply" data-id="' + a.id + '" aria-expanded="' + !!S.replied[a.id] + '">Reply by email</button>'
          + (S.replied[a.id] ? '<div class="js-draft js-draft--reply"><p class="js-draft__label">Write to</p>'
            + '<p class="js-draft__main">' + esc(a.email) + '</p>'
            + '<p class="js-draft__more">Subject: ' + esc(d.title + ' at ' + d.employer) + '</p>'
            + '<button type="button" class="pill js-pill js-pill--said' + (S.replied[a.id] === 'copied' ? ' is-said' : '')
            + '" data-act="reply-copy" data-id="' + a.id + '">' + (S.replied[a.id] === 'copied' ? 'Address copied' : 'Copy address') + '</button></div>' : '')
          + '</div></li>';
      }).join('') + '</ol></div>';
  }

  /* The résumé opens on the page, over the inbox. */
  function resumeHTML() {
    var a = applications(postedRole()).filter(function (x) { return x.id === S.resumeOpen; })[0];
    if (!a) return '';
    return '<div class="js-viewer" id="js-viewer" role="dialog" aria-label="' + esc(a.file) + '">'
      + '<div class="js-viewer__bar"><p class="js-viewer__name">' + esc(a.file) + '</p>'
      + '<button type="button" class="pill js-pill" id="js-viewer-close" data-act="resume-close">Close</button></div>'
      + '<div class="js-viewer__page"><p class="js-viewer__who">' + esc(a.name) + '</p><p class="js-viewer__mail">' + esc(a.email) + '</p>'
      + (a.resume || []).map(function (line) { return '<p class="js-viewer__line">' + esc(line) + '</p>'; }).join('')
      + '</div></div>';
  }

  /* ── over the map: the way out, the note, and the phone's card ──────── */

  function mapOverHTML(m) {
    var parent = SJ.parentOf(S.where);
    var html = '';
    if (parent && !isHome()) {
      html += '<button type="button" class="js-mapout" id="js-mapout" data-act="where-out">' + ICON.back
        + '<span>All of ' + esc(SJ.theName(parent)) + '</span></button>';
    }
    var selected = job(S.selectedId);
    var card = '';
    if (isPhone()) {
      if (isTowns()) {
        var here = m.here;
        card = '<div class="js-mapcard" id="js-mapcard"><div class="js-mapcard__head"><p class="js-mapcard__name">'
          + esc(S.where.label) + '</p><button type="button" class="js-iconbtn" data-act="where-out" aria-label="Close '
          + esc(S.where.label) + '">' + ICON.x + '</button></div><div class="js-mapcard__rows">'
          + (here.length ? here.map(function (j) { return rowHTML(j); }).join('')
            : '<p class="js-mapcard__none">No roles here match your filters.</p>')
          + '</div></div>';
      } else if (selected && !selected.noFixedPlace) {
        var others = JOBS.filter(function (o) { return !o.noFixedPlace && o.id !== selected.id && SJ.townKey(o) === SJ.townKey(selected) && SJ.matches(o, S.filters); }).length;
        card = '<div class="js-mapcard js-mapcard--one" id="js-mapcard"><div class="js-mapcard__rows">' + rowHTML(selected) + '</div>'
          + '<button type="button" class="js-iconbtn" data-act="deselect" aria-label="Clear the selected role">' + ICON.x + '</button>'
          + (others ? '<button type="button" class="js-mapcard__more" data-act="where-id" data-id="town:' + SJ.townKey(selected) + '">'
            + plural(others, 'more role') + ' in ' + esc(selected.city) + '</button>' : '')
          + '</div>';
      }
    }
    var note = '';
    var keyed = m.hidden.length || (!m.here.length && leftOut(m).length);
    if (m.hidden.length) {
      note = '<p class="js-mapnote js-mapnote--keyed" id="js-mapnote"><span class="js-mapnote__key"></span><span>Outlined places have roles your filters leave out.</span></p>';
    } else if (!m.here.length && leftOut(m).length) {
      note = '<p class="js-mapnote js-mapnote--keyed" id="js-mapnote"><span class="js-mapnote__key"></span><span>No roles here match your filters. '
        + 'Outlined places have roles they leave out.</span></p>';
    } else if (!m.here.length && m.total) {
      note = '<p class="js-mapnote" id="js-mapnote">No roles ' + esc(SJ.inPhrase(S.where)) + (SJ.filterCount(S.filters) ? ' match your filters.' : ' yet.') + '</p>';
    } else if (m.remote.length && !isFocused()) {
      note = '<p class="js-mapnote" id="js-mapnote">' + plural(m.remote.length, 'remote role') + (m.remote.length === 1 ? ' is' : ' are')
        + ' not on the map. <a href="#js-remote" data-act="show-remote">See ' + (m.remote.length === 1 ? 'it' : 'them') + ' in the list</a></p>';
    }
    return html + '<div class="js-mapfoot">' + (card && !keyed ? '' : note) + card + '</div>';
  }

  /* Where a place has roles but the filters leave every one out, the map
     draws them in outline rather than going blank. */
  function leftOut(m) {
    if (m.hidden.length) return m.hidden;
    if (m.here.length || !SJ.filterCount(S.filters) || S.where.kind === 'nation') return [];
    var frameWhere = isTowns() ? SJ.parentOf(S.where) : S.where;
    return JOBS.filter(function (j) { return !j.noFixedPlace && !SJ.matches(j, S.filters) && SJ.inWhere(j, frameWhere); });
  }

  /* On desktop an open role is a panel beside the list; the map stays in view. */
  function roleBeside() { return !isPhone() && root.getAttribute('data-kind') === 'role'; }

  function mapVisible() {
    if (isPhone()) return root.getAttribute('data-pane') === 'left' && root.getAttribute('data-view') === 'map';
    return root.getAttribute('data-sheet') !== '1' || roleBeside();
  }

  function renderMap() {
    var m = model();
    mapOverEl.innerHTML = mapOverHTML(m);
    var foot = mapOverEl.querySelector('.js-mapfoot');
    var out = mapOverEl.querySelector('.js-mapout');
    var current = mapOverEl.querySelector('.js-row.is-current');
    if (current && current.parentNode.scrollHeight > current.parentNode.clientHeight) {
      current.parentNode.scrollTop = current.offsetTop - current.parentNode.offsetTop;
    }
    var frameWhere = isTowns() ? SJ.parentOf(S.where) : S.where;
    var frame = JOBS.filter(function (j) { return SJ.inWhere(j, frameWhere); });
    /* Pressing a mark, a band or a way out never moves the map. It goes to a
       place only for a search, for "near this role", and when first shown. */
    var key = isPhone() ? 'p' : 'd';
    var needFit = fitPending || key !== mapFrameKey;
    mapFrameKey = key;
    fitPending = false;
    var parent = SJ.parentOf(S.where);
    var panel = roleBeside() ? sheetEl.offsetWidth : 0;
    SJMap.ensure(mapEl, {
      onPlace: function (id) { setWhere(SJ.wherePlace(id)); },
      onTown: function (townKey) { setWhere(SJ.whereTown(townKey)); },
      onTowns: function (townKeys) { setWhere(SJ.whereTowns(townKeys)); },
      onPin: function (id) { openRole(id); },
    });
    SJMap.render({
      where: S.where,
      kept: SJ.placed(S.filters),
      hidden: leftOut(m),
      frame: frame,
      selectedId: S.selectedId,
      focusTowns: S.where.kind === 'town' ? [S.where.townKey] : S.where.kind === 'towns' ? S.where.townKeys : [],
      focusPlace: !isFocused() ? null : S.where.kind === 'place' ? S.where.id : isTowns() && parent && parent.kind === 'place' ? parent.id : null,
      fitSelected: !!S.where.around,
      /* Names keep clear of where the way out and the note sit, whether or not
         they are showing, so a press does not shuffle them. */
      reserve: { top: 58, bottom: isPhone() ? 96 : 64 },
      cover: {
        top: out ? 58 : 0,
        bottom: foot && foot.offsetHeight ? foot.offsetHeight + (isPhone() ? 26 : 24) : 0,
        left: panel,
      },
    }, needFit, revealPin && panel > 0);
    revealPin = false;
  }

  /* ── render ─────────────────────────────────────────────────────────── */

  function normalize() {
    if (S.selectedId && !job(S.selectedId)) S.selectedId = null;
    if (!S.selectedId) S.open = false;
    if (S.screen === 'apply' && (!S.apply || !job(S.apply.roleId))) S.screen = 'browse';
  }

  function sheetContent() {
    if (S.screen === 'apply') return applyHTML(job(S.apply.roleId));
    if (S.screen === 'post') return postRight();
    if (S.screen === 'posted') return postedRight();
    if (S.screen === 'applied' && !seeker()) return appliedSignInHTML();
    if (S.open && S.selectedId) return roleHTML(job(S.selectedId));
    return null;
  }

  function paneFor(hasSheet) {
    if (S.screen === 'post') return 'both';
    if (S.screen === 'posted') return employer() && S.posted.length ? (S.inboxOpen ? 'right' : 'left') : 'both';
    if (S.screen === 'applied' && !seeker()) return 'both';
    return hasSheet ? 'right' : 'left';
  }

  function stepFor() {
    if (S.screen === 'post') return S.post.step;
    if (S.screen === 'apply') return S.apply.step;
    if (S.screen === 'posted') return employer() && S.posted.length ? 'list' : 'signin';
    if (S.screen === 'applied') return seeker() ? 'list' : 'signin';
    return '';
  }

  function render(opts) {
    opts = opts || {};
    normalize();
    var keepList = listEl.scrollTop;
    var keepSheet = sheetEl.scrollTop;
    var filtersEl = document.getElementById('js-filters');
    var keepFilters = filtersEl ? filtersEl.scrollTop : 0;
    var keepFiltersBody = filtersEl ? filtersEl.querySelector('.js-filters__body').scrollTop : 0;

    var sheet = sheetContent();
    var browsing = S.screen === 'browse' || S.screen === 'apply';
    root.setAttribute('data-screen', S.screen);
    root.setAttribute('data-view', S.screen === 'browse' ? S.view : 'list');
    root.setAttribute('data-pane', paneFor(!!sheet));
    root.setAttribute('data-step', stepFor());
    root.setAttribute('data-sheet', sheet ? '1' : '0');
    root.setAttribute('data-kind', sheet && S.screen !== 'post' && S.screen !== 'posted' && !(S.screen === 'applied' && !seeker()) && S.screen !== 'apply' ? 'role' : S.screen);

    topEl.innerHTML = wordmarkHTML() + '<nav class="js-nav" aria-label="Steeple">' + navHTML('js-top') + '</nav>';
    brandEl.innerHTML = wordmarkHTML();
    navEl.innerHTML = navHTML('js-nav');

    var m = null;
    if (browsing) {
      m = model();
      headEl.className = 'js-head';
      headEl.innerHTML = headHTML(m);
      listEl.innerHTML = listHTML(m);
    } else {
      var left = S.screen === 'post' ? postLeft() : S.screen === 'posted' ? postedLeft() : appliedLeft();
      headEl.className = 'js-head js-head--office';
      headEl.innerHTML = left.head;
      listEl.innerHTML = left.list;
    }
    sheetEl.innerHTML = sheet ? '<div class="js-pane">' + sheet + '</div>' : '';
    layerEl.innerHTML = (S.filtersOpen && S.screen === 'browse' ? filtersHTML(m) : '') + (S.resumeOpen ? resumeHTML() : '');
    root.setAttribute('data-layer', S.filtersOpen && S.screen === 'browse' ? 'filters' : S.resumeOpen ? 'viewer' : '');

    var open = job(S.screen === 'apply' ? S.apply.roleId : S.open ? S.selectedId : null);
    var place = S.where.kind === 'nation' ? 'the United States' : S.where.label.replace(/^Near /, 'near ');
    document.title = S.screen === 'post' ? 'Post a role | Steeple'
      : S.screen === 'posted' ? 'Roles you posted | Steeple'
        : S.screen === 'applied' && !open ? 'Roles you applied for | Steeple'
          : open ? open.title + ' at ' + open.employer + ' | Steeple' : 'Steeple: ministry roles in ' + place;

    listEl.scrollTop = opts.listTop ? 0 : keepList;
    sheetEl.scrollTop = opts.sheetTop ? 0 : keepSheet;
    filtersEl = document.getElementById('js-filters');
    if (filtersEl) {
      filtersEl.scrollTop = keepFilters;
      filtersEl.querySelector('.js-filters__body').scrollTop = keepFiltersBody;
    }

    if (S.whereOpen && browsing) {
      var input = document.getElementById('js-where-input');
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }

    if (opts.refit) fitPending = true;
    if (mapVisible()) renderMap();
    updateStick();
  }

  function updateStick() {
    var stick = sheetEl.querySelector('.js-stick');
    var inline = document.getElementById('js-apply');
    if (stick) stick.classList.toggle('is-shown', !!inline && inline.getBoundingClientRect().bottom < 0);
  }

  window.addEventListener('scroll', updateStick, { passive: true });

  /* ── the address: every state a person can come back to ─────────────── */

  function enc(value) { return encodeURIComponent(value).replace(/%3A/g, ':').replace(/%2C/g, ','); }

  function toHash() {
    var p = [];
    var add = function (key, value) { p.push(key + '=' + enc(value)); };
    var f = S.filters;
    if (S.screen !== 'browse') add('go', S.screen);
    if (S.screen === 'post') add('step', S.post.step);
    if (S.where.id !== SJ.REGION_ID) add('at', S.where.id);
    if (S.where.around) add('around', S.where.around);
    if (f.role.length) add('r', f.role.join(','));
    if (f.employer.length) add('e', f.employer.join(','));
    if (f.grades.length) add('g', f.grades.join(','));
    if (f.hours.length) add('h', f.hours.join(','));
    if (f.pay) add('pay', '1');
    if (f.housing) add('housing', '1');
    if (f.tradition) add('t', f.tradition);
    if (S.screen === 'apply') add('role', S.apply.roleId);
    else if (S.selectedId) add('role', S.selectedId);
    if (S.open && S.screen !== 'apply') add('open', '1');
    if (S.view === 'map') add('view', 'map');
    if (S.screen === 'posted' && S.inboxOpen) add('inbox', '1');
    return p.join('&');
  }

  function fromAccount(apply) {
    SJ.APPLY_QUESTIONS.forEach(function (q) {
      if (q.from === 'accountEmail' && apply.answers[q.id] == null) apply.answers[q.id] = S.session.email;
    });
    return apply;
  }

  function newApply(roleId) {
    var apply = { roleId: roleId, step: seeker() ? 'form' : 'signin', answers: {} };
    return seeker() ? fromAccount(apply) : apply;
  }

  function fromHash() {
    var p = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    var list = function (key) { return p.get(key) ? p.get(key).split(',') : []; };
    S.where = SJ.whereById(p.get('at'), p.get('around'));
    S.filters = {
      role: list('r'), employer: list('e'), grades: list('g'), hours: list('h'),
      pay: p.get('pay') === '1', housing: p.get('housing') === '1', tradition: p.get('t') || '',
    };
    S.selectedId = p.get('role') && job(p.get('role')) ? p.get('role') : null;
    S.open = p.get('open') === '1' && !!S.selectedId;
    S.view = p.get('view') === 'map' ? 'map' : 'list';
    S.inboxOpen = p.get('inbox') === '1';
    var go = p.get('go') || 'browse';
    var step = p.get('step') || 'start';
    if (go === 'apply' && S.selectedId) {
      if (!S.apply || S.apply.roleId !== S.selectedId) S.apply = newApply(S.selectedId);
      S.screen = 'apply';
    } else if (go === 'post') {
      if (!S.post) S.post = { step: 'start', url: '', error: null };
      if (S.post.step === 'published' && step !== 'start') step = 'published';
      else if (step !== 'start' && !S.post.draft) step = 'start';
      S.post.step = step;
      S.screen = 'post';
    } else if (go === 'posted' || go === 'applied') {
      S.screen = go;
    } else {
      S.screen = 'browse';
    }
  }

  function url() {
    var hash = toHash();
    return window.location.pathname + window.location.search + (hash ? '#' + hash : '');
  }

  function saveScroll() {
    try {
      window.history.replaceState(Object.assign({}, window.history.state || {}, {
        n: depth, listY: listEl.scrollTop, winY: window.scrollY,
      }), '');
    } catch (err) { /* the address is a convenience; the page still works */ }
  }

  function closeTransient() {
    S.filtersOpen = false; S.whereOpen = false; S.sendOpen = false; S.sendSaid = null; S.resumeOpen = null;
  }

  /* push: a new place to come back from. replace: the same place, changed. */
  function commit(mode, opts, flags) {
    if (mode === 'push') {
      saveScroll();
      depth += 1;
      fitEntry = !!(opts && opts.refit);
      try { window.history.pushState(Object.assign({ n: depth, fit: fitEntry }, flags || {}), '', url()); } catch (err) { /* see above */ }
    } else {
      try {
        window.history.replaceState(Object.assign({}, window.history.state || {}, { n: depth }), '', url());
      } catch (err) { /* see above */ }
    }
    render(opts);
  }

  window.addEventListener('popstate', function (event) {
    var st = event.state || {};
    depth = st.n || 0;
    var was = S.where.id + '|' + (S.where.around || '');
    var seen = S.open && S.screen === 'browse' ? S.selectedId : null;
    closeTransient();
    fromHash();
    if (S.open) revealPin = true;
    /* Back out of, or into, a place the map was taken to: the map goes too. */
    if ((fitEntry || st.fit) && was !== S.where.id + '|' + (S.where.around || '')) fitPending = true;
    fitEntry = !!st.fit;
    /* The role just read stays marked in the list it was opened from. */
    if (seen && !S.selectedId && S.screen === 'browse') {
      S.selectedId = seen;
      try { window.history.replaceState(st, '', url()); } catch (err) { /* see saveScroll */ }
    }
    render();
    if (isPhone()) window.scrollTo(0, st.winY || 0);
    else if (st.listY != null) listEl.scrollTop = st.listY;
    sheetEl.scrollTop = 0;
    if (S.selectedId && !S.open && S.screen === 'browse' && st.listY == null && st.winY == null) showRow(S.selectedId);
  });

  /* ── scrolling the list to a role ───────────────────────────────────── */

  function rowOf(id) { return listEl.querySelector('.js-row[data-role="' + id + '"]'); }

  function listClip() {
    if (isPhone()) return { top: headEl.getBoundingClientRect().bottom, bottom: window.innerHeight };
    var box = listEl.getBoundingClientRect();
    var top = box.top;
    listEl.querySelectorAll('.js-bandwrap').forEach(function (band) {
      var rect = band.getBoundingClientRect();
      if (rect.top <= box.top + 1) top = Math.max(top, rect.bottom);
    });
    return { top: top, bottom: box.bottom };
  }

  function inClip(el) {
    var rect = el.getBoundingClientRect();
    var clip = listClip();
    return rect.height > 0 && rect.top >= clip.top - 1 && rect.bottom <= clip.bottom + 1;
  }

  function scrollListBy(delta) {
    if (isPhone()) window.scrollTo(0, Math.max(0, window.scrollY + delta));
    else listEl.scrollTop += delta;
  }

  function showRow(id) {
    var row = rowOf(id);
    if (!row || inClip(row)) return;
    var rect = row.getBoundingClientRect();
    var clip = listClip();
    scrollListBy(rect.top - clip.top - (clip.bottom - clip.top - rect.height) / 3);
  }

  function showAnchor(el) {
    if (!el) return;
    scrollListBy(el.getBoundingClientRect().top - (isPhone() ? headEl.getBoundingClientRect().bottom : listEl.getBoundingClientRect().top));
  }

  /* ── actions ────────────────────────────────────────────────────────── */

  function openRole(id) {
    var replacing = S.open && (S.screen === 'browse' || S.screen === 'applied') && !isPhone();
    closeTransient();
    S.selectedId = id;
    S.open = true;
    revealPin = true;
    if (S.screen !== 'applied') S.screen = 'browse';
    S.apply = null;
    commit(replacing ? 'replace' : 'push', { sheetTop: true }, replacing ? null : { opened: true });
    if (isPhone()) window.scrollTo(0, 0);
  }

  /* Closing goes back where the role was opened from, so Back after Close
     never reopens it. A role reached by its own address just closes. */
  function closeRole() {
    var st = window.history.state || {};
    if (depth > 0 && st.opened) { window.history.back(); return; }
    S.open = false;
    closeTransient();
    commit('replace');
    if (S.selectedId) showRow(S.selectedId);
  }

  function setView(next) {
    if (next === S.view) return;
    var listY = window.scrollY;
    if (S.view === 'list') S.listY = listY;
    S.view = next;
    closeTransient();
    if (next === 'map' && isPhone()) window.scrollTo(0, 0);
    commit('replace');
    if (next === 'list') {
      if (isPhone()) window.scrollTo(0, S.listY || 0);
      if (S.selectedId) showRow(S.selectedId);
    }
  }

  function setWhere(where, searched) {
    closeTransient();
    S.where = where;
    S.open = false;
    S.screen = 'browse';
    commit('push', { listTop: true, refit: !!searched });
    if (isPhone() && S.view === 'list') window.scrollTo(0, 0);
    if (S.selectedId) showRow(S.selectedId);
  }

  function changeFilters() {
    commit('replace', { listTop: true });
  }

  function toggleIn(list, key) {
    var i = list.indexOf(key);
    if (i === -1) list.push(key); else list.splice(i, 1);
  }

  function readDraftInputs() {
    if (!S.post || S.post.step !== 'check') return;
    sheetEl.querySelectorAll('[data-field]').forEach(function (el) {
      if (el.tagName === 'BUTTON') return;
      S.post.draft[el.getAttribute('data-field')] = el.value;
    });
  }

  function startPost(mode) {
    var draft = mode === 'import' ? draftFrom(SJ.jobById(SJ.IMPORT_ID)) : blankDraft();
    var p = S.post;
    p.mode = mode;
    p.draft = draft;
    p.editing = {};
    p.qError = null;
    p.confirmed = false;
    p.step = 'check';
    p.asked = SJ.POST_QUESTIONS.filter(function (q) { return !answered(draft, q.id); }).map(function (q) { return q.id; });
    commit('push', { sheetTop: true, listTop: true });
    window.scrollTo(0, 0);
  }

  function goScreen(screen, opts) {
    closeTransient();
    S.screen = screen;
    commit('push', Object.assign({ sheetTop: true, listTop: true }, opts || {}));
    window.scrollTo(0, 0);
  }

  function copyText(text) {
    try { if (navigator.clipboard) navigator.clipboard.writeText(text).catch(function () {}); } catch (err) { /* file:// */ }
  }

  var ACT = {
    home: function () {
      closeTransient();
      S.screen = 'browse'; S.open = false; S.apply = null;
      commit('push', { sheetTop: true });
      window.scrollTo(0, 0);
    },
    row: function (el) { openRole(el.getAttribute('data-role')); },
    close: function () { closeRole(); },
    view: function (el) { setView(el.getAttribute('data-view')); },
    near: function () {
      var j = job(S.selectedId);
      if (!j || j.noFixedPlace) return;
      closeTransient();
      S.where = SJ.whereNearTown(SJ.townKey(j), j.id);
      S.open = false;
      S.screen = 'browse';
      S.view = 'map';
      commit('push', { refit: true, listTop: true });
      window.scrollTo(0, 0);
      showRow(j.id);
    },
    deselect: function () { S.selectedId = null; commit('replace'); },
    'where-open': function () { S.whereOpen = true; S.whereQuery = ''; S.whereActive = 0; S.filtersOpen = false; render(); },
    'where-pick': function (el) {
      var item = SJ.suggestions(S.whereQuery)[Number(el.getAttribute('data-i'))];
      if (item) pickSuggestion(item);
    },
    'where-id': function (el) { setWhere(SJ.whereById(el.getAttribute('data-id'))); },
    'where-out': function () {
      var parent = SJ.parentOf(S.where);
      if (parent) setWhere(parent);
    },
    'filters-open': function () { S.filtersOpen = !S.filtersOpen; S.whereOpen = false; render(); },
    'filters-close': function () { S.filtersOpen = false; render(); },
    'filters-clear': function () { S.filters = SJ.emptyFilters(); changeFilters(); },
    'filter-toggle': function (el) {
      var group = el.getAttribute('data-group');
      var key = el.getAttribute('data-key');
      toggleIn(S.filters[group], key);
      if (key === 'school') S.filters.grades = [];
      changeFilters();
    },
    'filter-grade': function (el) {
      var f = S.filters;
      var on = f.employer.indexOf('school') !== -1;
      if (!on) { f.employer.push('school'); f.grades = [el.getAttribute('data-key')]; } else toggleIn(f.grades, el.getAttribute('data-key'));
      changeFilters();
    },
    'filter-flag': function (el) { var k = el.getAttribute('data-key'); S.filters[k] = !S.filters[k]; changeFilters(); },
    'filter-remove': function (el) {
      var group = el.getAttribute('data-group');
      if (group === 'pay' || group === 'housing') S.filters[group] = false;
      else if (group === 'tradition') S.filters.tradition = '';
      else toggleIn(S.filters[group], el.getAttribute('data-key'));
      if (S.filters.employer.indexOf('school') === -1) S.filters.grades = [];
      changeFilters();
    },
    'show-remote': function () {
      if (isPhone() && S.view !== 'list') setView('list');
      showAnchor(document.getElementById('js-remote'));
    },
    apply: function () {
      closeTransient();
      S.screen = 'apply';
      S.apply = newApply(S.selectedId);
      commit('push', { sheetTop: true });
      window.scrollTo(0, 0);
    },
    sso: function () {
      if (S.screen === 'apply') {
        S.session = SJ.SEEKER;
        S.apply.step = 'form';
        fromAccount(S.apply);
      } else if (S.screen === 'applied') {
        S.session = SJ.SEEKER;
      } else {
        S.session = SJ.EMPLOYER;
        if (S.screen === 'posted' && !S.posted.length) {
          S.posted = [{ draft: draftFrom(SJ.jobById(SJ.IMPORT_ID)), id: SJ.IMPORT_ID }];
          S.orgConfirmed = true;
        }
      }
      commit('replace');
    },
    'file-choose': function () { document.getElementById('js-file-input').click(); },
    'file-remove': function (el) { S.apply.answers[el.getAttribute('data-q')] = null; render(); },
    'apply-send': function () {
      var a = S.apply;
      S.applied[a.roleId] = { date: SJ.TODAY, note: a.answers.note, file: a.answers.resume, email: a.answers.replyEmail.trim() };
      a.step = 'sent';
      S.selectedId = a.roleId;
      S.open = true;
      commit('replace', { sheetTop: true });
      window.scrollTo(0, 0);
    },
    'apply-back': function () {
      if (depth > 0) { window.history.back(); return; }
      S.screen = 'browse'; S.selectedId = S.apply.roleId; S.open = true; S.apply = null;
      commit('replace', { sheetTop: true });
      window.scrollTo(0, 0);
    },
    applied: function () {
      S.open = false;
      if (!isPhone() && seeker() && appliedIds().length) { S.selectedId = appliedIds()[0]; S.open = true; }
      goScreen('applied');
    },
    'send-toggle': function () { S.sendOpen = !S.sendOpen; S.sendSaid = null; render(); showMenu(); },
    'send-copy': function () {
      copyText(roleUrl(S.selectedId));
      S.sendSaid = 'copy';
      render();
    },
    'send-email': function () {
      S.sendSaid = S.sendSaid === 'email' || S.sendSaid === 'email-copied' ? null : 'email';
      render();
      showMenu();
    },
    'send-draft-copy': function () {
      var j = job(S.selectedId);
      copyText(j.title + ' at ' + j.employer + '\n' + roleUrl(j.id));
      S.sendSaid = 'email-copied';
      render();
    },
    'send-print': function () {
      S.sendSaid = 'print';
      render();
      /* A driven browser has no one to dismiss the print window. */
      if (!navigator.webdriver) window.setTimeout(function () { window.print(); }, 60);
    },
    post: function () {
      S.post = { step: 'start', url: '', error: null };
      goScreen('post');
    },
    'post-import': function () {
      var link = document.getElementById('js-url').value.trim();
      S.post.url = link;
      if (!link) {
        S.post.error = 'Paste a link first, or start with a blank role.';
        render();
        return;
      }
      S.post.error = null;
      startPost('import');
    },
    'post-blank': function () { S.post.error = null; startPost('blank'); },
    'post-answer': function (el) {
      readDraftInputs();
      var q = question(el.getAttribute('data-q'));
      var value = el.getAttribute('data-value');
      var d = S.post.draft;
      S.post.qError = null;
      if (value === 'range') {
        var num = function (id) { return Number(document.getElementById(id).value.replace(/[^0-9.]/g, '')); };
        var min = num('js-pay-min');
        var max = num('js-pay-max');
        if (!min) {
          S.post.qError = q.id;
          S.post.qErrorText = 'Enter the lowest pay as a number, for example 60000.';
          render();
          return;
        }
        d.answers[q.id] = { min: min, max: max > min ? max : null, period: document.getElementById('js-pay-period').value, text: '' };
      } else if (value === 'date') {
        var date = parseDate(document.getElementById('js-closes').value);
        if (!date) {
          S.post.qError = q.id;
          S.post.qErrorText = 'Enter the date as month, day, year, for example 01/15/2027.';
          render();
          return;
        }
        d.answers[q.id] = date;
      } else {
        d.answers[q.id] = value;
      }
      d.left[q.id] = false;
      render();
    },
    'post-leave': function (el) {
      readDraftInputs();
      var id = el.getAttribute('data-q');
      S.post.draft.left[id] = true;
      S.post.qError = null;
      render();
    },
    'post-reopen': function (el) {
      readDraftInputs();
      var id = el.getAttribute('data-q');
      S.post.draft.answers[id] = null;
      S.post.draft.left[id] = false;
      render();
    },
    'post-jump': function (el) {
      var id = el.getAttribute('data-q');
      var target = document.getElementById('js-q-' + id) || sheetEl.querySelector('.js-facts');
      if (target) target.scrollIntoView({ block: 'center' });
    },
    'post-edit': function (el) { readDraftInputs(); S.post.editing[el.getAttribute('data-field')] = true; render(); },
    'post-done': function (el) { readDraftInputs(); S.post.editing[el.getAttribute('data-field')] = false; render(); },
    'post-continue': function () {
      readDraftInputs();
      if (canPublish()) { publish(); return; }
      S.post.step = 'sign';
      commit('push', { sheetTop: true, listTop: true });
      window.scrollTo(0, 0);
    },
    'post-back': function () {
      if (depth > 0) { window.history.back(); return; }
      S.post.step = 'check';
      commit('replace', { sheetTop: true });
    },
    'confirm-toggle': function () { S.post.confirmed = !S.post.confirmed; render(); },
    'post-publish': function () { publish(); },
    posted: function () { S.inboxOpen = false; goScreen('posted'); },
    'inbox-role': function (el) {
      S.inboxAt = Number(el.getAttribute('data-i')) || 0;
      if (!isPhone()) { render({ sheetTop: true }); return; }
      S.inboxOpen = true;
      commit('push', { sheetTop: true }, { opened: true });
      window.scrollTo(0, 0);
    },
    'inbox-close': function () {
      var st = window.history.state || {};
      if (depth > 0 && st.opened) { window.history.back(); return; }
      S.inboxOpen = false;
      commit('replace');
    },
    'resume-open': function (el) { S.resumeOpen = el.getAttribute('data-id'); render(); },
    'resume-close': function () { S.resumeOpen = null; render(); },
    reply: function (el) {
      var id = el.getAttribute('data-id');
      S.replied[id] = S.replied[id] ? null : 'open';
      render();
    },
    'reply-copy': function (el) {
      var id = el.getAttribute('data-id');
      var a = applications(postedRole()).filter(function (x) { return x.id === id; })[0];
      if (a) copyText(a.email);
      S.replied[id] = 'copied';
      render();
    },
  };

  function pickSuggestion(item) {
    if (item.remote) {
      S.whereOpen = false;
      if (isFocused()) setWhere(SJ.wherePlace(SJ.REGION_ID), true); else render();
      if (isPhone() && S.view !== 'list') setView('list');
      showAnchor(document.getElementById('js-remote'));
      return;
    }
    setWhere(item.where, true);
  }

  root.addEventListener('click', function (event) {
    var el = event.target.closest('[data-act]');
    if (!el || !root.contains(el) || el.disabled) return;
    if (el.tagName === 'A' && el.getAttribute('href').charAt(0) === '#') event.preventDefault();
    var act = ACT[el.getAttribute('data-act')];
    if (act) act(el);
  });

  document.addEventListener('click', function (event) {
    if (S.whereOpen && !event.target.closest('.js-where')) { S.whereOpen = false; render(); }
    if (S.sendOpen && !event.target.closest('.js-send')) { S.sendOpen = false; S.sendSaid = null; render(); }
  });

  root.addEventListener('input', function (event) {
    var el = event.target;
    if (el.id === 'js-where-input') {
      S.whereQuery = el.value;
      S.whereActive = 0;
      document.getElementById('js-suggest').innerHTML = suggestHTML();
    } else if (el.getAttribute('data-apply')) {
      S.apply.answers[el.getAttribute('data-apply')] = el.value;
      var missing = applyMissing(job(S.apply.roleId));
      document.getElementById('js-send-application').disabled = missing.length > 0;
      document.getElementById('js-unready').textContent = missing.length ? unreadyText(missing) : '';
    } else if (el.id === 'js-url') {
      S.post.url = el.value;
    }
  });

  root.addEventListener('change', function (event) {
    var el = event.target;
    if (el.id === 'js-tradition') {
      S.filters.tradition = el.value;
      changeFilters();
    } else if (el.getAttribute('data-apply-file')) {
      S.apply.answers[el.getAttribute('data-apply-file')] = el.files && el.files[0] ? el.files[0].name : null;
      render();
    } else if (el.id === 'js-f-employment') {
      S.post.draft.employment = el.value;
    }
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      if (S.whereOpen || S.filtersOpen || S.sendOpen || S.resumeOpen) {
        closeTransient();
        render();
      } else if (S.open && (S.screen === 'browse' || S.screen === 'applied')) {
        closeRole();
      }
      return;
    }
    if (event.target.id === 'js-where-input') {
      var items = SJ.suggestions(S.whereQuery);
      if (event.key === 'Enter' && items[S.whereActive]) {
        event.preventDefault();
        pickSuggestion(items[S.whereActive]);
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        var step = event.key === 'ArrowDown' ? 1 : -1;
        S.whereActive = Math.max(0, Math.min(items.length - 1, S.whereActive + step));
        document.getElementById('js-suggest').innerHTML = suggestHTML();
      }
    } else if (event.target.id === 'js-url' && event.key === 'Enter') {
      ACT['post-import']();
    }
  });

  var wasPhone = isPhone();
  window.addEventListener('resize', function () {
    if (isPhone() === wasPhone) return;
    wasPhone = isPhone();
    render({ refit: true });
  });

  /* ── scenarios, addressable as ?s=name ──────────────────────────────── */

  var DEEP_ID = SJ.DEEP_ID;
  var WHERE_ROLE = 'restoration-youth-ministries-associate-director-or-coordinator';

  function appliedFixture() {
    S.applied[DEEP_ID] = { date: SJ.TODAY, note: SJ.SEEKER_NOTE, file: SJ.SEEKER_FILE };
  }

  function signedApply(step) {
    S.selectedId = DEEP_ID;
    S.session = SJ.SEEKER;
    S.screen = 'apply';
    S.apply = fromAccount({ roleId: DEEP_ID, step: step, answers: { note: SJ.SEEKER_NOTE, resume: SJ.SEEKER_FILE } });
  }

  function importedPost(step) {
    S.screen = 'post';
    S.post = {
      step: step, url: SJ.jobById(SJ.IMPORT_ID).sourceUrl, error: null, mode: 'import',
      draft: draftFrom(SJ.jobById(SJ.IMPORT_ID)), editing: {}, qError: null, confirmed: false,
      asked: ['pay', 'closes', 'sof'],
    };
  }

  function publishedPost() {
    var listing = SJ.jobById(SJ.IMPORT_ID);
    Object.assign(listing, jobFromDraft(S.post.draft, listing));
    S.session = SJ.EMPLOYER;
    S.orgConfirmed = true;
    S.post.first = true;
    S.posted = [{ draft: S.post.draft, id: SJ.IMPORT_ID }];
  }

  var after = null;

  function openStatic(id) {
    S.selectedId = id;
    S.open = true;
    after = function () { if (!isPhone()) showRow(id); };
  }

  var SCENARIOS = {
    'browse-list': function () {},
    'browse-map': function () { S.view = 'map'; },
    'selected-list': function () {
      S.selectedId = DEEP_ID;
      S.open = !isPhone();
      after = function () { showRow(DEEP_ID); };
    },
    'selected-map': function () { S.selectedId = DEEP_ID; S.view = 'map'; },
    filtered: function () { S.filters.hours = ['interim']; S.filters.pay = true; },
    'filters-open': function () { S.filters.hours = ['interim']; S.filters.pay = true; S.filtersOpen = true; },
    'filters-interim-pastor': function () { S.filters.role = ['interimPastor']; },
    role: function () { openStatic('live-oaks-director-of-engagement'); },
    'role-long-employer': function () { openStatic('basilica-national-shrine-director-of-development'); },
    'role-nopay': function () { openStatic(SJ.IMPORT_ID); },
    'no-results': function () { S.where = SJ.wherePlace('lynchburg'); S.filters.hours = ['interim']; },
    'no-fixed-place': function () { after = function () { showAnchor(document.getElementById('js-remote')); }; },
    'focus-area': function () { S.where = SJ.wherePlace('dc-metro'); S.view = 'map'; },
    'focus-town': function () { S.where = SJ.whereTown('alexandria-va'); S.view = 'map'; },
    'focus-clear': function () { S.view = 'map'; },
    'role-where': function () {
      var j = SJ.jobById(WHERE_ROLE);
      S.filters.role = ['youth'];
      S.selectedId = j.id;
      S.where = SJ.whereNearTown(SJ.townKey(j), j.id);
      S.view = 'map';
      after = function () { showRow(j.id); };
    },
    back: function () {
      S.selectedId = DEEP_ID;
      after = function () { showRow(DEEP_ID); };
    },
    'apply-signin': function () {
      S.selectedId = DEEP_ID;
      S.screen = 'apply';
      S.apply = { roleId: DEEP_ID, step: 'signin', answers: {} };
    },
    'apply-form': function () { signedApply('form'); },
    'apply-sent': function () { signedApply('sent'); appliedFixture(); S.open = true; },
    'role-applied': function () { S.session = SJ.SEEKER; appliedFixture(); openStatic(DEEP_ID); },
    'applied-list': function () {
      S.session = SJ.SEEKER;
      appliedFixture();
      S.applied[SJ.EARLIER_APPLIED.roleId] = { date: SJ.EARLIER_APPLIED.date, note: SJ.EARLIER_APPLIED.note, file: SJ.EARLIER_APPLIED.file };
      S.screen = 'applied';
      if (!isPhone()) { S.selectedId = DEEP_ID; S.open = true; }
    },
    'post-start': function () { S.screen = 'post'; S.post = { step: 'start', url: '', error: null }; },
    'post-import': function () { importedPost('check'); },
    'post-publish': function () { importedPost('sign'); S.session = SJ.EMPLOYER; S.post.confirmed = true; },
    'post-published': function () {
      importedPost('published');
      S.post.draft.answers = { pay: { min: 95000, max: 115000, period: 'year', text: '' }, closes: 'none', sof: 'yes' };
      publishedPost();
    },
    'post-unknown': function () {
      importedPost('published');
      S.post.draft.left = { pay: true, closes: true, sof: true };
      publishedPost();
    },
    inbox: function () {
      S.screen = 'posted'; S.session = SJ.EMPLOYER; S.orgConfirmed = true;
      S.posted = [{ draft: draftFrom(SJ.jobById(SJ.IMPORT_ID)), id: SJ.IMPORT_ID }];
      if (isPhone()) S.inboxOpen = true;
    },
    'deep-scroll': function () { after = function () { scrollListBy(1e6); }; },
    where: function () { S.whereOpen = true; S.whereQuery = 'sem'; },
    send: function () { openStatic(DEEP_ID); S.sendOpen = true; },
  };

  var params = new URLSearchParams(window.location.search);
  var scenario = params.get('s');
  var roleParam = params.get('role');
  if (window.location.hash.length > 1) {
    if (scenario && SCENARIOS[scenario]) SCENARIOS[scenario]();
    after = null;
    fromHash();
  } else if (scenario && SCENARIOS[scenario]) {
    SCENARIOS[scenario]();
  } else if (roleParam && SJ.jobById(roleParam)) {
    var linked = SJ.jobById(roleParam);
    if (!linked.noFixedPlace && !SJ.inRegion(linked.state)) S.where = SJ.wherePlace(linked.area);
    openStatic(roleParam);
  }

  revealPin = S.open;
  commit('replace', { refit: true });
  if (after) after();

  /* The selected role's own pin is on screen with nothing drawn over it. */
  function pinUncovered() {
    var hit = mapEl.querySelector('.js-mk.is-pinned .js-mk__hit');
    if (!hit) return null;
    var r = hit.getBoundingClientRect();
    var box = mapEl.getBoundingClientRect();
    if (r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom) return false;
    var top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!top && !!top.closest('.js-mk.is-pinned');
  }

  /* The instrument records this beside each shot. */
  window.__probe = function () {
    var m = model();
    var pane = sheetEl.querySelector('.js-role');
    var row = S.selectedId ? rowOf(S.selectedId) : null;
    var listShown = S.screen === 'browse' && (!isPhone() || (root.getAttribute('data-pane') === 'left' && S.view === 'list'));
    var out = {
      screen: S.screen,
      step: stepFor(),
      place: S.where.label,
      placeId: S.where.id,
      placeKind: S.where.kind,
      around: S.where.around || null,
      filters: SJ.activeFilters(S.filters).map(function (a) { return a[2]; }),
      view: isPhone() ? S.view : 'both',
      rolesHere: m.here.length,
      selectedId: S.selectedId,
      openId: pane && sheetEl.offsetParent !== null ? pane.getAttribute('data-role') : null,
      listShown: listShown,
      rowMarked: listShown && !!row && row.classList.contains('is-current'),
      rowInView: listShown && !!row && inClip(row),
      mapShown: mapVisible(),
      pinInView: mapVisible() ? SJMap.pinInView() : null,
      pinKind: mapVisible() ? SJMap.pinKind() : null,
      pinUncovered: mapVisible() ? pinUncovered() : null,
      pinLabel: (function () {
        var tag = mapVisible() ? mapEl.querySelector('.js-mk.is-pinned .js-mk__tag') : null;
        return tag ? [].map.call(tag.children, function (el) { return el.textContent; }).join(' / ') : null;
      }()),
      sendInView: (function () {
        var menu = document.getElementById('js-send-menu');
        if (!menu) return null;
        var r = menu.getBoundingClientRect();
        var clip = isPhone() ? { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight } : sheetEl.getBoundingClientRect();
        return r.left >= clip.left && r.right <= clip.right && r.top >= clip.top && r.bottom <= clip.bottom;
      }()),
      rolePanelWidth: roleBeside() ? Math.round(sheetEl.getBoundingClientRect().width) : null,
      mapWidthInView: !mapVisible() ? null
        : Math.round(mapEl.getBoundingClientRect().right - (roleBeside() ? sheetEl.getBoundingClientRect().right : mapEl.getBoundingClientRect().left)),
      mapLevel: SJMap.level(),
      mapZoom: SJMap.zoom(),
      mapCentre: SJMap.centre(),
      markKeys: mapVisible() ? SJMap.keys().join(' ') : '',
      markSpots: mapVisible() ? SJMap.spots().join(' ') : '',
      focusMarks: mapVisible() ? SJMap.keys('.js-mk.is-focus').join(' ') : '',
      listBands: listShown ? [].map.call(listEl.querySelectorAll('.js-band__name'), function (el) { return el.textContent; }) : [],
      listRows: listShown ? listEl.querySelectorAll('.js-row').length : 0,
      listFoot: listShown && !!listEl.querySelector('.js-foot'),
      employerGroups: document.querySelectorAll('.js-group, .js-row--sub').length,
      hiddenRows: listEl.querySelectorAll('.js-row--quiet').length,
      hiddenMarks: mapVisible() ? SJMap.count('.js-mk.is-hidden') : 0,
      marks: mapVisible() ? SJMap.count('.js-mk') : 0,
      cardShows: (function () {
        var named = mapOverEl.querySelector('.js-mapcard .js-row.is-current');
        return mapVisible() && named ? named.getAttribute('data-role') : null;
      }()),
      listScroll: Math.round(isPhone() ? window.scrollY : listEl.scrollTop),
      historyLength: window.history.length,
      depth: depth,
      hash: window.location.hash,
    };
    return out;
  };
}());
