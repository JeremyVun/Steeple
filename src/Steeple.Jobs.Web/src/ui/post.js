// Posting a role, in steps (design §16): sign in, paste a link or start blank,
// then Organization, The role, Pay and dates, Description and Review. The
// same steps edit a role already posted, opening at Review.

import * as session from '@steeple-data/session.js';

import { account, load as loadAccount, organizationNamed, roleById, statementConfirmed, tookJob } from '../data/account.js';
import { addJob, forgetDetail, fromWire, keepDetail } from '../data/board.js';
import * as draftStore from '../data/draft.js';
import * as events from '../data/events.js';
import * as jobsApi from '../data/jobsApi.js';
import { STATEMENT } from '../data/questions.js';
import {
  HOURS_LABELS, KIND_LABELS, ROLE_LABELS, STATES, TRADITIONS, esc, labelOf, today,
} from '../data/vocab.js';
import * as router from '../core/router.js';
import { S, job } from '../state.js';
import * as botCheck from './botCheck.js';
import * as combo from './combo.js';
import { rowHTML, whoLine } from './browse.js';
import { ICON } from './icons.js';
import { bodyHTML, factsHTML } from './role.js';
import * as signIn from './signIn.js';

const { STEPS } = draftStore;
const FORM_STEPS = STEPS.map(([id]) => id);

const UNREADABLE = 'We couldn’t read that page. You can fill it in here.';
const SOON = 'Try again in a minute.';
const NOT_CHECKED = 'Steeple could not check that a person is sending this. Wait a moment and try again.';

const COMBOS = {
  kind: { field: 'kind', label: 'Kind of organization', options: KIND_LABELS, placeholder: 'Church, school, mission board…' },
  tradition: {
    field: 'tradition', label: 'Tradition (optional)', options: TRADITIONS.map((name) => [name, name]), open: true, max: 80,
    placeholder: 'Start typing, for example Baptist',
  },
  roleType: { field: 'roleType', label: 'Kind of role', options: ROLE_LABELS, placeholder: 'Pastor, youth, worship…' },
};

/* What Review lists when a required answer is missing, by form field. */
const NEEDS = {
  employer: 'the organization’s name', kind: 'the kind of organization', confirm: 'the statement, confirmed',
  title: 'a title', roleType: 'the kind of role', employment: 'the hours', city: 'the town', state: 'the state',
  pay: 'the pay, as figures', closes: 'a closing date that has not passed', summary: 'a description',
};

function fresh() {
  return {
    step: 'start', mode: 'blank', url: '', error: '', importing: false, draft: null, errors: {}, problem: '', said: '',
    attempt: null, sending: false, pending: false, editId: null, made: null, first: false, discard: false,
    linkCopied: false, seen: [], trail: [], shown: {}, reviewAt: 0, orgOpen: false, orgMore: false,
  };
}

function fromHeld(held) {
  return Object.assign(fresh(), {
    mode: held.mode, step: held.step, url: held.url, draft: held.draft, editId: held.editId, attempt: held.attempt,
    seen: held.seen ?? [],
  });
}

const kindOf = (p) => (p.mode === 'edit' ? 'edit' : 'new');

function looksLikeLink(link) {
  try {
    const url = new URL(link);
    return /^https?:$/.test(url.protocol) && url.hostname.indexOf('.') > 0;
  } catch {
    return false;
  }
}
const isFormStep = (step) => FORM_STEPS.indexOf(step) !== -1;
const stepName = (step) => (STEPS.find(([id]) => id === step) || [null, ''])[1];

/* Whether the organization being posted for must confirm Steeple's statement. */
const asksStatement = (d) => !statementConfirmed(d.employer);
const ask = (d) => ({ statement: S.post?.mode !== 'edit' && asksStatement(d) });

/* The first time a step is drawn for a role, it is counted (design §16.9). */
function viewed(stepId) {
  const p = S.post;
  if (!p || p.seen.indexOf(stepId) !== -1) return;
  p.seen.push(stepId);
  events.postStepViewed(stepId);
}

/** The step the posting screen is on: 'start', a form step, or 'published'. */
export const step = () => {
  if (!S.post) return 'start';
  if (S.post.mode !== 'edit' && S.post.step === 'start' && signIn.state() !== 'in') return 'signin';
  return S.post.step;
};

export const isEdit = () => !!S.post && S.post.mode === 'edit';

/** On a phone a form step is the screen alone; Start and the published screen keep both columns. */
export const phonePane = () => (S.post && isFormStep(S.post.step) ? 'right' : 'both');

/* A role being edited is the caller's own, read with their other roles. */
function resolveEdit() {
  const p = S.post;
  if (p.draft) return true;
  const role = roleById(p.editId);
  if (role) p.draft = draftStore.draftFromJob(role);
  return !!role;
}

/* The person's organizations, the one with the newest role first, then the rest by name. */
function organizations() {
  const order = [];
  account.jobs.forEach((one) => {
    const org = organizationNamed(one.employer?.name);
    if (org && order.indexOf(org) === -1) order.push(org);
  });
  const rest = account.organizations.filter((org) => order.indexOf(org) === -1)
    .sort((a, b) => a.name.localeCompare(b.name));
  return order.concat(rest);
}

const newestRoleOf = (name) => account.jobs.find((one) => one.employer?.name?.toLowerCase() === String(name).toLowerCase()) ?? null;

/**
 * The screen is being shown: for a new role, or for changes to the role
 * `editId`. `wanted` is the step the history entry was made on, when it has one.
 */
export function arrive(editId, wanted) {
  if (editId) {
    if (!(S.post && S.post.mode === 'edit' && S.post.editId === editId)) {
      const held = session.isSignedIn() ? draftStore.restore('edit') : null;
      S.post = held && held.editId === editId ? fromHeld(held) : Object.assign(fresh(), { mode: 'edit', editId });
      S.post.trail = ['review'];
      resolveEdit();
    }
    const p = S.post;
    p.step = isFormStep(wanted) ? wanted : isFormStep(p.step) ? p.step : 'review';
    return;
  }
  if (!S.post || S.post.mode === 'edit') {
    const held = draftStore.restore('new');
    S.post = held ? fromHeld(held) : fresh();
  }
  const p = S.post;
  let next = wanted || p.step;
  const t = p.trail;
  if (t.length >= 2 && t[t.length - 2] === next) t.pop();
  // A role that has been published is not offered for publishing again.
  if (p.made && next !== 'published') { S.post = fresh(); return; }
  if (next === 'published' && !p.made) next = p.draft ? 'review' : 'start';
  if (isFormStep(next) && !p.draft) next = 'start';
  if (!isFormStep(next) && next !== 'published') next = 'start';
  p.step = next;
}

/** "Post a role" was pressed: a role already begun is picked up where it was left. */
export function begin() {
  const p = S.post;
  if (p && p.mode !== 'edit' && p.draft && !p.made) return;
  const held = draftStore.restore('new');
  S.post = held ? fromHeld(held) : fresh();
}

/* ── pieces every step uses ─────────────────────────────────────────── */

function errorHTML(key) {
  const text = S.post.errors[key];
  return '<p class="js-q__error" role="alert" id="js-err-' + key + '"' + (text ? '' : ' hidden') + '>' + esc(text || '') + '</p>';
}

function invalid(key) {
  return S.post.errors[key] ? ' aria-invalid="true" aria-describedby="js-err-' + key + '"' : '';
}

function inputHTML(key, label, opts) {
  const o = opts || {};
  const value = S.post.draft[key] || '';
  const id = 'js-f-' + key;
  const extra = (o.placeholder ? ' placeholder="' + esc(o.placeholder) + '"' : '') + (o.max ? ' maxlength="' + o.max + '"' : '')
    + (o.attrs || '') + invalid(key);
  return '<label class="js-label js-label--tight" for="' + id + '">' + esc(label) + '</label>'
    + (o.rows
      ? '<textarea class="js-input' + (o.cls ? ' ' + o.cls : '') + '" id="' + id + '" data-field="' + key + '" rows="' + o.rows + '"' + extra + '>'
        + esc(value) + '</textarea>'
      : '<input class="js-input' + (o.cls ? ' ' + o.cls : '') + '" id="' + id + '" data-field="' + key + '" type="' + (o.type || 'text') + '" value="'
        + esc(value) + '"' + extra + '>')
    + (o.note ? '<p class="js-note js-field__note">' + esc(o.note) + '</p>' : '')
    + errorHTML(key);
}

function checkHTML(id, act, on, label) {
  return '<button type="button" class="js-check js-check--plain" id="' + id + '" role="checkbox" aria-checked="' + !!on
    + '" data-act="' + act + '"><span class="js-check__box">' + ICON.tick + '</span><span>' + esc(label) + '</span></button>';
}

/* The text a combobox shows: a closed list's chosen label, or what was typed. */
function comboShown(field) {
  const p = S.post;
  const d = p.draft;
  if (p.shown[field] != null) return p.shown[field];
  if (field === 'tradition') return d.tradition;
  return d[field] ? labelOf(COMBOS[field].options, d[field]) : '';
}

const comboField = (field) => combo.comboHTML(COMBOS[field], comboShown(field), S.post.errors[field]);

/* ── Organization ───────────────────────────────────────────────────── */

function orgFieldsHTML(named) {
  const d = S.post.draft;
  const name = named
    ? '<p class="js-label js-label--tight">Organization name</p><p class="js-static" id="js-f-employer-static">' + esc(d.employer) + '</p>'
    : inputHTML('employer', 'Organization name', { max: 200, attrs: ' autocomplete="organization"' });
  return name + comboField('kind') + comboField('tradition');
}

/* The website and the About text are optional, so they wait behind one press unless they hold something. */
function orgExtrasHTML() {
  const p = S.post;
  const d = p.draft;
  if (!(p.orgMore || d.website.trim() || d.about.trim() || p.errors.website || p.errors.about)) {
    return '<div class="js-step__more"><button type="button" class="js-textbtn" id="js-org-more" data-act="post-org-more">'
      + 'Add a website and a few lines about ' + esc(d.employer.trim() || 'the organization') + '</button></div>';
  }
  return '<div class="js-step__group">'
    + inputHTML('website', 'Website (optional)', { type: 'url', placeholder: 'https://', max: 300, attrs: ' inputmode="url" autocomplete="url"' })
    + inputHTML('about', 'About your organization (optional)', { rows: 4, max: 1500, note: 'Seekers read this under the role.' }) + '</div>';
}

function statementHTML(d) {
  return '<div class="js-statement" id="js-statement"><p class="js-statement__why">' + esc(d.employer.trim() || 'Your organization')
    + ' confirms this once, before its first role is published.</p>'
    + '<blockquote class="js-statement__text">' + esc(STATEMENT.text) + '</blockquote>'
    + '<button type="button" class="js-check" id="js-confirm" role="checkbox" aria-checked="' + !!d.confirmed
    + '" data-act="confirm-toggle"' + invalid('confirm') + '><span class="js-check__box">' + ICON.tick + '</span><span>' + esc(STATEMENT.confirm)
    + '</span></button>' + errorHTML('confirm')
    + '<p class="js-statement__note">' + esc(STATEMENT.note) + '</p></div>';
}

function organizationHTML() {
  const p = S.post;
  const d = p.draft;
  if (p.mode === 'edit') {
    return '<p class="js-lead js-step__lead">A role keeps the organization it was posted for. Changes here reach its other roles too.</p>'
      + orgFieldsHTML(true) + orgExtrasHTML();
  }
  const orgs = organizations();
  let choices = '';
  if (orgs.length) {
    const radio = (value, label, on) => '<button type="button" class="js-radio" role="radio" aria-checked="' + on + '" id="js-org-'
      + (value === '' ? 'new' : orgs.findIndex((org) => org.name === value)) + '" data-act="post-org" data-org="' + esc(value) + '">'
      + '<span class="js-radio__dot"></span><span>' + esc(label) + '</span></button>';
    choices = '<div class="js-radios" role="radiogroup" aria-label="Which organization is hiring?">'
      + orgs.map((org) => radio(org.name, org.name, d.pick === org.name)).join('')
      + radio('', 'Another organization', d.pick === '') + '</div>';
  }
  const chosen = orgs.length && d.pick;
  const ORG_FIELDS = ['employer', 'kind', 'tradition', 'website', 'about'];
  // A known organization is one line; its details open only when asked for or when one needs fixing.
  const folded = chosen && !p.orgOpen && !ORG_FIELDS.some((key) => p.errors[key]) && !!d.kind;
  const details = folded
    ? '<div class="js-orgcard" id="js-orgcard"><p class="js-orgcard__meta">'
      + esc([labelOf(KIND_LABELS, d.kind), d.tradition.trim(), d.website.trim()].filter(Boolean).join(' · ')) + '</p>'
      + '<button type="button" class="js-textbtn" id="js-org-details" data-act="post-org-details">Edit its details</button></div>'
    : orgFieldsHTML(!!chosen);
  return (orgs.length ? '<p class="js-label">Which organization is hiring?</p>' + choices : '')
    + '<div class="js-step__group">' + details + '</div>'
    + (asksStatement(d) ? statementHTML(d) : '')
    + (folded ? '' : orgExtrasHTML());
}

/* ── The role ───────────────────────────────────────────────────────── */

function roleStepHTML() {
  const p = S.post;
  const d = p.draft;
  const forWhom = p.mode !== 'edit' && d.employer.trim() && p.trail.indexOf('organization') === -1
    ? '<div class="js-step__for" id="js-role-for"><p class="js-lead">For ' + esc(d.employer.trim()) + '</p>'
      + '<button type="button" class="js-textbtn" id="js-role-change-org" data-act="post-goto" data-step="organization">Change</button></div>'
    : '';
  const hours = '<p class="js-label js-label--tight" id="js-hours-label">Hours</p><div class="js-seg" role="radiogroup" aria-labelledby="js-hours-label" id="js-f-employment">'
    + HOURS_LABELS.map(([value, label]) => '<button type="button" class="js-seg__opt" role="radio" aria-checked="' + (d.employment === value)
      + '" id="js-hours-' + value + '" data-act="post-hours" data-value="' + value + '">' + esc(label) + '</button>').join('')
    + '</div>' + errorHTML('employment');
  const note = d.employment && d.employment !== 'fullTime'
    ? inputHTML('hoursNote', 'Hours, in a few words (optional)', { placeholder: 'For example, 25 hours a week', max: 300 }) : '';
  return forWhom + inputHTML('title', 'Role title', { max: 160, placeholder: 'For example, Youth Pastor' })
    + comboField('roleType') + hours + note
    + '<div class="js-pair js-pair--state"><div>' + inputHTML('city', 'Town', { max: 120, attrs: ' autocomplete="address-level2"' }) + '</div>'
    + '<div><label class="js-label js-label--tight" for="js-f-state">State</label>'
    + '<select class="js-input js-select" id="js-f-state" data-field="state"' + invalid('state') + '><option value="">Choose</option>'
    + STATES.map(([code, name]) => '<option value="' + code + '"' + (code === d.state ? ' selected' : '') + '>' + esc(name) + '</option>').join('')
    + '</select>' + errorHTML('state') + '</div></div>'
    + checkHTML('js-f-remote', 'post-remote', d.remote, 'The role is remote')
    + (d.remote ? '<p class="js-note">For a remote role the town is your head office, and you can leave it out.</p>' : '');
}

/* ── Pay and dates ──────────────────────────────────────────────────── */

function payStepHTML() {
  const d = S.post.draft;
  const p = S.post;
  const periods = [['year', 'a year'], ['hour', 'an hour'], ['month', 'a month']];
  return '<p class="js-label" id="js-pay-label">Pay (optional)</p><p class="js-note js-field__note js-field__note--above">Seekers look at pay first.</p>'
    + '<div class="js-payrow" role="group" aria-labelledby="js-pay-label">'
    + '<input class="js-input js-input--num" id="js-pay-min" data-field="payMin" inputmode="numeric" aria-label="Lowest pay in dollars" placeholder="From $" value="'
    + esc(d.payMin) + '"' + invalid('pay') + '>'
    + '<input class="js-input js-input--num" id="js-pay-max" data-field="payMax" inputmode="numeric" aria-label="Highest pay in dollars (optional)" placeholder="To $" value="'
    + esc(d.payMax) + '">'
    + '<select class="js-input js-select js-select--short" id="js-pay-period" data-field="payPeriod" aria-label="Pay period">'
    + periods.map(([value, label]) => '<option value="' + value + '"' + (value === d.payPeriod ? ' selected' : '') + '>' + label + '</option>').join('')
    + '</select></div>' + errorHTML('pay')
    + checkHTML('js-f-housing', 'post-housing', d.housing, 'Housing is provided')
    + inputHTML('closes', 'Applications close (optional)', {
      type: 'date', cls: 'js-input--date', attrs: ' min="' + today() + '" max="' + draftStore.latestClosing() + '"',
      note: 'Leave it blank if the role is open until filled.',
    })
    + checkHTML('js-f-sof', 'post-sof', d.sof, 'Applicants must agree with ' + (d.employer.trim() || 'your organization') + '’s statement of faith')
    + '<p class="js-note js-field__note js-field__note--check">' + (d.sof
      ? 'Applicants say they agree when they apply. Untick this if the role does not ask it.'
      : 'Applicants are not asked about a statement of faith.') + '</p>'
    + (p.mode === 'edit' && p.draft.payText ? '<p class="js-note">Seekers also see “' + esc(p.draft.payText) + '” beside the pay.</p>' : '');
}

/* ── Description ────────────────────────────────────────────────────── */

function descriptionHTML() {
  return inputHTML('summary', 'Describe the role', {
    rows: 14, max: 10000, cls: 'js-input--desc',
    note: 'Start a line with a dash (-) for a bullet point. A short line such as Responsibilities, just above bullet points, shows as their heading.',
    placeholder: 'What the role is, what the person will do, who you are looking for, and what you offer.',
  });
}

/* ── Review ─────────────────────────────────────────────────────────── */

/* The role as seekers will see it, from what the employer has written. */
function jobFromDraft(d) {
  const body = draftStore.requestBody(d);
  return {
    id: null, title: body.title, employer: body.organization.name, employerType: d.kind || null,
    tradition: body.organization.tradition, roleType: d.roleType, employment: d.employment, hoursNote: body.hoursNote,
    city: body.place?.town || null, state: body.place?.state || null, noFixedPlace: d.remote || !body.place?.town,
    pay: body.pay, housing: body.housing, statementOfFaith: body.statementOfFaith === true, sofNotRequired: body.statementOfFaith === false,
    closingDate: body.closingDate, openUntilFilled: body.noClosingDate, postedDate: null,
    summary: body.summary, aboutEmployer: body.organization.about,
  };
}

function editLink(target, what) {
  return '<button type="button" class="js-edit" id="js-review-' + target + '" data-act="post-goto" data-step="' + target + '">'
    + 'Edit<span class="js-edit__what"> ' + esc(what) + '</span></button>';
}

function stillNeeded(d) {
  const missing = draftStore.allProblems(d, ask(d));
  return draftStore.FIELD_ORDER.filter((key) => missing[key]);
}

/* A missing answer is named; a wrong one (pay, a closing date) says what is wrong with it. */
function neededLabel(d, key) {
  if (key === 'pay' || key === 'closes') return draftStore.allProblems(d, ask(d))[key];
  return NEEDS[key] ? NEEDS[key][0].toUpperCase() + NEEDS[key].slice(1) : key;
}

function reviewHTML() {
  const p = S.post;
  const d = p.draft;
  const j = jobFromDraft(d);
  const needed = stillNeeded(d);
  const go = goLabel(p);
  const who = d.employer.trim() ? 'Posting for ' + d.employer.trim() : 'Posting for your organization';
  return '<p class="js-lead js-step__lead">' + esc(who) + '. This is how seekers will read it.</p>'
    + '<article class="js-role js-role--preview">'
    + '<div class="js-sect__head js-review__block"><header class="js-role__head"><h2 class="js-role__title">' + esc(j.title || 'Untitled role') + '</h2>'
    + '<p class="js-role__who">' + esc(whoLine(j)) + '</p></header>' + editLink('role', 'the role') + '</div>'
    + '<div class="js-sect__head js-review__block">' + factsHTML(j) + editLink('pay', 'the pay and dates') + '</div>'
    + '<div class="js-sect__head js-review__block"><div class="js-role__body">' + (j.summary ? bodyHTML(Object.assign({}, j, { aboutEmployer: null }))
      : '<p class="js-note">No description yet.</p>') + '</div>' + editLink('description', 'the description') + '</div>'
    + (j.aboutEmployer || d.website.trim()
      ? '<div class="js-sect__head js-review__block js-review__block--about"><div class="js-role__body"><h3 class="js-h2">About ' + esc(d.employer.trim() || 'your organization') + '</h3>'
        + (j.aboutEmployer ? '<p>' + esc(j.aboutEmployer) + '</p>' : '')
        + (d.website.trim() ? '<p class="js-note">' + esc(d.website.trim()) + '</p>' : '') + '</div>' + editLink('organization', 'the organization') + '</div>'
      : '')
    + '</article>'
    + (j.aboutEmployer || d.website.trim() ? '' : '<div class="js-step__more"><button type="button" class="js-textbtn" id="js-review-about" data-act="post-goto" data-step="organization" data-field="about">'
      + 'Add a few lines about ' + esc(d.employer.trim() || 'your organization') + '</button></div>')
    + (needed.length
      ? '<div class="js-needs" id="js-needs" role="status"><p class="js-needs__say">Still needed</p><ul class="js-needs__list">'
        + needed.map((key) => '<li><button type="button" class="js-textbtn" id="js-need-' + key + '" data-act="post-goto" data-step="'
          + draftStore.stepOf(key) + '" data-field="' + key + '">' + esc(neededLabel(d, key))
          + '</button></li>').join('') + '</ul></div>'
      : '')
    + '<div id="js-botcheck-slot"></div>'
    + '<p class="js-q__error" role="alert" id="js-post-problem"' + (p.problem ? '' : ' hidden') + '>' + esc(p.problem) + '</p>'
    + goRow(go, needed.length > 0 || p.sending, 'post-publish');
}

const goLabel = (p) => (p.mode === 'edit' ? (p.sending ? 'Saving' : 'Save changes') : p.sending ? 'Publishing' : 'Publish');

/* Review stands while it is shown, so the bot check in it is not loaded again; this writes in what changes. */
function syncReview(el) {
  const p = S.post;
  const go = el.querySelector('#js-next');
  if (go) {
    go.disabled = p.sending || stillNeeded(p.draft).length > 0;
    go.textContent = goLabel(p);
  }
  const problem = el.querySelector('#js-post-problem');
  if (problem) {
    problem.textContent = p.problem;
    problem.hidden = !p.problem;
  }
  const quiet = el.querySelector('.js-step__quiet');
  if (quiet) quiet.outerHTML = quietHTML();
}

/* ── the frame of a step ────────────────────────────────────────────── */

function goRow(label, disabled, act) {
  const p = S.post;
  // When editing, Review is where every change starts and ends, and each step can save.
  const back = p.mode === 'edit'
    ? (p.step === 'review' ? '' : '<button type="button" class="js-textbtn js-step__back" id="js-prev" data-act="post-prev">Back to review</button>')
    : '<button type="button" class="js-textbtn js-step__back" id="js-prev" data-act="post-prev">Back</button>';
  return '<div class="js-step__go" id="js-step-go"><button type="button" class="pill pill--primary" id="js-next" data-act="' + act + '"'
    + (disabled ? ' disabled' : '') + '>' + esc(label) + '</button>' + back + '</div>';
}

function quietHTML() {
  const p = S.post;
  if (p.mode === 'edit') {
    return '<div class="js-step__quiet"><button type="button" class="js-textbtn" id="js-edit-discard" data-act="post-edit-discard">Discard changes</button></div>';
  }
  return '<div class="js-step__quiet">' + (p.discard
    ? '<p class="js-note js-step__ask" role="status">Discard this role and start again?</p>'
      + '<button type="button" class="js-textbtn" id="js-restart-yes" data-act="post-restart-yes">Discard it</button>'
      + '<button type="button" class="js-textbtn" id="js-restart-no" data-act="post-restart-no">Keep it</button>'
    : '<button type="button" class="js-textbtn" id="js-restart" data-act="post-restart">Start again</button>') + '</div>';
}

function stepHTML() {
  const p = S.post;
  const at = FORM_STEPS.indexOf(p.step);
  viewed(p.step);
  const said = p.said ? '<p class="js-lead js-step__lead" role="status" id="js-post-said">' + esc(p.said) + '</p>' : '';
  const body = p.step === 'organization' ? organizationHTML() : p.step === 'role' ? roleStepHTML()
    : p.step === 'pay' ? payStepHTML() : p.step === 'description' ? descriptionHTML() : reviewHTML();
  const problem = p.step !== 'review' && p.mode === 'edit'
    ? '<p class="js-q__error" role="alert" id="js-post-problem"' + (p.problem ? '' : ' hidden') + '>' + esc(p.problem) + '</p>' : '';
  const go = p.step === 'review' ? '' : p.mode === 'edit' ? problem + goRow(goLabel(p), p.sending, 'post-publish') : goRow('Next', p.sending, 'post-next');
  return '<div class="js-page js-page--top js-step" data-step="' + p.step + '">'
    + '<p class="js-step__count" id="js-step-count">Step ' + (at + 1) + ' of ' + FORM_STEPS.length + '</p>'
    + '<h1 class="js-h1 js-step__title" id="js-step-title" tabindex="-1">' + esc(stepName(p.step)) + '</h1>'
    + said + body + go + quietHTML() + '</div>';
}

/* Desktop: the steps, a visited one a link and the current one marked. */
function stepListHTML() {
  const p = S.post;
  const reached = (id) => p.mode === 'edit' || p.seen.indexOf(id) !== -1;
  return '<ol class="js-steps" aria-label="Steps">' + STEPS.map(([id, name], i) => {
    const here = id === p.step;
    const inner = '<span class="js-steps__n">' + (i + 1) + '</span><span class="js-steps__name">' + esc(name) + '</span>';
    return '<li class="js-steps__item' + (here ? ' is-current' : '') + '">' + (here
      ? '<span class="js-steps__row" aria-current="step">' + inner + '</span>'
      : reached(id) ? '<button type="button" class="js-steps__row" id="js-goto-' + id + '" data-act="post-goto" data-step="' + id + '">' + inner + '</button>'
        : '<span class="js-steps__row is-ahead">' + inner + '</span>') + '</li>';
  }).join('') + '</ol>';
}

/* ── the two columns ────────────────────────────────────────────────── */

const INTRO = '<div class="js-prose"><p>Posting is free. There is no trial period and no card to enter.</p>'
  + '<p>The role is public as soon as you publish it.</p>'
  + '<p>The first time, you confirm a two-sentence statement of belief for your organization. It is asked once.</p></div>';

/** @returns {{head:string, list:string, key?:string, sync?:(el:HTMLElement)=>void}} */
export function postLeft() {
  const p = S.post;
  const d = p.draft;
  if (p.mode === 'edit') {
    return { head: '<p class="js-office__title">Edit the role</p>', list: d ? stepListHTML() : '' };
  }
  if (p.step === 'start') {
    return {
      head: '<h1 class="js-office__title">Post a role</h1>',
      list: INTRO + '<div class="js-office__go js-office__go--quiet"><button type="button" class="js-textbtn" id="js-already-posted" data-act="posted">'
        + 'Already posted? See the roles you posted</button></div>',
    };
  }
  if (isFormStep(p.step) && signIn.ready()) return { head: '<p class="js-office__title">Post a role</p>', list: stepListHTML() };
  if (p.step !== 'published' || !p.made) return { head: '<h1 class="js-office__title">Post a role</h1>', list: INTRO };
  return {
    head: '<h1 class="js-office__title">' + esc(d.employer) + '</h1>',
    list: '<div class="js-office__go"><button type="button" class="pill js-pill" id="js-post-another" data-act="post">Post another role</button></div>',
  };
}

function syncStart(el) {
  const p = S.post;
  const error = el.querySelector('#js-url-error');
  if (!error) return;
  error.textContent = p.error;
  const go = el.querySelector('#js-import');
  go.disabled = p.importing;
  go.textContent = p.importing ? 'Reading the page' : 'Fill in from this link';
  el.querySelector('#js-blank').disabled = p.importing;
}

function publishedHTML() {
  const p = S.post;
  const j = job(p.made.slug) || fromWire(p.made);
  return '<div class="js-page js-page--top js-published"><h1 class="js-h1">Published</h1>'
    + '<p class="js-lead">' + esc(j.title) + ' is public on Steeple now. This is how seekers see it in the list.</p>'
    + '<div class="js-preview">' + rowHTML(j) + '</div>'
    + '<p class="js-label" id="js-link-label">The role’s address</p>'
    + '<p class="js-link"><span class="js-link__url" id="js-role-link">' + esc(router.roleAddress(j.id)) + '</span>'
    + '<button type="button" class="pill js-pill js-pill--said' + (p.linkCopied ? ' is-said' : '') + '" id="js-copy-link" data-act="post-copy-link">'
    + (p.linkCopied ? 'Link copied' : 'Copy link') + '</button></p>'
    + (session.currentUser()?.email ? '<p class="js-lead">Applications arrive by email at ' + esc(session.currentUser().email)
      + ', and under Roles you posted.</p>' : '')
    + (p.first ? '<p class="js-lead">' + esc(j.employer) + ' has confirmed the statement, so later roles are published without that step.</p>' : '')
    + '<div class="js-page__row js-page__row--pair">'
    + '<button type="button" class="pill pill--primary" id="js-see-role" data-act="row" data-role="' + esc(j.id) + '">See the role</button>'
    + '<button type="button" class="js-textbtn" id="js-see-roles" data-act="posted">Roles you posted</button>'
    + '</div></div>';
}

/* Everything past the start needs an account; so does the start itself (design §16.1). */
function gateSheet() {
  const standing = signIn.state();
  if (standing === 'unknown' || standing === 'checking') return { key: 'post-wait', html: '' };
  if (standing === 'out') {
    return {
      key: 'post-signin',
      html: '<div class="js-page js-page--top"><h2 class="js-h1">Sign in to post a role</h2>'
        + '<p class="js-lead">Applications for your roles come to the account you sign in with.</p><div id="js-signin-slot"></div></div>',
    };
  }
  if (standing === 'agree') {
    return { key: 'post-agree', html: '<div class="js-page js-page--top"><h2 class="js-h1">Agree to the terms</h2><div id="js-signin-slot"></div></div>' };
  }
  if (account.status === 'failed') {
    return {
      key: 'post-account-failed',
      html: '<div class="js-page js-page--top"><p class="js-q__error" role="alert">Your organizations could not be read just now.</p>'
        + '<div class="js-page__row"><button type="button" class="pill js-pill" id="js-account-reload" data-act="account-reload">Try again</button></div></div>',
    };
  }
  if (account.status !== 'ready') return { key: 'post-reading', html: '<div class="js-page js-page--top"><p class="js-lead" role="status">Loading</p></div>' };
  return null;
}

/** @returns {{key:string|null, html:string, sync?:(el:HTMLElement)=>void}} */
export function postSheet() {
  const p = S.post;
  if (p.step === 'published' && p.made) return { key: null, html: publishedHTML() };
  const gate = gateSheet();
  if (gate) return gate;
  if (p.mode === 'edit' && !p.draft) {
    return { key: 'post-edit-wait', html: '<div class="js-page js-page--top"><p class="js-lead" role="status">Loading the role</p></div>' };
  }
  if (p.step === 'start') {
    viewed('start');
    return {
      key: 'post-start',
      sync: syncStart,
      html: '<div class="js-page js-page--top"><h2 class="js-h1">Is the role already posted somewhere?</h2>'
        + '<p class="js-lead">Paste its link and Steeple fills in the steps for you.</p>'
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
  if (p.step === 'review') return { key: 'post-review:' + p.reviewAt, html: stepHTML(), sync: syncReview };
  return { key: null, html: stepHTML() };
}

/* ── what each press does ───────────────────────────────────────────── */

export function install(page) {
  let saving = 0;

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

  /* The entry being left says which step it shows, so Back to it shows that step: an address opened directly carries none. */
  function markEntry() {
    const held = window.history.state || {};
    if (held.post || !S.post) return;
    try { window.history.replaceState(Object.assign({}, held, { post: S.post.step }), ''); } catch { /* the address still reads */ }
  }

  function toStep(next, mode) {
    const p = S.post;
    if (mode === 'push') markEntry();
    p.step = next;
    p.discard = false;
    if (next === 'review') p.reviewAt = Date.now();
    if (mode === 'push') p.trail.push(next);
    keep();
    page.commit(mode || 'push', { sheetTop: true, listTop: true }, { post: next });
    window.scrollTo(0, 0);
    if (isFormStep(next)) document.getElementById('js-step-title')?.focus({ preventScroll: true });
  }

  const comboUi = combo.install(
    page.sheet,
    (field) => COMBOS[field] ?? null,
    (field, value, label) => {
      const p = S.post;
      if (!p || !p.draft) return;
      p.draft[field] = value;
      if (field === 'roleType') p.draft.typeGuessed = false;
      p.shown[field] = field === 'tradition' ? value : label;
      delete p.errors[field];
      keep();
      page.render();
      document.getElementById('js-f-' + field)?.focus({ preventScroll: true });
    },
    (field, text) => {
      const p = S.post;
      if (!p || !p.draft) return;
      p.shown[field] = text;
      if (field === 'roleType') p.draft.typeGuessed = false;
      if (field === 'tradition') p.draft.tradition = text;
      else {
        const hit = combo.exact(COMBOS[field].options, text);
        p.draft[field] = hit ? hit[0] : '';
      }
      if (p.errors[field]) {
        delete p.errors[field];
        const slot = document.getElementById('js-err-' + field);
        if (slot) slot.hidden = true;
      }
      keepSoon();
    },
  );

  /* A kind of role read from the title fills the box until the person chooses one themselves. */
  function guessType(title) {
    const p = S.post;
    const d = p.draft;
    if (d.roleType && !d.typeGuessed) return;
    const guess = draftStore.guessRoleType(title);
    d.roleType = guess;
    d.typeGuessed = !!guess;
    delete p.shown.roleType;
    const box = document.getElementById('js-f-roleType');
    if (box) box.value = guess ? labelOf(ROLE_LABELS, guess) : '';
    if (guess && p.errors.roleType) {
      delete p.errors.roleType;
      const slot = document.getElementById('js-err-roleType');
      if (slot) slot.hidden = true;
    }
  }

  /* The first step after `from` that still needs an answer, else Review. A
     page never says whether applicants must share its beliefs, so an imported
     role is shown Pay and dates, where that choice is. */
  function firstOpenAfter(from) {
    const p = S.post;
    const later = FORM_STEPS.slice(FORM_STEPS.indexOf(from) + 1, -1);
    return later.find((id) => Object.keys(draftStore.problems(p.draft, id, ask(p.draft))).length
      || (p.mode === 'import' && id === 'pay' && p.seen.indexOf('pay') === -1)) || 'review';
  }

  function startPost(mode, made, said) {
    const p = S.post;
    const draft = made || draftStore.blankDraft();
    const orgs = organizations();
    if (mode === 'import') {
      const known = organizationNamed(draft.employer);
      if (known) {
        const website = draft.website;
        draftStore.useOrganization(draft, known, null);
        if (website && !draft.website) draft.website = website;
      } else if (orgs.length) draft.pick = '';
    } else if (orgs.length) {
      draftStore.useOrganization(draft, orgs[0], newestRoleOf(orgs[0].name));
    }
    Object.assign(p, fresh(), { url: p.url, mode, draft, said: said || '', seen: ['start'], trail: ['start'] });
    events.postStarted(mode === 'import' ? 'import' : 'blank');
    // One organization, already confirmed and complete, is no choice to make: the role comes first.
    const settled = mode === 'blank' && orgs.length === 1 && !!draft.kind && statementConfirmed(draft.employer);
    if (settled) p.seen.push('organization');
    toStep(settled ? 'role' : 'organization', 'push');
  }

  async function importLink() {
    const p = S.post;
    if (p.importing) return;
    const typedLink = p.url.trim();
    if (!typedLink) {
      p.error = 'Paste a link first, or start with a blank role.';
      page.render();
      focus('js-url');
      return;
    }
    const link = /^[a-z][a-z0-9+.-]*:\/\//i.test(typedLink) ? typedLink : 'https://' + typedLink;
    if (!looksLikeLink(link)) {
      p.error = 'That is not a web address. Copy the link from the address bar of the role’s page.';
      page.render();
      focus('js-url');
      return;
    }
    p.url = link;
    p.error = '';
    p.importing = true;
    page.render();
    try {
      const answer = await jobsApi.importJob(link, botCheck.take());
      if (S.post !== p) return;
      const made = draftStore.draftFromImport(answer, link);
      startPost('import', made, 'Filled in from ' + (made.host || 'your link') + '. Next takes you to what still needs you, then to Review.');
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

  /* Show what is wrong beside each field, with the first in view. */
  function showErrors(fields, other) {
    const p = S.post;
    p.errors = fields;
    p.problem = (other || []).join(' ');
    const first = draftStore.FIELD_ORDER.find((key) => fields[key]);
    const owner = first ? draftStore.stepOf(first) : 'review';
    if (p.step !== owner) toStep(owner, 'push'); else page.render();
    if (first) focus(first === 'confirm' ? 'js-confirm' : first === 'pay' ? 'js-pay-min' : first === 'employment' ? 'js-hours-fullTime' : 'js-f-' + first);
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
    if (error?.code === 'affirmation_required' || error?.code === 'invalid_statement') {
      p.draft.confirmed = false;
      void loadAccount();
      showErrors({ confirm: problem?.detail || 'Confirm the statement to go on.' });
      return;
    }
    p.problem = error?.status === 429 ? SOON
      : error?.code === 'turnstile_failed' ? NOT_CHECKED
        : error?.code === 'not_found' ? 'This role could not be found. It may have been deleted.'
          : error?.code === 'too_many_roles' && problem?.detail ? problem.detail
            : error?.timedOut ? 'Steeple is taking longer than usual to answer. Try again in a moment.'
              : error?.status === 0 ? 'Steeple could not be reached, so the role was not ' + verb + '. Try again in a moment.'
                : 'The role could not be ' + verb + '. Try again in a moment.';
    keep();
    page.render();
  }

  async function publish() {
    const p = S.post;
    const d = p.draft;
    if (p.sending || stillNeeded(d).length) return;
    const asks = asksStatement(d);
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
    if (stillNeeded(p.draft).length) {
      showErrors(draftStore.allProblems(p.draft, ask(p.draft)));
      return;
    }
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

  function next() {
    const p = S.post;
    if (p.sending) return;
    const wrong = draftStore.problems(p.draft, p.step, ask(p.draft));
    if (Object.keys(wrong).length) {
      p.errors = wrong;
      keep();
      page.render();
      const first = draftStore.FIELD_ORDER.find((key) => wrong[key]);
      focus(first === 'confirm' ? 'js-confirm' : first === 'pay' ? 'js-pay-min' : first === 'employment' ? 'js-hours-fullTime' : 'js-f-' + first);
      return;
    }
    p.errors = {};
    p.said = '';
    const at = FORM_STEPS.indexOf(p.step);
    const target = p.mode === 'import' ? firstOpenAfter(p.step) : FORM_STEPS[at + 1];
    toStep(target, 'push');
  }

  function prev() {
    const p = S.post;
    const at = FORM_STEPS.indexOf(p.step);
    const target = p.mode === 'edit' ? 'review' : at <= 0 ? 'start' : FORM_STEPS[at - 1];
    p.errors = {};
    const t = p.trail;
    if (t.length >= 2 && t[t.length - 1] === p.step && t[t.length - 2] === target && page.depth() > 0) {
      t.pop();
      window.history.back();
      return;
    }
    if (target === 'start') {
      markEntry();
      p.step = 'start';
      keep();
      page.commit('push', { sheetTop: true, listTop: true }, { post: 'start' });
      window.scrollTo(0, 0);
      return;
    }
    toStep(target, 'push');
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
    accountChanged() {
      settleEdit();
      if (S.screen === 'post') page.render();
    },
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
      if (typed === 'url') { p.url = el.value; return true; }
      const key = el.getAttribute('data-field');
      if (!key || !p.draft || el.tagName === 'BUTTON') return false;
      p.draft[key] = el.value;
      if (key === 'title') guessType(el.value);
      const shown = key === 'payMin' || key === 'payMax' ? 'pay' : key;
      if (p.errors[shown]) {
        delete p.errors[shown];
        const slot = document.getElementById('js-err-' + shown);
        if (slot) slot.hidden = true;
      }
      if (el.tagName === 'SELECT' || key === 'employer') {
        keep();
        if (el.tagName === 'SELECT') page.render();
        else document.querySelectorAll('.js-statement__why').forEach((why) => {
          why.textContent = (el.value.trim() || 'Your organization') + ' confirms this once, before its first role is published.';
        });
      } else {
        keepSoon();
      }
      return true;
    },
    keydown(event) {
      if (S.screen !== 'post') return false;
      if (comboUi.keydown(event)) return true;
      if (event.key !== 'Enter') return false;
      const el = event.target;
      if (el.id === 'js-url') { void importLink(); event.preventDefault(); return true; }
      // Enter in a one-line box goes on, as a form would. Changes to a posted role are saved only by pressing Save.
      if (el.tagName === 'INPUT' && el.closest('.js-step') && S.post?.step !== 'review' && S.post?.mode !== 'edit') {
        event.preventDefault();
        next();
        return true;
      }
      return false;
    },
    actions: {
      'post-import': () => { void importLink(); },
      'post-blank': () => { startPost('blank'); },
      'post-next': next,
      'post-prev': prev,
      'post-goto': (el) => {
        const target = el.getAttribute('data-step');
        const field = el.getAttribute('data-field');
        const p = S.post;
        if (field === 'about' || field === 'website') p.orgMore = true;
        // A "Still needed" item opens its field with the same sentence beside it.
        const wrong = field ? draftStore.allProblems(p.draft, ask(p.draft))[field] : null;
        if (wrong) p.errors = { [field]: wrong };
        toStep(target, 'push');
        const highest = field === 'pay' && wrong && /highest/.test(wrong);
        if (field) focus(field === 'confirm' ? 'js-confirm' : field === 'pay' ? (highest ? 'js-pay-max' : 'js-pay-min') : 'js-f-' + field);
      },
      'post-org': (el) => {
        const p = S.post;
        const name = el.getAttribute('data-org');
        const org = name ? organizations().find((one) => one.name === name) : null;
        draftStore.useOrganization(p.draft, org, org ? newestRoleOf(org.name) : null);
        p.shown = {};
        p.orgOpen = false;
        p.errors = {};
        keep();
        page.render();
        document.getElementById(el.id)?.focus({ preventScroll: true });
      },
      'combo-pick': (el) => { comboUi.pick(el); },
      'post-org-more': () => {
        S.post.orgMore = true;
        page.render();
        document.getElementById('js-f-website')?.focus({ preventScroll: true });
      },
      'post-org-details': () => {
        S.post.orgOpen = true;
        page.render();
        document.getElementById('js-f-kind')?.focus({ preventScroll: true });
      },
      'post-hours': (el) => {
        const p = S.post;
        p.draft.employment = el.getAttribute('data-value');
        if (!p.draft.payMin.trim() && !p.draft.payMax.trim()) p.draft.payPeriod = draftStore.usualPeriod(p.draft.employment);
        delete p.errors.employment;
        keep();
        page.render();
      },
      'post-remote': () => {
        const p = S.post;
        p.draft.remote = !p.draft.remote;
        delete p.errors.city;
        delete p.errors.state;
        keep();
        page.render();
      },
      'post-housing': () => { S.post.draft.housing = !S.post.draft.housing; keep(); page.render(); },
      'post-sof': () => { S.post.draft.sof = !S.post.draft.sof; keep(); page.render(); },
      'confirm-toggle': () => {
        const p = S.post;
        p.draft.confirmed = !p.draft.confirmed;
        delete p.errors.confirm;
        keep();
        page.render();
      },
      'post-publish': () => { if (S.post.mode === 'edit') void saveEdit(); else void publish(); },
      'post-copy-link': () => {
        page.copy(router.roleAddress(S.post.made.slug));
        S.post.linkCopied = true;
        page.render();
      },
      'post-restart': () => {
        S.post.discard = true;
        page.render();
        const keepIt = document.getElementById('js-restart-no');
        keepIt?.focus({ preventScroll: true });
        keepIt?.scrollIntoView({ block: 'center' });
      },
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
