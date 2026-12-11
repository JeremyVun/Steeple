// What the applying and posting suites share: the servers, a page driven by
// real presses, the checks made on every screen, and the calls a suite makes
// to the API beside the page. Read tools/HARNESS.md first.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { EXPECTED_401, FRAMES, REPLY_HREF, ROOT, blockExternalProtocols, keepBoard, loadPuppeteer } from './driver.mjs';

export const BASE = (process.env.STEEPLE_JOBS_BASE ?? 'http://localhost:5174').replace(/\/$/, '');
export const API = (process.env.STEEPLE_API_ORIGIN ?? 'http://localhost:5300').replace(/\/$/, '');
const API_START = process.env.STEEPLE_JOBS_API_START ?? '';
const MIN_TAP = 44;

export const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/* The API limits requests for each client address and trusts X-Forwarded-For
   from this machine, so each page and each person a suite makes is a client of
   its own. */
let clients = Math.floor(Math.random() * 60000);

export function clientAddress() {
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
export async function ensureServers() {
  if (!await answers(`${API}/api/v1/jobs`)) {
    if (!API_START) throw new Error(`no API at ${API}. Start it, or set STEEPLE_JOBS_API_START to the command that does (tools/HARNESS.md).`);
    console.log(`  (the API at ${API} was not answering; starting it)`);
    background('/bin/sh', ['-c', API_START], {}, path.join(os.tmpdir(), 'steeple-jobs-api.log'));
    if (!await waitFor(`${API}/api/v1/jobs`, 40)) throw new Error('the API did not come up');
  }
  if (!await answers(`${BASE}/`)) {
    const port = /^http:\/\/localhost:(\d+)$/.exec(BASE)?.[1];
    if (!port) throw new Error(`nothing at ${BASE}`);
    console.log(`  (the dev server at ${BASE} was not answering; starting it)`);
    background(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', port, '--strictPort'],
      { cwd: ROOT, env: { ...process.env, STEEPLE_API_ORIGIN: API } }, path.join(os.tmpdir(), 'steeple-jobs-vite.log'));
    if (!await waitFor(`${BASE}/`, 30)) throw new Error('the dev server did not come up');
  }
}

function stopStarted() {
  for (const child of started) {
    try { process.kill(-child.pid); } catch { /* already gone */ }
  }
}

/* ── the API beside the page ────────────────────────────────────────── */

/** One request to the API, as a client of its own. Answers `{status, body}`. */
export async function api(method, route, { token = null, body, client = clientAddress(), headers = {} } = {}) {
  const response = await fetch(`${API}/api/v1${route}`, {
    method,
    headers: {
      accept: 'application/json', 'x-forwarded-for': client,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  try {
    return { status: response.status, body: text ? JSON.parse(text) : null };
  } catch {
    return { status: response.status, body: text };
  }
}

/* Cloudflare's test secrets accept this token and an API with the bot check off ignores it, so the suite's own
   sign-ins work beside a page whose bot check is on (tools/HARNESS.md, The bot check). */
export const DUMMY_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';
const devSignIn = (email, name) => ({ provider: 'dev', idToken: `${email}|${name}`, turnstileToken: DUMMY_TOKEN });

/* Everyone a run signs in, so that the run can delete them when it ends. */
const people = new Map();

/** A dev person signed in over the API, with the current agreements accepted. */
export async function person(email, name) {
  people.set(email, name);
  const session = await api('POST', '/auth/sessions', { body: devSignIn(email, name) });
  if (session.status >= 300) throw new Error(`dev sign-in for ${email} answered ${session.status}`);
  const token = session.body.accessToken;
  const me = await api('GET', '/me', { token });
  for (const doc of ['tos', 'privacy']) {
    const held = (me.body?.agreements ?? []).some((one) => one.docType === doc);
    if (!held) await api('POST', '/me/agreements', { token, body: { docType: doc, version: '2026-12-11' } });
  }
  return { email, name, token };
}

/** The right edges of the dev sign-in form (its rule), of its boxes and button, and of the screen's other horizontal rules and its text column. */
export function signInEdges(s) {
  return s.page.evaluate(() => {
    const form = document.getElementById('js-devsign');
    const sheet = document.getElementById('js-sheet');
    if (!form || !sheet) return null;
    const right = (el) => Math.round(el.getBoundingClientRect().right);
    const rules = [...sheet.querySelectorAll('*')].filter((el) => {
      if (form.contains(el) || el.getBoundingClientRect().width === 0) return false;
      const look = getComputedStyle(el);
      return (parseFloat(look.borderTopWidth) > 0 || parseFloat(look.borderBottomWidth) > 0)
        && parseFloat(look.borderLeftWidth) === 0 && parseFloat(look.borderRightWidth) === 0;
    });
    const column = form.parentElement.getBoundingClientRect().right - parseFloat(getComputedStyle(form.parentElement).paddingRight);
    return {
      rule: right(form), boxes: [...form.querySelectorAll('.js-input')].map(right), rules: [...new Set(rules.map(right))], column: Math.round(column),
    };
  });
}

/** What `GET /me` says a dev person has accepted, read beside the page: `[docType, …]` at the current version. */
export async function agreementsOf(email, name) {
  const session = await api('POST', '/auth/sessions', { body: devSignIn(email, name) });
  const me = await api('GET', '/me', { token: session.body?.accessToken });
  return (me.body?.agreements ?? []).filter((one) => one.version === '2026-12-11').map((one) => one.docType).sort();
}

/* Deleting an account takes its roles and applications with it (DELETE /me), so
   the board is left as the seed made it and the next suite reads the same rows. */
async function forgetPeople() {
  for (const [email, name] of people) {
    try {
      const session = await api('POST', '/auth/sessions', { body: devSignIn(email, name) });
      if (session.status < 300) await api('DELETE', '/me', { token: session.body.accessToken });
    } catch { /* the API has gone; the people stay */ }
  }
  people.clear();
}

/** What the Development API has "sent", newest first (GET /dev/mailbox.json). */
export async function mailbox() {
  const response = await fetch(`${API}/dev/mailbox.json`, { headers: { 'x-forwarded-for': clientAddress() } });
  if (!response.ok) throw new Error(`the dev mailbox answered ${response.status}; the API must run in Development`);
  return response.json();
}

/** An address no earlier run has used: a new person, or a new employer name. */
export function unique(prefix) {
  return `${prefix}-${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

/* ── roles and files a suite makes ──────────────────────────────────── */

/** A role as POST /jobs takes it, for an employer name no earlier run used. */
export function roleBody(employer, title, more = {}) {
  return {
    title, organization: { name: employer, kind: 'church' }, roleType: 'other', employment: 'fullTime',
    summary: 'A role made by a suite. It is published so that a page can apply for it, read its applications and close it, and it is deleted when the run ends.', place: { town: 'Leesburg', state: 'VA' },
    ...more,
  };
}

export async function publish(who, body) {
  const made = await api('POST', '/jobs', { token: who.token, body, headers: { 'idempotency-key': crypto.randomUUID() } });
  if (made.status !== 201) throw new Error(`publishing "${body.title}" answered ${made.status}: ${JSON.stringify(made.body)}`);
  return made.body;
}

/* The rows the posting form's Location box is showing, or null when its list is closed. */
export const locationRows = (s) => s.page.evaluate(() => {
  const list = document.getElementById('js-f-location-list');
  return list && !list.hidden ? [...list.children].map((row) => row.innerText.trim()) : null;
});

/* Rows a search has drawn take no press for 400 ms (design §17.28, Q11), so a person's press comes after they have stood. */
export const LANDING = 450;

export const rowsHold = (s, label) => s.page.waitForFunction((want) => [...document.querySelectorAll('#js-f-location-list .js-combo__opt')]
  .some((row) => row.innerText.trim() === want), { timeout: 10000 }, label).then(() => s.settle(LANDING));

/* Answer Location as a person does: type, wait for the rows, press the one that reads `label`. */
export async function chooseLocation(s, typed, label = typed) {
  await s.type('#js-f-location', typed);
  await rowsHold(s, label);
  await s.press(`#js-f-location-opt-${(await locationRows(s)).indexOf(label)}`, { wait: 250 });
}

export async function applyOverApi(who, slug, bytes, fileName) {
  const form = new FormData();
  form.append('note', 'Sent by a suite.');
  form.append('replyEmail', who.email);
  form.append('resume', new Blob([bytes]), fileName);
  form.append('extra', '{}');
  const response = await fetch(`${API}/api/v1/jobs/${slug}/applications`, {
    method: 'POST', body: form, headers: { authorization: `Bearer ${who.token}`, 'x-forwarded-for': clientAddress() },
  });
  if (response.status !== 201) throw new Error(`applying to ${slug} answered ${response.status}: ${await response.text()}`);
  return response.json();
}

/** A one-page PDF with a line of text on it. */
export function pdfBytes(line = 'A resume made by a suite.') {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const stream = `BT /F1 18 Tf 72 720 Td (${line.replace(/[()\\]/g, '')}) Tj ET`;
  objects[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let out = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
    + offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')
    + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const CRC = Array.from({ length: 256 }, (unused, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A Word .docx as the API recognises one: a zip holding the two parts it looks for. */
export function docxBytes() {
  const parts = [
    ['[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'],
    ['word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>'],
  ];
  const files = [];
  const index = [];
  let at = 0;
  for (const [name, text] of parts) {
    const data = Buffer.from(text);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt32LE(crc32(data), 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    head.copy(entry, 16, 14, 26);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    files.push(head, Buffer.from(name), data);
    index.push(entry, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...files, directory, end]);
}

/** A picture's bytes, for a file that only claims to be a résumé. */
export function pngBytes() {
  return Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
}

/** Files to choose in a file picker, in a folder of their own that the caller removes. */
export function fixtures() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'steeple-jobs-files-'));
  const write = (name, bytes) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, bytes);
    return file;
  };
  const large = Buffer.alloc(5 * 1024 * 1024 + 1, 0x20);
  pdfBytes().copy(large);
  return {
    dir,
    pdf: write('Suite Resume.pdf', pdfBytes()),
    picture: write('picture.pdf', pngBytes()),
    large: write('large.pdf', large),
    word: write('Suite Resume.docx', docxBytes()),
    remove: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

/* ── assertions ─────────────────────────────────────────────────────── */

export class Group {
  constructor(name) {
    this.name = name;
    this.passed = 0;
    this.failed = [];
    this.notes = [];
  }

  ok(condition, label, detail) {
    if (condition) { this.passed += 1; return true; }
    const said = label + (detail === undefined ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
    this.failed.push(said);
    console.log(`  FAIL ${said}`);
    return false;
  }

  eq(actual, expected, label) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    return this.ok(a === e, label, `got ${a}, wanted ${e}`);
  }

  match(actual, pattern, label) {
    return this.ok(pattern.test(String(actual ?? '')), label, `got ${JSON.stringify(actual)}, wanted ${pattern}`);
  }

  note(text) { this.notes.push(text); }
}

/* ── a page ─────────────────────────────────────────────────────────── */

let browser = null;
let shots = path.join(ROOT, 'runs/suite');

export class Screen {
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
    this.sent = [];
    this.client = clientAddress();
  }

  get phone() { return this.frame.mobile; }

  async goto(address, options = {}) {
    this.where = address;
    const response = await this.page.goto(BASE + address, { waitUntil: 'load', timeout: 30000 });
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
    const found = await this.page.evaluate((minTap, phone, replyHref) => {
      const shown = (el) => {
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
      };
      const say = (el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}.${String(el.className).split(/\s+/)[0]} "${(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 30)}"`;
      const html = document.documentElement.outerHTML;
      const replies = [...document.querySelectorAll('a.js-app__reply')].filter((a) => new RegExp(replyHref).test(a.getAttribute('href') || '')).length;
      const all = [...html.matchAll(/\b(mailto|tel|sms):/gi)];
      const external = all.find((m) => m[1].toLowerCase() !== 'mailto') ?? all.filter((m) => m[1].toLowerCase() === 'mailto')[replies] ?? null;
      const small = [];
      const bare = [];
      const foreign = (el) => !!el.closest('.js-sso__google, .js-signin__check, .js-botcheck, .leaflet-control-attribution');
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
    }, MIN_TAP, this.phone, REPLY_HREF);
    if (found.external) this.external.push(`${this.where}: ${found.external}`);
    found.small.forEach((item) => this.smallTaps.add(item));
    found.bare.forEach((item) => this.unlabelled.add(item));
  }

  probe() { return this.page.evaluate(() => window.__probe()); }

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
    }, selector, options.nth ?? 0, options.scroll !== false);
    if (at.error) throw new Error(`cannot press ${selector}: ${at.error}`);
    return at;
  }

  /* A real press where the element is drawn; it fails when something covers it.
     The element is scrolled into view first, as a person would. */
  async press(selector, options = {}) {
    const at = await this.point(selector, options);
    if (this.phone) await this.page.touchscreen.tap(at.x, at.y);
    else await this.page.mouse.click(at.x, at.y);
    this.where = `${this.where} > ${selector}`.slice(-160);
    await this.settle(options.wait ?? 140);
  }

  /* Press a field, clear it, and type into it with the keyboard. */
  async type(selector, text, options = {}) {
    await this.press(selector, { wait: 60, ...options });
    await this.page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (el && typeof el.select === 'function') el.select();
    }, selector);
    await this.page.keyboard.press('Backspace');
    if (text) await this.page.keyboard.type(text, { delay: 0 });
    await this.settle(60);
  }

  /* Choose from a <select> the way the keyboard does. */
  async pick(selector, value) {
    await this.page.evaluate((sel) => document.querySelector(sel).scrollIntoView({ block: 'center' }), selector);
    await this.page.select(selector, value);
    await this.settle(80);
  }

  /* Press the control that opens the file picker, and choose `file` in it. */
  async choose(selector, file) {
    const [chooser] = await Promise.all([this.page.waitForFileChooser({ timeout: 8000 }), this.press(selector, { wait: 0 })]);
    await chooser.accept([file]);
    await this.settle(200);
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

  /* Wait until the page says so: a selector that is drawn, or a function that turns true. */
  async until(what, label, timeout = 10000) {
    try {
      if (typeof what === 'string') {
        await this.page.waitForFunction((sel) => [...document.querySelectorAll(sel)].some((el) => el.getBoundingClientRect().height > 0), { timeout }, what);
      } else {
        await this.page.waitForFunction(what, { timeout });
      }
      await this.settle(120);
      return true;
    } catch {
      this.t.ok(false, `${this.frameName}: waited for ${label ?? what}`, 'it never came');
      return false;
    }
  }

  text(selector) {
    return this.page.evaluate((sel) => {
      const el = [...document.querySelectorAll(sel)].filter((one) => one.getBoundingClientRect().height > 0)[0] ?? document.querySelector(sel);
      return el ? el.innerText.trim().replace(/\s+/g, ' ') : null;
    }, selector);
  }

  texts(selector) {
    return this.page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((one) => one.getBoundingClientRect().height > 0)
      .map((el) => el.innerText.trim().replace(/\s+/g, ' ')), selector);
  }

  value(selector) {
    return this.page.evaluate((sel) => document.querySelector(sel)?.value ?? null, selector);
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

  /* Drawn whole inside the viewport as the page stands, with nothing over its middle. */
  inView(selector) {
    return this.page.evaluate((sel) => {
      const el = [...document.querySelectorAll(sel)].filter((one) => one.getBoundingClientRect().width > 0)[0];
      if (!el) return 'not on the screen';
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.left < 0 || r.bottom > window.innerHeight || r.right > window.innerWidth) {
        return `at ${Math.round(r.top)} to ${Math.round(r.bottom)} of ${window.innerHeight}`;
      }
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return top && (top === el || el.contains(top) || top.contains(el)) ? true : `covered by ${top ? top.tagName.toLowerCase() + '#' + top.id : 'nothing'}`;
    }, selector);
  }

  focused() {
    return this.page.evaluate(() => {
      const el = document.activeElement;
      return el && el !== document.body ? (el.id ? `#${el.id}` : el.tagName.toLowerCase()) : null;
    });
  }

  /* Sign in through the panel's development form. A sign-in under the panel's
     terms line accepts them itself; "Agree and continue" is pressed only when
     the page falls back to it. With no panel on the screen, the header's
     "Sign in" opens one. */
  async signIn(email, name) {
    people.set(email, name);
    if (!await this.exists('#js-devsign-email') && await this.exists('.js-acct__signin')) await this.press('.js-acct__signin', { wait: 200 });
    await this.until('#js-devsign-email', 'the sign-in panel');
    await this.type('#js-devsign-email', email);
    await this.type('#js-devsign-name', name);
    await this.press('#js-devsign-go', { wait: 300 });
    const standing = () => ['agree', 'in'].includes(document.getElementById('js').dataset.account);
    await this.until(standing, 'the sign-in to answer');
    if (await this.exists('#js-agree')) await this.press('#js-agree', { wait: 300 });
    await this.until(() => document.getElementById('js').dataset.account === 'in', 'the page to say signed in');
    await this.settle(300);
  }

  /** Every value the root's `data-account` takes from now on, in `window.__accountSeen`. */
  watchAccount() {
    return this.page.evaluate(() => {
      const root = document.getElementById('js');
      window.__accountSeen = [root.dataset.account];
      new MutationObserver(() => {
        const now = root.dataset.account;
        if (window.__accountSeen.at(-1) !== now) window.__accountSeen.push(now);
      }).observe(root, { attributes: true, attributeFilter: ['data-account'] });
    });
  }

  accountSeen() { return this.page.evaluate(() => window.__accountSeen ?? []); }

  /* The header's account menu: open it, and press one of its items when named:
     `applied`, `posted`, `signout` or `delete` (ids `#js-acct-<item>`). */
  async accountMenu(item) {
    if (!await this.exists('#js-acct-menu')) await this.press('.js-acct__btn', { wait: 120 });
    await this.until('#js-acct-menu', 'the account menu');
    if (item) await this.press(`#js-acct-${item}`, { wait: 300 });
  }

  /** The items the account menu offers, by id, with the menu left as it was found. */
  async accountItems() {
    const open = await this.exists('#js-acct-menu');
    if (!open) await this.accountMenu();
    const ids = await this.page.evaluate(() => [...document.querySelectorAll('#js-acct-menu .js-acct__item')].map((el) => el.id.replace('js-acct-', '')));
    if (!open) await this.key('Escape');
    return ids;
  }

  async signOut() {
    await this.accountMenu('signout');
    await this.until(() => document.getElementById('js').dataset.account === 'out', 'the page to say signed out');
  }

  /* The analytics events the page has posted, once its batcher has had time to send them. */
  async events() {
    await sleep(4400);
    return this.sent.map((event) => ({ name: event.name ?? event.eventName, ...(event.props ?? event.properties ?? {}) }));
  }

  /* A console error for an answer the test asked for. */
  expect(pattern) { this.allow.push(pattern); }

  async save(name) {
    fs.mkdirSync(shots, { recursive: true });
    const file = path.join(shots, `${name}--${this.frameName}.png`);
    await this.page.screenshot({ path: file });
    return file;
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

/**
 * A new browser profile at one frame size. `rules` answer requests before they
 * leave the page: `{match(url, request), answer}` with `once` to answer one only,
 * `abort` to fail it, and `delay` (ms) to hold it back first.
 */
export async function open(frameName, address, group, options = {}) {
  const frame = FRAMES[frameName];
  const context = options.context ?? await browser.createBrowserContext();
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
    if (/^blob:/.test(req.url())) return;
    if (screen.allow.some((pattern) => pattern.test(req.url()))) return;
    screen.failedRequests.push(`${req.method()} ${req.url().slice(0, 140)} ${req.failure()?.errorText ?? ''}`);
  });
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    if (req.isInterceptResolutionHandled()) return;
    const url = req.url();
    if (req.method() === 'POST' && /\/api\/v1\/events$/.test(url)) {
      try {
        const body = JSON.parse(req.postData() ?? 'null');
        screen.sent.push(...(Array.isArray(body) ? body : body?.events ?? []));
      } catch { /* a beacon's body is not readable here */ }
    }
    const rule = screen.rules.filter((one) => one.match(url, req))[0];
    if (rule) {
      if (rule.once) screen.rules.splice(screen.rules.indexOf(rule), 1);
      if (rule.seen) rule.seen(req);
      const settle = () => {
        if (rule.abort) req.abort('failed');
        else if (rule.answer) req.respond(rule.answer);
        else req.continue({ headers: { ...req.headers(), 'x-forwarded-for': screen.client } });
      };
      // `delay` holds the request back; with no `answer` it then goes on to the API.
      if (rule.delay) setTimeout(settle, rule.delay); else settle();
      return;
    }
    if (/^https?:\/\/localhost[:/]/.test(url) && /\/api\//.test(url)) req.continue({ headers: { ...req.headers(), 'x-forwarded-for': screen.client } });
    else req.continue();
  });
  await page.setViewport({ width: frame.width, height: frame.height, deviceScaleFactor: 1, isMobile: frame.mobile, hasTouch: frame.mobile });
  await page.setCacheEnabled(false);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  if (address != null) await screen.goto(address, options);
  return screen;
}

/** A browser profile whose pages may write to and read the clipboard, for the "Copy" buttons. */
open.withClipboard = async () => {
  const context = await browser.createBrowserContext();
  await context.overridePermissions(BASE, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
  return context;
};

/* ── running a suite ────────────────────────────────────────────────── */

/**
 * Run the groups named on the command line (all of them by default) and exit
 * non-zero on any failed assertion.
 * @param {string} name    the suite, which names its screenshot folder under runs/
 * @param {Record<string, (t: Group) => Promise<void>>} groups
 */
export async function run(name, groups) {
  shots = path.join(ROOT, 'runs', name);
  const argv = process.argv.slice(2);
  if (argv.includes('--list')) { console.log(Object.keys(groups).join('\n')); return 0; }
  const at = argv.indexOf('--group');
  const names = at === -1 ? Object.keys(groups) : argv[at + 1].split(',');
  const unknown = names.filter((one) => !groups[one]);
  if (unknown.length) { console.error(`unknown group: ${unknown.join(', ')}`); return 1; }

  const tally = [];
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'steeple-jobs-suite-'));
  let restore = null;
  try {
    await ensureServers();
    restore = keepBoard(API);
    browser = await loadPuppeteer().launch({ headless: true, userDataDir: profile, args: ['--hide-scrollbars'] });
    for (const one of names) {
      await ensureServers();
      const group = new Group(one);
      tally.push(group);
      const began = Date.now();
      console.log(one);
      try {
        await groups[one](group);
      } catch (err) {
        group.ok(false, 'the group ran to its end', String(err.message).split('\n')[0]);
      }
      group.notes.forEach((note) => console.log(`  ${note}`));
      console.log(`  ${group.failed.length ? 'RED' : 'green'}: ${group.passed} passed, ${group.failed.length} failed, ${Math.round((Date.now() - began) / 1000)}s`);
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    await forgetPeople();
    if (restore) {
      const board = restore();
      const group = new Group('board');
      group.ok(board.same, 'the run removes the roles and applications it made', board.said);
      console.log(`board\n  ${board.said}`);
      tally.push(group);
    }
    fs.rmSync(profile, { recursive: true, force: true });
    stopStarted();
  }

  const passed = tally.reduce((n, g) => n + g.passed, 0);
  const failed = tally.reduce((n, g) => n + g.failed.length, 0);
  console.log(`\n${failed ? 'RED' : 'GREEN'}: ${passed} assertions passed, ${failed} failed, in ${tally.length} group${tally.length === 1 ? '' : 's'}`);
  tally.filter((g) => g.failed.length).forEach((g) => g.failed.forEach((line) => console.log(`  ${g.name}: ${line}`)));
  return failed ? 1 : 0;
}

export function main(name, groups) {
  run(name, groups).then((code) => process.exit(code), (err) => {
    console.error(err);
    stopStarted();
    process.exit(1);
  });
}
