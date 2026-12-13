// Posting a role, in steps (design §16, §17.5): sign in, then Organization,
// The role, Pay and dates, Description and Review. The first step can be filled
// in from a link. The same steps edit a role already posted, opening at Review.

import * as session from '@steeple-data/session.js';

import { account, jobsReadAt, organizationNamed, refreshJobs, roleById, tookJob } from '../data/account.js';
import { mayBeSignedIn } from '../data/returning.js';
import { addJob, forgetDetail, fromWire, keepDetail } from '../data/board.js';
import * as draftStore from '../data/draft.js';
import * as events from '../data/events.js';
import * as jobsApi from '../data/jobsApi.js';
import { HOURS_LABELS, KIND_LABELS, ROLE_LABELS, TRADITIONS, addressHTML, esc, labelOf } from '../data/vocab.js';
import { NOT_CHECKED, TOO_MANY, UNREACHED, trouble } from '../data/trouble.js';
import * as router from '../core/router.js';
import { S, isPhone, job } from '../state.js';
import * as botCheck from './botCheck.js';
import * as combo from './combo.js';
import { rowHTML, whoLine } from './browse.js';
import { ICON } from './icons.js';
import { rolesLeft } from './posted.js';
import { bodyHTML, factsHTML, webAddress } from './role.js';
import * as signIn from './signIn.js';

const { STEPS } = draftStore;
draftStore.ownedBy(() => session.currentUser()?.id ?? null);
const FORM_STEPS = STEPS.map(([id]) => id);

const UNREADABLE = 'Couldn’t read that page. Fill in the form below instead.';
const ELSEWHERE = 'This role was changed somewhere else while you were editing. Your unsaved changes are kept, so check the role before you save.';

/* What the Location box last found, and the text it was for. */
let places = { text: null, rows: [] };

async function findPlaces(text, signal) {
  if (places.text === text && places.rows.length) return places.rows;
  const rows = await jobsApi.placeSuggestions(text, { signal }) ?? [];
  if (!signal.aborted) places = { text, rows };
  return rows;
}

const COMBOS = {
  kind: { field: 'kind', label: 'Kind of organization', options: KIND_LABELS, placeholder: 'Church, school, mission board' },
  tradition: {
    field: 'tradition', label: 'Tradition (optional)', options: TRADITIONS.map((name) => [name, name]), open: true,
    placeholder: 'For example, Baptist',
  },
  roleType: { field: 'roleType', label: 'Kind of role', options: ROLE_LABELS, placeholder: 'Pastor, youth, worship' },
  location: {
    field: 'location', label: 'Location', placeholder: 'US street address or town and state', search: findPlaces, max: 120,
    chosen: () => !!S.post?.draft?.location,
    nothing: (text) => 'Nothing found for “' + text + '”. Try the street address, or the town and state.',
    searching: 'Searching',
    failed: (error) => {
      if (error?.status === 429) return TOO_MANY;
      if (error?.code === 'location_unavailable' || error?.timedOut) {
        return 'Address search is unavailable. Enter a town and state, such as Leesburg, VA, then choose Next.';
      }
      return UNREACHED;
    },
  },
};

/* What Review lists when a required answer is missing: the field's own label. */
const NEEDS = {
  employer: 'Organization name', kind: 'Kind of organization',
  title: 'Role title', roleType: 'Kind of role', employment: 'Employment', location: 'Location', summary: 'Description',
};
/* A text over its limit is listed by its field's name too. */
const TOO_LONG = { tradition: 'Tradition', website: 'Website', about: 'About your organization' };

/* What `install` gives the code that draws: the page's render, the draft's keeping, the way back to the role. */
let host = { redraw() {}, keep() {}, toPosted() {} };

function fresh() {
  return {
    step: null, mode: 'blank', url: '', error: '', importing: false, draft: null, errors: {}, problem: '',
    attempt: null, sending: false, pending: false, editId: null, made: null,
    linkOpen: false, linkAsk: false, linkCopied: false, seen: [], trail: [], shown: {}, reviewAt: 0, drawn: 0,
    orgOpen: false, kindOpen: false, base: null, orgBase: null,
    owner: null, was: null, elsewhere: false, fresh: false, reading: false, openedAt: Date.now(), saved: false,
    posting: window.crypto.randomUUID(), before: null, fromReview: false, keptAt: 0, shownAt: 0, linkTurn: 0, orgTyped: {},
  };
}

function fromHeld(held) {
  const p = Object.assign(fresh(), {
    mode: held.mode, step: held.step, url: held.url, draft: held.draft, editId: held.editId,
    attempt: held.attempt && typeof held.attempt === 'object' ? held.attempt : null,
    seen: held.seen ?? [], base: held.base ?? null, orgBase: held.orgBase ?? null, owner: held.owner ?? null, was: held.was ?? null,
    elsewhere: held.elsewhere === true, before: held.before ?? null, fromReview: held.fromReview === true, keptAt: held.savedAt ?? 0,
  });
  if (held.posting) p.posting = held.posting;
  p.saved = touched(p);
  return p;
}

/* A new role the person has written in or filled from a link, as against the blank one the form began with. */
const touched = (p) => p.mode !== 'edit' && !!p.draft && !p.made && (p.mode === 'import' || p.base !== draftStore.answersOf(p.draft));

const kindOf = (p) => (p.mode === 'edit' ? 'edit' : 'new');

const isFormStep = (step) => FORM_STEPS.indexOf(step) !== -1;
const stepName = (step) => (STEPS.find(([id]) => id === step) || [null, ''])[1];

const ask = () => ({ closes: S.post?.mode === 'edit' ? S.post.was?.closes : undefined });

/* The first time a step is drawn for a role, it is counted (design §16.9). */
function viewed(stepId) {
  const p = S.post;
  if (!p || p.seen.indexOf(stepId) !== -1) return;
  p.seen.push(stepId);
  events.postStepViewed(stepId);
  if (p.draft && !p.made) p.keptAt = draftStore.save(kindOf(p), p) || p.keptAt;
}

/* The session a reload restores is still being asked for. */
const restoring = () => ['unknown', 'checking'].indexOf(signIn.state()) !== -1;

/** The step the posting screen is on: 'signin', a form step, or 'published'. */
export const step = () => {
  const p = S.post;
  if (p && p.step === 'published' && p.made) return 'published';
  if (!p) return 'signin';
  // A step kept for this browser stays its step while a reload restores the session, rather than flashing the sign-in.
  if (restoring() && isFormStep(p.step) && (p.draft || p.mode === 'edit' || mayBeSignedIn())) return p.step;
  // Changes not yet saved wait at the edit's own address for their owner to sign in again.
  if (signIn.state() !== 'in') return 'signin';
  return p.step || 'organization';
};

export const isEdit = () => !!S.post && S.post.mode === 'edit';

/** On a phone a form step is the screen alone; sign-in and the published screen keep both columns. */
export const phonePane = () => (isFormStep(step()) ? 'right' : 'both');

/* A new role's first step: The role when the account has one organization, and it is complete (design §16.12). */
function firstStepFor(draft) {
  const orgs = organizations();
  return orgs.length === 1 && !!draft.kind && draft.pick === orgs[0].name ? 'role' : 'organization';
}

/* The step this role began on, which carries "Fill in from a link" and has no Back. */
function isFirst(p) {
  if (p.mode === 'edit') return false;
  return p.step === 'organization' || (p.step === 'role' && forWhom(p));
}

/* The role step names the organization when Organization was passed over on the way in. The steps walked are not kept with
   the draft, so after a reload the draft itself says whether the role began there. */
const forWhom = (p) => p.mode !== 'edit' && !!p.draft.employer.trim() && p.trail.indexOf('organization') === -1
  && firstStepFor(p.draft) === 'role';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* An edit starts from the role as the server has it now (`was`). Where this tab holds changes
   it has not saved, they stay; every other answer follows the server, and Review says so once. */
function takeServerRole(p) {
  const role = roleById(p.editId);
  if (!role) return false;
  const now = draftStore.draftFromJob(role);
  if (!p.draft || (p.was && same(p.draft, p.was))) p.draft = draftStore.copyOf(now);
  else if (p.was && !same(p.was, now)) {
    Object.keys(now).forEach((key) => { if (same(p.draft[key], p.was[key])) p.draft[key] = draftStore.copyOf(now[key]); });
    p.elsewhere = true;
  }
  p.was = now;
  return true;
}

/* A new role holds only what the person changed about a known organization in it; the rest is the
   account's organization as it is now, which a later edit of another role may have corrected (audit C1). */
function followOrganization(p) {
  const d = p.draft;
  const org = d && p.mode !== 'edit' && p.orgBase && d.pick ? organizationNamed(d.pick) : null;
  if (!org) return false;
  const now = draftStore.orgOf(draftStore.useOrganization(draftStore.blankDraft(), org, null));
  const moved = draftStore.ORG_FIELDS.filter((key) => d[key] === p.orgBase[key] && d[key] !== now[key]);
  moved.forEach((key) => { d[key] = now[key]; });
  p.orgBase = now;
  return moved.length > 0;
}

function reopened(p) {
  p.fresh = false;
  p.openedAt = Date.now();
}

/* The role being edited is read again when the edit is opened. One that is not this account's is left for the list of posted roles to explain. */
function readRole(p) {
  if (p.reading) return;
  p.reading = true;
  // A read answered since the edit was opened (the one sign-in makes) is already the role as it is now.
  const read = jobsReadAt() >= p.openedAt ? Promise.resolve() : refreshJobs();
  void read.then(() => {
    p.reading = false;
    if (S.post !== p || S.screen !== 'post' || account.status !== 'ready') return;
    p.fresh = true;
    if (!takeServerRole(p)) { host.toPosted(p.editId); return; }
    p.reviewAt = Date.now();
    host.keep();
    host.redraw();
    // "Loading the role" held the keyboard's place for the button that opened the edit.
    if (document.activeElement === document.body) document.getElementById('js-step-title')?.focus({ preventScroll: true });
  });
}

/* A role being written is its writer's. Shown before anyone was known to be signed in, the screen takes up what the
   account keeps once it is; another account's role in memory gives way to this account's own. */
function claim() {
  const p = S.post;
  const me = session.currentUser()?.id ?? null;
  if (!p || !me || p.made) return;
  if ((p.owner && p.owner !== me) || (!p.owner && !p.draft)) {
    S.post = null;
    arrive(p.mode === 'edit' ? p.editId : null, p.step, p.posting);
  }
  S.post.owner = me;
}

/**
 * What signing out here would throw away: 'new' for a role not yet published,
 * 'edit' for changes to a posted role not yet saved, or null.
 */
export function unsaved() {
  const live = S.post && S.post.draft && !S.post.made ? S.post : null;
  const begun = live && kindOf(live) === 'new' ? live : draftStore.restore('new');
  if (begun && (begun.mode === 'import' || begun.base !== draftStore.answersOf(begun.draft))) return 'new';
  const liveEdit = live && kindOf(live) === 'edit' ? [live] : [];
  const edits = liveEdit.concat(draftStore.edits().filter((held) => !liveEdit.some((one) => one.editId === held.editId)));
  return edits.some((edit) => edit.was && Object.keys(draftStore.changes(edit.draft, edit.was)).length) ? 'edit' : null;
}

/** The person chose to sign out or to delete the account: none of their roles stays in this tab (design §14a). */
export function discard() {
  draftStore.forgetAll();
  S.post = null;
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

/* The edit being left keeps its changes, however recently they were typed. */
function leaveEdit() {
  if (S.post && S.post.mode === 'edit' && S.post.draft) draftStore.save('edit', S.post);
}

/**
 * The screen is being shown: for a new role, or for changes to the role
 * `editId`. `wanted` is the step the history entry was made on, when it has one.
 */
export function arrive(editId, wanted, posting) {
  if (editId) {
    if (!(S.post && S.post.mode === 'edit' && S.post.editId === editId)) {
      leaveEdit();
      // Kept whoever is signed in yet: a reload restores the session after the screen (`claim` checks whose it is).
      const held = draftStore.restore('edit', editId);
      S.post = held ? fromHeld(held) : Object.assign(fresh(), { mode: 'edit', editId });
      S.post.trail = ['review'];
    }
    const p = S.post;
    p.discardAsk = false;
    // Arriving by anything but a step's own history entry is opening the edit, and that reads the role again.
    if (!isFormStep(wanted)) reopened(p);
    p.step = isFormStep(wanted) ? wanted : 'review';
    p.drawn += 1;
    p.shownAt = Date.now();
    return;
  }
  // Every history entry of a posting that has been published shows it published; a new role starts only from "Post a role".
  const made = draftStore.publishedBy(posting) ?? (S.post?.made && S.post.posting === posting ? S.post.made : null);
  if (made) {
    if (!(S.post?.made && S.post.posting === posting)) S.post = Object.assign(fresh(), { posting, made });
    S.post.step = 'published';
    S.post.drawn += 1;
    return;
  }
  if (!S.post || S.post.mode === 'edit' || S.post.made) {
    leaveEdit();
    const held = draftStore.restore('new');
    S.post = held ? fromHeld(held) : fresh();
  }
  const p = S.post;
  let next = wanted || p.step;
  const t = p.trail;
  if (t.length >= 2 && t[t.length - 2] === next) t.pop();
  // The Published entry carries the role it shows, so a reload of it shows it again.
  const shown = window.history.state?.made;
  if (next === 'published' && !p.draft && shown?.id) {
    Object.assign(p, { made: shown, step: 'published' });
    p.drawn += 1;
    return;
  }
  if (next === 'published') next = 'review';
  if (!isFormStep(next)) next = isFormStep(p.step) ? p.step : null;
  if (next === 'review') p.fromReview = false;
  // The steps of a role not yet begun are chosen when it begins (`begun`); until the session is known, the entry's own step stands.
  p.step = p.draft ? next || firstStepFor(p.draft) : session.currentUser() ? null : next;
  p.drawn += 1;
  p.shownAt = Date.now();
}

/** "Post a role" was pressed: a role already begun is picked up where it was left. */
export function begin() {
  const p = S.post;
  if (p && p.mode !== 'edit' && p.draft && !p.made) return;
  leaveEdit();
  const held = draftStore.restore('new');
  S.post = held ? fromHeld(held) : fresh();
}

/* A new role begins once the account is read, on the first step it needs. The
   history entry it is drawn in becomes that step's entry, so Back from it leaves posting. */
function begun(again) {
  const p = S.post;
  const draft = draftStore.blankDraft();
  const orgs = organizations();
  if (orgs.length) draftStore.useOrganization(draft, orgs[0], newestRoleOf(orgs[0].name));
  const first = firstStepFor(draft);
  Object.assign(p, { mode: 'blank', draft, step: first, trail: [first], seen: first === 'role' ? ['organization'] : [], before: null, fromReview: false });
  p.orgBase = orgs.length ? draftStore.orgOf(draft) : null;
  p.owner = session.currentUser()?.id ?? null;
  p.base = draftStore.answersOf(draft);
  p.drawn += 1;
  p.keptAt = draftStore.save('new', p);
  if (!again) events.postStarted('blank');
  try { window.history.replaceState(Object.assign({}, window.history.state || {}, { post: first, posting: p.posting }), ''); } catch { /* the address still reads */ }
}

/* A role begun before the account had an organization (another tab kept it while the first role was still being
   written) names none of them. Untouched, it begins again with the organization; written in, it is another organization's. */
function chooseOrganization(p) {
  if (p.mode === 'edit' || p.draft.pick != null || !organizations().length) return false;
  if (!touched(p)) { begun(true); return true; }
  p.draft.pick = '';
  p.drawn += 1;
  host.keep();
  return true;
}

/** The posting the screen shows, which names its history entries. */
export const posting = () => S.post?.posting ?? null;

/* ── pieces every step uses ─────────────────────────────────────────── */

/* What a field says under it: what a check found, or how far its text is over the limit. */
const wrongWith = (key) => S.post.errors[key] || draftStore.overLimit(key, S.post.draft[key]);

function errorHTML(key) {
  const text = wrongWith(key);
  return '<p class="js-q__error" role="alert" id="js-err-' + key + '"' + (text ? '' : ' hidden') + '>' + esc(text || '') + '</p>';
}

function invalid(key) {
  return wrongWith(key) ? ' aria-invalid="true" aria-describedby="js-err-' + key + '"' : '';
}

function inputHTML(key, label, opts) {
  const o = opts || {};
  const value = S.post.draft[key] || '';
  const id = 'js-f-' + key;
  const extra = (o.placeholder ? ' placeholder="' + esc(o.placeholder) + '"' : '') + (o.attrs || '') + invalid(key);
  return '<label class="js-label" for="' + id + '">' + esc(label) + '</label>'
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

/* One radio of a group is a Tab stop: the chosen one, or the first while none is. */
const roving = (on, i, anyOn) => on || (!anyOn && i === 0);

/* The text a combobox shows: a closed list's chosen label, or what was typed. */
function comboShown(field) {
  const p = S.post;
  const d = p.draft;
  if (field === 'location') return d.locationText;
  if (p.shown[field] != null) return p.shown[field];
  if (field === 'tradition') return d.tradition;
  return d[field] ? labelOf(COMBOS[field].options, d[field]) : '';
}

const comboField = (field) => combo.comboHTML(COMBOS[field], comboShown(field), wrongWith(field));

/* ── Organization ───────────────────────────────────────────────────── */

function orgFieldsHTML(named) {
  const d = S.post.draft;
  const name = named
    ? '<p class="js-label">Organization name</p><p class="js-static" id="js-f-employer-static">' + esc(d.employer) + '</p>'
    : inputHTML('employer', 'Organization name', { attrs: ' autocomplete="organization"' });
  return name + '<div class="js-pair js-pair--org"><div>' + comboField('kind') + '</div><div>' + comboField('tradition') + '</div></div>'
    + inputHTML('website', 'Website (optional)', { type: 'url', placeholder: 'https://', attrs: ' inputmode="url" autocomplete="url"' })
    + inputHTML('about', 'About your organization (optional)', { rows: 3 });
}

/* A website as Review and the role page show it: the host alone. Text that is no address yet stays as typed. */
function siteShown(typed) {
  const site = webAddress(draftStore.webLink(typed));
  return site ? site.hostname.replace(/^www\./i, '') : typed.trim();
}

function organizationHTML() {
  const p = S.post;
  const d = p.draft;
  if (p.mode === 'edit') {
    return '<p class="js-lead js-step__lead">Changes here update all roles for ' + esc(d.employer) + '.</p>'
      + orgFieldsHTML(true);
  }
  const orgs = organizations();
  let choices = '';
  if (orgs.length) {
    const anyOn = d.pick === '' || orgs.some((org) => org.name === d.pick);
    const radio = (value, label, on, i) => '<button type="button" class="js-radio" role="radio" aria-checked="' + on
      + '" tabindex="' + (roving(on, i, anyOn) ? 0 : -1) + '" id="js-org-'
      + (value === '' ? 'new' : orgs.findIndex((org) => org.name === value)) + '" data-act="post-org" data-org="' + esc(value) + '">'
      + '<span class="js-radio__dot"></span><span>' + esc(label) + '</span></button>';
    choices = '<div class="js-radios" role="radiogroup" aria-label="Which organization is hiring?">'
      + orgs.map((org, i) => radio(org.name, org.name, d.pick === org.name, i)).join('')
      + radio('', 'Another organization', d.pick === '', orgs.length) + '</div>';
  }
  const chosen = orgs.length && d.pick;
  const ORG_FIELDS = ['employer', 'kind', 'tradition', 'website', 'about'];
  // A known organization is one line; its details open only when asked for or when one needs fixing.
  const folded = chosen && !p.orgOpen && !ORG_FIELDS.some((key) => p.errors[key]) && !!d.kind;
  const details = folded
    ? '<div class="js-orgcard" id="js-orgcard"><p class="js-orgcard__meta">'
      + esc([labelOf(KIND_LABELS, d.kind), d.tradition.trim(), siteShown(d.website)].filter(Boolean).join(', ')) + '</p>'
      + '<button type="button" class="js-textbtn" id="js-org-details" data-act="post-org-details">Edit details</button></div>'
    : orgFieldsHTML(!!chosen);
  return (orgs.length ? '<p class="js-label">Which organization is hiring?</p>' + choices : '')
    + '<div class="js-step__group">' + details + '</div>';
}

/* ── The role ───────────────────────────────────────────────────────── */

/* The title settles the kind of role when the kind is the one the title reads as. */
const kindSettled = (p) => !p.kindOpen && !!p.draft.roleType && draftStore.guessRoleType(p.draft.title) === p.draft.roleType;

function kindHTML() {
  const p = S.post;
  if (!kindSettled(p)) return comboField('roleType');
  return '<p class="js-kindline" id="js-kind-line"><span id="js-kind-said">Listed under ' + esc(labelOf(ROLE_LABELS, p.draft.roleType)) + '.</span>'
    + '<button type="button" class="js-textbtn" id="js-kind-change" data-act="post-kind-change" aria-describedby="js-kind-said">Change</button></p>';
}

function roleStepHTML() {
  const p = S.post;
  const d = p.draft;
  const who = forWhom(p)
    ? '<div class="js-step__for" id="js-role-for"><p class="js-lead">For ' + esc(d.employer.trim()) + '</p>'
      + '<button type="button" class="js-textbtn" id="js-role-change-org" data-act="post-goto" data-step="organization">Change</button></div>'
    : '';
  const employment = '<p class="js-label" id="js-hours-label">Employment</p><div class="js-seg" role="radiogroup" aria-labelledby="js-hours-label" id="js-f-employment"'
    + (p.errors.employment ? ' aria-describedby="js-err-employment"' : '') + '>'
    + HOURS_LABELS.map(([value, label], i) => '<button type="button" class="js-seg__opt" role="radio" aria-checked="' + (d.employment === value)
      + '" tabindex="' + (roving(d.employment === value, i, HOURS_LABELS.some(([one]) => one === d.employment)) ? 0 : -1)
      + '" id="js-hours-' + value + '" data-act="post-hours" data-value="' + value + '">' + esc(label) + '</button>').join('')
    + '</div>' + errorHTML('employment')
    + (draftStore.asksHours(d) ? '<div class="js-hoursbox">' + inputHTML('hours', 'Hours a week (optional)', {
      cls: 'js-input--hours', attrs: ' inputmode="numeric" autocomplete="off"',
    }) + '</div>' : '');
  return who + inputHTML('title', 'Role title', { placeholder: 'For example, Youth Pastor' })
    + '<div class="js-kind" id="js-kind">' + kindHTML() + '</div>' + employment
    + checkHTML('js-f-remote', 'post-remote', d.remote, 'The role is remote')
    + (d.remote ? '' : comboField('location'));
}

/* ── Pay and dates ──────────────────────────────────────────────────── */

const PERIODS = [['year', 'Per year'], ['month', 'Per month'], ['hour', 'Per hour']];

function payStepHTML() {
  const d = S.post.draft;
  return '<p class="js-label" id="js-pay-label">Pay (optional)</p>'
    + '<div class="js-payrow" role="group" aria-labelledby="js-pay-label">'
    + '<span class="js-money"><span class="js-money__sign" aria-hidden="true">$</span>'
    + '<input class="js-input js-input--num" id="js-pay-min" data-field="payMin" inputmode="decimal" aria-label="Lowest pay in dollars" placeholder="From" value="'
    + esc(d.payMin) + '"' + invalid('pay') + '></span>'
    + '<span class="js-money"><span class="js-money__sign" aria-hidden="true">$</span>'
    + '<input class="js-input js-input--num" id="js-pay-max" data-field="payMax" inputmode="decimal" aria-label="Highest pay in dollars (optional)" placeholder="To" value="'
    + esc(d.payMax) + '"></span></div>'
    + '<div class="js-seg js-seg--period" role="radiogroup" aria-label="Pay period" id="js-pay-period">'
    + PERIODS.map(([value, label]) => '<button type="button" class="js-seg__opt" role="radio" aria-checked="' + (d.payPeriod === value)
      + '" tabindex="' + (d.payPeriod === value ? 0 : -1) + '" id="js-period-' + value + '" data-act="post-period" data-value="' + value + '">' + label + '</button>').join('')
    + '</div>' + errorHTML('pay')
    + checkHTML('js-f-housing', 'post-housing', d.housing, 'Housing is provided')
    + closesHTML(d);
}

const CLOSES = [[false, 'Open until filled'], [true, 'On a date']];

function closesHTML(d) {
  return '<p class="js-label" id="js-closes-label">Applications close</p>'
    + '<div class="js-seg" role="radiogroup" aria-labelledby="js-closes-label" id="js-f-closes-choice">'
    + CLOSES.map(([dated, label]) => '<button type="button" class="js-seg__opt" role="radio" aria-checked="' + (d.closesOnDate === dated)
      + '" tabindex="' + (d.closesOnDate === dated ? 0 : -1) + '" id="js-closes-' + (dated ? 'date' : 'open') + '" data-act="post-closes" data-dated="'
      + dated + '">' + label + '</button>').join('')
    + '</div>'
    + (d.closesOnDate
      ? '<input class="js-input js-input--date js-closes__date" id="js-f-closes" data-field="closes" type="date" aria-label="Closing date" value="'
        + esc(d.closes) + '" min="' + draftStore.earliestClosing() + '" max="' + draftStore.latestClosing() + '"' + invalid('closes') + '>' + errorHTML('closes')
      : '');
}

/* ── Description ────────────────────────────────────────────────────── */

function descriptionHTML() {
  return inputHTML('summary', 'Describe the role', {
    rows: 14, cls: 'js-input--desc',
    placeholder: 'What the role is, what the person will do, who you are looking for, and what you offer.',
  });
}

/* ── Review ─────────────────────────────────────────────────────────── */

/* The role as seekers will see it, from what the employer has written. An edit is the stored role
   with this tab's changes on it, so an answer the role never stated still reads "Not stated". */
function jobFromDraft(d) {
  const p = S.post;
  const stored = p.mode === 'edit' && p.was ? roleById(p.editId) : null;
  if (stored) {
    const changed = draftStore.changes(d, p.was);
    const { organization, ...rest } = changed;
    const row = Object.assign(draftStore.copyOf(stored), rest, { publishedAtUtc: null });
    if (organization) row.employer = Object.assign({}, stored.employer, organization);
    return Object.assign(fromWire(row), { noFixedPlace: d.remote });
  }
  const body = draftStore.requestBody(d);
  return {
    id: null, title: body.title, employer: body.organization.name, employerType: d.kind || null,
    tradition: body.organization.tradition, roleType: d.roleType, employment: d.employment, hoursNote: body.hoursNote, hoursPerWeek: body.hoursPerWeek,
    city: body.place?.town || null, state: body.place?.state || null, noFixedPlace: d.remote,
    addressLine: body.place?.addressLine ?? null, postcode: body.place?.postcode ?? null,
    pay: body.pay, housing: body.housing,
    closingDate: body.closingDate, openUntilFilled: body.noClosingDate, postedDate: null,
    summary: body.summary, aboutEmployer: body.organization.about, website: body.organization.website, full: true,
  };
}

/* One block of the role as seekers read it, under its step's name, with "Edit" beside the name. */
const reviewBlock = (inner, target, what, cls) => '<div class="js-review__block' + (cls ? ' ' + cls : '') + '">'
  + '<div class="js-review__bar"><h2 class="js-review__name">' + esc(stepName(target)) + '</h2>'
  + '<button type="button" class="js-edit" id="js-review-' + target + '" data-act="post-goto" data-step="' + target + '" aria-label="' + esc(what) + '">Edit</button></div>'
  + inner + '</div>';

function stillNeeded(d) {
  const missing = draftStore.allProblems(d, ask());
  return draftStore.FIELD_ORDER.filter((key) => missing[key]);
}

/* A missing answer is named by its field's label; a wrong one (pay, a date, a link) says what is wrong with it. */
function neededLabel(d, key) {
  return NEEDS[key] ?? (draftStore.overLimit(key, d[key]) ? TOO_LONG[key] : null) ?? draftStore.allProblems(d, ask())[key];
}

/* Which step asks for each of the role page's facts (design §16.8), so each sits under the Edit that changes it. */
const FACT_STEP = {
  Workplace: 'role', Location: 'role', Employment: 'role', Pay: 'pay', Closes: 'pay', Housing: 'pay', Tradition: 'organization',
};

/* The role page's own facts, rows and words (`factsHTML`), split by the step that asks for them; a step with none gets nothing. */
function factsOfStep(j) {
  const read = document.createElement('template');
  read.innerHTML = factsHTML(j);
  const list = read.content.querySelector('dl');
  const rows = [...list.children];
  return (step) => {
    const part = list.cloneNode(false);
    rows.filter((row) => (FACT_STEP[row.querySelector('dt')?.textContent.trim()] ?? 'role') === step).forEach((row) => part.append(row));
    return part.children.length ? part.outerHTML : '';
  };
}

/* The organization Review ends with: its name and kind, its tradition, then what seekers read about it. */
function organizationBlockHTML(d, facts) {
  const name = d.employer.trim();
  const about = d.about.trim();
  const site = webAddress(draftStore.webLink(d.website));
  return '<h3 class="js-h2" id="js-review-org-name">' + esc(name) + '</h3>'
    + '<p class="js-review__kind" id="js-review-org-kind">' + esc(labelOf(KIND_LABELS, d.kind)) + '</p>'
    + facts
    + (about ? '<p class="js-role__about">' + esc(about) + '</p>' : '')
    + (site ? '<p class="js-role__site"><a href="' + esc(site.href) + '" target="_blank" rel="noopener nofollow">'
      + esc(site.hostname.replace(/^www\./i, '')) + '</a></p>' : '');
}

/* Where applications go, said before a new role is published and again once it is. */
function applicationsGoHTML(id) {
  const email = session.currentUser()?.email;
  return '<p class="js-lead js-post__mail" id="' + id + '">Applications appear under Roles you posted.'
    + (email ? ' Steeple emails a link to ' + addressHTML(email, '.') : '') + '</p>';
}

/* Review draws the role through the seeker's own role module, so what it shows is what seekers read. */
function reviewHTML() {
  const p = S.post;
  const d = p.draft;
  const j = jobFromDraft(d);
  const needed = stillNeeded(d);
  const go = goLabel(p);
  const facts = factsOfStep(j);
  return '<article class="js-role js-role--preview">'
    + reviewBlock('<header class="js-role__head"><h3 class="js-role__title">' + esc(j.title || 'Untitled role') + '</h3>'
      + '<p class="js-role__who">' + esc(whoLine(j)) + '</p></header>' + facts('role'), 'role', 'Edit the role', 'js-review__block--head')
    + reviewBlock(facts('pay'), 'pay', 'Edit the pay and dates')
    + reviewBlock('<div class="js-role__body">' + (j.summary ? bodyHTML(Object.assign({}, j, { aboutEmployer: null, website: null }))
      : '<p class="js-note">No description yet.</p>') + '</div>', 'description', 'Edit the description')
    + reviewBlock('<div class="js-role__body">' + organizationBlockHTML(d, facts('organization')) + '</div>', 'organization', 'Edit the organization', 'js-review__block--about')
    + '</article>'
    + (needed.length
      ? '<div class="js-needs" id="js-needs" role="status"><p class="js-needs__say">Still needed</p><ul class="js-needs__list">'
        + needed.map((key) => '<li><button type="button" class="js-textbtn" id="js-need-' + key + '" data-act="post-goto" data-step="'
          + draftStore.stepOf(key) + '" data-field="' + key + '">' + esc(neededLabel(d, key))
          + '</button></li>').join('') + '</ul></div>'
      : '')
    + '<div id="js-botcheck-slot"></div>'
    + (p.mode === 'edit' ? '' : applicationsGoHTML('js-review-mail'))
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
}

/* ── the frame of a step ────────────────────────────────────────────── */

function goRow(label, disabled, act) {
  const p = S.post;
  // When editing, Review is where every change starts and ends, and each step can save. The first step's Back is the browser's.
  const backLabel = p.mode === 'edit' ? 'Back to review' : 'Back';
  // A new role's step opened from Review returns there with its main button (E8).
  if (p.fromReview && p.mode !== 'edit' && act === 'post-next') label = 'Back to review';
  // A step with no Back keeps its room on a phone, so the button beside it stays where it is on every step.
  const back = (p.mode === 'edit' ? p.step === 'review' : isFirst(p))
    ? '<span class="js-textbtn js-step__back js-step__back--held" aria-hidden="true">' + backLabel + '</span>'
    : '<button type="button" class="js-textbtn js-step__back" id="js-prev" data-act="post-prev">' + backLabel + '</button>';
  // What stopped a publish or a save is said in the bar it was pressed in, which a phone keeps on screen.
  const problem = p.step === 'review' || p.mode === 'edit'
    ? '<p class="js-q__error js-step__problem" id="js-post-problem" tabindex="-1"' + (p.problem ? '' : ' hidden') + '>' + esc(p.problem) + '</p>' : '';
  const go = '<button type="button" class="pill pill--primary" id="js-next" data-act="' + act + '"' + (disabled ? ' disabled' : '') + '>' + esc(label) + '</button>';
  // The keyboard meets them in the order they are drawn: Back first on a phone, where it is at the bar's left.
  return '<div class="js-step__go" id="js-step-go">' + problem + (isPhone() ? back + go : go + back) + '</div>';
}

/* "Draft saved" (design §17.16, §17.17), beside "Step n of 5" on a phone and beside "Post a role" on desktop, once a written role has been kept.
   Its first showing is said to a screen reader; drawn again it is a plain line, so it is not said again. An edit has none: its
   changes are kept the same way, but beside "Save changes" the words would read as saved. */
function savedHTML(where) {
  const p = S.post;
  if (p.mode === 'edit') return '';
  return '<p class="js-saved js-saved--' + where + '" id="js-saved-' + where + '"' + (p.saved ? '>Draft saved' : ' role="status">') + '</p>';
}

function quietHTML() {
  if (S.post.mode !== 'edit') return '';
  if (S.post.discardAsk) {
    return '<div class="js-step__ask" role="group" aria-labelledby="js-edit-discard-ask"><p class="js-fill__say" id="js-edit-discard-ask">Discard your changes?</p>'
      + '<div class="js-fill__row"><button type="button" class="pill js-pill" id="js-edit-discard-yes" data-act="post-edit-discard-yes">Discard changes</button>'
      + '<button type="button" class="js-textbtn" id="js-edit-discard-no" data-act="post-edit-discard-no">Keep editing</button></div></div>';
  }
  return '<div class="js-step__quiet"><button type="button" class="js-textbtn" id="js-edit-discard" data-act="post-edit-discard">Discard changes</button></div>';
}

/* Above a new role's first step, as it belongs to the posting: a text button that opens the link box in place. A form already filled from a link offers it no more. */
function linkHTML() {
  const p = S.post;
  if (!isFirst(p) || p.mode === 'import') return '';
  if (!p.linkOpen) {
    return '<div class="js-fill"><button type="button" class="js-textbtn js-fill__open" id="js-fill-open" data-act="post-link-open" aria-expanded="false">'
      + 'Already posted this role elsewhere? Paste its link and Steeple fills in the form.</button></div>';
  }
  const ask = p.linkAsk
    ? '<div class="js-fill__ask" id="js-fill-ask" role="group" aria-labelledby="js-fill-ask-say"><p class="js-fill__say" id="js-fill-ask-say">Replace what you’ve entered with this link?</p>'
      + '<div class="js-fill__row"><button type="button" class="pill js-pill" id="js-fill-replace" data-act="post-link-replace">Replace</button>'
      + '<button type="button" class="js-textbtn" id="js-fill-keep" data-act="post-link-keep">Cancel</button></div></div>'
    : '<div class="js-fill__row"><button type="button" class="pill js-pill" id="js-import" data-act="post-import"' + (p.importing ? ' disabled' : '') + '>'
      + (p.importing ? 'Reading' : 'Fill in') + '</button>'
      + '<button type="button" class="js-textbtn" id="js-fill-cancel" data-act="post-link-cancel">Cancel</button></div>';
  return '<div class="js-fill is-open" id="js-fill"><label class="js-label" for="js-url">Link to where this role is posted</label>'
    + '<input class="js-input" id="js-url" data-typed="url" type="url" inputmode="url" autocomplete="off" placeholder="https://" value="' + esc(p.url) + '"'
    + (p.error ? ' aria-invalid="true" aria-describedby="js-url-error"' : '') + (p.importing ? ' readonly' : '') + '>'
    + '<p class="js-q__error" role="alert" id="js-url-error"' + (p.error ? '' : ' hidden') + '>' + esc(p.error) + '</p>'
    + '<div id="js-botcheck-slot"></div>' + ask + '</div>';
}

/* On the first step after a fill, which link filled it and the way to put the form back, until an answer changes (E6). */
function filledHTML() {
  const p = S.post;
  if (!p.before || p.mode !== 'import' || !isFirst(p)) return '';
  return '<p class="js-lead js-step__lead js-step__said" role="status" id="js-post-said">Filled in from ' + esc(p.draft.host || 'your link') + '. '
    + '<button type="button" class="js-textbtn js-step__undo" id="js-fill-undo" data-act="post-link-undo">Undo</button></p>';
}

function stepHTML() {
  const p = S.post;
  const at = FORM_STEPS.indexOf(p.step);
  viewed(p.step);
  const said = filledHTML() || (p.step === 'review' && p.elsewhere
    ? '<p class="js-lead js-step__lead js-step__said" role="status" id="js-post-said">' + esc(ELSEWHERE) + '</p>' : '');
  const body = p.step === 'organization' ? organizationHTML() : p.step === 'role' ? roleStepHTML()
    : p.step === 'pay' ? payStepHTML() : p.step === 'description' ? descriptionHTML() : reviewHTML();
  const go = p.step === 'review' ? '' : p.mode === 'edit' ? goRow(goLabel(p), p.sending, 'post-publish') : goRow('Next', p.sending, 'post-next');
  return '<div class="js-page js-page--top js-step" data-step="' + p.step + '">' + linkHTML()
    + (p.mode === 'edit' ? '' : '<div class="js-step__top"><p class="js-step__count" id="js-step-count">Step ' + (at + 1) + ' of ' + FORM_STEPS.length + '</p>'
      + '<span class="js-progress" aria-hidden="true">' + FORM_STEPS.map((_, i) => '<i' + (i <= at ? ' class="is-on"' : '') + '></i>').join('') + '</span>'
      + savedHTML('count') + '</div>')
    + '<h1 class="js-h1 js-step__title" id="js-step-title" tabindex="-1">' + esc(stepName(p.step)) + '</h1>'
    + said + body + go + quietHTML() + '</div>';
}

/* Desktop: the steps, a visited one a link and the current one marked. Before sign-in, none is either. */
function stepListHTML(p) {
  const reached = (id) => !!p && (p.mode === 'edit' || p.seen.indexOf(id) !== -1);
  return '<nav aria-label="Steps"><ol class="js-steps">' + STEPS.map(([id, name], i) => {
    const here = !!p && id === p.step;
    const inner = '<span class="js-steps__n">' + (i + 1) + '</span><span class="js-steps__name">' + esc(name) + '</span>';
    return '<li class="js-steps__item' + (here ? ' is-current' : '') + '"' + (here ? ' aria-current="step"' : '') + '>' + (here
      ? '<span class="js-steps__row">' + inner + '</span>'
      : reached(id) ? '<button type="button" class="js-steps__row" id="js-goto-' + id + '" data-act="post-goto" data-step="' + id + '">' + inner + '</button>'
        : '<span class="js-steps__row is-ahead">' + inner + '</span>') + '</li>';
  }).join('') + '</ol></nav>';
}

/* ── the two columns ────────────────────────────────────────────────── */

/** @returns {{head:string, list:string, key?:string, sync?:(el:HTMLElement)=>void}} */
export function postLeft() {
  const p = S.post;
  if (p.mode === 'edit') {
    const shown = !!p.draft && (p.fresh || restoring()) && (signIn.ready() || restoring());
    const tag = shown ? 'p' : 'h1';
    return { head: '<' + tag + ' class="js-office__title">Edit the role</' + tag + '>', list: shown ? stepListHTML(p) : '' };
  }
  if (p.step === 'published' && p.made) {
    const made = roleById(p.made.id);
    return made && !isPhone() ? rolesLeft(made) : { head: '<h1 class="js-office__title">' + esc(p.made.employer?.name ?? '') + '</h1>', list: '' };
  }
  if ((p.draft || (restoring() && mayBeSignedIn())) && isFormStep(p.step) && (signIn.ready() || restoring())) {
    return { head: '<div class="js-office__titled"><p class="js-office__title">Post a role</p>' + savedHTML('steps') + '</div>', list: stepListHTML(p) };
  }
  return { head: '<h1 class="js-office__title">Post a role for free</h1>', list: isPhone() ? '' : stepListHTML(null) };
}

function publishedHTML() {
  const p = S.post;
  const j = job(p.made.slug) || fromWire(p.made);
  return '<div class="js-page js-page--top js-published"><h1 class="js-h1">Published</h1>'
    + '<div class="js-preview">' + rowHTML(j) + '</div>'
    + '<p class="js-link"><button type="button" class="pill js-pill js-pill--said' + (p.linkCopied ? ' is-said' : '') + '" id="js-copy-link" data-act="post-copy-link">'
    + (p.linkCopied ? 'Link copied' : 'Copy link') + '</button></p>'
    + applicationsGoHTML('js-published-mail')
    + '<div class="js-page__row js-page__row--pair">'
    + '<button type="button" class="pill pill--primary" id="js-see-role" data-act="row" data-role="' + esc(j.id) + '">See the role</button>'
    // On desktop the left column already lists the roles posted, this one current.
    + (isPhone() ? '<button type="button" class="pill js-pill" id="js-published-posted" data-act="post-published-posted">Roles you posted</button>' : '')
    + '</div></div>';
}

/* Every step needs an account (design §16.1). */
function gateSheet() {
  const standing = signIn.state();
  if (standing === 'unknown' || standing === 'checking') return { key: 'post-wait', html: '' };
  if (standing === 'out') {
    return {
      key: isEdit() ? 'post-signin:edit' : 'post-signin',
      html: '<div class="js-page js-page--top js-page--signin"><h1 class="js-h1">' + (isEdit() ? 'Edit the role' : 'Post a role for free') + '</h1><div id="js-signin-slot"></div></div>',
    };
  }
  if (standing === 'agree') {
    return { key: 'post-agree', html: '<div class="js-page js-page--top"><h2 class="js-h1">Agree to the terms</h2><div id="js-signin-slot"></div></div>' };
  }
  if (account.status === 'failed') {
    return {
      key: 'post-account-failed',
      html: '<div class="js-page js-page--top"><p class="js-q__error" role="alert">Couldn’t load your organizations. Try again in a moment.</p>'
        + '<div class="js-page__row"><button type="button" class="pill js-pill" id="js-account-reload" data-act="account-reload">Try again</button></div></div>',
    };
  }
  if (account.status !== 'ready') return { key: 'post-reading', html: '<div class="js-page js-page--top"><p class="js-lead" role="status">Loading</p></div>' };
  return null;
}

/**
 * A step stands while nothing in posting has asked for it to be drawn again
 * (`drawn`), so a re-read of the account elsewhere never rebuilds a form being typed in.
 * @returns {{key:string|null, html:string, sync?:(el:HTMLElement)=>void}}
 */
export function postSheet() {
  if (S.post.step === 'published' && S.post.made) return { key: null, html: publishedHTML() };
  const gate = gateSheet();
  if (gate) return gate;
  claim();
  const p = S.post;
  if (p.mode === 'edit' && !p.fresh) {
    readRole(p);
    return { key: 'post-edit-wait', html: '<div class="js-page js-page--top"><p class="js-lead" role="status">Loading the role</p></div>' };
  }
  if (!p.draft) begun();
  else if (!chooseOrganization(p) && followOrganization(p)) {
    p.drawn += 1;
    p.reviewAt = Date.now();
    host.keep();
  }
  const layout = isPhone() ? ':phone' : '';
  if (p.step === 'review') return { key: 'post-review:' + p.reviewAt + layout, html: stepHTML(), sync: syncReview };
  return { key: 'post-step:' + p.step + ':' + p.drawn + layout, html: stepHTML() };
}

/* ── what each press does ───────────────────────────────────────────── */

export function install(page) {
  let saving = 0;
  let copiedFor = 0;

  /* Draw the step again: a posting form stands through every other render (`postSheet`). */
  function redraw() {
    if (S.post) S.post.drawn += 1;
    page.render();
  }

  function keep() {
    window.clearTimeout(saving);
    saving = 0;
    const p = S.post;
    if (!p || !p.draft || p.made) return;
    // "Undo" stands for the fill alone: once an answer changes it would throw the change away.
    if (p.before && draftStore.answersOf(p.draft) !== p.base) {
      p.before = null;
      document.getElementById('js-fill-undo')?.remove();
    }
    const at = draftStore.save(kindOf(p), p);
    if (!at) return;
    p.keptAt = at;
    if (p.saved || !touched(p)) return;
    p.saved = true;
    for (const where of ['count', 'steps']) {
      const said = document.getElementById('js-saved-' + where);
      if (said) said.textContent = 'Draft saved';
    }
  }

  function keepSoon() {
    window.clearTimeout(saving);
    saving = window.setTimeout(keep, 300);
  }

  // A tab closed, reloaded or left mid-word still keeps the word. One with nothing new to keep writes nothing, so a
  // tab left behind never puts its older copy over what another tab has since kept.
  const flush = () => { if (saving) keep(); };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
    else takeUp();
  });

  /* A tab shown again takes up what another tab has kept since, or lets go of a role another tab published or discarded. */
  function takeUp() {
    const p = S.post;
    const me = session.currentUser()?.id ?? null;
    if (!p || !me || p.made || p.owner !== me || !p.draft) return;
    const held = draftStore.restore(kindOf(p), p.editId);
    const at = held?.savedAt ?? 0;
    if (at === p.keptAt || (held && at < p.keptAt)) return;
    if (held) {
      const now = fromHeld(held);
      ['mode', 'url', 'draft', 'attempt', 'seen', 'base', 'orgBase', 'was', 'elsewhere', 'before', 'posting', 'keptAt', 'saved'].forEach((key) => { p[key] = now[key]; });
      p.shown = {};
      p.errors = {};
      p.drawn += 1;
      p.reviewAt = Date.now();
    } else {
      S.post = null;
      if (S.screen === 'post') arrive(p.mode === 'edit' ? p.editId : null);
    }
    if (S.screen === 'post') page.render();
  }

  // On desktop the step scrolls under the bar. The link at its top is drawn whole or not at all, never cut by the bar's edge.
  page.sheet.addEventListener('scroll', () => {
    const link = page.sheet.querySelector('.js-fill:not(.is-open)');
    page.sheet.classList.toggle('is-past-fill', !!link && link.getBoundingClientRect().top < page.sheet.getBoundingClientRect().top);
  }, { passive: true });

  // On a phone the pinned way on steps aside only while the keyboard is up: the visual viewport is then shorter than the layout's.
  const view = window.visualViewport;
  const keyboard = () => {
    document.documentElement.toggleAttribute('data-keyboard', !!view && view.height * view.scale < window.innerHeight - 120);
  };
  view?.addEventListener('resize', keyboard);
  keyboard();

  host = { redraw, keep, toPosted: page.toPosted };

  // A session that ends without the person choosing it (it could not be renewed, or another tab signed
  // out) leaves the role where it is, for its writer to sign in to again. Anyone else signing in drops it.
  let signedIn = session.isSignedIn();
  session.onSessionChange((held) => {
    const back = !signedIn && !!held;
    signedIn = !!held;
    const me = session.currentUser()?.id ?? null;
    if (!me) return;
    const p = S.post;
    if (!p) return;
    const theirs = !!p.owner && p.owner !== me;
    if (theirs) {
      window.clearTimeout(saving);
      saving = 0;
      S.post = null;
    } else if (p.mode === 'edit' && back) reopened(p);
    if (S.screen === 'post' && (theirs || back)) redraw();
  });

  /* Back at the role, the keyboard starts from its title: the button that was pressed went with the form. */
  function toRole(id, said) {
    S.post = null;
    page.toPosted(id, said);
    document.getElementById('js-posted-title')?.focus({ preventScroll: true });
  }

  function discardEdit() {
    const id = S.post.editId;
    draftStore.forget('edit', id);
    toRole(id);
  }

  function keepEditing() {
    S.post.discardAsk = false;
    S.post.reviewAt = Date.now();
    redraw();
    document.getElementById('js-edit-discard')?.focus({ preventScroll: true });
  }

  /* The form puts the keyboard in a field; a list box given it this way stays closed, its sentence in view, until the person presses or types (E12). */
  function focus(id) {
    const el = document.getElementById(id);
    if (!el) return;
    const field = el.getAttribute('data-combo');
    if (field && document.activeElement !== el) comboUi.calm(field);
    el.scrollIntoView({ block: 'center' });
    el.focus({ preventScroll: true });
  }

  /* The entry being left says which step it shows, so Back to it shows that step: an address opened directly carries none. */
  function markEntry() {
    const held = window.history.state || {};
    if (held.post || !S.post) return;
    try { window.history.replaceState(Object.assign({}, held, { post: S.post.step, posting: S.post.posting }), ''); } catch { /* the address still reads */ }
  }

  // Back and Forward show a step as its own buttons do: the keyboard starts from its title, not on the button the last step left it on.
  window.addEventListener('popstate', () => {
    if (S.screen === 'post' && isFormStep(step())) document.getElementById('js-step-title')?.focus({ preventScroll: true });
  });

  function toStep(next, mode) {
    const p = S.post;
    if (mode === 'push') markEntry();
    if (p.step === 'review' && next !== 'review') p.elsewhere = false;
    if (next === 'review') p.fromReview = false;
    p.step = next;
    p.drawn += 1;
    if (next === 'review') p.reviewAt = Date.now();
    if (mode === 'push') p.trail.push(next);
    keep();
    page.commit(mode || 'push', { sheetTop: true, listTop: true }, { post: next, posting: p.posting });
    window.scrollTo(0, 0);
    p.shownAt = Date.now();
    if (isFormStep(next)) document.getElementById('js-step-title')?.focus({ preventScroll: true });
  }

  /* A second press of a double tap lands on the step the first one drew, where the same place may hold its Next or Back (E1). */
  const tooSoon = () => !!S.post && Date.now() - S.post.shownAt < 400;

  // The second press of a double on Publish lands on the Published screen, where the same place may hold "See the role".
  page.sheet.addEventListener('click', (event) => {
    if (S.screen !== 'post' || S.post?.step !== 'published' || !tooSoon()) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  const comboUi = combo.install(
    page.sheet,
    (field) => COMBOS[field] ?? null,
    (field, value, label) => {
      const p = S.post;
      if (!p || !p.draft) return;
      if (field === 'location') Object.assign(p.draft, { location: draftStore.placeAnswer(value), locationText: label });
      else {
        p.draft[field] = value;
        p.shown[field] = field === 'tradition' ? value : label;
      }
      if (field === 'roleType') p.draft.typeGuessed = false;
      if (field === 'kind') p.draft.kindGuessed = false;
      delete p.errors[field];
      keep();
      redraw();
      const box = document.getElementById('js-f-' + field);
      box?.focus({ preventScroll: true });
      // What is typed next replaces the choice, however it was made.
      box?.select();
    },
    (field, text) => {
      const p = S.post;
      if (!p || !p.draft) return;
      if (field !== 'location') p.shown[field] = text;
      if (field === 'roleType') p.draft.typeGuessed = false;
      if (field === 'kind') p.draft.kindGuessed = false;
      if (field === 'tradition') p.draft.tradition = text;
      // The box holds an answer only while its words are a row that was chosen.
      else if (field === 'location') Object.assign(p.draft, { location: null, locationText: text });
      else {
        const hit = combo.exact(COMBOS[field].options, text);
        p.draft[field] = hit ? hit[0] : '';
      }
      if (p.errors[field]) {
        delete p.errors[field];
        const slot = document.getElementById('js-err-' + field);
        if (slot) slot.hidden = true;
      }
      sayOver(field, document.getElementById('js-f-' + field));
      keepSoon();
    },
    {
      hold: (field) => {
        const p = S.post;
        if (field === 'location') return { location: p.draft.location, locationText: p.draft.locationText };
        return { value: p.draft[field], shown: p.shown[field], kindGuessed: p.draft.kindGuessed, typeGuessed: p.draft.typeGuessed };
      },
      putBack: (field, held) => {
        const p = S.post;
        if (field === 'location') Object.assign(p.draft, held);
        else {
          Object.assign(p.draft, { [field]: held.value, kindGuessed: held.kindGuessed, typeGuessed: held.typeGuessed });
          if (held.shown == null) delete p.shown[field]; else p.shown[field] = held.shown;
        }
        keep();
        sayOver(field, document.getElementById('js-f-' + field));
        return comboShown(field);
      },
    },
  );

  // Whatever takes the keyboard is brought out from under the pinned bar (E9), after the browser's own scroll and the lists' (focusin above).
  page.sheet.addEventListener('focusin', (event) => {
    const el = event.target;
    const bar = document.getElementById('js-step-go');
    if (!bar || bar.contains(el) || S.screen !== 'post') return;
    const under = bar.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const over = box.bottom + 12 - under.top;
    if (!under.height || over <= 0 || box.top >= under.bottom || !['fixed', 'sticky'].includes(getComputedStyle(bar).position)) return;
    if (isPhone()) window.scrollBy(0, over); else page.sheet.scrollTop += over;
  });

  /* A text longer than the API stores is kept whole, and its field says how far over it is as it is typed. */
  function sayOver(key, el) {
    const slot = document.getElementById('js-err-' + key);
    if (!slot || !el || !draftStore.LIMITS[key] || S.post.errors[key]) return;
    const over = draftStore.overLimit(key, S.post.draft[key]);
    if (slot.textContent !== over) slot.textContent = over;
    slot.hidden = !over;
    if (over) {
      el.setAttribute('aria-invalid', 'true');
      el.setAttribute('aria-describedby', slot.id);
    } else el.removeAttribute('aria-invalid');
  }

  /* A kind of role read from the title fills in until the person chooses one themselves. While the title is typed in
     only the box's text changes: nothing under the person moves. */
  function guessType(title) {
    const p = S.post;
    const d = p.draft;
    if (d.roleType && !d.typeGuessed) return;
    const guess = draftStore.guessRoleType(title);
    d.roleType = guess;
    d.typeGuessed = !!guess;
    delete p.shown.roleType;
    if (guess) delete p.errors.roleType;
    const box = document.getElementById('js-f-roleType');
    if (box) box.value = guess ? labelOf(ROLE_LABELS, guess) : '';
    const said = document.getElementById('js-kind-said');
    if (said && guess) said.textContent = 'Listed under ' + labelOf(ROLE_LABELS, guess) + '.';
  }

  /* When the title settles the kind, the list gives way to one line (and back). That part of the step is written again
     once the title is left, never while it is typed in. */
  function settleKind(leaving) {
    const p = S.post;
    const slot = document.getElementById('js-kind');
    if (!p || !p.draft || !slot || (!leaving && document.activeElement?.id === 'js-f-title')) return;
    // The person went to the list itself: it stays a list.
    if (slot.contains(document.activeElement) && slot.querySelector('#js-f-roleType')) p.kindOpen = true;
    const error = document.getElementById('js-err-roleType');
    if (!!slot.querySelector('#js-kind-line') !== kindSettled(p)) slot.innerHTML = kindHTML();
    else if (error && !p.errors.roleType) error.hidden = true;
  }

  // The title is left by Tab before the focus moves, so the focus goes on to what is drawn after it. Left by a press,
  // the slot waits for the press's click, so nothing moves between its down and its up.
  let pressed = false;
  let settling = 0;
  const afterPress = () => { window.clearTimeout(settling); settling = window.setTimeout(() => settleKind(false), 0); };
  document.addEventListener('pointerdown', () => { pressed = true; }, true);
  document.addEventListener('pointercancel', () => { pressed = false; }, true);
  document.addEventListener('click', () => { if (pressed) { pressed = false; afterPress(); } }, true);
  page.sheet.addEventListener('focusout', (event) => {
    if (event.target.id !== 'js-f-title') return;
    if (!pressed) { afterPress(); return; }
    window.clearTimeout(settling);
    settling = window.setTimeout(() => { pressed = false; settleKind(false); }, 800);
  });

  /* Until a period is pressed, an amount refused under the period shown moves the pills to the one it fits.
     The pills change in place: a redraw would take away the pill a press out of the box may be landing on. */
  page.sheet.addEventListener('focusout', (event) => {
    const d = S.post?.draft;
    if (!d || d.periodChosen || !['js-pay-min', 'js-pay-max'].includes(event.target.id)) return;
    const fits = draftStore.periodThatFits(d);
    if (!fits) return;
    d.payPeriod = fits;
    document.querySelectorAll('#js-pay-period [role="radio"]').forEach((pill) => {
      const on = pill.getAttribute('data-value') === fits;
      pill.setAttribute('aria-checked', String(on));
      pill.tabIndex = on ? 0 : -1;
    });
    keep();
  });

  /* The kind of organization read from its name, as the kind of role is read from the title, until the person chooses one.
     It is written into the box as its value, so the name keeps its caret. */
  function guessKind(name) {
    const p = S.post;
    const d = p.draft;
    if (!d.kindGuessed && (d.kind || p.shown.kind)) return;
    const guess = draftStore.guessKind(name);
    d.kind = guess;
    d.kindGuessed = !!guess;
    delete p.shown.kind;
    if (guess) delete p.errors.kind;
    const box = document.getElementById('js-f-kind');
    if (box) box.value = guess ? labelOf(KIND_LABELS, guess) : '';
    const error = document.getElementById('js-err-kind');
    if (error && !p.errors.kind) error.hidden = true;
  }

  /* The first step after `from` that still needs an answer, else Review. */
  function firstOpenAfter(from) {
    const p = S.post;
    const later = FORM_STEPS.slice(FORM_STEPS.indexOf(from) + 1, -1);
    return later.find((id) => Object.keys(draftStore.problems(p.draft, id, ask())).length) || 'review';
  }

  /* What a page read from a link becomes: the role it describes, with the person's own organization when it names one. */
  function fromLink(made) {
    const p = S.post;
    const before = { draft: draftStore.copyOf(p.draft), mode: p.mode, base: p.base, orgBase: p.orgBase, url: p.url };
    const known = organizationNamed(made.employer);
    let orgBase = null;
    if (known) {
      const website = made.website;
      draftStore.useOrganization(made, known, null);
      orgBase = draftStore.orgOf(made);
      if (website && !made.website) made.website = website;
    } else if (organizations().length) made.pick = '';
    made.typeGuessed = !!made.roleType && draftStore.guessRoleType(made.title) === made.roleType;
    Object.assign(p, {
      mode: 'import', draft: made, errors: {}, problem: '', attempt: null,
      linkOpen: false, linkAsk: false, importing: false, error: '', shown: {}, orgOpen: false, kindOpen: false,
      orgBase, before,
    });
    p.base = draftStore.answersOf(made);
    events.postStarted('import');
    toStep('organization', p.step === 'organization' ? 'replace' : 'push');
  }

  /* A link that is not read leaves every answer as it was, and says why beside the box. */
  async function readLink() {
    const p = S.post;
    const token = botCheck.take();
    p.linkTurn += 1;
    const turn = p.linkTurn;
    const mine = () => S.post === p && p.linkTurn === turn;
    p.importing = true;
    p.linkAsk = false;
    p.error = '';
    redraw();
    try {
      // The import reads https alone, and a page given as http is almost always there as https too.
      const answer = await jobsApi.importJob(p.url.replace(/^http:\/\//i, 'https://'), await token);
      if (!mine()) return;
      fromLink(draftStore.draftFromImport(answer, p.url));
    } catch (error) {
      if (!mine()) return;
      p.importing = false;
      p.error = error?.status === 429 ? TOO_MANY
        : error?.code === 'turnstile_failed' ? NOT_CHECKED
          : error?.status === 0 ? UNREACHED
            : error?.status >= 500 ? 'Couldn’t reach that page right now. Try again, or fill in the form below.'
              : UNREADABLE;
      redraw();
      focus('js-url');
    }
  }

  function importLink() {
    const p = S.post;
    if (p.importing) return;
    const typedLink = p.url.trim();
    const schemed = /^[a-z][a-z0-9+.-]*:\/\//i.test(typedLink);
    const link = schemed ? typedLink : 'https://' + typedLink;
    p.error = !typedLink ? 'Paste a link first.'
      : schemed && draftStore.localLink(link) ? 'Steeple can’t read that address. Fill in the form below.'
        : !draftStore.looksLikeLink(link) ? 'That isn’t a web address. Copy the link from the role’s page.' : '';
    if (p.error) {
      redraw();
      focus('js-url');
      return;
    }
    p.url = link;
    // Answers the person gave are not replaced without a question.
    if (p.base !== draftStore.answersOf(p.draft)) {
      p.linkAsk = true;
      redraw();
      focus('js-fill-replace');
      return;
    }
    void readLink();
  }

  /* What stopped a publish or a save takes the keyboard, in the pinned bar where it is said. */
  function sayProblem() {
    document.getElementById('js-post-problem')?.focus({ preventScroll: true });
  }

  /* Show what is wrong beside each field, with the first in view. */
  function showErrors(fields, other) {
    const p = S.post;
    p.errors = fields;
    p.problem = (other || []).join(' ');
    const first = draftStore.FIELD_ORDER.find((key) => fields[key]);
    const owner = first ? draftStore.stepOf(first) : 'review';
    if (p.step === 'review' && owner !== 'review' && p.mode !== 'edit') p.fromReview = true;
    if (p.step !== owner) toStep(owner, 'push'); else redraw();
    if (first) focus(first === 'pay' ? 'js-pay-min' : first === 'employment' ? 'js-hours-fullTime' : 'js-f-' + first);
    else if (p.problem) sayProblem();
  }

  function refused(error, verb) {
    const p = S.post;
    const problem = error?.problem ?? null;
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
    p.problem = error?.status === 429 ? TOO_MANY
      : error?.code === 'turnstile_failed' ? NOT_CHECKED
        : error?.code === 'not_found' ? 'This role wasn’t found. It may have been deleted.'
          : error?.code === 'too_many_roles' && problem?.detail ? problem.detail
            // The answer may have been lost after the role was written, so neither sentence says it was not.
            : trouble(error, verb === 'publish' ? 'Couldn’t publish the role. Try again.' : 'Couldn’t save your changes. Try again.');
    keep();
    redraw();
    sayProblem();
  }

  function published(made) {
    const p = S.post;
    p.sending = false;
    draftStore.forget('new');
    tookJob(made);
    // A replay answered with the role as it is now: one closed since is not called published.
    if (made.status && made.status !== 'open') {
      S.post = null;
      page.toPosted(made.id);
      return;
    }
    p.made = made;
    draftStore.markPublished(p.posting, made);
    addJob(fromWire(made));
    keepDetail(made);
    void refreshJobs();
    page.reloadBoard();
    p.step = 'published';
    p.shownAt = Date.now();
    page.commit('replace', { sheetTop: true, listTop: true }, { post: 'published', made, posting: p.posting });
    window.scrollTo(0, 0);
    document.getElementById('js-see-role')?.focus({ preventScroll: true });
  }

  /* The role an attempt made, when its answer never came: one the account did not have before it,
     with the title of a role sent under its key, for that organization. Null when there is none. It
     throws when the roles cannot be read. */
  async function madeBy(attempt) {
    const bodies = [attempt.sent].concat(attempt.tried ?? []).map((one) => JSON.parse(one));
    const jobs = await jobsApi.myJobs();
    return (jobs?.items ?? []).find((one) => attempt.known.indexOf(one.id) === -1 && bodies.some((sent) => one.title === sent.title
      && one.employer?.name?.toLowerCase() === sent.organization.name.toLowerCase())) ?? null;
  }

  /* A role made from an earlier version of the draft, brought up to it, its organization's name included:
     the API renames the employer or moves the role to the one named (jobs.md, "Changing the employer's name"). */
  async function correct(role, d) {
    const changed = draftStore.changes(d, draftStore.draftFromJob(role), { rename: true });
    return Object.keys(changed).length ? jobsApi.editJob(role.id, changed) : role;
  }

  const answerLost = (error) => error?.status === 0 || error?.status >= 500;

  const sameName = (role, d) => (role.employer?.name ?? '').toLowerCase() === draftStore.requestBody(d).organization.name.toLowerCase();

  const newAttempt = (sent) => ({ key: window.crypto.randomUUID(), sent, known: account.jobs.map((one) => one.id), unsure: false });

  /* `attempt` ties the Idempotency-Key to the role it was sent with. The same role asks again under
     the same key, which cannot publish twice. When a changed role follows an attempt whose answer never
     came, the person's roles are read first and the changes go to the role it made. When the read
     does not find it, that attempt may still be on its way, so the changed role goes under the same
     key: the API publishes whichever arrives first and answers the other with it, and a role made
     from the earlier version is brought up to this one. After a refusal a changed role gets a new key. */
  async function publish() {
    const p = S.post;
    const d = p.draft;
    if (p.sending || stillNeeded(d).length) return;
    followOrganization(p);
    const body = draftStore.requestBody(d);
    const sent = JSON.stringify(body);
    p.sending = true;
    p.problem = '';
    redraw();
    try {
      let made = null;
      if (p.attempt && p.attempt.sent !== sent) {
        const earlier = p.attempt.unsure ? await madeBy(p.attempt) : null;
        if (S.post !== p) return;
        if (earlier) made = await correct(earlier, d);
        else if (p.attempt.unsure) {
          p.attempt.tried = (p.attempt.tried ?? []).concat(p.attempt.sent);
          p.attempt.sent = sent;
        } else p.attempt = null;
      }
      if (!made) {
        if (!p.attempt) p.attempt = newAttempt(sent);
        keep();
        made = await jobsApi.publishJob({ ...body, turnstileToken: await botCheck.take() }, p.attempt.key);
        if (p.attempt.tried?.length) made = await correct(made, d);
      }
      if (S.post === p) published(made);
    } catch (error) {
      if (S.post !== p) return;
      if (answerLost(error) && p.attempt) {
        p.attempt.unsure = true;
        keep();
        // Before the page says anything, it looks for the role among the person's own.
        const found = await madeBy(p.attempt).catch(() => undefined);
        if (S.post !== p) return;
        const current = found && p.attempt.sent === sent && sameName(found, d)
          && (!p.attempt.tried?.length || !Object.keys(draftStore.changes(d, draftStore.draftFromJob(found))).length);
        if (current) { published(found); return; }
      }
      p.sending = false;
      refused(error, 'publish');
    }
  }

  async function saveEdit() {
    const p = S.post;
    if (p.sending) return;
    settleLocation();
    if (stillNeeded(p.draft).length) {
      showErrors(draftStore.allProblems(p.draft, ask()));
      return;
    }
    const changed = draftStore.changes(p.draft, p.was);
    const leave = (made, said) => {
      draftStore.forget('edit', p.editId);
      toRole(made.id, said);
    };
    if (!Object.keys(changed).length) { leave({ id: p.editId }); return; }
    const listed = roleById(p.editId)?.status === 'open';
    p.sending = true;
    p.problem = '';
    redraw();
    try {
      const made = await jobsApi.editJob(p.editId, changed);
      forgetDetail(made.slug);
      tookJob(made);
      void refreshJobs();
      page.reloadBoard();
      if (S.post !== p) {
        draftStore.forget('edit', p.editId);
        return;
      }
      leave(made, !listed && made.status === 'open' ? 'Your changes are saved. The role is back on the board.' : 'Your changes are saved.');
    } catch (error) {
      p.sending = false;
      if (S.post !== p) return;
      refused(error, 'save');
    }
  }

  /* While the list has nothing for the words in the Location box, a town, a comma and a state are taken
     as that town, so a search that is not answering cannot stop a role being posted. */
  function settleLocation() {
    const d = S.post.draft;
    const typed = d.locationText.trim();
    if (d.remote || d.location || (places.text === typed && places.rows.length)) return;
    const town = draftStore.townTyped(typed);
    if (town) Object.assign(d, { location: town, locationText: town.label });
  }

  /* What the step's own checks find, and a date box holding part of a date, which leaves no value for them to read. */
  function wrongHere() {
    const p = S.post;
    const wrong = draftStore.problems(p.draft, p.step, ask());
    const date = document.getElementById('js-f-closes');
    if (p.step === 'pay' && p.draft.closesOnDate && !p.draft.closes && date?.validity.badInput) wrong.closes = 'Enter a valid date.';
    return wrong;
  }

  /* `back`: the step was opened from Review, which its main button returns to. */
  function next() {
    const p = S.post;
    if (p.sending || tooSoon()) return;
    if (p.step === 'role') settleLocation();
    const wrong = wrongHere();
    if (Object.keys(wrong).length) {
      p.errors = wrong;
      const first = draftStore.FIELD_ORDER.find((key) => wrong[key]);
      if (first && COMBOS[first]) comboUi.calm(first);
      keep();
      redraw();
      focus(first === 'pay' ? 'js-pay-min' : first === 'employment' ? 'js-hours-fullTime' : 'js-f-' + first);
      return;
    }
    p.errors = {};
    if (p.step === 'organization') p.draft.website = draftStore.webLink(p.draft.website);
    if (p.fromReview) { toReview(); return; }
    const at = FORM_STEPS.indexOf(p.step);
    const target = p.mode === 'import' ? firstOpenAfter(p.step) : FORM_STEPS[at + 1];
    toStep(target, 'push');
  }

  /* Back to Review from a step its Edit opened: through history when Review is the entry before, as Back would go. */
  function toReview() {
    const t = S.post.trail;
    if (t.length >= 2 && t[t.length - 1] === S.post.step && t[t.length - 2] === 'review' && page.depth() > 0) {
      t.pop();
      window.history.back();
      return;
    }
    toStep('review', 'push');
  }

  function prev() {
    const p = S.post;
    if (p.sending || isFirst(p) || tooSoon()) return;
    const at = FORM_STEPS.indexOf(p.step);
    const target = p.mode === 'edit' ? 'review' : FORM_STEPS[at - 1];
    p.errors = {};
    const t = p.trail;
    if (t.length >= 2 && t[t.length - 1] === p.step && t[t.length - 2] === target && page.depth() > 0) {
      t.pop();
      window.history.back();
      return;
    }
    toStep(target, 'push');
  }

  /* The arrow keys choose the next or the previous radio of a group, as native radios do. */
  function moveRadio(event) {
    const el = event.target;
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const group = by && el.getAttribute?.('role') === 'radio' ? el.closest('.js-step [role="radiogroup"]') : null;
    if (!group) return false;
    event.preventDefault();
    const all = [...group.querySelectorAll('[role="radio"]')];
    const to = all[(all.indexOf(el) + by + all.length) % all.length];
    to.click();
    document.getElementById(to.id)?.focus({ preventScroll: true });
    return true;
  }

  /* Cancel while a page is being read lets go of its answer too: the form stays as it is. */
  function cancelLink() {
    Object.assign(S.post, { linkOpen: false, linkAsk: false, error: '', importing: false, linkTurn: S.post.linkTurn + 1 });
    redraw();
    document.getElementById('js-fill-open')?.focus({ preventScroll: true });
  }

  return {
    accountChanged() {
      if (S.screen === 'post') page.render();
    },
    signInChanged() {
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
      if (key === 'employer' && !p.draft.pick) guessKind(el.value);
      const shown = key === 'payMin' || key === 'payMax' ? 'pay' : key;
      if (p.errors[shown]) {
        delete p.errors[shown];
        const slot = document.getElementById('js-err-' + shown);
        if (slot) slot.hidden = true;
      }
      sayOver(key, el);
      keepSoon();
      return true;
    },
    keydown(event) {
      if (S.screen !== 'post') return false;
      if (event.key === 'Escape' && S.post?.discardAsk) { keepEditing(); return true; }
      if (comboUi.keydown(event)) return true;
      const inLink = event.target.closest?.('#js-fill') || event.target === document.body;
      if (event.key === 'Escape' && S.post?.linkOpen && inLink) {
        event.preventDefault();
        cancelLink();
        return true;
      }
      if (moveRadio(event)) return true;
      if (event.key === 'Tab' && event.target.id === 'js-f-title') { settleKind(true); return false; }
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
      'post-link-open': () => {
        S.post.linkOpen = true;
        redraw();
        document.getElementById('js-url')?.focus({ preventScroll: true });
      },
      'post-link-cancel': cancelLink,
      'post-import': importLink,
      'post-link-undo': () => {
        const p = S.post;
        if (!p.before) return;
        Object.assign(p, p.before, { before: null, errors: {}, problem: '', attempt: null, shown: {}, orgOpen: false, kindOpen: false, linkOpen: false });
        keep();
        redraw();
        document.getElementById('js-fill-open')?.focus({ preventScroll: true });
      },
      'post-link-replace': () => { void readLink(); },
      'post-link-keep': () => {
        S.post.linkAsk = false;
        redraw();
        document.getElementById('js-import')?.focus({ preventScroll: true });
      },
      'post-kind-change': () => {
        S.post.kindOpen = true;
        redraw();
        document.getElementById('js-f-roleType')?.focus({ preventScroll: true });
      },
      'post-next': next,
      'post-prev': prev,
      'post-goto': (el) => {
        const target = el.getAttribute('data-step');
        const field = el.getAttribute('data-field');
        const p = S.post;
        // A role on its way is not written in: its answer would take the page from under the typing.
        if (p.sending) return;
        // A "Still needed" item opens its field with the same sentence beside it.
        const wrong = field ? draftStore.allProblems(p.draft, ask())[field] : null;
        if (wrong) p.errors = { [field]: wrong };
        if (p.step === 'review' && p.mode !== 'edit') p.fromReview = true;
        toStep(target, 'push');
        const highest = field === 'pay' && wrong && /highest/.test(wrong);
        if (field) focus(field === 'pay' ? (highest ? 'js-pay-max' : 'js-pay-min') : 'js-f-' + field);
      },
      'post-org': (el) => {
        const p = S.post;
        const d = p.draft;
        const name = el.getAttribute('data-org');
        if (name === d.pick) return;
        const org = name ? organizations().find((one) => one.name === name) : null;
        // Each choice keeps what was answered under it, the location too (E5), and has it again when its radio is pressed again.
        if (d.pick != null) {
          p.orgTyped[d.pick] = {
            answers: { employer: d.employer, kindGuessed: d.kindGuessed, location: d.location, locationText: d.locationText, ...draftStore.orgOf(d) },
            open: p.orgOpen,
          };
        }
        Object.assign(d, { location: null, locationText: '' });
        draftStore.useOrganization(d, org, org ? newestRoleOf(org.name) : null);
        p.orgBase = org ? draftStore.orgOf(d) : null;
        d.kindGuessed = false;
        const typed = p.orgTyped[name];
        if (typed) Object.assign(d, typed.answers);
        p.shown = {};
        p.orgOpen = !!typed?.open;
        p.errors = {};
        keep();
        redraw();
        document.getElementById(el.id)?.focus({ preventScroll: true });
      },
      'combo-pick': (el) => { comboUi.pick(el); },
      'post-org-details': () => {
        S.post.orgOpen = true;
        redraw();
        comboUi.calm('kind');
        document.getElementById('js-f-kind')?.focus({ preventScroll: true });
      },
      'post-hours': (el) => {
        const p = S.post;
        p.draft.employment = el.getAttribute('data-value');
        if (!p.draft.payMin.trim() && !p.draft.payMax.trim() && !p.draft.periodChosen) p.draft.payPeriod = draftStore.usualPeriod(p.draft.employment);
        delete p.errors.employment;
        if (!draftStore.asksHours(p.draft)) delete p.errors.hours;
        keep();
        redraw();
      },
      'post-closes': (el) => {
        const p = S.post;
        p.draft.closesOnDate = el.getAttribute('data-dated') === 'true';
        delete p.errors.closes;
        keep();
        redraw();
        if (p.draft.closesOnDate) document.getElementById('js-f-closes')?.focus({ preventScroll: true });
      },
      'post-remote': () => {
        const p = S.post;
        p.draft.remote = !p.draft.remote;
        delete p.errors.location;
        keep();
        redraw();
      },
      'post-housing': () => { S.post.draft.housing = !S.post.draft.housing; keep(); redraw(); },
      'post-period': (el) => {
        const p = S.post;
        p.draft.payPeriod = el.getAttribute('data-value');
        p.draft.periodChosen = true;
        delete p.errors.pay;
        keep();
        redraw();
      },
      'post-publish': () => {
        if (tooSoon()) return;
        if (S.post.mode === 'edit') void saveEdit(); else void publish();
      },
      'post-published-posted': () => { page.toPosted(S.post.made.id); },
      'post-copy-link': () => {
        const p = S.post;
        page.copy(router.roleAddress(p.made.slug));
        p.linkCopied = true;
        redraw();
        window.clearTimeout(copiedFor);
        copiedFor = window.setTimeout(() => {
          p.linkCopied = false;
          if (S.post === p && S.screen === 'post') redraw();
        }, 2000);
      },
      'post-edit-discard': () => {
        if (S.post.sending) return;
        if (!draftStore.editUnsaved(S.post.editId, S.post)) { discardEdit(); return; }
        S.post.discardAsk = true;
        S.post.reviewAt = Date.now();
        redraw();
        document.getElementById('js-edit-discard-no')?.focus({ preventScroll: true });
      },
      'post-edit-discard-yes': discardEdit,
      'post-edit-discard-no': keepEditing,
    },
  };
}
