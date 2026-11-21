// Applying: sign in, a note, an address to reply to and one résumé. The form
// is drawn from APPLY_QUESTIONS (data/questions.js); nothing here names a
// question. Markup and wording are the prototype's.

import * as session from '@steeple-data/session.js';

import { account, appliedTo, load as loadAccount, ownRole, tookApplication } from '../data/account.js';
import * as events from '../data/events.js';
import * as jobsApi from '../data/jobsApi.js';
import { APPLY_QUESTIONS, asked, fill } from '../data/questions.js';
import { esc, listed } from '../data/vocab.js';
import { S, job } from '../state.js';
import * as botCheck from './botCheck.js';
import { whoLine } from './browse.js';
import { backRow } from './role.js';
import * as signIn from './signIn.js';

const TOO_LARGE = 'That file is too large. Choose one of 5 MB or less.';
const started = new Set();
const shownFor = new Set();

function questions(j) {
  return APPLY_QUESTIONS.filter((q) => asked(q, j));
}

function fromAccount(apply) {
  const email = session.currentUser()?.email ?? '';
  APPLY_QUESTIONS.forEach((q) => {
    if (q.from === 'accountEmail' && apply.answers[q.id] == null && email) apply.answers[q.id] = email;
  });
}

/** The application being written for a role; made when the screen is first shown for it. */
export function ensure(slug) {
  if (!S.apply || S.apply.roleId !== slug) {
    S.apply = { roleId: slug, answers: {}, file: null, errors: {}, problem: '', sending: false, sent: null, resend: false };
  }
  if (session.isSignedIn()) fromAccount(S.apply);
  if (!started.has(slug)) {
    started.add(slug);
    events.applyStarted(slug);
  }
  return S.apply;
}

export function step() {
  if (S.apply && S.apply.sent) return 'sent';
  return signIn.ready() ? 'form' : 'signin';
}

function missing(j) {
  const a = S.apply;
  return questions(j).filter((q) => {
    if (q.kind === 'notice' || q.mayLeave) return false;
    if (q.kind === 'file') return !a.file;
    const answer = String(a.answers[q.id] || '').trim();
    return q.kind === 'email' ? !/^\S+@\S+\.\S+$/.test(answer) : !answer;
  });
}

const unreadyText = (list) => 'Add ' + listed(list.map((q) => q.missing)) + ' to send.';

function fileRowHTML(q) {
  const a = S.apply;
  return a.file
    ? '<span class="js-file__name">' + esc(a.file.name) + '</span>'
      + '<button type="button" class="js-textbtn" id="js-file-remove" data-act="file-remove" data-q="' + q.id + '">Remove</button>'
    : '<button type="button" class="pill js-pill" id="js-file" data-act="file-choose" data-q="' + q.id
      + '" aria-describedby="js-q-' + q.id + '-label">Choose a file</button><span class="js-note">' + esc(q.hint) + '</span>';
}

function errorSlot(id) {
  return '<p class="js-q__error" role="alert" id="js-err-' + id + '" hidden></p>';
}

function questionHTML(q, j) {
  const vars = { employer: j.employer };
  const ask = esc(fill(q.ask, vars));
  const value = S.apply.answers[q.id];
  if (q.kind === 'notice') {
    return '<div class="js-notice"><p class="js-notice__say">' + ask + '</p><p class="js-notice__why">' + esc(fill(q.why, vars)) + '</p></div>';
  }
  if (q.kind === 'longText') {
    return '<label class="js-label" for="js-q-' + q.id + '">' + ask + '</label>'
      + '<textarea class="js-input js-input--note" id="js-q-' + q.id + '" data-apply="' + q.id + '" rows="7" placeholder="'
      + esc(q.hint) + '">' + esc(value || '') + '</textarea>' + errorSlot(q.id);
  }
  if (q.kind === 'email') {
    return '<label class="js-label" for="js-q-' + q.id + '">' + ask + '</label>'
      + '<input class="js-input" type="email" id="js-q-' + q.id + '" data-apply="' + q.id
      + '" autocomplete="email" inputmode="email" value="' + esc(value || '') + '">' + errorSlot(q.id);
  }
  if (q.kind === 'file') {
    return '<p class="js-label" id="js-q-' + q.id + '-label">' + ask + '</p>'
      + '<p class="js-file" id="js-q-' + q.id + '-row"></p>'
      + '<input type="file" id="js-file-input" data-apply-file="' + q.id + '" accept="' + q.accept + '" hidden>' + errorSlot(q.id);
  }
  return '';
}

function whoHTML(j) {
  return '<p class="js-apply__for">' + esc(j.title) + '<span>' + esc(whoLine(j)) + '</span></p>';
}

/* The form stands while it is the same form, so the bot check in it is not
   rebuilt; what changes in it is written in here. */
function syncForm(el) {
  const a = S.apply;
  const j = job(a.roleId);
  questions(j).forEach((q) => {
    if (q.kind === 'file') {
      const row = el.querySelector('#js-q-' + q.id + '-row');
      const shows = a.file ? a.file.name : '';
      if (!row.firstChild || row.dataset.file !== shows) {
        row.innerHTML = fileRowHTML(q);
        row.dataset.file = shows;
      }
    }
    const slot = el.querySelector('#js-err-' + q.id);
    if (slot) {
      slot.textContent = a.errors[q.id] || '';
      slot.hidden = !a.errors[q.id];
    }
  });
  const lacking = missing(j);
  const send = el.querySelector('#js-send-application');
  send.disabled = a.sending || lacking.length > 0;
  send.textContent = a.sending ? 'Sending' : 'Send application';
  el.querySelector('#js-unready').textContent = lacking.length ? unreadyText(lacking) : '';
  const problem = el.querySelector('#js-apply-problem');
  problem.textContent = a.problem;
  problem.hidden = !a.problem;
}

/** @returns {{key:string|null, html:string, sync?:(el:HTMLElement)=>void}} */
export function applySheet() {
  const j = job(S.applyId);
  const a = ensure(j.id);
  const head = '<h1 class="js-h1">Apply on Steeple</h1>' + whoHTML(j);
  const open = (stepName, body, top) => (top ? '' : backRow('Back to the role', 'apply-back'))
    + '<div class="js-page js-apply' + (top ? ' js-page--top' : '') + '" data-step="' + stepName + '">' + body + '</div>';

  if (a.sent) {
    return {
      key: null,
      html: open('sent', '<h1 class="js-h1">Application sent</h1>' + whoHTML(j)
        + '<p class="js-lead">' + esc(j.employer) + ' has your note and résumé. If they want to talk, they will email you at '
        + esc(a.sent.replyEmail) + '.</p>'
        + '<p class="js-lead">You can find it again under Roles you applied for.</p>'
        + '<div class="js-page__row js-page__row--pair"><button type="button" class="pill js-pill" id="js-see-applied" data-act="applied">'
        + 'See roles you applied for</button>'
        + '<button type="button" class="js-textbtn" id="js-apply-done" data-act="apply-back">Back to the role</button></div>', true),
    };
  }

  const standing = signIn.state();
  if (standing === 'unknown' || standing === 'checking') return { key: 'apply-wait:' + j.id, html: open('signin', head) };
  if (standing === 'out') {
    return {
      key: 'apply-signin:' + j.id,
      html: open('signin', head + '<p class="js-lead">Sign in so ' + esc(j.employer) + ' knows who is applying.</p>'
        + '<div id="js-signin-slot"></div>'),
    };
  }
  if (standing === 'agree') return { key: 'apply-agree:' + j.id, html: open('signin', head + '<div id="js-signin-slot"></div>') };

  if (!shownFor.has(j.id)) {
    shownFor.add(j.id);
    questions(j).forEach((q) => { events.questionShown('apply', q.id); });
  }
  const user = session.currentUser();
  return {
    key: 'apply-form:' + j.id + ':' + user.id,
    sync: syncForm,
    html: open('form', head
      + '<p class="js-lead">Applying as ' + esc(user.displayName) + '.</p>'
      + questions(j).map((q) => questionHTML(q, j)).join('')
      + '<div class="js-submit"><p class="js-privacy">' + esc(j.employer) + ' sees your name, email address, note and résumé. Nothing else.</p>'
      + '<div id="js-botcheck-slot"></div>'
      + '<p class="js-q__error" role="alert" id="js-apply-problem" hidden></p>'
      + '<button type="button" class="pill pill--primary" id="js-send-application" data-act="apply-send">Send application</button>'
      + '<p class="js-note js-note--slot" id="js-unready"></p></div>'),
  };
}

function firstError(a) {
  const first = APPLY_QUESTIONS.filter((q) => a.errors[q.id])[0];
  if (!first) return;
  const el = document.getElementById(first.kind === 'file' ? (a.file ? 'js-file-remove' : 'js-file') : 'js-q-' + first.id);
  if (!el) return;
  el.scrollIntoView({ block: 'center' });
  el.focus({ preventScroll: true });
}

export function install(page) {
  async function send() {
    const a = S.apply;
    const j = job(a.roleId);
    if (a.sending || missing(j).length) return;
    a.sending = true;
    a.errors = {};
    a.problem = '';
    page.render();

    const form = new FormData();
    const extra = {};
    questions(j).forEach((q) => {
      const answer = String(a.answers[q.id] ?? '').trim();
      if (q.kind === 'notice' || q.kind === 'file') return;
      if (q.id === 'note' || q.id === 'replyEmail') form.append(q.id, answer);
      else if (answer) extra[q.id] = answer;
    });
    form.append('resume', a.file, a.file.name);
    form.append('extra', JSON.stringify(extra));
    const token = botCheck.take();
    if (token) form.append('turnstileToken', token);

    try {
      const made = await jobsApi.apply(a.roleId, form);
      a.sending = false;
      a.sent = made;
      a.file = null;
      tookApplication(made);
      page.commit('replace', { sheetTop: true });
      window.scrollTo(0, 0);
    } catch (error) {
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
      page.render();
      firstError(a);
      return;
    }
    if (error?.status === 413 || (error?.status === 400 && !error.code)) {
      a.errors.resume = TOO_LARGE;
      page.render();
      firstError(a);
      return;
    }
    if (error?.code === 'already_applied' || error?.code === 'own_role') {
      void loadAccount().then(() => { if (S.screen === 'apply') page.toRole(a.roleId); });
      return;
    }
    if (error?.code === 'agreements_required') {
      a.resend = true;
      signIn.recheck();
      return;
    }
    if (error?.status === 401) return;
    a.problem = error?.code === 'not_found' ? 'This role is no longer listed, so it can’t take applications.'
      : error?.status === 429 ? 'Try again in a minute.'
        : error?.code === 'turnstile_failed' ? 'Steeple could not check that a person is sending this. Wait a moment and try again.'
          : error?.timedOut ? 'Steeple is taking longer than usual to answer. Look under Roles you applied for before you send it again.'
            : error?.status === 0 ? 'Steeple could not be reached, so your application was not sent. Try again in a moment.'
              : 'Your application could not be sent. Try again in a moment.';
    page.render();
  }

  /* Someone who has applied, or who posted the role, has nothing to do on
     this screen: the role page says which. */
  function settle() {
    if (S.screen !== 'apply' || !S.apply || S.apply.sent || account.status !== 'ready') return;
    if (appliedTo(S.applyId) || ownRole(S.applyId)) page.toRole(S.applyId);
  }

  return {
    settle,
    signedIn() {
      if (S.screen !== 'apply' || !S.apply) return;
      fromAccount(S.apply);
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
      syncForm(page.sheet);
      return true;
    },
    change(el) {
      const id = el.getAttribute('data-apply-file');
      if (!id || !S.apply) return false;
      S.apply.file = el.files && el.files[0] ? el.files[0] : null;
      // The same file chosen again after "Remove" must still be a change.
      el.value = '';
      delete S.apply.errors[id];
      page.render();
      document.getElementById(S.apply.file ? 'js-file-remove' : 'js-file')?.focus({ preventScroll: true });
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
      'apply-send': () => { void send(); },
    },
  };
}
