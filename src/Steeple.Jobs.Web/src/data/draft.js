// A role being written: the posting form's own shape, how one is made (blank,
// from an imported page, from a role already posted), what each step checks,
// what it sends, and where it is kept until it is published.
//
// The draft is role text an employer typed. It is neither a token nor a
// profile, so the browser's lasting storage may hold it (design §9, §17.24 E2),
// under the account id of its writer: it outlives the tab, is the same in every
// tab, and is handed back only to that account.

import { STATES, payLong } from './vocab.js';

// The steps' form replaced the one-page form on 22 November 2026; a draft kept
// by the old form is not read into the new one. Each posted role's edit is kept
// under its own key, so opening another role's edit leaves this one's alone.
const NEW_KEY = 'steeple-jobs-draft-3:';
const EDIT_KEY = 'steeple-jobs-edit-3:';
const keyOf = (kind, owner, editId) => (kind === 'edit' ? EDIT_KEY + owner + ':' + editId : NEW_KEY + owner);
const KEPT_FOR = 30 * 24 * 60 * 60 * 1000;
// The signed-in account's id, handed in by the page (`ownedBy`), so this module needs no session and loads in Node too.
let me = () => null;
export const ownedBy = (who) => { me = who; };

/** The steps, in order, with the name each is shown by (design §16.1, §17.5). */
export const STEPS = [
  ['organization', 'Organization'],
  ['role', 'The role'],
  ['pay', 'Pay and dates'],
  ['description', 'Description'],
  ['review', 'Review'],
];

/* Which step owns each form field (design §16.8). */
const STEP_OF = {
  employer: 'organization', kind: 'organization', tradition: 'organization', website: 'organization', about: 'organization',
  title: 'role', roleType: 'role', employment: 'role', hours: 'role', hoursNote: 'role', location: 'role',
  pay: 'pay', closes: 'pay',
  summary: 'description',
};

/* The API's field names, and the form field each lands on. */
const FIELD_OF = {
  'organization.name': 'employer',
  'organization.kind': 'kind',
  'organization.tradition': 'tradition',
  'organization.website': 'website',
  'organization.about': 'about',
  title: 'title',
  roleType: 'roleType',
  employment: 'employment',
  hoursPerWeek: 'hours',
  hoursNote: 'hoursNote',
  place: 'location',
  'place.town': 'location',
  'place.state': 'location',
  pay: 'pay',
  closingDate: 'closes',
  summary: 'summary',
};

/* Each field's place in reading order, so the first one wrong is the one focused. */
export const FIELD_ORDER = Object.keys(STEP_OF);

export const stepOf = (field) => STEP_OF[field] ?? null;

/** The longest text the API stores for each field (docs/contracts/jobs.md). No box cuts what is typed; the step says how far over it is. */
export const LIMITS = { employer: 200, tradition: 80, website: 300, about: 1500, title: 160, summary: 10000 };

const count = (n) => n.toLocaleString('en-US');

/** What a field says while its text is longer than the API stores, or ''. */
export function overLimit(field, value) {
  const limit = LIMITS[field];
  const over = limit ? text(value).length - limit : 0;
  return over > 0 ? count(over) + (over === 1 ? ' character' : ' characters') + ' over the limit of ' + count(limit) + '.' : '';
}

const text = (value) => String(value ?? '').trim();
const orNull = (value) => text(value) || null;

function empty() {
  return {
    pick: null, employer: '', kind: '', tradition: '', website: '', about: '',
    title: '', roleType: '', employment: '', hours: '', hoursNote: '', location: null, locationText: '', remote: false,
    payMin: '', payMax: '', payPeriod: 'year', payText: null, housing: false, closes: '', closesOnDate: false,
    summary: '', host: null, sourceUrl: null, extra: {}, typeGuessed: false, kindGuessed: false, periodChosen: false,
  };
}

/**
 * A town as the Location box's answer. A street address chosen from the box's
 * list also carries its line, postcode and point (`placeAnswer`).
 */
export const townAnswer = (town, state) => ({
  label: town + ', ' + state, addressLine: null, town, state, postcode: null, lat: null, lng: null,
});

/** A wire place (a suggestion's row, or a stored role's `place`) as the Location box's answer, or null when it names no town and state. */
export function placeAnswer(place) {
  if (!place?.town || !place?.state) return null;
  if (!place.addressLine) return townAnswer(place.town, place.state);
  return {
    label: place.label ?? place.addressLine + ', ' + place.town + ', ' + place.state + (place.postcode ? ' ' + place.postcode : ''),
    addressLine: place.addressLine, town: place.town, state: place.state, postcode: place.postcode ?? null, lat: place.lat, lng: place.lng,
  };
}

const withLocation = (place) => {
  const location = placeAnswer(place);
  return { location, locationText: location ? location.label : text(place?.town) };
};

/**
 * Words that read as a town, a comma and a state ("Leesburg, VA", "Leesburg, Virginia") as that town's
 * answer, or null. It stands in for the list when the list has nothing to offer.
 */
export function townTyped(typed) {
  const parts = /^([^,\d]+),\s*([^,\d]+)$/.exec(text(typed));
  const said = parts ? parts[2].trim().toLowerCase() : '';
  const state = said && STATES.find(([code, name]) => code.toLowerCase() === said || name.toLowerCase() === said);
  return state && parts[1].trim() ? townAnswer(parts[1].trim(), state[0]) : null;
}

/** A blank role. */
export const blankDraft = () => empty();

/**
 * Fill the organization's fields from one the person has posted for, and,
 * while the role has no location yet, that of the organization's newest role.
 * @param {object} draft
 * @param {object|null} org   a `MyJobOrganization`, or null for another organization
 * @param {object|null} last  that organization's newest `MyJob`, when there is one
 */
export function useOrganization(draft, org, last) {
  draft.pick = org ? org.name : '';
  if (!org) {
    Object.assign(draft, { employer: '', kind: '', tradition: '', website: '', about: '', location: null, locationText: '' });
    return draft;
  }
  Object.assign(draft, {
    employer: org.name, kind: org.kind ?? '', tradition: org.tradition ?? '', website: org.website ?? '', about: org.about ?? '',
  });
  if (last?.place && !last.isRemote && !draft.location && !text(draft.locationText)) Object.assign(draft, withLocation(last.place));
  return draft;
}

/** The organization's own fields, which the person may change in a role and which are otherwise read from the account when it is sent. */
export const ORG_FIELDS = ['kind', 'tradition', 'website', 'about'];

export const orgOf = (draft) => Object.fromEntries(ORG_FIELDS.map((key) => [key, draft[key]]));

function hostOf(url) {
  return String(url ?? '').replace(/^https?:\/\//, '').split(/[/?#]/)[0].replace(/^www\./, '') || null;
}

/** A website as the API reads it: text with no scheme is an https address. */
export const webLink = (typed) => {
  const t = text(typed);
  return !t || t.indexOf('://') !== -1 ? t : 'https://' + t;
};

/** An http or https address with a dotted host, as the API takes for a website. */
/** A web address to a name on the person's own network ("http://localhost/job"), which the import never reads. */
export function localLink(link) {
  try {
    const url = new URL(link);
    return /^https?:$/.test(url.protocol) && !!url.hostname && url.hostname.indexOf('.') <= 0 && !url.hostname.startsWith('[');
  } catch {
    return false;
  }
}

export function looksLikeLink(link) {
  try {
    const url = new URL(link);
    return /^https?:$/.test(url.protocol) && url.hostname.indexOf('.') > 0;
  } catch {
    return false;
  }
}

const figure = (n) => (n == null ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }));

/**
 * @param {object} answer  what `POST /jobs/import` returned
 * @param {string} url     the link that was pasted
 */
export function draftFromImport(answer, url) {
  const org = answer.organization ?? {};
  return Object.assign(empty(), {
    employer: org.name ?? '',
    website: org.website ?? '',
    title: answer.title ?? '',
    roleType: answer.roleType ?? '',
    employment: answer.employment ?? '',
    hours: answer.hoursPerWeek == null ? '' : String(answer.hoursPerWeek),
    remote: answer.isRemote === true,
    ...withLocation(answer.place),
    payMin: figure(answer.pay?.min),
    payMax: figure(answer.pay?.max),
    payPeriod: answer.pay?.period ?? usualPeriod(answer.employment ?? 'fullTime'),
    closes: answer.closingDate ?? '',
    closesOnDate: !!answer.closingDate,
    summary: answer.summary ?? '',
    sourceUrl: answer.sourceUrl ?? null,
    host: hostOf(answer.sourceUrl ?? url),
  });
}

/** A role already posted, as the form holds it (`MyJob`). */
export function draftFromJob(job) {
  const org = job.employer ?? {};
  return Object.assign(empty(), {
    pick: org.name ?? '',
    employer: org.name ?? '',
    kind: org.kind ?? '',
    tradition: org.tradition ?? '',
    website: org.website ?? '',
    about: org.about ?? '',
    title: job.title ?? '',
    roleType: job.roleType ?? '',
    employment: job.employment ?? 'fullTime',
    hours: job.hoursPerWeek == null ? '' : String(job.hoursPerWeek),
    hoursNote: job.hoursNote ?? '',
    remote: job.isRemote === true,
    ...withLocation(job.place),
    payMin: figure(job.pay?.min),
    payMax: figure(job.pay?.max),
    payPeriod: job.pay?.period ?? 'year',
    payText: job.pay?.text ?? null,
    housing: job.housing === true,
    closes: job.closingDate ?? '',
    closesOnDate: !!job.closingDate,
    summary: job.summary ?? '',
    sourceUrl: job.sourceUrl ?? null,
    extra: { ...(job.extra ?? {}) },
  });
}

/** "$60,000", "60k", "25.50" or "-5" as a number; NaN for anything that is not a figure ("$25/hr", "sixty"). */
export function figureOf(typed) {
  const t = String(typed ?? '').replace(/[\s,]/g, '');
  const m = /^(-?)\$?(-?)(\d+(?:\.\d+)?)(k?)$/i.exec(t);
  return m && !(m[1] && m[2]) ? (m[1] || m[2] ? -1 : 1) * Number(m[3]) * (m[4] ? 1000 : 1) : NaN;
}

/** The pay as `POST /jobs` takes it, or null when none is stated. */
export function payOf(draft) {
  if (!text(draft.payMin) && !text(draft.payMax)) return null;
  const min = figureOf(draft.payMin);
  const max = text(draft.payMax) ? figureOf(draft.payMax) : null;
  return { min, max: max > min ? max : null, period: draft.payPeriod || 'year', text: draft.payText || null };
}

/* A figure that cannot be meant for its period: an hourly rate left on "a year", a salary put on "an hour". */
const SENSIBLE = { year: [500, 1e7], month: [100, 1e6], hour: [1, 500] };

/** The period a role's pay is usually stated by, from its hours. */
export const usualPeriod = (employment) => (employment === 'fullTime' ? 'year' : 'hour');

/**
 * The period the pay would be accepted under when it is refused under its own, or null.
 * "Per month" accepts most yearly figures too, so only the two periods a kind of role
 * starts on are weighed, and only when exactly one of them fits.
 */
export function periodThatFits(draft) {
  if (!problems(draft, 'pay').pay) return null;
  const fits = ['year', 'hour'].filter((period) => period !== draft.payPeriod && !problems({ ...draft, payPeriod: period }, 'pay').pay);
  return fits.length === 1 ? fits[0] : null;
}

const ROLE_GUESSES = [
  ['interimPastor', /\b(?:interim|transitional)\b.*\b(?:pastor|minister|rector|priest)|\b(?:pastor|minister|rector|priest)\b.*\b(?:interim|transitional)\b/],
  ['chaplain', /\bchaplain/],
  ['missions', /\b(?:mission|church planter)/],
  ['schoolLeader', /\b(?:head of school|headmaster|headmistress|principal|superintendent|dean\b)/],
  ['faculty', /\b(?:faculty|professor|lecturer|adjunct)/],
  ['teacher', /\b(?:teacher|teaching assistant|instructor|tutor)/],
  ['worship', /\b(?:worship|music|choir|organist|pianist|accompanist|cantor)/],
  ['youth', /\b(?:youth|student ministr|students? pastor)/],
  ['children', /\b(?:child|kids|nursery|family ministr)/],
  ['seniorPastor', /\b(?:senior pastor|lead pastor|solo pastor|head pastor|senior minister|rector\b|vicar\b)/],
  ['associatePastor', /\b(?:associate pastor|assistant pastor|executive pastor|associate minister|assistant rector|curate\b|pastor of|pastor for|minister of|minister for|discipleship pastor|campus pastor)/],
  ['seniorPastor', /\b(?:pastor\b|preacher\b|minister\b|priest\b)/],
  ['communications', /\b(?:communication|media\b|marketing|graphic design)/],
  ['administration', /\b(?:administrat|secretary|office manager|bookkeeper|receptionist|accountant|finance|treasurer)/],
  ['operations', /\b(?:operations|facilit|custodian|sexton|maintenance|groundskeeper)/],
];

const KIND_GUESSES = [
  ['seminaryCollege', /\b(?:seminary|college|university|bible institute)\b/],
  ['schoolK6', /\belementary\b/],
  ['school712', /\b(?:high school|middle school|secondary)\b/],
  ['schoolK12', /\b(?:school|academy)\b/],
  ['missionBoard', /\bmissions?\b/],
  ['denomination', /\b(?:diocese|synod|presbytery|conference|convention|association of churches)\b/],
  ['church', /\b(?:church|chapel|parish|cathedral|fellowship|congregation|tabernacle|assembly)\b/],
];

/** The kind of organization a name most likely is ("… Church", "… Christian School", "… Seminary"), or ''. */
export function guessKind(name) {
  const t = text(name).toLowerCase();
  const hit = t && KIND_GUESSES.find(([, words]) => words.test(t));
  return hit ? hit[0] : '';
}

/** The kind of role a title most likely is, or '' (the API's RoleTypeGuess, which reads imported titles the same way). */
export function guessRoleType(title) {
  const t = text(title).toLowerCase();
  if (!t) return '';
  const hit = ROLE_GUESSES.find(([, words]) => words.test(t));
  return hit ? hit[0] : '';
}

/** Whether the role step asks for hours a week: only once an employment other than Full-time is chosen. */
export const asksHours = (draft) => !!draft.employment && draft.employment !== 'fullTime';

const HOURS = /^\d{1,2}$/;

/** The hours a week the role is sent with: none for Full-time, and none until a whole number is typed. */
export function hoursOf(draft) {
  const typed = text(draft.hours);
  return asksHours(draft) && HOURS.test(typed) ? Number(typed) : null;
}

/** The closing date the role is sent with: a date kept while "Open until filled" is chosen is not one. */
export const closingOf = (draft) => (draft.closesOnDate ? draft.closes || '' : '');

/** The place a role is sent with: none for a remote role, whatever the box still holds. */
export function placeOf(draft) {
  const at = draft.remote ? null : draft.location;
  return at ? { town: at.town, state: at.state, addressLine: at.addressLine, postcode: at.postcode, lat: at.lat, lng: at.lng } : null;
}

/** The role as `POST /jobs` and `PATCH /jobs/{id}` take it. */
export function requestBody(draft) {
  const closing = closingOf(draft);
  return {
    title: text(draft.title),
    organization: {
      name: text(draft.employer), kind: draft.kind || null, tradition: orNull(draft.tradition),
      website: orNull(webLink(draft.website)), about: orNull(draft.about),
    },
    roleType: draft.roleType || null,
    employment: draft.employment || null,
    hoursNote: orNull(draft.hoursNote),
    hoursPerWeek: hoursOf(draft),
    isRemote: draft.remote === true,
    place: placeOf(draft),
    pay: payOf(draft),
    housing: draft.housing ? true : null,
    closingDate: closing || null,
    noClosingDate: !closing,
    summary: text(draft.summary),
    sourceUrl: draft.sourceUrl ?? null,
    extra: draft.extra ?? {},
  };
}

const SENT_WHOLE = ['title', 'organization', 'roleType', 'employment', 'isRemote', 'place', 'housing', 'summary'];

/**
 * What `PATCH /jobs/{id}` is sent for an edit: only what the person changed from
 * `was`, the role as the server had it. A field the form cannot show (the hours
 * note, the pay wording, a closing date nobody stated, a remote role's head
 * office) is therefore never rewritten by saving something else.
 * @param {object} draft
 * @param {object} was  `draftFromJob` of the stored role
 */
export function changes(draft, was, { rename = false } = {}) {
  const now = requestBody(draft);
  const stored = requestBody(was);
  const same = (key) => JSON.stringify(now[key]) === JSON.stringify(stored[key]);
  const out = {};
  SENT_WHOLE.forEach((key) => { if (!same(key)) out[key] = now[key]; });
  // An edit keeps the employer's name as stored; only a role a lost publish made under a name since corrected is renamed (jobs.md, C2).
  if (out.organization && !rename) out.organization.name = stored.organization.name;
  if (now.hoursPerWeek !== stored.hoursPerWeek) out.hoursPerWeek = now.hoursPerWeek;
  // The employer's own pay wording described the old figures.
  if (!same('pay')) out.pay = now.pay && { ...now.pay, text: null };
  if (closingOf(draft) !== closingOf(was)) Object.assign(out, { closingDate: now.closingDate, noClosingDate: now.noClosingDate });
  return out;
}

/** A role as the form holds it, taken apart from the one it was copied from. */
export const copyOf = (draft) => JSON.parse(JSON.stringify(draft));

function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const dayIn = (zone, now) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));

/** The first day a closing date may be: today in New York, where the API judges closing dates, wherever the browser is. */
export const earliestClosing = (now = Date.now()) => dayIn('America/New_York', now);

/** The last day a closing date may be: 366 days after today in UTC, as the API counts it (docs/contracts/jobs.md). */
export const latestClosing = (now = Date.now()) => addDays(dayIn('UTC', now), 366);

/** Why a closing date a person has chosen cannot be taken, or ''. Editing and reopening ask the same of it. */
export function closingProblem(iso, now = Date.now()) {
  return datePassed(iso, now) ? 'Choose a closing date that hasn’t passed.' : iso && iso > latestClosing(now) ? 'Choose a closing date within a year.' : '';
}

/**
 * What one step still needs, by form field, in the API's words where it has
 * them. The API checks the same and is the authority.
 * @param {string} step
 * @param {{closes?: string}} ask  the closing date a posted role already has, which is not judged again (an expired role can be edited)
 */
export function problems(draft, step, ask = {}) {
  const out = {};
  const need = (field, sentence) => { out[field] = sentence; };
  Object.keys(LIMITS).forEach((field) => {
    const over = STEP_OF[field] === step ? overLimit(field, draft[field]) : '';
    if (over) need(field, over);
  });
  if (step === 'organization') {
    if (!text(draft.employer)) need('employer', 'Enter the organization name.');
    if (!draft.kind) need('kind', 'Choose a kind of organization from the list.');
    if (text(draft.website) && !out.website && !looksLikeLink(webLink(draft.website))) need('website', 'Enter a web address, for example https://example.org.');
  } else if (step === 'role') {
    if (!text(draft.title)) need('title', 'Give the role a title.');
    if (!draft.roleType) need('roleType', 'Choose a kind of role from the list.');
    if (!draft.employment) need('employment', 'Choose an employment type.');
    const hours = text(draft.hours);
    if (asksHours(draft) && hours && !(HOURS.test(hours) && Number(hours) >= 1 && Number(hours) <= 80)) need('hours', 'Enter a whole number from 1 to 80.');
    if (!draft.remote && !draft.location) need('location', text(draft.locationText) ? 'Choose a location from the list.' : 'Enter the location.');
  } else if (step === 'pay') {
    const pay = payOf(draft);
    const range = pay && SENSIBLE[pay.period];
    if (pay && !text(draft.payMin)) need('pay', 'Enter the lowest pay as well, or leave both blank.');
    else if (pay && (Number.isNaN(pay.min) || (text(draft.payMax) && Number.isNaN(figureOf(draft.payMax))))) {
      need('pay', 'Enter numbers only, for example 25 or 60,000.');
    }
    else if (pay && !(pay.min > 0)) need('pay', 'Enter an amount above zero.');
    else if (pay && text(draft.payMax) && figureOf(draft.payMax) < pay.min) need('pay', 'The highest pay can’t be less than the lowest.');
    else if (range && (pay.min < range[0] || pay.min > range[1])) {
      need('pay', 'That reads “' + payLong(pay) + '”. Check the pay period or the amount.');
    }
    if (draft.closesOnDate) {
      const closing = !draft.closes ? 'Choose a date.' : draft.closes === ask.closes ? '' : closingProblem(draft.closes);
      if (closing) need('closes', closing);
    }
  } else if (step === 'description') {
    if (!text(draft.summary)) need('summary', 'Describe the role.');
  }
  return out;
}

/** Every step's problems together, in reading order. */
export function allProblems(draft, ask) {
  return Object.assign({}, ...STEPS.map(([step]) => problems(draft, step, ask)));
}

/**
 * The API's `errors` by form field, with whatever it named that the form has
 * no field for under `other`.
 */
export function fieldErrors(problem) {
  const out = { fields: {}, other: [] };
  Object.entries(problem?.errors ?? {}).forEach(([key, sentences]) => {
    const sentence = Array.isArray(sentences) ? sentences[0] : String(sentences);
    if (FIELD_OF[key]) out.fields[FIELD_OF[key]] = sentence;
    else out.other.push(sentence);
  });
  return out;
}

export const datePassed = (iso, now = Date.now()) => !!iso && iso < earliestClosing(now);

/* The answers a person can lose by replacing the draft, as one comparable string. */
const ANSWERS = ['pick', 'employer', 'kind', 'tradition', 'website', 'about', 'title', 'roleType', 'employment', 'hours', 'locationText',
  'remote', 'payMin', 'payMax', 'payPeriod', 'housing', 'closes', 'closesOnDate', 'summary'];

export const answersOf = (draft) => JSON.stringify(ANSWERS.map((key) => (typeof draft[key] === 'string' ? draft[key].trim() : draft[key])));

/**
 * Keep what is being written. `kind` is 'new' for a role not yet published and
 * 'edit' for changes to one that is, kept by the role's id (`post.editId`); none
 * overwrites another. Each is kept under the id of the account that wrote it
 * (`owner`) and is only ever handed back to that account; a page signed in as
 * anyone else, or as nobody, writes nothing. Answers the time it was kept, or 0
 * when it was not.
 */
export function save(kind, post) {
  const owner = me();
  if (!owner || (post.owner && post.owner !== owner)) return 0;
  const savedAt = Date.now();
  try {
    window.localStorage.setItem(keyOf(kind, owner, post.editId), JSON.stringify({
      mode: post.mode, step: post.step, url: post.url ?? '', draft: post.draft, editId: post.editId ?? null,
      attempt: post.attempt ?? null, seen: post.seen ?? [], base: post.base ?? null, orgBase: post.orgBase ?? null,
      owner, was: post.was ?? null, elsewhere: post.elsewhere === true, posting: post.posting ?? null,
      before: post.before ?? null, fromReview: post.fromReview === true, savedAt,
    }));
    return savedAt;
  } catch {
    return 0;
  }
}

/* A role kept by an earlier form, as this one holds it. */
function current(kept) {
  const draft = { ...kept };
  // Kept before the closing date was a choice, a date meant "On a date".
  if (draft.closesOnDate === undefined) draft.closesOnDate = !!draft.closes;
  // Kept while Town and State were two boxes, the two are that town.
  if (draft.location === undefined) Object.assign(draft, withLocation({ town: text(draft.city), state: draft.state }));
  ['city', 'state', 'stateGuessed', 'sof', 'confirmed'].forEach((key) => { delete draft[key]; });
  return Object.assign(empty(), draft);
}

const stale = (held) => typeof held?.savedAt === 'number' && Date.now() - held.savedAt > KEPT_FOR;

function read(key) {
  try {
    const held = JSON.parse(window.localStorage.getItem(key) ?? 'null');
    if (stale(held)) {
      drop(key);
      return null;
    }
    if (!held || typeof held.draft !== 'object' || !held.draft) return null;
    held.draft = current(held.draft);
    if (held.was && typeof held.was === 'object') held.was = current(held.was);
    if (held.before?.draft && typeof held.before.draft === 'object') held.before.draft = current(held.before.draft);
    return held;
  } catch {
    return null;
  }
}

/** The signed-in account's new role, or its kept changes to the posted role `editId`; null when there is none. */
export function restore(kind, editId) {
  const owner = me();
  return owner ? read(keyOf(kind, owner, editId)) : null;
}

function heldKeys(owner) {
  try {
    return Object.keys(window.localStorage).filter((key) => key === NEW_KEY + owner || key.startsWith(EDIT_KEY + owner + ':'));
  } catch {
    return [];
  }
}

/** Every posted role's kept changes, the signed-in account's. */
export function edits() {
  const owner = me();
  return owner ? heldKeys(owner).filter((key) => key.startsWith(EDIT_KEY)).map(read).filter(Boolean) : [];
}

function drop(key) {
  try { window.localStorage.removeItem(key); } catch { /* nothing was kept */ }
}

export function forget(kind, editId) {
  const owner = me();
  if (owner) drop(keyOf(kind, owner, editId));
}

/** Drop every role the signed-in account keeps, new or edited. */
export function forgetAll() {
  const owner = me();
  if (owner) heldKeys(owner).forEach(drop);
}

/* A draft left untouched for 30 days is gone, whoever wrote it. */
try {
  Object.keys(window.localStorage).filter((key) => key.startsWith(NEW_KEY) || key.startsWith(EDIT_KEY)).forEach(read);
} catch { /* storage refused: nothing is kept */ }

/* The roles this tab has published, by the posting that made each, so every history entry of a posting shows it published (design §17.24 E3). */
const MADE_KEY = 'steeple-jobs-published-1';

function madeHeld() {
  try {
    const held = JSON.parse(window.sessionStorage.getItem(MADE_KEY) ?? '{}');
    return held && typeof held === 'object' ? held : {};
  } catch {
    return {};
  }
}

/** Whether changes to the posted role `editId` are kept and not yet saved: in `live`, the form in memory, when it is that edit. */
export function editUnsaved(editId, live) {
  const held = live?.mode === 'edit' && live.editId === editId && live.draft ? live : restore('edit', editId);
  return !!held?.was && Object.keys(changes(held.draft, held.was)).length > 0;
}

export function markPublished(posting, made) {
  if (!posting) return;
  const held = Object.entries(madeHeld()).filter(([one]) => one !== posting).slice(-9);
  try { window.sessionStorage.setItem(MADE_KEY, JSON.stringify(Object.fromEntries(held.concat([[posting, made]])))); } catch { /* the entry's own state still shows it */ }
}

/** The role a posting published in this tab, or null. */
export const publishedBy = (posting) => (posting && madeHeld()[posting]) || null;
