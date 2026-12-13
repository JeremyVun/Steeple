#!/usr/bin/env node
/*
 * The posting suite: posting in steps (design §16 and §17.5), then the roles
 * posted, their applications and their statuses (§17.6), asserted by real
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
 * makes its own people and employers and deletes them when it ends.
 */

import { execFileSync } from 'node:child_process';

import { pgContainer } from './driver.mjs';
import {
  API, api, applyOverApi, chooseLocation, clientAddress, docxBytes, fixtures, locationRows, mailbox, main, open as openPage, pdfBytes, person, publish, roleBody, rowsHold, signInEdges, sleep,
  unique,
} from './suite.mjs';

// The dev server reloads every open page whenever another session saves a file, which would empty a form mid-test.
const VITE_CLIENT_STUB = 'export const createHotContext = () => ({ accept() {}, dispose() {}, prune() {}, invalidate() {}, on() {}, off() {}, send() {}, data: {} });'
  + 'export const updateStyle = (id, css) => { const el = document.createElement("style"); el.textContent = css; document.head.append(el); };'
  + 'export const removeStyle = () => {}; export const injectQuery = (url) => url;';
const quiet = { match: (url) => url.endsWith('/@vite/client'), answer: { status: 200, contentType: 'text/javascript', body: VITE_CLIENT_STUB } };

async function open(frame, address, t, options = {}) {
  const s = await openPage(frame, null, t, options);
  s.rules.push(quiet);
  // A step takes no Next, Back or Publish in its first 400 ms (E1), so a press on them waits that out as a person would.
  const press = s.press.bind(s);
  s.press = async (selector, opts) => {
    if (/^#js-(next|prev)$/.test(selector)) await s.settle(400);
    return press(selector, opts);
  };
  if (address != null) await s.goto(address, options);
  return s;
}
open.withClipboard = openPage.withClipboard;

/* Whether the page's live-reload client is the stub: the real one exports more than these four names. */
const reloadsQuietly = (s) => s.page.evaluate(async () => Object.keys(await import('/@vite/client')).sort().join(','));

const UNREADABLE = {
  status: 422, contentType: 'application/problem+json',
  body: JSON.stringify({ type: 'about:blank', title: 'Unprocessable Entity', status: 422, detail: 'Couldn’t read that page.', code: 'import_unreadable' }),
};

const NO_TOWN = {
  status: 422, contentType: 'application/problem+json',
  body: JSON.stringify({
    type: 'about:blank', title: 'Unprocessable Entity', status: 422, detail: 'Some details are missing or need changing.', code: 'place_not_found',
    errors: { place: ['Couldn’t find that location. Choose one from the list.'] },
  }),
};

const FAILED = (status = 500) => ({ status, contentType: 'application/problem+json', body: JSON.stringify({ status, title: 'suite' }) });

const importing = (answer, seen, delay) => ({
  match: (url, req) => /\/api\/v1\/jobs\/import$/.test(url) && req.method() === 'POST', once: true, answer, seen, delay,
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
    missing: ['organization.kind', 'roleType', 'pay', 'closes'],
    ...more,
  };
}

const json = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

/* Sentences design §17.5 and §17.6 removed, each asserted absent where it used to be. */
const GONE = {
  signedOut: ['Sign in to post a role', 'Posting is free. There is no trial period', 'The role is public as soon as you publish it',
    'you confirm a two-sentence statement', 'Already posted? See the roles you posted', 'Applications for your roles come to the account'],
  start: ['Is the role already posted somewhere?', 'Start with a blank role', 'Not posted anywhere yet?', 'Start again', 'Discard this role and start again?'],
  organization: ['confirms this once, before its first role is published', 'Steeple does not review or certify', 'Seekers read this under the role.', 'Add a website and a few lines about',
    'Our organization agrees with this statement'],
  role: ['Hours, in a few words', 'For a remote role the town is your head office', 'Head office town', 'Applicants must agree', 'Read the statement'],
  pay: ['Leave it blank if the role is open until filled.', 'Applicants say they agree when they apply', 'Seekers also see'],
  description: ['Start a line with a dash', 'shows as their heading'],
  review: ['This is how seekers will read it', 'Add a few lines about', 'Start again'],
  published: ['Post another role', 'is public on Steeple now', 'This is how seekers see it in the list', 'The role’s address', 'has confirmed the statement',
    'Applications arrive by email at', 'Applications will be emailed to'],
  posted: ['Copy address', 'Write to', 'A résumé is the file its sender chose', 'Post another role', 'No roles posted yet',
    'Posting is free, and a role is public'],
};

/* Which of `sentences` the screen still shows; [] when none. */
const shown = (s, sentences) => s.page.evaluate((list) => {
  const text = document.getElementById('js').innerText;
  return list.filter((one) => text.includes(one));
}, sentences);

/* The way on, as a person reaches it: on a phone the keyboard is put away first, which brings the pinned button back. */
async function next(s, wait = 300) {
  if (s.phone) {
    await s.page.evaluate(() => document.activeElement?.blur());
    await s.settle(60);
  }
  await s.press('#js-next', { wait });
}

const stepNow = async (s) => (await s.probe()).step;
/* Back up to the top of the step, as a person scrolls to the link above the first step: on desktop it takes no press until the scroll has drawn it (design §17.16). */
const toTop = async (s) => {
  await s.page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('js-sheet').scrollTop = 0; });
  await s.settle(60);
};
/* After a reload the session is restored from its cookie before the step's form is drawn again. */
const restored = (s) => s.until(() => document.getElementById('js').dataset.account === 'in' && !!document.querySelector('.js-step'), 'the session to be restored', 15000);
const checked = (s, sel) => s.page.evaluate((one) => document.querySelector(one)?.getAttribute('aria-checked'), sel);
/* A new role's draft is kept as `steeple-jobs-draft-3:{account id}`, a published role's changes as `steeple-jobs-edit-3:{account id}:{role id}`. */
const DRAFT_KEY = 'steeple-jobs-draft-3:';
const EDIT_KEY = 'steeple-jobs-edit-3:';
const held = (s, editId = null) => s.page.evaluate(([draftKey, editKey, id]) => {
  // Signed out, the one role kept in the browser is read, whoever's it is.
  const owner = window.__probe().userId;
  const key = owner ? (id ? `${editKey}${owner}:${id}` : draftKey + owner)
    : Object.keys(window.localStorage).find((k) => (id ? k.startsWith(editKey) && k.endsWith(`:${id}`) : k.startsWith(draftKey)));
  return JSON.parse((key && window.localStorage.getItem(key)) ?? 'null');
}, [DRAFT_KEY, EDIT_KEY, editId]);
const editsKept = (s) => s.page.evaluate((editKey) => Object.keys(window.localStorage).filter((k) => k.startsWith(editKey)).map((k) => k.slice(k.lastIndexOf(':') + 1)).sort(), EDIT_KEY);
/* What the browser keeps beyond the tab, with the account id in a key shown as "{id}", and whether anything about a person is in either storage. */
const storedNow = (s, person) => s.page.evaluate((who) => [
  Object.keys(window.localStorage).map((k) => k.replace(/^(steeple-jobs-(?:draft|edit)-3:)[^:]+/, '$1{id}')).sort(),
  Object.keys(window.sessionStorage).filter((k) => /draft|edit/.test(k)),
  new RegExp(`accessToken|refreshToken|bearer|eyJ[\\w-]{8,}\\.|@example\\.org${who ? `|${who}` : ''}`, 'i').exec(JSON.stringify({ ...window.localStorage, ...window.sessionStorage }))?.[0] ?? null,
], person ?? '');
const periodNow = (s) => s.page.evaluate(() => document.querySelector('#js-pay-period [aria-checked="true"]')?.getAttribute('data-value') ?? null);
const postPill = (s) => (s.phone ? '#js-top-post' : '#js-nav-post');
const pillShown = (s) => s.page.evaluate(() => [...document.querySelectorAll('.js-navpost')]
  .some((el) => el.getBoundingClientRect().width > 0 && el.checkVisibility({ visibilityProperty: true })));
/* The left column's rows beside Published, and which is marked. */
const leftRows = (s) => s.page.evaluate(() => [...document.querySelectorAll('#js-listwrap .js-row')].filter((el) => el.getBoundingClientRect().height > 0)
  .map((el) => ({ title: el.querySelector('.js-row__title').innerText, current: el.classList.contains('is-current') })));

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

/* The colour a point of the screen shows: the first background under it that is not see-through. */
const colourAt = (s, x, y) => s.page.evaluate((px, py) => {
  for (let el = document.elementFromPoint(px, py); el; el = el.parentElement) {
    const colour = getComputedStyle(el).backgroundColor;
    if (colour !== 'rgba(0, 0, 0, 0)' && colour !== 'transparent') return colour;
  }
  return 'none';
}, x, y);

/* The colour just inside `sel` and at the foot of the screen, which design §17.10 wants the same. */
const oneColourBelow = async (s, sel) => {
  const at = await s.page.evaluate((one) => {
    const r = document.querySelector(one).getBoundingClientRect();
    return { x: Math.round(r.left + 4), y: Math.round(r.top + 4), foot: window.innerHeight - 6, mid: Math.round(window.innerWidth / 2) };
  }, sel);
  return { content: await colourAt(s, at.x, at.y), foot: await colourAt(s, at.mid, at.foot) };
};

/* The chevron each of `ids` draws. */
const chevrons = (s, ids) => s.page.evaluate((list) => list.map((id) => {
  const style = getComputedStyle(document.getElementById(id));
  return [style.backgroundImage, style.backgroundPosition, style.backgroundSize].join(' | ');
}), ids);

/* The Location box's open list, row by row; null while it is closed. */
/* No screen says anything of a statement in Steeple's own words. */
const saysStatement = async (s) => /statement|must agree/i.test(await s.text('#js'));

/* The "Applications close" choice on Pay and dates, as drawn (design §17.14). */
const closesShown = (s) => s.page.evaluate(() => {
  const group = document.getElementById('js-f-closes-choice');
  if (!group) return null;
  const box = document.getElementById('js-f-closes');
  return {
    label: document.getElementById(group.getAttribute('aria-labelledby'))?.textContent ?? null,
    role: group.getAttribute('role'),
    options: [...group.querySelectorAll('[role="radio"]')].map((el) => [el.innerText.trim(), el.getAttribute('aria-checked'), el.tabIndex]),
    box: box && {
      name: box.getAttribute('aria-label'), labels: box.labels.length, value: box.value, focused: document.activeElement === box,
      under: box.getBoundingClientRect().top >= group.getBoundingClientRect().bottom,
    },
  };
});
const OPEN_UNTIL_FILLED = [['Open until filled', 'true', 0], ['On a date', 'false', -1]];
const ON_A_DATE = [['Open until filled', 'false', -1], ['On a date', 'true', 0]];
const heldClosing = async (s) => {
  const kept = (await held(s))?.draft;
  return kept && [kept.closes, kept.closesOnDate];
};

/* A tap that opens a tab leaves the page behind it, where its frames stop, so the page is brought back before anything waits on one. */
async function tapOpening(s, sel, wait = 300) {
  const at = await s.point(sel);
  await s.page.touchscreen.tap(at.x, at.y);
  await sleep(wait);
  await s.page.bringToFront();
  await s.settle(60);
}

/* What stopped a publish or a save (audit U1): the sentence, whether it is inside the pinned bar above its button, drawn on the screen with nothing over it, and holding the keyboard. */
const barSays = (s) => s.page.evaluate(() => {
  const el = document.getElementById('js-post-problem');
  const bar = document.getElementById('js-step-go');
  if (!el || el.hidden) return null;
  const r = el.getBoundingClientRect();
  const top = document.elementFromPoint(r.left + 4, r.top + r.height / 2);
  return {
    said: el.innerText, inBar: bar.contains(el) && el.compareDocumentPosition(document.getElementById('js-next')) === Node.DOCUMENT_POSITION_FOLLOWING,
    onScreen: r.top >= 0 && r.bottom <= window.innerHeight && (top === el || el.contains(top)), focused: document.activeElement === el,
  };
});

/* The rules drawn between each Review block and the one before it: the block's own top border, and any border along the foot of the block above. */
const rulesBetween = (s) => s.page.evaluate(() => {
  const ruled = (el, side) => parseFloat(getComputedStyle(el)['border' + side + 'Width']) > 0 && getComputedStyle(el)['border' + side + 'Style'] !== 'none';
  const atFoot = (block) => {
    const foot = block.getBoundingClientRect().bottom;
    let n = 0;
    for (const el of block.querySelectorAll('*')) if (el.getBoundingClientRect().height > 0 && Math.abs(el.getBoundingClientRect().bottom - foot) < 2 && ruled(el, 'Bottom')) n += 1;
    return n;
  };
  const blocks = [...document.querySelectorAll('.js-review__block')];
  return blocks.slice(1).map((block, i) => atFoot(blocks[i]) + (ruled(block, 'Top') ? 1 : 0));
});

/* Each Review block's heading and its Edit, and where they sit in the block (design §17.16). */
const editPlaces = (s) => s.page.evaluate(() => [...document.querySelectorAll('.js-review__block')].map((block) => {
  const b = block.getBoundingClientRect();
  const bar = block.firstElementChild;
  const head = bar.querySelector('h2');
  const edit = bar.querySelector('.js-edit');
  const h = head?.getBoundingClientRect();
  const e = edit.getBoundingClientRect();
  const look = (el) => { const st = getComputedStyle(el); return [parseFloat(st.fontSize), Number(st.fontWeight)]; };
  const label = document.createElement('p');
  label.className = 'js-label';
  document.querySelector('.js-step').append(label);
  const labelLook = look(label);
  label.remove();
  return {
    head: head?.innerText.trim() ?? null, say: edit.innerText.trim(), name: edit.getAttribute('aria-label'),
    fromRight: Math.round(b.right - e.right), fromTop: Math.round(e.top - b.top), inside: e.left > b.left + b.width / 2,
    oneLine: !!h && Math.abs((h.top + h.bottom) / 2 - (e.top + e.bottom) / 2) <= 2, headLeft: h ? Math.round(h.left - b.left) : null,
    headLook: head ? look(head) : null, labelLook,
    titleLook: look(document.querySelector('.js-role--preview .js-role__title')),
  };
}));

const REVIEW_HEADS = ['The role', 'Pay and dates', 'Description', 'Organization'];

/* The link above a new role's first step (copy deck §0, Round 7). */
const FILL_SAYS = 'Already posted this role elsewhere? Paste its link and Steeple fills in the form.';

/* Which step asks for each fact (design §16.8): Review prints a fact under the heading whose Edit opens that step. */
const FACT_OWNER = {
  Workplace: 'role', Location: 'role', Employment: 'role', Pay: 'pay', Closes: 'pay', Housing: 'pay', Tradition: 'organization',
};

/* Review's facts block by block: the heading's step (from its Edit) and each fact's label and words. */
const factsByBlock = (s) => s.page.evaluate(() => [...document.querySelectorAll('.js-review__block')].map((block) => ({
  step: block.querySelector('.js-review__bar .js-edit')?.getAttribute('data-step'),
  facts: [...block.querySelectorAll('.js-fact')].map((el) => [el.querySelector('dt').textContent.trim(), el.querySelector('.js-fact__value').textContent.trim().replace(/\u00a0/g, ' ')]),
})));
const REVIEW_EDITS = ['Edit the role', 'Edit the pay and dates', 'Edit the description', 'Edit the organization'];

/* Design §17.16: each block under its step's name, quiet as a label, with "Edit" on the same line at its right, named for what it edits. */
function reviewHeads(t, f, edits) {
  t.eq(edits.map((one) => one.head), REVIEW_HEADS, `${f}: each Review block is headed by its step's name`);
  t.eq([edits.map((one) => one.say), edits.map((one) => one.name)], [REVIEW_HEADS.map(() => 'Edit'), REVIEW_EDITS],
    `${f}: with "Edit" beside it, whose name says what it edits`);
  t.ok(edits.every((one) => one.oneLine && one.inside && Math.abs(one.fromRight) <= 12 && one.headLeft === 0), `${f}: the heading at the block's left and "Edit" at its right, on one line`, edits);
  t.eq(new Set(edits.map((one) => one.fromTop)).size, 1, `${f}: each the same distance from its block's top`, edits);
  t.ok(edits.every((one) => one.headLook[0] <= one.labelLook[0] && one.headLook[1] <= one.labelLook[1] && one.headLook[0] < one.titleLook[0]),
    `${f}: the headings no larger or heavier than a field's label, and smaller than the title`, edits[0]);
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
    // Signed out: one heading and the sign-in panel.
    t.eq(await s.text('.js-office__title'), 'Post a role for free', `${f}: signed out, /post is headed "Post a role for free"`);
    t.eq(await s.page.evaluate(() => [...document.querySelectorAll('#js h1, #js h2')].filter((h) => h.getBoundingClientRect().height > 0).length), 1,
      `${f}: with no other heading`);
    t.ok(await s.exists('#js-devsign-email') && !await s.exists('#js-url') && !await s.exists('#js-fill-open'), `${f}: and the sign-in panel, nothing else`);
    t.eq(await shown(s, GONE.signedOut), [], `${f}: the paragraphs and "Already posted?" are gone`);
    if (s.phone) {
      t.ok(!await s.exists('.js-steps'), `${f}: on a phone the sign-in step lists no steps`);
      const colours = await oneColourBelow(s, '#js-signin-slot');
      t.eq(colours.foot, colours.content, `${f}: and is one colour from the sign-in panel to the foot of the screen`, colours);
      const edges = await signInEdges(s);
      t.eq([edges?.boxes, edges?.column], [[edges?.rule, edges?.rule], edges?.rule], `${f}: the sign-in form's rule and its boxes run the width of the text column`, edges);
    } else {
      t.eq(await s.page.evaluate(() => ({
        names: [...document.querySelectorAll('#js-listwrap .js-steps__name')].map((el) => el.innerText),
        current: document.querySelectorAll('#js-listwrap .is-current, #js-listwrap [aria-current]').length,
        pressable: document.querySelectorAll('#js-listwrap .js-steps button').length,
        ahead: document.querySelectorAll('#js-listwrap .js-steps__row.is-ahead').length,
      })), { names: ['Organization', 'The role', 'Pay and dates', 'Description', 'Review'], current: 0, pressable: 0, ahead: 5 },
      `${f}: on desktop the left column lists the five steps before sign-in, none current and none pressable`);
    }
    t.ok(!await pillShown(s), `${f}: the header has no "Post a role" while posting, signed out`);
    t.eq(await reloadsQuietly(s), 'createHotContext,injectQuery,removeStyle,updateStyle', `${f}: the page's live-reload client is the suite's stub`);
    await s.save('post-signed-out');
    await s.signIn(owner.email, owner.name);
    await s.until(() => window.__probe().step === 'organization', 'the first step');

    // No Start: signing in opens the first step, with the link button above its heading and no Back.
    await onStep(t, s, 'Organization', 1);
    t.ok(!await s.exists('#js-blank') && !await s.exists('#js-prev'), `${f}: signed in, the first step is Organization, with no Start and no Back`);
    t.eq(await shown(s, GONE.start), [], `${f}: nothing of the Start step is left`);
    t.ok(!await pillShown(s), `${f}: and the header has no "Post a role" on a step`);
    t.eq(await s.text('#js-fill-open'), FILL_SAYS, `${f}: "${FILL_SAYS}" begins the first step`);
    t.ok(await s.page.evaluate(() => {
      const button = document.getElementById('js-fill-open').getBoundingClientRect();
      const count = document.getElementById('js-step-count');
      const head = (count.offsetParent ? count : document.getElementById('js-step-title')).getBoundingClientRect();
      return button.bottom <= head.top;
    }), s.phone ? `${f}: above "Step 1 of 5"` : `${f}: above the step's heading`);
    t.eq(await s.value('#js-f-employer'), '', `${f}: a new account's organization starts blank`);
    t.ok(!await s.exists('#js-affirm, #js-confirm, .js-quote') && !await saysStatement(s), `${f}: and is shown no statement to agree with (design §17.21)`);

    // A link that cannot be read says so beside the box and leaves the answers.
    await s.type('#js-f-employer', employer);
    await s.press('#js-fill-open', { wait: 200 });
    t.eq([await s.focused(), await s.text('#js-import'), await s.text('#js-fill-cancel')], ['#js-url', 'Fill in', 'Cancel'],
      `${f}: it opens the link box in place, with "Fill in" and "Cancel"`);
    t.eq(await s.page.evaluate(() => [document.querySelector('label[for="js-url"]')?.innerText, document.getElementById('js-url').placeholder]),
      ['Link to where this role is posted', 'https://'], `${f}: the box is labelled "Link to where this role is posted", with "https://" in it`);
    await s.save('post-link-box');
    s.expect(/status of 422/);
    s.rules.push(importing(UNREADABLE, null, 900));
    await s.type('#js-url', 'https://listing.example.org/nothing-here');
    await s.press('#js-import', { wait: 200 });
    t.eq(await s.text('#js-fill-ask-say'), 'Replace what you’ve entered with this link?', `${f}: with a name typed, the link asks before it reads`);
    await s.press('#js-fill-replace', { wait: 80 });
    t.eq(await s.text('#js-import'), 'Reading', `${f}: "Fill in" reads "Reading" while the page is read`);
    await s.until(() => !document.getElementById('js-url-error')?.hidden, 'the link to be refused');
    t.eq([await stepNow(s), await s.text('#js-url-error'), await s.value('#js-f-employer'), (await held(s)).draft.employer],
      ['organization', 'Couldn’t read that page. Fill in the form below instead.', employer, employer],
      `${f}: a link that cannot be read says so beside the box, and every answer stays`);
    await s.press('#js-fill-cancel', { wait: 200 });
    t.eq([await s.exists('#js-url'), await s.focused()], [false, '#js-fill-open'], `${f}: "Cancel" closes the box`);
    await s.save('post-organization-new');

    // Next checks its own step.
    await s.type('#js-f-employer', '');
    await next(s);
    t.eq(await stepNow(s), 'organization', `${f}: Next refuses an empty step`);
    t.eq([await s.text('#js-err-employer'), await s.text('#js-err-kind')],
      ['Enter the organization name.', 'Choose a kind of organization from the list.'], `${f}: each field says what it needs, beside it`);
    t.eq(await s.focused(), '#js-f-employer', `${f}: and the keyboard is in the first of them`);
    await s.type('#js-f-employer', employer);
    await s.press('#js-f-kind', { wait: 200 });
    await s.press('#js-f-kind-opt-0', { wait: 250 });
    t.eq(await s.value('#js-f-kind'), 'Church', `${f}: a tap on the list chooses`);
    await s.type('#js-f-tradition', 'southern');
    await s.key('Enter', 250);
    t.eq(await s.value('#js-f-tradition'), 'Southern Baptist', `${f}: tradition is chosen from its list by typing`);
    t.eq(await s.page.evaluate(() => [...document.querySelectorAll('.js-step [id^="js-f-"]:not(ul)')].map((el) => el.id)),
      ['js-f-employer', 'js-f-kind', 'js-f-tradition', 'js-f-website', 'js-f-about'], `${f}: name, kind, tradition, the website and About, and nothing after them`);
    t.eq([await s.text('label[for="js-f-website"]'), await s.text('label[for="js-f-about"]')], ['Website (optional)', 'About your organization (optional)'],
      `${f}: the website and About shown, marked optional as Tradition is (design §17.15)`);
    t.ok(!await s.exists('#js-org-more'), `${f}: with no link to reveal them`);
    await s.type('#js-f-website', 'not a web address');
    await s.type('#js-f-about', 'A parish the suite made.');
    t.eq(await shown(s, GONE.organization), [], `${f}: the statement’s sentences, the About note and the link that revealed the website and About are gone`);
    await next(s);
    // The website is checked on its own step, not at Publish; a bare address is an https one (audit U7).
    t.eq([await stepNow(s), await s.text('#js-err-website'), await s.focused()], ['organization', 'Enter a web address, for example https://example.org.', '#js-f-website'],
      `${f}: a website that is not an address is refused at its own step's Next, beside the box, with the keyboard in it`);
    await s.type('#js-f-website', 'gracepoint');
    await next(s);
    t.eq([await stepNow(s), await s.text('#js-err-website')], ['organization', 'Enter a web address, for example https://example.org.'], `${f}: so is a name with no dot`);
    await s.type('#js-f-website', 'suite.example.org');
    await next(s);

    // The role.
    t.eq(await stepNow(s), 'role', `${f}: Next opens The role`);
    await onStep(t, s, 'The role', 2);
    t.eq(await s.focused(), '#js-step-title', `${f}: the keyboard starts at the step's heading`);
    t.eq(await s.text('#js-hours-label'), 'Employment', `${f}: the pills are labelled "Employment"`);
    t.eq(await s.page.evaluate(() => document.querySelectorAll('[data-act="post-hours"][aria-checked="true"]').length), 0, `${f}: and none is chosen until the person chooses`);
    t.eq(await s.page.evaluate(() => [...document.querySelectorAll('[data-act="post-hours"]')].map((el) => el.tabIndex)), [0, -1, -1, -1, -1],
      `${f}: the pills are one Tab stop, the first while none is chosen (audit U12)`);
    if (!s.phone) {
      t.eq(await s.page.evaluate(() => {
        const nav = document.querySelector('#js-listwrap nav[aria-label="Steps"]');
        const current = nav?.querySelectorAll('ol > li[aria-current="step"]');
        return { list: !!nav?.querySelector('ol.js-steps'), items: nav?.querySelectorAll('ol > li').length, current: current?.length, name: current?.[0]?.innerText.replace(/\s+/g, ' ').trim() };
      }), { list: true, items: 5, current: 1, name: '2 The role' }, `${f}: the steps are a list in a "Steps" landmark, the current one marked as the step (audit U14)`);
    }
    t.eq(await shown(s, GONE.role), [], `${f}: the hours note is not asked`);
    await next(s);
    t.eq([await stepNow(s), await s.focused(), await s.text('#js-err-employment')], ['role', '#js-f-title', 'Choose an employment type.'],
      `${f}: an empty title is refused with the keyboard in it, and Next with no employment says so at the pills`);
    await s.type('#js-f-title', 'Director of Children’s Ministry (Suite)');
    t.eq([await s.value('#js-f-roleType'), await s.focused()], ['Children', '#js-f-title'],
      `${f}: while the title is typed, the kind of role box shows what it reads as, and the title keeps the keyboard`);
    await s.key('Tab');
    t.eq([await s.text('#js-kind-said'), await s.text('#js-kind-change'), await s.exists('#js-f-roleType')], ['Listed under Children.', 'Change', false],
      `${f}: once the title is left, a title that settles the kind of role shows one line, "Listed under Children.", with "Change"`);
    await s.press('#js-kind-change', { wait: 250 });
    t.eq([await s.value('#js-f-roleType'), await s.focused(), await s.page.evaluate(() => document.getElementById('js-f-roleType').getAttribute('aria-expanded'))],
      ['Children', '#js-f-roleType', 'true'], `${f}: "Change" opens the searchable list in place`);
    const marks = await chevrons(s, ['js-f-roleType', 'js-f-location']);
    t.ok(!/^none/.test(marks[0]) && /^none/.test(marks[1]), `${f}: the kind of role has a list's chevron; Location, a search box, has none`, marks);
    await s.type('#js-f-roleType', 'youth');
    await s.key('Enter', 250);
    await s.type('#js-f-title', 'Director of Children’s Ministry (Suite)');
    t.eq([await s.value('#js-f-roleType'), await s.exists('#js-kind-line')], ['Youth and students', false], `${f}: a kind the person chose is not overwritten by a later title`);
    await s.type('#js-f-roleType', 'children');
    await s.key('Enter', 250);
    await s.press('#js-hours-partTime', { wait: 200 });
    t.ok(!await s.exists('#js-f-hoursNote'), `${f}: a part-time role is not asked for its hours in a few words`);
    t.eq(await s.page.evaluate(() => [...document.querySelectorAll('.js-step [id^="js-f-"]:not(ul)')].map((el) => el.id).slice(-2)),
      ['js-f-remote', 'js-f-location'], `${f}: "The role is remote" stands above Location, which ends the step (design §17.21)`);
    t.eq([await s.text('label[for="js-f-location"]'), await s.page.evaluate(() => document.getElementById('js-f-location').placeholder), await s.text('#js-f-remote')],
      ['Location', 'US street address or town and state', 'The role is remote'], `${f}: one box, "Location", asking for a street address or town`);
    t.ok(!await s.exists('#js-f-city, #js-f-state, #js-f-sof, .js-step .js-statement') && !await saysStatement(s), `${f}: with no town box, no state list and no statement tick`);
    const labels = () => s.page.evaluate(() => [...document.querySelectorAll('.js-step .js-label, .js-step .js-check')].map((el) => el.innerText.trim()));
    const before = await labels();
    await s.press('#js-f-remote', { wait: 200 });
    t.eq([await checked(s, '#js-f-remote'), await s.exists('#js-f-location'), await labels()], ['true', false, before.filter((one) => one !== 'Location')],
      `${f}: ticked, Location leaves the form and nothing else is renamed`);
    t.eq(await shown(s, GONE.role), [], `${f}: with no sentence under it and no head office asked for`);
    await s.press('#js-f-remote', { wait: 200 });
    await chooseLocation(s, 'lees', '25 W Market St, Leesburg, VA 20176');
    t.eq([await s.value('#js-f-location'), (await held(s)).draft.location], ['25 W Market St, Leesburg, VA 20176',
      { label: '25 W Market St, Leesburg, VA 20176', addressLine: '25 W Market St', town: 'Leesburg', state: 'VA', postcode: '20176', lat: 39.1154, lng: -77.5653 }],
    `${f}: a row pressed fills the box with its words and the role with its parts`);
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
    await restored(s);
    t.eq([await stepNow(s), await s.value('#js-f-employer'), await s.value('#js-f-kind')], ['organization', employer, 'Church'], `${f}: a reload keeps the step and what was typed`);
    t.eq(await storedNow(s), [['steeple-jobs-draft-3:{id}', 'steeple-jobs-signed-in'], [], null],
    `${f}: the browser's storage holds the draft under the account's id, the flag saying someone may be signed in, and nothing about a person`);
    await next(s);
    await next(s);
    t.eq(await stepNow(s), 'pay', `${f}: Next goes on again`);

    // Pay and dates.
    t.ok(!await s.exists('#js-f-sof') && !await saysStatement(s), `${f}: Pay and dates asks nothing about a statement`);
    t.eq(await s.text('#js-pay-label'), 'Pay (optional)', f + ': pay is marked optional');
    t.ok(!/Seekers/.test(await s.text('.js-step')), `${f}: and "Seekers" is not a word the employer is shown`);
    t.eq(await shown(s, GONE.pay), [], `${f}: and every other sentence on the step is gone`);
    t.eq(await periodNow(s), 'hour', `${f}: a part-time role's pay is by the hour to begin with`);
    t.eq(await s.page.evaluate(() => ['js-pay-min', 'js-pay-max'].map((id) => document.getElementById(id).inputMode)), ['decimal', 'decimal'],
      `${f}: the pay boxes ask a phone for the keyboard with a decimal point (audit U11)`);
    await s.type('#js-pay-min', '25');
    t.eq(await s.page.evaluate(() => ['js-pay-min', 'js-pay-max'].map((id) => {
      const box = document.getElementById(id);
      const sign = box.parentElement.querySelector('.js-money__sign');
      const b = box.getBoundingClientRect();
      const r = sign?.getBoundingClientRect();
      return {
        sign: sign?.textContent, placeholder: box.placeholder, value: box.value,
        inside: !!r && r.width > 0 && r.left > b.left && r.top > b.top && r.bottom < b.bottom && r.right <= b.left + parseFloat(getComputedStyle(box).paddingLeft),
      };
    })), [{ sign: '$', placeholder: 'From', value: '25', inside: true }, { sign: '$', placeholder: 'To', value: '', inside: true }],
    `${f}: each pay box keeps its dollar sign inside it, before the figure, once a number is typed`);
    await s.type('#js-pay-min', 'sixty');
    await next(s);
    t.eq([await stepNow(s), await s.text('#js-err-pay')], ['pay', 'Enter numbers only, for example 25 or 60,000.'], `${f}: pay that is not a figure is refused in words`);
    await s.type('#js-pay-min', '$25/hr');
    await next(s);
    t.eq(await s.text('#js-err-pay'), 'Enter numbers only, for example 25 or 60,000.', `${f}: so is a figure with words in it`);
    await s.type('#js-pay-min', '$25');
    await s.press('#js-period-year', { wait: 200 });
    await next(s);
    t.eq([await stepNow(s), await s.text('#js-err-pay')], ['pay', 'That reads “$25 a year”. Check the pay period or the amount.'], `${f}: an hourly figure left on "a year" is caught`);
    await s.type('#js-pay-min', '');

    // Applications close: a choice of two, the date box only under "On a date" (design §17.14).
    t.eq(await closesShown(s), { label: 'Applications close', role: 'radiogroup', options: OPEN_UNTIL_FILLED, box: null },
      `${f}: "Applications close" offers "Open until filled", chosen, and "On a date", with no date box and no "(optional)"`);
    await s.save('post-pay');
    await s.press('#js-closes-date', { wait: 200 });
    t.eq(await closesShown(s), {
      label: 'Applications close', role: 'radiogroup', options: ON_A_DATE, box: { name: 'Closing date', labels: 0, value: '', focused: true, under: true },
    }, `${f}: "On a date" draws the date box under the pills, named "Closing date" and with no label of its own, holding the keyboard`);
    t.eq(await s.page.evaluate(() => document.getElementById('js-f-closes').min), daysOn(0), `${f}: the box starts at today in New York`);
    await s.save('post-pay-dated');
    await next(s);
    t.eq([await stepNow(s), await s.text('#js-err-closes'), await s.focused()], ['pay', 'Choose a date.', '#js-f-closes'],
      `${f}: "On a date" with the box left empty is refused at Next, beside the box, with the keyboard in it`);
    await setDate(s, '#js-f-closes', daysOn(30));
    await s.press('#js-closes-open', { wait: 200 });
    t.eq([(await closesShown(s)).box, await heldClosing(s)], [null, [daysOn(30), false]],
      `${f}: "Open until filled" again hides the box and keeps the date typed in the draft`);
    await s.press('#js-closes-date', { wait: 200 });
    t.eq((await closesShown(s)).box?.value, daysOn(30), `${f}: so "On a date" again shows it as it was`);
    await s.page.evaluate(() => document.getElementById('js-closes-date').focus());
    await s.key('ArrowLeft', 200);
    let pills = await closesShown(s);
    t.eq([pills.options, pills.box, await s.focused()], [OPEN_UNTIL_FILLED, null, '#js-closes-open'], `${f}: ArrowLeft chooses "Open until filled", one Tab stop, the keyboard on it`);
    await s.key('ArrowRight', 200);
    pills = await closesShown(s);
    t.eq([pills.options, pills.box?.value, await s.focused()], [ON_A_DATE, daysOn(30), '#js-closes-date'], `${f}: ArrowRight chooses "On a date", the date as it was`);
    await s.key('ArrowRight', 200);
    t.eq((await closesShown(s)).options, OPEN_UNTIL_FILLED, `${f}: and the arrows go round, as the Employment pills do`);
    await next(s);

    // Description.
    t.eq(await stepNow(s), 'description', `${f}: Next opens Description`);
    await onStep(t, s, 'Description', 4);
    t.eq(await s.text('label[for="js-f-summary"]'), 'Describe the role', `${f}: one box, "Describe the role"`);
    t.eq(await shown(s, GONE.description), [], `${f}: with no formatting sentences under it`);
    await s.type('#js-f-summary', 'Lead our ministry to children & their families.\n- Plan the year\n- Train volunteers');
    await next(s);

    // Review, and a refusal from the API that names a field on an earlier step.
    t.eq(await stepNow(s), 'review', `${f}: Next opens Review`);
    await onStep(t, s, 'Review', 5);
    t.eq(await s.text('#js-next'), 'Publish', `${f}: Review's button is Publish`);
    t.eq(await s.text('.js-role--preview .js-role__who'), `${employer}, Leesburg, VA`, `${f}: the role reads as a seeker will read it`);
    t.eq(await s.page.evaluate(() => document.querySelectorAll('.js-role--preview .js-points li').length), 2, `${f}: "- " lines read as a list`);
    t.eq(await factsByBlock(s), [
      { step: 'role', facts: [['Location', '25 W Market St, Leesburg, VA 20176'], ['Employment', 'Part-time']] },
      { step: 'pay', facts: [['Pay', 'Not stated'], ['Closes', 'Open until filled']] },
      { step: 'description', facts: [] },
      { step: 'organization', facts: [['Tradition', 'Southern Baptist']] },
    ], `${f}: each fact under the step that asks for it, in the role page's words: the whole address as "Location", blank pay and date as not stated and open until filled (design §17.17, §17.21)`);
    t.ok(!await s.exists('.js-role--preview .js-statement, .js-role--preview .js-quote') && !await saysStatement(s), `${f}: and nothing about a statement`);
    t.eq(await shown(s, GONE.review), [], `${f}: Review has no lead sentence, no "Add a few lines about" and no "Start again"`);
    reviewHeads(t, f, await editPlaces(s));
    t.eq(await shown(s, REVIEW_EDITS), [], `${f}: and no "Edit the …" link is written out`);
    t.eq(await rulesBetween(s), [1, 1, 1], `${f}: one rule between blocks, never two`);
    t.eq([await s.text('#js-review-org-name'), await s.text('#js-review-org-kind'), await s.page.evaluate(() => [...document.querySelectorAll('.js-review__block')].pop().querySelector('.js-edit').id)],
      [employer, 'Church', 'js-review-organization'], `${f}: Review ends with the organization, its name and kind, and its Edit`);
    t.ok((await s.texts('.js-review__block--about .js-fact dt')).includes('Tradition'), `${f}: Tradition is with the organization, whose step asks it`);
    t.eq((await s.text('.js-role--preview')).split('Southern Baptist').length - 1, 1, `${f}: Tradition is printed once, in the facts`);
    const reviewWidth = await s.page.evaluate(() => Math.round(document.querySelector('.js-step').getBoundingClientRect().width));
    const mailLine = await s.page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      document.getElementById('js-sheet').scrollTop = 1e6;
      const line = document.getElementById('js-review-mail');
      const bar = document.getElementById('js-step-go');
      return {
        said: line?.innerText, before: line?.nextElementSibling === bar, inBar: !!line?.closest('#js-step-go'),
        clear: !!line && Math.round(line.getBoundingClientRect().bottom) <= Math.round(bar.getBoundingClientRect().top),
      };
    });
    t.eq(mailLine, { said: `Applications appear under Roles you posted. Steeple emails a link to ${owner.email}.`, before: true, inBar: false, clear: true },
      `${f}: the last line of Review, directly above Publish and clear of its bar, says where applications go`);
    t.eq(await s.page.evaluate(() => {
      const bar = getComputedStyle(document.getElementById('js-step-go'));
      return [bar.borderTopStyle, bar.borderTopWidth, bar.position];
    }), ['solid', '1px', s.phone ? 'fixed' : 'sticky'], `${f}: the pinned Publish bar has a hairline above it`);
    t.eq(await s.page.evaluate(() => {
      const bar = document.getElementById('js-step-go');
      const fade = getComputedStyle(bar, '::before');
      const under = bar.getBoundingClientRect().top - 1;
      const token = (name) => { const probe = bar.appendChild(document.createElement('i')); probe.style.cssText = `position: absolute; padding-top: var(${name})`; const px = getComputedStyle(probe).paddingTop; probe.remove(); return px; };
      return [fade.position, fade.height === token('--fade-under-head'), Math.round(parseFloat(fade.bottom)) === Math.round(bar.getBoundingClientRect().height),
        new RegExp(`^linear-gradient\\(.*\\b${token('--space-2')}\\)$`).test(fade.backgroundImage) && fade.backgroundImage.indexOf('rgba(0, 0, 0, 0)') > 0 && !/to top/.test(fade.backgroundImage), fade.backgroundImage.includes(getComputedStyle(bar).backgroundColor), under > 0];
    }), ['absolute', true, true, true, true, true], `${f}: text passing under the Publish bar fades into it, as under the role's pinned head`);
    t.ok(!await s.exists('#js-needs'), `${f}: nothing is still needed`);
    await s.save('post-review-foot');
    const scrollReview = (fromFoot) => s.page.evaluate((by) => {
      const sheet = document.getElementById('js-sheet');
      window.scrollTo(0, by == null ? 0 : document.documentElement.scrollHeight - window.innerHeight - by);
      sheet.scrollTop = by == null ? 0 : sheet.scrollHeight - sheet.clientHeight - by;
    }, fromFoot);
    await scrollReview(260);
    await s.settle(80);
    await s.save('post-review-under');
    await scrollReview(null);
    await s.settle(80);
    await s.save('post-review');
    t.eq(await s.page.evaluate(() => document.querySelector('#js-review-org-name ~ .js-role__site a')?.innerText), 'suite.example.org', `${f}: a bare website reads as its host on Review`);
    // A refusal the page cannot name is said inside the pinned bar, on the screen, and takes the keyboard (audit U1).
    s.expect(/status of 500/);
    s.rules.push(publishing(FAILED(500)));
    await s.press('#js-next', { wait: 200 });
    await s.until(() => !document.getElementById('js-post-problem')?.hidden, 'the refusal');
    t.eq(await barSays(s), { said: 'Couldn’t publish the role. Try again.', inBar: true, onScreen: true, focused: true },
      `${f}: a failed Publish says "Couldn’t publish the role. Try again." inside the pinned bar, above Publish, on screen, holding the keyboard`);
    await s.save('post-publish-failed');
    s.rules.push(publishing(NO_TOWN));
    await s.press('#js-next', { wait: 400 });
    await s.until(() => window.__probe().step === 'role', 'the location refused');
    t.eq(await s.text('#js-err-location'), 'Couldn’t find that location. Choose one from the list.', `${f}: the API's refusal opens the step that owns the field: a refused place opens The role with the message beside Location`);
    t.eq(await s.focused(), '#js-f-location', `${f}: with the keyboard in it`);
    t.eq(await s.text('#js-next'), 'Back to review', `${f}: and the step leads back to Review in one press (E8)`);
    await s.settle(450);
    await next(s);
    await s.until(() => window.__probe().step === 'review', 'Review again');
    await s.settle(450);
    await s.press('#js-next', { wait: 400 });
    await s.until(() => window.__probe().step === 'published', 'the role to be published');

    const first = (await api('GET', '/me/jobs', { token: (await person(owner.email, owner.name)).token })).body.items[0];
    t.eq([first.title, first.pay, first.closingDate, first.noClosingDate, first.employment, first.housing],
      ['Director of Children’s Ministry (Suite)', null, null, true, 'partTime', null],
      `${f}: published with pay not stated and open until filled`);
    t.eq([first.place.town, first.place.state, first.place.addressLine, first.place.postcode, first.place.lat, first.place.lng],
      ['Leesburg', 'VA', '25 W Market St', '20176', 39.1154, -77.5653], `${f}: at its street address, with the address's own point`);
    const sent = published[published.length - 1];
    t.eq([sent.body.closingDate, sent.body.noClosingDate], [null, true], `${f}: "Open until filled" sends no date, though one is kept in the draft`);
    t.eq([/^[0-9a-f-]{36}$/.test(sent.key), 'responsibilities' in sent.body, Object.keys(sent.body).filter((key) => /^statement/i.test(key))],
      [true, false, []], `${f}: publishing sends an Idempotency-Key, no removed field and nothing of a statement`);
    t.eq(sent.body.place, { town: 'Leesburg', state: 'VA', addressLine: '25 W Market St', postcode: '20176', lat: 39.1154, lng: -77.5653 },
      `${f}: and the place as its town, state, address line, postcode and point`);
    t.eq([sent.body.organization.website, first.employer.website], ['https://suite.example.org', 'https://suite.example.org'], `${f}: "suite.example.org" is sent and kept as https://suite.example.org`);

    // Published.
    t.eq(await s.text('#js-sheet .js-h1'), 'Published', `${f}: Publish ends on "Published"`);
    t.match(await s.text('.js-preview .js-row'), /^Director of Children’s Ministry \(Suite\) Part-time at /, `${f}: with the role's row as the board shows it`);
    t.eq([await s.text('#js-copy-link'), /\/role\//.test(await s.text('#js-sheet'))], ['Copy link', false], `${f}: "Copy link", and the role's address is not printed`);
    await s.press('#js-copy-link');
    t.eq([await s.text('#js-copy-link'), await s.page.evaluate(() => navigator.clipboard.readText())], ['Link copied', `${new URL(s.page.url()).origin}/role/${first.slug}`],
      `${f}: which copies the role's full address`);
    t.eq(await s.text('#js-published-mail'), `Applications appear under Roles you posted. Steeple emails a link to ${owner.email}.`, `${f}: the employer can find applications without the email`);
    if (s.phone) {
      const colours = await oneColourBelow(s, '#js-published-mail');
      t.eq(colours.foot, colours.content, `${f}: Published is one colour to the foot of the screen`, colours);
    }
    t.eq([await s.text('#js-see-role'), s.phone ? await s.text('#js-published-posted') : await s.exists('#js-published-posted')], ['See the role', s.phone ? 'Roles you posted' : false],
      s.phone ? `${f}: and two buttons, "See the role" and "Roles you posted"` : `${f}: and "See the role" alone, as the left column already lists the roles posted (design §17.17)`);
    t.eq(await shown(s, GONE.published), [], `${f}: everything else on that screen is gone, "Post another role" with it`);
    t.ok(await pillShown(s), `${f}: the header's "Post a role" is drawn on Published, as on every screen that is not the form`);
    t.eq(await s.page.evaluate(() => Math.round(document.querySelector('.js-published').getBoundingClientRect().width)), reviewWidth,
      `${f}: Published is Review's column`);
    t.eq(await leftRows(s), s.phone ? [] : [{ title: 'Director of Children’s Ministry (Suite)', current: true }],
      s.phone ? `${f}: on a phone Published is the screen as it was, with no list` : `${f}: the left column lists the roles posted, the new one marked`);
    t.ok((await s.accountItems()).includes('posted'), `${f}: the account menu offers "Roles you posted" straight after publishing`);
    t.eq(await held(s), null, `${f}: the draft is forgotten once published`);
    await s.save('post-published');
    const events = await s.events();
    t.eq(events.filter((e) => e.name === 'job_post_step_viewed').map((e) => e.step), ['organization', 'role', 'pay', 'description', 'review'],
      `${f}: job_post_step_viewed is sent once for each step, in order, with no Start`);
    t.eq(events.filter((e) => e.name === 'job_post_started').map((e) => e.how), ['blank'], `${f}: job_post_started is sent once, for a blank role`);
    t.ok(!events.some((e) => e.name === 'job_question_shown' && e.form === 'post') && !events.some((e) => e.name === 'job_question_left'), `${f}: and no posting question events`);

    // "Roles you posted" (on desktop the new role's row beside Published) opens the new role where its applications will be; Back returns to Published.
    await s.press(s.phone ? '#js-published-posted' : '#js-posted-role-0', { wait: 400 });
    await s.until('#js-posted-status', 'the new role under "Roles you posted"');
    const there = await s.probe();
    t.eq([there.screen, there.address.split('?')[0], await s.text('#js-sheet .js-h1'), await s.text('#js-posted-status')],
      ['posted', `/posted/${first.id}`, 'Director of Children’s Ministry (Suite)', 'Live on Steeple. No applications yet.'],
      `${f}: "Roles you posted" opens the new role there, where its applications will be`);
    t.eq(await leftRows(s), s.phone ? [] : [{ title: 'Director of Children’s Ministry (Suite)', current: true }],
      s.phone ? `${f}: on a phone as its own page` : `${f}: on desktop beside the list, the new role current`);
    t.eq(await s.page.evaluate(() => Math.round(document.querySelector('#js-sheet .js-inbox').getBoundingClientRect().width)), reviewWidth,
      `${f}: in the same column as Review and Published`);
    await s.back();
    t.eq(await stepNow(s), 'published', `${f}: and Back returns to Published`);

    // A second role, from the header's "Post a role": the organization is known and its location comes along.
    await s.press(postPill(s), { wait: 300 });
    t.eq([await stepNow(s), await s.text('#js-role-for .js-lead'), await s.text('#js-role-change-org')], ['role', `For ${employer}`, 'Change'], `${f}: with one organization, a new role opens at The role and names it`);
    t.eq([await s.text('#js-fill-open'), await s.exists('#js-prev')], [FILL_SAYS, false], `${f}: which is the first step, with the link button and no Back`);
    t.eq(await s.value('#js-f-location'), '25 W Market St, Leesburg, VA 20176', `${f}: the location of its newest role is filled in`);
    await s.press('#js-role-change-org', { wait: 300 });
    t.eq(await stepNow(s), 'organization', `${f}: "Change" opens Organization`);
    t.eq(await s.page.evaluate(() => document.querySelector('.js-radio[aria-checked="true"]')?.innerText), employer, `${f}: the organization is chosen already`);
    t.eq(await s.text('.js-orgcard__meta'), 'Church, Southern Baptist, suite.example.org', `${f}: its details are one line, with commas, the website as Review shows it`);
    t.eq(await s.text('#js-org-details'), 'Edit details', `${f}: and "Edit details"`);
    await s.press('#js-org-details', { wait: 200 });
    t.eq([await s.text('#js-f-employer-static'), await s.value('#js-f-kind'), await s.value('#js-f-tradition'), await s.value('#js-f-website')],
      [employer, 'Church', 'Southern Baptist', 'https://suite.example.org'], `${f}: which opens them, filled in, the name fixed`);
    await s.key('Escape');
    await s.save('post-organization-known');
    await next(s);
    t.eq(await stepNow(s), 'role', `${f}: and Next comes back to The role`);
    await s.type('#js-f-title', 'Sexton');
    await s.key('Tab');
    t.eq(await s.text('#js-kind-said'), 'Listed under Operations.', `${f}: "Sexton" is listed under Operations`);
    await s.press('#js-kind-change', { wait: 250 });
    t.eq(await s.page.evaluate(() => document.querySelectorAll('#js-f-roleType-list [role="option"]').length), 15, `${f}: "Change" opens the whole list, the guess among the rest`);
    await s.type('#js-f-roleType', 'oper');
    await s.key('Enter', 250);
    await s.press('#js-hours-fullTime', { wait: 200 });
    await next(s);
    await s.type('#js-pay-min', '52,000');
    await s.type('#js-pay-max', '60000');
    await s.press('#js-f-housing');
    await next(s);
    await s.type('#js-f-summary', 'Keep the building open, warm and in repair.');
    if (!s.phone) {
      // A step already visited is a link; a required answer removed shows on Review as still needed.
      await s.press('#js-goto-role', { wait: 300 });
      await s.type('#js-f-title', '');
      await s.press('#js-goto-description', { wait: 300 });
      await s.press('#js-next', { wait: 300 });
      t.eq(await s.texts('#js-needs .js-textbtn'), ['Role title'], `${f}: Review lists what is still needed, by the field's label`);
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
    const second = published[published.length - 1].body;
    t.eq([second.pay, second.housing, second.employment, second.place.addressLine],
      [{ min: 52000, max: 60000, period: 'year', text: null }, true, 'fullTime', '25 W Market St'],
      `${f}: pay is sent whole, housing ticked, at the address that came along`);

    // Roles you posted: on desktop from the list beside Published, on a phone from the account menu. Editing opens at Review.
    const sextonId = (await api('GET', '/me/jobs', { token: (await person(owner.email, owner.name)).token })).body.items[0].id;
    if (s.phone) await s.accountMenu('posted');
    else {
      t.eq(await leftRows(s), [{ title: 'Sexton', current: true }, { title: 'Director of Children’s Ministry (Suite)', current: false }],
        `${f}: after a second role the list beside Published has both, the newest marked`);
      await s.press('#js-listwrap .js-row.is-current', { wait: 400 });
      const at = await s.probe();
      t.eq([at.screen, at.address.split('?')[0]], ['posted', `/posted/${sextonId}`], `${f}: pressing a row opens that role under "Roles you posted"`);
      await s.back();
      t.eq(await stepNow(s), 'published', `${f}: and Back returns to Published`);
      await s.press('#js-listwrap .js-row.is-current', { wait: 400 });
    }
    await s.until('#js-listwrap .js-row', 'the roles posted');
    t.eq(await s.texts('#js-listwrap .js-row .js-row__title'), ['Sexton', 'Director of Children’s Ministry (Suite)'], `${f}: both roles are listed, newest first`);
    t.ok(!await s.exists('#js-listwrap #js-post-another'), `${f}: the list has no "Post another role" of its own`);
    if (s.phone) await s.press('#js-posted-role-0', { wait: 300 });
    const sexton = (await api('GET', '/me/jobs', { token: (await person(owner.email, owner.name)).token })).body.items[0];
    await s.press('#js-posted-edit', { wait: 400 });
    let p = await s.probe();
    t.eq([p.screen, p.step, p.address.split('&')[0], await s.text('#js-next')], ['post', 'review', `/post?edit=${sexton.id}`, 'Save changes'], `${f}: editing opens at Review, with "Save changes"`);
    t.ok(!await s.exists('#js-fill-open'), `${f}: an edit has no link button`);
    t.ok(!await s.exists('#js-review-mail'), `${f}: and its Review does not say where applications go`);
    await s.press('#js-review-pay', { wait: 300 });
    t.eq([await stepNow(s), await s.value('#js-pay-min'), await s.value('#js-pay-max')], ['pay', '52,000', '60,000'], `${f}: an Edit link opens its step with the figures to change, as figures are written`);
    await s.type('#js-pay-max', '26');
    await s.page.evaluate(() => document.activeElement?.blur());
    await s.press('#js-prev', { wait: 300 });
    t.eq([await stepNow(s), await s.texts('#js-needs .js-textbtn')], ['review', ['The highest pay can’t be less than the lowest.']],
      `${f}: "Back to review" with pay out of order says what is wrong with it`);
    await s.press('#js-need-pay', { wait: 300 });
    t.eq([await stepNow(s), await s.focused(), await s.text('#js-err-pay')], ['pay', '#js-pay-max', 'The highest pay can’t be less than the lowest.'],
      `${f}: its item opens Pay and dates at the highest figure, the sentence beside it`);
    await s.type('#js-pay-max', '60000');
    t.eq([await s.text('#js-next'), await s.text('#js-prev')], ['Save changes', 'Back to review'], `${f}: an edited step saves from where it is`);
    await s.type('#js-pay-min', '$55k');
    s.rules.push({ match: (url, req) => req.method() === 'PATCH', once: true, answer: FAILED(500) });
    await next(s, 400);
    t.eq(await barSays(s), { said: 'Couldn’t save your changes. Try again.', inBar: true, onScreen: true, focused: true },
      `${f}: a failed save says "Couldn’t save your changes. Try again." inside the bar, above Save changes, on screen, holding the keyboard (audit U1)`);
    await s.save('post-save-failed');
    let patched = null;
    s.page.on('request', (req) => { if (req.method() === 'PATCH') patched = JSON.parse(req.postData()); });
    await next(s, 400);
    await s.until('#js-posted-said', 'the edit to be saved');
    p = await s.probe();
    t.eq([p.screen, await s.text('#js-posted-said')], ['posted', 'Your changes are saved.'], `${f}: saving returns to the role`);
    t.eq(patched, { pay: { min: 55000, max: 60000, period: 'year', text: null } }, `${f}: the edit sends pay whole, and nothing the person did not change`);
    const seen = (await api('GET', `/jobs/${sexton.slug}`)).body;
    t.eq([seen.slug, seen.pay.min, seen.employer.name], [sexton.slug, 55000, employer], `${f}: the role keeps its address and its employer, and seekers see the change`);
  } finally {
    await s.close();
  }
}

/* The link button on the first step: a page read fills the steps; answers given are not replaced without a question. */
async function fromLink(t, frame) {
  const f = frame;
  const owner = { email: `${unique('imp')}@example.org`, name: 'Suite Employer' };
  const employer = `Suite ${unique('m')} Missions`;
  const s = await open(frame, '/post', t);
  let reads = 0;
  s.page.on('request', (req) => { if (/\/api\/v1\/jobs\/import$/.test(req.url())) reads += 1; });
  try {
    await s.signIn(owner.email, owner.name);
    await s.until('#js-fill-open', 'the first step');
    await s.press('#js-fill-open', { wait: 200 });
    await s.press('#js-import', { wait: 200 });
    t.eq([await s.text('#js-url-error'), await s.focused()], ['Paste a link first.', '#js-url'], `${f}: an empty box is answered beside it`);
    await s.type('#js-url', 'not a link');
    await s.press('#js-import', { wait: 200 });
    t.eq([await stepNow(s), await s.text('#js-url-error')], ['organization', 'That isn’t a web address. Copy the link from the role’s page.'], `${f}: text that is no address is refused beside the box`);
    let asked = null;
    s.rules.push(importing(json(imported(employer)), (req) => { asked = JSON.parse(req.postData()); }));
    await s.type('#js-url', 'listing.example.org/job/director');
    if (s.phone) await s.press('#js-import', { wait: 400 }); else await s.key('Enter', 400);
    await s.until(() => !!document.getElementById('js-post-said'), 'the page to be read');
    t.eq(asked?.url, 'https://listing.example.org/job/director', `${f}: a link without https:// is sent with it, with no question when nothing would be lost`);
    t.eq([await stepNow(s), await s.text('#js-post-said')], ['organization', 'Filled in from listing.example.org. Undo'], `${f}: a read link fills the steps and says where from, with Undo beside it`);
    t.eq([await s.exists('#js-url'), await s.exists('#js-fill-open')], [false, false], `${f}: and the box closes, the link no longer offered once the form is filled from one (design §17.17)`);
    t.eq([await s.value('#js-f-employer'), await s.value('#js-f-website')], [employer, 'https://www.example.org/'], `${f}: with the organization read from the page`);
    await s.save('post-import-organization');
    await s.reload();
    await restored(s);
    t.eq([await stepNow(s), await s.exists('#js-fill-open')], ['organization', false], `${f}: nor after a reload`);

    // A new role with an answer given: the link asks first.
    // The tab writes its draft as it is left, so it is dropped after that.
    await s.page.evaluate((draftKey) => window.addEventListener('pagehide', () => Object.keys(window.localStorage).filter((k) => k.startsWith(draftKey)).forEach((k) => window.localStorage.removeItem(k))), DRAFT_KEY);
    await s.reload();
    await restored(s);
    await s.until('#js-fill-open', 'a blank first step again');
    await s.type('#js-f-employer', 'Suite Typed Before');
    await s.press('#js-f-kind', { wait: 200 });
    await s.press('#js-f-kind-opt-0', { wait: 250 });
    s.rules.push(importing(json(imported(employer, { title: 'Children’s Pastor', roleType: 'children', closingDate: daysOn(40), missing: ['organization.kind', 'pay'] }))));
    await toTop(s);
    await s.press('#js-fill-open', { wait: 200 });
    await s.type('#js-url', 'https://listing.example.org/job/director-2');
    const before = reads;
    await s.press('#js-import', { wait: 300 });
    t.eq([await s.text('#js-fill-ask-say'), await s.text('#js-fill-replace'), await s.text('#js-fill-keep'), reads - before],
      ['Replace what you’ve entered with this link?', 'Replace', 'Cancel', 0], `${f}: with answers that would be lost, it asks before reading`);
    t.eq(await s.focused(), '#js-fill-replace', `${f}: with the keyboard on "Replace"`);
    await s.save('post-link-replace');
    await s.press('#js-fill-keep', { wait: 200 });
    t.eq([await s.value('#js-f-employer'), await s.value('#js-f-kind'), reads - before], ['Suite Typed Before', 'Church', 0],
      `${f}: "Cancel" keeps every answer and reads nothing`);
    await s.press('#js-import', { wait: 200 });
    await s.press('#js-fill-replace', { wait: 400 });
    await s.until(() => /^Filled in from listing\.example\.org\.\s+Undo$/.test(document.getElementById('js-post-said')?.innerText ?? ''), 'the second page');
    t.eq([reads - before, await s.value('#js-f-employer'), await s.value('#js-f-kind'), await s.exists('#js-fill-open')],
      [1, employer, '', false], `${f}: "Replace" reads the link and replaces the answers, and the link is no longer offered`);
    await s.press('#js-f-kind', { wait: 200 });
    await s.press('#js-f-kind-opt-0', { wait: 250 });
    await next(s);
    t.eq(await stepNow(s), 'review', `${f}: with nothing missing, Next on Organization goes on to Review`);
    t.eq(await s.text('.js-role--preview .js-role__who'), `${employer}, Leesburg, VA`, `${f}: the page's town and state are the role's location`);
    t.eq(await s.page.evaluate(() => [...document.querySelectorAll('.js-role--preview .js-role__subhead')].map((h) => h.innerText)), ['Responsibilities'],
      `${f}: a short line above a list is its heading`);
    await s.press('#js-review-role', { wait: 300 });
    t.eq([await s.text('#js-kind-said'), await s.page.evaluate(() => document.querySelector('[aria-checked="true"][data-act="post-hours"]')?.id)],
      ['Listed under Children.', 'js-hours-partTime'], `${f}: an imported kind the title settles is one line, and the imported employment is chosen`);
    t.eq([await s.value('#js-f-location'), (await held(s)).draft.location?.town, await s.exists('#js-f-sof')], ['Leesburg, VA', 'Leesburg', false],
      `${f}: Location holds the page's "Town, ST" as its answer, and no tick asks about a statement`);
    await s.save('post-import-review');
    await next(s);
    await s.press('#js-review-pay', { wait: 300 });
    t.eq(await stepNow(s), 'pay', `${f}: "Edit the pay and dates" on Review opens Pay and dates`);
    t.eq([(await closesShown(s)).options, (await closesShown(s)).box?.value], [ON_A_DATE, daysOn(40)], `${f}: an imported closing date arrives on "On a date", filled in`);
  } finally {
    await s.close();
  }
}

/* The searchable lists (design §16.6, §17.6). */
async function combos(t, frame) {
  const f = frame;
  const s = await open(frame, '/', t);
  try {
    await s.press(postPill(s), { wait: 300 });
    await s.signIn(`${unique('combo')}@example.org`, 'Suite Employer');
    await s.until(() => window.__probe().step === 'organization', 'the first step');
    await s.type('#js-f-employer', 'Suite Fellowship');
    await s.back();
    t.eq((await s.probe()).screen, 'browse', `${f}: Back from the first step leaves posting`);
    await s.press(postPill(s), { wait: 300 });
    t.eq([await stepNow(s), await s.value('#js-f-employer')], ['organization', 'Suite Fellowship'], `${f}: and "Post a role" comes back to the role as it was`);
    const marks = await chevrons(s, ['js-f-kind', 'js-f-tradition']);
    t.ok(!/^none/.test(marks[0]) && marks[0] === marks[1] && /linear-gradient/.test(marks[0]), `${f}: kind of organization and tradition carry the select's chevron before they open`, marks);
    t.ok(await s.page.evaluate(() => {
      const box = document.getElementById('js-f-kind');
      return parseFloat(getComputedStyle(box).paddingRight) >= 36;
    }), `${f}: and no typed text runs under it`);
    await s.press('#js-f-kind', { wait: 200 });
    t.eq(await s.page.evaluate(() => document.getElementById('js-f-kind').getAttribute('aria-expanded')), 'true', `${f}: focus opens the list`);
    t.eq(await s.page.evaluate(() => document.querySelectorAll('#js-f-kind-list [role="option"]').length), 8, `${f}: the whole list`);
    if (s.phone) {
      const placed = await s.page.evaluate(() => {
        const list = document.getElementById('js-f-kind-list');
        const box = document.getElementById('js-f-kind').getBoundingClientRect();
        const label = document.querySelector('label[for="js-f-kind"]').getBoundingClientRect();
        const rows = [...list.querySelectorAll('[role="option"]')].slice(0, 3).map((row) => row.getBoundingClientRect());
        return {
          flow: getComputedStyle(list).position, under: Math.round(list.getBoundingClientRect().top - box.bottom), lowest: Math.round(rows[2].bottom),
          tall: Math.round(rows[0].height), labelTop: Math.round(label.top), labelBottom: Math.round(label.bottom),
        };
      });
      t.eq(placed.flow, 'static', `${f}: the list is in the page flow, never floating`);
      t.ok(placed.under >= 0 && placed.under <= 8, `${f}: directly under the box`, placed);
      t.ok(placed.lowest <= 844 * 0.6, `${f}: its first rows are in the top part of the screen, clear of a keyboard`, placed);
      t.ok(placed.tall >= 44, `${f}: rows are at least 44px tall`, placed);
      t.ok(placed.labelTop >= 0 && placed.labelBottom <= placed.lowest, `${f}: and its question's label stays on screen above it`, placed);
    }
    await s.page.keyboard.type('sch');
    await s.settle(120);
    t.eq(await s.texts('#js-f-kind-list [role="option"]'), ['Christian school, K–6', 'Christian school, 7–12', 'Christian school, K–12'], `${f}: typing keeps entries with a word that starts so`);
    await s.key('Escape');
    await s.type('#js-f-tradition', 'pres');
    t.eq(await s.texts('#js-f-tradition-list [role="option"]'), ['Presbyterian (PCA)', 'Presbyterian (PCUSA)', 'Evangelical Presbyterian (EPC)'],
      `${f}: entries that begin with what was typed come first, and nothing else is offered while something matches`);
    if (s.phone) {
      const placed = await s.page.evaluate(() => ({
        label: Math.round(document.querySelector('label[for="js-f-tradition"]').getBoundingClientRect().top),
        lowest: Math.round([...document.querySelectorAll('#js-f-tradition-list [role="option"]')].pop().getBoundingClientRect().bottom),
        height: window.innerHeight,
      }));
      t.ok(placed.label >= 0 && placed.lowest <= placed.height * 0.6, `${f}: the tradition list keeps its label on screen too, its rows clear of a keyboard`, placed);
    }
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
    const kind = (await held(s)).draft.kind;
    await s.type('#js-f-kind', 'chur');
    await s.key('Escape', 400);
    t.eq([await s.page.evaluate(() => document.getElementById('js-f-kind').getAttribute('aria-expanded')), await stepNow(s)], ['false', 'organization'], `${f}: Escape closes the list and nothing else`);
    t.eq([await s.value('#js-f-kind'), (await held(s)).draft.kind], ['Christian school, 7–12', kind], `${f}: and puts back the answer the box had, half-typed text dropped`);
    await s.type('#js-f-kind', 'Chruch');
    t.eq(await s.texts('#js-f-kind-list [role="option"]'), ['Church'], `${f}: a near spelling still finds its entry`);
    await s.type('#js-f-kind', 'Synagogue');
    t.eq([await s.text('#js-f-kind-list .js-combo__none'), (await s.texts('#js-f-kind-list [role="option"]')).length],
      ['Nothing matches “Synagogue”. Choose one of these.', 8], `${f}: with nothing like it, the whole list is shown`);
    await next(s);
    t.eq(await s.text('#js-err-kind'), 'Choose a kind of organization from the list.', `${f}: a closed list refuses text not on it`);
    t.eq(await s.value('#js-f-kind'), 'Synagogue', `${f}: and keeps what was typed`);
    await s.key('Escape');
    await s.type('#js-f-tradition', 'calvery');
    t.eq(await s.texts('#js-f-tradition-list [role="option"]'), ['Calvary Chapel'], `${f}: a misspelt tradition is offered its entry alone`);
    await s.key('Enter', 250);
    t.eq(await s.value('#js-f-tradition'), 'Calvary Chapel', `${f}: and Enter takes it`);
    await s.type('#js-f-tradition', 'bap');
    await s.key('Escape', 400);
    t.eq([await s.value('#js-f-tradition'), (await held(s)).draft.tradition], ['Calvary Chapel', 'Calvary Chapel'], `${f}: Escape in Tradition puts back its answer, never keeping "bap"`);
    await s.type('#js-f-tradition', 'Ãnglican');
    t.eq(await s.texts('#js-f-tradition-list [role="option"]'), ['Anglican (ACNA)'], `${f}: accents are ignored`);
    await s.type('#js-f-tradition', 'Anglican Mission in America');
    t.eq(await s.texts('#js-f-tradition-list [role="option"]'), ['Use “Anglican Mission in America”'], `${f}: "Use" is offered only when nothing matches`);
    await s.press('#js-f-tradition-opt-0', { wait: 250 });
    t.eq(await s.value('#js-f-tradition'), 'Anglican Mission in America', `${f}: and any tradition is kept as typed`);
    await s.save('post-combo');
  } finally {
    await s.close();
  }
}

/* Design §16.11 and §17.10: at 390x844 with the keyboard put away, Pay and dates fits one screen, Next included; The role may run past Next but nothing ends behind it. Presses counted from sign-in to Publish. */
async function measure(t) {
  const s = await open('phone', '/post', t);
  try {
    await s.signIn(`${unique('measure')}@example.org`, 'Suite Employer');
    await s.until(() => window.__probe().step === 'organization', 'the first step');
    let nexts = 0;
    let presses = 0;
    const press = s.press.bind(s);
    s.press = async (...args) => { presses += 1; return press(...args); };
    const type = s.type.bind(s);
    s.type = async (...args) => { const before = presses; await type(...args); presses = before; };
    const go = async () => { nexts += 1; await next(s); };
    await s.type('#js-f-employer', 'Suite Measure Church');
    t.eq(await s.value('#js-f-kind'), 'Church', 'phone: the kind of organization is read from the name, with no press (audit U17)');
    await go();
    const fits = () => s.page.evaluate(() => {
      const bar = document.getElementById('js-step-go').getBoundingClientRect();
      const fields = [...document.querySelectorAll('.js-step .js-input, .js-step .js-check, .js-step .js-seg, .js-step .js-kindline')].map((el) => el.getBoundingClientRect().bottom);
      return { scrolled: window.scrollY, lowest: Math.round(Math.max(...fields)), bar: Math.round(bar.top), next: Math.round(bar.bottom), height: window.innerHeight };
    });
    await s.page.evaluate(() => window.scrollTo(0, 0));
    let m = await fits();
    t.ok(m.next <= m.height, 'phone: The role\'s Next is on the screen', m);
    t.note(`The role: last field ends at ${m.lowest}px, Next bar from ${m.bar}px, screen ${m.height}px`);
    await s.type('#js-f-title', 'Organist');
    await s.press('#js-hours-partTime', { wait: 200 });
    await chooseLocation(s, 'Leesburg, VA');
    await s.page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    await s.settle(80);
    m = await fits();
    t.note(`The role, answered: last field ends at ${m.lowest}px, Next bar from ${m.bar}px`);
    await s.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await s.settle(80);
    m = await fits();
    t.ok(m.lowest <= m.bar, 'phone: scrolled to its end, nothing on The role is behind the Next bar', m);
    t.note(`The role, scrolled to its end by ${m.scrolled}px: last field ends at ${m.lowest}px, Next bar from ${m.bar}px`);
    await go();
    await s.page.evaluate(() => window.scrollTo(0, 0));
    m = await fits();
    t.ok(m.lowest <= m.bar && m.next <= m.height, 'phone: Pay and dates fits one screen, Next included', m);
    t.note(`Pay and dates: last field ends at ${m.lowest}px, Next bar from ${m.bar}px`);
    await go();
    await s.type('#js-f-summary', 'Play for Sunday worship.');
    await go();
    t.eq(await stepNow(s), 'review', 'phone: a blank role reaches Review');
    t.eq([await s.text('#js-review-org-name'), await s.text('#js-review-org-kind'), await s.text('#js-review-organization'),
      await s.page.evaluate(() => document.getElementById('js-review-organization').getAttribute('aria-label'))],
    ['Suite Measure Church', 'Church', 'Edit', 'Edit the organization'], 'phone: with no website or About, Review still ends with the organization and its Edit');
    t.ok(nexts <= 4, `phone: in ${nexts} Next presses from the first step, at most 4, then Publish`, nexts);
    await s.press('#js-next', { wait: 400 });
    await s.until(() => window.__probe().step === 'published', 'the role to be published');
    t.ok(presses <= 7, `phone: a first role takes ${presses} presses from sign-in to Published, at most 7: employment, the location's row, four Nexts and Publish`, presses);
    t.note(`A first role, from sign-in to Published: ${nexts} Next presses, ${presses} presses in all, not counting typing`);
  } finally {
    await s.close();
  }
}

/* A new role's draft put where the page keeps it, then the page loaded again on /post at `step`. The page keeps its own draft as it goes, so the seed is written after. */
async function seed(s, draft, step = 'organization') {
  await s.page.evaluate(([one, draftKey]) => {
    const owner = window.__probe().userId;
    window.addEventListener('pagehide', () => window.localStorage.setItem(draftKey + owner, JSON.stringify({ ...one, owner, savedAt: Date.now() })));
    window.history.replaceState(Object.assign({}, window.history.state, { post: one.step, posting: one.posting, made: null }), '');
  }, [{ posting: crypto.randomUUID(), mode: 'blank', step, url: '', draft, editId: null, attempt: null, seen: ['organization', 'role', 'pay', 'description', 'review'].slice(0, step === 'organization' ? 1 : 5) }, DRAFT_KEY]);
  await s.reload();
  await s.page.waitForFunction((want) => window.__probe().step === want, { timeout: 10000 }, step);
  await s.settle(200);
}

/* A town as the Location box holds it. */
const townHeld = (town, state) => ({ label: `${town}, ${state}`, addressLine: null, town, state, postcode: null, lat: null, lng: null });

/* A role with every required answer, for a new organization. */
const written = (employer, more = {}) => ({
  pick: '', employer, kind: 'church', title: 'Verger', roleType: 'other', employment: 'fullTime', location: townHeld('Leesburg', 'VA'), locationText: 'Leesburg, VA',
  summary: 'A role written by the suite.', ...more,
});

const JOBS = /\/api\/v1\/jobs$/;
const ONE_JOB = /\/api\/v1\/jobs\/[0-9a-f-]{36}$/;
const MY_JOBS = /\/api\/v1\/me\/jobs$/;
const REFRESH = /\/api\/v1\/auth\/refresh$/;

const refuse = (pattern, method, status) => ({ match: (url, req) => pattern.test(url) && req.method() === method, once: true, answer: FAILED(status) });
const signedOut = (s) => s.until(() => document.getElementById('js').dataset.account === 'out', 'the session to end');
const myRoles = async (owner) => (await api('GET', '/me/jobs', { token: (await person(owner.email, owner.name)).token })).body.items;
/* A day counted from today in New York, where the API judges closing dates, whatever this machine's zone. */
const nyDay = (at) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
const daysOn = (n) => {
  const [y, m, d] = nyDay(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
/* A native date box takes its date from a picker; the value it gives the page is what is set here. */
const setDate = (s, sel, value) => s.page.evaluate((one, iso) => {
  const box = document.querySelector(one);
  box.value = iso;
  box.dispatchEvent(new Event('input', { bubbles: true }));
}, sel, value);

/* The suite's one write to the database: a role cannot be made to expire through the API. */
const PG = pgContainer(API);
const expire = (id) => execFileSync('/usr/local/bin/docker', ['exec', PG, 'psql', '-U', 'steeple', '-d', 'steeple', '-Atc',
  `UPDATE jobs SET "ClosingDate" = (now() - interval '3 days')::date, "ExpiresAtUtc" = now() - interval '2 days' WHERE "Id" = '${id}'`], { encoding: 'utf8' });
const paste = async (s, sel, value) => {
  await s.press(sel, { wait: 60 });
  await s.page.evaluate((one, text) => {
    document.querySelector(one).select();
    document.execCommand('insertText', false, text);
  }, sel, value);
  await s.settle(200);
};
/* The reads the API counts against one account's 30 a minute. */
const countReads = (s) => {
  const seen = [];
  s.page.on('request', (req) => { if (req.method() === 'GET' && /\/api\/v1\/me\//.test(req.url())) seen.push(req.url().split('/api/v1')[1]); });
  return seen;
};

const GROUPS = {};

GROUPS.first = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const s = await open(frame, null, t);
    s.rules.push({
      match: (url) => url.endsWith('/api/v1/jobs'), once: true,
      answer: { status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], areas: [], totalCount: 0 }) },
    });
    try {
      await s.goto('/');
      await s.until('#js-find', 'the empty board');
      await s.press(frame === 'phone' ? '#js-top-post' : '#js-nav-post');
      await s.signIn(unique('first') + '@example.org', 'First Employer');
      await s.type('#js-f-employer', unique('Valley') + ' Church');
      await next(s);
      await s.type('#js-f-title', 'Worship Leader');
      await s.press('#js-hours-fullTime');
      await chooseLocation(s, 'Leesburg, VA');
      await next(s);
      await next(s);
      await s.type('#js-f-summary', 'Lead music for Sunday worship and rehearse with the choir on Wednesday nights.');
      await next(s);
      t.eq(await stepNow(s), 'review', frame + ': the first posting reaches Review with no pay');
      await next(s);
      await s.until(() => window.__probe().step === 'published', 'the first posting');
      await s.press('.js-wordmark', { wait: 600 });
      await s.until('#js-search', 'the searchable board after publication');
      t.ok(!await s.exists('.js-welcome'), frame + ': the welcome leaves when there is a listing');
      t.ok((await s.texts('#js-listwrap .js-row__title')).includes('Worship Leader'), frame + ': the role is on the board');
    } finally {
      await s.close();
    }
  }
};

GROUPS.desktop = (t) => journey(t, 'desktop');
GROUPS.phone = (t) => journey(t, 'phone');
GROUPS.narrow = (t) => journey(t, 'narrow');
GROUPS.import = async (t) => { for (const frame of ['desktop', 'phone']) await fromLink(t, frame); };
GROUPS.combo = async (t) => { for (const frame of ['desktop', 'phone', 'narrow']) await combos(t, frame); };
GROUPS.measure = measure;

/* Audit defect 5: nothing a person typed is discarded without a question (was probe `startWipes`). */
GROUPS.startWipes = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const employer = `Suite Kept ${unique('k')}`;
    const s = await open(frame, '/', t);
    s.expect(/status of 422/);
    let reads = 0;
    s.page.on('request', (req) => { if (/\/api\/v1\/jobs\/import$/.test(req.url())) reads += 1; });
    try {
      await s.press(postPill(s), { wait: 300 });
      await s.signIn(`${unique('kept')}@example.org`, 'Suite Employer');
      await s.until(() => window.__probe().step === 'organization', 'the first step');
      await seed(s, written(employer, { title: 'Typed title', summary: 'A long description typed with care.' }));
      await s.back();
      t.eq([(await s.probe()).screen, (await held(s))?.draft?.title], ['browse', 'Typed title'], `${f}: Back from the first step leaves posting and keeps the role`);
      await s.press(postPill(s), { wait: 300 });
      t.eq([await stepNow(s), await s.value('#js-f-employer'), (await held(s))?.draft?.summary], ['organization', employer, 'A long description typed with care.'],
        `${f}: "Post a role" opens it again as it was`);
      t.eq(await shown(s, GONE.start), [], `${f}: there is no Start and no "Start again" to throw it away`);

      await s.press('#js-fill-open', { wait: 200 });
      await s.type('#js-url', 'https://listing.example.org/unreadable');
      await s.press('#js-import', { wait: 200 });
      t.eq([await s.exists('#js-fill-replace'), reads], [true, 0], `${f}: a link asks before it would replace the role`);
      s.rules.push(importing(UNREADABLE));
      await s.press('#js-fill-replace', { wait: 600 });
      await s.until(() => !document.getElementById('js-url-error')?.hidden, 'the link to be refused');
      t.eq([await s.text('#js-url-error'), (await held(s))?.draft?.title, await s.value('#js-f-employer')],
        ['Couldn’t read that page. Fill in the form below instead.', 'Typed title', employer], `${f}: a link that cannot be read leaves what was typed, even after "Replace"`);
      await s.press('#js-import', { wait: 200 });
      await s.press('#js-fill-keep', { wait: 200 });
      t.eq([(await held(s))?.draft?.title, reads], ['Typed title', 1], `${f}: and "Cancel" on the question reads nothing and keeps it`);
    } finally {
      await s.close();
    }
  }
};

/* Puts the tab away and brings it back a minute and a second later, as far as the page can tell. */
const away = (s) => s.page.evaluate(() => {
  const state = (now) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => now });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => now === 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  state('hidden');
  const real = window.__realNow ?? Date.now.bind(Date);
  window.__realNow = real;
  window.__skew = (window.__skew ?? 0) + 61000;
  Date.now = () => real() + window.__skew;
  state('visible');
});

/* Audit defect 12 and design §17.6: the roles and the applications are read again on every visit and on a return to the tab (was probe `stale`). */
GROUPS.stale = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const owner = { email: `${unique('stale')}@example.org`, name: 'Suite Employer' };
    const who = await person(owner.email, owner.name);
    const employer = `Suite Priory ${unique('r')}`;
    await publish(who, roleBody(employer, 'Verger'));
    const role = await publish(who, roleBody(employer, 'Precentor'));
    const s = await open(frame, `/posted/${role.id}`, t);
    const reads = [];
    s.page.on('request', (req) => {
      if (req.method() === 'GET' && /\/api\/v1\/me\/(jobs|job-applications)/.test(req.url())) reads.push(new URL(req.url()).pathname.replace(/^.*\/api\/v1/, ''));
    });
    try {
      await s.signIn(owner.email, owner.name);
      await s.until('#js-posted-status', 'the role');
      t.eq(await s.text('#js-posted-status'), 'Live on Steeple. No applications yet.', `${f}: a role with no applications says so`);
      await s.page.evaluate(() => {
        window.__list = document.getElementById('js-posted-list');
        window.__loading = [];
        new MutationObserver(() => {
          const said = ['js-sheet', 'js-listwrap'].map((id) => document.getElementById(id)?.innerText ?? '').join(' ');
          if (/Loading/.test(said)) window.__loading.push(said.slice(0, 60));
        }).observe(document.getElementById('js'), { subtree: true, childList: true, characterData: true });
        const own = document.getElementById(document.getElementById('js-posted-see') ? 'js-posted-see' : 'js-posted-edit');
        own.focus();
      });
      const focusedBefore = await s.focused();

      await applyOverApi(await person(`${unique('ss')}@example.org`, 'First Seeker'), role.slug, pdfBytes(), 'cv.pdf');
      reads.length = 0;
      // The applications are held back past the roles, so the page is drawn while they are out: a swap to "Loading" would show then.
      s.rules.push(
        { match: (url, req) => /\/api\/v1\/me\/jobs$/.test(url) && req.method() === 'GET', delay: 200, once: false },
        { match: (url, req) => /\/api\/v1\/me\/jobs\/[^/]+\/applications$/.test(url) && req.method() === 'GET', delay: 900, once: false },
      );
      await away(s);
      await s.until(() => /1 application\./.test(document.getElementById('js-posted-status')?.innerText ?? ''), 'the count to be read again');
      t.eq([await s.text('#js-posted-status'), await s.page.evaluate(() => document.querySelectorAll('.js-arow').length)], ['Live on Steeple. 1 application.', 1],
        `${f}: back on the tab after a minute, the role counts the application it now lists`);
      t.eq(await s.page.evaluate(() => document.querySelector('#js-posted-role-0 .js-row__pay').innerText), 'Live, 1 application', `${f}: and so does its line in the list`);
      t.eq(await s.page.evaluate(() => window.__list === document.getElementById('js-posted-list')), true, `${f}: the list is the same node, written in place`);
      t.eq([await s.page.evaluate(() => window.__loading), await s.focused()], [[], focusedBefore], `${f}: nothing was swapped for "Loading", and the keyboard stayed where it was`);
      t.eq(reads.sort(), ['/me/jobs', `/me/jobs/${role.id}/applications`], `${f}: one read of each kind`);

      s.rules.splice(0, s.rules.length, quiet);

      // One failed read leaves what is shown.
      s.expect(/status of 500/);
      s.rules.push({ match: (url, req) => /\/api\/v1\/me\/jobs(\/[^/]+\/applications)?$/.test(url) && req.method() === 'GET', answer: FAILED(), once: false });
      reads.length = 0;
      await away(s);
      await s.settle(900);
      t.eq([await s.text('#js-posted-status'), await s.page.evaluate(() => document.querySelectorAll('.js-arow').length), await s.exists('#js-received-reload')],
        ['Live on Steeple. 1 application.', 1, false], `${f}: a read that fails leaves the list and the role as they were`);
      t.eq(reads.length, 2, `${f}: after trying once each`);
      s.rules.splice(0, s.rules.length, quiet);

      // A visit by the header reads again.
      await applyOverApi(await person(`${unique('ss')}@example.org`, 'Second Seeker'), role.slug, pdfBytes(), 'cv.pdf');
      await s.press('.js-wordmark', { wait: 300 });
      reads.length = 0;
      await s.accountMenu('posted');
      await s.until(() => /Live, 2 applications/.test(document.getElementById('js-listwrap')?.innerText ?? ''), 'the list to be read again');
      if (s.phone) {
        t.eq(reads, ['/me/jobs'], `${f}: arriving at the list reads the roles once`);
        reads.length = 0;
        await s.press('#js-posted-role-0', { wait: 300 });
      }
      await s.until(() => /2 applications, newest first\./.test(document.getElementById('js-posted-status')?.innerText ?? ''), 'the role to be read again');
      t.eq(await s.page.evaluate(() => document.querySelectorAll('.js-arow').length), 2, `${f}: going back to Roles you posted lists the new application`);
      t.eq(reads.sort(), s.phone ? [`/me/jobs/${role.id}/applications`] : ['/me/jobs', `/me/jobs/${role.id}/applications`],
        `${f}: with no read made twice`);
      await s.save('posted-read-again');
    } finally {
      await s.close();
    }
  }
};

/* A seeker applies; the employer follows the emailed link, signs in, and reads the application and its résumé. */
GROUPS.mail = async (t) => {
  for (const frame of ['desktop', 'phone', 'narrow']) {
    const f = frame;
    const files = fixtures();
    const owner = { email: `${unique('inbox')}@example.org`, name: 'Suite Employer' };
    const employer = `Suite Chapel ${unique('c')}`;
    const role = await publish(await person(owner.email, owner.name), roleBody(employer, 'Parish Secretary'));
    const early = await person(`${unique('early')}@example.org`, 'Earlier Applicant');
    const earlier = await applyOverApi(early, role.slug, docxBytes(), 'Earlier CV.docx');
    await sleep(1100);

    // The seeker applies on the page.
    const seeker = { email: `${unique('seeker')}@example.org`, name: 'Ruth Seeker' };
    const a = await open(frame, `/role/${role.slug}`, t);
    await a.press(a.phone ? '#js-apply-foot' : '#js-apply');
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
    const id = goto.split('/').pop();
    await s.until(`#js-app-name-${id}`, 'the application');
    p = await s.probe();
    t.eq([p.address.split('?')[0], await s.text('#js-app-back'), await s.texts('.js-app__name')], [goto, 'Parish Secretary', ['Ruth Seeker']],
      `${f}: signing in shows the application alone, at the same address, under the way back to its role`);
    t.eq([await s.text('.js-appstep__at'), await s.inView(`#js-app-name-${id}`)], ['1 of 2', true], `${f}: the newest of two, in view`);
    t.eq(await s.text('.js-app__address'), seeker.email, `${f}: with the applicant's address`);
    t.eq(await s.page.evaluate(() => document.querySelector('.js-app__note').innerText), 'I have kept a parish office for ten years.\nI can start in January.', `${f}: and the note, line breaks kept`);
    t.eq(await shown(s, GONE.posted), [], `${f}: no note about résumés, no "Post another role"`);
    t.eq(await s.focused(), `#js-app-name-${id}`, `${f}: the linked application takes the keyboard`);
    t.eq(await s.page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none', `${f}: put there by the page, it draws no ring`);
    await s.save('applications');

    // "Reply by email" opens an email to the applicant, read from its href and never pressed: a press would open a draft in a real mail app.
    t.eq(await s.page.evaluate((one) => {
      const address = document.querySelector(`#js-app-${one} .js-app__address`);
      return [address.tagName, address.closest('a') === null, address.innerText];
    }, id), ['SPAN', true, seeker.email], `${f}: the applicant's address is plain text`);
    t.eq(await s.page.evaluate((one) => [...document.querySelectorAll(`#js-app-${one} .js-app__act > *`)].map((el) => el.innerText.trim()), id),
      ['Open Suite Resume.pdf', 'Reply by email'], `${f}: the buttons under the note are "Open {file}" and "Reply by email"`);
    t.eq(await s.page.evaluate((one) => {
      const link = document.getElementById(`js-reply-${one}`);
      const pill = document.getElementById(`js-resume-${one}`);
      const look = (el) => { const st = getComputedStyle(el); return [st.height, st.borderRadius, st.borderTopWidth, st.fontSize, st.fontWeight, st.textDecorationLine]; };
      return [link.tagName, link.getAttribute('href'), link.hasAttribute('target'), JSON.stringify(look(link)) === JSON.stringify(look(pill))];
    }, id), ['A', `mailto:${seeker.email}?subject=${encodeURIComponent(`Your application for Parish Secretary at ${employer}`)}`, false, true],
    `${f}: "Reply by email" is a link that opens an email to them, its subject naming the role and the organization, drawn as the site's pill`);
    t.eq(await s.page.evaluate(() => [...document.querySelectorAll('a[href^="mailto:"]')].every((el) => el.classList.contains('js-app__reply'))), true,
      `${f}: and the replies are the only mail links on the screen`);
    const columnWidths = (selectors) => s.page.evaluate((list) => {
      const width = (el) => Math.round(el.getBoundingClientRect().width);
      return { widths: list.map((one) => width(document.querySelector(one))), column: Math.round(36 * parseFloat(getComputedStyle(document.documentElement).fontSize)) };
    }, selectors);
    if (!s.phone) {
      const widths = await columnWidths(['.js-app']);
      t.eq(widths.widths, [widths.column], `${f}: an application is Review's and Published's column wide`, widths);
    }
    await s.press('#js-app-back', { wait: 400 });
    await s.until('.js-arow', 'the role\'s applications');
    t.eq([await s.text('#js-sheet .js-h1'), (await appRows(s)).map((row) => row.name), await s.text('#js-posted-status')],
      ['Parish Secretary', ['Ruth Seeker', 'Earlier Applicant'], 'Live on Steeple. 2 applications, newest first.'],
      `${f}: the way back leads to the role's applications, newest first, which it counts`);
    if (!s.phone) {
      const widths = await columnWidths(['.js-apps', '.js-inbox']);
      t.eq(widths.widths, [widths.column, widths.column], `${f}: the list is as wide as the role's head above it`, widths);
    }
    const acts = await s.page.evaluate(() => {
      const box = (id) => document.getElementById(id).getBoundingClientRect();
      const shut = document.getElementById('js-posted-shut');
      return {
        order: [...document.querySelectorAll('.js-inbox__acts > *')].map((el) => el.id), quiet: shut.classList.contains('js-textbtn') && !shut.classList.contains('pill'),
        after: box('js-posted-shut').left >= box('js-posted-edit').right || box('js-posted-shut').top >= box('js-posted-edit').bottom,
      };
    });
    t.eq(acts, { order: ['js-posted-see', 'js-posted-edit', 'js-posted-shut'], quiet: true, after: true },
      `${f}: "Close the role" is a quiet text button after "See the role" and "Edit the role", not a third pill`);
    await s.press(`#js-arow-${id}`, { wait: 400 });
    await s.until(`#js-app-name-${id}`, 'the application again');
    t.eq(await s.text(`#js-copy-${id}`), 'Copy', `${f}: "Copy" sits beside the applicant's address`);
    await s.press(`#js-copy-${id}`);
    t.eq([await s.text(`#js-copy-${id}`), await s.page.evaluate(() => navigator.clipboard.readText())], ['Copied', seeker.email], `${f}: and copies it`);
    await sleep(2300);
    t.eq(await s.text(`#js-copy-${id}`), 'Copy', `${f}: "Copied" for two seconds`);

    // The résumé: fetched with the access token, shown from a blob address on the page, under the site's own bar; on a phone in a tab of its own.
    const resumes = [];
    s.page.on('request', (req) => { if (/\/resume$/.test(req.url())) resumes.push(req.headers().authorization ?? ''); });
    t.eq(await s.text(`#js-resume-${id}`), 'Open Suite Resume.pdf', `${f}: a PDF is offered to open, by its stored name`);
    const context = s.page.browserContext();
    const tabs = async () => (await context.pages()).filter((one) => one !== s.page);
    let kept;
    if (s.phone) {
      s.rules.push({ match: (url) => /\/resume$/.test(url), once: true, answer: FAILED(500) });
      s.expect(/status of 500/);
      await tapOpening(s, `#js-resume-${id}`, 600);
      await s.until(`#js-app-${id} .js-app__problem`, 'the failure');
      t.eq([await s.text(`#js-app-${id} .js-app__problem`), (await tabs()).length, await s.exists('#js-viewer')],
        ['Couldn’t open that file. Try again in a moment.', 0, false], `${f}: a file that cannot be fetched closes the tab it opened and says so under the button`);
      const opened = context.waitForTarget((one) => one.opener() === s.page.target() && /^blob:/.test(one.url()), { timeout: 10000 });
      await tapOpening(s, `#js-resume-${id}`);
      const target = await opened.catch(() => null);
      kept = target?.url() ?? '';
      const bytes = kept ? await s.page.evaluate(async (one) => {
        const got = new Uint8Array(await (await fetch(one)).arrayBuffer());
        return [String.fromCharCode(...got.slice(0, 5)), got.length];
      }, kept) : null;
      t.eq([!!target, kept.slice(0, 5), bytes, await s.exists('#js-viewer'), await s.exists(`#js-app-${id} .js-app__problem`)],
        [true, 'blob:', ['%PDF-', pdfBytes().length], false, false],
        `${f}: on a phone the PDF opens in a new tab, in the browser's own viewer, from a blob address byte for byte, and not in the page`);
      t.ok(resumes.length === 2 && resumes.every((one) => /^Bearer \S+/.test(one)), `${f}: each attempt fetched it with the access token`, resumes.length);
      t.eq(await s.page.evaluate(() => window.__probe().screen), 'posted', `${f}: and the list stays where it was`);
      for (const tab of await tabs()) await tab.close();
      await tapOpening(s, `#js-resume-${id}`);
      const again = await tabs();
      t.eq([again.length, again[0]?.url(), resumes.length], [1, kept, 2], `${f}: pressed again, it opens the file already fetched`);
      for (const tab of again) await tab.close();
      await s.page.bringToFront();
    } else {
      await s.press(`#js-resume-${id}`, { wait: 300 });
      await s.until('#js-viewer-frame', 'the résumé');
      const framed = await s.page.evaluate(async () => {
        const frameEl = document.getElementById('js-viewer-frame');
        const address = frameEl.getAttribute('src');
        const bytes = new Uint8Array(await (await fetch(address.replace(/#.*$/, ''))).arrayBuffer());
        return { src: address.slice(0, 5), hash: address.slice(address.indexOf('#')), tag: frameEl.tagName, head: String.fromCharCode(...bytes.slice(0, 5)), size: bytes.length };
      });
      t.eq(framed, { src: 'blob:', hash: '#toolbar=0', tag: 'IFRAME', head: '%PDF-', size: pdfBytes().length },
        `${f}: the PDF is in a frame from a blob address, byte for byte, with the browser's toolbar asked away`);
      t.eq((await tabs()).length, 0, `${f}: on desktop no tab is opened for it`);
      t.eq([await s.text('.js-viewer__name'), await s.text('#js-viewer-save'), await s.text('#js-viewer-close')], ['Suite Resume.pdf', 'Download', 'Close'],
        `${f}: under the site's bar: the file's name, "Download" and "Close"`);
      t.ok(!/#/.test(await s.page.evaluate(() => document.getElementById('js-viewer-save').getAttribute('href'))), `${f}: "Download" takes the file itself`);
      t.ok(resumes.length === 1 && /^Bearer \S+/.test(resumes[0]), `${f}: it was fetched once, with the access token`);
      t.eq(await s.focused(), '#js-viewer-close', `${f}: the keyboard is on "Close"`);
      await s.settle(1500);
      await s.save('resume');
      kept = await s.page.evaluate(() => document.getElementById('js-viewer-frame').getAttribute('src').replace(/#.*$/, ''));
      await s.key('Escape');
      t.ok(!await s.exists('#js-viewer'), `${f}: Escape closes the résumé`);
      t.eq(await s.focused(), `#js-resume-${id}`, `${f}: and the keyboard returns to the control that opened it`);
    }

    const word = earlier.id;
    await s.press('#js-app-next', { wait: 400 });
    await s.until(`#js-app-name-${word}`, 'the earlier application');
    t.eq(await s.text(`#js-resume-${word}`), 'Download Earlier CV.docx', `${f}: a Word file is offered as a download`);
    await s.press(`#js-resume-${word}`, { wait: 300 });
    await s.until(`a#js-resume-${word}`, 'the Word file');
    t.eq(await s.page.evaluate((sel) => {
      const el = document.querySelector(sel);
      return [el.getAttribute('download'), el.href.slice(0, 5), el.hasAttribute('target')];
    }, `#js-resume-${word}`), ['Earlier CV.docx', 'blob:', false], `${f}: the link downloads a blob address under the stored file name`);
    t.eq((await tabs()).length, 0, `${f}: and opens no tab`);

    // Leaving lets the files go.
    await s.press('.js-wordmark', { wait: 300 });
    s.expect(/ERR_FILE_NOT_FOUND \(blob:/);
    t.eq(await s.page.evaluate((url) => fetch(url).then(() => 'still there', () => 'gone'), kept), 'gone', `${f}: leaving the role revokes the blob address`);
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
  const later = new Date(Date.now() + 40 * 86400000);
  const iso = `${later.getFullYear()}-${String(later.getMonth() + 1).padStart(2, '0')}-${String(later.getDate()).padStart(2, '0')}`;

  for (const frame of ['desktop', 'phone', 'narrow']) {
    const f = frame;
    const s = await open(frame, null, t);
    s.rules.push({ match: (url, req) => /\/api\/v1\/me\/jobs$/.test(url) && req.method() === 'GET', answer: json(doctored) });
    await s.goto(`/posted/${taken.id}`);
    await s.signIn(owner.email, owner.name);
    await s.until('#js-posted-status', 'the role');
    t.match(await s.text('#js-posted-status'), /^Taken down by Steeple\. It is off the board and can’t be reopened\./, `${f}: a role Steeple took down says so`);
    t.ok(!await s.exists('#js-posted-reopen') && !await s.exists('#js-posted-shut'), `${f}: and offers neither close nor reopen`);
    await s.save('posted-taken-down');
    if (s.phone) await s.press('#js-back', { wait: 300 });
    t.eq((await s.texts('#js-listwrap .js-row .js-row__pay')).sort(), ['Expired. No applications.', 'Taken down by Steeple. No applications.'], `${f}: the list gives each role its status`);

    await s.press(`#js-listwrap .js-row[data-id="${expired.id}"]`, { wait: 300 });
    t.match(await s.text('#js-posted-status'), /^Expired on November 1, 2026\. It’s off the board\./, `${f}: an expired role says when it came off the board`);
    await s.press('#js-posted-reopen');
    t.eq(await s.text('#js-q-reopen .js-q__ask'), 'Choose a new closing date', `${f}: reopening an expired role asks for a new closing date`);
    t.eq([await s.focused(), await s.page.evaluate(() => document.getElementById('js-reopen-date').type)], ['#js-reopen-date', 'date'],
      `${f}: in the same native date box as Pay and dates, with the keyboard in it`);
    t.ok(!/MM\/DD\/YYYY|month, day, year/.test(await s.text('#js-q-reopen')), `${f}: with no date format to explain`);
    await s.press('#js-reopen-go');
    t.eq(await s.text('#js-q-reopen .js-q__error'), 'Choose a date.', `${f}: no date is refused in words`);
    await s.page.keyboard.type('12', { delay: 30 });
    await s.press('#js-reopen-go');
    t.eq(await s.text('#js-q-reopen .js-q__error'), 'Enter a valid date.', `${f}: half a date is refused as on the posting form`);
    t.eq([await s.text('#js-reopen-go'), await s.text('#js-reopen-cancel')], ['Reopen', 'Cancel'], `${f}: the buttons are "Reopen", "No closing date" and "Cancel"`);
    await s.save('posted-reopen');
    let sent = null;
    s.page.on('request', (req) => { if (/\/reopen$/.test(req.url())) sent = JSON.parse(req.postData()); });
    if (frame !== 'phone') {
      // A native date box takes its date from a picker; the value it gives the page is what is set here.
      await s.page.evaluate((value) => {
        const box = document.getElementById('js-reopen-date');
        box.value = value;
        box.dispatchEvent(new Event('input', { bubbles: true }));
      }, iso);
      await s.page.focus('#js-reopen-date');
      await s.key('Enter', 300);
      await s.until('#js-posted-shut', 'the role to reopen');
      t.eq(sent, { closingDate: iso, noClosingDate: false }, `${f}: the new date is what reopening sends`);
    } else {
      await s.press('#js-reopen-none', { wait: 300 });
      await s.until('#js-posted-shut', 'the role to reopen');
      t.eq(sent, { closingDate: null, noClosingDate: true }, `${f}: "No closing date" is what reopening sends`);
    }
    t.eq([(await s.text('#js-posted-status')).slice(0, 16), await s.exists('#js-posted-said'), await s.focused()], ['Live on Steeple.', false, '#js-posted-status'],
      `${f}: the role says once that it is live, in the status line, which takes the keyboard (audit U19)`);
    t.ok(!await s.exists('#js-q-reopen'), `${f}: the question goes once it is answered`);
    await s.close();
  }

  // An account with no roles: the list says what will appear, with no second pane repeating it.
  const s = await open('desktop', '/posted', t);
  try {
    await s.signIn(`${unique('none')}@example.org`, 'Suite Employer');
    await s.until('#js-post-first', 'the empty list');
    t.eq(await s.text('#js-listwrap .js-prose'), 'Roles you post appear here with their applications.', 'desktop: no roles: one sentence and "Post a role"');
    t.eq(await s.page.evaluate(() => document.getElementById('js').getAttribute('data-sheet')), '0', 'desktop: and no right pane repeating it');
    await s.save('posted-none');
  } finally {
    await s.close();
  }
};

/* Audit defect 2: a session that ends without the person choosing it keeps the role being written, for that person alone; "Sign out" asks first (was probe `expiry`). */
GROUPS.expiry = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const owner = { email: `${unique('vigil')}@example.org`, name: 'Suite Employer' };
    const other = { email: `${unique('other')}@example.org`, name: 'Suite Other' };
    const employer = `Suite Vigil ${unique('v')}`;
    const s = await open(frame, '/post', t);
    s.expect(/401/);
    const lose = () => s.rules.push(refuse(JOBS, 'POST', 401), refuse(REFRESH, 'POST', 401));
    try {
      await s.signIn(owner.email, owner.name);
      await s.until(() => window.__probe().step === 'organization', 'the first step');
      await seed(s, written(employer, { title: 'Token refused once' }), 'review');
      const reads = countReads(s);
      s.rules.push(refuse(JOBS, 'POST', 401));
      await s.press('#js-next', { wait: 400 });
      await s.until(() => window.__probe().step === 'published', 'the role to be published');
      t.eq(await stepNow(s), 'published', `${f}: a token refused once is renewed and the role is published`);
      await s.settle(600);
      t.eq(reads, ['/me/jobs'], `${f}: publishing costs one read of the account`);

      // The session cannot be renewed: the role stays in the tab, and nobody signed out is shown it.
      await seed(s, written(employer, { pick: employer, title: 'Typed for twenty minutes', summary: 'Twenty minutes of careful writing.' }), 'review');
      lose();
      await s.press('#js-next', { wait: 400 });
      await signedOut(s);
      t.eq([(await held(s))?.draft?.title, await stepNow(s), await s.exists('#js-devsign-email')], ['Typed for twenty minutes', 'signin', true],
        `${f}: a session that cannot be renewed leaves the role in the tab and asks for sign-in`);
      t.ok(!/Typed for twenty minutes|careful writing/.test(await s.text('#js')), `${f}: with none of it on the screen while signed out`);
      await s.save('post-session-lost');
      await s.signIn(owner.email, owner.name);
      await s.until(() => window.__probe().step === 'review', 'Review again');
      t.eq([await stepNow(s), await s.text('.js-role--preview .js-role__title'), (await held(s))?.draft?.summary],
        ['review', 'Typed for twenty minutes', 'Twenty minutes of careful writing.'], `${f}: signing in again returns to the step, with every answer`);
      t.eq(await storedNow(s, 'Suite Employer'), [['steeple-jobs-draft-3:{id}', 'steeple-jobs-signed-in'], [], null],
      `${f}: the stamp on the draft is an id: no name, address or token is in the browser's storage`);

      // "Sign out" with a role half written asks first, in the menu.
      await s.accountMenu('signout');
      t.eq([await s.text('#js-acct-ask'), await s.texts('#js-acct-menu .js-acct__item'), await s.focused()],
        ['You have a role you haven’t published. Sign out and discard it?', ['Sign out', 'Cancel'], '#js-acct-signout-no'],
        `${f}: "Sign out" with a role half written asks first, in the menu, with the keyboard on "Cancel"`);
      t.eq([await s.page.evaluate(() => document.getElementById('js').dataset.account), (await held(s))?.draft?.title], ['in', 'Typed for twenty minutes'],
        `${f}: and nothing has been signed out or discarded yet`);
      await s.save('post-sign-out-ask');
      await s.press('#js-acct-signout-no', { wait: 200 });
      t.eq([await s.exists('#js-acct-ask'), await s.focused(), (await held(s))?.draft?.title, await stepNow(s)], [false, '#js-acct-signout', 'Typed for twenty minutes', 'review'],
        `${f}: "Cancel" goes back to the menu and keeps the role`);
      await s.key('Escape');

      // Somebody else signing in is never shown it.
      lose();
      await s.press('#js-next', { wait: 400 });
      await signedOut(s);
      await s.signIn(other.email, other.name);
      await s.until(() => window.__probe().step === 'organization', 'the other person’s first step');
      t.eq([await s.value('#js-f-employer'), (await held(s))?.draft?.title, /Typed for twenty minutes/.test(await s.text('#js')),
        await s.page.evaluate(() => Object.keys(window.localStorage).filter((k) => /Typed for twenty minutes/.test(window.localStorage.getItem(k))).length)],
      ['', '', false, 1], `${f}: a different person signing in starts a blank role, and the first person's waits under their own id, unseen (E2)`);
      await s.accountMenu('signout');
      await signedOut(s);
      t.ok(!await s.exists('#js-acct-ask'), `${f}: with nothing written, "Sign out" signs out without a question`);

      // The first person finds their role again; chosen, signing out discards it.
      await s.signIn(owner.email, owner.name);
      await s.until(() => window.__probe().step === 'review', 'the owner’s kept role');
      t.eq(await s.text('.js-role--preview .js-role__title'), 'Typed for twenty minutes', `${f}: signing in again, the first person finds their role at Review`);
      await s.accountMenu('signout');
      await s.press('#js-acct-signout-yes', { wait: 300 });
      await signedOut(s);
      t.eq(await s.page.evaluate(() => Object.keys(window.localStorage).filter((k) => /Typed for twenty minutes/.test(window.localStorage.getItem(k))).length), 0,
        `${f}: "Sign out" chosen discards it from the browser`);
      await s.signIn(owner.email, owner.name);
      await s.until(() => window.__probe().step === 'role', 'the owner’s new role');
      await s.type('#js-f-title', 'Half written');
      await s.accountMenu('signout');
      t.eq(await s.text('#js-acct-ask'), 'You have a role you haven’t published. Sign out and discard it?', `${f}: a title typed is enough for the question`);
      await s.press('#js-acct-signout-yes', { wait: 300 });
      await signedOut(s);
      t.eq([await held(s), await editsKept(s)], [null, []], `${f}: "Sign out" then signs out and discards the role`);
    } finally {
      await s.close();
    }
  }
};

/* Audit defect 3: a reload while editing keeps the unsaved changes, however late the session comes back (was probes `reloadEdit`, `reloadEditRate`). */
GROUPS.reloadEdit = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const owner = { email: `${unique('reload')}@example.org`, name: 'Suite Employer' };
    const role = await publish(await person(owner.email, owner.name), roleBody(`Suite Reload ${unique('r')}`, 'Before the reload'));
    const s = await open(frame, `/post?edit=${role.id}`, t);
    s.expect(/401/);
    const toReview = async () => {
      await s.page.evaluate(() => document.activeElement?.blur());
      await s.press('#js-prev', { wait: 300 });
    };
    try {
      await s.signIn(owner.email, owner.name);
      await s.until('#js-next', 'Review');
      for (const late of [0, 0, 1200]) {
        const typed = `Typed before the reload, ${late} ms late`;
        await s.press('#js-review-role', { wait: 300 });
        await s.type('#js-f-title', typed);
        if (late) s.rules.push({ match: (url, req) => REFRESH.test(url) && req.method() === 'POST', delay: late, once: true });
        await s.reload();
        await s.until('#js-f-title', 'the step after the reload');
        t.eq([await stepNow(s), await s.value('#js-f-title'), (await held(s, role.id))?.draft?.title], ['role', typed, typed],
          `${f}: a reload while editing keeps the step and the unsaved title, the session back ${late} ms late`);
        await toReview();
        t.eq(await s.text('.js-role--preview .js-role__title'), typed, `${f}: and Review shows it`);
      }

      // The session ends while changes are unsaved: they wait at the edit's own address.
      await s.press('#js-review-description', { wait: 300 });
      await s.type('#js-f-summary', 'Unsaved when the session ended.');
      s.rules.push(refuse(ONE_JOB, 'PATCH', 401), refuse(REFRESH, 'POST', 401));
      await next(s, 400);
      await signedOut(s);
      let p = await s.probe();
      t.eq([p.screen, p.step, p.address.split('&')[0], (await held(s, role.id))?.draft?.summary],
        ['post', 'signin', `/post?edit=${role.id}`, 'Unsaved when the session ended.'], `${f}: an edit whose session ends keeps its changes and asks for sign-in at its own address`);
      t.ok(!/Unsaved when the session ended/.test(await s.text('#js')), `${f}: with none of them on the screen while signed out`);
      await s.signIn(owner.email, owner.name);
      await s.until('#js-f-summary', 'the step again');
      p = await s.probe();
      t.eq([p.step, await s.value('#js-f-summary')], ['description', 'Unsaved when the session ended.'], `${f}: signing in again returns to the step with the change`);
      await s.accountMenu('signout');
      t.eq([await s.text('#js-acct-ask'), await s.texts('#js-acct-menu .js-acct__item')], ['You have changes you haven’t saved. Sign out and discard them?', ['Sign out', 'Cancel']],
        `${f}: "Sign out" with unsaved changes asks first`);
      await s.press('#js-acct-signout-no', { wait: 200 });
      await s.key('Escape');
      await next(s, 400);
      await s.until('#js-posted-said', 'the edit to be saved');
      const now = (await myRoles(owner)).find((one) => one.id === role.id);
      t.eq([now.title, now.summary], ['Typed before the reload, 1200 ms late', 'Unsaved when the session ended.'], `${f}: and it all saves`);
    } finally {
      await s.close();
    }
  }
};

/* Audit defect 6: a publish whose answer was lost (was probe `replay`). The page's POST is failed here; `reach` first sends it on to the API, so the role exists. */
GROUPS.replay = async (t) => {
  const posts = [];
  const sent = { reached: null };
  // The page's request fails 1.5 s after the copy of it was sent on, which is long after the API has answered that.
  const lost = (reach) => ({
    match: (url, req) => JOBS.test(url) && req.method() === 'POST', once: true, abort: true, delay: reach ? 1500 : 0,
    seen(req) {
      const h = req.headers();
      sent.reached = reach ? fetch(`${API}/api/v1/jobs`, {
        method: 'POST', body: req.postData(),
        headers: { 'content-type': 'application/json', authorization: h.authorization, 'idempotency-key': h['idempotency-key'], 'x-forwarded-for': clientAddress() },
      }).then((r) => r.status) : null;
    },
  });
  const begin = async (title) => {
    const owner = { email: `${unique('replay')}@example.org`, name: 'Suite Employer' };
    const s = await open('desktop', '/post', t);
    s.expect(/ERR_FAILED|Failed to load/);
    s.expect(JOBS);
    posts.length = 0;
    s.page.on('request', (req) => {
      if (req.method() === 'POST' && JOBS.test(req.url())) posts.push({ key: req.headers()['idempotency-key'], title: JSON.parse(req.postData()).title });
    });
    await s.signIn(owner.email, owner.name);
    await s.until(() => window.__probe().step === 'organization', 'the first step');
    await seed(s, written(`Suite Replay ${unique('y')}`, { title }), 'review');
    await s.page.evaluate(() => {
      window.__said = [];
      new MutationObserver(() => {
        const now = document.getElementById('js-post-problem')?.innerText ?? '';
        if (now && window.__said.at(-1) !== now) window.__said.push(now);
      }).observe(document.getElementById('js'), { subtree: true, childList: true, characterData: true, attributes: true });
    });
    return { s, owner };
  };
  const said = (s) => s.page.evaluate(() => window.__said);
  const retitle = async (s, title) => {
    await s.press('#js-review-role', { wait: 300 });
    await s.type('#js-f-title', title);
    await s.press('#js-goto-review', { wait: 300 });
  };

  // The role was published and its answer lost: the page finds it and says Published.
  let { s, owner } = await begin('Sacristan');
  try {
    let reads = 0;
    s.page.on('request', (req) => { if (req.method() === 'GET' && MY_JOBS.test(req.url())) reads += 1; });
    s.rules.push(lost(true));
    await s.press('#js-next', { wait: 400 });
    await s.until(() => window.__probe().step === 'published', 'Published');
    t.eq([await sent.reached, await stepNow(s), await s.text('#js-sheet .js-h1'), (await s.text('.js-preview .js-row')).slice(0, 9)], [201, 'published', 'Published', 'Sacristan'],
      'desktop: a publish whose answer was lost is looked for among the person’s roles, and shown as Published');
    t.eq([await said(s), (await myRoles(owner)).map((one) => one.title), posts.length], [[], ['Sacristan'], 1], 'desktop: the page never said it wasn’t published, and there is one role');
    t.ok(reads <= 2, 'desktop: for one read of the roles to find it, and one after publishing', reads);
    t.eq(await held(s), null, 'desktop: and the draft is forgotten');
  } finally { await s.close(); }

  // Published, the answer lost and the roles unreadable too: nothing is claimed, and a correction goes to the role that was made.
  ({ s, owner } = await begin('Yuoth Pastor'));
  try {
    s.expect(/me\/jobs/);
    let patched = null;
    s.page.on('request', (req) => { if (req.method() === 'PATCH') patched = JSON.parse(req.postData()); });
    s.rules.push(lost(true), { match: (url, req) => MY_JOBS.test(url) && req.method() === 'GET', once: true, abort: true });
    await s.press('#js-next', { wait: 600 });
    await s.until(() => !document.getElementById('js-post-problem')?.hidden, 'the page to say something');
    t.eq([await sent.reached, await said(s)], [201, ['Couldn’t reach Steeple. Check your connection and try again.']],
      'desktop: with the roles unreadable too, the page says only that it couldn’t reach Steeple, never that the role wasn’t published');
    await retitle(s, 'Youth Pastor');
    await s.press('#js-next', { wait: 400 });
    await s.until(() => window.__probe().step === 'published', 'Published');
    t.eq([(await myRoles(owner)).map((one) => one.title), (await s.text('.js-preview .js-row')).slice(0, 12), posts.length, patched],
      [['Youth Pastor'], 'Youth Pastor', 1, { title: 'Youth Pastor' }],
      'desktop: the corrected role is the one public: the correction went to the role the first attempt made, and nothing was published twice');
  } finally { await s.close(); }

  // Never reached the API: the page says so, and the same role asks again under the same key.
  ({ s, owner } = await begin('Thurifer'));
  try {
    s.rules.push(lost(false));
    await s.press('#js-next', { wait: 600 });
    await s.until(() => !document.getElementById('js-post-problem')?.hidden, 'the page to say something');
    t.eq([await said(s), await stepNow(s), (await myRoles(owner)).length], [['Couldn’t reach Steeple. Check your connection and try again.'], 'review', 0],
      'desktop: an answer lost and no role among the person’s yet: the page says it couldn’t reach Steeple, never that the role wasn’t published');
    s.rules.push(publishing(FAILED(429)));
    s.expect(/status of 429/);
    await s.press('#js-next', { wait: 400 });
    t.eq(await s.text('#js-post-problem'), 'Too many attempts. Try again in a minute.', 'desktop: a refusal is said in its own words');
    await s.press('#js-next', { wait: 400 });
    await s.until(() => window.__probe().step === 'published', 'Published');
    t.ok(posts.length === 3 && posts.every((one) => one.key === posts[0].key && /^[0-9a-f-]{36}$/.test(one.key)), 'desktop: an unchanged role is sent again under the same Idempotency-Key, after no answer and after a refusal', posts);
    t.eq((await myRoles(owner)).map((one) => one.title), ['Thurifer'], 'desktop: and is published once');
  } finally { await s.close(); }

  // Never reached the API, then changed: the same key, since the page cannot know the first is not still on its way.
  ({ s, owner } = await begin('Acolyt'));
  try {
    s.rules.push(lost(false));
    await s.press('#js-next', { wait: 600 });
    await s.until(() => !document.getElementById('js-post-problem')?.hidden, 'the page to say something');
    await retitle(s, 'Acolyte');
    await s.press('#js-next', { wait: 400 });
    await s.until(() => window.__probe().step === 'published', 'Published');
    t.ok(posts.length === 2 && posts[0].key === posts[1].key && posts[1].title === 'Acolyte', 'desktop: a changed role after an answer that never came goes under the same key', posts);
    t.eq((await myRoles(owner)).map((one) => one.title), ['Acolyte'], 'desktop: and one role is public, as corrected');
  } finally { await s.close(); }

  // The first attempt is still on its way when the roles are read, and reaches the API after the corrected role.
  ({ s, owner } = await begin('Crucifr'));
  try {
    const late = { send: null };
    let patched = null;
    s.page.on('request', (req) => { if (req.method() === 'PATCH') patched = JSON.parse(req.postData()); });
    s.rules.push({
      match: (url, req) => JOBS.test(url) && req.method() === 'POST', once: true, abort: true,
      seen(req) {
        const h = req.headers();
        const body = req.postData();
        late.send = () => fetch(`${API}/api/v1/jobs`, {
          method: 'POST', body,
          headers: { 'content-type': 'application/json', authorization: h.authorization, 'idempotency-key': h['idempotency-key'], 'x-forwarded-for': clientAddress() },
        }).then(async (r) => ({ status: r.status, title: (await r.json()).title }));
      },
    });
    await s.press('#js-next', { wait: 600 });
    await s.until(() => !document.getElementById('js-post-problem')?.hidden, 'the page to say something');
    await retitle(s, 'Crucifer');
    await s.press('#js-next', { wait: 400 });
    await s.until(() => window.__probe().step === 'published', 'Published');
    const arrived = await late.send();
    t.eq([arrived, (await myRoles(owner)).map((one) => one.title), posts.length, posts[0].key === posts[1].key, patched],
      [{ status: 200, title: 'Crucifer' }, ['Crucifer'], 2, true, null],
      'desktop: a first attempt that reaches the API after the corrected role is answered with that role: one role, as corrected');
  } finally { await s.close(); }
};

/* Audit defect 7: an edit starts from the role as the server has it, and a save sends only what this tab changed (was probe `twoTabs`). */
GROUPS.twoTabs = async (t) => {
  const owner = { email: `${unique('tabs')}@example.org`, name: 'Suite Employer' };
  const role = await publish(await person(owner.email, owner.name), roleBody(`Suite Tabs ${unique('t')}`, 'Original title'));
  const a = await open('desktop', '/posted', t);
  try {
    await a.signIn(owner.email, owner.name);
    await a.until('#js-posted-edit', 'tab one');
    const b = await open('desktop', '/posted', t, { context: a.page.browserContext() });
    await b.until('#js-posted-edit', 'tab two');
    const patches = [];
    b.page.on('request', (req) => { if (req.method() === 'PATCH') patches.push(JSON.parse(req.postData())); });
    const saveIn = async (tab, edit, field, text) => {
      await tab.page.bringToFront();
      await tab.press(edit, { wait: 300 });
      await tab.type(field, text);
      await tab.press('#js-next', { wait: 400 });
      await tab.until('#js-posted-said', 'the edit to be saved');
    };

    // Tab two has changes it has not saved; another device saves a different field. (The browser keeps one edit of a role for its person, E2.)
    await b.page.bringToFront();
    await b.press('#js-posted-edit', { wait: 400 });
    await b.until('#js-review-description', 'Review in tab two');
    await b.press('#js-review-description', { wait: 300 });
    await b.type('#js-f-summary', 'Description changed in tab two.');
    const renamed = await api('PATCH', `/jobs/${role.id}`, { token: (await person(owner.email, owner.name)).token, body: { title: 'Renamed on another device' } });
    t.ok(renamed.status < 300, 'desktop: another device renames the role', renamed.status);

    // Tab two comes back to its edit (a reload): the role as it is now, its own change kept, and told once.
    await b.page.bringToFront();
    await b.reload();
    await b.until('#js-f-summary', 'tab two after the reload');
    t.eq(await b.value('#js-f-summary'), 'Description changed in tab two.', 'desktop: a tab that comes back to its edit keeps its own unsaved change');
    t.ok(!await b.exists('#js-post-said'), 'desktop: and is not told about the other tab on a step');
    await b.press('#js-prev', { wait: 300 });
    t.eq([await b.text('.js-role--preview .js-role__title'), await b.text('#js-post-said')],
      ['Renamed on another device', 'This role was changed somewhere else while you were editing. Your unsaved changes are kept, so check the role before you save.'],
      'desktop: Review shows the role as the server has it now, and says once that it was changed elsewhere');
    await b.save('post-changed-elsewhere');
    await b.press('#js-review-pay', { wait: 300 });
    await b.press('#js-prev', { wait: 300 });
    t.ok(!await b.exists('#js-post-said'), 'desktop: told once: the sentence is gone the next time Review is shown');
    await b.press('#js-next', { wait: 400 });
    await b.until('#js-posted-said', 'the edit to be saved in tab two');
    let now = (await myRoles(owner)).find((one) => one.id === role.id);
    t.eq([now.title, now.summary, patches], ['Renamed on another device', 'Description changed in tab two.', [{ summary: 'Description changed in tab two.' }]],
      'desktop: saving sends only what this tab changed, so the other tab’s title stays');

    // Opening an edit reads the role again: tab one's list was read before tab two saved, its edit is not that old.
    await b.page.close();
    await a.page.bringToFront();
    // A tab shown again reads its roles and its list (design §17.24 E14); that read is not the edit's.
    await a.settle(800);
    const sentByOne = [];
    a.page.on('request', (req) => { if (req.method() === 'PATCH') sentByOne.push(JSON.parse(req.postData())); });
    const reads = countReads(a);
    await a.press('#js-posted-edit', { wait: 400 });
    await a.until('#js-review-role', 'Review in tab one again');
    t.ok((await a.text('.js-role--preview')).includes('Description changed in tab two.') && !await a.exists('#js-post-said'),
      'desktop: opening an edit starts from the role as the server has it now, with nothing to tell');
    await saveIn(a, '#js-review-role', '#js-f-title', 'Renamed again in tab one');
    await a.settle(600);
    now = (await myRoles(owner)).find((one) => one.id === role.id);
    t.eq([now.title, now.summary, sentByOne], ['Renamed again in tab one', 'Description changed in tab two.', [{ title: 'Renamed again in tab one' }]],
      'desktop: and its save leaves the other tab’s description as it was');
    t.ok(reads.length <= 3 && reads.filter((one) => one === '/me/jobs').length === 2, 'desktop: an edit costs at most three reads of the account: the role on opening, the roles after saving, the role’s applications', reads);
  } finally { await a.close(); }
};

/* Audit defect 8: no field cuts what is typed or pasted; a field over its limit says by how much, and blocks the way on (was probe `truncate`). */
GROUPS.truncate = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const owner = { email: `${unique('long')}@example.org`, name: 'Suite Employer' };
    const employer = `Suite Long ${unique('l')}`;
    const s = await open(frame, '/post', t);
    const cut = () => s.page.evaluate(() => [...document.querySelectorAll('#js-sheet [maxlength]')].map((el) => el.id));
    const hidden = (key) => s.page.evaluate((id) => document.getElementById(id).hidden, `js-err-${key}`);
    try {
      await s.signIn(owner.email, owner.name);
      await s.until(() => window.__probe().step === 'organization', 'the first step');

      await seed(s, written(employer, { summary: '' }), 'organization');
      t.eq(await cut(), [], `${f}: no field on the organization step has a length it cuts at`);
      await paste(s, '#js-f-employer', 'E'.repeat(201));
      t.eq([(await s.value('#js-f-employer')).length, await s.text('#js-err-employer')], [201, '1 character over the limit of 200.'],
        `${f}: a name one character too long is kept whole, and the field says so in the singular`);
      await s.type('#js-f-tradition', 'T'.repeat(85));
      t.eq([(await s.value('#js-f-tradition')).length, await s.text('#js-err-tradition')], [85, '5 characters over the limit of 80.'], `${f}: a field with a list of suggestions says the same`);
      await s.key('Escape');
      await paste(s, '#js-f-about', 'About us. '.repeat(210).trim());
      t.eq(await s.text('#js-err-about'), '599 characters over the limit of 1,500.', `${f}: and so does the About text`);
      await next(s);
      t.eq([await stepNow(s), await s.focused()], ['organization', '#js-f-employer'], `${f}: Next stays on the step, at the first field over its limit`);

      await seed(s, written(employer, { summary: '' }), 'role');
      t.eq(await cut(), [], `${f}: nor on the role step`);
      await paste(s, '#js-f-title', 'Director of '.repeat(15).trim());
      t.eq(await s.text('#js-err-title'), '19 characters over the limit of 160.', `${f}: a title over its limit says by how much`);

      await seed(s, written(employer, { summary: '' }), 'pay');
      t.eq(await cut(), [], `${f}: nor on the pay step`);

      // The description: a long paste is kept whole.
      await seed(s, written(employer, { summary: '' }), 'description');
      t.eq(await cut(), [], `${f}: nor on the description`);
      const long = Array.from({ length: 400 }, (unused, i) => `Paragraph ${i + 1} of a long description pasted from a document.`).join('\n');
      const over = (long.length - 10000).toLocaleString('en-US');
      await paste(s, '#js-f-summary', long);
      t.eq([(await s.value('#js-f-summary')).length, await s.text('#js-err-summary'), await s.page.evaluate(() => document.getElementById('js-f-summary').getAttribute('aria-invalid'))],
        [long.length, `${over} characters over the limit of 10,000.`, 'true'], `${f}: a description pasted over the limit is kept whole, and the field says how far over it is`);
      await s.save('post-over-limit');
      await next(s);
      t.eq([await stepNow(s), await s.focused(), (await s.value('#js-f-summary')).length], ['description', '#js-f-summary', long.length], `${f}: Next does not go on, and cuts nothing`);
      await s.reload();
      await s.until('#js-f-summary', 'the description after a reload');
      t.eq([(await s.value('#js-f-summary')).length, await s.text('#js-err-summary')], [long.length, `${over} characters over the limit of 10,000.`],
        `${f}: a reload keeps all of it, and still says so`);
      await paste(s, '#js-f-summary', long.slice(0, 10001));
      t.eq(await s.text('#js-err-summary'), '1 character over the limit of 10,000.', `${f}: the count follows the typing`);
      await paste(s, '#js-f-summary', long.slice(0, 10000));
      t.eq([await hidden('summary'), await s.page.evaluate(() => document.getElementById('js-f-summary').getAttribute('aria-invalid'))], [true, null],
        `${f}: at the limit the sentence goes`);
      await next(s);
      t.eq(await stepNow(s), 'review', `${f}: and Next goes on`);

      // An optional field over its limit is asked for on Review by name.
      await seed(s, written(employer, { tradition: 'T'.repeat(85) }), 'review');
      t.eq([await s.texts('#js-needs .js-textbtn'), await s.page.evaluate(() => document.getElementById('js-next').disabled)], [['Tradition'], true],
        `${f}: Review names an optional field that is over its limit, and Publish waits for it`);
      await s.press('#js-need-tradition', { wait: 300 });
      t.eq([await stepNow(s), await s.text('#js-err-tradition')], ['organization', '5 characters over the limit of 80.'], `${f}: its link opens the step with the sentence under the field`);
    } finally {
      await s.close();
    }
  }
};

/* Audit defect 10: an expired role can be edited, and a new closing date lists it again (was probe `expiredEdit`). */
GROUPS.expiredEdit = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const owner = { email: `${unique('lapsed')}@example.org`, name: 'Suite Employer' };
    const role = await publish(await person(owner.email, owner.name), roleBody(`Suite Lapsed ${unique('x')}`, 'Lapsed role', { closingDate: daysOn(5) }));
    expire(role.id);
    const s = await open(frame, `/posted/${role.id}`, t);
    const stored = async () => (await myRoles(owner)).find((one) => one.id === role.id);
    const patches = [];
    s.page.on('request', (req) => { if (req.method() === 'PATCH') patches.push(JSON.parse(req.postData())); });
    try {
      await s.signIn(owner.email, owner.name);
      await s.until('#js-posted-status', 'the role');
      t.match(await s.text('#js-posted-status'), /^Expired on .+\. It’s off the board\./, `${f}: the role has expired`);
      t.eq((await api('GET', `/jobs/${role.slug}`)).status, 404, `${f}: and is off the board`);

      // The reopen question and the edit give one rule in one sentence.
      await s.press('#js-posted-reopen', { wait: 300 });
      await setDate(s, '#js-reopen-date', daysOn(-1));
      await s.press('#js-reopen-go', { wait: 300 });
      const asked = await s.text('#js-reopen-error');
      await s.press('#js-reopen-cancel', { wait: 200 });

      await s.press('#js-posted-edit', { wait: 400 });
      await s.until('#js-next', 'Review');
      t.eq([await s.exists('#js-needs'), await s.page.evaluate(() => document.getElementById('js-next').disabled)], [false, false],
        `${f}: an expired role opens for editing with nothing still needed`);
      await s.press('#js-review-role', { wait: 300 });
      await s.type('#js-f-title', 'Lapsed role, typo fixed');
      await next(s, 400);
      await s.until('#js-posted-said', 'the edit to be saved');
      let now = await stored();
      t.eq([patches, now.title, now.status, await s.text('#js-posted-said')], [[{ title: 'Lapsed role, typo fixed' }], 'Lapsed role, typo fixed', 'expired', 'Your changes are saved.'],
        `${f}: its title is corrected without touching the date that has passed`);
      t.match(await s.text('#js-posted-status'), /^Expired on /, `${f}: and it is still expired`);

      await s.press('#js-posted-edit', { wait: 400 });
      await s.until('#js-review-pay', 'Review again');
      await s.press('#js-review-pay', { wait: 300 });
      await setDate(s, '#js-f-closes', daysOn(-1));
      await next(s, 400);
      t.eq([await stepNow(s), await s.text('#js-err-closes'), asked], ['pay', 'Choose a closing date that hasn’t passed.', 'Choose a closing date that hasn’t passed.'],
        `${f}: a new date that has passed is refused, in the reopen question's own sentence`);
      await setDate(s, '#js-f-closes', daysOn(20));
      await next(s, 400);
      await s.until('#js-posted-said', 'the new date to be saved');
      now = await stored();
      t.eq([patches[1], now.status, now.closingDate], [{ closingDate: daysOn(20), noClosingDate: false }, 'open', daysOn(20)], `${f}: a future closing date lists the role again`);
      t.eq([(await s.text('#js-posted-status')).slice(0, 16), await s.text('#js-posted-said'), await s.exists('#js-posted-shut'), await s.exists('#js-posted-reopen')],
        ['Live on Steeple.', 'Your changes are saved. The role is back on the board.', true, false], `${f}: the page says so at once, and offers "Close the role"`);
      await s.save('post-listed-again');
      if (!s.phone) t.ok(!/Expired/.test(await s.text('#js-posted-list')), `${f}: the list of roles no longer calls it expired`);
      await s.press('#js-posted-see', { wait: 400 });
      await s.until('.js-role__title', 'the role on the board');
      t.eq([(await s.probe()).screen, await s.text('.js-role__title')], ['browse', 'Lapsed role, typo fixed'], `${f}: "See the role" opens it on the board, without a reload`);
    } finally {
      await s.close();
    }
  }
};

/* Audit defect 15: saving an edit sends only what was changed, so nothing the form does not show is rewritten (was probe `editDrops`). */
GROUPS.editDrops = async (t) => {
  const owner = { email: `${unique('kept')}@example.org`, name: 'Suite Employer' };
  const employer = `Suite Kept ${unique('k')}`;
  const made = await publish(await person(owner.email, owner.name), roleBody(employer, 'Associate Pastor', {
    roleType: 'associatePastor', hoursNote: 'Sundays and one evening a week.', housing: false,
    closingDate: null, noClosingDate: false, pay: { min: 52000, max: 60000, period: 'year', text: '$52,000 to $60,000, depending on experience' },
    extra: { relocation: 'Help with moving costs is available.' }, sourceUrl: 'https://listing.example.org/job/1',
    organization: { name: employer, kind: 'church', tradition: 'Baptist', website: 'https://example.org', about: 'About us.' },
  }));
  const s = await open('desktop', `/post?edit=${made.id}`, t);
  const patches = [];
  s.page.on('request', (req) => { if (req.method() === 'PATCH') patches.push(JSON.parse(req.postData())); });
  const stored = async () => (await myRoles(owner)).find((one) => one.id === made.id);
  const untouched = (role, but = []) => Object.keys(made).filter((key) => !['updatedAtUtc', ...but].includes(key) && JSON.stringify(made[key]) !== JSON.stringify(role[key]));
  const edit = async (link) => {
    if (await s.exists('#js-posted-edit')) await s.press('#js-posted-edit', { wait: 400 });
    await s.until(link, 'Review');
    await s.press(link, { wait: 300 });
  };
  const saved = async () => {
    await s.press('#js-next', { wait: 400 });
    await s.until(() => window.__probe().screen === 'posted', 'the posted screen');
    await s.settle(300);
    return stored();
  };
  try {
    await s.signIn(owner.email, owner.name);
    t.eq([made.hoursNote, made.housing, made.noClosingDate, made.pay.text],
      ['Sundays and one evening a week.', false, false, '$52,000 to $60,000, depending on experience'], 'desktop: the role holds answers the form does not show');

    await edit('#js-review-role');
    await s.type('#js-f-title', 'Associate Pastor for Families');
    let now = await saved();
    t.eq([patches, untouched(now, ['title'])], [[{ title: 'Associate Pastor for Families' }], []],
      'desktop: correcting the title sends the title alone, and every other field of the role is as it was');

    // A tick pressed and pressed back is no change, and no answer is invented for it.
    await edit('#js-review-role');
    await s.press('#js-f-remote', { wait: 200 });
    await s.press('#js-f-remote', { wait: 200 });
    t.eq(await s.value('#js-f-location'), 'Leesburg, VA', 'desktop: "The role is remote" ticked and unticked brings Location back as it was');
    await s.press('#js-goto-pay', { wait: 300 });
    await s.press('#js-f-housing', { wait: 200 });
    await s.press('#js-f-housing', { wait: 200 });
    now = await saved();
    t.eq([patches.length, now.isRemote, now.place.town, now.housing, now.noClosingDate], [1, false, 'Leesburg', false, false],
      'desktop: a tick pressed and pressed back sends nothing, so "not stated" stays not stated');

    // New pay figures drop the employer's sentence about the old ones.
    await edit('#js-review-pay');
    await s.type('#js-pay-min', '70000');
    await s.type('#js-pay-max', '80000');
    now = await saved();
    t.eq([patches[1], now.pay, untouched(now, ['title', 'pay'])], [{ pay: { min: 70000, max: 80000, period: 'year', text: null } }, { min: 70000, max: 80000, period: 'year', text: null }, []],
      'desktop: new pay figures are sent without the old pay sentence, and nothing else changes');

    // A closing date set, then taken away.
    await edit('#js-review-pay');
    t.eq((await closesShown(s)).options, OPEN_UNTIL_FILLED, 'desktop: a role with no date is edited with "Open until filled" chosen');
    await s.press('#js-closes-date', { wait: 200 });
    await setDate(s, '#js-f-closes', daysOn(30));
    now = await saved();
    t.eq([patches[2], now.closingDate, now.noClosingDate], [{ closingDate: daysOn(30), noClosingDate: false }, daysOn(30), false], 'desktop: a closing date chosen is sent as one');
    await edit('#js-review-pay');
    t.eq([(await closesShown(s)).options, (await closesShown(s)).box?.value], [ON_A_DATE, daysOn(30)], 'desktop: a role with a date is edited on "On a date", with its date');
    await s.press('#js-closes-open', { wait: 200 });
    now = await saved();
    t.eq([patches[3], now.closingDate, now.noClosingDate], [{ closingDate: null, noClosingDate: true }, null, true], 'desktop: and one taken away is sent as "no closing date"');

    // The town, changed for a street address in it.
    await edit('#js-review-role');
    await chooseLocation(s, '750 miller', '750 Miller Dr SE, Leesburg, VA 20175');
    now = await saved();
    t.eq([patches[4], now.place.addressLine, now.hoursNote, now.extra, now.sourceUrl],
      [{ place: { town: 'Leesburg', state: 'VA', addressLine: '750 Miller Dr SE', postcode: '20175', lat: 39.0903, lng: -77.5385 } }, '750 Miller Dr SE', made.hoursNote, made.extra, made.sourceUrl],
      'desktop: a street address chosen is sent as the place alone, and the hours note, the extra sections and the source link are still there');

    // Part-time and back to full-time in two saves: the hours note is not the form's to clear.
    await edit('#js-review-role');
    await s.press('#js-hours-partTime', { wait: 200 });
    now = await saved();
    t.eq([patches[5], now.hoursNote], [{ employment: 'partTime' }, made.hoursNote], 'desktop: changing the hours sends the hours, and the note about them stays');
  } finally { await s.close(); }
};

/* Design §17.10, §17.11, §17.13: "Roles you posted" begins with "Browse roles", which returns to the board as it was left. */
GROUPS.back = async (t) => {
  const owner = { email: `${unique('back')}@example.org`, name: 'Suite Employer' };
  await publish(await person(owner.email, owner.name), roleBody(`Suite Return ${unique('b')}`, 'Verger'));
  const same = (p) => ({ screen: p.screen, placeId: p.placeId, filters: p.filters, view: p.view, listScroll: p.listScroll });
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const s = await open(frame, '/?h=fullTime', t);
    try {
      await s.signIn(owner.email, owner.name);
      await s.page.evaluate((phone) => { if (phone) window.scrollTo(0, 420); else document.getElementById('js-listwrap').scrollTop = 420; }, s.phone);
      await s.settle(200);
      const before = await s.probe();
      await s.accountMenu('posted');
      await s.until('#js-posted-back', 'Roles you posted');
      const look = await s.page.evaluate(() => {
        const back = document.getElementById('js-posted-back');
        const title = document.querySelector('#js-left .js-office__title').getBoundingClientRect();
        const r = back.getBoundingClientRect();
        const style = getComputedStyle(back);
        return { said: back.innerText.trim(), icon: !!back.querySelector('svg'), above: r.bottom <= title.top + 1, height: Math.round(r.height), font: [style.fontSize, style.fontWeight] };
      });
      t.eq(look, { said: 'Browse roles', icon: true, above: true, height: 44, font: ['14px', '550'] },
        s.phone ? `${f}: the list of roles posted begins with "Browse roles", drawn as the site's other back links` : `${f}: the left column begins with "Browse roles", drawn as the site's other back links`);
      await s.save('posted-back');
      await s.press('#js-posted-back', { wait: 600 });
      const back = same(await s.probe());
      await s.accountMenu('posted');
      await s.until('#js-posted-back', 'Roles you posted again');
      await s.press('.js-wordmark', { wait: 600 });
      const logo = same(await s.probe());
      t.eq([back, logo.placeId, logo.filters], [logo, before.placeId, before.filters],
        `${f}: "Browse roles" returns to the board as the wordmark does, with its place and filters`, { before });
    } finally { await s.close(); }
  }
};

/* One edit kept per role: another role's edit opened in the same tab leaves this one's changes (was probe `editOther`). */
GROUPS.editOther = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const owner = { email: `${unique('other')}@example.org`, name: 'Suite Employer' };
    const who = await person(owner.email, owner.name);
    const employer = `Suite Two Roles ${unique('o')}`;
    const first = await publish(who, roleBody(employer, 'First role'));
    const second = await publish(who, roleBody(employer, 'Second role'));
    const keyOf = (role) => role.id;
    const s = await open(frame, `/post?edit=${first.id}`, t);
    const editFromList = async (title) => {
      await s.accountMenu('posted');
      await s.until('#js-posted-list', 'Roles you posted');
      const rows = await s.texts('#js-posted-list .js-row .js-row__title');
      await s.press(`#js-posted-role-${rows.indexOf(title)}`, { wait: 400 });
      await s.press('#js-posted-edit', { wait: 400 });
      await s.until('#js-review-role', `Review of "${title}"`);
    };
    try {
      await s.signIn(owner.email, owner.name);
      await s.until('#js-review-role', 'Review of the first role');
      await s.press('#js-review-role', { wait: 300 });
      await s.type('#js-f-title', 'First role, retitled and not saved');
      await s.accountMenu('posted');
      await s.until('#js-posted-list', 'Roles you posted');
      t.ok(!await s.exists('#js-acct-ask'), `${f}: leaving an edit for "Roles you posted" asks nothing`);
      await s.key('Escape');
      await editFromList('Second role');
      await s.press('#js-review-description', { wait: 300 });
      await s.type('#js-f-summary', 'Second role, described again and not saved.');
      await s.settle(400);
      t.eq(await editsKept(s), [keyOf(first), keyOf(second)].sort(), `${f}: each role's unsaved changes are kept under that role`);

      await editFromList('First role');
      t.eq(await s.text('.js-role--preview .js-role__title'), 'First role, retitled and not saved', `${f}: coming back to the first role's edit finds its changes`);
      await s.goto(`/post?edit=${second.id}`);
      await s.until('#js-review-role', 'the second role\'s edit by its address');
      t.ok((await s.text('.js-role--preview')).includes('Second role, described again and not saved.'), `${f}: and the second role's, opened at Review by its address`);

      // A save sends that role's changes and drops them alone.
      let patched = null;
      s.page.on('request', (req) => { if (req.method() === 'PATCH') patched = JSON.parse(req.postData()); });
      await s.press('#js-next', { wait: 400 });
      await s.until('#js-posted-said', 'the second role to be saved');
      t.eq([patched, await editsKept(s)], [{ summary: 'Second role, described again and not saved.' }, [keyOf(first)]],
        `${f}: saving one role sends its changes and drops only its kept changes`);

      // "Sign out" asks while another role's edit is unsaved; a discard drops that role's alone.
      await s.accountMenu('signout');
      t.eq(await s.text('#js-acct-ask'), 'You have changes you haven’t saved. Sign out and discard them?', `${f}: "Sign out" asks while a role not on screen has unsaved changes`);
      await s.press('#js-acct-signout-no', { wait: 200 });
      await s.key('Escape');
      await editFromList('First role');
      t.eq(await s.text('.js-role--preview .js-role__title'), 'First role, retitled and not saved', `${f}: the first role's changes outlived the other's save`);
      await s.press('#js-edit-discard', { wait: 300 });
      await s.press('#js-edit-discard-yes', { wait: 400 });
      t.eq(await editsKept(s), [], `${f}: "Discard changes", asked and answered "Discard", drops them`);
      t.eq((await myRoles(owner)).map((one) => [one.title, one.summary === 'Second role, described again and not saved.']).sort(),
        [['First role', false], ['Second role', true]], `${f}: and the API holds the one save and nothing discarded`);
    } finally { await s.close(); }
  }
};

/* Review while editing reads as the role page does: an answer the role never stated reads "Not stated" there too. */
GROUPS.reviewEdit = async (t) => {
  const owner = { email: `${unique('review')}@example.org`, name: 'Suite Employer' };
  const role = await publish(await person(owner.email, owner.name), roleBody(`Suite Unstated ${unique('u')}`, 'Unstated role'));
  const s = await open('desktop', `/post?edit=${role.id}`, t);
  const facts = (from) => s.page.evaluate(async (one) => {
    const doc = one ? new DOMParser().parseFromString(await (await fetch(one)).text(), 'text/html') : document;
    return [...doc.querySelectorAll(one ? '.js-facts .js-fact' : '.js-role--preview .js-fact')]
      .map((el) => [el.querySelector('dt').textContent, el.querySelector('dd > :first-child').textContent]);
  }, from);
  try {
    await s.signIn(owner.email, owner.name);
    await s.until('#js-review-role', 'Review');
    // Review has no "Posted": the role page dates a role, Review shows it as it will read (docs/contracts/web-jobs.md).
    const page = (await facts(`/role/${role.slug}`)).filter(([label]) => label !== 'Posted');
    t.eq(page.filter(([label]) => ['Pay', 'Closes', 'Tradition', 'Location'].includes(label)), [['Pay', 'Not stated']],
      'desktop: the role page says "Not stated" for pay nobody stated, and prints no Closes, Tradition or Location for what was not given (design §17.16)');
    t.ok(!page.some(([label]) => /statement/i.test(label)), 'desktop: and no fact about a statement (design §17.21)');
    const sorted = (rows) => rows.slice().sort(([a], [b]) => a.localeCompare(b));
    t.eq(sorted(await facts(null)), sorted(page), 'desktop: Review while editing prints the role page\'s facts in its words, but for its date');
    t.ok(!(await facts(null)).some(([label]) => label === 'Posted'), 'desktop: Review while editing shows no "Posted" row');
    await s.press('#js-review-role', { wait: 300 });
    await chooseLocation(s, 'lees', '25 W Market St, Leesburg, VA 20176');
    await s.page.evaluate(() => document.activeElement?.blur());
    await s.press('#js-prev', { wait: 300 });
    t.eq((await facts(null))[0], ['Location', '25 W Market St, Leesburg,\u00a0VA\u00a020176'], 'desktop: a street address chosen in the edit is Review\'s first fact, "Location", whole, as the role page will print it');
    await s.press('#js-review-role', { wait: 300 });
    await chooseLocation(s, 'Leesburg, VA');
    await s.page.evaluate(() => document.activeElement?.blur());
    await s.press('#js-prev', { wait: 300 });
    t.eq(sorted(await facts(null)), sorted(page), 'desktop: and with the town chosen again, Review reads as the role page does, with no Location row');
  } finally { await s.close(); }
};

/* ── Phase 19d-P: the audits' and the playtests' findings on the employer's side (design §17.12) ── */

const sheetText = (s) => s.page.evaluate(() => document.getElementById('js-sheet').innerText.replace(/\s+/g, ' ').trim());
const MY_APPLICATIONS_OF = /\/api\/v1\/me\/jobs\/[0-9a-f-]{36}\/applications$/;

/* A publish that reaches the API and whose answer is lost: a copy is sent on from the suite and the page's own request fails after it was answered. */
const lostAfterReaching = (sent) => ({
  match: (url, req) => JOBS.test(url) && req.method() === 'POST', once: true, abort: true, delay: 1500,
  seen(req) {
    const h = req.headers();
    sent.reached = fetch(`${API}/api/v1/jobs`, {
      method: 'POST', body: req.postData(),
      headers: { 'content-type': 'application/json', authorization: h.authorization, 'idempotency-key': h['idempotency-key'], 'x-forwarded-for': clientAddress() },
    }).then((r) => r.status);
  },
});
const unreadableRoles = { match: (url, req) => MY_JOBS.test(url) && req.method() === 'GET', once: true, abort: true };

/* Audit U2 and U13: the searchable lists keep what is typed, scroll their own rows and never the page, and Tab goes on to the next field. */
GROUPS.typing = async (t) => {
  for (const [w, h] of [[390, 844], [720, 450]]) {
    const f = `${w}x${h}`;
    const s = await open('phone', null, t);
    s.frameName = f;
    try {
      await s.page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
      await s.goto('/post');
      await s.signIn(`${unique('typing')}@example.org`, 'Suite Employer');
      await s.until(() => window.__probe().step === 'organization', 'the first step');
      // The playtest's phone: a link that could not be read, then the kind typed.
      s.expect(/status of 422/);
      s.rules.push(importing(UNREADABLE));
      await s.press('#js-fill-open', { wait: 200 });
      await s.type('#js-url', 'https://listing.example.org/nothing-here');
      await s.press('#js-import', { wait: 200 });
      await s.until(() => !document.getElementById('js-url-error')?.hidden, 'the link to be refused');
      await s.type('#js-f-employer', 'Suite Typing Trust');
      await s.press('#js-f-kind', { wait: 300 });
      const from = await s.page.evaluate(() => window.scrollY);
      const ys = [];
      for (const ch of 'chri') {
        await s.page.keyboard.type(ch);
        await s.settle(60);
        ys.push(await s.page.evaluate(() => window.scrollY));
      }
      t.eq([await s.value('#js-f-kind'), await s.texts('#js-f-kind-list [role="option"]')], ['chri', ['Christian school, K–6', 'Christian school, 7–12', 'Christian school, K–12']],
        `${f}: after a link that could not be read, what is typed in "Kind of organization" lands in it and filters the list`);
      t.ok(ys.every((y) => y === from), `${f}: and the page stays where it is while it is typed`, { from, ys });
      await s.page.keyboard.press('Backspace');
      await s.page.keyboard.press('Backspace');
      await s.page.keyboard.press('Backspace');
      await s.page.keyboard.press('Backspace');
      await s.settle(80);
      const before = await s.page.evaluate(() => window.scrollY);
      for (let i = 0; i < 8; i++) await s.key('ArrowDown', 40);
      t.eq(await s.page.evaluate((y) => {
        const list = document.getElementById('js-f-kind-list');
        const row = list.querySelector('.is-active').getBoundingClientRect();
        const box = list.getBoundingClientRect();
        return { page: window.scrollY === y, list: list.scrollTop > 0, shown: row.top >= box.top - 1 && row.bottom <= box.bottom + 1, active: list.querySelector('.is-active').innerText };
      }, before), { page: true, list: true, shown: true, active: 'Faith-based nonprofit' }, `${f}: Down to the last row scrolls the list to it and leaves the page where it was`);
      await s.key('Enter', 250);
      t.eq(await s.value('#js-f-kind'), 'Faith-based nonprofit', `${f}: and Enter chooses it`);
    } finally { await s.close(); }
  }
  const s = await open('desktop', '/post', t);
  try {
    await s.signIn(`${unique('tab')}@example.org`, 'Suite Employer');
    await s.until(() => window.__probe().step === 'organization', 'the first step');
    await s.type('#js-f-employer', 'Suite Tab Trust');
    const expanded = () => s.page.evaluate(() => ['js-f-kind', 'js-f-tradition'].map((id) => document.getElementById(id).getAttribute('aria-expanded')));
    await s.key('Tab', 200);
    t.eq([await s.focused(), await expanded()], ['#js-f-kind', ['true', 'false']], 'desktop: Tab from the name opens the kind of organization\'s list');
    await s.key('Tab', 200);
    t.eq([await s.focused(), await expanded()], ['#js-f-tradition', ['false', 'true']], 'desktop: Tab from that open list goes to Tradition, not to the page (audit U13)');
    await s.key('Tab', 200);
    t.eq([await s.focused(), await expanded()], ['#js-f-website', ['false', 'false']], 'desktop: and Tab from Tradition\'s open list goes to the website, the next field (design §17.15)');
    await s.key('Tab', 200);
    await s.key('Tab', 200);
    t.eq(await s.focused(), '#js-next', 'desktop: then About, then Next, with no tick between them');
  } finally { await s.close(); }
};

/* Playtest P4: on a phone the pinned way on hides only while the keyboard is up, not whenever a box has the focus. */
GROUPS.keyboardUp = async (t) => {
  const s = await open('phone', '/post', t);
  const bar = () => s.page.evaluate(() => {
    const el = document.getElementById('js-step-go');
    const r = el.getBoundingClientRect();
    return getComputedStyle(el).display !== 'none' && r.height > 0 && r.bottom <= window.innerHeight;
  });
  const keyboard = (height) => s.page.evaluate((h) => {
    if (h) Object.defineProperty(window.visualViewport, 'height', { configurable: true, get: () => h });
    else delete window.visualViewport.height;
    window.visualViewport.dispatchEvent(new Event('resize'));
  }, height);
  try {
    await s.signIn(`${unique('kbd')}@example.org`, 'Suite Employer');
    await s.until(() => window.__probe().step === 'organization', 'the first step');
    await s.type('#js-f-employer', 'Suite Keyboard Chapel');
    t.eq([await s.focused(), await bar()], ['#js-f-employer', true], 'phone: with a box focused and no keyboard up, the pinned Next stays on the screen');
    await keyboard(420);
    await s.settle(60);
    t.eq(await bar(), false, 'phone: while the keyboard is up (the visual viewport shorter than the layout\'s), it steps aside');
    await keyboard(null);
    await s.settle(60);
    t.eq([await s.focused(), await bar()], ['#js-f-employer', true], 'phone: and it is back when the keyboard goes down, the box still focused, as Android\'s Back leaves it');
    const kind = await s.value('#js-f-kind');
    await s.press('#js-next', { wait: 300 });
    t.eq([kind, (await s.probe()).step], ['Church', 'role'], 'phone: Next is pressed straight from there, the kind read from the name, and goes on to The role');
  } finally { await s.close(); }
};

/* Audit U17: the kind of organization is read from its name, as the kind of role is from its title. Location is never guessed (design §17.21). */
GROUPS.guess = async (t) => {
  let s = await open('desktop', '/post', t);
  try {
    await s.signIn(`${unique('guess')}@example.org`, 'Suite Employer');
    await s.until(() => window.__probe().step === 'organization', 'the first step');
    for (const [name, kind] of [['Grace Point Church', 'Church'], ['Shenandoah Christian School', 'Christian school, K–12'], ['Reformed Theological Seminary', 'Seminary or college'],
      ['Calvary Chapel of Ashburn', 'Church'], ['Suite Holdings', '']]) {
      await s.type('#js-f-employer', name);
      t.eq(await s.value('#js-f-kind'), kind, `desktop: "${name}" fills in "Kind of organization" as ${kind ? `"${kind}"` : 'nothing'}, shown as the field's value`);
    }
    t.eq(await s.focused(), '#js-f-employer', 'desktop: the name keeps the keyboard while it is typed');
    await s.type('#js-f-employer', 'Calvary Chapel of Ashburn');
    await s.settle(400);
    t.eq([(await held(s)).draft.kind, await s.exists('#js-err-kind')], ['church', false], 'desktop: the guess is the answer, with nothing to fix');
    await s.press('#js-f-kind', { wait: 250 });
    t.eq(await s.page.evaluate(() => { const box = document.getElementById('js-f-kind'); return [box.selectionStart, box.selectionEnd, box.value.length]; }), [0, 6, 6],
      'desktop: opening the box selects the guess, so what is typed replaces it');
    await s.page.keyboard.type('miss');
    await s.key('Enter', 250);
    t.eq(await s.value('#js-f-kind'), 'Mission board', 'desktop: the guess is open to change');
    await s.type('#js-f-employer', 'Calvary Chapel of Ashburn Church');
    t.eq(await s.value('#js-f-kind'), 'Mission board', 'desktop: and a kind the person chose is not overwritten by a later name');
    await next(s);
    t.eq([await stepNow(s), await s.value('#js-f-location')], ['role', ''], 'desktop: a first role\'s Location starts empty');
  } finally { await s.close(); }

  // An account whose newest role is remote: nothing of it is taken for a location.
  const owner = { email: `${unique('guess-last')}@example.org`, name: 'Suite Employer' };
  const who = await person(owner.email, owner.name);
  const employer = `Suite Last ${unique('l')}`;
  await publish(who, roleBody(employer, 'Usher', { place: { town: 'Frederick', state: 'MD' } }));
  await publish(who, roleBody(employer, 'Remote editor', { place: null, isRemote: true }));
  s = await open('desktop', '/post', t);
  try {
    await s.signIn(owner.email, owner.name);
    await s.until(() => window.__probe().step === 'role', 'The role');
    t.eq(await s.value('#js-f-location'), '', 'desktop: after a remote role, a new role\'s Location starts empty');
    await chooseLocation(s, 'Rockville, MD');
    await s.press('#js-role-change-org', { wait: 300 });
    await s.press('#js-org-0', { wait: 300 });
    t.eq((await held(s)).draft.location?.label, 'Rockville, MD', 'desktop: a location the person chose stays theirs when the organization is chosen again');
  } finally { await s.close(); }
};

/* Audit U19: closing or reopening a role says so once, in the role's status line. */
GROUPS.closeOnce = async (t) => {
  const owner = { email: `${unique('once')}@example.org`, name: 'Suite Employer' };
  const role = await publish(await person(owner.email, owner.name), roleBody(`Suite Once ${unique('o')}`, 'Once role'));
  for (const frame of ['desktop', 'phone']) {
    const s = await open(frame, `/posted/${role.id}`, t);
    try {
      await s.signIn(owner.email, owner.name);
      await s.until('#js-posted-shut', '"Close the role"');
      await s.press('#js-posted-shut', { wait: 300 });
      await s.until('#js-posted-reopen', 'the role to close');
      const said = async () => [await s.text('#js-posted-status'), await s.exists('#js-posted-said'), await s.focused(),
        await s.page.evaluate(() => document.getElementById('js-posted-status').getAttribute('role'))];
      const closed = await said();
      t.ok(/^Closed on .+\. It is off the board until you reopen it\./.test(closed[0]), `${frame}: closing says so in the status line`, closed[0]);
      t.eq([...closed.slice(1), await s.page.evaluate(() => document.getElementById('js-posted-reopen').getAttribute('aria-describedby'))],
        [false, '#js-posted-reopen', 'status', 'js-posted-status'], `${frame}: and nowhere else, the keyboard on "Reopen the role", which reads the line out (design §17.24)`);
      t.eq(await shown(s, ['The role is closed and off the board.']), [], `${frame}: the second sentence is gone`);
      await s.until(() => /No one applied while this role was listed\./.test(document.getElementById('js-sheet').innerText), 'the empty applications');
      t.eq(await shown(s, ['No applications yet.', 'No one applied while this role was listed.']), ['No one applied while this role was listed.'], `${frame}: a closed role with no applications says so once`);
      if (frame === 'phone') await s.press('#js-back', { wait: 300 });
      t.eq(await s.text(`#js-listwrap .js-row[data-id="${role.id}"] .js-row__pay`), 'Closed. No applications.', `${frame}: its row says "Closed. No applications."`);
      if (frame === 'phone') await s.press(`#js-listwrap .js-row[data-id="${role.id}"]`, { wait: 300 });
      await s.save('posted-closed-once');
      await s.press('#js-posted-reopen', { wait: 300 });
      await s.until('#js-posted-shut', 'the role to reopen');
      const live = await said();
      t.eq([live[0].slice(0, 16), ...live.slice(1)], ['Live on Steeple.', false, '#js-posted-status', 'status'], `${frame}: reopening says so once too`);
      t.eq(await shown(s, ['The role is back on the board.']), [], `${frame}: with no second sentence`);
    } finally { await s.close(); }
  }
};

/* Design §17.13 and §17.15: the emailed link to a role's only application shows it, its name holding the keyboard, with nothing to step to. */
GROUPS.oneApplication = async (t) => {
  const owner = { email: `${unique('one')}@example.org`, name: 'Suite Employer' };
  const role = await publish(await person(owner.email, owner.name), roleBody(`Suite Single ${unique('o')}`, 'Single role'));
  const applicant = await person(`${unique('only')}@example.org`, 'Only Applicant');
  const sent = await applyOverApi(applicant, role.slug, pdfBytes(), 'Only.pdf');
  for (const frame of ['desktop', 'phone']) {
    const s = await open(frame, `/posted/${role.id}/applications/${sent.id}`, t);
    try {
      await s.signIn(owner.email, owner.name);
      await s.until(`#js-app-${sent.id}`, 'the application');
      await s.settle(200);
      t.eq([await s.page.evaluate(() => document.querySelectorAll('.js-app').length), await s.exists('.js-appstep'), await s.text('#js-app-back')],
        [1, false, 'Single role'], `${frame}: the only application, with the way back to its role and nothing to step to`);
      t.eq([await s.inView(`#js-app-name-${sent.id}`), await s.focused()], [true, `#js-app-name-${sent.id}`], `${frame}: in view, holding the keyboard`);
      await s.save('posted-one-application');
    } finally { await s.close(); }
  }
};

/* Audit U23: a long organization's name in the back link is one line, cut with "…", and still its whole name to a screen reader. */
GROUPS.longName = async (t) => {
  const owner = { email: `${unique('long')}@example.org`, name: 'Suite Employer' };
  const employer = `The Evangelical Lutheran Congregation of the Holy Trinity and Saint Michael the Archangel of Northern Virginia ${unique('n')}`;
  const role = await publish(await person(owner.email, owner.name), roleBody(employer, 'Long role'));
  const s = await open('phone', `/posted/${role.id}`, t);
  try {
    await s.signIn(owner.email, owner.name);
    await s.until('#js-back', 'the back link');
    t.eq(await s.page.evaluate(() => {
      const label = document.querySelector('#js-back .js-back__phone > span');
      const button = document.getElementById('js-back').getBoundingClientRect();
      return { lines: label.getBoundingClientRect().height < 2 * parseFloat(getComputedStyle(label).fontSize) ? 1 : 2, cut: label.scrollWidth > label.clientWidth,
        ellipsis: getComputedStyle(label).textOverflow, inside: button.right <= window.innerWidth, name: label.textContent };
    }), { lines: 1, cut: true, ellipsis: 'ellipsis', inside: true, name: employer }, 'phone: a long organization name is one line in the back link, cut with "…", whole in its text');
    await s.save('posted-long-name');
  } finally { await s.close(); }
};

/* Audit U16: signed out, an edit's address on a phone has its heading. */
GROUPS.editSignedOut = async (t) => {
  const owner = await person(`${unique('edit-out')}@example.org`, 'Suite Employer');
  const role = await publish(owner, roleBody(`Suite Edit Out ${unique('e')}`, 'Edit out role'));
  for (const frame of ['phone', 'desktop']) {
    const s = await open(frame, `/post?edit=${role.id}`, t);
    try {
      await s.until('#js-devsign-email', 'the sign-in panel');
      t.eq(await s.page.evaluate(() => [...document.querySelectorAll('#js h1')].filter((h) => h.getBoundingClientRect().height > 0).map((h) => h.innerText)), ['Edit the role'],
        `${frame}: signed out, /post?edit= is headed "Edit the role" above the sign-in panel`);
    } finally { await s.close(); }
  }
};

/* Audit C1: a role begun earlier carries the organization as it is now, but for what the person changed in it. */
GROUPS.orgStale = async (t) => {
  const owner = { email: `${unique('stale-org')}@example.org`, name: 'Suite Employer' };
  const who = await person(owner.email, owner.name);
  const employer = `Suite Stale Chapel ${unique('c')}`;
  const first = await publish(who, roleBody(employer, 'First role', {
    organization: { name: employer, kind: 'church', website: 'https://old.example.org', about: 'The about as first written.' },
  }));
  const org = async () => {
    const mine = (await api('GET', '/me/jobs', { token: (await person(owner.email, owner.name)).token })).body;
    const one = mine.organizations.find((o) => o.name === employer);
    return [one.website, one.about];
  };
  const s = await open('desktop', '/post', t);
  try {
    // "Post a role" is pressed and the role begun is left for later.
    await s.signIn(owner.email, owner.name);
    await s.until(() => window.__probe().step === 'role', 'a new role, begun on The role');
    await s.type('#js-f-title', 'Youth pastor');
    await s.settle(400);
    // The organization is corrected on the role already posted, in the same tab.
    await s.goto(`/post?edit=${first.id}`);
    await s.until(() => window.__probe().step === 'review' && !!document.getElementById('js-review-organization'), 'the edit');
    await s.press('#js-review-organization', { wait: 300 });
    await s.type('#js-f-website', 'https://new.example.org');
    await s.type('#js-f-about', 'The about, corrected.');
    await s.press('#js-goto-review', { wait: 300 });
    await s.press('#js-next', { wait: 600 });
    await s.until('#js-posted-said', '"Your changes are saved."');
    t.eq(await org(), ['https://new.example.org', 'The about, corrected.'], 'desktop: the edit corrects the organization');
    // Back to the role begun earlier, then finished and published.
    await s.goto('/post');
    await s.until(() => window.__probe().step === 'role' && document.getElementById('js-f-title')?.value === 'Youth pastor', 'the role begun earlier');
    await s.press('#js-hours-fullTime', { wait: 200 });
    await next(s);
    await next(s);
    await s.type('#js-f-summary', 'A second role for the same organization.');
    await next(s);
    t.eq(await s.page.evaluate(() => document.querySelector('#js-review-org-name ~ .js-role__site a')?.innerText), 'new.example.org', 'desktop: Review shows the organization as it is now');
    t.match(await s.text('.js-review__block--about'), /The about, corrected\./, 'desktop: with its corrected About');
    await s.press('#js-next', { wait: 600 });
    await s.until(() => window.__probe().step === 'published', 'Published');
    t.eq(await org(), ['https://new.example.org', 'The about, corrected.'], 'desktop: publishing a role begun earlier leaves the corrected website and About alone');
    const shownFirst = (await api('GET', `/jobs/${first.slug}`)).body.employer;
    t.eq([shownFirst.website, shownFirst.about], ['https://new.example.org', 'The about, corrected.'], 'desktop: and the first role\'s public page still says them');
  } finally { await s.close(); }

  // What the person did change about the organization in the role is theirs, and is what is sent.
  const s2 = await open('desktop', '/post', t);
  try {
    await s2.signIn(owner.email, owner.name);
    await s2.until(() => window.__probe().step === 'role', 'a new role');
    await s2.press('#js-role-change-org', { wait: 300 });
    await s2.press('#js-org-details', { wait: 300 });
    await s2.type('#js-f-about', 'The about, changed in a third role.');
    await s2.settle(400);
    await s2.reload();
    await restored(s2);
    if (await s2.exists('#js-org-details')) await s2.press('#js-org-details', { wait: 300 });
    t.eq([await s2.value('#js-f-about'), await s2.value('#js-f-website')], ['The about, changed in a third role.', 'https://new.example.org'],
      'desktop: a change made in the role is kept through a reload, the rest as the account has it');
  } finally { await s2.close(); }
};

/* Audit C2: after a publish whose answer and re-read were both lost, a corrected organization name is sent, and Published is never said of a role under the old one. */
GROUPS.orgName = async (t) => {
  const owner = { email: `${unique('org-name')}@example.org`, name: 'Suite Employer' };
  const typo = `Grcae Chapel ${unique('t')}`;
  const fixed = typo.replace('Grcae', 'Grace');
  const s = await open('desktop', '/post', t);
  s.expect(/ERR_FAILED|Failed to load/);
  s.expect(JOBS);
  s.expect(MY_JOBS);
  const sent = { reached: null };
  const patches = [];
  s.page.on('request', (req) => { if (req.method() === 'PATCH' && ONE_JOB.test(req.url())) patches.push(JSON.parse(req.postData())); });
  try {
    await s.signIn(owner.email, owner.name);
    await s.until(() => window.__probe().step === 'organization', 'the first step');
    await seed(s, written(typo, { title: 'Sexton' }), 'review');
    s.rules.push(lostAfterReaching(sent), unreadableRoles);
    await s.press('#js-next', { wait: 600 });
    await s.until(() => !document.getElementById('js-post-problem')?.hidden, 'the page to say something');
    t.eq([await sent.reached, await s.text('#js-post-problem')], [201, 'Couldn’t reach Steeple. Check your connection and try again.'],
      'desktop: the first publish reached Steeple, and the page could not tell');
    await s.press('#js-review-organization', { wait: 300 });
    await s.type('#js-f-employer', fixed);
    await s.press('#js-goto-review', { wait: 300 });
    await s.press('#js-next', { wait: 600 });
    await s.until(() => window.__probe().step === 'published' || !document.getElementById('js-post-problem')?.hidden, 'an answer to the second Publish', 15000);
    const roles = (await myRoles(owner)).map((one) => [one.employer.name, one.status]);
    t.eq(await stepNow(s), 'published', 'desktop: the corrected role is published');
    t.match(await s.text('.js-preview .js-row'), new RegExp(fixed), 'desktop: Published shows it under the corrected name');
    t.eq(roles, [[fixed, 'open']], 'desktop: the account holds one role, open under the corrected name, and none closed');
    t.eq(patches.map((one) => one.organization?.name), [fixed], 'desktop: the role the lost attempt made was renamed in place, once');
  } finally { await s.close(); }

  // The API refuses the rename while other roles are posted under the old name; its sentence is shown at the name.
  const other = { email: `${unique('org-name-other')}@example.org`, name: 'Suite Employer' };
  const old = `Grcae Abbey ${unique('t')}`;
  await publish(await person(other.email, other.name), roleBody(old, 'Earlier role'));
  const r = await open('desktop', '/post', t);
  r.expect(/ERR_FAILED|Failed to load/);
  r.expect(JOBS);
  r.expect(MY_JOBS);
  r.expect(/status of 422/);
  const reached = { reached: null };
  try {
    await r.signIn(other.email, other.name);
    await r.until(() => ['organization', 'role'].includes(window.__probe().step), 'the first step');
    await seed(r, written(old, { title: 'Sexton' }), 'review');
    r.rules.push(lostAfterReaching(reached), unreadableRoles);
    await r.press('#js-next', { wait: 600 });
    await r.until(() => !document.getElementById('js-post-problem')?.hidden, 'the page to say something');
    await r.press('#js-review-organization', { wait: 300 });
    await r.type('#js-f-employer', old.replace('Grcae', 'Grace'));
    await r.press('#js-goto-review', { wait: 300 });
    await r.press('#js-next', { wait: 600 });
    await r.until(() => window.__probe().step === 'organization', 'the organization step', 15000);
    t.eq([await r.text('#js-err-employer'), await r.focused()], [`Your other roles are posted under ${old}. To use another name, post a new role.`, '#js-f-employer'],
      'desktop: with other roles under the old name, the API\'s sentence is at the organization name, which takes the keyboard');
    t.eq((await myRoles(other)).map((one) => [one.employer.name, one.status]), [[old, 'open'], [old, 'open']], 'desktop: and nothing was renamed or closed');
    await r.save('19g-c2-refused');
  } finally { await r.close(); }
};

/* Audit C6: closing a role while its applications are read does not leave "Loading applications". */
GROUPS.closeRace = async (t) => {
  const owner = { email: `${unique('close-race')}@example.org`, name: 'Suite Employer' };
  const role = await publish(await person(owner.email, owner.name), roleBody(`Suite Race ${unique('r')}`, 'Race role'));
  await applyOverApi(await person(`${unique('close-race-s')}@example.org`, 'Race Seeker'), role.slug, pdfBytes(), 'cv.pdf');
  const s = await open('desktop', `/posted/${role.id}`, t);
  try {
    s.rules.push({ match: (url, req) => req.method() === 'GET' && MY_APPLICATIONS_OF.test(url), delay: 2500 });
    await s.signIn(owner.email, owner.name);
    await s.until('#js-posted-shut', '"Close the role"', 6000);
    t.match(await sheetText(s), /Loading applications/, 'desktop: the applications are still being read');
    await s.press('#js-posted-shut', { wait: 300 });
    await s.until('#js-posted-reopen', 'the role to close');
    await s.until(() => /Race Seeker/.test(document.getElementById('js-sheet').innerText), 'the application', 8000);
    t.ok(!/Loading applications/.test(await sheetText(s)), 'desktop: once the read answers, the application is listed and "Loading applications" is gone');
  } finally { await s.close(); }
};

/* Audit C7: a slow "Save changes" that answers after another role's edit is opened leaves the person where they are. */
GROUPS.saveRace = async (t) => {
  const owner = { email: `${unique('save-race')}@example.org`, name: 'Suite Employer' };
  const who = await person(owner.email, owner.name);
  const employer = `Suite Save Race ${unique('s')}`;
  const a = await publish(who, roleBody(employer, 'Role A'));
  const b = await publish(who, roleBody(employer, 'Role B'));
  const s = await open('desktop', `/post?edit=${a.id}`, t);
  const where = () => s.page.evaluate(() => window.location.pathname + window.location.search.split('&')[0]);
  try {
    await s.signIn(owner.email, owner.name);
    await s.until(() => window.__probe().step === 'review' && !!document.getElementById('js-review-role'), 'the edit of A');
    await s.press('#js-review-role', { wait: 300 });
    await s.type('#js-f-title', 'Role A, retitled');
    await s.press('#js-goto-review', { wait: 300 });
    s.rules.push({ match: (url, req) => req.method() === 'PATCH', delay: 4000, once: true });
    await s.press('#js-next', { wait: 200 });
    await s.accountMenu('posted');
    await s.until(`[data-act="posted-open"][data-id="${b.id}"]`, 'Roles you posted');
    await s.press(`[data-act="posted-open"][data-id="${b.id}"]`, { wait: 300 });
    await s.press('#js-posted-edit', { wait: 300 });
    await s.until(() => window.__probe().step === 'review' && !!document.getElementById('js-review-role'), 'the edit of B');
    await s.press('#js-review-role', { wait: 300 });
    await s.type('#js-f-title', 'Role B, half typed');
    const before = await where();
    await sleep(5000);
    await s.settle(300);
    t.eq([await where(), await stepNow(s), await s.value('#js-f-title'), await s.focused()], [before, 'role', 'Role B, half typed', '#js-f-title'],
      'desktop: when Role A\'s save answers, the person is still in Role B\'s edit, typing');
    t.eq((await myRoles(owner)).map((one) => one.title).sort(), ['Role A, retitled', 'Role B'], 'desktop: and Role A\'s save was made');
    t.eq(await editsKept(s), [b.id], 'desktop: Role A\'s kept changes are let go, Role B\'s kept');
    await s.goto(`/post?edit=${b.id}`);
    await s.until(() => document.getElementById('js').dataset.account === 'in' && window.__probe().step === 'role', 'the edit of B, opened again');
    t.eq(await s.value('#js-f-title'), 'Role B, half typed', 'desktop: and Role B\'s edit, opened again, is where it was left, with what was typed');
  } finally { await s.close(); }
};

/* Audit C9: a reload of Published shows Published again. */
GROUPS.publishedReload = async (t) => {
  const owner = { email: `${unique('pub-reload')}@example.org`, name: 'Suite Employer' };
  for (const frame of ['phone', 'desktop']) {
    const s = await open(frame, '/post', t);
    try {
      await s.signIn(owner.email, owner.name);
      await s.until(() => ['organization', 'role'].includes(window.__probe().step), 'the first step');
      await seed(s, written(`Suite Reload Org ${unique('p')}`, { title: `Bell Ringer ${frame}` }), 'review');
      await next(s, 600);
      await s.until(() => window.__probe().step === 'published', 'Published');
      await s.reload();
      await s.until(() => document.getElementById('js').dataset.account === 'in' && window.__probe().step === 'published', 'Published again', 15000);
      t.eq([await stepNow(s), await s.text('#js-sheet .js-h1')], ['published', 'Published'], `${frame}: a reload of Published shows Published again`);
      t.match(await s.text('.js-preview .js-row'), new RegExp(`^Bell Ringer ${frame}`), `${frame}: with the role that was published`);
      t.eq(await held(s), null, `${frame}: and no new role begun behind it`);
    } finally { await s.close(); }
  }
  t.eq((await myRoles(owner)).length, 2, 'one role for each, and no more');
};

/* Audit C10: the emailed link followed on an account that did not post the role says so, and signing in with the right one lands on the application. */
GROUPS.notHere = async (t) => {
  const owner = { email: `${unique('here')}@example.org`, name: 'Suite Owner' };
  const role = await publish(await person(owner.email, owner.name), roleBody(`Suite Here ${unique('h')}`, 'Here role'));
  const sent = await applyOverApi(await person(`${unique('here-s')}@example.org`, 'Here Seeker'), role.slug, pdfBytes(), 'cv.pdf');
  const link = `/?goto=${encodeURIComponent(`/posted/${role.id}/applications/${sent.id}`)}`;
  for (const [frame, others] of [['desktop', false], ['phone', true]]) {
    const stranger = { email: `${unique('here-x')}@example.org`, name: 'Suite Stranger' };
    if (others) await publish(await person(stranger.email, stranger.name), roleBody(`Suite Elsewhere ${unique('e')}`, 'Their own role'));
    const s = await open(frame, link, t);
    try {
      await s.signIn(stranger.email, stranger.name);
      await s.until('#js-posted-elsewhere', '"Not on this account"');
      const what = others ? 'an account with roles of its own' : 'an account with no roles';
      t.eq([await s.text('#js-posted-elsewhere'), await s.text('#js-posted-elsewhere + .js-lead'), await s.text('#js-posted-signout')],
        ['Not on this account', `You’re signed in as ${stranger.email}. Sign in with the account that posted this role.`, 'Sign out'],
        `${frame}: on ${what}, the link says "Not on this account", the address signed in, and "Sign out"`);
      t.ok(!/Here Seeker|Sent by a suite|cv\.pdf|Roles you post appear here|Loading/.test(await sheetText(s)), `${frame}: nothing of the application, and no empty list or loading`);
      t.eq([await s.page.evaluate(() => document.getElementById('js').dataset.pane), await s.exists('#js-back')], ['right', s.phone], `${frame}: it has the pane to itself, on a phone with the way back to Roles you posted`);
      await s.save(`posted-not-here-${frame}`);
      await s.press('#js-posted-signout', { wait: 400 });
      await s.until(() => document.getElementById('js').dataset.account === 'out', 'the sign-out');
      await s.signIn(owner.email, owner.name);
      await s.until(() => /Here Seeker/.test(document.getElementById('js-sheet').innerText), 'the application', 8000);
      t.eq(await s.page.evaluate(() => window.location.pathname), `/posted/${role.id}/applications/${sent.id}`, `${frame}: signing in with the account that posted it lands on the link's application`);
    } finally { await s.close(); }
  }
};

/* Suspicion 1 of the second correctness audit: a replay answered with a role since closed is not called "Published". */
GROUPS.replayClosed = async (t) => {
  const owner = { email: `${unique('replay-closed')}@example.org`, name: 'Suite Employer' };
  const s = await open('desktop', '/post', t);
  s.expect(/ERR_FAILED|Failed to load/);
  s.expect(JOBS);
  s.expect(MY_JOBS);
  const sent = { reached: null };
  try {
    await s.signIn(owner.email, owner.name);
    await s.until(() => window.__probe().step === 'organization', 'the first step');
    await seed(s, written(`Suite Closed Replay ${unique('c')}`, { title: 'Acolyte' }), 'review');
    s.rules.push(lostAfterReaching(sent), unreadableRoles);
    await s.press('#js-next', { wait: 600 });
    await s.until(() => !document.getElementById('js-post-problem')?.hidden, 'the page to say something');
    t.eq(await sent.reached, 201, 'desktop: the role was published and the page could not tell');
    // The person finds it in another tab and closes it there.
    const made = (await myRoles(owner))[0];
    await api('POST', `/jobs/${made.id}/close`, { token: (await person(owner.email, owner.name)).token });
    await s.press('#js-next', { wait: 600 });
    await s.until(() => window.__probe().screen === 'posted', 'the role, under Roles you posted', 8000);
    t.ok(!/Published/.test(await sheetText(s)), 'desktop: Publish again, answered with the role as since closed, does not say "Published"');
    t.match(await s.text('#js-posted-status'), /^Closed on /, 'desktop: it shows the role as it is, closed, under Roles you posted');
    t.eq([(await myRoles(owner)).length, await held(s)], [1, null], 'desktop: one role, and the draft let go');
  } finally { await s.close(); }
};

/* Suspicion 2: closing dates are judged by New York's day, as the API judges them, wherever the browser is. */
GROUPS.closingDay = async (t) => {
  const s = await open('desktop', '/post', t);
  try {
    const ny = nyDay(new Date());
    const nyHour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
    // A zone whose day is not New York's now: a day ahead from 5 a.m. there, a day behind before.
    const zone = nyHour >= 5 ? 'Pacific/Kiritimati' : 'Etc/GMT+12';
    await s.page.emulateTimezone(zone);
    await s.reload();
    await s.signIn(`${unique('day')}@example.org`, 'Suite Employer');
    await s.until(() => window.__probe().step === 'organization', 'the first step');
    await seed(s, written(`Suite Day ${unique('d')}`), 'pay');
    await s.press('#js-closes-date', { wait: 200 });
    const local = await s.page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
    t.ok(local !== ny, `desktop: the browser, in ${zone}, is on another day than New York`, { local, ny });
    t.eq(await s.page.evaluate(() => document.getElementById('js-f-closes').min), ny, 'desktop: the closing date box starts at today in New York, not the browser\'s today');
    // The rule itself, at two instants: late evening on the west coast, and the next morning in Sydney.
    t.eq(await s.page.evaluate(async () => {
      const draft = await import('/src/data/draft.js');
      const lateLA = Date.parse('2026-12-11T05:30:00Z');
      const sydneyMorning = Date.parse('2026-12-10T21:00:00Z');
      return [draft.closingProblem('2026-12-10', lateLA), draft.closingProblem('2026-12-11', lateLA), draft.closingProblem('2026-12-10', sydneyMorning),
        draft.latestClosing(lateLA), draft.closingProblem('2027-12-13', lateLA)];
    }), ['Choose a closing date that hasn’t passed.', '', '', '2027-12-12', 'Choose a closing date within a year.'],
    'desktop: at 9:30 p.m. in Los Angeles a date that has passed in New York is refused; at 8 a.m. in Sydney New York\'s today is offered; a year ahead counts as the API does');
  } finally { await s.close(); }
};

/* Review on a desktop: text passing under the top of the pane fades out there, and is never shown cut in two against it. */
GROUPS.reviewTop = async (t) => {
  const s = await open('desktop', '/post', t);
  try {
    await s.signIn(`${unique('top')}@example.org`, 'Suite Employer');
    await s.until(() => window.__probe().step === 'organization', 'the first step');
    await seed(s, written(`Suite Top Chapel ${unique('t')}`, { summary: 'A long description. '.repeat(120) }), 'review');
    const band = await s.page.evaluate(() => {
      const step = document.querySelector('#js-sheet .js-step');
      let pane = step.parentElement;
      while (pane && !(/(auto|scroll)/.test(getComputedStyle(pane).overflowY) && pane.scrollHeight > pane.clientHeight)) pane = pane.parentElement;
      const title = step.querySelector('.js-role__title');
      const top = pane.getBoundingClientRect().top;
      pane.scrollTop += title.getBoundingClientRect().top - top + 6;
      const sheet = step.getBoundingClientRect();
      return { x: Math.round(sheet.left), y: Math.ceil(top), width: Math.round(sheet.width), pane: pane.id || pane.className };
    });
    await s.settle(200);
    const shot = await s.page.screenshot({ encoding: 'base64', clip: { x: band.x, y: band.y, width: band.width, height: 5 } });
    const marks = await s.page.evaluate(async (png) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height).data;
      const [r0, g0, b0] = px;
      let off = 0;
      for (let i = 0; i < px.length; i += 4) if (Math.abs(px[i] - r0) + Math.abs(px[i + 1] - g0) + Math.abs(px[i + 2] - b0) > 24) off += 1;
      return off;
    }, shot);
    t.eq(marks, 0, 'desktop: with Review\'s title scrolled half under the top of the pane, the line at its top shows none of the letters', band);
    await s.save('post-review-top');
  } finally { await s.close(); }
};

/* A reload while the session is still being restored from its cookie: the posting keeps its heading, its step and what was typed, and asks no one to sign in. */
GROUPS.reloadStep = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const s = await open(frame, '/post', t);
    try {
      await s.signIn(`${unique('reload-step')}@example.org`, 'Suite Employer');
      await s.until(() => window.__probe().step === 'organization', 'the first step');
      await s.type('#js-f-employer', 'Suite Slow Chapel');
      await s.settle(400);
      s.rules.push({ match: (url) => REFRESH.test(url), once: true, delay: 3000 });
      await s.page.reload({ waitUntil: 'load' });
      await s.until(() => document.getElementById('js')?.getAttribute('data-board') === 'ready', 'the board');
      const during = await s.page.evaluate(() => [window.__probe().step, document.getElementById('js').dataset.account,
        [...document.querySelectorAll('#js h1')].filter((h) => h.getBoundingClientRect().height > 0).map((h) => h.innerText.trim()),
        !!document.getElementById('js-devsign-email')]);
      t.eq([during[0], during[1] === 'in', during[2].includes('Post a role for free'), during[3]], ['organization', false, false, false],
        `${frame}: while the session is restored, the page is still on Organization, with no "Post a role for free" and no sign-in`, during);
      await restored(s);
      t.eq([await stepNow(s), await s.value('#js-f-employer')], ['organization', 'Suite Slow Chapel'], `${frame}: once restored, the step and what was typed are back`);
    } finally { await s.close(); }
  }
};

/* A whole posting by the keyboard alone: Tab to each field, arrows across the pills, Space for the tick, arrows and Enter in Location's rows, Enter for Next and for the step list. */
GROUPS.keys = async (t) => {
  const s = await open('desktop', '/post', t);
  const tabs = [];
  const tabTo = async (sel, max = 40) => {
    for (let i = 0; i < max; i += 1) {
      if (await s.focused() === sel) { tabs.push(i); return true; }
      await s.key('Tab', 60);
    }
    return false;
  };
  const onward = async (from) => {
    t.ok(await tabTo('#js-next'), `desktop: Tab reaches Next on ${from}`);
    await s.key('Enter', 400);
    await s.page.waitForFunction((was) => window.__probe().step !== was, { timeout: 8000 }, from).catch(() => {});
    await s.settle(150);
  };
  const owner = { email: `${unique('keys')}@example.org`, name: 'Suite Employer' };
  try {
    await s.signIn(owner.email, owner.name);
    await s.until(() => window.__probe().step === 'organization', 'the first step');
    t.ok(await tabTo('#js-f-employer'), 'desktop: Tab reaches the organization\'s name');
    await s.page.keyboard.type('Calvary Chapel of Ashburn');
    await s.settle(100);
    t.eq(await s.value('#js-f-kind'), 'Church', 'desktop: its kind is read from the name');
    await onward('organization');
    t.eq(await stepNow(s), 'role', 'desktop: Enter on Next goes on to The role');
    t.ok(await tabTo('#js-f-title'), 'desktop: Tab reaches the role\'s title');
    await s.page.keyboard.type('Youth pastor');
    const pills = await s.page.evaluate(() => [...document.querySelectorAll('[data-act="post-hours"]')].map((el) => `#${el.id}`));
    t.ok(await tabTo(pills[0]), 'desktop: Tab reaches the hours, at the first pill');
    await s.key(' ', 150);
    await s.key('ArrowRight', 150);
    t.eq([await s.focused(), await checked(s, pills[1]), await checked(s, pills[0])], [pills[1], 'true', 'false'], 'desktop: Right arrow moves the choice and the focus to the next pill');
    await s.key('ArrowLeft', 150);
    t.eq([await s.focused(), await checked(s, pills[0])], [pills[0], 'true'], 'desktop: Left arrow moves it back');
    t.ok(await tabTo('#js-f-remote'), 'desktop: Tab goes from the hours, one stop, to "The role is remote"');
    t.eq(tabs.at(-1), 1, 'desktop: the pills being one stop');
    await s.key(' ', 200);
    t.eq([await checked(s, '#js-f-remote'), await s.exists('#js-f-location'), await s.focused()], ['true', false, '#js-f-remote'],
      'desktop: Space ticks it, Location leaves the form and the tick keeps the keyboard');
    await s.key(' ', 200);
    t.eq([await checked(s, '#js-f-remote'), await s.exists('#js-f-location'), await s.focused()], ['false', true, '#js-f-remote'], 'desktop: Space again unticks it and Location is back');
    t.ok(await tabTo('#js-f-location'), 'desktop: Tab goes on to Location');
    await s.page.keyboard.type('leesburg, va');
    await rowsHold(s, 'Leesburg, VA');
    await s.key('ArrowDown', 100);
    await s.key('ArrowDown', 100);
    await s.key('Enter', 250);
    t.eq([await s.value('#js-f-location'), await s.focused(), await locationRows(s)], ['Leesburg, VA', '#js-f-location', null],
      'desktop: its rows are chosen with the arrows and Enter, the list closing and the keyboard staying in the box');
    await onward('role');
    await onward('pay');
    t.eq(await stepNow(s), 'description', 'desktop: pay left blank, Next goes on to the description');
    t.ok(await tabTo('#js-f-summary'), 'desktop: Tab reaches the description');
    await s.page.keyboard.type('Leads the youth group on Sundays and Wednesdays.');
    await onward('description');
    t.eq(await stepNow(s), 'review', 'desktop: and on to Review');
    t.ok(await tabTo('#js-goto-role'), 'desktop: the step list is in the Tab order');
    await s.key('Enter', 300);
    t.eq([await stepNow(s), await s.page.evaluate(() => document.querySelector('.js-steps [aria-current="step"]')?.innerText.replace(/\s+/g, ' ').trim())], ['role', '2 The role'],
      'desktop: Enter on a step goes to it, and the list marks it as the current step');
    t.ok(await tabTo('#js-goto-review'), 'desktop: Tab reaches Review in the list');
    await s.key('Enter', 300);
    await onward('review');
    await s.until(() => window.__probe().step === 'published', 'Published', 10000);
    t.eq((await myRoles(owner)).map((one) => [one.title, one.employer.name, one.employment]), [['Youth pastor', 'Calvary Chapel of Ashburn', pills[0].replace('#js-hours-', '')]],
      'desktop: the role is published from the keyboard alone');
    t.note(`Tab presses to each stop, in order: ${tabs.join(', ')}`);
  } finally { await s.close(); }
};


/* ── Phase 19g-P (design §17.15): a role's applications as rows, one at a time, opened and marked ── */

const MARK_OF = (jobId) => new RegExp(`/api/v1/me/jobs/${jobId}/applications/[0-9a-f-]{36}$`);

/* What the page asks of the mark route, in order: `[applicationId, body]`. */
const watchMarks = (s, jobId) => {
  const seen = [];
  s.page.on('request', (req) => {
    if (req.method() === 'PATCH' && MARK_OF(jobId).test(req.url())) seen.push([req.url().split('/').pop(), JSON.parse(req.postData() ?? 'null')]);
  });
  return seen;
};

/* The applications as the API holds them for their owner, by applicant: `[status, opened]`. */
const heldApplications = async (owner, jobId) => {
  const got = await api('GET', `/me/jobs/${jobId}/applications`, { token: (await person(owner.email, owner.name)).token });
  return Object.fromEntries((got.body?.items ?? []).map((a) => [a.applicantName, [a.status, !!a.openedAtUtc]]));
};

/* Whether each application is unopened by design §17.16's rule, which holds whether or not the API keeps the opening through a change. */
const heldUnopened = async (owner, jobId) => {
  const got = await api('GET', `/me/jobs/${jobId}/applications`, { token: (await person(owner.email, owner.name)).token });
  return Object.fromEntries((got.body?.items ?? []).map((a) => [a.applicantName,
    !a.openedAtUtc || (!!a.updatedAtUtc && Date.parse(a.openedAtUtc) < Date.parse(a.updatedAtUtc))]));
};

/* An applicant changes what they sent (PUT /me/job-applications/{id}), keeping the file. */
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

const withdrawOverApi = async (who, id) => {
  const gone = await api('DELETE', `/me/job-applications/${id}`, { token: who.token });
  if (gone.status !== 204) throw new Error(`withdrawing ${id} answered ${gone.status}`);
};

/* The rows of a role's applications as drawn: name, whether set apart as unopened, the weight of the name, and the words under it. */
const appRows = (s) => s.page.evaluate(() => [...document.querySelectorAll('.js-arow')].map((row) => ({
  name: row.querySelector('.js-arow__name').childNodes[0].textContent,
  unopened: row.classList.contains('is-unopened'),
  weight: getComputedStyle(row.querySelector('.js-arow__name')).fontWeight,
  tags: [...row.querySelectorAll('.js-arow__tag')].map((tag) => tag.innerText),
})));

const marksShown = (s) => s.page.evaluate(() => {
  const group = document.querySelector('.js-marks');
  return group && {
    role: group.getAttribute('role'), name: group.getAttribute('aria-label'),
    options: [...group.querySelectorAll('[role="radio"]')].map((one) => [one.innerText, one.getAttribute('aria-checked'), one.tabIndex]),
  };
});

const checkedMark = (s) => s.page.evaluate(() => document.querySelector('.js-marks [aria-checked="true"]')?.innerText ?? null);

const todayShort = () => new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric' }).format(new Date());

/* Design §17.15: the list sets an unopened application apart by weight; showing one marks it opened, once, and listing it never does;
   an applicant's change makes it unopened again with "Updated {day}"; "Not a fit" sinks below the rest. */
GROUPS.inbox = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const owner = { email: `${unique('rows')}@example.org`, name: 'Suite Employer' };
    const role = await publish(await person(owner.email, owner.name), roleBody(`Suite Rows ${unique('r')}`, 'Choir Director'));
    const people = {};
    const sent = {};
    for (const name of ['Ann Oldest', 'Ben Middle', 'Cara Newest']) {
      people[name] = await person(`${unique('row')}@example.org`, name);
      sent[name] = await applyOverApi(people[name], role.slug, pdfBytes(), 'cv.pdf');
      await sleep(1100);
    }
    const s = await open(frame, `/posted/${role.id}`, t);
    const patches = watchMarks(s, role.id);
    const id = (name) => sent[name].id;
    try {
      await s.signIn(owner.email, owner.name);
      await s.until('.js-arow', 'the applications');
      t.eq((await appRows(s)).map((row) => [row.name, row.unopened, row.weight, row.tags]),
        [['Cara Newest', true, '700', ['New']], ['Ben Middle', true, '700', ['New']], ['Ann Oldest', true, '700', ['New']]],
        `${f}: newest first, each unopened in bold, each carrying its mark, "New" included (design §17.16)`);
      t.eq(await s.exists('.js-app, .js-marks'), false, `${f}: the list shows no application itself and no marks`);
      await s.settle(800);
      t.eq(patches, [], `${f}: listing them marks none opened`);
      await s.save('19g-inbox-unopened');

      await s.press(`#js-arow-${id('Ben Middle')}`, { wait: 400 });
      await s.until(`#js-app-name-${id('Ben Middle')}`, 'the application');
      t.eq([(await s.probe()).address.split('?')[0], await s.text('.js-app__name'), await s.focused()],
        [`/posted/${role.id}/applications/${id('Ben Middle')}`, 'Ben Middle', `#js-app-name-${id('Ben Middle')}`],
        `${f}: a row opens its application at its own address, the keyboard on its name`);
      t.eq([await s.text('#js-app-back'), await s.text('.js-appstep__at'), await s.exists('#js-app-prev:not([disabled])'), await s.exists('#js-app-next:not([disabled])')],
        ['Choir Director', '2 of 3', true, true], `${f}: above it the way back names the role, and "2 of 3" between the previous and the next`);
      await sleep(800);
      t.eq(patches, [[id('Ben Middle'), { opened: true }]], `${f}: showing it marks it opened, once`);
      t.eq(await heldApplications(owner, role.id), { 'Cara Newest': ['new', false], 'Ben Middle': ['new', true], 'Ann Oldest': ['new', false] },
        `${f}: in the database too, and no other`);
      await s.save('19g-inbox-application');

      await s.press('#js-app-back', { wait: 400 });
      await s.until('.js-arow', 'the list again');
      t.eq((await appRows(s)).map((row) => [row.name, row.unopened, row.weight]),
        [['Cara Newest', true, '700'], ['Ben Middle', false, '400'], ['Ann Oldest', true, '700']], `${f}: back on the list, the opened one is in the plain weight`);
      t.eq(await s.focused(), `#js-arow-${id('Ben Middle')}`, `${f}: and the keyboard is on its row`);
      await s.press(`#js-arow-${id('Ben Middle')}`, { wait: 400 });
      await s.press('#js-app-next', { wait: 400 });
      await s.until(`#js-app-name-${id('Ann Oldest')}`, 'the next application');
      t.eq([await s.text('.js-appstep__at'), await s.exists('#js-app-next:not([disabled])'), await s.focused()],
        ['3 of 3', false, `#js-app-name-${id('Ann Oldest')}`], `${f}: "Next" steps to the last, whose "Next" is off, and the keyboard moves to its name`);
      await sleep(800);
      t.eq(patches.map(([one]) => one), [id('Ben Middle'), id('Ann Oldest')], `${f}: opening Ben's again sends nothing; stepping to Ann marks hers`);
      await s.back();
      await s.until(`#js-app-name-${id('Ben Middle')}`, 'Back to the application before');
      t.eq((await s.probe()).address.split('?')[0], `/posted/${role.id}/applications/${id('Ben Middle')}`,
        `${f}: Back from a stepped-to application returns to the one before (design §17.24)`);
      await s.back();
      await s.until('.js-arow', 'Back to the list');
      t.eq((await s.probe()).address.split('?')[0], `/posted/${role.id}`, `${f}: and Back again to the list`);

      // A refused "opened" says nothing and is sent again at the next showing.
      s.expect(/status of 500/);
      s.rules.push({ match: (url, req) => req.method() === 'PATCH' && MARK_OF(role.id).test(url) && /opened/.test(req.postData() ?? ''), once: true, answer: FAILED(500) });
      await s.press(`#js-arow-${id('Cara Newest')}`, { wait: 400 });
      await s.until(`#js-app-name-${id('Cara Newest')}`, 'the newest application');
      await sleep(800);
      t.eq([await s.exists('#js-mark-problem:not(:empty), [role="alert"]'), await s.focused()], [false, `#js-app-name-${id('Cara Newest')}`],
        `${f}: a refused "opened" says nothing and leaves the keyboard on the name`);
      await s.press('#js-app-back', { wait: 400 });
      await s.until('.js-arow', 'the list after the refusal');
      t.eq((await appRows(s)).find((row) => row.name === 'Cara Newest').unopened, true, `${f}: and the row stays unopened`);
      await s.press(`#js-arow-${id('Cara Newest')}`, { wait: 400 });
      await s.until(`#js-app-name-${id('Cara Newest')}`, 'the newest application again');
      await sleep(800);
      t.eq([patches.filter(([one]) => one === id('Cara Newest')).length, (await heldApplications(owner, role.id))['Cara Newest']], [2, ['new', true]],
        `${f}: showing it again sends "opened" again, and it holds`);
      await s.press('#js-app-back', { wait: 400 });
      await s.until('.js-arow', 'the list once more');

      // An applicant's change brings it back unread, with the day it changed.
      await changeOverApi(people['Ben Middle'], id('Ben Middle'), 'A changed note, sent by the suite.');
      await away(s);
      await s.until(() => document.querySelector('.js-arow.is-unopened .js-arow__tag') !== null, 'the change to be read');
      t.eq((await appRows(s)).map((row) => [row.name, row.unopened, row.tags]),
        [['Cara Newest', false, ['New']], ['Ben Middle', true, ['New', `Updated ${todayShort()}`]], ['Ann Oldest', false, ['New']]],
        `${f}: after the applicant changed it, it is unopened again and says "Updated {day}"`);
      t.eq((await heldUnopened(owner, role.id))['Ben Middle'], true, `${f}: the API holds it unopened: opened never, or before the change`);
      await s.save('19g-inbox-updated');
      await s.press(`#js-arow-${id('Ben Middle')}`, { wait: 400 });
      await s.until(`#js-app-name-${id('Ben Middle')}`, 'the changed application');
      t.eq([await s.text('.js-app__note'), await s.text('.js-app__updated')], ['A changed note, sent by the suite.', `Updated ${todayShort()}`],
        `${f}: it shows the new words and the day they changed`);
      await sleep(800);
      t.eq(patches.filter(([one]) => one === id('Ben Middle')).length, 2, `${f}: and showing the change marks it opened again`);

      // Marks in the list; "Not a fit" sinks and the rest keep their order.
      await s.press('#js-mark-contacted', { wait: 600 });
      await s.press('#js-app-back', { wait: 400 });
      await s.press(`#js-arow-${id('Cara Newest')}`, { wait: 400 });
      await s.until(`#js-app-name-${id('Cara Newest')}`, 'the newest');
      t.eq(await s.text('.js-appstep__at'), '1 of 3', `${f}: the newest is first of three`);
      await s.press('#js-mark-notAFit', { wait: 600 });
      t.eq([await s.text('.js-appstep__at'), await s.exists('#js-app-next:not([disabled])')], ['1 of 3', true],
        `${f}: marking it "Not a fit" leaves the bar's order alone while it is read, so "Next" goes on to the next`);
      await s.press('#js-app-back', { wait: 400 });
      await s.until('.js-arow', 'the list');
      t.eq((await appRows(s)).map((row) => [row.name, row.tags]),
        [['Ben Middle', ['Contacted', `Updated ${todayShort()}`]], ['Ann Oldest', ['New']], ['Cara Newest', ['Not a fit']]],
        `${f}: "Not a fit" sinks below the rest, the rest keep their order, and each row carries its mark`);
      t.eq(await heldApplications(owner, role.id), { 'Cara Newest': ['notAFit', true], 'Ben Middle': ['contacted', true], 'Ann Oldest': ['new', true] },
        `${f}: as the database holds them`);
      await s.reload();
      await s.until('.js-arow', 'the list after a reload');
      t.eq((await appRows(s)).map((row) => [row.name, row.unopened, row.tags.length]), [['Ben Middle', false, 2], ['Ann Oldest', false, 1], ['Cara Newest', false, 1]],
        `${f}: after a reload too`);
      await s.save('19g-inbox-marked');
    } finally { await s.close(); }
  }
};

/* Design §17.15: three marks saved on the press, a refusal put back and said, quick presses ending on the last, by keyboard too. */
GROUPS.marks = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const owner = { email: `${unique('marks')}@example.org`, name: 'Suite Employer' };
    const role = await publish(await person(owner.email, owner.name), roleBody(`Suite Marks ${unique('m')}`, 'Organist'));
    const sent = await applyOverApi(await person(`${unique('marked')}@example.org`, 'Mara Applicant'), role.slug, pdfBytes(), 'cv.pdf');
    const s = await open(frame, `/posted/${role.id}/applications/${sent.id}`, t);
    const patches = watchMarks(s, role.id);
    const status = async () => (await heldApplications(owner, role.id))['Mara Applicant'][0];
    try {
      await s.signIn(owner.email, owner.name);
      await s.until('.js-marks', 'the marks');
      t.eq(await marksShown(s), {
        role: 'radiogroup', name: 'Mark application from Mara Applicant',
        options: [['New', 'true', 0], ['Contacted', 'false', -1], ['Not a fit', 'false', -1]],
      }, `${f}: three one-choice pills named for the applicant, "New" chosen, one Tab stop`);
      t.eq(await shown(s, ['Save']), [], `${f}: and no Save button`);
      const near = await s.page.evaluate(() => {
        const reply = document.querySelector('.js-app__reply').getBoundingClientRect();
        const group = document.querySelector('.js-marks').getBoundingClientRect();
        const note = document.querySelector('.js-app__note');
        const pill = document.querySelector('.js-marks__opt');
        return { below: Math.round(group.top - reply.bottom), quieter: parseFloat(getComputedStyle(pill).fontSize) < parseFloat(getComputedStyle(note).fontSize) };
      });
      t.ok(near.below >= 0 && near.below <= 40 && near.quieter, `${f}: under "Reply by email", in a smaller face than the note`, near);

      await s.press('#js-mark-contacted', { wait: 800 });
      t.eq([await checkedMark(s), await status(), patches.at(-1)?.[1]], ['Contacted', 'contacted', { status: 'contacted' }], `${f}: a press saves at once`);
      await s.save('19g-marks-contacted');
      await s.reload();
      await s.until('.js-marks', 'the marks after a reload');
      t.eq(await checkedMark(s), 'Contacted', `${f}: and a reload keeps it`);

      s.expect(/status of 500/);
      s.rules.push({ match: (url, req) => req.method() === 'PATCH' && MARK_OF(role.id).test(url) && /status/.test(req.postData() ?? ''), once: true, delay: 400, answer: FAILED(500) });
      await s.press('#js-mark-notAFit', { wait: 100 });
      t.eq(await checkedMark(s), 'Not a fit', `${f}: a press shows at once, before the answer`);
      await s.until('#js-mark-problem', 'the refusal');
      t.eq([await checkedMark(s), await s.text('#js-mark-problem'), await status()], ['Contacted', 'Couldn’t save your change. Try again.', 'contacted'],
        `${f}: a refused save puts the pill back and says so`);
      await s.save('19g-marks-refused');

      // Presses made while one is on its way end on the last, on screen and in the database, the first held back so that a later one would land first.
      s.rules.push({ match: (url, req) => req.method() === 'PATCH' && MARK_OF(role.id).test(url), once: true, delay: 1500 });
      const before = patches.length;
      await s.press('#js-mark-notAFit', { wait: 30 });
      t.ok(!await s.exists('#js-mark-problem'), `${f}: a new press takes the refusal's sentence away`);
      await s.press('#js-mark-new', { wait: 30 });
      await s.press('#js-mark-notAFit', { wait: 30 });
      await s.press('#js-mark-notAFit', { wait: 30 });
      t.eq(await checkedMark(s), 'Not a fit', `${f}: quick presses show the last`);
      await sleep(2600);
      t.eq([await checkedMark(s), await status()], ['Not a fit', 'notAFit'], `${f}: and it is the last that is saved`);
      t.eq(patches.slice(before).map(([, body]) => body.status), ['notAFit'], `${f}: one request, since the last press is what the first one sent`);
      s.rules.push({ match: (url, req) => req.method() === 'PATCH' && MARK_OF(role.id).test(url), once: true, delay: 1500 });
      await s.press('#js-mark-contacted', { wait: 30 });
      await s.press('#js-mark-new', { wait: 30 });
      await sleep(3400);
      t.eq([await checkedMark(s), await status()], ['New', 'new'], `${f}: two different quick presses end on the second, on screen and in the database`);

      // By keyboard: the arrows choose, as radios do, and each choice is saved.
      await s.page.focus('#js-mark-new');
      await s.key('ArrowRight', 800);
      t.eq([await s.focused(), await checkedMark(s), await status()], ['#js-mark-contacted', 'Contacted', 'contacted'], `${f}: the right arrow chooses the next and saves it`);
      await s.key('ArrowLeft', 30);
      await s.key('ArrowLeft', 900);
      t.eq([await s.focused(), await checkedMark(s), await status()], ['#js-mark-notAFit', 'Not a fit', 'notAFit'], `${f}: the left arrow goes round`);
      await s.key('Space', 600);
      t.eq(await status(), 'notAFit', `${f}: Space on the chosen one changes nothing`);
    } finally { await s.close(); }
  }
};


/* Design §17.15: the withdrawal email's link and `/posted/{id}/applications` reach the role's applications, signed out and in; a link to an
   application that is gone says so in one line; a list open while an application is withdrawn keeps working and counts it out. */
GROUPS.gone = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const owner = { email: `${unique('gone')}@example.org`, name: 'Suite Employer' };
    const role = await publish(await person(owner.email, owner.name), roleBody(`Suite Gone ${unique('g')}`, 'Sacristan'));
    const who = {};
    const sent = {};
    for (const name of ['Wes Withdrawn', 'Kay Kept', 'Lou Later']) {
      who[name] = await person(`${unique('gone-s')}@example.org`, name);
      sent[name] = await applyOverApi(who[name], role.slug, pdfBytes(), 'cv.pdf');
      await sleep(1100);
    }
    await withdrawOverApi(who['Wes Withdrawn'], sent['Wes Withdrawn'].id);
    let mail = null;
    for (let i = 0; i < 20 && !mail; i += 1) {
      mail = (await mailbox()).find((one) => one.to === owner.email && one.subject === 'Application withdrawn: Sacristan');
      if (!mail) await sleep(500);
    }
    if (!t.ok(!!mail, `${f}: the employer is emailed about the withdrawal`)) continue;
    const goto = new URL(/https?:\/\/\S+/.exec(mail.textBody)[0]).searchParams.get('goto');
    t.eq(goto, `/posted/${role.id}/applications`, `${f}: the email links to the role's applications`);
    const listed = async (label) => {
      await s.until('.js-arow', label);
      return [(await s.probe()).address.split('?')[0], await s.text('#js-sheet .js-h1'), (await appRows(s)).map((row) => row.name)];
    };

    const s = await open(frame, `/?goto=${encodeURIComponent(goto)}`, t);
    try {
      const p = await s.probe();
      const canonical = `/posted/${role.id}`;
      t.eq([p.screen, p.step, p.address], ['posted', 'signin', canonical], `${f}: signed out, the link leads to sign-in at the role's address`);
      await s.signIn(owner.email, owner.name);
      t.eq(await listed('the applications after sign-in'), [canonical, 'Sacristan', ['Lou Later', 'Kay Kept']],
        `${f}: signing in lands on the role's applications, the withdrawn one not among them`);
      await s.goto(`/?goto=${encodeURIComponent(goto)}`);
      t.eq(await listed('the applications from the link, signed in'), [canonical, 'Sacristan', ['Lou Later', 'Kay Kept']], `${f}: signed in, the link goes straight there`);
      await s.goto(goto);
      t.eq(await listed('the address itself'), [canonical, 'Sacristan', ['Lou Later', 'Kay Kept']], `${f}: and so does the address itself`);

      await s.goto(`/posted/${role.id}/applications/${sent['Wes Withdrawn'].id}`);
      await s.until('#js-app-gone', 'the line saying it has gone');
      t.eq([await s.text('#js-app-gone'), await s.focused(), (await appRows(s)).map((row) => row.name), await s.exists('.js-app')],
        ['That application is no longer here. The applicant may have withdrawn it or deleted their account.', '#js-app-gone', ['Lou Later', 'Kay Kept'], false],
        `${f}: a link to the withdrawn application lands on the role's applications with one line, which takes the keyboard`);
      t.eq(await s.text('#js-posted-status'), 'Live on Steeple. 2 applications, newest first.', `${f}: counting the two still there`);
      await s.save('19g-gone');

      // Withdrawn while the list is open: its row still opens, and the page then finds it gone and counts it out.
      s.expect(/status of 404/);
      await withdrawOverApi(who['Lou Later'], sent['Lou Later'].id);
      await s.press(`#js-arow-${sent['Lou Later'].id}`, { wait: 300 });
      await s.until('#js-app-gone', 'the page to find it gone', 8000);
      t.eq([(await appRows(s)).map((row) => row.name), await s.text('#js-posted-status')], [['Kay Kept'], 'Live on Steeple. 1 application.'],
        `${f}: a row withdrawn while the list was open opens to "no longer here", and the role counts one`);
      if (!s.phone) {
        await s.until(() => /Live, 1 application$/.test(document.querySelector('#js-posted-role-0 .js-row__pay')?.innerText ?? ''), 'the roles to count one');
        t.eq(await s.text('#js-posted-role-0 .js-row__pay'), 'Live, 1 application', `${f}: and so does its line in "Roles you posted"`);
      }
      await s.press(`#js-arow-${sent['Kay Kept'].id}`, { wait: 300 });
      await s.until(`#js-app-name-${sent['Kay Kept'].id}`, 'the application still there');
      t.eq(await s.text('.js-appstep__at'), null, `${f}: the one left opens, with nothing to step to`);

      await withdrawOverApi(who['Kay Kept'], sent['Kay Kept'].id);
      await s.goto(`/posted/${role.id}/applications/${sent['Kay Kept'].id}`);
      await s.until('#js-app-gone', 'the line for the last one gone');
      t.eq([await s.exists('.js-arow'), /Applications appear here|No one applied/.test(await s.text('#js-sheet')), await s.focused()], [false, false, '#js-app-gone'],
        `${f}: with every application withdrawn, the link still says it has gone, with no "Applications appear here" under it`);
    } finally { await s.close(); }
  }
};


/* The hours box as drawn: label, keypad, and whether it sits between the employment pills and "The role is remote". */
const hoursBox = (s) => s.page.evaluate(() => {
  const box = document.getElementById('js-f-hours');
  if (!box) return null;
  const pills = document.getElementById('js-f-employment').getBoundingClientRect();
  const after = document.getElementById('js-f-remote').getBoundingClientRect();
  const r = box.getBoundingClientRect();
  return {
    label: document.querySelector('label[for="js-f-hours"]').innerText, inputmode: box.getAttribute('inputmode'), value: box.value,
    between: r.top > pills.bottom && r.bottom < after.top,
  };
});

const HOURS_WRONG = 'Enter a whole number from 1 to 80.';

const hoursRefused = {
  match: (url, req) => JOBS.test(url) && req.method() === 'POST', once: true,
  answer: {
    status: 422, contentType: 'application/problem+json',
    body: JSON.stringify({ type: 'about:blank', title: 'Unprocessable Entity', status: 422, detail: 'Some details are missing or need changing.', code: 'validation_failed', errors: { hoursPerWeek: [HOURS_WRONG] } }),
  },
};

const employmentFact = (s) => s.page.evaluate(() => [...document.querySelectorAll('.js-fact')].find((one) => /^Employment/.test(one.innerText))?.innerText.replace(/\s+/g, ' ').trim() ?? null);

/* Design §17.15: "Hours a week (optional)" under the employment pills for anything but Full-time; checked on the page and by the API;
   kept in the draft, filled by import, sent on publish and on an edit, shown on Review and in an edit; an older role's hours note kept. */
GROUPS.hours = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const owner = { email: `${unique('hours')}@example.org`, name: 'Suite Employer' };
    const employer = `Suite Hours ${unique('h')}`;
    const s = await open(frame, '/post', t);
    const posts = [];
    const patches = [];
    s.page.on('request', (req) => {
      if (req.method() === 'POST' && JOBS.test(req.url())) posts.push(JSON.parse(req.postData()));
      if (req.method() === 'PATCH' && ONE_JOB.test(req.url())) patches.push(JSON.parse(req.postData()));
    });
    const toReview = async () => {
      if (s.phone) { for (let i = 0; i < 3; i += 1) await next(s); } else await s.press('#js-goto-review', { wait: 300 });
      await s.until(() => window.__probe().step === 'review', 'Review');
    };
    try {
      await s.signIn(owner.email, owner.name);
      await s.until(() => window.__probe().step === 'organization', 'the first step');
      await seed(s, written(employer, { employment: 'fullTime' }), 'role');
      t.eq(await hoursBox(s), null, `${f}: Full-time asks no hours`);
      await s.press('#js-hours-partTime', { wait: 200 });
      t.eq(await hoursBox(s), { label: 'Hours a week (optional)', inputmode: 'numeric', value: '', between: true },
        `${f}: Part-time draws "Hours a week (optional)" directly under the pills, with the number keypad`);
      await s.save('19g-hours-box');
      for (const typed of ['100', '2.5', '0']) {
        await s.type('#js-f-hours', typed);
        await next(s);
        t.eq([await stepNow(s), await s.text('#js-err-hours'), await s.focused()], ['role', HOURS_WRONG, '#js-f-hours'], `${f}: "${typed}" is refused beside the box, which takes the keyboard`);
      }
      await s.save('19g-hours-wrong');
      await s.type('#js-f-hours', '20');
      t.eq(await s.exists('#js-err-hours'), false, `${f}: typing takes the sentence away`);
      await s.settle(400);
      await s.reload();
      await restored(s);
      t.eq([(await hoursBox(s))?.value, (await held(s))?.draft?.hours], ['20', '20'], `${f}: the figure is kept in the draft through a reload`);
      await s.press('#js-hours-fullTime', { wait: 200 });
      t.eq(await hoursBox(s), null, `${f}: choosing Full-time takes the box away`);
      await s.press('#js-hours-partTime', { wait: 200 });
      t.eq((await hoursBox(s))?.value, '20', `${f}: and Part-time again brings back what was typed`);
      await toReview();
      t.eq(await employmentFact(s), 'Employment Part-time, 20 hours a week', `${f}: Review prints the hours in the employment fact`);
      await s.save('19g-hours-review');

      // The API's sentence on hoursPerWeek lands at the box.
      s.expect(/status of 422/);
      s.rules.push(hoursRefused);
      await s.press('#js-next', { wait: 400 });
      await s.until(() => window.__probe().step === 'role', 'the role step');
      t.eq([await s.text('#js-err-hours'), await s.focused(), posts.at(-1)?.hoursPerWeek], [HOURS_WRONG, '#js-f-hours', 20],
        `${f}: a publish sent with 20 and refused on hoursPerWeek opens The role with the API's sentence at the box`);

      await s.press('#js-hours-fullTime', { wait: 200 });
      // The step a refused Publish opened leads back to Review in one press (E8).
      if (s.phone) await next(s); else await s.press('#js-goto-review', { wait: 300 });
      await s.until(() => window.__probe().step === 'review', 'Review again');
      t.eq(await employmentFact(s), 'Employment Full-time', `${f}: with Full-time chosen after a figure, Review prints no hours`);
      await s.press('#js-next', { wait: 400 });
      await s.until(() => window.__probe().step === 'published', 'Published', 15000);
      const made = (await myRoles(owner))[0];
      t.eq([posts.at(-1)?.employment, posts.at(-1)?.hoursPerWeek, made.hoursPerWeek], ['fullTime', null, null], `${f}: and the publish sends none`);

      // Editing the posted role: the figure is sent alone with the employment, and the edit shows it.
      await s.goto(`/post?edit=${made.id}`);
      await s.until('#js-review-role', 'Review of the edit');
      await s.press('#js-review-role', { wait: 300 });
      await s.press('#js-hours-partTime', { wait: 200 });
      await s.type('#js-f-hours', '30');
      await s.press('#js-next', { wait: 400 });
      await s.until(() => window.__probe().screen === 'posted', 'the saved role');
      t.eq([patches.at(-1), (await myRoles(owner))[0].hoursPerWeek], [{ employment: 'partTime', hoursPerWeek: 30 }, 30], `${f}: an edit sends the hours with the employment, and they are kept`);
      await s.goto(`/post?edit=${made.id}`);
      await s.until('#js-review-role', 'Review of the edit');
      t.eq(await employmentFact(s), 'Employment Part-time, 30 hours a week', `${f}: the edit's Review shows them`);
      await s.press('#js-review-role', { wait: 300 });
      t.eq((await hoursBox(s))?.value, '30', `${f}: and its role step holds them`);
      await s.save('19g-hours-edit');
    } finally { await s.close(); }

    // A page that gives a figure fills the box.
    const known = { email: `${unique('hours-import')}@example.org`, name: 'Suite Employer' };
    const org = `Suite Hours Import ${unique('i')}`;
    await publish(await person(known.email, known.name), roleBody(org, 'Earlier role'));
    const i = await open(frame, '/post', t);
    try {
      i.rules.push(importing(json(imported(org, { hoursPerWeek: 20 }))));
      await i.signIn(known.email, known.name);
      await i.until('#js-fill-open', 'the link button');
      await i.press('#js-fill-open', { wait: 200 });
      await i.type('#js-url', 'https://listing.example.org/job/director');
      await i.press('#js-import', { wait: 500 });
      await i.until(() => window.__probe().step === 'organization' && /Filled in/.test(document.getElementById('js-sheet').innerText), 'the filled steps');
      await next(i);
      await i.until(() => window.__probe().step === 'role', 'The role');
      t.eq([await checked(i, '#js-hours-partTime'), (await hoursBox(i))?.value], ['true', '20'], `${f}: an imported page's figure fills "Hours a week"`);
    } finally { await i.close(); }
  }

  // An older role's hours note is kept through an edit that changes something else.
  const owner = { email: `${unique('hours-note')}@example.org`, name: 'Suite Employer' };
  const made = await publish(await person(owner.email, owner.name), roleBody(`Suite Hours Note ${unique('n')}`, 'Pianist', {
    employment: 'partTime', hoursPerWeek: 25, hoursNote: 'Sundays and Thursday rehearsals.',
  }));
  const s = await open('desktop', `/post?edit=${made.id}`, t);
  const patches = [];
  s.page.on('request', (req) => { if (req.method() === 'PATCH' && ONE_JOB.test(req.url())) patches.push(JSON.parse(req.postData())); });
  try {
    await s.signIn(owner.email, owner.name);
    await s.until('#js-review-role', 'Review of the edit');
    t.eq(await employmentFact(s), 'Employment Part-time, 25 hours a week “Sundays and Thursday rehearsals.”', 'desktop: Review shows the figure and the older note');
    await s.press('#js-review-role', { wait: 300 });
    await s.type('#js-f-title', 'Pianist and organist');
    await s.press('#js-next', { wait: 400 });
    await s.until(() => window.__probe().screen === 'posted', 'the saved role');
    const now = (await myRoles(owner))[0];
    t.eq([patches, now.hoursNote, now.hoursPerWeek], [[{ title: 'Pianist and organist' }], 'Sundays and Thursday rehearsals.', 25],
      'desktop: a title change sends the title alone, and the hours and their note stay');
  } finally { await s.close(); }
};

/* Design §17.16: the marks say they are the owner's alone and a press is seen to take; every row carries its mark; an application is
   unopened when it was never opened or was changed since, whether or not the API keeps the opening through the change. */
GROUPS.marksSaid = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const owner = { email: `${unique('said')}@example.org`, name: 'Suite Employer' };
    const role = await publish(await person(owner.email, owner.name), roleBody(`Suite Said ${unique('s')}`, 'Organist'));
    const sent = {};
    for (const name of ['Ida Earlier', 'Jo Later']) {
      sent[name] = await applyOverApi(await person(`${unique('said-a')}@example.org`, name), role.slug, pdfBytes(), 'cv.pdf');
      await sleep(1100);
    }
    const s = await open(frame, `/posted/${role.id}`, t);
    const patches = watchMarks(s, role.id);
    try {
      await s.signIn(owner.email, owner.name);
      await s.until('.js-arow', 'the applications');
      t.eq((await appRows(s)).map((row) => [row.name, row.unopened, row.tags]), [['Jo Later', true, ['New']], ['Ida Earlier', true, ['New']]],
        `${f}: a row for a New application reads "New", its weight still saying it is unopened`);
      await s.save('19h-rows-new');
      await s.press(`#js-arow-${sent['Jo Later'].id}`, { wait: 400 });
      await s.until('.js-marks', 'the marks');
      const said = await s.page.evaluate(() => {
        const group = document.querySelector('.js-marks');
        const who = document.getElementById(group.getAttribute('aria-describedby') ?? '');
        const row = group.parentElement;
        const g = group.getBoundingClientRect();
        const w = who?.getBoundingClientRect();
        const size = (el) => parseFloat(getComputedStyle(el).fontSize);
        return {
          name: group.getAttribute('aria-label'), text: who?.innerText ?? null, shown: !!who?.checkVisibility(),
          alone: who?.parentElement === row && [...row.children].filter((el) => !el.classList.contains('js-sr')).length === 2,
          beside: !!w && ((Math.abs((w.top + w.bottom) / 2 - (g.top + g.bottom) / 2) <= 3 && w.left >= g.right && w.left - g.right <= 24)
            || (w.top >= g.bottom && w.top - g.bottom <= 12 && Math.abs(w.left - g.left) <= 2)),
          last: !row.nextElementSibling,
          smaller: size(who) < size(document.querySelector('.js-app__note')),
        };
      });
      t.eq([said.name, said.text], ['Mark application from Jo Later', 'Only you see this'], `${f}: the marks keep their name and are described by "Only you see this"`);
      t.ok(said.shown && said.alone && said.beside && said.last && said.smaller,
        `${f}: which is drawn beside the three pills, in a row holding nothing else, smaller than the note`, said);
      const looks = () => s.page.evaluate(() => {
        const look = (el) => { const st = getComputedStyle(el); return [st.backgroundColor, st.color]; };
        const probe = document.createElement('div');
        probe.className = 'js-seg';
        probe.innerHTML = '<button type="button" class="js-seg__opt" role="radio" aria-checked="true">a</button>';
        document.querySelector('.js-app').append(probe);
        const employment = look(probe.firstChild);
        probe.remove();
        const pill = document.querySelector('.js-marks__opt');
        const resume = document.querySelector('[id^="js-resume-"]');
        const size = (el) => parseFloat(getComputedStyle(el).fontSize);
        return {
          chosen: look(document.querySelector('.js-marks__opt[aria-checked="true"]')),
          others: [...document.querySelectorAll('.js-marks__opt[aria-checked="false"]')].map(look),
          employment,
          quieter: {
            pill: size(pill), note: size(document.querySelector('.js-app__note')), resume: size(resume),
            group: Math.round(document.querySelector('.js-marks').getBoundingClientRect().height), button: Math.round(resume.getBoundingClientRect().height),
          },
        };
      });
      let look = await looks();
      t.eq(look.chosen, look.employment, `${f}: the chosen mark is filled as a chosen employment pill is`);
      t.ok(look.others.every(([fill, ink]) => fill !== look.chosen[0] && ink !== look.chosen[1]), `${f}: and differs from the others by that fill and ink`, look);
      const q = look.quieter;
      t.ok(q.pill < q.note && q.pill < q.resume && q.group <= q.button + 2, `${f}: the pills stay quieter than the note and the résumé: a smaller face, the group no taller than its button`, q);
      s.rules.push({ match: (url, req) => req.method() === 'PATCH' && MARK_OF(role.id).test(url), once: true, delay: 1200 });
      await s.press('#js-mark-contacted', { wait: 60 });
      look = await looks();
      t.eq([await checkedMark(s), look.chosen], ['Contacted', look.employment], `${f}: a press fills its pill at once, before the answer`);
      await sleep(1500);
      await s.save('19h-marks-labelled');
      await s.press('#js-app-back', { wait: 400 });
      await s.until('.js-arow', 'the list');
      t.eq((await appRows(s)).map((row) => [row.name, row.unopened, row.tags]), [['Jo Later', false, ['Contacted']], ['Ida Earlier', true, ['New']]],
        `${f}: back on the list each row carries its mark`);

      // The API is being changed to keep the opening through an applicant's change; its answers are given here in that shape.
      const token = (await person(owner.email, owner.name)).token;
      const real = (await api('GET', `/me/jobs/${role.id}/applications`, { token })).body;
      const at = (ms) => new Date(Date.now() + ms).toISOString();
      const kept = {
        'Ida Earlier': { openedAtUtc: at(-7200e3), updatedAtUtc: at(-600e3) },
        'Jo Later': { openedAtUtc: at(-60e3), updatedAtUtc: at(-3600e3) },
      };
      const items = real.items.map((a) => ({ ...a, ...kept[a.applicantName] }));
      const LIST = new RegExp(`/api/v1/me/jobs/${role.id}/applications$`);
      s.rules.push({ match: (url, req) => req.method() === 'GET' && LIST.test(url), answer: json({ ...real, items }) });
      s.rules.push({
        match: (url, req) => req.method() === 'PATCH' && MARK_OF(role.id).test(url) && /opened/.test(req.postData() ?? ''), once: true,
        answer: json({ ...items.find((a) => a.applicantName === 'Ida Earlier'), openedAtUtc: at(0) }),
      });
      await s.reload();
      await s.until('.js-arow', 'the list as the changed API answers');
      t.eq((await appRows(s)).map((row) => [row.name, row.unopened, row.weight]), [['Jo Later', false, '400'], ['Ida Earlier', true, '700']],
        `${f}: with the opening kept, one changed since it was opened is bold, one opened since its change is not`);
      const before = patches.length;
      await s.press(`#js-arow-${sent['Jo Later'].id}`, { wait: 400 });
      await s.until('.js-marks', 'Jo again');
      await sleep(700);
      t.eq(patches.slice(before), [], `${f}: showing one opened since its change sends nothing`);
      await s.press('#js-app-next', { wait: 400 });
      await s.until(`#js-app-name-${sent['Ida Earlier'].id}`, 'Ida');
      await sleep(700);
      t.eq(patches.slice(before), [[sent['Ida Earlier'].id, { opened: true }]], `${f}: showing one changed since it was opened sends "opened", once`);
      await s.press('#js-app-back', { wait: 400 });
      await s.until('.js-arow', 'the list once more');
      t.eq((await appRows(s)).map((row) => [row.name, row.unopened]), [['Jo Later', false], ['Ida Earlier', false]], `${f}: and it is plain on the list after`);
    } finally { await s.close(); }
  }
};

/* Design §17.16: Review's blocks are headed by their steps' names with "Edit" beside each; "Edit" goes where the old link went, the keyboard on the step's title. */
GROUPS.reviewHeads = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const employer = `Suite Heads ${unique('h')}`;
    const s = await open(frame, '/post', t);
    try {
      await s.signIn(`${unique('heads')}@example.org`, 'Suite Employer');
      await s.until(() => window.__probe().step === 'organization', 'the first step');
      await seed(s, written(employer, { about: 'A parish in Leesburg.', website: 'https://example.org', tradition: 'Anglican (ACNA)', payMin: '40000' }), 'review');
      reviewHeads(t, f, await editPlaces(s));
      t.eq(await shown(s, REVIEW_EDITS), [], `${f}: the "Edit the …" links are gone`);
      t.eq(await s.page.evaluate(() => [...document.querySelectorAll('.js-step h1, .js-step h2, .js-step h3')].map((h) => h.tagName + ' ' + h.innerText.trim())),
        ['H1 Review', 'H2 The role', 'H3 Verger', 'H2 Pay and dates', 'H2 Description', 'H2 Organization', `H3 ${employer}`],
        `${f}: the step names head the blocks, the role and the organization under them`);
      await s.save('19h-review-heads');
      for (const [target, step] of [['pay', 'Pay and dates'], ['organization', 'Organization'], ['description', 'Description'], ['role', 'The role']]) {
        await s.press(`#js-review-${target}`, { wait: 300 });
        t.eq([await stepNow(s), await s.text('#js-step-title'), await s.focused()], [target, step, '#js-step-title'], `${f}: "Edit" beside ${step} opens it, the keyboard on its title`);
        await s.back();
        await s.until('#js-review-pay', 'Review again');
      }
    } finally { await s.close(); }
  }
};

/* Design §17.16: "Draft saved" once something typed has been kept, said once to a screen reader, never on a form untouched, never moving anything. */
GROUPS.draftSaved = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const owner = { email: `${unique('saved')}@example.org`, name: 'Suite Employer' };
    const s = await open(frame, '/post', t);
    const listen = () => s.page.evaluate(() => {
      window.__said = [];
      new MutationObserver((list) => {
        for (const change of list) {
          const live = (change.target.nodeType === 1 ? change.target : change.target.parentElement)?.closest('[role="status"].js-saved');
          if (live?.textContent.trim() && live.checkVisibility()) window.__said.push([live.id, live.textContent.trim(), JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('steeple-jobs-draft-3:'))) ?? 'null')?.draft?.employer]);
        }
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    const status = () => s.page.evaluate(() => [...document.querySelectorAll('.js-saved')].filter((el) => el.checkVisibility() && el.textContent.trim())
      .map((el) => ({ id: el.id, text: el.textContent.trim() })));
    const place = () => s.page.evaluate(() => {
      const r = (sel) => { const el = document.querySelector(sel); if (!el?.checkVisibility()) return null; const b = el.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.left), Math.round(b.height)]; };
      return {
        title: r('#js-step-title'), name: r('#js-f-employer'), count: r('#js-step-count'), steps: r('.js-steps'), saved: r('#js-saved-count') ?? r('#js-saved-steps'),
        form: r('#js-head .js-office__title'),
        toRight: (() => {
          const said = document.getElementById('js-saved-steps');
          const head = document.getElementById('js-head');
          if (!said?.checkVisibility()) return null;
          return Math.round(head.getBoundingClientRect().right - parseFloat(getComputedStyle(head).paddingRight) - said.getBoundingClientRect().right);
        })(),
        baselines: (() => {
          const line = (sel) => {
            const el = document.querySelector(sel);
            if (!el?.checkVisibility() || !el.textContent.trim()) return null;
            // A line of text's box is the font's ascent and descent, so its baseline is the descent above its foot.
            const range = document.createRange();
            range.selectNodeContents(el);
            const pen = document.createElement('canvas').getContext('2d');
            pen.font = getComputedStyle(el).font;
            return Math.round(range.getClientRects()[0].bottom - pen.measureText(el.textContent.trim()).fontBoundingBoxDescent);
          };
          return [line('#js-head .js-office__title'), line('#js-saved-steps')];
        })(),
      };
    });
    try {
      await s.signIn(owner.email, owner.name);
      await s.until(() => window.__probe().step === 'organization', 'the first step');
      await listen();
      await s.settle(900);
      t.eq(await status(), [], `${f}: nothing is said on a blank form`);
      const was = await place();
      await s.type('#js-f-employer', 'Suite Saved Chapel');
      await s.settle(600);
      const where = s.phone ? 'js-saved-count' : 'js-saved-steps';
      t.eq(await status(), [{ id: where, text: 'Draft saved' }], `${f}: "Draft saved" once a typed name has been kept, ${s.phone ? 'beside "Step 1 of 5"' : 'beside "Post a role"'}`);
      t.eq(await s.page.evaluate(() => window.__said), [[where, 'Draft saved', 'Suite Saved Chapel']], `${f}: said once, politely, and only after the tab held the name`);
      const now = await place();
      t.eq([now.title, now.name, now.count, now.steps, now.form], [was.title, was.name, was.count, was.steps, was.form], `${f}: nothing moved when it came`, { was, now });
      t.ok(s.phone ? Math.abs(now.saved[0] - now.count[0]) <= 2 && now.saved[1] > now.count[1]
        : now.saved[0] + now.saved[2] <= now.steps[0] && now.saved[1] > now.form[1] + 120 && Math.abs(now.baselines[0] - now.baselines[1]) <= 3 && Math.abs(now.toRight) <= 2,
        `${f}: ${s.phone ? 'on the line of "Step 1 of 5", at its right' : 'with the form\'s title, "Post a role", on its line at the column\'s right, above the steps (design §17.17)'}`, now);
      await s.save('19h-draft-saved');
      await s.type('#js-f-about', 'A congregation of about 300.');
      await s.settle(600);
      t.eq((await s.page.evaluate(() => window.__said)).length, 1, `${f}: more typing says nothing more`, await s.page.evaluate(() => window.__said));
      await s.reload();
      await restored(s);
      await listen();
      t.eq(await status(), [{ id: where, text: 'Draft saved' }], `${f}: a reload shows it at once`);
      await next(s);
      await s.until(() => window.__probe().step === 'role', 'The role');
      t.eq(await status(), [{ id: where, text: 'Draft saved' }], `${f}: and the next step keeps it`);
      await s.type('#js-f-title', 'Organist');
      await s.settle(600);
      t.eq(await s.page.evaluate(() => window.__said), [], `${f}: without saying it again`);
      await s.save('19h-draft-saved-role');
      const role = await publish(await person(owner.email, owner.name), roleBody(`Suite Saved ${unique('e')}`, 'Sexton'));
      await s.goto(`/post?edit=${role.id}`);
      await s.until('#js-review-role', 'the edit');
      await s.press('#js-review-role', { wait: 300 });
      await s.type('#js-f-title', 'Sexton and verger');
      await s.settle(600);
      t.eq([await status(), await s.exists('.js-saved')], [[], false], `${f}: an edit, saved only by "Save changes", says nothing of a draft`);
    } finally { await s.close(); }
  }
};

/* Round 5: Enter or a tap on a suggestion never moves the page, on a phone or on desktop, in any of the form's three lists. */
GROUPS.comboScroll = async (t) => {
  for (const frame of ['phone', 'desktop']) {
    const f = frame;
    const s = await open(frame, '/post', t);
    const at = () => s.page.evaluate(() => Math.round(window.scrollY + document.getElementById('js-sheet').scrollTop));
    const choose = async (box, typed, how, want) => {
      await s.type(box, typed);
      const before = await at();
      if (how === 'Enter') await s.key('Enter', 400);
      else await s.press(`${box}-opt-0`, { scroll: false, wait: 400 });
      t.eq([await s.value(box), await at()], [want, before], `${f}: ${how} on "${want}" in ${box.slice(6)} leaves the page where it was`);
    };
    try {
      await s.signIn(`${unique('scroll')}@example.org`, 'Suite Employer');
      await s.until(() => window.__probe().step === 'organization', 'the first step');
      await s.type('#js-f-employer', 'Suite Scroll Fellowship');
      await choose('#js-f-tradition', 'calv', 'Enter', 'Calvary Chapel');
      if (s.phone) t.ok(await at() > 0, `${f}: (the list had scrolled its question to the top)`, await at());
      await choose('#js-f-tradition', 'bap', 'tap', 'Baptist');
      await choose('#js-f-kind', 'chur', 'Enter', 'Church');
      await choose('#js-f-kind', 'sch', 'tap', 'Christian school, K–6');
      await s.save('19h-combo-after-enter');
      await s.page.evaluate(() => window.scrollTo(0, 0));
      await s.settle(120);
      t.eq(await s.page.evaluate(() => document.getElementById('js-sheet').style.minHeight), '', `${f}: scrolled back to the top, the page is its own height again`);
      await choose('#js-f-kind', 'chur', 'Enter', 'Church');
      await next(s);
      await s.until(() => window.__probe().step === 'role', 'The role');
      await s.type('#js-f-title', 'Verger');
      await choose('#js-f-roleType', 'past', 'Enter', 'Senior pastor');
      await choose('#js-f-roleType', 'wor', 'tap', 'Worship and music');
    } finally { await s.close(); }
  }
};

/* Round 5 (Opus, desktop frames 8 and 9): the link above the first step is never cut by the top bar's edge as the step scrolls under it. */
GROUPS.fillCut = async (t) => {
  const f = 'desktop';
  const s = await open(f, '/post', t);
  try {
    await s.signIn(`${unique('cut')}@example.org`, 'Suite Employer');
    await s.until(() => window.__probe().step === 'organization', 'the first step');
    await s.type('#js-f-employer', 'Suite Cut Fellowship');
    // A window short enough that the first step scrolls.
    await s.page.setViewport({ width: 1440, height: 560, deviceScaleFactor: 1 });
    await s.settle(200);
    const sweep = async (dy) => {
      const seen = [];
      for (let i = 0; i < 80; i += 1) {
        const one = await s.page.evaluate(() => {
          const sheet = document.getElementById('js-sheet');
          const link = document.querySelector('.js-fill');
          const edge = Math.max(sheet.getBoundingClientRect().top, document.getElementById('js-top').getBoundingClientRect().bottom);
          const r = link.getBoundingClientRect();
          return { y: Math.round(sheet.scrollTop), drawn: Number(getComputedStyle(link).opacity) > 0 && link.checkVisibility(), top: r.top - edge, bottom: r.bottom - edge };
        });
        seen.push(one);
        if ((dy > 0 && one.y >= (await s.page.evaluate(() => { const el = document.getElementById('js-sheet'); return el.scrollHeight - el.clientHeight; })) - 1) || (dy < 0 && one.y <= 0)) break;
        await s.page.mouse.wheel({ deltaY: dy });
        await s.settle(30);
      }
      return seen;
    };
    await s.page.mouse.move(900, 500);
    const down = await sweep(7);
    const up = await sweep(-7);
    const all = down.concat(up);
    const cut = all.filter((one) => one.drawn && one.top < -0.5);
    t.ok(down.length > 4 && down.at(-1).y > 20, `${f}: the step scrolls under the bar (to ${down.at(-1).y}px in ${down.length} wheel turns)`, down.at(-1));
    t.eq(cut.map((one) => one.y), [], `${f}: at no scroll position is the link drawn with its top under the bar's edge`);
    t.ok(all.some((one) => one.drawn && one.top >= 0) && all.some((one) => !one.drawn), `${f}: it is drawn whole at the top and gone once it would be cut`);
    await s.page.evaluate(() => { document.getElementById('js-sheet').scrollTop = 1e6; });
    await s.settle(120);
    await s.save('19h-fill-gone');
    await s.page.focus('#js-f-employer');
    await s.page.keyboard.down('Shift');
    await s.key('Tab', 200);
    await s.page.keyboard.up('Shift');
    t.eq([await s.focused(), await s.inView('#js-fill-open'), Number(await s.page.evaluate(() => getComputedStyle(document.querySelector('.js-fill')).opacity))],
      ['#js-fill-open', true, 1], `${f}: Shift+Tab from the name reaches it, drawn whole`);
  } finally { await s.close(); }
};

/* ── Phase 19i-P: round 6 on the employer's side (design §17.17) ── */

/* Each field §16.8 gives a step, as Review prints it for a role that states everything, and the box that asks for it on that step. */
const FIELDS_ON_REVIEW = [
  ['title', 'role', { in: '.js-role__title', says: 'Verger' }, '#js-f-title'],
  ['place', 'role', { fact: 'Location', says: '25 W Market St, Leesburg' }, '#js-f-location'],
  ['employment', 'role', { fact: 'Employment', says: 'Part-time, 20 hours a week' }, '#js-f-employment'],
  ['hoursPerWeek', 'role', { fact: 'Employment', says: '20 hours a week' }, '#js-f-hours'],
  ['hoursNote', 'role', { fact: 'Employment', says: '“Sundays and two weekday evenings”' }, '#js-f-employment'],
  ['pay', 'pay', { fact: 'Pay', says: '$40,000 to $45,000 a year' }, '#js-pay-min'],
  ['housing', 'pay', { fact: 'Housing', says: 'Provided' }, '#js-f-housing'],
  ['closingDate', 'pay', { fact: 'Closes' }, '#js-f-closes-choice'],
  ['summary', 'description', { in: '.js-role__body', says: 'The verger keeps the church ready for worship.' }, '#js-f-summary'],
  ['organization.name', 'organization', { in: '#js-review-org-name' }, '#js-f-employer'],
  ['organization.kind', 'organization', { in: '#js-review-org-kind', says: 'Church' }, '#js-f-kind'],
  ['organization.tradition', 'organization', { fact: 'Tradition', says: 'Anglican (ACNA)' }, '#js-f-tradition'],
  ['organization.website', 'organization', { in: '.js-role__site', says: 'steps.example.org' }, '#js-f-website'],
  ['organization.about', 'organization', { in: '.js-review__block--about', says: 'A parish of about 120 on a Sunday.' }, '#js-f-about'],
];

/* Design §17.17: Review grouped by step. Field by field, it is printed under one heading, the heading of the step that asks for it
   (§16.8), and that heading's Edit opens the step with the field's box on it. Every fact is one the role page prints, in its words. */
GROUPS.reviewSteps = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const employer = `Suite Steps ${unique('st')}`;
    const s = await open(frame, '/post', t);
    try {
      await s.signIn(`${unique('steps')}@example.org`, 'Suite Employer');
      await s.until(() => window.__probe().step === 'organization', 'the first step');
      await seed(s, written(employer, {
        employment: 'partTime', hours: '20', hoursNote: 'Sundays and two weekday evenings', payMin: '40000', payMax: '45000',
        location: { label: '25 W Market St, Leesburg, VA 20176', addressLine: '25 W Market St', town: 'Leesburg', state: 'VA', postcode: '20176', lat: 39.1154, lng: -77.5653 },
        locationText: '25 W Market St, Leesburg, VA 20176',
        housing: true, closesOnDate: true, closes: daysOn(30), tradition: 'Anglican (ACNA)', website: 'https://steps.example.org',
        about: 'A parish of about 120 on a Sunday.', summary: 'The verger keeps the church ready for worship.',
      }), 'review');
      const places = await s.page.evaluate((fields, name) => fields.map(([field, , where]) => {
        const blocks = [...document.querySelectorAll('.js-review__block')];
        let el = null;
        if (where.fact) {
          const row = [...document.querySelectorAll('.js-role--preview .js-fact')].find((one) => one.querySelector('dt').textContent.trim() === where.fact);
          el = row && (!where.says || row.querySelector('dd').textContent.includes(where.says)) ? row : null;
        } else {
          el = [...document.querySelectorAll('.js-role--preview ' + where.in)].find((one) => one.textContent.includes(where.says ?? name)) ?? null;
        }
        const block = el?.closest('.js-review__block');
        return [field, block ? block.querySelector('.js-review__bar .js-edit').getAttribute('data-step') : null, blocks.filter((one) => one.contains(el)).length];
      }), FIELDS_ON_REVIEW, employer);
      t.eq(places, FIELDS_ON_REVIEW.map(([field, step]) => [field, step, 1]), `${f}: every field of design §16.8 is printed under the heading of the step that asks for it, and under no other`);
      const facts = await factsByBlock(s);
      t.eq(facts.flatMap((block) => block.facts.filter(([label]) => FACT_OWNER[label] !== block.step).map(([label]) => [block.step, label])), [],
        `${f}: no fact sits under another step's heading`, facts);
      const page = await s.page.evaluate(() => [...document.querySelectorAll('.js-role--preview .js-fact dt')].map((dt) => dt.textContent.trim()));
      t.eq(page, ['Location', 'Employment', 'Pay', 'Closes', 'Housing', 'Tradition'],
        `${f}: the role page's facts, each printed once, in the role page's order within each block`);
      const apart = await s.page.evaluate(() => {
        const gap = (above, below) => Math.round(document.querySelector(below).getBoundingClientRect().top - document.querySelector(above).getBoundingClientRect().bottom);
        return { role: gap('.js-review__block--head .js-role__who', '.js-review__block--head .js-facts'), organization: gap('#js-review-org-kind', '.js-review__block--about .js-facts') };
      });
      t.ok(apart.role >= 8 && apart.organization >= 2, `${f}: a block's facts stand apart from the lines above them`, apart);
      await s.save('19i-review-steps');
      await s.page.evaluate(() => { window.scrollTo(0, 1e6); document.getElementById('js-sheet').scrollTop = 1e6; });
      await s.settle(80);
      await s.save('19i-review-steps-foot');
      for (const [field, step, , box] of FIELDS_ON_REVIEW) {
        await s.press(`#js-review-${step}`, { wait: 300 });
        t.eq([await stepNow(s), await s.exists(box)], [step, true], `${f}: ${field}: the Edit of the heading it is printed under opens ${step}, where ${box} asks for it`);
        await s.back();
        await s.until('#js-review-pay', 'Review again');
      }
      // A remote role: "Workplace" stands where Location did, under the same heading, and the role names no town.
      await s.press('#js-review-role', { wait: 300 });
      await s.press('#js-f-remote', { wait: 200 });
      if (s.phone) await next(s); else await s.press('#js-goto-review', { wait: 300 });
      await s.until(() => window.__probe().step === 'review', 'Review');
      t.eq([(await factsByBlock(s))[0].facts.map(([label, says]) => (label === 'Workplace' ? `${label}: ${says}` : label)), await s.text('.js-role--preview .js-role__who')],
        [['Workplace: Remote', 'Employment'], `${employer}. Remote.`], `${f}: isRemote: ticked, Review prints "Workplace, Remote" under The role, with no Location and no head office`);
    } finally { await s.close(); }
  }
};

/* Design §17.17: a mark's label says "Saved." once the API has taken the mark (200) and never for a refused one; it is said to a screen
   reader once per save; the label's room does not change. */
GROUPS.markSaved = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const owner = { email: `${unique('saved')}@example.org`, name: 'Suite Employer' };
    const role = await publish(await person(owner.email, owner.name), roleBody(`Suite Saved ${unique('m')}`, 'Organist'));
    const sent = await applyOverApi(await person(`${unique('saved-a')}@example.org`, 'Jo Marked'), role.slug, pdfBytes(), 'cv.pdf');
    const s = await open(frame, `/posted/${role.id}`, t);
    const answered = [];
    s.page.on('response', (res) => {
      if (res.request().method() === 'PATCH' && MARK_OF(role.id).test(res.url()) && /status/.test(res.request().postData() ?? '')) answered.push(res.status());
    });
    const label = () => s.page.evaluate(() => {
      const who = document.getElementById(document.querySelector('.js-marks').getAttribute('aria-describedby'));
      const r = (el) => { const b = el.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
      return { says: who.innerText.replace(/\s+/g, ' ').trim(), row: r(who.parentElement), group: r(document.querySelector('.js-marks')), who: r(who) };
    });
    const heard = () => s.page.evaluate(() => window.__said.map((one) => one.words));
    try {
      await s.signIn(owner.email, owner.name);
      await s.until('.js-arow', 'the applications');
      await s.press(`#js-arow-${sent.id}`, { wait: 400 });
      await s.until('.js-marks', 'the marks');
      await s.page.evaluate(() => {
        window.__said = [];
        new MutationObserver(() => {
          const live = document.getElementById('js-mark-said');
          const words = live?.textContent.trim();
          if (words && live.getAttribute('role') === 'status' && window.__said.at(-1)?.node !== live) window.__said.push({ node: live, words });
        }).observe(document.body, { subtree: true, childList: true, characterData: true });
      });
      const before = await label();
      t.eq(before.says, 'Only you see this', `${f}: before any press the label reads "Only you see this"`);
      s.rules.push({ match: (url, req) => req.method() === 'PATCH' && MARK_OF(role.id).test(url) && /status/.test(req.postData() ?? ''), once: true, delay: 1200 });
      await s.press('#js-mark-contacted', { wait: 400 });
      t.eq([await checkedMark(s), (await label()).says, answered.length, (await heard()).length], ['Contacted', 'Only you see this', 0, 0],
        `${f}: while the save is out the pill is filled and the label claims nothing`);
      await s.until(() => document.getElementById('js-marks-who')?.innerText.replace(/\s+/g, ' ').trim() === 'Saved. Only you see this.', 'the save to answer', 6000);
      const saved = await label();
      t.eq([saved.says, answered], ['Saved. Only you see this.', [200]], `${f}: once the API answers 200, the label reads "Saved. Only you see this."`);
      t.eq([saved.row, saved.group, saved.who], [before.row, before.group, before.who], `${f}: and nothing moves: the row, the pills and the label keep their boxes`, { before, saved });
      await s.settle(700);
      t.eq(await heard(), ['Saved.'], `${f}: a screen reader hears "Saved." once, politely, after the answer`);
      await s.save('19i-mark-saved');
      s.expect(/status of 500/);
      s.rules.push({ match: (url, req) => req.method() === 'PATCH' && MARK_OF(role.id).test(url) && /status/.test(req.postData() ?? ''), once: true, answer: FAILED(500) });
      await s.press('#js-mark-notAFit', { wait: 200 });
      await s.until('#js-mark-problem', 'the refusal');
      const refused = await label();
      t.eq([await checkedMark(s), await s.text('#js-mark-problem'), refused.says], ['Contacted', 'Couldn’t save your change. Try again.', 'Only you see this'],
        `${f}: a refused save puts the pill back and says so, and the label claims no save`);
      t.eq([refused.group, refused.who], [before.group, before.who], `${f}: the pills and the label still where they were`);
      await s.settle(400);
      t.eq((await heard()).length, 1, `${f}: and nothing more is said to a screen reader`);
      await s.save('19i-mark-refused');
      await s.press('#js-mark-new', { wait: 200 });
      await s.until(() => document.getElementById('js-marks-who')?.innerText.replace(/\s+/g, ' ').trim() === 'Saved. Only you see this.', 'the next save', 6000);
      await s.settle(500);
      t.eq([await checkedMark(s), answered.at(-1), await heard()], ['New', 200, ['Saved.', 'Saved.']],
        `${f}: the next save is saved and said again, once`);
      const stored = (await api('GET', `/me/jobs/${role.id}/applications`, { token: (await person(owner.email, owner.name)).token })).body.items[0].status;
      t.eq(stored, 'new', `${f}: and the API holds the last mark`);
    } finally { await s.close(); }
  }
};

/* Design §17.17: the link that fills the form from another posting, offered on a new role's first step alone, wrapping well on a phone. */
GROUPS.fillOffer = async (t) => {
  for (const frame of ['phone', 'desktop']) {
    const f = frame;
    const owner = { email: `${unique('offer')}@example.org`, name: 'Suite Employer' };
    const s = await open(frame, '/post', t);
    try {
      await s.signIn(owner.email, owner.name);
      await s.until(() => window.__probe().step === 'organization', 'the first step');
      const drawn = await s.page.evaluate(() => {
        const button = document.getElementById('js-fill-open');
        const range = document.createRange();
        range.selectNodeContents(button);
        const lines = [...range.getClientRects()].reduce((all, one) => {
          const at = all.find((line) => Math.abs(line.top - one.top) < 4);
          if (at) { at.left = Math.min(at.left, one.left); at.right = Math.max(at.right, one.right); } else all.push({ top: one.top, left: one.left, right: one.right });
          return all;
        }, []);
        const count = document.getElementById('js-step-count');
        const under = (count.checkVisibility() ? count : document.getElementById('js-step-title')).getBoundingClientRect();
        const size = parseFloat(getComputedStyle(button).fontSize);
        const widths = lines.map((line) => line.right - line.left);
        return {
          lines: lines.length, inside: lines.every((line) => line.left >= 12 && line.right <= window.innerWidth - 12),
          even: Math.min(...widths) / Math.max(...widths), leading: lines.length > 1 ? (lines[1].top - lines[0].top) / size : null,
          clear: Math.round(under.top - button.getBoundingClientRect().bottom),
        };
      });
      t.eq(await s.text('#js-fill-open'), FILL_SAYS, `${f}: the first step offers "${FILL_SAYS}"`);
      t.ok(s.phone ? drawn.lines === 2 && drawn.even > 0.6 && drawn.leading >= 1.35 : drawn.lines === 1, s.phone
        ? `${f}: at 390 wide it wraps to two lines of even length, with room between them` : `${f}: on one line`, drawn);
      t.ok(drawn.inside && drawn.clear >= 4, `${f}: inside the page, clear of ${s.phone ? '"Step 1 of 5"' : 'the heading'} under it`, drawn);
      await s.save('19i-fill-offer');
      await s.type('#js-f-employer', 'Suite Offer Chapel');
      await next(s);
      await s.until(() => window.__probe().step === 'role', 'The role');
      const absent = [[await stepNow(s), await s.exists('#js-fill-open')]];
      await s.type('#js-f-title', 'Sexton');
      await s.press('#js-hours-fullTime', { wait: 200 });
      await chooseLocation(s, 'Leesburg, VA');
      await next(s);
      await s.until(() => window.__probe().step === 'pay', 'Pay and dates');
      absent.push([await stepNow(s), await s.exists('#js-fill-open')]);
      await next(s);
      await s.until(() => window.__probe().step === 'description', 'Description');
      absent.push([await stepNow(s), await s.exists('#js-fill-open')]);
      await s.type('#js-f-summary', 'The sexton keeps the building and the grounds.');
      await next(s);
      await s.until(() => window.__probe().step === 'review', 'Review');
      absent.push([await stepNow(s), await s.exists('#js-fill-open')]);
      t.eq(absent, [['role', false], ['pay', false], ['description', false], ['review', false]], `${f}: steps 2 to 5 do not offer it`);
      await s.press('#js-review-organization', { wait: 300 });
      t.eq([await stepNow(s), await s.text('#js-fill-open')], ['organization', FILL_SAYS], `${f}: the first step offers it again when it is gone back to`);
      const role = await publish(await person(owner.email, owner.name), roleBody(`Suite Offer ${unique('o')}`, 'Verger'));
      await s.goto(`/post?edit=${role.id}`);
      await s.until('#js-review-role', 'the edit');
      const edit = [[await stepNow(s), await s.exists('#js-fill-open')]];
      for (const step of ['organization', 'role', 'pay', 'description']) {
        await s.press(`#js-review-${step}`, { wait: 300 });
        edit.push([await stepNow(s), await s.exists('#js-fill-open')]);
        await s.back();
        await s.until('#js-review-role', 'Review again');
      }
      t.eq(edit, [['review', false], ['organization', false], ['role', false], ['pay', false], ['description', false]], `${f}: an edit of a posted role offers it on no step`);
    } finally { await s.close(); }
  }
};

/* Design §17.17: on a phone Back is at the left of the bar and the way on at the right, the larger target, never moving between steps;
   on desktop the primary button stays first. */
GROUPS.stepBar = async (t) => {
  const bar = (s) => s.page.evaluate(() => {
    const r = (el) => { if (!el?.checkVisibility()) return null; const b = el.getBoundingClientRect(); return { left: Math.round(b.left * 2) / 2, right: Math.round(b.right * 2) / 2, top: Math.round(b.top), width: Math.round(b.width * 2) / 2, height: Math.round(b.height) }; };
    const go = document.getElementById('js-step-go');
    return {
      step: window.__probe().step, next: r(document.getElementById('js-next')), say: document.getElementById('js-next')?.innerText, back: r(document.getElementById('js-prev')),
      backSays: document.getElementById('js-prev')?.innerText ?? null, bar: r(go), pad: go ? parseFloat(getComputedStyle(go).paddingLeft) : null,
      backWords: document.getElementById('js-prev') ? parseFloat(getComputedStyle(document.getElementById('js-prev')).paddingLeft) : null,
      held: [...document.querySelectorAll('.js-step__back--held')].map((el) => [el.getAttribute('aria-hidden'), el.tagName, el.tabIndex]),
    };
  });
  for (const frame of ['phone', 'desktop']) {
    const f = frame;
    const owner = { email: `${unique('bar')}@example.org`, name: 'Suite Employer' };
    const s = await open(frame, '/post', t);
    try {
      await s.signIn(owner.email, owner.name);
      await s.until(() => window.__probe().step === 'organization', 'the first step');
      const seen = [await bar(s)];
      await s.type('#js-f-employer', 'Suite Bar Chapel');
      await next(s);
      await s.until(() => window.__probe().step === 'role', 'The role');
      seen.push(await bar(s));
      await s.type('#js-f-title', 'Sexton');
      await s.press('#js-hours-fullTime', { wait: 200 });
      await chooseLocation(s, 'Leesburg, VA');
      await next(s);
      await s.until(() => window.__probe().step === 'pay', 'Pay and dates');
      seen.push(await bar(s));
      await next(s);
      await s.until(() => window.__probe().step === 'description', 'Description');
      seen.push(await bar(s));
      await s.type('#js-f-summary', 'The sexton keeps the building and the grounds.');
      await next(s);
      await s.until(() => window.__probe().step === 'review', 'Review');
      await s.page.evaluate(() => { window.scrollTo(0, 1e6); document.getElementById('js-sheet').scrollTop = 1e6; });
      await s.settle(80);
      seen.push(await bar(s));
      const [first, second] = seen;
      t.eq(seen.map((one) => [one.say, one.backSays]), [['Next', null], ['Next', 'Back'], ['Next', 'Back'], ['Next', 'Back'], ['Publish', 'Back']], `${f}: each step's way on, and Back from step 2`);
      t.eq(first.held, [['true', 'SPAN', -1]], `${f}: the first step's room for Back is no control: hidden from a screen reader, never a Tab stop`);
      if (s.phone) {
        t.eq(seen.map((one) => [one.next.left, one.next.width]), seen.map(() => [first.next.left, first.next.width]),
          `${f}: Next (and Publish) keeps its left edge and width on every step, step 1 with no Back included`, seen.map((one) => one.next));
        t.ok(seen.slice(1).every((one) => one.back.right <= one.next.left && Math.abs(one.back.left + one.backWords - one.bar.left - one.pad) <= 1 && Math.abs(one.bar.right - one.pad - one.next.right) <= 1),
          `${f}: Back at the left of the bar, its words on the gutter as a back link's are (design §17.20), the way on at its right`, second);
        t.ok(seen.slice(1).every((one) => one.next.width >= 2 * one.back.width && one.next.height >= one.back.height - 1 && one.back.height >= 44),
          `${f}: the way on the larger target, Back still a full one`, second);
        await s.save('19i-bar-review');
        await s.press('#js-prev', { wait: 300 });
        t.eq(await stepNow(s), 'description', `${f}: a tap on Back goes back a step`);
        await s.press('#js-f-summary', { wait: 100 });
        const keyboard = (height) => s.page.evaluate((h) => {
          if (h) Object.defineProperty(window.visualViewport, 'height', { configurable: true, get: () => h });
          else delete window.visualViewport.height;
          window.visualViewport.dispatchEvent(new Event('resize'));
        }, height);
        await keyboard(420);
        await s.settle(80);
        t.eq((await bar(s)).next, null, `${f}: with the keyboard up the bar steps aside`);
        await keyboard(null);
        await s.settle(80);
        const down = await bar(s);
        t.eq([down.next.left, down.next.width, down.back.left], [second.next.left, second.next.width, second.back.left], `${f}: and comes back as it was when the keyboard goes down`);
        await s.save('19i-bar-description');
        const role = await publish(await person(owner.email, owner.name), roleBody(`Suite Bar ${unique('b')}`, 'Verger'));
        await s.goto(`/post?edit=${role.id}`);
        await s.until('#js-review-role', 'the edit');
        const review = await bar(s);
        await s.press('#js-review-role', { wait: 300 });
        const step = await bar(s);
        t.eq([review.say, step.say, step.backSays, review.next.left, review.next.width], ['Save changes', 'Save changes', 'Back to review', step.next.left, step.next.width],
          `${f}: editing, "Save changes" keeps its place between Review and a step with "Back to review"`, { review: review.next, step: step.next });
      } else {
        t.ok(seen.slice(1).every((one) => one.next.right < one.back.left) && seen.every((one) => one.next.left === first.next.left),
          `${f}: the primary button first, Back after it, and nothing kept for Back on the first step`, seen.map((one) => [one.next, one.back]));
      }
    } finally { await s.close(); }
  }
};

/* ── Phase 19m (design §17.21): what the owner found on the live form, pressed as a person presses ── */

const PLACES = /\/api\/v1\/jobs\/place-suggestions\?q=/;
const NOTHING = (text) => `Nothing found for “${text}”. Try the street address, or the town and state.`;
const MARKET_ST = '25 W Market St, Leesburg, VA 20176';

/* A list box's open list: its rows, and what the box tells a screen reader. Null while it is closed. */
const listShown = (s, field) => s.page.evaluate((one) => {
  const list = document.getElementById(`js-f-${one}-list`);
  return list && !list.hidden ? [...list.querySelectorAll('[role="option"]')].map((row) => row.innerText.trim()) : null;
}, field);

/* §17.21 A for one list box with its own entries: choose, press the same box, the whole list is open with the choice in it; choose another. */
async function pressedList(t, s, field, total, first, second) {
  const f = s.frameName;
  const box = `#js-f-${field}`;
  const row = (label) => `${box}-list [data-label="${label}"]`;
  await s.press(box, { wait: 200 });
  t.eq((await listShown(s, field))?.length, total, `${f}: ${field}: a press on the box opens its list, every entry in it`);
  await s.press(row(first), { wait: 250 });
  t.eq([await s.value(box), await listShown(s, field), await s.focused()], [first, null, box],
    `${f}: ${field}: a press on "${first}" chooses it, closes the list and leaves the keyboard in the box`);
  const chosen = (await held(s)).draft[field];
  await s.press(box, { wait: 200 });
  let rows = await listShown(s, field);
  t.eq([rows?.length, rows?.includes(first)], [total, true], `${f}: ${field}: a press on the box, which has the focus already, opens the list again, every entry in it and "${first}" among them`);
  await s.press(box, { wait: 200 });
  rows = await listShown(s, field);
  t.eq(rows?.length, total, `${f}: ${field}: a press on the box while its list is open leaves it open`);
  await s.press(row(second), { wait: 250 });
  const now = (await held(s)).draft[field];
  t.ok(await s.value(box) === second && !!now && now !== chosen, `${f}: ${field}: another entry pressed is the answer now`, { box: await s.value(box), chosen, now });
  await s.key('Escape', 100);
  await s.press(box, { wait: 200 });
  t.eq((await listShown(s, field))?.length, total, `${f}: ${field}: and a press opens it once more after the keyboard closed it`);
  await s.key('Escape', 100);
}

/* §17.21 A: every list on the posting form opens when pressed, whether or not it has the focus. */
GROUPS.lists = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const s = await open(frame, '/post', t);
    try {
      await s.signIn(`${unique('lists')}@example.org`, 'Suite Employer');
      await s.until(() => window.__probe().step === 'organization', 'the first step');
      await s.type('#js-f-employer', 'Suite Lists Trust');
      await pressedList(t, s, 'kind', 8, 'Church', 'Mission board');
      await s.save('19m-kind-chosen');
      await pressedList(t, s, 'tradition', 34, 'Baptist', 'Brethren');
      await next(s);
      await s.until(() => window.__probe().step === 'role', 'The role');
      await s.type('#js-f-title', 'Helper');
      await pressedList(t, s, 'roleType', 15, 'Youth and students', 'Children');
      await s.save('19m-role-kind-chosen');

      // Location's entries are what the server finds for its words.
      await s.press('#js-hours-fullTime', { wait: 200 });
      await chooseLocation(s, 'lees', MARKET_ST);
      t.eq([await s.value('#js-f-location'), await listShown(s, 'location'), await s.focused()], [MARKET_ST, null, '#js-f-location'],
        `${f}: location: a row pressed is the answer, the list closed and the keyboard in the box`);
      await s.press('#js-f-location', { wait: 200 });
      await rowsHold(s, MARKET_ST);
      t.ok((await listShown(s, 'location')).includes(MARKET_ST), `${f}: location: a press on the box, which has the focus already, opens its list with the answer in it`);
      await s.press('#js-f-location', { wait: 200 });
      t.ok((await listShown(s, 'location'))?.includes(MARKET_ST), `${f}: location: a press while the list is open leaves it open`);
      await s.save('19m-location-open-again');
      await chooseLocation(s, 'alex', 'Alexandria, VA');
      t.eq([await s.value('#js-f-location'), (await held(s)).draft.location], ['Alexandria, VA', townHeld('Alexandria', 'VA')], `${f}: location: another row pressed is the answer now`);
      await next(s);
      await s.until(() => window.__probe().step === 'pay', 'Pay and dates');

      // The pay period is three pills: a press chooses one, the arrow keys move along them, and the keyboard stays on the choice.
      await s.press('#js-period-month', { wait: 200 });
      const once = [await periodNow(s), (await held(s)).draft.payPeriod, await s.focused()];
      await s.key('ArrowRight', 200);
      const twice = [await periodNow(s), (await held(s)).draft.payPeriod, await s.focused()];
      t.eq([once, twice], [['month', 'month', '#js-period-month'], ['hour', 'hour', '#js-period-hour']],
        `${f}: the pay period takes a new choice each time, and keeps the keyboard as the step is drawn again`);
    } finally { await s.close(); }
  }
};

/* §17.21 C and E: Location is one list box whose rows the server finds as the person types. */
GROUPS.location = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const s = await open(frame, '/post', t);
    const asked = [];
    s.page.on('request', (req) => { if (PLACES.test(req.url())) asked.push(new URL(req.url()).searchParams.get('q')); });
    const answer = () => held(s).then((one) => [one.draft.location, one.draft.locationText]);
    const error = async () => (await s.exists('#js-err-location') ? s.text('#js-err-location') : null);
    try {
      await s.signIn(`${unique('where')}@example.org`, 'Suite Employer');
      await s.until(() => window.__probe().step === 'organization', 'the first step');
      await seed(s, written(`Suite Where ${unique('w')}`, { location: null, locationText: '' }), 'role');

      // Empty, then short.
      await next(s);
      t.eq([await stepNow(s), await error(), await s.focused()], ['role', 'Enter the location.', '#js-f-location'], `${f}: Next with the box empty says "Enter the location." beside it, the keyboard in it`);
      await s.page.keyboard.type('le', { delay: 40 });
      await s.settle(500);
      t.eq([await listShown(s, 'location'), asked], [null, []], `${f}: two characters ask the server nothing and show no list`);

      // Rows 140 ms after the last keystroke, chosen with the pointer.
      await s.page.keyboard.type('es', { delay: 40 });
      await rowsHold(s, 'Leesburg, VA');
      t.eq([asked, await listShown(s, 'location')], [['lees'], [MARKET_ST, '750 Miller Dr SE, Leesburg, VA 20175', 'Leesburg, VA']],
        `${f}: typing on asks once, for the words as they stand when the typing pauses, and lists the street addresses and the town found`);
      t.eq(await error(), null, `${f}: and typing takes the sentence away`);
      await s.save('19m-location-rows');
      await s.press('#js-f-location-opt-2', { wait: 250 });
      t.eq([await s.value('#js-f-location'), await answer(), await listShown(s, 'location')], ['Leesburg, VA', [townHeld('Leesburg', 'VA'), 'Leesburg, VA'], null],
        `${f}: the town's row pressed fills the box with its words and the role with the town alone`);

      // Typing after a choice clears the answer; Escape puts it back.
      await s.key('End', 60);
      await s.page.keyboard.type('x');
      await s.settle(450);
      t.eq(await answer(), [null, 'Leesburg, VAx'], `${f}: a letter typed after the choice clears the answer and keeps the words`);
      await s.key('Escape', 200);
      t.eq([await s.value('#js-f-location'), await answer()], ['Leesburg, VA', [townHeld('Leesburg', 'VA'), 'Leesburg, VA']], `${f}: Escape puts back the answer the box had`);
      await s.key('End', 60);
      await s.page.keyboard.type('x');
      await s.until(() => !!document.querySelector('#js-f-location-list .js-combo__none'), 'the list to say nothing was found');
      await next(s);
      t.eq([await stepNow(s), await error(), await s.focused()], ['role', 'Choose a location from the list.', '#js-f-location'],
        `${f}: Next with words in the box and no row chosen says "Choose a location from the list."`);
      await s.save('19m-location-unchosen');

      // The keyboard: arrows and Enter.
      await s.type('#js-f-location', 'alex');
      await rowsHold(s, 'Alexandria, VA');
      t.eq(await s.page.evaluate(() => document.getElementById(document.getElementById('js-f-location').getAttribute('aria-activedescendant'))?.innerText), '301 King St, Alexandria, VA 22314',
        `${f}: the first row found is highlighted`);
      await s.key('ArrowDown', 80);
      await s.key('Enter', 250);
      t.eq([await s.value('#js-f-location'), (await answer())[0], await s.focused()], ['Alexandria, VA', townHeld('Alexandria', 'VA'), '#js-f-location'],
        `${f}: Down and Enter choose a row from the keyboard`);
      await s.type('#js-f-location', '301 king');
      await rowsHold(s, '301 King St, Alexandria, VA 22314');
      await s.key('Enter', 250);
      t.eq((await answer())[0], { label: '301 King St, Alexandria, VA 22314', addressLine: '301 King St', town: 'Alexandria', state: 'VA', postcode: '22314', lat: 38.8049, lng: -77.043 },
        `${f}: a street address chosen carries its line, town, state, postcode and point`);

      // Nothing found.
      await s.type('#js-f-location', 'zzqx');
      await s.until(() => !!document.querySelector('#js-f-location-list .js-combo__none'), 'the list to say nothing was found');
      t.eq([await s.text('#js-f-location-list'), await listShown(s, 'location')], [NOTHING('zzqx'), []], `${f}: with nothing found the list is the one line saying so`);
      await s.save('19m-location-nothing');
      await next(s);
      t.eq([await stepNow(s), await error()], ['role', 'Choose a location from the list.'], `${f}: and words that are no town and state are not taken`);

      // An answer to an older text never replaces a newer one's.
      const cancelled = [];
      s.expect(/place-suggestions\?q=rich$/);
      s.page.on('requestfailed', req => {
        if (/place-suggestions\?q=rich$/.test(req.url())) cancelled.push(req.failure()?.errorText);
      });
      const late = { label: 'An older answer, arriving late', addressLine: null, town: 'Late', state: 'VA', postcode: null, lat: 38.9, lng: -77 };
      s.rules.push({ match: (url) => PLACES.test(url) && /q=rich$/.test(url), once: true, delay: 1500, answer: json([late]) });
      await s.type('#js-f-location', 'rich');
      await s.settle(400);
      await s.type('#js-f-location', 'rock');
      await rowsHold(s, 'Rockville, MD');
      await s.settle(1800);
      t.eq(cancelled, ['net::ERR_ABORTED'], f + ': the outdated lookup was cancelled');
      t.eq([asked.slice(-2), await listShown(s, 'location')], [['rich', 'rock'], ['111 Maryland Ave, Rockville, MD 20850', 'Rockville, MD']],
        `${f}: an answer for "rich" that arrives after "rock" was asked changes nothing`);

      // The search not answering: a town, a comma and a state are taken on Next.
      s.expect(/status of 503/);
      s.rules.push({ match: (url) => PLACES.test(url), answer: FAILED(503) });
      await s.type('#js-f-location', 'Vienna, Virginia');
      await s.until(() => !!document.querySelector('#js-f-location-list .js-combo__none'), 'the list to say the search failed');
      t.eq(await s.text('#js-f-location-list'), 'Couldn’t reach Steeple. Check your connection and try again.',
        `${f}: a search that fails says so in the list's place, not that nothing was found (§17.27 F17)`);
      await next(s);
      await s.until(() => window.__probe().step === 'pay', 'Pay and dates');
      t.eq(await answer(), [townHeld('Vienna', 'VA'), 'Vienna, VA'], `${f}: with no rows, "Vienna, Virginia" is taken as that town and state on Next`);
      await s.back();
      await s.until(() => window.__probe().step === 'role', 'The role');
      t.eq(await s.value('#js-f-location'), 'Vienna, VA', `${f}: and the box reads "Vienna, VA"`);
      await s.type('#js-f-location', '12 Main St, Vienna, VA');
      await s.until(() => !!document.querySelector('#js-f-location-list .js-combo__none'), 'the list to say nothing was found');
      await next(s);
      t.eq([await stepNow(s), await error()], ['role', 'Choose a location from the list.'], `${f}: a street address is never taken from typing alone`);
      await s.type('#js-f-location', 'washington, dc');
      await s.until(() => !!document.querySelector('#js-f-location-list .js-combo__none'), 'the list to say nothing was found');
      await next(s);
      await s.until(() => window.__probe().step === 'pay', 'Pay and dates');
      t.eq((await answer())[0], townHeld('washington', 'DC'), `${f}: the state's two letters do as well as its name`);
      s.rules.pop();

      // A role kept by the form that had Town and State reads as that town (§17.21 E).
      await seed(s, { pick: '', employer: 'Suite Older Draft', kind: 'church', confirmed: true, title: 'Verger', roleType: 'other', employment: 'fullTime',
        city: 'Leesburg', state: 'VA', stateGuessed: false, sof: true, summary: 'Kept before Location was one box.' }, 'role');
      t.eq(await s.value('#js-f-location'), 'Leesburg, VA', `${f}: a draft kept with a town and a state opens with that town in Location`);
      await next(s);
      await s.until(() => window.__probe().step === 'pay', 'Pay and dates');
      const kept = (await held(s)).draft;
      t.eq([kept.location, Object.keys(kept).filter((key) => ['city', 'state', 'stateGuessed', 'sof', 'confirmed'].includes(key))], [townHeld('Leesburg', 'VA'), []],
        `${f}: which is its answer, the old fields gone from what is kept`);
    } finally { await s.close(); }
  }
};

/* §17.21 D: "The role is remote" stands above Location and takes it off the form; nothing is renamed and nothing above it moves. */
GROUPS.remote = async (t) => {
  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const owner = { email: `${unique('remote')}@example.org`, name: 'Suite Employer' };
    const employer = `Suite Remote ${unique('r')}`;
    const s = await open(frame, '/post', t);
    const posts = [];
    const patches = [];
    s.page.on('request', (req) => {
      if (req.method() === 'POST' && JOBS.test(req.url())) posts.push(JSON.parse(req.postData()));
      if (req.method() === 'PATCH' && ONE_JOB.test(req.url())) patches.push(JSON.parse(req.postData()));
    });
    const drawn = () => s.page.evaluate(() => {
      const top = (el) => Math.round(el.getBoundingClientRect().top + window.scrollY + document.getElementById('js-sheet').scrollTop);
      const tick = document.getElementById('js-f-remote');
      const all = [...document.querySelectorAll('.js-step .js-label, .js-step .js-input, .js-step .js-seg, .js-step .js-check, .js-step .js-kindline')];
      return {
        tick: [Math.round(tick.getBoundingClientRect().left), top(tick), Math.round(tick.getBoundingClientRect().height)],
        above: all.filter((el) => tick.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING).map((el) => [el.id || el.innerText.trim(), top(el)]),
        labels: [...document.querySelectorAll('.js-step .js-label, .js-step .js-check')].map((el) => el.innerText.trim()),
        ticked: tick.getAttribute('aria-checked'), location: document.getElementById('js-f-location')?.value ?? null,
      };
    });
    try {
      await s.signIn(owner.email, owner.name);
      await s.until(() => window.__probe().step === 'organization', 'the first step');
      await seed(s, written(employer), 'role');
      const before = await drawn();
      t.eq([before.labels, before.ticked, before.location], [['Role title', 'Kind of role', 'Employment', 'The role is remote', 'Location'], 'false', 'Leesburg, VA'],
        `${f}: The role asks for the title, the kind, the employment, whether it is remote, then Location`);

      await s.press('#js-f-remote', { wait: 200 });
      let now = await drawn();
      t.eq([now.ticked, now.location, now.labels], ['true', null, before.labels.slice(0, -1)], `${f}: a press ticks it and Location leaves the form, no label renamed`);
      t.eq([now.tick, now.above], [before.tick, before.above], `${f}: the tick is where it was pressed, and nothing above it moved`);
      t.ok(!await s.exists('#js-f-location-list, #js-err-location') && !/head office/i.test(await s.text('.js-step')), `${f}: with no head office asked for`);
      await s.save('19m-remote-ticked');
      await s.press('#js-f-remote', { wait: 200 });
      now = await drawn();
      t.eq([now.ticked, now.location, now.labels, now.tick, now.above], ['false', 'Leesburg, VA', before.labels, before.tick, before.above],
        `${f}: a second press unticks it and Location is back with what it held, everything where it was`);

      // Words typed and not chosen come back too.
      await s.type('#js-f-location', 'somewhere in town');
      await s.press('#js-f-remote', { wait: 200 });
      await s.press('#js-f-remote', { wait: 200 });
      t.eq((await drawn()).location, 'somewhere in town', `${f}: words typed in Location and not yet chosen come back as well`);
      await chooseLocation(s, 'Leesburg, VA');

      // The keyboard.
      await s.press('#js-f-remote', { wait: 200 });
      t.eq(await s.focused(), '#js-f-remote', `${f}: the pressed tick keeps the keyboard`);
      await s.key(' ', 200);
      now = await drawn();
      t.eq([now.ticked, now.location, now.tick, await s.focused()], ['false', 'Leesburg, VA', before.tick, '#js-f-remote'], `${f}: Space unticks it, in place`);
      await s.key(' ', 200);
      now = await drawn();
      t.eq([now.ticked, now.location, now.tick], ['true', null, before.tick], `${f}: and Space ticks it again`);

      // A remote role is published with no place.
      await next(s);
      await s.until(() => window.__probe().step === 'pay', 'Pay and dates');
      if (s.phone) { await next(s); await next(s); } else await s.press('#js-goto-review', { wait: 300 });
      await s.until(() => window.__probe().step === 'review', 'Review');
      t.eq([await s.text('.js-role--preview .js-role__who'), (await factsByBlock(s))[0].facts[0]], [`${employer}. Remote.`, ['Workplace', 'Remote']],
        `${f}: Review reads "Remote", with no town`);
      await s.press('#js-next', { wait: 400 });
      await s.until(() => window.__probe().step === 'published', 'Published');
      t.eq([posts.at(-1).isRemote, posts.at(-1).place], [true, null], `${f}: a remote role is sent with no place, though the draft still held a town`);

      // An edit of a remote role that names a head office leaves that place alone.
      const stored = await publish(await person(owner.email, owner.name), roleBody(employer, 'Remote editor', { isRemote: true, place: { town: 'Leesburg', state: 'VA' } }));
      await s.goto(`/post?edit=${stored.id}`);
      await s.until('#js-review-role', 'the edit');
      await s.press('#js-review-role', { wait: 300 });
      now = await drawn();
      t.eq([now.ticked, now.location, now.labels], ['true', null, before.labels.slice(0, -1)], `${f}: editing a remote role, the tick is on and Location is not asked`);
      await s.type('#js-f-title', 'Remote editor, evenings');
      await next(s, 400);
      await s.until('#js-posted-said', 'the edit to be saved');
      const after = (await myRoles(owner)).find((one) => one.id === stored.id);
      t.eq([patches.at(-1), after.isRemote, after.place?.town], [{ title: 'Remote editor, evenings' }, true, 'Leesburg'], `${f}: and saving sends the title alone, the stored place left as it was`);
    } finally { await s.close(); }
  }
};

/* §17.21 C, in public: a role with a street address reads "Town, ST" on the board and the whole address on Review and on its page;
   on the map its pin stands at the address, and no other mark moves. */
GROUPS.address = async (t) => {
  const MILLER = { label: '750 Miller Dr SE, Leesburg, VA 20175', addressLine: '750 Miller Dr SE', town: 'Leesburg', state: 'VA', postcode: '20175', lat: 39.0903, lng: -77.5385 };
  const WHOLE = '750 Miller Dr SE, Leesburg,\u00a0VA\u00a020175';
  const locationFact = (s) => s.page.evaluate(() => [...document.querySelectorAll('#js-sheet .js-fact')]
    .find((el) => el.querySelector('dt').textContent === 'Location')?.querySelector('.js-fact__value').textContent ?? null);
  const row = (slug) => `#js-listwrap .js-row[data-role="${slug}"]`;
  /* Where the open role's pin is drawn less where the map would draw `point`: the same for every pin that stands on its point. */
  const pinOff = (s, point) => s.page.evaluate((at) => {
    const probe = window.__probe();
    const world = 256 * 2 ** probe.mapZoom;
    const px = (lat, lng) => [(lng + 180) / 360 * world, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * world];
    const map = document.getElementById('js-map').getBoundingClientRect();
    const pin = document.querySelector('#js-map .js-mk.is-pinned')?.getBoundingClientRect();
    if (!pin) return null;
    const want = px(at.lat, at.lng);
    const centre = px(probe.mapCentre[0], probe.mapCentre[1]);
    const shift = probe.pinShift ?? [0, 0];
    return [pin.left - map.left - shift[0] - (want[0] - centre[0]), pin.top - map.top - shift[1] - (want[1] - centre[1])].map(Math.round);
  }, point);
  const others = (probe) => probe.markSpots.split(' ').filter((spot) => !/^town:[^@]*leesburg/i.test(spot)).join(' ');

  for (const frame of ['desktop', 'phone']) {
    const f = frame;
    const owner = { email: `${unique('addr')}@example.org`, name: 'Suite Employer' };
    const employer = `Suite Address Chapel ${unique('a')}`;
    const s = await open(frame, '/post', t);
    try {
      await s.signIn(owner.email, owner.name);
      await s.until(() => window.__probe().step === 'organization', 'the first step');
      await seed(s, written(employer, { title: 'Address role', location: MILLER, locationText: MILLER.label }), 'review');
      t.eq(await locationFact(s), WHOLE, `${f}: Review shows the whole address as the fact "Location"`);
      await s.save('19m-address-review');
      await s.press('#js-next', { wait: 600, scroll: true });
      await s.until('.js-published', 'Published');
      const token = (await person(owner.email, owner.name)).token;
      const mine = (await api('GET', '/me/jobs', { token })).body.items[0];
      const held = (await api('GET', `/jobs/${mine.slug}`)).body.place;
      t.eq([held.addressLine, held.postcode, held.lat, held.lng, held.town, held.state], ['750 Miller Dr SE', '20175', 39.0903, -77.5385, 'Leesburg', 'VA'],
        `${f}: the role is published with the address and its own point`);
      const plain = await publish({ token }, roleBody(`Suite Town Chapel ${unique('a')}`, 'Town role'));

      await s.goto(`/role/${mine.slug}`);
      await s.until('#js-sheet .js-facts', 'the role page');
      t.eq([await locationFact(s), /Leesburg,\u00a0VA$/.test(await s.page.evaluate(() => document.querySelector('#js-sheet .js-role__who').textContent))], [WHOLE, true], `${f}: its page shows the whole address, under an employer line that still ends "Leesburg, VA"`);
      await s.save('19m-address-role');

      await s.goto('/');
      await s.until(row(mine.slug), 'the board with the role');
      const words = (await s.text(row(mine.slug))).replace(/\u00a0/g, ' ');
      t.ok(/Leesburg, VA/.test(words) && !/Miller/.test(words), `${f}: the board's row says "Leesburg, VA" and no street`, words);
      if (s.phone) continue;

      await s.press(row(plain.slug), { wait: 700, scroll: true });
      const town = await s.probe();
      const townOff = await pinOff(s, { lat: plain.place.lat, lng: plain.place.lng });
      await s.press(row(mine.slug), { wait: 700, scroll: true });
      const address = await s.probe();
      const addressOff = await pinOff(s, MILLER);
      const apart = await pinOff(s, { lat: held.townLat, lng: held.townLng });
      t.eq([town.openId, address.openId, [address.mapCentre, address.mapZoom]], [plain.slug, mine.slug, [town.mapCentre, town.mapZoom]], `${f}: each row pressed opens its role, and the second press does not move the map`);
      t.ok(Math.abs(addressOff[0] - townOff[0]) <= 2 && Math.abs(addressOff[1] - townOff[1]) <= 2, `${f}: the pin of the role with an address stands at the address, as a town role's stands at its town`, { townOff, addressOff });
      t.ok(Math.hypot(apart[0] - townOff[0], apart[1] - townOff[1]) >= 3, `${f}: which is not where the town's centre is drawn`, { townOff, apart });
      t.eq(others(address), others(town), `${f}: no other mark moves between the two`);
      await s.save('19m-address-pin');
      await s.key('Escape', 500);
      t.eq((await s.probe()).markSpots, others(town), `${f}: with the role closed the pin is gone and every other mark is where it was`);
    } finally { await s.close(); }
  }
};

main('post-test', GROUPS);
