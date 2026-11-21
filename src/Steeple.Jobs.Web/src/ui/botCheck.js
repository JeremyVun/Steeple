// The bot check for importing, publishing and applying: one widget for the
// page, put where the screen asks for it. A build with no site key has no
// widget and sends no answer, which an API with the check switched off
// accepts (docs/contracts/jobs.md).

import * as turnstile from '@steeple-data/turnstile.js';

let host = null;
let guard = null;

/** Put the widget into `slot`. The widget is a frame, so it is moved only when the screen is rebuilt. */
export function mount(slot) {
  if (!turnstile.configured()) return;
  if (!host) {
    host = document.createElement('div');
    host.className = 'js-botcheck';
    guard = turnstile.mount(host);
  }
  if (host.parentNode !== slot) slot.replaceChildren(host);
}

/** The answer to send with one request. An answer is spent by the request it travels with, so a new one is asked for. */
export function take() {
  if (!guard) return null;
  const token = guard.token();
  guard.reset();
  return token;
}

/** Whether a screen must show the widget before its request can be sent. */
export const shown = () => turnstile.configured();
