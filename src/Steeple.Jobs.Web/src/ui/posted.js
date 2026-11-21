// "Roles you posted": the caller's roles with their status, and for one role
// its applications, newest first, each with its note and its résumé. Markup
// and wording are the prototype's inbox; closing, reopening and the résumé
// are the API's.

import * as session from '@steeple-data/session.js';

import { account, load as loadAccount, loadReceived, receivedBy, roleById, tookJob } from '../data/account.js';
import { forgetDetail } from '../data/board.js';
import { dateTyped, datePassed, parseDate } from '../data/draft.js';
import * as jobsApi from '../data/jobsApi.js';
import { APPLY_QUESTIONS, fill } from '../data/questions.js';
import { cap, dateLong, dateShort, esc, localDay, plural } from '../data/vocab.js';
import { S, isPhone } from '../state.js';
import { accountHTML } from './accountPanel.js';
import { backRow } from './role.js';

const STATUS = { open: 'Live', closed: 'Closed', expired: 'Expired', takenDown: 'Taken down by Steeple' };
const WORD = ['application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];

/* Résumés fetched for the role in view, by application id. Each is a blob
   address that lasts until the role is left (design §7). */
const blobs = new Map();
let blobsFor = null;

function ui() {
  if (!S.posted) S.posted = { replied: {}, viewer: null, files: {}, reopen: null, busy: false, problem: '', said: null, shown: null };
  return S.posted;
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

/** Called on every render: résumés held for a role that is no longer in view are let go. */
export function tidy() {
  const role = S.screen === 'posted' ? current() : null;
  const id = role ? role.id : null;
  if (id === blobsFor) return;
  blobsFor = id;
  revoke();
  const u = ui();
  u.replied = {};
  u.reopen = null;
  u.problem = '';
  if (u.said && u.said.id !== id) u.said = null;
}

window.addEventListener('pagehide', revoke);

/** One line under a role's status, shown until another role is opened. */
export function say(id, text) {
  ui().said = { id, text };
}

const statusLine = (role) => (STATUS[role.status] || role.status) + ', '
  + (role.applicationCount ? plural(role.applicationCount, 'application') : 'no applications yet');

function employers() {
  return [...new Set(account.jobs.map((role) => role.employer.name))];
}

function listTitle() {
  const names = employers();
  return names.length === 1 ? names[0] : 'Roles you posted';
}

const TITLE = '<h1 class="js-office__title">Roles you posted</h1>';

export function postedLeft(signedIn) {
  if (!signedIn) {
    return { head: TITLE, list: '<div class="js-prose"><p>The roles your organization has posted are listed here, each with the applications sent to it.</p></div>' };
  }
  if (account.status === 'failed') {
    return {
      head: TITLE,
      list: '<div class="js-empty" role="alert"><p class="js-empty__say">Your roles could not be loaded.</p>'
        + '<button type="button" class="pill js-pill" id="js-account-reload" data-act="account-reload">Try again</button></div>' + accountHTML(),
    };
  }
  if (account.status !== 'ready') {
    return { head: TITLE, list: '<div class="js-empty" role="status"><p class="js-empty__say">Loading your roles</p></div>' };
  }
  if (!account.jobs.length) {
    return {
      head: TITLE,
      list: '<div class="js-prose"><p>You have not posted a role yet. When you do, it is listed here with the applications sent to it.</p></div>'
        + '<div class="js-office__go"><button type="button" class="pill js-pill" id="js-post-first" data-act="post">Post a role</button></div>'
        + accountHTML(),
    };
  }
  const shown = current();
  const several = employers().length > 1;
  return {
    head: '<h1 class="js-office__title">' + esc(listTitle()) + '</h1>',
    list: '<ul class="js-list">' + account.jobs.map((role, i) => {
      const where = role.place ? role.place.town + ', ' + role.place.state : 'Remote';
      return '<li class="js-item"><button type="button" class="js-row' + (role === shown ? ' is-current' : '') + '" id="js-posted-role-' + i
        + '" data-act="posted-open" data-id="' + esc(role.id) + '"' + (role === shown ? ' aria-current="true"' : '') + '>'
        + '<span class="js-row__title">' + esc(role.title) + '</span>'
        + '<span class="js-row__pay is-none">' + esc(statusLine(role)) + '</span>'
        + '<span class="js-row__meta">' + esc((several ? role.employer.name + ', ' : '') + where) + '</span></button></li>';
    }).join('') + '</ul>'
      + '<div class="js-office__go"><button type="button" class="pill js-pill" id="js-post-another" data-act="post">Post another role</button></div>'
      + accountHTML(),
  };
}

function statusSay(role) {
  if (role.status === 'takenDown') return 'Taken down by Steeple. It is off the board and can’t be reopened.';
  if (role.status === 'closed') return 'Closed on ' + dateLong(localDay(role.closedAtUtc)) + '. It is off the board until you reopen it.';
  if (role.status === 'expired') {
    return role.closingDate ? 'Expired. Its closing date, ' + dateLong(role.closingDate) + ', has passed, so it is off the board.'
      : 'Expired. It was on the board for 60 days, so it has come off.';
  }
  return 'Live on Steeple.';
}

function reopenHTML(u) {
  return '<div class="js-q js-q--found" id="js-q-reopen"><p class="js-q__ask">When do applications close now?</p>'
    + '<p class="js-q__why">The closing date has passed. Give a new one, or reopen the role with no closing date.</p>'
    + (u.reopen.error ? '<p class="js-q__error" role="alert">' + esc(u.reopen.error) + '</p>' : '')
    + '<div class="js-q__fields"><input class="js-input js-input--date" id="js-reopen-date" data-reopen="date" type="text" inputmode="numeric" '
    + 'autocomplete="off" aria-label="New closing date" placeholder="MM/DD/YYYY" value="' + esc(u.reopen.typed) + '">'
    + '<button type="button" class="pill js-pill" id="js-reopen-go" data-act="posted-reopen-date"' + (u.busy ? ' disabled' : '') + '>Reopen with this date</button>'
    + '<button type="button" class="pill js-pill" id="js-reopen-none" data-act="posted-reopen-none"' + (u.busy ? ' disabled' : '') + '>No closing date</button>'
    + '<button type="button" class="js-textbtn js-q__leave" id="js-reopen-cancel" data-act="posted-reopen-cancel">Not now</button></div></div>';
}

function actsHTML(role, u) {
  const off = u.busy ? ' disabled' : '';
  const see = role.status === 'open'
    ? '<button type="button" class="pill js-pill" id="js-posted-see" data-act="row" data-role="' + esc(role.slug) + '">See the role</button>' : '';
  const edit = '<button type="button" class="pill js-pill" id="js-posted-edit" data-act="posted-edit" data-id="' + esc(role.id) + '">Edit the role</button>';
  const turn = role.status === 'open'
    ? '<button type="button" class="pill js-pill" id="js-posted-shut" data-act="posted-shut"' + off + '>Close the role</button>'
    : role.status === 'takenDown' ? ''
      : '<button type="button" class="pill js-pill" id="js-posted-reopen" data-act="posted-reopen"' + off + '>Reopen the role</button>';
  return '<div class="js-app__act js-inbox__acts">' + see + edit + turn + '</div>'
    + (u.reopen ? reopenHTML(u) : '')
    + (u.problem ? '<p class="js-q__error" role="alert" id="js-posted-problem">' + esc(u.problem) + '</p>' : '');
}

const isWord = (application) => WORD.indexOf(application.resume.contentType) !== -1;

function resumeHTML(a, u) {
  const name = esc(a.resume.fileName);
  const file = u.files[a.id];
  const failed = file === 'failed' ? '<p class="js-q__error js-app__problem" role="alert">That file could not be opened. Try again in a moment.</p>' : '';
  if (!isWord(a)) {
    return '<button type="button" class="pill js-pill" id="js-resume-' + a.id + '" data-act="resume-open" data-id="' + a.id + '">Open ' + name + '</button>' + failed;
  }
  if (blobs.has(a.id)) {
    return '<a class="pill js-pill" id="js-resume-' + a.id + '" href="' + esc(blobs.get(a.id)) + '" download="' + name + '">Download ' + name + '</a>';
  }
  return '<button type="button" class="pill js-pill" id="js-resume-' + a.id + '" data-act="resume-open" data-id="' + a.id + '"'
    + (file === 'loading' ? ' disabled' : '') + '>Download ' + name + '</button>' + failed;
}

function extraHTML(a) {
  return Object.entries(a.extra || {}).map(([id, answer]) => {
    const q = APPLY_QUESTIONS.find((one) => one.id === id);
    return '<p class="js-app__note"><span class="js-app__asked">' + esc(q ? fill(q.ask, { employer: 'you' }) : id) + '</span>' + esc(answer) + '</p>';
  }).join('');
}

function applicationHTML(a, role, u) {
  const replied = u.replied[a.id];
  return '<li class="js-app' + (a.id === S.postedApplicationId ? ' is-current' : '') + '" id="js-app-' + a.id + '">'
    + '<div class="js-app__head"><h2 class="js-app__name">' + esc(a.applicantName) + '</h2>'
    + '<p class="js-app__when">' + dateShort(localDay(a.appliedAtUtc)) + '</p></div>'
    + '<p class="js-app__email">' + esc(a.replyEmail) + '</p>'
    + '<p class="js-app__note">' + esc(a.note) + '</p>' + extraHTML(a)
    + '<div class="js-app__act">' + resumeHTML(a, u)
    + '<button type="button" class="pill js-pill" id="js-reply-' + a.id + '" data-act="reply" data-id="' + a.id + '" aria-expanded="' + !!replied
    + '">Reply by email</button>'
    + (replied ? '<div class="js-draft js-draft--reply"><p class="js-draft__label">Write to</p>'
      + '<p class="js-draft__main">' + esc(a.replyEmail) + '</p>'
      + '<p class="js-draft__more">Subject: ' + esc(role.title + ' at ' + role.employer.name) + '</p>'
      + '<button type="button" class="pill js-pill js-pill--said' + (replied === 'copied' ? ' is-said' : '')
      + '" id="js-reply-copy-' + a.id + '" data-act="reply-copy" data-id="' + a.id + '">' + (replied === 'copied' ? 'Address copied' : 'Copy address') + '</button></div>' : '')
    + '</div></li>';
}

function applicationsHTML(role, u) {
  let got = receivedBy(role.id);
  if (!got) {
    void loadReceived(role.id);
    got = receivedBy(role.id);
  }
  if (got.status === 'loading') return '<p class="js-lead" role="status">Loading its applications</p>';
  if (got.status === 'failed') {
    return '<p class="js-q__error" role="alert">Its applications could not be loaded.</p>'
      + '<div class="js-page__row"><button type="button" class="pill js-pill" id="js-received-reload" data-act="received-reload">Try again</button></div>';
  }
  if (!got.items.length) {
    return '<p class="js-lead">' + (role.status === 'open' ? 'Each application arrives here, and is also emailed to ' + esc(session.currentUser()?.email ?? 'you') + '.'
      : 'Nobody applied while it was listed.') + '</p>';
  }
  const gone = S.postedApplicationId && !got.items.some((a) => a.id === S.postedApplicationId)
    ? '<p class="js-note" role="status" id="js-app-gone">The application that link was for is no longer here. Its sender may have deleted their account.</p>' : '';
  return gone + '<ol class="js-apps">' + got.items.map((a) => applicationHTML(a, role, u)).join('') + '</ol>'
    + '<p class="js-note js-inbox__after">A résumé is the file its sender chose. Steeple does not open or check it.</p>';
}

/** The right pane for a signed-in person. */
export function postedSheet() {
  const u = ui();
  if (account.status !== 'ready') return { key: null, html: '' };
  if (!account.jobs.length) {
    return {
      key: null,
      html: '<div class="js-page js-page--top"><h2 class="js-h1">No roles posted yet</h2>'
        + '<p class="js-lead">Posting is free, and a role is public as soon as you publish it.</p></div>',
    };
  }
  const role = current();
  const back = backRow(listTitle(), 'posted-close');
  if (!role) {
    return {
      key: null,
      html: back + '<div class="js-page js-inbox"><h1 class="js-h1">Role not found</h1>'
        + '<p class="js-lead">It is not among the roles this account posted. If you posted it under another sign-in, sign out and sign in that way.</p></div>',
    };
  }
  const n = role.applicationCount;
  return {
    key: null,
    html: back + '<div class="js-page js-inbox"><h1 class="js-h1">' + esc(role.title) + '</h1>'
      + '<p class="js-lead" id="js-posted-status">' + esc(statusSay(role)) + ' ' + (n ? cap(plural(n, 'application')) + ', newest first.' : 'No applications yet.') + '</p>'
      + (u.said && u.said.id === role.id ? '<p class="js-note js-posted__said" role="status" id="js-posted-said">' + esc(u.said.text) + '</p>' : '')
      + actsHTML(role, u) + applicationsHTML(role, u) + '</div>',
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
    ? '<iframe class="js-viewer__frame" id="js-viewer-frame" title="' + name + '" src="' + esc(url) + '"></iframe>'
    : v.status === 'failed' ? '<p class="js-viewer__wait" role="alert">The résumé could not be opened. Try again in a moment.</p>'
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

  function took(role, said) {
    const u = ui();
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
      u.reopen = { typed: u.reopen?.typed ?? (role?.closingDate ? dateTyped(role.closingDate) : ''), error: u.reopen ? sentence : '' };
      page.render();
      focus('js-reopen-date');
      return;
    }
    if (error?.code === 'not_found') { void loadAccount(); return; }
    u.problem = error?.status === 429 ? 'Try again in a minute.'
      : (error?.code === 'taken_down' || error?.code === 'too_many_roles') && error.problem?.detail ? error.problem.detail
        : 'The role could not be ' + verb + '. Try again in a moment.';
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
      took(await jobsApi.reopenJob(role.id, closing), 'The role is back on the board.');
      focus('js-posted-shut');
    } catch (error) {
      failed(error, 'reopened');
    }
  }

  async function openResume(id) {
    const u = ui();
    const role = current();
    const a = receivedBy(role.id)?.items.find((one) => one.id === id);
    if (!a || u.files[id] === 'loading') return;
    const word = isWord(a);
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
      } catch {
        if (blobsFor !== role.id) return;
        u.files[id] = 'failed';
        if (u.viewer && u.viewer.id === id) u.viewer.status = 'failed';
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

  return {
    closeViewer,
    /* The application an emailed link names is brought into view once. */
    settle() {
      const u = ui();
      const id = S.postedApplicationId;
      if (S.screen !== 'posted' || !id || u.shown === id) return;
      const el = document.getElementById('js-app-' + id) || document.getElementById('js-app-gone');
      if (!el) return;
      u.shown = id;
      el.scrollIntoView({ block: 'start' });
    },
    input(el) {
      if (!el.hasAttribute('data-reopen') || !ui().reopen) return false;
      ui().reopen.typed = el.value;
      return true;
    },
    keydown(event) {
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
      'posted-shut': async () => {
        const u = ui();
        const role = current();
        if (!role || u.busy) return;
        u.busy = true;
        u.problem = '';
        page.render();
        try {
          took(await jobsApi.closeJob(role.id), 'The role is closed and off the board.');
          focus('js-posted-reopen');
        } catch (error) {
          failed(error, 'closed');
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
        const date = parseDate(u.reopen.typed);
        if (!date || datePassed(date)) {
          u.reopen.error = date ? 'Choose a closing date that hasn’t passed.' : 'Enter the date as month, day, year, for example 01/15/2027.';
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
      reply: (el) => {
        const u = ui();
        const id = el.getAttribute('data-id');
        u.replied[id] = u.replied[id] ? null : 'open';
        page.render();
      },
      'reply-copy': (el) => {
        const id = el.getAttribute('data-id');
        const a = receivedBy(current().id)?.items.find((one) => one.id === id);
        if (a) page.copy(a.replyEmail);
        ui().replied[id] = 'copied';
        page.render();
      },
    },
  };
}
