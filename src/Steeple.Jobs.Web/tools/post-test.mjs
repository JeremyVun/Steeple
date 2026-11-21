#!/usr/bin/env node
/*
 * The posting suite: Phase 8's gate in docs/backlog/job-board/build_plan.md,
 * asserted by real presses against the dev server and a Development API. Read
 * tools/HARNESS.md first.
 *
 *   node tools/post-test.mjs                 every group
 *   node tools/post-test.mjs --group phone   one group
 *   node tools/post-test.mjs --list          the group names
 *
 * POST /jobs/import fetches a public page, which a suite must not depend on,
 * so the page's request is answered here with an answer of the documented
 * shape (docs/contracts/jobs.md). Everything else is the real API. Every run
 * makes its own people and employers and leaves them in the database.
 */

import {
  BASE, api, applyOverApi, docxBytes, fixtures, mailbox, main, open, pdfBytes, person, publish, roleBody, sleep, unique,
} from './suite.mjs';

const UNREADABLE = {
  status: 422, contentType: 'application/problem+json',
  body: JSON.stringify({ type: 'about:blank', title: 'Unprocessable Entity', status: 422, detail: 'We couldn\'t read that page.', code: 'import_unreadable' }),
};

const importing = (answer, seen) => ({
  match: (url, req) => /\/api\/v1\/jobs\/import$/.test(url) && req.method() === 'POST', once: true, answer, seen,
});

function imported(employer) {
  return {
    title: 'Director of Children’s Ministry',
    organization: { name: employer, kind: null, tradition: null, website: 'https://www.example.org/', about: null },
    roleType: null, employment: 'partTime', isRemote: false, place: { town: 'Leesburg', state: 'VA' }, pay: null, closingDate: null,
    summary: 'Lead our ministry to <children> & their families.\n\nSundays included.\n\n- Plan the year\n- Train volunteers',
    responsibilities: ['Attend staff meetings', 'Recruit volunteers'], qualifications: ['Experience in children’s ministry'],
    sourceUrl: 'https://listing.example.org/job/director',
    missing: ['organization.kind', 'roleType', 'pay', 'closes', 'sof'],
  };
}

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* Behaviour 7 of design §9: on a phone these are on the first screen, with nothing scrolled. */
async function aboveTheFold(t, s, label, selectors) {
  t.eq(await s.page.evaluate(() => window.scrollY), 0, `${s.frameName}: ${label}: the page has not been scrolled`);
  for (const selector of selectors) t.eq(await s.inView(selector), true, `${s.frameName}: ${label}: ${selector} is inside the viewport`);
}

async function journey(t, frame) {
  const f = frame;
  const employer = `Suite Parish ${unique('p')}`;
  const owner = { email: `${unique('post')}@example.org`, name: 'Suite Employer' };
  const s = await open(frame, '/post', t, { context: await open.withClipboard() });
  const published = [];
  s.page.on('request', (req) => {
    if (req.method() === 'POST' && /\/api\/v1\/jobs$/.test(req.url())) published.push({ body: JSON.parse(req.postData()), key: req.headers()['idempotency-key'] });
  });
  const steps = [];
  const step = async () => {
    const now = (await s.probe()).step;
    steps.push(now);
    return now;
  };
  try {
    t.eq([await step(), await s.text('.js-office__title')], ['start', 'Post a role'], `${f}: /post opens on the start screen`);
    if (s.phone) await aboveTheFold(t, s, 'the start screen', ['#js-url', '#js-import']);
    t.ok(await s.exists('#js-blank'), `${f}: a blank role is offered beside the link`);
    await s.save('post-start');
    await s.press('#js-import');
    t.eq(await s.text('#js-url-error'), 'Paste a link first, or start with a blank role.', `${f}: an empty box is refused in words`);

    // A page that cannot be read falls to the blank form.
    s.expect(/status of 422/);
    s.rules.push(importing(UNREADABLE));
    await s.type('#js-url', 'https://listing.example.org/nothing-here');
    await s.press('#js-import', { wait: 400 });
    await s.until(() => window.__probe().step === 'check', 'the blank form');
    t.eq(await s.text('.js-office__title'), 'Write the role', `${f}: an unreadable link leads to the blank form`);
    t.eq(await s.text('#js-post-said'), 'We couldn’t read that page. You can fill it in here.', `${f}: and says why, in one line`);
    t.eq(await s.value('#js-f-title'), '', `${f}: the blank form is blank`);
    await s.save('post-unreadable');
    await s.press('#js-restart');
    await s.press('#js-restart-yes', { wait: 300 });
    t.eq(await step(), 'start', `${f}: "Start again" discards it and returns to the start`);

    // Import, answered here.
    let asked = null;
    s.rules.push(importing({ status: 200, contentType: 'application/json', body: JSON.stringify(imported(employer)) }, (req) => { asked = JSON.parse(req.postData()); }));
    await s.type('#js-url', 'https://listing.example.org/job/director');
    if (s.phone) await s.press('#js-import', { wait: 400 }); else await s.key('Enter', 400);
    await s.until(() => window.__probe().step === 'check', 'the check screen');
    t.eq(asked?.url, 'https://listing.example.org/job/director', `${f}: the link typed is what POST /jobs/import is sent`);
    t.eq(await s.text('.js-office__title'), 'Check the role', `${f}: an imported role opens on the check screen`);
    t.eq(await s.text('#js-listwrap .js-sub'), '5 things your listing did not say', `${f}: it opens with what the listing did not say`);
    t.eq(await s.texts('#js-listwrap .js-placerow'), ['Kind of organization To answer', 'Kind of role To answer', 'Pay To answer', 'Closes To answer', 'Statement of faith To answer'],
      `${f}: the list is the response's "missing", role fields as well as questions`);
    if (s.phone) await aboveTheFold(t, s, 'the check screen', ['#js-listwrap .js-sub', '#js-jump-organization-kind', '#js-jump-sof', '#js-continue']);
    if (s.phone) {
      await s.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await s.settle(120);
      t.eq(await s.inView('#js-continue'), true, `${f}: the way on is still on the screen at the foot of the role`);
      await s.page.evaluate(() => window.scrollTo(0, 0));
      await s.settle(120);
    }
    t.eq(await s.page.evaluate(() => {
      const role = document.querySelector('.js-role--edit');
      return [role.innerText.includes('Lead our ministry to <children> & their families.'), role.querySelectorAll('children').length, role.querySelectorAll('.js-points li').length];
    }), [true, 0, 5], `${f}: imported text is shown as text, with "- " lines as a list`);
    t.eq(await s.text('.js-role--edit .js-role__who'), `${employer}, Leesburg, VA`, `${f}: the role reads as a seeker will read it`);
    await s.save('post-check');

    // Each question has its own way past.
    t.eq(await s.texts('.js-q__leave'), ['I don’t know yet', 'I don’t know yet', 'I don’t know'], `${f}: each of the three questions can be passed`);
    t.eq(await s.text('#js-q-pay .js-q__ask'), 'Your listing does not state pay.', `${f}: a question the listing left out is worded that way`);
    await s.press('#js-pay-add');
    t.eq(await s.text('#js-q-pay .js-q__error'), 'Enter the lowest pay as a number, for example 60000.', `${f}: "Add pay" with no figure says what to enter`);
    await s.press('#js-leave-pay');
    t.match(await s.text('.js-fact--edit .js-fact__left'), /^Left for now Seekers will see “Pay not stated”\./, `${f}: pay left for now says what seekers will see`);
    await s.press('#js-leave-closes');
    await s.press('#js-answer-sof-yes');
    t.eq(await s.texts('#js-listwrap .js-placerow__n'), ['To answer', 'To answer', 'Left for now', 'Left for now', 'Applicants must agree'], `${f}: the list follows the answers`);
    const events = await s.events();
    t.eq(events.filter((e) => e.name === 'job_post_started').map((e) => e.how), ['blank', 'import'], `${f}: job_post_started is sent for each start, saying how`);
    t.eq(events.filter((e) => e.name === 'job_question_left').map((e) => e.question), ['pay', 'closes'], `${f}: job_question_left is sent for each question passed`);
    t.ok(['pay', 'closes', 'sof'].every((id) => events.some((e) => e.name === 'job_question_shown' && e.form === 'post' && e.question === id)), `${f}: job_question_shown is sent for the three questions`);

    // Every role field is editable in place.
    await s.press('#js-edit-title');
    t.eq(await s.focused(), '#js-f-title', `${f}: "Edit" puts the keyboard in the title`);
    await s.type('#js-f-title', 'Director of Children’s Ministry (Suite)');
    t.eq(await s.focused(), '#js-f-title', `${f}: typing keeps the keyboard in the field`);
    if (s.phone) {
      t.ok(!await s.exists('#js-continue'), `${f}: the way on is out of the way while a field has the keyboard`);
      await s.page.evaluate(() => document.activeElement.blur());
      t.eq(await s.inView('#js-continue'), true, `${f}: and is back at the foot of the screen after`);
    }
    await s.press('#js-done-title');
    t.eq(await s.text('.js-role--edit .js-role__title'), 'Director of Children’s Ministry (Suite)', `${f}: the title reads as typed`);
    await s.press('#js-edit-about');
    await s.type('#js-f-website', 'not a web address');
    await s.type('#js-f-about', 'A parish made by a suite.');
    if (s.phone) await s.page.evaluate(() => document.activeElement.blur());

    // What the role still needs is said beside each field, with nothing lost.
    await s.press('#js-continue', { wait: 300 });
    t.eq(await step(), 'check', `${f}: a role with required fields empty does not go on`);
    t.eq([await s.text('#js-err-roleType'), await s.text('#js-err-kind')], ['Choose the kind of role.', 'Choose the kind of employer.'], `${f}: each empty field says what it needs, beside it`);
    t.eq(await s.inView('#js-err-roleType'), true, `${f}: the first of them is brought into view`);
    t.eq(await s.value('#js-f-about'), 'A parish made by a suite.', `${f}: nothing typed is lost`);
    await s.pick('#js-f-roleType', 'children');
    await s.pick('#js-f-kind', 'church');
    t.eq(await s.page.evaluate(() => [document.getElementById('js-err-roleType').hidden, document.getElementById('js-err-kind').hidden]), [true, true], `${f}: answering a field clears what was said beside it`);

    // The draft is kept until it is published.
    await s.reload();
    t.eq([await step(), await s.text('.js-role--edit .js-role__title')], ['check', 'Director of Children’s Ministry (Suite)'], `${f}: a reload returns to the role as it was left`);
    t.eq(await s.page.evaluate(() => [Object.keys(window.sessionStorage).sort(), Object.keys(window.localStorage),
      /token|bearer|@example\.org/i.test(JSON.stringify({ ...window.sessionStorage }))]), [['steeple-analytics-session', 'steeple-jobs-draft'], [], false],
    `${f}: the browser's storage holds the draft and nothing about a person`);

    await s.press('#js-continue', { wait: 300 });
    t.eq(await step(), 'sign', `${f}: Continue leads to the publish step`);
    t.eq(await s.text('.js-office__title'), 'Publish the role', `${f}: the step is headed "Publish the role"`);
    if (s.phone) t.ok(!await s.exists('.js-role--preview'), `${f}: the sign-in step is alone on the screen`);
    else t.eq(await s.text('.js-preview__say'), 'How seekers will see it', `${f}: the role is shown as seekers will see it`);
    t.ok(!await s.exists('.js-statement'), `${f}: the statement is not shown before sign-in`);
    await s.signIn(owner.email, owner.name);
    await s.until('#js-publish', 'the publish button');
    t.match(await s.text('.js-sign__ask'), new RegExp(`^Publishing as ${owner.name}\\. Applications are emailed to ${escaped(owner.email)}\\.$`), `${f}: it says who is publishing and where applications go`);
    t.match(await s.text('.js-statement__text'), /^We worship one God in three persons/, `${f}: a new employer is shown the statement`);
    t.eq(await s.page.evaluate(() => document.getElementById('js-publish').disabled), true, `${f}: publishing waits for the tick`);
    await s.save('post-statement');
    await s.press('#js-confirm');
    t.eq(await s.page.evaluate(() => [document.getElementById('js-confirm').getAttribute('aria-checked'), document.getElementById('js-publish').disabled]), ['true', false], `${f}: one tick allows publishing`);
    t.eq(await s.focused(), '#js-confirm', `${f}: the tick keeps the keyboard`);

    // The API refuses a field; the role comes back with the refusal beside it.
    await s.press('#js-publish', { wait: 300 });
    await s.until(() => window.__probe().step === 'check', 'the refused role to come back');
    t.eq(await s.text('#js-err-website'), 'Enter a web address, such as https://www.example.org.', `${f}: the API's refusal is beside the field it names`);
    t.eq(await s.inView('#js-err-website'), true, `${f}: and is in view`);
    t.eq([await s.value('#js-f-website'), await s.value('#js-f-about')], ['not a web address', 'A parish made by a suite.'], `${f}: with everything typed still there`);
    await s.save('post-refused');
    await s.type('#js-f-website', 'suite.example.org');
    if (s.phone) await s.page.evaluate(() => document.activeElement.blur());
    await s.press('#js-continue', { wait: 300 });
    await s.until('#js-publish', 'the publish step again');
    t.eq(await s.page.evaluate(() => document.getElementById('js-confirm').getAttribute('aria-checked')), 'true', `${f}: the tick already given is kept`);
    await s.press('#js-publish', { wait: 300 });
    await s.until(() => window.__probe().step === 'published', 'the role to be published');
    steps.push('published');

    const first = (await api('GET', '/me/jobs', { token: (await person(owner.email, owner.name)).token })).body.items[0];
    t.eq([first.title, first.pay, first.closingDate, first.noClosingDate, first.statementOfFaith], ['Director of Children’s Ministry (Suite)', null, null, false, true],
      `${f}: the role is published with pay and closing date not stated`);
    const sent = published[published.length - 1];
    t.eq([sent.body.statementVersion, /^[0-9a-f-]{36}$/.test(sent.key), published.length === 2 && published[0].key !== sent.key], ['2026-11-21', true, true],
      `${f}: publishing sends the statement version and a new Idempotency-Key for each attempt`);
    t.eq(await s.text('#js-sheet .js-h1'), 'Published', `${f}: the published screen is shown`);
    t.match(await s.text('.js-preview .js-row'), /^Director of Children’s Ministry \(Suite\) Pay not stated Part-time at /, `${f}: with the row as seekers see it`);
    t.eq(await s.text('#js-role-link'), `${BASE}/role/${first.slug}`, `${f}: and the role's public address`);
    await s.press('#js-copy-link');
    t.eq([await s.text('#js-copy-link'), await s.page.evaluate(() => navigator.clipboard.readText())], ['Link copied', `${BASE}/role/${first.slug}`], `${f}: "Copy link" copies the address and says so`);
    t.match(await s.text('.js-published'), /You left 2 questions open, so seekers will see “Pay not stated” and “Closing date not stated”\./, `${f}: it says what seekers will see for what was left`);
    t.match(await s.text('.js-published'), /has confirmed the statement, so later roles are published without that step\./, `${f}: and that the statement is not asked again`);
    t.eq(await s.page.evaluate(() => window.sessionStorage.getItem('steeple-jobs-draft')), null, `${f}: the draft is forgotten once published`);
    await s.save('post-published');

    // The role is on the board.
    await s.press('#js-see-role', { wait: 400 });
    await s.until('.js-applied', 'the published role');
    let p = await s.probe();
    t.eq([p.screen, p.openId], ['browse', first.slug], `${f}: "See the role" opens it`);
    t.eq(await s.text('.js-applied__say'), 'This is your role', `${f}: its employer is told it is theirs, with no Apply`);
    await s.goto('/?at=us');
    t.ok((await s.page.evaluate((slug) => !!document.querySelector(`#js-listwrap .js-row[data-role="${slug}"]`), first.slug)), `${f}: the role is in the board's list`);
    t.eq((await api('GET', `/jobs/${first.slug}`)).status, 200, `${f}: and public at its address`);

    // A second role for the same employer: no statement step.
    await s.press(s.phone ? '#js-top-post' : '#js-nav-post', { wait: 300 });
    const before = steps.length;
    t.eq(await step(), 'start', `${f}: "Post a role" starts a new role`);
    await s.press('#js-blank', { wait: 300 });
    t.eq([await step(), await s.text('.js-office__title')], ['check', 'Write the role'], `${f}: a blank role opens on the form`);
    t.eq([await s.value('#js-f-employer'), await s.value('#js-f-city'), await s.value('#js-f-state'), await s.value('#js-f-kind')], [employer, 'Leesburg', 'VA', 'church'],
      `${f}: a second role starts with what is known of the employer`);
    t.eq(await s.text('#js-listwrap .js-sub'), 'Three things seekers look for first', `${f}: a blank role lists the three questions`);
    await s.type('#js-f-title', 'Sexton');
    await s.type('#js-pay-min', '52,000');
    await s.type('#js-pay-max', '60000');
    await s.press('#js-pay-add');
    t.eq(await s.text('#js-listwrap .js-placerow__n'), '$52,000 to $60,000 a year', `${f}: pay typed as figures reads as pay`);
    await s.press('#js-answer-closes-none');
    await s.press('#js-leave-sof');
    await s.pick('#js-f-roleType', 'operations');
    await s.type('#js-f-summary', 'Keep the building open, warm and in repair.');
    if (s.phone) await s.page.evaluate(() => document.activeElement.blur());
    t.eq(await s.text('#js-continue'), 'Publish the role', `${f}: an employer that has confirmed the statement publishes from the role`);
    await s.save('post-blank');
    await s.press('#js-continue', { wait: 300 });
    await s.until(() => window.__probe().step === 'published', 'the second role to be published');
    steps.push('published');
    t.ok(steps.slice(before).indexOf('sign') === -1 && !await s.exists('.js-statement'), `${f}: the second role is published with no statement step`);
    t.ok(!/has confirmed the statement/.test(await s.text('.js-published')), `${f}: and the published screen does not mention the statement`);
    t.eq(published[published.length - 1].body.pay, { min: 52000, max: 60000, period: 'year', text: null }, `${f}: pay is sent whole`);

    // Roles you posted: edit, close, reopen.
    await s.press('#js-see-roles', { wait: 500 });
    await s.until('#js-listwrap .js-row', 'the roles posted');
    t.eq(await s.text('.js-office__title'), employer, `${f}: the list is headed by the employer`);
    t.eq(await s.texts('#js-listwrap .js-row .js-row__title'), ['Sexton', 'Director of Children’s Ministry (Suite)'], `${f}: both roles are listed, newest first`);
    t.eq(await s.text('#js-listwrap .js-row .js-row__pay'), 'Live, no applications yet', `${f}: each with its status and its applications`);
    t.eq(await s.text('.js-account__who'), `Signed in as ${owner.name}`, `${f}: the list says who is signed in`);
    if (s.phone) {
      await s.save('posted-list');
      await s.press('#js-posted-role-0', { wait: 300 });
    }
    const second = (await api('GET', '/me/jobs', { token: (await person(owner.email, owner.name)).token })).body.items[0];
    p = await s.probe();
    // On a phone the role has its own address; on desktop the newest is beside the list at /posted.
    t.eq([await s.text('#js-sheet .js-h1'), s.phone ? p.address.split('?')[0] : `/posted/${second.id}`], ['Sexton', `/posted/${second.id}`], `${f}: a role opens with its applications`);
    t.match(await s.text('#js-posted-status'), /^Live on Steeple\. No applications yet\.$/, `${f}: it says the role is live`);
    await s.save('posted');

    await s.press('#js-posted-edit', { wait: 400 });
    p = await s.probe();
    t.eq([p.screen, p.address.split('&')[0], await s.text('.js-office__title')], ['post', `/post?edit=${second.id}`, 'Edit the role'], `${f}: "Edit the role" opens the same form on the role`);
    await s.press('#js-edit-title');
    t.ok(!await s.exists('#js-f-employer'), `${f}: the employer's name is not a field when editing`);
    await s.type('#js-f-title', 'Sexton and Caretaker');
    if (s.phone) await s.page.evaluate(() => document.activeElement.blur());
    await s.press('#js-reopen-pay');
    t.eq([await s.value('#js-pay-min'), await s.value('#js-pay-max')], ['52000', '60000'], `${f}: "Change" keeps the figures to change`);
    await s.type('#js-pay-min', '55000');
    await s.press('#js-pay-add');
    await s.save('post-edit');
    let patched = null;
    s.page.on('request', (req) => { if (req.method() === 'PATCH') patched = JSON.parse(req.postData()); });
    await s.press('#js-continue', { wait: 300 });
    await s.until('#js-posted-said', 'the edit to be saved');
    p = await s.probe();
    t.eq([p.screen, p.address.split('?')[0], await s.text('#js-sheet .js-h1'), await s.text('#js-posted-said')], ['posted', `/posted/${second.id}`, 'Sexton and Caretaker', 'Your changes are saved.'],
      `${f}: saving returns to the role, changed`);
    t.eq([patched.organization.name, patched.pay], [employer, { min: 55000, max: 60000, period: 'year', text: null }], `${f}: the edit sends pay whole and the employer's name unchanged`);
    const seen = (await api('GET', `/jobs/${second.slug}`)).body;
    t.eq([seen.title, seen.pay.min], ['Sexton and Caretaker', 55000], `${f}: seekers see the change`);

    await s.press('#js-posted-shut', { wait: 300 });
    await s.until('#js-posted-reopen', 'the role to close');
    t.match(await s.text('#js-posted-status'), /^Closed on [A-Z][a-z]+ \d+, \d{4}\. It is off the board until you reopen it\./, `${f}: closing says the role is closed`);
    if (!s.phone) t.match(await s.text('#js-posted-role-0 .js-row__pay'), /^Closed, /, `${f}: and the list says so`);
    t.ok(!await s.exists('#js-posted-see'), `${f}: a closed role has no public page to see`);
    t.eq((await api('GET', `/jobs/${second.slug}`)).status, 404, `${f}: a closed role is off the board`);
    await s.save('posted-closed');
    await s.press('#js-posted-reopen', { wait: 300 });
    await s.until('#js-posted-shut', 'the role to reopen');
    t.match(await s.text('#js-posted-status'), /^Live on Steeple\./, `${f}: reopening puts it back`);
    t.eq((await api('GET', `/jobs/${second.slug}`)).status, 200, `${f}: a reopened role is on the board again`);
    t.eq(await s.focused(), '#js-posted-shut', `${f}: the keyboard follows the control that replaced the one pressed`);
  } finally {
    await s.close();
  }
}

const GROUPS = {};

GROUPS.desktop = (t) => journey(t, 'desktop');
GROUPS.phone = (t) => journey(t, 'phone');
GROUPS.narrow = (t) => journey(t, 'narrow');

/* A seeker applies; the employer follows the emailed link, signs in, and reads the application and its résumé. */
GROUPS.mail = async (t) => {
  for (const frame of ['desktop', 'phone', 'narrow']) {
    const f = frame;
    const files = fixtures();
    const owner = { email: `${unique('inbox')}@example.org`, name: 'Suite Employer' };
    const employer = `Suite Chapel ${unique('c')}`;
    const role = await publish(await person(owner.email, owner.name), roleBody(employer, 'Parish Secretary'));
    const early = await person(`${unique('early')}@example.org`, 'Earlier Applicant');
    await applyOverApi(early, role.slug, docxBytes(), 'Earlier CV.docx');
    await sleep(1100);

    // The seeker applies on the page.
    const seeker = { email: `${unique('seeker')}@example.org`, name: 'Ruth Seeker' };
    const a = await open(frame, `/role/${role.slug}`, t);
    await a.press('#js-apply');
    await a.signIn(seeker.email, seeker.name);
    await a.until('#js-q-note', 'the form');
    await a.type('#js-q-note', 'I have kept a parish office for ten years.\nI can start in January.');
    await a.choose('#js-file', files.pdf);
    await a.press('#js-send-application', { wait: 300 });
    await a.until(() => window.__probe().step === 'sent', 'the application to be sent');
    await a.close();

    // The link in the email. Its host is the venue site's (Email:WebBaseUrl in Development); the path is what matters.
    let mail = null;
    for (let i = 0; i < 20 && !mail; i += 1) {
      mail = (await mailbox()).find((one) => one.to === owner.email && /Ruth Seeker applied/.test(one.textBody));
      if (!mail) await sleep(500);
    }
    if (!t.ok(!!mail, `${f}: the employer is emailed about the application`)) continue;
    const link = /https?:\/\/\S+/.exec(mail.textBody)[0];
    const goto = new URL(link).searchParams.get('goto');
    t.match(goto, new RegExp(`^/posted/${role.id}/applications/[0-9a-f-]{36}$`), `${f}: the email links to that application`);
    t.ok(!/Ruth|kept a parish|@/.test(link), `${f}: the link carries nothing about the applicant`);

    const s = await open(frame, `/?goto=${encodeURIComponent(goto)}`, t, { context: await open.withClipboard() });
    let p = await s.probe();
    t.eq([p.screen, p.step, p.address], ['posted', 'signin', goto], `${f}: signed out, the link leads to sign-in at the application's address`);
    await s.signIn(owner.email, owner.name);
    await s.until('.js-app.is-current', 'the application');
    p = await s.probe();
    t.eq([p.address, await s.text('#js-sheet .js-h1')], [goto, 'Parish Secretary'], `${f}: signing in shows the application, at the same address`);
    t.eq(await s.texts('.js-app__name'), ['Ruth Seeker', 'Earlier Applicant'], `${f}: applications are listed newest first`);
    t.eq(await s.text('.js-app.is-current .js-app__name'), 'Ruth Seeker', `${f}: the application the link names is marked`);
    t.eq(await s.inView('.js-app.is-current .js-app__name'), true, `${f}: and in view`);
    t.eq(await s.text('.js-app.is-current .js-app__email'), seeker.email, `${f}: with the address to reply to`);
    t.eq(await s.page.evaluate(() => document.querySelector('.js-app.is-current .js-app__note').innerText), 'I have kept a parish office for ten years.\nI can start in January.', `${f}: and the note, line breaks kept`);
    t.match(await s.text('#js-posted-status'), /2 applications, newest first\.$/, `${f}: the role says how many applications it has`);
    await s.save('applications');

    // Reply by email shows the address to copy; nothing opens a mail program.
    const id = goto.split('/').pop();
    await s.press(`#js-reply-${id}`);
    t.eq(await s.text('.js-draft--reply .js-draft__main'), seeker.email, `${f}: "Reply by email" shows the address`);
    await s.press(`#js-reply-copy-${id}`);
    t.eq([await s.text(`#js-reply-copy-${id}`), await s.page.evaluate(() => navigator.clipboard.readText())], ['Address copied', seeker.email], `${f}: and copies it`);

    // The résumé: fetched with the access token, shown from a blob address on the page.
    const resumes = [];
    s.page.on('request', (req) => { if (/\/resume$/.test(req.url())) resumes.push(req.headers().authorization ?? ''); });
    t.eq(await s.text(`#js-resume-${id}`), 'Open Suite Resume.pdf', `${f}: a PDF is offered to open, by its stored name`);
    await s.press(`#js-resume-${id}`, { wait: 300 });
    await s.until('#js-viewer-frame', 'the résumé');
    const shown = await s.page.evaluate(async () => {
      const frameEl = document.getElementById('js-viewer-frame');
      const bytes = new Uint8Array(await (await fetch(frameEl.src)).arrayBuffer());
      return { src: frameEl.src.slice(0, 5), tag: frameEl.tagName, head: String.fromCharCode(...bytes.slice(0, 5)), size: bytes.length };
    });
    t.eq(shown, { src: 'blob:', tag: 'IFRAME', head: '%PDF-', size: pdfBytes().length }, `${f}: the PDF is in a frame on the page, from a blob address, byte for byte`);
    t.ok(resumes.length === 1 && /^Bearer \S+/.test(resumes[0]), `${f}: it was fetched once, with the access token`);
    t.eq(await s.focused(), '#js-viewer-close', `${f}: the keyboard is on "Close"`);
    await s.settle(1500);
    await s.save('resume');
    const held = await s.page.evaluate(() => document.getElementById('js-viewer-frame').src);
    await s.key('Escape');
    t.ok(!await s.exists('#js-viewer'), `${f}: Escape closes the résumé`);
    t.eq(await s.focused(), `#js-resume-${id}`, `${f}: and the keyboard returns to the control that opened it`);

    const word = await s.page.evaluate(() => [...document.querySelectorAll('.js-app')].filter((el) => !el.classList.contains('is-current'))[0].id.replace('js-app-', ''));
    t.eq(await s.text(`#js-resume-${word}`), 'Download Earlier CV.docx', `${f}: a Word file is offered as a download`);
    await s.press(`#js-resume-${word}`, { wait: 300 });
    await s.until(`a#js-resume-${word}`, 'the Word file');
    t.eq(await s.page.evaluate((sel) => {
      const el = document.querySelector(sel);
      return [el.getAttribute('download'), el.href.slice(0, 5), el.hasAttribute('target')];
    }, `#js-resume-${word}`), ['Earlier CV.docx', 'blob:', false], `${f}: the link downloads a blob address under the stored file name`);

    // Leaving lets the files go.
    await s.press(s.phone ? '#js-top-applied' : '#js-nav-applied', { wait: 300 });
    s.expect(/ERR_FILE_NOT_FOUND \(blob:/);
    t.eq(await s.page.evaluate((url) => fetch(url).then(() => 'still there', () => 'gone'), held), 'gone', `${f}: leaving the role revokes the blob address`);
    await s.close();
    files.remove();
  }
};

/* Statuses the suite cannot bring about (expired, taken down) are put into the answer to GET /me/jobs. */
GROUPS.states = async (t) => {
  const owner = { email: `${unique('states')}@example.org`, name: 'Suite Employer' };
  const who = await person(owner.email, owner.name);
  const employer = `Suite Abbey ${unique('a')}`;
  const expired = await publish(who, roleBody(employer, 'Cellarer'));
  const taken = await publish(who, roleBody(employer, 'Porter'));
  const jobs = (await api('GET', '/me/jobs', { token: who.token })).body;
  const doctored = {
    ...jobs,
    items: jobs.items.map((job) => (job.id === expired.id ? { ...job, status: 'expired', closingDate: '2026-11-01', expiresAtUtc: '2026-11-02T05:00:00+00:00' }
      : job.id === taken.id ? { ...job, status: 'takenDown' } : job)),
  };
  const next = new Date(Date.now() + 40 * 86400000);
  const typed = `${String(next.getMonth() + 1).padStart(2, '0')}/${String(next.getDate()).padStart(2, '0')}/${next.getFullYear()}`;
  const iso = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;

  for (const frame of ['desktop', 'phone', 'narrow']) {
    const f = frame;
    const s = await open(frame, null, t);
    s.rules.push({ match: (url, req) => /\/api\/v1\/me\/jobs$/.test(url) && req.method() === 'GET', answer: { status: 200, contentType: 'application/json', body: JSON.stringify(doctored) } });
    await s.goto(`/posted/${taken.id}`);
    await s.signIn(owner.email, owner.name);
    await s.until('#js-posted-status', 'the role');
    t.match(await s.text('#js-posted-status'), /^Taken down by Steeple\. It is off the board and can’t be reopened\./, `${f}: a role Steeple took down says so`);
    t.ok(!await s.exists('#js-posted-reopen') && !await s.exists('#js-posted-shut'), `${f}: and offers neither close nor reopen`);
    await s.save('posted-taken-down');
    if (s.phone) await s.press('#js-back', { wait: 300 });
    t.eq((await s.texts('#js-listwrap .js-row .js-row__pay')).sort(), ['Expired, no applications yet', 'Taken down by Steeple, no applications yet'], `${f}: the list gives each role its status`);

    await s.press(`#js-listwrap .js-row[data-id="${expired.id}"]`, { wait: 300 });
    t.match(await s.text('#js-posted-status'), /^Expired\. Its closing date, November 1, 2026, has passed, so it is off the board\./, `${f}: an expired role says why it is off the board`);
    await s.press('#js-posted-reopen');
    t.eq(await s.text('#js-q-reopen .js-q__ask'), 'When do applications close now?', `${f}: reopening an expired role asks for a new closing date`);
    t.eq(await s.focused(), '#js-reopen-date', `${f}: with the keyboard in the date`);
    await s.press('#js-reopen-go');
    t.eq(await s.text('#js-q-reopen .js-q__error'), 'Enter the date as month, day, year, for example 01/15/2027.', `${f}: no date is refused in words`);
    await s.save('posted-reopen');
    let sent = null;
    s.page.on('request', (req) => { if (/\/reopen$/.test(req.url())) sent = JSON.parse(req.postData()); });
    if (frame !== 'phone') {
      await s.type('#js-reopen-date', typed);
      await s.key('Enter', 300);
      await s.until('#js-posted-said', 'the role to reopen');
      t.eq(sent, { closingDate: iso, noClosingDate: false }, `${f}: the new date is what reopening sends`);
    } else {
      await s.press('#js-reopen-none', { wait: 300 });
      await s.until('#js-posted-said', 'the role to reopen');
      t.eq(sent, { closingDate: null, noClosingDate: true }, `${f}: "No closing date" is what reopening sends`);
    }
    t.eq(await s.text('#js-posted-said'), 'The role is back on the board.', `${f}: and the role says it is back`);
    t.ok(!await s.exists('#js-q-reopen'), `${f}: the question goes once it is answered`);
    await s.close();
  }
};

main('post-test', GROUPS);
