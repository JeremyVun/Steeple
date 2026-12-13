#!/usr/bin/env node
/*
 * The posting form pressed as a person presses it (design §17.22, §17.24): a real
 * pointer at 1440×900, a real finger at 390×844, real keys. Nothing here clicks
 * an element from inside the page, dispatches an event or sets a box's value;
 * the page is scrolled by the wheel or a finger's drag. Read tools/HARNESS.md
 * first.
 *
 *   node tools/press-post-test.mjs                    every group
 *   node tools/press-post-test.mjs --group draftKept  one group
 *   node tools/press-post-test.mjs --list             the group names
 */

import { LANDING, api, main, open as openPage, person, publish, roleBody, sleep, unique } from './suite.mjs';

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

const SIZES = ['desktop', 'phone'];
const DRAFT = /^steeple-jobs-(draft|edit)-/;

/* A person's hands on one page: where a control is drawn, the wheel or a finger to bring it into view, then a press there. */
class Hand {
  constructor(s) {
    this.s = s;
    this.page = s.page;
    this.t = s.t;
    this.f = s.frameName;
    this.phone = s.phone;
  }

  box(sel, nth = 0) {
    return this.page.evaluate((one, i) => {
      const all = [...document.querySelectorAll(one)].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
      });
      const el = all[i];
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const bar = document.getElementById('js-step-go');
      const pinned = bar && el.closest('#js-step-go') === null && ['fixed', 'sticky'].includes(getComputedStyle(bar).position) ? bar.getBoundingClientRect() : null;
      return { x: r.left, y: r.top, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, floor: pinned && pinned.height ? pinned.top : innerHeight };
    }, sel, nth);
  }

  async scroll(dy, x, y) {
    const at = { x: x ?? this.s.frame.width / 2, y: Math.min(Math.max(y ?? this.s.frame.height / 2, 120), this.s.frame.height - 160) };
    if (this.phone) {
      const cdp = await this.page.createCDPSession();
      await cdp.send('Input.synthesizeScrollGesture', { x: at.x, y: at.y, yDistance: -dy, gestureSourceType: 'touch', speed: 2400 });
      await cdp.detach();
    } else {
      await this.page.mouse.move(at.x, at.y);
      await this.page.mouse.wheel({ deltaY: dy });
    }
    await sleep(220);
  }

  /* Scroll as a person does until the control is clear of the header and of a pinned bar. */
  async reach(sel, nth = 0) {
    for (let i = 0; i < 12; i += 1) {
      const b = await this.box(sel, nth);
      if (!b) return null;
      const top = b.y;
      const bottom = b.y + b.h;
      if (top >= 64 && bottom <= b.floor - 4) return b;
      const dy = top < 64 ? top - 120 : bottom - b.floor + 40;
      await this.scroll(dy, b.x + Math.min(b.w / 2, 40), b.y + b.h / 2);
      const after = await this.box(sel, nth);
      if (after && Math.abs(after.y - b.y) < 1) return after;
    }
    return this.box(sel, nth);
  }

  /* A press where the control is drawn, failing when something else is on top of that point. `hold`: how long the button stays down. */
  async press(sel, { nth = 0, count = 1, gap = 100, wait = 300, scroll = true, hold = 0 } = {}) {
    const b = scroll ? await this.reach(sel, nth) : await this.box(sel, nth);
    if (!b) throw new Error(`${this.f}: nothing drawn for ${sel}`);
    const x = b.x + b.w / 2;
    const y = b.y + b.h / 2;
    const over = await this.page.evaluate((one, i, px, py) => {
      const el = [...document.querySelectorAll(one)].filter((e) => e.getBoundingClientRect().width > 0)[i];
      const top = document.elementFromPoint(px, py);
      return !top ? 'nothing' : el && (el === top || el.contains(top)) ? null : `${top.tagName.toLowerCase()}#${top.id}.${String(top.className).split(' ')[0]}`;
    }, sel, nth, x, y);
    if (over) throw new Error(`${this.f}: ${sel} is covered by ${over}`);
    for (let i = 0; i < count; i += 1) {
      if (i) await sleep(gap);
      if (this.phone) await this.page.touchscreen.tap(x, y);
      else {
        await this.page.mouse.move(x, y);
        await this.page.mouse.down({ clickCount: i + 1 });
        if (hold) await sleep(hold);
        await this.page.mouse.up({ clickCount: i + 1 });
      }
    }
    await this.s.settle(wait);
  }

  async key(name, times = 1) {
    for (let i = 0; i < times; i += 1) await this.page.keyboard.press(name);
    await this.s.settle(120);
  }

  async type(text) {
    await this.page.keyboard.type(text, { delay: 10 });
    await this.s.settle(120);
  }

  /* Select what the box holds and delete it, as a person does with Cmd+A. */
  async clear() {
    await this.page.keyboard.down('Meta');
    await this.page.keyboard.press('KeyA', { commands: ['SelectAll'] });
    await this.page.keyboard.up('Meta');
    await this.page.keyboard.press('Backspace');
    await sleep(60);
  }

  async fill(sel, text) {
    await this.press(sel, { wait: 120 });
    await this.clear();
    if (text) await this.type(text);
  }

  /* A step's way on, pressed as a person presses it: not in the same instant the step was drawn. */
  async next(wait = 400) {
    await sleep(450);
    await this.press('#js-next', { wait });
  }

  step() { return this.page.evaluate(() => window.__probe().step); }

  value(sel) { return this.page.evaluate((one) => document.querySelector(one)?.value ?? null, sel); }

  text(sel) { return this.s.text(sel); }

  shown(sel) { return this.s.exists(sel); }

  focused() { return this.s.focused(); }

  async onStep(step, label = step) {
    try {
      await this.page.waitForFunction((want) => window.__probe().step === want && !!document.querySelector(`.js-step[data-step="${want}"], .js-published`),
        { timeout: 10000 }, step);
      await this.s.settle(200);
      return true;
    } catch {
      this.t.ok(false, `${this.f}: reaches ${label}`, `on ${await this.step()}, saying ${JSON.stringify(await this.errors())}`);
      return false;
    }
  }

  errors() {
    return this.page.evaluate(() => [...document.querySelectorAll('.js-q__error')].filter((el) => !el.hidden && el.textContent.trim()).map((el) => el.textContent.trim()));
  }

  /* The step is drawn from its top: neither the window nor the pane is scrolled, and its title is wholly on screen. */
  titleSeen() {
    return this.page.evaluate(() => {
      const el = document.getElementById('js-step-title');
      if (!el) return 'no title';
      const r = el.getBoundingClientRect();
      const pane = document.getElementById('js-sheet').scrollTop;
      return r.top >= 0 && r.bottom <= innerHeight && scrollY === 0 && pane === 0 ? true : `title at ${Math.round(r.top)}, window ${scrollY}, pane ${pane}`;
    });
  }

  stored() {
    return this.page.evaluate((pattern) => Object.fromEntries(Object.keys(localStorage).filter((key) => new RegExp(pattern).test(key))
      .map((key) => [key, localStorage.getItem(key)])), DRAFT.source);
  }

  async signIn(who) {
    if (!await this.shown('#js-devsign-email')) await this.press('.js-acct__signin', { wait: 300 });
    await this.s.until('#js-devsign-email', 'the sign-in panel');
    await this.fill('#js-devsign-email', who.email);
    await this.fill('#js-devsign-name', who.name);
    await this.press('#js-devsign-go', { wait: 400 });
    await this.s.until(() => ['agree', 'in'].includes(document.getElementById('js').dataset.account), 'the sign-in to answer');
    if (await this.shown('#js-agree')) await this.press('#js-agree', { wait: 300 });
    await this.s.until(() => document.getElementById('js').dataset.account === 'in', 'the page to say signed in');
    await this.s.settle(300);
  }

  async menu(item) {
    await this.press(this.phone ? '#js-top-account' : '#js-nav-account', { wait: 200, scroll: false });
    await this.press(`#js-acct-${item}`, { wait: 400, scroll: false });
  }

  close() { return this.s.close(); }
}

/* Someone new to Steeple, signed in over the API so the run deletes them at its end. */
async function newcomer(prefix) {
  const email = `${unique(prefix)}@example.org`;
  return person(email, 'Press Employer');
}

const idOf = async (who) => (await api('GET', '/me', { token: who.token })).body.id;

/* Signed in at "Post a role", on the first step of a blank role. */
async function atPost(frame, t, who, options = {}) {
  const h = await open(frame, '/', t, options);
  await h.press(h.phone ? '#js-top-post' : '#js-nav-post', { wait: 400, scroll: false });
  await h.signIn(who);
  await h.page.waitForFunction(() => !!document.querySelector('.js-step'), { timeout: 10000 });
  await h.s.settle(300);
  return h;
}

async function chooseRow(h, sel, typed, label) {
  await h.fill(sel, typed);
  const list = `${sel}-list`;
  await h.page.waitForFunction((one, want) => [...document.querySelectorAll(`${one} [role="option"]`)].some((row) => row.innerText.trim() === want),
    { timeout: 10000 }, list, label);
  await h.s.settle(LANDING);
  const at = await h.page.evaluate((one, want) => [...document.querySelectorAll(`${one} [role="option"]`)].findIndex((row) => row.innerText.trim() === want), list, label);
  await h.press(`${list} [role="option"]`, { nth: at, wait: 300 });
}

/* Organization and The role answered, as far as Pay and dates. */
async function toPay(h, { employer, title = 'Youth Pastor', website, about } = {}) {
  await h.fill('#js-f-employer', employer ?? `${unique('Grace')} Church`);
  if (website) await h.fill('#js-f-website', website);
  if (about) await h.fill('#js-f-about', about);
  await h.next();
  await h.onStep('role');
  await h.fill('#js-f-title', title);
  await h.press('#js-hours-fullTime');
  await chooseRow(h, '#js-f-location', 'Leesburg, VA', 'Leesburg, VA');
  await h.next();
  return h.onStep('pay');
}

async function toReview(h, options = {}) {
  await toPay(h, options);
  await h.next();
  await h.onStep('description');
  await h.fill('#js-f-summary', options.summary ?? 'A role written by hand, one key at a time.');
  await h.next();
  return h.onStep('review');
}

const expanded = (h, sel) => h.page.evaluate((one) => document.querySelector(one)?.getAttribute('aria-expanded') ?? null, sel);

/* How many lines of text an element shows, by the tops of its drawn lines. */
const linesOf = (h, sel) => h.page.evaluate((one) => {
  const el = document.querySelector(one);
  if (!el) return 0;
  const range = document.createRange();
  range.selectNodeContents(el);
  return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
}, sel);

/* Tab until the keyboard is on `sel`. */
async function tabTo(h, sel) {
  for (let i = 0; i < 30; i += 1) {
    if (await h.focused() === sel) return true;
    await h.key('Tab');
  }
  return await h.focused() === sel;
}

const IMPORTED = {
  title: 'Director of Children’s Ministry',
  organization: { name: 'Hillside Fellowship Church', kind: null, tradition: null, website: 'https://www.example.org/', about: null },
  roleType: null, employment: 'partTime', isRemote: false, place: { town: 'Leesburg', state: 'VA' }, pay: null, closingDate: null,
  summary: 'Lead our ministry to children and their families.', sourceUrl: 'https://listing.example.org/job/director',
  missing: ['organization.kind', 'roleType', 'pay', 'closes'],
};

const groups = {
  /* E1: one press, one step, whatever the size and however fast the second press follows. */
  async doubleNext(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-double'));
      await h.fill('#js-f-employer', `${unique('Grace')} Church`);
      await sleep(450);
      await h.press('#js-next', { count: 2, gap: 100, wait: 500 });
      t.eq(await h.step(), 'role', `${frame}: Next pressed twice from Organization goes one step, to The role`);
      t.eq(await h.errors(), [], `${frame}: and The role shows no errors before anything is typed`);
      await h.fill('#js-f-title', 'Youth Pastor');
      await h.press('#js-hours-fullTime');
      await chooseRow(h, '#js-f-location', 'Leesburg, VA', 'Leesburg, VA');
      await sleep(450);
      await h.press('#js-next', { count: 2, gap: 100, wait: 500 });
      t.eq(await h.step(), 'pay', `${frame}: Next pressed twice from The role lands on Pay and dates, not past it`);
      await h.next();
      await h.onStep('description');
      await sleep(450);
      await h.press('#js-prev', { count: 2, gap: 100, wait: 500 });
      t.eq(await h.step(), 'pay', `${frame}: Back pressed twice goes back one step`);
      await h.next();
      await h.onStep('description');
      await h.fill('#js-f-summary', 'A role published with a double press.');
      await h.next();
      await h.onStep('review');
      const posts = [];
      h.page.on('request', (req) => { if (req.method() === 'POST' && /\/api\/v1\/jobs$/.test(req.url())) posts.push(req.url()); });
      await sleep(450);
      await h.press('#js-next', { count: 2, gap: 100, wait: 600 });
      await h.onStep('published');
      await h.s.settle(400);
      t.eq([await h.step(), posts.length, await h.errors()], ['published', 1, []], `${frame}: Publish pressed twice publishes once and lands on Published`);
      await h.close();
    }
  },

  /* E2: the draft in lasting storage under the account, in every tab of the browser, for that account alone. */
  async draftKept(t) {
    const a = await newcomer('press-kept-a');
    const b = await newcomer('press-kept-b');
    const aId = await idOf(a);
    const t1 = await atPost('desktop', t, a);
    const employer = `${unique('Kept')} Church`;
    await t1.fill('#js-f-employer', employer);
    await t1.next();
    await t1.onStep('role');
    await t1.fill('#js-f-title', 'Verger One');
    await t1.s.until(() => document.getElementById('js-saved-steps')?.textContent === 'Draft saved', '"Draft saved"');
    const context = t1.page.browserContext();

    const t2 = await open('desktop', '/post', t, { context });
    await t2.page.waitForFunction(() => !!document.getElementById('js-f-title'), { timeout: 15000 }).catch(() => {});
    await t2.s.settle(300);
    t.eq([await t2.step(), await t2.value('#js-f-title')], ['role', 'Verger One'], 'a second tab opens on the draft: The role, with the title typed in the first');

    await t2.fill('#js-f-title', 'Verger Two');
    await sleep(500);
    await t1.page.bringToFront();
    await t1.s.settle(400);
    t.eq(await t1.value('#js-f-title'), 'Verger Two', 'the first tab, shown again, takes up what the second tab typed');

    await t1.page.close({ runBeforeUnload: false });
    await t2.page.close({ runBeforeUnload: false });
    const t3 = await open('desktop', '/post', t, { context });
    await t3.page.waitForFunction(() => !!document.getElementById('js-f-title'), { timeout: 15000 }).catch(() => {});
    await t3.s.settle(300);
    t.eq([await t3.step(), await t3.value('#js-f-title')], ['role', 'Verger Two'], 'with every tab closed, a new tab opens on the draft');
    const kept = await t3.stored();
    t.eq(Object.keys(kept), [`steeple-jobs-draft-3:${aId}`], 'the draft is kept in lasting storage under the account id alone');
    t.ok(!/token|bearer|@example\.org|Press Employer/i.test(JSON.stringify(kept)), 'it holds no token, no address and no name of the person');

    const cdp = await t3.page.createCDPSession();
    await cdp.send('Network.clearBrowserCookies');
    await cdp.detach();
    await t3.s.reload();
    await t3.s.until(() => document.getElementById('js').dataset.account === 'out', 'the session to end');
    t.ok(!/Verger|Kept/.test(await t3.page.evaluate(() => document.getElementById('js').innerText)), 'signed out, nothing of the draft is drawn');
    await t3.signIn(b);
    await t3.page.waitForFunction(() => !!document.querySelector('.js-step'), { timeout: 10000 });
    await t3.s.settle(300);
    t.eq([await t3.step(), await t3.value('#js-f-employer')], ['organization', ''], 'another account signing in starts a blank role');
    t.ok(!/Verger|Kept/.test(await t3.page.evaluate(() => document.getElementById('js').innerText)), 'and sees nothing of the first account’s draft');
    t.ok(Object.keys(await t3.stored()).includes(`steeple-jobs-draft-3:${aId}`), 'the first account’s draft is still kept for it');
    await t3.menu('signout');
    await t3.s.until(() => document.getElementById('js').dataset.account === 'out', 'the second account to sign out');
    await t3.signIn(a);
    await t3.page.waitForFunction(() => !!document.getElementById('js-f-title'), { timeout: 10000 }).catch(() => {});
    await t3.s.settle(300);
    t.eq([await t3.step(), await t3.value('#js-f-title')], ['role', 'Verger Two'], 'the first account signing in again is back on its draft');

    await t3.menu('signout');
    t.ok(await t3.shown('#js-acct-signout-yes'), 'signing out with the draft asks first');
    await t3.press('#js-acct-signout-yes', { scroll: false, wait: 400 });
    await t3.s.until(() => document.getElementById('js').dataset.account === 'out', 'the sign-out');
    t.ok(!Object.keys(await t3.stored()).some((key) => key.includes(aId)), 'a confirmed sign-out removes the account’s draft');

    await t3.page.evaluate((key) => localStorage.setItem(key, JSON.stringify({
      mode: 'blank', step: 'role', draft: { employer: 'Stale Church', title: 'Too Old', kind: 'church' }, owner: key.split(':')[1], savedAt: Date.now() - 31 * 864e5,
    })), `steeple-jobs-draft-3:${aId}`);
    await t3.signIn(a);
    await t3.page.waitForFunction(() => !!document.querySelector('.js-step'), { timeout: 10000 });
    await t3.s.settle(300);
    t.eq([await t3.step(), await t3.value('#js-f-employer')], ['organization', ''], 'a draft last changed 31 days ago is not shown');
    t.ok(!JSON.stringify(await t3.stored()).includes('Too Old'), 'and is removed');

    await t3.fill('#js-f-employer', `${unique('Gone')} Church`);
    await sleep(500);
    t.ok(Object.keys(await t3.stored()).length === 1, 'a new draft is kept');
    await t3.menu('delete');
    await t3.press('#js-delete-confirm', { scroll: false, wait: 800 });
    await t3.s.until('#js-delete-done', 'the account to be deleted');
    t.eq(Object.keys(await t3.stored()), [], 'deleting the account removes its draft');
    await t3.close();

    const p = await atPost('phone', t, await newcomer('press-kept-p'));
    await p.fill('#js-f-employer', `${unique('Phone')} Church`);
    await sleep(500);
    const phoneContext = p.page.browserContext();
    await p.page.close({ runBeforeUnload: false });
    const p2 = await open('phone', '/post', t, { context: phoneContext });
    await p2.page.waitForFunction(() => !!document.getElementById('js-f-employer')?.value, { timeout: 15000 }).catch(() => {});
    t.match(await p2.value('#js-f-employer'), /^Phone-.* Church$/, 'phone: a closed tab’s draft opens in the next tab');
    await p2.close();
  },

  /* E3: after Published, Back and Forward show Published for every entry of that posting. */
  async published(t) {
    for (const frame of SIZES) {
      const who = await newcomer('press-made');
      const h = await atPost(frame, t, who);
      const start = await h.page.evaluate(() => history.length);
      await toReview(h, { title: 'Published Youth Pastor' });
      await sleep(450);
      await h.press('#js-next', { wait: 600 });
      await h.onStep('published', 'Published');
      t.eq(await h.text('#js-sheet h1'), 'Published', `${frame}: Published`);
      t.eq(Object.keys(await h.stored()), [], `${frame}: the published role’s draft is removed`);
      const entries = (await h.page.evaluate(() => history.length)) - start;
      const seen = [];
      for (let i = 0; i < entries + 1; i += 1) {
        await h.page.goBack();
        await h.s.settle(400);
        const path = await h.page.evaluate(() => location.pathname);
        if (path !== '/post') { seen.push(path); break; }
        seen.push(`${await h.step()}:${await h.text('#js-sheet h1')}`);
      }
      t.ok(seen.slice(0, -1).length > 0 && seen.slice(0, -1).every((one) => one === 'published:Published'), `${frame}: Back through the posting shows Published each time`, seen);
      t.eq(seen.at(-1), '/', `${frame}: and then leaves posting`);
      const ahead = [];
      for (let i = 0; i < seen.length - 1; i += 1) {
        await h.page.goForward();
        await h.s.settle(400);
        ahead.push(`${await h.step()}:${await h.text('#js-sheet h1')}`);
      }
      t.ok(ahead.every((one) => one === 'published:Published'), `${frame}: Forward shows Published each time`, ahead);
      t.ok(!/Untitled role|Already posted this role elsewhere/.test(await h.page.evaluate(() => document.getElementById('js').innerText)), `${frame}: never an empty form or an untitled role`);
      t.ok(await h.shown('#js-copy-link'), `${frame}: Published still has Copy link`);
      await h.s.reload();
      await h.s.settle(600);
      t.eq(await h.step(), 'published', `${frame}: a reload of the last entry is Published`);
      const mine = (await api('GET', '/me/jobs', { token: who.token })).body.items;
      t.eq(mine.length, 1, `${frame}: one role was published`);
      await h.press(h.phone ? '#js-top-post' : '#js-nav-post', { wait: 600, scroll: false });
      t.eq([await h.step(), await h.value('#js-f-title')], ['role', ''], `${frame}: "Post a role" starts a new role`);
      await h.close();
    }
  },

  /* E5: "Another organization" starts with no location. */
  async otherOrg(t) {
    for (const frame of SIZES) {
      const who = await newcomer('press-other');
      await publish(who, roleBody(`${unique('Trinity')} Church`, 'Organist', { place: { town: 'Vienna', state: 'VA' } }));
      const h = await atPost(frame, t, who);
      t.eq(await h.step(), 'role', `${frame}: a second role starts at The role`);
      t.eq(await h.value('#js-f-location'), 'Vienna, VA', `${frame}: with the organization’s place`);
      await h.press('#js-role-change-org', { wait: 400 });
      await h.onStep('organization');
      await h.press('#js-org-new', { wait: 300 });
      await h.fill('#js-f-employer', `${unique('Hilltop')} Christian School`);
      await h.next();
      await h.onStep('role');
      t.eq(await h.value('#js-f-location'), '', `${frame}: another organization’s role has an empty Location`);
      await h.close();
    }
  },

  /* E6: an import can be undone until an answer changes. */
  async importUndo(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-undo'));
      const reads = [];
      const rule = () => ({
        match: (url, req) => /\/api\/v1\/jobs\/import$/.test(url) && req.method() === 'POST', once: true,
        answer: { status: 200, contentType: 'application/json', body: JSON.stringify(IMPORTED) }, seen: () => reads.push(1),
      });
      await h.fill('#js-f-employer', 'Typed By Hand');
      await h.press('#js-fill-open', { wait: 200 });
      await h.type('listing.example.org/job/director');
      h.s.rules.push(rule());
      await h.press('#js-import', { wait: 300 });
      await h.press('#js-fill-replace', { wait: 800 });
      await h.s.until('#js-fill-undo', 'Undo after the fill');
      t.match(await h.text('#js-post-said'), /^Filled in from listing\.example\.org\./, `${frame}: "Filled in from listing.example.org." with Undo`);
      t.eq(await h.value('#js-f-employer'), 'Hillside Fellowship Church', `${frame}: the form is filled`);
      await h.press('#js-fill-undo', { wait: 400 });
      t.eq(await h.value('#js-f-employer'), 'Typed By Hand', `${frame}: Undo puts back what was typed`);
      t.ok(await h.shown('#js-fill-open'), `${frame}: and brings back the offer`);
      t.eq(await h.focused(), '#js-fill-open', `${frame}: with the keyboard on it`);
      t.ok(!await h.shown('#js-fill-undo'), `${frame}: Undo is gone`);
      await h.press('#js-fill-open', { wait: 200 });
      await h.type('listing.example.org/job/director');
      h.s.rules.push(rule());
      await h.press('#js-import', { wait: 300 });
      await h.press('#js-fill-replace', { wait: 800 });
      await h.s.until('#js-fill-undo', 'Undo after the second fill');
      await h.press('#js-f-about', { wait: 100 });
      await h.type('A');
      await sleep(500);
      t.ok(!await h.shown('#js-fill-undo'), `${frame}: an answer changed takes Undo away`);
      t.eq(reads.length, 2, `${frame}: two links read`);
      await h.close();
    }
  },

  /* E8: a step opened from Review's Edit goes back to Review with one press. */
  async backToReview(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-review'));
      await toReview(h);
      await h.press('#js-review-role', { wait: 400 });
      await h.onStep('role');
      t.eq(await h.text('#js-next'), 'Back to review', `${frame}: The role opened from Review: its main button is "Back to review"`);
      await h.fill('#js-f-title', 'Choir Director');
      await h.next();
      await h.onStep('review');
      t.eq(await h.text('.js-role__title'), 'Choir Director', `${frame}: one press returns to Review with the change`);
      await h.press('#js-review-organization', { wait: 400 });
      await h.onStep('organization');
      t.eq(await h.text('#js-next'), 'Back to review', `${frame}: so does Organization`);
      await h.next();
      t.eq(await h.step(), 'review', `${frame}: and it returns to Review`);
      await h.press('#js-review-pay', { wait: 400 });
      await h.onStep('pay');
      await h.press('#js-prev', { wait: 400 });
      await h.onStep('role');
      t.eq(await h.text('#js-next'), 'Back to review', `${frame}: Back from there keeps the way to Review`);
      await h.next();
      await h.onStep('review');
      h.s.rules.push({
        match: (url, req) => /\/api\/v1\/jobs$/.test(new URL(url).pathname) && req.method() === 'POST', once: true,
        answer: { status: 422, contentType: 'application/problem+json', body: JSON.stringify({ status: 422, code: 'validation_failed', errors: { title: ['Enter the role’s title.'] } }) },
      });
      h.s.expect(/status of 422/);
      await h.next();
      await h.onStep('role');
      t.eq(await h.text('#js-next'), 'Back to review', `${frame}: a step a refused Publish opened leads back to Review too`);
      await h.next();
      t.eq(await h.step(), 'review', `${frame}: in one press`);
      await h.close();
    }
  },

  /* E9: the keyboard's focus is never left under the pinned bar. */
  async focusClear(t) {
    const under = (h) => h.page.evaluate(() => {
      const el = document.activeElement;
      const bar = document.getElementById('js-step-go');
      if (!el || !bar || bar.contains(el) || el === document.body) return null;
      const r = el.getBoundingClientRect();
      const b = bar.getBoundingClientRect();
      return r.bottom > b.top ? `${el.id || el.tagName} ${Math.round(r.bottom)} under ${Math.round(b.top)}` : null;
    });
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-focus'));
      await toReview(h, { website: 'example.org', summary: Array.from({ length: 12 }, (_, i) => `Line ${i + 1} of a long description.`).join('\n') });
      const link = '.js-review__block--about .js-role__site a';
      const at = await h.box(link);
      const bar = await h.box('#js-step-go');
      await h.scroll(at.y + at.h / 2 - (bar.y + bar.h / 2), at.x + 20, bar.y - 120);
      const placed = await h.box(link);
      t.ok(placed.y + placed.h > bar.y && placed.y < bar.y + bar.h, `${frame}: the website link lies under the pinned bar`, { link: placed.y, bar: bar.y });
      await h.press('#js-review-org-name', { wait: 100, scroll: false });
      await h.key('Tab');
      t.eq([await h.page.evaluate(() => document.activeElement.closest('.js-role__site') !== null), await under(h)], [true, null],
        `${frame}: Tab to the website link brings it out from under the bar`);
      await h.press('#js-step-title', { wait: 100 });
      const hidden = [];
      for (let i = 0; i < 14; i += 1) {
        await h.key('Tab');
        const one = await under(h);
        if (one) hidden.push(one);
      }
      t.eq(hidden, [], `${frame}: on Review, nothing Tab reaches is under the pinned bar`);
      await h.close();
    }
  },

  /* E10: a finger on an open list moves the page once the list is at its end. */
  async listScroll(t) {
    const h = await atPost('phone', t, await newcomer('press-scroll'));
    await h.press('#js-f-kind', { wait: 400 });
    t.eq(await h.page.evaluate(() => document.getElementById('js-f-kind').getAttribute('aria-expanded')), 'true', 'phone: the kind list is open');
    const list = await h.box('#js-f-kind-list');
    const at = [list.x + list.w / 2, list.y + Math.min(list.h / 2, 120)];
    const where = () => h.page.evaluate(() => ({ y: scrollY, list: document.getElementById('js-f-kind-list').scrollTop }));
    for (let i = 0; i < 2; i += 1) await h.scroll(200, ...at);
    const down = await where();
    t.ok(down.list > 0, 'phone: the list scrolls itself under the finger', down);
    for (let i = 0; i < 4; i += 1) await h.scroll(-200, ...at);
    const after = await where();
    t.eq(after.list, 0, 'phone: dragged back, the list reaches its start', after);
    t.ok(after.y < down.y - 40, 'phone: then the page moves under the finger', { down, after });
    await h.close();
  },

  /* E11: typing after a choice made with Enter replaces it. */
  async enterThenType(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-enter'));
      await h.fill('#js-f-employer', 'Plain Name');
      await h.press('#js-f-kind', { wait: 200 });
      await h.type('chu');
      await h.key('Enter');
      t.eq(await h.value('#js-f-kind'), 'Church', `${frame}: Enter chooses Church`);
      await h.type('sem');
      t.eq(await h.value('#js-f-kind'), 'sem', `${frame}: typing then replaces the choice`);
      await h.key('Enter');
      t.eq(await h.value('#js-f-kind'), 'Seminary or college', `${frame}: and Enter chooses again`);
      await h.close();
    }
  },

  /* E12: a list box the form puts the keyboard in stays closed, its sentence in view. */
  async quietFocus(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-quiet'));
      await h.fill('#js-f-employer', 'Plain Name');
      await h.next();
      t.eq(await h.focused(), '#js-f-kind', `${frame}: Next puts the keyboard in Kind of organization`);
      t.eq(await h.page.evaluate(() => document.getElementById('js-f-kind').getAttribute('aria-expanded')), 'false', `${frame}: its list stays closed`);
      t.eq(await h.s.inView('#js-err-kind'), true, `${frame}: "Choose a kind of organization from the list." is in view and uncovered`);
      await h.press('#js-f-kind', { wait: 300 });
      t.eq(await h.page.evaluate(() => document.getElementById('js-f-kind').getAttribute('aria-expanded')), 'true', `${frame}: a press opens it`);
      await h.key('Escape');
      await h.type('Mis');
      t.eq(await h.page.evaluate(() => document.getElementById('js-f-kind').getAttribute('aria-expanded')), 'true', `${frame}: typing opens it too`);
      await h.close();
    }
  },

  /* E17: Escape closes the paste-a-link box. */
  async linkEscape(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-esc'));
      await h.press('#js-fill-open', { wait: 200 });
      t.eq(await h.focused(), '#js-url', `${frame}: the link box opens with the keyboard in it`);
      await h.key('Escape');
      t.ok(!await h.shown('#js-url'), `${frame}: Escape closes it`);
      t.eq(await h.focused(), '#js-fill-open', `${frame}: and the keyboard is back on its offer`);
      await h.close();
    }
  },

  /* E18: "Still needed" items are drawn as the form's links. */
  async needsLinks(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-needs'));
      await toReview(h);
      await h.press('#js-review-description', { wait: 400 });
      await h.onStep('description');
      await h.press('#js-f-summary', { wait: 100 });
      await h.clear();
      await sleep(400);
      await h.page.goBack();
      await h.onStep('review');
      const look = await h.page.evaluate(() => {
        const read = (el) => { const cs = getComputedStyle(el); return { color: cs.color, line: cs.textDecorationLine }; };
        return { need: read(document.getElementById('js-need-summary')), edit: read(document.getElementById('js-review-role')) };
      });
      t.eq(look.need, look.edit, `${frame}: "Description" under Still needed is drawn as the form’s links (colour, underline)`);
      t.eq(look.need.line, 'underline', `${frame}: underlined`);
      await h.press('#js-need-summary', { wait: 400 });
      t.eq([await h.step(), await h.focused()], ['description', '#js-f-summary'], `${frame}: and it goes to the field`);
      await h.close();
    }
  },

  /* E20: the pay and date sentences fit what was typed. */
  async errorWords(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-words'));
      await toPay(h);
      for (const [typed, said] of [['0', 'Enter an amount above zero.'], ['-5', 'Enter an amount above zero.'], ['abc', 'Enter numbers only, for example 25 or 60,000.']]) {
        await h.fill('#js-pay-min', typed);
        await h.next();
        t.eq(await h.text('#js-err-pay'), said, `${frame}: pay "${typed}" says "${said}"`);
      }
      await h.fill('#js-pay-min', '');
      await h.press('#js-closes-date', { wait: 300 });
      t.eq(await h.focused(), '#js-f-closes', `${frame}: "On a date" puts the keyboard in the date`);
      await h.type('12');
      await h.next();
      t.eq(await h.text('#js-err-closes'), 'Enter a valid date.', `${frame}: a half-typed date says "Enter a valid date."`);
      await h.press('#js-f-closes', { wait: 100 });
      await h.key('ArrowLeft', 3);
      const dayFirst = await h.page.evaluate(() => new Intl.DateTimeFormat(navigator.language).formatToParts(new Date(2027, 1, 3)).find((part) => part.type !== 'literal').type === 'day');
      await h.type(dayFirst ? '30022027' : '02302027');
      await h.next();
      t.eq(await h.text('#js-err-closes'), 'Enter a valid date.', `${frame}: so does February 30`);
      await h.close();
    }
  },

  /* E21: a dash starts a list item, space or none, and a short line above the list is its heading. */
  async dashList(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-dash'));
      await toReview(h, { summary: 'Lead our youth.\nQualifications\n-No space after dash\n- A space after dash' });
      const body = await h.page.evaluate(() => ({
        heads: [...document.querySelectorAll('.js-role--preview .js-role__subhead')].map((el) => el.innerText.trim()),
        items: [...document.querySelectorAll('.js-role--preview .js-points li')].map((el) => el.innerText.trim()),
      }));
      t.eq(body, { heads: ['Qualifications'], items: ['No space after dash', 'A space after dash'] }, `${frame}: "Qualifications" heads a list of two items`);
      await h.close();
    }
  },

  /* E22: every step is drawn from its top, the long Organization of a second organization too. */
  async stepTop(t) {
    for (const frame of SIZES) {
      const who = await newcomer('press-top');
      await publish(who, roleBody(`${unique('Trinity')} Church`, 'Organist', { place: { town: 'Vienna', state: 'VA' } }));
      const h = await atPost(frame, t, who);
      await h.press('#js-role-change-org', { wait: 400 });
      await h.onStep('organization');
      await h.press('#js-org-new', { wait: 300 });
      await h.fill('#js-f-employer', `${unique('Top')} Christian School`);
      await chooseRow(h, '#js-f-tradition', 'Bapt', 'Baptist');
      await h.press('#js-f-about', { wait: 100 });
      await h.type('A school.');
      await h.next();
      await h.onStep('role');
      t.eq(await h.titleSeen(), true, `${frame}: after Next the title of The role is on screen`);
      await sleep(450);
      await h.press('#js-prev', { wait: 500 });
      await h.onStep('organization');
      t.eq(await h.titleSeen(), true, `${frame}: after Back the title of Organization is on screen`);
      await chooseRow(h, '#js-f-tradition', 'Luth', 'Lutheran (LCMS)');
      await h.press('#js-f-about', { wait: 100 });
      await h.next();
      await h.onStep('role');
      await h.page.goBack();
      await h.onStep('organization');
      t.eq(await h.titleSeen(), true, `${frame}: after the browser’s Back too`);
      await h.page.goForward();
      await h.onStep('role');
      t.eq(await h.titleSeen(), true, `${frame}: and its Forward`);
      await h.close();
    }
  },

  /* The tester's small things: a box's text in any case becomes its entry; the pay period's pills; an edit with no step count; Back and Next in drawn order. */
  async small(t) {
    for (const frame of SIZES) {
      const who = await newcomer('press-small');
      const h = await atPost(frame, t, who);
      await h.fill('#js-f-employer', 'Plain Name');
      await h.press('#js-f-kind', { wait: 200 });
      await h.type('church');
      await h.press('#js-f-employer', { wait: 200 });
      t.eq(await h.value('#js-f-kind'), 'Church', `${frame}: "church" becomes "Church" when the box is left`);
      await h.press('#js-f-tradition', { wait: 200 });
      await h.type('baptist');
      await h.press('#js-f-employer', { wait: 200 });
      t.eq(await h.value('#js-f-tradition'), 'Baptist', `${frame}: "baptist" becomes "Baptist"`);
      await h.next();
      await h.onStep('role');
      await h.fill('#js-f-title', 'Youth Pastor');
      await h.press('#js-hours-partTime');
      await chooseRow(h, '#js-f-location', 'Leesburg, VA', 'Leesburg, VA');
      await h.press('#js-f-title', { wait: 100 });
      const order = [];
      for (let i = 0; i < 12 && order.length < 2; i += 1) {
        await h.key('Tab');
        const at = await h.focused();
        if (at === '#js-prev' || at === '#js-next') order.push(at);
      }
      const drawn = await h.page.evaluate(() => ['js-prev', 'js-next'].map((id) => document.getElementById(id).getBoundingClientRect())
        .map((r) => [r.top, r.left])).then(([back, go]) => (back[0] < go[0] - 4 || (Math.abs(back[0] - go[0]) < 4 && back[1] < go[1]) ? ['#js-prev', '#js-next'] : ['#js-next', '#js-prev']));
      t.eq(order, drawn, `${frame}: Tab reaches Back and Next in the order they are drawn`);
      await h.next();
      await h.onStep('pay');
      t.eq(await h.page.evaluate(() => [...document.querySelectorAll('#js-pay-period [role="radio"]')].map((el) => el.innerText.trim())), ['Per year', 'Per month', 'Per hour'],
        `${frame}: the pay period is three pills`);
      t.eq(await h.page.evaluate(() => document.querySelector('#js-pay-period [aria-checked="true"]')?.innerText.trim()), 'Per hour', `${frame}: part-time starts on "Per hour"`);
      await h.fill('#js-pay-min', '2500');
      await h.press('#js-period-month', { wait: 200 });
      t.eq(await h.page.evaluate(() => document.querySelector('#js-pay-period [aria-checked="true"]')?.innerText.trim()), 'Per month', `${frame}: a press chooses "Per month"`);
      await h.key('ArrowLeft');
      t.eq(await h.page.evaluate(() => [document.querySelector('#js-pay-period [aria-checked="true"]')?.innerText.trim(), document.activeElement.id]), ['Per year', 'js-period-year'],
        `${frame}: the arrows walk the pills`);
      await h.key('ArrowRight');
      await h.next();
      await h.onStep('description');
      await h.fill('#js-f-summary', 'Short.');
      await h.next();
      await h.onStep('review');
      t.match(await h.text('.js-role--preview'), /\$2,500 a month/, `${frame}: Review says "$2,500 a month"`);

      const made = await publish(who, roleBody(`${unique('Edit')} Church`, 'Sexton'));
      await h.s.goto(`/post?edit=${made.id}`);
      await h.s.until(() => !!document.getElementById('js-review-role'), 'the edit’s Review', 15000);
      await h.press('#js-review-role', { wait: 400 });
      await h.onStep('role');
      t.ok(!/Step \d of 5/.test(await h.page.evaluate(() => document.getElementById('js').innerText)), `${frame}: editing a published role shows no "Step n of 5"`);
      await h.close();
    }
  },

  /* Location is a search box, not a list: no chevron, and a plain text box's padding. The list boxes keep theirs. */
  async locationPlain(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-plain'));
      const look = (sel) => h.page.evaluate((one) => {
        const cs = getComputedStyle(document.querySelector(one));
        return { chevron: cs.backgroundImage !== 'none', right: cs.paddingRight };
      }, sel);
      const kind = await look('#js-f-kind');
      await h.fill('#js-f-employer', `${unique('Plain')} Church`);
      await h.next();
      await h.onStep('role');
      const [location, title, roleType] = [await look('#js-f-location'), await look('#js-f-title'), await look('#js-f-roleType')];
      t.eq(location, { chevron: false, right: title.right }, `${frame}: Location has no chevron, and its right padding is the title box's`, { location, title });
      t.eq([kind.chevron, roleType.chevron], [true, true], `${frame}: Kind of organization and Kind of role keep theirs`);
      await h.close();
    }
  },

  /* Nothing moves while the title is typed. "Listed under {kind}." takes the list's place once the title is left, and a press made
     then lands on what it was aimed at; Tab goes on to what is drawn after the title. */
  async titleStill(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-title'));
      await h.fill('#js-f-employer', `${unique('Still')} Church`);
      await h.next();
      await h.onStep('role');
      const where = () => h.page.evaluate(() => ['js-kind', 'js-hours-fullTime', 'js-hours-partTime', 'js-f-location']
        .map((id) => Math.round(document.getElementById(id).getBoundingClientRect().top)));
      const typeWatching = async (text) => {
        const before = await where();
        const moved = [];
        for (const ch of text) {
          await h.page.keyboard.type(ch);
          await h.s.settle(40);
          const now = await where();
          if (JSON.stringify(now) !== JSON.stringify(before)) moved.push([ch, now]);
        }
        return { before, moved };
      };

      await h.press('#js-f-title', { wait: 120 });
      const typed = await typeWatching('Youth Pastor');
      t.eq(typed.moved, [], `${frame}: nothing under the title moves while "Youth Pastor" is typed`, typed.before);
      t.ok(!await h.shown('#js-kind-line') && !!await h.value('#js-f-roleType'), `${frame}: the Kind of role box shows the kind the title reads as, still a box`,
        await h.value('#js-f-roleType'));
      await h.press('#js-hours-partTime', { wait: 400 });
      t.eq(await h.page.evaluate(() => document.getElementById('js-hours-partTime').getAttribute('aria-checked')), 'true',
        `${frame}: a press on "Part-time" as the title is left lands on Part-time`);
      t.ok(await h.shown('#js-kind-line'), `${frame}: and then "Listed under …" stands in the list's place`, await h.text('#js-kind'));

      await h.press('#js-f-title', { wait: 120 });
      await h.clear();
      const again = await typeWatching('Beekeeper');
      t.eq(again.moved, [], `${frame}: nothing moves while a title the kind does not follow is typed`, again.before);
      await h.key('Tab');
      t.eq([await h.shown('#js-kind-line'), await h.focused()], [false, '#js-f-roleType'],
        `${frame}: Tab from the title brings the list back and goes on to it`);
      await h.close();
    }
  },

  /* Location's "Nothing found" line is laid out by the stylesheet: in the page's flow, no floating shadow. */
  async noneLine(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-none'));
      await h.fill('#js-f-employer', `${unique('None')} Church`);
      await h.next();
      await h.onStep('role');
      await h.fill('#js-f-location', 'zzqx');
      await h.s.until('#js-f-location-list .js-combo__none', 'the nothing-found line');
      const look = await h.page.evaluate(() => {
        const list = document.getElementById('js-f-location-list');
        const cs = getComputedStyle(list);
        return { inline: list.getAttribute('style'), position: cs.position, shadow: cs.boxShadow };
      });
      t.eq(look, { inline: null, position: 'static', shadow: 'none' }, `${frame}: the line is static, with no inline style and no shadow`);
      await h.close();
    }
  },

  /* F1 (§17.27): a press on a list box that holds the keyboard and a choice just made, then typing, replaces the choice. A mouse
     press ends by setting the caret where it landed; the button is held as a hand holds it. */
  async pressThenType(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-retype'));
      await h.fill('#js-f-employer', 'Plain Name');
      await h.press('#js-f-kind', { wait: 200 });
      await h.type('chu');
      await h.key('Enter');
      await h.press('#js-f-kind', { wait: 300, hold: 80 });
      await h.type('sem');
      t.eq(await h.value('#js-f-kind'), 'sem', `${frame}: "Church" chosen, a press on its box, then "sem", leaves "sem"`);
      await h.key('Enter');
      await h.press('#js-f-employer', { wait: 200 });
      await h.press('#js-f-kind', { wait: 300, hold: 80 });
      await h.type('mis');
      t.eq(await h.value('#js-f-kind'), 'mis', `${frame}: so does a press that brings the keyboard back to the box`);
      await h.key('Enter');
      await h.next();
      await h.onStep('role');
      await h.fill('#js-f-title', 'Youth Pastor');
      await h.press('#js-hours-fullTime');
      await chooseRow(h, '#js-f-location', 'Leesburg, VA', 'Leesburg, VA');
      await h.press('#js-f-location', { wait: 300, hold: 80 });
      await h.type('alex');
      t.eq(await h.value('#js-f-location'), 'alex', `${frame}: "Leesburg, VA" chosen, a press on Location, then "alex", leaves "alex"`);
      await h.key('Escape');
      t.eq(await h.value('#js-f-location'), 'Leesburg, VA', `${frame}: and Escape puts the choice back`);
      await h.close();
    }
  },

  /* F2: on a phone Location's rows open clear of the pinned bar, on a step too short to scroll and with the keyboard's height gone. */
  async rowsClear(t) {
    const lie = (h) => h.page.evaluate(() => {
      const bar = document.getElementById('js-step-go').getBoundingClientRect();
      const under = (el) => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return r.top < 0 || r.bottom > bar.top || !top || !(top === el || el.contains(top));
      };
      const rows = [...document.querySelectorAll('#js-f-location-list [role="option"]')];
      return { rows: rows.length, hidden: rows.filter(under).map((el) => el.innerText.trim()), box: under(document.getElementById('js-f-location')) };
    });
    for (const frame of ['phone', 'narrow']) {
      const h = await atPost(frame, t, await newcomer('press-rows'));
      await h.fill('#js-f-employer', `${unique('Rows')} Church`);
      await h.next();
      await h.onStep('role');
      await h.fill('#js-f-title', 'Youth Pastor');
      await h.press('#js-hours-fullTime');
      await h.press('#js-f-location', { wait: 300 });
      await h.type('lees');
      await h.s.until(() => document.querySelectorAll('#js-f-location-list [role="option"]').length === 3, 'Location’s three rows');
      t.eq(await lie(h), { rows: 3, hidden: [], box: false }, `${frame}: Location and each of its rows are above the pinned bar, nothing over them`);

      const { width, height } = h.s.frame;
      await h.page.setViewport({ width, height: height - 300, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
      await h.s.settle(300);
      await h.clear();
      await h.type('lees');
      await h.s.until(() => document.querySelectorAll('#js-f-location-list [role="option"]').length === 3, 'the rows with the keyboard up');
      t.eq(await lie(h), { rows: 3, hidden: [], box: false }, `${frame}: with 300 px gone to a keyboard, they still are`);
      await sleep(LANDING);
      await h.press('#js-f-location-list [role="option"]', { nth: 2, wait: 300, scroll: false });
      t.eq([await h.value('#js-f-location'), await h.errors()], ['Leesburg, VA', []], `${frame}: a tap on the last row, where it is drawn, chooses it`);
      await h.close();
    }
  },

  /* F3: About written as two paragraphs is read as two, on Review and on the role's page. */
  async aboutLines(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-about'));
      await toReview(h, { about: 'We meet on Sundays.\n\nWe run a food bank.' });
      t.eq(await linesOf(h, '.js-review__block--about .js-role__about'), 3, `${frame}: Review shows About as two paragraphs with the blank line between`);
      await sleep(450);
      await h.press('#js-next', { wait: 600 });
      await h.onStep('published', 'Published');
      await sleep(450);
      await h.press('#js-see-role', { wait: 600 });
      await h.s.until('#js-sheet .js-role__body .js-h2', 'the role’s page');
      t.eq(await linesOf(h, '#js-sheet .js-role__body .js-h2 + p'), 3, `${frame}: so does the role’s page`);
      const address = new URL(h.page.url()).pathname;
      await h.close();
      const printed = await openPage(frame, null, t);
      printed.rules.push({ match: (url) => /\/app\.js$/.test(url.split('?')[0]), answer: { status: 200, contentType: 'text/javascript', body: '' } });
      await printed.goto(address, { wait: false });
      t.eq([await printed.page.evaluate(() => document.getElementById('js-sheet')?.dataset.key), await linesOf(printed, '.js-role__body .js-h2 + p')],
        ['printed-role', 3], `${frame}: and so does the page the API prints for ${address}`);
      await printed.close();
    }
  },

  /* F4: a step shown by "Back to review" or by the browser's Back starts the keyboard at its title, not on the button the last step left it on. */
  async backFocus(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-backfocus'));
      await toReview(h);
      const posts = [];
      h.page.on('request', (req) => { if (req.method() === 'POST' && /\/api\/v1\/jobs$/.test(req.url())) posts.push(req.url()); });
      await h.press('#js-review-role', { wait: 400 });
      await h.onStep('role');
      await h.next();
      await h.onStep('review');
      t.eq(await h.focused(), '#js-step-title', `${frame}: "Back to review" puts the keyboard on Review's title`);
      await sleep(450);
      await h.key('Enter');
      await sleep(600);
      t.eq([await h.step(), posts.length], ['review', 0], `${frame}: Enter straight after publishes nothing`);
      await h.page.goBack();
      await h.onStep('description');
      t.eq(await h.focused(), '#js-step-title', `${frame}: the browser's Back puts the keyboard on the step's title`);
      await h.page.goForward();
      await h.onStep('review');
      t.eq(await h.focused(), '#js-step-title', `${frame}: and so does its Forward`);
      await h.close();
    }
  },

  /* F5, F7: Enter twice on Publish stays on Published; "Link copied" goes back to "Copy link". */
  async publishedKeys(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-pubkeys'));
      await toReview(h);
      await h.press('#js-step-title', { wait: 100 });
      t.ok(await tabTo(h, '#js-next'), `${frame}: Tab reaches Publish`);
      await sleep(450);
      await h.page.keyboard.press('Enter');
      await h.page.waitForFunction(() => window.__probe().step === 'published' && !!document.getElementById('js-see-role'), { timeout: 10000 });
      await h.page.keyboard.press('Enter');
      await h.s.settle(500);
      t.eq([await h.step(), await h.page.evaluate(() => location.pathname)], ['published', '/post'],
        `${frame}: a second Enter as Published is drawn does not open the role`);
      await h.press('#js-copy-link', { wait: 200 });
      t.eq(await h.text('#js-copy-link'), 'Link copied', `${frame}: "Copy link" says "Link copied"`);
      await sleep(2300);
      t.eq(await h.text('#js-copy-link'), 'Copy link', `${frame}: and reads "Copy link" again two seconds on`);
      await h.press('#js-see-role', { wait: 600 });
      t.match(await h.page.evaluate(() => location.pathname), /^\/role\//, `${frame}: "See the role" then opens the role`);
      await h.close();
    }
  },

  /* F6: while a role is on its way, Review's Edit links, the step list and Back open nothing. */
  async publishingStill(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-sending'));
      await toReview(h);
      h.s.rules.push({ match: (url, req) => /\/api\/v1\/jobs$/.test(new URL(url).pathname) && req.method() === 'POST', delay: 2500, once: true });
      await sleep(450);
      await h.press('#js-next', { wait: 200 });
      t.eq(await h.text('#js-next'), 'Publishing', `${frame}: Publish reads "Publishing" while the role is on its way`);
      await h.press('#js-review-role', { wait: 300 });
      t.eq(await h.step(), 'review', `${frame}: "Edit" beside The role opens nothing meanwhile`);
      if (!h.phone) {
        await h.press('#js-goto-pay', { wait: 300, scroll: false });
        t.eq(await h.step(), 'review', `${frame}: nor does a step in the list`);
      }
      await h.press('#js-prev', { wait: 300 });
      t.eq(await h.step(), 'review', `${frame}: nor does Back`);
      await h.onStep('published', 'Published');
      await h.close();
    }
  },

  /* F8: a reload of The role, reached from Organization, still has Back and neither the link offer nor "For {organization}". */
  async reloadRole(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-reload'));
      const employer = `${unique('Reload')} Church`;
      await h.fill('#js-f-employer', employer);
      await h.next();
      await h.onStep('role');
      await h.fill('#js-f-title', 'Verger');
      await sleep(500);
      await h.s.reload();
      await h.s.until(() => document.getElementById('js-f-title')?.value === 'Verger', 'The role after a reload', 15000);
      t.eq([await h.shown('#js-prev'), await h.shown('#js-fill-open'), await h.shown('#js-role-for')], [true, false, false],
        `${frame}: after a reload The role has Back, no link offer and no "For ${employer}"`);
      await sleep(450);
      await h.press('#js-prev', { wait: 400 });
      await h.onStep('organization');
      t.eq(await h.value('#js-f-employer'), employer, `${frame}: and Back shows Organization as it was typed`);
      await h.close();
    }
  },

  /* F9: Cancel, or Escape, while a link is being read lets go of what it reads: the form stays as typed. */
  async importCancel(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-cancel'));
      const slow = () => ({
        match: (url, req) => /\/api\/v1\/jobs\/import$/.test(url) && req.method() === 'POST', once: true, delay: 1500,
        answer: { status: 200, contentType: 'application/json', body: JSON.stringify(IMPORTED) },
      });
      await h.fill('#js-f-employer', 'Typed By Hand');
      for (const way of ['Cancel', 'Escape']) {
        await h.press('#js-fill-open', { wait: 200 });
        await h.type('listing.example.org/job/director');
        h.s.rules.push(slow());
        await h.press('#js-import', { wait: 300 });
        await h.press('#js-fill-replace', { wait: 200 });
        t.eq(await h.text('#js-import'), 'Reading', `${frame}: the link is being read`);
        if (way === 'Cancel') await h.press('#js-fill-cancel', { wait: 200 });
        else await h.key('Escape');
        t.eq([await h.shown('#js-url'), await h.focused()], [false, '#js-fill-open'], `${frame}: ${way} while reading closes the link box, the keyboard on its offer`);
        await sleep(2000);
        await h.s.settle(200);
        t.eq([await h.step(), await h.value('#js-f-employer'), await h.shown('#js-fill-undo')], ['organization', 'Typed By Hand', false],
          `${frame}: and the page read after ${way} changes nothing`);
      }
      await h.close();
    }
  },

  /* F10: what is answered under one organization choice is there again when its radio is pressed again, the location too (E5 still holds). */
  async orgKept(t) {
    for (const frame of SIZES) {
      const who = await newcomer('press-orgkept');
      await publish(who, roleBody(`${unique('Trinity')} Church`, 'Organist', { place: { town: 'Vienna', state: 'VA' } }));
      const h = await atPost(frame, t, who);
      await h.press('#js-role-change-org', { wait: 400 });
      await h.onStep('organization');
      await h.press('#js-org-new', { wait: 300 });
      await h.fill('#js-f-employer', 'Hilltop Christian School');
      await h.fill('#js-f-about', 'A school on a hill.');
      await h.press('#js-org-0', { wait: 300 });
      await h.press('#js-org-details', { wait: 300 });
      await h.fill('#js-f-website', 'trinity.example.org');
      await h.press('#js-org-new', { wait: 300 });
      t.eq([await h.value('#js-f-employer'), await h.value('#js-f-about')], ['Hilltop Christian School', 'A school on a hill.'],
        `${frame}: "Another organization" pressed again has the name and About typed under it`);
      await h.next();
      await h.onStep('role');
      t.eq(await h.value('#js-f-location'), '', `${frame}: its role has an empty Location (E5)`);
      await sleep(450);
      await h.press('#js-prev', { wait: 400 });
      await h.onStep('organization');
      await h.press('#js-org-0', { wait: 300 });
      t.eq(await h.value('#js-f-website'), 'trinity.example.org', `${frame}: the first organization pressed again has the website typed under it, its details open`);
      await h.next();
      await h.onStep('role');
      t.eq(await h.value('#js-f-location'), 'Vienna, VA', `${frame}: and its role has its place again`);
      await h.close();
    }
  },

  /* F11, F12, F13: the known organization's one line shows its website as Review does, and "Edit details" is drawn as "Change" is and opens no list. */
  async orgLine(t) {
    for (const frame of SIZES) {
      const who = await newcomer('press-orgline');
      await publish(who, roleBody(`${unique('Trinity')} Church`, 'Organist', { organization: { name: `${unique('Trinity')} Church`, kind: 'church', website: 'https://www.trinity.example.org/' } }));
      const h = await atPost(frame, t, who);
      const look = (sel) => h.page.evaluate((one) => { const cs = getComputedStyle(document.querySelector(one)); return { color: cs.color, line: cs.textDecorationLine }; }, sel);
      const change = await look('#js-role-change-org');
      await h.press('#js-role-change-org', { wait: 400 });
      await h.onStep('organization');
      t.match(await h.text('.js-orgcard__meta'), /^Church, trinity\.example\.org$/, `${frame}: the organization's line reads "Church, trinity.example.org"`);
      t.eq(await look('#js-org-details'), change, `${frame}: "Edit details" is drawn as "Change" is (colour, underline)`);
      await h.press('#js-org-details', { wait: 300 });
      t.eq([await h.focused(), await expanded(h, '#js-f-kind')], ['#js-f-kind', 'false'], `${frame}: "Edit details" puts the keyboard in Kind of organization, its list closed`);
      t.eq(await h.s.inView('#js-f-website'), true, `${frame}: so Website is in view and uncovered`);
      await h.close();
    }
  },

  /* F16: a blank role another tab kept before the account had an organization begins again with the organization, not with no choice made. */
  async staleBlank(t) {
    const who = await newcomer('press-stale');
    const t1 = await atPost('desktop', t, who);
    const context = t1.page.browserContext();
    const t2 = await open('desktop', '/post', t, { context });
    await t2.page.waitForFunction(() => !!document.getElementById('js-f-employer'), { timeout: 15000 }).catch(() => {});
    await t2.s.settle(300);
    await t1.page.bringToFront();
    const employer = `${unique('Stale')} Church`;
    await toReview(t1, { employer });
    await sleep(450);
    await t1.press('#js-next', { wait: 600 });
    await t1.onStep('published', 'Published');
    await t2.page.bringToFront();
    await t2.s.settle(600);
    await t1.page.bringToFront();
    await t1.s.settle(400);
    await t1.press('#js-nav-post', { wait: 600, scroll: false });
    await t1.page.waitForFunction(() => !!document.querySelector('.js-step'), { timeout: 10000 });
    await t1.s.settle(300);
    const radios = await t1.page.evaluate(() => [...document.querySelectorAll('.js-radios [role="radio"]')].map((el) => el.getAttribute('aria-checked')));
    t.eq([await t1.step(), await t1.text('#js-role-for .js-lead'), radios], ['role', `For ${employer}`, []],
      'after the first role, "Post a role" starts at The role for the organization, whatever the other tab kept');
    await t2.close();
    await t1.close();
  },

  /* F17, F18: Location says it is searching while an answer is slow, and says the search failed when it did, not that nothing was found. */
  async lookupSays(t) {
    const places = (url) => /\/api\/v1\/jobs\/place-suggestions/.test(url);
    const line = (h) => h.page.evaluate(() => {
      const list = document.getElementById('js-f-location-list');
      return list && !list.hidden ? [...list.children].map((el) => el.innerText.trim()) : null;
    });
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-lookup'));
      await h.fill('#js-f-employer', `${unique('Lookup')} Church`);
      await h.next();
      await h.onStep('role');
      h.s.rules.push({ match: places, delay: 2000, once: true });
      await h.press('#js-f-location', { wait: 200 });
      await h.page.keyboard.type('lee', { delay: 10 });
      await sleep(1100);
      t.eq(await line(h), ['Searching'], `${frame}: a second into a slow search, Location says "Searching"`);
      await h.s.until(() => document.querySelectorAll('#js-f-location-list [role="option"]').length > 0, 'the rows of the slow search');
      for (const [status, said] of [[503, 'Address search is unavailable. Enter a town and state, such as Leesburg, VA, then choose Next.'], [500, 'Couldn’t reach Steeple. Check your connection and try again.'], [429, 'Too many attempts. Try again in a minute.']]) {
        h.s.expect(new RegExp(`status of ${status}`));
        h.s.rules.push({ match: places, once: true, answer: { status, contentType: 'application/problem+json', body: JSON.stringify({ status, code: status === 503 ? 'location_unavailable' : null }) } });
        await h.fill('#js-f-location', 'rich');
        await h.s.until('#js-f-location-list .js-combo__none', `the line for a ${status}`);
        t.eq(await line(h), [said], `${frame}: a search answered ${status} says so, not "Nothing found"`);
        await h.type('m');
        await h.s.until(() => document.querySelectorAll('#js-f-location-list [role="option"]').length > 0, 'rows once the search answers');
      }
      await h.close();
    }
  },

  /* §17.27 (4a): until a period is pressed, an amount the shown period refuses moves the pills to the one period it fits, on leaving the box. */
  async periodFollows(t) {
    const period = (h) => h.page.evaluate(() => document.querySelector('#js-pay-period [aria-checked="true"]')?.getAttribute('data-value') ?? null);
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-period'));
      await h.fill('#js-f-employer', `${unique('Period')} Church`);
      await h.next();
      await h.onStep('role');
      await h.fill('#js-f-title', 'Office Administrator');
      await h.press('#js-hours-partTime');
      await chooseRow(h, '#js-f-location', 'Leesburg, VA', 'Leesburg, VA');
      await h.next();
      await h.onStep('pay');
      t.eq(await period(h), 'hour', `${frame}: a part-time role starts on "Per hour"`);
      await h.press('#js-pay-min', { wait: 120 });
      await h.type('28,000');
      t.eq(await period(h), 'hour', `${frame}: nothing moves while the amount is being typed`);
      await h.press('#js-pay-max', { wait: 200 });
      t.eq([await period(h), await h.focused()], ['year', '#js-pay-max'], `${frame}: leaving "From" with 28,000 moves the pills to "Per year", the keyboard where it was pressed`);
      await h.type('32,000');
      await h.next();
      await h.onStep('description', 'Description, with $28,000 to $32,000 a year taken');
      await h.page.goBack();
      await h.onStep('pay');
      await h.press('#js-period-hour', { wait: 200 });
      await h.fill('#js-pay-min', '30,000');
      await h.press('#js-pay-max', { wait: 200 });
      t.eq(await period(h), 'hour', `${frame}: once "Per hour" is pressed, the pills stay where the person put them`);
      await h.next();
      t.eq(await h.text('#js-err-pay'), 'That reads “$30,000 to $32,000 an hour”. Check the pay period or the amount.', `${frame}: and the amount is refused in words`);
      await h.close();
    }
    const h = await atPost('desktop', t, await newcomer('press-period-year'));
    await toPay(h);
    t.eq(await period(h), 'year', 'desktop: a full-time role starts on "Per year"');
    await h.press('#js-pay-min', { wait: 120 });
    await h.type('25');
    await h.key('Tab');
    t.eq(await period(h), 'hour', 'desktop: 25 left by Tab moves the pills to "Per hour"');
    await h.fill('#js-pay-min', '600');
    await h.press('#js-period-month', { wait: 200 });
    t.eq(await period(h), 'month', 'desktop: leaving the box by a press on "Per month" chooses "Per month"');
    await h.close();
  },

  /* §17.27 (4b): a link read that never reaches Steeple says what Publish says. */
  async importOffline(t) {
    for (const frame of SIZES) {
      const h = await atPost(frame, t, await newcomer('press-offline'));
      h.s.expect(/\/api\/v1\/jobs\/import|ERR_FAILED|Failed to fetch/);
      h.s.rules.push({ match: (url, req) => /\/api\/v1\/jobs\/import$/.test(url) && req.method() === 'POST', once: true, abort: true });
      await h.press('#js-fill-open', { wait: 200 });
      await h.type('listing.example.org/job/director');
      await h.press('#js-import', { wait: 600 });
      await h.s.until('#js-url-error:not([hidden])', 'the read to fail');
      t.eq(await h.errors(), ['Couldn’t reach Steeple. Check your connection and try again.'], `${frame}: no connection says "Couldn’t reach Steeple. Check your connection and try again."`);
      t.eq(await h.focused(), '#js-url', `${frame}: with the keyboard in the link box`);
      await h.close();
    }
  },
  /* Q11 (design §17.28): rows a search has just drawn take no press for 400 ms, so a press aimed at what they landed over chooses nothing. */
  async locationLands(t) {
    const places = (url) => /\/api\/v1\/jobs\/place-suggestions/.test(url);
    const h = await atPost('desktop', t, await newcomer('press-lands'));
    await h.fill('#js-f-employer', `${unique('Lands')} Church`);
    await h.next();
    await h.onStep('role');
    h.s.rules.push({ match: places, delay: 1200 });
    await h.press('#js-f-location', { wait: 100 });
    await h.page.keyboard.type('Leesburg', { delay: 10 });
    await h.page.waitForFunction(() => document.querySelectorAll('#js-f-location-list [role="option"]').length > 0, { timeout: 10000, polling: 'mutation' });
    t.ok(await h.page.evaluate(() => {
      const list = document.getElementById('js-f-location-list').getBoundingClientRect();
      const next = document.getElementById('js-next').getBoundingClientRect();
      return list.bottom <= next.top && list.top >= 0;
    }), 'Location suggestions fit above the field and leave Next clear');
    await h.press('#js-f-location-list [role="option"]', { wait: 100, scroll: false });
    t.eq([await h.value('#js-f-location'), await expanded(h, '#js-f-location')], ['Leesburg', 'true'], 'Q11: a press on a row as it lands chooses nothing and the list stays');
    await sleep(450);
    const label = await h.page.evaluate(() => document.querySelector('#js-f-location-list [role="option"]').getAttribute('data-label'));
    await h.press('#js-f-location-list [role="option"]', { wait: 300 });
    t.eq(await h.value('#js-f-location'), label, 'Q11: pressed once it has stood, the row is chosen');
    h.s.rules.pop();
    await h.close();
  },

  /* Q12 (design §17.28): an address on the person's own network is refused in its own words; a link given as http is read as https. */
  async importLocal(t) {
    const h = await atPost('desktop', t, await newcomer('press-local'));
    const asked = [];
    h.s.expect(/status of 422/);
    h.s.rules.push({
      match: (url, req) => /\/api\/v1\/jobs\/import$/.test(url) && req.method() === 'POST',
      seen: (req) => { asked.push(JSON.parse(req.postData() ?? '{}').url); },
      answer: { status: 422, contentType: 'application/problem+json', body: JSON.stringify({ status: 422, detail: 'Couldn’t read that page.', code: 'import_unreadable' }) },
    });
    await h.press('#js-fill-open', { wait: 200 });
    await h.type('http://localhost:1/job');
    await h.press('#js-import', { wait: 400 });
    t.eq([await h.errors(), asked.length], [['Steeple can’t read that address. Fill in the form below.'], 0], 'Q12: http://localhost:1/job is refused as an address Steeple can’t read, without asking the API');
    for (const typed of ['ftp://example.org/job', 'not a link']) {
      await h.fill('#js-url', typed);
      await h.press('#js-import', { wait: 400 });
      t.eq(await h.errors(), ['That isn’t a web address. Copy the link from the role’s page.'], `Q12: "${typed}" is still no web address`);
    }
    await h.fill('#js-url', 'http://listing.example.org/job/director');
    await h.press('#js-import', { wait: 600 });
    await h.s.until('#js-url-error:not([hidden])', 'the read to be answered');
    t.eq(asked, ['https://listing.example.org/job/director'], 'a link given as http is read as https, the one scheme the import reads');
    await h.close();
  },

  /* Q4 (design §17.28): Tab and Shift+Tab out of a list box close its list, as they close the Where box's. */
  async listTab(t) {
    const h = await atPost('desktop', t, await newcomer('press-listtab'));
    await h.fill('#js-f-employer', `${unique('Tab')} Church`);
    await h.next();
    await h.onStep('role');
    for (const key of ['Tab', 'Shift+Tab']) {
      await h.press('#js-f-roleType', { wait: 200 });
      t.eq(await expanded(h, '#js-f-roleType'), 'true', `${key}: Kind of role is open`);
      if (key === 'Shift+Tab') await h.page.keyboard.down('Shift');
      await h.page.keyboard.press('Tab');
      if (key === 'Shift+Tab') await h.page.keyboard.up('Shift');
      await h.s.settle(200);
      t.eq([await expanded(h, '#js-f-roleType'), await h.page.evaluate(() => document.getElementById('js-f-roleType-list').hidden)], ['false', true], `Q4: ${key} closes Kind of role's list`);
    }
    await h.close();
  },
};

main('press-post-test', groups);
