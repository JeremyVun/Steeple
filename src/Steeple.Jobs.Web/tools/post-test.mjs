#!/usr/bin/env node
/*
 * The posting suite: posting in steps (design §16, build plan phase 13), then
 * the roles posted, their applications and their statuses, asserted by real
 * presses against the dev server and a Development API. Read tools/HARNESS.md
 * first.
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
  api, applyOverApi, docxBytes, fixtures, mailbox, main, open, pdfBytes, person, publish, roleBody, sleep, unique,
} from './suite.mjs';

const UNREADABLE = {
  status: 422, contentType: 'application/problem+json',
  body: JSON.stringify({ type: 'about:blank', title: 'Unprocessable Entity', status: 422, detail: 'We couldn\'t read that page.', code: 'import_unreadable' }),
};

const NO_TOWN = {
  status: 422, contentType: 'application/problem+json',
  body: JSON.stringify({
    type: 'about:blank', title: 'Unprocessable Entity', status: 422, detail: 'Some details are missing or need changing.', code: 'place_not_found',
    errors: { 'place.town': ['Steeple could not find that town in Virginia. Check the spelling.'] },
  }),
};

const importing = (answer, seen) => ({
  match: (url, req) => /\/api\/v1\/jobs\/import$/.test(url) && req.method() === 'POST', once: true, answer, seen,
});

const publishing = (answer) => ({
  match: (url, req) => /\/api\/v1\/jobs$/.test(url) && req.method() === 'POST', once: true, answer,
});

function imported(employer, more = {}) {
  return {
    title: 'Director of Children’s Ministry',
    organization: { name: employer, kind: null, tradition: null, website: 'https://www.example.org/', about: null },
    roleType: null, employment: 'partTime', isRemote: false, place: { town: 'Leesburg', state: 'VA' }, pay: null, closingDate: null,
    summary: 'Lead our ministry to <children> & their families.\n\nSundays included.\n\nResponsibilities\n\n- Plan the year\n- Train volunteers',
    sourceUrl: 'https://listing.example.org/job/director',
    missing: ['organization.kind', 'roleType', 'pay', 'closes', 'sof'],
    ...more,
  };
}

const json = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

/* The way on, as a person reaches it: on a phone the keyboard is put away first, which brings the pinned button back. */
async function next(s, wait = 300) {
  if (s.phone) {
    await s.page.evaluate(() => document.activeElement?.blur());
    await s.settle(60);
  }
  await s.press('#js-next', { wait });
}

const stepNow = async (s) => (await s.probe()).step;

/* The page's own heading and, on a phone, "Step n of 5" above it; on desktop the list of steps with the current one marked. */
async function onStep(t, s, name, n) {
  const f = s.frameName;
  t.eq(await s.text('#js-step-title'), name, `${f}: the step is headed "${name}"`);
  if (s.phone) t.eq(await s.text('#js-step-count'), `Step ${n} of 5`, `${f}: "Step ${n} of 5" sits above it`);
  else {
    t.eq(await s.texts('.js-steps__name'), ['Organization', 'The role', 'Pay and dates', 'Description', 'Review'], `${f}: the left panel lists the five steps`);
    t.eq(await s.text('.js-steps__item.is-current .js-steps__name'), name, `${f}: with "${name}" marked`);
  }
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
  try {
    // Signed out, only sign-in.
    t.eq(await s.text('#js-sheet .js-h1'), 'Sign in to post a role', `${f}: signed out, /post asks for sign-in`);
    t.ok(await s.exists('#js-signin-slot') && !await s.exists('#js-url') && !await s.exists('#js-blank'), `${f}: and offers nothing else, not even the link box`);
    await s.save('post-signed-out');
    await s.signIn(owner.email, owner.name);
    await s.until('#js-blank', 'the start screen');
    t.eq(await stepNow(s), 'start', `${f}: signed in, the same address shows the start`);

    // A link that cannot be read falls to a blank role, saying why.
    s.expect(/status of 422/);
    s.rules.push(importing(UNREADABLE));
    await s.type('#js-url', 'https://listing.example.org/nothing-here');
    await s.press('#js-import', { wait: 400 });
    await s.until(() => window.__probe().step === 'organization', 'the first step');
    t.eq(await s.text('#js-post-said'), 'We couldn’t read that page. You can fill it in here.', `${f}: an unreadable link starts a blank role and says why`);
    await onStep(t, s, 'Organization', 1);
    t.eq(await s.value('#js-f-employer'), '', `${f}: a new account's organization starts blank`);
    t.match(await s.text('#js-statement'), /We worship one God in three persons/, `${f}: a new organization is shown Steeple's statement on this step`);
    await s.save('post-organization-new');

    // Next checks its own step.
    await next(s);
    t.eq(await stepNow(s), 'organization', `${f}: Next refuses an empty step`);
    t.eq([await s.text('#js-err-employer'), await s.text('#js-err-kind'), await s.text('#js-err-confirm')],
      ['Name the organization.', 'Choose a kind of organization from the list.', 'Confirm the statement to go on.'], `${f}: each field says what it needs, beside it`);
    t.eq(await s.focused(), '#js-f-employer', `${f}: and the keyboard is in the first of them`);
    await s.type('#js-f-employer', employer);
    await s.press('#js-f-kind', { wait: 200 });
    await s.press('#js-f-kind-opt-0', { wait: 250 });
    t.eq(await s.value('#js-f-kind'), 'Church', `${f}: a tap on the list chooses`);
    await s.type('#js-f-tradition', 'southern');
    await s.key('Enter', 250);
    t.eq(await s.value('#js-f-tradition'), 'Southern Baptist', `${f}: tradition is chosen from its list by typing`);
    t.eq(await s.page.evaluate(() => [...document.querySelectorAll('#js-f-tradition, #js-confirm, #js-org-more')].map((el) => el.id)),
      ['js-f-tradition', 'js-confirm', 'js-org-more'], `${f}: the statement comes straight after the required answers, before anything optional`);
    t.ok(!await s.exists('#js-f-website') && !await s.exists('#js-f-about'), `${f}: the website and About wait behind one press`);
    await s.press('#js-org-more', { wait: 200 });
    t.eq(await s.focused(), '#js-f-website', `${f}: which opens them, at the website`);
    await s.type('#js-f-website', 'not a web address');
    await s.press('#js-confirm');
    t.eq(await s.page.evaluate(() => document.getElementById('js-confirm').getAttribute('aria-checked')), 'true', `${f}: one tick confirms the statement`);
    await next(s);

    // The role.
    t.eq(await stepNow(s), 'role', `${f}: Next opens The role`);
    await onStep(t, s, 'The role', 2);
    t.eq(await s.focused(), '#js-step-title', `${f}: the keyboard starts at the step's heading`);
    t.eq(await s.page.evaluate(() => document.querySelector('[aria-checked="true"][data-act="post-hours"]')?.id), 'js-hours-fullTime', `${f}: Full-time is chosen to begin with`);
    t.ok(!await s.exists('#js-f-hoursNote'), `${f}: the hours note is not asked of a full-time role`);
    await next(s);
    t.eq([await stepNow(s), await s.focused()], ['role', '#js-f-title'], `${f}: an empty title is refused, with the keyboard in it`);
    await s.type('#js-f-title', 'Director of Children’s Ministry (Suite)');
    t.eq(await s.value('#js-f-roleType'), 'Children', `${f}: the kind of role is read from the title`);
    await s.press('#js-hours-partTime', { wait: 200 });
    t.ok(await s.exists('#js-f-hoursNote'), `${f}: a part-time role is asked for its hours in a few words`);
    await s.type('#js-f-hoursNote', 'Sundays and two evenings');
    await s.type('#js-f-city', 'Leesburg');
    await s.pick('#js-f-state', 'VA');
    await s.save('post-role');
    await next(s);

    // Browser Back walks back one step at a time, and a reload keeps the step.
    t.eq(await stepNow(s), 'pay', `${f}: Next opens Pay and dates`);
    await onStep(t, s, 'Pay and dates', 3);
    await s.back();
    t.eq([await stepNow(s), await s.value('#js-f-title')], ['role', 'Director of Children’s Ministry (Suite)'], `${f}: Back shows The role, as it was left`);
    await s.back();
    t.eq([await stepNow(s), await s.value('#js-f-employer')], ['organization', employer], `${f}: Back again shows Organization`);
    await s.reload();
    t.eq([await stepNow(s), await s.value('#js-f-employer'), await s.value('#js-f-kind')], ['organization', employer, 'Church'], `${f}: a reload keeps the step and what was typed`);
    t.eq(await s.page.evaluate(() => [Object.keys(window.sessionStorage).sort(), Object.keys(window.localStorage),
      /token|bearer|@example\.org/i.test(JSON.stringify({ ...window.sessionStorage }))]), [['steeple-analytics-session', 'steeple-jobs-draft-2'], [], false],
    `${f}: the browser's storage holds the draft and nothing about a person`);
    await next(s);
    await next(s);
    t.eq(await stepNow(s), 'pay', `${f}: Next goes on again`);

    // Pay and dates: defaults that publish as not stated and open until filled.
    t.eq(await s.page.evaluate(() => document.getElementById('js-f-sof').getAttribute('aria-checked')), 'true', `${f}: "Applicants must agree with … statement of faith" is ticked for a new role`);
    t.eq(await s.text('#js-f-sof'), `Applicants must agree with ${employer}’s statement of faith`, `${f}: and names the organization`);
    t.eq(await s.value('#js-pay-period'), 'hour', `${f}: a part-time role's pay is by the hour to begin with`);
    await s.type('#js-pay-min', 'sixty');
    await next(s);
    t.eq([await stepNow(s), await s.text('#js-err-pay')], ['pay', 'Enter the pay as figures only, for example 25 or 60,000.'], `${f}: pay that is not a figure is refused in words`);
    await s.type('#js-pay-min', '$25/hr');
    await next(s);
    t.eq(await s.text('#js-err-pay'), 'Enter the pay as figures only, for example 25 or 60,000.', `${f}: so is a figure with words in it`);
    await s.type('#js-pay-min', '$25');
    await s.pick('#js-pay-period', 'year');
    await next(s);
    t.eq([await stepNow(s), await s.text('#js-err-pay')], ['pay', 'That reads “$25 a year”. Choose how often it is paid, or check the figures.'],
      `${f}: an hourly figure left on "a year" is caught`);
    await s.type('#js-pay-min', '');
    await s.save('post-pay');
    await next(s);

    // Description.
    t.eq(await stepNow(s), 'description', `${f}: Next opens Description`);
    await onStep(t, s, 'Description', 4);
    t.eq(await s.text('label[for="js-f-summary"]'), 'Describe the role', `${f}: one box, "Describe the role"`);
    await s.type('#js-f-summary', 'Lead our ministry to children & their families.\n- Plan the year\n- Train volunteers');
    await next(s);

    // Review, and a refusal from the API that names a field on an earlier step.
    t.eq(await stepNow(s), 'review', `${f}: Next opens Review`);
    await onStep(t, s, 'Review', 5);
    t.eq(await s.text('#js-next'), 'Publish', `${f}: Review's button is Publish`);
    t.eq(await s.text('.js-role--preview .js-role__who'), `${employer}, Leesburg, VA`, `${f}: the role reads as a seeker will read it`);
    t.eq(await s.page.evaluate(() => document.querySelectorAll('.js-role--preview .js-points li').length), 2, `${f}: "- " lines read as a list`);
    t.eq(await s.texts('.js-role--preview .js-fact__value'), ['Not stated', 'Part-time', 'Open until filled', 'Southern Baptist', 'Applicants must agree'], `${f}: blank pay and date read as not stated and open until filled`);
    t.ok(!await s.exists('#js-needs'), `${f}: nothing is still needed`);
    await s.save('post-review');
    await s.press('#js-next', { wait: 400 });
    await s.until(() => window.__probe().step === 'organization', 'the refused field');
    t.eq(await s.text('#js-err-website'), 'Enter a web address, such as https://www.example.org.', `${f}: the API's refusal opens the step that owns the field, the sentence beside it`);
    t.eq(await s.focused(), '#js-f-website', `${f}: with the keyboard in it`);
    await s.type('#js-f-website', 'suite.example.org');
    await next(s);
    t.eq(await stepNow(s), 'role', `${f}: Next goes on from there`);
    await next(s);
    await next(s);
    await next(s);
    s.rules.push(publishing(NO_TOWN));
    await s.press('#js-next', { wait: 400 });
    await s.until(() => window.__probe().step === 'role', 'the town refused');
    t.eq(await s.text('#js-err-city'), 'Steeple could not find that town in Virginia. Check the spelling.', `${f}: a refused town opens The role with the message beside the town`);
    await next(s);
    await next(s);
    await next(s);
    await s.press('#js-next', { wait: 400 });
    await s.until(() => window.__probe().step === 'published', 'the role to be published');

    const first = (await api('GET', '/me/jobs', { token: (await person(owner.email, owner.name)).token })).body.items[0];
    t.eq([first.title, first.pay, first.closingDate, first.noClosingDate, first.statementOfFaith, first.hoursNote, first.housing],
      ['Director of Children’s Ministry (Suite)', null, null, true, true, 'Sundays and two evenings', null],
      `${f}: published with pay not stated, open until filled, the statement of faith asked and the hours note`);
    const sent = published[published.length - 1];
    t.eq([sent.body.statementVersion, /^[0-9a-f-]{36}$/.test(sent.key), 'responsibilities' in sent.body], ['2026-11-21', true, false],
      `${f}: publishing sends the statement version, an Idempotency-Key, and no removed field`);
    t.eq(await s.text('#js-sheet .js-h1'), 'Published', `${f}: Publish ends on the published screen`);
    t.match(await s.text('.js-preview .js-row'), /^Director of Children’s Ministry \(Suite\) Pay not stated Part-time at /, `${f}: with the row as seekers see it`);
    t.match(await s.text('.js-published'), /has confirmed the statement, so later roles are published without that step\./, `${f}: and says the statement is not asked again`);
    t.match(await s.text('.js-published'), new RegExp(`Applications arrive by email at ${owner.email}, and under Roles you posted\\.`), `${f}: and where applications arrive`);
    t.eq(await s.page.evaluate(() => window.sessionStorage.getItem('steeple-jobs-draft-2')), null, `${f}: the draft is forgotten once published`);
    await s.save('post-published');
    const events = await s.events();
    t.eq(events.filter((e) => e.name === 'job_post_step_viewed').map((e) => e.step), ['start', 'organization', 'role', 'pay', 'description', 'review'],
      `${f}: job_post_step_viewed is sent once for each step, in order`);
    t.ok(!events.some((e) => e.name === 'job_question_shown' && e.form === 'post') && !events.some((e) => e.name === 'job_question_left'), `${f}: and no posting question events`);

    // A second role: the organization is known, its town comes along, and no statement.
    await s.press(s.phone ? '#js-top-post' : '#js-nav-post', { wait: 300 });
    t.eq(await stepNow(s), 'start', `${f}: "Post a role" starts a new role`);
    await s.press('#js-blank', { wait: 300 });
    t.eq([await stepNow(s), await s.text('#js-role-for .js-lead'), await s.text('#js-role-change-org')], ['role', `For ${employer}`, 'Change'], `${f}: with one confirmed organization, a blank role opens at The role and names it`);
    t.eq([await s.value('#js-f-city'), await s.value('#js-f-state')], ['Leesburg', 'VA'], `${f}: the town of its newest role is filled in`);
    await s.press('#js-role-change-org', { wait: 300 });
    t.eq(await stepNow(s), 'organization', `${f}: "Change" opens Organization`);
    t.eq(await s.page.evaluate(() => document.querySelector('.js-radio[aria-checked="true"]')?.innerText), employer, `${f}: the organization is chosen already`);
    t.eq(await s.text('.js-orgcard__meta'), 'Church · Southern Baptist · https://suite.example.org', `${f}: its details are one line, not a form`);
    await s.press('#js-org-details', { wait: 200 });
    t.eq([await s.text('#js-f-employer-static'), await s.value('#js-f-kind'), await s.value('#js-f-tradition'), await s.value('#js-f-website')],
      [employer, 'Church', 'Southern Baptist', 'https://suite.example.org'], `${f}: "Edit its details" opens them, filled in, the name fixed`);
    await s.key('Escape');
    t.ok(!await s.exists('#js-statement'), `${f}: a confirmed organization is not shown the statement`);
    await s.save('post-organization-known');
    await next(s);
    t.eq(await stepNow(s), 'role', `${f}: and Next comes back to The role`);
    await s.type('#js-f-title', 'Sexton');
    t.eq(await s.value('#js-f-roleType'), 'Operations', `${f}: "Sexton" is read as Operations`);
    await s.press('#js-f-roleType', { wait: 200 });
    t.eq(await s.page.evaluate(() => document.querySelectorAll('#js-f-roleType-list [role="option"]').length), 15, `${f}: the kind of role list opens whole, the guess among the rest`);
    await s.type('#js-f-roleType', 'oper');
    await s.key('Enter', 250);
    await next(s);
    await s.type('#js-pay-min', '52,000');
    await s.type('#js-pay-max', '60000');
    await s.press('#js-f-housing');
    await s.press('#js-f-sof');
    await next(s);
    await s.type('#js-f-summary', 'Keep the building open, warm and in repair.');
    if (!s.phone) {
      // A step already visited is a link; a required answer removed shows on Review as still needed.
      await s.press('#js-goto-role', { wait: 300 });
      await s.type('#js-f-title', '');
      await s.press('#js-goto-description', { wait: 300 });
      await s.press('#js-next', { wait: 300 });
      t.eq(await s.texts('#js-needs .js-textbtn'), ['A title'], `${f}: Review lists what is still needed`);
      t.eq(await s.page.evaluate(() => document.getElementById('js-next').disabled), true, `${f}: and Publish waits for it`);
      await s.press('#js-need-title', { wait: 300 });
      t.eq([await stepNow(s), await s.focused()], ['role', '#js-f-title'], `${f}: each item opens its step, at the field`);
      await s.type('#js-f-title', 'Sexton');
      await s.press('#js-goto-review', { wait: 300 });
    } else {
      await next(s);
    }
    t.eq(await stepNow(s), 'review', `${f}: the second role reaches Review`);
    await s.press('#js-next', { wait: 400 });
    await s.until(() => window.__probe().step === 'published', 'the second role to be published');
    t.ok(!/has confirmed the statement/.test(await s.text('.js-published')), `${f}: the second role does not mention the statement`);
    t.eq([published[published.length - 1].body.pay, published[published.length - 1].body.housing, published[published.length - 1].body.statementOfFaith],
      [{ min: 52000, max: 60000, period: 'year', text: null }, true, false], `${f}: pay is sent whole, housing ticked, the statement of faith unticked`);

    // Roles you posted, then editing opens at Review.
    await s.press('#js-see-roles', { wait: 500 });
    await s.until('#js-listwrap .js-row', 'the roles posted');
    t.eq(await s.texts('#js-listwrap .js-row .js-row__title'), ['Sexton', 'Director of Children’s Ministry (Suite)'], `${f}: both roles are listed, newest first`);
    if (s.phone) await s.press('#js-posted-role-0', { wait: 300 });
    const second = (await api('GET', '/me/jobs', { token: (await person(owner.email, owner.name)).token })).body.items[0];
    await s.press('#js-posted-edit', { wait: 400 });
    let p = await s.probe();
    t.eq([p.screen, p.step, p.address.split('&')[0], await s.text('#js-next')], ['post', 'review', `/post?edit=${second.id}`, 'Save changes'], `${f}: editing opens at Review, with "Save changes"`);
    await s.press('#js-review-pay', { wait: 300 });
    t.eq([await stepNow(s), await s.value('#js-pay-min'), await s.value('#js-pay-max')], ['pay', '52,000', '60,000'], `${f}: an Edit link opens its step with the figures to change, as figures are written`);
    await s.type('#js-pay-max', '26');
    await s.page.evaluate(() => document.activeElement?.blur());
    await s.press('#js-prev', { wait: 300 });
    t.eq([await stepNow(s), await s.texts('#js-needs .js-textbtn')], ['review', ['The highest figure can’t be lower than the lowest.']],
      `${f}: "Back to review" with pay out of order says what is wrong with it`);
    await s.press('#js-need-pay', { wait: 300 });
    t.eq([await stepNow(s), await s.focused(), await s.text('#js-err-pay')], ['pay', '#js-pay-max', 'The highest figure can’t be lower than the lowest.'],
      `${f}: its item opens Pay and dates at the highest figure, the sentence beside it`);
    await s.type('#js-pay-max', '60000');
    t.eq([await s.text('#js-next'), await s.text('#js-prev')], ['Save changes', 'Back to review'], `${f}: an edited step saves from where it is`);
    await s.type('#js-pay-min', '$55k');
    let patched = null;
    s.page.on('request', (req) => { if (req.method() === 'PATCH') patched = JSON.parse(req.postData()); });
    await next(s, 400);
    await s.until('#js-posted-said', 'the edit to be saved');
    p = await s.probe();
    t.eq([p.screen, await s.text('#js-posted-said')], ['posted', 'Your changes are saved.'], `${f}: saving returns to the role`);
    t.eq([patched.organization.name, patched.pay], [employer, { min: 55000, max: 60000, period: 'year', text: null }], `${f}: the edit sends pay whole and the employer's name unchanged`);
    const seen = (await api('GET', `/jobs/${second.slug}`)).body;
    t.eq([seen.slug, seen.pay.min], [second.slug, 55000], `${f}: the role keeps its address and seekers see the change`);
  } finally {
    await s.close();
  }
}

/* An imported listing fills the steps, then Next on Organization goes to the first step still lacking an answer. */
async function importing2(t, frame) {
  const f = frame;
  const owner = { email: `${unique('imp')}@example.org`, name: 'Suite Employer' };
  const employer = `Suite Mission ${unique('m')}`;
  const s = await open(frame, '/post', t);
  try {
    await s.signIn(owner.email, owner.name);
    await s.until('#js-url', 'the start screen');
    let asked = null;
    s.rules.push(importing(json(imported(employer)), (req) => { asked = JSON.parse(req.postData()); }));
    await s.type('#js-url', 'https://listing.example.org/job/director');
    if (s.phone) await s.press('#js-import', { wait: 400 }); else await s.key('Enter', 400);
    await s.until(() => window.__probe().step === 'organization', 'the first step');
    t.eq(asked?.url, 'https://listing.example.org/job/director', `${f}: the link typed is what POST /jobs/import is sent`);
    t.eq(await s.text('#js-post-said'), 'Filled in from listing.example.org. Next takes you to what still needs you, then to Review.', `${f}: an import opens Organization and says where it came from`);
    t.eq([await s.value('#js-f-employer'), await s.value('#js-f-website')], [employer, 'https://www.example.org/'], `${f}: with the organization read from the page`);
    await s.press('#js-f-kind', { wait: 200 });
    await s.press('#js-f-kind-opt-0', { wait: 250 });
    await s.press('#js-confirm');
    await next(s);
    t.eq(await stepNow(s), 'role', `${f}: Next opens the first step still lacking an answer (the kind of role)`);
    t.eq([await s.value('#js-f-title'), await s.value('#js-f-city'), await s.page.evaluate(() => document.querySelector('[aria-checked="true"][data-act="post-hours"]')?.id)],
      ['Director of Children’s Ministry', 'Leesburg', 'js-hours-partTime'], `${f}: filled in from the page`);
    await s.type('#js-f-roleType', 'children');
    await s.key('Enter', 250);
    await next(s);
    t.eq([await stepNow(s), await s.value('#js-pay-period')], ['pay', 'hour'], `${f}: then Pay and dates, where the statement of faith is chosen, the pay by the hour for a part-time role`);
    await next(s);
    t.eq(await stepNow(s), 'review', `${f}: Description, already filled, is passed over for Review`);
    await s.press('#js-review-description', { wait: 300 });
    t.eq(await s.page.evaluate(() => document.querySelectorAll('#js-f-summary').length && document.getElementById('js-f-summary').value.includes('- Plan the year')), true,
      `${f}: the description holds the page's text, its lists as "- " lines`);

    // A complete import goes from Organization straight to Review.
    await s.press('#js-restart');
    await s.press('#js-restart-yes', { wait: 300 });
    s.rules.push(importing(json(imported(employer, { roleType: 'children', missing: ['organization.kind', 'pay', 'closes', 'sof'] }))));
    await s.type('#js-url', 'https://listing.example.org/job/director-2');
    await s.press('#js-import', { wait: 400 });
    await s.until(() => window.__probe().step === 'organization', 'the first step');
    await s.press('#js-f-kind', { wait: 200 });
    await s.press('#js-f-kind-opt-0', { wait: 250 });
    await s.press('#js-confirm');
    await next(s);
    t.eq(await stepNow(s), 'pay', `${f}: with nothing missing, Next on Organization still shows Pay and dates, since a page never says whether its statement of faith is asked`);
    await next(s);
    t.eq(await stepNow(s), 'review', `${f}: and then Review`);
    t.eq(await s.page.evaluate(() => [...document.querySelectorAll('.js-role--preview .js-role__subhead')].map((h) => h.innerText)), ['Responsibilities'],
      `${f}: a short line above a list is its heading`);
    await s.save('post-import-review');

    // A link without its https:// is read as one; text that is no address stays on Start.
    await s.press('#js-restart');
    await s.press('#js-restart-yes', { wait: 300 });
    await s.type('#js-url', 'not a link');
    await s.press('#js-import', { wait: 300 });
    t.eq([await stepNow(s), await s.text('#js-url-error')], ['start', 'That is not a web address. Copy the link from the address bar of the role’s page.'], `${f}: text that is no address is refused on Start`);
    s.rules.push(importing(json(imported(employer)), (req) => { asked = JSON.parse(req.postData()); }));
    await s.type('#js-url', 'listing.example.org/job/director-3');
    await s.press('#js-import', { wait: 400 });
    await s.until(() => window.__probe().step === 'organization', 'the first step');
    t.eq(asked?.url, 'https://listing.example.org/job/director-3', `${f}: a link without https:// is sent with it`);
  } finally {
    await s.close();
  }
}

/* The searchable lists (design §16.6). */
async function combos(t, frame) {
  const f = frame;
  const s = await open(frame, '/post', t);
  try {
    await s.signIn(`${unique('combo')}@example.org`, 'Suite Employer');
    await s.until('#js-blank', 'the start screen');
    await s.press('#js-blank', { wait: 300 });
    await s.back();
    t.eq(await stepNow(s), 'start', `${f}: Back from Organization shows Start, the page the address opened on`);
    await s.press('#js-blank', { wait: 300 });
    await s.press('#js-f-kind', { wait: 200 });
    t.eq(await s.page.evaluate(() => document.getElementById('js-f-kind').getAttribute('aria-expanded')), 'true', `${f}: focus opens the list`);
    t.eq(await s.page.evaluate(() => document.querySelectorAll('#js-f-kind-list [role="option"]').length), 8, `${f}: the whole list`);
    if (s.phone) {
      const placed = await s.page.evaluate(() => {
        const list = document.getElementById('js-f-kind-list');
        const box = document.getElementById('js-f-kind').getBoundingClientRect();
        const rows = [...list.querySelectorAll('[role="option"]')].slice(0, 3).map((row) => row.getBoundingClientRect());
        return { flow: getComputedStyle(list).position, under: Math.round(list.getBoundingClientRect().top - box.bottom), lowest: Math.round(rows[2].bottom), tall: Math.round(rows[0].height) };
      });
      t.eq(placed.flow, 'static', `${f}: the list is in the page flow, never floating`);
      t.ok(placed.under >= 0 && placed.under <= 8, `${f}: directly under the box`, placed);
      // A phone keyboard takes the lower part of the screen; the first rows stay above it.
      t.ok(placed.lowest <= 844 * 0.55, `${f}: its first rows are in the top half of the screen, clear of a keyboard`, placed);
      t.ok(placed.tall >= 44, `${f}: rows are at least 44px tall`, placed);
    }
    await s.page.keyboard.type('sch');
    await s.settle(120);
    t.eq(await s.texts('#js-f-kind-list [role="option"]'), ['Christian school, K–6', 'Christian school, 7–12', 'Christian school, K–12'], `${f}: typing keeps entries with a word that starts so`);
    await s.type('#js-f-tradition', 'pres');
    t.eq(await s.texts('#js-f-tradition-list [role="option"]'), ['Presbyterian (PCA)', 'Presbyterian (PCUSA)', 'Evangelical Presbyterian (EPC)', 'Use “pres”'],
      `${f}: entries that begin with what was typed come first`);
    await s.key('Escape');
    await s.type('#js-f-tradition', '');
    await s.type('#js-f-kind', 'sch');
    t.eq(await s.page.evaluate(() => document.getElementById(document.getElementById('js-f-kind').getAttribute('aria-activedescendant'))?.innerText), 'Christian school, K–6', `${f}: the first match is highlighted as soon as something is typed`);
    await s.key('ArrowDown');
    await s.key('ArrowDown');
    await s.key('ArrowUp');
    t.eq(await s.page.evaluate(() => document.getElementById(document.getElementById('js-f-kind').getAttribute('aria-activedescendant'))?.innerText), 'Christian school, 7–12', `${f}: Up and Down move the highlight`);
    await s.key('Enter', 250);
    t.eq([await s.value('#js-f-kind'), await s.page.evaluate(() => document.getElementById('js-f-kind').getAttribute('aria-expanded'))], ['Christian school, 7–12', 'false'], `${f}: Enter chooses and closes`);
    await s.type('#js-f-kind', 'chur');
    await s.key('Escape');
    t.eq([await s.page.evaluate(() => document.getElementById('js-f-kind').getAttribute('aria-expanded')), await stepNow(s)], ['false', 'organization'], `${f}: Escape closes the list and nothing else`);
    await s.type('#js-f-kind', 'Chruch');
    t.eq(await s.texts('#js-f-kind-list [role="option"]'), ['Church'], `${f}: a near spelling still finds its entry`);
    await s.type('#js-f-kind', 'Synagogue');
    t.eq([await s.text('#js-f-kind-list .js-combo__none'), (await s.texts('#js-f-kind-list [role="option"]')).length],
      ['Nothing matches “Synagogue”. Choose one of these.', 8], `${f}: with nothing like it, the whole list is shown`);
    await s.type('#js-f-employer', 'Suite Fellowship');
    await next(s);
    t.eq(await s.text('#js-err-kind'), 'Choose a kind of organization from the list.', `${f}: a closed list refuses text not on it`);
    t.eq(await s.value('#js-f-kind'), 'Synagogue', `${f}: and keeps what was typed`);
    await s.type('#js-f-tradition', 'calvery');
    t.eq(await s.texts('#js-f-tradition-list [role="option"]'), ['Calvary Chapel', 'Use “calvery”'], `${f}: a misspelt tradition is offered its entry first`);
    await s.key('Enter', 250);
    t.eq(await s.value('#js-f-tradition'), 'Calvary Chapel', `${f}: and Enter takes it`);
    await s.type('#js-f-tradition', 'Ãnglican');
    t.eq(await s.texts('#js-f-tradition-list [role="option"]'), ['Anglican (ACNA)', 'Use “Ãnglican”'], `${f}: accents are ignored, and the open list offers what was typed`);
    await s.type('#js-f-tradition', 'Anglican Mission in America');
    t.eq((await s.texts('#js-f-tradition-list [role="option"]')).pop(), 'Use “Anglican Mission in America”', `${f}: any tradition may be used`);
    await s.press('#js-f-tradition-opt-0', { wait: 250 });
    t.eq(await s.value('#js-f-tradition'), 'Anglican Mission in America', `${f}: and is kept as typed`);
    await s.save('post-combo');
  } finally {
    await s.close();
  }
}

/* Design §16.11: at 390x844 with the keyboard put away, The role and Pay and dates each fit one screen, Next included. */
async function measure(t) {
  const s = await open('phone', '/post', t);
  try {
    await s.signIn(`${unique('measure')}@example.org`, 'Suite Employer');
    await s.until('#js-blank', 'the start screen');
    let presses = 0;
    const go = async () => { presses += 1; await next(s); };
    await s.press('#js-blank', { wait: 300 });
    await s.type('#js-f-employer', 'Suite Measure Church');
    await s.press('#js-f-kind', { wait: 200 });
    await s.press('#js-f-kind-opt-0', { wait: 250 });
    await s.press('#js-confirm');
    await go();
    const fits = () => s.page.evaluate(() => {
      const bar = document.getElementById('js-step-go').getBoundingClientRect();
      const fields = [...document.querySelectorAll('.js-step .js-input, .js-step .js-check, .js-step .js-seg')].map((el) => el.getBoundingClientRect().bottom);
      return { scrolled: window.scrollY, lowest: Math.round(Math.max(...fields)), bar: Math.round(bar.top), next: Math.round(bar.bottom), height: window.innerHeight };
    });
    await s.page.evaluate(() => window.scrollTo(0, 0));
    let m = await fits();
    t.ok(m.lowest <= m.bar && m.next <= m.height, 'phone: The role fits one screen, Next included', m);
    t.note(`The role: last field ends at ${m.lowest}px, Next bar from ${m.bar}px, screen ${m.height}px`);
    await s.type('#js-f-title', 'Organist');
    await s.type('#js-f-roleType', 'worship');
    await s.key('Enter', 250);
    await s.press('#js-hours-partTime', { wait: 200 });
    await s.type('#js-f-city', 'Leesburg');
    await s.pick('#js-f-state', 'VA');
    await s.page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    await s.settle(80);
    m = await fits();
    t.ok(m.lowest <= m.bar, 'phone: The role still fits with the hours note shown', m);
    t.note(`The role, part-time: last field ends at ${m.lowest}px, Next bar from ${m.bar}px`);
    await go();
    await s.page.evaluate(() => window.scrollTo(0, 0));
    m = await fits();
    t.ok(m.lowest <= m.bar && m.next <= m.height, 'phone: Pay and dates fits one screen, Next included', m);
    t.note(`Pay and dates: last field ends at ${m.lowest}px, Next bar from ${m.bar}px`);
    await go();
    await s.type('#js-f-summary', 'Play for Sunday worship.');
    await go();
    t.eq(await stepNow(s), 'review', 'phone: a blank role reaches Review');
    t.ok(presses <= 5, `phone: in ${presses} Next presses from Start, at most 5, then Publish`, presses);
    await s.press('#js-next', { wait: 400 });
    await s.until(() => window.__probe().step === 'published', 'the role to be published');
  } finally {
    await s.close();
  }
}

const GROUPS = {};

GROUPS.desktop = (t) => journey(t, 'desktop');
GROUPS.phone = (t) => journey(t, 'phone');
GROUPS.narrow = (t) => journey(t, 'narrow');
GROUPS.import = async (t) => { for (const frame of ['desktop', 'phone']) await importing2(t, frame); };
GROUPS.combo = async (t) => { for (const frame of ['desktop', 'phone', 'narrow']) await combos(t, frame); };
GROUPS.measure = measure;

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
