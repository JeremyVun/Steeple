// The role page: a document on one sheet. On desktop it is a panel beside the
// list with the map still in view, its head held at the top while the text
// scrolls; on a phone it is its own screen with Apply pinned to its foot.

import { account, appliedTo, counted, ownRole } from '../data/account.js';
import { detailOf, detailState, fromWire } from '../data/board.js';
import * as events from '../data/events.js';
import { mayBeSignedIn } from '../data/returning.js';
import { statementHTML } from '../data/questions.js';
import {
  cap, dateLong, dateShort, employmentFact, esc, hoursNoteBeyond, localDay, payLong, payQualifier, plural, statementFact, townState,
} from '../data/vocab.js';
import * as router from '../core/router.js';
import { S, isPhone } from '../state.js';
import { whoLine } from './browse.js';
import { ICON } from './icons.js';
import * as sent from './sent.js';
import * as signIn from './signIn.js';

/** Whether Apply waits unseen in its place: someone who may have applied is still being recognised. */
export function applyHeld() {
  if (!mayBeSignedIn()) return false;
  const standing = signIn.state();
  if (standing === 'unknown' || standing === 'checking') return true;
  return standing !== 'out' && (account.status === 'idle' || account.status === 'loading');
}

/** An absolute http or https address, as the API accepts one, or null. */
export function webAddress(text) {
  try {
    const url = new URL(String(text ?? ''));
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

const hostShown = (url) => url.hostname.replace(/^www\./i, '');

function factHTML(label, value, note, none, more) {
  return '<div class="js-fact"><dt>' + label + '</dt><dd><span class="js-fact__value' + (none ? ' is-none' : '') + '">'
    + esc(value) + '</span>' + (more || '') + (note ? '<span class="js-fact__note">' + esc(note) + '</span>' : '') + '</dd></div>';
}

export function factsHTML(j) {
  const qualifier = payQualifier(j.pay);
  const asks = j.statementOfFaith ? true : j.sofNotRequired ? false : null;
  return '<dl class="js-facts">'
    + (j.noFixedPlace ? factHTML('Workplace', 'Remote', j.city ? 'Head office in ' + townState(j.city, j.state) + '.' : '') : '')
    + factHTML('Pay', payLong(j.pay) || 'Not stated', qualifier || '', !j.pay)
    + factHTML('Employment', employmentFact(j), hoursNoteBeyond(j) ? '“' + hoursNoteBeyond(j) + '”' : '')
    + (j.openUntilFilled || j.closingDate ? factHTML('Closes', j.openUntilFilled ? 'Open until filled' : dateLong(j.closingDate), '') : '')
    + (j.postedDate ? factHTML('Posted', dateLong(j.postedDate), '') : '')
    + (j.tradition?.trim() ? factHTML('Tradition', j.tradition, '') : '')
    + factHTML('Statement of faith', statementFact(asks), '', asks === null, asks ? ' ' + statementHTML(j.employer) : '')
    + (j.housing ? factHTML('Housing', 'Provided', '') : '')
    + '</dl>';
}

/* One button. A phone with a share sheet hands the role to it; everywhere else
   the address goes to the clipboard and the button says so for two seconds. */
const canShare = () => isPhone() && typeof navigator.share === 'function';
let copied = null;
let copiedTimer = 0;

function shareLabel(j) {
  return canShare() ? 'Share' : copied === j.id ? 'Link copied' : 'Copy link';
}

function shareHTML(j) {
  return '<button type="button" class="pill js-pill js-pill--said js-share' + (copied === j.id ? ' is-said' : '')
    + '" id="js-share" data-act="share"><span aria-live="polite">' + shareLabel(j) + '</span></button>';
}

function sayCopied(j) {
  const button = document.getElementById('js-share');
  if (!button) return;
  button.classList.toggle('is-said', copied === j.id);
  button.firstChild.textContent = shareLabel(j);
}

export function share(j, copy) {
  const address = router.roleAddress(j.id);
  if (canShare()) {
    events.roleShared(j.id, 'share');
    navigator.share({ title: j.title + ' at ' + j.employer, url: address }).catch(() => {});
    return;
  }
  copy(address);
  events.roleShared(j.id, 'copyLink');
  copied = j.id;
  sayCopied(j);
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => {
    copied = null;
    sayCopied(j);
  }, 2000);
}

/* On a phone, the way from a role to the map. On desktop the map is beside
   the role already, with its pin. */
function nearHTML(j, phone) {
  return phone && !j.noFixedPlace
    ? '<button type="button" class="js-textbtn js-near" id="js-near" data-act="near">Show on the map</button>' : '';
}

export function backRow(labelPhone, act, labelDesk) {
  return '<div class="js-backrow"><button type="button" class="js-back" id="js-back" data-act="' + act + '">'
    + '<span class="js-back__phone">' + ICON.back + '<span>' + esc(labelPhone) + '</span></span>'
    + '<span class="js-back__desk">' + (labelDesk === 'Close' ? ICON.x : ICON.back) + '<span>' + esc(labelDesk || labelPhone) + '</span></span>'
    + '</button></div>';
}

/* The rule of docs/contracts/jobs.md, "The description's lists", and
   RoleDocumentRenderer.AppendSummary's: the two must print the same items and
   headings. Whitespace is .NET's (char.IsWhiteSpace, and \s in its regexes). */
const SPACE = '[\\t-\\r\\x85\\p{Z}]';
const ITEM = new RegExp('^(?:[-–—•·*]|[0-9]{1,3}[.)])' + SPACE + '+([^]+)$', 'u');
const EDGES = new RegExp('^' + SPACE + '+|' + SPACE + '+$', 'gu');
const headsList = (row, next) => row.length <= 60 && !'.!?,;'.includes(row[row.length - 1]) && next !== undefined && ITEM.test(next);
/* A short line on its own after a blank line or a list, with a paragraph after it ("Benefits" above its text). */
const standsAlone = (row, before, next) => row.length <= 40 && !'.!?,;'.includes(row[row.length - 1])
  && before !== undefined && (before === '' || ITEM.test(before)) && next !== undefined && !ITEM.test(next);

export function summaryHTML(summary) {
  const out = [];
  let items = [];
  const endList = () => {
    if (items.length) out.push('<ul class="js-points">' + items.map((item) => '<li>' + esc(item) + '</li>').join('') + '</ul>');
    items = [];
  };
  const rows = String(summary || '').split('\n').map((raw) => raw.replace(EDGES, ''));
  const nextOf = (at) => rows.slice(at + 1).find(Boolean);
  // Only a text that already has a list heading gets headings from lines standing alone.
  const headed = rows.some((row, at) => row && !ITEM.test(row) && headsList(row, nextOf(at)));
  rows.forEach((row, at) => {
    const item = ITEM.exec(row);
    if (item) { items.push(item[1]); return; }
    endList();
    if (!row) return;
    const next = nextOf(at);
    if (headsList(row, next) || (headed && standsAlone(row, rows[at - 1], next))) out.push('<h3 class="js-role__subhead">' + esc(row.replace(/:+$/, '')) + '</h3>');
    else out.push('<p' + (out.length ? '' : ' class="js-role__lead"') + '>' + esc(row) + '</p>');
  });
  endList();
  return out.join('');
}

/* The text of a role read in full, or written on the posting form. */
export function bodyHTML(full) {
  const site = webAddress(full.website);
  const about = full.aboutEmployer || site
    ? '<h2 class="js-h2">About ' + esc(full.employer) + '</h2>'
      + (full.aboutEmployer ? '<p>' + esc(full.aboutEmployer) + '</p>' : '')
      + (site ? '<p class="js-role__site"><a href="' + esc(full.website) + '" target="_blank" rel="noopener nofollow">'
        + esc(hostShown(site)) + '</a></p>' : '')
    : '';
  return summaryHTML(full.summary) + about;
}

/* The list's row carries the facts; the text of the role arrives with
   GET /jobs/{slug} and is written in here when it does. */
export function roleBodyHTML(j) {
  const state = detailState(j.id);
  if (state === 'loading') return '';
  if (state === 'failed') {
    return '<p class="js-role__posted" role="alert">Couldn’t load the rest of this role. '
      + '<button type="button" class="js-textbtn" data-act="role-retry">Try again</button></p>';
  }
  if (state === 'missing') return '<p class="js-role__posted" role="status">This role is no longer listed.</p>';
  return bodyHTML(detailOf(j.id));
}

/** Write in what GET /jobs/{slug} brought for the role open in `sheet`. */
export function fillDetail(sheet, j) {
  const body = sheet.querySelector('#js-role-body');
  if (body) body.innerHTML = roleBodyHTML(j);
}

/* Under the facts: who the role belongs to, and on a phone the share button. On desktop the share button is in the head. */
function actHTML(j, own, phone) {
  if (own) {
    const n = own.applicationCount;
    return '<div class="js-act"><div class="js-applied" role="status"><p class="js-applied__say">This is your role</p>'
      + (counted() ? '<p class="js-applied__more">' + (n ? cap(plural(n, 'application')) + ' so far.' : 'No applications yet.') + '</p>' : '') + '</div>'
      + '<div class="js-act__row"><button type="button" class="pill js-pill" id="js-own-applications" data-act="posted-open" data-id="'
      + esc(own.id) + '">See applications</button>' + (phone ? shareHTML(j) + nearHTML(j, phone) : '') + '</div></div>';
  }
  return phone ? '<div class="js-act"><div class="js-act__row">' + shareHTML(j) + nearHTML(j, phone) + '</div></div>' : '';
}

const appliedOn = (applied) => 'You applied on ' + dateShort(localDay(applied.appliedAtUtc));

/* "You applied on {day}", whether it has been opened, and what was sent with Edit and Withdraw. */
function appliedBoxHTML(applied) {
  return '<div class="js-applied' + (sent.editing(applied) ? ' is-editing' : '') + '">'
    + '<p class="js-applied__say">' + appliedOn(applied) + '</p>' + sent.stateHTML(applied) + sent.whatHTML(applied) + '</div>';
}

/* What was sent: on a phone in the head, under the employer line; on desktop
   the head says when and whether it has been opened, where Apply would be, and
   what was sent leads the text. */
function appliedHTML(j, applied, phone) {
  if (!phone) {
    return '<div class="js-act__row js-role__acts"><div class="js-role__on"><p class="js-role__day">' + appliedOn(applied) + '</p>'
      + sent.stateHTML(applied) + '</div>' + shareHTML(j) + '</div>';
  }
  return '<div class="js-act js-role__sent">' + appliedBoxHTML(applied) + '</div>';
}

export function roleHTML(j) {
  /* A role that left the board after the list was read cannot be applied for. */
  const gone = detailState(j.id) === 'missing';
  const own = ownRole(j.id);
  const applied = appliedTo(j.id);
  const canApply = !gone && !own && !applied;
  const phone = isPhone();
  const was = !gone && !own && applied;
  const acts = was ? appliedHTML(j, applied, phone) : gone || phone ? '' : '<div class="js-act__row js-role__acts">'
    + (canApply ? '<button type="button" class="pill pill--primary js-apply" id="js-apply" data-act="apply">Apply</button>' : '')
    + shareHTML(j) + '</div>';
  const said = canApply ? sent.noticeHTML(j.id) : '';
  return '<article class="js-role" data-role="' + esc(j.id) + '">'
    + '<div class="js-role__top">' + backRow(S.screen === 'applied' ? 'Roles you applied for' : S.where.label, 'close', 'Close')
    + '<header class="js-role__head"><h1 class="js-role__title">' + esc(j.title) + '</h1>'
    + '<p class="js-role__who">' + esc(whoLine(j)) + '</p></header>' + said + acts + '</div>'
    + '<div class="js-role__cols">'
    + '<div class="js-role__main">'
    + (was && !phone ? '<div class="js-applied js-role__what' + (sent.editing(was) ? ' is-editing' : '') + '">' + sent.whatHTML(was) + '</div>' : '')
    + factsHTML(j)
    + (gone ? '' : actHTML(j, own, phone))
    + '<div class="js-role__body" id="js-role-body">' + roleBodyHTML(j) + '</div></div></div>'
    + (canApply && phone ? '<div class="js-stick"><button type="button" class="pill pill--primary pill--wide" id="js-apply-foot" '
      + 'data-act="apply">Apply</button></div>' : '')
    + '</article>';
}

/** A role applied for that has left the board, shown from the application's own copy of it, or the line saying it was withdrawn. */
export function goneHTML(application) {
  const withdrawn = sent.withdrawnCopy(application.job.slug) === application;
  const j = fromWire(application.job);
  return '<article class="js-role" data-role="' + esc(j.id) + '">'
    + '<div class="js-role__top">' + backRow('Roles you applied for', 'close', 'Close')
    + '<header class="js-role__head"><h1 class="js-role__title">' + esc(j.title) + '</h1>'
    + '<p class="js-role__who">' + esc(whoLine(j)) + '</p></header></div>'
    + '<div class="js-role__cols"><div class="js-role__main"><p class="js-role__gone">This role is no longer listed.</p>'
    + (withdrawn ? sent.noticeHTML(j.id) : appliedBoxHTML(application))
    + '</div></div></article>';
}

export function missingHTML() {
  return '<div class="js-page js-page--top"><h1 class="js-h1">This role is no longer listed</h1>'
    + '<p class="js-lead">It may have been filled, or its closing date may have passed.</p>'
    + '<div class="js-page__row"><button type="button" class="pill js-pill" data-act="home">Browse roles</button></div></div>';
}
