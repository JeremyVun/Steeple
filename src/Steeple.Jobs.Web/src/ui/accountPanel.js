// The account: who is signed in, signing out, and deleting the account. It
// sits at the foot of the two lists that belong to an account, so the header
// keeps the same three items on every screen.

import * as session from '@steeple-data/session.js';

import { account } from '../data/account.js';
import * as jobsApi from '../data/jobsApi.js';
import { esc } from '../data/vocab.js';
import { S } from '../state.js';

export function accountHTML() {
  const user = session.currentUser();
  if (!user) return '';
  return '<div class="js-account" id="js-account"><p class="js-account__who">Signed in as ' + esc(user.displayName) + '</p>'
    + '<div class="js-account__acts"><button type="button" class="js-textbtn" id="js-sign-out" data-act="sign-out">Sign out</button>'
    + '<button type="button" class="js-textbtn" id="js-delete-account" data-act="account-delete">Delete account</button></div></div>';
}

/** @returns {{key:string, html:string}|null} */
export function dialogLayer() {
  const d = S.dialog;
  if (!d) return null;
  const frame = (title, body) => '<div class="js-scrim" data-act="dialog-close"></div>'
    + '<div class="js-dialog" id="js-dialog" role="dialog" aria-modal="true" aria-labelledby="js-dialog-title">'
    + '<h2 class="js-dialog__title" id="js-dialog-title">' + title + '</h2>' + body + '</div>';
  if (d.status === 'done') {
    return {
      key: 'dialog:done',
      html: frame('Your account is deleted', '<p class="js-dialog__say">You are signed out.</p>'
        + '<div class="js-dialog__acts"><button type="button" class="pill js-pill" id="js-delete-done" data-act="home">Browse roles</button></div>'),
    };
  }
  const busy = d.status === 'busy';
  const posted = account.jobs.length > 0;
  return {
    key: 'dialog:' + d.status,
    html: frame('Delete your account?', '<p class="js-dialog__say">Deleting your account removes:</p>'
      + '<ul class="js-points"><li>the applications you sent, with their résumés</li>'
      + '<li>the roles you posted' + (posted ? ', which come off the board' : '') + '</li>'
      + '<li>the applications sent to those roles, with their résumés</li></ul>'
      + '<p class="js-dialog__say">This cannot be undone.</p>'
      + (d.status === 'failed' ? '<p class="js-q__error" role="alert">Your account could not be deleted. Try again in a moment.</p>' : '')
      + '<div class="js-dialog__acts"><button type="button" class="pill pill--primary" id="js-delete-confirm" data-act="account-delete-confirm"'
      + (busy ? ' disabled' : '') + '>' + (busy ? 'Deleting' : 'Delete account') + '</button>'
      + '<button type="button" class="js-textbtn" id="js-delete-cancel" data-act="dialog-close"' + (busy ? ' disabled' : '') + '>Keep account</button></div>'),
  };
}

export function install(page) {
  const focus = (id) => { document.getElementById(id)?.focus({ preventScroll: true }); };
  return {
    actions: {
      'account-delete': () => {
        S.dialog = { status: 'ask' };
        page.render();
        focus('js-delete-cancel');
      },
      'dialog-close': () => {
        if (!S.dialog || S.dialog.status === 'busy') return;
        const done = S.dialog.status === 'done';
        S.dialog = null;
        page.render();
        if (!done) focus('js-delete-account');
      },
      'account-delete-confirm': async () => {
        if (S.dialog.status === 'busy') return;
        S.dialog = { status: 'busy' };
        page.render();
        try {
          await jobsApi.deleteAccount();
          S.dialog = { status: 'done' };
          // The API has ended every session; this clears what the page holds.
          await session.signOut();
          page.reloadBoard();
          focus('js-delete-done');
        } catch {
          S.dialog = { status: 'failed' };
          page.render();
          focus('js-delete-confirm');
        }
      },
    },
  };
}
