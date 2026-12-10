#!/usr/bin/env node
/*
 * The applying suite: applying through sign-in to "Application sent", "Roles
 * you applied for", the role page's facts and lists, a role of one's own and
 * the account menu, asserted by real presses against the dev server and a
 * Development API. Read tools/HARNESS.md first.
 *
 *   node tools/apply-test.mjs                 every group
 *   node tools/apply-test.mjs --group phone   one group
 *   node tools/apply-test.mjs --list          the group names
 *
 * Every run makes its own people (fresh @example.org addresses) and, where it
 * needs a role of its own, its own employer, and deletes them when it ends.
 */

import { STATEMENT } from '../src/data/questions.js';

/* The line under a role's quoted statement, wherever it is drawn (copy-deck.md §0, Round 4). */
const WHO = (organization) => `Steeple’s statement of faith. Every organization on Steeple agrees with it, and ${organization} asks applicants to agree too.`;
import {
  API, agreementsOf, api, applyOverApi, clientAddress, fixtures, mailbox, main, open as openPage, pdfBytes, person, publish, roleBody, signInEdges, sleep, unique,
} from './suite.mjs';

const REGION = ['VA', 'DC', 'MD'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const today = () => `${MONTHS[new Date().getMonth()]} ${new Date().getDate()}`;
const KEPT = 'steeple-jobs-apply-1:';
const NOTE = 'I have led a youth ministry for six years.\nI would be glad to talk.';
const UNREADABLE = 'That file isn’t a PDF or Word document.';
const TOO_LARGE = 'That file is over 5 MB. Choose a smaller one.';
const UNREACHED = 'Couldn’t reach Steeple. Check your connection and try again.';
const title = (s) => s.page.title();
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const applyButton = (s) => (s.phone ? '#js-apply-foot' : '#js-apply');
const isSent = () => window.__probe().step === 'sent';
const hidden = (s, selector) => s.page.evaluate((sel) => document.querySelector(sel)?.hidden ?? true, selector);
const kept = (s) => s.page.evaluate((prefix) => Object.fromEntries(Object.keys(window.sessionStorage).filter((key) => key.startsWith(prefix))
  .map((key) => [key.slice(prefix.length), JSON.parse(window.sessionStorage.getItem(key))])), KEPT);
const posting = (url, req) => req.method() === 'POST' && /\/api\/v1\/jobs\/[^/]+\/applications$/.test(url);
const OTHER_EMAIL = 'Use another email for this application';
const MUST_AGREE = 'To apply, you need to agree with this statement.';
const STATEMENT_CHANGED = 'The statement of faith has changed. Reload the page and read it again.';
/* Where the role page says when the person applied: in the phone's head box, or the desktop's pinned head. */
const appliedSay = (s) => (s.phone ? '.js-applied__say' : '.js-role__day');
const CLOSES_ON = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${iso}T12:00:00Z`));
const POSTED_TODAY = () => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date());

/* How `text` lies in the element at `selector`, read from the text itself whatever its markup:
   the lines it takes and how far the first of them reaches toward the element's right edge. */
const lay = (s, selector, text) => s.page.evaluate((sel, want) => {
  const root = [...document.querySelectorAll(sel)].find((el) => el.getBoundingClientRect().width > 0);
  if (!root) return null;
  const nodes = [];
  let all = '';
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) { nodes.push({ n, at: all.length }); all += n.data; }
  const at = all.indexOf(want);
  if (at < 0) return null;
  const rects = [];
  nodes.forEach(({ n, at: from }) => {
    const start = Math.max(at, from);
    const end = Math.min(at + want.length, from + n.data.length);
    if (start >= end) return;
    const range = document.createRange();
    range.setStart(n, start - from);
    range.setEnd(n, end - from);
    rects.push(...[...range.getClientRects()].filter((r) => r.width > 0));
  });
  const mids = [...new Set(rects.map((r) => Math.round(r.top + r.height / 2)))].sort((a, b) => a - b);
  const lines = mids.filter((mid, i) => i === 0 || mid - mids[i - 1] > 4).length;
  const first = rects.filter((r) => Math.abs(r.top + r.height / 2 - mids[0]) <= 4);
  const box = root.getBoundingClientRect();
  const inner = box.right - parseFloat(getComputedStyle(root).paddingRight);
  return { lines, firstEndsShortBy: Math.round(inner - Math.max(...first.map((r) => r.right))) };
}, selector, text);

/* A row's own shape: its height, and where its pay sits inside it. */
const rowShape = (s, slug) => s.page.evaluate((one) => {
  const row = document.querySelector(`#js-listwrap .js-row[data-role="${one}"]`);
  if (!row) return null;
  const r = row.getBoundingClientRect();
  const pay = row.querySelector('.js-row__pay').getBoundingClientRect();
  return { height: Math.round(r.height), payTop: Math.round(pay.top - r.top), payRight: Math.round(r.right - pay.right) };
}, slug);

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

async function seedRole(wantsFaith) {
  const jobs = (await api('GET', '/jobs')).body.items;
  const role = jobs.find((job) => (job.statementOfFaith === true) === wantsFaith && job.place && !job.isRemote && REGION.includes(job.place.state));
  if (!role) throw new Error('the seed has no role to apply for');
  return role;
}

async function meId(email, name) {
  return (await api('GET', '/me', { token: (await person(email, name)).token })).body.id;
}

/* The applications the page sends, as they leave it. */
function watchPosts(s) {
  const posts = [];
  s.page.on('request', (req) => { if (posting(req.url(), req)) posts.push(req.postData() ?? ''); });
  return posts;
}

/* The parts of every form the page builds from now on, as [name, value], since a file upload's body cannot be read from the request. */
function watchParts(s) {
  return s.page.evaluate(() => {
    window.__parts = [];
    if (FormData.prototype.append.tracked) return;
    const append = FormData.prototype.append;
    FormData.prototype.append = function track(name, value, ...rest) {
      window.__parts.push([name, typeof value === 'string' ? value : value?.name ?? '']);
      return append.call(this, name, value, ...rest);
    };
    FormData.prototype.append.tracked = true;
  });
}
const partsSent = (s) => s.page.evaluate(() => window.__parts ?? []);

/* The statement block of the apply form, as drawn, and what lies between it and the button whose press agrees to it
   (nothing, or the sentence a refused press says there). */
const statementShown = (s) => s.page.evaluate(() => {
  const group = document.querySelector('#js-sheet .js-agree');
  if (!group) return null;
  const quote = group.querySelector('blockquote.js-quote');
  const send = document.getElementById('js-send-application');
  const box = (el) => el.getBoundingClientRect();
  const look = getComputedStyle(quote);
  const who = group.querySelector('.js-statement__who');
  const whoLook = who && getComputedStyle(who);
  const between = [];
  let said = 0;
  for (let el = group.nextElementSibling; el && el !== send; el = el.nextElementSibling) {
    if (el.id === 'js-apply-problem') said = box(el).height;
    else if (box(el).height > 0) between.push(el.id || el.className);
  }
  return {
    quote: quote.textContent,
    ticks: document.querySelectorAll('#js-sheet [role="checkbox"], #js-sheet input[type="checkbox"], [data-act="apply-agree"]').length,
    who: who && {
      text: who.textContent, small: parseFloat(whoLook.fontSize) < parseFloat(look.fontSize) && !/Iowan|Palatino|Georgia/.test(whoLook.fontFamily),
      underQuote: box(who).top >= box(quote).bottom,
    },
    afterResume: box(group).top >= box(document.getElementById('js-q-resume-row')).bottom,
    afterSentence: box(group).top >= box(document.querySelector('.js-sees')).bottom,
    aboveSend: between.length === 0 && box(send).top - box(group).bottom >= 0 && box(send).top - box(group).bottom <= 28 + said,
    send: send.textContent,
    serif: /Iowan|Palatino|Georgia|serif/.test(look.fontFamily) && !/-apple-system/.test(look.fontFamily), rule: look.borderLeftWidth,
  };
});

const AGREE_AND_SEND = 'Agree and send application';

/* Design §17.13: a heading the page focuses for a screen reader draws no ring. */
const landing = (s) => s.page.evaluate(() => {
  const el = document.activeElement;
  return el && el !== document.body ? { heading: /^H[1-3]$/.test(el.tagName) && el.getAttribute('tabindex') === '-1', ring: getComputedStyle(el).outlineStyle !== 'none' } : null;
});

/* What "Application sent" shows of what was sent. */
const sentShown = (s) => s.page.evaluate(() => {
  const box = document.querySelector('#js-sheet .js-apply__sent');
  return box && {
    note: box.querySelector('.js-applied__note')?.innerText ?? null, file: box.querySelector('.js-applied__file')?.innerText ?? null,
    inputs: box.querySelectorAll('input, textarea').length, box: box.matches('.js-applied'),
  };
});

/* "Applied" on a board row (design §17.18): under the pay at the row's right, at the end of the organization's line, which runs the
   row's whole width up to the mark; `fewer`: one line, or fewer than the same words narrowed beside the pay's column as before. */
const appliedTag = (s, slug) => s.page.evaluate((one) => {
  const row = document.querySelector(`#js-listwrap .js-row[data-role="${one}"]`);
  const tag = row?.querySelector('.js-row__tag');
  if (!tag) return null;
  const box = (el) => el.getBoundingClientRect();
  const pay = box(row.querySelector('.js-row__pay'));
  const meta = row.querySelector('.js-row__meta');
  const title = box(row.querySelector('.js-row__title'));
  const rects = [...meta.getClientRects()].filter((r) => r.width > 0);
  const tops = (list) => new Set(list.map((r) => Math.round(r.top))).size;
  const last = rects.at(-1);
  const mark = box(tag);
  const linesAt = (width) => {
    const probe = Object.assign(document.createElement('span'), { className: 'js-row__meta', textContent: meta.textContent });
    Object.assign(probe.style, { display: 'block', position: 'absolute', visibility: 'hidden', width: `${width}px` });
    row.append(probe);
    const range = document.createRange();
    range.selectNodeContents(probe);
    const n = tops([...range.getClientRects()].filter((r) => r.width > 0));
    probe.remove();
    return n;
  };
  const before = linesAt(pay.left - 12 - title.left - Math.max(0, mark.width - pay.width));
  // With the pay in the sans (design §17.20) its column is narrow, so for some lengths the two widths take as many lines.
  const across = linesAt(pay.right - title.left);
  return {
    tag: tag.innerText, underPay: mark.top >= pay.bottom - 1, rightAligned: Math.abs(mark.right - pay.right) <= 1,
    wide: rects.every((r) => r.left >= title.left - 1 && r.right <= pay.right + 1) && (rects.length < 2 || Math.max(...rects.map((r) => r.right)) > pay.left),
    besideOrUnder: Math.round(mark.top) >= Math.round(last.bottom) - 1 || (Math.abs(mark.top - last.top) <= 2 && last.right <= mark.left - 11),
    fewer: tops(rects) === 1 || tops(rects) < before || (tops(rects) === across && across === before),
    metaWhole: getComputedStyle(meta).textOverflow !== 'ellipsis' && !meta.textContent.includes('Applied'),
  };
}, slug);

async function confirmation(to, subject) {
  for (let i = 0; i < 20; i += 1) {
    const mail = (await mailbox()).find((one) => one.to === to && one.subject === subject);
    if (mail) return mail;
    await sleep(500);
  }
  return null;
}

/* Desktop: the head of a role applied for stays pinned, saying when, with what was sent leading the text under it. */
async function pinnedApplied(s, t, f) {
  const head = await s.page.evaluate(() => {
    const top = document.querySelector('#js-sheet .js-role__top');
    const on = top.querySelector('.js-role__on');
    const share = top.querySelector('#js-share');
    const mid = (el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
    const first = document.querySelector('#js-sheet .js-role__main').firstElementChild;
    return {
      parts: [...top.querySelectorAll('.js-back, .js-role__title, .js-role__who, .js-role__on, #js-share')].map((el) => el.className.split(' ')[0] || el.id),
      apart: !!on && !!share && share.getBoundingClientRect().bottom <= on.getBoundingClientRect().top
        && Math.abs(mid(share) - mid(top.querySelector('.js-back'))) <= 2,
      noBoxInHead: !top.querySelector('.js-applied'),
      first: first.matches('.js-applied') && [first.querySelector('.js-applied__note')?.innerText, first.querySelector('.js-applied__file')?.innerText],
    };
  });
  t.eq(head, { parts: ['js-back', 'js-role__title', 'js-role__who', 'js-role__on', 'pill'], apart: true, noBoxInHead: true, first: [NOTE, 'Suite Resume.pdf'] },
    `${f}: the head holds Close with "Copy link" on its line, the title, the employer line and "You applied on"; the note and file lead the text`);
  await s.save('applied');
  await s.page.evaluate(() => { const sheet = document.getElementById('js-sheet'); sheet.scrollTop = sheet.scrollHeight; });
  await s.settle(300);
  const pinned = await s.page.evaluate(() => {
    const sheet = document.getElementById('js-sheet');
    const top = document.querySelector('#js-sheet .js-role__top');
    return { scrolled: sheet.scrollTop > 0, atTop: Math.abs(top.getBoundingClientRect().top - sheet.getBoundingClientRect().top) <= 1, under: top.classList.contains('is-under'),
      fade: getComputedStyle(top, '::after').content !== 'none' };
  });
  t.eq(pinned, { scrolled: true, atTop: true, under: true, fade: true }, `${f}: scrolled to the end, the head stays pinned with its rule and fade`);
  await s.save('applied-scrolled');
  await s.page.evaluate(() => { document.getElementById('js-sheet').scrollTop = 0; });
}

/* The whole journey at one frame size: sign in at Apply, send nothing and be
   told what is missing, be refused twice beside the résumé, send, go back to
   the board, find it under "Roles you applied for", and be told what was sent
   from then on. */
async function journey(t, frame, wantsFaith) {
  const role = await seedRole(wantsFaith);
  const files = fixtures();
  const email = `${unique('apply')}@example.org`;
  const name = 'Suite Seeker';
  const reply = `reply-${email}`;
  const f = frame;
  const s = await open(frame, `/role/${role.slug}`, t);
  const posts = watchPosts(s);
  try {
    t.eq(await s.text(applyButton(s)), 'Apply', `${f}: a signed-out visitor is offered "Apply"`);
    await s.press(applyButton(s));
    let p = await s.probe();
    t.eq([p.screen, p.step, p.address], ['apply', 'signin', `/role/${role.slug}/apply`], `${f}: Apply leads to the apply address, asking for sign-in`);
    t.eq(await s.text('#js-sheet .js-h1'), 'Sign in to apply', `${f}: the screen is headed "Sign in to apply"`);
    t.eq(await s.page.evaluate(() => document.activeElement?.matches('#js-sheet h1') ?? false), true, `${f}: and the heading has the keyboard`);
    t.eq(await title(s), `Apply: ${role.title} at ${role.employer.name} | Steeple`, `${f}: the tab is titled "Apply: {role} at {organization}"`);
    t.match(await s.text('#js-sheet .js-apply__for'), new RegExp(`^${escaped(role.title)} `), `${f}: under it, the role`);
    t.ok(!await s.exists('#js-sheet .js-lead'), `${f}: and no sentence`);
    t.ok(!await s.exists('#js-q-note'), `${f}: the form is not shown before sign-in`);
    if (s.phone) {
      const edges = await signInEdges(s);
      t.eq([edges?.rules, edges?.boxes, edges?.column], [[edges?.rule], [edges?.rule, edges?.rule], edges?.rule],
        `${f}: the sign-in form's rule and its boxes end where the head's rule and the text column do`, edges);
    }
    await s.save('apply-signin');

    await s.signIn(email, name);
    await s.until('#js-q-note', 'the form');
    p = await s.probe();
    t.eq([p.screen, p.step], ['apply', 'form'], `${f}: signing in shows the form in place`);
    t.eq(await s.focused(), '#js-q-note', `${f}: with the keyboard in the note`);
    t.eq(await s.text('#js-sheet .js-h1'), 'Apply', `${f}: the form is headed "Apply"`);
    t.ok(!await s.exists('#js-sheet .js-lead'), `${f}: no "Applying as" line`);
    t.ok(!await s.exists('.js-notice'), `${f}: no statement-of-faith notice`);
    if (wantsFaith) {
      t.eq(await s.texts('#js-sheet .js-label'), ['Your note', 'Résumé', 'Statement of faith'],
        `${f}: the form asks for a note and a résumé, then shows the statement of faith under the plain label "Statement of faith"`);
      t.eq(await statementShown(s), {
        quote: STATEMENT.text, ticks: 0, who: { text: WHO(role.employer.name), small: true, underQuote: true },
        afterResume: true, afterSentence: true, aboveSend: true, send: AGREE_AND_SEND, serif: true, rule: '3px',
      }, `${f}: no tick; the statement in full as a quotation, the role page's line under it in the small face, after the sentence and directly above "${AGREE_AND_SEND}"`);
    } else {
      t.eq(await s.texts('#js-sheet .js-label'), ['Your note', 'Résumé'], `${f}: the form asks for a note and a résumé`);
      t.ok(!await s.exists('#js-sheet .js-agree') && !await s.exists('#js-q-statement') && !/statement/i.test(await s.text('#js-sheet')),
        `${f}: a role that does not ask draws no statement and no tick`);
      t.eq(await s.text('#js-send-application'), 'Send application', `${f}: and its button is "Send application"`);
    }
    t.eq(await s.page.evaluate(() => document.getElementById('js-q-note').placeholder), 'A few lines on why this role and what you would bring.', `${f}: the note's placeholder says how much to write`);
    t.eq([await s.text('#js-file'), await s.text('#js-file-kinds')], ['Choose a file', 'PDF or Word'], `${f}: "Choose a file" with "PDF or Word" beside it`);
    t.ok(!await s.exists('#js-q-name'), `${f}: an account with a real name is not asked for one`);
    t.eq(await s.text('.js-sees'), `${role.employer.name} sees your name, ${email}, your note and résumé. Nothing else.`, `${f}: one sentence says what the employer receives, with the address`);
    t.ok(!await s.exists('#js-q-replyEmail'), `${f}: the reply address is not an input until asked for`);
    t.eq((await lay(s, '.js-sees', email))?.lines, 1, `${f}: the address is on one line`);
    t.eq(await s.text('#js-change-email'), OTHER_EMAIL, `${f}: "${OTHER_EMAIL}" sits under the sentence`);
    t.ok(!await s.exists('.js-privacy') && !await s.exists('#js-unready'), `${f}: no second privacy line and no "still needed" sentence`);
    t.eq(await s.page.evaluate(() => document.getElementById('js-send-application').disabled), false, `${f}: Send can always be pressed`);
    await s.save('apply-form');

    await s.press('#js-send-application', { wait: 300 });
    t.eq([await s.text('#js-err-note'), await s.text('#js-err-resume'), await s.exists('#js-err-statement'), await hidden(s, '#js-apply-problem')],
      ['Write a note.', 'Add your résumé.', false, true], `${f}: Send with nothing filled in says what is missing beside each field, and nothing about the statement`);
    t.eq(await s.focused(), '#js-q-note', `${f}: and puts the keyboard in the first`);
    t.eq([posts.length, (await s.probe()).step], [0, 'form'], `${f}: and sends nothing`);
    await s.save('apply-missing');

    await s.type('#js-q-note', NOTE);
    t.eq(await s.focused(), '#js-q-note', `${f}: typing the note keeps the keyboard in the note`);
    t.ok(await hidden(s, '#js-err-note'), `${f}: a note typed takes its sentence away`);
    await s.press('#js-change-email', { wait: 200 });
    t.eq(await s.focused(), '#js-q-replyEmail', `${f}: "${OTHER_EMAIL}" opens the address for typing`);
    t.eq(await s.value('#js-q-replyEmail'), email, `${f}: filled in from the account`);
    t.eq(await s.text('label[for="js-q-replyEmail"]'), 'Reply email', `${f}: under the label "Reply email"`);
    t.eq(await s.text('.js-sees'), `${role.employer.name} sees your name, email address, note and résumé. Nothing else.`, `${f}: the sentence then names no address`);
    await s.type('#js-q-replyEmail', reply);
    t.eq(await s.value('#js-q-replyEmail'), reply, `${f}: the reply address can be changed`);

    // A second tab on the same form, for the application the API must refuse later.
    const other = await open(frame, `/role/${role.slug}/apply`, t);
    await other.signIn(email, name);
    await other.until('#js-q-note', 'the form in a second tab');
    await other.type('#js-q-note', 'A second copy of the same application.');
    await other.choose('#js-file', files.pdf);

    // Design §17.12: a file the API would refuse is refused as it is chosen, and is not kept.
    for (const [file, said, kind] of [[files.picture, UNREADABLE, 'a picture named .pdf'], [files.large, TOO_LARGE, 'a file over 5 MB']]) {
      const before = posts.length;
      await s.choose('#js-file', file);
      await s.until(() => !document.getElementById('js-err-resume')?.hidden, `${kind} to be refused`);
      t.eq(await s.text('#js-err-resume'), said, `${f}: ${kind} is refused as it is chosen, in the deck's words`);
      t.eq([await s.exists('#js-file'), await s.exists('.js-file__name')], [true, false], `${f}: ${kind} is not kept; "Choose a file" is back`);
      t.eq(await s.focused(), '#js-file', `${f}: with the keyboard on it`);
      t.eq(posts.length - before, 0, `${f}: ${kind} is not uploaded`);
      t.eq(await s.page.evaluate(() => document.getElementById('js-err-resume').previousElementSibling?.id), 'js-file-input', `${f}: the refusal is beside the résumé`);
      t.eq(await s.inView('#js-err-resume'), true, `${f}: the refusal is in view`);
      t.eq([await s.value('#js-q-note'), await s.value('#js-q-replyEmail'), (await s.probe()).step], [NOTE, reply, 'form'], `${f}: the note and address are kept, on the form`);
    }
    t.eq(await s.page.evaluate(() => document.getElementById('js-file-input').accept), '.pdf,.doc,.docx', `${f}: the picker still offers only PDF and Word files`);
    await s.save('apply-refused');

    await s.choose('#js-file', files.pdf);
    t.eq(await s.text('.js-file__name'), 'Suite Resume.pdf', `${f}: the chosen file is named`);
    t.eq(await s.page.evaluate(() => {
      const shown = getComputedStyle(document.querySelector('.js-file__name'));
      const typed = getComputedStyle(document.getElementById('js-q-note'));
      return shown.fontSize === typed.fontSize && shown.fontFamily === typed.fontFamily;
    }), true, `${f}: in the form's own text size and face`);
    t.ok(await hidden(s, '#js-err-resume'), `${f}: a file accepted takes the refusal away`);
    await watchParts(s);
    const before = posts.length;
    s.rules.push({ once: true, match: posting, delay: 1500 });
    await s.press('#js-send-application', { wait: 200 });
    t.eq(await s.text('#js-send-application'), 'Sending', `${f}: while it goes, the button reads "Sending"`);
    await s.press('#js-send-application', { wait: 100 });
    await s.until(isSent, 'the application to be sent');
    t.eq(posts.length - before, 1, `${f}: two presses of "${wantsFaith ? AGREE_AND_SEND : 'Send application'}" send one request`);
    t.eq(await s.text('#js-sheet .js-h1'), 'Application sent', `${f}: the confirmation is shown`);
    t.eq(await s.focused(), '#js-sent-title', `${f}: and takes the focus, so it is announced`);
    t.eq(await landing(s), { heading: true, ring: false }, `${f}: with no ring drawn around it`);
    t.eq(await title(s), 'Application sent | Steeple', `${f}: the tab is titled "Application sent"`);
    const versions = (await partsSent(s)).filter(([part]) => part === 'statementVersion').map(([, value]) => value);
    t.eq(versions, wantsFaith ? [STATEMENT.version] : [], wantsFaith ? `${f}: the application carries statementVersion ${STATEMENT.version}` : `${f}: a role that does not ask is sent no statementVersion`);
    const sentWords = `${role.employer.name} has your application and will email ${reply} if they want to talk. Steeple sent a confirmation to ${email}.`;
    t.eq(await s.texts('#js-sheet .js-lead'), [sentWords], `${f}: "Application sent" names the reply address given and the account's address the confirmation went to`);
    t.eq((await lay(s, '#js-sheet .js-lead', reply))?.lines, 1, `${f}: the address is on one line`);
    t.eq(await sentShown(s), { note: NOTE, file: 'Suite Resume.pdf', inputs: 0, box: true }, `${f}: then what was sent, the note and the file's name, as plain text in the role page's box`);
    t.eq(await s.texts('#js-sheet button'), ['Edit', 'Withdraw', 'Browse roles', 'Roles you applied for'],
      `${f}: Edit and Withdraw under what was sent (design §17.15), one button, "Browse roles", and the quiet link "Roles you applied for" last`);
    t.eq(await kept(s), {}, `${f}: nothing of the application is left in the tab's storage`);
    await s.save('apply-sent');

    const mail = await confirmation(email, `Application sent: ${role.title} at ${role.employer.name}`);
    if (t.ok(!!mail, `${f}: Steeple emails the account's address "Application sent: {role} at {organization}"`)) {
      const links = mail.textBody.match(/https?:\/\/\S+/g) ?? [];
      const leadsTo = (link) => { const url = new URL(link); return url.searchParams.get('goto') ?? url.pathname; };
      t.eq(links.map(leadsTo), [`/role/${role.slug}`], `${f}: with one link, which leads to the role`);
    }

    const events = await s.events();
    t.eq(events.filter((e) => e.name === 'job_apply_started').map((e) => e.slug), [role.slug], `${f}: job_apply_started is sent once, with the role`);
    t.eq(events.filter((e) => e.name === 'job_question_shown' && e.form === 'apply').map((e) => e.question),
      wantsFaith ? ['note', 'resume', 'statement', 'replyEmail'] : ['note', 'resume', 'replyEmail'], `${f}: job_question_shown for what the form asked, and the reply address once it was opened`);

    await s.press('#js-apply-done', { wait: 500 });
    p = await s.probe();
    t.eq([p.screen, p.openId, p.address.split('?')[0]], ['browse', null, '/'], `${f}: "Browse roles" goes to the board`);
    t.eq(await appliedTag(s, role.slug), { tag: 'Applied', underPay: true, rightAligned: true, wide: true, besideOrUnder: true, fewer: true, metaWhole: true },
      `${f}: the role's row says "Applied" at the right of its second line, under the pay`);
    const plain = await open(frame, '/', t);
    const shape = async (one) => {
      const got = await rowShape(one, role.slug);
      return got && { payTop: got.payTop, payRight: got.payRight };
    };
    t.eq(await shape(s), await shape(plain), `${f}: the applied row keeps its pay where it was`);
    await plain.close();
    if (!s.phone) {
      t.eq(await pins(s), 0, `${f}: back on the board no pin stays in the chosen colour, since no role is open (design §17.16)`);
      await s.accountMenu();
      t.eq(await pins(s), 0, `${f}: nor with the account menu open`);
    }
    await s.save('board-applied');

    await s.accountMenu('applied');
    await s.until('#js-listwrap .js-row', 'the list of roles applied for');
    p = await s.probe();
    t.eq([p.screen, p.step], ['applied', 'list'], `${f}: the account menu leads to "Roles you applied for"`);
    const listLanding = await landing(s);
    t.ok(!listLanding?.heading || !listLanding.ring, `${f}: its heading, if it takes the focus, draws no ring`, listLanding);
    t.match(await s.text(`#js-listwrap .js-row[data-role="${role.slug}"]`), new RegExp(`^${escaped(role.title)} .+ Applied ${today()}, not opened yet$`),
      `${f}: the role is listed with the day it was sent, in its status line`);
    t.ok(!await s.exists('#js-listwrap .js-prose') && !await s.exists('#js-applied-browse'), `${f}: the list is its rows, with no paragraph and no "Browse roles"`);
    t.eq(await s.text('#js-applied-back'), 'Browse roles', `${f}: the list begins with "Browse roles"`);
    t.ok(await s.page.evaluate(() => document.getElementById('js-applied-back').getBoundingClientRect().bottom
      <= document.querySelector('#js-head .js-office__title').getBoundingClientRect().top), `${f}: above the list's title`);
    if (s.phone) {
      t.eq(p.openId, null, `${f}: the list is shown before any role`);
      await s.save('applied-list');
      await s.press(`#js-listwrap .js-row[data-role="${role.slug}"]`, { wait: 400 });
    }
    await s.until('.js-applied', 'the role beside the list');
    p = await s.probe();
    t.eq([p.screen, p.openId, p.address], ['applied', role.slug, `/applied?role=${role.slug}`], `${f}: a row opens the role, and the address says so`);
    t.eq(await s.text(appliedSay(s)), `You applied on ${today()}`, `${f}: the role says "You applied on" and the day`);
    t.eq(await s.page.evaluate(() => document.querySelector('.js-applied__note')?.innerText), NOTE, `${f}: then the note as it was written, line breaks and all`);
    t.eq(await s.text('.js-applied__file'), 'Suite Resume.pdf', `${f}: then the résumé's file name`);
    t.ok(!await s.exists('.js-applied__more') && !await s.exists('#js-to-applied'), `${f}: no sentence about what the employer has, and no "Roles you applied for" button`);
    t.ok(!await s.exists('#js-apply') && !await s.exists('#js-apply-foot'), `${f}: an applied role offers no second apply`);
    if (s.phone) {
      const placed = await s.page.evaluate(() => {
        const box = (sel) => document.querySelector(`#js-sheet ${sel}`).getBoundingClientRect();
        const who = box('.js-role__who');
        const sent = box('.js-applied');
        return { inHead: !!document.querySelector('#js-sheet .js-role__top .js-applied'), gap: Math.round(sent.top - who.bottom), aboveFacts: sent.bottom <= box('.js-facts').top };
      });
      t.ok(placed.inHead && placed.gap >= 0 && placed.gap <= 32 && placed.aboveFacts,
        `${f}: "You applied on" is at the top of the role, under the title and employer line, where Apply would be`, placed);
      await s.save('applied');
    } else {
      await pinnedApplied(s, t, f);
    }

    await s.goto('/');
    // The board is drawn before the session and the applications are read again (slowAccount).
    await s.until(() => !!document.querySelector('#js-listwrap .js-row .js-row__tag'), 'the board to mark the role applied for');
    t.eq(await s.page.evaluate((slug) => document.querySelector(`#js-listwrap .js-row[data-role="${slug}"] .js-row__tag`)?.innerText, role.slug), 'Applied', `${f}: after a reload the board still says "Applied"`);
    await s.goto(`/role/${role.slug}`);
    await s.until('.js-applied', '"You applied" after a reload');
    t.eq(await s.text(appliedSay(s)), `You applied on ${today()}`, `${f}: a reload still says "You applied"`);
    t.ok(!await s.exists('#js-apply') && !await s.exists('#js-apply-foot'), `${f}: after a reload there is still no apply`);
    await s.goto(`/role/${role.slug}/apply`);
    await s.until(isSent, '"Application sent" at the apply address after a reload');
    p = await s.probe();
    t.eq([p.screen, p.address, await s.text('#js-sheet .js-h1')], ['apply', `/role/${role.slug}/apply`, 'Application sent'], `${f}: a reload of "Application sent" shows it again`);
    t.eq([await s.texts('#js-sheet .js-lead'), await sentShown(s)], [[sentWords], { note: NOTE, file: 'Suite Resume.pdf', inputs: 0, box: true }],
      `${f}: with its sentences and what was sent, read from the API`);

    other.expect(/status of 409/);
    await other.press('#js-send-application', { wait: 300 });
    await other.until(isSent, 'the second application to be refused');
    t.eq([await other.text('#js-sheet .js-h1'), await sentShown(other)], ['Application sent', { note: NOTE, file: 'Suite Resume.pdf', inputs: 0, box: true }],
      `${f}: a second application the API answers "already applied" shows "Application sent" with what the first one sent`);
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

/* Defects 1 and 4: what is typed survives the way back to the role, a reload
   and history, and belongs to the person who typed it. */
GROUPS.kept = async (t) => {
  const owner = await person(`${unique('kept-owner')}@example.org`, 'Kept Owner');
  const role = await publish(owner, roleBody(unique('Kept Church'), 'Kept note'));
  const files = fixtures();
  try {
    for (const frame of ['phone', 'desktop']) {
      const first = { email: `${unique('kept-first')}@example.org`, name: 'First Person' };
      const second = { email: `${unique('kept-second')}@example.org`, name: 'Second Person' };
      const s = await open(frame, `/role/${role.slug}`, t);
      await s.press(applyButton(s), { wait: 300 });
      await s.signIn(first.email, first.name);
      await s.until('#js-q-note', 'the form');
      await s.type('#js-q-note', NOTE);
      await s.choose('#js-file', files.pdf);
      const read = async () => ({ note: await s.value('#js-q-note'), file: await s.text('.js-file__name') });

      await s.press('#js-back', { wait: 400 });
      await s.until(applyButton(s), 'the role');
      await s.press(applyButton(s), { wait: 400 });
      await s.until('#js-q-note', 'the form again');
      t.eq(await read(), { note: NOTE, file: 'Suite Resume.pdf' }, `${frame}: "Back to the role" then Apply keeps the note and the file`);
      await s.back();
      await s.page.evaluate(() => window.history.forward());
      await s.settle(500);
      t.eq(await read(), { note: NOTE, file: 'Suite Resume.pdf' }, `${frame}: so do browser Back and Forward`);

      const held = await kept(s);
      t.eq(Object.keys(held), [role.slug], `${frame}: the note is kept in the tab under the role`);
      t.eq(held[role.slug], { userId: await meId(first.email, first.name), name: '', note: NOTE, replyEmail: '' }, `${frame}: stamped with the account's id and holding nothing else about the person`);

      await s.press('#js-change-email', { wait: 200 });
      await s.type('#js-q-replyEmail', 'elsewhere@example.org');
      await s.reload();
      await s.until('#js-q-note', 'the form after a reload');
      t.eq(await s.value('#js-q-note'), NOTE, `${frame}: the note survives a reload`);
      t.eq(await s.value('#js-q-replyEmail'), 'elsewhere@example.org', `${frame}: so does the changed reply address, with its input open`);
      t.ok(await s.exists('#js-file') && !await s.exists('.js-file__name'), `${frame}: the file is asked for again`);
      t.ok(await hidden(s, '#js-apply-problem') && await hidden(s, '#js-err-resume'), `${frame}: and nothing else is said about it`);
      await s.save('kept-reload');

      // Defect 1: the person signs out in another tab and somebody else signs in here.
      const other = await open(frame, '/applied', t, { context: s.page.browserContext() });
      await other.until(() => document.getElementById('js').dataset.account === 'in', 'the other tab, signed in');
      await other.signOut();
      await s.page.bringToFront();
      await s.until(() => document.getElementById('js').dataset.account === 'out', 'the first tab to hear the sign-out');
      t.eq(await kept(s), {}, `${frame}: signing out drops the kept note and address`);
      await s.signIn(second.email, second.name);
      await s.until('#js-q-note', 'the form for the second person');
      t.eq({ note: await s.value('#js-q-note'), file: await s.text('.js-file__name'), sees: await s.text('.js-sees') },
        { note: '', file: null, sees: `${role.employer.name} sees your name, ${second.email}, your note and résumé. Nothing else.` },
        `${frame}: the next person sees none of the first person's note, address or file`);
      await other.page.close();

      // A note kept for somebody else, found in the tab, is dropped when this person signs in.
      await s.page.evaluate((key) => window.sessionStorage.setItem(key, JSON.stringify({ userId: 'somebody-else', note: 'NOT YOURS', replyEmail: 'not@yours.example.org' })), KEPT + role.slug);
      await s.signOut();
      await s.page.evaluate((key) => window.sessionStorage.setItem(key, JSON.stringify({ userId: 'somebody-else', note: 'NOT YOURS', replyEmail: 'not@yours.example.org' })), KEPT + role.slug);
      await s.reload();
      await s.signIn(second.email, second.name);
      await s.until('#js-q-note', 'the form once more');
      t.eq([await s.value('#js-q-note'), await kept(s)], ['', {}], `${frame}: a note stamped with another account is neither shown nor kept`);
      await s.close();
    }
  } finally {
    files.remove();
  }
};

/* Applying over the API itself, with or without a statement version. */
async function applyRaw(who, slug, version) {
  const form = new FormData();
  form.append('note', 'Sent by a suite.');
  form.append('replyEmail', who.email);
  form.append('resume', new Blob([pdfBytes()]), 'cv.pdf');
  form.append('extra', '{}');
  if (version !== undefined) form.append('statementVersion', version);
  const response = await fetch(`${API}/api/v1/jobs/${slug}/applications`, {
    method: 'POST', body: form, headers: { authorization: `Bearer ${who.token}`, 'x-forwarded-for': clientAddress() },
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const problemAnswer = (status, code, detail) => ({
  status, contentType: 'application/problem+json', body: JSON.stringify({ status, code, detail, statementVersion: STATEMENT.version }),
});

/* With the button scrolled to the foot of the screen, as a person brings it into view to press it: the whole statement above it,
   uncovered, from its label to the line saying whose it is. */
const agreeOnScreen = (s) => s.page.evaluate(async () => {
  const send = document.getElementById('js-send-application');
  send.scrollIntoView({ block: 'end' });
  await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
  const group = document.querySelector('#js-sheet .js-agree');
  const seen = (el) => {
    const r = el.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + 6, r.top + Math.min(8, r.height / 2));
    return r.top >= 0 && r.bottom <= window.innerHeight && !!at && el.contains(at);
  };
  return { label: seen(group.querySelector('.js-label')), quote: seen(group.querySelector('.js-quote')), who: seen(group.querySelector('.js-statement__who')), send: seen(send) };
});

/* Design §17.17: on a role that asks, the statement sits directly above "Agree and send application", whose one press sends
   statementVersion; nothing about agreeing is kept with the note; the API's two refusals are met where they belong. */
GROUPS.statement = async (t) => {
  const owner = await person(`${unique('sof-owner')}@example.org`, 'Statement Owner');
  const employer = unique('The Episcopal Parish of Saint Bartholomew the Apostle and All Saints');
  const role = await publish(owner, roleBody(employer, 'Statement role', { statementOfFaith: true }));
  const files = fixtures();
  try {
    const direct = await person(`${unique('sof-api')}@example.org`, 'Direct Seeker');
    const missing = await applyRaw(direct, role.slug);
    t.eq([missing.status, missing.body?.code, missing.body?.statementVersion, missing.body?.detail], [422, 'affirmation_required', STATEMENT.version, MUST_AGREE],
      'the API refuses an application with no statementVersion to a role that asks: 422 affirmation_required');
    const old = await applyRaw(direct, role.slug, '2025-01-01');
    t.eq([old.status, old.body?.code, old.body?.statementVersion, old.body?.detail], [400, 'invalid_statement', STATEMENT.version, STATEMENT_CHANGED],
      'and one with another version: 400 invalid_statement');

    for (const frame of ['desktop', 'phone']) {
      const seeker = { email: `${unique('sof')}@example.org`, name: 'Statement Seeker' };
      const s = await open(frame, `/role/${role.slug}`, t);
      const posts = watchPosts(s);
      await s.press(applyButton(s), { wait: 300 });
      await s.signIn(seeker.email, seeker.name);
      await s.until('#js-q-statement', 'the form with the statement');
      t.eq(await s.page.evaluate(() => {
        const line = document.querySelector('#js-sheet .js-agree .js-statement__who');
        const lines = Math.round(line.getBoundingClientRect().height / parseFloat(getComputedStyle(line).lineHeight));
        return {
          label: document.getElementById('js-q-statement-label').textContent, text: line.textContent,
          whole: line.scrollWidth <= line.clientWidth && getComputedStyle(line).textOverflow !== 'ellipsis', wraps: lines > 1,
        };
      }), { label: 'Statement of faith', text: WHO(employer), whole: true, wraps: true }, `${frame}: a long organization's name wraps in the line under the statement, whole`);
      t.eq((await statementShown(s))?.aboveSend, true, `${frame}: directly above "${AGREE_AND_SEND}"`);
      t.eq(await agreeOnScreen(s), { label: true, quote: true, who: true, send: true }, `${frame}: with the button brought to the foot of the screen, the whole statement is on screen above it`);
      if (s.phone) {
        await s.page.setViewport({ width: 390, height: 450, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
        await s.page.focus('#js-q-note');
        await s.settle(200);
        t.eq(await agreeOnScreen(s), { label: true, quote: true, who: true, send: true }, `${frame}: and at 390×450, a phone with its keyboard up`);
        await s.page.evaluate(() => document.activeElement?.blur());
        await s.page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
        await s.settle(200);
      }
      await s.type('#js-q-note', NOTE);
      await s.choose('#js-file', files.pdf);
      t.eq((await kept(s))[role.slug], { userId: await meId(seeker.email, seeker.name), name: '', note: NOTE, replyEmail: '' },
        `${frame}: the note is kept under the role and the account, with nothing about agreeing`);
      await s.press('#js-back', { wait: 400 });
      await s.until(applyButton(s), 'the role');
      await s.press(applyButton(s), { wait: 400 });
      await s.until('#js-q-statement', 'the form again');
      t.eq([await s.value('#js-q-note'), await s.text('#js-send-application')], [NOTE, AGREE_AND_SEND], `${frame}: "Back to the role" then Apply keeps the note, and the statement and its button`);

      // A page older than the statement: the API refuses the version it holds, and a reload agrees to the statement it then shows.
      await watchParts(s);
      s.expect(/status of 400/);
      s.rules.push({ once: true, match: posting, answer: problemAnswer(400, 'invalid_statement', STATEMENT_CHANGED) });
      await s.press('#js-send-application', { wait: 300 });
      await s.until(() => !document.getElementById('js-apply-problem')?.hidden, 'the whole-form refusal');
      t.eq(await s.text('#js-apply-problem'), STATEMENT_CHANGED, `${frame}: the API's 400 invalid_statement shows its own sentence where the form's other failures show`);
      t.eq([(await s.probe()).step, await s.value('#js-q-note'), await s.text('.js-file__name'), await s.text('#js-send-application'), posts.length],
        ['form', NOTE, 'Suite Resume.pdf', AGREE_AND_SEND, 1], `${frame}: after one request, and everything typed is kept`);
      t.eq((await partsSent(s)).filter(([part]) => part === 'statementVersion').map(([, value]) => value), [STATEMENT.version],
        `${frame}: that press of "${AGREE_AND_SEND}" carried the statement shown, ${STATEMENT.version}`);
      await s.save('statement-changed');
      await s.reload();
      await s.until('#js-q-statement', 'the form after a reload');
      t.eq([await s.value('#js-q-note'), await hidden(s, '#js-apply-problem'), await s.text('#js-sheet .js-agree .js-quote')], [NOTE, true, STATEMENT.text],
        `${frame}: a reload shows the current statement, the note kept and nothing said`);
      await s.choose('#js-file', files.pdf);
      await watchParts(s);
      await s.press('#js-send-application', { wait: 300 });
      await s.until(isSent, 'the application to be sent');
      t.eq([posts.length, (await partsSent(s)).filter(([part]) => part === 'statementVersion').map(([, value]) => value)], [2, [STATEMENT.version]],
        `${frame}: one press of "${AGREE_AND_SEND}" sends one request, carrying statementVersion ${STATEMENT.version}`);
      const stored = (await api('GET', '/me/job-applications', { token: (await person(seeker.email, seeker.name)).token })).body.items;
      t.eq(stored.map((one) => one.job.slug), [role.slug], `${frame}: and the API holds the application`);

      // A role that comes to ask after the form was drawn: the API's 422 shows the statement, and the next press agrees to it.
      const late = await publish(owner, roleBody(unique('Late Asking Church'), 'Late statement role'));
      await s.goto(`/role/${late.slug}/apply`);
      await s.until('#js-q-note', 'the form for a role that does not ask');
      t.eq([await s.exists('#js-q-statement'), await s.text('#js-send-application')], [false, 'Send application'], `${frame}: a role that does not ask has no statement and "Send application"`);
      await s.type('#js-q-note', NOTE);
      await s.choose('#js-file', files.pdf);
      await api('PATCH', `/jobs/${late.id}`, { token: owner.token, body: { statementOfFaith: true } });
      await watchParts(s);
      s.expect(/status of 422/);
      const before = posts.length;
      await s.press('#js-send-application', { wait: 300 });
      await s.until(() => !document.getElementById('js-apply-problem')?.hidden, 'the refusal for want of agreeing');
      t.eq([(await partsSent(s)).some(([part]) => part === 'statementVersion'), posts.length - before], [false, 1], `${frame}: that press sent one request with no statementVersion`);
      t.eq([await s.text('#js-apply-problem'), await s.text('#js-send-application'), await s.focused(), (await statementShown(s))?.aboveSend],
        [MUST_AGREE, AGREE_AND_SEND, '#js-q-statement', true],
        `${frame}: the API's 422 affirmation_required draws the statement above "${AGREE_AND_SEND}", says "${MUST_AGREE}" and puts the keyboard on the statement`);
      t.eq([(await s.probe()).step, await s.value('#js-q-note'), await s.text('.js-file__name')], ['form', NOTE, 'Suite Resume.pdf'], `${frame}: and keeps the form`);
      await s.save('statement-asked-late');
      await watchParts(s);
      await s.press('#js-send-application', { wait: 300 });
      await s.until(isSent, 'the late application to be sent');
      t.eq([posts.length - before, (await partsSent(s)).filter(([part]) => part === 'statementVersion').map(([, value]) => value)], [2, [STATEMENT.version]],
        `${frame}: "${AGREE_AND_SEND}" then sends it with statementVersion, in one request`);

      await s.goto(`/role/${role.slug}`);
      await s.signOut();
      t.eq(await kept(s), {}, `${frame}: signing out leaves nothing of the application in the tab`);
      await s.close();
    }
  } finally {
    files.remove();
  }
};

/* Design §17.17: an organization whose name holds its town keeps the town in its line, "Calvary Chapel of Ashburn, Ashburn, VA",
   on the board's row, the role page, the API's printed page and the apply form alike. */
GROUPS.townKept = async (t) => {
  const owner = await person(`${unique('town-owner')}@example.org`, 'Town Owner');
  const name = `Calvary Chapel of Ashburn ${unique('x').slice(-6)}`;
  const role = await publish(owner, roleBody(name, 'Town kept role', { place: { town: 'Ashburn', state: 'VA' } }));
  const line = `${name}, Ashburn,\u00a0VA`;
  for (const frame of ['desktop', 'phone']) {
    const s = await open(frame, '/?at=near:town:ashburn-va', t);
    await s.until(`#js-listwrap .js-row[data-role="${role.slug}"]`, 'the row');
    t.eq((await s.page.evaluate((slug) => document.querySelector(`#js-listwrap .js-row[data-role="${slug}"] .js-row__meta`)?.textContent, role.slug)), line,
      `${frame}: the board's row says "{Organization}, Ashburn, VA" though the name ends with the town`);
    await s.goto(`/role/${role.slug}`);
    await s.until(() => document.getElementById('js-sheet')?.getAttribute('data-key') !== 'printed-role' && !!document.querySelector('#js-sheet .js-role__who'), 'the app\'s role');
    const printed = await s.page.evaluate(async (slug) => new DOMParser().parseFromString(await (await fetch(`/role/${slug}`)).text(), 'text/html')
      .querySelector('.js-role__who')?.textContent, role.slug);
    t.eq([await s.page.evaluate(() => document.querySelector('#js-sheet .js-role__who')?.textContent), printed], [line, line],
      `${frame}: so do the role page and the API's printed page`);
    await s.goto(`/role/${role.slug}/apply`);
    await s.signIn(`${unique('town')}@example.org`, 'Town Seeker');
    await s.until('#js-q-note', 'the form');
    t.eq(await s.page.evaluate(() => document.querySelector('#js-sheet .js-apply__for span')?.textContent), line, `${frame}: and the apply form`);
    await s.close();
  }
};

/* A role applied for, in a row on the board: "Applied" under the pay at the end of the employer line, which keeps the row's width. */
GROUPS.row = async (t) => {
  const owner = await person(`${unique('row-owner')}@example.org`, 'Row Owner');
  const employer = unique('The Episcopal Parish of Saint Bartholomew the Apostle and All Saints');
  const role = await publish(owner, roleBody(employer, 'Row role', { pay: { min: 52000, period: 'year' } }));
  const seeker = { email: `${unique('row')}@example.org`, name: 'Row Seeker' };
  await applyOverApi(await person(seeker.email, seeker.name), role.slug, pdfBytes(), 'cv.pdf');
  for (const frame of ['phone', 'desktop']) {
    const s = await open(frame, '/', t);
    await s.signIn(seeker.email, seeker.name);
    await s.until(() => !!document.querySelector('#js-listwrap .js-row.is-applied'), 'the applied row');
    await s.page.evaluate((slug) => document.querySelector(`#js-listwrap .js-row[data-role="${slug}"]`)?.scrollIntoView({ block: 'center' }), role.slug);
    await s.settle(200);
    t.eq(await appliedTag(s, role.slug), { tag: 'Applied', underPay: true, rightAligned: true, wide: true, besideOrUnder: true, fewer: true, metaWhole: true },
      `${frame}: "Applied" under the pay at the row's right; the employer line runs under the pay up to the mark, in fewer lines than beside the pay's column where the two widths differ in lines`);
    const meta = await lay(s, `#js-listwrap .js-row[data-role="${role.slug}"] .js-row__meta`, employer);
    t.ok(meta?.lines >= 2, `${frame}: a long employer line wraps onto a further line instead of ending in "…"`, meta);
    const plain = await s.page.evaluate(() => {
      const row = document.querySelector('#js-listwrap .js-row:not(.is-applied)');
      const box = (el) => el.getBoundingClientRect();
      const meta = box(row.querySelector('.js-row__meta'));
      const title = box(row.querySelector('.js-row__title'));
      const pay = box(row.querySelector('.js-row__pay'));
      const look = getComputedStyle(row);
      return {
        tag: !!row.querySelector('.js-row__tag, .js-row__sub'), spans: meta.left === title.left && Math.abs(meta.right - pay.right) <= 1,
        columns: look.gridTemplateColumns.split(' ').length, titleBeside: Math.abs(pay.left - 12 - title.right) <= 1 || title.right <= pay.left - 12,
        rowGap: look.rowGap, padding: [look.paddingTop, look.paddingBottom],
      };
    });
    // Design §17.20: a row is 12 above and below, 4 between its lines.
    t.eq(plain, { tag: false, spans: true, columns: 2, titleBeside: true, rowGap: '4px', padding: ['12px', '12px'] },
      `${frame}: a row not applied for is unchanged: two columns, the title beside the pay, its second line under both`);
    await s.save('row-applied');
    await s.close();
  }
};

/* Defect 11 and audit C4: an answer that never came back, and a re-read that fails as well. */
GROUPS.lost = async (t) => {
  const owner = await person(`${unique('lost-owner')}@example.org`, 'Lost Owner');
  const files = fixtures();
  try {
    for (const [stored, unread] of [[true, false], [true, true], [false, false]]) {
      const role = await publish(owner, roleBody(unique('Lost Church'), stored ? 'Lost answer' : 'Never arrived'));
      const seeker = { email: `${unique('lost')}@example.org`, name: 'Lost Seeker' };
      const s = await open('desktop', `/role/${role.slug}/apply`, t);
      s.expect(/ERR_FAILED|Failed to load|status of 409/);
      s.expect(/applications$|me\/jobs$/);
      await s.signIn(seeker.email, seeker.name);
      await s.until('#js-q-note', 'the form');
      await s.type('#js-q-note', 'A note.');
      await s.choose('#js-file', files.pdf);
      let made = null;
      // The connection drops on the way back, after the API has (or has not) stored it.
      s.rules.push({
        match: posting, once: true, abort: true, delay: stored ? 2000 : 0,
        seen() { if (stored) made = person(seeker.email, seeker.name).then((who) => applyOverApi(who, role.slug, pdfBytes(), 'cv.pdf')); },
      });
      const offline = { match: (url, req) => req.method() === 'GET' && /\/api\/v1\/me\/(jobs|job-applications)$/.test(url), abort: true };
      if (unread) s.rules.push(offline);
      await s.press('#js-send-application', { wait: 200 });
      if (unread) {
        await s.until(() => !document.getElementById('js-apply-problem')?.hidden, 'the sentence', 15000);
        await made;
        t.eq(await s.text('#js-apply-problem'), UNREACHED, 'when the answer and the re-read both fail, the page says it couldn’t reach Steeple, not that nothing was sent');
        t.eq([(await s.probe()).step, await s.value('#js-q-note')], ['form', 'A note.'], 'and keeps the form');
        s.rules.splice(s.rules.indexOf(offline), 1);
        await s.press('#js-send-application', { wait: 200 });
        await s.until(isSent, '"Application sent" after Send again', 15000);
        t.eq([await s.text('#js-sheet .js-h1'), await s.focused()], ['Application sent', '#js-sent-title'], 'a second Send the API answers "already applied" shows "Application sent"');
        t.eq((await api('GET', '/me/job-applications', { token: (await person(seeker.email, seeker.name)).token })).body.items.length, 1, 'and the API holds one application');
      } else if (stored) {
        await s.until(isSent, '"Application sent" after the answer was lost', 15000);
        await made;
        t.eq(await s.text('#js-sheet .js-h1'), 'Application sent', 'an application the API stored is reported as sent, though its answer was lost');
        t.eq(await s.accountItems(), ['applied', 'signout', 'delete'], 'and the account menu offers "Roles you applied for"');
        await s.accountMenu('applied');
        await s.until('#js-listwrap .js-row', 'the list');
        t.match(await s.text('#js-listwrap'), /Lost answer/, '"Roles you applied for" lists it');
      } else {
        await s.until(() => !document.getElementById('js-apply-problem')?.hidden, 'the sentence', 15000);
        t.eq(await s.text('#js-apply-problem'), UNREACHED, 'an application the API never got says it was not sent');
        t.eq([(await s.probe()).step, await s.value('#js-q-note'), await s.text('#js-send-application')], ['form', 'A note.', 'Send application'], 'and the form is as it was, to send again');
      }
      await s.save(unread ? 'lost-unread' : stored ? 'lost-stored' : 'lost-not-stored');
      await s.close();
    }
  } finally {
    files.remove();
  }
};

/* Phase 19e-S, item 7: on a slow connection the account's reads answer after the sign-in, and
   the form arrives with them; the keyboard is still put in the note when it does. */
GROUPS.slowAccount = async (t) => {
  const owner = await person(`${unique('slow-acct-owner')}@example.org`, 'Slow Account Owner');
  const role = await publish(owner, roleBody(unique('Slow Account Church'), 'Slow account'));
  for (const frame of ['desktop', 'phone']) {
    const seeker = { email: `${unique('slow-acct')}@example.org`, name: 'Slow Account Seeker' };
    const s = await open(frame, `/role/${role.slug}`, t);
    await s.press(applyButton(s), { wait: 300 });
    const late = { match: (url) => /\/api\/v1\/me\/(jobs|job-applications)(\?|$)/.test(url), delay: 3000 };
    s.rules.push(late);
    await s.signIn(seeker.email, seeker.name);
    t.ok(!await s.exists('#js-q-note'), `${frame}: while the account's reads are held back 3 s the form is not drawn`);
    await s.until('#js-q-note', 'the form');
    await s.settle(200);
    t.eq(await s.focused(), '#js-q-note', `${frame}: when it arrives, the keyboard is in the note`);
    s.rules.splice(s.rules.indexOf(late), 1);
    await s.close();
  }

  /* The red seen once in \`narrow\`: after a reload the board is drawn before the session and the applications are read again. */
  const tag = (one) => document.querySelector(`#js-listwrap .js-row[data-role="${one}"] .js-row__tag`)?.innerText ?? null;
  for (const frame of ['desktop', 'narrow']) {
    const seeker = await person(`${unique('slow-tag')}@example.org`, 'Slow Tag Seeker');
    await applyOverApi(seeker, role.slug, pdfBytes(), 'Slow Tag.pdf');
    const s = await open(frame, '/', t);
    await s.signIn(seeker.email, seeker.name);
    await s.until(() => !!document.querySelector('#js-listwrap .js-row .js-row__tag'), 'the board to mark the role applied for');
    const late = { match: (url) => /\/api\/v1\/(auth\/refresh|me\/job-applications)(\?|$)/.test(url), delay: 3000 };
    s.rules.push(late);
    await s.reload();
    t.eq(await s.page.evaluate(tag, role.slug), null, `${frame}: after a reload with the session and the applications answered 3 s late, the board is drawn first without "Applied"`);
    t.ok(await s.until(() => !!document.querySelector('#js-listwrap .js-row .js-row__tag'), 'the reads held back', 12000), `${frame}: and marks the row once they answer`);
    t.eq(await s.page.evaluate(tag, role.slug), 'Applied', `${frame}: "Applied", as before the reload`);
    s.rules.splice(s.rules.indexOf(late), 1);
    await s.close();
  }
};

/* Defect 9: a 4 MB résumé at 1 Mbit/s up takes about 34 seconds. */
GROUPS.slow = async (t) => {
  const owner = await person(`${unique('slow-owner')}@example.org`, 'Slow Owner');
  const role = await publish(owner, roleBody(unique('Slow Church'), 'Slow upload'));
  const seeker = { email: `${unique('slow')}@example.org`, name: 'Slow Seeker' };
  const files = fixtures();
  const fs = await import('node:fs');
  const big = `${files.dir}/Scanned Resume.pdf`;
  const bytes = Buffer.alloc(4 * 1024 * 1024, 0x20);
  pdfBytes().copy(bytes);
  fs.writeFileSync(big, bytes);
  const s = await open('phone', `/role/${role.slug}/apply`, t);
  try {
    await s.signIn(seeker.email, seeker.name);
    await s.until('#js-q-note', 'the form');
    await s.type('#js-q-note', 'A note.');
    await s.choose('#js-file', big);
    await s.page.emulateNetworkConditions({ download: 4e6 / 8, upload: 1e6 / 8, latency: 50 });
    await s.page.evaluate(() => document.activeElement?.blur());
    const began = Date.now();
    await s.press('#js-send-application', { wait: 300 });
    t.eq(await s.text('#js-send-application'), 'Sending', 'a slow upload reads "Sending"');
    await s.page.waitForFunction(() => !/Sending/.test(document.getElementById('js-send-application')?.textContent ?? ''), { timeout: 120000 }).catch(() => {});
    await s.page.emulateNetworkConditions(null);
    await s.settle(300);
    const took = Math.round((Date.now() - began) / 1000);
    t.ok(took > 30, 'the upload took longer than the old 30-second limit', `${took}s`);
    t.ok(await s.text('#js-sheet .js-h1') === 'Application sent', `a 4 MB résumé is sent at 1 Mbit/s (${took}s)`, await s.text('#js-apply-problem') ?? await s.text('#js-err-resume'));
    t.eq((await api('GET', '/me/job-applications', { token: (await person(seeker.email, seeker.name)).token })).body.items.length, 1, 'and the API holds it');
  } finally {
    files.remove();
    await s.close();
  }
};

/* Defect 16, and Send by keyboard. */
GROUPS.keys = async (t) => {
  const owner = await person(`${unique('keys-owner')}@example.org`, 'Keys Owner');
  const role = await publish(owner, roleBody(unique('Keys Church'), 'Keys role'));
  const files = fixtures();
  const s = await open('desktop', `/role/${role.slug}/apply`, t);
  const email = `${unique('keys')}@example.org`;
  try {
    await s.signIn(email, 'Keys Seeker');
    await s.until('#js-q-note', 'the form');
    await s.page.focus('#js-q-note');
    const order = [];
    for (let i = 0; i < 3; i += 1) { await s.page.keyboard.press('Tab'); order.push(await s.focused()); }
    t.eq(order, ['#js-file', '#js-change-email', '#js-send-application'], `Tab from the note: "Choose a file", "${OTHER_EMAIL}", then Send`);
    await s.key('Enter', 300);
    t.eq(await s.focused(), '#js-q-note', 'Enter on Send with nothing filled in puts the keyboard in the note');
    t.eq(await s.page.evaluate(() => document.getElementById('js-q-note').getAttribute('aria-describedby')), 'js-err-note', 'and the note is tied to its sentence');
    await s.page.keyboard.type('Typed with the keyboard.');
    await s.page.focus('#js-file');
    const [chooser] = await Promise.all([s.page.waitForFileChooser({ timeout: 5000 }), s.page.keyboard.press('Enter')]);
    await chooser.accept([files.pdf]);
    await s.settle(300);
    t.eq(await s.focused(), '#js-file-remove', 'choosing a file by keyboard leaves the keyboard on "Remove"');
    await s.page.focus('#js-send-application');
    await s.page.keyboard.press('Enter');
    await s.until(isSent, 'sent by keyboard');
    t.eq(await s.focused(), '#js-sent-title', 'after Send by keyboard the focus is on "Application sent"');
    t.eq(await s.page.evaluate(() => document.getElementById('js-sent-title').tabIndex), -1, 'which takes the focus without joining the Tab order');
    // Copy deck §0, audit pass: the reply address that is the account's own is named once.
    const once = `${role.employer.name} has your application and will email ${email} if they want to talk. Steeple sent a confirmation to the same address.`;
    t.eq(await s.texts('#js-sheet .js-lead'), [once], '"Application sent" names the address once when the reply goes to the account\'s own');
    await s.reload();
    await s.until(isSent, '"Application sent" after a reload');
    t.eq(await s.texts('#js-sheet .js-lead'), [once], 'and a reload of the apply address says the same');
  } finally {
    await s.close();
  }

  // Design §17.17: on a role that asks there is no tick to pass on the way; the statement takes no stop and the one button agrees and sends.
  const asks = await publish(owner, roleBody(unique('Keys Asking Church'), 'Keys asking role', { statementOfFaith: true }));
  try {
    for (const frame of ['desktop', 'phone']) {
      const k = await open(frame, `/role/${asks.slug}/apply`, t);
      const posts = watchPosts(k);
      await k.signIn(`${unique('keys-asks')}@example.org`, 'Keys Asking Seeker');
      await k.until('#js-q-statement', 'the form with the statement');
      await k.page.focus('#js-q-note');
      await k.page.keyboard.type('Typed with the keyboard.');
      await k.page.keyboard.press('Tab');
      t.eq(await k.focused(), '#js-file', `${frame}: Tab from the note reaches "Choose a file"`);
      const [chooser] = await Promise.all([k.page.waitForFileChooser({ timeout: 5000 }), k.page.keyboard.press('Enter')]);
      await chooser.accept([files.pdf]);
      await k.settle(300);
      const order = [await k.focused()];
      for (let i = 0; i < 2; i += 1) { await k.page.keyboard.press('Tab'); order.push(await k.focused()); }
      t.eq([...order, await k.text('#js-send-application')], ['#js-file-remove', '#js-change-email', '#js-send-application', AGREE_AND_SEND],
        `${frame}: then "Remove", "${OTHER_EMAIL}" and "${AGREE_AND_SEND}", with no tick or statement stop between`);
      await watchParts(k);
      await k.page.keyboard.press('Enter');
      await k.until(isSent, 'sent by keyboard');
      t.eq([posts.length, (await partsSent(k)).filter(([part]) => part === 'statementVersion').map(([, value]) => value), await k.focused()],
        [1, [STATEMENT.version], '#js-sent-title'], `${frame}: Enter on it sends one request carrying statementVersion, and "Application sent" takes the focus`);
      await k.close();
    }
  } finally {
    files.remove();
  }
};

/* Design §17.17: choosing a résumé by the real file chooser moves neither the page nor the panel, on the form and on Edit. */
GROUPS.chooseStill = async (t) => {
  const owner = await person(`${unique('still-owner')}@example.org`, 'Still Owner');
  const role = await publish(owner, roleBody(unique('Still Church'), 'Still role', { statementOfFaith: true, summary: LONG }));
  const files = fixtures();
  const scrolls = (s) => s.page.evaluate(() => [document.scrollingElement, ...document.querySelectorAll('#js-sheet, #js-listwrap, .js-role')]
    .map((el) => Math.round(el.scrollTop)).concat(Math.round(document.getElementById('js-back')?.getBoundingClientRect().top ?? -1)));
  /* As a person presses a control already on screen: where it is, with no scroll first; the file chosen in the browser's own chooser. */
  const chooseInPlace = async (s, selector, file) => {
    t.eq(await s.inView(selector), true, `${s.frameName}: ${selector} is on screen to be pressed`);
    const before = await scrolls(s);
    const [chooser] = await Promise.all([s.page.waitForFileChooser({ timeout: 8000 }), s.press(selector, { wait: 0, scroll: false })]);
    await chooser.accept([file]);
    await s.settle(400);
    return [before, await scrolls(s)];
  };
  try {
    for (const frame of ['desktop', 'phone']) {
      const s = await open(frame, `/role/${role.slug}/apply`, t);
      await s.signIn(`${unique('still')}@example.org`, 'Still Seeker');
      await s.until('#js-q-note', 'the form');
      await s.type('#js-q-note', NOTE);
      await s.page.evaluate(() => {
        document.activeElement?.blur();
        const file = document.getElementById('js-file').getBoundingClientRect();
        const by = Math.max(0, file.top - window.innerHeight * 0.75);
        const sheet = document.getElementById('js-sheet');
        if (sheet.scrollHeight > sheet.clientHeight && /auto|scroll/.test(getComputedStyle(sheet).overflowY)) sheet.scrollTop += by; else window.scrollBy(0, by);
      });
      await s.settle(200);
      const [before, after] = await chooseInPlace(s, '#js-file', files.pdf);
      t.eq([after, await s.text('.js-file__name')], [before, 'Suite Resume.pdf'], `${frame}: choosing a résumé leaves every scroll where it was, and names the file`);
      await s.save('choose-still');

      await s.press('#js-send-application', { wait: 300 });
      await s.until(isSent, 'the application to be sent');
      await s.goto(`/role/${role.slug}`);
      await s.until('#js-sent-edit', 'Edit');
      await s.press('#js-sent-edit', { wait: 300 });
      await s.page.evaluate(() => document.activeElement?.blur());
      await s.settle(200);
      const [was, now] = await chooseInPlace(s, '#js-c-file', files.word);
      t.eq([now, await s.text('#js-sheet .is-editing .js-file__name')], [was, 'Suite Resume.docx'], `${frame}: so does choosing another file on Edit`);
      await s.close();
    }
  } finally {
    files.remove();
  }
};

/* Defect 14: an account whose sign-in gave no real name is asked for one. */
GROUPS.name = async (t) => {
  const owner = await person(`${unique('name-owner')}@example.org`, 'Name Owner');
  const role = await publish(owner, roleBody(unique('Name Church'), 'Name role'));
  const files = fixtures();
  try {
    const email = `${unique('k7x2m9qp4z')}@privaterelay.example.org`;
    const s = await open('phone', `/role/${role.slug}/apply`, t);
    await watchParts(s);
    await s.signIn(email, '');
    await s.until('#js-q-note', 'the form');
    t.eq(await s.texts('#js-sheet .js-label'), ['Your name', 'Your note', 'Résumé'], 'a nameless account is asked "Your name" first');
    t.eq(await s.value('#js-q-name'), '', 'and the box is empty');
    await s.press('#js-send-application', { wait: 300 });
    t.eq(await s.text('#js-err-name'), 'Enter your name.', 'Send with no name says so beside the box');
    t.eq(await s.focused(), '#js-q-name', 'and puts the keyboard there first');
    await s.save('apply-name');
    await s.type('#js-q-name', 'Ruth Applicant');
    await s.type('#js-q-note', 'A note.');
    await s.reload();
    await s.until('#js-q-note', 'the form after a reload');
    t.eq([await s.value('#js-q-name'), await s.value('#js-q-note')], ['Ruth Applicant', 'A note.'], 'the name typed survives a reload, with the note');
    await watchParts(s);
    await s.choose('#js-file', files.pdf);
    await s.press('#js-send-application', { wait: 300 });
    await s.until(isSent, 'the application to be sent');
    t.eq((await partsSent(s)).filter(([part]) => part === 'name'), [['name', 'Ruth Applicant']], 'the name is sent as its own part');
    const read = await api('GET', `/me/jobs/${role.id}/applications`, { token: owner.token });
    t.eq(read.body.items.map((one) => one.applicantName), ['Ruth Applicant'], 'the employer reads the name typed, not the email address\'s first half');
    await s.close();

    const named = await open('phone', `/role/${role.slug}/apply`, t);
    await watchParts(named);
    const namedEmail = `${unique('named')}@example.org`;
    await named.signIn(namedEmail, 'Named Seeker');
    await named.until('#js-q-note', 'the form');
    t.ok(!await named.exists('#js-q-name'), 'an account with a real name has no name box');
    await named.type('#js-q-note', 'A note.');
    await named.press('#js-change-email', { wait: 200 });
    await named.type('#js-q-replyEmail', namedEmail.toUpperCase());
    await named.choose('#js-file', files.pdf);
    await named.press('#js-send-application', { wait: 300 });
    await named.until(isSent, 'the second application');
    const sent = (await partsSent(named)).map(([part]) => part);
    t.ok(sent.includes('note') && !sent.includes('name'), 'and sends no name part', sent);
    t.match(await named.text('#js-sheet .js-lead'), /if they want to talk\. Steeple sent a confirmation to the same address\.$/, 'a reply address that differs from the account\'s only in case is named once');
    await named.close();
  } finally {
    files.remove();
  }
};

/* "Browse roles" returns to the board as it was: place, filters, scroll. */
GROUPS.board = async (t) => {
  const files = fixtures();
  try {
    for (const frame of ['desktop', 'phone']) {
      const s = await open(frame, '/?h=fullTime', t);
      await s.page.evaluate((phone) => { if (phone) window.scrollTo(0, 420); else document.getElementById('js-listwrap').scrollTop = 420; }, s.phone);
      await s.settle(200);
      // A row clear of the pinned area heading: the list itself starts about 200px down on a desktop.
      const slug = await s.page.evaluate(() => [...document.querySelectorAll('#js-listwrap .js-row')].find((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return r.top > 200 && r.bottom < window.innerHeight - 120 && !!hit && el.contains(hit);
      })?.getAttribute('data-role'));
      const before = await s.probe();
      await s.press(`#js-listwrap .js-row[data-role="${slug}"]`, { scroll: false, wait: 400 });
      await s.press(applyButton(s), { wait: 300 });
      await s.signIn(`${unique('board')}@example.org`, 'Board Seeker');
      await s.until('#js-q-note', 'the form');
      await s.type('#js-q-note', 'A note.');
      await s.choose('#js-file', files.pdf);
      await s.press('#js-send-application', { wait: 300 });
      await s.until(isSent, 'the application to be sent');
      await s.press('#js-apply-done', { wait: 600 });
      const after = await s.probe();
      const same = (p) => ({ screen: p.screen, openId: p.openId, placeId: p.placeId, filters: p.filters, view: p.view, listScroll: p.listScroll });
      t.eq(same(after), same(before), `${frame}: "Browse roles" is the board as it was left, with its place, filters and scroll`);
      t.eq(await s.page.evaluate((one) => document.querySelector(`#js-listwrap .js-row[data-role="${one}"] .js-row__tag`)?.innerText, slug), 'Applied', `${frame}: with the role just applied for marked "Applied"`);
      if (!s.phone) t.eq(await s.page.evaluate(() => document.activeElement?.getAttribute('data-role')), slug, `${frame}: and the keyboard on its row`);
      await s.save('back-to-roles');

      // On a phone the header scrolls away with the list, so the way to the account menu is from a role, where the list's place stands.
      const viaRole = async () => {
        await s.press(`#js-listwrap .js-row[data-role="${slug}"]`, { scroll: false, wait: 400 });
        await s.accountMenu('applied');
        await s.until('#js-applied-back', '"Roles you applied for"');
      };
      await viaRole();
      await s.press('#js-applied-back', { wait: 600 });
      const backed = await s.probe();
      await viaRole();
      await s.press('.js-wordmark', { wait: 600 });
      t.eq([same(backed), same(await s.probe())], [same(before), same(before)],
        `${frame}: "Browse roles" above "Roles you applied for" returns to the board as the wordmark does, with its place, filters and scroll`);

      await s.close();
    }
  } finally {
    files.remove();
  }
};

/* docs/contracts/jobs.md, "The description's lists": every case in it, read by the app and by the API's page. */
const LIST_LINES = [
  'The opening paragraph of the description.',
  'What you will do:',
  '- A dash',
  '– An en dash',
  '— An em dash',
  '• A bullet',
  '· A middle dot',
  '* A star',
  '1. A number and a full stop',
  '2) A number and a bracket',
  '999. Three digits',
  '',
  'A paragraph after an empty line.',
  '-',
  '•',
  '1.',
  '-one',
  '*Starred* text',
  '-based',
  '1.5 hours a week',
  '1,000 families',
  '2026) is four digits',
  'a. a letter',
  '١. a digit that is not ASCII',
  'Bring a list * or two',
  'Faith-based school',
  'A heading with two colons::',
  '    - An indented item',
  'A sentence that ends with a full stop.',
  '- After a sentence',
  'A short line, with an empty line after it',
  '',
  '- After an empty line',
  'A heading of exactly sixty characters '.padEnd(60, 'x'),
  '- Under sixty',
  'A line of sixty-one characters, too long to head '.padEnd(61, 'y'),
  '- Under sixty-one',
  'Ends with a question?',
  '- After a question',
  'Ends with a comma,',
  '- After a comma',
  'Ends with a semicolon;',
  '- After a semicolon',
  'Ends with an exclamation!',
  '- After an exclamation',
  '-\tA tab after the marker',
  '- A no-break space after the marker',
  'The last paragraph.',
];

const LIST_EXPECTED = [
  ['P', 'js-role__lead', 'The opening paragraph of the description.'],
  ['H3', 'js-role__subhead', 'What you will do'],
  ['UL', 'js-points', ['A dash', 'An en dash', 'An em dash', 'A bullet', 'A middle dot', 'A star', 'A number and a full stop', 'A number and a bracket', 'Three digits']],
  ['P', '', 'A paragraph after an empty line.'],
  ...['-', '•', '1.', '-one', '*Starred* text', '-based', '1.5 hours a week', '1,000 families', '2026) is four digits', 'a. a letter', '١. a digit that is not ASCII', 'Bring a list * or two', 'Faith-based school'].map((text) => ['P', '', text]),
  ['H3', 'js-role__subhead', 'A heading with two colons'],
  ['UL', 'js-points', ['An indented item']],
  ['P', '', 'A sentence that ends with a full stop.'],
  ['UL', 'js-points', ['After a sentence']],
  ['H3', 'js-role__subhead', 'A short line, with an empty line after it'],
  ['UL', 'js-points', ['After an empty line']],
  ['H3', 'js-role__subhead', 'A heading of exactly sixty characters '.padEnd(60, 'x')],
  ['UL', 'js-points', ['Under sixty']],
  ['P', '', 'A line of sixty-one characters, too long to head '.padEnd(61, 'y')],
  ['UL', 'js-points', ['Under sixty-one']],
  ...['Ends with a question?', 'Ends with a comma,', 'Ends with a semicolon;'].flatMap((text) => [['P', '', text], ['UL', 'js-points', [`After a ${text.split(' ').at(-1).replace(/\W$/, '')}`]]]),
  ['P', '', 'Ends with an exclamation!'],
  ['UL', 'js-points', ['After an exclamation', 'A tab after the marker', 'A no-break space after the marker']],
  ['P', '', 'The last paragraph.'],
];

/* The description's blocks, as [tag, class, text or the list's items], from a role body element. */
function blocksOf(body) {
  return [...body.children].filter((el) => !el.matches('.js-role__posted, .js-h2, .js-h2 ~ *'))
    .map((el) => [el.tagName, el.className, el.tagName === 'UL' ? [...el.children].map((li) => li.textContent) : el.textContent]);
}

GROUPS.lists = async (t) => {
  const owner = await person(`${unique('lists')}@example.org`, 'Lists Owner');
  const role = await publish(owner, roleBody(unique('Lists Church'), 'Lists role', { summary: LIST_LINES.join('\n') }));
  for (const frame of ['desktop', 'phone']) {
    const s = await open(frame, '/', t);
    await s.page.evaluate((slug) => document.querySelector(`#js-listwrap .js-row[data-role="${slug}"]`)?.scrollIntoView({ block: 'center' }), role.slug);
    await s.press(`#js-listwrap .js-row[data-role="${role.slug}"]`, { wait: 600 });
    await s.until('#js-role-body .js-role__lead', 'the role\'s text');
    const blocks = `(${blocksOf.toString()})`;
    const app = await s.page.evaluate((fn) => eval(fn)(document.getElementById('js-role-body')), blocks);
    const server = await s.page.evaluate(async (fn, slug) => {
      const html = await (await fetch(`/role/${slug}`)).text();
      return eval(fn)(new DOMParser().parseFromString(html, 'text/html').getElementById('js-role-body'));
    }, blocks, role.slug);
    t.eq(app, LIST_EXPECTED, `${frame}: the app reads every case of the list rule as the contract says`);
    t.eq(app, server, `${frame}: and prints the same paragraphs, headings and items as the API's page`);
    await s.save('lists');
    await s.close();
  }
};

/* The statement fact and its control, the phone's facts under the employer line, and the organization's website when the role has one. */
GROUPS.facts = async (t) => {
  const owner = await person(`${unique('facts')}@example.org`, 'Facts Owner');
  const linkedName = unique('Linked Church');
  const closes = new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 10);
  const linked = await publish(owner, roleBody(linkedName, 'Linked role', {
    statementOfFaith: true, housing: true, closingDate: closes,
    organization: { name: linkedName, kind: 'church', tradition: 'Southern Baptist', website: 'https://www.linked.example.org/about', about: 'A church in Leesburg.' },
  }));
  const bare = await publish(owner, roleBody(unique('Bare Church'), 'Bare role', { statementOfFaith: true }));
  const siteOnly = await publish(owner, roleBody(unique('Site Church'), 'Site role', {
    statementOfFaith: null, organization: { name: unique('Site Church'), kind: 'church', website: 'http://site.example.org' },
  }));
  const notAsked = await publish(owner, roleBody(unique('Open Church'), 'Open role', {
    statementOfFaith: false, noClosingDate: true, pay: { min: 40000, max: 48000, period: 'year' },
    organization: { name: unique('Open Church'), kind: 'church', tradition: '   ' },
  }));
  /* Each fact's label, its words and whether it is drawn as saying nothing, in order. */
  const factRows = (root) => [...root.querySelectorAll('.js-facts > .js-fact')].map((el) => [
    el.querySelector('dt').textContent, el.querySelector('.js-fact__value').textContent, el.querySelector('.js-fact__value').classList.contains('is-none'),
  ]);
  const appFacts = (s) => s.page.evaluate(`(${factRows})(document.getElementById('js-sheet'))`);
  const printedFacts = (s, slug) => s.page.evaluate(`(async () => (${factRows})(new DOMParser()
    .parseFromString(await (await fetch(${JSON.stringify(`/role/${slug}`)})).text(), 'text/html')))()`);
  const read = (s) => s.page.evaluate(() => {
    const site = document.querySelector('.js-role__site a');
    const fact = (label) => [...document.querySelectorAll('.js-fact')].find((el) => el.querySelector('dt').textContent === label)?.querySelector('.js-fact__value').textContent ?? null;
    return {
      statement: fact('Statement of faith'), housing: fact('Housing'), links: document.querySelectorAll('.js-facts a').length,
      site: site && { text: site.textContent, href: site.getAttribute('href'), target: site.target, rel: site.rel },
      about: [...document.querySelectorAll('#js-role-body .js-h2')].map((el) => el.textContent),
    };
  });
  const statementFact = (s) => s.page.evaluate(() => {
    const fact = [...document.querySelectorAll('#js-sheet .js-fact')].find((el) => el.querySelector('dt').textContent === 'Statement of faith');
    const details = fact?.querySelector('dd > details.js-statement');
    if (!details) return null;
    const box = (el) => el.getBoundingClientRect();
    const value = box(fact.querySelector('.js-fact__value'));
    const summary = details.querySelector('summary');
    const quote = details.querySelector('blockquote.js-quote');
    const shown = box(quote).height > 0 && quote.checkVisibility();
    const look = getComputedStyle(quote);
    const who = details.querySelector('.js-statement__who');
    const whoShown = !!who && who.checkVisibility() && who.getBoundingClientRect().height > 0;
    return {
      open: details.open, summary: summary.innerText.trim(), quote: shown ? quote.textContent : null,
      who: whoShown ? {
        text: who.textContent, small: parseFloat(getComputedStyle(who).fontSize) < parseFloat(look.fontSize) && getComputedStyle(who).fontFamily === getComputedStyle(summary).fontFamily,
        last: details.lastElementChild === who && who.getBoundingClientRect().top >= box(quote).bottom,
      } : null,
      underValue: Math.abs(box(summary).left - value.left) <= 1 && box(summary).top >= value.bottom - 2,
      noTriangle: getComputedStyle(summary).listStyleType === 'none' && getComputedStyle(summary).display !== 'list-item',
      fullWidth: shown ? Math.abs(box(quote).left - box(fact).left) <= 1 && Math.abs(box(quote).right - box(fact).right) <= 1
        && box(quote).top >= value.bottom && box(quote).bottom <= box(fact).bottom : null,
      look: shown ? [/Iowan|Palatino|Georgia/.test(look.fontFamily), look.borderLeftWidth] : null,
    };
  });
  /* How the control that opens the statement is drawn, apart from the colour a pointer over it gives. */
  const summaryLook = (s) => s.page.evaluate(() => {
    const look = getComputedStyle(document.querySelector('#js-sheet .js-fact .js-statement > summary'));
    return [look.textDecorationLine, look.textDecorationStyle, look.fontSize, look.fontWeight, look.fontFamily];
  });
  const summaryColour = (s) => s.page.evaluate(() => getComputedStyle(document.querySelector('#js-sheet .js-fact .js-statement > summary')).color);
  const factHTML = (s) => s.page.evaluate(() => [...document.querySelectorAll('#js-sheet .js-fact')].find((el) => el.querySelector('dt').textContent === 'Statement of faith')?.outerHTML ?? null);
  const serverFacts = (s, slug) => s.page.evaluate(async (one) => {
    const html = await (await fetch(`/role/${one}`)).text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return {
      text: doc.querySelector('.js-facts').textContent,
      statement: [...doc.querySelectorAll('.js-fact')].find((el) => el.querySelector('dt').textContent === 'Statement of faith')?.outerHTML ?? null,
    };
  }, slug);
  for (const frame of ['desktop', 'phone']) {
    const s = await open(frame, `/role/${linked.slug}`, t);
    let got = await read(s);
    t.eq([got.statement, got.links], ['Applicants must agree', 0], `${frame}: the statement fact says "Applicants must agree", with no link`);
    t.eq(await s.page.evaluate(() => [...document.querySelectorAll('.js-fact')].find((el) => el.querySelector('dt').textContent === 'Statement of faith')
      .querySelector('.js-fact__value').getClientRects().length), 1, `${frame}: "Applicants must agree" reads on one line`);
    t.eq(await statementFact(s), { open: false, summary: 'Read the statement', quote: null, who: null, underValue: true, noTriangle: true, fullWidth: null, look: null },
      `${frame}: under it, closed, "Read the statement", with no triangle`);
    const server = await serverFacts(s, linked.slug);
    t.eq(await factHTML(s), server.statement, `${frame}: the fact and its control are the API's page's markup`);
    const closedLook = [await summaryLook(s), await summaryColour(s)];
    t.eq(closedLook[0][0], 'underline', `${frame}: "Read the statement" is underlined, as a link to press`);
    /* On a phone the page is scrolled as a reader would leave it, past the header, and the control pressed where it is. */
    const edge = () => s.page.evaluate(() => {
      const top = document.getElementById('js-top').getBoundingClientRect();
      return { y: Math.round(window.scrollY), cut: top.top < 0 && top.bottom > 0 };
    });
    let left = null;
    if (s.phone) {
      await s.page.evaluate(() => {
        const header = document.getElementById('js-top').getBoundingClientRect().bottom + window.scrollY;
        const summary = document.querySelector('#js-sheet .js-statement > summary').getBoundingClientRect().top + window.scrollY;
        window.scrollTo(0, Math.max(header, summary - window.innerHeight * 0.4));
      });
      await s.settle(120);
      left = await edge();
    }
    await s.press('#js-sheet .js-statement > summary', { wait: 200, scroll: !s.phone });
    if (s.phone) {
      t.eq(await edge(), left, 'phone: opening the statement leaves the page where it was, nothing cut off at the top edge (design §17.16)');
      t.ok(!left.cut, 'phone: (the page was left with the header wholly out of view)', left);
    }
    t.eq(await summaryLook(s), closedLook[0], `${frame}: "Hide the statement", with the pointer still on it, looks as "Read the statement" did (design §17.16)`);
    if (!s.phone) await s.page.mouse.move(2, 2);
    await s.settle(120);
    t.eq([await summaryLook(s), await summaryColour(s)], closedLook, `${frame}: and with the pointer gone, the same in every respect`);
    t.eq(await statementFact(s), {
      open: true, summary: 'Hide the statement', quote: STATEMENT.text, who: { text: WHO(linkedName), small: true, last: true }, underValue: true, noTriangle: true, fullWidth: true, look: [true, '3px'],
    }, `${frame}: pressed, it opens the statement under the row at the row's full width, ends with the line that names Steeple and the organization in the small face, and says "Hide the statement"`);
    await s.save('facts-statement-open');
    await s.press('#js-sheet .js-statement > summary', { wait: 200 });
    t.eq((await statementFact(s))?.open, false, `${frame}: pressed again, it closes`);
    t.eq(await s.page.evaluate(() => [...document.querySelectorAll('.js-fact dt')].map((dt) => dt.textContent)),
      ['Pay', 'Employment', 'Closes', 'Posted', 'Tradition', 'Statement of faith', 'Housing'], `${frame}: with every fact given, "Posted" is a fact, directly after "Closes"`);
    const linkedRows = await appFacts(s);
    t.eq([linkedRows[0], linkedRows[2], linkedRows[4]], [['Pay', 'Not stated', true], ['Closes', CLOSES_ON(closes), false], ['Tradition', 'Southern Baptist', false]],
      `${frame}: pay not given still reads "Not stated"; a closing date and a tradition given are rows`);
    t.eq(linkedRows, await printedFacts(s, linked.slug), `${frame}: and every row, word and quiet value is the printed page's`);
    t.eq(await s.page.evaluate(() => [...document.querySelectorAll('.js-fact')].find((el) => el.querySelector('dt').textContent === 'Posted')
      .querySelector('dd').textContent), POSTED_TODAY(), `${frame}: it gives the day the role was published`);
    t.ok(!await s.exists('#js-role-body .js-role__posted') && !/Posted /.test(await s.text('#js-role-body')), `${frame}: and the role's foot no longer says it`);
    t.eq(got.site, { text: 'linked.example.org', href: 'https://www.linked.example.org/about', target: '_blank', rel: 'noopener nofollow' }, `${frame}: the website ends the About block, reading as its host without www.`);
    t.eq(got.housing, 'Provided', `${frame}: housing reads "Provided"`);
    t.eq(await s.page.evaluate(() => document.querySelector('.js-facts').textContent), server.text, `${frame}: the facts read as the API's page prints them`);
    if (s.phone) {
      const head = await s.page.evaluate(() => {
        const box = (sel) => document.querySelector(`#js-sheet ${sel}`)?.getBoundingClientRect();
        const near = document.getElementById('js-near');
        const share = box('#js-share');
        const mid = (r) => r.top + r.height / 2;
        return {
          locator: !!document.querySelector('#js-sheet .js-locator, #js-sheet .js-role__side'),
          factsUnderWho: Math.round(box('.js-facts').top - box('.js-role__who').bottom) <= 24,
          near: near?.innerText.trim(), quiet: near?.matches('.js-textbtn'),
          besideShare: !!near && Math.abs(mid(near.getBoundingClientRect()) - mid(share)) <= 4 && near.getBoundingClientRect().left >= share.right,
          underFacts: !!near && near.getBoundingClientRect().top >= box('.js-facts').bottom,
        };
      });
      t.eq(head, { locator: false, factsUnderWho: true, near: 'Show on the map', quiet: true, besideShare: true, underFacts: true },
        'phone: the facts come directly under the employer line, and "Show on the map" is a quiet button beside "Share", under them');
      await s.press('#js-near', { wait: 500 });
      const p = await s.probe();
      t.eq([p.view, p.placeKind, p.openId], ['map', 'near', null], 'phone: "Show on the map" goes to the map near the role');
    } else {
      t.ok(!await s.exists('#js-near'), 'desktop: no "Show on the map", the map is beside the role');
    }
    await s.save('facts-linked');

    await s.goto(`/role/${bare.slug}`);
    got = await read(s);
    t.eq([got.statement, got.links, got.site, got.about], ['Applicants must agree', 0, null, []], `${frame}: with no website or About, none is drawn`);
    const bareRows = await appFacts(s);
    t.eq(bareRows.map(([label]) => label), ['Pay', 'Employment', 'Posted', 'Statement of faith'],
      `${frame}: with no closing date and no tradition, "Closes" and "Tradition" are not rows; "Pay" stays`);
    t.eq(bareRows, await printedFacts(s, bare.slug), `${frame}: as the printed page has it`);

    await s.goto(`/role/${notAsked.slug}`);
    const openRows = await appFacts(s);
    t.eq(openRows.filter(([label]) => ['Closes', 'Tradition', 'Statement of faith'].includes(label)),
      [['Closes', 'Open until filled', false], ['Statement of faith', 'Not required of applicants', false]],
      `${frame}: "Open until filled" is still a row, a blank tradition is none, and a role that does not ask reads "Not required of applicants", with nothing to open`);
    t.eq([await statementFact(s), openRows, await s.text('#js-sheet .js-fact .js-fact__value')], [null, await printedFacts(s, notAsked.slug), '$40,000 to $48,000 a year'],
      `${frame}: as the printed page has it`);

    await s.goto(`/role/${siteOnly.slug}`);
    got = await read(s);
    t.eq([got.statement, await statementFact(s)], ['Not stated', null], `${frame}: a statement not mentioned reads "Not stated", with nothing to open`);
    t.eq(await appFacts(s), await printedFacts(s, siteOnly.slug), `${frame}: quiet, as the printed page has it`);
    t.eq([got.about.length, got.site?.text], [1, 'site.example.org'], `${frame}: a website alone is enough for the About block`);
    t.eq(await s.page.evaluate(() => document.querySelector('.js-facts').textContent), (await serverFacts(s, siteOnly.slug)).text, `${frame}: and the facts match the API's page`);
    await s.close();
  }
};

/* An email address is never parted at a hyphen: whole on a line where one can hold it, and where none can, broken where the line ends. */
GROUPS.address = async (t) => {
  const owner = await person(`${unique('address-owner')}@example.org`, 'Address Owner');
  const role = await publish(owner, roleBody(unique('Grace Church'), 'Address role'));
  for (const frame of ['phone', 'desktop']) {
    const middling = `${unique('wrap')}-next@example.org`;
    const long = `${unique('long')}-${'z'.repeat(40)}@a-long-domain-for-steeple-suites.example.org`;
    const s = await open(frame, `/role/${role.slug}/apply`, t);
    await s.signIn(middling, 'Middling Address');
    await s.until('.js-sees', 'the form');
    if (s.phone) t.eq((await lay(s, '.js-sees', middling))?.lines, 1, `${frame}: an address that fits a line but not the end of this one moves whole to the next`);
    await s.accountMenu();
    t.eq((await lay(s, '#js-acct-menu .js-acct__email', middling))?.lines, 1, `${frame}: the menu's address is on one line`);
    await s.key('Escape');
    await s.signOut();
    await s.signIn(long, 'Long Address');
    await s.until('.js-sees', 'the form for the long address');
    let got = await lay(s, '.js-sees', long);
    t.ok(got?.lines >= 2 && got.firstEndsShortBy <= 12, `${frame}: an address too long for any line breaks where the line ends, not at its hyphen`, got);
    await s.save('address-long');
    await s.accountMenu();
    got = await lay(s, '#js-acct-menu .js-acct__email', long);
    t.ok(got?.lines >= 2 && got.firstEndsShortBy <= 12, `${frame}: and so in the account menu`, got);
    await s.save('address-menu');
    await s.close();
  }
};

/* The account screens and posting draw no way out of a place over the map; the account menu covers the map's zoom buttons. */
GROUPS.screens = async (t) => {
  const area = (await api('GET', '/jobs')).body.items.find((job) => job.place?.areaKey)?.place.areaKey;
  const s = await open('desktop', `/?at=${area}`, t);
  t.ok(await s.exists('#js-mapout'), 'desktop: browsing a place, the map offers the way out of it');
  await s.press('#js-listwrap .js-row', { wait: 500 });
  t.ok(!await s.exists('#js-mapout'), 'desktop: with a role open beside the list, the narrow map leaves the way out to the count line');
  await s.key('Escape');
  await s.signIn(`${unique('screens')}@example.org`, 'Screens Person');
  await s.accountMenu();
  const cover = await s.page.evaluate(() => {
    const menu = document.getElementById('js-acct-menu').getBoundingClientRect();
    const zoom = document.querySelector('.leaflet-control-zoom').getBoundingClientRect();
    const out = [];
    for (let x = zoom.left; x <= zoom.right; x += 2) {
      for (let y = zoom.top; y <= zoom.bottom; y += 2) {
        const el = document.elementFromPoint(x, y);
        if (el && el.closest('.leaflet-control-zoom')) out.push([Math.round(x), Math.round(y)]);
      }
    }
    return { seen: out.length, at: out.slice(0, 3), menu: [menu.left, menu.top, menu.right, menu.bottom].map(Math.round) };
  });
  t.eq(cover.seen, 0, 'desktop: the open account menu covers the zoom buttons, no edge of them showing', cover);
  const items = await s.page.evaluate(() => {
    const del = document.getElementById('js-acct-delete');
    return {
      before: [del.previousElementSibling?.className, del.previousElementSibling?.previousElementSibling?.id],
      quiet: getComputedStyle(del).color === getComputedStyle(document.querySelector('.js-acct__email')).color,
    };
  });
  t.eq(items, { before: ['js-acct__rule', 'js-acct-signout'], quiet: true }, 'desktop: "Delete account" is in the menu\'s quiet colour, below a rule that parts it from "Sign out"');
  await s.save('menu-over-map');
  await s.key('Escape');
  for (const [address, label] of [[`/applied?at=${area}`, 'Roles you applied for'], [`/posted?at=${area}`, 'Roles you posted'], [`/post?at=${area}`, 'posting']]) {
    await s.goto(address);
    await s.settle(400);
    t.ok(!await s.exists('#js-mapout'), `desktop: no way out of a place is drawn on ${label}`);
  }
  await s.close();
};

/* A role that has left the board is shown from the application's own copy, and opens to what was sent. */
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
    t.eq(await s.texts('h1'), ['Roles you applied for'], `${frame}: headed by its own name`);
    t.ok(!await s.exists('#js-listwrap .js-prose') && !await s.exists('#js-sheet .js-lead'), `${frame}: with the panel under it and no sentence`);
    await s.signIn(seeker.email, seeker.name);
    await s.until('#js-listwrap .js-list', 'the list');
    t.eq(await s.page.evaluate(() => [...document.querySelectorAll('#js-listwrap .js-item > *')].map((el) => el.tagName)), ['BUTTON', 'BUTTON'], `${frame}: newest first, both rows can be pressed`);
    t.match(await s.text('#js-listwrap .js-row--gone'), /^Sexton Who Goes Applied .* No longer listed\. Not opened yet$/, `${frame}: the role that left is shown from the application, and says it is no longer listed`);
    if (!s.phone) t.eq((await s.probe()).openId, kept.slug, `${frame}: the listed role opens beside the list`);
    await s.press('#js-listwrap .js-row--gone', { wait: 400 });
    await s.until('.js-role__gone', 'the role that left');
    const p = await s.probe();
    t.eq([p.screen, p.openId, p.address], ['applied', gone.slug, `/applied?role=${gone.slug}`], `${frame}: pressing the role that left opens it, and the address says so`);
    const shown = await s.page.evaluate(() => {
      const sheet = document.getElementById('js-sheet');
      const box = (el) => el.getBoundingClientRect();
      const line = sheet.querySelector('.js-role__gone');
      const sent = sheet.querySelector('.js-applied');
      return {
        title: sheet.querySelector('h1')?.innerText, line: line?.innerText, note: sent?.querySelector('.js-applied__note')?.innerText,
        file: sent?.querySelector('.js-applied__file')?.innerText, under: !!line && !!sent && box(sent).top >= box(line).bottom - 1,
        apply: !!document.querySelector('#js-apply, #js-apply-foot'),
      };
    });
    t.eq(shown, { title: 'Sexton Who Goes', line: 'This role is no longer listed.', note: 'Sent by a suite.', file: 'cv.pdf', under: true, apply: false },
      `${frame}: it shows what was sent, under the line saying the role is no longer listed, and offers no Apply`);
    await s.save('applied-unlisted');
    await s.close();
  }

  const empty = await open('desktop', '/applied', t);
  await empty.signIn(`${unique('none-yet')}@example.org`, 'Not Yet');
  await empty.until('#js-applied-browse', 'the empty list');
  t.eq([await empty.text('#js-listwrap .js-prose'), await empty.text('#js-applied-browse')], ['Roles you apply for appear here with the date you applied.', 'Browse roles'], 'with nothing applied for, one sentence and "Browse roles"');
  await empty.close();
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
    t.eq(await s.text('.js-applied__more'), 'No applications yet.', `${frame}: with how many applications it has, and nothing more`);
    t.ok(!await s.exists('#js-apply') && !await s.exists('#js-apply-foot'), `${frame}: the owner is not offered Apply`);
    await s.save('own-role');
    await s.goto(`/role/${role.slug}/apply`);
    await s.until(() => window.__probe().screen === 'browse', 'the apply address to give way to the role');
    t.eq((await s.probe()).address, `/role/${role.slug}`, `${frame}: the owner's apply address shows the role`);
    t.eq(await s.text('#js-own-applications'), 'See applications', `${frame}: the way to its applications says "See applications"`);
    await s.press('#js-own-applications', { wait: 400 });
    const p = await s.probe();
    // The board's own state (the role that was open) rides along in the query.
    t.eq([p.screen, p.address.split('?')[0]], ['posted', `/posted/${role.id}`], `${frame}: "See applications" leads to the role's applications`);
    t.eq(await s.text('#js-sheet .js-h1'), 'Verger', `${frame}: the applications are that role's`);
    await s.close();
  }
  // Audit C5: the count is read afresh when the owner opens the role, not kept from when the page loaded.
  const s = await open('desktop', '/posted', t);
  try {
    await s.signIn(owner.email, owner.name);
    await s.goto('/');
    await applyOverApi(await person(`${unique('own-seeker')}@example.org`, 'Own Seeker'), role.slug, pdfBytes(), 'cv.pdf');
    await s.settle(500);
    await s.page.evaluate((slug) => document.querySelector(`#js-listwrap .js-row[data-role="${slug}"]`)?.scrollIntoView({ block: 'center' }), role.slug);
    await s.press(`#js-listwrap .js-row[data-role="${role.slug}"]`, { scroll: false, wait: 300 });
    await s.until(() => /application/.test(document.querySelector('.js-applied__more')?.textContent ?? ''), 'the count, read afresh');
    t.eq(await s.text('.js-applied__more'), '1 application so far.', 'an application that came after the page was loaded is counted when the owner opens the role');
  } finally { await s.close(); }
};

/* Audit item 15: a reader whose day is not New York's sees the closing day as given and is offered Apply on a role that closes today in New York. */
GROUPS.day = async (t) => {
  const nyDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const nyHour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  const zone = nyHour >= 5 ? 'Pacific/Kiritimati' : 'Pacific/Pago_Pago';
  const readerDay = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
  t.ok(readerDay !== nyDay, `the reader's day in ${zone} is not New York's`, { readerDay, nyDay });
  const owner = await person(`${unique('day-owner')}@example.org`, 'Day Owner');
  const role = await publish(owner, roleBody(unique('Day Church'), 'Closes today', { closingDate: nyDay }));
  const long = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${MONTHS[m - 1]} ${d}, ${y}`; };
  for (const frame of ['desktop', 'phone']) {
    const s = await open(frame, null, t);
    await s.page.emulateTimezone(zone);
    await s.goto(`/role/${role.slug}`);
    await s.until(applyButton(s), 'the role');
    const facts = await s.page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#js-sheet .js-fact')]
      .map((fact) => [fact.querySelector('dt').innerText, fact.querySelector('.js-fact__value').innerText])));
    t.eq([facts.Closes, facts.Posted], [long(nyDay), long(nyDay)], `${frame}: in ${zone}, "Closes" is the day the API gives and "Posted" is New York's day`);
    t.eq(await s.text(applyButton(s)), 'Apply', `${frame}: a role closing today in New York is offered Apply`);
    await s.goto('/');
    await s.until('#js-listwrap .js-row', 'the board');
    t.ok(await s.exists(`#js-listwrap .js-row[data-role="${role.slug}"]`), `${frame}: and is on the board`);
    await s.close();
  }
};

/* The header's account menu: who is signed in, the lists only once there is
   something in them, signing out, and deleting the account behind a dialog. */
GROUPS.account = async (t) => {
  const role = await seedRole(false);
  const files = fixtures();
  try {
    for (const frame of ['desktop', 'phone', 'narrow']) {
      const email = `${unique('leaving')}@example.org`;
      const name = 'Leaving Soon';
      const s = await open(frame, `/role/${role.slug}/apply`, t);
      await s.watchAccount();
      await s.signIn(email, name);
      await s.until('#js-q-note', 'the form');
      t.ok(!(await s.accountSeen()).includes('agree'), `${frame}: a new person signing in at Apply never meets the agreements screen`, await s.accountSeen());
      t.eq(await agreementsOf(email, name), ['privacy', 'tos'], `${frame}: and GET /me holds both documents accepted`);
      t.ok(!await s.exists('.js-acct__signin') && await s.exists('.js-acct__btn'), `${frame}: the header shows the account button, not "Sign in"`);
      t.eq(await s.page.evaluate(() => [...document.querySelectorAll('.js-acct__btn')].filter((el) => el.getBoundingClientRect().width > 0)
        .map((el) => [el.getAttribute('aria-label'), el.innerText.trim()])), [[`Account, ${name}`, 'L']], `${frame}: the account button shows the initial and is named for the person`);

      await s.accountMenu();
      t.eq(await s.texts('#js-acct-menu .js-acct__who p'), [name, email], `${frame}: the menu says who is signed in`);
      t.eq(await s.accountItems(), ['signout', 'delete'], `${frame}: with nothing applied for or posted, the menu has no lists`);
      t.eq(await s.focused(), '#js-acct-signout', `${frame}: opening the menu puts the keyboard on its first item`);
      await s.save('account-menu-empty');
      await s.key('Escape');
      t.ok(!await s.exists('#js-acct-menu'), `${frame}: Escape closes the menu`);
      t.eq(await s.focused(), frame === 'desktop' ? '#js-nav-account' : '#js-top-account', `${frame}: and the keyboard goes back to the account button`);
      await s.accountMenu();
      await s.press('#js-q-note', { wait: 200 });
      t.ok(!await s.exists('#js-acct-menu'), `${frame}: a press outside closes the menu`);

      await s.type('#js-q-note', 'Sent from the account group.');
      await s.choose('#js-file', files.pdf);
      await s.press('#js-send-application', { wait: 300 });
      await s.until(isSent, 'the application to be sent');
      t.eq(await s.accountItems(), ['applied', 'signout', 'delete'], `${frame}: once sent, the menu offers "Roles you applied for", with no reload`);
      await s.accountMenu('applied');
      await s.until(() => window.__probe().screen === 'applied', '"Roles you applied for"');
      t.eq((await s.probe()).address.split('?')[0], '/applied', `${frame}: the menu item leads to the list`);
      await s.save('account-applied');

      const who = await person(email, name);
      await publish(who, roleBody(unique('Account Menu Church'), 'Sacristan'));
      await s.reload();
      await s.until('.js-acct__btn', 'the account button after a reload');
      t.eq(await s.accountItems(), ['applied', 'posted', 'signout', 'delete'], `${frame}: with a role posted, the menu offers "Roles you posted" too`);
      await s.accountMenu();
      await s.save('account-menu');
      await s.press('#js-acct-posted', { wait: 300 });
      t.eq((await s.probe()).address.split('?')[0], '/posted', `${frame}: "Roles you posted" leads to that list`);
      t.ok(!await s.exists('#js-account') && !/Signed in as/.test(await s.text('#js-listwrap') ?? ''), `${frame}: the list's foot no longer says who is signed in`);

      await s.signOut();
      t.ok(await s.exists('.js-acct__signin') && !await s.exists('.js-acct__btn'), `${frame}: signing out puts "Sign in" back in the header`);
      t.eq((await s.probe()).step, 'signin', `${frame}: and the list asks for sign-in again`);

      await s.signIn(email, name);
      await s.accountMenu('delete');
      t.eq(await s.text('#js-dialog-title'), 'Delete your account?', `${frame}: deleting asks first`);
      t.eq(await s.texts('#js-dialog li'), ['the applications you sent, with their résumés', 'the roles you posted, which come off the board', 'the applications sent to those roles, with their résumés'], `${frame}: the dialog says what is deleted`);
      t.eq(await s.focused(), '#js-delete-cancel', `${frame}: the keyboard starts on "Keep account"`);
      t.eq(await s.page.evaluate(() => document.getElementById('js-left').inert && document.getElementById('js-right').inert && document.getElementById('js-top').inert), true, `${frame}: nothing behind the dialog can be pressed`);
      await s.save('delete-account');
      await s.key('Escape');
      t.ok(!await s.exists('#js-dialog'), `${frame}: Escape closes the dialog`);
      t.eq(await s.focused(), frame === 'desktop' ? '#js-nav-account' : '#js-top-account', `${frame}: and the keyboard goes back to the account button`);
      t.eq((await api('POST', '/auth/sessions', { body: { provider: 'dev', idToken: `${email}|${name}` } })).body.isNewUser, false, `${frame}: the account is still there`);

      await s.accountMenu('delete');
      await s.press('#js-delete-confirm', { wait: 400 });
      await s.until('#js-delete-done', 'the account to be deleted');
      t.eq(await s.text('#js-dialog-title'), 'Your account is deleted', `${frame}: the dialog says it is done`);
      await s.press('#js-delete-done', { wait: 400 });
      t.eq((await s.probe()).screen, 'browse', `${frame}: and leads back to the board`);
      t.ok(await s.exists('.js-acct__signin'), `${frame}: the header says "Sign in"`);
      t.eq((await api('POST', '/auth/sessions', { body: { provider: 'dev', idToken: `${email}|${name}` } })).body.isNewUser, true, `${frame}: the API no longer knows the account`);
      await s.goto('/applied');
      t.eq((await s.probe()).step, 'signin', `${frame}: the page is signed out`);
      await s.close();
    }
  } finally {
    files.remove();
  }
  await agreeFallback(t);
};

/* A sign-in whose acceptance cannot be recorded falls back to "Agree and continue". */
async function agreeFallback(t) {
  for (const frame of ['desktop', 'phone']) {
    const email = `${unique('agree')}@example.org`;
    const name = 'Agree Later';
    const s = await open(frame, '/post', t);
    s.expect(/status of 500/);
    s.rules.push({ match: (url, req) => req.method() === 'POST' && /\/api\/v1\/me\/agreements$/.test(url), answer: { status: 500, contentType: 'application/json', body: '{}' } });
    await s.until('#js-devsign-email', 'the sign-in panel');
    await s.type('#js-devsign-email', email);
    await s.type('#js-devsign-name', name);
    await s.press('#js-devsign-go', { wait: 300 });
    await s.until(() => document.getElementById('js').dataset.account === 'agree', 'the agreements screen');
    t.ok(await s.exists('#js-agree'), `${frame}: when the acceptance cannot be recorded, "Agree and continue" is offered`);
    t.eq(await s.text('#js-sheet .js-h1'), 'Agree to the terms', `${frame}: under its own heading`);
    t.eq(await agreementsOf(email, name), [], `${frame}: and nothing is recorded`);
    const header = await s.page.evaluate(() => {
      const shown = (sel) => [...document.querySelectorAll(sel)].filter((el) => el.getBoundingClientRect().width > 0 && el.checkVisibility({ visibilityProperty: true })).length;
      return { signIn: shown('.js-acct__signin'), account: shown('.js-acct__btn') };
    });
    t.eq(header, { signIn: 0, account: 1 }, `${frame}: while the agreements are owed the header offers the account button, never "Sign in"`);
    await s.accountMenu();
    t.eq(await s.accountItems(), ['signout', 'delete'], `${frame}: and its menu offers "Sign out"`);
    await s.key('Escape');
    await s.save('agree-fallback');
    s.rules.splice(0, s.rules.length, quiet);
    await s.press('#js-agree', { wait: 300 });
    await s.until(() => document.getElementById('js').dataset.account === 'in', 'the page to say signed in');
    t.eq(await agreementsOf(email, name), ['privacy', 'tos'], `${frame}: pressing it records both`);
    // Design §17.5: there is no start step; a new person's first step is the organization.
    t.eq((await s.probe()).step, 'organization', `${frame}: and the first posting step follows`);
    await person(email, name);
    await s.close();
  }
}

/* ── Phase 19g-S (design §17.15): hours, the line under "You applied on", Edit and Withdraw ── */

const SAVED = 'Your changes were sent.';
/* Copy deck §0, Round 9: the sentence above "Send changes" for a version not opened and one opened, then with the address box open. */
const REPLACES_BARE = (org) => `Your changes replace what you sent, so ${org} will see only the latest version when they open it.`;
const REPLACES = (org, email) => `${REPLACES_BARE(org)} Your reply address is ${email}.`;
const TELLS_BARE = (org) => `Your changes replace what you sent, and Steeple will email ${org} to say your application changed.`;
const TELLS = (org, email) => `${TELLS_BARE(org)} Your reply address is ${email}.`;
const UPDATED = (title) => `Application updated: ${title}`;
const CHANGES_SENT = (day) => `Changes sent ${day}, not opened yet`;
/* The texts a screen reader is told of as they change on the role, but for "Copy link"'s own. */
const spoken = (s) => s.page.evaluate(() => [...document.querySelectorAll('#js-sheet [role="status"], #js-sheet [aria-live], #js-sheet [role="alert"]')]
  .filter((el) => el.getBoundingClientRect().height > 0 && el.textContent.trim() && !el.closest('#js-share')).map((el) => el.textContent.trim()));
/* Drawn whole inside the window and the panel. */
const inView = (s, selector) => s.page.evaluate((sel) => {
  const r = document.querySelector(sel)?.getBoundingClientRect();
  const sheet = document.getElementById('js-sheet').getBoundingClientRect();
  return !!r && r.height > 0 && r.top >= Math.max(0, sheet.top) - 1 && r.bottom <= Math.min(window.innerHeight, sheet.bottom || window.innerHeight) + 1;
}, selector);
const WITHDRAWN = 'Your application was withdrawn.';
const NO_LONGER = 'Your application is no longer on Steeple.';
const RATE = 'Too many attempts. Try again in a minute.';
const NOT_SAVED = 'Couldn’t send your changes. Try again.';
const NOT_WITHDRAWN = 'Couldn’t withdraw your application. Try again in a moment.';
const ASK_WITHDRAW = (org) => `Withdraw your application? ${org} will no longer have your note or résumé.`;
const CHANGE_KEPT = 'steeple-jobs-change-1:';
const mine = (url) => /\/api\/v1\/me\/job-applications\/[^/?]+$/.test(url);
const changing = (url, req) => req.method() === 'PUT' && mine(url);
const withdrawing = (url, req) => req.method() === 'DELETE' && mine(url);
const problemJson = (status, body) => ({ status, contentType: 'application/problem+json', body: JSON.stringify(body) });
const dayIn = (instant, timeZone) => new Intl.DateTimeFormat('en-US', { timeZone, month: 'long', day: 'numeric' }).format(new Date(instant));
/* The line under "You applied on": in the phone's box, or under the day in the desktop's pinned head. */
const pins = (s) => s.page.evaluate(() => document.querySelectorAll('#js-map .js-mk.is-pinned').length);
/* Each fact of the state as its own line: the texts of its lines when every one starts below the one before, or what was drawn instead. */
const linesIn = (s, selector) => s.page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((el) => el.getBoundingClientRect().height > 0).map((el) => {
  const parts = [...el.children];
  const texts = parts.map((one) => one.textContent);
  const apart = parts.every((one, i) => i === 0 || one.getBoundingClientRect().top >= parts[i - 1].getBoundingClientRect().bottom - 1);
  const plain = getComputedStyle(el).listStyleType === 'none' || getComputedStyle(el).display !== 'list-item';
  return parts.length && apart && plain && texts.join('') === el.textContent ? texts : { drawn: el.innerText, apart };
}), selector);
const stateLine = async (s) => (await linesIn(s, s.phone ? '#js-sheet .js-role__sent .js-applied__state' : '#js-sheet .js-role__on .js-applied__state'))[0] ?? null;
const rowLines = (s) => linesIn(s, '#js-listwrap .js-row__under');
/* A row of "Roles you applied for" (design §17.18): three parts, the title with the row's whole width and on as few lines as that
   width allows, the organization and place under it, and one status line under that. */
const appliedRow = (s, slug) => s.page.evaluate((one) => {
  const row = document.querySelector(`#js-listwrap .js-row[data-role="${one}"]`);
  if (!row) return null;
  const box = (el) => el.getBoundingClientRect();
  const [title, meta, under] = row.children;
  const look = getComputedStyle(row);
  const inner = box(row).width - parseFloat(look.paddingLeft) - parseFloat(look.paddingRight);
  const range = document.createRange();
  range.selectNodeContents(title);
  const lines = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
  const alone = Object.assign(document.createElement('span'), { className: 'js-row__title', textContent: title.textContent });
  Object.assign(alone.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'nowrap' });
  row.append(alone);
  const fits = box(alone).width <= inner;
  alone.remove();
  return {
    parts: [...row.children].map((el) => el.className),
    stacked: box(meta).top >= box(title).bottom - 1 && box(under).top >= box(meta).bottom - 1,
    titleWidth: Math.abs(box(title).width - inner) <= 1,
    titleLines: !fits || lines === 1,
    status: [...under.children].map((el) => el.textContent),
  };
}, slug);
const appliedShape = (status) => ({ parts: ['js-row__title', 'js-row__meta', 'js-row__under'], stacked: true, titleWidth: true, titleLines: true, status: [status] });
const sentNote = (s) => s.page.evaluate(() => [...document.querySelectorAll('#js-sheet .js-applied__note')].find((el) => el.getBoundingClientRect().height > 0)?.innerText ?? null);
const sentFile = (s) => s.page.evaluate(() => [...document.querySelectorAll('#js-sheet .js-applied__file')].find((el) => el.getBoundingClientRect().height > 0)?.innerText ?? null);
const keptChanges = (s) => s.page.evaluate((prefix) => Object.fromEntries(Object.keys(window.sessionStorage).filter((key) => key.startsWith(prefix))
  .map((key) => [key.slice(prefix.length), JSON.parse(window.sessionStorage.getItem(key))])), CHANGE_KEPT);
/* Drawn whole in view, and not under the role's pinned head. */
const clearOfHead = (s, selector) => s.page.evaluate((sel) => {
  const el = [...document.querySelectorAll(sel)].find((one) => one.getBoundingClientRect().height > 0);
  if (!el) return 'not on the screen';
  const r = el.getBoundingClientRect();
  const head = document.querySelector('#js-sheet .js-role__top');
  const below = head && getComputedStyle(head).position === 'sticky' ? head.getBoundingClientRect().bottom : 0;
  const sheet = document.getElementById('js-sheet').getBoundingClientRect();
  const bottom = Math.min(window.innerHeight, sheet.height ? sheet.bottom : window.innerHeight);
  return r.top >= below - 1 && r.bottom <= bottom + 1 ? true : { top: Math.round(r.top), bottom: Math.round(r.bottom), below: Math.round(below), end: Math.round(bottom) };
}, selector);
const LONG = Array.from({ length: 14 }, (unused, i) => `Paragraph ${i + 1} of a role long enough that its panel scrolls while the edit form is open, so a form that closes must bring its block back into view.`).join('\n\n');
const counting = (s, match) => {
  const seen = [];
  s.page.on('request', (req) => { if (match(req.url(), req)) seen.push(req.url()); });
  return seen;
};

async function applicationsOf(who) {
  return (await api('GET', '/me/job-applications', { token: (await person(who.email, who.name)).token })).body.items;
}

async function changeOverApi(who, id, note) {
  const form = new FormData();
  form.append('note', note);
  form.append('replyEmail', who.email);
  const response = await fetch(`${API}/api/v1/me/job-applications/${id}`, {
    method: 'PUT', body: form, headers: { authorization: `Bearer ${who.token}`, 'x-forwarded-for': clientAddress() },
  });
  if (response.status !== 200) throw new Error(`changing ${id} answered ${response.status}: ${await response.text()}`);
  return response.json();
}

async function markOpened(owner, role, id) {
  const answer = await api('PATCH', `/me/jobs/${role.id}/applications/${id}`, { token: owner.token, body: { opened: true } });
  if (answer.status !== 200) throw new Error(`opening ${id} answered ${answer.status}`);
  return answer.body;
}

/* Every text the line under "You applied on" and the rows' lines ever show, from the page's first paint. */
async function watchStates(s) {
  await s.page.evaluateOnNewDocument(() => {
    window.__states = [];
    const read = () => {
      const now = [...document.querySelectorAll('.js-applied__state, .js-row__under')].map((el) => [...el.children].map((line) => line.textContent).join(' / ')).join(' | ');
      if (now && window.__states.at(-1) !== now) window.__states.push(now);
    };
    new MutationObserver(read).observe(document, { subtree: true, childList: true, characterData: true });
  });
}
/* Each different line drawn since the page loaded, in order. */
const statesSeen = async (s) => [...new Set((await s.page.evaluate(() => window.__states ?? [])).flatMap((one) => one.split(' | ')))];

/* The employment fact as the app draws it and as the API's page prints it (RoleText.EmploymentFact, HoursNote). */
GROUPS.hours = async (t) => {
  const owner = await person(`${unique('hours-owner')}@example.org`, 'Hours Owner');
  const cases = [
    [{ employment: 'partTime', hoursPerWeek: 20, hoursNote: '20 hours a week.' }, 'Part-time, 20 hours a week', null],
    [{ employment: 'contract', hoursPerWeek: 1, hoursNote: 'Sundays included.' }, 'Contract, 1 hour a week', '“Sundays included.”'],
    [{ employment: 'bivocational', hoursPerWeek: 25, hoursNote: '25 hrs/week' }, 'Bivocational, 25 hours a week', null],
    [{ employment: 'partTime', hoursPerWeek: 12, hoursNote: '120 hours a week over the summer.' }, 'Part-time, 12 hours a week', '“120 hours a week over the summer.”'],
    [{ employment: 'fullTime', hoursPerWeek: 40, hoursNote: null }, 'Full-time', null],
    [{ employment: 'interim', hoursNote: 'About 20 hours a week.' }, 'Interim', '“About 20 hours a week.”'],
  ];
  const roles = [];
  for (const [more] of cases) roles.push(await publish(owner, roleBody(unique('Hours Church'), 'Hours role', more)));
  const fact = (doc) => {
    const el = [...doc.querySelectorAll('.js-fact')].find((one) => one.querySelector('dt').textContent === 'Employment');
    return el && { value: el.querySelector('.js-fact__value').textContent, note: el.querySelector('.js-fact__note')?.textContent ?? null, html: el.outerHTML };
  };
  const direct = await open('desktop', '/', t);
  // The API never stores hours on a full-time role, so the page's own rule is read from its module, as Review's draft can hold both.
  t.eq(await direct.page.evaluate(async () => {
    const vocab = await import('/src/data/vocab.js');
    return [vocab.employmentFact({ employment: 'fullTime', hoursPerWeek: 40 }), vocab.employmentFact({ employment: 'partTime', hoursPerWeek: null }),
      vocab.hoursNoteBeyond({ hoursNote: '20 hours per week', hoursPerWeek: 20 }), vocab.hoursNoteBeyond({ hoursNote: '   ', hoursPerWeek: null })];
  }), ['Full-time', 'Part-time', null, null], 'employmentFact keeps hours off Full-time and off a role with none; hoursNoteBeyond drops a note that is only the figure, and a blank one');
  await direct.close();
  for (const frame of ['desktop', 'phone']) {
    const s = await open(frame, '/', t);
    for (let i = 0; i < cases.length; i += 1) {
      const [more, value, note] = cases[i];
      await s.goto(`/role/${roles[i].slug}`);
      await s.until(() => document.getElementById('js-sheet')?.getAttribute('data-key') !== 'printed-role' && !!document.querySelector('#js-sheet .js-fact'), 'the app\'s panel');
      const app = await s.page.evaluate(`(${fact.toString()})(document)`);
      const printed = await s.page.evaluate(async (one, read) => {
        const html = await (await fetch(`/role/${one}`)).text();
        return eval(read)(new DOMParser().parseFromString(html, 'text/html'));
      }, roles[i].slug, `(${fact.toString()})`);
      t.eq([app.value, app.note], [value, note], `${frame}: ${JSON.stringify(more)} reads "${value}"${note ? ` with ${note}` : ''}`);
      t.eq(app.html, printed.html, `${frame}: and the fact is the API's page's own markup`);
    }
    await s.close();
  }
};

/* Design §17.15 to §17.18: the lines under "You applied on" in every state, one fact to a line: "Not opened yet"; "Opened by
   {Organization} on {day}"; after a change the opening kept, then "Changes sent {day}, not opened yet" on a line of its own, straight
   after "Send changes" and after a reload; opened again, the later day; changed and never opened, "Changes sent {day}, not opened
   yet". A row in "Roles you applied for" is three lines and its status the latest fact alone: "Applied {day}, not opened yet",
   "Opened {day}", "Changes sent {day}, not opened yet". Never another state first. Days are the API's instants in the machine's
   own zone. */
GROUPS.status = async (t) => {
  const owner = await person(`${unique('status-owner')}@example.org`, 'Status Owner');
  const church = unique('Status Church');
  const role = await publish(owner, roleBody(church, 'Director of Student Ministries'));
  const unread = await publish(owner, roleBody(church, 'Status role never opened'));
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const on = (instant) => dayIn(instant, here);
  const openedBy = (day) => [`Opened by ${church} on ${day}`];
  const since = (opened, updated) => [`Opened by ${church} on ${on(opened)}`, `Changes sent ${on(updated)}, not opened yet`];
  const seen = (lines) => lines.join(' / ');
  for (const frame of ['desktop', 'phone']) {
    const seeker = { email: `${unique('status')}@example.org`, name: 'Status Seeker' };
    const who = await person(seeker.email, seeker.name);
    const made = await applyOverApi(who, role.slug, pdfBytes(), 'cv.pdf');
    const s = await open(frame, null, t);
    await watchStates(s);
    await s.goto(`/role/${role.slug}`);
    await s.signIn(seeker.email, seeker.name);
    await s.until('#js-sheet .js-applied__state', 'the line under "You applied on"');
    t.eq(await stateLine(s), ['Not opened yet'], `${frame}: an application nobody has opened says "Not opened yet"`);
    t.eq(await s.text(appliedSay(s)), `You applied on ${on(made.appliedAtUtc)}`, `${frame}: under "You applied on {day}"`);
    t.ok(await s.page.evaluate(() => {
      const line = [...document.querySelectorAll('#js-sheet .js-applied__state')].find((el) => el.getBoundingClientRect().height > 0);
      const look = getComputedStyle(line);
      return look.color !== getComputedStyle(document.querySelector('.js-q__error') ?? document.body).color && !line.matches('[role="alert"]') && parseFloat(look.fontSize) <= 14;
    }), `${frame}: in the quiet small face, never an error's colour or role`);
    await s.save('status-not-opened');
    await s.accountMenu('applied');
    await s.until('#js-listwrap .js-row__under', 'the list');
    t.eq(await rowLines(s), [[`Applied ${on(made.appliedAtUtc)}, not opened yet`]], `${frame}: "Roles you applied for" says "Applied {day}, not opened yet" under the row`);
    t.eq(await appliedRow(s, role.slug), appliedShape(`Applied ${on(made.appliedAtUtc)}, not opened yet`),
      `${frame}: the row is three lines, the title one line with the row's whole width, then the organization, then that line alone`);

    const first = await markOpened(owner, role, made.id);
    const late = { match: (url) => /\/api\/v1\/me\/(jobs|job-applications)(\?|$)/.test(url), delay: 2000 };
    s.rules.push(late);
    await s.reload();
    await s.until('#js-listwrap .js-row__under', 'the list after a reload', 15000);
    s.rules.splice(s.rules.indexOf(late), 1);
    t.eq(await rowLines(s), [[`Opened ${on(first.openedAtUtc)}`]], `${frame}: once the employer opens it, a reload of the list says "Opened {day}"`);
    t.eq(await appliedRow(s, role.slug), appliedShape(`Opened ${on(first.openedAtUtc)}`), `${frame}: still three lines`);
    t.eq(await statesSeen(s), frame === 'desktop' ? [`Opened ${on(first.openedAtUtc)}`, seen(openedBy(on(first.openedAtUtc)))] : [`Opened ${on(first.openedAtUtc)}`],
      `${frame}: with the reads held back 2 s, no other line was drawn first${frame === 'desktop' ? ' (the row and the role open beside it)' : ''}`);
    await s.goto(`/role/${role.slug}`);
    await s.until('#js-sheet .js-applied__state', 'the role');
    t.eq(await stateLine(s), openedBy(on(first.openedAtUtc)), `${frame}: the role page says who opened it, "Opened by {Organization} on {day}"`);
    t.eq(await statesSeen(s), [seen(openedBy(on(first.openedAtUtc)))], `${frame}: and drew no other line first`);
    await s.save('status-opened');

    await s.signOut();
    t.ok(!await s.exists('#js-sheet .js-applied__state'), `${frame}: signed out, the role says nothing of it`);
    await s.signIn(seeker.email, seeker.name);
    await s.until('#js-sheet .js-applied__state', 'the line after signing in again');
    t.eq(await stateLine(s), openedBy(on(first.openedAtUtc)), `${frame}: signing in again says "Opened by {Organization} on {day}"`);

    await s.press('#js-sent-edit', { wait: 200 });
    await s.type('#js-c-note', 'Changed after it was opened.');
    await s.press('#js-sent-save', { wait: 80 });
    await s.until('#js-sent-said', `"${SAVED}"`);
    const changed = (await applicationsOf(seeker))[0];
    t.eq([changed.openedAtUtc, !!changed.updatedAtUtc], [first.openedAtUtc, true], `${frame}: the API keeps the opening through the change`);
    t.eq(await stateLine(s), since(first.openedAtUtc, changed.updatedAtUtc),
      `${frame}: straight after "Send changes", with no reload, two lines: "Opened by {Organization} on {day}", then "Changes sent {day}, not opened yet"`);
    await s.save('status-changed-after-opening');
    await s.reload();
    await s.until('#js-sheet .js-applied__state', 'the line after a reload');
    t.eq(await stateLine(s), since(first.openedAtUtc, changed.updatedAtUtc), `${frame}: and a reload says the same`);
    t.eq(await statesSeen(s), [seen(since(first.openedAtUtc, changed.updatedAtUtc))], `${frame}: and drew no other line first`);
    await s.accountMenu('applied');
    await s.until('#js-listwrap .js-row__under', 'the list');
    t.eq(await rowLines(s), [[`Changes sent ${on(changed.updatedAtUtc)}, not opened yet`]],
      `${frame}: its row says only the latest fact, "Changes sent {day}, not opened yet"`);
    t.eq(await appliedRow(s, role.slug), appliedShape(`Changes sent ${on(changed.updatedAtUtc)}, not opened yet`), `${frame}: still three lines`);
    await s.save('status-changed-row');

    const again = await markOpened(owner, role, made.id);
    t.ok(Date.parse(again.openedAtUtc) >= Date.parse(changed.updatedAtUtc), `${frame}: the employer's open moves the opening to the change or later`, again.openedAtUtc);
    await s.reload();
    await s.until('#js-listwrap .js-row__under', 'the list after the employer opens it again');
    t.eq(await rowLines(s), [[`Opened ${on(again.openedAtUtc)}`]], `${frame}: opened again, the row says "Opened {day}" with the later day`);
    await s.goto(`/role/${role.slug}`);
    await s.until('#js-sheet .js-applied__state', 'the line after the employer opens it again');
    t.eq(await stateLine(s), openedBy(on(again.openedAtUtc)), `${frame}: and the role page "Opened by {Organization} on {day}"`);

    const never = await applyOverApi(who, unread.slug, pdfBytes(), 'cv.pdf');
    const edited = await changeOverApi(who, never.id, 'Changed before anyone opened it.');
    await s.goto(`/role/${unread.slug}`);
    await s.until('#js-sheet .js-applied__state', 'the line on a role changed and never opened');
    t.eq(await stateLine(s), [`Changes sent ${on(edited.updatedAtUtc)}, not opened yet`], `${frame}: changed and never opened, "Changes sent {day}, not opened yet"`);
    await s.close();
  }

  // The day is the reader's own, as "You applied on" is.
  const nyHour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  const zone = nyHour >= 5 ? 'Pacific/Kiritimati' : 'Pacific/Pago_Pago';
  const seeker = { email: `${unique('status-zone')}@example.org`, name: 'Zone Seeker' };
  const who = await person(seeker.email, seeker.name);
  const made = await applyOverApi(who, role.slug, pdfBytes(), 'cv.pdf');
  const opened = await markOpened(owner, role, made.id);
  const local = dayIn(opened.openedAtUtc, zone);
  t.ok(local !== dayIn(opened.openedAtUtc, 'America/New_York'), `the day in ${zone} is not New York's`, local);
  const s = await open('desktop', null, t);
  await s.page.emulateTimezone(zone);
  await s.goto(`/role/${role.slug}`);
  await s.signIn(seeker.email, seeker.name);
  await s.until('#js-sheet .js-applied__state', 'the line');
  t.eq([await s.text('.js-role__day'), await stateLine(s)], [`You applied on ${dayIn(made.appliedAtUtc, zone)}`, openedBy(local)], `in ${zone}, the days are the reader's own`);
  const changed = await changeOverApi(who, made.id, 'Changed in another zone.');
  await s.reload();
  await s.until('#js-sheet .js-applied__state', 'the line after a change');
  t.eq(await stateLine(s), [`Opened by ${church} on ${local}`, `Changes sent ${dayIn(changed.updatedAtUtc, zone)}, not opened yet`],
    `in ${zone}, both days of a change after an opening are the reader's own`);
  await s.close();
};

/* Design §17.15: Edit reopens the apply form in place; Cancel; Save without and with a new file; a reload mid-edit. */
GROUPS.edit = async (t) => {
  const owner = await person(`${unique('edit-owner')}@example.org`, 'Edit Owner');
  const orgName = unique('Edit Church');
  const role = await publish(owner, roleBody(orgName, 'Edit role', { statementOfFaith: true, summary: LONG }));
  const files = fixtures();
  try {
    for (const frame of ['desktop', 'phone']) {
      const seeker = { email: `${unique('edit')}@example.org`, name: 'Edit Seeker' };
      const s = await open(frame, `/role/${role.slug}/apply`, t);
      await s.signIn(seeker.email, seeker.name);
      await s.until('#js-q-note', 'the form');
      await s.type('#js-q-note', NOTE);
      await s.choose('#js-file', files.pdf);
      await s.press('#js-send-application', { wait: 600 });
      await s.until(isSent, '"Application sent"');
      await s.goto(`/role/${role.slug}`);
      await s.until('#js-sent-edit', 'Edit under what was sent');
      t.eq(await s.texts('#js-sheet .js-sent__acts .js-textbtn'), ['Edit', 'Withdraw'], `${frame}: under what was sent, "Edit" and "Withdraw"`);
      t.ok(await s.page.evaluate(() => {
        const buttons = [...document.querySelectorAll('#js-sheet .js-sent__acts .js-textbtn')];
        const look = buttons.map((el) => getComputedStyle(el));
        return look.every((one) => one.backgroundColor === 'rgba(0, 0, 0, 0)' && one.borderTopWidth === '0px')
          && buttons[1].getBoundingClientRect().left - buttons[0].getBoundingClientRect().right >= 4;
      }), `${frame}: two quiet text buttons with room between them, no ground and no border`);
      const address = (await s.probe()).address;
      const puts = counting(s, changing);
      await watchParts(s);

      await s.press('#js-sent-edit', { wait: 200 });
      const form = await s.page.evaluate(() => ({
        inPlace: !!document.querySelector('#js-sheet .js-applied.is-editing #js-c-note'),
        layer: document.getElementById('js').dataset.layer,
        note: document.getElementById('js-c-note')?.value,
        resume: [document.getElementById('js-c-resume-label')?.innerText, document.querySelector('#js-sheet .is-editing .js-file__name')?.innerText, document.getElementById('js-c-file')?.innerText],
        name: !!document.getElementById('js-c-name'),
        tick: !!document.querySelector('#js-sheet .js-agree, #js-q-statement'),
        go: [document.getElementById('js-sent-save')?.innerText, document.getElementById('js-sent-cancel')?.innerText],
        focus: document.activeElement?.id,
      }));
      t.eq(form, {
        inPlace: true, layer: '', note: NOTE, resume: ['Résumé', 'Suite Resume.pdf', 'Choose another file'], name: false, tick: false,
        go: ['Send changes', 'Cancel'], focus: 'js-c-note',
      }, `${frame}: Edit opens the form in place, filled with the note as sent, the stored résumé named with "Choose another file", never the statement again, "Send changes", and the keyboard in the note`);
      t.eq((await s.probe()).address, address, `${frame}: on the same address, not a new page`);
      t.eq(await s.text('#js-sheet .is-editing .js-sees'), REPLACES(orgName, seeker.email),
        `${frame}: never opened, the sentence says the organization will see only the latest version, and names the reply address as sent`);
      await s.save('edit-open');
      await s.press('#js-c-email', { wait: 200 });
      t.eq([await s.text('#js-sheet .is-editing .js-sees'), await s.value('#js-c-replyEmail'), await s.focused()], [REPLACES_BARE(orgName), seeker.email, '#js-c-replyEmail'],
        `${frame}: "${OTHER_EMAIL}" still opens the address, the sentence then printing none`);
      await s.type('#js-c-replyEmail', `other-${seeker.email}`);
      t.eq([await s.text('#js-sheet .is-editing .js-sees'), await s.value('#js-c-replyEmail')], [REPLACES_BARE(orgName), `other-${seeker.email}`],
        `${frame}: and a new address typed is in its box`);

      await s.type('#js-c-note', 'Not this.');
      await s.press('#js-sent-cancel', { wait: 200 });
      t.eq([await sentNote(s), await s.focused(), puts.length, await keptChanges(s)], [NOTE, '#js-sent-edit', 0, {}],
        `${frame}: Cancel leaves what was sent, sends nothing, forgets the edit and puts the keyboard on Edit`);
      t.eq(await clearOfHead(s, '#js-sheet .js-applied:has(#js-sent-edit)'), true, `${frame}: with what was sent in view, clear of the pinned head`);

      await s.press('#js-sent-edit', { wait: 200 });
      t.eq(await s.value('#js-c-note'), NOTE, `${frame}: Edit again starts from what was sent`);
      await s.type('#js-c-note', 'A changed note.');
      s.rules.push({ match: changing, once: true, delay: 1500 });
      await s.press('#js-sent-save', { wait: 80 });
      t.eq(await s.text('#js-sent-save'), 'Sending', `${frame}: "Send changes" says "Sending" while it is out`);
      await s.press('#js-sent-save', { wait: 80 });
      await s.until('#js-sent-said', `"${SAVED}"`);
      t.eq(puts.length, 1, `${frame}: two presses send one change`);
      t.eq((await partsSent(s)).filter(([part]) => part !== 'extra'), [['note', 'A changed note.'], ['replyEmail', seeker.email]], `${frame}: the change carries the note and the address, and no résumé or name part`);
      t.eq([await sentNote(s), await sentFile(s), await stateLine(s), await s.text('#js-sent-said'), await s.focused()],
        ['A changed note.', 'Suite Resume.pdf', [CHANGES_SENT(today())], CHANGES_SENT(today()), '#js-sent-said'],
        `${frame}: the block shows the new words and the same file, and the status line "Changes sent {day}, not opened yet" takes the keyboard`);
      t.eq([await s.page.evaluate(() => document.getElementById('js-sent-said').matches('.js-applied__state > .js-applied__line:last-child[tabindex="-1"]')),
        await s.exists('#js-sheet .js-sent__said'), (await s.page.evaluate(() => document.getElementById('js-sheet').innerText)).includes(SAVED), await spoken(s)],
      [true, false, false, [CHANGES_SENT(today())]],
      `${frame}: no "${SAVED}" under Edit and Withdraw; the status line is the one thing said`);
      t.eq(await clearOfHead(s, '#js-sheet .js-applied:has(#js-sent-edit)'), true, `${frame}: the saved block is in view whole, not left under the pinned head by the form's scroll`);
      t.eq(await inView(s, '#js-sent-said'), true, `${frame}: and so is the status line`);
      let held = (await applicationsOf(seeker))[0];
      t.eq([held.note, held.resume.fileName, !!held.updatedAtUtc], ['A changed note.', 'Suite Resume.pdf', true], `${frame}: the API holds the new note and the stored file`);
      await s.save('edit-saved');

      await s.press('#js-sent-edit', { wait: 200 });
      t.ok(!await s.exists('#js-sent-said'), `${frame}: the saved line goes once Edit is pressed again`);
      await s.choose('#js-c-file', files.word);
      t.eq([await s.text('#js-sheet .is-editing .js-file__name'), await s.focused()], ['Suite Resume.docx', '#js-c-file-remove'], `${frame}: a new file is named, with "Remove" holding the keyboard`);
      await s.press('#js-c-file-remove', { wait: 200 });
      t.eq([await s.text('#js-sheet .is-editing .js-file__name'), await s.focused()], ['Suite Resume.pdf', '#js-c-file'], `${frame}: "Remove" puts back the stored file`);
      await s.choose('#js-c-file', files.word);
      await s.press('#js-sent-save', { wait: 300 });
      await s.until('#js-sent-said', 'saved with a new file');
      t.eq((await partsSent(s)).filter(([part]) => part === 'resume').length, 1, `${frame}: a new file is sent as the résumé part`);
      held = (await applicationsOf(seeker))[0];
      t.eq([await sentFile(s), held.resume.fileName], ['Suite Resume.docx', 'Suite Resume.docx'], `${frame}: and replaces the stored one`);

      await s.press('#js-sent-edit', { wait: 200 });
      await s.type('#js-c-note', 'Half made.');
      const me = await meId(seeker.email, seeker.name);
      t.eq(await keptChanges(s), { [held.id]: { userId: me, name: '', note: 'Half made.', replyEmail: seeker.email, emailOpen: false } },
        `${frame}: a half-made edit is kept in the tab under the application, with the account's id and nothing else about the person`);
      t.eq(await s.page.evaluate(() => Object.entries(window.localStorage)), [['steeple-jobs-signed-in', '1']], `${frame}: nothing in storage that outlives the session but the flag saying someone may be signed in`);
      await s.reload();
      await s.until('#js-c-note', 'the edit after a reload');
      t.eq([await s.value('#js-c-note'), await sentNote(s)], ['Half made.', null], `${frame}: a reload mid-edit returns to the form with what was typed`);
      await s.save('edit-reloaded');
      await s.press('#js-sent-cancel', { wait: 200 });
      t.eq([await sentNote(s), await keptChanges(s)], ['A changed note.', {}], `${frame}: and Cancel then leaves what was saved`);
      await s.close();
    }
  } finally {
    files.remove();
  }
};

/* Design §17.19: the edit form says whether Steeple will email the organization, and the employer's mail does what it says. */
GROUPS.editTells = async (t) => {
  const ownerEmail = `${unique('tells-owner')}@example.org`;
  const owner = await person(ownerEmail, 'Tells Owner');
  const church = `The Episcopal Church of Saint Bartholomew and All Saints in the Diocese of Northern Virginia ${unique('Parish')}`;
  const role = await publish(owner, roleBody(church, unique('Tells role')));
  const updatedMail = async () => (await mailbox()).filter((one) => one.to === ownerEmail && one.subject === UPDATED(role.title));
  /* The inbox row is written with the email's outbox row, so it answers at once where the mailbox waits for the worker. */
  const notices = async (id) => (await api('GET', '/me/notifications?pageSize=50', { token: owner.token })).body.items
    .filter((one) => one.type === 'jobApplicationChanged' && one.payload.applicationId === id);
  const sentence = (s) => s.text('#js-sheet .is-editing .js-sees');
  async function edit(s, note) {
    await s.reload();
    await s.until('#js-sent-edit', 'Edit under what was sent', 15000);
    await s.press('#js-sent-edit', { wait: 200 });
    await s.until('#js-c-note', 'the edit form');
    if (note == null) return;
    await s.type('#js-c-note', note);
    await s.press('#js-sent-save', { wait: 300 });
    await s.until('#js-sent-said', 'the change sent');
  }
  for (const frame of ['desktop', 'phone']) {
    const seeker = { email: `${unique('tells')}@example.org`, name: 'Tells Seeker' };
    const who = await person(seeker.email, seeker.name);
    const made = await applyOverApi(who, role.slug, pdfBytes(), 'cv.pdf');
    const s = await open(frame, `/role/${role.slug}`, t);
    await s.signIn(seeker.email, seeker.name);

    await edit(s);
    t.eq(await sentence(s), REPLACES(church, seeker.email), `${frame}: not opened, the organization will see only the latest version, and the reply address is named`);
    t.eq((await s.page.evaluate(() => document.querySelector('#js-sheet .is-editing .js-sees').scrollWidth <= document.querySelector('#js-sheet .is-editing .js-sees').clientWidth)), true,
      `${frame}: the long organization's name wraps inside the form`);
    await s.save('tells-unopened');
    await s.press('#js-c-email', { wait: 200 });
    t.eq(await sentence(s), REPLACES_BARE(church), `${frame}: with the address box open, the reply address sentence is left out`);
    await s.save('tells-unopened-address');
    await s.press('#js-sent-cancel', { wait: 200 });
    await edit(s, 'Changed before anyone opened it.');
    t.eq((await notices(made.id)).length, 0, `${frame}: a change to an application never opened tells the organization nothing`);

    await markOpened(owner, role, made.id);
    await edit(s);
    t.eq(await sentence(s), TELLS(church, seeker.email), `${frame}: opened, Steeple will email the organization, and the reply address is named`);
    await s.save('tells-opened');
    await s.press('#js-c-email', { wait: 200 });
    t.eq(await sentence(s), TELLS_BARE(church), `${frame}: with the address box open, the reply address sentence is left out`);
    await s.save('tells-opened-address');
    await s.press('#js-sent-cancel', { wait: 200 });
    await edit(s, 'Changed after it was opened.');
    const told = await notices(made.id);
    t.eq(told.map((one) => [one.payload.applicantName, one.payload.jobTitle, one.payload.employerName, one.payload.deepLink]),
      [[seeker.name, role.title, church, `/posted/${role.id}/applications/${made.id}`]], `${frame}: the change to the opened version is one inbox row for the organization, linking to that application`);

    let mail = [];
    for (let i = 0; i < 30 && mail.length < 1; i += 1) {
      mail = (await updatedMail()).filter((one) => one.textBody.includes(made.id));
      if (mail.length < 1) await sleep(500);
    }
    const link = `/?goto=${encodeURIComponent(`/posted/${role.id}/applications/${made.id}`)}`;
    t.eq(mail.length, 1, `${frame}: the change to the opened version sends the organization one email, and the change before the opening sent none`);
    t.ok(mail[0]?.textBody.startsWith(`${seeker.name} updated their application for ${role.title} at ${church}.\n\nTheir latest note and résumé are on Steeple, under Roles you posted.\n\nRead the application: `)
      && mail[0].textBody.trimEnd().endsWith(link), `${frame}: in the deck's words, linking to that application`, mail[0]?.textBody);
    t.ok(!/Changed (before|after)|example\.org|cv\.pdf/.test((mail[0]?.subject ?? '') + (mail[0]?.textBody ?? '')),
      `${frame}: never the note, the reply address or the résumé`);

    await edit(s);
    t.eq(await sentence(s), REPLACES(church, seeker.email), `${frame}: once changed after the opening, the form says the organization will see only the latest version`);
    await s.press('#js-sent-cancel', { wait: 200 });
    await edit(s, 'Changed again before it was opened again.');
    t.eq((await notices(made.id)).length, 1, `${frame}: a second change before another opening tells the organization nothing more`);

    await markOpened(owner, role, made.id);
    await edit(s, 'Changed after a second opening.');
    t.eq((await notices(made.id)).length, 2, `${frame}: opened again and changed again, the organization is told again`);
    await s.close();
  }
};

/* An account named after its email is asked its name when editing, filled from what was sent, and the name is always sent. */
GROUPS.editName = async (t) => {
  const owner = await person(`${unique('ename-owner')}@example.org`, 'Edit Name Owner');
  const role = await publish(owner, roleBody(unique('Edit Name Church'), 'Edit name'));
  const local = unique('ename');
  const seeker = { email: `${local}@example.org`, name: local };
  const who = await person(seeker.email, seeker.name);
  const form = new FormData();
  form.append('note', 'Named on the form.');
  form.append('replyEmail', seeker.email);
  form.append('name', 'Ruth Named');
  form.append('resume', new Blob([pdfBytes()]), 'cv.pdf');
  const sent = await fetch(`${API}/api/v1/jobs/${role.slug}/applications`, { method: 'POST', body: form, headers: { authorization: `Bearer ${who.token}`, 'x-forwarded-for': clientAddress() } });
  t.eq(sent.status, 201, 'applied under a typed name');
  const s = await open('phone', `/role/${role.slug}`, t);
  await s.signIn(seeker.email, seeker.name);
  await s.until('#js-sent-edit', 'Edit');
  await watchParts(s);
  await s.press('#js-sent-edit', { wait: 200 });
  t.eq([await s.value('#js-c-name'), await s.focused()], ['Ruth Named', '#js-c-name'], 'the name box holds the name as sent, and has the keyboard');
  await s.type('#js-c-name', '');
  await s.press('#js-sent-save', { wait: 200 });
  t.eq([await s.text('#js-c-err-name'), await s.focused()], ['Enter your name.', '#js-c-name'], 'an empty name is refused at the field');
  await s.type('#js-c-name', 'Ruth Renamed');
  await s.press('#js-sent-save', { wait: 300 });
  await s.until('#js-sent-said', 'saved');
  t.eq((await partsSent(s)).find(([part]) => part === 'name'), ['name', 'Ruth Renamed'], 'the name is sent as its own part');
  const received = await api('GET', `/me/jobs/${role.id}/applications`, { token: owner.token });
  t.eq(received.body.items[0].applicantName, 'Ruth Renamed', 'and the employer reads it');
  await s.close();
};

/* Every failure of a change has its sentence: at the field for a refused field, in place for the rest; 404 returns the role to Apply. */
GROUPS.editFails = async (t) => {
  const owner = await person(`${unique('efail-owner')}@example.org`, 'Edit Fail Owner');
  const role = await publish(owner, roleBody(unique('Edit Fail Church'), 'Edit fail'));
  const files = fixtures();
  const seeker = { email: `${unique('efail')}@example.org`, name: 'Edit Fail Seeker' };
  const who = await person(seeker.email, seeker.name);
  const made = await applyOverApi(who, role.slug, pdfBytes(), 'cv.pdf');
  const s = await open('desktop', `/role/${role.slug}`, t);
  s.expect(/status of (404|413|422|429|500)|ERR_FAILED|Failed to load/);
  s.expect(/job-applications/);
  try {
    await s.signIn(seeker.email, seeker.name);
    await s.until('#js-sent-edit', 'Edit');
    const puts = counting(s, changing);
    await s.press('#js-sent-edit', { wait: 200 });

    await s.type('#js-c-note', '');
    await s.press('#js-sent-save', { wait: 200 });
    t.eq([await s.text('#js-c-err-note'), await s.focused(), puts.length], ['Write a note.', '#js-c-note', 0], 'an empty note: "Write a note." at the field, the keyboard there, nothing sent');
    await s.type('#js-c-note', 'Still here.');
    t.ok(await hidden(s, '#js-c-err-note'), 'typing clears it');
    await s.press('#js-c-email', { wait: 200 });
    t.eq(await s.focused(), '#js-c-replyEmail', '"Use another email for this application" opens the address with the keyboard in it');
    await s.type('#js-c-replyEmail', 'nope');
    await s.press('#js-sent-save', { wait: 200 });
    t.eq([await s.text('#js-c-err-replyEmail'), await s.focused(), puts.length], ['Enter a valid email address.', '#js-c-replyEmail', 0], 'a wrong address is refused at its field');
    await s.type('#js-c-replyEmail', seeker.email);

    await s.choose('#js-c-file', files.picture);
    t.eq([await s.text('#js-c-err-resume'), await s.focused(), await s.text('#js-sheet .is-editing .js-file__name')], [UNREADABLE, '#js-c-file', 'cv.pdf'],
      'a picture is refused as it is chosen, beside the résumé, and the stored file stays');
    await s.choose('#js-c-file', files.large);
    t.eq(await s.text('#js-c-err-resume'), TOO_LARGE, 'so is a file over 5 MB');

    const answer = (status, body) => s.rules.push({ match: changing, once: true, answer: problemJson(status, body) });
    answer(422, { status: 422, code: 'validation_failed', detail: 'x', errors: { note: ['Keep your note to 4,000 characters or fewer.'] } });
    await s.press('#js-sent-save', { wait: 400 });
    t.eq([await s.text('#js-c-err-note'), await s.focused()], ['Keep your note to 4,000 characters or fewer.', '#js-c-note'], 'a field the API refuses is said at that field, with the keyboard there');
    await s.choose('#js-c-file', files.pdf);
    answer(413, {});
    await s.press('#js-sent-save', { wait: 400 });
    t.eq(await s.text('#js-c-err-resume'), TOO_LARGE, 'a body the server in front refuses as too large is said at the résumé');
    await s.press('#js-c-file-remove', { wait: 200 });
    for (const [status, body, said, label] of [
      [429, { status: 429, code: 'rate_limited', detail: 'x' }, RATE, 'too many attempts'],
      [500, { status: 500, detail: 'x' }, NOT_SAVED, 'anything else'],
    ]) {
      answer(status, body);
      await s.press('#js-sent-save', { wait: 400 });
      t.eq([await s.text('#js-c-problem'), await s.value('#js-c-note'), await s.text('#js-sent-save')], [said, 'Still here.', 'Send changes'], `${label}: "${said}", the form as it was`);
    }
    s.rules.push({ match: changing, once: true, abort: true });
    await s.press('#js-sent-save', { wait: 200 });
    await s.until(() => !document.getElementById('js-c-problem')?.hidden, 'the sentence', 15000);
    t.eq([await s.text('#js-c-problem'), await s.value('#js-c-note')], [UNREACHED, 'Still here.'], 'a change that never arrived: the connection sentence, the form kept');
    t.eq((await applicationsOf(seeker))[0].note, 'Sent by a suite.', 'and the API holds the note as it was');
    let copy = null;
    s.rules.push({ match: changing, once: true, abort: true, delay: 2000, seen() { copy = changeOverApi(who, made.id, 'Still here.'); } });
    await s.press('#js-sent-save', { wait: 200 });
    await s.until('#js-sent-said', 'saved after the answer was lost', 15000);
    await copy;
    t.eq([await sentNote(s), await s.text('#js-sent-said')], ['Still here.', CHANGES_SENT(today())], 'a change the API stored but whose answer was lost is shown as sent');
    await s.save('edit-fails');

    await s.press('#js-sent-edit', { wait: 200 });
    await s.type('#js-c-note', 'Written after it went.');
    t.eq((await api('DELETE', `/me/job-applications/${made.id}`, { token: (await person(seeker.email, seeker.name)).token })).status, 204, 'the application is withdrawn elsewhere');
    await s.press('#js-sent-save', { wait: 400 });
    await s.until('#js-sent-notice', 'the line saying it is gone');
    t.eq([await s.text('#js-sent-notice'), await s.focused(), await s.exists('#js-apply'), await s.exists('#js-sheet .js-applied')], [NO_LONGER, '#js-sent-notice', true, false],
      `a change to an application that has gone: "${NO_LONGER}", with the keyboard on it, and the role offers Apply`);
    await s.press('#js-apply', { wait: 300 });
    await s.until('#js-q-note', 'the apply form');
    t.eq(await s.value('#js-q-note'), 'Written after it went.', 'Apply then holds the words written for the change, so nothing typed is lost');
  } finally {
    files.remove();
    await s.close();
  }

  // A real limit, not an answer made up in the page: applying and four changes are the minute's five.
  const pressed = { email: `${unique('efail-rate')}@example.org`, name: 'Rate Seeker' };
  const busy = await person(pressed.email, pressed.name);
  const first = await applyOverApi(busy, role.slug, pdfBytes(), 'cv.pdf');
  for (let i = 0; i < 4; i += 1) await changeOverApi(busy, first.id, `Change ${i}.`);
  const p = await open('phone', `/role/${role.slug}`, t);
  p.expect(/status of 429/);
  await p.signIn(pressed.email, pressed.name);
  await p.until('#js-sent-edit', 'Edit');
  await p.press('#js-sent-edit', { wait: 200 });
  await p.type('#js-c-note', 'One too many.');
  await p.press('#js-sent-save', { wait: 600 });
  await p.until(() => !document.getElementById('js-c-problem')?.hidden, 'the sentence');
  t.eq([await p.text('#js-c-problem'), await p.value('#js-c-note')], [RATE, 'One too many.'], `phone: the sixth write in a minute is refused by the API, and the page says "${RATE}", keeping the words`);
  await p.save('edit-rate');
  await p.close();
};

/* Design §17.15: Withdraw asks once in place; Keep; one request for a double press; the role offers Apply again at once. */
GROUPS.withdraw = async (t) => {
  const owner = await person(`${unique('wd-owner')}@example.org`, 'Withdraw Owner');
  const orgName = unique('Withdraw Church');
  const role = await publish(owner, roleBody(orgName, 'Withdraw role'));
  const files = fixtures();
  try {
    for (const frame of ['desktop', 'phone']) {
      const seeker = { email: `${unique('wd')}@example.org`, name: 'Withdraw Seeker' };
      const who = await person(seeker.email, seeker.name);
      await applyOverApi(who, role.slug, pdfBytes(), 'cv.pdf');
      const s = await open(frame, `/role/${role.slug}`, t);
      s.expect(/status of (429|500)|ERR_FAILED|Failed to load/);
      s.expect(/job-applications/);
      await s.signIn(seeker.email, seeker.name);
      await s.until('#js-sent-withdraw', 'Withdraw');
      const deletes = counting(s, withdrawing);
      const address = (await s.probe()).address;

      await s.press('#js-sent-withdraw', { wait: 200 });
      const ask = await s.page.evaluate(() => ({
        question: document.getElementById('js-sent-ask')?.innerText,
        buttons: [...document.querySelectorAll('#js-sheet .js-sent__ask button')].map((el) => el.innerText),
        layer: document.getElementById('js').dataset.layer,
        inBox: !!document.querySelector('#js-sheet .js-applied .js-sent__ask'),
        focus: document.activeElement?.id,
      }));
      t.eq(ask, { question: ASK_WITHDRAW(orgName), buttons: ['Withdraw application', 'Keep application'], layer: '', inBox: true, focus: 'js-sent-keep' },
        `${frame}: Withdraw asks once, in place, in the deck's words, with the keyboard on "Keep application"`);
      t.eq((await s.probe()).address, address, `${frame}: on the same address`);
      await s.save('withdraw-ask');
      await s.press('#js-sent-keep', { wait: 200 });
      t.eq([await s.exists('#js-sent-ask'), await s.focused(), deletes.length], [false, '#js-sent-withdraw', 0], `${frame}: "Keep application" puts it back, the keyboard on Withdraw, nothing sent`);
      await s.press('#js-sent-withdraw', { wait: 200 });
      await s.key('Escape', 200);
      t.eq([await s.exists('#js-sent-ask'), await s.focused(), (await s.probe()).openId], [false, '#js-sent-withdraw', role.slug], `${frame}: Escape in the question keeps the application, and the role stays open`);

      for (const [status, body, said] of [[500, { status: 500, detail: 'x' }, NOT_WITHDRAWN], [429, { status: 429, code: 'rate_limited', detail: 'x' }, RATE]]) {
        s.rules.push({ match: withdrawing, once: true, answer: problemJson(status, body) });
        await s.press('#js-sent-withdraw', { wait: 200 });
        await s.press('#js-sent-withdraw-yes', { wait: 400 });
        t.eq([await s.text('#js-c-problem'), await s.text('#js-sent-withdraw-yes'), !!await sentNote(s)], [said, 'Withdraw application', true], `${frame}: a ${status} says "${said}" in the question, with what was sent kept`);
        await s.press('#js-sent-keep', { wait: 200 });
      }
      s.rules.push({ match: withdrawing, once: true, abort: true });
      await s.press('#js-sent-withdraw', { wait: 200 });
      await s.press('#js-sent-withdraw-yes', { wait: 200 });
      await s.until(() => !document.getElementById('js-c-problem')?.hidden, 'the sentence', 15000);
      t.eq(await s.text('#js-c-problem'), UNREACHED, `${frame}: a withdrawal that never arrived says it couldn't reach Steeple`);
      t.eq((await applicationsOf(seeker)).length, 1, `${frame}: and the application is still there`);
      await s.press('#js-sent-keep', { wait: 200 });

      deletes.length = 0;
      s.rules.push({ match: withdrawing, once: true, delay: 1200 });
      await s.press('#js-sent-withdraw', { wait: 200 });
      await s.press('#js-sent-withdraw-yes', { wait: 60 });
      t.eq(await s.text('#js-sent-withdraw-yes'), 'Withdrawing', `${frame}: "Withdrawing" while it is out`);
      await s.press('#js-sent-withdraw-yes', { wait: 60 });
      await s.until('#js-sent-notice', 'the role after withdrawing');
      t.eq(deletes.length, 1, `${frame}: two presses send one withdrawal`);
      const after = await s.page.evaluate(() => ({
        notice: document.getElementById('js-sent-notice')?.innerText, focus: document.activeElement?.id,
        apply: [...document.querySelectorAll('#js-apply, #js-apply-foot')].some((el) => el.getBoundingClientRect().height > 0),
        box: !!document.querySelector('#js-sheet .js-applied'), ring: getComputedStyle(document.activeElement).outlineStyle,
      }));
      t.eq(after, { notice: WITHDRAWN, focus: 'js-sent-notice', apply: true, box: false, ring: 'none' }, `${frame}: the role is back to Apply, saying "${WITHDRAWN}", which holds the keyboard with no ring`);
      t.eq((await applicationsOf(seeker)).length, 0, `${frame}: the API holds no application`);
      t.eq(await s.accountItems(), ['signout', 'delete'], `${frame}: and the menu no longer offers "Roles you applied for"`);
      await s.save('withdraw-done');
      if (!s.phone) t.ok(!await s.exists(`#js-listwrap .js-row[data-role="${role.slug}"] .js-row__tag`), `${frame}: its row no longer says "Applied"`);

      await s.press(applyButton(s), { wait: 300 });
      await s.until('#js-q-note', 'the apply form');
      await s.press('#js-back', { wait: 400 });
      await s.until(applyButton(s), 'the role again');
      t.ok(!await s.exists('#js-sent-notice'), `${frame}: the line belongs to the moment it was said: Apply, then "Back to the role", and it is gone`);
      await s.press(applyButton(s), { wait: 300 });
      await s.until('#js-q-note', 'the apply form');
      await s.type('#js-q-note', 'Applying again.');
      await s.choose('#js-file', files.pdf);
      await s.press('#js-send-application', { wait: 600 });
      await s.until(isSent, '"Application sent" again');
      t.eq([await s.text('#js-sheet .js-h1'), (await applicationsOf(seeker)).length], ['Application sent', 1], `${frame}: applying again works at once`);

      // Lost: the withdrawal arrived but its answer did not.
      await s.goto(`/role/${role.slug}`);
      await s.until('#js-sent-withdraw', 'Withdraw');
      const second = (await applicationsOf(seeker))[0];
      let copy = null;
      s.rules.push({ match: withdrawing, once: true, abort: true, delay: 1500, seen() { copy = person(seeker.email, seeker.name).then((me) => api('DELETE', `/me/job-applications/${second.id}`, { token: me.token })); } });
      await s.press('#js-sent-withdraw', { wait: 200 });
      await s.press('#js-sent-withdraw-yes', { wait: 200 });
      await s.until('#js-sent-notice', 'withdrawn after the answer was lost', 15000);
      await copy;
      t.eq(await s.text('#js-sent-notice'), WITHDRAWN, `${frame}: a withdrawal the API made but whose answer was lost is shown as done`);
      await s.close();
    }
  } finally {
    files.remove();
  }
};

/* From "Roles you applied for": the line under each row, and Edit and Withdraw on a listed role and on one no longer listed. */
GROUPS.appliedEdit = async (t) => {
  const owner = await person(`${unique('ae-owner')}@example.org`, 'Applied Edit Owner');
  const listedOrg = unique('Listed Church');
  const goneOrg = unique('Closed Church');
  const listed = await publish(owner, roleBody(listedOrg, 'Stays listed'));
  const gone = await publish(owner, roleBody(goneOrg, 'Closed after applying'));
  for (const frame of ['desktop', 'phone']) {
    const seeker = { email: `${unique('ae')}@example.org`, name: 'Applied Edit Seeker' };
    const who = await person(seeker.email, seeker.name);
    const onListed = await applyOverApi(who, listed.slug, pdfBytes(), 'cv.pdf');
    await applyOverApi(who, gone.slug, pdfBytes(), 'cv.pdf');
    await api('POST', `/jobs/${gone.id}/close`, { token: owner.token });
    const opened = await markOpened(owner, listed, onListed.id);
    const on = (instant) => dayIn(instant, Intl.DateTimeFormat().resolvedOptions().timeZone);
    const s = await open(frame, '/applied', t);
    await s.signIn(seeker.email, seeker.name);
    await s.until('#js-listwrap .js-row__under', 'the list');
    t.eq(await rowLines(s), [['Not opened yet'], [`Opened ${on(opened.openedAtUtc)}`]], `${frame}: each row says whether it has been opened, under the rest`);
    t.match(await s.text('#js-listwrap .js-row--gone'), /No longer listed\. Not opened yet$/, `${frame}: the role no longer listed too`);
    t.ok(await s.page.evaluate(() => [...document.querySelectorAll('#js-listwrap .js-row')].every((row) => !row.querySelector('button'))), `${frame}: the rows carry no buttons of their own`);
    await s.save('applied-list');

    await s.press(`#js-listwrap .js-row[data-role="${listed.slug}"]`, { wait: 400 });
    await s.until('#js-sent-edit', 'the listed role');
    await s.press('#js-sent-edit', { wait: 200 });
    await s.type('#js-c-note', 'Changed from the list.');
    await s.press('#js-sent-save', { wait: 300 });
    await s.until('#js-sent-said', 'saved');
    const updated = (await applicationsOf(seeker)).find((one) => one.id === onListed.id).updatedAtUtc;
    t.eq([await sentNote(s), await stateLine(s)], ['Changed from the list.', [`Opened by ${listedOrg} on ${on(opened.openedAtUtc)}`, `Changes sent ${on(updated)}, not opened yet`]],
      `${frame}: Edit works on a role opened from the list, and the line keeps the opening`);
    if (!s.phone) {
      t.eq((await linesIn(s, `#js-listwrap .js-row[data-role="${listed.slug}"] .js-row__under`))[0], [CHANGES_SENT(on(updated))],
        `${frame}: and its row beside says so at once, the latest fact alone`);
    }

    if (s.phone) await s.press('#js-back', { wait: 400 });
    await s.until('#js-listwrap .js-row--gone', 'the list');
    await s.press('#js-listwrap .js-row--gone', { wait: 400 });
    await s.until('.js-role__gone', 'the role no longer listed');
    await s.press('#js-sent-edit', { wait: 200 });
    await s.type('#js-c-note', 'Changed after it closed.');
    await s.press('#js-sent-save', { wait: 300 });
    await s.until('#js-sent-said', 'saved on a closed role');
    t.eq(await sentNote(s), 'Changed after it closed.', `${frame}: a role no longer listed can still be edited`);
    await s.press('#js-sent-withdraw', { wait: 200 });
    t.eq(await s.text('#js-sent-ask'), ASK_WITHDRAW(goneOrg), `${frame}: and withdrawn, asking in the organization's name`);
    await s.press('#js-sent-withdraw-yes', { wait: 400 });
    await s.until('#js-sent-notice', 'the line');
    const shown = await s.page.evaluate(() => ({
      title: document.querySelector('#js-sheet h1')?.innerText, gone: document.querySelector('.js-role__gone')?.innerText,
      notice: document.getElementById('js-sent-notice')?.innerText, focus: document.activeElement?.id, box: !!document.querySelector('#js-sheet .js-applied'),
    }));
    t.eq(shown, { title: 'Closed after applying', gone: 'This role is no longer listed.', notice: WITHDRAWN, focus: 'js-sent-notice', box: false },
      `${frame}: the role stays shown, no longer listed, saying "${WITHDRAWN}"`);
    await s.save('applied-withdrawn');
    if (s.phone) await s.press('#js-back', { wait: 400 });
    await s.until('#js-listwrap .js-row', 'the list');
    t.eq(await s.page.evaluate(() => [...document.querySelectorAll('#js-listwrap .js-row')].map((row) => row.dataset.role)), [listed.slug], `${frame}: and leaves the list`);
    await s.close();
    await api('POST', `/jobs/${gone.id}/reopen`, { token: owner.token });
  }
};

/* The note box: its height, whether it scrolls inside, where its top and the button under it are, and how far the page is scrolled. */
const noteBox = (s, id) => s.page.evaluate((sel) => {
  const box = document.querySelector(sel);
  const send = document.getElementById('js-send-application') ?? document.getElementById('js-sent-save');
  const sheet = document.getElementById('js-sheet');
  const r = box.getBoundingClientRect();
  return {
    height: Math.round(r.height), top: Math.round(r.top), inner: box.scrollHeight > box.clientHeight + 1, max: Math.round(parseFloat(getComputedStyle(box).maxHeight)),
    scrolled: Math.round(window.scrollY + sheet.scrollTop), sendTop: Math.round(send.getBoundingClientRect().top), sendBottom: Math.round(send.getBoundingClientRect().bottom),
    pinned: !!send.closest('.js-stick') || getComputedStyle(send).position === 'fixed', window: window.innerHeight,
    lead: parseFloat(getComputedStyle(box).lineHeight),
    chrome: ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((n, k) => n + parseFloat(getComputedStyle(box)[k]), 0),
  };
}, id);

/* Design §17.18: at 1440×900, on a role that asks applicants to agree, "Agree and send application" is wholly in the window when the
   form first shows, unscrolled; the note box starts four lines tall and grows a line at a time as lines are typed, with no
   scrollbar of its own until its limit and the page not moving; the edit form's box opens tall enough for the whole note as sent.
   On a phone the button stays in the form's flow, under the box at every size. */
GROUPS.noteGrows = async (t) => {
  const owner = await person(`${unique('grow-owner')}@example.org`, 'Grow Owner');
  const role = await publish(owner, roleBody(unique('Grow Church'), 'Note grows', { statementOfFaith: true }));
  const files = fixtures();
  const lines = Array.from({ length: 20 }, (unused, i) => `Line ${i + 1} of a note that grows.`);
  try {
    for (const frame of ['desktop', 'phone']) {
      const seeker = { email: `${unique('grow')}@example.org`, name: 'Grow Seeker' };
      const s = await open(frame, `/role/${role.slug}/apply`, t);
      await s.signIn(seeker.email, seeker.name);
      await s.until('#js-q-note', 'the form');
      await s.settle(300);
      const first = await noteBox(s, '#js-q-note');
      t.eq(await s.text('#js-send-application'), AGREE_AND_SEND, `${frame}: the role asks, so the button agrees and sends`);
      if (!s.phone) {
        t.ok(first.sendBottom <= first.window && first.scrolled === 0, `${frame}: "${AGREE_AND_SEND}" is wholly inside the window on arrival, with nothing scrolled`, first);
      }
      const lines4 = 4 * first.lead + first.chrome;
      t.eq([first.height, first.inner, first.pinned], [lines4, false, false], `${frame}: the note box starts four lines tall, with no scrollbar, the button in the form's flow`);
      await s.save('note-arrival');

      await s.press('#js-q-note', { wait: 60 });
      const seen = [];
      for (const line of lines) {
        await s.page.keyboard.type(seen.length ? `\n${line}` : line, { delay: 0 });
        await s.settle(40);
        seen.push(await noteBox(s, '#js-q-note'));
      }
      const limit = seen[0].max;
      const growing = seen.filter((one) => one.height < limit - 1);
      t.ok(seen.every((one, i) => i === 0 || one.height >= seen[i - 1].height), `${frame}: the box never shrinks while lines are typed`, seen.map((one) => one.height));
      t.ok(seen[5].height - seen[3].height === 2 * first.lead && seen[3].height === lines4, `${frame}: from the fifth line it grows one line at a time`, seen.map((one) => one.height));
      t.ok(growing.length >= 10 && growing.every((one) => !one.inner), `${frame}: with no scrollbar of its own while it grows`, growing.map((one) => [one.height, one.inner]));
      t.ok(seen.at(-1).height === limit && seen.at(-1).inner, `${frame}: at its limit of ${limit}px it scrolls inside`, seen.at(-1));
      t.ok(limit >= 360 && limit <= 0.45 * first.window + 1, `${frame}: a limit of 15 lines or more, no taller than 45% of the window`, limit);
      t.ok(seen.every((one) => one.top === first.top && one.scrolled === first.scrolled), `${frame}: the page does not move while the box grows`,
        seen.map((one) => [one.top, one.scrolled]));
      t.ok(seen.every((one) => one.sendTop >= one.top + one.height && !one.pinned), `${frame}: the button stays in the flow, under the box`, seen.at(-1));
      await s.save('note-long');

      await s.type('#js-q-note', lines.slice(0, 9).join('\n'));
      await s.choose('#js-file', files.pdf);
      await s.press('#js-send-application', { wait: 600 });
      await s.until(isSent, '"Application sent"');
      await s.press('#js-sent-edit', { wait: 300 });
      const edit = await noteBox(s, '#js-c-note');
      t.ok(edit.height === 9 * edit.lead + edit.chrome && !edit.inner, `${frame}: the edit form's box opens tall enough for the whole note as sent, with no scrollbar`, edit);
      await s.save('note-edit');
      await s.close();
    }
  } finally {
    files.remove();
  }
};

/* Edit and Withdraw by keyboard alone, and where the keyboard lands after each step. */
GROUPS.sentKeys = async (t) => {
  const owner = await person(`${unique('sk-owner')}@example.org`, 'Sent Keys Owner');
  const role = await publish(owner, roleBody(unique('Sent Keys Church'), 'Sent keys'));
  const files = fixtures();
  const seeker = { email: `${unique('sk')}@example.org`, name: 'Sent Keys Seeker' };
  await applyOverApi(await person(seeker.email, seeker.name), role.slug, pdfBytes(), 'cv.pdf');
  const s = await open('desktop', `/role/${role.slug}`, t);
  const tab = async (shift) => {
    if (shift) await s.page.keyboard.down('Shift');
    await s.page.keyboard.press('Tab');
    if (shift) await s.page.keyboard.up('Shift');
    await s.settle(60);
    return s.focused();
  };
  try {
    await s.signIn(seeker.email, seeker.name);
    await s.until('#js-sent-edit', 'Edit');
    await s.page.focus('#js-share');
    t.eq([await tab(), await tab()], ['#js-sent-edit', '#js-sent-withdraw'], 'Tab from "Copy link" reaches Edit, then Withdraw');
    await tab(true);
    await s.key('Enter', 200);
    t.eq(await s.focused(), '#js-c-note', 'Enter on Edit puts the keyboard in the note');
    await s.page.keyboard.type(' Typed by keyboard.');
    const order = [];
    for (let i = 0; i < 4; i += 1) order.push(await tab());
    t.eq(order, ['#js-c-file', '#js-c-email', '#js-sent-save', '#js-sent-cancel'], 'Tab: "Choose another file", the address, "Send changes", "Cancel"');
    await s.key('Enter', 200);
    t.eq([await s.focused(), await sentNote(s)], ['#js-sent-edit', 'Sent by a suite.'], 'Enter on Cancel returns the keyboard to Edit');
    await s.key('Enter', 200);
    await s.page.keyboard.type(' Typed by keyboard.');
    await s.page.focus('#js-c-file');
    const [chooser] = await Promise.all([s.page.waitForFileChooser({ timeout: 5000 }), s.page.keyboard.press('Enter')]);
    await chooser.accept([files.word]);
    await s.settle(300);
    t.eq(await s.focused(), '#js-c-file-remove', 'a file chosen by keyboard leaves the keyboard on "Remove"');
    await tab();
    await tab();
    t.eq(await s.focused(), '#js-sent-save', 'then Tab reaches "Send changes"');
    await s.key('Enter', 300);
    await s.until('#js-sent-said', 'saved by keyboard');
    t.eq([await s.focused(), await s.text('#js-sent-said'), await sentNote(s), await sentFile(s)], ['#js-sent-said', CHANGES_SENT(today()), 'Sent by a suite. Typed by keyboard.', 'Suite Resume.docx'],
      'Enter on "Send changes" sends them, and the keyboard is on the status line "Changes sent {day}, not opened yet" in the head');
    t.eq(await s.page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none', 'which draws no ring');
    t.eq([await tab(), await tab(), await tab()], ['#js-share', '#js-sent-edit', '#js-sent-withdraw'], 'Tab from it is "Copy link", then Edit, then Withdraw');
    await s.key('Enter', 200);
    t.eq(await s.focused(), '#js-sent-keep', 'Enter on Withdraw asks, with the keyboard on "Keep application"');
    t.eq(await tab(true), '#js-sent-withdraw-yes', 'Shift+Tab is "Withdraw application"');
    await s.key('Enter', 400);
    await s.until('#js-sent-notice', 'withdrawn by keyboard');
    t.eq(await s.focused(), '#js-sent-notice', `Enter withdraws, and the keyboard is on "${WITHDRAWN}"`);
    t.eq(await tab(), '#js-apply', 'the next Tab is Apply');
    await s.save('sent-keys');
  } finally {
    files.remove();
    await s.close();
  }
};

/* "Application sent" holds what was sent with Edit and Withdraw too; withdrawing there returns to the role. */
GROUPS.sentScreen = async (t) => {
  const owner = await person(`${unique('ss-owner')}@example.org`, 'Sent Screen Owner');
  const role = await publish(owner, roleBody(unique('Sent Screen Church'), 'Sent screen'));
  const files = fixtures();
  try {
    for (const frame of ['phone', 'desktop']) {
      const seeker = { email: `${unique('ss')}@example.org`, name: 'Sent Screen Seeker' };
      const s = await open(frame, `/role/${role.slug}/apply`, t);
      await s.signIn(seeker.email, seeker.name);
      await s.until('#js-q-note', 'the form');
      await s.type('#js-q-note', 'First words.');
      await s.choose('#js-file', files.pdf);
      await s.press('#js-send-application', { wait: 600 });
      await s.until(isSent, '"Application sent"');
      t.eq([await s.texts('#js-sheet .js-sent__acts .js-textbtn'), await s.exists('#js-sheet .js-applied__state')], [['Edit', 'Withdraw'], false],
        `${frame}: "Application sent" offers Edit and Withdraw under what was sent, with no line about opening yet`);
      await s.press('#js-sent-edit', { wait: 200 });
      await s.type('#js-c-note', 'Second words.');
      await s.press('#js-sent-save', { wait: 400 });
      await s.until('#js-sent-said', 'saved');
      t.eq([await s.text('#js-sheet .js-h1'), await sentNote(s), await s.text('#js-sent-said')], ['Application sent', 'Second words.', SAVED], `${frame}: an edit there is saved there`);
      t.eq(await s.page.evaluate(() => {
        const line = document.getElementById('js-sent-said');
        const box = document.querySelector('#js-sheet .js-apply__sent');
        const r = (el) => el.getBoundingClientRect();
        return {
          first: box?.firstElementChild === line, aboveNote: r(line).bottom <= r(box.querySelector('.js-applied__note')).top,
          aboveButtons: r(line).bottom <= r(box.querySelector('.js-sent__acts')).top, focused: document.activeElement === line,
          live: line.getAttribute('role'), status: !!document.querySelector('#js-sheet .js-applied__state'),
        };
      }), { first: true, aboveNote: true, aboveButtons: true, focused: true, live: 'status', status: false },
      `${frame}: with no status line on that screen, "${SAVED}" is said there, first in the box above the note, not under the buttons, and takes the keyboard`);
      t.eq(await spoken(s), [SAVED], `${frame}: and is the one thing said`);
      await s.save('sent-changed');
      await s.reload();
      await s.until(isSent, '"Application sent" after a reload');
      t.eq(await sentNote(s), 'Second words.', `${frame}: and a reload shows the new words`);

      // Design §17.17: the screen ends with a quiet "Roles you applied for", which goes where the account menu's entry goes.
      t.eq(await s.page.evaluate(() => {
        const buttons = [...document.querySelectorAll('#js-sheet button')].filter((el) => el.getBoundingClientRect().height > 0);
        const link = document.getElementById('js-sent-applied');
        const look = link && getComputedStyle(link);
        const done = document.getElementById('js-apply-done').getBoundingClientRect();
        const box = document.querySelector('#js-sheet .js-apply__sent').getBoundingClientRect();
        return {
          last: buttons.at(-1) === link, words: link?.innerText, quiet: !!look && look.backgroundColor === 'rgba(0, 0, 0, 0)' && look.borderTopWidth === '0px',
          after: !!link && link.getBoundingClientRect().top >= box.bottom && link.getBoundingClientRect().left >= done.left,
        };
      }), { last: true, words: 'Roles you applied for', quiet: true, after: true }, `${frame}: "Application sent" ends with the quiet link "Roles you applied for", after what was sent and "Browse roles"`);
      await s.save('sent-link');
      await s.press('#js-sent-applied', { wait: 500 });
      await s.until('#js-listwrap .js-row', 'the list of roles applied for');
      const byLink = await s.probe();
      t.eq([byLink.screen, byLink.step, await s.texts('#js-listwrap .js-row .js-row__title')], ['applied', 'list', ['Sent screen']], `${frame}: the link opens "Roles you applied for" with the role`);
      await s.goto(`/role/${role.slug}/apply`);
      await s.until(isSent, '"Application sent" again');
      await s.accountMenu('applied');
      await s.until('#js-listwrap .js-row', 'the list from the menu');
      const byMenu = await s.probe();
      const where = (p) => [p.screen, p.step, p.address, p.openId];
      t.eq(where(byLink), where(byMenu), `${frame}: the same place the account menu's entry leads`);
      await s.goto(`/role/${role.slug}/apply`);
      await s.until(isSent, '"Application sent" once more');

      await s.press('#js-sent-withdraw', { wait: 200 });
      await s.press('#js-sent-withdraw-yes', { wait: 400 });
      await s.until('#js-sent-notice', 'the role');
      const p = await s.probe();
      t.eq([p.screen, p.openId, await s.text('#js-sent-notice'), await s.focused()], ['browse', role.slug, WITHDRAWN, '#js-sent-notice'],
        `${frame}: withdrawing there returns to the role, saying "${WITHDRAWN}"`);
      await s.close();
    }
  } finally {
    files.remove();
  }
};

/* Where the role's head puts each thing: the boxes of Close, "Copy link", the title, the employer line, Apply and the application's lines. */
const headOf = (s) => s.page.evaluate(() => {
  const q = (sel) => document.querySelector(`#js-sheet ${sel}`);
  const box = (el) => {
    const r = el?.getBoundingClientRect();
    return r && r.height ? { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) } : null;
  };
  const line = [...document.querySelectorAll('#js-sheet .js-applied__state')].find((el) => el.getBoundingClientRect().height > 0);
  const holder = line && (line.closest('.js-role__on') ?? line.closest('.js-applied'));
  return {
    close: box(q('#js-back')), share: box(q('#js-share')), shareText: q('#js-share')?.innerText, shareInHead: !!q('.js-role__top #js-share'),
    title: box(q('.js-role__title')), who: box(q('.js-role__who')), apply: box(q('#js-apply')), on: box(q('.js-role__on')), facts: box(q('.js-facts')),
    applyShown: !!q('#js-apply') && getComputedStyle(q('#js-apply')).visibility === 'visible',
    held: document.getElementById('js').hasAttribute('data-hold'),
    lines: line ? Math.round(line.getBoundingClientRect().height / parseFloat(getComputedStyle(line).lineHeight)) : 0,
    inside: !line || (line.getBoundingClientRect().left >= holder.getBoundingClientRect().left - 0.5
      && line.getBoundingClientRect().right <= holder.getBoundingClientRect().right + 0.5 && line.scrollWidth <= line.clientWidth + 1),
    page: document.documentElement.scrollWidth <= window.innerWidth,
  };
});
const meets = (a, b) => !!a && !!b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
/* On a wide screen "Copy link" is the role's: whole on Close's line at the head's right, touching nothing else in the head. */
function copyLinkPlaced(t, label, head) {
  const mid = (r) => (r.t + r.b) / 2;
  const others = ['title', 'who', 'apply', 'on'].filter((key) => meets(head.share, head[key]));
  return t.ok(!!head.share && head.shareInHead && Math.abs(mid(head.share) - mid(head.close)) <= 2 && head.share.l > head.close.r + 24
    && head.share.b - head.share.t <= 46 && Math.abs(head.share.r - 12 - head.facts.r) <= 2 && !others.length,
  `${label}: "Copy link" is whole on Close's line, its words ending where the text column does, touching nothing else in the head`, { head, others });
}

/* Design §17.16: "Copy link" reads as an action on the role in every state of the wide head (not applied, Apply held, applied
   and opened, a change after the opening, a long name), on the line of Close and never beside the application's lines. The long
   lines wrap within their place at 1440 and 1024 (the stacked layout) and inside the box on a phone, which keeps "Share" under the facts. */
GROUPS.openedBy = async (t) => {
  const owner = await person(`${unique('opened-by-owner')}@example.org`, 'Opened By Owner');
  const church = `The Episcopal Church of Saint Bartholomew and All Saints in the Diocese of Northern Virginia ${unique('Parish')}`;
  const role = await publish(owner, roleBody(church, 'Opened by role'));
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  for (const frame of ['desktop', 'laptop', 'phone']) {
    const seeker = { email: `${unique('opened-by')}@example.org`, name: 'Opened By Seeker' };
    const who = await person(seeker.email, seeker.name);
    const made = await applyOverApi(who, role.slug, pdfBytes(), 'cv.pdf');
    const opened = await markOpened(owner, role, made.id);
    const s = await open(frame, `/role/${role.slug}`, t);
    const wide = frame !== 'phone';
    await s.until('#js-sheet #js-share', 'the role');
    const before = await headOf(s);
    if (wide) {
      copyLinkPlaced(t, `${frame}, not applied`, before);
      t.ok(before.applyShown && !meets(before.apply, before.share), `${frame}, not applied: Apply stands alone under the employer line`, before.apply);
      await s.save('head-not-applied');
    }
    await s.signIn(seeker.email, seeker.name);
    await s.until('#js-sheet .js-applied__state', 'the line');
    t.eq(await stateLine(s), [`Opened by ${church} on ${dayIn(opened.openedAtUtc, here)}`], `${frame}: the role page names who opened it`);
    let head = await headOf(s);
    t.ok(head.lines >= 2 && head.inside && head.page, `${frame}: the long line wraps within its place, nothing wider than the screen`, head);
    if (wide) {
      copyLinkPlaced(t, `${frame}, applied and opened`, head);
      t.eq(head.share, before.share, `${frame}: where it was before applying`);
      t.ok(head.on.t >= head.who.b && head.on.r <= head.facts.r + 1, `${frame}: the application's lines sit under the employer line, in the text column`, head.on);
    } else {
      t.ok(!head.shareInHead && head.share?.t >= head.facts?.b, 'phone: "Share" stays under the facts, away from the application', head.share);
    }
    await s.save('head-applied-opened');

    const changed = await changeOverApi(who, made.id, 'Changed after the long-named church opened it.');
    await s.reload();
    await s.until(() => /^Changes sent /.test(document.querySelector('#js-sheet .js-applied__state > :last-child')?.textContent ?? ''), 'the lines after a change', 15000);
    t.eq(await stateLine(s), [`Opened by ${church} on ${dayIn(opened.openedAtUtc, here)}`, `Changes sent ${dayIn(changed.updatedAtUtc, here)}, not opened yet`],
      `${frame}: a change after the opening keeps it, and says the changes are unread on a line of its own`);
    head = await headOf(s);
    t.ok(head.lines >= 3 && head.inside && head.page, `${frame}: and the two facts wrap within their place too`, head);
    if (wide) {
      copyLinkPlaced(t, `${frame}, changed after the opening`, head);
      t.eq(head.share, before.share, `${frame}: still where it was`);
    }
    await s.save('head-changed');

    if (wide) {
      const slowRefresh = { match: (url) => /\/api\/v1\/auth\/refresh/.test(url), delay: 2500 };
      s.rules.push(slowRefresh);
      await s.reload();
      await s.until(() => document.getElementById('js')?.hasAttribute('data-hold') && !!document.querySelector('#js-sheet #js-share'), 'Apply held while the session is restored');
      const held = await headOf(s);
      t.ok(held.held && !held.applyShown, `${frame}, held: Apply waits unseen in its place`, held);
      copyLinkPlaced(t, `${frame}, held`, held);
      t.eq(held.share, before.share, `${frame}, held: "Copy link" where it is in every other state`);
      await s.save('head-held');
      s.rules.splice(s.rules.indexOf(slowRefresh), 1);
      await s.until('#js-sheet .js-applied__state', 'the line once the session is back', 15000);
    }

    await s.accountMenu('applied');
    await s.until('#js-listwrap .js-row__under', 'the list');
    t.eq(await rowLines(s), [[CHANGES_SENT(dayIn(changed.updatedAtUtc, here))]],
      `${frame}: the row in "Roles you applied for" carries the latest fact alone (design §17.18)`);
    const row = await s.page.evaluate(() => {
      const under = document.querySelector('#js-listwrap .js-row__under');
      const r = under.getBoundingClientRect();
      const rowBox = under.closest('.js-row').getBoundingClientRect();
      return r.left >= rowBox.left && r.right <= rowBox.right + 0.5 && under.scrollWidth <= under.clientWidth + 1 && document.documentElement.scrollWidth <= window.innerWidth;
    });
    t.ok(row, `${frame}: and it wraps within the row`);
    await s.save('applied-list-changed');
    await s.close();
  }
};

/* Every painted frame from the document's start: whether the app has drawn yet, whether Apply is held,
   and the Apply a person could see and press, if any, with its box. */
const HINT = 'steeple-jobs-signed-in';
async function watchApply(s) {
  await s.page.evaluateOnNewDocument(() => {
    window.__frames = [];
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
    const began = performance.now();
    const box = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round).join(); };
    const look = () => {
      const root = document.getElementById('js');
      const all = [...document.querySelectorAll('.js-role .pill.js-apply, .js-role .js-stick .pill')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0;
      });
      const shown = all.find((el) => getComputedStyle(el).visibility === 'visible' && !el.disabled);
      const kept = all.find((el) => getComputedStyle(el).visibility === 'hidden');
      window.__frames.push({
        at: Math.round(performance.now() - began),
        role: !!document.querySelector('#js-sheet .js-role'),
        app: !!root?.hasAttribute('data-account'),
        held: !!root?.hasAttribute('data-hold'),
        printed: document.documentElement.hasAttribute('data-hold-printed'),
        apply: shown ? box(shown) : null,
        kept: kept ? box(kept) : null,
        applied: !!document.querySelector('#js-sheet .js-applied__state'),
      });
      if (performance.now() - began < 20000) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}
const framesOf = (s) => s.page.evaluate(() => window.__frames ?? []);
const violationsOf = (s) => s.page.evaluate(() => window.__csp ?? []);
const applyShown = () => [...document.querySelectorAll('#js-apply, #js-apply-foot')]
  .some((el) => el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility === 'visible');
const hintOf = (s) => s.page.evaluate((key) => window.localStorage.getItem(key), HINT);

/* A reload by someone who applied never offers Apply while the session and the applications are being read back;
   a visitor never signed in here sees Apply at once, as before; a hint that is wrong or slow ends at Apply. */
GROUPS.hold = async (t) => {
  const owner = await person(`${unique('hold-owner')}@example.org`, 'Hold Owner');
  const role = await publish(owner, roleBody(unique('Hold Church'), 'Hold role'));
  for (const frame of ['desktop', 'phone']) {
    const seeker = { email: `${unique('hold')}@example.org`, name: 'Hold Seeker' };
    await applyOverApi(await person(seeker.email, seeker.name), role.slug, pdfBytes(), 'cv.pdf');

    const fresh = await open(frame, null, t);
    await watchApply(fresh);
    await fresh.goto(`/role/${role.slug}`);
    await fresh.until(applyShown, 'Apply');
    await fresh.settle(400);
    let frames = await framesOf(fresh);
    const firstRole = frames.find((one) => one.role);
    t.ok(frames.length > 5 && !frames.some((one) => one.held), `${frame}: a visitor never signed in here is never held`, frames.length);
    t.ok(!!firstRole?.apply, `${frame}: and Apply is there in the first frame that shows the role`, firstRole);
    t.ok(frames.filter((one) => one.role).every((one) => one.apply), `${frame}: and in every frame after it`);
    t.eq(await hintOf(fresh), null, `${frame}: nothing is kept in storage for a visitor`);
    await fresh.signIn(seeker.email, seeker.name);
    await fresh.until('#js-sheet .js-applied__state', 'the line under "You applied on"');
    t.eq(await hintOf(fresh), '1', `${frame}: signing in keeps one flag, "1", and nothing else`);
    t.eq(await fresh.page.evaluate(() => Object.keys(window.localStorage)), [HINT], `${frame}: the flag is the only thing in local storage`);

    const late = { match: (url) => /\/api\/v1\/(auth\/refresh|me)(\?|$)/.test(url), delay: 1200 };
    const later = { match: (url) => /\/api\/v1\/me\/job-applications(\?|$)/.test(url), delay: 3000 };
    fresh.rules.push(late, later);
    await fresh.reload();
    await fresh.until('#js-sheet .js-applied__state', 'the line after a reload', 15000);
    fresh.rules.splice(fresh.rules.indexOf(late), 1);
    fresh.rules.splice(fresh.rules.indexOf(later), 1);
    await fresh.settle(300);
    frames = await framesOf(fresh);
    const drawn = frames.filter((one) => one.app && one.role);
    const heldFrames = drawn.filter((one) => one.held);
    t.ok(drawn.length > 20 && heldFrames.length > 10, `${frame}: with the session answered 1.2 s late and the applications 3 s late, the frames between are sampled`, [drawn.length, heldFrames.length]);
    t.ok(!drawn.some((one) => one.apply), `${frame}: a signed-in reload of a role applied for never paints an Apply that can be seen or pressed`,
      drawn.find((one) => one.apply));
    t.ok(heldFrames.every((one) => one.kept || !one.role), `${frame}: while held, Apply keeps its place`, heldFrames.find((one) => !one.kept));
    t.ok(drawn.at(-1).applied && !drawn.at(-1).held, `${frame}: and the page ends at "You applied on", no longer held`);
    const printed = frames.filter((one) => !one.app && one.role);
    t.note(`${frame}: frames of the API's printed role before the app ran: ${printed.length}, until ${printed.at(-1)?.at} ms; first app frame at ${drawn[0]?.at} ms`);
    t.ok(printed.length > 0 && printed.every((one) => one.printed && !one.apply && one.kept), `${frame}: the API's printed page holds its Apply in place from its first frame, before the app runs`,
      printed.find((one) => !one.printed || one.apply || !one.kept) ?? printed.length);
    t.eq([...new Set(frames.filter((one) => one.kept).map((one) => one.kept))].length, 1, `${frame}: the printed hold and the app's hold keep Apply in one place`);
    await fresh.goto(`/role/${role.slug}/apply`);
    await fresh.until(() => document.querySelector('#js-sheet .js-h1')?.textContent === 'Application sent', '"Application sent"');
    t.ok(!await fresh.exists('#js-q-note'), `${frame}: pressing that printed Apply, a link to the role's /apply, shows "Application sent", never a form`);
    await fresh.goto(`/role/${role.slug}`);
    await fresh.until('#js-sheet .js-applied__state', 'the role again');
    const pressed = await fresh.page.evaluate(() => {
      const el = document.querySelector('#js-apply, #js-apply-foot');
      return el ? getComputedStyle(el).visibility : 'none';
    });
    t.eq(pressed, 'none', `${frame}: once known, no Apply is drawn at all`);

    const cdp = await fresh.page.createCDPSession();
    await cdp.send('Network.clearBrowserCookies');
    await fresh.reload();
    await fresh.until(applyShown, 'Apply with the session gone', 5000);
    await fresh.settle(300);
    frames = await framesOf(fresh);
    const shown = frames.find((one) => one.app && one.apply);
    t.ok(!!shown && shown.at < 3000, `${frame}: a flag whose session is gone ends at Apply as soon as the API says so`, shown?.at);
    const heldBox = frames.filter((one) => one.kept).at(-1)?.kept;
    t.ok(!heldBox || heldBox === frames.at(-1).apply, `${frame}: in the same place it was held, so nothing moves`, [heldBox, frames.at(-1).apply]);
    t.eq(await hintOf(fresh), null, `${frame}: and the flag is cleared`);
    await fresh.close();

    const slow = await open(frame, null, t);
    await slow.goto(`/role/${role.slug}`);
    await slow.signIn(seeker.email, seeker.name);
    await slow.until('#js-sheet .js-applied__state', 'the line');
    const stuck = { match: (url) => /\/api\/v1\/auth\/refresh(\?|$)/.test(url), delay: 14000 };
    slow.rules.push(stuck);
    await watchApply(slow);
    await slow.page.reload({ waitUntil: 'domcontentloaded' });
    await slow.until(applyShown, 'Apply after the restore took too long', 12000);
    frames = await framesOf(slow);
    const offered = frames.find((one) => one.app && one.apply);
    t.ok(!!offered && offered.at > 6000 && offered.at < 10000, `${frame}: a restore that takes too long falls back to Apply after about 8 s`, offered?.at);
    slow.rules.splice(slow.rules.indexOf(stuck), 1);
    await slow.until('#js-sheet .js-applied__state', 'the line once the restore answers', 15000);
    t.ok(!await slow.exists(applyButton(slow)), `${frame}: and when it does answer, "You applied on" replaces it`);

    await slow.signOut();
    t.eq(await hintOf(slow), null, `${frame}: signing out clears the flag`);
    await slow.reload();
    await slow.until(applyShown, 'Apply');
    frames = await framesOf(slow);
    t.ok(!frames.some((one) => one.held) && !!frames.find((one) => one.role)?.apply, `${frame}: so the next reload, signed out, shows Apply at once`);
    await slow.close();
  }

  let up = false;
  try { up = (await fetch(`${IMAGE}/`, { signal: AbortSignal.timeout(3000) })).ok; } catch { /* reported below */ }
  if (!t.ok(up, `the built image answers at ${IMAGE} (tools/HARNESS.md says how to run it)`)) return;
  for (const frame of ['desktop', 'phone']) await holdOnImage(t, role, frame);
};

/* The same reload on the built image, where the Content-Security-Policy is real: the API's printed page holds Apply
   from its first frame by its one inline script, allowed by hash, and lets go when the app draws or, with no app, at 8 s. */
const IMAGE = (process.env.STEEPLE_JOBS_IMAGE ?? 'http://localhost:8084').replace(/\/$/, '');
async function holdOnImage(t, role, frame) {
  const f = `image, ${frame}`;
  const seeker = { email: `${unique('hold-image')}@example.org`, name: 'Hold Image' };
  await applyOverApi(await person(seeker.email, seeker.name), role.slug, pdfBytes(), 'cv.pdf');
  const address = `${IMAGE}/role/${role.slug}`;
  const load = (s) => s.page.goto(address, { waitUntil: 'load', timeout: 30000 });
  const roleFrames = (frames) => frames.filter((one) => one.role);

  const s = await open(frame, null, t);
  // The app's script held back, so the printed page always paints first, as it does on a slow connection.
  const slowApp = { match: (url) => new URL(url).pathname === '/app.js', delay: 400 };
  s.rules.push(slowApp);
  await watchApply(s);
  await load(s);
  await s.until(applyShown, 'Apply');
  let frames = await framesOf(s);
  t.ok(roleFrames(frames).some((one) => !one.app), `${f}: a visitor's printed page paints before the app runs`);
  t.ok(!!roleFrames(frames)[0]?.apply && roleFrames(frames).every((one) => one.apply && !one.printed && !one.held),
    `${f}: a visitor with no flag sees Apply in the first frame that shows the role, and in every frame after it`, roleFrames(frames).find((one) => !one.apply));
  t.note(`${f}: a visitor's first frame showing the role at ${roleFrames(frames)[0]?.at} ms`);
  t.eq(await violationsOf(s), [], `${f}: a visitor's page reports no policy violation`);

  const signedIn = await s.page.evaluate(async (idToken) => (await fetch('/api/v1/auth/sessions', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'dev', idToken, refreshTransport: 'cookie' }),
  })).status, `${seeker.email}|${seeker.name}`);
  t.eq(signedIn, 200, `${f}: a session is made through the image's /api/, leaving only its cookie`);
  await load(s);
  await s.until('#js-sheet .js-applied__state', 'the line under "You applied on"');
  t.eq(await hintOf(s), '1', `${f}: the restored session keeps the flag`);

  const late = { match: (url) => /\/api\/v1\/(auth\/refresh|me)(\?|$)/.test(url), delay: 1200 };
  const later = { match: (url) => /\/api\/v1\/me\/job-applications(\?|$)/.test(url), delay: 3000 };
  s.rules.push(late, later);
  await load(s);
  await s.until('#js-sheet .js-applied__state', 'the line after a reload', 15000);
  s.rules.splice(s.rules.indexOf(late), 1);
  s.rules.splice(s.rules.indexOf(later), 1);
  await s.settle(300);
  frames = await framesOf(s);
  const printed = roleFrames(frames).filter((one) => !one.app);
  t.ok(printed.length > 0 && roleFrames(frames).length > 20, `${f}: the printed page's frames and the app's are sampled from the document's start`, [printed.length, roleFrames(frames).length]);
  t.ok(!roleFrames(frames).some((one) => one.apply), `${f}: a signed-in reload of a role applied for never paints an Apply that can be seen or pressed, from the first frame`,
    roleFrames(frames).find((one) => one.apply));
  t.ok(printed.every((one) => one.printed && one.kept), `${f}: before the app runs the printed Apply is held in its place`, printed.find((one) => !one.kept));
  t.eq([...new Set(frames.filter((one) => one.kept).map((one) => one.kept))].length, 1, `${f}: the printed hold and the app's hold keep Apply in one place`);
  t.ok(frames.at(-1).applied && !frames.at(-1).held, `${f}: and the page ends at "You applied on", no longer held`);
  t.eq(await violationsOf(s), [], `${f}: the held page reports no policy violation`);

  const cdp = await s.page.createCDPSession();
  await cdp.send('Network.clearBrowserCookies');
  await load(s);
  await s.until(applyShown, 'Apply with the session gone', 5000);
  await s.settle(300);
  frames = await framesOf(s);
  const shown = frames.find((one) => one.apply);
  t.ok(roleFrames(frames).some((one) => !one.app), `${f}: with the session gone the printed page paints before the app runs`);
  t.ok(!!shown && shown.app && shown.at < 3000, `${f}: a flag whose session is gone ends at Apply as soon as the API says so`, shown);
  t.ok(roleFrames(frames).filter((one) => !one.app).every((one) => one.printed && !one.apply), `${f}: and until the app ran the printed Apply was held`);
  t.eq(frames.filter((one) => one.kept).at(-1)?.kept, frames.at(-1).apply, `${f}: in the place it was held, so nothing moves`);
  t.eq(await hintOf(s), null, `${f}: and the flag is cleared`);
  t.eq(await violationsOf(s), [], `${f}: no policy violation`);

  await s.page.evaluate((key) => window.localStorage.setItem(key, '1'), HINT);
  s.allow.push(/\/app\.js/);
  s.rules.splice(s.rules.indexOf(slowApp), 1, { match: slowApp.match, abort: true });
  await load(s);
  await s.page.waitForFunction(() => window.__frames.some((one) => one.apply), { timeout: 12000 }).catch(() => {});
  frames = await framesOf(s);
  const back = frames.find((one) => one.apply);
  t.ok(!frames.some((one) => one.app), `${f}: with the app's script refused, nothing but the printed page runs`);
  t.ok(!!back && back.at > 7000 && back.at < 9500, `${f}: with the flag set and no app, Apply comes back by itself at about 8 s`, back?.at);
  t.ok(roleFrames(frames).filter((one) => one.at < (back?.at ?? Infinity)).every((one) => one.kept && !one.apply), `${f}: held in its place until then`);
  t.eq(back?.apply, frames.filter((one) => one.kept).at(-1)?.kept, `${f}: and shown where it was held`);
  t.eq(await violationsOf(s), [], `${f}: no policy violation`);
  await s.close();
}

void sleep;
main('apply-test', GROUPS);
