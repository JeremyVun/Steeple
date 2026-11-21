// Posting a role: paste a link or start blank, check the role as a seeker will
// read it, sign in, publish. The same form edits a role already posted. The
// three questions are drawn from POST_QUESTIONS (data/questions.js). Markup
// and wording are the prototype's; what it simulated is the API here.

import * as session from '@steeple-data/session.js';

import { account, load as loadAccount, organizationNamed, roleById, statementConfirmed, tookJob } from '../data/account.js';
import { addJob, forgetDetail, fromWire, keepDetail } from '../data/board.js';
import * as draftStore from '../data/draft.js';
import * as events from '../data/events.js';
import * as jobsApi from '../data/jobsApi.js';
import { POST_QUESTIONS, STATEMENT, fill } from '../data/questions.js';
import {
  HOURS_LABELS, KIND_LABELS, ROLE_LABELS, STATES, cap, dateLong, esc, labelOf, listed, payLong, payShort, plural,
} from '../data/vocab.js';
import * as router from '../core/router.js';
import { S, job } from '../state.js';
import * as botCheck from './botCheck.js';
import { rowHTML, whoLine } from './browse.js';
import { ICON } from './icons.js';
import { bodyHTML, factsHTML, summaryHTML } from './role.js';
import * as signIn from './signIn.js';

const UNREADABLE = 'We couldn’t read that page. You can fill it in here.';
const SOON = 'Try again in a minute.';
const NOT_CHECKED = 'Steeple could not check that a person is sending this. Wait a moment and try again.';

const FIELD_LABELS = {
  title: 'Role title', employer: 'Organization', city: 'Town', state: 'State', tradition: 'Tradition',
  kind: 'Kind of organization', roleType: 'Kind of role', employment: 'Employment', housing: 'Housing',
  hoursNote: 'The hours in a few words', summary: 'Summary', responsibilities: 'Responsibilities, one to a line',
  qualifications: 'Qualifications, one to a line', about: 'About your organization',
  attendance: 'Its size, in a few words', website: 'Website', benefits: 'Benefits',
};

/* What an imported listing can leave out besides the three questions
   (`missing`, docs/contracts/jobs.md): where each is on the form, and how the
   list names it. */
const ROLE_FIELDS = {
  'organization.name': { fact: 'Organization', field: 'employer', says: (d) => d.employer.trim() },
  'organization.kind': { fact: 'Kind of organization', field: 'kind', says: (d) => (d.kind ? labelOf(KIND_LABELS, d.kind) : '') },
  roleType: { fact: 'Kind of role', field: 'roleType', says: (d) => (d.roleType ? labelOf(ROLE_LABELS, d.roleType) : '') },
  employment: { fact: 'Employment', field: 'employment', says: (d) => (d.employment ? labelOf(HOURS_LABELS, d.employment) : '') },
  place: { fact: 'Town and state', field: 'city', says: (d) => (d.city.trim() && d.state ? d.city.trim() + ', ' + d.state : d.remote ? 'Remote' : '') },
  summary: { fact: 'Summary', field: 'summary', says: (d) => (d.summary.trim() ? 'Written' : '') },
};

const NEEDS = {
  title: 'a title', employer: 'the organization’s name', kind: 'the kind of organization', roleType: 'the kind of role',
  employment: 'the hours', summary: 'a summary', city: 'a town and state', state: 'a town and state',
};

const HEAD = ['title', 'employer', 'city', 'state'];
const ABOUT = ['about', 'attendance', 'website'];
const shown = new Set();

function fresh() {
  return {
    step: 'start', mode: 'blank', url: '', error: '', importing: false, draft: null, asked: [], editing: {}, typed: {},
    qErrors: {}, errors: {}, problem: '', said: '', tried: false, confirmed: false, attempt: null, sending: false,
    pending: false, editId: null, made: null, first: false, discard: false, linkCopied: false,
  };
}

function fromHeld(held) {
  return Object.assign(fresh(), {
    mode: held.mode, step: held.step, url: held.url, asked: held.asked, draft: held.draft, editId: held.editId, attempt: held.attempt,
  });
}

const kindOf = (p) => (p.mode === 'edit' ? 'edit' : 'new');
const question = (id) => POST_QUESTIONS.find((q) => q.id === id);
const answered = (d, id) => d.answers[id] != null;
const openQuestions = (d) => POST_QUESTIONS.filter((q) => !answered(d, q.id));
const lacking = (d) => draftStore.missingRequired(d);

/* What the employer sees as their answer. */
function answerText(d, q) {
  const a = d.answers[q.id];
  if (a == null) return null;
  if (q.kind === 'payRange') return payLong(a);
  const option = (q.options || []).find((o) => o.value === a);
  if (option) return q.kind === 'date' ? option.label : option.says;
  return q.kind === 'date' ? dateLong(a) : String(a);
}

function leftSaysList(d) {
  return listed(openQuestions(d).map((q) => '“' + (q.leftSaysLong || q.leftSays) + '”'));
}

/* The role as seekers will see it, from what the employer has written. */
function jobFromDraft(d) {
  const body = draftStore.requestBody(d);
  return {
    id: null, title: body.title, employer: body.organization.name, employerType: d.kind || null,
    tradition: body.organization.tradition, roleType: d.roleType, employment: d.employment, hoursNote: body.hoursNote,
    city: body.place?.town || null, state: body.place?.state || null, noFixedPlace: d.remote || !body.place?.town,
    pay: body.pay, housing: body.housing, statementOfFaith: d.answers.sof === 'yes', sofNotRequired: d.answers.sof === 'no',
    closingDate: body.closingDate, openUntilFilled: body.noClosingDate, postedDate: null,
    summary: body.summary, responsibilities: body.responsibilities, qualifications: body.qualifications,
    aboutEmployer: body.organization.about, benefitsText: body.benefitsText, attendance: body.attendance,
  };
}

/** The step the posting screen is on: 'start' | 'check' | 'sign' | 'published'. */
export const step = () => (S.post ? S.post.step : 'start');

export const isEdit = () => !!S.post && S.post.mode === 'edit';

/* A role being edited is the caller's own, read with their other roles. */
function resolveEdit() {
  const p = S.post;
  if (p.draft) return true;
  const role = roleById(p.editId);
  if (role) p.draft = draftStore.draftFromJob(role);
  return !!role;
}

/**
 * The screen is being shown: for a new role, or for changes to the role
 * `editId`. `wanted` is the step the history entry was made on, when it has one.
 */
export function arrive(editId, wanted) {
  if (editId) {
    if (S.post && S.post.mode === 'edit' && S.post.editId === editId) return;
    const held = session.isSignedIn() ? draftStore.restore('edit') : null;
    S.post = held && held.editId === editId ? fromHeld(held) : Object.assign(fresh(), { mode: 'edit', editId });
    S.post.step = 'check';
    resolveEdit();
    return;
  }
  if (!S.post || S.post.mode === 'edit') {
    const held = draftStore.restore('new');
    S.post = held ? fromHeld(held) : fresh();
  }
  const p = S.post;
  let next = wanted || p.step;
  // A role that has been published is not offered for publishing again.
  if (p.made && next !== 'published') { S.post = fresh(); return; }
  if (next === 'published' && !p.made) next = p.draft ? 'check' : 'start';
  if (next !== 'start' && next !== 'published' && !p.draft) next = 'start';
  if (next === 'sign' && Object.keys(lacking(p.draft)).length) next = 'check';
  p.step = next;
}

/** "Post a role" was pressed: a role already begun is picked up where it was left. */
export function begin() {
  const p = S.post;
  if (p && p.mode !== 'edit' && p.draft && !p.made) {
    p.step = 'check';
    return;
  }
  const held = draftStore.restore('new');
  S.post = held ? Object.assign(fromHeld(held), { step: 'check' }) : fresh();
}

/* ── the check screen ───────────────────────────────────────────────── */

function errorHTML(key) {
  const text = S.post.errors[key];
  return '<p class="js-q__error" role="alert" id="js-err-' + key + '"' + (text ? '' : ' hidden') + '>' + esc(text || '') + '</p>';
}

function inputHTML(key, multiline, placeholder) {
  const value = S.post.draft[key] || '';
  const id = 'js-f-' + key;
  const hint = placeholder ? ' placeholder="' + esc(placeholder) + '"' : '';
  return '<label class="js-label js-label--tight" for="' + id + '">' + FIELD_LABELS[key] + '</label>'
    + (multiline
      ? '<textarea class="js-input" id="' + id + '" data-field="' + key + '" rows="' + multiline + '"' + hint + '>' + esc(value) + '</textarea>'
      : '<input class="js-input" id="' + id + '" data-field="' + key + '" type="text" value="' + esc(value) + '"' + hint + '>')
    + errorHTML(key);
}

function selectHTML(key, pairs, blank, short) {
  const value = S.post.draft[key];
  return '<select class="js-input js-select' + (short ? ' js-select--short' : '') + '" id="js-f-' + key + '" data-field="' + key
    + '" aria-label="' + FIELD_LABELS[key] + '">' + (blank === null ? '' : '<option value="">' + blank + '</option>')
    + pairs.map((p) => '<option value="' + p[0] + '"' + (p[0] === value ? ' selected' : '') + '>' + esc(p[1]) + '</option>').join('')
    + '</select>';
}

function forced(keys) {
  const p = S.post;
  const short = lacking(p.draft);
  return keys.some((key) => p.errors[key] || short[key]);
}

function editing(key) {
  const p = S.post;
  if (p.mode === 'blank' || p.editing[key]) return true;
  if (key === 'title') return forced(HEAD);
  if (key === 'about') return forced(ABOUT);
  return forced([key]);
}

function editButton(key, what) {
  return '<button type="button" class="js-edit" id="js-edit-' + key + '" data-act="post-edit" data-field="' + key
    + '" aria-label="Edit ' + what + '">Edit</button>';
}

function doneButton(key) {
  return S.post.mode === 'blank' ? ''
    : '<button type="button" class="pill js-pill js-done" id="js-done-' + key + '" data-act="post-done" data-field="' + key + '">Done</button>';
}

function addButton(key, what) {
  return '<div class="js-sect js-sect--add"><button type="button" class="js-textbtn" id="js-edit-' + key
    + '" data-act="post-edit" data-field="' + key + '">Add ' + what + '</button></div>';
}

function questionHTML(q) {
  const p = S.post;
  const d = p.draft;
  const t = p.typed;
  const found = p.mode === 'import' && p.asked.indexOf(q.id) !== -1;
  const vars = { employer: d.employer || 'your organization' };
  let fields = '';
  if (q.kind === 'payRange') {
    const period = t.period || 'year';
    fields = '<input class="js-input js-input--num" id="js-pay-min" data-typed="min" inputmode="numeric" aria-label="Lowest pay in dollars" '
      + 'placeholder="From $" value="' + esc(t.min || '') + '">'
      + '<input class="js-input js-input--num" id="js-pay-max" data-typed="max" inputmode="numeric" aria-label="Highest pay in dollars" '
      + 'placeholder="To $" value="' + esc(t.max || '') + '">'
      + '<select class="js-input js-select js-select--short" id="js-pay-period" data-typed="period" aria-label="Pay period">'
      + [['year', 'a year'], ['hour', 'an hour'], ['month', 'a month']].map((o) => '<option value="' + o[0] + '"'
        + (o[0] === period ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>'
      + '<button type="button" class="pill js-pill" id="js-pay-add" data-act="post-answer" data-q="pay" data-value="range">Add pay</button>';
  } else if (q.kind === 'date') {
    fields = '<input class="js-input js-input--date" id="js-closes" data-typed="closes" type="text" inputmode="numeric" autocomplete="off" '
      + 'aria-label="Closing date" placeholder="MM/DD/YYYY" value="' + esc(t.closes || '') + '">'
      + '<button type="button" class="pill js-pill" id="js-closes-add" data-act="post-answer" data-q="' + q.id + '" data-value="date">Add date</button>';
  }
  (q.options || []).forEach((o) => {
    fields += '<button type="button" class="pill js-pill" id="js-answer-' + q.id + '-' + o.value + '" data-act="post-answer" data-q="'
      + q.id + '" data-value="' + o.value + '">' + esc(o.label) + '</button>';
  });
  if (q.mayLeave) {
    fields += '<button type="button" class="js-textbtn js-q__leave" id="js-leave-' + q.id + '" data-act="post-leave" data-q="' + q.id + '">'
      + esc(q.leave) + '</button>';
  }
  if (!shown.has(q.id)) {
    shown.add(q.id);
    events.questionShown('post', q.id);
  }
  return '<div class="js-q' + (found ? ' js-q--found' : '') + '" id="js-q-' + q.id + '"><p class="js-q__ask">'
    + esc(fill(found ? q.askFound : q.ask, vars)) + '</p>'
    + '<p class="js-q__why">' + esc(fill(q.why, vars).trim()) + '</p>'
    + (p.qErrors[q.id] ? '<p class="js-q__error" role="alert">' + esc(p.qErrors[q.id]) + '</p>' : '')
    + '<div class="js-q__fields">' + fields + '</div></div>';
}

function factEdit(q) {
  const d = S.post.draft;
  const value = answerText(d, q);
  let inner;
  if (value) {
    inner = '<span class="js-fact__value">' + esc(value) + '</span><button type="button" class="js-edit" id="js-reopen-' + q.id
      + '" data-act="post-reopen" data-q="' + q.id + '" aria-label="Change ' + q.fact.toLowerCase() + '">Change</button>';
  } else if (d.left[q.id]) {
    inner = '<span class="js-fact__left"><span class="js-fact__value is-none">Left for now</span>'
      + '<span class="js-fact__note">Seekers will see “' + esc(q.leftSays) + '”. You can add it later.</span></span>'
      + '<button type="button" class="js-edit" id="js-reopen-' + q.id + '" data-act="post-reopen" data-q="' + q.id
      + '" aria-label="Answer ' + q.fact.toLowerCase() + '">Answer</button>';
  } else {
    inner = questionHTML(q);
  }
  const open = !value && !d.left[q.id];
  return '<div class="js-fact' + (open ? ' js-fact--ask' : ' js-fact--edit') + '"><dt>' + q.fact + '</dt><dd>' + inner + '</dd></div>';
}

function selectFact(key, pairs, blank, more) {
  return '<div class="js-fact js-fact--edit"><dt>' + FIELD_LABELS[key] + '</dt><dd class="js-fact__fields">'
    + selectHTML(key, pairs, blank, true) + (more || '') + errorHTML(key) + '</dd></div>';
}

function headHTML() {
  const p = S.post;
  const d = p.draft;
  if (!editing('title')) {
    return '<header class="js-role__head"><div class="js-sect__head"><h1 class="js-role__title">' + esc(d.title) + '</h1>'
      + editButton('title', 'the title, organization and town') + '</div>'
      + '<p class="js-role__who">' + esc(whoLine(jobFromDraft(d))) + '</p></header>';
  }
  // A role keeps the employer it was posted for (PATCH /jobs/{id}).
  const employer = p.mode === 'edit'
    ? '<p class="js-label js-label--tight">' + FIELD_LABELS.employer + '</p><p class="js-static">' + esc(d.employer) + '</p>'
    : inputHTML('employer');
  return '<div class="js-sect" id="js-head-edit">' + inputHTML('title') + employer
    + '<div class="js-pair js-pair--state"><div>' + inputHTML('city') + '</div><div><label class="js-label js-label--tight" for="js-f-state">'
    + FIELD_LABELS.state + '</label>' + selectHTML('state', STATES, 'Choose') + errorHTML('state') + '</div></div>'
    + '<button type="button" class="js-check js-check--plain" id="js-f-remote" role="checkbox" aria-checked="' + d.remote
    + '" data-act="post-remote"><span class="js-check__box">' + ICON.tick + '</span><span>The role is remote</span></button>'
    + (d.remote ? '<p class="js-note">For a remote role the town is your head office, and you can leave it out.</p>' : '')
    + doneButton('title') + '</div>';
}

function sectionEdit(key, title, multiline, what) {
  const d = S.post.draft;
  if (editing(key)) return '<div class="js-sect">' + inputHTML(key, multiline) + doneButton(key) + '</div>';
  if (!d[key].trim()) return addButton(key, what);
  const isList = key === 'responsibilities' || key === 'qualifications';
  const body = isList
    ? '<ul class="js-points">' + d[key].split('\n').filter((line) => line.trim()).map((line) => '<li>' + esc(line) + '</li>').join('') + '</ul>'
    : key === 'summary' ? summaryHTML(d[key]) : '<p>' + esc(d[key]) + '</p>';
  if (!title) return '<div class="js-sect js-sect--bare"><div class="js-sect__text">' + body + '</div>' + editButton(key, 'the summary') + '</div>';
  return '<div class="js-sect"><div class="js-sect__head"><h2 class="js-h2">' + title + '</h2>'
    + editButton(key, title.toLowerCase()) + '</div>' + body + '</div>';
}

function aboutEdit() {
  const d = S.post.draft;
  const title = 'About ' + esc(d.employer.trim() || 'your organization');
  if (editing('about')) {
    return '<div class="js-sect">' + inputHTML('about', 3) + inputHTML('attendance', 0, 'For example, about 400 on a Sunday')
      + inputHTML('website', 0, 'https://') + doneButton('about') + '</div>';
  }
  if (!ABOUT.some((key) => d[key].trim())) return addButton('about', 'something about your organization');
  return '<div class="js-sect"><div class="js-sect__head"><h2 class="js-h2">' + title + '</h2>' + editButton('about', 'what is said about your organization')
    + '</div>' + ABOUT.filter((key) => d[key].trim()).map((key) => '<p>' + esc(d[key].trim()) + '</p>').join('') + '</div>';
}

function checkHTML() {
  const d = S.post.draft;
  const tradition = editing('tradition') || !d.tradition
    ? '<div class="js-fact js-fact--edit"><dt>Tradition</dt><dd class="js-fact__fields"><input class="js-input" id="js-f-tradition" data-field="tradition" '
      + 'type="text" aria-label="Tradition" value="' + esc(d.tradition) + '" placeholder="For example, Anglican (ACNA)">' + errorHTML('tradition') + '</dd></div>'
    : '<div class="js-fact js-fact--edit"><dt>Tradition</dt><dd><span class="js-fact__value">' + esc(d.tradition) + '</span>'
      + editButton('tradition', 'the tradition') + '</dd></div>';
  const hours = '<input class="js-input js-input--hours" id="js-f-hoursNote" data-field="hoursNote" type="text" aria-label="'
    + FIELD_LABELS.hoursNote + '" value="' + esc(d.hoursNote) + '" placeholder="For example, 25 hours a week">' + errorHTML('hoursNote');
  return '<article class="js-role js-role--edit">' + headHTML()
    + '<dl class="js-facts">' + factEdit(question('pay')) + selectFact('employment', HOURS_LABELS, 'Choose', hours)
    + factEdit(question('closes')) + tradition + factEdit(question('sof'))
    + selectFact('housing', [['yes', 'Offered'], ['no', 'Not offered']], 'Not stated')
    + selectFact('roleType', ROLE_LABELS, 'Choose') + selectFact('kind', KIND_LABELS, 'Choose') + '</dl>'
    + '<div class="js-role__body">'
    + sectionEdit('summary', '', 4, 'a summary')
    + sectionEdit('responsibilities', 'Responsibilities', 6, 'responsibilities')
    + sectionEdit('qualifications', 'Qualifications', 5, 'qualifications')
    + aboutEdit()
    + sectionEdit('benefits', 'Benefits', 2, 'benefits')
    + '</div></article>';
}

function statusRow(d, status) {
  return '<ul class="js-list"><li class="js-item"><div class="js-row js-row--static"><span class="js-row__title">' + esc(d.title) + '</span>'
    + '<span class="js-row__pay is-none">' + esc(status) + '</span>'
    + '<span class="js-row__meta">' + esc(whoLine(jobFromDraft(d))) + '</span></div></li></ul>';
}

/* An organization that has signed in and confirmed the statement publishes
   straight from the role. */
function canPublish() {
  return signIn.ready() && account.status === 'ready' && statementConfirmed(S.post.draft.employer) && !botCheck.shown();
}

function needs(d) {
  return [...new Set(Object.keys(lacking(d)).map((key) => NEEDS[key]))];
}

function noteText(p) {
  const d = p.draft;
  const open = openQuestions(d);
  const short = p.mode === 'import' || p.tried ? needs(d) : [];
  const first = short.length ? 'The role needs ' + listed(short) + ' before it can be published.' : '';
  if (!open.length) return first || 'Everything a seeker looks for first is there.';
  return (first ? first + ' You can go on without the others. ' : 'You can go on without ' + (open.length === 1 ? 'it' : 'them') + '. ')
    + 'Seekers will see ' + leftSaysList(d) + '.';
}

function statusOf(d, id) {
  const q = question(id);
  if (q) {
    const value = answerText(d, q);
    return { fact: q.fact, value, left: !value && d.left[id] };
  }
  const field = ROLE_FIELDS[id];
  return { fact: field.fact, value: field.says(d) || null, left: false };
}

function checkList() {
  const p = S.post;
  const d = p.draft;
  const ids = p.mode === 'import' ? p.asked : POST_QUESTIONS.map((q) => q.id);
  const heading = p.mode === 'import' ? cap(plural(ids.length, 'thing')) + ' your listing did not say' : 'Three things seekers look for first';
  const qs = ids.length ? '<h2 class="js-sub">' + heading + '</h2><ul class="js-list">' + ids.map((id) => {
    const s = statusOf(d, id);
    return '<li class="js-item"><button type="button" class="js-placerow" id="js-jump-' + id.replace('.', '-') + '" data-act="post-jump" data-q="'
      + id + '"><span class="js-placerow__name">' + s.fact + '</span><span class="js-placerow__n' + (s.value ? '' : s.left ? ' is-left' : ' is-open')
      + '">' + esc(s.value || (s.left ? 'Left for now' : 'To answer')) + '</span></button></li>';
  }).join('') + '</ul>' : '';
  const go = p.mode === 'edit' ? (p.sending ? 'Saving' : 'Save changes') : canPublish() ? (p.sending ? 'Publishing' : 'Publish the role') : 'Continue';
  const aside = p.mode === 'edit'
    ? '<button type="button" class="js-textbtn" id="js-edit-discard" data-act="post-edit-discard">Discard changes</button>'
    : p.discard
      ? '<p class="js-note" role="status">Discard this role and start again?</p>'
        + '<button type="button" class="js-textbtn" id="js-restart-yes" data-act="post-restart-yes">Discard it</button>'
        + '<button type="button" class="js-textbtn" id="js-restart-no" data-act="post-restart-no">Keep it</button>'
      : '<button type="button" class="js-textbtn" id="js-restart" data-act="post-restart">Start again</button>';
  return qs + '<p class="js-note js-office__note">' + esc(noteText(p)) + '</p>'
    + (p.problem ? '<p class="js-q__error js-office__note" role="alert" id="js-post-problem">' + esc(p.problem) + '</p>' : '')
    + '<div class="js-office__go js-office__go--bar"><button type="button" class="pill pill--primary" id="js-continue" '
    + 'data-act="post-continue"' + (p.sending ? ' disabled' : '') + '>' + go + '</button></div>'
    + '<div class="js-office__go js-office__go--quiet">' + aside + '</div>';
}

/* Asked once per organization, in the last step before the first role is
   published. The wording is STATEMENT and nowhere else. */
function statementHTML(d) {
  return '<div class="js-statement"><p class="js-statement__why">' + esc(d.employer || 'Your organization')
    + ' confirms this once, before its first role is published.</p>'
    + '<blockquote class="js-statement__text">' + esc(STATEMENT.text) + '</blockquote>'
    + '<button type="button" class="js-check" id="js-confirm" role="checkbox" aria-checked="' + !!S.post.confirmed
    + '" data-act="confirm-toggle"><span class="js-check__box">' + ICON.tick + '</span><span>' + esc(STATEMENT.confirm) + '</span></button>'
    + '<p class="js-statement__note">' + esc(STATEMENT.note) + '</p></div>';
}

function syncSign(el) {
  const p = S.post;
  const tick = el.querySelector('#js-confirm');
  if (tick) tick.setAttribute('aria-checked', String(!!p.confirmed));
  const go = el.querySelector('#js-publish');
  if (go) {
    go.disabled = p.sending || (!!tick && !p.confirmed);
    go.textContent = p.sending ? 'Publishing' : 'Publish the role';
  }
  const problem = el.querySelector('#js-publish-problem');
  if (problem) {
    problem.textContent = p.problem;
    problem.hidden = !p.problem;
  }
}

function signLeft() {
  const p = S.post;
  const d = p.draft;
  const standing = signIn.state();
  const frame = (inner) => statusRow(d, payShort(d.answers.pay) || 'Pay not stated') + '<div class="js-sign">' + inner + '</div>'
    + '<div class="js-office__go js-office__go--quiet"><button type="button" class="js-textbtn" id="js-post-back" data-act="post-back">'
    + 'Back to the role</button></div>';
  const head = '<h1 class="js-office__title">Publish the role</h1>';
  if (standing === 'unknown' || standing === 'checking') return { head, key: 'post-sign:wait', list: frame('') };
  if (standing === 'out') {
    return {
      head,
      key: 'post-sign:out',
      list: frame('<p class="js-sign__ask">Sign in, so Steeple knows where to send applications. There is nothing else to set up.</p>'
        + '<div id="js-signin-slot"></div>'),
    };
  }
  if (standing === 'agree') return { head, key: 'post-sign:agree', list: frame('<div id="js-signin-slot"></div>') };
  const user = session.currentUser();
  const who = '<p class="js-sign__ask">Publishing as ' + esc(user.displayName) + '. Applications are emailed to ' + esc(user.email) + '.</p>';
  if (account.status === 'failed') {
    return {
      head,
      key: 'post-sign:failed',
      list: frame(who + '<p class="js-q__error" role="alert">Your roles could not be read, so Steeple cannot tell whether your organization '
        + 'has posted before.</p><button type="button" class="pill js-pill js-sign__go" id="js-account-reload" data-act="account-reload">Try again</button>'),
    };
  }
  if (account.status !== 'ready') return { head, key: 'post-sign:reading', list: frame(who) };
  const asks = !statementConfirmed(d.employer);
  return {
    head,
    key: 'post-sign:in:' + user.id + ':' + asks,
    sync: syncSign,
    list: frame(who + (asks ? statementHTML(d) : '') + '<div id="js-botcheck-slot"></div>'
      + '<p class="js-q__error" role="alert" id="js-publish-problem" hidden></p>'
      + '<button type="button" class="pill pill--primary js-sign__go" id="js-publish" data-act="post-publish">Publish the role</button>'),
  };
}

/** @returns {{head:string, list:string, key?:string, sync?:(el:HTMLElement)=>void}} */
export function postLeft() {
  const p = S.post;
  const d = p.draft;
  if (p.mode === 'edit' && !d) return { head: '<h1 class="js-office__title">Edit the role</h1>', list: '' };
  if (p.step === 'start') {
    return {
      head: '<h1 class="js-office__title">Post a role</h1>',
      list: '<div class="js-prose"><p>Posting is free. There is no trial period and no card to enter.</p>'
        + '<p>The role is public as soon as you publish it.</p>'
        + '<p>The first time, you confirm a two-sentence statement of belief for your organization. It is asked once.</p></div>'
        + '<div class="js-office__go js-office__go--quiet"><button type="button" class="js-textbtn" id="js-already-posted" data-act="posted">'
        + 'Already posted? See the roles you posted</button></div>',
    };
  }
  if (p.step === 'check') {
    const title = p.mode === 'edit' ? 'Edit the role' : p.mode === 'import' ? 'Check the role' : 'Write the role';
    const intro = p.said ? '<p class="js-office__intro" role="status" id="js-post-said">' + esc(p.said) + '</p>'
      : '<p class="js-office__intro">' + (p.mode === 'edit' ? 'Seekers see your changes as soon as you save them.'
        : p.mode === 'import' ? 'Filled in from ' + esc(d.host || 'your link') + '. Check that it reads the way you want a seeker to read it.'
          : 'Write the role the way you want a seeker to read it.') + '</p>';
    return { head: '<h1 class="js-office__title">' + title + '</h1>' + intro, list: checkList() };
  }
  if (p.step === 'sign') return signLeft();
  return {
    head: '<h1 class="js-office__title">' + esc(d.employer) + '</h1>',
    list: statusRow(d, 'Live')
      + '<div class="js-office__go"><button type="button" class="pill js-pill" id="js-post-another" data-act="post">Post another role</button></div>',
  };
}

function syncStart(el) {
  const p = S.post;
  const error = el.querySelector('#js-url-error');
  error.textContent = p.error;
  const go = el.querySelector('#js-import');
  go.disabled = p.importing;
  go.textContent = p.importing ? 'Reading the page' : 'Fill in from this link';
  el.querySelector('#js-blank').disabled = p.importing;
}

function publishedHTML() {
  const p = S.post;
  const d = p.draft;
  const open = openQuestions(d);
  const j = job(p.made.slug) || fromWire(p.made);
  return '<div class="js-page js-page--top js-published"><h1 class="js-h1">Published</h1>'
    + '<p class="js-lead">' + esc(j.title) + ' is public on Steeple now. This is how seekers see it in the list.</p>'
    + '<div class="js-preview">' + rowHTML(j) + '</div>'
    + '<p class="js-label" id="js-link-label">The role’s address</p>'
    + '<p class="js-link"><span class="js-link__url" id="js-role-link">' + esc(router.roleAddress(j.id)) + '</span>'
    + '<button type="button" class="pill js-pill js-pill--said' + (p.linkCopied ? ' is-said' : '') + '" id="js-copy-link" data-act="post-copy-link">'
    + (p.linkCopied ? 'Link copied' : 'Copy link') + '</button></p>'
    + (open.length ? '<p class="js-lead">You left ' + (open.length === 1 ? 'one question' : open.length + ' questions')
      + ' open, so seekers will see ' + esc(leftSaysList(d)) + '.</p>' : '')
    + (p.first ? '<p class="js-lead">' + esc(j.employer) + ' has confirmed the statement, so later roles are published without that step.</p>' : '')
    + '<div class="js-page__row js-page__row--pair">'
    + '<button type="button" class="pill pill--primary" id="js-see-role" data-act="row" data-role="' + esc(j.id) + '">See the role</button>'
    + '<button type="button" class="js-textbtn" id="js-see-roles" data-act="posted">Roles you posted</button>'
    + '</div></div>';
}

/** @returns {{key:string|null, html:string, sync?:(el:HTMLElement)=>void}} */
export function postSheet() {
  const p = S.post;
  if (p.mode === 'edit' && !p.draft) {
    return { key: 'post-edit-wait', html: '<div class="js-page js-page--top"><p class="js-lead" role="status">Loading the role</p></div>' };
  }
  if (p.step === 'start') {
    return {
      key: 'post-start',
      sync: syncStart,
      html: '<div class="js-page js-page--top"><h2 class="js-h1">Is the role already posted somewhere?</h2>'
        + '<p class="js-lead">Paste its link and Steeple fills in the page for you.</p>'
        + '<label class="js-label" for="js-url">Link to the role</label>'
        + '<input class="js-input" id="js-url" data-typed="url" type="url" inputmode="url" autocomplete="off" placeholder="https://" value="' + esc(p.url) + '">'
        + '<p class="js-q__error js-note--slot" role="alert" id="js-url-error"></p>'
        + '<div id="js-botcheck-slot"></div>'
        + '<div class="js-page__row"><button type="button" class="pill pill--primary" id="js-import" data-act="post-import">'
        + 'Fill in from this link</button></div>'
        + '<p class="js-lead js-lead--second">Not posted anywhere yet?</p>'
        + '<div class="js-page__row"><button type="button" class="pill js-pill" id="js-blank" data-act="post-blank">'
        + 'Start with a blank role</button></div></div>',
    };
  }
  if (p.step === 'check') return { key: null, html: checkHTML() };
  if (p.step === 'sign') {
    const j = jobFromDraft(p.draft);
    return {
      key: null,
      html: '<article class="js-role js-role--preview"><p class="js-preview__say">How seekers will see it</p>'
        + '<header class="js-role__head"><h1 class="js-role__title">' + esc(j.title) + '</h1>'
        + '<p class="js-role__who">' + esc(whoLine(j)) + '</p></header>'
        + factsHTML(j) + '<div class="js-role__body">' + bodyHTML(j) + '</div></article>',
    };
  }
  return { key: null, html: publishedHTML() };
}

/* ── what each press does ───────────────────────────────────────────── */

export function install(page) {
  let saving = 0;
  let leftShown = '';

  function keep() {
    window.clearTimeout(saving);
    const p = S.post;
    if (p && p.draft && !p.made) draftStore.save(kindOf(p), p);
  }

  function keepSoon() {
    window.clearTimeout(saving);
    saving = window.setTimeout(keep, 300);
  }

  // A tab closed or reloaded mid-word still keeps the word.
  window.addEventListener('pagehide', keep);

  // Signing out, here or in another tab, leaves none of the person's roles in this tab (design §14a).
  let signedIn = session.isSignedIn();
  session.onSessionChange((held) => {
    if (signedIn && !held) {
      window.clearTimeout(saving);
      draftStore.forget('new');
      draftStore.forget('edit');
      S.post = null;
      if (S.screen === 'post') page.render();
    }
    signedIn = !!held;
  });

  function focus(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    el.focus({ preventScroll: true });
  }

  function toStep(next, mode) {
    S.post.step = next;
    keep();
    page.commit(mode || 'push', { sheetTop: true, listTop: true }, { post: next });
    window.scrollTo(0, 0);
  }

  function startPost(mode, made, said, asked) {
    const p = S.post;
    Object.assign(p, fresh(), {
      url: p.url, mode, draft: made || draftStore.blankDraft(account.jobs[0] ?? null), said: said || '', asked: asked || [],
    });
    shown.clear();
    events.postStarted(mode);
    toStep('check');
  }

  async function importLink() {
    const p = S.post;
    if (p.importing) return;
    const link = p.url.trim();
    if (!link) {
      p.error = 'Paste a link first, or start with a blank role.';
      page.render();
      focus('js-url');
      return;
    }
    p.error = '';
    p.importing = true;
    page.render();
    try {
      const answer = await jobsApi.importJob(link, botCheck.take());
      if (S.post !== p) return;
      const made = draftStore.draftFromImport(answer, link, organizationNamed(answer.organization?.name));
      const short = lacking(made);
      const asked = (answer.missing ?? []).filter((id) => (question(id) ? !answered(made, id)
        : ROLE_FIELDS[id] && (id === 'place' ? short.city || short.state : short[ROLE_FIELDS[id].field])));
      startPost('import', made, '', asked);
    } catch (error) {
      if (S.post !== p) return;
      p.importing = false;
      if (error?.status === 429) p.error = SOON;
      else if (error?.code === 'turnstile_failed') p.error = NOT_CHECKED;
      else if (error?.status === 0 || error?.status >= 500) {
        p.error = 'Steeple could not read the page just now. Try again in a moment, or start with a blank role.';
      } else {
        startPost('blank', null, UNREADABLE);
        return;
      }
      page.render();
    }
  }

  /* Figures or a date typed into a question and not yet added are taken as
     its answer, or the question says what is wrong with them. */
  function takeTyped(id) {
    const p = S.post;
    const t = p.typed;
    const d = p.draft;
    delete p.qErrors[id];
    if (id === 'pay') {
      const number = (text) => Number(String(text || '').replace(/[^0-9.]/g, ''));
      const min = number(t.min);
      const max = number(t.max);
      if (!min) p.qErrors.pay = 'Enter the lowest pay as a number, for example 60000.';
      else if (max && max < min) p.qErrors.pay = 'The highest figure can’t be lower than the lowest.';
      else d.answers.pay = { min, max: max > min ? max : null, period: t.period || 'year', text: null };
    } else {
      const date = draftStore.parseDate(t.closes);
      if (!date) p.qErrors[id] = 'Enter the date as month, day, year, for example 01/15/2027.';
      else if (draftStore.datePassed(date)) p.qErrors[id] = 'Choose a closing date that hasn’t passed.';
      else d.answers[id] = date;
    }
    if (p.qErrors[id]) return false;
    d.left[id] = false;
    return true;
  }

  function settleTyped() {
    const p = S.post;
    const t = p.typed;
    let fine = true;
    if (!answered(p.draft, 'pay') && (String(t.min || '').trim() || String(t.max || '').trim())) fine = takeTyped('pay') && fine;
    if (!answered(p.draft, 'closes') && String(t.closes || '').trim()) fine = takeTyped('closes') && fine;
    return fine;
  }

  function reopen(id, keepAnswer) {
    const p = S.post;
    const a = p.draft.answers[id];
    if (id === 'pay' && a) Object.assign(p.typed, { min: String(a.min), max: a.max == null ? '' : String(a.max), period: a.period });
    if (id === 'closes' && a && a !== 'none') p.typed.closes = draftStore.dateTyped(a);
    if (!keepAnswer) p.draft.answers[id] = null;
    p.draft.left[id] = false;
  }

  /* Show what is wrong beside each field, with the first in view. */
  function showErrors(fields, other) {
    const p = S.post;
    p.errors = {};
    Object.entries(fields).forEach(([key, sentence]) => {
      if (question(key)) {
        reopen(key);
        p.qErrors[key] = sentence;
      } else {
        p.errors[key] = sentence;
      }
    });
    p.problem = (other || []).join(' ');
    p.tried = true;
    const first = Object.keys(FIELD_LABELS).find((key) => p.errors[key]);
    const asked = POST_QUESTIONS.find((q) => p.qErrors[q.id]);
    if (p.step !== 'check') toStep('check', 'replace'); else page.render();
    if (first) focus('js-f-' + first);
    else if (asked) focus(asked.kind === 'payRange' ? 'js-pay-min' : 'js-closes');
  }

  function refused(error, verb) {
    const p = S.post;
    const problem = error?.problem ?? null;
    // An answer that never arrived may still have published, so the same key
    // asks again. A refusal made nothing, and the next attempt is a new one.
    if (error?.status >= 400 && error?.status < 500) p.attempt = null;
    if (error?.status === 422 && problem?.errors) {
      const sorted = draftStore.fieldErrors(problem);
      showErrors(sorted.fields, sorted.other);
      return;
    }
    if (error?.code === 'agreements_required') {
      p.pending = true;
      signIn.recheck();
      return;
    }
    if (error?.status === 401) return;
    if (error?.code === 'affirmation_required') void loadAccount();
    p.problem = error?.status === 429 ? SOON
      : error?.code === 'turnstile_failed' ? NOT_CHECKED
        : error?.code === 'not_found' ? 'This role could not be found. It may have been deleted.'
          : ['affirmation_required', 'invalid_statement', 'too_many_roles'].indexOf(error?.code) !== -1 && problem?.detail ? problem.detail
            : error?.timedOut ? 'Steeple is taking longer than usual to answer. Try again in a moment.'
              : error?.status === 0 ? 'Steeple could not be reached, so the role was not ' + verb + '. Try again in a moment.'
                : 'The role could not be ' + verb + '. Try again in a moment.';
    keep();
    page.render();
  }

  async function publish() {
    const p = S.post;
    const d = p.draft;
    const asks = !statementConfirmed(d.employer);
    if (p.sending || (asks && !p.confirmed)) return;
    p.sending = true;
    p.problem = '';
    if (!p.attempt) p.attempt = window.crypto.randomUUID();
    keep();
    page.render();
    try {
      const made = await jobsApi.publishJob({
        ...draftStore.requestBody(d), statementVersion: asks ? STATEMENT.version : null, turnstileToken: botCheck.take(),
      }, p.attempt);
      p.sending = false;
      p.made = made;
      p.first = asks;
      draftStore.forget('new');
      addJob(fromWire(made));
      keepDetail(made);
      tookJob(made);
      void loadAccount();
      page.reloadBoard();
      p.step = 'published';
      page.commit('replace', { sheetTop: true, listTop: true }, { post: 'published' });
      window.scrollTo(0, 0);
      document.getElementById('js-see-role')?.focus({ preventScroll: true });
    } catch (error) {
      p.sending = false;
      refused(error, 'published');
    }
  }

  async function saveEdit() {
    const p = S.post;
    if (p.sending) return;
    const role = roleById(p.editId);
    p.sending = true;
    p.problem = '';
    page.render();
    try {
      const body = draftStore.requestBody(p.draft);
      if (role) body.organization.name = role.employer.name;
      const made = await jobsApi.editJob(p.editId, body);
      draftStore.forget('edit');
      forgetDetail(made.slug);
      tookJob(made);
      void loadAccount();
      page.reloadBoard();
      S.post = null;
      page.toPosted(made.id, 'Your changes are saved.');
    } catch (error) {
      p.sending = false;
      refused(error, 'saved');
    }
  }

  function goOn() {
    const p = S.post;
    if (p.sending) return;
    const typedFine = settleTyped();
    const short = lacking(p.draft);
    if (!typedFine || Object.keys(short).length) {
      const first = POST_QUESTIONS.find((q) => p.qErrors[q.id]);
      p.errors = short;
      p.tried = true;
      keep();
      page.render();
      const field = Object.keys(FIELD_LABELS).find((key) => short[key]);
      if (field) focus('js-f-' + field);
      else if (first) focus(first.kind === 'payRange' ? 'js-pay-min' : 'js-closes');
      return;
    }
    p.errors = {};
    p.problem = '';
    if (p.mode === 'edit') { void saveEdit(); return; }
    if (canPublish()) { void publish(); return; }
    toStep('sign');
  }

  function redrawLeft() {
    if (S.screen !== 'post' || S.post.step !== 'check') return;
    const html = checkList();
    if (html === leftShown) return;
    leftShown = html;
    page.list.innerHTML = html;
  }

  /* The role being edited arrives with the account. Without one, or when it
     is not this account's, the list of posted roles says so. */
  function settleEdit() {
    const p = S.post;
    if (S.screen !== 'post' || !p || p.mode !== 'edit') return;
    if (signIn.state() === 'out') { page.toPosted(p.editId); return; }
    if (p.draft || account.status !== 'ready') return;
    if (resolveEdit()) page.render(); else page.toPosted(p.editId);
  }

  return {
    accountChanged: settleEdit,
    signInChanged() {
      settleEdit();
      const p = S.post;
      if (S.screen === 'post' && p && p.pending && signIn.ready()) {
        p.pending = false;
        if (p.mode === 'edit') void saveEdit(); else void publish();
      }
    },
    input(el) {
      const p = S.post;
      if (S.screen !== 'post' || !p) return false;
      const typed = el.getAttribute('data-typed');
      if (typed) {
        if (typed === 'url') p.url = el.value; else p.typed[typed] = el.value;
        return true;
      }
      const key = el.getAttribute('data-field');
      if (!key || !p.draft || el.tagName === 'BUTTON') return false;
      p.draft[key] = el.value;
      if (p.errors[key]) {
        delete p.errors[key];
        const slot = document.getElementById('js-err-' + key);
        if (slot) slot.hidden = true;
      }
      if (el.tagName === 'SELECT') {
        keep();
        page.render();
      } else {
        keepSoon();
        redrawLeft();
      }
      return true;
    },
    keydown(event) {
      if (event.key !== 'Enter' || S.screen !== 'post') return false;
      const id = event.target.id;
      if (id === 'js-url') void importLink();
      else if (id === 'js-pay-min' || id === 'js-pay-max') { takeTyped('pay'); keep(); page.render(); }
      else if (id === 'js-closes') { takeTyped('closes'); keep(); page.render(); }
      else return false;
      event.preventDefault();
      return true;
    },
    actions: {
      'post-import': () => { void importLink(); },
      'post-blank': () => { startPost('blank'); },
      'post-answer': (el) => {
        const p = S.post;
        const id = el.getAttribute('data-q');
        const value = el.getAttribute('data-value');
        if (value === 'range' || value === 'date') takeTyped(id);
        else {
          delete p.qErrors[id];
          p.draft.answers[id] = value;
          p.draft.left[id] = false;
        }
        keep();
        page.render();
        if (!p.qErrors[id]) document.getElementById('js-reopen-' + id)?.focus({ preventScroll: true });
      },
      'post-leave': (el) => {
        const p = S.post;
        const id = el.getAttribute('data-q');
        p.draft.left[id] = true;
        delete p.qErrors[id];
        events.questionLeft('post', id);
        keep();
        page.render();
        document.getElementById('js-reopen-' + id)?.focus({ preventScroll: true });
      },
      'post-reopen': (el) => {
        const id = el.getAttribute('data-q');
        reopen(id);
        keep();
        page.render();
        const q = question(id);
        const first = q.kind === 'payRange' ? 'js-pay-min' : q.kind === 'date' ? 'js-closes' : 'js-answer-' + id + '-' + q.options[0].value;
        document.getElementById(first)?.focus({ preventScroll: true });
      },
      'post-jump': (el) => {
        const p = S.post;
        const id = el.getAttribute('data-q');
        if (question(id)) {
          const target = document.getElementById('js-q-' + id) || document.getElementById('js-reopen-' + id);
          if (target) target.scrollIntoView({ block: 'center' });
          return;
        }
        const field = ROLE_FIELDS[id].field;
        const group = HEAD.indexOf(field) !== -1 ? 'title' : field;
        if (!document.getElementById('js-f-' + field)) {
          p.editing[group] = true;
          page.render();
        }
        focus('js-f-' + field);
      },
      'post-edit': (el) => {
        const key = el.getAttribute('data-field');
        S.post.editing[key] = true;
        page.render();
        focus('js-f-' + key);
      },
      'post-done': (el) => {
        const key = el.getAttribute('data-field');
        S.post.editing[key] = false;
        keep();
        page.render();
        document.getElementById('js-edit-' + key)?.focus({ preventScroll: true });
      },
      'post-remote': () => {
        const p = S.post;
        p.draft.remote = !p.draft.remote;
        delete p.errors.city;
        delete p.errors.state;
        keep();
        page.render();
      },
      'post-continue': goOn,
      'post-back': () => {
        if (page.depth() > 0 && window.history.state?.post === 'sign') { window.history.back(); return; }
        toStep('check', 'replace');
      },
      'confirm-toggle': () => { S.post.confirmed = !S.post.confirmed; page.render(); },
      'post-publish': () => { void publish(); },
      'post-copy-link': () => {
        page.copy(router.roleAddress(S.post.made.slug));
        S.post.linkCopied = true;
        page.render();
      },
      'post-restart': () => { S.post.discard = true; page.render(); document.getElementById('js-restart-no')?.focus({ preventScroll: true }); },
      'post-restart-no': () => { S.post.discard = false; page.render(); document.getElementById('js-restart')?.focus({ preventScroll: true }); },
      'post-restart-yes': () => {
        draftStore.forget('new');
        S.post = fresh();
        page.commit('replace', { sheetTop: true, listTop: true }, { post: 'start' });
        window.scrollTo(0, 0);
        document.getElementById('js-url')?.focus({ preventScroll: true });
      },
      'post-edit-discard': () => {
        const id = S.post.editId;
        draftStore.forget('edit');
        S.post = null;
        page.toPosted(id);
      },
    },
  };
}
