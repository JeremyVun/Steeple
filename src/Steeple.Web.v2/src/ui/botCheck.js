// The bot check for signing in and sending a request. A build with no site key
// has no widget and sends no answer, which an API with the check off accepts.
//
// Turnstile forgets a widget whose frame has been out of the document for about
// a second, and a frame that is moved reloads, so a widget is made for each
// place it is shown in and removed as soon as that place is left.

import * as turnstile from '../data/turnstile.js';

/** How long a widget may take to answer by itself before it is taken to be waiting on the person. */
const PATIENCE_MS = 8000;

/** A site key in Cloudflare's invisible mode draws nothing; once one has answered that way, no widget is given room. */
let quiet = false;

/**
 * One widget, standing in at most one place at a time.
 *
 * `take()` answers `{ token, problem }`: the token to send with one request, or
 * a problem that means nothing should be sent — `unanswered` while the widget
 * waits for the person to complete it, `failed` when Cloudflare's check could
 * not run. An unconfigured build answers `{ token: null, problem: null }`.
 */
export function createBotCheck() {
  let host = null;
  let guard = null;
  let watch = null;
  let failed = false;
  let resetting = false;
  let since = 0;

  function drop(slot = null) {
    if (!host || (slot && host.parentNode !== slot)) return;
    const old = host;
    const rendered = guard.ready;
    watch.disconnect();
    host = null;
    guard = null;
    old.remove();
    void rendered.then((made) => { if (made) globalThis.turnstile?.remove?.(old); });
  }

  function grab() {
    const token = guard?.token() ?? null;
    if (token) {
      resetting = true;
      guard.reset();
      resetting = false;
      since = Date.now();
    }
    return token;
  }

  const answer = (token) => ({ token, problem: token ? null : failed ? 'failed' : 'unanswered' });

  return {
    /** Show the widget in `slot`, a new one unless it is already standing there. */
    place(slot) {
      if (!turnstile.configured() || !slot || (host?.isConnected && host.parentNode === slot)) return;
      drop();
      failed = false;
      since = Date.now();
      host = document.createElement('div');
      host.className = quiet ? 'botcheck is-quiet' : 'botcheck';
      slot.replaceChildren(host);
      const mine = host;
      guard = turnstile.mount(host, {
        onToken: (token) => {
          // Turnstile answers null when its check could not run or its answer expired.
          if (!resetting) failed = !token;
          if (!token && !resetting) since = Date.now();
          if (token && mine.checkVisibility() && mine.firstElementChild?.offsetHeight === 0) {
            quiet = true;
            mine.classList.add('is-quiet');
          }
        },
      });
      watch = new MutationObserver(() => { if (!host?.isConnected) drop(); });
      watch.observe(document.body, { childList: true, subtree: true });
    },
    /** Remove the widget, or only the one in `slot` when given. */
    drop,
    /** @returns {Promise<{token:string|null, problem:null|'unanswered'|'failed'}>} */
    take() {
      if (!turnstile.configured()) return Promise.resolve({ token: null, problem: null });
      const now = grab();
      if (now || !guard || failed || Date.now() > since + PATIENCE_MS) return Promise.resolve(answer(now));
      return new Promise((resolve) => {
        const poll = window.setInterval(() => {
          const token = grab();
          if (token || !guard || failed || Date.now() > since + PATIENCE_MS) {
            window.clearInterval(poll);
            resolve(answer(token));
          }
        }, 100);
      });
    },
  };
}
