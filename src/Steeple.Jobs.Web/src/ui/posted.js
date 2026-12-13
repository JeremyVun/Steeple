// "Roles you posted": the caller's roles with their status, for one role the
// list of its applications, and one application at a time with its note, its
// résumé and the owner's mark. Closing, reopening, marks and the résumé are the
// API's. The roles and the applications are read again on every visit and on a
// return to the tab (design §17.6, §17.15).

import * as session from '@steeple-data/session.js';

import {
  account, jobsReadAt, load as loadAccount, loadReceived, receivedBy, refreshJobs, roleById, tookJob, tookReceived,
} from '../data/account.js';
import { forgetDetail } from '../data/board.js';
import { closingProblem, datePassed, earliestClosing, editUnsaved, latestClosing } from '../data/draft.js';
import * as jobsApi from '../data/jobsApi.js';
import { APPLY_QUESTIONS, fill } from '../data/questions.js';
import { addressHTML, dateLong, dateShort, esc, localDay, plural } from '../data/vocab.js';
import { trouble } from '../data/trouble.js';
import { S, isPhone } from '../state.js';
import { ICON } from './icons.js';
import { backRow } from './role.js';

const STATUS = { open: 'Live', closed: 'Closed', expired: 'Expired', takenDown: 'Taken down by Steeple' };
const WORD = ['application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];

/* Résumés fetched for the role in view, by application id. Each is a blob
   address that lasts until the role is left (design §7). */
const blobs = new Map();
let blobsFor = null;

function ui() {
  if (!S.posted) {
    S.posted = {
      copied: null, viewer: null, files: {}, reopen: null, busy: false, problem: '', said: null, shown: null, viewing: null, showing: 0, elsewhere: null, order: null,
    };
  }
  return S.posted;
}

const MARKS = [['new', 'New'], ['contacted', 'Contacted'], ['notAFit', 'Not a fit']];

/* The owner's marks by application id: `want` while a press is being saved, `saved` once the API took it, `failed` after a refusal. */
const marks = new Map();
/* Applications the owner was shown, by id, with the change they were shown at ('' before any). */
const opened = new Map();
/* Opened requests already made, by showing, so a refused one is tried again only on the next showing. */
const tried = new Set();

const markOf = (a) => marks.get(a.id)?.want ?? marks.get(a.id)?.saved ?? a.status;
/* Unopened: never opened, or changed by the applicant since it was (design §17.16), unless this page has just opened that change. */
const unopened = (a) => opened.get(a.id) !== (a.updatedAtUtc ?? '')
  && (!a.openedAtUtc || (!!a.updatedAtUtc && Date.parse(a.openedAtUtc) < Date.parse(a.updatedAtUtc)));

/* Newest first, as the API lists them, with those marked "Not a fit" after the rest. */
const ordered = (items) => items.filter((a) => markOf(a) !== 'notAFit').concat(items.filter((a) => markOf(a) === 'notAFit'));

/* A read made this recently is the visit's own: the account read at sign-in, or the one a press just made. */
const FRESH_MS = 3000;
let visited = null;
let screenAt = null;
let listAt = null;

/* The roles posted are beside Published too (design §17.24, E14). */
const published = () => S.screen === 'post' && S.post?.step === 'published' && !!S.post.made;

/* Arriving at the screen reads the roles again, and showing a role's list of applications reads that list again; opening one
   application reads nothing, as each read counts against the API's limit for the account. */
function visit() {
  const ready = account.status === 'ready';
  const screen = !ready ? null : S.screen === 'posted' ? 'posted' : published() ? 'published' : null;
  const role = screen === 'posted' ? current() : null;
  const at = screen === 'posted' ? 'posted:' + (role?.id ?? '') : null;
  if (at !== visited) {
    visited = at;
    if (at) marks.forEach((m, id) => { if (!m.busy) marks.delete(id); });
  }
  if (screen !== screenAt) {
    screenAt = screen;
    if (screen) readRoles();
  }
  const list = role && !S.postedApplicationId ? role.id : null;
  if (list !== listAt) {
    listAt = list;
    if (list) readList(list);
  }
}

function readRoles() {
  if (Date.now() - jobsReadAt() > FRESH_MS) void refreshJobs();
}

function readList(id) {
  const got = receivedBy(id);
  if (!got || Date.now() - (got.at ?? 0) > FRESH_MS) void loadReceived(id);
}

/** The role whose applications are in view: the one in the address, or on desktop the newest. */
export function current() {
  if (S.postedJobId) return roleById(S.postedJobId);
  return isPhone() ? null : account.jobs[0] ?? null;
}

function revoke() {
  blobs.forEach((url) => { URL.revokeObjectURL(url); });
  blobs.clear();
  const u = ui();
  u.viewer = null;
  u.files = {};
}

/** Called on every render: résumés held for a role that is no longer in view are let go, and a visit reads again. */
export function tidy() {
  visit();
  const role = S.screen === 'posted' ? current() : null;
  const id = role ? role.id : null;
  if (id === blobsFor) return;
  blobsFor = id;
  revoke();
  const u = ui();
  u.copied = null;
  u.reopen = null;
  u.problem = '';
  if (u.said && u.said.id !== id) u.said = null;
}

window.addEventListener('pagehide', revoke);

/** One line under a role's status, shown until another role is opened. */
export function say(id, text) {
  ui().said = { id, text };
}

const statusLine = (role) => (STATUS[role.status] || role.status) + (role.applicationCount ? ', ' + plural(role.applicationCount, 'application')
  : role.status === 'open' ? ', no applications yet' : '. No applications.');

function employers() {
  return [...new Set(account.jobs.map((role) => role.employer.name))];
}

function listTitle() {
  const names = employers();
  return names.length === 1 ? names[0] : 'Roles you posted';
}

/* The way back to the board as it was left, which is what the wordmark does. */
const BACK = '<div class="js-backrow js-backrow--office"><button type="button" class="js-back" id="js-posted-back" data-act="home">'
  + ICON.back + '<span>Browse roles</span></button></div>';

const TITLE = BACK + '<h1 class="js-office__title" id="js-posted-heading" tabindex="-1">Roles you posted</h1>';

const placeOf = (role, several) => (several ? role.employer.name + ', ' : '') + (role.place ? role.place.town + ', ' + role.place.state : 'Remote');

/* The list stands while its roles are the same ones, so a read that only changes a count keeps the node, the focus and the scroll. */
function syncList(el, shown) {
  account.jobs.forEach((role) => {
    const row = el.querySelector('.js-row[data-id="' + CSS.escape(role.id) + '"]');
    if (!row) return;
    const status = row.querySelector('.js-row__pay');
    if (status.textContent !== statusLine(role)) status.textContent = statusLine(role);
    row.classList.toggle('is-current', role === shown);
    if (role === shown) row.setAttribute('aria-current', 'true'); else row.removeAttribute('aria-current');
  });
}

export function postedLeft(signedIn) {
  if (!signedIn) return { head: TITLE, list: '' };
  if (account.status === 'failed') {
    return {
      head: TITLE,
      list: '<div class="js-empty" role="alert"><p class="js-empty__say">Couldn’t load your roles.</p>'
        + '<button type="button" class="pill js-pill" id="js-account-reload" data-act="account-reload">Try again</button></div>',
    };
  }
  if (account.status !== 'ready') {
    return { head: TITLE, list: '<div class="js-empty" role="status"><p class="js-empty__say">Loading your roles</p></div>' };
  }
  if (!account.jobs.length) {
    if (S.postedJobId) return { head: TITLE, list: '' };
    return {
      head: TITLE,
      list: '<div class="js-prose"><p>Roles you post appear here with their applications.</p></div>'
        + '<div class="js-office__go"><button type="button" class="pill js-pill" id="js-post-first" data-act="post">Post a role</button></div>',
    };
  }
  const left = rolesLeft(current());
  return { ...left, head: BACK + left.head };
}

/**
 * The roles posted, newest first, with `shown` marked. A row opens its role under "Roles you posted".
 * @returns {{head:string, list:string, key:string, sync:(el:HTMLElement)=>void}}
 */
export function rolesLeft(shown) {
  const several = employers().length > 1;
  return {
    head: '<h1 class="js-office__title" id="js-posted-heading" tabindex="-1">' + esc(listTitle()) + '</h1>',
    key: 'posted-list:' + JSON.stringify(account.jobs.map((role) => [role.id, role.title, placeOf(role, several)])),
    sync: (el) => syncList(el, shown),
    list: '<ul class="js-list" id="js-posted-list">' + account.jobs.map((role, i) => '<li class="js-item"><button type="button" class="js-row'
      + (role === shown ? ' is-current' : '') + '" id="js-posted-role-' + i
      + '" data-act="posted-open" data-id="' + esc(role.id) + '"' + (role === shown ? ' aria-current="true"' : '') + '>'
      + '<span class="js-row__title">' + esc(role.title) + '</span>'
      + '<span class="js-row__pay is-none">' + esc(statusLine(role)) + '</span>'
      + '<span class="js-row__meta">' + esc(placeOf(role, several)) + '</span></button></li>').join('') + '</ul>',
  };
}

function statusSay(role) {
  if (role.status === 'takenDown') return 'Taken down by Steeple. It is off the board and can’t be reopened.';
  if (role.status === 'closed') return 'Closed on ' + dateLong(localDay(role.closedAtUtc)) + '. It is off the board until you reopen it.';
  if (role.status === 'expired') {
    return role.closingDate ? 'Expired on ' + dateLong(role.closingDate) + '. It’s off the board.' : 'Expired after 60 days. It’s off the board.';
  }
  return 'Live on Steeple.';
}

/* The same native date box as Pay and dates, so there is no format to explain. */
function reopenHTML(u) {
  return '<div class="js-q js-q--found" id="js-q-reopen"><p class="js-q__ask">Choose a new closing date</p>'
    + '<p class="js-q__why">The old closing date passed. Enter a new date, or reopen with no closing date.</p>'
    + (u.reopen.error ? '<p class="js-q__error" role="alert" id="js-reopen-error">' + esc(u.reopen.error) + '</p>' : '')
    + '<div class="js-q__fields"><input class="js-input js-input--date" id="js-reopen-date" data-reopen="date" type="date" min="' + earliestClosing()
    + '" max="' + latestClosing() + '" aria-label="New closing date"' + (u.reopen.error ? ' aria-invalid="true" aria-describedby="js-reopen-error"' : '')
    + ' value="' + esc(u.reopen.typed) + '">'
    + '<button type="button" class="pill js-pill" id="js-reopen-go" data-act="posted-reopen-date"' + (u.busy ? ' disabled' : '') + '>' + (u.busy ? 'Reopening' : 'Reopen') + '</button>'
    + '<button type="button" class="pill js-pill" id="js-reopen-none" data-act="posted-reopen-none"' + (u.busy ? ' disabled' : '') + '>No closing date</button>'
    + '<button type="button" class="js-textbtn js-q__leave" id="js-reopen-cancel" data-act="posted-reopen-cancel">Cancel</button></div></div>';
}

function actsHTML(role, u) {
  const off = u.busy ? ' disabled' : '';
  const see = role.status === 'open'
    ? '<button type="button" class="pill js-pill" id="js-posted-see" data-act="row" data-role="' + esc(role.slug) + '">See the role</button>' : '';
  const edit = '<button type="button" class="pill js-pill" id="js-posted-edit" data-act="posted-edit" data-id="' + esc(role.id) + '">'
    + (editUnsaved(role.id, S.post) ? 'Continue editing' : 'Edit the role') + '</button>';
  const turn = role.status === 'open'
    ? '<button type="button" class="js-textbtn js-inbox__shut" id="js-posted-shut" data-act="posted-shut"' + off + '>' + (u.busy ? 'Closing' : 'Close the role') + '</button>'
    : role.status === 'takenDown' ? ''
      : '<button type="button" class="pill js-pill" id="js-posted-reopen" data-act="posted-reopen" aria-describedby="js-posted-status"' + off + '>' + (u.busy ? 'Reopening' : 'Reopen the role') + '</button>';
  return '<div class="js-app__act js-inbox__acts">' + see + edit + turn + '</div>'
    + (u.reopen ? reopenHTML(u) : '')
    + (u.problem ? '<p class="js-q__error" role="alert" id="js-posted-problem">' + esc(u.problem) + '</p>' : '');
}

const isWord = (application) => WORD.indexOf(application.resume.contentType) !== -1;

function resumeHTML(a, u) {
  const name = esc(a.resume.fileName);
  const file = u.files[a.id];
  if (!isWord(a)) {
    return '<button type="button" class="pill js-pill" id="js-resume-' + a.id + '" data-act="resume-open" data-id="' + a.id + '">Open ' + name + '</button>';
  }
  if (blobs.has(a.id)) {
    return '<a class="pill js-pill" id="js-resume-' + a.id + '" href="' + esc(blobs.get(a.id)) + '" download="' + name + '">Download ' + name + '</a>';
  }
  return '<button type="button" class="pill js-pill" id="js-resume-' + a.id + '" data-act="resume-open" data-id="' + a.id + '"'
    + (file === 'loading' ? ' disabled' : '') + '>Download ' + name + '</button>';
}

const fileProblem = (a, u) => (u.files[a.id]?.failed
  ? '<p class="js-q__error js-app__problem" role="alert">' + esc(u.files[a.id].failed) + '</p>' : '');

function extraHTML(a) {
  return Object.entries(a.extra || {}).map(([id, answer]) => {
    const q = APPLY_QUESTIONS.find((one) => one.id === id);
    return '<p class="js-app__note"><span class="js-app__asked">' + esc(q ? fill(q.ask, { employer: 'you' }) : id) + '</span>' + esc(answer) + '</p>';
  }).join('');
}

/* The one mail link the product draws (design §17.10): the reply to an applicant, about their role. */
function replyAddress(a, role) {
  const subject = 'Your application for ' + role.title + ' at ' + role.employer.name;
  return 'mailto:' + encodeURIComponent(a.replyEmail).replace(/%40/g, '@') + '?subject=' + encodeURIComponent(subject);
}

const updatedOn = (a) => (a.updatedAtUtc ? 'Updated ' + dateShort(localDay(a.updatedAtUtc)) : '');

/* A row of a role's applications: an unopened one in the weight of unread mail, then the owner's mark and a change by the applicant. */
function rowOf(a) {
  const mark = MARKS.find(([value]) => value === markOf(a))?.[1] ?? '';
  const tags = [mark, updatedOn(a)].filter(Boolean).map((tag) => '<span class="js-arow__tag">' + esc(tag) + '</span>').join('');
  return '<li><button type="button" class="js-arow' + (unopened(a) ? ' is-unopened' : '') + '" id="js-arow-' + a.id + '" data-act="posted-app" data-id="' + a.id + '">'
    + '<span class="js-arow__name">' + esc(a.applicantName) + (unopened(a) ? '<span class="js-sr">, not opened</span>' : '') + '</span>'
    + '<span class="js-arow__when">' + dateShort(localDay(a.appliedAtUtc)) + '</span>'
    + (tags ? '<span class="js-arow__tags">' + tags + '</span>' : '') + '</button></li>';
}

/* Saved in this visit, and nothing pressed since that is still out or was refused. */
const savedNow = (m) => !!m && m.saved != null && m.want == null && !m.failed;

/* "Saved. Only you see this." once a press has been saved (design §17.17). Both wordings hold the label's room, so nothing moves when it changes. */
function marksWhoHTML(m) {
  const saved = savedNow(m);
  const say = (on, words) => '<span class="js-markrow__say' + (on ? '' : ' is-held') + '">' + words + '</span>';
  return '<p class="js-markrow__who" id="js-marks-who">'
    + say(saved, '<span class="js-markrow__part">Saved.</span> <span class="js-markrow__part">Only you see this.</span>')
    + say(!saved, '<span class="js-markrow__part">Only you see this</span>') + '</p>'
    + '<span class="js-sr" role="status" id="js-mark-said"></span>';
}

function marksHTML(a) {
  const now = markOf(a);
  const m = marks.get(a.id);
  return '<div class="js-markrow"><div class="js-marks" role="radiogroup" id="js-marks" aria-label="Mark application from ' + esc(a.applicantName)
    + '" aria-describedby="js-marks-who">'
    + MARKS.map(([value, label]) => '<button type="button" class="js-marks__opt" role="radio" aria-checked="' + (now === value)
      + '" tabindex="' + (now === value ? 0 : -1) + '" id="js-mark-' + value + '" data-act="posted-mark" data-id="' + a.id + '" data-value="' + value + '">'
      + label + '</button>').join('') + '</div>' + marksWhoHTML(m) + '</div>'
    + (m?.failed ? '<p class="js-q__error" role="alert" id="js-mark-problem">' + esc(m.failed) + '</p>' : '');
}

/* The bar above one application: the way back to the role's applications, and the previous and next of them. */
function appBarHTML(a, role, order) {
  const at = order.indexOf(a.id);
  const go = (by, label) => '<button type="button" class="js-appstep__go' + (by > 0 ? ' js-appstep__go--next' : '') + '" id="js-app-'
    + (by > 0 ? 'next' : 'prev') + '" data-act="posted-app-step" data-by="' + by + '" aria-label="' + label + '"'
    + (order[at + by] ? '' : ' disabled') + '>' + ICON.back + '</button>';
  return '<div class="js-appbar"><button type="button" class="js-back" id="js-app-back" data-act="posted-app-back">' + ICON.back
    + '<span>' + esc(role.title) + '</span></button>'
    + (order.length > 1 && at !== -1 ? '<div class="js-appstep" role="group" aria-label="Applications">' + go(-1, 'Previous application')
      + '<span class="js-appstep__at">' + (at + 1) + ' of ' + order.length + '</span>' + go(1, 'Next application') + '</div>' : '')
    + '</div>';
}

function applicationHTML(a, u, role, order) {
  const copied = u.copied === a.id;
  const updated = updatedOn(a);
  return '<div class="js-page js-inbox">' + appBarHTML(a, role, order) + '<article class="js-app" id="js-app-' + a.id + '">'
    + '<div class="js-app__head"><h1 class="js-app__name" id="js-app-name-' + a.id + '" tabindex="-1">' + esc(a.applicantName) + '</h1>'
    + '<p class="js-app__when">' + dateShort(localDay(a.appliedAtUtc)) + '</p></div>'
    + (updated ? '<p class="js-app__updated">' + esc(updated) + '</p>' : '')
    + '<p class="js-app__email"><span class="js-app__address">' + addressHTML(a.replyEmail) + '</span>'
    + '<button type="button" class="js-textbtn js-app__copy" id="js-copy-' + a.id + '" data-act="posted-copy" data-id="' + a.id + '"'
    + ' aria-label="' + (copied ? 'Copied' : 'Copy ' + esc(a.replyEmail)) + '">' + (copied ? 'Copied' : 'Copy') + '</button></p>'
    + '<p class="js-app__note">' + esc(a.note) + '</p>' + extraHTML(a)
    + '<div class="js-app__act">' + resumeHTML(a, u)
    + '<a class="pill js-pill js-app__reply" id="js-reply-' + a.id + '" href="' + esc(replyAddress(a, role)) + '">Reply by email</a>'
    + fileProblem(a, u) + '</div>' + marksHTML(a) + '</article></div>';
}

/* The order the bar steps through is the list's as it was last shown, so a mark made on the way does not move the next one. */
function orderFor(role, items, fresh) {
  const u = ui();
  const ids = ordered(items).map((a) => a.id);
  const same = u.order && u.order.jobId === role.id && u.order.ids.length === ids.length && ids.every((id) => u.order.ids.indexOf(id) !== -1);
  if (fresh || !same) u.order = { jobId: role.id, ids };
  return u.order.ids;
}

/** The application in view, when the address names one that the role's applications hold. */
function shownApplication(role) {
  const got = role && S.postedApplicationId ? receivedBy(role.id) : null;
  return got?.status === 'ready' ? got.items.find((a) => a.id === S.postedApplicationId) ?? null : null;
}

function applicationsHTML(role) {
  let got = receivedBy(role.id);
  if (!got) {
    void loadReceived(role.id);
    got = receivedBy(role.id);
  }
  if (got.status === 'loading') return '<p class="js-lead" role="status">Loading applications</p>';
  if (got.status === 'failed') {
    return '<p class="js-q__error" role="alert">Couldn’t load applications.</p>'
      + '<div class="js-page__row"><button type="button" class="pill js-pill" id="js-received-reload" data-act="received-reload">Try again</button></div>';
  }
  const gone = S.postedApplicationId && !got.items.some((a) => a.id === S.postedApplicationId)
    ? '<p class="js-note" role="status" id="js-app-gone" tabindex="-1">That application is no longer here. The applicant may have withdrawn it or deleted their account.</p>' : '';
  if (!got.items.length) {
    if (gone) return gone;
    const email = session.currentUser()?.email;
    return '<p class="js-lead">' + (role.status !== 'open' ? 'No one applied while this role was listed.'
      : email ? 'Applications appear here. Steeple emails a link to ' + addressHTML(email, '.') : 'Applications appear here.') + '</p>';
  }
  const order = orderFor(role, got.items, true);
  return gone + '<ol class="js-apps">' + order.map((id) => rowOf(got.items.find((a) => a.id === id))).join('') + '</ol>';
}

/* The role's own sentence counts the applications it lists, once they are read. */
function countSay(role) {
  const got = receivedBy(role.id);
  if (got?.status !== 'ready') return '';
  const n = got.items.length;
  // A closed role with none says so once, under its actions.
  return n === 1 ? '1 application.' : n ? plural(n, 'application') + ', newest first.' : role.status === 'open' ? 'No applications yet.' : '';
}

/* A link to a role this account did not post, such as an emailed one followed while signed in as someone else. */
function notHereHTML() {
  const email = session.currentUser()?.email;
  return '<div class="js-page js-inbox"><h1 class="js-h1" id="js-posted-elsewhere" tabindex="-1">Not on this account</h1>'
    + '<p class="js-lead">' + (email ? 'You’re signed in as ' + addressHTML(email) + '. ' : '') + 'Sign in with the account that posted this role.</p>'
    + '<div class="js-page__row"><button type="button" class="pill js-pill" id="js-posted-signout" data-act="posted-signout">Sign out</button></div></div>';
}

/** The right pane for a signed-in person. */
export function postedSheet() {
  const u = ui();
  if (account.status !== 'ready') return { key: null, html: '' };
  const role = current();
  if (!role && S.postedJobId) return { key: null, html: backRow(listTitle(), 'posted-close') + notHereHTML() };
  if (!account.jobs.length || !role) return null;
  const a = shownApplication(role);
  if (a) return { key: null, html: applicationHTML(a, u, role, orderFor(role, receivedBy(role.id).items, false)) };
  const back = backRow(listTitle(), 'posted-close');
  return {
    key: null,
    html: back + '<div class="js-page js-inbox"><h1 class="js-h1" id="js-posted-title" tabindex="-1">' + esc(role.title) + '</h1>'
      + '<p class="js-lead" id="js-posted-status" role="status" tabindex="-1">' + esc((statusSay(role) + ' ' + countSay(role)).trim()) + '</p>'
      + (u.said && u.said.id === role.id ? '<p class="js-note js-posted__said" role="status" id="js-posted-said">' + esc(u.said.text) + '</p>' : '')
      + actsHTML(role, u) + applicationsHTML(role) + '</div>',
  };
}

/** The résumé opens on the page, over the applications. */
export function viewerLayer() {
  const u = ui();
  const v = u.viewer;
  if (!v || S.screen !== 'posted') return null;
  const name = esc(v.name);
  const url = blobs.get(v.id);
  const inner = v.status === 'ready' && url
    ? '<iframe class="js-viewer__frame" id="js-viewer-frame" title="' + name + '" src="' + esc(url + '#toolbar=0') + '"></iframe>'
    : v.status === 'failed' ? '<p class="js-viewer__wait" role="alert">' + esc(v.said) + '</p>'
      : '<p class="js-viewer__wait" role="status">Opening the résumé</p>';
  return {
    key: 'viewer:' + v.id + ':' + v.status,
    html: '<div class="js-viewer" id="js-viewer" role="dialog" aria-modal="true" aria-label="' + name + '">'
      + '<div class="js-viewer__bar"><p class="js-viewer__name">' + name + '</p><div class="js-viewer__acts">'
      + (v.status === 'ready' && url ? '<a class="js-textbtn js-viewer__save" id="js-viewer-save" href="' + esc(url) + '" download="' + name + '">Download</a>' : '')
      + '<button type="button" class="pill js-pill" id="js-viewer-close" data-act="resume-close">Close</button></div></div>'
      + inner + '</div>',
  };
}

export function install(page) {
  const focus = (id) => { document.getElementById(id)?.focus({ preventScroll: true }); };

  /* The second press of a double tap on "Close the role" or "Reopen the role" lands on whatever the change drew under it.
     It neither presses that nor takes the keyboard from where the change put it. */
  let turnedAt = 0;
  for (const kind of ['pointerdown', 'mousedown', 'click']) {
    page.sheet.addEventListener(kind, (event) => {
      if (S.screen !== 'posted' || Date.now() - turnedAt >= 400) return;
      event.preventDefault();
      event.stopPropagation();
    }, { capture: true });
  }

  function took(role, said) {
    const u = ui();
    turnedAt = Date.now();
    u.busy = false;
    u.reopen = null;
    u.problem = '';
    u.said = said ? { id: role.id, text: said } : null;
    forgetDetail(role.slug);
    tookJob(role);
    page.reloadBoard();
  }

  function failed(error, verb) {
    const u = ui();
    u.busy = false;
    const sentence = error?.problem?.errors?.closingDate?.[0];
    if (sentence) {
      const role = current();
      u.reopen = { typed: u.reopen?.typed ?? role?.closingDate ?? '', error: u.reopen ? sentence : '' };
      page.render();
      focus('js-reopen-date');
      return;
    }
    if (error?.code === 'not_found') { void loadAccount(); return; }
    u.problem = (error?.code === 'taken_down' || error?.code === 'too_many_roles') && error.problem?.detail ? error.problem.detail
      : trouble(error, 'Couldn’t ' + verb + ' the role. Try again in a moment.');
    page.render();
  }

  async function reopen(closing) {
    const u = ui();
    const role = current();
    if (!role || u.busy) return;
    u.busy = true;
    u.problem = '';
    page.render();
    try {
      took(await jobsApi.reopenJob(role.id, closing));
      focus('js-posted-status');
    } catch (error) {
      failed(error, 'reopen');
    }
  }

  /* A phone's own viewer can zoom and page through a PDF; a framed one there is small and, on iOS, one page.
     The tab is opened in the press itself, which is what a popup blocker allows, and given the file when it comes. */
  async function openInTab(id, role) {
    const u = ui();
    const tab = window.open(blobs.get(id) ?? '', '_blank');
    if (tab) tab.opener = null;
    if (blobs.has(id)) return;
    u.files[id] = 'loading';
    page.render();
    try {
      if (!tab) throw new Error('blocked');
      const blob = await jobsApi.resume(id);
      if (blobsFor !== role.id) { tab.close(); return; }
      blobs.set(id, URL.createObjectURL(blob));
      u.files[id] = 'ready';
      tab.location.href = blobs.get(id);
    } catch (error) {
      tab?.close();
      if (blobsFor !== role.id) return;
      readGone(error, role.id);
      u.files[id] = { failed: trouble(error, 'Couldn’t open that file. Try again in a moment.') };
    }
    page.render();
  }

  async function openResume(id) {
    const u = ui();
    const role = current();
    const a = receivedBy(role.id)?.items.find((one) => one.id === id);
    if (!a || u.files[id] === 'loading') return;
    const word = isWord(a);
    if (!word && isPhone()) { await openInTab(id, role); return; }
    if (!word) u.viewer = { id, name: a.resume.fileName, status: blobs.has(id) ? 'ready' : 'loading' };
    if (!blobs.has(id)) {
      u.files[id] = 'loading';
      page.render();
      if (!word) focus('js-viewer-close');
      try {
        const blob = await jobsApi.resume(id);
        // The role was left while the file was on its way.
        if (blobsFor !== role.id) return;
        blobs.set(id, URL.createObjectURL(blob));
        u.files[id] = 'ready';
      } catch (error) {
        if (blobsFor !== role.id) return;
        readGone(error, role.id);
        // The open viewer says so itself; the application says it only when the viewer was closed while the file was on its way.
        const shown = u.viewer && u.viewer.id === id;
        const said = trouble(error, shown ? 'Couldn’t open the résumé. Try again in a moment.' : 'Couldn’t open that file. Try again in a moment.');
        if (shown) {
          Object.assign(u.viewer, { status: 'failed', said });
          delete u.files[id];
        } else u.files[id] = { failed: said };
        page.render();
        return;
      }
    }
    if (word) {
      page.render();
      const link = document.getElementById('js-resume-' + id);
      link?.focus({ preventScroll: true });
      link?.click();
      return;
    }
    if (u.viewer && u.viewer.id === id) u.viewer.status = 'ready';
    page.render();
    focus('js-viewer-close');
  }

  function closeViewer() {
    const u = ui();
    if (!u.viewer) return false;
    const id = u.viewer.id;
    u.viewer = null;
    page.render();
    focus('js-resume-' + id);
    return true;
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !screenAt) return;
    readRoles();
    if (listAt) readList(listAt);
  });

  let copiedFor = 0;

  /* A failed read of what was refused shows whatever is true now: an application withdrawn meanwhile is gone from the list. */
  function readGone(error, jobId) {
    if (error?.code !== 'not_found') return false;
    void loadReceived(jobId);
    void refreshJobs();
    return true;
  }

  /* Showing an application marks it opened, once; a refused request waits for the next showing. Nothing waits on it. */
  function markOpened(role, a) {
    const u = ui();
    const key = u.showing + ':' + a.id + ':' + (a.updatedAtUtc ?? '');
    if (!unopened(a) || tried.has(key)) return;
    tried.add(key);
    jobsApi.markApplication(role.id, a.id, { opened: true }).then((answer) => {
      opened.set(a.id, a.updatedAtUtc ?? '');
      if (answer) tookReceived(role.id, answer);
    }, (error) => { readGone(error, role.id); });
  }

  /* Presses are saved one at a time, each the latest, so the database ends on the last one pressed. */
  async function saveMark(jobId, id) {
    const m = marks.get(id);
    const a = receivedBy(jobId)?.items.find((one) => one.id === id);
    if (!m || m.busy || m.want == null) return;
    if (m.want === (m.saved ?? a?.status)) {
      m.want = null;
      page.render();
      return;
    }
    m.busy = true;
    try {
      const answer = await jobsApi.markApplication(jobId, id, { status: m.want });
      m.busy = false;
      m.saved = answer?.status ?? m.want;
      opened.set(id, answer?.updatedAtUtc ?? a?.updatedAtUtc ?? '');
      if (answer) tookReceived(jobId, answer);
      if (m.want !== m.saved) { void saveMark(jobId, id); return; }
      m.want = null;
      page.render();
      sayMarkSaved(id);
      return;
    } catch (error) {
      m.busy = false;
      m.want = null;
      m.failed = readGone(error, jobId) ? false : trouble(error, 'Couldn’t save your change. Try again.');
    }
    page.render();
  }

  /* Said once for each save, after the pane is drawn: a status line is heard only when its words change while it is on the page. */
  function sayMarkSaved(id) {
    window.setTimeout(() => {
      const said = document.getElementById('js-mark-said');
      if (said && said.closest('.js-markrow')?.querySelector('[data-id="' + id + '"]') && savedNow(marks.get(id))) said.textContent = 'Saved.';
    }, 150);
  }

  function pressMark(id, value) {
    const role = current();
    if (!role || !receivedBy(role.id)?.items.some((a) => a.id === id)) return;
    const m = marks.get(id) ?? {};
    marks.set(id, m);
    m.failed = false;
    m.want = value;
    page.render();
    void saveMark(role.id, id);
  }

  /* An application chosen from the list, or stepped to from another: the screen starts at its top. Each is a history entry;
     `app` counts the entries back to the list it was opened from, 0 when it was not opened from one. */
  function showApplication(id, how) {
    const u = ui();
    S.postedJobId = current()?.id ?? S.postedJobId;
    S.postedApplicationId = id;
    if (how === 'step') u.shown = id;
    const from = window.history.state?.app;
    page.commit('push', { sheetTop: true }, { app: how === 'step' ? (from ? from + 1 : 0) : 1 });
    if (isPhone()) window.scrollTo(0, 0);
  }

  return {
    closeViewer,
    /* An application arriving on screen takes the keyboard on its name and is marked opened; the list it was left for puts the keyboard back on its row. */
    settle() {
      const u = ui();
      const elsewhere = S.screen === 'posted' ? document.getElementById('js-posted-elsewhere') : null;
      if (!elsewhere) u.elsewhere = null;
      else if (u.elsewhere !== S.postedJobId) {
        u.elsewhere = S.postedJobId;
        if (!document.activeElement || document.activeElement === document.body) elsewhere.focus({ preventScroll: true });
      }
      const id = S.screen === 'posted' ? S.postedApplicationId : null;
      const left = u.viewing;
      u.viewing = id;
      if (!id) {
        u.shown = null;
        const row = left && S.screen === 'posted' ? document.getElementById('js-arow-' + left) : null;
        if (row) {
          row.scrollIntoView({ block: 'nearest' });
          row.focus({ preventScroll: true });
        }
        return;
      }
      const role = current();
      const a = shownApplication(role);
      if (a && document.getElementById('js-app-name-' + id)) {
        if (left !== id) u.showing += 1;
        markOpened(role, a);
      }
      if (u.shown === id) return;
      const el = document.getElementById('js-app-name-' + id) || document.getElementById('js-app-gone');
      if (!el) return;
      u.shown = id;
      el.focus({ preventScroll: true });
    },
    input(el) {
      if (!el.hasAttribute('data-reopen') || !ui().reopen) return false;
      ui().reopen.typed = el.value;
      return true;
    },
    keydown(event) {
      const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      if (by && event.target.classList?.contains('js-marks__opt')) {
        event.preventDefault();
        const all = MARKS.map(([value]) => value);
        const to = all[(all.indexOf(event.target.getAttribute('data-value')) + by + all.length) % all.length];
        pressMark(event.target.getAttribute('data-id'), to);
        document.getElementById('js-mark-' + to)?.focus({ preventScroll: true });
        return true;
      }
      if (event.key !== 'Enter' || event.target.id !== 'js-reopen-date') return false;
      event.preventDefault();
      document.getElementById('js-reopen-go').click();
      return true;
    },
    actions: {
      'posted-open': (el) => { page.toPosted(el.getAttribute('data-id')); },
      'posted-close': () => {
        const st = window.history.state || {};
        if (page.depth() > 0 && st.opened) { window.history.back(); return; }
        S.postedJobId = null;
        S.postedApplicationId = null;
        page.commit('replace');
      },
      'posted-edit': (el) => { page.toEdit(el.getAttribute('data-id')); },
      'posted-app': (el) => { showApplication(el.getAttribute('data-id'), 'open'); },
      'posted-app-step': (el) => {
        const order = ui().order?.ids ?? [];
        const to = order[order.indexOf(S.postedApplicationId) + Number(el.getAttribute('data-by'))];
        if (!to) return;
        showApplication(to, 'step');
        const go = document.getElementById(el.id);
        (go && !go.disabled ? go : document.getElementById('js-app-name-' + to))?.focus({ preventScroll: true });
      },
      'posted-app-back': () => {
        const app = window.history.state?.app;
        if (app && page.depth() >= app) { window.history.go(-app); return; }
        S.postedApplicationId = null;
        page.commit('replace', { sheetTop: true });
      },
      'posted-mark': (el) => { pressMark(el.getAttribute('data-id'), el.getAttribute('data-value')); },
      // The account menu's own "Sign out", which asks first when something unsaved would go. The address stays, for the right account.
      'posted-signout': () => {
        S.accountOpen = true;
        page.render();
        document.getElementById('js-acct-signout')?.click();
      },
      'posted-shut': async () => {
        const u = ui();
        const role = current();
        if (!role || u.busy) return;
        u.busy = true;
        u.problem = '';
        page.render();
        try {
          took(await jobsApi.closeJob(role.id));
          focus('js-posted-reopen');
        } catch (error) {
          failed(error, 'close');
          if (document.activeElement === document.body) focus('js-posted-shut');
        }
      },
      'posted-reopen': () => {
        const u = ui();
        const role = current();
        if (!role) return;
        if (role.closingDate && datePassed(role.closingDate)) {
          u.reopen = { typed: '', error: '' };
          page.render();
          focus('js-reopen-date');
          return;
        }
        void reopen(null);
      },
      'posted-reopen-date': () => {
        const u = ui();
        const date = u.reopen.typed;
        u.reopen.error = date ? closingProblem(date) : document.getElementById('js-reopen-date')?.validity.badInput ? 'Enter a valid date.' : 'Choose a date.';
        if (u.reopen.error) {
          page.render();
          focus('js-reopen-date');
          return;
        }
        void reopen({ closingDate: date, noClosingDate: false });
      },
      'posted-reopen-none': () => { void reopen({ closingDate: null, noClosingDate: true }); },
      'posted-reopen-cancel': () => {
        ui().reopen = null;
        page.render();
        focus('js-posted-reopen');
      },
      'received-reload': () => {
        const role = current();
        if (role) void loadReceived(role.id);
        page.render();
      },
      'resume-open': (el) => { void openResume(el.getAttribute('data-id')); },
      'resume-close': () => { closeViewer(); },
      'posted-copy': (el) => {
        const u = ui();
        const id = el.getAttribute('data-id');
        const a = receivedBy(current().id)?.items.find((one) => one.id === id);
        if (!a) return;
        page.copy(a.replyEmail);
        u.copied = id;
        page.render();
        window.clearTimeout(copiedFor);
        copiedFor = window.setTimeout(() => {
          if (u.copied !== id) return;
          u.copied = null;
          page.render();
        }, 2000);
      },
    },
  };
}
