#!/usr/bin/env node
// THE BOT CHECK (Cloudflare Turnstile) switched on at both ends, driven for real.
//
//   node tools/botcheck-test.mjs --group stories            # both frames
//   node tools/botcheck-test.mjs --group refused            # restarts the API
//   STEEPLE_BOTCHECK_SITE_KEY=2x00000000000000000000AB node tools/botcheck-test.mjs --group blocked
//   STEEPLE_BOTCHECK_SITE_KEY=3x00000000000000000000FF node tools/botcheck-test.mjs --group challenge
//   STEEPLE_BOTCHECK_SITE_KEY=1x00000000000000000000BB node tools/botcheck-test.mjs --group invisible
//
// Read tools/HARNESS.md, "The bot check", first: it says how to start the API
// and the dev server, and why freshness is counted rather than compared.
//
// What it proves, at 390 × 844 and 1440 × 900:
//   stories    every sign-in (the shelf's and the request's own) and every booking
//              request carries a token the widget on screen answered after the
//              previous one was spent: twice in a row, after the card step, after
//              navigating away and back, and after signing out and in. One widget
//              stands at a time, the send never moves when it arrives, and Tab runs
//              through it and out.
//   refused    under the failing and the spent-token secrets, a sign-in and a
//              request are refused in a plain sentence with nothing typed lost,
//              and the next press under the passing secret goes through, fresh
//   blocked    with the blocking site key, nothing is sent, the same plain
//              sentence, nothing lost
//   challenge  with the always-challenge key, the challenge stands in the shelf and
//              in the request form above the send; nothing is sent until it is
//              answered, and then the press goes through
//   invisible  with the invisible key, the widget leaves no gap once it has answered
//
// Captures of each state go to STEEPLE_BOTCHECK_SHOTS (default runs/botcheck-<stamp>).

import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { agreeCurrent, closeBrowsers, goRoute, isEnvironmentNoise, launch, paceAuth, routes } from './fixtures.mjs';

for (const fatal of ['uncaughtException', 'unhandledRejection']) {
  process.on(fatal, async (error) => {
    await closeBrowsers();
    console.log(`\nthe run stopped: ${error?.stack ?? error}`);
    process.exit(1);
  });
}

const KEYS = {
  pass: '1x00000000000000000000AA',
  invisible: '1x00000000000000000000BB',
  block: '2x00000000000000000000AB',
  challenge: '3x00000000000000000000FF',
};
const SECRETS = {
  pass: '1x0000000000000000000000000000000AA',
  fail: '2x0000000000000000000000000000000AA',
  spent: '3x0000000000000000000000000000000AA',
};
const WEB = process.env.STEEPLE_WEB ?? 'http://localhost:5180';
const API_PORT = Number(new URL(process.env.STEEPLE_API ?? 'http://localhost:5306/api/v1').port);
const API_START = process.env.STEEPLE_BOTCHECK_API_START ?? '';
const SITE_KEY = process.env.STEEPLE_BOTCHECK_SITE_KEY ?? KEYS.pass;
const DUMMY_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';
const arg = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const GROUP = arg('group', 'stories');
const FRAMES = arg('frame', 'phone,desktop').split(',');
const SIZES = {
  phone: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  desktop: { width: 1440, height: 900, deviceScaleFactor: 2 },
};
const stamp = Date.now().toString(36);
const SHOTS = process.env.STEEPLE_BOTCHECK_SHOTS ?? new URL(`../runs/botcheck-${stamp}`, import.meta.url).pathname;
const NOT_CHECKED = 'Steeple could not confirm you are a person. Wait a moment and try again.';
const WAITING = 'Confirm you are a person with the check below, then try again.';
const SIGN_IN = /\/auth\/sessions$/;
const APPLY = /\/applications$/;
const SHELF = '.signin .identity__check';
const STEP = '.composer .identity__check';
const FORM = '.composer .composer__check';
const ROOMS = {
  phone: [['vienna-presbyterian', 'garden-meeting-room'], ['dunn-loring-umc', 'community-lounge'], ['oakton-baptist', 'classroom-b'], ['grace-community-vienna', 'youth-activity-room']],
  desktop: [['vienna-presbyterian', 'music-room'], ['dunn-loring-umc', 'art-studio'], ['oakton-baptist', 'gymnasium'], ['merrifield-fellowship', 'main-hall']],
};
// Instant venues hold the slot they book, so each run asks for its own days.
const dayBase = 40 + (Math.floor(Date.now() / 60000) % 300);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let checks = 0;
let failed = 0;
function check(label, ok, detail = '') {
  checks += 1;
  if (!ok) failed += 1;
  console.log(`  ${ok ? '✓' : '✗'} ${label}${detail !== '' ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
  return ok;
}

/* Runs before any page script: policy violations, each widget's answers, how
   many widgets stand at once, how far the send moves while the form's widget
   arrives, and every bot-checked request with what it carried. */
function watch() {
  const bc = { csp: [], hosts: 0, issued: {}, most: 0, moved: {}, gap: {}, sends: [] };
  window.__bc = bc;
  document.addEventListener('securitypolicyviolation', (e) => bc.csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  // A `turnstile` defined before Cloudflare's script runs makes it think it was loaded twice.
  document.addEventListener('load', (event) => {
    const sdk = window.turnstile;
    if (!sdk || sdk.watched || !/^https:\/\/challenges\.cloudflare\.com\//.test(event.target?.src ?? '')) return;
    sdk.watched = true;
    const { render } = sdk;
    sdk.render = function renderWatched(host, options = {}) {
      bc.hosts += 1;
      const id = `w${bc.hosts}`;
      host.dataset.bc = id;
      bc.issued[id] = 0;
      return render.call(this, host, { ...options, callback: (token) => { bc.issued[id] += 1; options.callback?.(token); } });
    };
  }, true);
  const standing = () => [...document.querySelectorAll('.botcheck')].filter((node) => node.isConnected && node.dataset.bc);
  const sample = () => {
    bc.most = Math.max(bc.most, standing().length);
    const host = document.querySelector('.composer .composer__check .botcheck');
    const send = document.querySelector('.composer .composer__send button');
    if (host?.dataset.bc && send?.offsetParent) {
      const id = host.dataset.bc;
      const gap = Math.round(send.getBoundingClientRect().top - host.parentNode.getBoundingClientRect().top);
      const one = (bc.moved[id] ??= { first: gap, most: 0 });
      if (!bc.issued[id]) one.most = Math.max(one.most, Math.abs(gap - one.first));
      bc.gap[id] = gap;
    }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
  const checked = /\/api\/v1\/(auth\/sessions|listings\/[^/]+\/applications)$/;
  const real = window.fetch;
  window.fetch = async function fetchWatched(input, init = {}) {
    const url = new URL(typeof input === 'string' ? input : input.url, window.location.href);
    if (String(init.method ?? 'GET').toUpperCase() !== 'POST' || !checked.test(url.pathname)) return real.call(this, input, init);
    let token = null;
    try { token = JSON.parse(init.body).turnstileToken ?? null; } catch { /* not JSON */ }
    const sent = { path: url.pathname, token, hosts: standing().map((node) => node.dataset.bc), issued: { ...bc.issued }, status: null, code: null };
    bc.sends.push(sent);
    const response = await real.call(this, input, init);
    sent.status = response.status;
    if (response.status >= 400) sent.code = (await response.clone().json().catch(() => null))?.code ?? null;
    return response;
  };
}

/* Asked of Turnstile, never its hidden input, which keeps its value after a widget is forgotten. */
const live = (slot) => {
  const host = document.querySelector(`${slot} .botcheck`);
  try {
    return (host && window.turnstile?.getResponse(host)) || null;
  } catch {
    return null;
  }
};

async function open(frame) {
  const browser = await launch();
  const page = await browser.newPage();
  await page.setViewport(SIZES[frame]);
  const s = { frame, page, errors: [], expected: [], spent: {} };
  page.on('pageerror', (error) => s.errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error' || isEnvironmentNoise(message)) return;
    const text = `${message.text()} ${message.location()?.url ?? ''}`;
    if (s.expected.some((pattern) => pattern.test(text))) return;
    s.errors.push(text);
  });
  await page.evaluateOnNewDocument(watch);
  return s;
}

const bc = (s) => s.page.evaluate(() => JSON.parse(JSON.stringify(window.__bc)));
const hostIn = (s, slot) => s.page.evaluate((sel) => document.querySelector(`${sel} .botcheck`)?.dataset.bc ?? null, slot);
const liveIn = (s, slot, timeout = 20000) => s.page.waitForFunction(live, { timeout }, slot).then(() => true, () => false);

async function shot(s, name) {
  mkdirSync(SHOTS, { recursive: true });
  await s.page.screenshot({ path: `${SHOTS}/${s.frame}-${name}.png` });
}

/* Where a control has come to rest: a panel scrolling itself into view moves it under a press. */
async function restingBox(handle) {
  await handle.scrollIntoView();
  let box = await handle.boundingBox();
  for (let i = 0; i < 20; i += 1) {
    await wait(100);
    const next = await handle.boundingBox();
    if (box && next && next.x === box.x && next.y === box.y) return next;
    box = next;
  }
  return box;
}

async function press(s, selector) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const handle = await s.page.waitForSelector(selector, { visible: true, timeout: 15000 });
      const box = await restingBox(handle);
      await s.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      return;
    } catch (error) {
      if (attempt > 3 || !/detached|not clickable|null/.test(error.message)) throw error;
      await wait(300);
    }
  }
}

async function pressText(s, scope, words) {
  for (let attempt = 0; ; attempt += 1) {
    const handle = (await s.page.evaluateHandle((sel, source) => [...document.querySelectorAll(`${sel} button`)]
      .find((node) => new RegExp(source).test(node.textContent) && node.checkVisibility()), scope, words.source)).asElement();
    if (handle) {
      // The panel redraws as a sign-in lands, which detaches the button just found.
      const box = await restingBox(handle).catch(() => null);
      if (box) {
        await s.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        return;
      }
    }
    if (attempt > 30) throw new Error(`no ${words} in ${scope}`);
    await wait(300);
  }
}

async function type(s, selector, value) {
  await press(s, selector);
  await s.page.keyboard.down('Meta');
  await s.page.keyboard.press('KeyA', { commands: ['selectAll'] });
  await s.page.keyboard.up('Meta');
  await s.page.keyboard.type(value);
}

async function land(s) {
  await s.page.goto(`${WEB}/?world=off&q=low`, { waitUntil: 'networkidle2' });
  await s.page.waitForFunction('window.__steepleReady === true', { timeout: 30000 });
  await toShelf(s);
}

async function toShelf(s) {
  await goRoute(s.page, routes.title());
  await s.page.evaluate('__steeple.roll.set(1)');
  await s.page.waitForFunction('__steeple.state.roll === 1', { timeout: 20000 });
  await s.page.waitForSelector('.account', { visible: true, timeout: 15000 });
  await wait(600);
}

async function answered(s, pattern, before) {
  await s.page.waitForFunction(
    (source, n) => window.__bc.sends.filter((one) => new RegExp(source).test(one.path) && one.status !== null).length > n,
    { timeout: 30000 }, pattern.source, before
  );
  return (await bc(s)).sends.filter((one) => pattern.test(one.path)).at(-1);
}
const sent = async (s, pattern) => (await bc(s)).sends.filter((one) => pattern.test(one.path)).length;

/* Mark a send's token spent without judging it: a refused send spends it too. */
function spend(s, send) {
  for (const id of send.hosts) s.spent[id] = send.issued[id] ?? 0;
}

/**
 * A token is fresh when the one widget standing has answered since that widget's
 * last token was sent. Every widget gives the same test token, so this is the
 * only honest measure (HARNESS.md, "The bot check").
 */
function fresh(s, send, label) {
  const [id] = send.hosts;
  const now = send.issued[id] ?? 0;
  const before = s.spent[id] ?? 0;
  spend(s, send);
  check(`${s.frame}: ${label}: one widget stood when it was sent`, send.hosts.length === 1, send.hosts);
  return check(`${s.frame}: ${label} carried a fresh token`, Boolean(send.token) && now > before, { widget: id, answers: now, atLastSend: before, token: Boolean(send.token) });
}

/* The panel slides in; a control measured before its transform lands is somewhere else a moment later. */
const shelfSettled = (s) => s.page.waitForFunction(() => {
  const sheet = document.querySelector('.signin');
  const layer = document.querySelector('.signin__layer');
  return sheet && layer && !layer.hidden && getComputedStyle(sheet).transform === 'none' && Number(getComputedStyle(layer).opacity) > 0.99;
}, { timeout: 20000 });

async function shelfOpen(s) {
  await press(s, '.account');
  await s.page.waitForSelector('.signin__layer:not([hidden]) .identity', { timeout: 10000 });
  await shelfSettled(s);
  if (!(await s.page.$('.signin #identity-email'))) await pressText(s, '.signin', /use an email/i);
  await s.page.waitForSelector('.signin #identity-email', { visible: true });
  await shelfSettled(s);
}

async function agreeIfAsked(s, scope) {
  await wait(1200);
  if (await s.page.$(`${scope} .identity__legal`)) {
    if (scope === '.signin') check(`${s.frame}: the shelf's agreement ask holds no widget, since agreeing is not checked`, !(await s.page.$(`${SHELF} .botcheck`)));
    await pressText(s, scope, /Agree and continue/);
    await s.page.waitForFunction((sel) => !document.querySelector(`${sel} .identity__legal`), { timeout: 15000 }, scope);
  }
}

async function shelfSignIn(s, who, label) {
  await shelfOpen(s);
  const submitAt = (await restingBox(await s.page.$('.signin .identity__form button[type="submit"]'))).y;
  const early = await s.page.evaluate(live, SHELF);
  check(`${s.frame}: ${label}: the shelf's widget holds a live token`, await liveIn(s, SHELF));
  const before = await sent(s, SIGN_IN);
  await type(s, '.signin #identity-email', who.email);
  await type(s, '.signin #identity-name', who.name);
  const submitNow = (await (await s.page.$('.signin .identity__form button[type="submit"]')).boundingBox()).y;
  const hostHeight = await s.page.$eval(`${SHELF} .botcheck`, (node) => node.getBoundingClientRect().height).catch(() => null);
  check(`${s.frame}: ${label}: Continue stays where it was drawn`, submitAt === submitNow, { drawnAt: submitAt, now: submitNow, widget: hostHeight, answeredWhenDrawn: Boolean(early) });
  await paceAuth();
  await s.page.keyboard.press('Enter');
  const send = await answered(s, SIGN_IN, before);
  check(`${s.frame}: ${label}: steeple accepted it`, send.status === 200, send);
  fresh(s, send, label);
  await agreeIfAsked(s, '.signin');
  await s.page.waitForFunction('!!__steeple.session.currentUser()', { timeout: 10000 });
  await s.page.waitForSelector('.signin__layer', { hidden: true, timeout: 10000 });
}

async function signOut(s) {
  await press(s, '.account');
  await press(s, '.account__out');
  await s.page.waitForFunction('!__steeple.session.currentUser()', { timeout: 10000 });
  await wait(600);
}

function dayAhead(n) {
  return new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
}

/* Native date entry follows the machine's field order; this one is day/month/year (HARNESS.md). */
async function dateInput(s, selector, value) {
  const [year, month, day] = value.split('-');
  for (const order of [day + month + year, month + day + year]) {
    await press(s, selector);
    for (let i = 0; i < 3; i += 1) await s.page.keyboard.press('ArrowLeft');
    await s.page.keyboard.type(order);
    await s.page.keyboard.press('Tab');
    if (await s.page.$eval(selector, (node) => node.value) === value) return;
  }
  throw new Error(`${selector} would not take ${value}`);
}

async function choose(s, selector, value) {
  const label = await s.page.$eval(selector, (node, wanted) => [...node.options].find((option) => option.value === wanted)?.textContent, value);
  await s.page.focus(selector);
  await s.page.keyboard.type(label);
  await s.page.keyboard.press('Tab');
}

async function compose(s, [venue, room], day, plans) {
  await goRoute(s.page, routes.apply(venue, room));
  await s.page.waitForSelector('#letter-date', { visible: true, timeout: 20000 });
  await s.page.waitForFunction(() => document.querySelector('#composer-timezone')?.textContent.includes('America/New York'), { timeout: 15000 });
  await dateInput(s, '#letter-date', dayAhead(day));
  await choose(s, '#letter-start', '09:30');
  await choose(s, '#letter-end', '11:30');
  await s.page.waitForFunction(() => /available right now/.test(document.querySelector('.composer__availability')?.textContent ?? ''), { timeout: 15000 });
  const activity = await s.page.$eval('#letter-activity', (node) => [...node.options].find((option) => option.value)?.textContent);
  await s.page.focus('#letter-activity');
  await s.page.keyboard.type(activity);
  await s.page.keyboard.press('Tab');
  await type(s, '#letter-size', '12');
  await type(s, '#letter-intent', plans);
}

const plansKept = (s, plans) => s.page.$eval('#letter-intent', (node, value) => node.value === value, plans);

/* The form's widget, measured once it has answered: it held its room, so the send never moved. */
async function formSteady(s, label) {
  await liveIn(s, FORM);
  const id = await hostIn(s, FORM);
  const { moved, gap } = await bc(s);
  if (SITE_KEY === KEYS.invisible) {
    check(`${s.frame}: ${label}: the invisible widget leaves no gap above the send`, gap[id] === 0, gap[id]);
    return;
  }
  check(`${s.frame}: ${label}: the widget stands just above the send`, gap[id] >= 65 && gap[id] <= 90, gap[id]);
  check(`${s.frame}: ${label}: the send stays where it was drawn when the widget arrives`, moved[id]?.most === 0, moved[id]);
}

/* Press send and follow whatever steeple asks for, until the request is filed. */
async function send(s, label, { who = null } = {}) {
  if (!who) await formSteady(s, label);
  const before = await sent(s, APPLY);
  await press(s, '.composer button[type="submit"]');
  if (who) {
    await s.page.waitForSelector('.composer .identity:not([hidden])', { timeout: 10000 });
    if (!(await s.page.$('.composer #identity-email'))) await pressText(s, '.composer .identity', /use an email/i);
    check(`${s.frame}: ${label}: the sign-in step's widget holds a live token`, await liveIn(s, STEP));
    check(`${s.frame}: ${label}: and the form's widget has gone`, !(await s.page.$(`${FORM} .botcheck`)));
    const signIns = await sent(s, SIGN_IN);
    await type(s, '.composer #identity-email', who.email);
    await type(s, '.composer #identity-name', who.name);
    await paceAuth();
    await s.page.keyboard.press('Enter');
    const signIn = await answered(s, SIGN_IN, signIns);
    check(`${s.frame}: ${label}: signing in on the way was accepted`, signIn.status === 200, signIn);
    fresh(s, signIn, `${label}: signing in on the way`);
    await pressText(s, '.composer .identity', /Agree and continue|Continue as/);
  }
  let answer = await answered(s, APPLY, before);
  check(`${s.frame}: ${label}: steeple checked the token and took the request`, [201, 402].includes(answer.status), answer);
  fresh(s, answer, label);
  if (answer.status === 402) {
    await s.page.waitForSelector('.composer #card-brand', { visible: true, timeout: 10000 });
    await type(s, '.composer #card-brand', 'Visa');
    await type(s, '.composer #card-last4', '4242');
    await s.page.keyboard.press('Enter');
    answer = await answered(s, APPLY, before + 1);
    check(`${s.frame}: ${label}, sent again after the card: steeple took it`, answer.status === 201, answer);
    fresh(s, answer, `${label}, sent again after the card`);
  }
  await s.page.waitForFunction(() => !document.querySelector('.composer')?.closest('.is-open'), { timeout: 15000 }).catch(() => {});
  return answer;
}

async function pageClean(s) {
  const state = await bc(s);
  check(`${s.frame}: no content-policy violation`, state.csp.length === 0, state.csp);
  check(`${s.frame}: no console error`, s.errors.length === 0, s.errors);
  check(`${s.frame}: never more than one widget at a time`, state.most <= 1, state.most);
}

/* Where focus is, in words a path can be judged by. */
const focusAt = (s) => s.page.evaluate(() => {
  const node = document.activeElement;
  if (node?.closest('.botcheck')) return 'widget';
  if (node?.closest('.composer__send') && node.tagName === 'BUTTON') return 'send';
  const where = node?.closest('.signin') ? 'panel' : node?.closest('.composer') ? 'form' : 'page';
  return `${where}:${node?.tagName.toLowerCase()}${node?.id ? `#${node.id}` : ''}`;
});

/* The widget takes a press for each control inside Cloudflare's frame, then lets go to `after`. */
function tabbedThrough(path, after) {
  const first = path.indexOf('widget');
  let out = first;
  while (out >= 0 && path[out] === 'widget') out += 1;
  return first >= 0 && out - first <= 4 && (after ? path[out] === after : out < path.length);
}

/* Tab from the address box goes through the shelf's widget and on; Escape puts the panel away. */
async function shelfFocus(s) {
  await shelfOpen(s);
  await liveIn(s, SHELF);
  await press(s, '.signin #identity-email');
  const path = [];
  for (let i = 0; i < 10; i += 1) {
    await s.page.keyboard.press('Tab');
    path.push(await focusAt(s));
  }
  check(`${s.frame}: Tab runs through the shelf's widget and out`, tabbedThrough(path, null), path);
  await press(s, '.signin #identity-email');
  await s.page.keyboard.press('Escape');
  await s.page.waitForSelector('.signin__layer', { hidden: true, timeout: 5000 });
  check(`${s.frame}: Escape puts the panel away, and its widget with it`, !(await s.page.$(`${SHELF} .botcheck`)));
}

/* Tab from the plans runs through the form's widget and on to the send. */
async function formFocus(s) {
  await liveIn(s, FORM);
  await press(s, '#letter-intent');
  const path = [];
  for (let i = 0; i < 24 && path.at(-1) !== 'send'; i += 1) {
    await s.page.keyboard.press('Tab');
    path.push(await focusAt(s));
  }
  check(`${s.frame}: Tab runs through the form's widget and on to the send`, tabbedThrough(path, 'send'), path.slice(-6));
}

async function stories(frame) {
  console.log(`\n── stories · ${frame} ──`);
  const s = await open(frame);
  s.expected.push(/status of 402 .*\/applications/);
  const who = { email: `bc-${frame}-${stamp}@demo.steeple.test`, name: `Bea ${frame === 'phone' ? 'Phone' : 'Desk'}` };
  const rooms = ROOMS[frame];
  let day = dayBase + (frame === 'phone' ? 0 : 1);
  await land(s);
  check(`${s.frame}: a page with nothing open draws no widget`, (await bc(s)).hosts === 0);
  await shelfFocus(s);

  await shelfSignIn(s, who, 'shelf sign-in 1');
  await signOut(s);
  await shelfSignIn(s, who, 'shelf sign-in 2, straight after');
  await goRoute(s.page, routes.browse());
  await wait(1200);
  await toShelf(s);
  await signOut(s);
  await shelfSignIn(s, who, 'shelf sign-in 3, after navigating away and back');
  await signOut(s);

  const plans = (n) => `Botcheck ${stamp} ${frame} ${n}: a quiet evening of board games for neighbours.`;
  await compose(s, rooms[0], day, plans(1));
  check(`${s.frame}: signed out, the form draws no widget of its own`, !(await s.page.$(`${FORM} .botcheck`)));
  await send(s, 'request 1, signed out', { who });
  await compose(s, rooms[1], (day += 2), plans(2));
  await formFocus(s);
  await shot(s, 'form-ticked');
  await send(s, 'request 2, straight after');
  await goRoute(s.page, routes.browse());
  await wait(1200);
  await compose(s, rooms[2], (day += 2), plans(3));
  await send(s, 'request 3, after navigating away and back');
  await toShelf(s);
  await signOut(s);
  await shelfSignIn(s, who, 'shelf sign-in 4, after the requests');
  await compose(s, rooms[3], (day += 2), plans(4));
  await send(s, 'request 4, after signing out and in');
  await pageClean(s);
  await s.page.browser().close();
}

/* Stop whatever listens on the API's port and start it again with `secret`. */
async function restartApi(secret) {
  if (!API_START) throw new Error('refused needs STEEPLE_BOTCHECK_API_START (HARNESS.md, "The bot check")');
  let pids = '';
  try { pids = execFileSync('/usr/sbin/lsof', ['-ti', `tcp:${API_PORT}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).trim(); } catch { /* nothing listening */ }
  for (const pid of pids.split('\n').filter(Boolean)) process.kill(Number(pid), 'SIGTERM');
  for (let i = 0; i < 50 && await fetch(`http://localhost:${API_PORT}/api/v1/geofence`).then(() => true, () => false); i += 1) await wait(200);
  const child = spawn('/bin/zsh', ['-c', API_START], {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, TURNSTILE_SECRET: secret },
  });
  child.unref();
  for (let i = 0; i < 150; i += 1) {
    if (await fetch(`http://localhost:${API_PORT}/api/v1/geofence`).then((r) => r.ok, () => false)) return;
    await wait(200);
  }
  throw new Error('the API did not come back');
}

const problemIn = (s, scope) => s.page.evaluate((sel) => [...document.querySelectorAll(`${sel} [role="alert"], ${sel} .identity__problem`)]
  .filter((node) => node.checkVisibility()).map((node) => node.textContent.trim()).join(' '), scope);

const typedKept = (s, who) => s.page.evaluate(() => [document.querySelector('.signin #identity-email').value, document.querySelector('.signin #identity-name').value])
  .then((kept) => kept[0] === who.email && kept[1] === who.name);

async function refusedSignIn(s, who, label, { recover }) {
  await shelfOpen(s);
  await liveIn(s, SHELF);
  const before = await sent(s, SIGN_IN);
  await type(s, '.signin #identity-email', who.email);
  await type(s, '.signin #identity-name', who.name);
  await paceAuth();
  await s.page.keyboard.press('Enter');
  const refused = await answered(s, SIGN_IN, before);
  check(`${s.frame}: ${label}: steeple refused the sign-in`, refused.status === 403 && refused.code === 'turnstile_failed', refused);
  spend(s, refused);
  await wait(800);
  check(`${s.frame}: ${label}: it says so plainly`, await problemIn(s, '.signin') === NOT_CHECKED, await problemIn(s, '.signin'));
  check(`${s.frame}: ${label}: nothing typed is lost`, await typedKept(s, who));
  await recover();
  await paceAuth();
  await press(s, '.signin .identity__form button[type="submit"]');
  const again = await answered(s, SIGN_IN, before + 1);
  check(`${s.frame}: ${label}: the next press goes through`, again.status === 200, again);
  fresh(s, again, `${label}: the next press`);
  await agreeIfAsked(s, '.signin');
  await s.page.waitForSelector('.signin__layer', { hidden: true, timeout: 10000 });
}

async function refusedRequest(s, label, plans, { recover }) {
  const before = await sent(s, APPLY);
  await liveIn(s, FORM);
  await press(s, '.composer button[type="submit"]');
  const refused = await answered(s, APPLY, before);
  check(`${s.frame}: ${label}: steeple refused the request`, refused.status === 403 && refused.code === 'turnstile_failed', refused);
  spend(s, refused);
  await wait(800);
  const words = await s.page.$eval('.composer', (node) => node.textContent);
  check(`${s.frame}: ${label}: it says so plainly beside the send`, words.includes(NOT_CHECKED) && !/turnstile/i.test(words));
  check(`${s.frame}: ${label}: nothing typed is lost`, await plansKept(s, plans));
  await recover();
  await press(s, '.composer button[type="submit"]');
  const again = await answered(s, APPLY, before + 1);
  check(`${s.frame}: ${label}: the next press goes through`, again.status === 201, again);
  fresh(s, again, `${label}: the next press`);
}

async function refused(frame) {
  for (const kind of ['fail', 'spent']) {
    console.log(`\n── refused (${kind} secret) · ${frame} ──`);
    await restartApi(SECRETS.pass);
    const s = await open(frame);
    s.expected.push(/status of 403 .*\/(auth\/sessions|applications)/, /status of 402 .*\/applications/, /status of 401 .*\/auth\/sessions/);
    // The proxy answers 502 while the suite has the API down between secrets.
    s.expected.push(/status of 502 .*\/api\/v1\/(events|me\/notifications\/stream)/);
    const who = { email: `bc-refused-${kind}-${frame}-${stamp}@demo.steeple.test`, name: 'Cal Refused' };
    const rooms = ROOMS[frame];
    let day = dayBase + 30 + (frame === 'phone' ? 0 : 1) + (kind === 'fail' ? 0 : 8);
    await land(s);
    await restartApi(SECRETS[kind]);
    await refusedSignIn(s, who, 'sign-in', { recover: () => restartApi(SECRETS.pass) });
    const plans = (n) => `Botcheck ${stamp} refused ${kind} ${n}: chess club, two tables and a kettle.`;
    await compose(s, rooms[0], day, plans(1));
    await send(s, 'a request to put a card on file');
    await compose(s, rooms[1], (day += 2), plans(2));
    await restartApi(SECRETS[kind]);
    await refusedRequest(s, 'request', plans(2), { recover: () => restartApi(SECRETS.pass) });
    await pageClean(s);
    await s.page.browser().close();
  }
}

/*
 * A sign-in beside the page, with the test token an API on the passing secret
 * accepts, for a page whose own widget will not answer by itself; then a reload restores it.
 */
async function signInBeside(s, who) {
  await paceAuth();
  const accessToken = await s.page.evaluate(async (email, name, token) => {
    const response = await fetch('/api/v1/auth/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'dev', idToken: `${email}|${name}`, turnstileToken: token, device: { platform: 'web' }, refreshTransport: 'cookie' }),
    });
    return (await response.json()).accessToken;
  }, who.email, who.name, DUMMY_TOKEN);
  await agreeCurrent(accessToken);
  await land(s);
  await s.page.waitForFunction('!!__steeple.session.currentUser()', { timeout: 15000 });
}

/* A press that the widget has not answered for sends nothing and says why, keeping what was typed. */
async function heldBack(s, { scope, pattern, button, words, kept, label }) {
  const before = await sent(s, pattern);
  await press(s, button);
  await s.page.waitForFunction((sel, text) => document.querySelector(sel)?.textContent.includes(text), { timeout: 15000 }, scope, words).catch(() => {});
  await wait(1500);
  check(`${s.frame}: ${label}: nothing was sent`, await sent(s, pattern) === before);
  check(`${s.frame}: ${label}: it says why, plainly`, await s.page.$eval(scope, (node, text) => node.textContent.includes(text), words));
  check(`${s.frame}: ${label}: nothing typed is lost`, await kept());
}

async function blocked(frame) {
  console.log(`\n── blocked site key · ${frame} ──`);
  const s = await open(frame);
  // Cloudflare's own frame reports the blocking key's failure in its console.
  s.expected.push(/challenges\.cloudflare\.com/);
  await land(s);
  const who = { email: `bc-blocked-${frame}-${stamp}@demo.steeple.test`, name: 'Dee Blocked' };
  await shelfOpen(s);
  await type(s, '.signin #identity-email', who.email);
  await type(s, '.signin #identity-name', who.name);
  await wait(9000);
  await shot(s, 'shelf-failed');
  await heldBack(s, { scope: '.signin', pattern: SIGN_IN, button: '.signin .identity__form button[type="submit"]', words: NOT_CHECKED, kept: () => typedKept(s, who), label: 'sign-in under the blocking key' });
  await s.page.keyboard.press('Escape');
  await signInBeside(s, who);
  const plans = `Botcheck ${stamp} blocked ${frame}: a reading group of eight.`;
  await compose(s, ROOMS[frame][0], dayBase + 60 + (frame === 'phone' ? 0 : 1), plans);
  await heldBack(s, { scope: '.composer .letter__foot', pattern: APPLY, button: '.composer button[type="submit"]', words: NOT_CHECKED, kept: () => plansKept(s, plans), label: 'request under the blocking key' });
  await (await s.page.$('.composer .composer__send')).scrollIntoView();
  await shot(s, 'form-failed');
  await pageClean(s);
  await s.page.browser().close();
}

const challengeShown = (s, slot) => s.page.evaluate((sel) => {
  const node = document.querySelector(`${sel} .botcheck`);
  return Boolean(node) && node.getBoundingClientRect().height >= 65 && node.checkVisibility();
}, slot);

/* Tick Cloudflare's box, at the left of the widget's frame, the way a person would. */
async function answerChallenge(s, slot) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const box = await restingBox(await s.page.waitForSelector(`${slot} .botcheck`, { visible: true }));
    await s.page.mouse.move(box.x + 30, box.y + box.height / 2 - 4);
    await s.page.mouse.click(box.x + 30, box.y + box.height / 2 - 4);
    if (await liveIn(s, slot, 6000)) return true;
    await shot(s, `challenge-miss-${attempt}`);
  }
  return false;
}

async function challenge(frame) {
  console.log(`\n── always-challenge site key · ${frame} ──`);
  const s = await open(frame);
  s.expected.push(/challenges\.cloudflare\.com/, /status of 402 .*\/applications/);
  await land(s);
  const who = { email: `bc-challenge-${frame}-${stamp}@demo.steeple.test`, name: 'Eve Challenge' };
  await shelfOpen(s);
  await type(s, '.signin #identity-email', who.email);
  await type(s, '.signin #identity-name', who.name);
  await wait(9000);
  check(`${s.frame}: the shelf shows the challenge`, await challengeShown(s, SHELF));
  await shot(s, 'shelf-challenge');
  await heldBack(s, { scope: '.signin', pattern: SIGN_IN, button: '.signin .identity__form button[type="submit"]', words: WAITING, kept: () => typedKept(s, who), label: 'sign-in before the challenge is answered' });
  check(`${s.frame}: the shelf's challenge can be answered`, await answerChallenge(s, SHELF));
  const before = await sent(s, SIGN_IN);
  await paceAuth();
  await press(s, '.signin .identity__form button[type="submit"]');
  const signIn = await answered(s, SIGN_IN, before);
  check(`${s.frame}: then the sign-in goes through`, signIn.status === 200, signIn);
  fresh(s, signIn, 'the answered sign-in');
  await agreeIfAsked(s, '.signin');
  await s.page.waitForSelector('.signin__layer', { hidden: true, timeout: 10000 });

  const plans = `Botcheck ${stamp} challenge ${frame}: a choir rehearsal for twelve.`;
  await compose(s, ROOMS[frame][1], dayBase + 70 + (frame === 'phone' ? 0 : 1), plans);
  await wait(9000);
  check(`${s.frame}: a signed-in guest sees the challenge in the request form`, await challengeShown(s, FORM));
  const { moved } = await bc(s);
  const id = await hostIn(s, FORM);
  check(`${s.frame}: the send did not move when the challenge arrived`, moved[id]?.most === 0, moved[id]);
  await (await s.page.$(FORM)).scrollIntoView();
  await shot(s, 'form-challenge');
  await heldBack(s, { scope: '.composer .letter__foot', pattern: APPLY, button: '.composer button[type="submit"]', words: WAITING, kept: () => plansKept(s, plans), label: 'a request before the challenge is answered' });
  await shot(s, 'form-challenge-said');
  for (let round = 1; round <= 2; round += 1) {
    check(`${s.frame}: the form's challenge can be answered (${round})`, await answerChallenge(s, FORM));
    if (round === 1) await shot(s, 'form-challenge-answered');
    const count = await sent(s, APPLY);
    await press(s, '.composer button[type="submit"]');
    const answer = await answered(s, APPLY, count);
    check(`${s.frame}: then the request goes through (${round})`, [201, 402].includes(answer.status), answer);
    fresh(s, answer, `the answered request (${round})`);
    if (answer.status !== 402) break;
    await s.page.waitForSelector('.composer #card-brand', { visible: true, timeout: 10000 });
    await type(s, '.composer #card-brand', 'Visa');
    await type(s, '.composer #card-last4', '4242');
    await s.page.keyboard.press('Enter');
    await wait(9500);
    check(`${s.frame}: after the card, the new challenge held the resend back`, await sent(s, APPLY) === count + 1);
  }
  await pageClean(s);
  await s.page.browser().close();
}

async function invisible(frame) {
  console.log(`\n── invisible site key · ${frame} ──`);
  const s = await open(frame);
  s.expected.push(/status of 402 .*\/applications/);
  await land(s);
  const who = { email: `bc-invisible-${frame}-${stamp}@demo.steeple.test`, name: 'Flo Invisible' };
  await signInBeside(s, who);
  const plans = (n) => `Botcheck ${stamp} invisible ${frame} ${n}: a parents' evening.`;
  await compose(s, ROOMS[frame][2], dayBase + 80 + (frame === 'phone' ? 0 : 1), plans(1));
  await send(s, 'request 1 under the invisible key');
  await compose(s, ROOMS[frame][3], dayBase + 82 + (frame === 'phone' ? 0 : 1), plans(2));
  const { moved } = await bc(s);
  const id = await hostIn(s, FORM);
  check(`${s.frame}: once the page knows the widget is invisible, the send never moves`, moved[id]?.most === 0, moved[id]);
  await (await s.page.$('.composer .composer__send')).scrollIntoView();
  await shot(s, 'form-invisible');
  await send(s, 'request 2 under the invisible key');
  await toShelf(s);
  await signOut(s);
  await shelfOpen(s);
  await liveIn(s, SHELF);
  check(`${s.frame}: the shelf leaves no gap for the invisible widget`, await s.page.$eval(SHELF, (node) => node.getBoundingClientRect().height) === 0);
  await shot(s, 'shelf-invisible');
  await pageClean(s);
  await s.page.browser().close();
}

const GROUPS = { stories, refused, blocked, challenge, invisible };
const NEEDS = { blocked: KEYS.block, challenge: KEYS.challenge, invisible: KEYS.invisible, stories: KEYS.pass, refused: KEYS.pass };
console.log(`bot check · ${GROUP} · ${WEB} · site key ${SITE_KEY} · captures ${SHOTS}`);
if (NEEDS[GROUP] !== SITE_KEY) throw new Error(`${GROUP} needs the dev server and STEEPLE_BOTCHECK_SITE_KEY on ${NEEDS[GROUP]}`);
try {
  for (const frame of FRAMES) await GROUPS[GROUP](frame);
} finally {
  await closeBrowsers();
}
console.log(`\n${checks - failed}/${checks} checks passed`);
process.exit(failed ? 1 : 0);
