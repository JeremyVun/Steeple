#!/usr/bin/env node
/*
 * The probe suite: defects found by the adversarial review of 21 November 2026,
 * each held as an assertion that fails while the defect stands. Read
 * tools/HARNESS.md first; this suite runs against the dev server and a
 * Development API like the applying and posting suites, and its `address`
 * group needs the built image as the browse suite's `image` group does
 * (STEEPLE_JOBS_IMAGE, default http://localhost:8084).
 *
 *   node tools/probe-test.mjs                 every group
 *   node tools/probe-test.mjs --group signout one group
 *   node tools/probe-test.mjs --list          the group names
 *
 * `signout`, `longwords` and `address` were red when written. `hostile` was
 * green and is kept so that a fix to the others cannot open it.
 */

import {
  API, api, applyOverApi, clientAddress, main, open, pdfBytes, person, publish, roleBody, unique,
} from './suite.mjs';

const IMAGE = (process.env.STEEPLE_JOBS_IMAGE ?? 'http://localhost:8084').replace(/\/$/, '');
const LINK = 'https://www.example.org/careers/senior-pastor-search-committee-2026/application-form-and-supporting-documents/please-read-carefully-before-you-apply.html';

const GROUPS = {};

/* Signing out leaves nothing of the person in the tab: not a role they were
   editing, least of all a closed one that nobody else can read. */
GROUPS.signout = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const email = `${unique('probe-owner')}@example.org`;
    const owner = await person(email, 'Probe Owner');
    const title = `Sexton ${unique('kept')}`;
    const role = await publish(owner, roleBody(unique('Probe Signout Chapel'), title, { hoursNote: 'Only the owner reads this.' }));
    const closed = await api('POST', `/jobs/${role.id}/close`, { token: owner.token });
    t.eq(closed.status, 200, `${frame}: the role is closed, so only its owner can read it`);
    t.eq((await api('GET', `/jobs/${role.slug}`)).status, 404, `${frame}: and the API hides it from everyone else`);

    const s = await open(frame, '/posted', t);
    await s.signIn(email, 'Probe Owner');
    await s.goto(`/post?edit=${role.id}`);
    const editing = await s.page.waitForFunction((wanted) => document.body.innerText.includes(wanted), { timeout: 10000 }, title).then(() => true, () => false);
    t.ok(editing, `${frame}: the owner is shown the closed role for editing`);
    await s.settle(500);
    await s.goto('/posted');
    await s.signOut();

    const kept = await s.page.evaluate(() => Object.entries({ ...window.localStorage, ...window.sessionStorage }).map(([key, value]) => `${key}=${value}`).join('\n'));
    t.ok(!kept.includes(title), `${frame}: after signing out, the browser's storage holds none of the role that was being edited`, kept.slice(0, 120));

    await s.goto(`/post?edit=${role.id}`);
    await s.settle(600);
    const shown = await s.page.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll('input, textarea')].map((el) => el.value)].join(' '));
    await s.save('signed-out-edit');
    t.ok(!shown.includes(title) && !shown.includes('Only the owner reads this.'),
      `${frame}: signed out, the edit address shows nothing of the last person's role`, shown.replace(/\s+/g, ' ').slice(0, 160));
    await s.close();
  }

  // Design §14a: the role being written goes too, on sign-out and on account deletion.
  for (const leaving of ['sign-out', 'delete']) {
    const email = `${unique('probe-writer')}@example.org`;
    await person(email, 'Probe Writer');
    const title = `Verger ${unique('unsent')}`;
    const s = await open('desktop', '/posted', t);
    await s.signIn(email, 'Probe Writer');
    await s.goto('/post');
    // The start step has gone (design §17.5); press its "blank role" only where it is still drawn.
    await s.page.waitForFunction(() => document.getElementById('js-blank') || document.getElementById('js-f-employer'), { timeout: 10000 });
    if (await s.exists('#js-blank')) await s.press('#js-blank', { wait: 300 });
    await s.until('#js-f-employer', 'the first step');
    await s.type('#js-f-employer', title);
    await s.settle(600);
    const before = await s.page.evaluate(() => Object.entries({ ...window.localStorage, ...window.sessionStorage }).map(([key, value]) => `${key}=${value}`).join('\n'));
    t.ok(before.includes(title), `${leaving}: the unpublished role is kept in the browser while it is written`);
    await s.goto('/posted');
    if (leaving === 'sign-out') {
      await s.accountMenu('signout');
      // With a role half written the menu asks first (build plan, phase 18 second half).
      t.eq(await s.text('#js-acct-ask'), 'You have a role you haven’t published. Sign out and discard it?', `${leaving}: the menu asks before it discards the role`);
      await s.press('#js-acct-signout-yes', { wait: 300 });
    } else {
      await s.accountMenu('delete');
      await s.press('#js-delete-confirm', { wait: 400 });
      await s.until('#js-delete-done', 'the account to be deleted');
    }
    await s.until(() => document.getElementById('js').dataset.account === 'out', 'the page to say signed out');
    const after = await s.page.evaluate(() => Object.entries({ ...window.localStorage, ...window.sessionStorage }).map(([key, value]) => `${key}=${value}`).join('\n'));
    t.ok(!after.includes(title), `${leaving}: afterwards the browser keeps none of the role that was being written`, after.slice(0, 120));
    await s.close();
  }
};

/* Where a piece of text is drawn, against the narrowest box that cuts it off. */
function drawn(s, needle) {
  return s.page.evaluate((text, width) => {
    const walker = document.createTreeWalker(document.getElementById('js'), NodeFilter.SHOW_TEXT);
    let worst = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.nodeValue.includes(text) || node.parentElement.closest('.leaflet-container')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (!rects.length) continue;
      let limit = width;
      for (let box = node.parentElement; box && box !== document.documentElement; box = box.parentElement) {
        if (getComputedStyle(box).overflowX !== 'visible') limit = Math.min(limit, box.getBoundingClientRect().right);
      }
      const right = Math.max(...rects.map((r) => r.right));
      const one = { in: `${node.parentElement.tagName.toLowerCase()}.${String(node.parentElement.className).split(/\s+/)[0]}`, right: Math.round(right), limit: Math.round(limit) };
      if (!worst || one.right - one.limit > worst.right - worst.limit) worst = one;
    }
    return worst;
  }, needle, s.frame.width);
}

/* A phone widens its layout to fit what overflows, so the frame is the measure, not window.innerWidth. */
const pageWidth = async (s) => ({ page: await s.page.evaluate(() => document.documentElement.scrollWidth), frame: s.frame.width });

async function judgeReadable(s, t, needle, label) {
  const at = await drawn(s, needle);
  if (!t.ok(!!at, `${label}: the text is on the screen`)) return;
  t.ok(at.right <= at.limit + 1, `${label}: the text is drawn whole, inside its column`, at);
  const width = await pageWidth(s);
  t.ok(width.page <= width.frame + 1, `${label}: the page does not scroll sideways`, width);
}

/* Owner ruling 1 (design §9): one compact column on a phone. A long web
   address, a long email address or a title without spaces is text people
   type, and it must wrap inside the column like any other. */
GROUPS.longwords = async (t) => {
  const owner = await person(`${unique('probe-links')}@example.org`, 'Probe Links');
  const seeker = await person(`${'a'.repeat(40)}.${unique('s')}@${'b'.repeat(50)}.example.org`, 'Probe Seeker');
  const employer = unique('Probe Links Church');
  const linked = await publish(owner, roleBody(employer, 'Associate Pastor', {
    hoursNote: `See ${LINK}`, pay: { min: 52000, period: 'year', text: LINK },
    summary: `Apply at ${LINK}\n\nA role made by a suite. It is published so that a page can read it with a long web address in it.\n- ${LINK}`,
    extra: { relocation: LINK },
  }));
  const unbroken = 'Kirchengemeindeverwaltungsmitarbeiter'.repeat(4).slice(0, 140);
  const wordy = await publish(owner, roleBody(employer, unbroken, { pay: { min: 52000, period: 'year' } }));
  const sent = await applyOverApi(seeker, linked.slug, pdfBytes(), `${'Resume'.repeat(20)}.pdf`);

  for (const frame of ['phone', 'narrow', 'laptop', 'desktop']) {
    const s = await open(frame, `/role/${linked.slug}`, t);
    await s.until('.js-role__title', 'the role');
    await s.save('link-role');
    await judgeReadable(s, t, LINK, `${frame}, a role with a web address in its text`);

    await s.goto(`/role/${wordy.slug}`);
    await s.until('.js-role__title', 'the role');
    await s.save('unbroken-role');
    await judgeReadable(s, t, unbroken, `${frame}, a role whose title has no spaces`);

    await s.goto('/?at=us');
    await s.until('.js-row', 'the board');
    const row = await s.page.evaluate((title) => {
      const found = [...document.querySelectorAll('.js-row')].filter((one) => one.querySelector('.js-row__title')?.innerText.trim() === title)[0];
      if (!found) return null;
      found.scrollIntoView({ block: 'center' });
      const range = document.createRange();
      range.selectNodeContents(found.querySelector('.js-row__title'));
      const pay = found.querySelector('.js-row__pay').getBoundingClientRect();
      const words = [...range.getClientRects()];
      return {
        title: Math.round(Math.max(...words.map((r) => r.right))), row: Math.round(found.getBoundingClientRect().right),
        over: words.some((r) => r.left < pay.right - 1 && pay.left < r.right - 1 && r.top < pay.bottom - 1 && pay.top < r.bottom - 1),
      };
    }, unbroken);
    await s.save('unbroken-board');
    if (t.ok(!!row, `${frame}: the role is on the board of the whole country`)) {
      t.ok(!row.over, `${frame}: on the board, a title without spaces is not drawn over the pay`, row);
      t.ok(row.title <= row.row + 1 && row.row <= s.frame.width + 1, `${frame}: and it stays inside its row`, row);
    }
    const width = await pageWidth(s);
    t.ok(width.page <= width.frame + 1, `${frame}: the board does not scroll sideways`, width);
    await s.close();
  }

  for (const frame of ['phone', 'desktop']) {
    const s = await open(frame, '/posted', t);
    await s.signIn(owner.email, owner.name);
    await s.goto(`/posted/${linked.id}/applications/${sent.id}`);
    await s.until(() => document.getElementById('js-sheet')?.innerText.includes('Probe Seeker'), 'the application');
    await s.save('long-reply-address');
    await judgeReadable(s, t, seeker.email, `${frame}, an application with a long reply address`);
    await s.close();
  }
};

/* An address nobody can have made by pressing something still gets a page
   (web-jobs.md: unknown addresses answer the 404 page), never a blank one. */
GROUPS.address = async (t) => {
  let up = false;
  try { up = (await fetch(`${IMAGE}/`, { signal: AbortSignal.timeout(3000) })).ok; } catch { /* reported below */ }
  if (!t.ok(up, `the built image answers at ${IMAGE} (tools/HARNESS.md says how to run it)`)) return;
  for (const address of ['/posted/%ff', '/posted/%ff/applications/%ff', '/role/%ff/apply', '/role/%E0%A4%A']) {
    const s = await open('desktop', null, t);
    const response = await s.page.goto(IMAGE + address, { waitUntil: 'load', timeout: 30000 });
    await s.settle(900);
    const words = (await s.page.evaluate(() => document.body.innerText)).trim();
    const threw = s.consoleErrors.filter((line) => /^pageerror/.test(line));
    t.ok(threw.length === 0, `${address}: the page's script does not stop on the address`, threw[0]);
    t.ok(response.status() === 404 || words.length > 0, `${address}: the answer is the 404 page or a screen with words on it, not a blank page`, `status ${response.status()}, ${words.length} characters shown`);
    s.expect(/^pageerror/);
    s.expect(/\b40[04]\b/);
    await s.close();
  }
};

/* No text a person can type runs as markup or script on any screen that shows it. */
GROUPS.hostile = async (t) => {
  const mark = '"><img src=x onerror=window.__ran=(window.__ran||0)+1>';
  const script = '</script><script>window.__ran=(window.__ran||0)+1</script>';
  const owner = await person(`${unique('probe-hostile')}@example.org`, `Owner ${mark}`.slice(0, 80));
  const seeker = await person(`${unique('probe-seeker')}@example.org`, `Seeker ${mark}`.slice(0, 80));
  const role = await publish(owner, roleBody(`H ${unique('x')} ${mark}`, `T ${mark}${script}`, {
    organization: { name: `H ${unique('x')} ${mark}`, kind: 'church', tradition: `Tr ${mark}`, about: `Ab ${mark}${script}`, website: 'https://www.example.org/?q="><img src=x onerror=window.__ran=1>' },
    hoursNote: `H ${mark}${script}`, pay: { min: 20, period: 'hour', text: `P ${mark}` },
    summary: `S ${mark}${script}\n\nSecond ${mark}\n- R ${mark}${script}\n- Q ${mark}${script}`, extra: { relocation: `E ${mark}${script}` },
  }));
  const form = new FormData();
  form.append('note', `N ${mark}${script}`);
  form.append('replyEmail', "o'reilly+tag@x.example.org");
  form.append('resume', new Blob([pdfBytes()]), 'cv <img src=x onerror=window.__ran=1>.pdf');
  form.append('extra', JSON.stringify({ startDate: `X ${mark}` }));
  const sent = await fetch(`${API}/api/v1/jobs/${role.slug}/applications`, {
    method: 'POST', body: form, headers: { authorization: `Bearer ${seeker.token}`, 'x-forwarded-for': clientAddress() },
  });
  if (!t.eq(sent.status, 201, 'the hostile application is taken as text')) return;
  const application = await sent.json();

  const judge = async (s, label) => {
    await s.settle(500);
    const found = await s.page.evaluate(() => ({
      ran: window.__ran || 0,
      made: [...document.querySelectorAll('img[src="x"], [onerror], [onmouseover], [onload]')].map((el) => el.outerHTML.slice(0, 120)),
    }));
    t.eq(found, { ran: 0, made: [] }, `${label}: typed text made no element and ran nothing`);
  };

  for (const frame of ['desktop', 'phone']) {
    let s = await open(frame, '/?at=us', t);
    await judge(s, `${frame}, the board`);
    await s.goto(`/role/${role.slug}`);
    await s.until('.js-role__title', 'the role');
    await judge(s, `${frame}, the role`);
    t.ok((await s.page.title()).includes('<img'), `${frame}: the role's title is in the tab's title as text`);
    await s.goto(`/role/${role.slug}/apply`);
    await judge(s, `${frame}, the apply screen`);
    await s.goto(`/?where=${encodeURIComponent(mark)}&role=${encodeURIComponent(mark)}`);
    await judge(s, `${frame}, a hostile search`);
    await s.close();

    s = await open(frame, '/posted', t);
    await s.signIn(owner.email, owner.name);
    await judge(s, `${frame}, the owner's roles`);
    await s.goto(`/posted/${role.id}`);
    await judge(s, `${frame}, the role's applications`);
    await s.goto(`/posted/${role.id}/applications/${application.id}`);
    await s.until(() => document.getElementById('js-sheet')?.innerText.includes('N "'), 'the application');
    await judge(s, `${frame}, one application`);
    await s.goto(`/post?edit=${role.id}`);
    await judge(s, `${frame}, the role being edited, at Review`);
    for (const step of ['organization', 'role', 'pay', 'description']) {
      await s.press(`#js-review-${step}`, { wait: 300 });
      await judge(s, `${frame}, the role being edited, at ${step}`);
      await s.back();
    }
    await s.goto(`/post?edit=${encodeURIComponent(mark)}`);
    await judge(s, `${frame}, a hostile edit address`);
    await s.close();

    s = await open(frame, '/applied', t);
    await s.signIn(seeker.email, seeker.name);
    await judge(s, `${frame}, the roles the applicant applied for`);
    await s.close();
  }
};

main('probe-test', GROUPS);
