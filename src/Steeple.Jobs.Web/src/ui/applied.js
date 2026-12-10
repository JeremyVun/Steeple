// "Roles you applied for": each role with the latest fact about its application.
// A row opens the role; a role that has left the board opens the
// application's own copy of it, with what was sent.

import { account } from '../data/account.js';
import { fromWire } from '../data/board.js';
import { dateShort, esc, localDay } from '../data/vocab.js';
import { S, job } from '../state.js';
import { rowHTML, whoLine } from './browse.js';
import { ICON } from './icons.js';
import { latestLine, linesHTML, statusLines, withdrawnCopy } from './sent.js';

const BACK = '<div class="js-backrow js-backrow--office"><button type="button" class="js-back" id="js-applied-back" data-act="home">'
  + ICON.back + '<span>Browse roles</span></button></div>';
const TITLE = BACK + '<h1 class="js-office__title" id="js-applied-heading" tabindex="-1">Roles you applied for</h1>';
const BROWSE = '<div class="js-office__go"><button type="button" class="pill js-pill" id="js-applied-browse" data-act="home">Browse roles</button></div>';

const appliedOn = (application) => 'Applied ' + dateShort(localDay(application.appliedAtUtc));

function rowFor(application) {
  const listed = application.listed ? job(application.job.slug) : null;
  if (listed) return rowHTML(listed, { status: latestLine(application) });
  const state = statusLines(application);
  const gone = fromWire(application.job);
  const current = S.open && S.selectedId === gone.id;
  return '<button type="button" class="js-row js-row--gone' + (current ? ' is-current' : '') + '" data-act="row" data-role="' + esc(gone.id) + '"'
    + (current ? ' aria-current="true"' : '') + '><span class="js-row__title">' + esc(gone.title) + '</span>'
    + '<span class="js-row__pay is-none">' + esc(appliedOn(application)) + '</span>'
    + '<span class="js-row__meta">' + esc(whoLine(gone).replace(/\.$/, '')) + '. No longer listed.</span>'
    + '<span class="js-row__under">' + linesHTML(state, 'js-row__line') + '</span></button>';
}

/** The application for a role that has left the board, or null; once withdrawn here, its copy, for the line that says so. */
export function gone(slug) {
  return account.applications.find((application) => application.job.slug === slug && !(application.listed && job(slug)))
    ?? (job(slug) ? null : withdrawnCopy(slug));
}

/** The roles a row can open, newest application first. */
export function openable() {
  return account.applications.filter((application) => application.listed && job(application.job.slug))
    .map((application) => application.job.slug);
}

const LOADING = '<div class="js-empty" role="status"><p class="js-empty__say">Loading your applications</p></div>';

/** `restoring`: the session is still being read, so the list is on its way, as it is while the account loads. */
export function appliedLeft(signedIn, restoring) {
  if (!signedIn) {
    return { head: TITLE, list: restoring ? LOADING : '' };
  }
  if (account.status === 'failed') {
    return {
      head: TITLE,
      list: '<div class="js-empty" role="alert"><p class="js-empty__say">Couldn’t load your applications.</p>'
        + '<button type="button" class="pill js-pill" data-act="account-reload">Try again</button></div>',
    };
  }
  if (account.status !== 'ready') {
    return { head: TITLE, list: LOADING };
  }
  if (!account.applications.length) {
    return {
      head: TITLE,
      list: '<div class="js-prose"><p>Roles you apply for appear here with the date you applied.</p></div>' + BROWSE,
    };
  }
  return {
    head: TITLE,
    list: '<ul class="js-list">' + account.applications.map((application) => '<li class="js-item">' + rowFor(application) + '</li>').join('') + '</ul>',
  };
}
