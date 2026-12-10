// THE SESSION — who steeple thinks this tab is, and the proof it asks for.
//
// The rotating refresh token is an httpOnly cookie, the short-lived access
// token and profile live only in this module's memory, and no identity data is
// written to either browser storage. A reload proves the cookie by refreshing
// once, then asks GET /me who owns it.
//
// Tabs coordinate through an opaque BroadcastChannel event. The event says
// only that a session appeared or disappeared; a sibling that hears "in"
// obtains the profile from steeple for itself. Nothing profile-shaped crosses
// the channel.

import * as api from './api.js';

const LEGACY_KEY = 'steeple-village-session';
const CHANNEL = 'steeple-village-session';

/** Remove the profile/tombstone written before identity became memory-only. */
function purgeLegacyProfile() {
  for (const area of [globalThis.localStorage, globalThis.sessionStorage]) {
    try {
      area?.removeItem(LEGACY_KEY);
    } catch {
      // Storage can be disabled. There is then nothing durable to migrate.
    }
  }
}

purgeLegacyProfile();

/* A sign-out steeple never heard, kept as a bare flag (never who, never a token) so
   the cookie is revoked before any tab uses it again, even after a reload. */
const OWED_KEY = 'steeple-sign-out-owed';

function signOutOwed() {
  try {
    return globalThis.localStorage?.getItem(OWED_KEY) === '1';
  } catch {
    return false;
  }
}

function oweSignOut(on) {
  try {
    if (on) globalThis.localStorage?.setItem(OWED_KEY, '1');
    else globalThis.localStorage?.removeItem(OWED_KEY);
  } catch {
    // Storage can be disabled; revocation is then best-effort, as it was.
  }
}

const unheard = (error) => !error?.status || error.status >= 500 || error.status === 429;

/** @typedef {{id:string,displayName:string,email:string|null,createdAtUtc:string}} Person */

/** The person this document has fetched from steeple. Never persisted. */
let held = null;
/** The bearer for this document. Never persisted. */
let access = null;
/** Explicit sign-out suppresses cookie probing until a new sign-in event. */
let suppressed = false;
/** The cookie probe has already been refused; only a sign-in can change that. */
let cookieRefused = false;
/** Invalidates network answers that return after sign-out or an identity change. */
let generation = 0;
let refreshing = null;
let restoring = null;
let refreshBlocked = null;
let refreshRetryTimer = 0;
let cookieMutation = Promise.resolve();
let signingInGeneration = null;
const watchers = new Set();

const RETRY_AFTER_RATE_LIMIT_MS = 60_000;
const RETRY_AFTER_TRANSIENT_MS = 5_000;

export const REASON = {
  signedIn: 'signedIn',
  signedOut: 'signedOut',
  expired: 'expired',
  refreshed: 'refreshed',
};

const channel =
  typeof window !== 'undefined' && typeof window.BroadcastChannel === 'function'
    ? new window.BroadcastChannel(CHANNEL)
    : null;

function notify(reason) {
  for (const watch of watchers) watch(held, reason);
}

function broadcast(state, reason, cause = null) {
  try {
    channel?.postMessage({ type: 'session', state, reason, ...(cause ? { cause } : {}) });
  } catch {
    // Closing a document can close its channel before outstanding work settles.
  }
}

/**
 * Set-Cookie is applied before JavaScript can reject a stale response.
 * @template T
 * @param {() => Promise<T>} work
 * @returns {Promise<T>}
 */
function mutateCookie(work) {
  const pending = cookieMutation.then(() =>
    globalThis.navigator?.locks?.request
      ? globalThis.navigator.locks.request(`${CHANNEL}-cookie`, { mode: 'exclusive' }, work)
      : work()
  );
  cookieMutation = pending.then(() => {}, () => {});
  return pending;
}

function personFrom(me) {
  return {
    id: me.id,
    displayName: me.displayName,
    email: me.email,
    createdAtUtc: me.createdAtUtc,
  };
}

function hold(user, reason, { announce = true } = {}) {
  held = user ? { user } : null;
  if (!user) access = null;
  if (announce) notify(reason);
}

function clearRefreshRetry() {
  clearTimeout(refreshRetryTimer);
  refreshRetryTimer = 0;
  refreshBlocked = null;
}

function refreshCooldownError() {
  const blocked = refreshBlocked;
  const retryAfterMs = Math.max(0, (blocked?.until ?? Date.now()) - Date.now());
  return new api.ApiError('session refresh is waiting to retry', blocked?.error?.status ?? 0, blocked?.error?.problem, {
    retryAfterMs,
  });
}

function retryRefreshAfter(error, started) {
  const delay = Math.max(
    0,
    Number.isFinite(error?.retryAfterMs)
      ? error.retryAfterMs
      : error?.status === 429
        ? RETRY_AFTER_RATE_LIMIT_MS
        : RETRY_AFTER_TRANSIENT_MS
  );
  const until = Date.now() + delay;
  if (refreshBlocked?.until >= until) return;
  clearTimeout(refreshRetryTimer);
  refreshBlocked = { until, error };
  refreshRetryTimer = setTimeout(() => {
    refreshRetryTimer = 0;
    if (generation !== started || suppressed || cookieRefused) return;
    refreshBlocked = null;
    void fetchCurrentUser();
  }, delay);
}

function drop(reason, { announce = true } = {}) {
  generation += 1;
  suppressed = true;
  clearRefreshRetry();
  refreshing = null;
  restoring = null;
  hold(null, reason, { announce });
}

/** The person signed in in this document, or null while boot is unresolved. */
export function currentUser() {
  return held?.user ?? null;
}

/** Only a profile fetched from steeple earns signed-in UI. */
export const isSignedIn = () => Boolean(held);

/**
 * The memory-only bearer for analytics' optional attribution. All application
 * work uses withAccess() so it can refresh and retry.
 */
export const accessToken = () => (held ? access : null);

/** @param {(session: object|null, reason: string) => void} watch */
export function onSessionChange(watch) {
  watchers.add(watch);
  return () => watchers.delete(watch);
}

/**
 * Exchange a provider credential for steeple's cookie-backed web session.
 * @param {{provider:string,idToken:string,nonce?:string|null,displayName?:string|null,turnstileToken?:string|null}} credential
 * @returns {Promise<Person>}
 */
export async function signInWithProvider({
  provider,
  idToken,
  nonce = null,
  displayName = null,
  turnstileToken = null,
}) {
  const started = ++generation;
  signingInGeneration = started;
  clearRefreshRetry();
  refreshing = null;
  restoring = null;
  try {
    return await mutateCookie(async () => {
      if (started !== generation) throw new api.ApiError('session changed during sign-in', 401);
      let answer;
      try {
        answer = await api.createSession({
          provider,
          idToken,
          nonce,
          turnstileToken,
          displayName: displayName?.trim() || null,
          device: { platform: 'web', label: 'Steeple Village' },
          refreshTransport: 'cookie',
        });
      } catch (error) {
        await discardSignInCookie();
        throw error;
      }

      if (started !== generation) {
        // A rejected JavaScript result still installed its cookie. Revoke it before
        // another queued sign-in can fail and leave that account behind.
        await discardSignInCookie();
        throw new api.ApiError('session changed during sign-in', 401);
      }
      generation += 1;
      suppressed = false;
      cookieRefused = false;
      oweSignOut(false);
      clearRefreshRetry();
      refreshing = null;
      restoring = null;
      access = answer.accessToken;
      hold(answer.user, REASON.signedIn);
      broadcast('in', REASON.signedIn);
      return answer.user;
    });
  } finally {
    if (signingInGeneration === started) signingInGeneration = null;
  }
}

async function discardSignInCookie() {
  access = null;
  suppressed = true;
  hold(null, REASON.signedOut);
  broadcast('out', REASON.signedOut, 'rejectedSignIn');
  try { await api.deleteSession(); } catch { /* Revocation remains best-effort. */ }
}

/** Development-only dev-provider helper. */
export function signIn({ email, displayName = null, turnstileToken = null }) {
  const address = String(email ?? '').trim().toLowerCase();
  const name = String(displayName ?? '').trim();
  return signInWithProvider({
    provider: 'dev',
    idToken: name ? `${address}|${name}` : address,
    displayName: name || null,
    turnstileToken,
  });
}

/** Clear this tab first, tell siblings, then revoke the shared cookie. */
export async function signOut() {
  drop(REASON.signedOut);
  purgeLegacyProfile();
  broadcast('out', REASON.signedOut);
  try {
    await mutateCookie(() => api.deleteSession());
  } catch (error) {
    // Local privacy is unconditional; a revocation steeple never heard is owed.
    if (unheard(error)) oweSignOut(true);
  }
}

/* A refusal is an answer too: steeple heard, and the cookie it refused is no session. */
async function revokeOwed() {
  try {
    await api.deleteSession();
  } catch (error) {
    if (unheard(error)) throw error;
  }
  oweSignOut(false);
}

function settleOwedSignOut() {
  if (!signOutOwed()) return;
  // Still unheard: the next connection or the next load settles it.
  mutateCookie(() => (signOutOwed() ? revokeOwed() : null)).catch(() => {});
}

globalThis.addEventListener?.('online', settleOwedSignOut);

/**
 * Rotate the cookie-backed pair once per tab. Refusal is null; outage rejects.
 *
 * A refusal is also an answer worth keeping. The probe is the only honest way
 * to learn whether an httpOnly cookie exists, but the answer cannot change on
 * its own: nothing but a sign-in in this browser mints one, and both ways that
 * can happen — here, or in a sibling tab over the channel — clear this. Without
 * it, every panel that asks who you are re-probes and the console fills with
 * 401s that were never news (2026-08-09).
 */
function refresh() {
  if (suppressed || cookieRefused) return Promise.resolve(null);
  if (refreshing) return refreshing;
  if (refreshBlocked?.until > Date.now()) return Promise.reject(refreshCooldownError());
  if (refreshBlocked) clearRefreshRetry();

  const started = generation;
  const request = mutateCookie(async () => {
      if (started !== generation || suppressed || cookieRefused) return null;
      try {
        if (signOutOwed()) {
          await revokeOwed();
          cookieRefused = true;
          access = null;
          return null;
        }
        const pair = await api.refreshSession({});
        if (started !== generation || suppressed) return null;
        access = pair.accessToken;
        return access;
      } catch (error) {
        if (started !== generation || suppressed) return null;
        if (error?.status !== 401) {
          retryRefreshAfter(error, started);
          throw error;
        }
        cookieRefused = true;
        access = null;
        return null;
      }
    })
    .finally(() => {
      if (refreshing === request) refreshing = null;
    });
  refreshing = request;
  return request;
}

function expireIfHeld() {
  if (!held) return;
  drop(REASON.expired);
  broadcast('out', REASON.expired);
}

/**
 * Run bearer-authenticated work, refreshing when memory is empty and once
 * after a 401. A second refusal drops a profile that can no longer act.
 * @template T
 * @param {(accessToken:string) => Promise<T>} work
 * @returns {Promise<T>}
 */
export async function withAccess(work) {
  const started = generation;
  if (restoring) await restoring;
  if (started !== generation) throw new api.ApiError('session changed', 401);
  if (suppressed) throw new api.ApiError('not signed in', 401);

  let token = access;
  if (!token) {
    token = await refresh();
    if (started !== generation || suppressed) throw new api.ApiError('session changed', 401);
    if (!token) {
      expireIfHeld();
      throw new api.ApiError('not signed in', 401);
    }
  }

  try {
    const result = await work(token);
    if (started !== generation || suppressed) throw new api.ApiError('session changed', 401);
    return result;
  } catch (error) {
    if (started !== generation || suppressed) throw new api.ApiError('session changed', 401);
    if (error?.status !== 401) throw error;
  }

  access = null;
  const fresh = await refresh();
  if (started !== generation || suppressed) throw new api.ApiError('session changed', 401);
  if (!fresh) {
    expireIfHeld();
    throw new api.ApiError('not signed in', 401);
  }

  try {
    const result = await work(fresh);
    if (started !== generation || suppressed) throw new api.ApiError('session changed', 401);
    return result;
  } catch (error) {
    if (started !== generation || suppressed) throw new api.ApiError('session changed', 401);
    if (error?.status === 401) expireIfHeld();
    throw error;
  }
}

/**
 * Restore identity from the httpOnly refresh cookie, single-flight: rotate,
 * then GET /me. With no cookie this is an ordinary signed-out boot and emits
 * nothing; there is no persisted profile from which to infer an expiry.
 *
 * @returns {Promise<Person|null>}
 */
export function fetchCurrentUser(reason = REASON.refreshed) {
  if (suppressed) return Promise.resolve(null);
  if (restoring) return restoring;

  const started = generation;
  const request = (async () => {
    let token = access;
    try {
      token ??= await refresh();
      if (started !== generation || suppressed) return currentUser();
      if (!token) {
        expireIfHeld();
        return currentUser();
      }

      let me;
      try {
        me = await api.getMe(token);
      } catch (error) {
        if (started !== generation || suppressed) return currentUser();
        if (error?.status !== 401) return currentUser();
        access = null;
        token = await refresh();
        if (started !== generation || suppressed) return currentUser();
        if (!token) {
          expireIfHeld();
          return currentUser();
        }
        try {
          me = await api.getMe(token);
        } catch (retryError) {
          if (started !== generation || suppressed) return currentUser();
          if (retryError?.status === 401) expireIfHeld();
          return currentUser();
        }
      }

      if (started !== generation || suppressed) return currentUser();
      const user = personFrom(me);
      hold(user, reason);
      return user;
    } catch {
      // An unreachable API leaves the cookie untouched. A later call retries.
      return currentUser();
    }
  })().finally(() => {
    if (restoring === request) restoring = null;
  });

  restoring = request;
  return request;
}

if (channel) {
  channel.addEventListener('message', (event) => {
    const message = event.data;
    if (message?.type !== 'session') return;

    if (message.state === 'out') {
      if (message.cause === 'rejectedSignIn' && signingInGeneration === generation) {
        suppressed = true;
        clearRefreshRetry();
        refreshing = null;
        restoring = null;
        hold(null, REASON.signedOut);
      } else {
        drop(message.reason === REASON.expired ? REASON.expired : REASON.signedOut);
      }
      purgeLegacyProfile();
      return;
    }
    if (message.state !== 'in') return;
    if (signingInGeneration === generation) return;

    const replaced = Boolean(held);
    generation += 1;
    suppressed = false;
    // A sibling tab signed in, so there is a cookie now whatever this tab was
    // last told.
    cookieRefused = false;
    clearRefreshRetry();
    access = null;
    held = null;
    refreshing = null;
    restoring = null;
    // The event intentionally does not say whether this is the same person.
    // Drop any old profile immediately; it must not remain on screen while the
    // new profile is fetched.
    if (replaced) notify(REASON.signedOut);
    // The profile itself never crosses the channel. Fetch it from steeple.
    void fetchCurrentUser(REASON.signedIn);
  });
}

// Identity is a network fact now. Start resolving it as soon as the module is
// evaluated; UI subscribers installed during the same boot hear the result.
void fetchCurrentUser();
