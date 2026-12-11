// The account, reached from the header: the menu under the account button,
// the sign-in panel shown over the screen from "Sign in", and deleting the
// account behind a dialog. The header's markup is ui/header.js.

import * as session from '@steeple-data/session.js';

import { account } from '../data/account.js';
import * as jobsApi from '../data/jobsApi.js';
import { trouble } from '../data/trouble.js';
import { esc } from '../data/vocab.js';
import { S } from '../state.js';
import { accountButtonId, signInLinkId, standing } from './header.js';
import { ICON } from './icons.js';
import * as apply from './apply.js';
import * as post from './post.js';
import * as sent from './sent.js';
import * as signIn from './signIn.js';

const focus = (id) => { document.getElementById(id)?.focus({ preventScroll: true }); };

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
      + (d.status === 'failed' ? '<p class="js-q__error" role="alert">' + esc(d.said) + '</p>' : '')
      + '<div class="js-dialog__acts"><button type="button" class="pill pill--primary" id="js-delete-confirm" data-act="account-delete-confirm"'
      + (busy ? ' disabled' : '') + '>' + (busy ? 'Deleting' : 'Delete account') + '</button>'
      + '<button type="button" class="js-textbtn" id="js-delete-cancel" data-act="dialog-close"' + (busy ? ' disabled' : '') + '>Keep account</button></div>'),
  };
}

const popTitle = () => (signIn.state() === 'agree' ? 'Agree to the terms' : 'Sign in');

/** The sign-in panel under the header, over whatever screen is showing. */
export function signInLayer() {
  if (!S.signInOpen) return null;
  return {
    key: 'signin-pop',
    html: '<div class="js-scrim js-scrim--light" data-act="signin-close"></div>'
      + '<div class="js-signpop" id="js-signpop" role="dialog" aria-modal="true" aria-labelledby="js-signpop-title" tabindex="-1">'
      + '<div class="js-signpop__head"><h2 class="js-signpop__title" id="js-signpop-title">' + popTitle() + '</h2>'
      + '<button type="button" class="js-iconbtn" id="js-signpop-close" data-act="signin-close" aria-label="Close">' + ICON.x + '</button></div>'
      + '<div id="js-signpop-slot"></div></div>',
    sync(el) {
      const title = el.querySelector('#js-signpop-title');
      if (title && title.textContent !== popTitle()) title.textContent = popTitle();
    },
  };
}

const items = () => [...document.querySelectorAll('#js-acct-menu .js-acct__item')];

function moveIn(key) {
  const all = items();
  if (!all.length) return;
  const at = all.indexOf(document.activeElement);
  const next = key === 'Home' ? 0 : key === 'End' ? all.length - 1
    : key === 'ArrowDown' ? (at + 1) % all.length : (at - 1 + all.length) % all.length;
  all[next].focus();
}

export function install(page) {
  const closeMenu = () => {
    if (!S.accountOpen) return false;
    S.accountOpen = false;
    S.accountAsk = null;
    page.render();
    return true;
  };
  const openMenu = (last) => {
    S.accountOpen = true;
    S.accountAsk = null;
    page.render();
    const all = items();
    all[last ? all.length - 1 : 0]?.focus();
  };

  // Chosen here, signing out leaves none of the person's roles in this tab (design §14a).
  const signOut = async () => {
    closeMenu();
    post.discard();
    await session.signOut();
    focus(signInLinkId());
  };

  return {
    actions: {
      'account-menu': () => {
        if (S.accountOpen) {
          closeMenu();
          focus(accountButtonId());
        } else {
          page.closeTransient();
          openMenu(false);
        }
      },
      'signin-open': () => {
        page.closeTransient();
        S.signInOpen = true;
        page.render();
        focus('js-signpop');
      },
      'signin-close': () => {
        if (!S.signInOpen) return;
        S.signInOpen = false;
        page.render();
        focus(standing() === 'in' ? accountButtonId() : signInLinkId());
      },
      'sign-out': () => {
        const losing = post.unsaved() || (apply.unsaved() ? 'apply' : sent.unsaved() ? 'change' : null);
        if (!losing) { void signOut(); return; }
        S.accountAsk = losing;
        page.render();
        focus('js-acct-signout-no');
      },
      'sign-out-yes': () => { void signOut(); },
      'sign-out-no': () => {
        S.accountAsk = null;
        page.render();
        focus('js-acct-signout');
      },
      'account-delete': () => {
        S.accountOpen = false;
        S.dialog = { status: 'ask' };
        page.render();
        focus('js-delete-cancel');
      },
      // "Your account is deleted" closes only by its own button (design §17.24, E7).
      'dialog-close': () => {
        if (S.dialog?.status === 'done') focus('js-delete-done');
        if (!S.dialog || S.dialog.status === 'busy' || S.dialog.status === 'done') return;
        S.dialog = null;
        page.render();
        focus(accountButtonId());
      },
      'account-delete-confirm': async () => {
        if (S.dialog.status === 'busy') return;
        S.dialog = { status: 'busy' };
        page.render();
        try {
          await jobsApi.deleteAccount();
          S.dialog = { status: 'done' };
          // The API has ended every session; this clears what the page holds.
          post.discard();
          await session.signOut();
          page.reloadBoard();
          focus('js-delete-done');
        } catch (error) {
          S.dialog = { status: 'failed', said: trouble(error, 'Your account could not be deleted. Try again in a moment.') };
          page.render();
          focus('js-delete-confirm');
        }
      },
    },

    /** The menu's keys, and Escape for the menu and the sign-in panel. True when the key was taken. */
    keydown(event) {
      const inMenu = event.target.closest?.('#js-acct-menu');
      const onButton = event.target.id === accountButtonId();
      if (event.key === 'Escape') {
        if (S.accountOpen) {
          closeMenu();
          focus(accountButtonId());
          return true;
        }
        if (S.signInOpen) {
          S.signInOpen = false;
          page.render();
          focus(standing() === 'in' ? accountButtonId() : signInLinkId());
          return true;
        }
        return false;
      }
      if (onButton && !S.accountOpen && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        page.closeTransient();
        openMenu(event.key === 'ArrowUp');
        return true;
      }
      if (!inMenu && !(onButton && S.accountOpen)) return false;
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        moveIn(event.key);
        return true;
      }
      if (event.key === 'Tab' && inMenu) {
        // Focus goes back to the button first, so Tab carries on from there.
        closeMenu();
        focus(accountButtonId());
        return true;
      }
      return false;
    },

    /** A press anywhere else closes the menu. */
    pressed(target) {
      if (!S.accountOpen || target.closest('.js-acct')) return;
      const inside = !!document.activeElement?.closest('#js-acct-menu');
      closeMenu();
      if (inside || document.activeElement === document.body) focus(accountButtonId());
    },

    /** Signing in from the header's panel closes it; the person stays where they were. */
    signInChanged(standing) {
      if (standing !== 'in' || !S.signInOpen) return;
      S.signInOpen = false;
      page.render();
      focus(accountButtonId());
    },
  };
}
