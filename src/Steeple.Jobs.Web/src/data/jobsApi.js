// The job board's own requests (docs/contracts/jobs.md). One function per
// request, the wire's own names, nothing renamed: board.js is where a row
// becomes what the screens read.
//
// The shared api.js keeps its request helper private, so this file has a small
// one of its own that fails the same way: an ApiError carrying the status and
// the problem document, with `timedOut` telling a slow answer from none.

import { ApiError } from '@steeple-data/api.js';
import * as session from '@steeple-data/session.js';

// Document-relative, as api.js is. Every page of this site carries
// <base href="/"> (core/base.js), so this is /api/v1 from any address.
const BASE = 'api/v1';

const READ_TIMEOUT_MS = 8000;
const WRITE_TIMEOUT_MS = 15000;
// A 5 MB résumé on a slow phone connection takes minutes, not seconds.
const UPLOAD_TIMEOUT_MS = 5 * 60 * 1000;
const DOWNLOAD_TIMEOUT_MS = 30000;

function retryAfterMs(response) {
  const value = response.headers.get('retry-after')?.trim();
  if (!value) return null;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function queryString(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === null || value === undefined || value === '') continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : '';
}

/**
 * @param {string} method
 * @param {string} path  under /api/v1, starting with a slash
 * @param {{query?:object, body?:any, form?:FormData, accessToken?:string|null, headers?:object,
 *          notFoundAsNull?:boolean, asBlob?:boolean, signal?:AbortSignal|null, timeoutMs?:number}} [options]
 */
async function request(method, path, options = {}) {
  const { query = null, body, form = null, accessToken = null, headers = {}, notFoundAsNull = false, asBlob = false, signal = null } = options;
  const timeoutMs = options.timeoutMs ?? (form ? UPLOAD_TIMEOUT_MS : method === 'GET' ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const withdraw = () => controller.abort();
  if (signal?.aborted) withdraw();
  else signal?.addEventListener('abort', withdraw, { once: true });

  const json = body !== undefined && !form;
  try {
    const response = await fetch(`${BASE}${path}${queryString(query)}`, {
      method,
      signal: controller.signal,
      // A signed-in read is about one person at one moment and must not come from a cache.
      ...(accessToken && method === 'GET' ? { cache: 'no-store' } : {}),
      headers: {
        accept: 'application/json',
        ...(json ? { 'content-type': 'application/json' } : {}),
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        ...headers,
      },
      ...(form ? { body: form } : json ? { body: JSON.stringify(body ?? {}) } : {}),
    });

    if (response.status === 404 && notFoundAsNull) {
      void response.body?.cancel().catch(() => {});
      return null;
    }
    if (response.status === 204) return null;
    if (response.ok && asBlob) return await response.blob();
    const text = await response.text();
    if (!response.ok) {
      throw new ApiError(`${path} answered ${response.status}`, response.status, text ? safeJson(text) : null, {
        retryAfterMs: retryAfterMs(response),
      });
    }
    return text ? safeJson(text) : null;
  } catch (cause) {
    if (cause instanceof ApiError) throw cause;
    if (signal?.aborted) {
      const withdrawn = new ApiError(`${path} was withdrawn`);
      withdrawn.aborted = true;
      throw withdrawn;
    }
    const gaveUp = timedOut || controller.signal.aborted;
    throw new ApiError(gaveUp ? `${path} timed out after ${timeoutMs}ms` : `${path} did not answer`, 0, null, {
      timedOut: gaveUp,
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', withdraw);
  }
}

/**
 * A signed-in request: the shared session refreshes the access token when it
 * has none and once after a 401.
 */
export function signedIn(method, path, options = {}) {
  return session.withAccess((accessToken) => request(method, path, { ...options, accessToken }));
}

/** `GET /jobs`: every listed role, newest first, with `areas` and `totalCount`. */
export function getJobs() {
  return request('GET', '/jobs');
}

/** `GET /jobs/{slug}`: one role in full, or null when it is not listed. */
export function getJob(slug, { signal = null } = {}) {
  return request('GET', `/jobs/${encodeURIComponent(slug)}`, { notFoundAsNull: true, signal });
}

/** `GET /jobs/where?q=`: one US town as a place, or null when it cannot be found. */
export function findTown(q, { signal = null } = {}) {
  return request('GET', '/jobs/where', { query: { q }, notFoundAsNull: true, signal });
}

/** `GET /jobs/place-suggestions?q=`: up to six street addresses and towns in the United States for the words typed. */
export function placeSuggestions(q, { signal } = {}) {
  return signedIn('GET', '/jobs/place-suggestions', { query: { q }, signal });
}

/** `POST /jobs/import`: the fields read from one page, with `missing`. */
export function importJob(url, turnstileToken) {
  return request('POST', '/jobs/import', { body: { url, turnstileToken } });
}

/** `POST /jobs`: publish. The same key on a retry answers with the role the first attempt made. */
export function publishJob(body, idempotencyKey) {
  return signedIn('POST', '/jobs', { body, headers: { 'idempotency-key': idempotencyKey } });
}

/** `PATCH /jobs/{id}`: each field sent replaces the stored one whole. */
export function editJob(id, body) {
  return signedIn('PATCH', `/jobs/${encodeURIComponent(id)}`, { body });
}

export function closeJob(id) {
  return signedIn('POST', `/jobs/${encodeURIComponent(id)}/close`);
}

/** `POST /jobs/{id}/reopen`; `closing` replaces both closing-date fields when given. */
export function reopenJob(id, closing) {
  return signedIn('POST', `/jobs/${encodeURIComponent(id)}/reopen`, closing ? { body: closing } : {});
}

/** `GET /me/jobs`: the caller's roles and employers. */
export function myJobs() {
  return signedIn('GET', '/me/jobs');
}

/** `GET /me/jobs/{id}/applications`, or null when the caller owns no such role. */
export function receivedApplications(id) {
  return signedIn('GET', `/me/jobs/${encodeURIComponent(id)}/applications`, { notFoundAsNull: true });
}

/**
 * `PATCH /me/jobs/{id}/applications/{applicationId}`: `{ opened: true }`, `{ status }` or both.
 * Answers the `ReceivedJobApplication` as it now stands.
 */
export function markApplication(jobId, applicationId, mark) {
  return signedIn('PATCH', `/me/jobs/${encodeURIComponent(jobId)}/applications/${encodeURIComponent(applicationId)}`, { body: mark });
}

/** `POST /jobs/{slug}/applications`. The browser writes the multipart header itself. */
export function apply(slug, form) {
  return signedIn('POST', `/jobs/${encodeURIComponent(slug)}/applications`, { form });
}

/** `GET /me/job-applications`: the applications the caller sent. */
export function myApplications() {
  return signedIn('GET', '/me/job-applications');
}

/** `PUT /me/job-applications/{id}`: the apply form's parts again; a form without `resume` keeps the stored file. */
export function changeApplication(id, form) {
  return signedIn('PUT', `/me/job-applications/${encodeURIComponent(id)}`, { form });
}

/** `DELETE /me/job-applications/{id}`: withdraw. Answers null. */
export function withdrawApplication(id) {
  return signedIn('DELETE', `/me/job-applications/${encodeURIComponent(id)}`);
}

/** `GET /me/job-applications/{id}/resume`: the file as a Blob typed by the API. */
export function resume(id) {
  return signedIn('GET', `/me/job-applications/${encodeURIComponent(id)}/resume`, { asBlob: true, timeoutMs: DOWNLOAD_TIMEOUT_MS });
}

/** `DELETE /me` (identity.md). The shared api.js does not carry it. */
export function deleteAccount() {
  return signedIn('DELETE', '/me');
}
