#!/usr/bin/env node
/*
 * The bot check (Cloudflare Turnstile) switched on, end to end: every page that
 * loads the widget, a seeker and an employer with real widget tokens, and what
 * a refused check does to sign-in, apply, import and publish. It runs against
 * the dev server or the image, whichever STEEPLE_JOBS_BASE names, built with
 * one of Cloudflare's test site keys, over an API with Turnstile__Mode=enabled.
 * Read tools/HARNESS.md, "The bot check", first: it says how to start each.
 *
 *   node tools/botcheck-test.mjs --group pages,stories
 *   node tools/botcheck-test.mjs --list
 */

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import {
  API, BASE, DUMMY_TOKEN, api, clientAddress, fixtures, main, open as openPage, person, sleep, unique,
} from './suite.mjs';

const KEYS = {
  pass: '1x00000000000000000000AA',
  invisible: '1x00000000000000000000BB',
  block: '2x00000000000000000000AB',
};
const SECRETS = {
  pass: '1x0000000000000000000000000000000AA',
  fail: '2x0000000000000000000000000000000AA',
  spent: '3x0000000000000000000000000000000AA',
};
const SITE_KEY = process.env.STEEPLE_JOBS_SITE_KEY ?? KEYS.pass;
const API_START = process.env.STEEPLE_JOBS_API_START ?? '';
const PAGE_PORT = Number(process.env.STEEPLE_JOBS_PAGE_PORT ?? 8093);
process.env.TURNSTILE_SECRET ??= SECRETS.pass;

// A refused sign-in makes session.js revoke any cookie it may have left; with none, that DELETE answers 401.
const DISCARDED = /status of 401 .*\/api\/v1\/auth\/sessions\)$/;
const NOT_CHECKED = 'Couldn’t confirm you’re a person. Wait a moment and try again.';
const NOTE = 'I have played for Sunday worship for twelve years.';
const FRAMES = ['desktop', 'phone'];

/* ── the page, watched ──────────────────────────────────────────────── */

/* Runs before any page script: content-policy violations, every answer a widget
   gives and every reset, and each bot-checked request with the token it carried. */
function watch() {
  const bc = { csp: [], issued: 0, resets: 0, sends: [] };
  window.__bc = bc;
  document.addEventListener('securitypolicyviolation', (e) => bc.csp.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`));
  // Wrapped as its script finishes loading, before the page's own load handler renders: a
  // `turnstile` property defined any earlier makes the script think it was loaded twice.
  document.addEventListener('load', (event) => {
    const sdk = window.turnstile;
    if (!sdk || sdk.watched || !/^https:\/\/challenges\.cloudflare\.com\//.test(event.target?.src ?? '')) return;
    sdk.watched = true;
    const { render, reset } = sdk;
    sdk.render = function renderWatched(host, options = {}) {
      return render.call(this, host, { ...options, callback: (token) => { bc.issued += 1; options.callback?.(token); } });
    };
    sdk.reset = function resetWatched(...args) {
      bc.resets += 1;
      return reset.apply(this, args);
    };
  }, true);
  // How far the control after each widget moves in its layout between being drawn and the widget's first answer.
  bc.moved = {};
  const after = { '#js-send-application': '#js-botcheck-slot', '#js-import': '#js-fill', '#js-review-mail': '#js-botcheck-slot' };
  const seen = new WeakMap();
  const sample = () => {
    for (const [sel, slot] of Object.entries(after)) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const top = el.offsetTop + (el.offsetParent?.offsetTop ?? 0);
      let one = seen.get(el);
      if (!one) {
        one = { first: top, moved: 0, done: false };
        seen.set(el, one);
      }
      if (!one.done) one.moved = Math.max(one.moved, Math.abs(top - one.first));
      if (document.querySelector(`${slot} input[name="cf-turnstile-response"]`)?.value) one.done = true;
      bc.moved[sel] = one.moved;
    }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
  const checked = /\/api\/v1\/(auth\/sessions|jobs\/import|jobs|jobs\/[^/]+\/applications)$/;
  const real = window.fetch;
  window.fetch = async function fetchWatched(input, init = {}) {
    const url = new URL(typeof input === 'string' ? input : input.url, window.location.href);
    if (String(init.method ?? 'GET').toUpperCase() !== 'POST' || !checked.test(url.pathname)) return real.call(this, input, init);
    let token = null;
    if (init.body instanceof FormData) token = init.body.get('turnstileToken');
    else if (typeof init.body === 'string') {
      try { token = JSON.parse(init.body).turnstileToken ?? null; } catch { /* not JSON */ }
    }
    const sent = { path: url.pathname, token, issued: bc.issued, resets: bc.resets, status: null, code: null };
    bc.sends.push(sent);
    const response = await real.call(this, input, init);
    sent.status = response.status;
    if (response.status >= 400) sent.code = (await response.clone().json().catch(() => null))?.code ?? null;
    return response;
  };
}

async function open(frame, address, t) {
  const s = await openPage(frame, null, t);
  // A widget removed while its frame loads aborts that load; the frame is Cloudflare's, and it is gone.
  s.allow.push(/^https:\/\/challenges\.cloudflare\.com\/cdn-cgi\/challenge-platform\//);
  await s.page.evaluateOnNewDocument(watch);
  if (address != null) await s.goto(address);
  return s;
}

const bc = (s) => s.page.evaluate(() => ({ ...window.__bc, sends: window.__bc.sends.map((one) => ({ ...one })) }));
const lastSend = async (s, pattern) => (await bc(s)).sends.filter((one) => pattern.test(one.path)).at(-1) ?? null;
/* Wait in the page with arguments, which Screen.until does not pass. */
async function waitFor(s, fn, args, label, timeout = 10000) {
  try {
    await s.page.waitForFunction(fn, { timeout }, ...args);
    await s.settle(120);
    return true;
  } catch {
    s.t.ok(false, `${s.frameName}: waited for ${label}`, 'it never came');
    return false;
  }
}

const answered = (s, pattern, count) => waitFor(s, (p, n) => window.__bc.sends.filter((one) => new RegExp(p).test(one.path) && one.status !== null).length >= n,
  [pattern.source, count], `answer ${count} to ${pattern}`, 20000);

const APPLY = /\/applications$/;
const IMPORT = /\/jobs\/import$/;
const PUBLISH = /\/api\/v1\/jobs$/;
const SIGN_IN = /\/auth\/sessions$/;

/*
 * The token the widget inside `scope` holds now, asked of Turnstile, or null.
 * Its hidden input is not asked: it keeps its value after Turnstile has
 * forgotten the widget, which is the fault this proves absent.
 */
const live = (sel) => {
  const host = document.querySelector(`${sel} .js-botcheck`);
  try {
    return (host && window.turnstile?.getResponse(host)) || null;
  } catch {
    return null;
  }
};
const tokenIn = (s, scope) => s.page.evaluate(live, scope);

async function widgetAnswers(t, s, scope, label) {
  const ok = await waitFor(s, live, [scope], label, 20000);
  if (ok) t.ok(true, label);
  return ok;
}

/* No `.js-botcheck` anywhere: screens with no bot-checked request draw no widget. */
const widgets = (s) => s.page.evaluate(() => [...document.querySelectorAll('.js-botcheck')].filter((el) => el.isConnected).length);

/*
 * A visible widget's room is held from the start, so what follows it never moves.
 * An invisible one draws nothing and is given no room once it has answered; the
 * first on a freshly loaded page closes the room it was given then (`first`).
 */
async function steady(t, s, sel, slot, words, first = false) {
  const f = s.frameName;
  const moved = (await bc(s)).moved[sel];
  if (SITE_KEY !== KEYS.invisible) {
    t.eq(moved, 0, `${f}: ${words} stays where it was drawn when the widget arrives`);
    return;
  }
  t.eq(await s.page.evaluate((one) => document.querySelector(`${one} .js-botcheck`)?.getBoundingClientRect().height, slot), 0, `${f}: the invisible widget takes no room under ${words}`);
  t.ok(first || moved === 0, `${f}: ${words} stays where it was drawn, the page already knowing the widget is invisible`, moved);
}

async function pageClean(t, s, where) {
  const { csp } = await bc(s);
  t.eq(csp, [], `${s.frameName}: ${where}: no content-policy violation`);
}

/* The widget is inside its slot with no box of its own, and each control around it can still be pressed where it is drawn. */
async function widgetPlaced(t, s, slot, controls) {
  const f = s.frameName;
  const found = await s.page.evaluate((sel) => {
    const host = document.querySelector(`${sel} .js-botcheck`);
    if (!host) return { host: false };
    const box = getComputedStyle(host);
    return {
      host: true, width: Math.round(host.getBoundingClientRect().width) <= Math.round(document.querySelector(sel).getBoundingClientRect().width) + 1,
      plain: box.borderTopWidth === '0px' && box.backgroundColor === 'rgba(0, 0, 0, 0)',
    };
  }, slot);
  t.eq(found, { host: true, width: true, plain: true }, `${f}: the widget sits in ${slot}, no wider than it, with no box of its own`);
  for (const one of controls) {
    if (await s.exists(one)) t.ok(await s.point(one).then(() => true, () => false), `${f}: ${one} can still be pressed`);
  }
}

/* Tab moves through the widget and out the other side, and Shift+Tab comes back: it holds no one. */
async function noTrap(t, s, before, after) {
  const f = s.frameName;
  await s.page.focus(before);
  const seen = [];
  for (let i = 0; i < 6; i += 1) {
    await s.page.keyboard.press('Tab');
    const now = await s.focused();
    seen.push(now);
    if (now === after) break;
  }
  t.eq(seen.at(-1), after, `${f}: Tab from ${before} reaches ${after} through the widget`, seen);
  for (let i = 0; i < 6; i += 1) {
    await s.page.keyboard.down('Shift');
    await s.page.keyboard.press('Tab');
    await s.page.keyboard.up('Shift');
    if (await s.focused() === before) break;
  }
  t.eq(await s.focused(), before, `${f}: Shift+Tab comes back to ${before}`);
}

/* ── signing in ─────────────────────────────────────────────────────── */

/**
 * Sign in through the panel on the screen. The dev server has the development
 * form, whose press sends the panel's own token. The image ships only Google
 * and Apple, so there the panel's widget token, read from the widget, goes with
 * the development provider over nginx, as the Apple button would send it.
 */
async function signIn(t, s, who) {
  if (await s.exists('#js-devsign-email')) {
    await widgetAnswers(t, s, '.js-signin__check', 'the sign-in panel\'s bot check answers');
    await s.signIn(who.email, who.name);
    return;
  }
  await widgetAnswers(t, s, '.js-signin__check', 'the sign-in panel\'s bot check answers');
  const token = await tokenIn(s, '.js-signin__check');
  const status = await s.page.evaluate(async (email, name, turnstileToken) => (await window.fetch('/api/v1/auth/sessions', {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ provider: 'dev', idToken: `${email}|${name}`, turnstileToken, refreshTransport: 'cookie' }),
  })).status, who.email, who.name, token);
  t.eq(status, 200, `${s.frameName}: a sign-in carrying the panel's token is accepted`);
  await s.reload();
  await s.until(() => ['agree', 'in'].includes(document.getElementById('js').dataset.account), 'the restored session');
  if (await s.exists('#js-agree')) await s.press('#js-agree', { wait: 300 });
  await s.until(() => document.getElementById('js').dataset.account === 'in', 'the page to say signed in');
}

/* A session for the page without the panel, for a build whose widget never answers. */
async function sessionFor(s, who) {
  const made = await api('POST', '/auth/sessions', { body: { provider: 'dev', idToken: `${who.email}|${who.name}`, turnstileToken: DUMMY_TOKEN } });
  if (made.status !== 200) throw new Error(`sign-in beside the page answered ${made.status}`);
  await s.page.setCookie({ name: 'steeple_refresh', value: made.body.refreshToken, url: BASE, httpOnly: true, sameSite: 'Strict' });
}

const newPerson = async (prefix, name) => {
  const who = { email: `${unique(prefix)}@example.org`, name };
  await person(who.email, who.name);
  return who;
};

/* ── the API's secret ───────────────────────────────────────────────── */

/* A control request with no token at all: refused only when the API is checking. */
async function refusesNoToken() {
  const answer = await api('POST', '/jobs/import', { body: { url: 'https://listing.example.org/job/control' } });
  return answer.status === 403 && answer.body?.code === 'turnstile_failed';
}

/* Restart the API with one of the test secrets. STEEPLE_JOBS_API_START must name $TURNSTILE_SECRET. */
async function apiWith(mode) {
  if (!API_START.includes('$TURNSTILE_SECRET')) throw new Error('STEEPLE_JOBS_API_START must pass $TURNSTILE_SECRET to Turnstile__SecretKey (tools/HARNESS.md, The bot check)');
  const port = new URL(API).port;
  let pids = [];
  try {
    pids = execFileSync('/usr/sbin/lsof', ['-t', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).split('\n').filter(Boolean).map(Number);
  } catch { /* nothing listening */ }
  for (const pid of pids) process.kill(pid, 'SIGTERM');
  for (let i = 0; i < 40 && pids.length; i += 1) {
    if (!pids.some((pid) => { try { process.kill(pid, 0); return true; } catch { return false; } })) break;
    await sleep(250);
  }
  const log = fs.openSync(path.join(os.tmpdir(), 'steeple-jobs-botcheck-api.log'), 'a');
  spawn('/bin/sh', ['-c', API_START], { env: { ...process.env, TURNSTILE_SECRET: SECRETS[mode] }, detached: true, stdio: ['ignore', log, log] }).unref();
  for (let i = 0; i < 80; i += 1) {
    try {
      const up = await fetch(`${API}/api/v1/jobs?limit=1`, { headers: { 'x-forwarded-for': clientAddress() }, signal: AbortSignal.timeout(2000) });
      if (up.ok) break;
    } catch { /* still starting */ }
    await sleep(500);
  }
  const control = await api('POST', '/auth/sessions', { body: { provider: 'dev', idToken: 'botcheck-control@example.org|Control', turnstileToken: DUMMY_TOKEN } });
  const wanted = mode === 'pass' ? 200 : 403;
  if (control.status !== wanted) throw new Error(`the API with the ${mode} secret answered a test token ${control.status}, not ${wanted}`);
  if (!await refusesNoToken()) throw new Error('the API is not checking: a request with no token was not refused');
}

/* ── a page to import from ──────────────────────────────────────────── */

let pageReads = 0;
function servePage() {
  const server = http.createServer((req, res) => {
    pageReads += 1;
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><title>Organist</title><h1>Organist</h1><p>St. Botolph’s, Leesburg, VA. Part-time, Sundays. $28 an hour.</p>');
  });
  return new Promise((resolve) => { server.listen(PAGE_PORT, '127.0.0.1', () => resolve(server)); });
}
const PAGE_URL = `http://127.0.0.1:${PAGE_PORT}/organist.html`;

/* ── the employer's steps ───────────────────────────────────────────── */

async function next(s, wait = 300) {
  if (s.phone) {
    await s.page.evaluate(() => document.activeElement?.blur());
    await s.settle(60);
  }
  await s.press('#js-next', { wait });
}

const stepIs = (s, name) => waitFor(s, (want) => document.getElementById('js-step-title')?.innerText.trim() === want, [name], `the step "${name}"`);

/* From the first step to Review, a part-time role in `town`. */
async function writeRole(s, employer, title, town) {
  await s.type('#js-f-employer', employer);
  await s.press('#js-confirm');
  await next(s);
  await stepIs(s, 'The role');
  await s.type('#js-f-title', title);
  await s.press('#js-hours-partTime', { wait: 200 });
  await s.type('#js-f-city', town);
  await s.pick('#js-f-state', 'VA');
  await next(s);
  await stepIs(s, 'Pay and dates');
  await next(s);
  await stepIs(s, 'Description');
  await s.type('#js-f-summary', 'Play for Sunday worship and the choir’s Thursday rehearsal.');
  await next(s);
  await stepIs(s, 'Review');
}

async function toPost(s) {
  await s.press(s.phone ? '#js-top-post' : '#js-nav-post', { wait: 400 });
}

/* The seed's first listed role on the board, opened by pressing its row, then Apply. */
async function toApply(s, slug = null) {
  if (slug) await s.goto(`/role/${slug}`);
  else {
    await s.press('.js-row', { wait: 600 });
    await s.until(() => /^\/role\//.test(window.location.pathname), 'the role to open');
  }
  await s.press(s.phone ? '#js-apply-foot' : '#js-apply', { wait: 600 });
}

async function fillApplication(s, files) {
  await s.until('#js-q-note', 'the application form');
  await s.type('#js-q-note', NOTE);
  await s.choose('#js-file', files.pdf);
  if (await s.exists('#js-q-statement')) await s.press('#js-q-statement', { wait: 200 });
}

const kept = (s) => s.page.evaluate(() => ({
  note: document.getElementById('js-q-note')?.value ?? null,
  file: document.querySelector('.js-file__name')?.innerText.trim() ?? null,
}));

const GROUPS = {};

/* Production-shaped: every page that loads the widget, at both sizes, with no content-policy violation and no console error. */
GROUPS.pages = async (t) => {
  for (const frame of FRAMES) {
    const files = fixtures();
    const s = await open(frame, '/', t);
    try {
      const f = frame;
      t.ok((await s.texts('.js-row')).length > 0, `${f}: the board loads`);
      t.eq(await widgets(s), 0, `${f}: the board draws no widget`);
      // Long enough for Turnstile to forget a widget made while the sign-in panel was off the page.
      await sleep(3000);
      await toApply(s);
      t.eq(await s.text('#js-sheet .js-h1') ?? await s.text('.js-h1'), 'Sign in to apply', `${f}: Apply on a role asks to sign in`);
      await widgetAnswers(t, s, '.js-signin__check', 'the sign-in panel\'s bot check answers');
      await widgetPlaced(t, s, '.js-signin__check', ['#js-sso-apple', '#js-signin-terms a', '#js-devsign-email']);
      await s.save('19g-t-signin');
      await pageClean(t, s, 'the sign-in to apply');

      // A panel that has been off the page gets a new widget: Turnstile forgets one whose frame left the document.
      await s.press('[data-act="apply-back"], .js-back', { wait: 1500 });
      t.eq(await widgets(s), 0, `${f}: back on the role, no widget is left`);
      await s.press(s.phone ? '#js-apply-foot' : '#js-apply', { wait: 600 });
      await widgetAnswers(t, s, '.js-signin__check', 'after Back and Apply again, the sign-in panel\'s bot check answers again');

      const who = await newPerson('bc-pages', 'Page Seeker');
      await signIn(t, s, who);
      t.eq(await s.page.evaluate(() => document.querySelector('.js-signin__check')?.childElementCount ?? 0), 0, `${f}: signed in, the panel keeps no widget`);
      await s.until('#js-q-note', 'the application form');
      // A reload loads Turnstile's script again, so the widget arrives after the form is drawn.
      await s.reload();
      await s.until('#js-q-note', 'the application form after a reload');
      await widgetAnswers(t, s, '#js-botcheck-slot', 'the application form\'s bot check answers');
      await steady(t, s, '#js-send-application', '#js-botcheck-slot', 'Send', true);
      await widgetPlaced(t, s, '#js-botcheck-slot', ['#js-send-application', '#js-change-email', '#js-file']);
      await noTrap(t, s, '#js-change-email', '#js-send-application');
      await s.save('19g-t-apply');
      await pageClean(t, s, 'the application form');

      await toPost(s);
      await s.until('#js-fill-open', 'the first step');
      await s.press('#js-fill-open', { wait: 300 });
      await widgetAnswers(t, s, '#js-fill', 'the link box\'s bot check answers');
      await steady(t, s, '#js-import', '#js-fill', '"Fill in"');
      await widgetPlaced(t, s, '#js-fill', ['#js-import', '#js-fill-cancel', '#js-url']);
      await s.save('19g-t-import');
      await pageClean(t, s, 'the link box');
      await s.press('#js-fill-cancel', { wait: 300 });
      t.eq(await widgets(s), 0, `${f}: the link box closed takes its widget with it`);

      await writeRole(s, `Bot Check ${unique('p')} Church`, 'Organist', 'Leesburg');
      await widgetAnswers(t, s, '#js-botcheck-slot', 'Review\'s bot check answers');
      await steady(t, s, '#js-review-mail', '#js-botcheck-slot', 'what follows the widget on Review');
      await widgetPlaced(t, s, '#js-botcheck-slot', ['#js-next', '#js-review-organization']);
      await s.save('19g-t-review');
      await pageClean(t, s, 'Review');

      const other = await open(frame, '/', t);
      try {
        await other.press('.js-acct__signin', { wait: 400 });
        await widgetAnswers(t, other, '.js-signin__check', 'the header\'s sign-in panel\'s bot check answers');
        await widgetPlaced(t, other, '.js-signin__check', ['#js-sso-apple', '#js-signin-terms a', '#js-devsign-email']);
        await other.save('19g-t-signpop');
        await pageClean(t, other, 'the header\'s sign-in');
      } finally {
        await other.close();
      }
    } finally {
      await s.close();
      files.remove();
    }
  }
};

/* Both stories with real widget tokens: an employer posts a part-time role, trying a link first; a seeker finds it and applies; the employer reads the application. */
GROUPS.stories = async (t) => {
  const server = await servePage();
  try {
    for (const frame of FRAMES) {
      const f = frame;
      const files = fixtures();
      const owner = { email: `${unique('bc-owner')}@example.org`, name: 'Story Employer' };
      const seeker = { email: `${unique('bc-seeker')}@example.org`, name: 'Story Seeker' };
      const title = `Organist ${unique('s')}`;
      const e = await open(frame, '/', t);
      const a = await open(frame, '/', t);
      try {
        t.ok(await refusesNoToken(), `${f}: control: the API refuses an import with no token, so it is checking`);

        await toPost(e);
        await signIn(t, e, owner);
        await person(owner.email, owner.name);
        await e.until('#js-fill-open', 'the first step');
        await e.press('#js-fill-open', { wait: 300 });
        await e.type('#js-url', PAGE_URL);
        await widgetAnswers(t, e, '#js-fill', 'the link box\'s bot check answers');
        const reads = pageReads;
        e.expect(/status of 422/);
        await e.press('#js-import', { wait: 300 });
        await answered(e, IMPORT, 1);
        const read = await lastSend(e, IMPORT);
        t.ok(!!read?.token, `${f}: the import carries the widget's token`, read);
        t.eq([read?.status, read?.code], [422, 'import_unreadable'], `${f}: the check passes and the link is then refused by the fetch rules, not by the check`);
        t.eq(pageReads - reads, 0, `${f}: the API never fetches a link to an IP address on this machine`);
        t.eq(await e.text('#js-url-error'), 'Couldn’t read that page. Fill in the form below instead.', `${f}: the page says so in the deck's words`);
        await e.press('#js-fill-cancel', { wait: 300 });

        await writeRole(e, `Bot Check ${unique('e')} Church`, title, 'Leesburg');
        await widgetAnswers(t, e, '#js-botcheck-slot', 'Review\'s bot check answers');
        await e.press('#js-next', { wait: 600 });
        await answered(e, PUBLISH, 1);
        const made = await lastSend(e, PUBLISH);
        t.ok(!!made?.token, `${f}: Publish carries the widget's token`, made);
        t.eq(made?.status, 201, `${f}: and the API, having asked Cloudflare, publishes`);
        await e.until(() => /published|posted/i.test(document.getElementById('js').innerText) && !document.getElementById('js-step-title'), 'Published');
        await e.save('19g-t-published');
        t.eq(await widgets(e), 0, `${f}: Published draws no widget`);
        const mine = (await api('GET', '/me/jobs', { token: (await person(owner.email, owner.name)).token })).body.items.find((one) => one.title === title);
        t.ok(!!mine, `${f}: the role is the employer's`);

        await a.goto('/');
        const row = await a.page.evaluate((want) => [...document.querySelectorAll('.js-row')].findIndex((el) => el.innerText.includes(want)), title);
        t.ok(row >= 0, `${f}: the seeker finds the role on the board`);
        if (row >= 0) await a.press('.js-row', { nth: row, wait: 600 });
        await a.until(() => /^\/role\//.test(window.location.pathname), 'the role to open');
        await a.press(a.phone ? '#js-apply-foot' : '#js-apply', { wait: 600 });
        await signIn(t, a, seeker);
        await person(seeker.email, seeker.name);
        await fillApplication(a, files);
        await widgetAnswers(t, a, '#js-botcheck-slot', 'the application form\'s bot check answers');
        await a.press('#js-send-application', { wait: 400 });
        await answered(a, APPLY, 1);
        const sent = await lastSend(a, APPLY);
        t.ok(!!sent?.token, `${f}: the application carries the widget's token`, sent);
        t.eq(sent?.status, 201, `${f}: and the API, having asked Cloudflare, takes it`);
        await a.until(() => document.querySelector('#js-sheet .js-h1')?.innerText === 'Application sent', 'Application sent');
        await a.save('19g-t-sent');

        if (mine) {
          const held = (await api('GET', `/me/jobs/${mine.id}/applications`, { token: (await person(owner.email, owner.name)).token })).body?.items ?? [];
          t.eq(held.length, 1, `${f}: the role holds the one application`);
          await e.goto(`/posted/${mine.id}/applications/${held[0]?.id}`);
          await e.until('.js-app__name', 'the application');
          t.eq([await e.text('.js-app__name'), await e.text('.js-app__note')], [seeker.name, NOTE], `${f}: the employer reads the seeker's name and note`);
          await e.save('19g-t-read');
        }
        await pageClean(t, e, 'the employer\'s pages');
        await pageClean(t, a, 'the seeker\'s pages');
      } finally {
        await e.close();
        await a.close();
        files.remove();
      }
    }
  } finally {
    server.close();
  }
};

/*
 * A refused check, with the API's secret switched to one that always fails or
 * one that says the token was already spent: each request is tried twice and
 * refused in the deck's words with everything kept, then once more after the
 * API is given the passing secret, and every attempt carries a token the
 * widget gave after the attempt before.
 */
async function refusedThenPassed(t, mode) {
  const server = await servePage();
  const pages = [];
  const filesList = [];
  try {
    await apiWith('pass');
    const ready = [];
    for (const frame of FRAMES) {
      const files = fixtures();
      filesList.push(files);
      const ap = await open(frame, '/', t);
      pages.push(ap);
      await toApply(ap);
      await signIn(t, ap, await newPerson('bc-ra', 'Refused Seeker'));
      await fillApplication(ap, files);
      ready.push({
        s: ap, name: 'apply', pattern: APPLY, press: '#js-send-application', said: '#js-apply-problem',
        kept: async () => kept(ap), want: { note: NOTE, file: 'Suite Resume.pdf' }, slot: '#js-botcheck-slot',
      });

      const im = await open(frame, '/', t);
      pages.push(im);
      await toPost(im);
      await signIn(t, im, await newPerson('bc-ri', 'Refused Importer'));
      await im.until('#js-fill-open', 'the first step');
      await im.press('#js-fill-open', { wait: 300 });
      await im.type('#js-url', PAGE_URL);
      ready.push({
        s: im, name: 'import', pattern: IMPORT, press: '#js-import', said: '#js-url-error',
        kept: async () => ({ url: await im.value('#js-url') }), want: { url: PAGE_URL }, slot: '#js-fill',
      });

      const pu = await open(frame, '/', t);
      pages.push(pu);
      await toPost(pu);
      await signIn(t, pu, await newPerson('bc-rp', 'Refused Employer'));
      const employer = `Bot Check ${unique('r')} Church`;
      await writeRole(pu, employer, 'Organist', 'Leesburg');
      ready.push({
        s: pu, name: 'publish', pattern: PUBLISH, press: '#js-next', said: '#js-post-problem',
        kept: async () => ({ title: await pu.text('.js-role--preview .js-role__title'), employer: await pu.text('#js-review-org-name') }),
        want: { title: 'Organist', employer }, slot: '#js-botcheck-slot',
      });

      const si = await open(frame, '/post', t);
      pages.push(si);
      if (await si.exists('#js-devsign-email')) {
        const who = await newPerson('bc-rs', 'Refused Signer');
        await si.until('#js-devsign-email', 'the sign-in panel');
        await si.type('#js-devsign-email', who.email);
        await si.type('#js-devsign-name', who.name);
        si.expect(DISCARDED);
        ready.push({
          s: si, name: 'sign-in', pattern: SIGN_IN, press: '#js-devsign-go', said: '.js-signin__body .js-q__error',
          kept: async () => ({ email: await si.value('#js-devsign-email'), name: await si.value('#js-devsign-name') }), want: { email: who.email, name: who.name }, slot: '.js-signin__check',
        });
      } else t.note(`${frame}: no development form in this build, so sign-in's refusal is not pressed here; the image ships only Google and Apple`);
    }

    await apiWith(mode);
    for (const one of ready) {
      const { s } = one;
      const f = `${s.frameName}, ${one.name}, ${mode} secret`;
      for (const attempt of [1, 2]) {
        await widgetAnswers(t, s, one.slot, `${one.name}: the widget answers before attempt ${attempt}`);
        await s.press(one.press, { wait: 300 });
        s.expect(/status of 403/);
        await answered(s, one.pattern, attempt);
        const sent = await lastSend(s, one.pattern);
        t.ok(!!sent?.token, `${f}: attempt ${attempt} carries a token`, sent);
        t.eq([sent?.status, sent?.code], [403, 'turnstile_failed'], `${f}: attempt ${attempt} is refused by the check`);
        await waitFor(s, (sel) => !!document.querySelector(sel)?.innerText.trim(), [one.said], 'the sentence', 5000);
        t.eq(await s.text(one.said), NOT_CHECKED, `${f}: attempt ${attempt} says the deck's sentence`);
        t.eq(await one.kept(), one.want, `${f}: attempt ${attempt} keeps what was typed and chosen`);
        t.eq(await s.exists(one.press) && await s.page.evaluate((sel) => !document.querySelector(sel).disabled, one.press), true, `${f}: and the button can be pressed again`);
        if (attempt === 1) await s.save(`19g-t-refused-${one.name}-${mode}`);
      }
    }

    await apiWith('pass');
    for (const one of ready) {
      const { s } = one;
      const f = `${s.frameName}, ${one.name}`;
      if (one.name === 'import') s.expect(/status of 422/);
      await widgetAnswers(t, s, one.slot, `${one.name}: the widget answers again`);
      await s.press(one.press, { wait: 400 });
      await answered(s, one.pattern, 3);
      const sends = (await bc(s)).sends.filter((x) => one.pattern.test(x.path));
      t.eq(sends.map((x) => x.status), [403, 403, { publish: 201, apply: 201, import: 422, 'sign-in': 200 }[one.name]],
        `${f}: refused twice, then through once the check passes${one.name === 'import' ? ' (to the fetch rules\' own refusal of a local address)' : ''}`);
      t.ok(sends.every((x) => !!x.token), `${f}: every attempt carried a token`, sends);
      t.ok(sends.every((x, i) => i === 0 || (x.issued > sends[i - 1].issued && x.resets > sends[i - 1].resets)),
        `${f}: each attempt's token came after the attempt before it, from a widget reset in between`, sends.map((x) => [x.issued, x.resets]));
      if (one.name === 'sign-in') await s.until(() => ['agree', 'in'].includes(document.getElementById('js').dataset.account), 'signed in');
    }
  } finally {
    for (const s of pages) await s.close();
    filesList.forEach((files) => files.remove());
    server.close();
    await apiWith('pass').catch((err) => t.ok(false, 'the API is back on the passing secret', String(err.message)));
  }
}

GROUPS.failing = (t) => refusedThenPassed(t, 'fail');
GROUPS.spent = (t) => refusedThenPassed(t, 'spent');

/*
 * A field the API refuses after the check has spent the token: the retry asks
 * the widget for a new one. A Development API finds any town, so the page's
 * first publish is sent on to the API from here with the town left out, and
 * the page is given the API's own answer; the token in it is the page's.
 */
GROUPS.field = async (t) => {
  for (const frame of FRAMES) {
    const f = frame;
    const s = await open(frame, '/', t);
    try {
      await toPost(s);
      await signIn(t, s, await newPerson('bc-field', 'Field Employer'));
      await writeRole(s, `Bot Check ${unique('f')} Church`, 'Organist', 'Leesburg');
      await widgetAnswers(t, s, '#js-botcheck-slot', 'Review\'s bot check answers');
      const rule = {
        once: true, delay: 6000,
        match: (url, req) => PUBLISH.test(new URL(url).pathname) && req.method() === 'POST',
        seen: (req) => {
          const headers = Object.fromEntries(Object.entries(req.headers()).filter(([key]) => ['authorization', 'content-type', 'idempotency-key', 'accept'].includes(key)));
          const body = { ...JSON.parse(req.postData()), place: { town: '', state: 'VA' } };
          void fetch(`${API}/api/v1/jobs`, { method: 'POST', headers: { ...headers, 'x-forwarded-for': s.client }, body: JSON.stringify(body) })
            .then(async (answer) => { rule.answer = { status: answer.status, contentType: 'application/problem+json', body: await answer.text() }; });
        },
      };
      s.rules.push(rule);
      s.expect(/status of 422/);
      await s.press('#js-next', { wait: 600 });
      await answered(s, PUBLISH, 1);
      const first = await lastSend(s, PUBLISH);
      t.eq([!!first?.token, first?.status, first?.code], [true, 422, 'validation_failed'], `${f}: the API checks the token, then refuses the town`);
      await stepIs(s, 'The role');
      t.eq(await s.page.evaluate(() => {
        const box = document.getElementById('js-f-city');
        return [box?.getAttribute('aria-invalid'), !!document.getElementById(box?.getAttribute('aria-describedby') ?? '')?.innerText.trim()];
      }), ['true', true], `${f}: the town's refusal is said beside the town`);
      await s.type('#js-f-city', 'Leesburg');
      for (let i = 0; i < 4 && await s.text('#js-step-title') !== 'Review'; i += 1) await next(s);
      await stepIs(s, 'Review');
      await s.press('#js-next', { wait: 600 });
      await answered(s, PUBLISH, 2);
      const second = await lastSend(s, PUBLISH);
      t.eq([!!second?.token, second?.status], [true, 201], `${f}: the corrected role publishes`);
      t.ok(second.issued > first.issued && second.resets > first.resets, `${f}: with a token the widget gave after the refused attempt`, [first, second]);
    } finally {
      await s.close();
    }
  }
};

/* A build with the always-blocking site key: the widget never answers, each request says the deck's sentence and keeps everything. */
GROUPS.blocked = async (t) => {
  if (SITE_KEY !== KEYS.block) {
    t.ok(false, `blocked needs a page built with ${KEYS.block}; STEEPLE_JOBS_SITE_KEY says ${SITE_KEY}`);
    return;
  }
  for (const frame of FRAMES) {
    const f = frame;
    const files = fixtures();
    const s = await open(frame, '/', t);
    try {
      await toApply(s);
      await sleep(4000);
      t.eq(await tokenIn(s, '.js-signin__check'), null, `${f}: the blocking key's widget gives no token`);
      await widgetPlaced(t, s, '.js-signin__check', ['#js-sso-apple', '#js-signin-terms a', '#js-devsign-email']);
      await s.save('19g-t-blocked-signin');
      if (await s.exists('#js-devsign-email')) {
        const who = await newPerson('bc-bs', 'Blocked Signer');
        await s.type('#js-devsign-email', who.email);
        await s.type('#js-devsign-name', who.name);
        s.expect(/status of 403/);
        s.expect(DISCARDED);
        await s.press('#js-devsign-go', { wait: 400 });
        await answered(s, SIGN_IN, 1);
        t.eq((await lastSend(s, SIGN_IN))?.code, 'turnstile_failed', `${f}: sign-in without a token is refused`);
        t.eq(await s.text('.js-signin__body .js-q__error'), NOT_CHECKED, `${f}: sign-in says the deck's sentence`);
        t.eq([await s.value('#js-devsign-email'), await s.value('#js-devsign-name')], [who.email, who.name], `${f}: and keeps what was typed`);
      }
      const who = await newPerson('bc-ba', 'Blocked Seeker');
      await sessionFor(s, who);
      await s.reload();
      await fillApplication(s, files);
      s.expect(/status of 403/);
      await s.press('#js-send-application', { wait: 400 });
      await answered(s, APPLY, 1);
      t.eq((await lastSend(s, APPLY))?.code, 'turnstile_failed', `${f}: an application without a token is refused`);
      t.eq(await s.text('#js-apply-problem'), NOT_CHECKED, `${f}: Apply says the deck's sentence`);
      t.eq(await kept(s), { note: NOTE, file: 'Suite Resume.pdf' }, `${f}: and keeps the note and the résumé`);
      await widgetPlaced(t, s, '#js-botcheck-slot', ['#js-send-application', '#js-change-email']);
      await s.save('19g-t-blocked-apply');

      await toPost(s);
      await s.until('#js-fill-open', 'the first step');
      await s.press('#js-fill-open', { wait: 300 });
      await s.type('#js-url', PAGE_URL);
      await s.press('#js-import', { wait: 400 });
      await answered(s, IMPORT, 1);
      t.eq([await s.text('#js-url-error'), await s.value('#js-url')], [NOT_CHECKED, PAGE_URL], `${f}: the import says the deck's sentence and keeps the link`);
      await s.press('#js-fill-cancel', { wait: 300 });
      const employer = `Bot Check ${unique('b')} Church`;
      await writeRole(s, employer, 'Organist', 'Leesburg');
      await s.press('#js-next', { wait: 400 });
      await answered(s, PUBLISH, 1);
      t.eq([await s.text('#js-post-problem'), await s.text('#js-review-org-name')], [NOT_CHECKED, employer], `${f}: Publish says the deck's sentence and keeps the role`);
      await s.save('19g-t-blocked-review');
      await pageClean(t, s, 'every blocked page');
    } finally {
      await s.close();
      files.remove();
    }
  }
};

main('botcheck-test', GROUPS);
