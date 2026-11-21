// The role page: a document on one sheet. On desktop it is a panel beside the
// list with the map still in view; on a phone it is its own screen.

import { appliedTo, ownRole } from '../data/account.js';
import { detailOf, detailState, townKey, whereNearTown } from '../data/board.js';
import { listModel } from '../data/listing.js';
import { cap, dateLong, dateShort, esc, hoursLabel, localDay, payLong, payQualifier, plural } from '../data/vocab.js';
import * as router from '../core/router.js';
import { S, isPhone } from '../state.js';
import { whoLine } from './browse.js';
import { ICON } from './icons.js';

function factHTML(label, value, note, none) {
  return '<div class="js-fact"><dt>' + label + '</dt><dd><span class="js-fact__value' + (none ? ' is-none' : '') + '">'
    + esc(value) + '</span>' + (note ? '<span class="js-fact__note">' + esc(note) + '</span>' : '') + '</dd></div>';
}

export function factsHTML(j) {
  const qualifier = payQualifier(j.pay);
  return '<dl class="js-facts">'
    + (j.noFixedPlace ? factHTML('Workplace', 'Remote', j.city ? 'Head office in ' + j.city + ', ' + j.state + '.' : '') : '')
    + factHTML('Pay', payLong(j.pay) || 'Not stated', qualifier ? '“' + qualifier + '”' : '', !j.pay)
    + factHTML('Employment', hoursLabel(j), j.hoursNote ? '“' + j.hoursNote + '”' : '')
    + factHTML('Closes', j.openUntilFilled ? 'Open until filled' : dateLong(j.closingDate) || 'Not stated', '',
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
    + items.map((item) => '<li>' + esc(item) + '</li>').join('') + '</ul>';
}

/* Every choice in the menu answers in place when pressed. Nothing here
   hands off to another program: "Email it" swaps the choices for the message
   itself, to read and copy. */
function sendHTML(j) {
  const said = S.sendSaid;
  const draft = said === 'email' || said === 'email-copied';
  const item = (key, label, done) => '<button type="button" class="js-menu__item' + (said === key ? ' is-said' : '') + '" id="js-send-' + key
    + '" data-act="send-' + key + '">' + (said === key ? done : label) + '</button>';
  const inner = draft
    ? '<div class="js-draft" id="js-send-draft"><p class="js-draft__label">Paste this into an email</p>'
      + '<p class="js-draft__main">' + esc(j.title + ' at ' + j.employer) + '</p>'
      + '<p class="js-draft__more">' + esc(router.roleAddress(j.id)) + '</p>'
      + '<div class="js-draft__row"><button type="button" class="pill js-pill js-pill--said' + (said === 'email-copied' ? ' is-said' : '')
      + '" id="js-send-draft-copy" data-act="send-draft-copy">' + (said === 'email-copied' ? 'Message copied' : 'Copy message')
      + '</button><button type="button" class="js-textbtn" id="js-send-draft-back" data-act="send-email">Other ways to send</button></div></div>'
    : item('copy', 'Copy link', 'Link copied') + item('print', 'Print', 'Print window opened') + item('email', 'Email it', 'Email it');
  return '<div class="js-send"><button type="button" class="pill js-pill" id="js-send" data-act="send-toggle" '
    + 'aria-expanded="' + S.sendOpen + '">Send to someone</button>'
    + (S.sendOpen ? '<div class="js-menu" id="js-send-menu">' + inner + '</div>' : '')
    + '</div>';
}

/* The roles the "near here" screen lists, counted the way it counts them. */
function nearRoles(j) {
  return listModel(whereNearTown(townKey(j), j.id), S.filters).here.length;
}

/* On a phone, the way from a role to the map. On desktop the map is beside
   the role already, with its pin. */
function locatorHTML(j) {
  if (j.noFixedPlace || !isPhone()) return '';
  const n = nearRoles(j);
  const go = n > 1 ? 'Map of ' + plural(n, 'role') + ' near here' : 'Show on the map';
  return '<aside class="js-role__side"><button type="button" class="js-locator" id="js-near" data-act="near" '
    + 'aria-label="' + esc(j.city + ', ' + j.state + '. ' + go) + '">'
    + '<span class="js-locator__text">' + ICON.pin + '<span class="js-locator__town">' + esc(j.city + ', ' + j.state) + '</span>'
    + '<span class="js-locator__go">' + go + '</span></span>'
    + '</button></aside>';
}

export function backRow(labelPhone, act, labelDesk) {
  return '<div class="js-backrow"><button type="button" class="js-back" id="js-back" data-act="' + act + '">'
    + '<span class="js-back__phone">' + ICON.back + '<span>' + esc(labelPhone) + '</span></span>'
    + '<span class="js-back__desk">' + (labelDesk === 'Close' ? ICON.x : ICON.back) + '<span>' + esc(labelDesk || labelPhone) + '</span></span>'
    + '</button></div>';
}

/* A summary is plain text: each line is a paragraph, and a line that starts
   "- " is one item of a list (an imported listing arrives that way). */
export function summaryHTML(summary) {
  const out = [];
  let items = [];
  const endList = () => {
    if (items.length) out.push('<ul class="js-points">' + items.map((item) => '<li>' + esc(item) + '</li>').join('') + '</ul>');
    items = [];
  };
  String(summary || '').split('\n').forEach((raw) => {
    const row = raw.trim();
    const item = /^-\s+(.*)$/.exec(row);
    if (item) { items.push(item[1]); return; }
    endList();
    if (row) out.push('<p' + (out.length ? '' : ' class="js-role__lead"') + '>' + esc(row) + '</p>');
  });
  endList();
  return out.join('');
}

/* The text of a role read in full, or written on the posting form. */
export function bodyHTML(full) {
  const about = (full.aboutEmployer || full.attendance)
    ? '<h2 class="js-h2">About ' + esc(full.employer) + '</h2>'
      + (full.aboutEmployer ? '<p>' + esc(full.aboutEmployer) + '</p>' : '')
      + (full.attendance ? '<p>' + esc(full.attendance) + '</p>' : '') : '';
  return summaryHTML(full.summary)
    + listBlock('Responsibilities', full.responsibilities)
    + listBlock('Qualifications', full.qualifications)
    + about
    + (full.benefitsText ? '<h2 class="js-h2">Benefits</h2><p>' + esc(full.benefitsText) + '</p>' : '')
    + (full.postedDate ? '<p class="js-role__posted">Posted ' + dateLong(full.postedDate) + '</p>' : '');
}

/* The list's row carries the facts; the text of the role arrives with
   GET /jobs/{slug} and is written in here when it does. */
export function roleBodyHTML(j) {
  const state = detailState(j.id);
  if (state === 'loading') return '';
  if (state === 'failed') {
    return '<p class="js-role__posted" role="alert">The rest of this role could not be loaded. '
      + '<button type="button" class="js-textbtn" data-act="role-retry">Try again</button></p>';
  }
  if (state === 'missing') return '<p class="js-role__posted" role="status">This role is no longer listed.</p>';
  return bodyHTML(detailOf(j.id));
}

/* What the person can do about the role: apply, or be told they have, or be
   told it is their own. */
function actHTML(j) {
  const own = ownRole(j.id);
  if (own) {
    const n = own.applicationCount;
    return '<div class="js-applied" role="status"><p class="js-applied__say">This is your role</p>'
      + '<p class="js-applied__more">' + (n ? cap(plural(n, 'application')) + ' so far.' : 'No applications yet.')
      + ' Seekers see the role as it is on this page.</p></div>'
      + '<div class="js-act__row"><button type="button" class="pill js-pill" id="js-own-applications" data-act="posted-open" data-id="'
      + esc(own.id) + '">See its applications</button>' + sendHTML(j) + '</div>';
  }
  const applied = appliedTo(j.id);
  if (applied) {
    return '<div class="js-applied" role="status"><p class="js-applied__say">You applied on ' + dateShort(localDay(applied.appliedAtUtc)) + '</p>'
      + '<p class="js-applied__more">' + esc(j.employer) + ' has your note and ' + esc(applied.resume.fileName)
      + '. If they want to talk, they will email ' + esc(applied.replyEmail) + '.</p></div>'
      + '<div class="js-act__row">' + sendHTML(j)
      + (S.screen === 'applied' ? '' : '<button type="button" class="js-textbtn" id="js-to-applied" data-act="applied">Roles you applied for</button>')
      + '</div>';
  }
  return '<div class="js-act__row"><button type="button" class="pill pill--primary js-apply" id="js-apply" data-act="apply">'
    + 'Apply on Steeple</button>' + sendHTML(j) + '</div>'
    + '<p class="js-act__next">You sign in, write a short note and attach one résumé. ' + esc(j.employer)
    + ' reads it on Steeple.</p>';
}

export function roleHTML(j) {
  /* A role that left the board after the list was read cannot be applied for. */
  const gone = detailState(j.id) === 'missing';
  const act = gone ? '' : actHTML(j);
  const canApply = !gone && !ownRole(j.id) && !appliedTo(j.id);
  return backRow(S.screen === 'applied' ? 'Roles you applied for' : S.where.label, 'close', 'Close')
    + '<article class="js-role" data-role="' + esc(j.id) + '">'
    + '<header class="js-role__head"><h1 class="js-role__title">' + esc(j.title) + '</h1>'
    + '<p class="js-role__who">' + esc(whoLine(j)) + '</p></header>'
    + '<div class="js-role__cols">' + locatorHTML(j)
    + '<div class="js-role__main">' + factsHTML(j)
    + (gone ? '' : '<div class="js-act">' + act + '</div>')
    + '<div class="js-role__body" id="js-role-body">' + roleBodyHTML(j) + '</div></div></div>'
    + (canApply ? '<div class="js-stick"><button type="button" class="pill pill--primary pill--wide" id="js-apply-foot" '
      + 'data-act="apply">Apply on Steeple</button></div>' : '')
    + '</article>';
}

export function missingHTML() {
  return '<div class="js-page js-page--top"><h1 class="js-h1">This role is no longer listed</h1>'
    + '<p class="js-lead">It may have been filled, or its closing date may have passed.</p>'
    + '<div class="js-page__row"><button type="button" class="pill js-pill" data-act="home">Browse roles</button></div></div>';
}
