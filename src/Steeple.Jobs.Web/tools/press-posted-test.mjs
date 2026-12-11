#!/usr/bin/env node
/*
 * Roles posted, pressed as a person presses (design §17.22, §17.24): what the
 * employer's side does after a role is published, with the hands-on tester's
 * faults E4, E7, E13 to E16 and E19 and the small things about it. Read
 * tools/HARNESS.md first.
 *
 *   node tools/press-posted-test.mjs                  every group
 *   node tools/press-posted-test.mjs --group address  one group
 *   node tools/press-posted-test.mjs --list           the group names
 *
 * Input is real only: a pointer pressed where the control is drawn, a finger
 * tapped at 390×844, keys, the browser's own Back and Forward, a second tab
 * brought to the front. Nothing is clicked, typed or valued by a script in the
 * page. Applicants are other people, applying over the API.
 */

import {
  API, api, applyOverApi, clientAddress, docxBytes, main, open as openPage, pdfBytes, person, publish, roleBody, sleep, unique,
} from './suite.mjs';

// The dev server reloads every open page whenever another session saves a file, which would empty a form mid-test.
const VITE_CLIENT_STUB = 'export const createHotContext = () => ({ accept() {}, dispose() {}, prune() {}, invalidate() {}, on() {}, off() {}, send() {}, data: {} });'
  + 'export const updateStyle = (id, css) => { const el = document.createElement("style"); el.textContent = css; document.head.append(el); };'
  + 'export const removeStyle = () => {}; export const injectQuery = (url) => url;';
const quiet = { match: (url) => url.endsWith('/@vite/client'), answer: { status: 200, contentType: 'text/javascript', body: VITE_CLIENT_STUB } };

async function open(frame, address, t, options = {}) {
  const s = await openPage(frame, null, t, options);
  s.rules.push(quiet);
  if (address != null) await s.goto(address, options);
  return s;
}

const pathOf = (s) => s.page.evaluate(() => window.location.pathname);

/* Press a box and type, as a person does into an empty one. */
async function typeIn(s, sel, text) {
  await s.press(sel, { wait: 60 });
  await s.page.keyboard.type(text, { delay: 0 });
  await s.settle(60);
}

/* The dev sign-in form, filled by keys. The header's "Sign in" opens it where the screen has none. */
async function signIn(s, who) {
  if (!await s.exists('#js-devsign-email')) await s.press('.js-acct__signin', { wait: 200 });
  await s.until('#js-devsign-email', 'the sign-in form');
  await typeIn(s, '#js-devsign-email', who.email);
  await typeIn(s, '#js-devsign-name', who.name);
  await s.press('#js-devsign-go', { wait: 300 });
  await s.until(() => document.getElementById('js').dataset.account === 'in', 'the page to say signed in');
  await s.settle(300);
}

/* The browser's own Back and Forward, not the page's history calls. */
async function browserBack(s) {
  await s.page.goBack({ timeout: 5000 }).catch(() => {});
  await s.settle(300);
}
async function browserForward(s) {
  await s.page.goForward({ timeout: 5000 }).catch(() => {});
  await s.settle(300);
}

/* Another tab brought to the front and this one brought back: the page is hidden, then shown. */
async function otherTab(s) {
  const other = await s.page.browserContext().newPage();
  await other.bringToFront();
  await sleep(400);
  await s.page.bringToFront();
  await other.close();
  await s.settle(300);
}

/* An employer with a role, and each of `names` applying to it over the API, oldest first. */
async function roleWith(names, { title = 'Choir Director', email = () => `${unique('app')}@example.org`, word = [] } = {}) {
  const owner = { email: `${unique('posted')}@example.org`, name: 'Suite Employer' };
  const held = await person(owner.email, owner.name);
  const role = await publish(held, roleBody(`Suite Posted ${unique('p')}`, title));
  const sent = {};
  for (const name of names) {
    const who = await person(email(name), name);
    const docx = word.includes(name);
    sent[name] = { who, id: (await applyOverApi(who, role.slug, docx ? docxBytes() : pdfBytes(), docx ? 'cv.docx' : 'cv.pdf')).id };
    if (names.length > 1) await sleep(1100);
  }
  return { owner, held, role, sent };
}

/* Where the keyboard is, said by the dialog or panel holding it: `inside` when within `scope` (a frame in it counts). */
const focusIn = (s, scope) => s.page.evaluate((sel) => {
  const el = document.activeElement;
  if (!el || el === document.body) return 'body';
  if (el.closest(sel)) return 'inside';
  return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}.${String(el.className).split(/\s+/)[0]} "${(el.innerText || '').trim().slice(0, 24)}"`;
}, scope);

/* Tab (or Shift+Tab) `n` times; where the keyboard went each time that was not inside `scope`. */
async function walkKeys(s, scope, n, back) {
  const out = [];
  const seen = new Set();
  for (let i = 0; i < n; i += 1) {
    if (back) await s.page.keyboard.down('Shift');
    await s.page.keyboard.press('Tab');
    if (back) await s.page.keyboard.up('Shift');
    await s.settle(40);
    const at = await focusIn(s, scope);
    if (at !== 'inside') out.push(`${i + 1}: ${at}`);
    seen.add(await s.page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName));
  }
  return { out, seen: [...seen] };
}

const GROUPS = {};

/* E4: an application opened straight from "Roles you posted" on desktop has its own address, and a reload shows it. */
GROUPS.address = async (t) => {
  const { owner, role, sent } = await roleWith(['Ann Applicant', 'Ben Applicant']);
  const ann = sent['Ann Applicant'].id;
  const s = await open('desktop', '/posted', t);
  try {
    await signIn(s, owner);
    await s.until('.js-arow', 'the newest role’s applications beside the list');
    t.eq(await pathOf(s), '/posted', 'desktop: Roles you posted opens at /posted with the newest role’s applications beside the list');
    await s.press(`#js-arow-${ann}`, { wait: 400 });
    await s.until(`#js-app-name-${ann}`, 'the application');
    t.eq(await pathOf(s), `/posted/${role.id}/applications/${ann}`, 'E4: an application opened from its row at once has its own address');
    await s.save('E4-application-address');
    await s.reload();
    await s.until(`#js-app-name-${ann}`, 'the application after a reload');
    t.eq([await pathOf(s), await s.text('.js-app__name')], [`/posted/${role.id}/applications/${ann}`, 'Ann Applicant'], 'E4: a reload shows the same application');
    await browserBack(s);
    await s.until('.js-arow', 'the list after Back');
    t.eq([await pathOf(s), await s.exists('.js-app__name')], ['/posted', false], 'the browser’s Back returns to the list');
    await browserForward(s);
    await s.until(`#js-app-name-${ann}`, 'the application after Forward');
    t.eq(await pathOf(s), `/posted/${role.id}/applications/${ann}`, 'and Forward to the application');
    await s.press('#js-app-back', { wait: 400 });
    await s.until('.js-arow', 'the list from the back link');
    t.eq((await pathOf(s)).startsWith('/posted'), true, 'the page’s back link returns to the list');
    t.eq(await s.exists('.js-app__name'), false, 'with no application open');
  } finally { await s.close(); }
};

/* E7: "Your account is deleted" stays until its own button is pressed: not lost to a second tap, not closed by a press outside. */
GROUPS.deleted = async (t) => {
  for (const [frame, gap] of [['phone', 80], ['phone', 350], ['desktop', 120]]) {
    const f = `${frame} ${gap} ms`;
    const who = { email: `${unique('gone')}@example.org`, name: 'Suite Leaver' };
    await person(who.email, who.name);
    const s = await open(frame, '/', t);
    try {
      await signIn(s, who);
      await s.press('.js-acct__btn', { wait: 200 });
      await s.press('#js-acct-delete', { wait: 300 });
      await s.until('#js-delete-confirm', 'the question');
      const at = await s.point('#js-delete-confirm');
      const deletes = [];
      s.page.on('request', (req) => { if (req.method() === 'DELETE' && /\/api\/v1\/me$/.test(req.url())) deletes.push(req.url()); });
      const press = () => (s.phone ? s.page.touchscreen.tap(at.x, at.y) : s.page.mouse.click(at.x, at.y));
      await press();
      await sleep(gap);
      await press();
      await s.until('#js-delete-done', 'the notice');
      await sleep(1200);
      await s.settle(200);
      t.eq([await s.text('#js-dialog-title'), deletes.length], ['Your account is deleted', 1], `${f}: a double press deletes once and the notice stays`);
      await s.save(`E7-deleted-${frame}-${gap}`);
      const outside = s.phone ? { x: 20, y: 820 } : { x: 60, y: 860 };
      t.eq(await s.page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.className, outside), 'js-scrim', `${f}: the point pressed is outside the notice`);
      if (s.phone) await s.page.touchscreen.tap(outside.x, outside.y); else await s.page.mouse.click(outside.x, outside.y);
      await s.settle(300);
      t.eq(await s.exists('#js-delete-done'), true, `${f}: a press outside leaves the notice`);
      if (frame === 'desktop') {
        await s.key('Escape', 300);
        t.eq(await s.exists('#js-delete-done'), true, `${f}: Escape leaves it too`);
      }
      t.eq(await s.focused(), '#js-delete-done', `${f}: the keyboard is on its button`);
      await s.press('#js-delete-done', { wait: 400 });
      t.eq([await s.exists('#js-dialog'), await s.page.evaluate(() => document.getElementById('js').dataset.screen)], [false, 'browse'],
        `${f}: its own button closes it, on the board`);
    } finally { await s.close(); }
  }
};

/* E13: a role's pane says nothing about how many applications it has until it has read them. */
GROUPS.count = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const { owner, role } = await roleWith([]);
    const s = await open(frame, '/', t);
    try {
      await signIn(s, owner);
      for (const name of ['Ann Later', 'Ben Later']) {
        const who = await person(`${unique('late')}@example.org`, name);
        await applyOverApi(who, role.slug, pdfBytes(), 'cv.pdf');
      }
      s.rules.push({ match: (url, req) => req.method() === 'GET' && url.endsWith(`/me/jobs/${role.id}/applications`), delay: 2500 });
      await s.press('.js-acct__btn', { wait: 200 });
      await s.press('#js-acct-posted', { wait: 100 });
      if (s.phone) {
        await s.until('#js-posted-role-0', 'the roles');
        await s.press('#js-posted-role-0', { wait: 100 });
      }
      const said = new Set();
      for (let i = 0; i < 20; i += 1) {
        const now = await s.page.evaluate(() => [document.getElementById('js-posted-status')?.innerText ?? null, !!document.querySelector('.js-arow')]);
        if (now[1]) break;
        if (now[0] != null) said.add(now[0]);
        await sleep(100);
      }
      t.eq([...said], ['Live on Steeple.'], `${frame}: while the applications are read the pane says nothing of how many there are`);
      await s.until('.js-arow', 'the applications');
      t.eq(await s.text('#js-posted-status'), 'Live on Steeple. 2 applications, newest first.', `${frame}: then their count`);
    } finally { await s.close(); }
  }
};

/* E14: Roles you posted, a role's applications and the list beside Published read again each time they are shown and each time the tab is. */
GROUPS.fresh = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const { owner, role, sent } = await roleWith(['Ann Stays', 'Ben Leaves', 'Cara Changes']);
    const s = await open(frame, `/posted/${role.id}`, t);
    const rows = () => s.page.evaluate(() => [...document.querySelectorAll('.js-arow')].map((row) => [
      row.querySelector('.js-arow__name').childNodes[0].textContent, [...row.querySelectorAll('.js-arow__tag')].map((tag) => tag.innerText)]));
    const leftRow = () => s.page.evaluate((id) => document.querySelector(`#js-posted-list .js-row[data-id="${id}"] .js-row__pay`)?.innerText ?? null, role.id);
    try {
      await signIn(s, owner);
      await s.until('.js-arow', 'the applications');
      t.eq((await rows()).length, 3, `${f}: three applications`);
      await s.press(`#js-arow-${sent['Ann Stays'].id}`, { wait: 400 });
      await s.until(`#js-app-name-${sent['Ann Stays'].id}`, 'an application');
      const gone = await api('DELETE', `/me/job-applications/${sent['Ben Leaves'].id}`, { token: sent['Ben Leaves'].who.token });
      const form = new FormData();
      form.append('note', 'Changed by the suite.');
      form.append('replyEmail', sent['Cara Changes'].who.email);
      const changed = await fetch(`${API}/api/v1/me/job-applications/${sent['Cara Changes'].id}`, {
        method: 'PUT', body: form, headers: { authorization: `Bearer ${sent['Cara Changes'].who.token}`, 'x-forwarded-for': clientAddress() },
      });
      t.eq([gone.status, changed.status], [204, 200], `${f}: an applicant withdrew and another changed theirs`);
      await sleep(3200);
      await s.press('#js-app-back', { wait: 400 });
      await s.until(() => document.querySelectorAll('.js-arow').length === 2, 'the list read again', 6000);
      const now = await rows();
      t.eq([now.map(([name]) => name), now.find(([name]) => name === 'Cara Changes')?.[1].some((tag) => /^Updated /.test(tag))],
        [['Cara Changes', 'Ann Stays'], true], `${f}: back on the list it is read again: the withdrawn one gone, the changed one "Updated"`);
      if (!s.phone) t.eq(await leftRow(), 'Live, 2 applications', `${f}: and the role’s row beside it counts two`);

      const dee = await person(`${unique('late')}@example.org`, 'Dee Arrives');
      await applyOverApi(dee, role.slug, pdfBytes(), 'cv.pdf');
      await sleep(3200);
      await otherTab(s);
      await s.until(() => document.querySelectorAll('.js-arow').length === 3, 'the list read when the tab is shown again', 6000);
      t.eq((await rows())[0][0], 'Dee Arrives', `${f}: a tab shown again reads the list again, the new application first`);
      if (!s.phone) t.eq(await leftRow(), 'Live, 3 applications', `${f}: and the row beside it counts three`);

      await s.press('.js-acct__btn', { wait: 200 });
      await s.press('#js-acct-posted', { wait: 300 });
      const eve = await person(`${unique('late')}@example.org`, 'Eve Arrives');
      await applyOverApi(eve, role.slug, pdfBytes(), 'cv.pdf');
      await sleep(3200);
      await s.press('.js-wordmark', { wait: 300 });
      await s.press('.js-acct__btn', { wait: 200 });
      await s.press('#js-acct-posted', { wait: 300 });
      await s.until(`#js-posted-list .js-row[data-id="${role.id}"]`, 'the roles');
      await s.until(() => /4 applications/.test(document.getElementById('js-posted-list')?.innerText ?? ''), 'Roles you posted read again', 6000);
      t.match(await s.text('#js-posted-list'), /Live, 4 applications/, `${f}: Roles you posted shown again counts the newest application`);
    } finally { await s.close(); }
  }

  // Beside Published (desktop): the roles listed there are read again when the tab is shown again.
  const owner = { email: `${unique('pub')}@example.org`, name: 'Suite Publisher' };
  const held = await person(owner.email, owner.name);
  const made = await publish(held, roleBody(`Suite Published ${unique('p')}`, 'Organist'));
  const s = await open('desktop', '/', t);
  try {
    await signIn(s, owner);
    // Published as its own history entry holds it (the role it shows), reached here without writing a role in the form.
    await s.page.evaluate((role) => window.history.pushState({ n: 1, post: 'published', made: role }, '', '/post'), made);
    await s.reload();
    await s.until('.js-published', 'Published');
    const left = () => s.page.evaluate((id) => document.querySelector(`#js-posted-list .js-row[data-id="${id}"] .js-row__pay`)?.innerText ?? null, made.id);
    t.eq(await left(), 'Live, no applications yet', 'Published: the role beside it has none');
    for (const name of ['Ann Early', 'Ben Early']) await applyOverApi(await person(`${unique('pa')}@example.org`, name), made.slug, pdfBytes(), 'cv.pdf');
    await sleep(3200);
    await otherTab(s);
    await s.page.waitForFunction((id) => /2 applications/.test(document.querySelector(`#js-posted-list .js-row[data-id="${id}"]`)?.innerText ?? ''),
      { timeout: 6000 }, made.id).catch(() => {});
    t.eq(await left(), 'Live, 2 applications', 'Published: a tab shown again reads the list beside it again');
  } finally { await s.close(); }
};

/* E15: the résumé viewer holds the keyboard until it is closed; Escape gives it back to the résumé's button. */
GROUPS.viewer = async (t) => {
  const { owner, role, sent } = await roleWith(['Ann Viewer']);
  const id = sent['Ann Viewer'].id;
  const s = await open('desktop', `/posted/${role.id}/applications/${id}`, t);
  try {
    await signIn(s, owner);
    await s.until(`#js-resume-${id}`, 'the résumé button');
    await s.press(`#js-resume-${id}`, { wait: 400 });
    await s.until('#js-viewer-save', 'the résumé in the viewer');
    t.eq(await s.focused(), '#js-viewer-close', 'E15: the viewer opens with the keyboard on Close');
    const forward = await walkKeys(s, '#js-viewer', 9, false);
    t.eq(forward.out, [], 'E15: Tab stays in the viewer');
    t.ok(forward.seen.includes('js-viewer-save') && forward.seen.includes('js-viewer-close'), 'E15: and goes round its controls', forward.seen);
    await s.press('#js-viewer-close', { wait: 200 });
    await s.press(`#js-resume-${id}`, { wait: 400 });
    await s.until('#js-viewer-save', 'the viewer again');
    const backward = await walkKeys(s, '#js-viewer', 9, true);
    t.eq(backward.out, [], 'E15: Shift+Tab stays in the viewer');
    t.eq(await s.page.evaluate(() => ['js-top', 'js-main'].map((part) => document.getElementById(part)?.inert ?? null)
      .concat(document.querySelector('.js-skip')?.inert ?? null)), [true, true, true], 'E15: nothing behind it takes a press or the keyboard');
    await s.save('E15-viewer');
    await s.key('Escape', 300);
    t.eq([await s.exists('#js-viewer'), await s.focused()], [false, `#js-resume-${id}`], 'Escape closes it, the keyboard back on the résumé');
    await s.press(`#js-resume-${id}`, { wait: 400 });
    await s.until('#js-viewer-save', 'the viewer once more');
    const row = await s.rect('#js-posted-list .js-row');
    await s.page.mouse.click(row.x + row.w / 2, row.y + row.h / 2);
    await s.settle(300);
    t.eq([await s.exists('#js-viewer'), await s.focused(), await pathOf(s)], [false, `#js-resume-${id}`, `/posted/${role.id}/applications/${id}`],
      'a press beside it puts it away and nothing else, the keyboard back on the résumé');
    t.eq(await s.page.evaluate(() => document.getElementById('js-main').inert), false, 'and the page takes the keyboard again');
  } finally { await s.close(); }
};

/* E16: every dialog and panel over the page holds the keyboard until it is closed. */
GROUPS.dialogs = async (t) => {
  const who = { email: `${unique('keys')}@example.org`, name: 'Suite Keys' };
  await person(who.email, who.name);

  const signedOut = await open('desktop', '/', t);
  try {
    await signedOut.press('.js-acct__signin', { wait: 300 });
    await signedOut.until('#js-signpop', 'the sign-in panel');
    for (const back of [false, true]) {
      const walk = await walkKeys(signedOut, '#js-signpop', 14, back);
      t.eq(walk.out, [], `E16: the sign-in panel holds ${back ? 'Shift+Tab' : 'Tab'}`);
    }
    await signedOut.key('Escape', 300);
    t.eq(await signedOut.exists('#js-signpop'), false, 'Escape closes the sign-in panel');

    await signedOut.press('#js-filters-open', { wait: 300 });
    await signedOut.until('#js-filters', 'Filters');
    for (const back of [false, true]) {
      const walk = await walkKeys(signedOut, '#js-filters', 40, back);
      t.eq(walk.out, [], `E16: Filters holds ${back ? 'Shift+Tab' : 'Tab'}`);
    }
    await signedOut.key('Escape', 300);
  } finally { await signedOut.close(); }

  const s = await open('desktop', '/', t);
  try {
    await signIn(s, who);
    await s.press('.js-acct__btn', { wait: 200 });
    await s.press('#js-acct-delete', { wait: 300 });
    await s.until('#js-dialog', 'the delete question');
    t.eq(await s.focused(), '#js-delete-cancel', 'the question opens on "Keep account"');
    for (const back of [false, true]) {
      const walk = await walkKeys(s, '#js-dialog', 6, back);
      t.eq(walk.out, [], `E16: "Delete your account?" holds ${back ? 'Shift+Tab' : 'Tab'}`);
      t.eq(walk.seen.sort(), ['js-delete-cancel', 'js-delete-confirm'], `E16: ${back ? 'Shift+Tab' : 'Tab'} goes between its two buttons`);
    }
    await s.save('E16-delete-question');
    await s.key('Escape', 300);
    t.eq([await s.exists('#js-dialog'), await s.focused()], [false, '#js-nav-account'], 'Escape keeps the account, the keyboard on the account button');
    await s.press('.js-acct__btn', { wait: 200 });
    await s.press('#js-acct-delete', { wait: 300 });
    await s.press('#js-delete-confirm', { wait: 300 });
    await s.until('#js-delete-done', 'the notice');
    const walk = await walkKeys(s, '#js-dialog', 4, false);
    t.eq(walk.out, [], 'E16: "Your account is deleted" holds Tab');
    await s.press('#js-delete-done', { wait: 300 });
  } finally { await s.close(); }
};

/* E19: "Discard changes" asks first, and a role left with changes unsaved says "Continue editing" until they are saved or discarded. */
GROUPS.discard = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const { owner, held, role } = await roleWith([], { title: 'Verger' });
    const s = await open(frame, `/posted/${role.id}`, t);
    const titleHeld = async () => (await api('GET', '/me/jobs', { token: held.token })).body.items.find((one) => one.id === role.id).title;
    try {
      await signIn(s, owner);
      await s.until('#js-posted-edit', 'the role');
      t.eq(await s.text('#js-posted-edit'), 'Edit the role', `${f}: the role offers "Edit the role"`);
      await s.press('#js-posted-edit', { wait: 400 });
      await s.until('#js-review-role', 'Review of the role being edited');

      await s.press('#js-edit-discard', { wait: 300 });
      t.eq(await s.exists('#js-posted-edit'), true, `${f}: with nothing changed, "Discard changes" leaves at once`);
      await s.press('#js-posted-edit', { wait: 400 });
      await s.until('#js-review-role', 'Review again');

      await s.press('#js-review-role', { wait: 300 });
      await s.until('#js-f-title', 'the title box');
      await s.press('#js-f-title', { wait: 60 });
      await s.key('End', 60);
      await s.page.keyboard.type(' and Sexton', { delay: 0 });
      await s.settle(200);
      await s.press('#js-edit-discard', { wait: 300 });
      t.eq([await s.text('#js-edit-discard-ask'), await s.text('#js-edit-discard-yes'), await s.text('#js-edit-discard-no')],
        ['Discard your changes?', 'Discard changes', 'Keep editing'], `${f}: with a change, "Discard changes" asks first`);
      t.eq(await s.focused(), '#js-edit-discard-no', `${f}: the keyboard on "Keep editing"`);
      await s.save('E19-discard-question');
      await s.press('#js-edit-discard-no', { wait: 300 });
      t.eq([await s.exists('#js-edit-discard-ask'), await s.value('#js-f-title'), await s.focused()], [false, 'Verger and Sexton', '#js-edit-discard'],
        `${f}: "Keep editing" keeps the change, the keyboard back on "Discard changes"`);
      await s.press('#js-edit-discard', { wait: 300 });
      await s.key('Escape', 300);
      t.eq([await s.exists('#js-edit-discard-ask'), await s.value('#js-f-title')], [false, 'Verger and Sexton'], `${f}: Escape keeps editing too`);

      // Left by the wordmark, the role says its changes wait.
      await s.press('.js-wordmark', { wait: 400 });
      await s.press('.js-acct__btn', { wait: 200 });
      await s.press('#js-acct-posted', { wait: 300 });
      if (s.phone) {
        await s.until(`#js-posted-list .js-row[data-id="${role.id}"]`, 'the roles');
        await s.press(`#js-posted-list .js-row[data-id="${role.id}"]`, { wait: 300 });
      }
      await s.until('#js-posted-edit', 'the role again');
      t.eq(await s.text('#js-posted-edit'), 'Continue editing', `${f}: a role with changes unsaved says "Continue editing"`);
      await s.save('E19-continue-editing');
      await s.reload();
      await s.until('#js-posted-edit', 'the role after a reload');
      t.eq(await s.text('#js-posted-edit'), 'Continue editing', `${f}: after a reload too`);
      await s.press('#js-posted-edit', { wait: 400 });
      await s.until('#js-edit-discard', 'the edit');
      t.match(await s.text('#js-sheet'), /Verger and Sexton/, `${f}: "Continue editing" brings the change back`);
      await s.press('#js-edit-discard', { wait: 300 });
      await s.press('#js-edit-discard-yes', { wait: 400 });
      await s.until('#js-posted-edit', 'the role after discarding');
      t.eq([await s.text('#js-posted-edit'), await titleHeld(), (await pathOf(s)).startsWith(`/posted/${role.id}`)], ['Edit the role', 'Verger', true],
        `${f}: "Discard" throws the change away and returns to the role, which says "Edit the role" again`);
      await s.press('#js-posted-edit', { wait: 400 });
      await s.until('#js-review-role', 'Review once more');
      t.eq(await s.text('#js-sheet .js-role__title'), 'Verger', `${f}: and the edit starts from the role as saved`);
    } finally { await s.close(); }
  }
};

/* Small things: after "Close the role" the keyboard is on "Reopen the role", by a single press or a double one. */
GROUPS.reopen = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const { owner, role } = await roleWith([]);
    const s = await open(frame, `/posted/${role.id}`, t);
    try {
      await signIn(s, owner);
      await s.until('#js-posted-shut', 'Close the role');
      const at = await s.point('#js-posted-shut');
      const shuts = [];
      const reopens = [];
      s.page.on('request', (req) => {
        if (req.method() === 'POST' && /\/close$/.test(req.url())) shuts.push(req.url());
        if (req.method() === 'POST' && /\/reopen$/.test(req.url())) reopens.push(req.url());
      });
      if (s.phone) {
        await s.page.touchscreen.tap(at.x, at.y);
        await sleep(90);
        await s.page.touchscreen.tap(at.x, at.y);
      } else await s.page.mouse.click(at.x, at.y, { clickCount: 1 }).then(() => sleep(90)).then(() => s.page.mouse.click(at.x, at.y, { clickCount: 2 }));
      await s.until('#js-posted-reopen', 'Reopen the role');
      await sleep(600);
      await s.settle(200);
      t.eq([shuts.length, reopens.length, await s.focused()], [1, 0, '#js-posted-reopen'],
        `${frame}: a double press closes once and does not reopen, the keyboard on "Reopen the role"`);
      await s.key('Enter', 600);
      await s.until('#js-posted-shut', 'Close the role again');
      t.eq((await api('GET', `/jobs/${role.slug}`)).status, 200, `${frame}: Enter on it reopens the role`);
    } finally { await s.close(); }
  }
};

/* Small things: an applicant's email address that wraps keeps "Copy" at its last line's edge, on a phone. */
GROUPS.copy = async (t) => {
  for (const frame of ['phone', 'desktop']) {
    const long = `alexandria-josephine.worthington-featherstonehaugh.${unique('w')}@example.org`;
    const { owner, role, sent } = await roleWith(['Alexandria Long'], { email: () => long });
    const id = sent['Alexandria Long'].id;
    const s = await open(frame, `/posted/${role.id}/applications/${id}`, t);
    try {
      await signIn(s, owner);
      await s.until(`#js-copy-${id}`, 'Copy');
      const box = await s.page.evaluate((one) => {
        const text = document.createRange();
        text.selectNodeContents(document.querySelector('.js-app__address .js-addr'));
        const lines = [...text.getClientRects()].filter((r) => r.width > 0);
        const last = lines[lines.length - 1];
        const copy = document.getElementById(`js-copy-${one}`);
        const words = document.createRange();
        words.selectNodeContents(copy);
        const c = words.getBoundingClientRect();
        const article = document.querySelector('.js-app').getBoundingClientRect();
        return {
          lines: lines.length, lastTop: Math.round(last.top), lastBottom: Math.round(last.bottom), lastRight: Math.round(last.right),
          copyTop: Math.round(c.top), copyBottom: Math.round(c.bottom), copyLeft: Math.round(c.left), copyRight: Math.round(c.right), right: Math.round(article.right),
        };
      }, id);
      if (frame === 'phone') t.ok(box.lines > 1, 'phone: the long address wraps', box);
      t.ok(box.copyLeft >= box.lastRight - 1 && box.copyTop < box.lastBottom && box.copyBottom > box.lastTop, `${frame}: "Copy" is on the address’s last line, after it`, box);
      t.ok(box.copyRight <= box.right + 1, `${frame}: and inside the column`, box);
      await s.save('copy-edge');
    } finally { await s.close(); }
  }
};

/* Small things: "Next application" and "Previous application" make history entries, so the browser's Back returns to the one before. */
GROUPS.steps = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const { owner, role, sent } = await roleWith(['Ann Oldest', 'Ben Middle', 'Cara Newest']);
    const id = (name) => sent[name].id;
    const at = (s) => s.text('.js-appstep__at');
    const s = await open(frame, `/?goto=/posted/${role.id}/applications/${id('Cara Newest')}`, t);
    try {
      await signIn(s, owner);
      await s.until(`#js-app-name-${id('Cara Newest')}`, 'the emailed application');
      await s.press('#js-app-next', { wait: 400 });
      await s.until(`#js-app-name-${id('Ben Middle')}`, 'the next');
      t.eq([await at(s), await s.focused()], ['2 of 3', '#js-app-next'], `${f}: "Next application" steps on, the keyboard still on it`);
      await browserBack(s);
      await s.until(`#js-app-name-${id('Cara Newest')}`, 'Back to the emailed one');
      t.eq([await at(s), await pathOf(s)], ['1 of 3', `/posted/${role.id}/applications/${id('Cara Newest')}`],
        `${f}: from an emailed link, Back after "Next application" returns to the application before`);
      await browserForward(s);
      await s.until(`#js-app-name-${id('Ben Middle')}`, 'Forward');
      t.eq(await at(s), '2 of 3', `${f}: and Forward to the next again`);
      await s.press('#js-app-back', { wait: 400 });
      await s.until('.js-arow', 'the list');
      t.eq(await pathOf(s), `/posted/${role.id}`, `${f}: the back link goes to the role’s list`);

      await s.press(`#js-arow-${id('Cara Newest')}`, { wait: 400 });
      await s.until(`#js-app-name-${id('Cara Newest')}`, 'the newest');
      await s.press('#js-app-next', { wait: 400 });
      await s.press('#js-app-next', { wait: 400 });
      await s.until(`#js-app-name-${id('Ann Oldest')}`, 'the oldest');
      await s.press('#js-app-prev', { wait: 400 });
      await s.until(`#js-app-name-${id('Ben Middle')}`, 'Previous');
      t.eq([await at(s), await s.focused()], ['2 of 3', '#js-app-prev'], `${f}: "Previous application" steps back, the keyboard still on it`);
      await browserBack(s);
      await s.until(`#js-app-name-${id('Ann Oldest')}`, 'Back');
      t.eq(await at(s), '3 of 3', `${f}: Back undoes "Previous application"`);
      await browserBack(s);
      await browserBack(s);
      await s.until(`#js-app-name-${id('Cara Newest')}`, 'Back twice');
      t.eq(await at(s), '1 of 3', `${f}: and each "Next application" in turn`);
      await s.press('#js-app-next', { wait: 400 });
      await s.press('#js-app-back', { wait: 400 });
      await s.until('.js-arow', 'the list in one press');
      t.eq([await pathOf(s), await s.exists('.js-app__name')], [`/posted/${role.id}`, false], `${f}: the back link from a stepped-to application goes to the list in one press`);
    } finally { await s.close(); }
  }
};

/* Found on the hands-on pass: "See the role" from Roles you posted names its way back as where it goes. */
GROUPS.see = async (t) => {
  for (const frame of ['phone', 'desktop']) {
    const { owner, role } = await roleWith([]);
    const s = await open(frame, `/posted/${role.id}`, t);
    try {
      await signIn(s, owner);
      await s.until('#js-posted-see', 'See the role');
      await s.press('#js-posted-see', { wait: 500 });
      await s.until('#js-back', 'the role');
      t.eq(await s.text('#js-back'), s.phone ? 'Roles you posted' : 'Close', `${frame}: the role's way back is named for Roles you posted`);
      await s.press('#js-back', { wait: 500 });
      await s.until('#js-posted-edit', 'Roles you posted again');
      t.eq(await pathOf(s), `/posted/${role.id}`, `${frame}: and goes there`);
    } finally { await s.close(); }
  }
};

/* F14 (§17.27): leaving an edit by "Save changes" or by "Discard changes" puts the keyboard on the role's title, not on nothing. */
GROUPS.editFocus = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const { owner, role } = await roleWith([], { title: 'Verger' });
    const s = await open(frame, `/posted/${role.id}`, t);
    try {
      await signIn(s, owner);
      await s.until('#js-posted-edit', 'the role');
      await s.press('#js-posted-edit', { wait: 400 });
      await s.until('#js-review-role', 'Review of the role being edited');
      await s.press('#js-review-role', { wait: 300 });
      await s.until('#js-f-title', 'the title box');
      await s.press('#js-f-title', { wait: 60 });
      await s.key('End', 60);
      await s.page.keyboard.type(' and Sexton', { delay: 0 });
      await s.settle(450);
      await s.press('#js-next', { wait: 400 });
      await s.until('#js-posted-said', '"Your changes are saved."');
      t.eq([await s.text('#js-posted-said'), await s.text('#js-posted-title'), await s.focused()], ['Your changes are saved.', 'Verger and Sexton', '#js-posted-title'],
        `${frame}: after "Save changes" the keyboard is on the role's title`);
      await s.press('#js-posted-edit', { wait: 400 });
      await s.until('#js-edit-discard', 'the edit again');
      await s.press('#js-edit-discard', { wait: 400 });
      await s.until('#js-posted-edit', 'the role after "Discard changes"');
      t.eq(await s.focused(), '#js-posted-title', `${frame}: after "Discard changes" too`);
    } finally { await s.close(); }
  }
};

/* F19: a résumé that cannot be opened is said once, by the viewer; closed, the application says nothing and the button tries again. */
GROUPS.resumeFails = async (t) => {
  const { owner, role, sent } = await roleWith(['Ann Viewer']);
  const id = sent['Ann Viewer'].id;
  const s = await open('desktop', `/posted/${role.id}/applications/${id}`, t);
  const said = () => s.page.evaluate(() => [...document.querySelectorAll('#js [role="alert"]')]
    .filter((el) => !el.hidden && el.getBoundingClientRect().height > 0 && el.innerText.trim()).map((el) => el.innerText.trim()));
  try {
    await signIn(s, owner);
    await s.until(`#js-resume-${id}`, 'the résumé button');
    s.expect(/status of 500/);
    s.rules.push({
      match: (url, req) => req.method() === 'GET' && url.endsWith(`/me/job-applications/${id}/resume`), once: true,
      answer: { status: 500, contentType: 'application/problem+json', body: JSON.stringify({ status: 500 }) },
    });
    await s.press(`#js-resume-${id}`, { wait: 400 });
    await s.until('#js-viewer [role="alert"]', 'the viewer saying it could not open the file');
    t.eq(await said(), ['Couldn’t open the résumé. Try again in a moment.'], 'a résumé that cannot be opened is said once, in the viewer');
    await s.save('F19-resume-failed');
    await s.press('#js-viewer-close', { wait: 300 });
    t.eq([await s.exists('#js-viewer'), await said(), await s.focused()], [false, [], `#js-resume-${id}`],
      'closed, the application says nothing more, the keyboard back on the résumé');
    await s.press(`#js-resume-${id}`, { wait: 400 });
    await s.until('#js-viewer-save', 'the résumé on a second try');
    t.eq(await said(), [], 'and the button opens the résumé the next time');
  } finally { await s.close(); }
};

/* §17.27 (4d): a screen chosen from the account menu, and "Not on this account" opened by its address, start the keyboard at the screen's title. */
GROUPS.arriveTitle = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const { owner, role, sent } = await roleWith(['Ann Applicant'], { title: 'Sacristan' });
    const menu = async (s, item) => {
      await s.press(frame === 'phone' ? '#js-top-account' : '#js-nav-account', { wait: 200 });
      await s.press(`#js-acct-${item}`, { wait: 500 });
    };
    const s = await open(frame, '/', t);
    try {
      await signIn(s, owner);
      await menu(s, 'posted');
      await s.until('#js-posted-heading', 'Roles you posted');
      await s.settle(400);
      t.eq(await s.focused(), '#js-posted-heading', `${frame}: "Roles you posted" from the account menu puts the keyboard on the screen's title`);
    } finally { await s.close(); }

    const ann = await open(frame, '/', t);
    try {
      await signIn(ann, { email: sent['Ann Applicant'].who.email, name: 'Ann Applicant' });
      await menu(ann, 'applied');
      await ann.until('#js-applied-heading', 'Roles you applied for');
      await ann.settle(400);
      t.eq(await ann.focused(), '#js-applied-heading', `${frame}: so does "Roles you applied for"`);
      await ann.goto(`/posted/${role.id}`);
      await ann.until('#js-posted-elsewhere', '"Not on this account"');
      await ann.settle(300);
      t.eq(await ann.focused(), '#js-posted-elsewhere', `${frame}: "Not on this account" opened by its address puts the keyboard on its title`);
    } finally { await ann.close(); }
  }
};

/* ── the third hands-on pass (design §17.28, `runs/qa3/faults.md`) ─────── */

/* The headings a person can see, with whether each is in the right-hand pane and above the sign-in form. */
const headings = (s) => s.page.evaluate(() => {
  const form = document.getElementById('js-devsign-email')?.getBoundingClientRect();
  return [...document.querySelectorAll('#js h1')].filter((h) => h.getBoundingClientRect().height > 0)
    .map((h) => ({ text: h.innerText, sheet: !!h.closest('#js-sheet'), over: !!form && h.getBoundingClientRect().bottom <= form.top }));
});

/* Q2: `/post?edit=` signed out keeps its address and its title over the sign-in, and opens the edit once signed in. */
GROUPS.editAddress = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const { owner, role } = await roleWith([], { title: 'Sexton' });
    const s = await open(frame, null, t);
    try {
      // "Signed out" learnt after the edit is drawn, as on the tester's machine, is what sent the page to "Roles you posted".
      s.rules.push({ match: (url) => /\/auth\/refresh$/.test(url), delay: 1200, once: true });
      await s.goto(`/post?edit=${role.id}`);
      await s.until('#js-devsign-email', 'the sign-in form');
      await sleep(1500);
      await s.settle(200);
      t.eq(await s.page.evaluate(() => window.location.pathname + window.location.search), `/post?edit=${role.id}`, `${frame}: Q2, signed out the address stays the edit's`);
      t.eq(await headings(s), [{ text: 'Edit the role', sheet: true, over: true }], `${frame}: Q2, "Edit the role" is the one title, over the sign-in`);
      await signIn(s, owner);
      await s.until(() => window.__probe().step === 'review', 'the edit', 10000).catch(() => {});
      t.eq([await s.page.evaluate(() => window.location.pathname + window.location.search), (await s.probe()).step],
        [`/post?edit=${role.id}`, 'review'], `${frame}: Q2, signed in, the edit form opens at the same address`);
    } finally { await s.close(); }
  }
};

/* Q5: each screen that asks for sign-in has its own title over the panel, as Apply does. */
GROUPS.signInTitles = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    for (const [address, title] of [['/post', 'Post a role for free'], ['/posted', 'Roles you posted'], ['/applied', 'Roles you applied for']]) {
      const s = await open(frame, address, t);
      try {
        await s.until('#js-devsign-email', 'the sign-in form');
        t.eq(await headings(s), [{ text: title, sheet: true, over: true }], `${frame} ${address}: Q5, "${title}" is the one title, over the sign-in`);
      } finally { await s.close(); }
    }
  }
};

/* Q7, Q8: "Close the role" says "Closing" while it runs; a failed reopen says the site's own sentence for the cause. */
GROUPS.closeSays = async (t) => {
  const { owner, role } = await roleWith([], { title: 'Verger' });
  const s = await open('desktop', `/posted/${role.id}`, t);
  try {
    await signIn(s, owner);
    await s.until('#js-posted-shut', 'Close the role');
    s.rules.push({ match: (url, req) => req.method() === 'POST' && /\/close$/.test(url), delay: 2500, once: true });
    await s.press('#js-posted-shut', { wait: 400 });
    t.eq(await s.text('#js-posted-shut'), 'Closing', 'Q8: "Close the role" reads "Closing" while it runs');
    await s.until('#js-posted-reopen', 'Reopen the role', 8000);
    t.eq(await s.text('#js-posted-reopen'), 'Reopen the role', 'Q8: and the role is closed');

    s.expect(/reopen|ERR_FAILED|status of 429/);
    s.rules.push({ match: (url, req) => req.method() === 'POST' && /\/reopen$/.test(url), abort: true, once: true });
    // A press in the first 400 ms after the change lands on nothing (design §17.24, E1).
    await sleep(500);
    await s.press('#js-posted-reopen', { wait: 600 });
    await s.until('#js-posted-problem', 'the sentence', 5000).catch(() => {});
    t.eq(await s.text('#js-posted-problem'), 'Couldn’t reach Steeple. Check your connection and try again.', 'Q7: a reopen that never reaches Steeple says so in the site\'s words');
    s.rules.push({ match: (url, req) => req.method() === 'POST' && /\/reopen$/.test(url), once: true,
      answer: { status: 429, headers: { 'retry-after': '30' }, contentType: 'application/json', body: '{}' } });
    await s.press('#js-posted-reopen', { wait: 600 });
    t.eq(await s.text('#js-posted-problem'), 'Too many attempts. Try again in a minute.', 'Q7: answered 429 it says "Too many attempts"');
  } finally { await s.close(); }
};

main('press-posted-test', GROUPS);
