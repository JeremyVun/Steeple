// What every browser tool here shares: finding Puppeteer, the frame sizes, and
// the guard that keeps a driven page from opening the mail app. Read
// tools/HARNESS.md first.

import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
const require = createRequire(import.meta.url);

// The venue site already carries puppeteer; this project does not add a second copy.
export function loadPuppeteer() {
  for (const from of [ROOT, path.resolve(ROOT, '../Steeple.Web.v2')]) {
    try {
      return require(require.resolve('puppeteer', { paths: [from] }));
    } catch { /* try the next place */ }
  }
  throw new Error('puppeteer not found: run npm install in src/Steeple.Web.v2');
}

export const FRAMES = {
  desktop: { width: 1440, height: 900, mobile: false },
  laptop: { width: 1024, height: 768, mobile: false },
  phone: { width: 390, height: 844, mobile: true },
  narrow: { width: 360, height: 740, mobile: true },
};

export function frameOf(name) {
  if (FRAMES[name]) return FRAMES[name];
  const custom = /^(\d+)x(\d+)$/.exec(name);
  if (custom) return { width: Number(custom[1]), height: Number(custom[2]), mobile: Number(custom[1]) <= 860 };
  throw new Error(`unknown frame: ${name}`);
}

// A signed-out page asks for a session once and is told there is none
// (data/session.js in the venue project). That 401 is the answer, not a fault.
export const EXPECTED_401 = /\/api\/v1\/auth\/refresh$/;

// Headless Chrome hands mailto:/tel:/sms: links to the OS, which opens real drafts in the
// owner's mail app. Block them before any page script runs.
export async function blockExternalProtocols(page) {
  await page.evaluateOnNewDocument(() => {
    const external = /^(mailto|tel|sms):/i;
    document.addEventListener('click', (event) => {
      const link = event.target && event.target.closest && event.target.closest('a[href]');
      if (link && external.test(link.getAttribute('href') || '')) {
        event.preventDefault();
        window.__blockedExternal = (window.__blockedExternal || 0) + 1;
      }
    }, true);
    if (window.navigation) {
      window.navigation.addEventListener('navigate', (event) => {
        if (external.test(event.destination.url) && event.cancelable) {
          event.preventDefault();
          window.__blockedExternal = (window.__blockedExternal || 0) + 1;
        }
      });
    }
    const open = window.open;
    window.open = function (url, ...rest) {
      if (external.test(String(url || ''))) { window.__blockedExternal = (window.__blockedExternal || 0) + 1; return null; }
      return open.call(window, url, ...rest);
    };
  });
}

// The one mail link the product draws (design §17.10): an applicant's address under "Roles you
// posted", opening an email to them. Suites read its href and never press it.
export const REPLY_HREF = String.raw`^mailto:[^?#\s]+\?subject=[^&#\s]+$`;

/** The first mailto:, tel: or sms: in built code, past the reply link's one builder when `reply` allows it; null when there is none. */
export function externalInBuild(code, reply) {
  const rest = reply ? code.replace(/mailto:([`'"])\+encodeURIComponent\(/, '') : code;
  return /\b(mailto|tel|sms):/i.exec(rest);
}

/* ── what a run made, removed from the database ─────────────────────── */

// Deleting an account only closes its roles (jobs.md), so a run's roles stay in `jobs` unless they are deleted here.
const BOARD_TABLES = ['job_applications', 'jobs', 'job_organizations', 'job_places'];

/** The Postgres container behind the API the tools drive (`STEEPLE_JOBS_PG`, tools/HARNESS.md). */
export const pgContainer = (api) => process.env.STEEPLE_JOBS_PG ?? (/:5301$/.test(api) ? 'steeple-jobs-dev-pg-b' : 'steeple-jobs-dev-pg');

export function psql(container, sql) {
  return execFileSync('/usr/local/bin/docker', ['exec', '-i', container, 'psql', '-U', 'steeple', '-d', 'steeple', '-v', 'ON_ERROR_STOP=1', '-At'],
    { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
}

/** The ids in the job board's tables, read before a run. */
export function boardRows(container) {
  const rows = Object.fromEntries(BOARD_TABLES.map((table) => [table, []]));
  const out = psql(container, BOARD_TABLES.map((table) => `select '${table}', "Id" from ${table};`).join('\n'));
  for (const line of out.split('\n').filter(Boolean)) {
    const [table, id] = line.split('|');
    rows[table].push(id);
  }
  return rows;
}

/** Delete every job board row that is not in `before`, and answer how many each table held before and holds now. */
export function removeMade(container, before) {
  const kept = (table) => `array[${before[table].map((id) => `'${id}'`).join(',')}]::uuid[]`;
  const made = (table) => `not ("Id" = any(${kept(table)}))`;
  const out = psql(container, `begin;
delete from job_applications where ${made('job_applications')};
delete from jobs where ${made('jobs')};
delete from job_organizations o where ${made('job_organizations')} and not exists (select 1 from jobs j where j."OrganizationId" = o."Id");
delete from job_places p where ${made('job_places')} and not exists (select 1 from jobs j where j."PlaceId" = p."Id");
commit;
${BOARD_TABLES.map((table) => `select '${table}', count(*) from ${table};`).join('\n')}`);
  const now = Object.fromEntries(out.split('\n').filter((line) => line.includes('|')).map((line) => line.split('|')).map(([table, n]) => [table, Number(n)]));
  return BOARD_TABLES.map((table) => ({ table, before: before[table].length, after: now[table] }));
}

/**
 * Read the board's rows now; the function this answers deletes what was made since, also when the run is
 * interrupted. It answers a line for the report and whether the board was left as it was found.
 */
export function keepBoard(api) {
  const container = pgContainer(api);
  let before;
  try {
    before = boardRows(container);
  } catch (err) {
    throw new Error(`cannot read the database in container ${container} to remove what this run makes; set STEEPLE_JOBS_PG (tools/HARNESS.md): ${String(err.message).split('\n')[0]}`, { cause: err });
  }
  let done = null;
  const restore = () => {
    if (done) return done;
    try {
      const counts = removeMade(container, before);
      const same = counts.every((one) => one.before === one.after);
      done = { same, said: `the board as found: ${counts.map((one) => `${one.table} ${one.before} before, ${one.after} after`).join('; ')}` };
    } catch (err) {
      done = { same: false, said: `could not remove what this run made: ${String(err.message).split('\n')[0]}` };
    }
    return done;
  };
  const interrupted = (signal) => () => {
    console.log(`\n${signal}: ${restore().said}`);
    process.exit(130);
  };
  process.once('SIGINT', interrupted('SIGINT'));
  process.once('SIGTERM', interrupted('SIGTERM'));
  return restore;
}
