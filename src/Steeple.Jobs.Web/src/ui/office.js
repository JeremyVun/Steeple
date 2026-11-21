// The screens that need an account: applying, the roles you applied for,
// posting, and the roles you posted. Each has its own module; this is where
// the page asks which one is showing and what it puts in each column.
//
// A column may name itself with `key`. One whose key has not changed is left
// standing, so the sign-in panel or the bot check inside it is not rebuilt,
// and `sync` writes in what did change.

import { account } from '../data/account.js';
import { S } from '../state.js';
import { appliedLeft } from './applied.js';
import { applySheet, step as applyStep } from './apply.js';
import { phonePane, postLeft, postSheet, step as postStep } from './post.js';
import { postedLeft, postedSheet } from './posted.js';
import * as signIn from './signIn.js';

const SIGN_IN_LEAD = {
  applied: 'Sign in the way you did when you applied.',
  posted: 'Sign in the way you did when you posted. Applications are kept there.',
};

/** The two lists that belong to an account. */
export const needsAccount = (screen) => screen === 'applied' || screen === 'posted';

/** `data-step`, which the phone layout keys on (styles/app.css). */
export function officeStep() {
  if (S.screen === 'post') return postStep();
  if (S.screen === 'apply') return applyStep();
  if (needsAccount(S.screen)) return signIn.ready() ? 'list' : 'signin';
  return '';
}

/** Which column a phone shows: 'left', 'right', or 'both' one above the other. */
export function officePane(hasSheet) {
  if (S.screen === 'post') return phonePane();
  if (!needsAccount(S.screen)) return hasSheet ? 'right' : 'left';
  if (!signIn.ready()) return 'both';
  if (S.screen === 'applied') return hasSheet ? 'right' : 'left';
  return account.status === 'ready' && account.jobs.length ? (S.postedJobId ? 'right' : 'left') : 'both';
}

/** @returns {{head:string, list:string, key?:string, sync?:(el:HTMLElement)=>void}} */
export function officeLeft() {
  if (S.screen === 'post') return postLeft();
  return S.screen === 'posted' ? postedLeft(signIn.ready()) : appliedLeft(signIn.ready());
}

/**
 * The right pane, or null when the screen has none of its own (the list of
 * roles applied for shows the map, or the role that is open).
 * @returns {{key:string|null, html:string, sync?:(el:HTMLElement)=>void}|null}
 */
export function officeSheet() {
  if (S.screen === 'apply') return applySheet();
  if (S.screen === 'post') return postSheet();
  const standing = signIn.state();
  if (standing === 'unknown' || standing === 'checking') return { key: 'wait:' + S.screen, html: '' };
  if (standing === 'agree') {
    return {
      key: 'agree:' + S.screen,
      html: '<div class="js-page js-page--top"><h2 class="js-h1">Agree to the terms</h2><div id="js-signin-slot"></div></div>',
    };
  }
  if (standing === 'out') {
    return {
      key: 'signin:' + S.screen,
      html: '<div class="js-page js-page--top"><h2 class="js-h1">Sign in to see them</h2>'
        + '<p class="js-lead">' + SIGN_IN_LEAD[S.screen] + '</p><div id="js-signin-slot"></div></div>',
    };
  }
  return S.screen === 'posted' ? postedSheet() : null;
}
