// A role being written: the posting form's own shape, how one is made (blank,
// from an imported page, from a role already posted), what each step checks,
// what it sends, and where it is kept until it is published.
//
// The draft is role text an employer typed. It is neither a token nor a
// profile, so sessionStorage may hold it (design §9): a reload, or a phone
// that drops the tab, does not lose the role.

import { payLong, today } from './vocab.js';

// The steps' form replaced the one-page form on 22 November 2026; a draft kept
// by the old form is not read into the new one.
const KEYS = { new: 'steeple-jobs-draft-2', edit: 'steeple-jobs-edit-2' };

/** The steps after Start, in order, with the name each is shown by (design §16.1). */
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
  confirm: 'organization',
  title: 'role', roleType: 'role', employment: 'role', hoursNote: 'role', city: 'role', state: 'role',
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
  hoursNote: 'hoursNote',
  'place.town': 'city',
  'place.state': 'state',
  pay: 'pay',
  closingDate: 'closes',
  summary: 'summary',
};

/* Each field's place in reading order, so the first one wrong is the one focused. */
export const FIELD_ORDER = Object.keys(STEP_OF);

export const stepOf = (field) => STEP_OF[field] ?? null;

const text = (value) => String(value ?? '').trim();
const orNull = (value) => text(value) || null;

function empty() {
  return {
    pick: null, employer: '', kind: '', tradition: '', website: '', about: '', confirmed: false,
    title: '', roleType: '', employment: 'fullTime', hoursNote: '', city: '', state: '', remote: false,
    payMin: '', payMax: '', payPeriod: 'year', payText: null, housing: false, closes: '', sof: true,
    summary: '', host: null, sourceUrl: null, extra: {}, typeGuessed: false,
  };
}

/** A blank role. */
export const blankDraft = () => empty();

/**
 * Fill the organization's fields from one the person has posted for, and,
 * while the role has no place yet, the town of that organization's newest role.
 * @param {object} draft
 * @param {object|null} org   a `MyJobOrganization`, or null for another organization
 * @param {object|null} last  that organization's newest `MyJob`, when there is one
 */
export function useOrganization(draft, org, last) {
  draft.pick = org ? org.name : '';
  if (!org) {
    Object.assign(draft, { employer: '', kind: '', tradition: '', website: '', about: '' });
    return draft;
  }
  Object.assign(draft, {
    employer: org.name, kind: org.kind ?? '', tradition: org.tradition ?? '', website: org.website ?? '', about: org.about ?? '',
  });
  if (last?.place && !text(draft.city) && !draft.state) {
    Object.assign(draft, { city: last.place.town ?? '', state: last.place.state ?? '' });
  }
  return draft;
}

function hostOf(url) {
  return String(url ?? '').replace(/^https?:\/\//, '').split(/[/?#]/)[0].replace(/^www\./, '') || null;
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
    employment: answer.employment ?? 'fullTime',
    remote: answer.isRemote === true,
    city: answer.place?.town ?? '',
    state: answer.place?.state ?? '',
    payMin: figure(answer.pay?.min),
    payMax: figure(answer.pay?.max),
    payPeriod: answer.pay?.period ?? usualPeriod(answer.employment ?? 'fullTime'),
    closes: answer.closingDate ?? '',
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
    confirmed: true,
    title: job.title ?? '',
    roleType: job.roleType ?? '',
    employment: job.employment ?? 'fullTime',
    hoursNote: job.hoursNote ?? '',
    remote: job.isRemote === true,
    city: job.place?.town ?? '',
    state: job.place?.state ?? '',
    payMin: figure(job.pay?.min),
    payMax: figure(job.pay?.max),
    payPeriod: job.pay?.period ?? 'year',
    payText: job.pay?.text ?? null,
    housing: job.housing === true,
    closes: job.closingDate ?? '',
    sof: job.statementOfFaith === true,
    summary: job.summary ?? '',
    sourceUrl: job.sourceUrl ?? null,
    extra: { ...(job.extra ?? {}) },
  });
}

/** "$60,000", "60k" or "25.50" as a number; NaN for anything that is not a figure ("$25/hr", "sixty"). */
export function figureOf(typed) {
  const t = String(typed ?? '').replace(/[\s,]/g, '').replace(/^\$/, '');
  const m = /^(\d+(?:\.\d+)?)(k?)$/i.exec(t);
  return m ? Number(m[1]) * (m[2] ? 1000 : 1) : NaN;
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

/** The kind of role a title most likely is, or '' (the API's RoleTypeGuess, which reads imported titles the same way). */
export function guessRoleType(title) {
  const t = text(title).toLowerCase();
  if (!t) return '';
  const hit = ROLE_GUESSES.find(([, words]) => words.test(t));
  return hit ? hit[0] : '';
}

/** The role as `POST /jobs` and `PATCH /jobs/{id}` take it. */
export function requestBody(draft) {
  const town = text(draft.city);
  return {
    title: text(draft.title),
    organization: {
      name: text(draft.employer), kind: draft.kind || null, tradition: orNull(draft.tradition),
      website: orNull(draft.website), about: orNull(draft.about),
    },
    roleType: draft.roleType || null,
    employment: draft.employment || null,
    hoursNote: draft.employment === 'fullTime' ? null : orNull(draft.hoursNote),
    isRemote: draft.remote === true,
    place: town || draft.state ? { town, state: draft.state } : null,
    pay: payOf(draft),
    housing: draft.housing ? true : null,
    statementOfFaith: draft.sof === true,
    closingDate: draft.closes || null,
    noClosingDate: !draft.closes,
    summary: text(draft.summary),
    sourceUrl: draft.sourceUrl ?? null,
    extra: draft.extra ?? {},
  };
}

function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const at = new Date(y, m - 1, d + days);
  const pad = (n) => (n < 10 ? '0' : '') + n;
  return at.getFullYear() + '-' + pad(at.getMonth() + 1) + '-' + pad(at.getDate());
}

/** The last day a closing date may be (docs/contracts/jobs.md: not more than 366 days ahead). */
export const latestClosing = () => addDays(today(), 366);

/**
 * What one step still needs, by form field, in the API's words where it has
 * them. The API checks the same and is the authority.
 * @param {string} step
 * @param {{statement?: boolean}} ask  whether the organization must confirm the statement
 */
export function problems(draft, step, ask = {}) {
  const out = {};
  const need = (field, sentence) => { out[field] = sentence; };
  if (step === 'organization') {
    if (!text(draft.employer)) need('employer', 'Name the organization.');
    if (!draft.kind) need('kind', 'Choose a kind of organization from the list.');
    if (ask.statement && !draft.confirmed) need('confirm', 'Confirm the statement to go on.');
  } else if (step === 'role') {
    if (!text(draft.title)) need('title', 'Give the role a title.');
    if (!draft.roleType) need('roleType', 'Choose a kind of role from the list.');
    if (!draft.employment) need('employment', 'Choose the hours.');
    if (!(draft.remote && !text(draft.city) && !draft.state)) {
      if (!text(draft.city)) need('city', 'Enter the town.');
      if (!draft.state) need('state', 'Choose the state.');
    }
  } else if (step === 'pay') {
    const pay = payOf(draft);
    const range = pay && SENSIBLE[pay.period];
    if (pay && !text(draft.payMin)) need('pay', 'Enter the lowest pay as well, or leave both empty.');
    else if (pay && (!(pay.min > 0) || (text(draft.payMax) && Number.isNaN(figureOf(draft.payMax))))) {
      need('pay', 'Enter the pay as figures only, for example 25 or 60,000.');
    }
    else if (pay && text(draft.payMax) && figureOf(draft.payMax) < pay.min) need('pay', 'The highest figure can’t be lower than the lowest.');
    else if (range && (pay.min < range[0] || pay.min > range[1])) {
      need('pay', 'That reads “' + payLong(pay) + '”. Choose how often it is paid, or check the figures.');
    }
    if (datePassed(draft.closes)) need('closes', 'Choose a closing date that hasn’t passed.');
    else if (draft.closes && draft.closes > latestClosing()) need('closes', 'Choose a closing date within a year.');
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

/** "01/15/2027", "1-15-2027" or "January 15, 2027" as yyyy-MM-dd, or null. */
export function parseDate(typed) {
  const t = text(typed);
  const pad = (n) => (n < 10 ? '0' : '') + n;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) {
    const month = Number(m[1]);
    const day = Number(m[2]);
    const made = new Date(Number(m[3]), month - 1, day);
    return made.getMonth() === month - 1 && made.getDate() === day ? m[3] + '-' + pad(month) + '-' + pad(day) : null;
  }
  const d = new Date(t + ' 12:00');
  if (!t || Number.isNaN(d.getTime())) return null;
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

export const datePassed = (iso) => !!iso && iso < today();

/* "12/19/2026", the way a typed date box takes it. */
export function dateTyped(iso) {
  const p = String(iso ?? '').split('-');
  return p.length === 3 ? p[1] + '/' + p[2] + '/' + p[0] : '';
}

/**
 * Keep what is being written. `kind` is 'new' for a role not yet published and
 * 'edit' for changes to one that is; the two never overwrite each other.
 */
export function save(kind, post) {
  try {
    window.sessionStorage.setItem(KEYS[kind], JSON.stringify({
      mode: post.mode, step: post.step, url: post.url ?? '', draft: post.draft, editId: post.editId ?? null,
      attempt: post.attempt ?? null, seen: post.seen ?? [],
    }));
  } catch { /* a full or closed store only costs the convenience */ }
}

export function restore(kind) {
  try {
    const held = JSON.parse(window.sessionStorage.getItem(KEYS[kind]) ?? 'null');
    if (!held || typeof held.draft !== 'object' || !held.draft) return null;
    held.draft = Object.assign(empty(), held.draft);
    return held;
  } catch {
    return null;
  }
}

export function forget(kind) {
  try { window.sessionStorage.removeItem(KEYS[kind]); } catch { /* nothing was kept */ }
}
