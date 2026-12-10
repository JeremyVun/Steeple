// What the signed-in person has on Steeple: the roles they posted, the
// employers they posted for, the applications they sent and the applications
// their roles received. Memory only, read again at each sign-in and dropped at
// sign-out (docs/contracts/identity.md: nothing about a person is stored).

import * as session from '@steeple-data/session.js';

import { addJob, board, fromWire, jobById, markGone } from './board.js';
import * as jobsApi from './jobsApi.js';

export const account = {
  /** @type {'idle'|'loading'|'ready'|'failed'} */
  status: 'idle',
  /** `MyJob` rows, newest first. */
  jobs: [],
  /** The employers this person has posted for. */
  organizations: [],
  /** `MyJobApplication` rows, newest first. */
  applications: [],
};

/** Applications each role received, by role id: `{status, items, totalCount}`. */
const received = new Map();
/* Reads on their way, so a second ask while one is out costs no request (the API allows 30 a minute). */
const asking = new Map();
const watchers = new Set();
let turn = 0;
/* Counts what this page changed itself; a read begun before a change does not overwrite it. */
let edits = 0;

function tell() {
  for (const watch of watchers) watch();
}

/** Called after anything here changes. */
export function onChange(watch) {
  watchers.add(watch);
  return () => watchers.delete(watch);
}

/* A role the person applied for and that is still listed may lie past the
   board's 500 rows; the list of applications must still be able to open it.
   One that has closed since the board was read leaves the board. */
export function joinBoard() {
  if (board.status !== 'ready') return;
  account.applications.forEach((application) => {
    const onBoard = !!jobById(application.job.slug);
    if (application.listed && !onBoard) addJob(fromWire(application.job));
    else if (!application.listed && onBoard) markGone(application.job.slug);
  });
}

/* One read at a time for each key; whoever asks while it is out shares it, unless the page has changed something since it began. */
function once(key, read) {
  const out = asking.get(key);
  if (out && out.at === edits) return out.read;
  const mine = turn;
  const at = edits;
  const next = { at, read: null };
  asking.set(key, next);
  next.read = read(() => turn === mine && edits === at, () => turn === mine).finally(() => { if (asking.get(key) === next) asking.delete(key); });
  return next.read;
}

let jobsAt = 0;

function takeJobs(jobs) {
  account.jobs = jobs?.items ?? [];
  account.organizations = jobs?.organizations ?? [];
  jobsAt = Date.now();
}

/** When the roles posted were last read, in ms; 0 before the first read. */
export const jobsReadAt = () => jobsAt;

let applicationsAt = 0;

/** When the applications sent were last read or changed here, in ms; 0 before the first read. */
export const applicationsReadAt = () => applicationsAt;

let countFrom = 0;

/** Read the roles posted again for one of them now on screen; if the read fails, the count last read stands. */
export function recount() {
  const from = Date.now();
  countFrom = from;
  void refreshJobs().then(() => {
    if (countFrom !== from || jobsAt >= from) return;
    countFrom = 0;
    tell();
  });
}

/** Whether the roles posted have been read since `recount()`. */
export const counted = () => jobsAt >= countFrom;

/**
 * Read everything the person holds. Once it has been read, reading again
 * keeps what is shown until the answer comes, and keeps it if the read fails.
 */
export function load() {
  if (!session.isSignedIn()) return Promise.resolve();
  return once('all', async (current, sameAccount) => {
    const quiet = account.status === 'ready';
    // A first read is taken whatever the page did meanwhile; nothing was shown for it to overwrite.
    const keep = () => (quiet ? current() : sameAccount());
    if (!quiet) {
      account.status = 'loading';
      tell();
    }
    try {
      const [jobs, applications] = await Promise.all([jobsApi.myJobs(), jobsApi.myApplications()]);
      if (!keep()) return;
      takeJobs(jobs);
      account.applications = applications?.items ?? [];
      applicationsAt = Date.now();
      account.status = 'ready';
      joinBoard();
    } catch {
      if (!keep() || quiet) return;
      account.status = 'failed';
    }
    tell();
  });
}

/** The roles posted, read again without the applications sent; a failed read keeps what is shown. */
export function refreshJobs() {
  if (!session.isSignedIn() || account.status !== 'ready') return load();
  if (asking.has('all')) return asking.get('all').read;
  return once('jobs', async (current) => {
    try {
      const jobs = await jobsApi.myJobs();
      if (!current()) return;
      takeJobs(jobs);
      tell();
    } catch { /* what is shown stays */ }
  });
}

/** The applications sent, read again without the roles posted; a failed read keeps what is shown. */
export function refreshApplications() {
  if (!session.isSignedIn() || account.status !== 'ready') return load();
  if (asking.has('all')) return asking.get('all').read;
  return once('applications', async (current) => {
    try {
      const applications = await jobsApi.myApplications();
      if (!current()) return;
      account.applications = applications?.items ?? [];
      applicationsAt = Date.now();
      joinBoard();
      tell();
    } catch { /* what is shown stays */ }
  });
}

function clear() {
  turn += 1;
  jobsAt = 0;
  applicationsAt = 0;
  asking.clear();
  account.status = 'idle';
  account.jobs = [];
  account.organizations = [];
  account.applications = [];
  received.clear();
  tell();
}

/** The application this person sent for a role, or null. */
export function appliedTo(slug) {
  return account.applications.find((application) => application.job.slug === slug) ?? null;
}

/** The person's own role at a public address, or null. */
export function ownRole(slug) {
  return account.jobs.find((job) => job.slug === slug) ?? null;
}

export function roleById(id) {
  return account.jobs.find((job) => job.id === id) ?? null;
}

export function organizationNamed(name) {
  const wanted = String(name ?? '').trim().toLowerCase();
  return account.organizations.find((org) => org.name.toLowerCase() === wanted) ?? null;
}

export function tookApplication(application) {
  edits += 1;
  applicationsAt = Date.now();
  account.applications = [application].concat(account.applications.filter((one) => one.id !== application.id));
  tell();
}

/** An application as the API answered a change to it; it keeps its place in the list. */
export function changedApplication(application) {
  edits += 1;
  applicationsAt = Date.now();
  account.applications = account.applications.map((one) => (one.id === application.id ? application : one));
  tell();
}

export function droppedApplication(id) {
  edits += 1;
  applicationsAt = Date.now();
  account.applications = account.applications.filter((one) => one.id !== id);
  tell();
}

/** A role as the API last answered it, after publishing, editing, closing or reopening. */
export function tookJob(job) {
  edits += 1;
  const at = account.jobs.findIndex((one) => one.id === job.id);
  if (at === -1) account.jobs = [job].concat(account.jobs);
  else account.jobs = account.jobs.map((one) => (one.id === job.id ? job : one));
  tell();
}

export function receivedBy(jobId) {
  return received.get(jobId) ?? null;
}

/** One application as the API last answered it, after the owner opened or marked it. */
export function tookReceived(jobId, application) {
  const got = received.get(jobId);
  if (!got || got.status !== 'ready') return;
  received.set(jobId, { ...got, items: got.items.map((one) => (one.id === application.id ? application : one)) });
  tell();
}

/**
 * Read a role's applications. Applications already read stay in view while
 * they are read again, and stay if that read fails. The role's own count
 * follows what was read.
 */
export function loadReceived(jobId) {
  // Nothing the page writes changes a role's applications, so only another account's sign-in drops an answer (audit C6).
  return once('received:' + jobId, async (current, sameAccount) => {
    const shown = received.get(jobId)?.status === 'ready';
    if (!shown) received.set(jobId, { status: 'loading', items: [], totalCount: 0 });
    try {
      const answer = await jobsApi.receivedApplications(jobId);
      if (!sameAccount()) return;
      received.set(jobId, answer ? { status: 'ready', items: answer.items ?? [], totalCount: answer.totalCount ?? 0, at: Date.now() }
        : { status: 'missing', items: [], totalCount: 0 });
      const role = answer ? roleById(jobId) : null;
      if (role && role.applicationCount !== answer.totalCount) {
        account.jobs = account.jobs.map((one) => (one === role ? { ...role, applicationCount: answer.totalCount ?? 0 } : one));
      }
    } catch {
      if (!sameAccount() || shown) return;
      received.set(jobId, { status: 'failed', items: [], totalCount: 0 });
    }
    tell();
  });
}

session.onSessionChange((held) => {
  if (held) void load(); else clear();
});
if (session.isSignedIn()) void load();
