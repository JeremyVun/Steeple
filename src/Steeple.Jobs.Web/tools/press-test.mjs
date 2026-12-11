#!/usr/bin/env node
/*
 * The hands-on suite: every fault a person found by pressing the site as a
 * careless person does, held by a test that presses the same way (design
 * §17.22, §17.23). Read tools/HARNESS.md first.
 *
 *   node tools/press-test.mjs                    every group
 *   node tools/press-test.mjs --group double     one group
 *   node tools/press-test.mjs --list             the group names
 *
 * Real input only: the pointer moved and pressed at the middle of the
 * control as it is drawn (a touch tap at 390×844), the wheel or a finger's
 * drag to bring a control into view, the keyboard, and the browser's own file
 * chooser. The page is read with `evaluate`, never pressed, typed into or
 * scrolled by it. A group is named after the fault it holds (S1 to S18 of the
 * seeker's pass, `runs/qa-seeker/faults.md`; T1 to T11 of the second,
 * `runs/qa2-seeker/faults.md`, design §17.26).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  API, BASE, api, applyOverApi, fixtures, mailbox, main, open as openPage, pdfBytes, person, publish, roleBody, sleep, unique,
} from './suite.mjs';

const REGION = ['VA', 'DC', 'MD'];
// Rows the typing has just drawn take no press for 400 ms (design §17.28, Q11): a person's press comes after that.
const LANDING = 450;
const ASK_APPLY = 'You have an application you haven’t sent. Sign out and discard it?';
const EMPTY_FILE = 'That file is empty. Choose another file.';

// The dev server reloads every open page whenever another session saves a file, which would empty a form mid-test.
const VITE_CLIENT_STUB = 'export const createHotContext = () => ({ accept() {}, dispose() {}, prune() {}, invalidate() {}, on() {}, off() {}, send() {}, data: {} });'
  + 'export const updateStyle = (id, css) => { const el = document.createElement("style"); el.textContent = css; document.head.append(el); };'
  + 'export const removeStyle = () => {}; export const injectQuery = (url) => url;';
const quiet = { match: (url) => url.endsWith('/@vite/client'), answer: { status: 200, contentType: 'text/javascript', body: VITE_CLIENT_STUB } };

async function open(frame, address, t, options = {}) {
  const s = await openPage(frame, null, t, options);
  s.rules.push(quiet);
  if (address != null) await s.goto(address, options);
  return new Hand(s);
}

/* ── a person's hands ───────────────────────────────────────────────── */

class Hand {
  constructor(s) {
    this.s = s;
    this.page = s.page;
    this.t = s.t;
    this.phone = s.phone;
    this.f = s.frameName;
  }

  /* Where a control is drawn, read from the page: its box, and what is on top of its middle. */
  box(selector, nth = 0) {
    return this.page.evaluate((sel, n) => {
      const el = [...document.querySelectorAll(sel)].filter((one) => {
        const r = one.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(one).visibility !== 'hidden';
      })[n];
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const inView = x >= 0 && y >= 0 && x <= window.innerWidth && y <= window.innerHeight;
      const top = inView ? document.elementFromPoint(x, y) : null;
      const scroller = (() => {
        for (let up = el.parentElement; up; up = up.parentElement) {
          const style = getComputedStyle(up);
          if (/auto|scroll/.test(style.overflowY) && up.scrollHeight > up.clientHeight + 1) {
            const b = up.getBoundingClientRect();
            return { x: b.left + b.width / 2, top: Math.max(b.top, 0), bottom: Math.min(b.bottom, window.innerHeight) };
          }
        }
        return null;
      })();
      return {
        x, y, top: r.top, bottom: r.bottom, left: r.left, right: r.right, inView, scroller,
        clear: !!top && (top === el || el.contains(top)),
        over: top ? `${top.tagName.toLowerCase()}${top.id ? '#' + top.id : ''}.${String(top.className).split(/\s+/)[0]}` : 'nothing',
      };
    }, selector, nth);
  }

  /* The wheel over the control's scrolling box, or a finger's drag on a phone. Positive moves the content up. */
  async scrollBy(dy, at) {
    if (this.phone) {
      let left = dy;
      while (Math.abs(left) > 2) {
        const step = Math.max(-300, Math.min(300, left));
        const x = at?.x ?? 195;
        const y0 = step > 0 ? Math.min((at?.y ?? 500) + 150, 760) : Math.max((at?.y ?? 400) - 150, 120);
        await this.page.touchscreen.touchStart(x, y0);
        for (let i = 1; i <= 6; i += 1) await this.page.touchscreen.touchMove(x, y0 - (step * i) / 6);
        await this.page.touchscreen.touchEnd();
        left -= step;
        await sleep(250);
      }
    } else {
      await this.page.mouse.move(at?.x ?? 720, at?.y ?? 450);
      let left = dy;
      while (Math.abs(left) > 2) {
        const step = Math.max(-300, Math.min(300, left));
        await this.page.mouse.wheel({ deltaY: step });
        left -= step;
        await sleep(40);
      }
      await sleep(200);
    }
  }

  /* Bring a control into the window as a person would, by scrolling its box. */
  async reach(selector, nth = 0) {
    for (let i = 0; i < 8; i += 1) {
      const b = await this.box(selector, nth);
      if (!b) return null;
      const high = this.phone ? 110 : 60;
      if (b.top >= high && b.bottom <= this.s.frame.height - 20) return b;
      if (!b.scroller && b.top >= 0 && b.bottom <= this.s.frame.height) return b;
      const lo = b.scroller ? b.scroller.top : 0;
      const hi = b.scroller ? b.scroller.bottom : this.s.frame.height;
      const at = b.scroller ? { x: b.scroller.x, y: (lo + hi) / 2 } : { x: this.phone ? 195 : 720, y: (lo + hi) / 2 };
      const before = b.y;
      await this.scrollBy(b.y - (lo + hi) / 2, at);
      const after = await this.box(selector, nth);
      if (after && Math.abs(after.y - before) < 1) return after;
    }
    return this.box(selector, nth);
  }

  /* Press where the control is drawn, as the pointer or a finger does; it fails when something else is on top. */
  async press(selector, { nth = 0, count = 1, wait = 250, scroll = true } = {}) {
    const b = scroll ? await this.reach(selector, nth) : await this.box(selector, nth);
    if (!b) throw new Error(`cannot press ${selector}: not on the screen`);
    if (!b.inView || !b.clear) throw new Error(`cannot press ${selector}: ${b.inView ? `covered by ${b.over}` : 'outside the window'}`);
    await this.pressAt(b.x, b.y, count);
    await this.s.settle(wait);
    return b;
  }

  async pressAt(x, y, count = 1) {
    if (this.phone) {
      for (let i = 0; i < count; i += 1) await this.page.touchscreen.tap(x, y);
    } else {
      await this.page.mouse.move(x, y, { steps: 3 });
      await this.page.mouse.click(x, y, { count });
    }
  }

  async typeIn(selector, text) {
    await this.press(selector, { wait: 80 });
    await this.page.keyboard.type(text, { delay: 5 });
    await this.s.settle(120);
  }

  async keys(name, times = 1, wait = 120) {
    for (let i = 0; i < times; i += 1) {
      const parts = name.split('+');
      const key = parts.pop();
      for (const held of parts) await this.page.keyboard.down(held);
      await this.page.keyboard.press(key);
      for (const held of parts.reverse()) await this.page.keyboard.up(held);
      await sleep(40);
    }
    await this.s.settle(wait);
  }

  /* The browser's own file chooser, opened by pressing the control. */
  async choose(selector, file) {
    const [chooser] = await Promise.all([this.page.waitForFileChooser({ timeout: 8000 }), this.press(selector, { wait: 0 })]);
    await chooser.accept([file]);
    await this.s.settle(400);
  }

  /* What has the keyboard: its id, or its act and key. */
  focus() {
    return this.page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return 'body';
      return el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}[${el.getAttribute('data-act') ?? ''}${el.getAttribute('data-key') ? ':' + el.getAttribute('data-key') : ''}]`;
    });
  }

  probe() { return this.page.evaluate(() => window.__probe()); }
  address() { return this.page.evaluate(() => window.location.pathname + window.location.search); }
  text(selector) { return this.s.text(selector); }
  exists(selector) { return this.s.exists(selector); }
  until(what, label, timeout) { return this.s.until(what, label, timeout); }
  close() { return this.s.close(); }

  /* Sign in through the panel's development form, pressing and typing. With no panel on the screen, the header's "Sign in" opens one. */
  async signIn(email, name) {
    if (!await this.exists('#js-devsign-email')) await this.press(this.phone ? '#js-top-signin' : '#js-nav-signin', { wait: 300 });
    await this.until('#js-devsign-email', 'the sign-in panel');
    await this.typeIn('#js-devsign-email', email);
    await this.typeIn('#js-devsign-name', name);
    await this.press('#js-devsign-go', { wait: 300 });
    await this.until(() => document.getElementById('js').dataset.account === 'in', 'the page to say signed in', 20000);
    await this.s.settle(400);
  }

  /* Browser history, as its buttons do it. */
  async back() {
    await this.page.goBack({ waitUntil: 'load', timeout: 15000 }).catch(() => null);
    await this.s.settle(500);
  }

  async forward() {
    await this.page.goForward({ waitUntil: 'load', timeout: 15000 }).catch(() => null);
    await this.s.settle(500);
  }

  async reload() {
    await this.page.reload({ waitUntil: 'load', timeout: 30000 });
    await this.s.ready();
  }

  save(name) { return this.s.save(name); }
}

/* ── what the groups share ──────────────────────────────────────────── */

async function seedRole() {
  const jobs = (await api('GET', '/jobs')).body.items;
  const role = jobs.find((job) => !job.statementOfFaith && job.place && !job.isRemote && REGION.includes(job.place.state));
  if (!role) throw new Error('the seed has no role to apply for');
  return role;
}

const seeker = () => ({ email: `${unique('press')}@example.org`, name: 'Press Seeker' });

const LONG_PLACE = 'near:inst:reformed-theological-seminary-washington-dc';
const accountButton = (h) => (h.phone ? '#js-top-account' : '#js-nav-account');

/* An employer with one listed role of its own. */
async function ownRole(title) {
  const employer = await person(`${unique('press-employer')}@example.org`, 'Press Employer');
  const role = await publish(employer, roleBody(unique('Press Chapel'), title));
  return { employer, role };
}

/* An application over the API with a note of the caller's choosing. */
async function applyWith(who, slug, note) {
  const form = new FormData();
  form.append('note', note);
  form.append('replyEmail', who.email);
  form.append('resume', new Blob([pdfBytes()]), 'cv.pdf');
  form.append('extra', '{}');
  const response = await fetch(`${API}/api/v1/jobs/${slug}/applications`, { method: 'POST', body: form, headers: { authorization: `Bearer ${who.token}` } });
  if (response.status !== 201) throw new Error(`applying for ${slug} answered ${response.status}`);
  return response.json();
}

/* Another tab brought to the front and this one brought back: the page is hidden, then shown. */
async function otherTab(h) {
  const other = await h.page.browserContext().newPage();
  await other.bringToFront();
  await sleep(400);
  await h.page.bringToFront();
  await other.close();
  await h.s.settle(300);
}

/* An empty file named as a PDF, as the tester chose. */
function emptyFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'steeple-jobs-empty-'));
  const file = path.join(dir, 'empty.pdf');
  fs.writeFileSync(file, '');
  return { file, remove: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

const tops = (h) => h.page.evaluate(() => ['#js-count', '#js-filters-open', '#js-listwrap', '.js-switch']
  .map((sel) => Math.round((document.querySelector(sel)?.getBoundingClientRect().top ?? -1) * 10) / 10));

const groups = {};

/* S1: Filters beside the apply form works as on the board, and the next press in the note keeps the keyboard there. */
groups.filtersApply = async (t) => {
  const role = await seedRole();
  const who = seeker();
  const h = await open('desktop', `/role/${role.slug}/apply`, t);
  try {
    await h.signIn(who.email, who.name);
    await h.until('#js-q-note', 'the form');
    await h.press('#js-filters-open', { wait: 300 });
    t.ok(await h.exists('#js-filters'), 'desktop: "Filters" beside the apply form opens the panel');
    t.eq(await h.page.evaluate(() => document.getElementById('js-filters-open').getAttribute('aria-expanded')), 'true', 'desktop: and says so');
    const before = (await h.probe()).rolesHere;
    await h.press('#js-filters [data-act="filter-toggle"][data-key="fullTime"]');
    await h.press('#js-filters-done', { wait: 300 });
    const p = await h.probe();
    t.ok(!await h.exists('#js-filters'), 'desktop: "Show n roles" closes it');
    t.ok(p.rolesHere < before && p.filters.includes('Full-time'), 'desktop: the change narrows the list', [before, p.rolesHere, p.filters]);
    t.eq([new URL(await h.page.url()).pathname, p.step], [`/role/${role.slug}/apply`, 'form'], 'desktop: the form stays as it was');
    await h.typeIn('#js-q-note', 'Typed after Filters.');
    t.eq([await h.focus(), await h.s.value('#js-q-note')], ['#js-q-note', 'Typed after Filters.'], 'desktop: a press in the note then puts the keyboard there and keeps what is typed');

    await h.press('#js-filters-open', { wait: 300 });
    const outside = await h.page.evaluate(() => {
      const panel = document.getElementById('js-filters').getBoundingClientRect();
      return panel.right + 60 < window.innerWidth ? { x: panel.right + 40, y: 450 } : { x: 720, y: panel.bottom + 30 };
    });
    await h.pressAt(outside.x, outside.y);
    await h.s.settle(300);
    t.ok(!await h.exists('#js-filters'), 'desktop: a press outside closes Filters');
    await h.typeIn('#js-q-note', ' And more.');
    t.eq(await h.s.value('#js-q-note'), 'Typed after Filters. And more.', 'desktop: the press after it goes where it lands, and typing reaches the note');
  } finally {
    await h.close();
  }
};

/* S2 and S4: `/applied?role=` shows the application it names, listed or not, after a reload and when the account's reads are late. */
async function goneOn(t, frame) {
  const employer = await person(`${unique('press-employer')}@example.org`, 'Press Employer');
  const org = unique('Press Chapel');
  const kept = await publish(employer, roleBody(org, 'Choir Director'));
  const closed = await publish(employer, roleBody(org, 'Sexton'));
  const who = seeker();
  const me = await person(who.email, who.name);
  await applyOverApi(me, kept.slug, pdfBytes(), 'cv.pdf');
  const gone = await applyOverApi(me, closed.slug, pdfBytes(), 'gone.pdf');
  const shut = await api('POST', `/jobs/${closed.id}/close`, { token: employer.token });
  t.ok(shut.status < 300, `${frame}: the employer closes one role`, shut.status);

  const h = await open(frame, `/applied?role=${closed.slug}`, t);
  try {
    await h.signIn(who.email, who.name);
    const shows = () => h.page.evaluate(() => ({
      address: window.location.pathname + window.location.search,
      gone: /This role is no longer listed\./.test(document.getElementById('js-sheet')?.innerText ?? ''),
      withdraw: [...document.querySelectorAll('#js-sent-withdraw')].filter((el) => el.getBoundingClientRect().width > 0).map((el) => el.getAttribute('data-id')),
      pane: document.getElementById('js').getAttribute('data-pane'),
    }));
    await h.until(() => /This role is no longer listed\./.test(document.getElementById('js-sheet')?.innerText ?? ''), 'the role no longer listed');
    const want = { address: `/applied?role=${closed.slug}`, gone: true, withdraw: [gone.id] };
    const first = await shows();
    t.eq({ address: first.address, gone: first.gone, withdraw: first.withdraw }, want, `${frame}: signed in at the address, it shows the application it names`);

    for (const late of [0, 2500]) {
      if (late) h.s.rules.push({ match: (url, req) => req.method() === 'GET' && /\/api\/v1\/me\/job-applications$/.test(url), once: true, delay: late });
      await h.reload();
      const seen = [];
      for (let i = 0; i < 25; i += 1) {
        seen.push(await shows());
        if (seen.at(-1).gone && i > 4) break;
        await sleep(200);
      }
      const end = seen.at(-1);
      t.eq({ address: end.address, gone: end.gone, withdraw: end.withdraw }, want, `${frame}: after a reload${late ? ' with the applications read 2.5 s late' : ''}, the same application`);
      const strays = seen.filter((one) => one.address !== want.address || one.withdraw.some((id) => id !== gone.id));
      t.eq(strays.length, 0, `${frame}: and at no moment another address or another application's Withdraw`, strays[0]);
      if (frame === 'phone') t.eq(end.pane, 'right', `${frame}: the application is the screen, not the list`);
    }
  } finally {
    await h.close();
  }
}

groups.appliedGone = async (t) => {
  await goneOn(t, 'desktop');
  await goneOn(t, 'phone');
};

/* S4: the confirmation email's link asks a signed-out person to sign in, then shows what was sent. */
groups.emailLink = async (t) => {
  const role = await seedRole();
  const who = seeker();
  const me = await person(who.email, who.name);
  await applyOverApi(me, role.slug, pdfBytes(), 'cv.pdf');
  const subject = `Application sent: ${role.title} at ${role.employer.name}`;
  let mail = null;
  for (let i = 0; i < 20 && !mail; i += 1) {
    mail = (await mailbox()).find((one) => one.to === who.email && one.subject === subject);
    if (!mail) await sleep(500);
  }
  if (!t.ok(!!mail, 'the confirmation is in the dev mailbox')) return;
  const link = (mail.textBody.match(/https?:\/\/\S+/g) ?? [])[0];
  t.ok(/^See what you sent on Steeple: /m.test(mail.textBody), 'the link keeps its words');
  const url = new URL(link);
  t.eq(url.searchParams.get('goto'), `/applied?role=${role.slug}`, 'the link goes to the application');
  for (const frame of ['desktop', 'phone']) {
    const h = await open(frame, url.pathname + url.search, t);
    try {
      t.eq(await h.address(), `/applied?role=${role.slug}`, `${frame}: opened signed out, the address is the application's`);
      t.ok(await h.exists('#js-devsign-email'), `${frame}: and the screen asks the person to sign in`);
      await h.signIn(who.email, who.name);
      await h.until(() => /Applied [A-Z]/.test(document.getElementById('js-sheet')?.innerText ?? ''), 'what was sent');
      t.match(await h.text('#js-sheet'), /Sent by a suite\./, `${frame}: signed in, it shows the note that was sent`);
      t.eq(await h.address(), `/applied?role=${role.slug}`, `${frame}: at the same address`);
    } finally {
      await h.close();
    }
  }
};

/* S3: the legal pages say where "Delete account" is, and it is there. */
groups.legal = async (t) => {
  for (const page of ['/privacy.html', '/terms.html']) {
    const response = await fetch(BASE + page);
    const text = (await response.text()).replace(/\s+/g, ' ');
    t.ok(/"Delete account" is in the account menu, under your initial at the top right\./.test(text), `${page} names the account menu`);
    t.ok(!/foot of "Roles you applied for"/.test(text), `${page} no longer sends people to the lists' foot`);
  }
  const who = seeker();
  const h = await open('desktop', '/', t);
  try {
    await h.signIn(who.email, who.name);
    await h.press('#js-nav-account', { wait: 200 });
    t.ok(await h.exists('#js-acct-delete'), '"Delete account" is in the account menu');
  } finally {
    await h.close();
  }
};

/* S5: the title of a "near" place. */
groups.title = async (t) => {
  const h = await open('desktop', '/', t);
  try {
    await h.press('#js-where');
    await h.page.keyboard.type('alex', { delay: 20 });
    await h.s.settle(200);
    const at = await h.page.evaluate(() => [...document.querySelectorAll('#js-suggest-list [role="option"]')]
      .findIndex((li) => /^Near Alexandria|Alexandria, VA/.test(li.innerText)));
    await sleep(LANDING);
    await h.press('#js-suggest-list [role="option"]', { nth: Math.max(0, at), wait: 500 });
    const p = await h.probe();
    t.eq(p.placeKind, 'near', 'Alexandria is chosen as a place near it');
    t.eq(await h.page.title(), `Steeple: ministry roles near ${p.place.replace(/^Near /, '')}`, 'the title reads "ministry roles near {town}"');
    await h.press('#js-where');
    await h.page.keyboard.type('washington', { delay: 20 });
    await h.s.settle(200);
    const area = await h.page.evaluate(() => [...document.querySelectorAll('#js-suggest-list [role="option"]')].findIndex((li) => / area/.test(li.innerText)));
    if (area >= 0) {
      await sleep(LANDING);
      await h.press('#js-suggest-list [role="option"]', { nth: area, wait: 500 });
      t.match(await h.page.title(), /^Steeple: ministry roles in the .+ area$/, 'an area reads "ministry roles in the … area"');
    }
  } finally {
    await h.close();
  }
};

/* S6: Back takes off the last thing done; a place and a filter are two steps. */
async function filterBackOn(t, frame) {
  const f = frame;
  const h = await open(frame, null, t);
  try {
    await h.page.goto(`${BASE}/terms.html`, { waitUntil: 'load' });
    await h.s.goto('/');
    await h.press('#js-filters-open', { wait: 300 });
    await h.press('#js-filters [data-act="filter-toggle"][data-key="fullTime"]');
    await h.press('#js-filters-done', { wait: 300 });
    t.eq(await h.address(), '/?h=fullTime', `${f}: Filters closed on Full-time`);
    await h.back();
    t.eq([new URL(h.page.url()).origin === new URL(BASE).origin, await h.address().catch(() => null)], [true, '/'],
      `${f}: Back takes the filter off and stays on the board`);
    t.eq((await h.probe()).filters, [], `${f}: with no filter on`);
    await h.forward();
    t.eq([await h.address(), (await h.probe()).filters], ['/?h=fullTime', ['Full-time']], `${f}: Forward puts it back`);

    await h.press('#js-filters-open', { wait: 300 });
    await h.press('#js-filters [data-act="filter-toggle"][data-key="partTime"]');
    await h.press('#js-filters [data-act="filter-toggle"][data-key="partTime"]');
    await h.press('#js-filters-done', { wait: 300 });
    await h.back();
    t.eq(await h.address(), '/', `${f}: Filters closed on the set it opened with adds no step`);
    await h.forward();

    await h.press('#js-where');
    await h.page.keyboard.type('balt', { delay: 20 });
    await h.s.settle(200);
    await sleep(LANDING);
    await h.press('#js-suggest-list [role="option"]', { wait: 500 });
    const place = (await h.probe()).place;
    await h.press('#js-filters-open', { wait: 300 });
    await h.press('#js-filters [data-act="filter-toggle"][data-key="partTime"]');
    await h.press('#js-filters-done', { wait: 300 });
    let p = await h.probe();
    t.eq([p.place, p.filters], [place, ['Full-time', 'Part-time']], `${f}: a place, then a filter`);
    await h.back();
    p = await h.probe();
    t.eq([p.place, p.filters], [place, ['Full-time']], `${f}: Back takes off the filter and keeps the place`);
    await h.back();
    p = await h.probe();
    t.ok(p.place !== place && p.filters.length === 1, `${f}: Back again takes off the place`, [p.place, p.filters]);
  } finally {
    await h.close();
  }

  const c = await open(frame, '/?h=partTime&e=church', t);
  try {
    await c.press('#js-head [data-act="filter-remove"][data-key="partTime"]', { wait: 300 });
    t.eq(await c.address(), '/?e=church', `${f}: a chip under the Where box removed`);
    await c.back();
    t.eq(await c.address(), '/?e=church&h=partTime', `${f}: Back puts the chip back`);
  } finally {
    await c.close();
  }
}

groups.filterBack = async (t) => {
  await filterBackOn(t, 'desktop');
  await filterBackOn(t, 'phone');
};

/* S7: a double press on a button that opens a panel or menu leaves it open. */
groups.double = async (t) => {
  const who = seeker();
  const h = await open('desktop', '/', t);
  try {
    await h.press('#js-filters-open', { count: 2, wait: 400 });
    t.ok(await h.exists('#js-filters'), 'desktop: a double press on "Filters" leaves the panel open');
    await h.keys('Escape');
    await h.press('#js-nav-signin', { count: 2, wait: 400 });
    t.ok(await h.exists('#js-signpop'), 'desktop: a double press on "Sign in" leaves the panel open');
    await h.signIn(who.email, who.name);
    await h.press('#js-nav-account', { count: 2, wait: 400 });
    t.ok(await h.exists('#js-acct-menu'), 'desktop: a double press on the account button leaves the menu open');
    await h.keys('Escape');
    await h.press('#js-where', { count: 2, wait: 400 });
    t.ok(await h.exists('#js-where-input') && await h.focus() === '#js-where-input', 'desktop: a double press on the Where box leaves it open, typing in it');
    await h.keys('Escape');
    const button = await h.press('#js-filters-open', { wait: 700 });
    await h.pressAt(button.x, button.y);
    await h.s.settle(300);
    t.ok(!await h.exists('#js-filters'), 'desktop: two presses apart on "Filters" still open and close it');
  } finally {
    await h.close();
  }
  const phone = await open('phone', '/', t);
  try {
    await phone.signIn(who.email, who.name);
    const button = await phone.press('#js-top-account', { wait: 700 });
    await phone.pressAt(button.x, button.y);
    await sleep(120);
    await phone.pressAt(button.x, button.y);
    await phone.s.settle(300);
    t.ok(await phone.exists('#js-acct-menu'), 'phone: a quick tap after the tap that closed the account menu opens it again');
  } finally {
    await phone.close();
  }
};

/* S8: the keyboard after a chip goes, and after "Clear filters". */
groups.chipKeys = async (t) => {
  const h = await open('desktop', '/?h=partTime&e=church', t);
  try {
    for (let i = 0; i < 20 && !/filter-remove:partTime/.test(await h.focus()); i += 1) await h.keys('Tab', 1, 40);
    t.match(await h.focus(), /filter-remove:partTime/, 'Tab reaches the "Part-time" chip');
    await h.keys('Enter', 1, 300);
    t.match(await h.focus(), /filter-remove:church/, 'Enter removes it and the keyboard is on the next chip, "Churches"');
    await h.keys('Enter', 1, 300);
    t.eq(await h.focus(), '#js-filters-open', 'the last chip removed, the keyboard is on "Filters"');

    await h.keys('Enter', 1, 300);
    t.ok(await h.exists('#js-filters'), 'Enter on "Filters" opens it');
    for (let i = 0; i < 6 && !/filter-toggle:/.test(await h.focus()); i += 1) await h.keys('Tab', 1, 40);
    await h.keys('Enter', 1, 200);
    for (let i = 0; i < 60 && !/filters-clear/.test(await h.focus()); i += 1) await h.keys('Tab', 1, 30);
    t.match(await h.focus(), /filters-clear/, 'Tab reaches "Clear filters" in the panel');
    await h.keys('Enter', 1, 300);
    t.match(await h.focus(), /filters-close/, '"Clear filters" in the panel leaves the keyboard on the panel\'s first control');
    await h.keys('Escape', 1, 300);

    let found = null;
    for (const query of ['?housing=1&h=contract', '?housing=1&e=school&g=k6', '?pay=1&housing=1&h=interim', '?housing=1&h=interim', '?housing=1&e=school']) {
      await h.s.goto(`/${query}`);
      if (await h.exists('#js-listwrap [data-act="filters-clear"]')) { found = query; break; }
    }
    t.ok(found !== null, 'a set of filters that no role matches', found);
    if (found) {
      for (let i = 0; i < 40 && !/filters-clear/.test(await h.focus()); i += 1) await h.keys('Tab', 1, 30);
      t.match(await h.focus(), /filters-clear/, 'Tab reaches "Clear filters" on the board');
      await h.keys('Enter', 1, 300);
      t.eq([await h.focus(), (await h.probe()).filters], ['#js-filters-open', []], '"Clear filters" on the board leaves the keyboard on "Filters"');
    }
  } finally {
    await h.close();
  }
};

/* S9: nothing under the Where box moves when it opens or closes. */
groups.whereStill = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const h = await open(frame, '/', t);
    try {
      const shut = await tops(h);
      await h.press('#js-where', { wait: 300 });
      const opened = await tops(h);
      await h.keys('Escape', 1, 300);
      const again = await tops(h);
      t.eq(opened, shut, `${frame}: the count, Filters, the list and List/Map stay put as the Where box opens`);
      t.eq(again, shut, `${frame}: and as it closes`);
    } finally {
      await h.close();
    }
  }
  // T3: a place whose name takes two lines in the box.
  for (const frame of ['desktop', 'phone']) {
    const h = await open(frame, `/?at=${LONG_PLACE}`, t);
    try {
      const box = await h.box('#js-where');
      if (!t.ok(box.bottom - box.top > 60, `${frame}: "${await h.text('#js-where')}" takes two lines in the Where box`, box.bottom - box.top)) continue;
      const shut = await tops(h);
      await h.press('#js-where', { wait: 300 });
      const opened = await tops(h);
      await h.page.keyboard.type('Rich', { delay: 20 });
      await h.s.settle(300);
      const typing = await tops(h);
      await h.keys('Escape', 1, 300);
      const again = await tops(h);
      t.eq(opened, shut, `${frame}: under a two-line place nothing moves as the Where box opens`);
      t.eq(typing, shut, `${frame}: nor while a place is typed`);
      t.eq(again, shut, `${frame}: nor as it closes`);
    } finally {
      await h.close();
    }
  }
};

/* S10 and S11: on a phone's map the pressed mark stands clear above its sheet, and Close goes back to the place before. */
groups.sheetMark = async (t) => {
  const h = await open('phone', '/', t);
  try {
    await h.press('#js-where');
    await h.page.keyboard.type('alex', { delay: 20 });
    await h.s.settle(200);
    const at = await h.page.evaluate(() => [...document.querySelectorAll('#js-suggest-list [role="option"]')].findIndex((li) => /Alexandria/.test(li.innerText)));
    await sleep(LANDING);
    await h.press('#js-suggest-list [role="option"]', { nth: Math.max(0, at), wait: 500 });
    const place = (await h.probe()).place;
    await h.press('#js-view-map', { wait: 600 });
    // Every mark on the map in turn, pressed where it is drawn, its sheet closed before the next.
    const keys = await h.page.evaluate(() => [...document.querySelectorAll('#js-map .js-mk:not(.is-pinned)')]
      .filter((el) => el.querySelector('.js-mk__hit').getBoundingClientRect().width > 0).map((el) => el.getAttribute('data-key')));
    if (!t.ok(keys.length > 0, 'phone: the map shows marks to press')) return;
    const covered = [];
    let pressed = 0;
    for (const key of keys.slice(0, 8)) {
      const at = await h.page.evaluate((k) => {
        const map = document.getElementById('js-map').getBoundingClientRect();
        const hit = document.querySelector(`#js-map .js-mk[data-key="${k}"] .js-mk__hit`);
        const r = hit?.getBoundingClientRect();
        if (!r || !r.width || r.top < map.top + 60 || r.bottom > map.bottom - 30) return null;
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        return hit.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
      }, key);
      if (!at) continue;
      const before = await h.probe();
      await h.pressAt(at.x, at.y);
      await h.s.settle(600);
      if (!await h.exists('#js-mapcard')) continue;
      pressed += 1;
      const clear = await h.page.evaluate(() => {
        const sheet = document.getElementById('js-mapcard').getBoundingClientRect();
        const parts = [...document.querySelectorAll('#js-map .js-mk.is-focus .js-mk__hit, #js-map .js-mk.is-focus .js-mk__tag')]
          .map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0);
        return { sheetTop: Math.round(sheet.top), lowest: parts.length ? Math.round(Math.max(...parts.map((r) => r.bottom))) : null };
      });
      if (clear.lowest === null || clear.lowest > clear.sheetTop) covered.push({ key, ...clear });
      if (covered.length === 1 && covered[0].key === key) await h.save('sheet-mark');
      const shown = await h.probe();
      t.eq(shown.mapZoom, before.mapZoom, `phone: pressing ${key} keeps the zoom`);
      await h.press('#js-mapcard-close', { wait: 500 });
      const after = await h.probe();
      t.eq(after.place, place, `phone: Close on ${key}'s sheet puts the Where box back to "${place}"`);
      t.eq([after.mapZoom, after.mapCentre], [shown.mapZoom, shown.mapCentre], `phone: Close on ${key}'s sheet does not move the map`);
    }
    t.ok(pressed > 0, 'phone: at least one mark opened a sheet', pressed);
    t.eq(covered, [], 'phone: every pressed mark and its name stand clear above its sheet');
  } finally {
    await h.close();
  }
};

const marked = (h) => h.page.evaluate(() => ({
  address: window.location.pathname + window.location.search,
  card: !!document.getElementById('js-mapcard'),
  pin: !!document.querySelector('#js-map .js-mk.is-pinned'),
}));

/* §17.25: a filter that takes the selected role out of the list takes its card and pin too; an open role stays open until it is closed (S1). */
groups.filterOut = async (t) => {
  const jobs = (await api('GET', '/jobs')).body.items;
  const role = jobs.find((job) => job.roleType === 'seniorPastor' && job.place && !job.isRemote && REGION.includes(job.place.state));
  if (!role) throw new Error('the seed has no senior pastor in the region');
  const named = (address) => new URLSearchParams(address.split('?')[1] ?? '').get('role') === role.slug;
  const children = '#js-filters [data-act="filter-toggle"][data-key="children"]';

  const phone = await open('phone', '/', t);
  try {
    await phone.press(`#js-listwrap .js-row[data-role="${role.slug}"]`, { wait: 500 });
    await phone.press('#js-near', { wait: 800 });
    let m = await marked(phone);
    if (!t.ok(m.card && m.pin && named(m.address), 'phone: "Show on the map" shows the role\'s card and pin', m)) return;
    await phone.press('#js-filters-open', { wait: 300 });
    await phone.press(children, { wait: 600 });
    await phone.press(children, { wait: 600 });
    await phone.press('#js-filters-done', { wait: 600 });
    m = await marked(phone);
    t.ok(m.card && m.pin && named(m.address), 'phone: Filters closed on the set it opened with keeps them', m);

    await phone.press('#js-filters-open', { wait: 300 });
    await phone.press(children, { wait: 600 });
    await phone.press('#js-filters-done', { wait: 600 });
    m = await marked(phone);
    const p = await phone.probe();
    t.eq([m.card, m.pin, named(m.address), p.selectedId, p.filters], [false, false, false, null, ['Children']],
      'phone: a filter the role does not pass takes its card, its pin and its name in the address');
    await phone.save('filter-out');
    await phone.back();
    m = await marked(phone);
    t.eq([m.card, m.pin, named(m.address), (await phone.probe()).filters], [true, true, true, []], 'phone: Back takes the filter off and puts the card and pin back');
    await phone.forward();
    m = await marked(phone);
    t.eq([m.card, m.pin, named(m.address)], [false, false, false], 'phone: Forward takes them off again');
    await phone.press('#js-view-list', { wait: 400 });
    t.eq(await phone.page.evaluate(() => document.querySelectorAll('#js-listwrap .js-row.is-current').length), 0, 'phone: and the list marks no row');
  } finally {
    await phone.close();
  }

  const h = await open('desktop', '/', t);
  try {
    await h.press(`#js-listwrap .js-row[data-role="${role.slug}"]`, { wait: 500 });
    await h.press('#js-filters-open', { wait: 300 });
    await h.press(children);
    await h.press('#js-filters-done', { wait: 500 });
    let p = await h.probe();
    t.eq([p.openId, (await marked(h)).pin, p.filters], [role.slug, true, ['Children']], 'desktop: the open role stays open with its pin under a filter it does not pass (S1)');
    await h.press('#js-back', { wait: 500 });
    p = await h.probe();
    let m = await marked(h);
    t.eq([p.openId, p.selectedId, m.pin, m.address], [null, null, false, '/?r=children'], 'desktop: Close leaves nothing selected and the address names no role');
    await h.back();
    p = await h.probe();
    t.eq([p.openId, p.filters], [role.slug, []], 'desktop: Back opens the role again, without the filter');
    await h.forward();
    p = await h.probe();
    m = await marked(h);
    t.eq([p.openId, p.selectedId, m.address], [null, null, '/?r=children'], 'desktop: Forward closes it, the filter on and nothing selected');
  } finally {
    await h.close();
  }
};

/* §17.25: the Where box offers a place that has roles whatever the filters; choosing it keeps them. */
groups.whereAny = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const h = await open(frame, '/', t);
    try {
      await h.press('#js-filters-open', { wait: 300 });
      await h.press('#js-filters [data-act="filter-toggle"][data-key="seniorPastor"]');
      await h.press('#js-filters-done', { wait: 500 });
      await h.press('#js-where');
      const offered = () => h.page.evaluate(() => ({
        rows: [...document.querySelectorAll('#js-suggest-list [role="option"]')].map((li) => li.innerText.replace(/\s+/g, ' ').trim()),
        none: /No matching place/.test(document.getElementById('js-suggest')?.innerText ?? ''),
      }));
      await h.page.keyboard.type('remote', { delay: 20 });
      await h.s.settle(200);
      const remote = await offered();
      t.ok(remote.rows.some((row) => /^Remote roles.*No roles$/.test(row)) && !remote.none,
        `${frame}: with "Senior pastor" on, "remote" offers "Remote roles" with "No roles"`, remote);
      for (let i = 0; i < 6; i += 1) await h.page.keyboard.press('Backspace');
      await h.page.keyboard.type('Alex', { delay: 20 });
      await h.s.settle(200);
      const offers = await offered();
      const at = offers.rows.findIndex((row) => /^Alexandria/.test(row));
      if (!t.ok(at !== -1 && !offers.none, `${frame}: with "Senior pastor" on, "Alex" offers Alexandria`, offers)) continue;
      t.match(offers.rows[at], /No roles nearby$/, `${frame}: its count is the count under the filter`);
      await sleep(LANDING);
      await h.press('#js-suggest-list [role="option"]', { nth: at, wait: 600 });
      const p = await h.probe();
      t.eq([p.place, p.filters, p.rolesHere], ['Near Alexandria, VA', ['Senior pastor'], 0], `${frame}: choosing it shows the place with the filter kept`);
      t.ok(await h.exists('#js-listwrap [data-act="filters-clear"]'), `${frame}: and the board offers "Clear filters"`);
      await h.save('where-any');
      await h.press('#js-listwrap [data-act="filters-clear"]', { wait: 500 });
      const cleared = await h.probe();
      t.ok(cleared.place === 'Near Alexandria, VA' && !cleared.filters.length && cleared.rolesHere > 0,
        `${frame}: "Clear filters" shows the place's roles`, [cleared.place, cleared.filters, cleared.rolesHere]);
    } finally {
      await h.close();
    }
  }
};

/* S12: signing out with an application half written asks first, as posting does. */
groups.signOutAsk = async (t) => {
  const role = await seedRole();
  const files = fixtures();
  try {
    for (const frame of ['desktop', 'phone']) {
      const who = seeker();
      const h = await open(frame, `/role/${role.slug}/apply`, t);
      const button = frame === 'phone' ? '#js-top-account' : '#js-nav-account';
      try {
        await h.signIn(who.email, who.name);
        await h.until('#js-q-note', 'the form');
        await h.typeIn('#js-q-note', 'Half written.');
        await h.choose('#js-file', files.pdf);
        await h.press(button, { wait: 200 });
        await h.press('#js-acct-signout', { wait: 300 });
        t.eq(await h.text('#js-acct-ask'), ASK_APPLY, `${frame}: "Sign out" asks first`);
        t.eq(await h.focus(), '#js-acct-signout-no', `${frame}: with the keyboard on Cancel`);
        await h.press('#js-acct-signout-no', { wait: 300 });
        await h.keys('Escape');
        t.eq([await h.s.value('#js-q-note'), await h.text('.js-file__name')], ['Half written.', 'Suite Resume.pdf'], `${frame}: Cancel keeps the note and the file`);
        t.eq(await h.page.evaluate(() => document.getElementById('js').dataset.account), 'in', `${frame}: and the person signed in`);
        await h.press(button, { wait: 200 });
        await h.press('#js-acct-signout', { wait: 300 });
        await h.press('#js-acct-signout-yes', { wait: 300 });
        await h.until(() => document.getElementById('js').dataset.account === 'out', 'signed out');
        t.ok(true, `${frame}: "Sign out" in the question signs out`);
      } finally {
        await h.close();
      }
    }
  } finally {
    files.remove();
  }
};

/* S13: Send sends what is on the screen, though the role was applied for from another tab. */
groups.twoTabs = async (t) => {
  const role = await seedRole();
  const files = fixtures();
  const who = seeker();
  const one = await open('desktop', `/role/${role.slug}/apply`, t);
  try {
    await one.signIn(who.email, who.name);
    await one.until('#js-q-note', 'the form');
    await one.typeIn('#js-q-note', 'Written in the first tab.');
    await one.choose('#js-file', files.word);
    const two = await open('desktop', `/role/${role.slug}/apply`, t, { context: one.page.browserContext() });
    try {
      await two.until('#js-q-note', 'the form in a second tab');
      await two.typeIn('#js-q-note', 'Written in the second tab.');
      await two.choose('#js-file', files.pdf);
      await two.press('#js-send-application', { wait: 300 });
      await two.until(() => window.__probe().step === 'sent', 'the second tab to send');
    } finally {
      // The tabs share one browser profile, which closing the second Screen would close.
      await two.page.close().catch(() => {});
    }
    await one.page.bringToFront();
    one.s.expect(/status of 409/);
    await one.press('#js-send-application', { wait: 300 });
    await one.until(() => window.__probe().step === 'sent', '"Application sent" in the first tab', 15000);
    t.match(await one.text('#js-sheet .js-applied'), /Written in the first tab\.[\s\S]*Suite Resume\.docx/, 'the first tab shows what was on its own screen');
    const held = (await api('GET', '/me/job-applications', { token: (await person(who.email, who.name)).token })).body.items;
    t.eq(held.map((a) => [a.note, a.resume?.fileName]), [['Written in the first tab.', 'Suite Resume.docx']], 'and the API holds that, one application');
  } finally {
    await one.close();
    files.remove();
  }
};

/* S14: a grade pressed twice undoes itself; one the person chose "Christian schools" for keeps it. */
groups.grades = async (t) => {
  const h = await open('desktop', '/', t);
  try {
    await h.press('#js-filters-open', { wait: 300 });
    const start = (await h.probe()).rolesHere;
    await h.press('#js-filters [data-act="filter-grade"][data-key="k6"]');
    t.eq((await h.probe()).filters, ['Christian schools, K–6'], '"K–6" turns on "Christian schools" with it');
    await h.press('#js-filters [data-act="filter-grade"][data-key="k6"]');
    let p = await h.probe();
    t.eq([p.filters, p.rolesHere], [[], start], 'pressed again, both are off and the count is back');
    await h.press('#js-filters [data-act="filter-toggle"][data-key="school"]');
    await h.press('#js-filters [data-act="filter-grade"][data-key="k6"]');
    await h.press('#js-filters [data-act="filter-grade"][data-key="k6"]');
    p = await h.probe();
    t.eq(p.filters, ['Christian schools'], '"Christian schools" pressed by the person stays when the grade goes');
  } finally {
    await h.close();
  }
};

/* S15: an empty file is refused as empty. */
groups.emptyFile = async (t) => {
  const role = await seedRole();
  const empty = emptyFile();
  try {
    for (const frame of ['desktop', 'phone']) {
      const who = seeker();
      const h = await open(frame, `/role/${role.slug}/apply`, t);
      try {
        await h.signIn(who.email, who.name);
        await h.until('#js-q-note', 'the form');
        await h.choose('#js-file', empty.file);
        t.eq(await h.text('#js-err-resume'), EMPTY_FILE, `${frame}: a 0-byte "empty.pdf" is refused as empty`);
        t.eq(await h.focus(), '#js-file', `${frame}: with the keyboard on "Choose a file"`);
      } finally {
        await h.close();
      }
    }
  } finally {
    empty.remove();
  }
};

/* S16: with Filters open the keyboard stays in it; "Skip to content" is not reached. */
groups.skipTrap = async (t) => {
  const h = await open('desktop', '/', t);
  try {
    await h.keys('Tab', 1, 60);
    t.eq(await h.page.evaluate(() => document.activeElement?.classList.contains('js-skip')), true, 'the first Tab is "Skip to content"');
    for (let i = 0; i < 12 && await h.focus() !== '#js-filters-open'; i += 1) await h.keys('Tab', 1, 40);
    await h.keys('Enter', 1, 300);
    t.ok(await h.exists('#js-filters'), 'Enter opens Filters');
    const seen = new Set();
    for (let i = 0; i < 50; i += 1) {
      await h.keys('Shift+Tab', 1, 20);
      seen.add(await h.page.evaluate(() => (document.activeElement?.closest('#js-filters') ? 'panel' : document.activeElement?.className || 'body')));
    }
    for (let i = 0; i < 50; i += 1) {
      await h.keys('Tab', 1, 20);
      seen.add(await h.page.evaluate(() => (document.activeElement?.closest('#js-filters') ? 'panel' : document.activeElement?.className || 'body')));
    }
    t.eq([...seen], ['panel'], 'Shift+Tab and Tab stay in the panel and never reach "Skip to content"');
    t.ok(await h.exists('#js-filters'), 'Filters is still open');
  } finally {
    await h.close();
  }
};

/* S17: on arrival every mark is whole: none under the header, none cut by the map's edge. */
groups.marksWhole = async (t) => {
  for (const frame of ['desktop', 'laptop']) {
    const h = await open(frame, '/', t);
    try {
      await sleep(400);
      const cut = await h.page.evaluate(() => {
        const map = document.getElementById('js-map').getBoundingClientRect();
        const header = document.getElementById('js-nav')?.getBoundingClientRect();
        const floor = Math.max(map.top, header && header.right > map.left ? header.bottom : map.top);
        return [...document.querySelectorAll('#js-map .js-mk__hit')].map((el) => ({ el, r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.width > 0 && r.right > map.left && r.left < map.right && r.bottom > map.top && r.top < map.bottom)
          .filter(({ r }) => r.left < map.left || r.right > map.right || r.top < floor || r.bottom > map.bottom)
          .map(({ el, r }) => `${el.innerText || el.getAttribute('aria-label')} at ${Math.round(r.left)},${Math.round(r.top)}`);
      });
      t.eq(cut, [], `${frame}: every mark on the first view is whole`);
    } finally {
      await h.close();
    }
  }
};

/* S18: a short line standing alone above a paragraph is a heading in a text that has list headings, on the page and the printed page alike. */
groups.headings = async (t) => {
  const employer = await person(`${unique('press-employer')}@example.org`, 'Press Employer');
  const summary = 'We are a parish of four hundred.\n\nResponsibilities\n- Lead the youth group\n- Plan retreats\n\nQualifications\n- Five years with youth\n\nBenefits\nHealth cover and a housing allowance.';
  const role = await publish(employer, roleBody(unique('Press Parish'), 'Youth Minister', { summary }));
  const h = await open('desktop', `/role/${role.slug}`, t);
  try {
    await h.until('#js-role-body h3', 'the role text');
    const app = await h.page.evaluate(() => [...document.querySelectorAll('#js-role-body > *')].map((el) => `${el.tagName.toLowerCase()}:${el.innerText.trim().split('\n')[0]}`));
    t.eq(app.slice(0, 7), ['p:We are a parish of four hundred.', 'h3:Responsibilities', 'ul:Lead the youth group', 'h3:Qualifications', 'ul:Five years with youth', 'h3:Benefits', 'p:Health cover and a housing allowance.'],
      '"Benefits" is a heading like "Responsibilities" and "Qualifications"');
    const printed = await (await fetch(`${API}/role/${role.slug}`)).text();
    t.ok(/<h3 class="js-role__subhead">Benefits<\/h3><p>Health cover and a housing allowance\.<\/p>/.test(printed), 'the API\'s printed page draws the same heading');
    const look = await h.page.evaluate(() => [...document.querySelectorAll('#js-role-body h3')].map((el) => getComputedStyle(el).fontWeight + ' ' + getComputedStyle(el).fontSize));
    t.eq(new Set(look).size, 1, 'the three headings look alike', look);
  } finally {
    await h.close();
  }
};

/* Seen once: while the session is restored, "Roles you applied for" says it is loading, as the list does while the account loads. */
groups.waiting = async (t) => {
  const who = seeker();
  const h = await open('desktop', '/applied', t);
  try {
    await h.signIn(who.email, who.name);
    h.s.rules.push({ match: (url) => /\/api\/v1\/auth\/refresh$/.test(url), once: true, delay: 2500 });
    await h.page.reload({ waitUntil: 'load' });
    await sleep(600);
    const during = await h.page.evaluate(() => ({ account: document.getElementById('js').dataset.account, list: document.getElementById('js-listwrap').innerText.trim() }));
    t.ok(['unknown', 'checking'].includes(during.account), 'desktop: the session is still being restored', during.account);
    t.eq(during.list, 'Loading your applications', 'desktop: and the list says it is loading, not nothing');
    await h.until(() => document.getElementById('js').dataset.account === 'in', 'the session', 10000);
  } finally {
    await h.close();
  }
};

/* Seen once: an empty Send on a phone leaves the page where it was, the header whole. */
groups.emptySend = async (t) => {
  const role = await seedRole();
  const who = seeker();
  const h = await open('phone', `/role/${role.slug}/apply`, t);
  try {
    await h.signIn(who.email, who.name);
    await h.until('#js-q-note', 'the form');
    await h.press('#js-send-application', { wait: 400 });
    t.eq(await h.focus(), '#js-q-note', 'phone: an empty Send puts the keyboard in the note');
    const top = await h.page.evaluate(() => ({ y: Math.round(window.scrollY), header: Math.round(document.getElementById('js-top').getBoundingClientRect().top) }));
    const note = await h.box('#js-q-note');
    t.ok(note.top >= 0 && note.bottom <= 844, 'phone: the note is in view', note);
    t.ok(top.header >= 0 || top.y > 40, 'phone: the header is not left shaved under the window\'s top', top);
  } finally {
    await h.close();
  }
};

/* T1: what the organization did while the page stayed open is on "Roles you applied for" the next time it is shown, and on a return to the tab. */
groups.appliedFresh = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const { employer, role } = await ownRole('Organist');
    const who = seeker();
    const me = await person(who.email, who.name);
    const sent = await applyOverApi(me, role.slug, pdfBytes(), 'cv.pdf');
    const h = await open(frame, '/', t);
    try {
      await h.signIn(who.email, who.name);
      const opened = await api('PATCH', `/me/jobs/${role.id}/applications/${sent.id}`, { token: employer.token, body: { opened: true } });
      t.eq(opened.status, 200, `${frame}: the organization opens the application while the seeker's page stays open`);
      await sleep(3200);
      await h.press(accountButton(h), { wait: 300 });
      await h.press('#js-acct-applied', { wait: 400 });
      const line = () => h.page.evaluate(() => document.querySelector('#js-listwrap .js-row')?.innerText.replace(/\s+/g, ' ') ?? '');
      await h.until(() => /Opened /.test(document.querySelector('#js-listwrap .js-row')?.innerText ?? ''), 'the row to say it was opened', 6000).catch(() => {});
      t.match(await line(), /Opened /, `${frame}: "Roles you applied for" says it was opened, with no reload`);

      const shut = await api('POST', `/jobs/${role.id}/close`, { token: employer.token });
      t.ok(shut.status < 300, `${frame}: the organization closes the role`, shut.status);
      await sleep(3200);
      await otherTab(h);
      await h.until(() => /No longer listed/.test(document.querySelector('#js-listwrap .js-row')?.innerText ?? ''), 'the row to say the role is no longer listed', 6000).catch(() => {});
      t.match(await line(), /No longer listed/, `${frame}: back at the tab, the row says the role is no longer listed`);
      await h.save('applied-fresh');
    } finally {
      await h.close();
    }
  }
};

/* T2: under a note longer than the screen, "Withdraw" shows its question, and "Keep application" shows Withdraw again. */
groups.withdrawSeen = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const { role } = await ownRole('Bell Ringer');
    const who = seeker();
    const me = await person(who.email, who.name);
    await applyWith(me, role.slug, 'A note longer than the screen. '.repeat(90).trim());
    const h = await open(frame, `/applied?role=${role.slug}`, t);
    try {
      await h.signIn(who.email, who.name);
      await h.until('#js-sent-withdraw', 'the application');
      await h.press('#js-sent-withdraw', { wait: 400 });
      const within = async (selector) => {
        const b = await h.box(selector);
        return !!b && b.inView && b.clear && b.top >= 0 && b.bottom <= h.s.frame.height;
      };
      t.ok(await within('#js-sent-ask'), `${frame}: the question "Withdraw your application?" is on the screen`, await h.box('#js-sent-ask'));
      t.ok(await within('#js-sent-withdraw-yes') && await within('#js-sent-keep'), `${frame}: with both its buttons`, await h.box('#js-sent-keep'));
      t.eq(await h.focus(), '#js-sent-keep', `${frame}: the keyboard is on "Keep application"`);
      await h.save('withdraw-ask');
      await h.press('#js-sent-keep', { scroll: false, wait: 400 });
      t.ok(await within('#js-sent-withdraw'), `${frame}: "Keep application" leaves "Withdraw" on the screen`, await h.box('#js-sent-withdraw'));
    } finally {
      await h.close();
    }
  }
};

/* T4 and T9: the map's line about remote roles is the board's alone, and going to them takes the keyboard too. */
groups.remoteNote = async (t) => {
  const role = await seedRole();
  const who = seeker();
  const me = await person(who.email, who.name);
  await applyOverApi(me, role.slug, pdfBytes(), 'cv.pdf');
  const h = await open('desktop', '/', t);
  try {
    const link = '#js-mapover [data-act="show-remote"]';
    if (!t.ok(await h.exists(link), 'desktop: the board\'s map says remote roles are not on it')) return;
    await h.press(link, { wait: 500 });
    const remote = await h.box('#js-remote');
    t.ok(remote && remote.inView, 'desktop: "See them in the list" brings the remote roles into view', remote);
    t.eq(await h.focus(), '#js-remote', 'desktop: and the keyboard goes to their heading');
    await h.signIn(who.email, who.name);
    await h.press(accountButton(h), { wait: 300 });
    await h.press('#js-acct-applied', { wait: 600 });
    await h.until('#js-sent-withdraw', 'the role applied for, beside the list');
    t.ok(!await h.exists(link), 'desktop: beside "Roles you applied for" the map carries no link to a list that is not there');
    await h.save('applied-map');
  } finally {
    await h.close();
  }
  for (const frame of ['desktop', 'phone']) {
    const k = await open(frame, '/', t);
    try {
      await k.press('#js-where', { wait: 300 });
      await k.page.keyboard.type('remote', { delay: 20 });
      await k.s.settle(300);
      await k.keys('Enter', 1, 600);
      t.eq(await k.focus(), '#js-remote', `${frame}: "Remote roles" chosen in the Where box puts the keyboard on their heading`);
      const heading = await k.box('#js-remote');
      t.ok(heading && heading.inView, `${frame}: which is on the screen`, heading);
    } finally {
      await k.close();
    }
  }
};

/* T5: the wordmark pressed on the board leaves Back with nothing to undo. */
groups.wordmark = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const h = await open(frame, '/', t);
    try {
      const mark = frame === 'phone' ? '#js-top [data-act="home"]' : '#js-brand [data-act="home"]';
      const steps = () => h.page.evaluate(() => window.history.length);
      const before = await steps();
      for (let i = 0; i < 3; i += 1) await h.press(mark, { wait: 200 });
      t.eq(await steps(), before, `${frame}: three presses of the wordmark on the board add no step to history`);
      await h.press('#js-listwrap .js-row', { wait: 500 });
      const open1 = await h.address();
      await h.press(mark, { wait: 400 });
      t.eq(await h.page.evaluate(() => document.getElementById('js').dataset.sheet), '0', `${frame}: from a role the wordmark goes to the board`);
      await h.back();
      t.eq(await h.address(), open1, `${frame}: and one Back returns to the role`);
    } finally {
      await h.close();
    }
  }
};

/* T6: Escape while changing a sent application leaves the form, and the role under it, where they are. */
groups.editEscape = async (t) => {
  const { role } = await ownRole('Verger');
  const who = seeker();
  const me = await person(who.email, who.name);
  await applyOverApi(me, role.slug, pdfBytes(), 'cv.pdf');
  const h = await open('desktop', `/applied?role=${role.slug}`, t);
  try {
    await h.signIn(who.email, who.name);
    for (const address of [`/applied?role=${role.slug}`, `/role/${role.slug}`]) {
      if (await h.address() !== address) {
        await h.s.goto(address);
      }
      await h.until('#js-sent-edit', 'the application');
      await h.press('#js-sent-edit', { wait: 400 });
      await h.page.keyboard.type(' Half a change.', { delay: 5 });
      await h.keys('Escape', 1, 400);
      t.eq(await h.address(), address, `desktop: at ${address.split('?')[0].split('/').slice(0, 2).join('/')}, Escape in the form leaves the role open`);
      t.eq(await h.page.evaluate(() => document.getElementById('js-c-note')?.value ?? null), 'Sent by a suite. Half a change.', 'desktop: and the form as it was');
      t.eq(await h.focus(), '#js-c-note', 'desktop: with the keyboard still in the note');
      await h.press('#js-sent-cancel', { wait: 300 });
    }
  } finally {
    await h.close();
  }
};

/* T7: Filters opened before the roles have been read says they are loading; with none read, it is not offered. */
groups.filtersLoading = async (t) => {
  const board = (url, req) => req.method() === 'GET' && /\/api\/v1\/jobs(\?|$)/.test(url);
  for (const frame of ['desktop', 'phone']) {
    const h = await open(frame, null, t);
    try {
      h.s.rules.push({ match: board, once: true, delay: 3000 });
      await h.page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await h.until('#js-filters-open', 'the board\'s frame');
      await h.press('#js-filters-open', { scroll: false, wait: 200 });
      const done = () => h.page.evaluate(() => { const b = document.getElementById('js-filters-done'); return b ? [b.innerText.trim(), b.disabled] : null; });
      t.eq(await done(), ['Loading roles', true], `${frame}: opened before the roles have loaded, Filters says "Loading roles"`);
      await h.until(() => /^Show \d+ roles$/.test(document.getElementById('js-filters-done')?.innerText.trim() ?? ''), 'the count once the roles are read', 8000).catch(() => {});
      const after = await done();
      t.ok(after && /^Show \d+ roles$/.test(after[0]) && !after[1], `${frame}: and the count once they have`, after);
    } finally {
      await h.close();
    }
    const f = await open(frame, null, t);
    try {
      f.s.expect(/status of 500/);
      f.s.rules.push({ match: board, answer: { status: 500, contentType: 'application/problem+json', body: '{"status":500}' } });
      await f.page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await f.until(() => /Couldn’t load roles\./.test(document.getElementById('js-listwrap')?.innerText ?? ''), '"Couldn’t load roles."');
      t.ok(!await f.exists('#js-filters-open'), `${frame}: with no roles read, Filters is not offered`);
    } finally {
      await f.close();
    }
  }
};

/* T8: a role that closed while the page was open says so when pressed or applied for, and then leaves the board. */
groups.closedBehind = async (t) => {
  const files = fixtures();
  try {
    for (const frame of ['desktop', 'phone']) {
      const { employer, role } = await ownRole('Sacristan');
      const second = await ownRole('Almoner');
      const other = second.role;
      const who = seeker();
      const h = await open(frame, '/', t);
      try {
        h.s.expect(/status of 404/);
        await h.signIn(who.email, who.name);
        const row = (slug) => `#js-listwrap .js-row[data-role="${slug}"]`;
        const count = () => h.page.evaluate(() => window.__probe().rolesHere);
        const before = await count();
        t.ok(await h.exists(row(role.slug)), `${frame}: the role is on the board`);
        await api('POST', `/jobs/${role.id}/close`, { token: employer.token });
        await h.press(row(role.slug), { wait: 600 });
        await h.until(() => /This role is no longer listed\./.test(document.getElementById('js-sheet')?.innerText ?? ''), 'the role to say it is no longer listed', 6000).catch(() => {});
        t.match(await h.text('#js-sheet'), /This role is no longer listed\./, `${frame}: pressed after it closed, the role says it is no longer listed`);
        t.ok(!await h.exists('#js-apply') && !await h.exists('#js-apply-foot'), `${frame}: and offers no Apply`);
        await h.press('#js-back', { wait: 500 });
        t.ok(!await h.exists(row(role.slug)), `${frame}: closed, its row has left the board`);
        t.eq(await count(), before - 1, `${frame}: and the count is one fewer`);

        await h.press(row(other.slug), { wait: 500 });
        await h.press(frame === 'phone' ? '#js-apply-foot' : '#js-apply', { wait: 500 });
        await h.until('#js-q-note', 'the form');
        await h.typeIn('#js-q-note', 'For a role that closes before Send.');
        await h.choose('#js-file', files.pdf);
        await api('POST', `/jobs/${other.id}/close`, { token: second.employer.token });
        await h.press('#js-send-application', { wait: 400 });
        await h.until(() => !document.getElementById('js-apply-problem')?.hidden, 'the answer to Send', 8000).catch(() => {});
        t.match(await h.text('#js-apply-problem'), /no longer listed/, `${frame}: Send to a role that closed says it is no longer listed`);
        t.eq(await h.page.evaluate(() => document.getElementById('js-q-note')?.value), 'For a role that closes before Send.', `${frame}: with the note still there to copy`);
        await h.press('[data-act="apply-back"]', { wait: 600 });
        t.match(await h.text('#js-sheet'), /This role is no longer listed\./, `${frame}: "Back to the role" shows it as no longer listed`);
        t.ok(!await h.exists('#js-apply') && !await h.exists('#js-apply-foot'), `${frame}: with no Apply to press again`);
        await h.press('#js-back', { wait: 500 });
        t.ok(!await h.exists(row(other.slug)), `${frame}: and closed, its row has left the board too`);
      } finally {
        await h.close();
      }
    }
  } finally {
    files.remove();
  }
};

/* T10: a file name long enough to send "Remove" to a line of its own leaves the word on the gutter. */
groups.fileName = async (t) => {
  const role = await seedRole();
  const who = seeker();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'steeple-jobs-name-'));
  const file = path.join(dir, 'Curriculum Vitae and Statement of Ministry Philosophy, Revised for the Autumn Round of Applications.pdf');
  fs.writeFileSync(file, pdfBytes());
  const h = await open('phone', `/role/${role.slug}/apply`, t);
  try {
    await h.signIn(who.email, who.name);
    await h.until('#js-q-note', 'the form');
    await h.choose('#js-file', file);
    const drawn = await h.page.evaluate(() => {
      const name = document.querySelector('.js-file__name').getBoundingClientRect();
      const button = document.getElementById('js-file-remove');
      const words = document.createRange();
      words.selectNodeContents(button);
      return { name: Math.round(name.left), nameBottom: Math.round(name.bottom), words: Math.round(words.getBoundingClientRect().left), top: Math.round(button.getBoundingClientRect().top), height: Math.round(button.getBoundingClientRect().height) };
    });
    if (t.ok(drawn.top + drawn.height / 2 > drawn.nameBottom, 'phone: the long name sends "Remove" to a line of its own', drawn)) {
      t.eq(drawn.words, drawn.name, 'phone: where its word starts on the gutter, under the name');
    }
    t.ok(drawn.height >= 44, 'phone: and it is still 44 px to press', drawn.height);
    await h.save('long-file-name');
  } finally {
    await h.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

/* T11: while an application is on its way, the form takes no more typing that would not be in it. */
groups.sendingHeld = async (t) => {
  const role = await seedRole();
  const files = fixtures();
  const who = seeker();
  const h = await open('desktop', `/role/${role.slug}/apply`, t);
  try {
    await h.signIn(who.email, who.name);
    await h.until('#js-q-note', 'the form');
    await h.typeIn('#js-q-note', 'All of the note.');
    await h.choose('#js-file', files.pdf);
    h.s.rules.push({ match: (url, req) => req.method() === 'POST' && /\/applications$/.test(url), once: true, delay: 2500 });
    await h.press('#js-send-application', { wait: 300 });
    t.eq(await h.text('#js-send-application'), 'Sending', 'desktop: the application is on its way');
    await h.press('#js-q-note', { wait: 80 });
    await h.page.keyboard.type(' Typed too late.', { delay: 5 });
    t.eq(await h.page.evaluate(() => document.getElementById('js-q-note')?.value), 'All of the note.', 'desktop: the note takes no typing while it is');
    await h.press('#js-file-remove', { wait: 200 }).catch(() => {});
    t.ok(await h.exists('#js-file-remove'), 'desktop: and the file stays chosen');
    await h.until(() => window.__probe().step === 'sent', '"Application sent"', 15000);
    t.match(await h.text('#js-sheet .js-applied'), /All of the note\.(?! Typed)/, 'desktop: what was sent is what the form showed');
  } finally {
    await h.close();
    files.remove();
  }
};

/* ── the third hands-on pass (design §17.28, `runs/qa3/faults.md`) ─────── */

const TOO_MANY = 'Too many attempts. Try again in a minute.';
const UNREACHED = 'Couldn’t reach Steeple. Check your connection and try again.';

/* Q1, Q6, Q9: "Application sent" edited and then withdrawn in another tab. */
groups.sentGone = async (t) => {
  const { role } = await ownRole('Organist');
  const files = fixtures();
  const who = seeker();
  const h = await open('desktop', `/role/${role.slug}/apply`, t);
  try {
    await h.signIn(who.email, who.name);
    await h.until('#js-q-note', 'the form');
    await h.typeIn('#js-q-note', 'I have played for twenty years.');
    await h.choose('#js-file', files.pdf);
    await h.press('#js-send-application', { wait: 300 });
    await h.until(() => window.__probe().step === 'sent', '"Application sent"', 15000);
    t.eq(await h.text('#js-sent-title'), 'Application sent', 'the screen is headed "Application sent"');
    await h.press('#js-sent-edit', { wait: 300 });
    t.eq([await h.text('#js-sent-title'), (await h.page.title()).split(' | ')[0]], ['Edit your application', 'Edit your application'],
      'Q6: Edit heads the screen and the tab "Edit your application"');
    const sentParts = () => h.page.evaluate(() => [!!document.querySelector('.js-lead'), !!document.querySelector('#js-apply-done')]);
    t.eq(await sentParts(), [false, false], 'Q6: the edit form has no "has your application" line and no way out but Cancel');
    await h.press('#js-sent-cancel', { wait: 300 });
    t.eq(await h.text('#js-sent-title'), 'Application sent', 'Q6: Cancel heads it "Application sent" again');
    t.eq(await sentParts(), [true, true], 'Q6: Cancel brings the line and the ways out back');

    const me = await person(who.email, who.name);
    const [mine] = (await api('GET', '/me/job-applications', { token: me.token })).body.items;
    t.ok((await api('DELETE', `/me/job-applications/${mine.id}`, { token: me.token })).status < 300, 'the application is withdrawn in another tab');
    await sleep(3200);
    await otherTab(h);
    await h.until('#js-sent-notice', 'the screen to say the application has gone', 6000).catch(() => {});
    t.eq(await h.text('#js-sent-notice'), 'Your application is no longer on Steeple.', 'Q1: back at the tab, the screen says the application has gone');
    t.ok(!await h.exists('#js-sent-edit') && !await h.exists('#js-sent-title'), 'Q1: no "Application sent", and no Edit or Withdraw that would do nothing');
    t.ok(await h.exists('#js-apply'), 'Q1: Apply is offered again');
    t.eq(await h.focus(), '#js-sent-notice', 'Q1: the keyboard is on the sentence');

    await applyOverApi(me, role.slug, pdfBytes(), 'cv.pdf');
    await h.s.goto(`/role/${role.slug}`);
    await h.until('.js-role__day', 'the role with the application on it');
    const row = await h.page.evaluate(() => document.querySelector('.js-role__day')?.innerText ?? '');
    t.match(row, /^Applied [A-Z][a-z]+ \d+$/, 'Q9: the role says "Applied {day}", as the list of roles applied for does');
  } finally {
    await h.close();
    files.remove();
  }
};

const whereRows = (h) => h.page.evaluate(() => [...document.querySelectorAll('#js-suggest-list li')].map((li) => li.innerText.replace(/\s+/g, ' ').trim()));

/* Q3: a town typed as the site writes it is offered as that town. */
groups.whereTyped = async (t) => {
  const h = await open('desktop', '/', t);
  try {
    for (const [town, typed] of [['Arlington', ['Arlington, VA', 'arlington va', 'ARLINGTON, va']], ['Alexandria', ['Alexandria, VA']], ['Leesburg', ['Leesburg VA']]]) {
      await h.press('#js-where', { wait: 300 });
      await h.page.keyboard.type(town, { delay: 5 });
      await h.s.settle(200);
      const [first] = await whereRows(h);
      for (const words of typed) {
        await h.keys('Backspace', 20, 60);
        await h.page.keyboard.type(words, { delay: 5 });
        await h.s.settle(200);
        const rows = await whereRows(h);
        t.eq(rows[0], first, `Q3: "${words}" offers the row "${town}" does first`, rows);
      }
      await h.keys('Escape', 1, 300);
    }
  } finally {
    await h.close();
  }
};

/* Q4: Tab and Shift+Tab out of the Where box close its list. */
groups.whereTab = async (t) => {
  const h = await open('desktop', '/', t);
  try {
    for (const key of ['Tab', 'Shift+Tab']) {
      const label = await h.text('.js-where__label');
      await h.press('#js-where', { wait: 300 });
      t.ok(await h.exists('#js-suggest-list li'), `${key}: the Where box is open with its list`);
      await h.keys(key, 1, 300);
      t.ok(!await h.exists('.js-where.is-open') && !await h.exists('#js-suggest-list'), `Q4: ${key} closes the list`);
      const at = await h.focus();
      t.ok(at !== 'body' && !await h.page.evaluate(() => !!document.activeElement.closest('.js-where')), `Q4: ${key} puts the keyboard on the next stop`, at);
      t.eq(await h.text('.js-where__label'), label, `Q4: ${key} keeps the place`);
    }
  } finally {
    await h.close();
  }
};

/* Q11: rows the typing has just drawn take no press for 400 ms; the list opened by a press answers at once. */
groups.whereLanding = async (t) => {
  const h = await open('desktop', '/', t);
  try {
    await h.press('#js-where', { wait: 300 });
    const offered = await h.box('#js-suggest-list li', 2);
    await h.pressAt(offered.x, offered.y);
    await h.s.settle(300);
    t.ok(!await h.exists('.js-where.is-open') && /[?&]at=/.test(await h.address()), 'Q11: a row of the list the press opened is chosen at once', await h.address());

    const before = await h.address();
    await h.press('#js-where', { wait: 300 });
    await h.page.keyboard.type('Lee');
    const b = await h.box('#js-suggest-list li');
    await h.pressAt(b.x, b.y);
    await h.s.settle(200);
    t.ok(await h.exists('.js-where.is-open') && await h.address() === before, 'Q11: a press on a row just drawn by typing chooses nothing');
    await sleep(300);
    await h.press('#js-suggest-list li', { wait: 400 });
    t.ok(!await h.exists('.js-where.is-open') && await h.address() !== before, 'Q11: pressed once it has stood, the row is chosen');
  } finally {
    await h.close();
  }
};

/* Q10: an empty filtered board says "No roles" once. */
groups.noneOnce = async (t) => {
  const h = await open('desktop', '/?r=seniorPastor,interimPastor&h=fullTime&pay=1&housing=1', t);
  try {
    t.eq(await h.text('#js-count'), 'No roles', 'the count says "No roles"');
    t.ok(!await h.exists('.js-empty__say'), 'Q10: the list adds no sentence');
    t.ok(!await h.exists('#js-mapnote'), 'Q10: nor does the map');
    t.ok(await h.exists('.js-empty [data-act="filters-clear"]'), 'Q10: "Clear filters" is offered');
    await h.press('.js-empty [data-act="filters-clear"]', { wait: 400 });
    t.ok(!/No roles/.test(await h.text('#js-count')), 'and it brings the roles back');
  } finally {
    await h.close();
  }
};

/* Q7: sign-in answered 429, or never reaching Steeple, says what every other send says. */
groups.signInSaid = async (t) => {
  for (const [kind, rule, said] of [['429', { answer: { status: 429, headers: { 'retry-after': '30' }, contentType: 'application/json', body: '{}' } }, TOO_MANY],
    ['offline', { abort: true }, UNREACHED]]) {
    const h = await open('desktop', '/posted', t);
    try {
      h.s.rules.push({ match: (url, req) => /\/auth\/sessions$/.test(url) && req.method() === 'POST', ...rule });
      h.s.expect(kind === 'offline' ? /auth\/sessions|ERR_FAILED/ : /status of (429|401)/);
      await h.until('#js-devsign-email', 'the sign-in form');
      await h.typeIn('#js-devsign-email', `${unique('said')}@example.org`);
      await h.typeIn('#js-devsign-name', 'Pat');
      await h.press('#js-devsign-go', { wait: 600 });
      await h.until('.js-signin .js-q__error, #js-sheet .js-q__error', 'the sentence', 6000).catch(() => {});
      t.eq(await h.text('#js-sheet .js-q__error'), said, `Q7: sign-in ${kind} says "${said}"`);
    } finally {
      await h.close();
    }
  }
};

main('press', groups);
