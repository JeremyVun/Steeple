#!/usr/bin/env node
/*
 * The browsing suite: the owner's rulings in design §9, asserted by real
 * presses (mouse on desktop frames, touch on phone frames) against the dev
 * server and the seeded API. Read tools/HARNESS.md first.
 *
 *   node tools/browse-test.mjs                    every group
 *   node tools/browse-test.mjs --group still,back some groups
 *   node tools/browse-test.mjs --list             the group names
 *
 * Expected rows and counts are worked out here from the API's own answer to
 * GET /api/v1/jobs, never from numbers written down. Exit code 1 on any
 * failed assertion.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { EXPECTED_401, FRAMES, ROOT, blockExternalProtocols, loadPuppeteer } from './driver.mjs';

const BASE = (process.env.STEEPLE_JOBS_BASE ?? 'http://localhost:5174').replace(/\/$/, '');
const API = (process.env.STEEPLE_API_ORIGIN ?? 'http://localhost:5300').replace(/\/$/, '');
const IMAGE = (process.env.STEEPLE_JOBS_IMAGE ?? 'http://localhost:8084').replace(/\/$/, '');
const API_START = process.env.STEEPLE_JOBS_API_START ?? '';
const SHOTS = path.join(ROOT, 'runs/browse-test');

const REGION = ['VA', 'DC', 'MD'];
const NEAR_KM = 50;
const MIN_TAP = 44;
const EXTERNAL = /\b(mailto|tel|sms):/i;

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/* The API limits anonymous reads to 120 a minute for each client address and
   trusts X-Forwarded-For from this machine, so each page the suite opens is a
   client of its own. Without this a full run is refused with 429s halfway. */
let clients = Math.floor(Math.random() * 60000);

function clientAddress() {
  clients += 1;
  return `10.${77 + Math.floor(clients / 65536) % 100}.${Math.floor(clients / 256) % 256}.${clients % 256}`;
}

const started = [];

async function answers(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2500), headers: { 'x-forwarded-for': clientAddress() } });
    return response.status < 500;
  } catch {
    return false;
  }
}

async function waitFor(url, seconds) {
  for (let i = 0; i < seconds * 2; i += 1) {
    if (await answers(url)) return true;
    await sleep(500);
  }
  return false;
}

function background(command, args, options, log) {
  const out = fs.openSync(log, 'a');
  const child = spawn(command, args, { ...options, detached: true, stdio: ['ignore', out, out] });
  child.unref();
  started.push(child);
}

/* The API is a background process that can be gone by the time a group runs. */
async function ensureServers() {
  if (!await answers(`${API}/api/v1/jobs`)) {
    if (!API_START) throw new Error(`no API at ${API}. Start it, or set STEEPLE_JOBS_API_START to the command that does (tools/HARNESS.md).`);
    console.log(`  (the API at ${API} was not answering; starting it)`);
    background('/bin/sh', ['-c', API_START], {}, path.join(os.tmpdir(), 'steeple-jobs-api.log'));
    if (!await waitFor(`${API}/api/v1/jobs`, 40)) throw new Error('the API did not come up');
  }
  if (!await answers(`${BASE}/`)) {
    if (!/localhost:5174$/.test(BASE)) throw new Error(`nothing at ${BASE}`);
    console.log(`  (the dev server at ${BASE} was not answering; starting it)`);
    background(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js')],
      { cwd: ROOT, env: { ...process.env, STEEPLE_API_ORIGIN: API } }, path.join(os.tmpdir(), 'steeple-jobs-vite.log'));
    if (!await waitFor(`${BASE}/`, 30)) throw new Error('the dev server did not come up');
  }
}

function stopStarted() {
  for (const child of started) {
    try { process.kill(-child.pid); } catch { /* already gone */ }
  }
}

const tally = [];
let current = null;

class Group {
  constructor(name) {
    this.name = name;
    this.passed = 0;
    this.failed = [];
    this.notes = [];
  }

  ok(condition, label, detail) {
    if (condition) { this.passed += 1; return true; }
    this.failed.push(label + (detail === undefined ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`));
    console.log(`  FAIL ${label}${detail === undefined ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
    return false;
  }

  eq(actual, expected, label) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    return this.ok(a === e, label, `got ${a}, wanted ${e}`);
  }

  near(actual, expected, tolerance, label) {
    return this.ok(Math.abs(actual - expected) <= tolerance, label, `got ${actual}, wanted ${expected} within ${tolerance}`);
  }

  note(text) { this.notes.push(text); }
}

let wire = null;

async function readWire() {
  const response = await fetch(`${API}/api/v1/jobs`, { headers: { 'x-forwarded-for': clientAddress() } });
  if (!response.ok) throw new Error(`GET /api/v1/jobs answered ${response.status}`);
  wire = await response.json();
  wire.placed = wire.items.filter((job) => !job.isRemote && job.place);
  wire.remote = wire.items.filter((job) => job.isRemote || !job.place);
  wire.bySlug = Object.fromEntries(wire.items.map((job) => [job.slug, job]));
}

const inRegion = (job) => REGION.includes(job.place.state);
const slugs = (jobs) => jobs.map((job) => job.slug).sort();
const townKeyOf = (job) => `${job.place.town} ${job.place.state}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function km(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/* Web Mercator, to say where a town must be drawn from the map's own centre
   and zoom, without asking the page. */
function project(lat, lng, zoom) {
  const size = 256 * 2 ** zoom;
  const sin = Math.sin(lat * Math.PI / 180);
  return { x: (lng + 180) / 360 * size, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size };
}

function pointOn(map, place) {
  const centre = project(map.centre[0], map.centre[1], map.zoom);
  const at = project(place.lat, place.lng, map.zoom);
  return { x: map.width / 2 + at.x - centre.x, y: map.height / 2 + at.y - centre.y };
}

let browser = null;

class Screen {
  constructor(page, frameName, group) {
    this.page = page;
    this.frameName = frameName;
    this.frame = FRAMES[frameName];
    this.t = group;
    this.consoleErrors = [];
    this.failedRequests = [];
    this.external = [];
    this.smallTaps = new Set();
    this.unlabelled = new Set();
    this.allow = [];
    this.where = '';
    this.rules = [];
    this.client = clientAddress();
  }

  get phone() { return this.frame.mobile; }

  async goto(address, options = {}) {
    this.where = address;
    const response = await this.page.goto((options.base ?? BASE) + address, { waitUntil: 'load', timeout: 30000 });
    if (options.wait !== false) await this.ready();
    return response;
  }

  async ready() {
    await this.page.waitForFunction(() => {
      const state = document.getElementById('js')?.getAttribute('data-board');
      return state === 'ready' || state === 'failed';
    }, { timeout: 15000 });
    await this.page.evaluate(() => document.fonts.ready);
    await this.settle(250);
  }

  async settle(ms = 140) {
    await this.page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
    await sleep(ms);
    await this.inspect();
  }

  /* Run after every press: what no screen may contain, whatever is being tested. */
  async inspect() {
    const found = await this.page.evaluate((minTap, phone) => {
      const shown = (el) => {
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
      };
      const say = (el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}.${String(el.className).split(/\s+/)[0]} "${(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 30)}"`;
      const html = document.documentElement.outerHTML;
      const external = /\b(mailto|tel|sms):/i.exec(html);
      const small = [];
      const bare = [];
      const foreign = (el) => !!el.closest('.js-sso__google, .js-signin__check, .leaflet-control-attribution');
      for (const el of document.body.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea')) {
        if (!shown(el) || foreign(el) || el.disabled) continue;
        const style = getComputedStyle(el);
        if (style.pointerEvents === 'none') continue;
        const name = el.getAttribute('aria-label') || (el.labels && el.labels[0] && el.labels[0].innerText) || el.innerText || el.getAttribute('title') || '';
        if (!name.trim()) bare.push(say(el));
        if (!phone) continue;
        const inline = el.tagName === 'A' && style.display === 'inline';
        if (inline) continue;
        const r = el.getBoundingClientRect();
        if (r.width < minTap - 0.5 || r.height < minTap - 0.5) small.push(`${say(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      return { external: external ? html.slice(Math.max(0, external.index - 60), external.index + 40) : null, small, bare };
    }, MIN_TAP, this.phone);
    if (found.external) this.external.push(`${this.where}: ${found.external}`);
    found.small.forEach((item) => this.smallTaps.add(item));
    found.bare.forEach((item) => this.unlabelled.add(item));
  }

  probe() { return this.page.evaluate(() => window.__probe()); }

  /* The map as drawn: centre and zoom from the probe, every mark measured from the page. */
  async map() {
    const probe = await this.probe();
    const drawn = await this.page.evaluate(() => {
      const el = document.getElementById('js-map');
      const box = el.getBoundingClientRect();
      const marks = [...el.querySelectorAll('.js-mk')].filter((mark) => mark.style.display !== 'none').map((mark) => {
        const r = mark.getBoundingClientRect();
        return { key: mark.getAttribute('data-key'), x: Math.round(r.left - box.left), y: Math.round(r.top - box.top), pinned: mark.classList.contains('is-pinned') };
      });
      return { marks, left: box.left, top: box.top, width: box.width, height: box.height };
    });
    return { centre: probe.mapCentre, zoom: probe.mapZoom, ...drawn, probe };
  }

  async point(selector, options = {}) {
    const at = await this.page.evaluate((sel, nth, scroll) => {
      const shown = [...document.querySelectorAll(sel)].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
      });
      const el = shown[nth];
      if (!el) return { error: 'not on the screen' };
      if (scroll) el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return { error: 'outside the viewport' };
      const top = document.elementFromPoint(x, y);
      if (!top || !(top === el || el.contains(top))) {
        return { error: `covered by ${top ? `${top.tagName.toLowerCase()}#${top.id}.${String(top.className).split(/\s+/)[0]}` : 'nothing'}` };
      }
      return { x, y };
    }, selector, options.nth ?? 0, options.scroll === true);
    if (at.error) throw new Error(`cannot press ${selector}: ${at.error}`);
    return at;
  }

  /* A real press where the element is drawn; it fails when something covers it. */
  async press(selector, options = {}) {
    const at = await this.point(selector, options);
    if (this.phone) await this.page.touchscreen.tap(at.x, at.y);
    else await this.page.mouse.click(at.x, at.y);
    this.where = `${this.where} > ${selector}`.slice(-160);
    await this.settle(options.wait ?? 140);
  }

  async key(name, wait = 140) {
    await this.page.keyboard.press(name);
    await this.settle(wait);
  }

  async back() {
    await this.page.evaluate(() => new Promise((resolve) => {
      window.addEventListener('popstate', () => resolve(), { once: true });
      window.history.back();
      setTimeout(resolve, 1500);
    }));
    await this.settle(200);
  }

  async reload() {
    const response = await this.page.reload({ waitUntil: 'load', timeout: 30000 });
    await this.ready();
    return response;
  }

  rows(scope = '#js-listwrap') {
    return this.page.evaluate((sel) => [...document.querySelectorAll(`${sel} .js-row`)]
      .filter((row) => row.getBoundingClientRect().height > 0).map((row) => row.getAttribute('data-role')), scope);
  }

  async count() {
    const text = await this.text('#js-count');
    const m = /^(\d+) roles?\b/.exec(text);
    return { text, n: m ? Number(m[1]) : /^No roles/.test(text) ? 0 : null };
  }

  text(selector) {
    return this.page.evaluate((sel) => {
      const el = document.querySelector(sel);
      return el ? el.innerText.trim().replace(/\s+/g, ' ') : null;
    }, selector);
  }

  exists(selector) {
    return this.page.evaluate((sel) => [...document.querySelectorAll(sel)].some((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }), selector);
  }

  rect(selector) {
    return this.page.evaluate((sel) => {
      const el = [...document.querySelectorAll(sel)].filter((one) => one.getBoundingClientRect().width > 0)[0];
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
    }, selector);
  }

  /* Pixels, taken once the screen has stopped changing. */
  async picture() {
    let last = await this.page.screenshot({ encoding: 'base64' });
    for (let i = 0; i < 12; i += 1) {
      await sleep(120);
      const next = await this.page.screenshot({ encoding: 'base64' });
      if (next === last) return next;
      last = next;
    }
    return last;
  }

  /* Design §9 behaviour 6: a press that changes nothing on screen is a fault. */
  async responds(label, act) {
    const before = await this.picture();
    await act();
    const after = await this.picture();
    this.t.ok(before !== after, `${this.frameName}: ${label} visibly responds`);
  }

  async save(name) {
    fs.mkdirSync(SHOTS, { recursive: true });
    await this.page.screenshot({ path: path.join(SHOTS, `${name}--${this.frameName}.png`) });
  }

  async close() {
    const t = this.t;
    const f = this.frameName;
    t.ok(this.external.length === 0, `${f}: no mailto:, tel: or sms: on any screen visited`, this.external[0]);
    const errors = this.consoleErrors.filter((line) => !this.allow.some((pattern) => pattern.test(line)));
    t.ok(errors.length === 0, `${f}: no console errors`, errors.slice(0, 3));
    t.ok(this.failedRequests.length === 0, `${f}: no failed requests`, this.failedRequests.slice(0, 3));
    t.ok(this.unlabelled.size === 0, `${f}: every control has a name`, [...this.unlabelled].slice(0, 5));
    if (this.phone) t.ok(this.smallTaps.size === 0, `${f}: tap targets are at least ${MIN_TAP}px`, [...this.smallTaps].slice(0, 6));
    const blocked = await this.page.evaluate(() => window.__blockedExternal || 0).catch(() => 0);
    t.ok(blocked === 0, `${f}: nothing tried to open a mail, phone or message link`, blocked);
    await this.page.browserContext().close().catch(() => {});
  }
}

async function open(frameName, address, group, options = {}) {
  const frame = FRAMES[frameName];
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const screen = new Screen(page, frameName, group);
  await blockExternalProtocols(page);
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const from = msg.location()?.url ?? '';
    if (EXPECTED_401.test(from.split('?')[0]) && /\b401\b/.test(msg.text())) return;
    screen.consoleErrors.push(`${msg.text().slice(0, 160)} (${from.slice(0, 100)})`);
  });
  page.on('pageerror', (err) => screen.consoleErrors.push(`pageerror: ${String(err.message).slice(0, 200)}`));
  page.on('requestfailed', (req) => {
    if (req.response() || /tile\.openstreetmap\.org/.test(req.url())) return;
    if (screen.allow.some((pattern) => pattern.test(req.url()))) return;
    screen.failedRequests.push(`${req.method()} ${req.url().slice(0, 140)} ${req.failure()?.errorText ?? ''}`);
  });
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    if (req.isInterceptResolutionHandled()) return;
    const url = req.url();
    const rule = screen.rules.filter((one) => one.match(url, req))[0];
    if (rule) {
      if (rule.once) screen.rules.splice(screen.rules.indexOf(rule), 1);
      if (rule.abort) req.abort('failed'); else req.respond(rule.answer);
      return;
    }
    if (/^https?:\/\/localhost[:/]/.test(url) && /\/api\//.test(url)) req.continue({ headers: { ...req.headers(), 'x-forwarded-for': screen.client } });
    else req.continue();
  });
  await page.setViewport({ width: frame.width, height: frame.height, deviceScaleFactor: 1, isMobile: frame.mobile, hasTouch: frame.mobile });
  await page.setCacheEnabled(false);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  if (options.before) await options.before(page, screen);
  if (address != null) await screen.goto(address, options);
  return screen;
}

const mark = (key) => `.js-mk[data-key="${key}"] .js-mk__hit`;
const row = (slug) => `#js-listwrap .js-row[data-role="${slug}"]`;

/* The marks other than the open role's own pin, as "key@x,y". */
function spots(map, pinKeys) {
  return map.marks.filter((m) => !(m.pinned || pinKeys.includes(m.key))).map((m) => `${m.key}@${m.x},${m.y}`).sort();
}

function still(t, label, before, after, pinKey) {
  const pins = [pinKey].concat(before.marks.concat(after.marks).filter((m) => m.pinned).map((m) => m.key)).filter(Boolean);
  const moved = JSON.stringify(before.centre) !== JSON.stringify(after.centre);
  t.ok(!moved, `${label}: the map's centre is unchanged`, `${before.centre} to ${after.centre}`);
  t.ok(before.zoom === after.zoom, `${label}: the map's zoom is unchanged`, `${before.zoom} to ${after.zoom}`);
  const was = spots(before, pins);
  const now = spots(after, pins);
  const gone = was.filter((m) => !now.includes(m));
  const come = now.filter((m) => !was.includes(m));
  t.ok(!gone.length && !come.length, `${label}: the marks are unchanged`, { gone, come });
}

const GROUPS = {};

GROUPS.fold = async (t) => {
  for (const [frame, least] of [['desktop', 10], ['phone', 9], ['narrow', 7]]) {
    const s = await open(frame, '/', t);
    const n = await s.page.evaluate(() => [...document.querySelectorAll('#js-listwrap .js-row')].filter((el) => {
      const r = el.getBoundingClientRect();
      if (!(r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth)) return false;
      const top = document.elementFromPoint(r.left + r.width / 2, r.bottom - 2);
      return !!top && el.contains(top);
    }).length);
    t.ok(n >= least, `${frame}: at least ${least} roles fully above the fold on arrival`, `${n}`);
    t.note(`${frame}: ${n} rows above the fold`);
    await s.close();
  }
};

function pickTownMark(map, clear) {
  return map.marks.filter((m) => /^town:/.test(m.key) && !m.pinned
    && m.x > clear.left && m.x < map.width - 30 && m.y > clear.top && m.y < map.height - clear.bottom)[0];
}

GROUPS.still = async (t) => {
  const area = wire.areas.map((a) => ({ a, n: wire.placed.filter((job) => job.place.areaKey === a.key).length }))
    .sort((x, y) => y.n - x.n);
  const big = area[0].a.key;
  const second = area[1].a.key;

  {
    const s = await open('desktop', '/', t);
    const base = await s.map();
    t.ok(base.marks.length > 3, 'desktop: the map shows marks on arrival', base.marks.length);

    await s.press(mark(`place:${big}`));
    still(t, 'desktop, area mark', base, await s.map());
    t.eq((await s.probe()).placeId, big, 'desktop, area mark: the list narrows to the area');
    t.eq(slugs(wire.placed.filter((job) => job.place.areaKey === big)), (await s.rows()).sort(), 'desktop, area mark: the rows are that area\'s roles and nothing after');

    await s.press('#js-out');
    still(t, 'desktop, count link', base, await s.map());
    t.eq((await s.probe()).placeId, 'va-dc-md', 'desktop, count link: back to the region');

    await s.press(`.js-band[data-id="${second}"]`, { scroll: true });
    still(t, 'desktop, area band', base, await s.map());
    t.eq((await s.probe()).placeId, second, 'desktop, area band: the list narrows to the area');

    await s.press('#js-mapout');
    still(t, 'desktop, "All of" pill', base, await s.map());
    t.eq((await s.probe()).placeId, 'va-dc-md', 'desktop, pill: back to the region');

    const town = pickTownMark(base, { left: 40, top: 70, bottom: 80 });
    if (t.ok(!!town, 'desktop: a town stands alone on the arrival map')) {
      await s.press(mark(town.key));
      still(t, 'desktop, town mark', base, await s.map());
      t.eq((await s.probe()).placeId, town.key, 'desktop, town mark: the list narrows to the town');
      await s.press('#js-mapout');
      still(t, 'desktop, pill out of a town', base, await s.map());
    }

    const sheetWidth = Math.min(440, Math.max(360, 0.3 * s.frame.width));
    const visible = wire.placed.filter(inRegion).filter((job) => {
      const at = pointOn(base, job.place);
      return at.x > sheetWidth + 60 && at.x < base.width - 60 && at.y > 80 && at.y < base.height - 100;
    });
    if (t.ok(visible.length >= 2, 'desktop: two roles whose towns the open role leaves in view', visible.length)) {
      const [one, two] = visible;
      await s.press(row(one.slug), { scroll: true });
      const opened = await s.map();
      still(t, 'desktop, row', base, opened, `town:${townKeyOf(one)}`);
      t.eq(opened.probe.openId, one.slug, 'desktop, row: the role opens');
      await s.press(row(two.slug), { scroll: true });
      still(t, 'desktop, second row', base, await s.map(), `town:${townKeyOf(two)}`);
      await s.press('#js-back');
      const closed = await s.map();
      still(t, 'desktop, Close', base, closed, `town:${townKeyOf(two)}`);
      t.eq(closed.probe.openId, null, 'desktop, Close: the role closes');
      await s.press('.js-mk.is-pinned .js-mk__hit');
      const again = await s.map();
      still(t, 'desktop, the role\'s pin', base, again, `town:${townKeyOf(two)}`);
      t.eq(again.probe.openId, two.slug, 'desktop, pin: the role opens');
      await s.key('Escape');
      still(t, 'desktop, Escape', base, await s.map(), `town:${townKeyOf(two)}`);
    }

    await s.press('#js-filters-open');
    await s.press('[data-act="filter-toggle"][data-key="fullTime"]');
    await s.press('#js-filters-done');
    const filtered = await s.map();
    t.eq(filtered.centre, base.centre, 'desktop, a filter: the map\'s centre is unchanged');
    t.eq(filtered.zoom, base.zoom, 'desktop, a filter: the map\'s zoom is unchanged');
    await s.press('[data-act="filter-remove"]');

    await s.goto('/');
    await s.press(mark(`place:${big}`));
    await s.press('.leaflet-control-zoom-in', { wait: 500 });
    await s.press('.leaflet-control-zoom-in', { wait: 500 });
    const zoomed = await s.map();
    t.eq(zoomed.zoom, base.zoom + 2, 'desktop: "+" twice zooms two levels');
    const inTown = pickTownMark(zoomed, { left: 40, top: 70, bottom: 80 });
    if (t.ok(!!inTown, 'desktop: town marks after zooming in')) {
      await s.press(mark(inTown.key));
      still(t, 'desktop, town mark after zooming', zoomed, await s.map());
      t.eq((await s.probe()).placeId, inTown.key, 'desktop, town mark after zooming: the list narrows');
      await s.press('#js-mapout');
      still(t, 'desktop, pill out of a zoomed town', zoomed, await s.map());
      t.eq((await s.probe()).placeId, big, 'desktop, pill out of a town: back to its area');
    }
    await s.close();
  }

  for (const frame of ['phone', 'narrow']) {
    const s = await open(frame, '/', t);
    await s.press('#js-view-map');
    const base = await s.map();
    t.ok(base.probe.mapShown && base.marks.length > 3, `${frame}: the map shows marks`, base.marks.length);

    await s.press(mark(`place:${big}`));
    still(t, `${frame}, area mark`, base, await s.map());
    t.eq((await s.probe()).placeId, big, `${frame}, area mark: the place is the area`);

    await s.press('#js-mapout');
    still(t, `${frame}, "All of" pill`, base, await s.map());
    t.eq((await s.probe()).placeId, 'va-dc-md', `${frame}, pill: back to the region`);

    await s.press('#js-view-list');
    await s.press(`.js-band[data-id="${second}"]`, { scroll: true });
    t.eq((await s.probe()).placeId, second, `${frame}, area band: the list narrows`);
    await s.press('#js-view-map');
    still(t, `${frame}, area band then Map`, base, await s.map());

    await s.press('#js-view-list');
    await s.press('#js-outrow');
    t.eq((await s.probe()).placeId, 'va-dc-md', `${frame}, "All of" row in the list: back to the region`);
    await s.press('#js-view-map');
    still(t, `${frame}, List and Map switch`, base, await s.map());

    const town = pickTownMark(base, { left: 30, top: 70, bottom: 140 });
    if (t.ok(!!town, `${frame}: a town stands alone on the map`)) {
      await s.press(mark(town.key));
      still(t, `${frame}, town mark`, base, await s.map());
      t.ok(await s.exists('#js-mapcard'), `${frame}, town mark: the card for the town shows`);
      const slug = (await s.rows('#js-mapcard'))[0];
      await s.press(`#js-mapcard .js-row[data-role="${slug}"]`);
      t.eq((await s.probe()).openId, slug, `${frame}, card row: the role opens`);
      await s.back();
      const after = await s.map();
      t.ok(after.probe.mapShown, `${frame}, Back from a role opened on the map: the map again`);
      still(t, `${frame}, row on the map and Back`, base, after, town.key);
      await s.press('#js-mapcard .js-iconbtn');
      still(t, `${frame}, closing the card`, base, await s.map(), town.key);
    }

    /* with no role selected, "+" zooms toward the focused area */
    await s.goto('/?view=map');
    await s.press(mark(`place:${big}`));
    for (let i = 0; i < 3; i += 1) await s.press('.leaflet-control-zoom-in', { wait: 500 });
    const zoomed = await s.map();
    t.eq(zoomed.zoom, base.zoom + 3, `${frame}: "+" three times zooms three levels`);
    const joined = zoomed.marks.filter((m) => /^cluster:/.test(m.key) && m.x > 30 && m.x < zoomed.width - 30 && m.y > 70 && m.y < zoomed.height - 140)[0];
    if (joined) {
      await s.press(mark(joined.key));
      still(t, `${frame}, joined mark`, zoomed, await s.map());
      t.eq((await s.probe()).placeKind, 'towns', `${frame}, joined mark: the list narrows to those towns`);
      await s.press('#js-mapout');
      still(t, `${frame}, pill out of joined towns`, zoomed, await s.map());
    } else t.note(`${frame}: no joined mark at zoom ${zoomed.zoom}; that press was not driven`);
    const inTown = pickTownMark(zoomed, { left: 30, top: 70, bottom: 140 });
    if (t.ok(!!inTown, `${frame}: town marks after zooming in`)) {
      await s.press(mark(inTown.key));
      still(t, `${frame}, town mark after zooming`, zoomed, await s.map());
      await s.press('#js-mapout');
      still(t, `${frame}, pill out of a zoomed town`, zoomed, await s.map());
    }
    await s.close();
  }
};

/* What is on screen with a role open, measured from the page. */
function roleLayout(s) {
  return s.page.evaluate(() => {
    const box = (id) => {
      const r = document.getElementById(id).getBoundingClientRect();
      return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) };
    };
    const map = document.getElementById('js-map');
    const pinned = map.querySelector('.js-mk.is-pinned');
    const hit = pinned && pinned.querySelector('.js-mk__hit');
    const tag = pinned && pinned.querySelector('.js-mk__tag');
    const rectOf = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    };
    const pin = rectOf(hit);
    const anchor = pinned ? pinned.getBoundingClientRect() : null;
    const onTop = pin ? document.elementFromPoint(pin.cx, pin.cy) : null;
    const covered = [];
    map.querySelectorAll('.js-mk:not(.is-pinned)').forEach((mk) => {
      const disc = mk.querySelector('.js-mk__disc');
      if (!disc || mk.style.display === 'none') return;
      const r = disc.getBoundingClientRect();
      if (!r.width) return;
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (top && top.closest('.js-mk.is-pinned')) covered.push(mk.getAttribute('data-key'));
    });
    const current = document.querySelector('#js-listwrap .js-row.is-current');
    const note = document.querySelector('#js-mapover .js-mapfoot > *');
    return {
      noteTop: note && note.getBoundingClientRect().height ? Math.round(note.getBoundingClientRect().top) : null,
      left: box('js-left'), sheet: box('js-sheet'), map: box('js-map'),
      pin, anchor: anchor ? { x: anchor.left, y: anchor.top } : null,
      pinOnTop: !!onTop && !!onTop.closest('.js-mk.is-pinned'),
      tag: tag && !pinned.classList.contains('is-bare') ? rectOf(tag) : null,
      tagText: tag ? [...tag.children].filter((el) => el.getBoundingClientRect().height > 0).map((el) => el.textContent) : [],
      brief: !!pinned && pinned.classList.contains('is-brief'),
      covered,
      currentRow: current ? current.getAttribute('data-role') : null,
    };
  });
}

/* One role opened from its row: the pin is in view and uncovered, nothing it
   stands near is hidden, and the map moved only if it had to and only as far. */
async function openAndJudge(s, t, job, label, clear) {
  const before = await s.map();
  const was = pointOn(before, job.place);
  await s.press(row(job.slug), { scroll: true });
  const after = await s.map();
  const now = await roleLayout(s);
  const pinKey = `town:${townKeyOf(job)}`;

  t.eq(after.probe.openId, job.slug, `${label}: the role opens`);
  t.eq(now.currentRow, job.slug, `${label}: its row is marked`);
  t.eq(after.zoom, before.zoom, `${label}: the map does not zoom`);
  if (!t.ok(!!now.pin, `${label}: the role has a pin on the map`)) return null;

  const under = now.noteTop == null ? 0 : now.map.bottom - now.noteTop;
  const zone = { left: now.map.left + clear.left, right: now.map.right, top: now.map.top + clear.top, bottom: now.map.bottom - clear.bottom - under };
  const failedBefore = t.failed.length;
  t.ok(now.pin.cx > zone.left && now.pin.cx < zone.right && now.pin.cy > zone.top && now.pin.cy < zone.bottom,
    `${label}: the pin is in the part of the map still in view`, { pin: [Math.round(now.pin.cx), Math.round(now.pin.cy)], zone });
  t.ok(now.pinOnTop, `${label}: nothing covers the pin`);
  t.ok(now.covered.length === 0, `${label}: the pin hides no other place's count`, now.covered);
  t.eq(now.tagText[0], `${job.place.town}, ${job.place.state}`, `${label}: the pin carries the town`);
  t.ok(now.brief || now.tagText[1] === job.employer.name, `${label}: the pin carries the employer when there is room`, now.tagText);
  if (now.tag) {
    t.ok(now.tag.left >= zone.left - 1 && now.tag.right <= zone.right + 1 && now.tag.top >= now.map.top && now.tag.bottom <= zone.bottom + 1,
      `${label}: the pin's name is whole and in view`, { tag: now.tag, zone });
  } else t.ok(false, `${label}: the pin's name is shown`);

  /* The least move: none on an axis where the town was already clear; where it
     was not, the town ends just inside the edge it was beyond. */
  const moved = { x: Math.round(pointOn(after, job.place).x - was.x), y: Math.round(pointOn(after, job.place).y - was.y) };
  const town = pointOn(after, job.place);
  const axis = (name, at, lo, hi, shift, landed) => {
    const slack = 70;
    if (at >= lo + slack && at <= hi - slack) {
      t.ok(shift === 0, `${label}: no move ${name} (the town was in view)`, shift);
    } else if (shift !== 0) {
      const edge = at < lo + slack ? lo : hi;
      t.ok(Math.abs(landed - edge) <= slack, `${label}: the move ${name} stops as soon as the pin is clear`, { landed: Math.round(landed), edge });
      t.ok((at < lo + slack) === (shift > 0), `${label}: the move ${name} is toward the town`, shift);
    }
  };
  axis('sideways', was.x, clear.left, before.width, moved.x, town.x);
  axis('up or down', was.y, clear.top, before.height - clear.bottom - under, moved.y, town.y);
  if (!moved.x && !moved.y) still(t, label, before, after, pinKey);
  if (t.failed.length > failedBefore) await s.save(`fail-${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`);
  return { moved, before, after, now };
}

GROUPS.role = async (t) => {
  {
    const s = await open('desktop', '/', t);
    const width = s.frame.width;
    const left0 = await s.rect('#js-left');
    t.eq([left0.x, left0.w], [0, 544], 'desktop: the list is the left 544px on arrival');
    const base = await s.map();

    const sample = base.marks.filter((m) => /^town:/.test(m.key))[0];
    if (sample) {
      const job = wire.placed.filter((j) => `town:${townKeyOf(j)}` === sample.key)[0];
      const at = pointOn(base, job.place);
      t.ok(Math.abs(at.x - sample.x) <= 1.5 && Math.abs(at.y - sample.y) <= 1.5, 'desktop: the suite places a town where the page draws it', { at, sample });
    }

    const panel = 432;
    const clear = { left: panel, top: 0, bottom: 0 };
    const order = (await s.rows()).map((slug) => wire.bySlug[slug]).filter((job) => !job.isRemote && job.place);
    t.ok(order.length === wire.placed.length, 'desktop: every placed role has a row on the region list', `${order.length} of ${wire.placed.length}`);
    let shifts = 0;
    let brief = 0;
    for (const job of order) {
      const seen = await openAndJudge(s, t, job, `desktop, ${job.place.town}`, clear);
      if (!seen) continue;
      if (seen.moved.x || seen.moved.y) shifts += 1;
      if (seen.now.brief) brief += 1;
      t.eq([seen.now.left.left, seen.now.left.width], [0, 544], `desktop, ${job.place.town}: the list keeps the left 544px`);
      t.eq([seen.now.sheet.left, seen.now.sheet.width], [545, panel], `desktop, ${job.place.town}: the role is a 432px panel beside the list`);
      t.eq(width - seen.now.sheet.right, 463, `desktop, ${job.place.town}: 463px of map stay in view`);
    }
    t.note(`desktop: ${order.length} roles opened from their rows; the map shifted for ${shifts}; ${brief} pins carry the town only`);
    t.ok(brief <= order.length / 4, 'desktop: most pins carry the employer as well as the town', brief);
    await s.save('role-sweep-last');

    await s.goto('/');
    const fresh = await s.map();
    const under = wire.placed.filter(inRegion).map((job) => ({ job, at: pointOn(fresh, job.place) }))
      .filter((c) => c.at.x > 20 && c.at.x < panel - 30 && c.at.y > 120 && c.at.y < fresh.height - 160)[0];
    if (t.ok(!!under, 'desktop: a role whose town starts under the role panel')) {
      const seen = await openAndJudge(s, t, under.job, 'desktop, covered pin', clear);
      t.ok(seen.moved.x > 0, 'desktop, covered pin: the map shifts sideways', seen.moved);
      t.eq(seen.moved.y, 0, 'desktop, covered pin: it does not shift up or down');
      t.eq(seen.after.centre[0], seen.before.centre[0], 'desktop, covered pin: latitude unchanged');
      t.near(pointOn(seen.after, under.job.place).x, panel + 44, 2, 'desktop, covered pin: the town lands 44px clear of the panel');
      await s.save('role-covered-pin');
    }

    await s.goto('/');
    await s.press('.leaflet-control-zoom-in', { wait: 500 });
    await s.press('.leaflet-control-zoom-in', { wait: 500 });
    const zoomed = await s.map();
    const above = wire.placed.filter(inRegion).map((job) => ({ job, at: pointOn(zoomed, job.place) }))
      .filter((c) => c.at.x > panel + 90 && c.at.x < zoomed.width - 90 && c.at.y < -30)
      .sort((a, b) => b.at.y - a.at.y)[0];
    if (t.ok(!!above, 'desktop: after "+" twice, a role whose town is above the map\'s top edge')) {
      const seen = await openAndJudge(s, t, above.job, 'desktop, pin above the edge', clear);
      t.eq(seen.moved.x, 0, 'desktop, pin above the edge: no sideways shift');
      t.ok(seen.moved.y > 0, 'desktop, pin above the edge: the map shifts down to it', seen.moved);
      t.eq(seen.after.centre[1], seen.before.centre[1], 'desktop, pin above the edge: longitude unchanged');
    }

    await s.press('#js-filters-open');
    t.eq((await s.rect('#js-left')).w, 544, 'desktop: the list keeps its width with Filters open');
    await s.key('Escape');
    await s.press('#js-where');
    t.eq((await s.rect('#js-left')).w, 544, 'desktop: the list keeps its width with the Where box open');
    await s.key('Escape');
    await s.close();
  }

  {
    const s = await open('laptop', '/', t);
    const left0 = await s.rect('#js-left');
    t.eq(left0.x, 0, 'laptop: the list is at the left');
    const order = (await s.rows()).map((slug) => wire.bySlug[slug]).filter((job) => !job.isRemote && job.place && inRegion(job));
    for (const job of order) {
      const before = await s.map();
      const failedBefore = t.failed.length;
      await s.press(row(job.slug), { scroll: true });
      const after = await s.map();
      const now = await roleLayout(s);
      const label = `laptop, ${job.place.town}`;
      t.eq(after.zoom, before.zoom, `${label}: the map does not zoom`);
      t.eq([now.left.left, now.left.width], [left0.x, left0.w], `${label}: the list keeps its place and width`);
      t.ok(now.sheet.left === now.map.left && now.sheet.right === now.map.right && now.sheet.bottom === now.map.bottom,
        `${label}: the role lies across the map's full width, at its foot`, now.sheet);
      t.ok(now.sheet.top - now.map.top >= 200, `${label}: at least 200px of map stay in view above the role`, now.sheet.top - now.map.top);
      if (!t.ok(!!now.pin, `${label}: the role has a pin`)) continue;
      t.ok(now.pin.cy > now.map.top && now.pin.bottom <= now.sheet.top && now.pin.cx > now.map.left && now.pin.cx < now.map.right,
        `${label}: the pin is in the map above the role`, { pin: now.pin, sheetTop: now.sheet.top });
      t.ok(now.pinOnTop, `${label}: nothing covers the pin`);
      t.ok(now.covered.length === 0, `${label}: the pin hides no other place's count`, now.covered);
      if (now.tag) {
        t.ok(now.tag.left >= now.map.left - 1 && now.tag.right <= now.map.right + 1 && now.tag.top >= now.map.top && now.tag.bottom <= now.sheet.top + 1,
          `${label}: the pin's name is whole and in view`, { tag: now.tag, sheetTop: now.sheet.top });
      } else t.ok(false, `${label}: the pin's name is shown`);
      const was = pointOn(before, job.place);
      const moved = { x: Math.round(pointOn(after, job.place).x - was.x), y: Math.round(pointOn(after, job.place).y - was.y) };
      const band = now.sheet.top - now.map.top;
      if (was.x > 80 && was.x < before.width - 80 && was.y > 130 && was.y < band - 110) {
        t.eq(moved, { x: 0, y: 0 }, `${label}: no move (the town was in view)`);
      }
      if (t.failed.length > failedBefore) await s.save(`fail-${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`);
    }
    await s.save('role-stacked-last');
    await s.close();
  }

  {
    const job = wire.placed[0];
    const s = await open('desktop', `/role/${job.slug}`, t);
    await s.page.emulateMediaType('print');
    await s.settle(200);
    const paper = await s.page.evaluate(() => {
      const shown = (el) => getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0;
      return {
        role: [...document.querySelectorAll('.js-role__title, #js-role-body')].every(shown),
        rest: [...document.querySelectorAll('#js-top, #js-brand, #js-head, #js-listwrap, .dm-map, #js-back, .js-act, .js-stick')].filter(shown).map((el) => el.id || el.className),
      };
    });
    t.ok(paper.role, 'printed, a role is its title, facts and text');
    t.eq(paper.rest, [], 'printed, nothing else is on the page');
    await s.page.emulateMediaType(null);
    await s.close();
  }
};

const SAME = ['placeId', 'filters', 'view', 'listScroll'];
const kept = (probe) => Object.fromEntries(SAME.map((key) => [key, probe[key]]));

/* A row that is wholly in view now, so pressing it does not scroll the list. */
function rowInView(s) {
  return s.page.evaluate(() => {
    const rows = [...document.querySelectorAll('#js-listwrap .js-row')].filter((el) => {
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) return false;
      /* An area band's 44px press area laps a few pixels over the rows beside it. */
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + 8);
      const foot = document.elementFromPoint(r.left + r.width / 2, r.bottom - 8);
      return !!top && !!foot && el.contains(top) && el.contains(foot);
    });
    const pick = rows[Math.floor(rows.length / 2)];
    return pick ? pick.getAttribute('data-role') : null;
  });
}

GROUPS.back = async (t) => {
  const big = wire.areas.map((a) => ({ a, n: wire.placed.filter((job) => job.place.areaKey === a.key).length })).sort((x, y) => y.n - x.n)[0].a.key;

  {
    const s = await open('desktop', '/?at=us&h=fullTime', t);
    const box = await s.rect('#js-listwrap');
    await s.page.mouse.move(box.x + 200, box.y + 300);
    await s.page.mouse.wheel({ deltaY: 420 });
    await s.settle(300);
    const before = await s.probe();
    t.ok(before.listScroll > 200, 'desktop: the list scrolled under the wheel', before.listScroll);
    t.eq([before.placeId, before.filters], ['us', ['Full-time']], 'desktop: the address set the place and the filter');
    const slug = await rowInView(s);
    await s.press(row(slug));
    const opened = await s.probe();
    t.eq(opened.openId, slug, 'desktop, from the list: the role opens');
    t.ok(opened.address.startsWith('/role/' + slug), 'desktop, from the list: the address is the role\'s', opened.address);
    t.ok(/at=us/.test(opened.address) && /h=fullTime/.test(opened.address), 'desktop: the role\'s address carries the place and filter', opened.address);
    await s.back();
    const after = await s.probe();
    t.eq(after.openId, null, 'desktop, Back: the role is closed');
    t.eq(kept(after), kept(before), 'desktop, Back from the list: place, filters and scroll are as they were');
    t.ok(after.rowMarked && after.rowInView && after.selectedId === slug, 'desktop, Back: the role just read is marked and in view', [after.rowMarked, after.rowInView]);
    t.ok(after.address.startsWith('/?at=us&h=fullTime'), 'desktop, Back: the address is the board\'s again', after.address);

    /* Close is the same step back, so Back after Close does not reopen the role */
    await s.press(row(slug));
    await s.press('#js-back');
    const closed = await s.probe();
    t.eq([closed.openId, kept(closed)], [null, kept(before)], 'desktop, Close: the same place, filters and scroll');
    await s.close();
  }

  {
    const s = await open('desktop', '/', t);
    const base = await s.map();
    await s.press(mark(`place:${big}`));
    const focused = await s.probe();
    const slug = (await s.rows())[2];
    await s.press(row(slug));
    t.eq((await s.probe()).openId, slug, 'desktop, from a focused area: the role opens');
    await s.back();
    const after = await s.map();
    t.eq([after.probe.openId, kept(after.probe)], [null, kept(focused)], 'desktop, Back from a role opened in a focused area: the area is still the place');
    t.eq(after.probe.focusMarks, `place:${big}`, 'desktop, Back: the area\'s mark is still the selected one');
    t.eq(after.zoom, base.zoom, 'desktop, Back: the map\'s zoom is as it was');

    await s.press('.js-mk.is-pinned .js-mk__hit');
    t.eq((await s.probe()).openId, slug, 'desktop, from the map: the pin opens its role');
    await s.back();
    const again = await s.probe();
    t.eq([again.openId, kept(again)], [null, kept(focused)], 'desktop, Back from a role opened on the map: place, filters and scroll');

    await s.back();
    const home = await s.map();
    t.eq(home.probe.placeId, 'va-dc-md', 'desktop, Back again: out of the area');
    await s.close();
  }

  {
    const s = await open('desktop', '/', t);
    const base = await s.map();
    await s.press('#js-where');
    await s.page.keyboard.type('hampton');
    await s.key('Enter', 400);
    const there = await s.map();
    t.eq(there.probe.placeId, 'hampton-roads', 'desktop: the Where box chose Hampton Roads');
    t.ok(JSON.stringify(there.centre) !== JSON.stringify(base.centre), 'desktop: a place chosen in the Where box moves the map');
    const slug = (await s.rows())[0];
    await s.press(row(slug));
    await s.back();
    const after = await s.map();
    t.eq(after.probe.placeId, 'hampton-roads', 'desktop, Back from a role: still Hampton Roads');
    t.eq(after.zoom, there.zoom, 'desktop, Back from a role: the map keeps the zoom the search gave it');
    await s.back();
    const home = await s.map();
    t.eq(home.probe.placeId, 'va-dc-md', 'desktop, Back across the search: the region again');
    /* Not to the pixel: the role just read keeps its pin, and the map keeps that pin clear of its edge. */
    t.eq(home.zoom, base.zoom, 'desktop, Back across the search: the map goes back to the region\'s zoom');
    t.ok(Math.abs(home.centre[0] - base.centre[0]) < 0.3 && Math.abs(home.centre[1] - base.centre[1]) < 0.3,
      'desktop, Back across the search: the map goes back to the region', [home.centre, base.centre]);
    await s.close();
  }

  for (const frame of ['phone', 'narrow']) {
    {
      const s = await open(frame, '/?h=fullTime', t);
      await s.page.evaluate(() => window.scrollTo(0, 640));
      await s.settle(200);
      const before = await s.probe();
      t.ok(before.listScroll > 600, `${frame}: the list is scrolled`, before.listScroll);
      const slug = await rowInView(s);
      await s.press(row(slug));
      const opened = await s.probe();
      t.eq(opened.openId, slug, `${frame}, from the list: the role opens`);
      t.eq(await s.page.evaluate(() => window.scrollY), 0, `${frame}: the role starts at its top`);
      await s.back();
      const after = await s.probe();
      t.eq([after.openId, kept(after)], [null, kept(before)], `${frame}, Back from the list: place, filters, list and scroll are as they were`);
      t.ok(after.rowMarked && after.rowInView, `${frame}, Back: the role just read is marked and in view`);

      await s.press(row(slug));
      await s.press('#js-back');
      const closed = await s.probe();
      t.eq([closed.openId, kept(closed)], [null, kept(before)], `${frame}, the role's back row: the same list and scroll`);
      await s.close();
    }

    {
      const s = await open(frame, '/?view=map&h=fullTime', t);
      const base = await s.map();
      const town = pickTownMark(base, { left: 30, top: 70, bottom: 140 });
      if (!t.ok(!!town, `${frame}: a town stands alone on the map`)) { await s.close(); continue; }
      await s.press(mark(town.key));
      const focused = await s.probe();
      const slug = (await s.rows('#js-mapcard'))[0];
      await s.press(`#js-mapcard .js-row[data-role="${slug}"]`);
      t.eq((await s.probe()).openId, slug, `${frame}, from the map: the role opens`);
      await s.back();
      const after = await s.map();
      t.eq([after.probe.openId, kept(after.probe)], [null, kept(focused)], `${frame}, Back from the map: place, filters and the map view are as they were`);
      t.eq(after.probe.view, 'map', `${frame}, Back from the map: still the map`);
      t.eq(after.probe.cardShows, slug, `${frame}, Back from the map: the card names the role just read`);
      still(t, `${frame}, Back from the map`, base, after, town.key);

      await s.press(`#js-mapcard .js-row[data-role="${slug}"]`);
      await s.press('#js-near');
      const near = await s.probe();
      t.ok(near.view === 'map' && near.placeKind === 'near' && near.pinInView === true, `${frame}: "Show on the map" goes to the map with the role's pin in view`, [near.view, near.placeKind, near.pinInView]);
      await s.back();
      t.eq((await s.probe()).openId, slug, `${frame}, Back from "Show on the map": the role again`);
      await s.close();
    }
  }
};

GROUPS.switch = async (t) => {
  for (const frame of ['phone', 'narrow']) {
    {
      const s = await open(frame, '/', t);
      await s.page.evaluate(() => window.scrollTo(0, 520));
      await s.settle(200);
      const slug = await rowInView(s);
      await s.press(row(slug));
      await s.back();
      const listed = await s.probe();
      t.ok(listed.selectedId === slug && listed.rowMarked, `${frame}: a role read from the list stays selected`);

      await s.press('#js-view-map');
      const onMap = await s.map();
      t.eq(onMap.probe.selectedId, slug, `${frame}, List to Map: the role is still selected`);
      t.eq(onMap.probe.cardShows, slug, `${frame}, List to Map: the map's card names it`);
      t.ok(onMap.marks.some((m) => m.pinned && m.key === `town:${townKeyOf(wire.bySlug[slug])}`), `${frame}, List to Map: its pin is on the map`);

      await s.press('#js-view-list');
      const again = await s.probe();
      t.eq(again.selectedId, slug, `${frame}, Map to List: the role is still selected`);
      t.ok(again.rowMarked && again.rowInView, `${frame}, Map to List: its row is marked and in view`, [again.rowMarked, again.rowInView]);
      t.near(again.listScroll, listed.listScroll, 1, `${frame}, Map to List: the list is where it was`);

      await s.press('#js-view-map');
      const back = await s.map();
      t.eq(back.probe.cardShows, slug, `${frame}, List to Map again: the card still names it`);
      still(t, `${frame}, List and Map with a role selected`, onMap, back);

      await s.press('#js-mapcard [data-act="deselect"]');
      const cleared = await s.probe();
      t.eq([cleared.selectedId, cleared.cardShows], [null, null], `${frame}: the card's close clears the selection`);
      await s.close();
    }

    {
      const s = await open(frame, '/?view=map', t);
      const base = await s.map();
      const town = pickTownMark(base, { left: 30, top: 70, bottom: 140 });
      if (!t.ok(!!town, `${frame}: a town stands alone on the map`)) { await s.close(); continue; }
      await s.press(mark(town.key));
      const slug = (await s.rows('#js-mapcard'))[0];
      await s.press(`#js-mapcard .js-row[data-role="${slug}"]`);
      await s.back();
      t.eq((await s.probe()).cardShows, slug, `${frame}: a role read from the map stays selected`);

      await s.press('#js-view-list');
      const listed = await s.probe();
      t.eq(listed.selectedId, slug, `${frame}, Map to List: the role chosen on the map is still selected`);
      t.ok(listed.rowMarked && listed.rowInView, `${frame}, Map to List: its row is marked and in view`, [listed.rowMarked, listed.rowInView]);

      await s.press('#js-view-map');
      const again = await s.map();
      t.eq(again.probe.cardShows, slug, `${frame}, List to Map: the card names it again`);
      still(t, `${frame}, Map, List, Map with a role chosen on the map`, base, again, town.key);
      await s.close();
    }
  }
};

GROUPS.empty = async (t) => {
  for (const frame of ['desktop', 'laptop', 'phone', 'narrow']) {
    const s = await open(frame, '/?debug=empty', t);
    t.eq(await s.text('#js-where'), 'Virginia, DC and Maryland', `${frame}: the heading names the region`);
    t.eq(await s.text('#js-count'), 'No roles posted yet', `${frame}: the count line says no roles are posted yet`);
    t.eq((await s.rows()).length, 0, `${frame}: there are no rows`);
    t.eq(await s.text('#js-empty-post'), 'Post a role for free', `${frame}: the list offers "Post a role for free"`);
    t.ok(!await s.exists('#js-filters-open'), `${frame}: no Filters button with nothing to filter`);
    t.ok(!await s.exists('#js-mapnote'), `${frame}: no note over the map`);
    if (s.phone) await s.press('#js-view-map');
    const map = await s.map();
    t.ok(map.probe.mapShown, `${frame}: the map is shown`);
    t.eq(map.marks.length, 0, `${frame}: the map has no marks`);
    /* Washington and Richmond are both inside the map: it shows the region. */
    for (const [name, lat, lng] of [['Washington', 38.9, -77.04], ['Richmond', 37.54, -77.44], ['Roanoke', 37.27, -79.94]]) {
      const at = pointOn(map, { lat, lng });
      t.ok(at.x > 0 && at.x < map.width && at.y > 0 && at.y < map.height, `${frame}: ${name} is on the empty map`, at);
    }
    t.ok(map.zoom >= 6 && map.zoom <= 8, `${frame}: the empty map is at the region's scale`, map.zoom);
    await s.save('empty');
    if (s.phone) await s.press('#js-view-list');
    await s.press('#js-empty-post');
    t.eq((await s.probe()).screen, 'post', `${frame}: "Post a role for free" goes to posting`);
    await s.close();
  }
};

const PASTORS = ['seniorPastor', 'associatePastor'];
const SCHOOLS = { any: ['schoolK6', 'school712', 'schoolK12'], k6: ['schoolK6', 'schoolK12'], 712: ['school712', 'schoolK12'] };

const RULES = {
  role: (key) => (job) => (key === 'interimPastor'
    ? job.roleType === 'interimPastor' || (job.employment === 'interim' && PASTORS.includes(job.roleType))
    : job.roleType === key),
  hours: (key) => (job) => job.employment === key,
  employer: (key) => (job) => job.employer.kind === key,
  school: (grades) => (job) => (grades.length ? grades : ['any']).some((g) => SCHOOLS[g].includes(job.employer.kind)),
  pay: () => (job) => !!job.pay,
  housing: () => (job) => job.housing === true,
  tradition: (name) => (job) => job.employer.tradition === name,
};

/* The region's list under a filter: its matching roles, then the matching
   roles elsewhere, then the matching remote roles; the count is the first. */
async function judgeBoard(s, t, label, test) {
  const here = wire.placed.filter(inRegion).filter(test);
  const all = wire.items.filter(test);
  const rows = await s.rows();
  const count = await s.count();
  t.eq(rows.slice().sort(), slugs(all), `${label}: the rows are exactly the roles that match`);
  t.eq(count.n, here.length, `${label}: the count line agrees with the region's rows (${count.text})`);
  t.eq(new Set(rows).size, rows.length, `${label}: no role is listed twice`);
  return { here, all };
}

const chip = (group, key) => `#js-filters [data-act="filter-toggle"][data-group="${group}"][data-key="${key}"]`;

GROUPS.filters = async (t) => {
  const everything = () => true;
  const present = (field) => [...new Set(wire.items.map(field))];

  {
    const s = await open('desktop', '/', t);
    await judgeBoard(s, t, 'desktop, no filter', everything);
    await s.press('#js-filters-open');
    t.ok(await s.exists('#js-filters'), 'desktop: Filters opens the panel');

    for (const key of present((job) => job.roleType)) {
      await s.press(chip('role', key), { scroll: true });
      const got = await judgeBoard(s, t, `desktop, role ${key}`, RULES.role(key));
      t.ok(got.all.length > 0 && got.all.length < wire.items.length, `desktop, role ${key}: the list is narrowed`, got.all.length);
      await s.press(chip('role', key), { scroll: true });
    }
    await judgeBoard(s, t, 'desktop, role filters removed', everything);

    await s.press(chip('role', 'interimPastor'), { scroll: true });
    const interim = (await s.rows()).map((slug) => wire.bySlug[slug]);
    t.ok(interim.length > 0 && interim.every((job) => job.roleType === 'interimPastor' || PASTORS.includes(job.roleType)),
      'desktop, "Interim pastor": every row is a pastor\'s post', interim.map((job) => job.roleType));
    t.ok(interim.every((job) => job.roleType === 'interimPastor' || job.employment === 'interim'), 'desktop, "Interim pastor": every row is an interim post');
    await s.press(chip('role', 'interimPastor'), { scroll: true });

    t.eq(await s.page.evaluate(() => [...document.querySelectorAll('#js-filters [data-group="hours"]')].map((el) => el.innerText.trim())),
      ['Full-time', 'Part-time', 'Interim', 'Bivocational', 'Contract'], 'desktop: the five employment chips');
    for (const key of ['fullTime', 'partTime', 'interim', 'bivocational', 'contract']) {
      await s.press(chip('hours', key), { scroll: true });
      const got = await judgeBoard(s, t, `desktop, employment ${key}`, RULES.hours(key));
      t.ok(got.all.length > 0, `desktop, employment ${key}: the seed has such roles`);
      await s.press(chip('hours', key), { scroll: true });
    }

    for (const key of ['pay', 'housing']) {
      await s.press(`#js-filters [data-act="filter-flag"][data-key="${key}"]`, { scroll: true });
      await judgeBoard(s, t, `desktop, ${key}`, RULES[key]());
      await s.press(`#js-filters [data-act="filter-flag"][data-key="${key}"]`, { scroll: true });
    }

    for (const key of ['church', 'denomination', 'seminaryCollege', 'missionBoard', 'nonprofit']) {
      await s.press(chip('employer', key), { scroll: true });
      await judgeBoard(s, t, `desktop, employer ${key}`, RULES.employer(key));
      await s.press(chip('employer', key), { scroll: true });
    }

    /* Christian schools, then its grades */
    const grade = (key) => `#js-filters [data-act="filter-grade"][data-key="${key}"]`;
    await s.press(chip('employer', 'school'), { scroll: true });
    const schools = await judgeBoard(s, t, 'desktop, Christian schools', RULES.school([]));
    t.ok(schools.all.length > 0, 'desktop, Christian schools: the seed has school roles');
    await s.press(grade('k6'));
    await judgeBoard(s, t, 'desktop, Christian schools K–6', RULES.school(['k6']));
    await s.press(grade('712'));
    await judgeBoard(s, t, 'desktop, Christian schools K–6 and 7–12', RULES.school(['k6', '712']));
    await s.press(grade('k6'));
    const upper = await judgeBoard(s, t, 'desktop, Christian schools 7–12', RULES.school(['712']));
    t.ok(upper.all.length < schools.all.length, 'desktop, a grade narrows Christian schools', [upper.all.length, schools.all.length]);
    t.eq(await s.text('.js-active__chip'), 'Christian schools, 7–12', 'desktop: the chip under the header names the grade');
    await s.press(chip('employer', 'school'));
    await judgeBoard(s, t, 'desktop, Christian schools removed', everything);
    await s.press(grade('k6'));
    await judgeBoard(s, t, 'desktop, a grade pressed first selects Christian schools with it', RULES.school(['k6']));
    await s.press(chip('employer', 'school'));

    const traditions = present((job) => job.employer.tradition).filter(Boolean);
    t.eq((await s.page.evaluate(() => [...document.querySelectorAll('#js-tradition option')].map((o) => o.value))).slice(1).sort(), traditions.slice().sort(),
      'desktop: the tradition list is the traditions on the board');
    for (const name of traditions.slice(0, 3)) {
      await s.page.select('#js-tradition', name);
      await s.settle();
      await judgeBoard(s, t, `desktop, tradition ${name}`, RULES.tradition(name));
    }
    await s.page.select('#js-tradition', '');
    await s.settle();
    await judgeBoard(s, t, 'desktop, tradition removed', everything);

    await s.press(chip('role', 'youth'), { scroll: true });
    await s.press(chip('role', 'children'), { scroll: true });
    const either = (job) => job.roleType === 'youth' || job.roleType === 'children';
    await judgeBoard(s, t, 'desktop, two roles', either);
    await s.press(chip('hours', 'partTime'), { scroll: true });
    const both = (job) => either(job) && job.employment === 'partTime';
    const narrowed = await judgeBoard(s, t, 'desktop, two roles and part-time', both);
    const done = await s.text('#js-filters-done');
    t.eq(done, narrowed.here.length ? `Show ${narrowed.here.length} role${narrowed.here.length === 1 ? '' : 's'}` : done, 'desktop: the panel\'s button states the count');
    t.eq(await s.text('#js-filters-open'), 'Filters 3', 'desktop: the Filters button counts the filters on');
    await s.press('#js-filters-done');
    t.ok(!await s.exists('#js-filters'), 'desktop: the panel\'s button closes it');
    if (narrowed.here.length <= 8) {
      t.eq(await s.page.evaluate(() => document.querySelectorAll('#js-listwrap .js-band:not(.js-band--still)').length), 0,
        'desktop: a filtered list of eight or fewer is not cut into areas');
    }

    await s.press('.js-active__chip[data-group="hours"]');
    await judgeBoard(s, t, 'desktop, part-time removed by its chip', either);
    await s.press('.js-active__chip[data-key="youth"]');
    await judgeBoard(s, t, 'desktop, youth removed by its chip', (job) => job.roleType === 'children');
    await s.press('.js-active__chip');
    await judgeBoard(s, t, 'desktop, last chip removed', everything);
    t.ok(!await s.exists('.js-active'), 'desktop: no chips left under the header');

    /* Clear filters */
    await s.press('#js-filters-open');
    await s.press(chip('role', 'worship'), { scroll: true });
    await s.press('#js-filters [data-act="filter-flag"][data-key="pay"]', { scroll: true });
    await s.press('#js-filters [data-act="filters-clear"]');
    await judgeBoard(s, t, 'desktop, Clear filters', everything);

    const none = present((job) => job.roleType).map((role) => ({ role, n: wire.items.filter((job) => job.roleType === role && job.housing === true).length })).filter((c) => c.n === 0)[0];
    if (none) {
      await s.press(chip('role', none.role), { scroll: true });
      await s.press('#js-filters [data-act="filter-flag"][data-key="housing"]', { scroll: true });
      t.eq((await s.rows()).length, 0, 'desktop, filters nothing matches: no rows');
      t.eq(await s.text('#js-count'), 'No roles', 'desktop, filters nothing matches: the count says so');
      t.eq(await s.text('.js-empty__say'), 'No roles match these filters anywhere.', 'desktop, filters nothing matches: the list says so');
      t.eq(await s.text('#js-filters-done'), 'No roles match', 'desktop, filters nothing matches: the panel\'s button says so');
      await s.press('#js-filters [data-act="filters-close"]');
      await s.press('.js-empty [data-act="filters-clear"]');
      await judgeBoard(s, t, 'desktop, "Clear filters" in the empty list', everything);
    }

    const big = wire.areas.map((a) => ({ a, n: wire.placed.filter((job) => job.place.areaKey === a.key).length })).sort((x, y) => y.n - x.n)[0].a;
    await s.goto(`/?at=${big.key}&h=fullTime`);
    const inArea = wire.placed.filter((job) => job.place.areaKey === big.key && job.employment === 'fullTime');
    const inRegionToo = wire.placed.filter(inRegion).filter((job) => job.employment === 'fullTime');
    t.eq((await s.rows()).sort(), slugs(inArea), 'desktop, an area with a filter: only that area\'s matching roles');
    t.eq(await s.text('#js-count'), `${inArea.length} roles, of ${inRegionToo.length} in Virginia, DC and Maryland`, 'desktop, an area with a filter: the count line');
    await s.reload();
    t.eq((await s.rows()).sort(), slugs(inArea), 'desktop: a filtered place survives a reload');
    await s.close();
  }

  for (const frame of ['phone', 'narrow']) {
    const s = await open(frame, '/', t);
    await s.press('#js-filters-open');
    t.ok(await s.exists('#js-filters'), `${frame}: Filters opens the panel`);
    await s.press(chip('hours', 'contract'), { scroll: true });
    await s.press('#js-filters [data-act="filter-flag"][data-key="pay"]', { scroll: true });
    const test = (job) => job.employment === 'contract' && !!job.pay;
    const want = wire.placed.filter(inRegion).filter(test).length;
    await s.press('#js-filters-done', { scroll: true });
    t.ok(!await s.exists('#js-filters'), `${frame}: the panel closes`);
    await judgeBoard(s, t, `${frame}, contract with pay stated`, test);
    t.ok(want > 0, `${frame}: the seed has contract roles that state pay`);
    await s.press('.js-active__chip[data-group="hours"]');
    await judgeBoard(s, t, `${frame}, contract removed by its chip`, (job) => !!job.pay);
    await s.press('.js-active__chip');
    await judgeBoard(s, t, `${frame}, filters removed`, everything);
    await s.close();
  }

  {
    /* The seed has no interim post outside the pastorate, so the board is given one. */
    const odd = wire.placed.filter(inRegion).filter((job) => !PASTORS.includes(job.roleType) && job.roleType !== 'interimPastor' && job.employment !== 'interim')[0];
    const body = JSON.stringify({ ...wire, placed: undefined, remote: undefined, bySlug: undefined,
      items: wire.items.map((job) => (job.slug === odd.slug ? { ...job, employment: 'interim' } : job)) });
    const s = await open('desktop', '/', t, { before: (page, screen) => screen.rules.push({
      match: (url) => /\/api\/v1\/jobs(\?|$)/.test(url), answer: { status: 200, contentType: 'application/json', body } }) });
    await s.press('#js-filters-open');
    await s.press(chip('role', 'interimPastor'), { scroll: true });
    const listed = await s.rows();
    t.ok(listed.length > 0 && !listed.includes(odd.slug), `desktop, "Interim pastor": an interim ${odd.roleType} is not listed`, odd.slug);
    await s.press(chip('role', 'interimPastor'), { scroll: true });
    await s.press(chip('hours', 'interim'), { scroll: true });
    t.ok((await s.rows()).includes(odd.slug), `desktop, employment Interim: an interim ${odd.roleType} is listed`);
    await s.close();
  }

  for (const frame of Object.keys(FRAMES)) {
    const s = await open(frame, '/', t);
    await s.press('#js-filters-open');
    const cut = await s.page.evaluate(() => {
      const body = document.querySelector('.js-filters__body').getBoundingClientRect();
      return [...document.querySelectorAll('#js-filters .js-chip, #js-filters select, #js-filters legend')]
        .filter((el) => { const r = el.getBoundingClientRect(); return r.left < body.left - 0.5 || r.right > body.right + 0.5; })
        .map((el) => el.innerText || el.id);
    });
    t.eq(cut, [], `${frame}: no filter runs past the side of its panel`);
    await s.close();
  }
};

async function typeWhere(s, text) {
  if (!await s.exists('#js-where-input')) await s.press('#js-where');
  await s.page.evaluate(() => { const input = document.getElementById('js-where-input'); input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); });
  await s.page.keyboard.type(text);
  await s.settle(80);
  return s.page.evaluate(() => [...document.querySelectorAll('#js-suggest .js-suggest__item')].map((el) => [el.children[0].innerText, el.children[1].innerText]));
}

const rolesWord = (n) => `${n} role${n === 1 ? '' : 's'}`;

GROUPS.where = async (t) => {
  const { INSTITUTIONS } = await import('../src/data/institutions.js');
  const areaCount = (key) => wire.placed.filter((job) => job.place.areaKey === key).length;
  const near = (point) => wire.placed.filter((job) => km(point, job.place) <= NEAR_KM);

  for (const frame of ['desktop', 'phone']) {
    const s = await open(frame, '/', t);
    const base = s.phone ? null : await s.map();

    await s.press('#js-where');
    t.eq(await s.page.evaluate(() => document.activeElement && document.activeElement.id), 'js-where-input', `${frame}: the Where box takes the typing`);
    const offered = await s.page.evaluate(() => [...document.querySelectorAll('#js-suggest .js-suggest__item')].map((el) => [el.children[0].innerText, el.children[1].innerText]));
    t.eq(offered[0], ['Anywhere in the United States', rolesWord(wire.placed.length)], `${frame}: the first offer is the whole country, with its count`);
    const expected = wire.areas.map((a) => [a.name, areaCount(a.key)]).concat([['Virginia, DC and Maryland', wire.placed.filter(inRegion).length]])
      .filter((p) => p[1] > 1).sort((a, b) => b[1] - a[1]).map((p) => [p[0], rolesWord(p[1])]);
    t.eq(offered.slice(1).map((o) => o.join('|')).sort(), expected.map((o) => o.join('|')).sort(), `${frame}: then each place with more than one role, with its count`);

    /* Escape, and a press elsewhere, close it and change nothing */
    await s.key('Escape');
    t.ok(!await s.exists('#js-where-input') && (await s.probe()).placeId === 'va-dc-md', `${frame}: Escape closes the Where box and keeps the place`);
    await s.press('#js-where');
    if (s.phone) {
      /* the only bare part of a phone's first screen: between the wordmark and the header items */
      const gap = await s.page.evaluate(() => {
        const mark = document.querySelector('#js-top .js-wordmark').getBoundingClientRect();
        const item = document.querySelector('#js-top .js-navlink').getBoundingClientRect();
        return { x: (mark.right + item.left) / 2, y: mark.top + mark.height / 2, width: item.left - mark.right };
      });
      t.ok(gap.width >= 6, 'phone: the wordmark and the header items do not touch', gap.width);
      await s.page.touchscreen.tap(gap.x, gap.y);
      await s.settle(200);
    } else await s.press('#js-brand', { wait: 200 });
    t.ok(!await s.exists('#js-where-input') && (await s.probe()).screen === 'browse', `${frame}: a press outside closes the Where box`);

    const area = wire.areas.filter((a) => areaCount(a.key) > 1 && /^[A-Z][a-z]+ area$/.test(a.name))[0];
    const word = area.name.split(' ')[0];
    const areaOffers = await typeWhere(s, word.slice(0, 4).toLowerCase());
    t.ok(areaOffers.some((o) => o[0] === area.name && o[1] === rolesWord(areaCount(area.key))), `${frame}: typing "${word.slice(0, 4).toLowerCase()}" offers ${area.name} with its count`, areaOffers);
    await s.press(`#js-suggest .js-suggest__item:nth-of-type(1)`, { nth: areaOffers.findIndex((o) => o[0] === area.name), wait: 400 });
    const inArea = await s.probe();
    t.eq(inArea.placeId, area.key, `${frame}: choosing it makes it the place`);
    t.eq((await s.rows()).sort(), slugs(wire.placed.filter((job) => job.place.areaKey === area.key)), `${frame}: the list is that area's roles`);
    t.eq(await s.text('#js-where'), area.name, `${frame}: the heading is the area`);
    if (base) {
      const there = await s.map();
      t.ok(JSON.stringify(there.centre) !== JSON.stringify(base.centre), 'desktop: a place chosen in the Where box moves the map to it');
      for (const job of wire.placed.filter((j) => j.place.areaKey === area.key)) {
        const at = pointOn(there, job.place);
        t.ok(at.x > 20 && at.x < there.width - 20 && at.y > 20 && at.y < there.height - 20, `desktop: ${job.place.town} is on the map after choosing ${area.name}`, at);
      }
      /* the way back out is a press, so it does not move the map */
      await s.press('#js-out');
      still(t, 'desktop, the count link out of a searched place', there, await s.map());
    } else await s.press('#js-outrow');
    t.eq((await s.probe()).placeId, 'va-dc-md', `${frame}: the way out leads back to the region`);

    const town = Object.values(Object.fromEntries(wire.placed.filter(inRegion).map((job) => [townKeyOf(job), job])))
      .map((job) => ({ job, n: wire.placed.filter((j) => townKeyOf(j) === townKeyOf(job)).length })).sort((a, b) => b.n - a.n)[0].job;
    const townOffers = await typeWhere(s, town.place.town.slice(0, 5).toLowerCase());
    const townName = `${town.place.town}, ${town.place.state}`;
    const nearTown = near(town.place);
    t.ok(townOffers.some((o) => o[0] === townName && o[1] === `${rolesWord(nearTown.length)} nearby`), `${frame}: typing a town offers it with the roles nearby`, townOffers);
    await s.press('#js-suggest .js-suggest__item', { nth: townOffers.findIndex((o) => o[0] === townName), wait: 400 });
    const atTown = await s.probe();
    t.eq(atTown.placeId, `near:town:${townKeyOf(town)}`, `${frame}: choosing the town makes "near it" the place`);
    t.eq(await s.text('#js-where'), `Near ${townName}`, `${frame}: the heading says near the town`);
    const townRows = await s.rows();
    t.eq(townRows.slice().sort(), slugs(nearTown), `${frame}: the list is the roles within 50 km`);
    t.eq(townKeyOf(wire.bySlug[townRows[0]]), townKeyOf(town), `${frame}: nearest first`);
    await s.reload();
    t.eq((await s.probe()).placeId, `near:town:${townKeyOf(town)}`, `${frame}: "near a town" survives a reload`);
    if (s.phone) await s.press('#js-outrow'); else await s.press('#js-mapout');
    t.eq((await s.probe()).placeId, 'va-dc-md', `${frame}: "All of Virginia, DC and Maryland" leads back out`);

    const stateOffers = await typeWhere(s, 'md');
    const inState = wire.areas.filter((a) => a.states.includes('MD')).map((a) => a.name).concat(['Virginia, DC and Maryland']);
    t.eq(stateOffers.map((o) => o[0]).sort(), inState.slice().sort(), `${frame}: typing a state offers the places in it`);
    const maryland = wire.areas.filter((a) => a.states.length === 1 && a.states[0] === 'MD')[0];
    await s.press('#js-suggest .js-suggest__item', { nth: stateOffers.findIndex((o) => o[0] === maryland.name), wait: 400 });
    t.eq((await s.probe()).placeId, maryland.key, `${frame}: choosing one makes it the place`);
    t.ok((await s.rows()).every((slug) => wire.bySlug[slug].place.state === 'MD'), `${frame}: every row is in Maryland`);

    const inst = INSTITUTIONS.map((i) => ({ i, n: near(i).length })).filter((c) => c.n > 0)[0].i;
    const instOffers = await typeWhere(s, inst.name.split(' ')[0].toLowerCase());
    t.ok(instOffers.some((o) => o[0] === inst.name && o[1] === `${inst.city}, ${inst.state}`), `${frame}: typing a college offers it with its town`, instOffers);
    await s.press('#js-suggest .js-suggest__item', { nth: instOffers.findIndex((o) => o[0] === inst.name), wait: 400 });
    t.eq(await s.text('#js-where'), `Near ${inst.name}`, `${frame}: the heading says near the college`);
    t.eq((await s.rows()).sort(), slugs(near(inst)), `${frame}: the list is the roles within 50 km of it`);
    t.ok((await s.probe()).address.includes('at=near:inst:'), `${frame}: the address names the college`);

    /* Remote, from a focused place: back to the region, at the Remote group */
    const remoteOffers = await typeWhere(s, 'remote');
    t.eq(remoteOffers[0], ['Remote roles', `${rolesWord(wire.remote.length)}, at the end of the list`], `${frame}: typing "remote" offers the remote roles`);
    await s.key('Enter', 400);
    const remote = await s.probe();
    t.eq(remote.placeId, 'va-dc-md', `${frame}: Remote leads to the region's list`);
    t.ok(!await s.exists('#js-where-input'), `${frame}: the Where box closes`);
    const band = await s.page.evaluate((phone) => {
      const el = document.getElementById('js-remote');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const top = phone ? document.getElementById('js-head').getBoundingClientRect().bottom : document.getElementById('js-listwrap').getBoundingClientRect().top;
      const rows = [];
      for (let next = el.nextElementSibling; next; next = next.nextElementSibling) next.querySelectorAll('.js-row').forEach((row) => rows.push(row.getAttribute('data-role')));
      return { text: el.innerText.replace(/\s+/g, ' ').trim(), fromTop: Math.round(r.top - top), inView: r.top >= top - 1 && r.bottom <= window.innerHeight, rows };
    }, s.phone);
    if (t.ok(!!band, `${frame}: the list has a Remote group`)) {
      t.eq(band.text, `Remote, with no fixed workplace ${wire.remote.length}`, `${frame}: the Remote group's band`);
      t.ok(band.inView, `${frame}: the list is scrolled to the Remote group`, band);
      t.eq(band.rows.sort(), slugs(wire.remote), `${frame}: the Remote group holds the remote roles`);
    }

    await typeWhere(s, 'anywhere');
    await s.key('Enter', 400);
    const nation = await s.probe();
    t.eq(nation.placeId, 'us', `${frame}: "Anywhere in the United States" is the whole country`);
    t.eq((await s.count()).n, wire.placed.length, `${frame}: the country's count is every placed role`);
    t.eq((await s.rows()).sort(), slugs(wire.items), `${frame}: the country's list is every role`);
    await s.press('.js-band[data-id="va-dc-md"]', { scroll: true });
    t.eq((await s.probe()).placeId, 'va-dc-md', `${frame}: the region's band leads back from the country`);
    await s.back();
    t.eq((await s.probe()).placeId, 'us', `${frame}: Back returns to the country`);
    const home = await typeWhere(s, 'virg');
    t.ok(home.some((o) => o[0] === 'Virginia, DC and Maryland'), `${frame}: typing the region's name offers it`, home);
    await s.key('Escape');

    const two = await typeWhere(s, 'a');
    if (two.length > 2) {
      await s.key('ArrowDown', 60);
      await s.key('ArrowDown', 60);
      await s.key('ArrowUp', 60);
      t.eq(await s.page.evaluate(() => [...document.querySelectorAll('#js-suggest .js-suggest__item')].findIndex((el) => el.classList.contains('is-active'))), 1,
        `${frame}: the arrow keys move through the offers`);
      await s.key('Enter', 400);
      t.ok(!await s.exists('#js-where-input'), `${frame}: Enter chooses the offer the arrows are on`);
      t.eq(await s.text('#js-where'), /^Anywhere/.test(two[1][0]) ? 'United States' : /, [A-Z]{2}$/.test(two[1][0]) || INSTITUTIONS.some((i) => i.name === two[1][0]) ? `Near ${two[1][0]}` : two[1][0],
        `${frame}: the heading is the offer chosen`);
    }

    await s.goto('/');
    const unknown = await typeWhere(s, 'Zzyzx Springs');
    t.eq(unknown, [['Zzyzx Springs', 'Find this town']], `${frame}: unknown text gets one offer to find the town`);
    s.rules.push({ once: true, match: (url) => /\/api\/v1\/jobs\/where\?/.test(url), answer: { status: 404, contentType: 'application/problem+json', body: '{"status":404,"code":"not_found"}' } });
    s.allow.push(/jobs\/where/, /404/);
    await s.key('Enter', 500);
    t.eq(await s.text('#js-suggest'), 'We couldn’t find that town. Check the spelling, or try a state.', `${frame}: a town that cannot be found says so in the box`);
    t.ok(await s.exists('#js-where-input') && (await s.probe()).placeId === 'va-dc-md', `${frame}: the box stays open and the place is unchanged`);
    await s.page.keyboard.press('Backspace');
    await s.settle(80);
    t.eq((await s.page.evaluate(() => [...document.querySelectorAll('#js-suggest .js-suggest__item')].map((el) => el.children[1].innerText))), ['Find this town'],
      `${frame}: typing again brings the offer back`);
    await s.key('Enter', 700);
    const found = await s.probe();
    t.ok(found.placeKind === 'near' && /^Near .+, [A-Z]{2}$/.test(found.place), `${frame}: a town the API finds becomes "near" it`, found.place);
    t.ok(found.address.includes('at=near:at:'), `${frame}: its address carries the point and the name`, found.address);
    const label = found.place;
    await s.reload();
    t.eq((await s.probe()).place, label, `${frame}: a looked-up town survives a reload without asking again`);
    await s.save('where-lookup');
    await s.close();
  }

  for (const frame of Object.keys(FRAMES)) {
    const s = await open(frame, '/', t);
    await s.press('#js-where');
    const hint = await s.page.evaluate(() => {
      const input = document.getElementById('js-where-input');
      const pen = document.createElement('canvas').getContext('2d');
      pen.font = `${getComputedStyle(input, '::placeholder').fontSize} ${getComputedStyle(input).fontFamily}`;
      return { text: pen.measureText(input.placeholder).width, room: input.clientWidth };
    });
    t.ok(hint.text <= hint.room, `${frame}: the hint in the Where box is read whole`, hint);
    await s.close();
  }
};

function addressCases() {
  const big = wire.areas.map((a) => ({ a, n: wire.placed.filter((job) => job.place.areaKey === a.key).length })).sort((x, y) => y.n - x.n)[0].a;
  const job = wire.placed.filter((j) => j.place.areaKey === big.key && j.employment === 'fullTime')[1];
  const see = (fields) => (p) => Object.entries(fields).filter(([key, value]) => JSON.stringify(p[key]) !== JSON.stringify(value)).map(([key]) => `${key}=${JSON.stringify(p[key])}`);
  return [
    { address: '/', want: see({ screen: 'browse', placeId: 'va-dc-md', openId: null }), rows: true },
    { address: `/?at=${big.key}&h=fullTime&role=${job.slug}`, want: see({ screen: 'browse', placeId: big.key, filters: ['Full-time'], selectedId: job.slug, openId: null }), rows: true },
    { address: '/?at=us&r=youth,children&pay=1', want: see({ placeId: 'us', filters: ['Youth and students', 'Children', 'Pay stated'] }), rows: true },
    { address: '/?view=map', want: (p) => (p.layout === 'phone' ? see({ view: 'map', mapShown: true })(p) : see({ mapShown: true })(p)) },
    { address: `/role/${job.slug}`, want: see({ screen: 'browse', openId: job.slug }), title: job.title },
    { address: `/role/${job.slug}?at=${big.key}&h=fullTime`, want: see({ openId: job.slug, placeId: big.key, filters: ['Full-time'] }), title: job.title },
    { address: `/role/${job.slug}/apply`, want: see({ screen: 'apply' }), text: ['.js-h1', 'Apply on Steeple'] },
    { address: '/post', want: see({ screen: 'post' }), text: ['.js-office__title', 'Post a role'] },
    { address: '/applied', want: see({ screen: 'applied', step: 'signin' }), text: ['.js-office__title', 'Roles you applied for'] },
    { address: '/posted', want: see({ screen: 'posted', step: 'signin' }), text: ['.js-office__title', 'Roles you posted'] },
    { address: '/posted/4f5d1c1e-0000-4000-8000-000000000001', want: see({ screen: 'posted' }), text: ['.js-office__title', 'Roles you posted'] },
    { address: '/posted/4f5d1c1e-0000-4000-8000-000000000001/applications/4f5d1c1e-0000-4000-8000-000000000002', want: see({ screen: 'posted' }), text: ['.js-office__title', 'Roles you posted'] },
  ];
}

async function judgeAddress(s, t, c, label, probed) {
  const here = () => s.page.evaluate(() => window.location.pathname + window.location.search);
  const look = async (when) => {
    t.eq(await here(), c.address, `${label} ${when}: the address is kept`);
    if (probed) {
      const wrong = c.want(await s.probe());
      t.ok(wrong.length === 0, `${label} ${when}: the screen is the one the address names`, wrong);
    }
    if (c.rows) t.ok((await s.rows()).length > 0, `${label} ${when}: roles are listed`);
    if (c.text) t.eq(await s.text(c.text[0]), c.text[1], `${label} ${when}: its heading`);
    if (c.title) t.ok((await s.page.title()).startsWith(c.title), `${label} ${when}: the tab is titled with the role`, await s.page.title());
  };
  const first = await s.goto(c.address, { base: s.base });
  t.eq(first.status(), 200, `${label}: answers 200`);
  await look('loaded directly');
  const again = await s.reload();
  t.eq(again.status(), 200, `${label}: answers 200 on reload`);
  await look('after a reload');
}

async function judgeLegal(s, t, label) {
  for (const [address, heading] of [['/terms.html', /Terms/], ['/privacy.html', /Privacy/]]) {
    const response = await s.goto(address, { base: s.base, wait: false });
    t.eq(response.status(), 200, `${label} ${address}: answers 200`);
    const h1 = await s.text('h1');
    t.ok(heading.test(h1 || ''), `${label} ${address}: is the legal page`, h1);
    t.ok(/job|role/i.test(await s.text('body')), `${label} ${address}: has the job board's section`);
    await s.inspect();
    const reloaded = await s.page.reload({ waitUntil: 'load' });
    t.eq(reloaded.status(), 200, `${label} ${address}: answers 200 on reload`);
  }
}

GROUPS.addresses = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const s = await open(frame, null, t);
    s.base = BASE;
    for (const c of addressCases()) await judgeAddress(s, t, c, `${frame} ${c.address.slice(0, 44)}`, true);
    await judgeLegal(s, t, frame);

    await s.goto('/?goto=/applied');
    t.eq((await s.probe()).address, '/applied', `${frame}: goto leads to a known address`);
    await s.goto('/?goto=https://example.org/&at=us');
    t.eq((await s.probe()).address, '/?at=us', `${frame}: goto ignores an address that is not this site's`);
    await s.goto('/?goto=//example.org/posted');
    t.eq((await s.probe()).address, '/', `${frame}: goto ignores a host slipped in as a path`);
    await s.close();
  }
};

GROUPS.states = async (t) => {
  const job = wire.placed.filter(inRegion)[3];
  const fail = { status: 503, contentType: 'application/problem+json', body: '{"status":503}' };
  const isBoard = (url) => /\/api\/v1\/jobs(\?|$)/.test(url);
  const isDetail = (url) => url.includes(`/api/v1/jobs/${job.slug}`);

  for (const frame of ['desktop', 'phone']) {
    {
      const s = await open(frame, null, t);
      s.allow.push(/503/, /api\/v1\/jobs/);
      s.rules.push({ once: true, match: isBoard, answer: fail });
      await s.goto('/');
      t.eq((await s.probe()).board, 'failed', `${frame}: a failed read is known as one`);
      t.eq(await s.text('.js-empty__say'), 'The roles could not be loaded.', `${frame}: the list says the roles could not be loaded`);
      t.eq(await s.text('#js-count'), '', `${frame}: no count is claimed`);
      t.ok(!await s.exists('#js-mapnote'), `${frame}: the map makes no claim either`);
      await s.save('load-failed');
      await s.responds('"Try again" after a failed read', async () => { await s.press('.js-empty [data-act="reload"]', { wait: 600 }); });
      t.eq((await s.probe()).board, 'ready', `${frame}: "Try again" reads the board`);
      t.eq((await s.rows()).length, wire.items.length, `${frame}: the roles are listed after the retry`);
      await s.close();
    }

    {
      const s = await open(frame, '/', t);
      s.allow.push(/503/, /api\/v1\/jobs/);
      s.rules.push({ once: true, match: isDetail, answer: fail });
      await s.press(row(job.slug), { scroll: true, wait: 500 });
      t.eq(await s.text('#js-role-body'), 'The rest of this role could not be loaded. Try again', `${frame}: the role says its text could not be loaded`);
      t.eq(await s.text('.js-role__title'), job.title, `${frame}: the role still shows what the list knew`);
      await s.save('role-failed');
      await s.press('#js-role-body [data-act="role-retry"]', { wait: 600 });
      const body = await s.text('#js-role-body');
      t.ok(body.length > 80 && /Posted /.test(body), `${frame}: "Try again" brings the role's text`, body.slice(0, 60));
      await s.close();
    }

    {
      const s = await open(frame, '/', t);
      s.allow.push(/404/, /api\/v1\/jobs/);
      s.rules.push({ match: isDetail, answer: { status: 404, contentType: 'application/problem+json', body: '{"status":404}' } });
      await s.press(row(job.slug), { scroll: true, wait: 500 });
      t.eq(await s.text('#js-role-body'), 'This role is no longer listed.', `${frame}: a role that has gone says so`);
      t.ok(!await s.exists('#js-apply'), `${frame}: a role that has gone cannot be applied for`);
      await s.save('role-gone');
      await s.close();
    }

    {
      const s = await open(frame, null, t);
      s.allow.push(/404/, /api\/v1\/jobs/);
      await s.goto('/role/no-such-role-000000');
      t.eq(await s.text('#js-sheet .js-h1'), 'This role is no longer listed', `${frame}: an unlisted role's address says so`);
      t.ok(/filled|closing date/.test(await s.text('#js-sheet .js-lead')), `${frame}: and says why that happens`);
      await s.save('role-missing');
      await s.press('#js-sheet [data-act="home"]');
      const home = await s.probe();
      t.eq([home.address, home.openId], ['/', null], `${frame}: "Browse roles" leads to the board`);
      await s.close();
    }
  }
};

const HEADER = ['.js-wordmark', '[data-act="applied"].js-navlink', '[data-act="posted"].js-navlink', '[data-act="post"].js-navpost'];

function headerSpots(s) {
  return s.page.evaluate((selectors) => selectors.map((sel) => {
    const shown = [...document.querySelectorAll(sel)].filter((el) => el.getBoundingClientRect().width > 0);
    if (shown.length !== 1) return `${shown.length} drawn`;
    const r = shown[0].getBoundingClientRect();
    return [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(',');
  }), HEADER);
}

GROUPS.header = async (t) => {
  const job = wire.placed.filter(inRegion)[2];
  for (const frame of ['desktop', 'laptop', 'phone', 'narrow']) {
    const s = await open(frame, '/', t);
    s.allow.push(/404/);
    const first = await headerSpots(s);
    t.ok(first.every((spot) => /,/.test(spot)), `${frame}: the wordmark and the three header items are each drawn once`, first);
    const check = async (label) => {
      await s.page.evaluate(() => window.scrollTo(0, 0));
      t.eq(await headerSpots(s), first, `${frame}, ${label}: the header items are where they were`);
    };
    for (const address of ['/?at=us', `/role/${job.slug}`, `/role/${job.slug}/apply`, '/post', '/applied', '/posted', '/role/no-such-role-000000', '/?debug=empty']) {
      await s.goto(address);
      await check(address);
    }
    await s.goto('/');
    await s.press('#js-filters-open');
    await check('Filters open');
    await s.key('Escape');
    await s.press('#js-where');
    await check('the Where box open');
    await s.key('Escape');
    if (s.phone) {
      await s.press('#js-view-map');
      await check('the map');
    }
    await s.press(HEADER[1]);
    await check('after pressing "Roles you applied for"');
    t.eq(await s.page.evaluate((sel) => document.querySelector(sel + ':not([hidden])') && [...document.querySelectorAll(sel)].filter((el) => el.getBoundingClientRect().width > 0)[0].getAttribute('aria-current'), HEADER[1]), 'page',
      `${frame}: the current header item is marked, not removed`);
    await s.press(HEADER[2]);
    await check('after pressing "Roles you posted"');
    await s.press(HEADER[3]);
    await check('after pressing "Post a role"');
    await s.press(HEADER[0]);
    await check('after pressing the wordmark');
    t.eq((await s.probe()).screen, 'browse', `${frame}: the wordmark leads to the board`);
    await s.close();
  }
};

/* A mark that can be pressed where it is drawn, and is not the place already chosen. */
async function freeMark(s) {
  const key = await s.page.evaluate(() => {
    const box = document.getElementById('js-map').getBoundingClientRect();
    const free = [...document.querySelectorAll('#js-map .js-mk:not(.is-pinned):not(.is-focus)')].filter((mk) => {
      const hit = mk.querySelector('.js-mk__hit');
      if (!hit || mk.style.display === 'none') return false;
      const r = hit.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      if (x < box.left + 30 || x > box.right - 30 || y < box.top + 30 || y > box.bottom - 30) return false;
      const top = document.elementFromPoint(x, y);
      return !!top && hit.contains(top);
    })[0];
    return free ? free.getAttribute('data-key') : null;
  });
  if (!key) throw new Error('no mark on the map can be pressed');
  return mark(key);
}

/* Every kind of control is pressed once and must change what is on screen. */
GROUPS.responds = async (t) => {
  const big = wire.areas.map((a) => ({ a, n: wire.placed.filter((job) => job.place.areaKey === a.key).length })).sort((x, y) => y.n - x.n)[0].a.key;
  for (const frame of ['desktop', 'phone']) {
    const s = await open(frame, '/', t);
    const r = (label, selector, options) => s.responds(label, () => s.press(selector, options));

    await r('the Where box', '#js-where');
    await s.responds('typing in the Where box', async () => { await s.page.keyboard.type('ric'); await s.settle(); });
    await r('a Where offer', '#js-suggest .js-suggest__item', { wait: 400 });
    if (s.phone) await r('"All of" row', '#js-outrow'); else await r('the count link', '#js-out');
    await r('Filters', '#js-filters-open');
    await r('a filter chip', chip('role', 'worship'), { scroll: true });
    await r('a second filter chip', chip('hours', 'fullTime'), { scroll: true });
    await r('"Pay stated"', '#js-filters [data-act="filter-flag"][data-key="pay"]', { scroll: true });
    await r('"Christian schools"', chip('employer', 'school'), { scroll: true });
    await r('a grade', '#js-filters [data-act="filter-grade"][data-key="k6"]', { scroll: true });
    await s.responds('the tradition list', async () => {
      await s.page.select('#js-tradition', await s.page.evaluate(() => document.querySelector('#js-tradition option:nth-child(2)').value));
      await s.settle();
    });
    await r('"Clear filters"', '#js-filters [data-act="filters-clear"]');
    await r('a filter chip again', chip('hours', 'partTime'), { scroll: true });
    await r('the panel\'s Show button', '#js-filters-done', { scroll: true });
    await r('a chip under the header', '.js-active__chip');
    await r('an area band', `.js-band[data-id="${big}"]`, { scroll: true });
    if (s.phone) {
      await r('Map', '#js-view-map');
      await r('"All of" pill', '#js-mapout');
      await r('a mark', await freeMark(s));
      await r('zoom in', '.leaflet-control-zoom-in', { wait: 500 });
      await r('zoom out', '.leaflet-control-zoom-out', { wait: 500 });
      await r('List', '#js-view-list');
      await r('"All of" row', '#js-outrow');
    } else {
      await r('"All of" pill', '#js-mapout');
      await r('a mark', await freeMark(s));
      await r('zoom in', '.leaflet-control-zoom-in', { wait: 500 });
      await r('zoom out', '.leaflet-control-zoom-out', { wait: 500 });
      await r('the count link', '#js-out');
      /* a town's way out is its area; the note is on the region's map */
      while ((await s.probe()).placeId !== 'va-dc-md') await r('the count link, a step further out', '#js-out');
      await r('the note\'s link to the remote roles', '#js-mapnote a');
      await s.page.evaluate(() => { document.getElementById('js-listwrap').scrollTop = 0; });
    }
    const slug = (await s.rows())[1];
    await r('a row', row(slug), { scroll: true, wait: 400 });
    if (s.phone) {
      await r('the role\'s place', '#js-near', { wait: 400 });
      await r('the card\'s row', `#js-mapcard .js-row`, { wait: 400 });
    } else {
      const other = (await s.rows())[4];
      await r('another row', row(other), { scroll: true, wait: 400 });
    }
    await r('"Send to someone"', '#js-send', { scroll: true });
    await r('"Copy link"', '#js-send-copy');
    t.eq(await s.text('#js-send-copy'), 'Link copied', `${frame}: "Copy link" says the link was copied`);
    await r('"Print"', '#js-send-print');
    t.eq(await s.text('#js-send-print'), 'Print window opened', `${frame}: "Print" says what it did`);
    await r('"Email it"', '#js-send-email');
    const draft = await s.text('#js-send-draft');
    t.ok(/Paste this into an email/.test(draft) && draft.includes('/role/'), `${frame}: "Email it" lays out the message on the page`, draft);
    t.ok((await s.probe()).sendInView, `${frame}: the message is wholly in view`);
    await r('"Copy message"', '#js-send-draft-copy');
    t.eq(await s.text('#js-send-draft-copy'), 'Message copied', `${frame}: "Copy message" says it was copied`);
    await r('"Other ways to send"', '#js-send-draft-back');
    await r('"Send to someone" again closes the menu', '#js-send');
    await r('"Apply on Steeple"', '#js-apply', { scroll: true, wait: 300 });
    t.eq((await s.probe()).screen, 'apply', `${frame}: Apply leads to applying`);
    await r('"Back to the role"', '#js-back', { wait: 300 });
    t.ok(!!(await s.probe()).openId, `${frame}: back from applying is the role`);
    await r('Close', '#js-back', { scroll: true, wait: 300 });
    await s.goto('/');
    await r('the list\'s "Post a role for free"', '.js-foot [data-act="post"]', { scroll: true });
    await r('"Already posted?"', '.js-office__go [data-act="posted"]');
    await r('"Roles you applied for"', HEADER[1]);
    await r('"Post a role"', HEADER[3]);
    await r('the wordmark', HEADER[0]);
    await s.close();
  }
};

const focused = (s) => s.page.evaluate(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const style = getComputedStyle(el);
  const box = el.closest('.js-where__box');
  const ring = (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2)
    || (!!box && getComputedStyle(box).boxShadow !== 'none');
  const r = el.getBoundingClientRect();
  /* A ring drawn outside a box that clips its contents is a ring nobody sees. */
  const reach = box ? 0 : parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
  let cut = null;
  for (let up = el.parentElement; up && up !== document.documentElement && !cut; up = up.parentElement) {
    const clip = getComputedStyle(up);
    if (!/(auto|scroll|hidden|clip)/.test(clip.overflowX + clip.overflowY)) continue;
    const edge = up.getBoundingClientRect();
    if (r.left - reach < edge.left - 0.5 || r.right + reach > edge.right + 0.5) cut = up.id || String(up.className).split(/\s+/)[0];
  }
  return {
    cut,
    id: el.id, act: el.getAttribute('data-act'), role: el.getAttribute('data-role'), key: el.getAttribute('data-key'),
    cls: String(el.className).split(/\s+/)[0], tag: el.tagName.toLowerCase(), n: el.getAttribute('data-suite'), ring,
    inView: r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth,
    mark: el.closest('.js-mk') ? el.closest('.js-mk').getAttribute('data-key') : null,
    within: ['js-sheet', 'js-filters', 'js-listwrap', 'js-head', 'js-map'].filter((id) => document.getElementById(id) && document.getElementById(id).contains(el))[0] || null,
    pressed: el.getAttribute('aria-pressed'),
  };
});

async function tabTo(s, test, limit = 90) {
  for (let i = 0; i < limit; i += 1) {
    await s.page.keyboard.press('Tab');
    const at = await focused(s);
    if (at && test(at)) return at;
  }
  return null;
}

/* Tab through the whole screen once; every control drawn must take the
   focus, and show that it has it. */
async function tabThrough(s, t, label) {
  const total = await s.page.evaluate(() => {
    let n = 0;
    for (const el of document.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea')) {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (!r.width || !r.height || style.visibility === 'hidden' || el.disabled || el.closest('.leaflet-control-attribution')) continue;
      n += 1;
      el.setAttribute('data-suite', String(n));
    }
    if (document.activeElement) document.activeElement.blur();
    return n;
  });
  const seen = new Set();
  const dull = [];
  const clipped = [];
  const lost = [];
  for (let i = 0; i < total + 12; i += 1) {
    await s.page.keyboard.press('Tab');
    const at = await focused(s);
    if (!at) continue;
    if (at.n) seen.add(at.n);
    if (!at.ring) dull.push(`${at.tag}#${at.id}.${at.cls}`);
    if (at.cut) clipped.push(`${at.tag}#${at.id}.${at.cls} by ${at.cut}`);
    if (!at.inView) lost.push(`${at.tag}#${at.id}.${at.cls}`);
  }
  const missed = await s.page.evaluate((got) => [...document.querySelectorAll('[data-suite]')].filter((el) => !got.includes(el.getAttribute('data-suite')))
    .map((el) => `${el.tagName.toLowerCase()}#${el.id}.${String(el.className).split(/\s+/)[0]} "${(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 24)}"`), [...seen]);
  t.ok(missed.length === 0, `${label}: Tab reaches every one of the ${total} controls`, missed.slice(0, 6));
  t.ok(dull.length === 0, `${label}: each shows a focus ring`, [...new Set(dull)].slice(0, 6));
  t.ok(clipped.length === 0, `${label}: no focus ring is cut off at its sides`, [...new Set(clipped)].slice(0, 8));
  t.ok(lost.length === 0, `${label}: the focused control is on screen`, [...new Set(lost)].slice(0, 6));
}

GROUPS.keys = async (t) => {
  const s = await open('desktop', '/', t);
  await tabThrough(s, t, 'the board');

  await s.goto('/');
  const onRow = await tabTo(s, (at) => at.cls === 'js-row');
  if (t.ok(!!onRow, 'Tab reaches a role\'s row')) {
    await s.save('focus-row');
    await s.key('Enter', 400);
    const inRole = await focused(s);
    t.eq((await s.probe()).openId, onRow.role, 'Enter on a row opens the role');
    t.eq(inRole && inRole.within, 'js-sheet', 'opening a role moves the focus into it');
    await tabThrough(s, t, 'a role open');
    await s.page.evaluate(() => document.getElementById('js-back').focus());
    const toSend = await tabTo(s, (at) => at.id === 'js-send', 20);
    t.ok(!!toSend, 'Tab reaches "Send to someone" inside the role');
    await s.key('Enter');
    t.ok(await s.exists('#js-send-menu'), 'Enter opens the Send menu');
    t.eq((await focused(s))?.id, 'js-send', 'the focus stays on "Send to someone"');
    await s.key('Tab', 60);
    t.eq((await focused(s))?.id, 'js-send-copy', 'the next Tab is the menu\'s first choice');
    await s.key('Enter');
    t.eq(await s.text('#js-send-copy'), 'Link copied', 'Enter on "Copy link" copies it');
    t.eq((await focused(s))?.id, 'js-send-copy', 'the focus stays on the choice just pressed');
    await s.key('Escape');
    t.ok(!await s.exists('#js-send-menu') && !!(await s.probe()).openId, 'Escape closes the Send menu and leaves the role open');
    t.eq((await focused(s))?.id, 'js-send', 'the focus returns to "Send to someone"');
    await s.key('Escape', 400);
    t.eq((await s.probe()).openId, null, 'Escape closes the role');
    const backOnRow = await focused(s);
    t.ok(!!backOnRow && backOnRow.role === onRow.role, 'the focus returns to the role\'s row', backOnRow);
  }

  /* Filters, by keyboard */
  await s.goto('/');
  t.ok(!!await tabTo(s, (at) => at.id === 'js-filters-open', 12), 'Tab reaches Filters');
  await s.key('Enter');
  t.ok(await s.exists('#js-filters'), 'Enter opens Filters');
  t.eq((await focused(s))?.within, 'js-filters', 'opening Filters moves the focus into the panel');
  await tabThrough(s, t, 'Filters open');
  await s.page.evaluate(() => document.querySelector('#js-filters [data-act="filters-close"]').focus());
  const onChip = await tabTo(s, (at) => at.act === 'filter-toggle' && at.key === 'youth', 12);
  t.ok(!!onChip, 'Tab reaches a filter chip');
  await s.key('Space');
  const pressed = await focused(s);
  t.ok(!!pressed && pressed.key === 'youth' && pressed.pressed === 'true', 'Space turns the chip on and the focus stays on it', pressed);
  await s.save('focus-chip');
  t.eq((await s.probe()).filters, ['Youth and students'], 'the filter is on');
  await s.key('Escape');
  t.ok(!await s.exists('#js-filters'), 'Escape closes Filters');
  t.eq((await focused(s))?.id, 'js-filters-open', 'the focus returns to the Filters button');
  t.eq((await s.probe()).filters, ['Youth and students'], 'Escape keeps the filter that was set');
  const onPill = await tabTo(s, (at) => at.act === 'filter-remove', 6);
  t.ok(!!onPill, 'Tab reaches the chip under the header');
  await s.key('Enter');
  t.eq((await s.probe()).filters, [], 'Enter on it removes the filter');

  await s.goto('/');
  t.ok(!!await tabTo(s, (at) => at.id === 'js-where', 8), 'Tab reaches the Where box');
  await s.key('Enter');
  t.eq((await focused(s))?.id, 'js-where-input', 'Enter opens it for typing');
  t.ok((await focused(s))?.ring, 'the open Where box shows it has the focus');
  await s.key('Escape');
  t.eq((await focused(s))?.id, 'js-where', 'Escape closes it and the focus returns to it');
  await s.key('Enter');
  await s.page.keyboard.type('balt');
  await s.key('Enter', 400);
  t.eq((await s.probe()).placeId, 'baltimore', 'typing and Enter chooses a place');
  t.eq((await focused(s))?.id, 'js-where', 'after choosing, the focus is on the Where box');

  await s.goto('/');
  const onMark = await tabTo(s, (at) => !!at.mark && /^place:/.test(at.mark));
  if (t.ok(!!onMark, 'Tab reaches a mark on the map')) {
    t.ok(onMark.ring, 'the mark shows a focus ring');
    await s.save('focus-mark');
    await s.key('Enter');
    t.eq(`place:${(await s.probe()).placeId}`, onMark.mark, 'Enter on a mark narrows the list to it');
    const after = await focused(s);
    t.eq(after && after.mark, onMark.mark, 'the focus stays on that mark');
  }
  await s.close();

  const p = await open('phone', '/', t);
  const slug = (await p.rows())[1];
  await p.press(row(slug));
  t.eq((await focused(p))?.id, 'js-back', 'phone: an opened role has the focus on its way back');
  await p.back();
  const again = await focused(p);
  t.ok(!!again && again.role === slug, 'phone: Back returns the focus to the row', again);
  await p.close();
};

GROUPS.signin = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const s = await open(frame, '/', t);
    await s.press(HEADER[1]);
    t.eq((await s.probe()).step, 'signin', `${frame}: "Roles you applied for" asks for sign-in`);
    t.eq(await s.text('#js-sheet .js-h1'), 'Sign in to see them', `${frame}: the panel's heading`);
    if (!t.ok(await s.exists('#js-devsign'), `${frame}: the dev server shows its sign-in form`)) { await s.close(); continue; }

    await s.press('#js-devsign-go', { scroll: true });
    t.eq(await s.text('#js-signin .js-q__error'), 'Enter an email address.', `${frame}: an empty address is refused in words`);

    await s.press('#js-devsign-email', { scroll: true });
    await s.page.keyboard.type('browse-suite@example.org');
    await s.press('#js-devsign-name', { scroll: true });
    await s.page.keyboard.type('Browse Suite');
    await s.press('#js-devsign-go', { scroll: true, wait: 900 });
    if (await s.exists('#js-agree')) {
      t.ok(/Terms/.test(await s.text('#js-signin')), `${frame}: a new account is asked to accept the terms`);
      await s.press('#js-agree', { wait: 900 });
    }
    await s.page.waitForSelector('#js-account', { timeout: 8000 }).catch(() => {});
    t.eq(await s.text('#js-account .js-account__who'), 'Signed in as Browse Suite', `${frame}: signed in through the panel`);
    t.eq((await s.probe()).step, 'list', `${frame}: the screen that needed an account is shown`);
    const stored = await s.page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
    t.ok(!/token|eyJ|browse-suite|Browse Suite/i.test(stored), `${frame}: no token or profile is in browser storage`, stored.slice(0, 120));

    await s.reload();
    await s.page.waitForSelector('#js-account', { timeout: 8000 }).catch(() => {});
    t.eq(await s.text('#js-account .js-account__who'), 'Signed in as Browse Suite', `${frame}: a reload keeps the session`);
    await s.press(HEADER[2]);
    await s.page.waitForSelector('#js-account', { timeout: 8000 }).catch(() => {});
    t.eq(await s.text('#js-account .js-account__who'), 'Signed in as Browse Suite', `${frame}: "Roles you posted" needs no second sign-in`);

    await s.press('#js-sign-out', { scroll: true, wait: 700 });
    await s.page.waitForSelector('#js-devsign', { timeout: 8000 }).catch(() => {});
    t.eq(await s.text('#js-sheet .js-h1'), 'Sign in to see them', `${frame}: signing out brings the panel back`);
    await s.reload();
    t.eq((await s.probe()).step, 'signin', `${frame}: signed out stays signed out after a reload`);
    await s.close();
  }
};

function filesUnder(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory()
    ? filesUnder(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));
}

GROUPS.bundle = async (t) => {
  const { spawnSync } = await import('node:child_process');
  const built = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'build'], { cwd: ROOT, encoding: 'utf8' });
  if (!t.ok(built.status === 0, 'npm run build succeeds', (built.stderr || built.stdout || '').slice(-300))) return;
  const files = filesUnder(path.join(ROOT, 'dist'));
  t.ok(['app.js', 'app.css', 'index.html', '404.html', 'terms.html', 'privacy.html'].every((name) => files.includes(path.join(ROOT, 'dist', name))),
    'the build holds the entry files, the 404 page and the legal pages', files.map((file) => path.relative(ROOT, file)));
  for (const file of files) {
    const found = EXTERNAL.exec(fs.readFileSync(file, 'utf8'));
    t.ok(!found, `no mailto:, tel: or sms: in ${path.relative(ROOT, file)}`, found && found[0]);
  }
  const app = fs.readFileSync(path.join(ROOT, 'dist/app.js'), 'utf8');
  t.ok(!/__probe|js-devsign|debug=empty/.test(app), 'the production bundle has no probe, no dev sign-in form and no debug switch');
};

GROUPS.image = async (t) => {
  let up = false;
  try { up = (await fetch(`${IMAGE}/`, { signal: AbortSignal.timeout(3000) })).ok; } catch { /* reported below */ }
  if (!t.ok(up, `the built image answers at ${IMAGE} (tools/HARNESS.md says how to run it)`)) return;

  const app = await (await fetch(`${IMAGE}/app.js`)).text();
  t.ok(app.length > 50000 && !EXTERNAL.test(app), 'the image\'s app.js has no mailto:, tel: or sms:');
  t.ok(!/__probe|js-devsign/.test(app), 'the image serves the production bundle');

  for (const frame of ['desktop', 'phone']) {
    const s = await open(frame, null, t);
    s.base = IMAGE;
    for (const c of addressCases()) await judgeAddress(s, t, c, `image, ${frame} ${c.address.slice(0, 44)}`, false);
    await judgeLegal(s, t, `image, ${frame}`);

    s.allow.push(/404/);
    for (const address of ['/no-such-page', '/venues/st-marks-hall', '/post/', '/role', '/role/a/b/c', '/posted/a/b', '/index.php', '/assets/none.js']) {
      const response = await s.goto(address, { base: IMAGE, wait: false });
      t.eq(response.status(), 404, `image, ${frame} ${address}: status 404`);
      if (!/\.js$/.test(address)) {
        t.eq(await s.page.title(), 'Page not found | Steeple', `image, ${frame} ${address}: the 404 page`);
        t.ok(await s.exists('a[href="/"]'), `image, ${frame} ${address}: it links back to the board`);
        await s.inspect();
      }
    }
    await s.goto('/no-such-page', { base: IMAGE, wait: false });
    await s.save('image-404');
    // The static 404 page's button is a real page load, not a press the app answers.
    await Promise.all([s.page.waitForNavigation({ waitUntil: 'load' }), s.page.click('.nf__cta')]);
    await s.ready();
    t.ok((await s.rows()).length > 0, `image, ${frame}: the 404 page's button leads to the board`);

    t.eq(await s.page.evaluate(() => typeof window.__probe), 'undefined', `image, ${frame}: no probe in what ships`);
    const slug = (await s.rows())[2];
    await s.press(row(slug), { wait: 700 });
    t.eq(await s.page.evaluate(() => window.location.pathname), `/role/${slug}`, `image, ${frame}: a row opens the role at its address`);
    t.ok(/Posted /.test(await s.text('#js-role-body') || ''), `image, ${frame}: the role's text arrives through nginx`);
    // Leaflet gives a mark's own box no size; the pin drawn inside it is what a person sees.
    if (!s.phone) t.ok(await s.exists('.js-mk.is-pinned .js-mk__hit'), `image, ${frame}: the role's pin is on the map`);
    await s.goto('/?debug=empty', { base: IMAGE });
    t.eq((await s.rows()).length, wire.items.length, `image, ${frame}: the debug switch does nothing in what ships`);

    const account = await s.goto('/applied', { base: IMAGE });
    t.eq(account.headers()['cache-control'], 'no-store', `image, ${frame}: /applied is not cached`);
    t.ok(/noindex/.test(account.headers()['x-robots-tag'] || ''), `image, ${frame}: /applied is not indexed`);
    t.ok(/default-src 'self'/.test(account.headers()['content-security-policy'] || ''), `image, ${frame}: the content policy is sent`);
    await s.page.waitForSelector('#js-signin', { timeout: 8000 }).catch(() => {});
    t.ok(!await s.exists('#js-devsign'), `image, ${frame}: no dev sign-in form`);
    const apple = await s.rect('#js-sso-apple');
    t.ok(!!apple && apple.h >= MIN_TAP, `image, ${frame}: "Continue with Apple" is offered and at least 44px tall`, apple);
    await s.save('image-signin');
    await s.close();
  }
};

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--list')) { console.log(Object.keys(GROUPS).join('\n')); return 0; }
  const at = argv.indexOf('--group');
  const names = at === -1 ? Object.keys(GROUPS) : argv[at + 1].split(',');
  const unknown = names.filter((name) => !GROUPS[name]);
  if (unknown.length) { console.error(`unknown group: ${unknown.join(', ')}`); return 1; }

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'steeple-jobs-suite-'));
  try {
    await ensureServers();
    await readWire();
    browser = await loadPuppeteer().launch({ headless: true, userDataDir: profile, args: ['--hide-scrollbars'] });
    for (const name of names) {
      await ensureServers();
      current = new Group(name);
      tally.push(current);
      const began = Date.now();
      console.log(`${name}`);
      try {
        await GROUPS[name](current);
      } catch (err) {
        current.ok(false, 'the group ran to its end', String(err.message).split('\n')[0]);
      }
      current.notes.forEach((note) => console.log(`  ${note}`));
      console.log(`  ${current.failed.length ? 'RED' : 'green'}: ${current.passed} passed, ${current.failed.length} failed, ${Math.round((Date.now() - began) / 1000)}s`);
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
    stopStarted();
  }

  const passed = tally.reduce((n, g) => n + g.passed, 0);
  const failed = tally.reduce((n, g) => n + g.failed.length, 0);
  console.log(`\n${failed ? 'RED' : 'GREEN'}: ${passed} assertions passed, ${failed} failed, in ${tally.length} group${tally.length === 1 ? '' : 's'}`);
  tally.filter((g) => g.failed.length).forEach((g) => g.failed.forEach((line) => console.log(`  ${g.name}: ${line}`)));
  return failed ? 1 : 0;
}

main().then((code) => process.exit(code), (err) => {
  console.error(err);
  stopStarted();
  process.exit(1);
});
