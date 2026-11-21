// What the signed-in person has on Steeple: the roles they posted, the
// employers they posted for, the applications they sent and the applications
// their roles received. Memory only, read again at each sign-in and dropped at
// sign-out (docs/contracts/identity.md: nothing about a person is stored).

import * as session from '@steeple-data/session.js';

import { addJob, board, fromWire, jobById } from './board.js';
import * as jobsApi from './jobsApi.js';

export const account = {
  /** @type {'idle'|'loading'|'ready'|'failed'} */
  status: 'idle',
  /** `MyJob` rows, newest first. */
  jobs: [],
  /** The employers this person has posted for, with `statementConfirmed`. */
  organizations: [],
  /** `MyJobApplication` rows, newest first. */
  applications: [],
};

/** Applications each role received, by role id: `{status, items, totalCount}`. */
const received = new Map();
const watchers = new Set();
let turn = 0;

function tell() {
  for (const watch of watchers) watch();
}

/** Called after anything here changes. */
export function onChange(watch) {
  watchers.add(watch);
  return () => watchers.delete(watch);
}

/* A role the person applied for and that is still listed may lie past the
   board's 500 rows; the list of applications must still be able to open it. */
export function joinBoard() {
  if (board.status !== 'ready') return;
  account.applications.forEach((application) => {
    if (application.listed && !jobById(application.job.slug)) addJob(fromWire(application.job));
  });
}

export async function load() {
  if (!session.isSignedIn()) return;
  turn += 1;
  const mine = turn;
  account.status = 'loading';
  tell();
  try {
    const [jobs, applications] = await Promise.all([jobsApi.myJobs(), jobsApi.myApplications()]);
    if (mine !== turn) return;
    account.jobs = jobs?.items ?? [];
    account.organizations = jobs?.organizations ?? [];
    account.applications = applications?.items ?? [];
    account.status = 'ready';
    joinBoard();
  } catch {
    if (mine !== turn) return;
    account.status = 'failed';
  }
  tell();
}

function clear() {
  turn += 1;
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

/**
 * Whether this person's employer of that name has confirmed the current
 * statement. Names are compared without regard to capitals, as the API does.
 */
export function statementConfirmed(name) {
  const wanted = String(name ?? '').trim().toLowerCase();
  return account.organizations.some((org) => org.name.toLowerCase() === wanted && org.statementConfirmed);
}

export function organizationNamed(name) {
  const wanted = String(name ?? '').trim().toLowerCase();
  return account.organizations.find((org) => org.name.toLowerCase() === wanted) ?? null;
}

export function tookApplication(application) {
  account.applications = [application].concat(account.applications.filter((one) => one.id !== application.id));
  tell();
}

/** A role as the API last answered it, after publishing, editing, closing or reopening. */
export function tookJob(job) {
  const at = account.jobs.findIndex((one) => one.id === job.id);
  if (at === -1) account.jobs = [job].concat(account.jobs);
  else account.jobs = account.jobs.map((one) => (one.id === job.id ? job : one));
  tell();
}

export function receivedBy(jobId) {
  return received.get(jobId) ?? null;
}

export async function loadReceived(jobId) {
  const mine = turn;
  // Applications already read stay in view while they are read again.
  if (received.get(jobId)?.status !== 'ready') received.set(jobId, { status: 'loading', items: [], totalCount: 0 });
  try {
    const answer = await jobsApi.receivedApplications(jobId);
    if (mine !== turn) return;
    received.set(jobId, answer ? { status: 'ready', items: answer.items ?? [], totalCount: answer.totalCount ?? 0 }
      : { status: 'missing', items: [], totalCount: 0 });
  } catch {
    if (mine !== turn) return;
    received.set(jobId, { status: 'failed', items: [], totalCount: 0 });
  }
  tell();
}

session.onSessionChange((held) => {
  if (held) void load(); else clear();
});
if (session.isSignedIn()) void load();
