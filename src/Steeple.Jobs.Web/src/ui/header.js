// The header's items: "Sign in" or the account button, and "Post a role".
// They hold their places on every screen within each sign-in state. While the
// page does not yet know whether a session exists they are drawn but hidden,
// so a signed-in reload never shows the signed-out items first.

import * as session from '@steeple-data/session.js';

import { account } from '../data/account.js';
import { addressHTML, esc } from '../data/vocab.js';
import { S, isPhone } from '../state.js';
import { step as postStep } from './post.js';
import * as signIn from './signIn.js';

/** Which items the header shows: 'wait' until the answer is in, then 'out' or 'in'. A person who still owes an agreement is signed in. */
export function standing() {
  const now = signIn.state();
  if (now === 'in' || now === 'agree') return 'in';
  return now === 'out' ? 'out' : 'wait';
}

/** The account button drawn for the current layout. */
export const accountButtonId = () => (isPhone() ? 'js-top-account' : 'js-nav-account');
export const signInLinkId = () => (isPhone() ? 'js-top-signin' : 'js-nav-signin');

function initial(user) {
  const from = (user?.displayName || user?.email || '').trim();
  return from ? from[0].toLocaleUpperCase() : '';
}

/* Signing out discards a role or an application being written in this tab, so the menu asks before it does. */
const SIGN_OUT_ASKS = {
  new: 'You have a role you haven’t published. Sign out and discard it?',
  edit: 'You have changes you haven’t saved. Sign out and discard them?',
  apply: 'You have an application you haven’t sent. Sign out and discard it?',
  change: 'You have changes to an application you haven’t sent. Sign out and discard them?',
};

function menuHTML(user) {
  const item = (id, act, label) => '<button type="button" class="js-acct__item" id="js-acct-' + id + '" role="menuitem" tabindex="-1" data-act="'
    + act + '">' + label + '</button>';
  const who = '<div class="js-acct__who"><p class="js-acct__name">' + esc(user.displayName || '') + '</p>'
    + (user.email ? '<p class="js-acct__email">' + addressHTML(user.email) + '</p>' : '') + '</div>';
  const menu = '<div class="js-acct__items" role="menu" aria-labelledby="' + accountButtonId() + '"';
  if (S.accountAsk) {
    return '<div class="js-acct__menu" id="js-acct-menu">' + who
      + '<p class="js-acct__ask" id="js-acct-ask" role="alert">' + SIGN_OUT_ASKS[S.accountAsk] + '</p>'
      + menu + ' aria-describedby="js-acct-ask">'
      + item('signout-yes', 'sign-out-yes', 'Sign out') + item('signout-no', 'sign-out-no', 'Cancel') + '</div></div>';
  }
  const lists = (account.applications.length ? item('applied', 'applied', 'Roles you applied for') : '')
    + (account.jobs.length ? item('posted', 'posted', 'Roles you posted') : '');
  return '<div class="js-acct__menu" id="js-acct-menu">' + who + menu + '>'
    + (lists ? lists + '<div class="js-acct__rule" role="separator"></div>' : '')
    + item('signout', 'sign-out', 'Sign out') + '<div class="js-acct__rule" role="separator"></div>'
    + item('delete', 'account-delete', 'Delete account') + '</div></div>';
}

function accountHTML(prefix) {
  const now = standing();
  if (now === 'out') {
    // Every screen but the board is the sign-in panel itself for someone signed out; the link keeps its room.
    return '<button type="button" class="js-navlink js-acct__signin' + (S.screen === 'browse' ? '' : ' is-away') + '" id="' + prefix
      + '-signin" data-act="signin-open" aria-haspopup="dialog">Sign in</button>';
  }
  const user = session.currentUser();
  if (now !== 'in' || !user) return '';
  const drawn = (prefix === 'js-top') === isPhone();
  const open = drawn && S.accountOpen;
  const name = user.displayName ? 'Account, ' + user.displayName : 'Account';
  return '<div class="js-acct">'
    + '<button type="button" class="js-acct__btn' + (open ? ' is-open' : '') + '" id="' + prefix + '-account" data-act="account-menu"'
    + ' aria-haspopup="menu" aria-expanded="' + open + '"' + (open ? ' aria-controls="js-acct-menu"' : '') + ' aria-label="' + esc(name) + '">'
    + '<span class="js-acct__initial" aria-hidden="true">' + esc(initial(user)) + '</span></button>'
    + (open ? menuHTML(user) : '') + '</div>';
}

/** The header's items, under the ids `{prefix}-signin`, `{prefix}-post` and `{prefix}-account`. */
export function headerHTML(prefix) {
  const now = standing();
  // Posting already, the pill would only start again; it keeps its room so nothing else in the header moves.
  const post = '<button type="button" class="pill js-pill js-navpost' + (S.screen === 'post' && postStep() !== 'published' ? ' is-away' : '') + '" id="' + prefix
    + '-post" data-act="post"><span class="js-long">Post a role for free</span><span class="js-short">Post a role</span></button>';
  const items = now === 'out' ? accountHTML(prefix) + post : post + accountHTML(prefix);
  return '<div class="js-nav__items" data-standing="' + now + '">' + items + '</div>';
}
