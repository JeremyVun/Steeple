// Whether this browser was signed in when it was last here: a bare flag, never
// who and never a token (docs/contracts/identity.md). A reload uses it to hold
// Apply in place while the session is restored, instead of offering Apply to
// someone who may already have applied.

import * as session from '@steeple-data/session.js';

const KEY = 'steeple-jobs-signed-in';
/* Past this a restore is taken to have failed and Apply is offered. app.css's js-printed-hold waits as long. */
const PATIENCE = 8000;

let hinted = read();
let late = false;
const watchers = new Set();

function read() {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

function tell() {
  for (const watch of watchers) watch();
}

function keep(on) {
  if (hinted === on) return;
  hinted = on;
  try {
    if (on) window.localStorage.setItem(KEY, '1');
    else window.localStorage.removeItem(KEY);
  } catch { /* storage refused: Apply is offered at once, as for anyone */ }
  tell();
}

session.onSessionChange((held) => keep(!!held));
session.fetchCurrentUser().catch(() => null).then((user) => { if (!user) keep(false); });
if (hinted) {
  window.setTimeout(() => {
    late = true;
    tell();
  }, PATIENCE);
}

/** Someone may be signed in here and the page has not yet heard. */
export const mayBeSignedIn = () => hinted && !late;

/** Called whenever `mayBeSignedIn()` may have changed. */
export function onChange(watch) {
  watchers.add(watch);
  return () => watchers.delete(watch);
}
