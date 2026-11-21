// A role being written: the posting form's own shape, how one is made (blank,
// from an imported page, from a role already posted), what it sends, and where
// it is kept until it is published.
//
// The draft is role text an employer typed. It is neither a token nor a
// profile, so sessionStorage may hold it (design §9): a reload, or a phone
// that drops the tab while its owner signs in, does not lose the role.

import { POST_QUESTIONS } from './questions.js';
import { today } from './vocab.js';

const KEYS = { new: 'steeple-jobs-draft', edit: 'steeple-jobs-edit' };

/* The three posting questions that are fields of their own on the wire. Any
   other question's answer travels in `extra` under its id. */
const CORE = ['pay', 'closes', 'sof'];

/* What a role must have before the API will publish it, as the form names
   each, with the API's own sentence (docs/contracts/jobs.md). */
const REQUIRED = [
  ['title', 'Give the role a title.'],
  ['employer', 'Name the employer.'],
  ['kind', 'Choose the kind of employer.'],
  ['roleType', 'Choose the kind of role.'],
  ['employment', 'Choose the hours.'],
  ['summary', 'Describe the role.'],
  ['city', 'Enter the town.'],
  ['state', 'Choose the state.'],
];

/* The API's field names, and where each lands on the form. */
const FIELD_OF = {
  title: 'title',
  'organization.name': 'employer',
  'organization.kind': 'kind',
  'organization.tradition': 'tradition',
  'organization.website': 'website',
  'organization.about': 'about',
  roleType: 'roleType',
  employment: 'employment',
  hoursNote: 'hoursNote',
  'place.town': 'city',
  'place.state': 'state',
  pay: 'pay',
  benefitsText: 'benefits',
  closingDate: 'closes',
  summary: 'summary',
  responsibilities: 'responsibilities',
  qualifications: 'qualifications',
  attendance: 'attendance',
};

const text = (value) => String(value ?? '').trim();
const orNull = (value) => text(value) || null;

function empty() {
  return {
    title: '', employer: '', kind: '', city: '', state: '', remote: false, roleType: '', employment: '',
    hoursNote: '', tradition: '', website: '', summary: '', responsibilities: '', qualifications: '', about: '',
    attendance: '', benefits: '', housing: '', host: null, sourceUrl: null, extra: {},
    answers: { pay: null, closes: null, sof: null },
    left: {},
  };
}

/**
 * A blank role. A person who has posted before starts with what is already
 * known of their employer.
 * @param {object|null} last  their newest `MyJob`, when there is one
 */
export function blankDraft(last) {
  const draft = empty();
  draft.employment = 'fullTime';
  if (!last) return draft;
  const org = last.employer ?? {};
  return Object.assign(draft, {
    employer: org.name ?? '', kind: org.kind ?? '', tradition: org.tradition ?? '', website: org.website ?? '',
    about: org.about ?? '', city: last.place?.town ?? '', state: last.place?.state ?? '',
  });
}

function hostOf(url) {
  return String(url ?? '').replace(/^https?:\/\//, '').split(/[/?#]/)[0].replace(/^www\./, '') || null;
}

/**
 * @param {object} answer  what `POST /jobs/import` returned
 * @param {string} url     the link that was pasted
 * @param {object|null} known  this person's employer of the same name, when they have one
 */
export function draftFromImport(answer, url, known) {
  const org = answer.organization ?? {};
  const draft = Object.assign(empty(), {
    title: answer.title ?? '',
    employer: org.name ?? '',
    kind: known?.kind ?? '',
    tradition: known?.tradition ?? '',
    website: org.website ?? known?.website ?? '',
    about: known?.about ?? '',
    roleType: answer.roleType ?? '',
    employment: answer.employment ?? '',
    remote: answer.isRemote === true,
    city: answer.place?.town ?? '',
    state: answer.place?.state ?? '',
    summary: answer.summary ?? '',
    responsibilities: (answer.responsibilities ?? []).join('\n'),
    qualifications: (answer.qualifications ?? []).join('\n'),
    sourceUrl: answer.sourceUrl ?? null,
    host: hostOf(answer.sourceUrl ?? url),
  });
  draft.answers.pay = answer.pay ? { min: answer.pay.min, max: answer.pay.max ?? null, period: answer.pay.period, text: answer.pay.text ?? null } : null;
  draft.answers.closes = answer.closingDate ?? null;
  return draft;
}

/** A role already posted, as the form holds it (`MyJob`). */
export function draftFromJob(job) {
  const org = job.employer ?? {};
  const draft = Object.assign(empty(), {
    title: job.title ?? '',
    employer: org.name ?? '',
    kind: org.kind ?? '',
    tradition: org.tradition ?? '',
    website: org.website ?? '',
    about: org.about ?? '',
    roleType: job.roleType ?? '',
    employment: job.employment ?? '',
    hoursNote: job.hoursNote ?? '',
    remote: job.isRemote === true,
    city: job.place?.town ?? '',
    state: job.place?.state ?? '',
    housing: job.housing === true ? 'yes' : job.housing === false ? 'no' : '',
    summary: job.summary ?? '',
    responsibilities: (job.responsibilities ?? []).join('\n'),
    qualifications: (job.qualifications ?? []).join('\n'),
    attendance: job.attendance ?? '',
    benefits: job.benefitsText ?? '',
    sourceUrl: job.sourceUrl ?? null,
    extra: { ...(job.extra ?? {}) },
  });
  draft.answers.pay = job.pay ? { ...job.pay } : null;
  draft.answers.closes = job.noClosingDate ? 'none' : job.closingDate ?? null;
  draft.answers.sof = job.statementOfFaith === true ? 'yes' : job.statementOfFaith === false ? 'no' : null;
  POST_QUESTIONS.forEach((q) => {
    if (CORE.indexOf(q.id) === -1 && draft.extra[q.id] != null) draft.answers[q.id] = draft.extra[q.id];
    else if (draft.answers[q.id] == null) draft.left[q.id] = true;
  });
  return draft;
}

function lines(value) {
  return String(value ?? '').split('\n').map((line) => line.replace(/^\s*[-•]\s+/, '').trim()).filter(Boolean);
}

/** The role as `POST /jobs` and `PATCH /jobs/{id}` take it. */
export function requestBody(draft) {
  const a = draft.answers;
  const extra = { ...draft.extra };
  POST_QUESTIONS.forEach((q) => {
    if (CORE.indexOf(q.id) !== -1) return;
    if (a[q.id] == null) delete extra[q.id]; else extra[q.id] = String(a[q.id]);
  });
  const town = text(draft.city);
  return {
    title: text(draft.title),
    organization: {
      name: text(draft.employer), kind: draft.kind || null, tradition: orNull(draft.tradition),
      website: orNull(draft.website), about: orNull(draft.about),
    },
    roleType: draft.roleType || null,
    employment: draft.employment || null,
    hoursNote: orNull(draft.hoursNote),
    isRemote: draft.remote === true,
    place: town || draft.state ? { town, state: draft.state } : null,
    pay: a.pay ? { min: a.pay.min, max: a.pay.max ?? null, period: a.pay.period, text: a.pay.text || null } : null,
    housing: draft.housing === 'yes' ? true : draft.housing === 'no' ? false : null,
    benefitsText: orNull(draft.benefits),
    statementOfFaith: a.sof === 'yes' ? true : a.sof === 'no' ? false : null,
    closingDate: a.closes && a.closes !== 'none' ? a.closes : null,
    noClosingDate: a.closes === 'none',
    summary: text(draft.summary),
    responsibilities: lines(draft.responsibilities),
    qualifications: lines(draft.qualifications),
    attendance: orNull(draft.attendance),
    sourceUrl: draft.sourceUrl ?? null,
    extra,
  };
}

/**
 * What the role still needs before it can be published, by form field. The
 * API checks the same and is the authority; this saves a person the sign-in
 * and the wait to be told.
 */
export function missingRequired(draft) {
  const errors = {};
  REQUIRED.forEach(([key, sentence]) => {
    if ((key === 'city' || key === 'state') && draft.remote && !text(draft.city) && !draft.state) return;
    if (!text(draft[key])) errors[key] = sentence;
  });
  return errors;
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

/* "12/19/2026", the way the closing-date box takes it. */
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
      mode: post.mode, step: post.step === 'sign' ? 'sign' : 'check', url: post.url ?? '', asked: post.asked ?? [],
      draft: post.draft, editId: post.editId ?? null, attempt: post.attempt ?? null,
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
