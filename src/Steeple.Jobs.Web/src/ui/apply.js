// Applying: sign in, a note and one résumé, sent under the account's name and
// email address. The form is drawn from APPLY_QUESTIONS (data/questions.js);
// nothing here names a question but the reply address, which sits in the
// sentence above Send.
//
// What a person types belongs to them: the note, a name they typed and a
// changed reply address are kept in sessionStorage for the tab, stamped with
// the account's id, and dropped when somebody else signs in or the person
// signs out.

import * as session from '@steeple-data/session.js';

import { account, appliedTo, load as loadAccount, ownRole, tookApplication } from '../data/account.js';
import * as events from '../data/events.js';
import * as jobsApi from '../data/jobsApi.js';
import { APPLY_QUESTIONS, STATEMENT, asked, fill, statementWhoHTML } from '../data/questions.js';
import { addressHTML, esc } from '../data/vocab.js';
import { S, job } from '../state.js';
import * as botCheck from './botCheck.js';
import { whoLine } from './browse.js';
import { backRow } from './role.js';
import * as sent from './sent.js';
import * as signIn from './signIn.js';

export const TOO_LARGE = 'That file is over 5 MB. Choose a smaller one.';
const NOT_A_DOCUMENT = 'That file isn’t a PDF or Word document.';
const EMPTY = 'That file is empty.';
const MAX_BYTES = 5 * 1024 * 1024;
/* The first bytes of a PDF, of a .docx (a zip) and of a .doc (a compound file), as the API reads them. */
const KINDS = [[0x25, 0x50, 0x44, 0x46, 0x2d], [0x50, 0x4b, 0x03, 0x04], [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]];
const KEPT = 'steeple-jobs-apply-1:';
const PARTS = ['name', 'note', 'replyEmail'];
const started = new Set();
const shown = new Set();

/* An account whose sign-in gave no real name is named by its email address's first half. */
export function nameless(user) {
  const name = String(user?.displayName ?? '').trim();
  const local = String(user?.email ?? '').split('@')[0];
  return !name || (!!local && name.toLowerCase() === local.toLowerCase());
}

const SIZES_ITSELF = globalThis.CSS?.supports?.('field-sizing', 'content') ?? false;

/** Each note box in `scope` made as tall as its text, within its CSS bounds, where the browser cannot do it; the page stays where it was. */
export function fit(scope) {
  if (SIZES_ITSELF) return;
  scope.querySelectorAll('.js-input--note').forEach((box) => {
    const kept = [document.scrollingElement, box.closest('.js-sheet')].filter(Boolean).map((el) => [el, el.scrollTop]);
    box.style.height = 'auto';
    box.style.height = box.scrollHeight + box.offsetHeight - box.clientHeight + 'px';
    kept.forEach(([el, top]) => { el.scrollTop = top; });
  });
}

function questions(j, user) {
  return APPLY_QUESTIONS.filter((q) => asked(q, j, { nameless: nameless(user) }));
}

const blank = (slug) => ({
  roleId: slug, userId: null, answers: {}, file: null, errors: {}, problem: '', sending: false, sent: null, resend: false, emailOpen: false,
});

function readKept(key) {
  try {
    return JSON.parse(window.sessionStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function forgetKept(test) {
  try {
    Object.keys(window.sessionStorage).filter((key) => key.startsWith(KEPT))
      .forEach((key) => { if (test(readKept(key))) window.sessionStorage.removeItem(key); });
  } catch { /* storage refused: nothing was kept */ }
}

function keep(a) {
  const user = session.currentUser();
  if (!user || a.sent) return;
  const name = a.answers.name ?? '';
  const note = a.answers.note ?? '';
  const reply = a.emailOpen && a.answers.replyEmail !== (user.email ?? '') ? a.answers.replyEmail ?? '' : '';
  try {
    if (!name.trim() && !note.trim() && !reply.trim()) window.sessionStorage.removeItem(KEPT + a.roleId);
    else window.sessionStorage.setItem(KEPT + a.roleId, JSON.stringify({ userId: user.id, name, note, replyEmail: reply }));
  } catch { /* storage refused: the form still works, it just isn't kept */ }
}

/* The application is the signed-in person's: one begun by somebody else is
   emptied, and one this person kept in the tab is taken back. */
function own(a, user) {
  if (a.userId === user.id) return;
  if (a.userId) Object.assign(a, blank(a.roleId));
  a.userId = user.id;
  const kept = readKept(KEPT + a.roleId);
  if (kept?.userId === user.id) {
    if (kept.name && !a.answers.name) a.answers.name = kept.name;
    if (kept.note && !a.answers.note) a.answers.note = kept.note;
    if (kept.replyEmail) a.answers.replyEmail = kept.replyEmail;
  }
  const email = user.email ?? '';
  if (!a.answers.replyEmail) a.answers.replyEmail = email;
  a.emailOpen = !email || a.answers.replyEmail !== email;
}

let heldBy = null;
session.onSessionChange((held, reason) => {
  const id = session.currentUser()?.id ?? null;
  if (id) {
    heldBy = id;
    forgetKept((kept) => kept?.userId !== id);
    if (S.apply?.userId && S.apply.userId !== id) Object.assign(S.apply, blank(S.apply.roleId));
  } else if (heldBy && reason === session.REASON.signedOut) {
    heldBy = null;
    forgetKept(() => true);
    if (S.apply) Object.assign(S.apply, blank(S.apply.roleId));
  }
});

/** Whether this tab holds an application begun and not sent (a note, a name, another reply address or a file), which signing out would drop. */
export function unsaved() {
  const user = session.currentUser();
  if (!user) return false;
  const a = S.apply;
  if (a && !a.sent && a.userId === user.id && (a.file || ['name', 'note'].some((id) => String(a.answers[id] ?? '').trim())
    || (a.emailOpen && String(a.answers.replyEmail ?? '').trim() !== (user.email ?? '')))) return true;
  try {
    return Object.keys(window.sessionStorage).some((key) => key.startsWith(KEPT) && readKept(key)?.userId === user.id);
  } catch {
    return false;
  }
}

/** After the application for a role has gone, its address offers the form again. */
export function forgetSent(slug) {
  if (S.apply?.roleId === slug && S.apply.sent) S.apply = blank(slug);
}

/** Words the person wrote for an application that has gone, kept for the next one, as typed ones are. */
export function seed(slug, answers) {
  const user = session.currentUser();
  if (!user) return;
  const kept = { userId: user.id, name: answers.name ?? '', note: answers.note ?? '', replyEmail: answers.replyEmail ?? '' };
  if (kept.replyEmail === (user.email ?? '')) kept.replyEmail = '';
  try { window.sessionStorage.setItem(KEPT + slug, JSON.stringify(kept)); } catch { /* storage refused */ }
  if (S.apply?.roleId === slug) S.apply = blank(slug);
}

/** The application being written for a role; made when the screen is first shown for it. */
export function ensure(slug) {
  if (!S.apply || S.apply.roleId !== slug) S.apply = blank(slug);
  const user = session.currentUser();
  if (user && signIn.ready()) own(S.apply, user);
  if (!started.has(slug)) {
    started.add(slug);
    events.applyStarted(slug);
  }
  return S.apply;
}

export function step() {
  if (S.apply && S.apply.sent) return 'sent';
  // The form waits for the account's reads, and is a new screen when it comes, so the keyboard goes to it.
  return signIn.ready() && account.status !== 'loading' ? 'form' : 'signin';
}

function shownOnce(slug, id) {
  if (shown.has(slug + ' ' + id)) return;
  shown.add(slug + ' ' + id);
  events.questionShown('apply', id);
}

function fileRowHTML(q) {
  const a = S.apply;
  return a.file
    ? '<span class="js-file__name">' + esc(a.file.name) + '</span>'
      + '<button type="button" class="js-textbtn" id="js-file-remove" data-act="file-remove" data-q="' + q.id + '">Remove</button>'
    : '<button type="button" class="pill js-pill" id="js-file" data-act="file-choose" data-q="' + q.id
      + '" aria-describedby="js-q-' + q.id + '-label js-file-kinds js-err-' + q.id + '">Choose a file</button>'
      + '<span class="js-file__kinds" id="js-file-kinds">' + esc(q.hint) + '</span>';
}

function errorSlot(id) {
  return '<p class="js-q__error" role="alert" id="js-err-' + id + '" hidden></p>';
}

function fieldHTML(q, j) {
  const ask = esc(fill(q.ask, { employer: j.employer }));
  const value = esc(S.apply.answers[q.id] || '');
  const tie = ' aria-describedby="js-err-' + q.id + '"';
  if (q.kind === 'text') {
    return '<label class="js-label" for="js-q-' + q.id + '">' + ask + '</label>'
      + '<input class="js-input" type="text" id="js-q-' + q.id + '" data-apply="' + q.id + '" data-land autocomplete="name"' + tie
      + ' value="' + value + '">' + errorSlot(q.id);
  }
  if (q.kind === 'longText') {
    return '<label class="js-label" for="js-q-' + q.id + '">' + ask + '</label>'
      + '<textarea class="js-input js-input--note" id="js-q-' + q.id + '" data-apply="' + q.id + '" data-land rows="4"' + tie + ' placeholder="'
      + esc(q.hint) + '">' + value + '</textarea>' + errorSlot(q.id);
  }
  if (q.kind === 'file') {
    return '<p class="js-label" id="js-q-' + q.id + '-label">' + ask + '</p>'
      + '<p class="js-file" id="js-q-' + q.id + '-row"></p>'
      + '<input type="file" id="js-file-input" data-apply-file="' + q.id + '" accept="' + q.accept + '" hidden>' + errorSlot(q.id);
  }
  return '';
}

/* The statement a role asks applicants to agree with, directly above the button whose press agrees to it. */
function agreeHTML(q) {
  const j = job(S.apply.roleId);
  return '<div class="js-agree" id="js-q-' + q.id + '" role="group" tabindex="-1" aria-labelledby="js-q-' + q.id + '-label">'
    + '<p class="js-label" id="js-q-' + q.id + '-label">' + esc(q.ask) + '</p>'
    + '<blockquote class="js-quote">' + esc(STATEMENT.text) + '</blockquote>' + statementWhoHTML(j.employer) + '</div>';
}

const sendLabel = (a, agree) => (a.sending ? 'Sending' : agree ? agree.send : 'Send application');

/* What the employer receives, with the reply address in it; the button under
   it turns the address into its input, for this application only. */
function emailHTML(j) {
  const a = S.apply;
  const q = APPLY_QUESTIONS.find((one) => one.id === 'replyEmail');
  if (!a.emailOpen) {
    return '<p class="js-sees">' + esc(j.employer) + ' sees your name, ' + addressHTML(a.answers.replyEmail, ',') + ' your note and résumé. Nothing else.</p>'
      + '<button type="button" class="js-textbtn js-sees__change" id="js-change-email" data-act="apply-email">Use another email for this application</button>';
  }
  return '<p class="js-sees">' + esc(j.employer) + ' sees your name, email address, note and résumé. Nothing else.</p>'
    + '<label class="js-label js-label--tight" for="js-q-replyEmail">' + esc(q.ask) + '</label>'
    + '<input class="js-input" type="email" id="js-q-replyEmail" data-apply="replyEmail" autocomplete="email" inputmode="email"'
    + ' aria-describedby="js-err-replyEmail" value="' + esc(a.answers.replyEmail || '') + '">' + errorSlot('replyEmail');
}

function whoHTML(j) {
  return '<p class="js-apply__for">' + esc(j.title) + '<span>' + esc(whoLine(j)) + '</span></p>';
}

/* The form stands while it is the same form, so the bot check in it is not
   rebuilt; what changes in it is written in here. */
function syncForm(el) {
  const a = S.apply;
  const j = job(a.roleId);
  const email = el.querySelector('#js-apply-email');
  const shows = a.emailOpen ? 'open' : 'shut:' + a.answers.replyEmail;
  if (email.dataset.shows !== shows) {
    email.innerHTML = emailHTML(j);
    email.dataset.shows = shows;
  }
  questions(j, session.currentUser()).forEach((q) => {
    if (q.kind === 'file') {
      const row = el.querySelector('#js-q-' + q.id + '-row');
      const named = a.file ? a.file.name : '';
      if (!row.firstChild || row.dataset.file !== named) {
        row.innerHTML = fileRowHTML(q);
        row.dataset.file = named;
      }
    }
    const slot = el.querySelector('#js-err-' + q.id);
    if (slot) {
      slot.textContent = a.errors[q.id] || '';
      slot.hidden = !a.errors[q.id];
    }
    el.querySelector('#js-q-' + q.id)?.setAttribute('aria-invalid', String(!!a.errors[q.id]));
  });
  const send = el.querySelector('#js-send-application');
  send.textContent = sendLabel(a, questions(j, session.currentUser()).find((q) => q.kind === 'agree'));
  send.setAttribute('aria-disabled', String(a.sending));
  const problem = el.querySelector('#js-apply-problem');
  problem.textContent = a.problem;
  problem.hidden = !a.problem;
  fit(el);
}

const sameAddress = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

function sentHTML(j, first) {
  // A change made on this screen is read from the account, which holds the application as it now stands.
  const made = appliedTo(j.id) ?? first;
  const mine = session.currentUser()?.email;
  const confirmed = !mine ? '' : sameAddress(mine, made.replyEmail) ? ' Steeple sent a confirmation to the same address.'
    : ' Steeple sent a confirmation to ' + addressHTML(mine, '.');
  return '<h1 class="js-h1" id="js-sent-title" tabindex="-1">Application sent</h1>' + whoHTML(j)
    + '<p class="js-lead">' + esc(j.employer) + ' has your application and will email ' + addressHTML(made.replyEmail)
    + ' if they want to talk.' + confirmed + '</p>'
    + '<div class="js-applied js-apply__sent' + (sent.editing(made) ? ' is-editing' : '') + '">' + sent.whatHTML(made, true) + '</div>'
    + '<div class="js-page__row js-page__row--go"><button type="button" class="pill js-pill" id="js-apply-done" data-act="apply-done">'
    + 'Browse roles</button><button type="button" class="js-textbtn" id="js-sent-applied" data-act="applied">Roles you applied for</button></div>';
}

/** @returns {{key:string|null, html:string, sync?:(el:HTMLElement)=>void}} */
export function applySheet() {
  const j = job(S.applyId);
  const a = ensure(j.id);
  const open = (stepName, body, top) => (top ? '' : backRow('Back to the role', 'apply-back'))
    + '<div class="js-page js-apply' + (top ? ' js-page--top' : '') + '" data-step="' + stepName + '">' + body + '</div>';
  const head = (words) => '<h1 class="js-h1">' + words + '</h1>' + whoHTML(j);

  if (a.sent) return { key: null, html: open('sent', sentHTML(j, a.sent), true) };

  const standing = signIn.state();
  if (standing === 'unknown' || standing === 'checking' || (standing === 'in' && account.status === 'loading')) return { key: 'apply-wait:' + j.id, html: open('signin', head('Apply')) };
  if (standing === 'out') {
    return { key: 'apply-signin:' + j.id, html: open('signin', head('Sign in to apply') + '<div id="js-signin-slot"></div>') };
  }
  if (standing === 'agree') {
    return { key: 'apply-agree:' + j.id, html: open('signin', head('Agree to the terms') + '<div id="js-signin-slot"></div>') };
  }

  const user = session.currentUser();
  const asking = questions(j, user);
  const agree = asking.find((q) => q.kind === 'agree');
  asking.forEach((q) => { if (q.kind !== 'email' || a.emailOpen) shownOnce(j.id, q.id); });
  return {
    key: 'apply-form:' + j.id + ':' + user.id + ':' + asking.map((q) => q.id).join(),
    sync: syncForm,
    html: open('form', head('Apply')
      + asking.map((q) => fieldHTML(q, j)).join('')
      + '<div class="js-submit"><div id="js-apply-email"></div>'
      + '<div id="js-botcheck-slot"></div>' + (agree ? agreeHTML(agree) : '')
      + '<p class="js-q__error" role="alert" id="js-apply-problem" hidden></p>'
      + '<button type="button" class="pill pill--primary" id="js-send-application" data-act="apply-send">' + sendLabel(a, agree) + '</button></div>'),
  };
}

function firstError(a) {
  const first = APPLY_QUESTIONS.filter((q) => a.errors[q.id])[0];
  if (!first) return;
  const el = document.getElementById(first.kind === 'file' ? (a.file ? 'js-file-remove' : 'js-file') : 'js-q-' + first.id);
  if (!el) return;
  // A field already on screen is not scrolled to: on a phone the nudge left the header's top edge cut.
  const box = el.getBoundingClientRect();
  if (box.top < 0 || box.bottom > window.innerHeight) el.scrollIntoView({ block: 'center' });
  el.focus({ preventScroll: true });
}

/* Each empty or wrong field, in the words Send says beside it. */
function check(a, j, user) {
  const errors = {};
  questions(j, user).forEach((q) => {
    const answer = String(a.answers[q.id] ?? '').trim();
    if (q.kind === 'agree') return;
    if (q.kind === 'file') {
      if (!a.file) errors[q.id] = q.missing;
    } else if (!answer) {
      errors[q.id] = q.missing;
    } else if (q.kind === 'email' && !/^\S+@\S+\.\S+$/.test(answer)) {
      errors[q.id] = q.invalid;
    }
  });
  return errors;
}

/* A résumé the API would refuse, judged as it is chosen: its size, then its first bytes. */
export async function refusal(file) {
  if (!file.size) return EMPTY;
  if (file.size > MAX_BYTES) return TOO_LARGE;
  let head;
  try {
    head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  } catch {
    return null;
  }
  return KINDS.some((kind) => kind.every((byte, at) => head[at] === byte)) ? null : NOT_A_DOCUMENT;
}

/* No answer came back: the application may have been stored all the same. */
export const lost = (error) => !!error && !error.aborted && (error.timedOut || error.status === 0);

export function install(page) {
  function sent(made) {
    const a = S.apply;
    a.sending = false;
    a.sent = made;
    a.file = null;
    a.answers = {};
    try { window.sessionStorage.removeItem(KEPT + a.roleId); } catch { /* nothing was kept */ }
    tookApplication(made);
    page.commit('replace', { sheetTop: true });
    window.scrollTo(0, 0);
    document.getElementById('js-sent-title')?.focus({ preventScroll: true });
  }

  /* The screen's own parts, as sent on applying and on replacing. */
  function parts(a, j, user) {
    const form = new FormData();
    questions(j, user).forEach((q) => {
      if (q.kind === 'file' || q.kind === 'agree') return;
      if (PARTS.includes(q.id)) form.append(q.id, String(a.answers[q.id] ?? '').trim());
    });
    form.append('resume', a.file, a.file.name);
    return form;
  }

  const onScreen = (held, a) => held.note === String(a.answers.note ?? '').trim()
    && held.replyEmail === String(a.answers.replyEmail ?? '').trim() && held.resume?.fileName === a.file?.name;

  /* This role was applied for already, from another tab: Send replaces that application with what is on this
     screen, as "Send changes" would. One the screen itself sent (its answer lost) is shown as it is. */
  async function replace(a) {
    await loadAccount();
    if (S.screen !== 'apply' || S.apply !== a) return;
    const held = account.status === 'ready' ? appliedTo(a.roleId) : null;
    const user = session.currentUser();
    if (!held || !user || !a.file) {
      a.sending = false;
      a.problem = 'Couldn’t send your application. Try again in a moment.';
      page.render();
      return;
    }
    if (onScreen(held, a)) { sent(held); return; }
    a.sending = true;
    page.render();
    try {
      sent(await jobsApi.changeApplication(held.id, parts(a, job(a.roleId), user)));
    } catch (error) {
      a.sending = false;
      refused(error);
    }
  }

  async function send() {
    const a = S.apply;
    const j = job(a.roleId);
    const user = session.currentUser();
    if (a.sending || !user) return;
    a.problem = '';
    a.errors = check(a, j, user);
    if (Object.keys(a.errors).length) {
      if (a.errors.replyEmail) a.emailOpen = true;
      page.render();
      firstError(a);
      return;
    }
    a.sending = true;
    page.render();

    const form = new FormData();
    const extra = {};
    questions(j, user).forEach((q) => {
      if (q.kind === 'file') return;
      if (q.kind === 'agree') {
        form.append('statementVersion', STATEMENT.version);
        return;
      }
      const answer = String(a.answers[q.id] ?? '').trim();
      if (PARTS.includes(q.id)) form.append(q.id, answer);
      else if (answer) extra[q.id] = answer;
    });
    form.append('resume', a.file, a.file.name);
    form.append('extra', JSON.stringify(extra));
    const token = await botCheck.take();
    if (token) form.append('turnstileToken', token);

    try {
      sent(await jobsApi.apply(a.roleId, form));
    } catch (error) {
      if (lost(error)) {
        await loadAccount();
        const found = account.status === 'ready' ? appliedTo(a.roleId) : null;
        if (found && S.apply === a) {
          if (onScreen(found, a)) sent(found); else void replace(a);
          return;
        }
      }
      a.sending = false;
      refused(error);
    }
  }

  function refused(error) {
    const a = S.apply;
    const problem = error?.problem ?? null;
    if (error?.status === 422 && problem?.errors) {
      Object.entries(problem.errors).forEach(([key, sentences]) => {
        a.errors[key === 'extra' ? 'note' : key] = Array.isArray(sentences) ? sentences[0] : String(sentences);
      });
      if (a.errors.replyEmail) a.emailOpen = true;
      page.render();
      firstError(a);
      return;
    }
    // The role came to ask after the form was drawn: the statement is shown, and the next press agrees to it.
    if (error?.code === 'affirmation_required') {
      const j = job(a.roleId);
      if (j && !j.statementOfFaith) Object.assign(j, { statementOfFaith: true, sofNotRequired: false });
      a.problem = APPLY_QUESTIONS.find((q) => q.kind === 'agree').missing;
      page.render();
      const statement = document.getElementById('js-q-statement');
      statement?.scrollIntoView({ block: 'center' });
      statement?.focus({ preventScroll: true });
      return;
    }
    if (error?.status === 413 || (error?.status === 400 && !error.code)) {
      a.errors.resume = TOO_LARGE;
      page.render();
      firstError(a);
      return;
    }
    if (error?.code === 'already_applied') {
      void replace(a);
      return;
    }
    if (error?.code === 'own_role') {
      void loadAccount().then(() => {
        if (S.screen === 'apply' && S.apply === a) page.toRole(a.roleId);
      });
      return;
    }
    if (error?.code === 'agreements_required') {
      a.resend = true;
      signIn.recheck();
      return;
    }
    if (error?.status === 401) return;
    a.problem = error?.code === 'invalid_statement' ? error.detail || 'The statement of faith has changed. Reload the page and read it again.'
      : error?.code === 'not_found' ? 'This role is no longer listed, so it can’t take applications.'
        : error?.status === 429 ? 'Too many attempts. Try again in a minute.'
          : error?.code === 'turnstile_failed' ? 'Couldn’t confirm you’re a person. Wait a moment and try again.'
            : error?.timedOut ? 'Steeple took too long to respond. Check Roles you applied for before sending again.'
              : error?.status === 0 ? 'Couldn’t reach Steeple. Check your connection and try again.'
                : 'Couldn’t send your application. Try again in a moment.';
    page.render();
  }

  /* Someone who posted the role has nothing to do on this screen, and someone
     who applied for it is shown what they sent. */
  function settle() {
    const a = S.apply;
    if (S.screen !== 'apply' || !a || a.sent || a.sending || account.status !== 'ready') return;
    if (ownRole(S.applyId)) page.toRole(S.applyId);
    else if (appliedTo(S.applyId)) {
      a.sent = appliedTo(S.applyId);
      page.render();
    }
  }

  return {
    settle,
    signedIn() {
      if (S.screen !== 'apply' || !S.apply) return;
      const user = session.currentUser();
      if (user && signIn.ready()) own(S.apply, user);
      if (S.apply.resend && signIn.ready()) {
        S.apply.resend = false;
        void send();
      }
    },
    input(el) {
      const id = el.getAttribute('data-apply');
      if (!id || !S.apply) return false;
      S.apply.answers[id] = el.value;
      delete S.apply.errors[id];
      keep(S.apply);
      syncForm(page.sheet);
      return true;
    },
    change(el) {
      const id = el.getAttribute('data-apply-file');
      const a = S.apply;
      if (!id || !a) return false;
      const file = el.files && el.files[0] ? el.files[0] : null;
      // The same file chosen again after "Remove" must still be a change.
      el.value = '';
      void (file ? refusal(file) : Promise.resolve(null)).then((problem) => {
        if (S.apply !== a) return;
        a.file = problem ? null : file;
        if (problem) a.errors[id] = problem; else delete a.errors[id];
        page.render();
        document.getElementById(a.file ? 'js-file-remove' : 'js-file')?.focus({ preventScroll: true });
      });
      return true;
    },
    actions: {
      'file-choose': () => { document.getElementById('js-file-input').click(); },
      'file-remove': (el) => {
        S.apply.file = null;
        delete S.apply.errors[el.getAttribute('data-q')];
        page.render();
        document.getElementById('js-file')?.focus({ preventScroll: true });
      },
      'apply-email': () => {
        S.apply.emailOpen = true;
        shownOnce(S.apply.roleId, 'replyEmail');
        page.render();
        const input = document.getElementById('js-q-replyEmail');
        if (input) {
          input.focus({ preventScroll: true });
          input.select();
        }
      },
      'apply-send': () => { void send(); },
    },
  };
}
