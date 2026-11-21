// "Roles you applied for": each role with the day the application was sent.
// A row opens the role; a role that has left the board is shown from the
// application's own copy of it and opens nothing.

import { account } from '../data/account.js';
import { fromWire } from '../data/board.js';
import { dateShort, esc, localDay } from '../data/vocab.js';
import { job } from '../state.js';
import { accountHTML } from './accountPanel.js';
import { rowHTML, whoLine } from './browse.js';

const TITLE = '<h1 class="js-office__title">Roles you applied for</h1>';
const BROWSE = '<div class="js-office__go"><button type="button" class="pill js-pill" id="js-applied-browse" data-act="home">Browse roles</button></div>';

const appliedOn = (application) => 'Applied ' + dateShort(localDay(application.appliedAtUtc));

function rowFor(application) {
  const listed = application.listed ? job(application.job.slug) : null;
  if (listed) return rowHTML(listed, { right: appliedOn(application) });
  const gone = fromWire(application.job);
  return '<div class="js-row js-row--static"><span class="js-row__title">' + esc(gone.title) + '</span>'
    + '<span class="js-row__pay is-none">' + esc(appliedOn(application)) + '</span>'
    + '<span class="js-row__meta">' + esc(whoLine(gone).replace(/\.$/, '')) + '. No longer listed.</span></div>';
}

/** The roles a row can open, newest application first. */
export function openable() {
  return account.applications.filter((application) => application.listed && job(application.job.slug))
    .map((application) => application.job.slug);
}

export function appliedLeft(signedIn) {
  if (!signedIn) {
    return { head: TITLE, list: '<div class="js-prose"><p>Each role you apply for on Steeple is listed here, with the day you sent it.</p></div>' };
  }
  if (account.status === 'failed') {
    return {
      head: TITLE,
      list: '<div class="js-empty" role="alert"><p class="js-empty__say">Your applications could not be loaded.</p>'
        + '<button type="button" class="pill js-pill" data-act="account-reload">Try again</button></div>' + accountHTML(),
    };
  }
  if (account.status !== 'ready') {
    return { head: TITLE, list: '<div class="js-empty" role="status"><p class="js-empty__say">Loading your applications</p></div>' };
  }
  if (!account.applications.length) {
    return {
      head: TITLE,
      list: '<div class="js-prose"><p>You have not applied for a role yet. When you do, it is listed here with the day you sent it.</p></div>'
        + BROWSE + accountHTML(),
    };
  }
  return {
    head: TITLE,
    list: '<ul class="js-list">' + account.applications.map((application) => '<li class="js-item">' + rowFor(application) + '</li>').join('') + '</ul>'
      + '<div class="js-prose js-prose--after"><p>Each employer has your note and résumé, and writes to the email address you gave'
      + ' if they want to talk. Steeple does not show them anything else about you.</p></div>'
      + BROWSE + accountHTML(),
  };
}
