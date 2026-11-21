#!/usr/bin/env node
/*
 * The applying suite: Phase 7's gate in docs/backlog/job-board/build_plan.md,
 * asserted by real presses against the dev server and a Development API. Read
 * tools/HARNESS.md first.
 *
 *   node tools/apply-test.mjs                 every group
 *   node tools/apply-test.mjs --group phone   one group
 *   node tools/apply-test.mjs --list          the group names
 *
 * Every run makes its own people (fresh @example.org addresses) and, where it
 * needs a role of its own, its own employer. It leaves them in the database.
 */

import {
  api, applyOverApi, fixtures, main, open, pdfBytes, person, publish, roleBody, unique,
} from './suite.mjs';

const REGION = ['VA', 'DC', 'MD'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const today = () => `${MONTHS[new Date().getMonth()]} ${new Date().getDate()}`;

async function seedRole(wantsFaith) {
  const jobs = (await api('GET', '/jobs')).body.items;
  const role = jobs.find((job) => (job.statementOfFaith === true) === wantsFaith && job.place && !job.isRemote && REGION.includes(job.place.state));
  if (!role) throw new Error('the seed has no role to apply for');
  return role;
}

/* The whole journey at one frame size: sign in at Apply, be refused twice
   beside the résumé, send, find it under "Roles you applied for", and be told
   "You applied" from then on. */
async function journey(t, frame, wantsFaith) {
  const role = await seedRole(wantsFaith);
  const files = fixtures();
  const email = `${unique('apply')}@example.org`;
  const name = 'Suite Seeker';
  const reply = `reply-${email}`;
  const f = frame;
  const s = await open(frame, `/role/${role.slug}`, t);
  try {
    t.ok(await s.exists('#js-apply'), `${f}: a signed-out visitor is offered "Apply on Steeple"`);
    await s.press('#js-apply');
    let p = await s.probe();
    t.eq([p.screen, p.step, p.address], ['apply', 'signin', `/role/${role.slug}/apply`], `${f}: Apply leads to the apply address, asking for sign-in`);
    t.eq(await s.text('#js-sheet .js-h1'), 'Apply on Steeple', `${f}: the screen is headed "Apply on Steeple"`);
    t.match(await s.text('#js-sheet .js-lead'), new RegExp(`^Sign in so ${role.employer.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} knows who is applying\\.$`), `${f}: it says why sign-in is asked`);
    t.ok(!await s.exists('#js-q-note'), `${f}: the form is not shown before sign-in`);
    await s.save('apply-signin');

    await s.signIn(email, name);
    await s.until('#js-q-note', 'the form');
    p = await s.probe();
    t.eq([p.screen, p.step], ['apply', 'form'], `${f}: signing in shows the form in place`);
    t.eq(await s.text('#js-sheet .js-lead'), `Applying as ${name}.`, `${f}: the form says who is applying`);
    t.eq(await s.exists('.js-notice'), wantsFaith, `${f}: the statement-of-faith notice is shown ${wantsFaith ? 'for a role that asks for agreement' : 'only when the role asks for agreement'}`);
    if (wantsFaith) t.match(await s.text('.js-notice__say'), /asks applicants to agree with its statement of faith\.$/, `${f}: the notice names what the employer asks`);
    t.eq(await s.value('#js-q-replyEmail'), email, `${f}: the reply address is filled in from the account`);
    t.eq(await s.text('.js-privacy'), `${role.employer.name} sees your name, email address, note and résumé. Nothing else.`, `${f}: the form says what the employer sees`);
    t.eq(await s.page.evaluate(() => document.getElementById('js-send-application').disabled), true, `${f}: an empty form cannot be sent`);
    t.eq(await s.text('#js-unready'), 'Add a note and a résumé to send.', `${f}: it says what is still needed`);
    await s.save('apply-form');

    await s.type('#js-q-note', 'I have led a youth ministry for six years.\nI would be glad to talk.');
    t.eq(await s.focused(), '#js-q-note', `${f}: typing the note keeps the keyboard in the note`);
    t.eq(await s.text('#js-unready'), 'Add a résumé to send.', `${f}: what is needed follows what is typed`);
    await s.type('#js-q-replyEmail', reply);
    t.eq(await s.value('#js-q-replyEmail'), reply, `${f}: the reply address can be changed`);

    // A second tab on the same form, for the application the API must refuse later.
    const other = await open(frame, `/role/${role.slug}/apply`, t);
    await other.signIn(email, name);
    await other.until('#js-q-note', 'the form in a second tab');
    await other.type('#js-q-note', 'A second copy of the same application.');
    await other.choose('#js-file', files.pdf);

    s.expect(/status of 422/);
    await s.choose('#js-file', files.picture);
    t.eq(await s.text('.js-file__name'), 'picture.pdf', `${f}: the chosen file is named`);
    t.eq(await s.text('#js-unready'), '', `${f}: nothing more is needed`);
    await s.press('#js-send-application', { wait: 300 });
    await s.until(() => !document.getElementById('js-err-resume')?.hidden, 'the wrong file to be refused');
    const wrong = await s.text('#js-err-resume');
    t.match(wrong, /PDF or a Word document/, `${f}: a picture named .pdf is refused in the API's words`);
    t.eq(await s.page.evaluate(() => {
      const error = document.getElementById('js-err-resume');
      return error.previousElementSibling?.id === 'js-file-input' && error.closest('.js-apply').querySelector('#js-q-resume-row').compareDocumentPosition(error) === Node.DOCUMENT_POSITION_FOLLOWING;
    }), true, `${f}: the refusal is beside the résumé`);
    t.eq(await s.inView('#js-err-resume'), true, `${f}: the refusal is in view`);
    t.eq(await s.value('#js-q-note'), 'I have led a youth ministry for six years.\nI would be glad to talk.', `${f}: the note typed is still there`);
    t.eq(await s.value('#js-q-replyEmail'), reply, `${f}: the reply address typed is still there`);
    t.eq((await s.probe()).step, 'form', `${f}: a refused application stays on the form`);
    await s.save('apply-refused');

    await s.press('#js-file-remove');
    t.ok(await s.exists('#js-file'), `${f}: "Remove" offers the file picker again`);
    t.eq(await s.page.evaluate(() => document.getElementById('js-err-resume').hidden), true, `${f}: removing the file clears its refusal`);
    await s.choose('#js-file', files.large);
    await s.press('#js-send-application', { wait: 300 });
    await s.until(() => !document.getElementById('js-err-resume')?.hidden, 'the large file to be refused', 30000);
    t.match(await s.text('#js-err-resume'), /5 MB/, `${f}: a file over 5 MB is refused beside the résumé`);
    t.ok(await s.text('#js-err-resume') !== wrong, `${f}: the two refusals say different things`);

    await s.press('#js-file-remove');
    await s.choose('#js-file', files.pdf);
    await s.press('#js-send-application', { wait: 300 });
    await s.until(() => window.__probe().step === 'sent', 'the application to be sent');
    t.eq(await s.text('#js-sheet .js-h1'), 'Application sent', `${f}: the confirmation is shown`);
    t.match(await s.text('#js-sheet'), new RegExp(`they will email you at ${reply.replace(/[.+]/g, '\\$&')}\\.`), `${f}: the confirmation names the reply address given`);
    await s.save('apply-sent');

    const events = await s.events();
    t.eq(events.filter((e) => e.name === 'job_apply_started').map((e) => e.slug), [role.slug], `${f}: job_apply_started is sent once, with the role`);
    t.eq(events.filter((e) => e.name === 'job_question_shown' && e.form === 'apply').map((e) => e.question),
      [...(wantsFaith ? ['faith'] : []), 'note', 'replyEmail', 'resume'], `${f}: job_question_shown is sent for each question drawn`);

    await s.press('#js-see-applied', { wait: 500 });
    await s.until('#js-listwrap .js-row', 'the list of roles applied for');
    p = await s.probe();
    t.eq([p.screen, p.step], ['applied', 'list'], `${f}: the confirmation leads to "Roles you applied for"`);
    t.match(await s.text(`#js-listwrap .js-row[data-role="${role.slug}"]`), new RegExp(`^${role.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} Applied ${today()} `), `${f}: the role is listed with the day it was sent`);
    if (s.phone) {
      t.eq(p.openId, null, `${f}: the list is shown before any role`);
      await s.save('applied-list');
      await s.press(`#js-listwrap .js-row[data-role="${role.slug}"]`, { wait: 400 });
    }
    await s.until('.js-applied', 'the role beside the list');
    p = await s.probe();
    t.eq([p.screen, p.openId, p.address], ['applied', role.slug, `/applied?role=${role.slug}`], `${f}: a row opens the role, and the address says so`);
    t.eq(await s.text('.js-applied__say'), `You applied on ${today()}`, `${f}: the role says "You applied on" and the day`);
    t.match(await s.text('.js-applied__more'), /has your note and Suite Resume\.pdf\./, `${f}: it names the résumé that was sent`);
    t.ok(!await s.exists('#js-apply') && !await s.exists('#js-apply-foot'), `${f}: an applied role offers no second apply`);
    await s.save('applied');

    await s.goto(`/role/${role.slug}`);
    await s.until('.js-applied', '"You applied" after a reload');
    t.eq(await s.text('.js-applied__say'), `You applied on ${today()}`, `${f}: a reload still says "You applied"`);
    t.ok(!await s.exists('#js-apply') && !await s.exists('#js-apply-foot'), `${f}: after a reload there is still no apply`);
    await s.goto(`/role/${role.slug}/apply`);
    await s.until(() => window.__probe().screen === 'browse', 'the apply address to give way to the role');
    p = await s.probe();
    t.eq([p.screen, p.address, p.openId], ['browse', `/role/${role.slug}`, role.slug], `${f}: the apply address of an applied role shows the role`);

    other.expect(/status of 409/);
    await other.press('#js-send-application', { wait: 300 });
    await other.until(() => window.__probe().screen === 'browse' && !!document.querySelector('.js-applied'), 'the second application to be refused');
    t.eq(await other.text('.js-applied__say'), `You applied on ${today()}`, `${f}: a second application is refused, and the role says when the first was sent`);
    t.eq((await api('GET', '/me/job-applications', { token: (await person(email, name)).token })).body.items.length, 1, `${f}: the API holds one application, not two`);
    await other.close();
  } finally {
    await s.close();
    files.remove();
  }
}

const GROUPS = {};

GROUPS.desktop = (t) => journey(t, 'desktop', true);
GROUPS.phone = (t) => journey(t, 'phone', false);
GROUPS.narrow = (t) => journey(t, 'narrow', true);

/* A role that has left the board is shown from the application's own copy, and opens nothing. */
GROUPS.unlisted = async (t) => {
  const employer = await person(`${unique('owner')}@example.org`, 'Suite Owner');
  const seeker = { email: `${unique('gone')}@example.org`, name: 'Suite Applicant' };
  const kept = await publish(employer, roleBody(unique('Stays Listed Church'), 'Organist Who Stays'));
  const gone = await publish(employer, roleBody(unique('Closes Church'), 'Sexton Who Goes'));
  const who = await person(seeker.email, seeker.name);
  await applyOverApi(who, kept.slug, pdfBytes(), 'cv.pdf');
  await applyOverApi(who, gone.slug, pdfBytes(), 'cv.pdf');
  await api('POST', `/jobs/${gone.id}/close`, { token: employer.token });

  for (const frame of ['desktop', 'phone', 'narrow']) {
    const s = await open(frame, '/applied', t);
    t.eq((await s.probe()).step, 'signin', `${frame}: the list asks for sign-in`);
    if (s.phone) t.ok(!await s.exists('#js-listwrap .js-prose'), `${frame}: the sign-in step shows the panel and not the left column`);
    await s.signIn(seeker.email, seeker.name);
    await s.until('#js-listwrap .js-list', 'the list');
    t.eq(await s.page.evaluate(() => [...document.querySelectorAll('#js-listwrap .js-item > *')].map((el) => el.tagName)), ['DIV', 'BUTTON'], `${frame}: newest first, the role that left is not a control and the listed one is`);
    t.match(await s.text('#js-listwrap .js-row--static'), /^Sexton Who Goes Applied .* No longer listed\.$/, `${frame}: the role that left is shown from the application, and says it is no longer listed`);
    const before = (await s.probe()).address;
    await s.page.evaluate(() => document.querySelector('#js-listwrap .js-row--static').click());
    await s.settle(200);
    t.eq((await s.probe()).address, before, `${frame}: pressing the role that left opens nothing`);
    if (!s.phone) t.eq((await s.probe()).openId, kept.slug, `${frame}: the listed role opens beside the list`);
    await s.save('applied-unlisted');
    await s.close();
  }
};

/* The employer opening its own role is not offered Apply. */
GROUPS.own = async (t) => {
  const owner = { email: `${unique('own')}@example.org`, name: 'Suite Employer' };
  const role = await publish(await person(owner.email, owner.name), roleBody(unique('Own Role Church'), 'Verger'));
  for (const frame of ['desktop', 'phone', 'narrow']) {
    const s = await open(frame, '/posted', t);
    await s.signIn(owner.email, owner.name);
    await s.goto(`/role/${role.slug}`);
    await s.until('.js-applied', 'the role to know its owner');
    t.eq(await s.text('.js-applied__say'), 'This is your role', `${frame}: the owner is told the role is theirs`);
    t.ok(!await s.exists('#js-apply') && !await s.exists('#js-apply-foot'), `${frame}: the owner is not offered Apply`);
    await s.save('own-role');
    await s.goto(`/role/${role.slug}/apply`);
    await s.until(() => window.__probe().screen === 'browse', 'the apply address to give way to the role');
    t.eq((await s.probe()).address, `/role/${role.slug}`, `${frame}: the owner's apply address shows the role`);
    await s.press('#js-own-applications', { wait: 400 });
    const p = await s.probe();
    // The board's own state (the role that was open) rides along in the query.
    t.eq([p.screen, p.address.split('?')[0]], ['posted', `/posted/${role.id}`], `${frame}: "See its applications" leads to the role's applications`);
    t.eq(await s.text('#js-sheet .js-h1'), 'Verger', `${frame}: the applications are that role's`);
    await s.close();
  }
};

/* Sign out, and delete the account behind a dialog that says what goes. */
GROUPS.account = async (t) => {
  for (const frame of ['desktop', 'phone', 'narrow']) {
    const email = `${unique('leaving')}@example.org`;
    const s = await open(frame, '/applied', t);
    await s.signIn(email, 'Leaving Soon');
    await s.until('#js-account', 'the account');
    t.eq(await s.text('.js-account__who'), 'Signed in as Leaving Soon', `${frame}: the list says who is signed in`);
    await s.press('#js-sign-out', { wait: 500 });
    await s.until('#js-devsign-email', 'the panel after signing out');
    t.eq((await s.probe()).step, 'signin', `${frame}: signing out asks for sign-in again`);

    await s.signIn(email, 'Leaving Soon');
    await s.until('#js-delete-account', 'the account again');
    await s.press('#js-delete-account');
    t.eq(await s.text('#js-dialog-title'), 'Delete your account?', `${frame}: deleting asks first`);
    t.eq(await s.texts('#js-dialog li'), ['the applications you sent, with their résumés', 'the roles you posted', 'the applications sent to those roles, with their résumés'], `${frame}: the dialog says what is deleted`);
    t.eq(await s.focused(), '#js-delete-cancel', `${frame}: the keyboard starts on "Keep account"`);
    t.eq(await s.page.evaluate(() => document.getElementById('js-left').inert && document.getElementById('js-right').inert), true, `${frame}: nothing behind the dialog can be pressed`);
    await s.save('delete-account');
    await s.key('Escape');
    t.ok(!await s.exists('#js-dialog'), `${frame}: Escape closes the dialog`);
    t.eq(await s.focused(), '#js-delete-account', `${frame}: and the keyboard goes back to "Delete account"`);
    t.eq((await api('POST', '/auth/sessions', { body: { provider: 'dev', idToken: `${email}|Leaving Soon` } })).body.isNewUser, false, `${frame}: the account is still there`);

    await s.press('#js-delete-account');
    await s.press('#js-delete-confirm', { wait: 400 });
    await s.until('#js-delete-done', 'the account to be deleted');
    t.eq(await s.text('#js-dialog-title'), 'Your account is deleted', `${frame}: the dialog says it is done`);
    await s.press('#js-delete-done', { wait: 400 });
    t.eq((await s.probe()).screen, 'browse', `${frame}: and leads back to the board`);
    t.eq((await api('POST', '/auth/sessions', { body: { provider: 'dev', idToken: `${email}|Leaving Soon` } })).body.isNewUser, true, `${frame}: the API no longer knows the account`);
    await s.goto('/applied');
    t.eq((await s.probe()).step, 'signin', `${frame}: the page is signed out`);
    await s.close();
  }
};

main('apply-test', GROUPS);
