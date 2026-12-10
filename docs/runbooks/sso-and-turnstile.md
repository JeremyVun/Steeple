# Production SSO and Turnstile

The Google, Apple, and Turnstile code paths are shipped. Production startup requires Apple and
an explicit mode for both SSO providers and Turnstile; the web image refuses to build without
Apple's Services ID and redirect URI. Use `.env.example` as the deployment input inventory.

## Configure providers

For Google, create a web OAuth client for the production origin. Set
`GOOGLE_SSO_MODE=enabled` and `GOOGLE_CLIENT_ID`; otherwise set the mode to `disabled` and leave
the ID empty.

For Apple, Jeremy must complete these external steps before deployment:

1. Create the Sign in with Apple Services ID.
2. Register the exact production domain and HTTPS return URL in Apple Developer.
3. Set `APPLE_SERVICES_ID` and `APPLE_REDIRECT_URI`. Compose sends the Services ID to the API's
   accepted audiences and bakes both values into the web bundle.
4. Rebuild and redeploy both API and web images.

The code-side smoke is `npm run smoke:providers --prefix src/Steeple.Web.v2`; it builds a
production graph and asserts that Google and Apple controls both render when configured.

## Choose Turnstile mode

Pre-release may set `TURNSTILE_MODE=disabled` with both key values empty. General release must
set `TURNSTILE_MODE=enabled`, `TURNSTILE_SECRET_KEY`, and `TURNSTILE_SITE_KEY`. The API fails
closed when enabled verification cannot complete; the web image rejects enabled-without-site-key
and disabled-with-site-key combinations. Compose and Bake expose the site key to the web build as
a BuildKit secret, not an image argument or environment layer. The key is still public in the
browser bundle by design. If only the site key changes, rebuild the web image without cache because
BuildKit does not invalidate a build step when secret contents change.

## Turnstile on the job board: what has been proven locally

Phase 19g ran the job board with Turnstile enabled at both ends on Cloudflare's test keys,
through the production image (nginx, its content policy, the production bundle) and the dev
server, at 1440 × 900 and 390 × 844 (`src/Steeple.Jobs.Web/tools/botcheck-test.mjs`, how to
repeat it in that folder's `tools/HARNESS.md`, The bot check). Every page that loads the
widget did so with no content-policy violation and no console error; sign-in, import, publish
and apply each carried a widget token that the API verified with Cloudflare (a request with no
token is refused `403 turnstile_failed`); under the failing and spent-token secrets and the
blocking site key each said "Couldn’t confirm you’re a person. Wait a moment and try again.",
kept everything typed and chosen, and went through on the next try once the check passed, with
a token the widget gave after the refused attempt.

The run found and fixed three faults that only show with a site key: the sign-in panel's
widget never answered (it was made while the panel was off the page, and Turnstile forgets
such a widget), "Fill in" sent no token (the step's redraw replaced the widget first), and
every widget pushed the button under it down by about 85 px when it arrived.

The site expects a widget that draws itself: choose **Managed** (or Non-interactive) for the
site key's widget mode. The page holds the widget's 65 px from the start so nothing moves. An
Invisible-mode key works, but the first form on each page load closes that room once it has
answered, moving the button up.

## Turnstile on the venue site: what has been proven locally

On 2026-12-10 the venue site ran with Turnstile enabled at both ends on the same test keys,
through the dev server serving the production nginx content policy, at 1440 × 900 and 390 × 844
(`src/Steeple.Web.v2/tools/botcheck-test.mjs`, how to repeat it in that folder's
`tools/HARNESS.md`, The bot check): 308 checks across sign-in from the shelf, sign-in on the
way to a request, and requests sent signed in. Each send carried a token its widget gave after
the previous send; the failing and spent-token secrets and the blocking key said "Steeple could
not confirm you are a person. Wait a moment and try again." and kept everything typed; under
the always-challenge key a signed-in guest saw the challenge in the request form directly above
the send, nothing was sent until it was ticked, and the send then went through. One widget
stands at a time, the send never moves when it arrives, and Tab runs through it to the send.

That work fixed three faults: every request after the first resent a token already spent (and
the first after signing in on the way sent none); a refused sign-in emptied the email and name
typed; and a signed-in guest had no visible widget, so anyone Cloudflare chose to challenge
could never send a request.

The Managed-mode advice above holds here too: with an Invisible-mode key the first widget on
each page load closes its room once it has answered.

## Checks only the owner can make in production

The test keys accept any hostname and every token; the real ones do not. After deploying with
`TURNSTILE_MODE=enabled`:

1. In the Cloudflare dashboard, the widget's hostnames include the job board's and the venue
   site's production domains, and its mode is Managed.
2. Signed out on the job board, open a role and press Apply: the widget in the sign-in panel
   shows a tick within a few seconds, on a phone and a computer. Press "Back to the role",
   then Apply again: it shows a tick again.
3. Sign in with Google or Apple, apply to a role with a note and a résumé, post a role
   (try "Fill in this form from a link" with a real listing) and publish it. None may say
   "Couldn’t confirm you’re a person". The API's log shows one `siteverify` call per request
   and no "Turnstile siteverify call failed" warning.
4. In the browser console on those pages: no content-policy violation naming
   `challenges.cloudflare.com`.
5. A wrong `TURNSTILE_SECRET_KEY` refuses every sign-in, application, import and publish
   with that sentence. If step 3 fails that way, check the secret before anything else.
6. On the venue site, signed out: open the sign-in panel from the shelf and sign in with Google
   or Apple; the widget under the panel shows a tick first. Then, still signed in, send two
   booking requests one after the other: the widget above "Send request" ticks before each and
   neither says "Steeple could not confirm you are a person". The API's log shows one
   `siteverify` call per sign-in and per request.
7. On the venue site with a phone: open a room, start a request while signed out and sign in on
   the way; only one widget shows at a time, and the request is sent after signing in.

## Real Apple acceptance test

This remains an owner-run test because it requires the Apple Developer account and a real Apple
identity. After deployment, verify the first sign-in's once-only name, a private-relay email,
the agreement gate, refresh after reload, sign-out, and repeat sign-in. The repeat must succeed
without relying on Apple returning the name again.
