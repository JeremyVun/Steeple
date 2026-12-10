// The sign-in panel: Google, Apple, the bot check and the line saying that
// continuing accepts the terms, over the shared session. One panel for the
// whole site, shown only where an account is needed. It is a node that is
// built once and moved into place, because the Google button and the bot
// check are frames that reload when their markup is rebuilt.
//
// Which providers appear is decided by the build: a provider with no client id
// is not offered (data/providers.js). The email form is for development only
// and is not in a production bundle.

import { DOCUMENTS, accept as acceptAgreements, outstanding } from '@steeple-data/agreements.js';
import {
  SignInCancelled, appleConfigured, googleConfigured, mountGoogleButton, signInWithApple,
} from '@steeple-data/providers.js';
import * as session from '@steeple-data/session.js';
import * as turnstile from '@steeple-data/turnstile.js';

import { esc } from '../data/vocab.js';
import * as botCheck from './botCheck.js';
import { ICON } from './icons.js';

const DEV = import.meta.env.DEV === true;
if (DEV) void import('../styles/devsign.css');

let element = null;
let body = null;
const check = botCheck.widget();
let googleHost = null;
let googleMounted = false;
let busy = false;
let problem = '';
/** What this person has not accepted yet; null until the API has been asked. */
let owed = null;
let asked = false;
/** A sign-in started under the terms line: what it owes is accepted for it. */
let consenting = false;
let restored = false;
let told = null;
const watchers = new Set();

// The restore that session.js starts as it loads; asked for here in the same
// turn, so this is that request and not a second one.
session.fetchCurrentUser().catch(() => null).then(() => {
  restored = true;
  tell();
});

/**
 * Where this visitor stands: 'unknown' until the session has been looked for,
 * 'out', 'checking' while the API is asked what a signed-in person still has
 * to accept, 'agree' when there is something, 'in' when there is nothing.
 */
export function state() {
  if (!session.isSignedIn()) return restored ? 'out' : 'unknown';
  if (owed === null) return 'checking';
  return owed.length ? 'agree' : 'in';
}

function tell() {
  const now = state();
  if (now === told) return;
  told = now;
  for (const watch of watchers) watch(now);
}

async function readAgreements() {
  if (!session.isSignedIn()) {
    owed = null;
    return;
  }
  const due = await outstanding();
  const agreed = consenting && due.length > 0 && (await acceptAgreements(due)).ok;
  consenting = false;
  owed = agreed ? [] : due;
  draw();
}

async function arrive(work, signingIn = false) {
  if (busy) return;
  busy = true;
  problem = '';
  consenting = signingIn;
  draw();
  try {
    await work();
  } catch (error) {
    consenting = false;
    // Closing the provider's own window is not a failure and gets no sentence.
    if (!(error instanceof SignInCancelled)) {
      problem = error?.timedOut ? 'Steeple took too long to respond. Try again in a moment.'
        : error?.status === 0 ? 'Couldn’t reach Steeple. Check your connection and try again.'
          : error?.status === 409 ? 'This email already has an account with another sign-in option. Use the one you used before.'
            : error?.code === 'turnstile_failed' ? 'Couldn’t confirm you’re a person. Wait a moment and try again.'
              : 'Sign-in didn’t go through. Try again.';
    }
  } finally {
    busy = false;
    draw();
  }
}

function withProvider(credential) {
  return arrive(async () => session.signInWithProvider({ ...credential, turnstileToken: await check.take() }), true);
}

function devForm() {
  if (!DEV) return '';
  return '<form class="js-devsign" id="js-devsign" novalidate>'
    + '<p class="js-devsign__title">Development sign-in</p>'
    + '<label class="js-label js-label--tight" for="js-devsign-email">Email address</label>'
    + '<input class="js-input" id="js-devsign-email" type="email" autocomplete="off" placeholder="you@example.org">'
    + '<label class="js-label js-label--tight" for="js-devsign-name">Name</label>'
    + '<input class="js-input" id="js-devsign-name" type="text" autocomplete="off">'
    + '<button type="submit" class="pill js-pill" id="js-devsign-go">Sign in</button></form>';
}

const link = (doc, words) => '<a href="' + esc(doc.href) + '" target="_blank" rel="noopener">' + esc(words ?? doc.label) + '</a>';

function agreementsHTML() {
  return '<p class="js-lead">Signed in as ' + esc(session.currentUser()?.displayName ?? '') + '.</p>'
    + '<p class="js-note">By continuing you agree to Steeple’s ' + owed.map((doc) => link(doc)).join(' and ') + '.</p>'
    + '<div class="js-page__row js-page__row--pair"><button type="button" class="pill pill--primary" id="js-agree" data-sign="agree">'
    + 'Agree and continue</button><button type="button" class="js-textbtn" id="js-agree-decline" data-sign="decline">'
    + 'Sign out</button></div>';
}

const SHORT = { tos: 'Terms', privacy: 'Privacy policy' };

const termsHTML = () => '<p class="js-signin__terms" id="js-signin-terms">By continuing you agree to Steeple’s '
  + DOCUMENTS.map((doc) => link(doc, SHORT[doc.docType])).join(' and ') + '.</p>';

function draw() {
  tell();
  if (!element) return;
  const user = session.currentUser();
  const owing = Boolean(user) && Boolean(owed?.length);
  const ways = googleConfigured() || appleConfigured();
  element.dataset.state = owing ? 'agree' : user ? 'in' : 'out';

  const providers = element.querySelector('.js-sso');
  providers.hidden = Boolean(user) || !ways;
  const slot = element.querySelector('.js-signin__check');
  slot.hidden = Boolean(user) || !turnstile.configured();
  if (!user && element.isConnected) check.place(slot);
  else check.drop();
  if (!user && googleConfigured() && !googleMounted) {
    googleMounted = true;
    mountGoogleButton(googleHost, {
      onCredential: withProvider,
      onError: () => {
        problem = 'Couldn’t start Google sign-in. Try again in a moment.';
        draw();
      },
    });
  }

  let html = '';
  if (owing) html = agreementsHTML();
  else if (!user) {
    html = (ways || DEV ? termsHTML() : '<p class="js-note">Sign-in isn’t available right now. Try again later.</p>') + devForm();
  }
  // The email form keeps what was typed while a sign-in is in flight.
  const typed = DEV ? [...body.querySelectorAll('input')].map((input) => input.value) : [];
  body.innerHTML = html + (problem ? '<p class="js-q__error" role="alert">' + esc(problem) + '</p>' : '');
  if (DEV && !user) body.querySelectorAll('input').forEach((input, i) => { input.value = typed[i] ?? ''; });
  for (const control of element.querySelectorAll('button, input')) control.disabled = busy;
}

function build() {
  element = document.createElement('div');
  element.className = 'js-signin';
  element.id = 'js-signin';
  element.innerHTML = '<div class="js-sso">'
    + (googleConfigured() ? '<div class="js-sso__google" id="js-sso-google"></div>' : '')
    + (appleConfigured() ? '<button type="button" class="js-sso__btn js-sso__btn--apple" id="js-sso-apple" data-sign="apple">'
      + ICON.apple + '<span>Continue with Apple</span></button>' : '')
    + '</div><div class="js-signin__check"></div><div class="js-signin__body"></div>';
  body = element.querySelector('.js-signin__body');
  googleHost = element.querySelector('.js-sso__google');

  element.addEventListener('click', (event) => {
    const act = event.target.closest('[data-sign]')?.getAttribute('data-sign');
    if (act === 'apple') {
      arrive(async () => session.signInWithProvider({ ...(await signInWithApple()), turnstileToken: await check.take() }), true);
    } else if (act === 'agree') {
      arrive(async () => {
        const answer = await acceptAgreements(owed ?? DOCUMENTS);
        if (answer.ok) owed = [];
        else problem = 'Couldn’t save your agreement. Try again in a moment.';
      });
    } else if (act === 'decline') {
      // An account that has not accepted the current terms does not stay signed in.
      session.signOut();
    }
  });

  if (DEV) {
    element.addEventListener('submit', (event) => {
      event.preventDefault();
      const email = element.querySelector('#js-devsign-email').value.trim();
      const name = element.querySelector('#js-devsign-name').value.trim();
      if (!email.includes('@')) {
        problem = 'Enter an email address.';
        draw();
        return;
      }
      arrive(async () => session.signIn({ email, displayName: name, turnstileToken: await check.take() }), true);
    });
  }

  session.onSessionChange((held) => {
    if (!held) {
      owed = null;
      asked = false;
    } else if (!asked) {
      asked = true;
      void readAgreements();
    }
    draw();
  });
  if (session.isSignedIn()) {
    asked = true;
    void readAgreements();
  }
  draw();
}

/**
 * Put the panel into `host`. It is the same node wherever it is shown.
 * @param {HTMLElement} host
 */
export function mount(host) {
  if (!element) build();
  if (element.parentNode !== host) {
    check.drop();
    host.replaceChildren(element);
  }
  problem = '';
  draw();
}

/** The API says this person owes an agreement the page thought was settled: ask again. */
export function recheck() {
  owed = null;
  tell();
  void readAgreements();
}

/** Signed in, and nothing left to agree to. */
export const ready = () => state() === 'in';

/** Called with the new state each time `state()` changes. */
export function onState(watch) {
  watchers.add(watch);
  return () => watchers.delete(watch);
}

/** Start asking the API what a restored session still owes, before any panel is shown. */
export function watchSession() {
  if (!element) build();
}
