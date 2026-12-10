#!/usr/bin/env node
/*
 * A walk through the two stories, photographed: a seeker finds a role and
 * applies, an employer posts a role and reads an application. It asserts
 * nothing beyond what every Screen checks at close; it exists to be looked at,
 * and its frames are what a council round reads. Read tools/HARNESS.md first.
 *
 *   node tools/walk.mjs                          both stories, desktop and phone
 *   node tools/walk.mjs --group seek-phone       one story at one size
 *   STEEPLE_WALK_OUT=round-2 node tools/walk.mjs frames under runs/walk/round-2/
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATEMENT } from '../src/data/questions.js';
import { API, api, clientAddress, mailbox, main, open, pdfBytes, person, sleep } from './suite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'runs', 'walk', process.env.STEEPLE_WALK_OUT ?? 'latest');

/* Addresses the length of a real one: a suite's long unique address wraps in places a person's would not. */
const address = (name) => `${name}${Math.floor(100 + Math.random() * 900)}@example.org`;

/* The role a post walk published would greet the next walk on the board, so its poster is deleted with it. */
async function forget(email, name) {
  const session = await api('POST', '/auth/sessions', { body: { provider: 'dev', idToken: `${email}|${name}` } });
  if (session.status < 300) await api('DELETE', '/me', { token: session.body.accessToken });
}

/* The seeded church opens the newest application from `applicant` to its role, as its own page would on showing it. */
async function openedByOwner(slug, applicant) {
  const session = await api('POST', '/auth/sessions', { body: { provider: 'dev', idToken: 'naomi.ellery@example.org' } });
  const token = session.body?.accessToken;
  const role = (await api('GET', '/me/jobs', { token })).body?.items?.find((one) => one.slug === slug);
  const application = role && (await api('GET', `/me/jobs/${role.id}/applications`, { token })).body?.items?.find((one) => one.applicantName === applicant);
  if (!application) throw new Error(`no application from ${applicant} to ${slug}`);
  await api('PATCH', `/me/jobs/${role.id}/applications/${application.id}`, { token, body: { opened: true } });
}

async function applyWithNote(who, slug, note, fileName) {
  const form = new FormData();
  form.append('note', note);
  form.append('replyEmail', who.email);
  form.append('resume', new Blob([pdfBytes(`${who.name}. Worship leader, six years.`)]), fileName);
  form.append('extra', '{}');
  form.append('statementVersion', STATEMENT.version);
  const response = await fetch(`${API}/api/v1/jobs/${slug}/applications`, {
    method: 'POST', body: form, headers: { authorization: `Bearer ${who.token}`, 'x-forwarded-for': clientAddress() },
  });
  if (response.status !== 201) throw new Error(`applying to ${slug} answered ${response.status}`);
}

function walker(s, story) {
  const dir = path.join(OUT, `${story}-${s.frameName}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const captions = {};
  let n = 0;
  /* `did` is what the person did to reach the frame, in a visitor's words; a council round prints it above the frame. */
  const step = async (name, did, act) => {
    try {
      if (act) await act();
    } catch (err) {
      console.log(`  ! ${story} ${s.frameName} ${name}: ${String(err.message).split('\n')[0]}`);
    }
    n += 1;
    await s.settle(260);
    const file = `${String(n).padStart(2, '0')}-${name}.png`;
    await s.page.screenshot({ path: path.join(dir, file) });
    captions[file] = did;
    fs.writeFileSync(path.join(dir, 'captions.json'), JSON.stringify(captions, null, 1));
  };
  const blur = async () => { await s.page.evaluate(() => document.activeElement?.blur()); await s.settle(80); };
  const top = async () => { await s.page.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll('#js-sheet, .js-sheet, #js-listwrap').forEach((e) => { e.scrollTop = 0; }); }); };
  /* Answers whether anything moved, so a screen that already shows everything is not photographed twice. */
  const down = (by) => s.page.evaluate(async (dy) => {
    const boxes = [...document.querySelectorAll('#js-sheet, .js-role, .js-sheet__body, #js-listwrap, main')].filter((e) => e.scrollHeight > e.clientHeight + 4);
    const inner = boxes.find((e) => getComputedStyle(e).overflowY !== 'visible');
    const at = () => (inner ? inner.scrollTop : window.scrollY);
    const before = at();
    (inner ?? window).scrollBy({ top: dy, behavior: 'instant' });
    await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
    return Math.abs(at() - before) > 8;
  }, by);
  /* A person presses what is on screen where it is; only what is out of view is scrolled to first. */
  const tap = async (selector, wait) => {
    const seen = await s.page.evaluate((sel) => {
      const el = document.querySelector(sel);
      const r = el?.getBoundingClientRect();
      return !!r && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    }, selector);
    await s.press(selector, { wait, scroll: !seen });
  };
  const choose = async (selector, file) => {
    const [chooser] = await Promise.all([s.page.waitForFileChooser({ timeout: 8000 }), tap(selector, 0)]);
    await chooser.accept([file]);
    await s.settle(200);
  };
  return { step, blur, top, down, tap, choose };
}

async function seek(t, frame) {
  const email = address('hannah.whitfield');
  const resume = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'steeple-walk-')), 'Hannah Whitfield.pdf');
  fs.writeFileSync(resume, pdfBytes('Hannah Whitfield. Student ministry, six years.'));
  const s = await open(frame, '/', t);
  const w = walker(s, 'seek');
  try {
    await s.until('.js-row', 'the board');
    await w.step('arrive', 'Opened the site.');
    await w.step('where-open', 'Pressed the box that names the place.', () => s.press('#js-where', { wait: 300 }));
    await w.step('where-typed', 'Typed "Rich".', async () => { await s.page.keyboard.type('Rich', { delay: 40 }); await s.settle(600); });
    await w.step('where-chosen', 'Pressed Enter.', async () => { await s.key('Enter', 600); });
    await w.step('filters-open', 'Pressed Filters.', () => s.press('#js-filters-open', { wait: 400 }));
    await w.step('filters-closed', 'Pressed Escape.', async () => { await s.key('Escape', 300); });
    if (s.phone) await w.step('map', 'Pressed Map.', () => s.press('#js-view-map', { wait: 700 }));
    if (s.phone) await w.step('list-again', 'Pressed List.', () => s.press('#js-view-list', { wait: 400 }));
    await w.step('role-open', 'Pressed Director of Student Ministries in the list.', async () => {
      const at = (await s.texts('.js-row')).findIndex((row) => row.includes('Director of Student Ministries'));
      await s.page.evaluate((n) => document.querySelectorAll('.js-row')[n].setAttribute('data-walk', 'role'), at);
      await s.press('.js-row[data-walk="role"]', { wait: 700 });
    });
    if (await w.down(520)) await w.step('role-lower', 'Scrolled down.');
    if (await w.down(3000)) await w.step('role-foot', 'Scrolled to the end.');
    if (await s.exists('.js-statement summary')) {
      await w.step('statement-open', 'Pressed “Read the statement”.', () => w.tap('.js-statement summary', 300));
    }
    await w.step('apply-signin', 'Pressed the apply button.', async () => {
      await s.press((await s.exists('#js-apply-foot')) ? '#js-apply-foot' : '#js-apply', { wait: 500 });
    });
    await w.step('signin-typed', 'Typed an email address and a name into the test sign-in form.', async () => {
      await s.until('#js-devsign-email', 'the sign-in panel');
      await s.type('#js-devsign-email', email);
      await s.type('#js-devsign-name', 'Hannah Whitfield');
    });
    await w.step('signed-in', 'Pressed Sign in.', async () => {
      await s.press('#js-devsign-go', { wait: 300 });
      await s.until(() => ['agree', 'in'].includes(document.getElementById('js').dataset.account), 'the sign-in to answer');
      await w.blur();
    });
    if (await s.exists('#js-agree')) {
      await w.step('apply-form', 'Pressed Agree and continue.', async () => {
        await s.press('#js-agree', { wait: 300 });
        await s.until('#js-q-note', 'the form');
        await w.blur();
      });
    }
    await w.step('apply-note', 'Typed a note.', async () => {
      await s.type('#js-q-note', 'I have led a youth ministry of sixty students for six years, and trained its volunteer leaders.\nI would be glad to talk.');
      await w.blur();
    });
    await w.step('apply-resume', 'Chose a résumé file, Hannah Whitfield.pdf.', async () => { await w.choose('#js-file', resume); await w.blur(); });
    if (await w.down(3000)) await w.step('apply-foot', 'Scrolled to the end.');
    await w.step('sent', `Pressed ${await s.text('#js-send-application')}.`, async () => {
      await w.tap('#js-send-application', 300);
      await s.until(() => window.__probe().step === 'sent', 'the application to be sent');
    });
    if (await s.exists('#js-apply-done')) await w.step('board-after', 'Pressed the button under the confirmation.', () => s.press('#js-apply-done', { wait: 600 }));
    await w.step('account-menu', 'Pressed the round button at the top right.', () => s.accountMenu());
    await w.step('applied-list', 'Pressed Roles you applied for.', async () => {
      await s.press('#js-acct-applied', { wait: 500 });
      await s.until('#js-listwrap .js-row', 'the list of roles applied for');
    });
    if (s.phone) await w.step('applied-role', 'Pressed the role in that list.', () => s.press('#js-listwrap .js-row', { wait: 500 }));
    await w.step('opened', 'A little later, after the church had opened the application, reloaded the page.', async () => {
      await openedByOwner(s.page.url().match(/role=([^&]+)/)?.[1] ?? 'director-of-student-ministries-bermuda-hundred-baptist-fellowship-b3ce70', 'Hannah Whitfield');
      await s.reload();
      await s.until(() => /^Opened /.test(document.querySelector('#js-sheet .js-applied__state')?.textContent ?? ''), 'the line saying it was opened');
      await w.top();
    });
    await w.step('edit-open', 'Pressed Edit.', () => s.press('#js-sent-edit', { wait: 300 }));
    await w.step('edit-typed', 'Added a sentence to the note.', async () => {
      await s.page.evaluate(() => { const note = document.getElementById('js-c-note'); note.setSelectionRange(note.value.length, note.value.length); });
      await s.page.keyboard.type(' I can start in January.', { delay: 0 });
      await w.blur();
    });
    await w.step('edit-sent', 'Pressed Send changes.', async () => {
      await w.tap('#js-sent-save', 300);
      await s.until('#js-sent-said', 'the changes to be sent');
    });
    if (await w.down(3000)) await w.step('applied-foot', 'Scrolled to the end.');
    await w.step('board-signed-in', 'Pressed Steeple at the top left.', async () => { await s.press('.js-wordmark', { wait: 600 }); });
  } finally {
    await s.close();
    fs.rmSync(path.dirname(resume), { recursive: true, force: true });
  }
}

async function post(t, frame) {
  const email = address('linda.moore');
  const s = await open(frame, '/', t);
  const w = walker(s, 'post');
  const next = async () => { await w.blur(); await s.press('#js-next', { wait: 400 }); };
  try {
    await s.until('.js-row', 'the board');
    await w.step('arrive', 'Opened the site.');
    await w.step('post-signin', 'Pressed Post a role.', () => s.press(s.phone ? '#js-top-post' : '#js-nav-post', { wait: 500 }));
    await w.step('signed-in', 'Signed in through the test sign-in form as Linda Moore.', async () => {
      await s.until('#js-devsign-email', 'the sign-in panel');
      await s.type('#js-devsign-email', email);
      await s.type('#js-devsign-name', 'Linda Moore');
      await s.press('#js-devsign-go', { wait: 300 });
      await s.until(() => ['agree', 'in'].includes(document.getElementById('js').dataset.account), 'the sign-in to answer');
      await w.blur();
    });
    if (await s.exists('#js-agree')) {
      await w.step('agreed', 'Pressed Agree and continue.', async () => {
        await s.press('#js-agree', { wait: 300 });
        await s.until(() => document.getElementById('js').dataset.account === 'in', 'signed in');
      });
    }
    if (await s.exists('#js-blank')) await w.step('organization', 'Pressed Start with a blank role.', () => s.press('#js-blank', { wait: 400 }));
    await w.step('org-named', 'Typed the organization name.', async () => {
      await s.type('#js-f-employer', 'Calvary Chapel of Ashburn');
      await w.blur();
    });
    await w.step('org-tradition-open', 'Pressed the Tradition box and typed "calv".', async () => {
      await s.press('#js-f-tradition', { wait: 300 });
      await s.page.keyboard.type('calv', { delay: 40 }); await s.settle(200);
    });
    // The frame shows where Enter leaves the page: a scroll to the top here read to round 5 as the page jumping.
    await w.step('org-filled', 'Pressed Enter.', async () => { await s.key('Enter', 300); await w.blur(); });
    await w.step('org-about', 'Typed the website and a line about the church.', async () => {
      await s.type('#js-f-website', 'calvaryashburn.org');
      await s.type('#js-f-about', 'A congregation of about 300 in Ashburn, Virginia.');
      await w.blur();
    });
    if (await w.down(3000)) await w.step('org-foot', 'Scrolled to the end.');
    await w.step('org-confirmed', 'Ticked the box.', async () => { await s.press('#js-confirm', { wait: 300 }); });
    await w.step('role', 'Pressed Next.', async () => { await next(); });
    await w.step('role-filled', 'Typed the title "Worship Leader", pressed Part-time, typed 20 hours a week, typed the town and chose the state.', async () => {
      await s.type('#js-f-title', 'Worship Leader');
      await s.press('#js-hours-partTime', { wait: 200 });
      await s.type('#js-f-hours', '20');
      await s.type('#js-f-city', 'Ashburn');
      await s.pick('#js-f-state', 'VA');
      await w.blur(); await w.top();
    });
    if (await w.down(3000)) await w.step('role-foot', 'Scrolled to the end.');
    await w.step('pay', 'Pressed Next.', async () => { await next(); });
    await w.step('pay-filled', 'Typed 25 and 30.', async () => {
      await s.type('#js-pay-min', '25'); await s.type('#js-pay-max', '30');
      await w.blur(); await w.top();
    });
    if (await w.down(3000)) await w.step('pay-foot', 'Scrolled to the end.');
    await w.step('description', 'Pressed Next.', async () => { await next(); });
    await w.step('description-filled', 'Typed the description.', async () => {
      await s.type('#js-f-summary', 'We are a congregation of about 300 in Ashburn looking for a part-time worship leader to plan and lead Sunday worship.\n\nWhat you would do\n- Lead the band and congregation on Sundays\n- Run the Thursday rehearsal\n- Recruit and train volunteer musicians\n\nWhat we are looking for\n- Three years leading worship\n- Able to lead from guitar or keys');
      await w.blur(); await w.top();
    });
    await w.step('review', 'Pressed Next.', async () => { await next(); await w.top(); });
    if (await w.down(620)) await w.step('review-lower', 'Scrolled down.');
    if (await w.down(3000)) await w.step('review-foot', 'Scrolled to the end.');
    let slug = null;
    await w.step('published', 'Pressed Publish.', async () => {
      await next();
      await s.until(() => window.__probe().step === 'published', 'published');
      const mine = await api('GET', '/me/jobs', { token: (await person(email, 'Linda Moore')).token });
      slug = (mine.body?.items ?? []).find((one) => one.title === 'Worship Leader')?.slug ?? null;
    });
    let goto = null;
    if (slug) {
      const seeker = await person(address('hannah.whitfield'), 'Hannah Whitfield');
      await applyWithNote(seeker, slug, 'I have led worship at a church of about 250 for six years, from guitar and keys, and built its volunteer band from four people to fourteen.\nWe are moving to Ashburn in the spring. I would be glad to talk.', 'Hannah Whitfield.pdf');
      await sleep(1100);
      const second = await person(address('samuel.okafor'), 'Samuel Okafor');
      await applyWithNote(second, slug, 'I lead the evening service band at my church and teach guitar. I live in Leesburg and could start in January.', 'Samuel Okafor.pdf');
      for (let i = 0; i < 20 && !goto; i += 1) {
        const mail = (await mailbox()).find((one) => one.to === email && /Hannah Whitfield applied/.test(one.textBody));
        if (mail) goto = new URL(/https?:\/\/\S+/.exec(mail.textBody)[0]).searchParams.get('goto');
        else await sleep(500);
      }
    }
    if (!goto) console.log(`  ! post ${frame}: no email about the application was found, so the walk went by the menu`);
    // The employer comes back by the link in the email, which is how the application is found in real use.
    if (goto) {
      await w.step('emailed-link', 'A little later two people had applied. Pressed the link in Steeple’s email about Hannah Whitfield’s application.', async () => {
        await s.goto(`/?goto=${encodeURIComponent(goto)}`);
        await s.until('[data-act="resume-open"]', 'the application');
      });
    }
    if (!goto) {
      await w.step('account-menu', 'A little later, after someone had applied, pressed the round button at the top right.', () => s.accountMenu());
      await w.step('posted-list', 'Pressed Roles you posted.', async () => {
        await s.press('#js-acct-posted', { wait: 700 });
        await s.until('#js-listwrap .js-row', 'the roles posted');
      });
      if (s.phone) await w.step('posted-role', 'Pressed the role.', () => s.press('#js-listwrap .js-row', { wait: 600 }));
    }
    if (await w.down(3000)) await w.step('application-foot', 'Scrolled to the end.');
    await w.step('contacted', 'Pressed Contacted.', () => s.press('#js-mark-contacted', { wait: 600 }));
    if (s.phone) {
      /* A phone opens the résumé in the browser's own viewer, in a new tab, which headless Chrome cannot draw. */
      await w.step('resume', 'Pressed the button that opens the résumé. It opened in a new browser tab, in the phone’s own PDF viewer (not pictured). Came back to this tab.', async () => {
        const browser = s.page.browser();
        const before = new Set(browser.targets());
        const at = await s.point('[data-act="resume-open"]');
        await s.page.touchscreen.tap(at.x, at.y);
        await sleep(900);
        /* The page behind a new tab stops drawing frames, so it is brought back before anything waits on one. */
        await s.page.bringToFront();
        const control = await s.page.createCDPSession();
        for (const target of browser.targets().filter((one) => !before.has(one) && one.type() === 'page')) {
          await Promise.race([control.send('Target.closeTarget', { targetId: target._targetId }), sleep(2000)]);
        }
        await control.detach();
      });
    } else {
      await w.step('resume', 'Pressed the button that opens the résumé.', () => s.press('[data-act="resume-open"]', { wait: 900 }));
      await w.step('resume-closed', 'Pressed Escape.', () => s.key('Escape', 400));
    }
    if (await s.exists('#js-app-back')) {
      await w.step('applications', 'Pressed Worship Leader at the top.', async () => {
        await w.top();
        await s.press('#js-app-back', { wait: 500 });
        await s.until('.js-arow', 'the applications');
      });
    }
  } finally {
    await s.close();
    await forget(email, 'Linda Moore');
  }
}

main('walk', {
  'seek-desktop': (t) => seek(t, 'desktop'),
  'seek-phone': (t) => seek(t, 'phone'),
  'post-desktop': (t) => post(t, 'desktop'),
  'post-phone': (t) => post(t, 'phone'),
});
