// The bot check for signing in, importing, publishing and applying. A build
// with no site key has no widget and sends no answer, which an API with the
// check switched off accepts (docs/contracts/jobs.md).
//
// Turnstile forgets a widget whose frame has been out of the document for
// about a second, and a frame that is moved reloads, so a widget is made for
// each place it is shown in and removed as soon as that place leaves the page.

import * as turnstile from '@steeple-data/turnstile.js';

/** How long a press waits for a widget that has not answered yet, such as one drawn a moment ago. */
const PATIENCE = 8000;

/** A site key in Cloudflare's invisible mode draws nothing; once one has answered that way, no widget is given room. */
let quiet = false;

/** A widget that lives in one place at a time. */
export function widget() {
  let host = null;
  let guard = null;
  let watch = null;
  let failed = false;
  let resetting = false;

  function drop() {
    if (!host) return;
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
    }
    return token;
  }

  return {
    /** Show the widget in `slot`, a new one unless it is already standing there. */
    place(slot) {
      if (!turnstile.configured() || (host?.isConnected && host.parentNode === slot)) return;
      drop();
      failed = false;
      host = document.createElement('div');
      host.className = quiet ? 'js-botcheck is-quiet' : 'js-botcheck';
      slot.replaceChildren(host);
      const mine = host;
      guard = turnstile.mount(host, {
        onToken: (token) => {
          // Turnstile answers null when its check could not run or its answer expired.
          if (!resetting) failed = !token;
          if (token && mine.firstElementChild?.offsetHeight === 0) {
            quiet = true;
            mine.classList.add('is-quiet');
          }
        },
      });
      watch = new MutationObserver(() => { if (!host?.isConnected) drop(); });
      watch.observe(document.body, { childList: true, subtree: true });
    },
    drop,
    /**
     * The answer to send with one request, which spends it, so a new one is asked
     * for. An answer already given is taken at once, so call this before a redraw
     * can replace the widget; otherwise it waits for whichever widget is shown.
     * @returns {Promise<string|null>}
     */
    take() {
      const now = grab();
      if (now || !guard || failed) return Promise.resolve(now);
      return new Promise((resolve) => {
        const until = Date.now() + PATIENCE;
        const poll = window.setInterval(() => {
          const token = grab();
          if (token || !guard || failed || Date.now() > until) {
            window.clearInterval(poll);
            resolve(token);
          }
        }, 100);
      });
    },
  };
}

const page = widget();

/** Put the page's widget into `slot`: the import, Review or the application form. */
export const mount = (slot) => page.place(slot);

export const take = () => page.take();

/** Whether a screen must show the widget before its request can be sent. */
export const shown = () => turnstile.configured();
