// What a person sent for a role, wherever it is shown (the role page, a role
// no longer listed, "Application sent"): whether the organization has opened
// it, the note and the file, and "Edit" and "Withdraw" (design §17.15).
// Editing is the apply form again, in place.
//
// A half-made edit is kept in sessionStorage for the tab, as a half-written
// application is (ui/apply.js): stamped with the account's id, dropped on save,
// on Cancel, on sign-out and for any other account.

import * as session from '@steeple-data/session.js';

import {
  account, applicationsReadAt, appliedTo, changedApplication, droppedApplication, load as loadAccount, refreshApplications,
} from '../data/account.js';
import * as jobsApi from '../data/jobsApi.js';
import { trouble } from '../data/trouble.js';
import { APPLY_QUESTIONS } from '../data/questions.js';
import { addressHTML, dateShort, esc, localDay } from '../data/vocab.js';
import { S } from '../state.js';
import * as apply from './apply.js';

const KEPT = 'steeple-jobs-change-1:';
const ASK = Object.fromEntries(APPLY_QUESTIONS.map((q) => [q.id, q]));
const SENT = 'Your changes were sent.';
const WITHDRAWN = 'Your application was withdrawn.';
const GONE = 'Your application is no longer on Steeple.';

/* Each application's edit or question in progress, by application id. */
const open = new Map();
/* The line a role shows after its application went, with that application's copy of the role. */
let notice = null;

const day = (instant) => dateShort(localDay(instant));

/* jobs.md, "Opened": a change after the last opening is unread, and the opening is kept. */
const changedSince = ({ openedAtUtc: opened, updatedAtUtc: updated }) => !!updated && (!opened || Date.parse(opened) < Date.parse(updated));

/** The application's state, one fact to a line, naming who opened it when `by` is given (the role page) and short without (a row of a role no longer listed). */
export function statusLines(application, by) {
  const { openedAtUtc: opened, updatedAtUtc: updated } = application;
  const unread = updated ? ['Changes sent ' + day(updated) + ', not opened yet'] : ['Not opened yet'];
  if (!opened) return unread;
  const openedOn = (by ? 'Opened by ' + by + ' on ' : 'Opened ') + day(opened);
  return changedSince(application) ? [openedOn, ...unread] : [openedOn];
}

/** The latest fact alone, for a row in "Roles you applied for". */
export function latestLine(application) {
  if (changedSince(application)) return 'Changes sent ' + day(application.updatedAtUtc) + ', not opened yet';
  return application.openedAtUtc ? 'Opened ' + day(application.openedAtUtc) : 'Applied ' + day(application.appliedAtUtc) + ', not opened yet';
}

export const linesHTML = (lines, cls) => lines.map((line) => '<span class="' + cls + '">' + esc(line) + '</span>').join('');

/** The status lines; just after a change was sent here, its line is the answer to the press, so it takes the focus. */
export function stateHTML(application) {
  const lines = statusLines(application, application.job?.employer?.name);
  const answered = open.get(application.id)?.said === SENT;
  return '<p class="js-applied__state">' + lines.map((line, at) => (answered && at === lines.length - 1
    ? '<span class="js-applied__line" id="js-sent-said" tabindex="-1" role="status">' + esc(line) + '</span>'
    : '<span class="js-applied__line">' + esc(line) + '</span>')).join('') + '</p>';
}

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

function keep(e) {
  const user = session.currentUser();
  if (!user) return;
  const { name = '', note = '', replyEmail = '' } = e.answers;
  try {
    window.sessionStorage.setItem(KEPT + e.id, JSON.stringify({ userId: user.id, name, note, replyEmail, emailOpen: e.emailOpen }));
  } catch { /* storage refused: the edit still works, it just isn't kept */ }
}

function forget(id) {
  open.delete(id);
  try { window.sessionStorage.removeItem(KEPT + id); } catch { /* nothing was kept */ }
}

session.onSessionChange((held, reason) => {
  const id = session.currentUser()?.id ?? null;
  if (id) {
    forgetKept((kept) => kept?.userId !== id);
    for (const [key, e] of open) if (e.userId !== id) open.delete(key);
  } else if (reason === session.REASON.signedOut) {
    forgetKept(() => true);
    open.clear();
    notice = null;
  }
});

function blank(application, user) {
  const email = user?.email ?? '';
  return {
    id: application.id, userId: user?.id ?? null, editing: false, asking: false, busy: false, said: '', problem: '',
    answers: {}, errors: {}, file: null, emailOpen: false, email,
  };
}

/* What this tab holds for an application: an edit taken back from storage after a reload, or nothing. */
function stateOf(application) {
  const user = session.currentUser();
  let e = open.get(application.id);
  if (e) return e;
  const kept = user ? readKept(KEPT + application.id) : null;
  if (kept?.userId !== user?.id || !kept) return null;
  e = blank(application, user);
  Object.assign(e, { editing: true, emailOpen: !!kept.emailOpen, answers: { name: kept.name, note: kept.note, replyEmail: kept.replyEmail } });
  open.set(application.id, e);
  return e;
}

export const editing = (application) => !!stateOf(application)?.editing;

const differs = (a, b) => String(a ?? '').trim() !== String(b ?? '').trim();

/** Whether an edit of a sent application holds changes not sent yet, which signing out would drop. */
export function unsaved() {
  const user = session.currentUser();
  if (!user) return false;
  const ids = new Set(open.keys());
  try {
    Object.keys(window.sessionStorage).filter((key) => key.startsWith(KEPT)).forEach((key) => ids.add(key.slice(KEPT.length)));
  } catch { /* storage refused: only this page's edits count */ }
  return [...ids].some((id) => {
    const application = account.applications.find((one) => one.id === id);
    const e = application ? stateOf(application) : null;
    if (!e?.editing) return false;
    return !!e.file || differs(e.answers.note, application.note) || differs(e.answers.replyEmail, application.replyEmail)
      || (apply.nameless(user) && differs(e.answers.name, application.applicantName));
  });
}

function errorSlot(id, e) {
  const says = e.errors[id] || '';
  return '<p class="js-q__error" role="alert" id="js-c-err-' + id + '"' + (says ? '' : ' hidden') + '>' + esc(says) + '</p>';
}

const invalid = (id, e) => ' aria-describedby="js-c-err-' + id + '" aria-invalid="' + !!e.errors[id] + '"';

const of = (e) => ' data-id="' + esc(e.id) + '"';

/* What is typed while the changes are on their way would not be in them. */
const held = (e) => (e.busy ? ' readonly' : '');

function fileRowHTML(application, e) {
  return e.file
    ? '<span class="js-file__name">' + esc(e.file.name) + '</span><button type="button" class="js-textbtn" id="js-c-file-remove" '
      + 'data-act="sent-file-remove"' + of(e) + '>Remove</button>'
    : '<span class="js-file__name">' + esc(application.resume?.fileName ?? '') + '</span><button type="button" class="js-textbtn" '
      + 'id="js-c-file" data-act="sent-file"' + of(e) + ' aria-describedby="js-c-resume-label js-c-err-resume">Choose another file</button>';
}

/* Copy deck §0, Round 9: the server emails the organization only when it had opened the version being replaced. */
function replacesSentence(application) {
  const employer = esc(application.job?.employer?.name ?? '');
  return application.openedAtUtc && !changedSince(application)
    ? 'Your changes replace what you sent, and Steeple will email ' + employer + ' to say your application changed.'
    : 'Your changes replace what you sent, so ' + employer + ' will see only the latest version when they open it.';
}

function emailHTML(application, e) {
  if (!e.emailOpen) {
    return '<p class="js-sees">' + replacesSentence(application) + ' Your reply address is ' + addressHTML(e.answers.replyEmail, '.') + '</p>'
      + '<button type="button" class="js-textbtn js-sees__change" id="js-c-email" data-act="sent-email"' + of(e) + '>Use another email for this application</button>';
  }
  return '<p class="js-sees">' + replacesSentence(application) + '</p>'
    + '<label class="js-label" for="js-c-replyEmail">' + esc(ASK.replyEmail.ask) + '</label>'
    + '<input class="js-input" type="email" id="js-c-replyEmail" data-change="replyEmail"' + of(e) + held(e) + ' autocomplete="email" inputmode="email"'
    + invalid('replyEmail', e) + ' value="' + esc(e.answers.replyEmail) + '">' + errorSlot('replyEmail', e);
}

function formHTML(application, e) {
  return (apply.nameless(session.currentUser())
    ? '<label class="js-label" for="js-c-name">' + esc(ASK.name.ask) + '</label><input class="js-input" type="text" id="js-c-name" '
      + 'data-change="name"' + of(e) + held(e) + ' autocomplete="name"' + invalid('name', e) + ' value="' + esc(e.answers.name) + '">' + errorSlot('name', e)
    : '')
    + '<label class="js-label" for="js-c-note">' + esc(ASK.note.ask) + '</label><textarea class="js-input js-input--note" id="js-c-note" '
    + 'data-change="note"' + of(e) + held(e) + ' rows="4"' + invalid('note', e) + ' placeholder="' + esc(ASK.note.hint) + '">' + esc(e.answers.note) + '</textarea>'
    + errorSlot('note', e)
    + '<p class="js-label" id="js-c-resume-label">' + esc(ASK.resume.ask) + '</p><p class="js-file">' + fileRowHTML(application, e) + '</p>'
    + '<input type="file" id="js-c-file-input" data-change-file' + of(e) + ' accept="' + ASK.resume.accept + '" hidden>' + errorSlot('resume', e)
    + '<div class="js-submit">' + emailHTML(application, e)
    + '<p class="js-q__error" role="alert" id="js-c-problem"' + (e.problem ? '' : ' hidden') + '>' + esc(e.problem) + '</p>'
    + '<div class="js-act__row js-change__go"><button type="button" class="pill pill--primary" id="js-sent-save" data-act="sent-save" data-id="'
    + esc(application.id) + '" aria-disabled="' + e.busy + '">' + (e.busy ? 'Sending' : 'Send changes') + '</button>'
    + '<button type="button" class="js-textbtn" id="js-sent-cancel" data-act="sent-cancel" data-id="' + esc(application.id)
    + '" aria-disabled="' + e.busy + '">Cancel</button></div></div>';
}

function askHTML(application, e) {
  const employer = application.job?.employer?.name ?? '';
  return '<div class="js-sent__ask" role="group" aria-labelledby="js-sent-ask"><p class="js-sent__q" id="js-sent-ask">Withdraw your application? '
    + esc(employer) + ' will no longer have your note or résumé.</p>'
    + '<p class="js-q__error" role="alert" id="js-c-problem"' + (e.problem ? '' : ' hidden') + '>' + esc(e.problem) + '</p>'
    + '<div class="js-act__row"><button type="button" class="pill pill--primary" id="js-sent-withdraw-yes" data-act="sent-withdraw-yes" data-id="'
    + esc(application.id) + '" aria-disabled="' + e.busy + '">' + (e.busy ? 'Withdrawing' : 'Withdraw application') + '</button>'
    + '<button type="button" class="js-textbtn" id="js-sent-keep" data-act="sent-keep" data-id="' + esc(application.id) + '" aria-disabled="'
    + e.busy + '">Keep application</button></div></div>';
}

/** The note and the file as sent, then Edit and Withdraw; or the form, or the question, while one is open.
    Where no status line is shown (`alone`, "Application sent"), a change just sent is said above the note. */
export function whatHTML(application, alone) {
  const e = stateOf(application);
  if (e?.editing) return formHTML(application, e);
  return (alone && e?.said ? '<p class="js-sent__said" id="js-sent-said" tabindex="-1" role="status">' + esc(e.said) + '</p>' : '')
    + (application.note ? '<p class="js-applied__note">' + esc(application.note) + '</p>' : '')
    + (application.resume?.fileName ? '<p class="js-applied__file">' + esc(application.resume.fileName) + '</p>' : '')
    + (e?.asking ? askHTML(application, e)
      : '<div class="js-sent__acts"><button type="button" class="js-textbtn" id="js-sent-edit" data-act="sent-edit" data-id="' + esc(application.id)
        + '">Edit</button><button type="button" class="js-textbtn" id="js-sent-withdraw" data-act="sent-withdraw" data-id="' + esc(application.id)
        + '">Withdraw</button></div>');
}

/** The line a role shows once the application for it has gone, or ''. */
export function noticeHTML(slug) {
  return notice?.slug === slug ? '<p class="js-role__said" id="js-sent-notice" tabindex="-1" role="status">' + esc(notice.text) + '</p>' : '';
}

/** A role no longer listed whose application was withdrawn here: its copy of the role, kept for the line that says so. */
export function withdrawnCopy(slug) {
  return notice?.slug === slug && notice.application ? notice.application : null;
}

/* The lines that answer a press ("Your changes were sent.", "Your application was withdrawn.") belong to the screen they were said on. */
const placeNow = () => S.screen + ' ' + (S.screen === 'apply' ? S.applyId : S.open ? S.selectedId : '');
let saidAt = null;

/* A read made this recently is the visit's own, as in ui/posted.js. */
const FRESH_MS = 3000;
let visited = null;

/* What is on screen that shows an application sent: the list of them, or a role with one. */
function showing() {
  if (account.status !== 'ready') return null;
  if (S.screen === 'applied') return 'applied';
  const slug = S.screen === 'apply' ? S.applyId : S.screen === 'browse' && S.open ? S.selectedId : null;
  return slug && appliedTo(slug) ? slug : null;
}

function readAgain() {
  if (Date.now() - applicationsReadAt() > FRESH_MS) void refreshApplications();
}

/* The organization opens an application, closes its role, or the person withdraws in another tab, while this page stays open:
   arriving at a screen that shows an application reads them again, as "Roles you posted" reads its own (design §17.26, T1). */
function visit() {
  const now = showing();
  if (now === visited) return;
  visited = now;
  if (now) readAgain();
}

/** Called on every render: a line said on one screen is gone once the person is on another, and a visit reads again. */
export function tidy() {
  visit();
  const here = placeNow();
  if (saidAt === null) { saidAt = here; return; }
  if (saidAt === here) return;
  saidAt = here;
  notice = null;
  for (const e of open.values()) e.said = '';
}

function say() { saidAt = null; }

const find = (id) => account.applications.find((one) => one.id === id) ?? null;

function check(e) {
  const errors = {};
  const name = String(e.answers.name ?? '').trim();
  const note = String(e.answers.note ?? '').trim();
  const reply = String(e.answers.replyEmail ?? '').trim();
  if (apply.nameless(session.currentUser()) && !name) errors.name = ASK.name.missing;
  if (!note) errors.note = ASK.note.missing;
  if (!reply) errors.replyEmail = ASK.replyEmail.missing;
  else if (!/^\S+@\S+\.\S+$/.test(reply)) errors.replyEmail = ASK.replyEmail.invalid;
  return errors;
}

const FIELD_ORDER = ['name', 'note', 'resume', 'replyEmail'];

function focusFirstError(e) {
  const first = FIELD_ORDER.find((id) => e.errors[id]);
  const el = first && document.getElementById(first === 'resume' ? (e.file ? 'js-c-file-remove' : 'js-c-file') : 'js-c-' + first);
  if (!el) return;
  el.scrollIntoView({ block: 'center' });
  el.focus({ preventScroll: true });
}

/* The block that changed, brought into view whole where it can be, and otherwise the part of it named. A form that
   closes leaves the scroll it had, which on desktop puts the block under the role's pinned head. */
function reveal(el) {
  const block = el.closest('.js-applied') ?? el;
  const box = block.getBoundingClientRect();
  const head = el.closest('.js-sheet')?.querySelector('.js-role__top');
  const pinned = head && getComputedStyle(head).position === 'sticky' && !head.contains(el) ? head.getBoundingClientRect().bottom + 12 : 12;
  const sheet = head ? el.closest('.js-sheet') : null;
  const scroller = sheet && /auto|scroll/.test(getComputedStyle(sheet).overflowY) && sheet.scrollHeight > sheet.clientHeight ? sheet : null;
  const bottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight;
  // Under a note longer than the screen the block cannot be shown whole: what was asked for is shown, not the block's top.
  const own = (el.closest('.js-sent__ask') ?? el).getBoundingClientRect();
  const fits = box.height <= bottom - 12 - pinned;
  const { top, bottom: end } = fits ? box : own;
  const by = top < pinned ? top - pinned : end > bottom - 12 ? Math.min(end - bottom + 12, top - pinned) : 0;
  if (!by) return;
  if (scroller) scroller.scrollTop += by; else window.scrollBy(0, by);
}

function focus(id) {
  const el = document.getElementById(id);
  if (!el) return;
  reveal(el);
  el.focus({ preventScroll: true });
}

export function install(page) {
  const draw = () => {
    page.render();
    apply.fit(document);
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && visited) readAgain();
  });

  /* The application has gone: the role offers Apply again, and says why. */
  function gone(application, text, answers) {
    const slug = application.job.slug;
    forget(application.id);
    notice = { slug, text, application };
    say();
    apply.forgetSent(slug);
    if (answers) apply.seed(slug, answers);
    // From "Application sent" the role page takes its place first, so the line is said there.
    if (S.screen === 'apply') page.toRole(slug);
    droppedApplication(application.id);
    focus('js-sent-notice');
  }

  function saved(e, made) {
    forget(e.id);
    open.set(e.id, { ...blank(made, session.currentUser()), said: SENT });
    say();
    changedApplication(made);
    draw();
    // On desktop the status line is in the role's head, apart from the note it answers for; both are brought into view.
    const edit = document.getElementById('js-sent-edit');
    if (edit) reveal(edit);
    focus('js-sent-said');
  }

  async function save(id) {
    const application = find(id);
    const e = application && open.get(id);
    const user = session.currentUser();
    if (!e || e.busy || !user) return;
    e.problem = '';
    e.errors = check(e);
    if (Object.keys(e.errors).length) {
      if (e.errors.replyEmail) e.emailOpen = true;
      draw();
      focusFirstError(e);
      return;
    }
    e.busy = true;
    draw();

    const form = new FormData();
    const sent = { note: String(e.answers.note).trim(), replyEmail: String(e.answers.replyEmail).trim() };
    // An absent name is the account's name again, so a name box shown is always sent.
    if (apply.nameless(user)) form.append('name', String(e.answers.name ?? '').trim());
    form.append('note', sent.note);
    form.append('replyEmail', sent.replyEmail);
    if (e.file) form.append('resume', e.file, e.file.name);

    try {
      saved(e, await jobsApi.changeApplication(id, form));
    } catch (error) {
      if (apply.lost(error)) {
        await loadAccount();
        const found = account.status === 'ready' ? find(id) : null;
        if (found && found.note === sent.note && found.replyEmail === sent.replyEmail
          && (!e.file || found.resume?.fileName === e.file.name) && found.updatedAtUtc) {
          saved(e, found);
          return;
        }
        if (account.status === 'ready' && !found) {
          gone(application, GONE, e.answers);
          return;
        }
      }
      e.busy = false;
      refused(e, application, error);
    }
  }

  function refused(e, application, error) {
    const problem = error?.problem ?? null;
    if (error?.status === 404) {
      gone(application, GONE, e.answers);
      return;
    }
    if (error?.status === 401) {
      draw();
      return;
    }
    if (error?.status === 422 && problem?.errors) {
      Object.entries(problem.errors).forEach(([key, sentences]) => {
        e.errors[key === 'extra' ? 'note' : key] = Array.isArray(sentences) ? sentences[0] : String(sentences);
      });
      if (e.errors.replyEmail) e.emailOpen = true;
      draw();
      focusFirstError(e);
      return;
    }
    if (error?.status === 413 || (error?.status === 400 && !error.code)) {
      e.errors.resume = apply.TOO_LARGE;
      draw();
      focusFirstError(e);
      return;
    }
    e.problem = trouble(error, 'Couldn’t send your changes. Try again.');
    draw();
  }

  async function withdraw(id) {
    const application = find(id);
    const e = application && open.get(id);
    if (!e || e.busy) return;
    e.busy = true;
    e.problem = '';
    draw();
    try {
      await jobsApi.withdrawApplication(id);
      gone(application, WITHDRAWN);
    } catch (error) {
      // Already gone is what was asked for.
      if (error?.status === 404) { gone(application, WITHDRAWN); return; }
      if (apply.lost(error)) {
        await loadAccount();
        if (account.status === 'ready' && !find(id)) { gone(application, WITHDRAWN); return; }
      }
      e.busy = false;
      if (error?.status === 401) { draw(); return; }
      e.problem = trouble(error, 'Couldn’t withdraw your application. Try again in a moment.');
      draw();
    }
  }

  /* "Application sent" shows the screen's own copy, which outlives an application withdrawn in another tab. */
  function lostHere(id) {
    const made = S.screen === 'apply' ? S.apply?.sent : null;
    if (!made || (id && made.id !== id) || account.status !== 'ready' || find(made.id)) return false;
    gone(made, GONE);
    return true;
  }

  function entry(el) {
    const application = find(el.getAttribute('data-id'));
    if (!application) {
      lostHere(el.getAttribute('data-id'));
      return null;
    }
    let e = open.get(application.id);
    if (!e) {
      e = blank(application, session.currentUser());
      open.set(application.id, e);
    }
    return { application, e };
  }

  const editOf = (el) => {
    const e = open.get(el.getAttribute?.('data-id'));
    return e?.editing ? e : null;
  };

  return {
    settle() { lostHere(null); },
    input(el) {
      const id = el.getAttribute('data-change');
      const e = id && editOf(el);
      if (!e) return false;
      if (e.busy) return true;
      e.answers[id] = el.value;
      apply.fit(el.parentElement);
      if (e.errors[id]) {
        delete e.errors[id];
        const slot = document.getElementById('js-c-err-' + id);
        if (slot) slot.hidden = true;
        el.setAttribute('aria-invalid', 'false');
      }
      keep(e);
      return true;
    },
    change(el) {
      if (!el.hasAttribute('data-change-file')) return false;
      const e = editOf(el);
      const file = el.files && el.files[0] ? el.files[0] : null;
      el.value = '';
      if (!e || !file) return true;
      void apply.refusal(file).then((problem) => {
        if (open.get(e.id) !== e) return;
        e.file = problem ? null : file;
        if (problem) e.errors.resume = problem; else delete e.errors.resume;
        draw();
        focus(e.file ? 'js-c-file-remove' : 'js-c-file');
      });
      return true;
    },
    /* Escape in the withdraw question keeps the application; in the form that changes one it does nothing, as in the
       apply form, so the role under the form stays open (design §17.26, T6). */
    keydown(event) {
      if (event.key !== 'Escape') return false;
      if (editOf(event.target)) return true;
      if (!event.target.closest?.('.js-sent__ask')) return false;
      const button = document.getElementById('js-sent-keep');
      if (button) button.click();
      return true;
    },
    actions: {
      'sent-edit': (el) => {
        const found = entry(el);
        if (!found) return;
        const { application, e } = found;
        const user = session.currentUser();
        Object.assign(e, blank(application, user), {
          editing: true,
          answers: {
            name: apply.nameless(user) ? application.applicantName ?? '' : '', note: application.note ?? '', replyEmail: application.replyEmail ?? '',
          },
        });
        e.emailOpen = !e.email || e.answers.replyEmail !== e.email;
        keep(e);
        draw();
        const field = document.getElementById(document.getElementById('js-c-name') ? 'js-c-name' : 'js-c-note');
        if (!field) return;
        field.scrollIntoView({ block: 'center' });
        field.focus({ preventScroll: true });
        field.setSelectionRange(field.value.length, field.value.length);
      },
      'sent-cancel': (el) => {
        const found = entry(el);
        if (!found || found.e.busy) return;
        forget(found.application.id);
        draw();
        focus('js-sent-edit');
      },
      'sent-save': (el) => { void save(el.getAttribute('data-id')); },
      'sent-file': (el) => { if (!editOf(el)?.busy) document.getElementById('js-c-file-input')?.click(); },
      'sent-file-remove': (el) => {
        const e = editOf(el);
        if (!e || e.busy) return;
        e.file = null;
        delete e.errors.resume;
        draw();
        focus('js-c-file');
      },
      'sent-email': (el) => {
        const e = editOf(el);
        if (!e) return;
        e.emailOpen = true;
        keep(e);
        draw();
        const input = document.getElementById('js-c-replyEmail');
        if (input) {
          input.focus({ preventScroll: true });
          input.select();
        }
      },
      'sent-withdraw': (el) => {
        const found = entry(el);
        if (!found) return;
        Object.assign(found.e, { asking: true, said: '', problem: '' });
        draw();
        focus('js-sent-keep');
      },
      'sent-keep': (el) => {
        const found = entry(el);
        if (!found || found.e.busy) return;
        forget(found.application.id);
        draw();
        focus('js-sent-withdraw');
      },
      'sent-withdraw-yes': (el) => { void withdraw(el.getAttribute('data-id')); },
    },
  };
}
